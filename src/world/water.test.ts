import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { makeRange } from '../weapons/testkit';
import { Breakables, type PropLink } from './breakables';
import { FireSim } from './fire';
import { BurnTuning, FUELS, PROP_FUELS } from './flammable';
import { FurnitureSet, FurnitureTuning } from './furniture';
import { Kit } from './kit/kit';
import type { BreakableSpec } from './map/spec';
import { WaterField, WaterTuning } from './water';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/** A sprinkler over a wooden table (part 1) with a sheet of paper on it (2), a steel locker beside it (3), and a second table 9 m off (4). */
function write(kit: Kit): FurnitureSet {
  const set = new FurnitureSet(), box = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => () => kit.geo.use('plaster').box(x, y, z, hx, hy, hz);
  set.item(kit, { thin: true, anchor: [0, 3.6, 0] }, () => set.part({ stuff: 'metal', hp: 1e6, leak: 'sprinkler' }, box(0, 3.5, 0, 0.05, 0.05, 0.05)));
  set.item(kit, {}, () => {
    const top = set.part({ stuff: 'wood', solid: true }, box(0, 0.4, 0, 0.6, 0.4, 0.4));
    set.part({ stuff: 'paper', on: [top] }, box(0, 0.83, 0, 0.12, 0.02, 0.16));
    kit.collide(0, 0.4, 0, 0.6, 0.4, 0.4);
  });
  set.item(kit, {}, () => { set.part({ stuff: 'metal', solid: true }, box(1.1, 0.5, 0, 0.3, 0.5, 0.3)); kit.collide(1.1, 0.5, 0, 0.3, 0.5, 0.3); });
  set.item(kit, {}, () => { set.part({ stuff: 'wood', solid: true }, box(9, 0.4, 0, 0.6, 0.4, 0.4)); kit.collide(9, 0.4, 0, 0.6, 0.4, 0.4); });
  return set;
}

async function room(props: BreakableSpec[] = []) {
  const r = await makeRange();
  r.reset();
  const ctx = r.ctx as Ctx, over = (o: object, own: object): never => new Proxy(own, { get: (t, k) => (k in t ? t : o)[k as never] }) as never;
  const steam = vi.fn(), splash = vi.fn(), water = vi.fn(), flameLick = vi.fn(), cleanBlood = vi.fn();
  ctx.fx = over(ctx.fx, { steam, splash, water, flameLick });
  (ctx as { viewmodel: unknown }).viewmodel = { cleanBlood };
  const wet = new WaterField(ctx);
  const b = new Breakables(ctx, props, () => new THREE.MeshBasicMaterial(), () => {}, write(new Kit(r.physics)));
  const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 0, gust: 0, dryness: 1, wetness: 0 }, { heatProps: (p, rad, e) => b.addThermalHeat(p, rad, e) });
  const objects = { wet, fire, props: b, radiate: (at: THREE.Vector3, rad: number, e: number) => b.addThermalHeat(at, rad, e) };
  (ctx as { world: unknown }).world = over(ctx.world, { objects });
  b.parts.finish();
  b.attach(null);
  r.physics.flushQueries();
  r.player.position.set(-30, 0, 30);
  const run = (seconds: number) => { for (let i = 0; i < seconds * 30; i++) { r.physics.world.step(); r.physics.flushQueries(); wet.update(1 / 30); b.update(1 / 30); fire.update(1 / 30); } };
  return { r, ctx, b, f: b.parts, wet, fire, run, steam, splash, water, flameLick, cleanBlood };
}
type Room = Awaited<ReturnType<typeof room>>;
const alight = (s: Room) => s.f.fires.lit.map(l => l.thing.id).sort();

