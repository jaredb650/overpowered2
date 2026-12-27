/**
 * The world that breaks, shared (props.ts, world/objects.ts, world/breakables.ts): a host and two guests, each with its own
 * copy of the same barrels and props on real physics and the real combat. One thing breaks once, for everyone, by number.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, PlayerDamage } from '../../core/contracts';
import { makeRange, type Range } from '../../weapons/testkit';
import { Kit } from '../../world/kit/kit';
import { MapSpec } from '../../world/map/spec';
import type { Builder } from '../../world/map/office/build';
import { OfficeDoors } from '../../world/map/office/doors';
import { flipTable } from '../../world/map/office/props';
import { Objects } from '../../world/objects';
import { party, type Seat } from './sharedkit';
import { batchOf } from './pack';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Numbers on the wire: explosives 0 and 1 stand 4 m apart (a chain), 2 is far off. Props: 0 pane, 1 copier, 2 chair, 3 monitor. */
function layout(physics: Range['physics']): MapSpec {
  const spec = new MapSpec();
  spec.reactor = null;
  spec.explosives.push({ kind: 'barrel', pos: V(0, 0, -10) }, { kind: 'barrel', pos: V(4, 0, -10) }, { kind: 'barrel', pos: V(60, 0, 0) });
  spec.facings.push({ axis: 'z', sign: 1, at: 30, u0: 0, u1: 12, v0: 0, v1: 4, kind: 'plaster', backing: 'block', tint: [1, 1, 1] });
  // A table: two legs, and a top in two halves that needs both.
  const kit = new Kit(physics), set = spec.furniture;
  kit.push(20, 0, 5);
  set.item(kit, {}, () => {
    const box = (x: number, y: number, hx: number, hy: number) => () => kit.geo.use('plaster').box(x, y, 0, hx, hy, 0.4);
    const legs = [-1, 1].map(s => set.part({ stuff: 'metal', solid: true }, box(s * 0.7, 0.35, 0.05, 0.35)));
    for (const s of [1, -1]) set.part({ stuff: 'board', on: legs, need: 2, solid: true }, box(s * 0.4, 0.72, 0.4, 0.02));
    kit.collide(0, 0.37, 0, 0.8, 0.37, 0.4);
  });
  kit.pop();
  // One to throw over, a quarter turned.
  flipTable({ k: kit, get g() { return kit.geo; }, spec } as unknown as Builder, 40, 0, 40, Math.PI / 2, 'folding');
  spec.breakable('pane', 10, 1.5, -5, 0, 2, 2);
  spec.breakable('copier', -20, 0, -20);
  spec.breakable('chair', 10, 0, 5);
  spec.breakable('monitor', 14, 0.8, 5);
  return spec;
}

interface Side { r: Range; ctx: Ctx; objects: Objects; booms: { source: string; by: string | null }[]; hurt: { amount: number; allowed: boolean }[]; seat: Seat }

async function side(): Promise<Omit<Side, 'seat'>> {
  const r = await makeRange();
  r.reset();
  const ctx = r.ctx;
  const objects = new Objects(ctx, layout(r.physics), { rng: Math.random } as unknown as Kit, () => new THREE.MeshBasicMaterial());
  objects.walls.attach(null);
  objects.props.attach(null);
  objects.tables!.attach(null);
  // The floor it stands on.
  r.physics.addStaticBox(V(40, -0.25, 40), V(6, 0.25, 6), null, 'concrete');
  r.physics.flushQueries();
  (ctx as unknown as { world: unknown }).world = { objects, playerSpawns: [{ position: V(0, 0, 0), yaw: 0 }] };
  (ctx as unknown as { hud: unknown }).hud = { hitMarker() {}, feed() {}, follow: () => () => {}, callout() {}, marker: () => () => {} };
  (ctx as unknown as { waves: unknown }).waves = { wave: 1, phase: 'spawning', nextWaveIn: 0 };
  const booms: Side['booms'] = [];
  const hurt: Side['hurt'] = [];
  ctx.events.on('world:explosion', e => booms.push({ source: e.source, by: ctx.coop?.world?.crediting ?? null }));
  r.player.takeDamage = (d: PlayerDamage) => { hurt.push({ amount: d.amount, allowed: ctx.coop?.world?.allowsLocalDamage(d) ?? true }); };
  // Nobody stands near anything unless a test puts them there.
  r.player.position.set(0, 0, 200);
  r.player.eye.set(0, 1.6, 200);
  return { r, ctx, objects, booms, hurt };
}

async function table(guests = 2, begin = true, office = false) {
  // Initialize Rapier worlds in sequence so simultaneous WASM startup cannot alias collider handles.
  const sides: Omit<Side, 'seat'>[] = [];
  for (let i = 0; i <= guests; i++) sides.push(await side());
  if (office) for (const s of sides) {
    s.objects.doors = new OfficeDoors(s.ctx, s.objects.walls.debris);
    s.r.physics.flushQueries();
  }
  const game = party(guests, begin, sides.map(s => s.ctx));
  game.build();
  const all = [game.host, ...game.guests].map((seat, i) => ({ ...sides[i]!, seat })) as Side[];
  /** Frames of every game: its clock, its world objects, its combat, then its co-op world, then the wire. */
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      vi.advanceTimersByTime(1000 / 60);
      for (const s of all) {
        s.ctx.time.tick(1 / 60);
        s.objects.update();
        s.r.combat.update();
        if ((s.seat.world as unknown as { w: { ready: boolean } }).w.ready) (s.seat.world as unknown as { props: { update(now: number): void } }).props.update(performance.now());
      }
      game.relay.flush();
    }
  };
  return { game, all, run, host: all[0]!, a: all[1]!, b: all[2]! };
}