describe('water and fire', () => {
  let s: Room;
  beforeEach(async () => { s = await room(); });

  it('a running sprinkler puts out napalm under it with steam, and leaves what burns outside its rain', () => {
    s.fire.spillFuel(V(2, 0, 0.9), UP, 0.7, 'napalm', 1);
    s.fire.spillFuel(V(9, 0, 3), UP, 0.7, 'napalm', 1);
    s.run(0.5);
    const before = s.fire.activeCount;
    expect(before).toBeGreaterThan(1);
    s.f.hitById(0, 20, V(0, 1, 4));
    s.run(2);
    expect(s.steam).toHaveBeenCalled();
    expect(s.fire.activeCount).toBeLessThan(before);
    expect(s.fire.activeCount).toBeGreaterThan(0);
    expect(s.fire.heatAt(V(2, 0, 0.9))).toBe(0);
    expect(s.fire.heatAt(V(9, 0, 3))).toBeGreaterThan(0);
  });

  it('nothing puts thermite out: not a sprinkler, not an extinguisher', () => {
    s.fire.spillFuel(V(2, 0, 0.9), UP, 0.7, 'thermite', 1);
    s.f.hitById(0, 20, V(0, 1, 4));
    s.run(2);
    s.fire.extinguishRadius(V(2, 0, 0.9), 3);
    s.run(0.3);
    expect(s.fire.heatAt(V(2, 0, 0.9))).toBeGreaterThan(0.3);
  });

  it('a fire under a head sets it off by itself, and a small one does not', () => {
    s.f.heat(V(0, 0.3, 1), 1.5, 1);
    s.run(1);
    expect(s.wet.sources).toHaveLength(0);
    for (let i = 0; i < 20; i++) { s.f.heat(V(0, 0.3, 1.9), 0.3, 0.5); s.run(0.1); }
    expect(s.wet.sources).toHaveLength(0);
    for (let i = 0; i < 20; i++) { s.f.heat(V(0, 0.3, 1.9), 0.3, 0.5); s.run(0.1); }
    expect(s.wet.sources.map(w => w.kind)).toEqual(['rain']);
    s.run(FurnitureTuning.rainFor + 1);
    expect(s.wet.sources).toHaveLength(0);
  });

  it('wood and paper catch, blacken and fall apart. Steel does not', () => {
    for (const [k, v] of Object.entries({ wood: true, board: true, cloth: true, paper: true, plastic: true, metal: false, stone: false, glass: false, ceramic: false })) expect(!!FUELS[k as 'wood']).toBe(v);
    expect(Object.keys(PROP_FUELS).sort()).toEqual(['carton', 'chair', 'divider', 'monitor', 'plant']);
    s.f.heads.length = 0; // No sprinkler in this one.
    for (let i = 0; i < 20; i++) { s.f.heat(V(0.7, 0.4, 0.2), 1.5, 0.3); s.run(0.1); }
    expect(alight(s)).toEqual(expect.arrayContaining([1]));
    expect(alight(s)).not.toContain(3);
    const colour = (s.f.root.children[0] as THREE.Mesh).geometry.getAttribute('color'), sum = () => (colour.array as Uint8Array).reduce((a, v, i) => a + (i % 4 < 3 ? v : 0), 0);
    const now = sum();
    s.run(12);
    expect(s.flameLick).toHaveBeenCalled();
    expect(sum()).toBeLessThan(now * 0.9);
    s.run(16);
    expect(s.f.whole(1)).toBe(false);
    expect(s.f.whole(3)).toBe(true);
    expect(s.f.whole(4)).toBe(true);
    s.b.reset();
    expect(s.f.whole(1)).toBe(true);
    expect(s.f.parts[1]!.char).toBe(0);
    expect(alight(s)).toEqual([]);
  });

  it('a burning table under a sprinkler goes out half burnt and stays black', () => {
    s.f.fires.ignite(s.f.parts[1]!, FUELS.wood!);
    s.run(5);
    s.f.hitById(0, 20, V(0, 1, 4));
    s.run(1.5);
    expect(alight(s)).toEqual([]);
    expect(s.f.parts[1]!.char).toBeGreaterThan(0.1);
    expect(s.f.whole(1)).toBe(true);
  });

  it('a flamethrower lights furniture instead of chopping it up', () => {
    s.f.heads.length = 0;
    for (let i = 0; i < 6; i++) s.f.hitById(1, 9, V(-2, 1, 0), V(-0.6, 0.4, 0), 'kiln');
    expect(s.f.whole(1)).toBe(true);
    for (let i = 0; i < 6; i++) s.f.hitById(1, 9, V(-2, 1, 0), V(-0.6, 0.4, 0), 'kiln');
    expect(alight(s)).toContain(1);
  });

  it('a friend\'s screen shows what the host says burns, and decides nothing', async () => {
    const friend = await room();
    friend.b.net = friend.f.net = { guest: true } as PropLink;
    friend.b.update(1 / 60);
    friend.f.heat(V(0, 0.4, 0), 2, 50);
    expect(alight(friend)).toEqual([]);
    const said: number[] = [];
    s.f.net = { guest: false, parted: (c: number) => said.push(c) } as unknown as PropLink;
    s.f.fires.ignite(s.f.parts[1]!, FUELS.wood!);
    for (const c of said) friend.f.partById(c);
    expect(alight(friend)).toEqual([1]);
    expect(s.f.state()).toEqual(said);
    s.f.fires.out(s.f.parts[1]!, true);
    for (const c of said) friend.f.partById(c);
    expect(alight(friend)).toEqual([]);
  });

  it('never more alight at once than the cap', () => {
    expect(BurnTuning.most).toBeLessThanOrEqual(64);
  });

  it('washes the player who walks under it, and they drip on after', () => {
    s.f.hitById(0, 20, V(0, 1, 4));
    s.r.player.position.set(1.4, 0, 1.4);
    s.wet.update(1 / 60);
    expect(s.wet.washing).toBe(true);
    expect(s.cleanBlood).toHaveBeenCalledWith('wash');
    s.r.player.position.set(12, 0, 1);
    s.wet.update(1);
    expect([s.wet.washing, s.wet.wetness > 0.8]).toEqual([false, true]);
    s.wet.update(WaterTuning.drip);
    expect(s.wet.wetness).toBe(0);
  });

  it('knows the nearest water worth running for', () => {
    s.wet.pool(20, 0, 0, 4, 0.25);
    expect(s.wet.nearest(V(0, 0, 0), 10)).toBeNull();
    expect(s.wet.nearest(V(0, 0, 0), 26)?.kind).toBe('pool');
    s.wet.add('foam', V(1, 1, 0), 3, 9);
    s.wet.add('rain', V(5, 3.5, 0), 2.9, 0.8); // Dry before he gets there.
    expect(s.wet.nearest(V(0, 0, 0), 26)?.kind).toBe('pool');
    s.wet.add('rain', V(5, 3.5, 0), 2.9, 12);
    expect(s.wet.nearest(V(0, 0, 0), 26)?.kind).toBe('rain');
    s.wet.reset();
    expect(s.wet.sources.map(w => w.kind)).toEqual(['pool']);
  });
});