/** The collider a round from above would hit at (x, z). */
const under = (s: Side, x: number, z: number, y = 6) => s.r.physics.raycast(V(x, y, z), V(0, -1, 0), 20)!.collider;
const shoot = (s: Side, x: number, z: number, amount = 500, y = 6) => s.objects.damageExplosive(under(s, x, z, y), amount, 'smg');
const alive = (s: Side) => s.objects.explosives.map(e => e.alive);
const whole = (s: Side) => s.objects.props.props.map(p => p.alive);
const stand = (s: Side, x: number, z: number) => { s.r.player.position.set(x, 0, z); s.r.player.eye.set(x, 1.6, z); };

describe('barrels and props are one world in co-op', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); vi.spyOn(console, 'info').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('shows the same holes in the walls on every screen, and to a guest who arrives late', async () => {
    const { game, all, run, a, host } = await table();
    const hole = (s: Side, x: number) => s.objects.facing.bare(V(x, 1.5, 30));
    for (let i = 0; i < 3; i++) a.objects.facing.hit(V(2, 1.5, 30), 60);
    host.objects.facing.hit(V(6, 1.5, 30), 160);
    run(0.6);
    for (const s of all) { expect(hole(s, 2)).toBe('block'); expect(hole(s, 6)).toBe('block'); }
    // A guest's stray damage goes when the host sends its whole state.
    a.objects.facing.tracking = false;
    a.objects.facing.hit(V(10, 1.5, 30), 160);
    (host.seat.world as unknown as { props: { catchUp(id: string): void } }).props.catchUp(a.seat.lobby.you);
    run(0.2);
    expect(hole(a, 10)).toBeNull();
    expect(a.objects.facing.state().sort()).toEqual(host.objects.facing.state().sort());
    game.dispose();
  });

  it('takes the same furniture apart on every screen, and hands a late guest the wreck of it', async () => {
    const { game, all, run, a, b, host } = await table();
    // Still tumbling (3) or lying (4) is each screen's own business.
    const states = (s: Side) => s.objects.props.parts.parts.map(p => p.state === 4 ? 3 : p.state);
    // A guest's rounds: its own table goes at once, the host's a moment later, the other guest's when the host says so.
    a.r.player.position.set(20, 0, 8);
    a.objects.damageExplosive(under(a, 20.4, 5), 100, 'smg', V(20.4, 0.74, 5));
    expect(states(a)[2]).toBeGreaterThan(1);
    expect(states(host)[2]).toBe(0);
    run(0.6);
    for (const s of all) { expect(states(s)[2]).toBeGreaterThan(1); expect(states(s)[1]).toBe(0); }
    // The host brings the rest down by a leg.
    host.objects.props.parts.hitById(0, 200, V(20, 1, 8));
    run(0.6);
    expect(states(b)).toEqual(states(host));
    b.objects.props.parts.adopt([]);
    (host.seat.world as unknown as { props: { catchUp(id: string): void } }).props.catchUp(b.seat.lobby.you);
    run(0.2);
    expect(states(b)).toEqual(states(host));
    game.dispose();
  });

  it('throws the same table over on every screen, wears it down by everybody\'s rounds, and hands a late guest what is left', async () => {
    const { game, all, run, a, b, host } = await table();
    const flips: string[] = [];
    for (const [i, s] of all.entries()) for (const what of ['table:flipped', 'table:broken'] as const) s.ctx.events.on(what, e => flips.push(`${i} ${what} ${e.table.state}`));
    // A look along the floor from the west, at the boxes as they are now.
    const look = (s: Side) => { s.r.physics.flushQueries(); return s.r.physics.raycast(V(36, 0.5, 40.2), V(1, 0, 0), 9); };
    const t = (s: Side) => s.objects.tables!.list[0]!, off = (s: Side) => t(s).item.parts.map(p => p.state > 1);
    // Only the host's men throw one over.
    expect(a.objects.tables!.flip(t(a), V(41, 0, 40))).toBe(false);
    run(0.1);
    expect(all.map(s => t(s).state)).toEqual(['standing', 'standing', 'standing']);
    expect(host.objects.tables!.flip(t(host), V(41, 0, 40))).toBe(true);
    run(1.4);
    for (const s of all) {
      expect(t(s).state).toBe('down');
      expect(t(s).facing.x).toBeCloseTo(-1);
      expect(t(s).wallAt.distanceTo(t(host).wallAt)).toBeLessThan(1e-4);
      expect(t(s).shelter.length).toBe(2);
      // The same wall on every screen, 1.2 m west of where it stood.
      const hit = look(s)!;
      expect(hit.collider!.handle).toBe(t(s).wall.handle);
      expect(hit.point.x).toBeCloseTo(40 - t(s).reach, 1);
    }
    expect(flips.sort()).toEqual(['0 table:flipped falling', '1 table:flipped falling', '2 table:flipped falling']);
    // A guest's rounds: his own screen waits for the host, whose boards go; the count is the host's.
    stand(a, 36, 40);
    const shoot1 = (s: Side) => { const hit = look(s)!; s.objects.damageExplosive(hit.collider, 60, 'smg', hit.point); };
    shoot1(a);
    expect(off(a).some(Boolean)).toBe(false);
    run(0.4);
    expect(off(host).filter(Boolean).length).toBe(1);
    for (const s of all) expect(off(s)).toEqual(off(host));
    // A guest who comes now finds it lying there, short of that board, and says nothing about it.
    flips.length = 0;
    b.objects.tables!.reset(); b.objects.props.reset();
    expect(t(b).state).toBe('standing');
    (host.seat.world as unknown as { props: { catchUp(id: string): void } }).props.catchUp(b.seat.lobby.you);
    run(0.3);
    expect([t(b).state, t(b).side, off(b)]).toEqual(['down', t(host).side, off(host)]);
    expect(look(b)!.collider!.handle).toBe(t(b).wall.handle);
    expect(flips).toEqual([]);
    for (let i = 0; i < 7; i++) shoot1(a);
    run(0.6);
    for (const s of all) {
      expect(t(s).state).toBe('broken');
      expect(off(s).every(Boolean)).toBe(true);
      expect(look(s)).toBeNull();
    }
    expect(flips.sort()).toEqual(['0 table:broken broken', '1 table:broken broken', '2 table:broken broken']);
    // Late again: in pieces, and nothing to hide behind. A row of nonsense changes nothing.
    b.objects.tables!.reset(); b.objects.props.reset();
    (host.seat.world as unknown as { props: { catchUp(id: string): void } }).props.catchUp(b.seat.lobby.you);
    run(0.3);
    expect([t(b).state, off(b).every(Boolean)]).toEqual(['broken', true]);
    for (const row of [[], [9, 1, 1], [0, 1]]) b.objects.tables!.adopt(row);
    // The host's map is put back: so is a guest's, on the host's next word.
    host.objects.resetProps();
    (host.seat.world as unknown as { props: { catchUp(id: string): void } }).props.catchUp(b.seat.lobby.you);
    run(0.3);
    expect([t(b).state, off(b).some(Boolean)]).toEqual(['standing', false]);
    expect(look(b)!.collider!.handle).toBe(t(b).box.handle);
    game.dispose();
  });

  it('shares door motion and missing sections between a host and two guests', async () => {
    const { game, all, run, a, host } = await table(2, true, true);
    const state = (s: Side) => s.objects.doors!.doors[1]!.state();
    stand(a, -9, -4.8);
    run(0.1);
    const hit = a.r.physics.raycast(a.r.player.eye, V(0, 0, -1), 2)!;
    a.objects.damageExplosive(hit.collider, 28, 'smg', hit.point);
    run(0.15);
    expect(state(host).slice(2, 4)).not.toEqual([-1, -1]);
    for (const s of all) expect(state(s)).toEqual(state(host));
    host.objects.doors!.hostRequest(1, 0, hit.point, a.r.player.position, 1, 'use');
    run(0.4);
    for (const s of all) expect(s.objects.doors!.doors[1]!.swing).toBe(-1);
    host.objects.damageExplosivesInRadius(hit.point, 3, 200, 'rocket');
    run(0.2);
    for (const s of all) expect(state(s).slice(2, 4)).toEqual([0, 0]);
    game.dispose();
  });

  it('replicates the broken latch, rebound and grain cuts, including a silent catch-up', async () => {
    const { game, all, run, a, host, b } = await table(2, true, true);
    stand(a, -9.2, -4.6);
    run(0.1);
    const hit = a.r.physics.raycast(a.r.player.eye, V(0, 0, -1), 2)!;
    a.objects.damageExplosive(hit.collider, 25, 'kick', hit.point);
    run(0.18);
    const door = (s: Side) => s.objects.doors!.doors[1]!;
    expect(door(host).leaves[0]!.speed).toBeGreaterThan(0);
    for (const s of all) {
      const l = door(s).leaves[0]!;
      expect(s.r.record.sounds.filter(id => id === 'door_kick')).toHaveLength(1);
      expect(s.r.record.sounds.filter(id => id === 'door_stop')).toHaveLength(1);
      expect(l.live[l.latch]).toBe(0);
      expect(l.live).toEqual(door(host).leaves[0]!.live);
      expect(l.angle).toBeCloseTo(door(host).leaves[0]!.angle, 1);
    }
    b.objects.doors!.reset();
    const sounds = b.r.record.sounds.length;
    b.objects.doors!.adopt(door(host).state(), true);
    expect(b.r.record.sounds).toHaveLength(sounds);
    expect(door(b).leaves[0]!.speed).toBeCloseTo(door(host).leaves[0]!.speed, 2);
    expect(door(b).leaves[0]!.angle).toBeCloseTo(door(host).leaves[0]!.angle, 2);
    expect((b.objects.doors!.mesh.getObjectByName('Door • splinters') as THREE.InstancedMesh).count).toBe(0);
    run(2);
    for (const s of all) expect(door(s).leaves[0]!.angle).toBeCloseTo(door(host).leaves[0]!.angle, 2);
    game.dispose();
  });

  it('shares a dent, a torn hole, a crazed pane and a hatch thrown open, and a late joiner finds the holes', async () => {
    const { game, all, run, a, host, b } = await table(2, true, true);
    const doors = (s: Side) => s.objects.doors!, by = (make: string) => doors(host).doors.find(d => d.make === make)!.id;
    const shoot = (id: number, leaf: number, x: number, y: number, amount: number, n: number, source = 'smg') => {
      const l = doors(a).doors[id]!.leaves[leaf]!, at = V(x, y, 0.03).applyQuaternion(l.rotation).add(l.pivot);
      a.r.player.position.copy(at).add(V(0, -1.2, 1.5));
      for (let i = 0; i < n; i++) { a.objects.damageExplosive(l.collider, amount, source, at); run(0.05); }
    };
    const steel = by('steel'), pane = by('glass'), hatch = by('hatch');
    shoot(steel, 0, 0.5, 1.6, 25, 2);
    for (const s of all) {
      const l = doors(s).doors[steel]!.leaves[0]!;
      expect(l.whole, 'two rounds only dent it').toBe(true);
      expect(l.dents.length).toBe(1);
      expect(l.dents[0]!.depth).toBeCloseTo(doors(host).doors[steel]!.leaves[0]!.dents[0]!.depth, 5);
    }
    shoot(steel, 0, 0.5, 1.6, 25, 5);
    for (const s of all) { const l = doors(s).doors[steel]!.leaves[0]!; expect(l.count).toBeLessThan(l.live.length); expect([...l.live]).toEqual([...doors(host).doors[steel]!.leaves[0]!.live]); }
    shoot(pane, 0, 0.7, 1.4, 25, 2);
    for (const s of all) { const l = doors(s).doors[pane]!.leaves[0]!; expect(l.glazed).toBe(true); expect(l.crazes.length).toBe(2); }
    shoot(pane, 0, 0.7, 1.4, 25, 2);
    for (const s of all) { const l = doors(s).doors[pane]!.leaves[0]!; expect(l.glazed).toBe(false); expect(l.count).toBeGreaterThan(0); }
    const lid = doors(host).doors[hatch]!;
    a.r.player.position.copy(lid.center).add(V(0, -2.5, 0.3));
    doors(host).hostRequest(hatch, 0, lid.center, a.r.player.position, 1, 'use');
    run(1.6);
    for (const s of all) expect(doors(s).doors[hatch]!.leaves[0]!.angle, 'thrown over onto the car').toBeGreaterThan(2);
    doors(b).reset();
    for (const d of doors(host).doors) doors(b).adopt(d.state(), true);
    expect(doors(b).doors[steel]!.leaves[0]!.count).toBe(doors(host).doors[steel]!.leaves[0]!.count);
    expect(doors(b).doors[pane]!.leaves[0]!.glazed).toBe(false);
    expect(doors(b).doors[hatch]!.leaves[0]!.angle).toBeGreaterThan(2);
    game.dispose();
  });

  it("the host's barrel goes off once, on every screen; only the host's copy hurts the enemies; the chain is the host's", async () => {
    const { game, all, run, host, a, b } = await table();
    for (const s of all) s.r.enemies.add(1, -10);
    shoot(host, 0, -10);
    game.relay.flush();
    // Barrel 0 is gone everywhere at once; its neighbour follows a beat later, on the host's word; the far one stands.
    expect(all.map(s => alive(s)[0])).toEqual([false, false, false]);
    run(0.5);
    expect(all.map(alive)).toEqual(Array(3).fill([false, false, true]));
    // Two blasts on the host. None counted on a guest: its copy is a picture.
    expect([host, a, b].map(s => s.booms.length)).toEqual([2, 0, 0]);
    expect(host.r.enemies.alive[0]!).toHaveProperty('hits.length', 2);
    expect(a.r.enemies.alive[0]!).toHaveProperty('hits.length', 0);
    // Each screen drew both explosions itself.
    expect(all.map(s => s.r.record.sounds.filter(id => id === 'explosion_barrel').length)).toEqual([2, 2, 2]);
    game.dispose();
  });

  it("a guest's shot sets it off at once on its own screen, once on the host as that guest's doing, and every player in reach is hurt", async () => {
    const { game, run, host, a, b } = await table();
    host.r.enemies.add(1, -10);
    a.r.enemies.add(1, -10);
    // The shooter stands 3 m from the barrel, the host 4 m, the other guest far away.
    stand(a, 0, -7); stand(host, 0, -14);
    shoot(a, 0, -10);
    expect(alive(a)[0]).toBe(false);
    expect(alive(host)[0]).toBe(true);
    run(0.1);
    expect([host, a, b].map(s => alive(s)[0])).toEqual([false, false, false]);
    // One blast, on the host, credited to the guest who shot (the chain after it too).
    run(0.5);
    expect(host.booms.map(x => x.by)).toEqual([game.guests[0]!.lobby.you, game.guests[0]!.lobby.you]);
    expect(a.booms).toHaveLength(0);
    // The guest's own copy of the enemy took nothing from here: no second helping through a claim.
    expect(a.r.enemies.alive[0]!).toHaveProperty('hits.length', 0);
    expect(host.r.enemies.alive[0]!).toHaveProperty('hits.length', 2);
    // The shooter is hurt by the barrel it shot, on its own screen, and that damage is let through; so is the host.
    expect(a.hurt.length).toBeGreaterThan(0);
    expect(a.hurt.every(h => h.allowed && h.amount > 0)).toBe(true);
    expect(host.hurt.length).toBeGreaterThan(0);
    expect(b.hurt).toHaveLength(0);
    game.dispose();
  });

  it('a window broken by any player is broken for all, and its way through is open on every screen', async () => {
    const { game, all, run, host, a, b } = await table();
    const blocked = (s: Side) => s.r.physics.raycast(V(10, 1.5, -8), V(0, 0, 1), 6) !== null;
    expect(all.map(blocked)).toEqual([true, true, true]);
    // A guest's round through the pane: gone at once for the shooter.
    const hit = a.r.physics.raycast(V(10.7, 1.8, -8), V(0, 0, 1), 6)!;
    const glassBreak = vi.fn();
    const fx = a.ctx.fx;
    a.ctx.fx = { ...fx, glassBreak };
    a.objects.damageExplosive(hit.collider, 20, 'smg', hit.point);
    a.ctx.fx = fx;
    expect(glassBreak).toHaveBeenCalledWith(V(10, 1.5, -5), expect.anything(), expect.anything(), hit.point);
    expect(whole(a)[0]).toBe(false);
    run(0.1);
    for (const s of all) s.r.physics.flushQueries();
    expect(all.map(s => whole(s)[0])).toEqual([false, false, false]);
    expect(all.map(blocked)).toEqual([false, false, false]);
    // The host's blast takes the monitor: on every screen.
    host.objects.damageExplosivesInRadius(V(14, 1, 5), 3, 200, 'rocket');
    run(0.1);
    expect(all.map(s => whole(s)[3])).toEqual([false, false, false]);
    // A guest's blast takes the copier, which goes up: the host's copy does the damage, each screen draws it.
    b.objects.damageExplosivesInRadius(V(-20, 0.5, -20), 4, 400, 'rocket');
    expect(whole(b)[1]).toBe(false);
    run(0.1);
    expect(all.map(s => whole(s)[1])).toEqual([false, false, false]);
    expect(host.booms.map(x => x.by)).toEqual([game.guests[1]!.lobby.you]);
    expect(b.booms).toHaveLength(0);
    game.dispose();
  });

  it('sends a real opening to both the host and a late joiner, then drops the remaining glass', async () => {
    const { game, all, run, host, a, b } = await table(2, false);
    a.seat.world.begin();
    game.relay.flush();
    const shot = (s: Side, x: number) => s.r.physics.raycast(V(x, 1.6, -8), V(0, 0, 1), 6);
    const hit = shot(a, 10.15)!;
    a.objects.damageExplosive(hit.collider, 25, 'smg', hit.point);
    expect(shot(a, 10.15)).toBeNull();
    expect(shot(a, 10.75)!.collider).toBe(hit.collider);
    run(0.15);
    expect(shot(host, 10.15)).toBeNull();
    expect(shot(b, 10.15)).not.toBeNull();
    b.seat.world.begin();
    game.relay.flush();
    expect(all.map(s => s.r.record.sounds.filter(id => id === 'glass_break').length)).toEqual([1, 1, 0]);
    for (const s of all) {
      expect(shot(s, 10.15)).toBeNull();
      expect(s.objects.isBreakableGlass(shot(s, 10.75)!.collider)).toBe(true);
      expect(whole(s)[0]).toBe(true);
    }
    const second = shot(b, 9.85)!;
    b.objects.damageExplosive(second.collider, 25, 'smg', second.point);
    run(0.15);
    for (const s of all) {
      s.r.physics.flushQueries();
      expect(shot(s, 10.75)).toBeNull();
      expect(s.objects.props.glassHoles()).toEqual([]);
    }
    game.dispose();
  });

  it('restores the solid collider after a rejected puncture', async () => {
    const { game, run, a } = await table();
    const ray = () => a.r.physics.raycast(V(10, 1.5, -8), V(0, 0, 1), 6);
    a.r.player.position.set(0, 0, 900);
    const hit = ray()!;
    a.objects.damageExplosive(hit.collider, 25, 'smg', hit.point);
    expect(ray()).toBeNull();
    run(3.5);
    expect(ray()!.collider).toBe(hit.collider);
    expect(a.objects.props.glassHoles()).toEqual([]);
    game.dispose();
  });

  it('resets the damaged pane and lets a shotgun blow the fresh pane out in one hit', async () => {
    const { game, host } = await table(1);
    const ray = () => host.r.physics.raycast(V(10, 1.5, -8), V(0, 0, 1), 6);
    const first = ray()!;
    host.objects.damageExplosive(first.collider, 25, 'smg', first.point);
    expect(ray()).toBeNull();
    const damaged = host.objects.props.props[0]!.pierced!.mesh;
    host.objects.props.reset();
    host.r.physics.flushQueries();
    expect(damaged.parent).toBeNull();
    const second = ray()!;
    host.objects.damageExplosive(second.collider, 25, 'shotgun', second.point);
    expect(whole(host)[0]).toBe(false);
    expect(host.objects.props.glassHoles()).toEqual([]);
    game.dispose();
  });

  it('a guess the host does not confirm is put right: the thing stands again', async () => {
    const { game, run, host, a } = await table();
    // The guest's body is half a kilometre from the pane on the host's screen: the host refuses the hit.
    a.r.player.position.set(0, 0, 900);
    a.objects.damageExplosive(a.r.physics.raycast(V(10, 1.5, -8), V(0, 0, 1), 6)!.collider, 20, 'smg');
    expect(whole(a)[0]).toBe(false);
    run(0.2);
    expect(whole(host)[0]).toBe(true);
    expect(game.host.world.propStats.refused).toBe(1);
    run(3);
    expect(game.guests[0]!.world.propStats.asks).toBe(1);
    expect(whole(a)[0]).toBe(true);
    a.r.physics.flushQueries();
    expect(a.r.physics.raycast(V(10, 1.5, -8), V(0, 0, 1), 6)).not.toBeNull();
    game.dispose();
  });

  it('a late guest finds the world as broken as it is, with the chairs where they came to rest', async () => {
    const { game, all, run, host, a, b } = await table(2, false);
    shoot(host, 0, -10);
    host.objects.damageExplosive(host.r.physics.raycast(V(10, 1.5, -8), V(0, 0, 1), 6)!.collider, 20, 'smg');
    // A hit throws the chair; it comes to rest somewhere else.
    host.objects.damageExplosive(under(host, 10, 5, 3), 10, 'smg');
    for (let i = 0; i < 60 * 7; i++) { host.r.physics.step(1 / 60); host.ctx.time.tick(1 / 60); host.objects.update(); host.r.combat.update(); }
    const chair = host.objects.props.props[2]!;
    expect(chair.p.distanceTo(V(10, 0, 5))).toBeGreaterThan(0.2);
    // All of that went out while the guests' worlds were not up: dropped on their floor.
    game.relay.flush();
    expect(alive(a)).toEqual([true, true, true]);
    game.guests[0]!.world.begin();
    game.relay.flush();
    expect(alive(a)).toEqual(alive(host));
    expect(whole(a)).toEqual(whole(host));
    expect(a.objects.props.props[2]!.p.distanceTo(chair.p)).toBeLessThan(0.01);
    // No explosion was drawn or felt for what happened before it came.
    expect(a.r.record.sounds.filter(id => id === 'explosion_barrel')).toHaveLength(0);
    expect(a.hurt).toHaveLength(0);
    // The other guest, later still, and asked twice.
    game.guests[1]!.world.begin(); game.guests[1]!.world.begin();
    game.relay.flush();
    expect(alive(b)).toEqual(alive(host));
    expect(whole(b)).toEqual(whole(host));
    run(0.1);
    expect(all.map(alive)).toEqual(Array(3).fill(alive(host)));
    game.dispose();
  });

  it('a chair flies and comes to rest on the host, and every guest ends with it in the same place', async () => {
    const { game, all, run, host, a, b } = await table();
    // A guest shoots the chair: nothing moves there until the host says so.
    a.objects.damageExplosive(under(a, 10, 5, 3), 10, 'smg');
    expect(a.objects.props.props[2]!.body).toBeNull();
    run(0.1);
    expect(all.map(s => s.objects.props.props[2]!.body !== null)).toEqual([true, true, true]);
    for (let i = 0; i < 60 * 7; i++) { for (const s of all) s.r.physics.step(1 / 60); run(1 / 60); }
    const rest = host.objects.props.props[2]!.p;
    expect(rest.distanceTo(V(10, 0, 5))).toBeGreaterThan(0.2);
    expect([a, b].map(s => s.objects.props.props[2]!.p.distanceTo(rest) < 0.01)).toEqual([true, true]);
    expect(all.map(s => s.objects.props.props[2]!.body)).toEqual([null, null, null]);
    game.dispose();
  });

  it('a running guest moves a chair immediately, with one kick on each screen and no damage', async () => {
    const { game, all, run, a } = await table();
    const chair = (s: Side) => s.objects.props.props[2]!;
    stand(a, 10, 6);
    const hp = chair(a).hp;
    expect(a.objects.bumpProp(chair(a).collider, V(0, 0, -10), false)).toBe(true);
    expect(chair(a).body).not.toBeNull();
    expect(chair(a).collider).toBeNull();
    run(0.15);
    for (const s of all) {
      expect(chair(s).body!.linvel().z).toBeCloseTo(-5.2);
      expect(chair(s).hp).toBe(hp);
      expect(s.r.record.sounds.filter(id => id === 'body_thud')).toHaveLength(1);
    }
    expect(game.relay.sent('prop').filter(p => p.op === 'bump')).toHaveLength(1);
    expect(game.relay.sent('prop').filter(p => p.op === 'knock')).toHaveLength(game.guests.length);
    run(3);
    expect(a.seat.world.propStats.asks).toBe(0);
    game.dispose();
  });

  it('a guest rush breaks a monitor, while a run and a remote bump on a copier do nothing', async () => {
    const { game, all, run, a } = await table();
    stand(a, 14, 5.8);
    const monitor = a.objects.props.props[3]!;
    expect(a.objects.bumpProp(monitor.collider, V(0, 0, -10), false)).toBe(false);
    expect(a.objects.bumpProp(monitor.collider, V(0, 0, -22), true)).toBe(true);
    expect(monitor.alive).toBe(false);
    run(0.15);
    expect(all.every(s => !whole(s)[3])).toBe(true);
    stand(a, -20, -19);
    game.guests[0]!.room.channel('action').send(batchOf('shared-test', [
      { t: 'prop', op: 'bump', id: 1, rush: true, v: [0, 0, -24] },
    ]));
    run(0.15);
    expect(all.every(s => whole(s)[1])).toBe(true);
    game.dispose();
  });

  it('restores a refused chair prediction and its collider from a sparse snapshot', async () => {
    const { game, run, a, host } = await table(1);
    const chair = a.objects.props.props[2]!;
    expect(a.objects.bumpProp(chair.collider, V(0, 0, -20), true)).toBe(true);
    run(0.15);
    expect(host.objects.props.props[2]!.body).toBeNull();
    expect(host.seat.world.propStats.refused).toBe(1);
    run(3);
    expect(chair.body).toBeNull();
    expect(chair.collider).not.toBeNull();
    expect(chair.p.toArray()).toEqual([10, 0, 5]);
    game.dispose();
  });

  it('structural glass opens once on every screen, with a silent late join and no intact falling sheet', async () => {
    const { game, all, run, host, a, b } = await table(2, false);
    const add = (s: Side) => s.objects.destruction.addCluster({
      id: 'test-glass', kind: 'storefront', batched: true, nodes: [
        { id: 'pane', pos: [10, 1.4, 25], half: [8, 1.4, 0.03], lazyFracture: true, mat: 'glass', hp: 15, tier: 0, anchored: true, kind: 'wall' },
      ],
    }).nodes[0]!;
    const nodes = all.map(add);
    a.seat.world.begin();
    game.relay.flush();
    stand(a, 17.8, 26);
    const glassBreak = vi.fn();
    const fx = a.ctx.fx;
    a.ctx.fx = { ...fx, glassBreak };
    expect(a.objects.shatterGlass(nodes[1]!.staticCollider, V(17.8, 1, 25), 'player_rush', 0.6)).toBe(true);
    a.ctx.fx = fx;
    expect(glassBreak).toHaveBeenCalledWith(V(10, 1.4, 25), expect.anything(), expect.anything(), V(17.8, 1, 25));
    expect(nodes[1]!.staticCollider).toBeNull();
    expect(nodes[0]!.staticCollider).not.toBeNull();
    run(0.2);
    expect(nodes[0]!.staticCollider).toBeNull();
    expect(host.objects.destruction.activeDynamicBodies).toBe(0);
    expect(nodes[2]!.staticCollider).not.toBeNull();
    b.seat.world.begin();
    game.relay.flush();
    expect(nodes.every(n => n.staticCollider === null)).toBe(true);
    expect(all.map(s => s.r.record.sounds.filter(id => id === 'glass_break').length)).toEqual([1, 1, 0]);
    game.dispose();
  });

  it('opens a hole in a batched skylight, then clears the remainder on a slam', async () => {
    const { game, all, run, a, host } = await table();
    const nodes = all.map(s => s.objects.destruction.addCluster({
      id: 'pierced-skylight', kind: 'test', batched: true, nodes: [
        { id: 'roof', pos: [10, 4, 7], half: [2, 0.03, 1], mat: 'glass', hp: 15, tier: 0, anchored: true, kind: 'slab' },
      ],
    }).nodes[0]!);
    for (const s of all) s.r.physics.flushQueries();
    const above = (s: Side, x: number) => s.r.physics.raycast(V(x, 6, 7), V(0, -1, 0), 3);
    const at = above(a, 10.45)!;
    a.objects.damageExplosive(at.collider, 25, 'smg', at.point);
    run(0.15);
    for (const s of all) {
      expect(above(s, 10.45)).toBeNull();
      expect(above(s, 9)!.surface).toBe('glass');
      expect(s.objects.destruction.brokenPanes()).toEqual([]);
      expect(s.objects.destruction.glassHoles()).toHaveLength(1);
    }
    expect(host.objects.shatterGlass(nodes[0]!.staticCollider, V(9, 4, 7), 'slam')).toBe(true);
    run(0.15);
    expect(nodes.every(node => !node.staticCollider && !node.pierced && node.state === 'gone')).toBe(true);
    game.dispose();
  });

  it('combines hits from different players on a large pane and never makes a second break', async () => {
    const { game, all, run, a, b } = await table();
    const nodes = all.map(s => s.objects.destruction.addCluster({
      id: 'storefront', kind: 'storefront', batched: true, nodes: [
        { id: 'glass', pos: [10, 1.4, 25], half: [8, 1.4, 0.03], lazyFracture: true, mat: 'glass', hp: 15, tier: 0, anchored: true, kind: 'wall' },
      ],
    }).nodes[0]!);
    const at = V(17, 1, 25);
    a.objects.damageExplosive(nodes[1]!.staticCollider, 6, 'smg', at);
    run(0.2);
    expect(nodes[0]!.hp).toBeGreaterThan(0);
    expect(nodes[0]!.hp).toBeLessThan(15);
    b.objects.damageExplosive(nodes[2]!.staticCollider, 6, 'smg', at);
    run(0.2);
    expect(nodes.every(n => n.state === 'gone' && !n.staticCollider)).toBe(true);
    expect(all.map(s => s.r.record.sounds.filter(id => id === 'glass_break').length)).toEqual([1, 1, 1]);
    game.dispose();
  });

  it('shares panes from overlapping guest blasts without relaying each shard or damaging distant glass', async () => {
    const { game, all, run, a, b } = await table();
    const rows = all.map(s => s.objects.destruction.addCluster({
      id: 'windows', kind: 'storefront', batched: true,
      nodes: [0, 2, 20].map(x => ({
        id: 'pane-' + x, pos: [x, 1, 25], half: [0.95, 1, 0.03], mat: 'glass', hp: 15, tier: 0, anchored: true, kind: 'wall',
      })),
    }).nodes);
    a.objects.damageExplosivesInRadius(V(1, 1, 26), 3, 100, 'grenade');
    b.objects.damageExplosivesInRadius(V(1, 1, 24), 3, 100, 'grenade');
    expect(rows[0]![0]!.staticCollider).not.toBeNull();
    expect(rows[1]![0]!.staticCollider).toBeNull();
    run(3);
    for (const row of rows) expect(row.map(n => n.state)).toEqual(['gone', 'gone', 'intact']);
    expect(all.map(s => s.r.record.sounds.filter(id => id === 'glass_break').length)).toEqual([2, 2, 2]);
    expect(game.relay.sent('prop').filter(p => p.op === 'pane')).toHaveLength(2);
    expect(a.seat.world.propStats.asks + b.seat.world.propStats.asks).toBe(0);
    game.dispose();
  });

  it('rebuilds Badlands for both guests and drops glass breaks queued before the reset', async () => {
    const { game, all, run, host, a } = await table();
    for (const s of all) {
      Object.assign(s.seat.session, { match: { ...s.seat.session.match, mode: 'badlands' } });
      s.objects.destruction.addCluster({
        id: 'hall', tag: 'hall', kind: 'freightHall', nodes: [0, 1].map(i => ({
          id: 'pane-' + i, pos: [10 + i * 3, 2, 7], half: [1, 1, 0.03], mat: 'glass', hp: 15, tier: 0, anchored: true, kind: 'wall',
        })),
      });
    }
    const pane = (s: Side, i: number) => s.objects.destruction.getCluster('hall')!.getNode('pane-' + i)!;
    host.objects.shatterGlass(pane(host, 0).staticCollider, V(10, 2, 7));
    run(0.1);
    expect(all.every(s => !pane(s, 0).staticCollider)).toBe(true);
    a.ctx.events.emit('badlands:structures_reset', {});
    run(0.1);
    expect(all.every(s => !pane(s, 0).staticCollider)).toBe(true);
    host.objects.shatterGlass(pane(host, 1).staticCollider, V(13, 2, 7));
    host.objects.reset();
    host.ctx.events.emit('badlands:structures_reset', {});
    run(0.2);
    for (const s of all) for (const i of [0, 1]) {
      expect(pane(s, i).state).toBe('intact');
      expect(pane(s, i).staticCollider).not.toBeNull();
    }
    game.dispose();
  });

  it('restores rejected structural glass after the host corrects a guest', async () => {
    const { game, all, run, a } = await table(1);
    const nodes = all.map(s => s.objects.destruction.addCluster({
      id: 'test-skylight', kind: 'skylight', batched: true, nodes: [
        { id: 'pane', pos: [10, 4, 7], half: [2, 0.03, 1], mat: 'glass', hp: 15, tier: 0, anchored: true, kind: 'slab' },
      ],
    }).nodes[0]!);
    expect(a.objects.shatterGlass(nodes[1]!.staticCollider, V(10, 4, 7), 'slam')).toBe(true);
    expect(nodes[1]!.staticCollider).toBeNull();
    run(3);
    expect(nodes.every(n => n.state === 'intact' && n.staticCollider)).toBe(true);
    a.r.physics.flushQueries();
    expect(a.objects.isBreakableGlass(under(a, 10, 7))).toBe(true);
    game.dispose();
  });

  it('a barrel comes back on the host and on every guest together, never on its own clock on a guest', async () => {
    const { game, all, run, host } = await table(1);
    shoot(host, 60, 0);
    run(0.1);
    expect(all.map(s => alive(s)[2])).toEqual([false, false]);
    // A guest's own clock would bring it back at 45 s; the host's player is 20 m away from it for longer.
    stand(host, 60, 10);
    run(47);
    expect(all.map(s => alive(s)[2])).toEqual([false, false]);
    stand(host, 0, 200);
    run(5);
    expect(all.map(s => alive(s)[2])).toEqual([true, true]);
    game.dispose();
  }, 60000);

  it("the map's machinery runs on the host's clock on every screen, and the reactor is in the host's state", async () => {
    const { game, all, run, host, a } = await table(2, false);
    // The host has been running for a while before the guests' worlds come up, as it always has.
    for (let i = 0; i < 60 * 30; i++) host.ctx.time.tick(1 / 60);
    host.objects.setReactorState('critical');
    game.guests[0]!.world.begin();
    run(0.1);
    expect(a.ctx.time.elapsed + a.objects.clockSkew).toBeCloseTo(host.ctx.time.elapsed, 1);
    expect(a.objects.reactorNow).toBe('critical');
    expect(host.objects.clockSkew).toBe(0);
    // It stays on it, and a change of the reactor reaches a guest within a frame or two.
    run(5);
    expect(a.ctx.time.elapsed + a.objects.clockSkew).toBeCloseTo(host.ctx.time.elapsed, 1);
    host.objects.setReactorState('stable');
    run(0.1);
    expect(a.objects.reactorNow).toBe('stable');
    expect(all).toHaveLength(3);
    game.dispose();
    expect(a.objects.clockSkew).toBe(0);
  });

  it('junk on the wire breaks nothing and throws nothing', async () => {
    const { game, all, run, host, a } = await table(1);
    const before = [alive(host), whole(host), alive(a), whole(a)];
    const junk: unknown[] = [
      { t: 'prop' }, { t: 'prop', op: 'hit' }, { t: 'prop', op: 'hit', set: 'q', id: 0, amount: 50, source: 'smg' },
      { t: 'prop', op: 'hit', set: 'x', id: 99, amount: 50, source: 'smg' }, { t: 'prop', op: 'hit', set: 'x', id: -1, amount: 50, source: 'smg' },
      { t: 'prop', op: 'hit', set: 'x', id: 0, amount: -5, source: 'smg' }, { t: 'prop', op: 'hit', set: 'x', id: 0, amount: NaN, source: 'smg' },
      { t: 'prop', op: 'hit', set: 'b', id: 0, amount: 50 }, { t: 'prop', op: 'blast', at: [0, 0], r: 5, amount: 50, source: 'x' },
      { t: 'prop', op: 'blast', at: [0, 0, -10], r: 5000, amount: 50, source: 'x' }, { t: 'prop', op: 'blast', at: [0, 0, 1e9], r: 5, amount: 50, source: 'x' },
      { t: 'prop', op: 'break', set: 'x', id: 0, source: 'smg' }, { t: 'prop', op: 'state', x: [0, 1, 2], b: [0, 1, 2, 3], chairs: [] }, { t: 'prop', op: 'restore', id: 0 },
    ];
    // From a guest: the host's world does not move (a guest cannot send the host's own words).
    for (const data of junk) game.guests[0]!.room.channel('action').send(batchOf('shared-test', [data]));
    run(0.2);
    expect([alive(host), whole(host)]).toEqual(before.slice(0, 2));
    // From the host: malformed words change nothing on the guest.
    for (const data of [{ t: 'prop', op: 'break' }, { t: 'prop', op: 'break', set: 'x', id: 'a' }, { t: 'prop', op: 'state', x: 'all', b: [] }, { t: 'prop', op: 'state', x: [1.5], b: [], chairs: [] },
      { t: 'prop', op: 'rest', id: 2, p: [0, 0], q: [0, 0, 0, 1] }, { t: 'prop', op: 'knock', id: 2, v: [1e9, 0, 0] }, { t: 'prop', op: 'state', x: [], b: [], chairs: [[2, [1, 2], [0, 0, 0, 1]]] }]) {
      game.host.room.channel('action').send(batchOf('shared-test', [data]));
    }
    run(0.2);
    expect([alive(a), whole(a)]).toEqual(before.slice(2));
    expect(all).toHaveLength(2);
    game.dispose();
  });
});

describe('solo, the barrels and props are as they were', () => {
  it('a barrel goes off on its own blast event, chains to its neighbour, and comes back by its own clock', async () => {
    const s = await side();
    s.r.enemies.add(1, -10);
    shoot(s as Side, 0, -10);
    expect(s.booms).toHaveLength(1);
    for (let i = 0; i < 40; i++) { s.ctx.time.tick(1 / 60); s.objects.update(); s.r.combat.update(); }
    expect(s.booms).toHaveLength(2);
    expect(alive(s as Side)).toEqual([false, false, true]);
    expect(s.r.enemies.alive[0]!).toHaveProperty('hits.length', 2);
    for (let i = 0; i < 60 * 46; i++) { s.ctx.time.tick(1 / 60); s.objects.update(); }
    expect(alive(s as Side)).toEqual([true, true, true]);
  });
});