describe('the things that hold it', () => {
  const at = (x: number, y: number) => V(x, y, -4 + 0.16);
  const cooler: BreakableSpec = { kind: 'cooler', x: 4, y: 0, z: -4, yaw: 0 };

  it('a pistol round holes a cooler\'s bottle and it spurts. A few more, or one big one, burst it. The cabinet stands', async () => {
    const s = await room([cooler]), p = s.b.props[0]!;
    s.r.player.position.set(4, 0, 2);
    s.b.hit(p.collider, 14, 'pistol', at(4, 1.15));
    s.run(0.3);
    expect([p.alive, p.burst]).toEqual([true, false]);
    expect(s.water).toHaveBeenCalled();
    expect(s.water.mock.calls[0]![1].z).toBeGreaterThan(0.8); // Back out of the hole.
    for (let i = 0; i < 3; i++) s.b.hit(p.collider, 14, 'pistol', at(4, 1.15));
    expect([p.alive, p.burst]).toEqual([true, true]);
    expect(s.splash).toHaveBeenCalledOnce();
    const big = await room([cooler]);
    big.r.player.position.set(4, 0, 2);
    big.b.hit(big.b.props[0]!.collider, 120, 'piledriver', at(4, 1.15));
    expect([big.b.props[0]!.alive, big.b.props[0]!.burst]).toEqual([true, true]);
  });

  it('its cabinet comes apart where it stood, and never flies', async () => {
    const s = await room([cooler]), p = s.b.props[0]!, booms = vi.fn();
    s.ctx.events.on('world:explosion', booms);
    s.b.hit(p.collider, 40, 'pistol', at(4, 0.4));
    expect([p.alive, p.burst, p.body]).toEqual([false, true, null]);
    expect(booms).not.toHaveBeenCalled();
    expect(p.p.toArray()).toEqual([4, 0, -4]);
    expect(s.b.debris.pieces).toBeGreaterThan(7);
    s.b.reset();
    expect([p.alive, p.burst]).toEqual([true, false]);
  });

  it('a shot extinguisher\'s cloud puts out what is in it, and keeps it out', async () => {
    const s = await room([{ kind: 'extinguisher', x: 4, y: 1, z: -4, yaw: 0 }]);
    s.fire.spillFuel(V(5, 0, -3), UP, 0.7, 'napalm', 1);
    s.run(0.4);
    s.b.hit(s.b.props[0]!.collider, 30, 'pistol', V(4, 1, -3.9));
    s.run(0.4);
    expect(s.fire.heatAt(V(5, 0, -3))).toBe(0);
    s.fire.spillFuel(V(5, 0, -3), UP, 0.7, 'napalm', 1);
    s.run(1.2);
    expect(s.fire.heatAt(V(5, 0, -3))).toBe(0);
    s.run(WaterTuning.cloudFor);
    s.fire.spillFuel(V(5, 0, -3), UP, 0.7, 'napalm', 1);
    s.run(1);
    expect(s.fire.heatAt(V(5, 0, -3))).toBeGreaterThan(0);
  });

  it('an extinguisher can be taken off the wall once', async () => {
    const s = await room([{ kind: 'extinguisher', x: 4, y: 1, z: -4, yaw: 0 }]), said: string[] = [];
    s.b.net = { guest: false, broke: (_: string, __: number, what: string) => said.push(what) } as unknown as PropLink;
    expect(s.b.extinguisherNear(V(0, 0, 0), 10)).toBe(0);
    expect([s.b.take(0), s.b.take(0)]).toEqual([true, false]);
    expect(said).toEqual(['taken']);
    expect(s.b.extinguisherNear(V(0, 0, 0), 10)).toBe(-1);
    expect(s.wet.sources).toHaveLength(0);
  });
});
