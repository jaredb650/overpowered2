/**
 * The spotter drone over the mocked transport, with the real drones on every side: the host flies it, each guest draws it where it
 * is and hears it lock, a guest's hits are the host's to count and that guest's to be paid for, and a late arrival sees it.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { SpotterDrones } from '../../enemies/outpost/spotter';
import type { Outpost } from '../../enemies/outpost';
import type { Soldier } from '../../enemies/outpost/soldier';
import { party } from './testkit';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Real drones over a flat floor at 0 with nothing on it, one radio man, and no router: it goes straight up. */
function drones(ctx: Ctx, hosting: boolean) {
  const award = vi.fn(), earn = vi.fn();
  const colliders: object[] = [];
  const floor = (o: THREE.Vector3, d: THREE.Vector3, far: number, _m: number, out: { point: THREE.Vector3; normal: THREE.Vector3; distance: number; collider: unknown }) => {
    if (d.y >= -1e-6 || o.y < 0) return false;
    const t = o.y / -d.y;
    if (t > far) return false;
    out.point.copy(o).addScaledVector(d, t); out.normal.set(0, 1, 0); out.distance = t; out.collider = null;
    return true;
  };
  Object.assign(ctx, {
    render: { scene: new THREE.Scene(), materials: { patch: (m: THREE.Material) => m }, highlight: vi.fn() },
    physics: { ...ctx.physics, raycast: vi.fn(() => null), raycastInto: floor, world: { removeCollider: vi.fn() },
      addStaticBox: vi.fn(() => { const c = { handle: colliders.length + 1, setTranslation: vi.fn(), setEnabled: vi.fn(), setCollisionGroups: vi.fn() }; colliders.push(c); return c; }) },
    audio: { play: vi.fn(), startLoop: vi.fn(() => null) },
  });
  Object.assign(ctx.world, { objects: { colliderHitHandler: null }, bounds: new THREE.Box3(V(-90, 0, -90), V(90, 30, 90)), pickupSpots: [], nav: { nearest: (p: THREE.Vector3, _m: number, o: THREE.Vector3) => { o.copy(p); return true; } } });
  Object.assign(ctx.hud, { hitMarker: vi.fn() });
  Object.assign(ctx.progression, { award });
  (ctx.contracts as unknown as { wallet: object }).wallet = { credits: 0, earn };
  (ctx.waves as { wave: number }).wave = 5;
  const e = { uid: 7, alive: true, yaw: 0, position: V(0, 0, 0), center: V(0, 1, 0), behaviours: [], thinkAt: 0, pressure: 0, stagger: 0, maim: { arms: 2 }, char: { anim: { setPosture: vi.fn() } } };
  const man = { e, fighting: true, surrendered: false, state: 'steady', sees: false, hitAt: -99, reloadUntil: 0, injuries: { concussed: () => false } } as unknown as Soldier;
  const squad = { radioman: man, members: [man], seenAt: -99, directed: false, eliteTeam: null, fighters: () => 1, adopt: vi.fn() };
  const outpost = {
    w: { ctx, get now() { return ctx.time.elapsed; }, player: { position: ctx.player.position, eye: ctx.player.eye, alive: true, ghost: false, mount: 'foot' } },
    squads: hosting ? [squad] : [], soldiers: hosting ? [man] : [], doors: [], waves: { wave: 5 }, isStealthMode: false, crowd: null, takeRoute: () => true,
    intel: { position: V(5, 1, 5), at: 0, seenAt: -99, report: vi.fn() }, comms: { say: vi.fn() }, routes: { find: () => false }, commander: null, platoon: null,
  } as unknown as Outpost;
  const spotter = new SpotterDrones(outpost);
  // `flies` asks for the soldier on the body, which this stand-in has no roster for.
  spotter.flies = s => s.e.alive;
  Object.assign(outpost, { spotter });
  (ctx.enemies as unknown as { outpost: unknown }).outpost = outpost;
  return { spotter, award, earn, e, squad };
}

function game(guests = 2) {
  const g = party(guests);
  const sides = [g.host, ...g.guests].map((side, i) => ({ ...side, ...drones(side.ctx, i === 0) }));
  // Nobody is looked for: these are about the wire.
  for (const s of sides) { s.spotter.gather = () => 0; s.player.position.set(3, 0, -5); }
  const step = (seconds = 0.05, dt = 0.05) => {
    for (let t = 0; t < seconds - 1e-6; t += dt) {
      vi.advanceTimersByTime(dt * 1000);
      for (const s of sides) Object.assign(s.ctx.time, { dt, elapsed: s.ctx.time.elapsed + dt, frame: s.ctx.time.frame + 1 });
      sides[0]!.spotter.update(dt, sides[0]!.ctx.time.elapsed);
      g.step();
    }
  };
  step();
  return { ...g, sides, host: sides[0]!, guests: sides.slice(1), step };
}
const up = (s: { spotter: SpotterDrones }) => s.spotter.all.find(d => d.alive) ?? null;

describe('the spotter drone on every screen', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  it('flies on every guest where the host has it, ten times a second, and only the host launches', () => {
    const g = game();
    expect(g.guests[0]!.spotter.launchNow()).toBe(false);
    expect(g.host.spotter.launchNow()).toBe(true);
    const before = g.hw.spotters.stats.sent;
    g.step(6);
    expect(g.hw.spotters.stats.sent - before).toBeGreaterThan(50);
    expect(g.hw.spotters.stats.sent - before).toBeLessThan(65);
    const d = up(g.host)!;
    expect(d.pos.y).toBeGreaterThan(10);
    for (const guest of g.guests) {
      const copy = up(guest)!;
      expect(copy.id).toBe(d.id);
      expect(copy.phase).toBe(d.phase);
      expect(copy.pos.distanceTo(d.pos)).toBeLessThan(1);
      expect(copy.rig.shown).toBe(true);
    }
    // It turns up with its lamp red on every screen as it finds somebody.
    d.show.lock = 1;
    d.show.found = true;
    d.phase = 'track';
    d.blindFor = 0;
    g.step(0.3);
    expect(up(g.guests[0]!)!.show.found).toBe(true);
    expect(up(g.guests[0]!)!.show.lock).toBeGreaterThan(0.8);
    g.dispose();
  });

  it('a guest\'s rounds: told to the host in one word a frame, counted there, and that guest alone is paid', () => {
    const g = game();
    g.host.spotter.launchNow();
    g.step(3);
    const [a, b] = g.guests as [typeof g.guests[0], typeof g.guests[0]];
    const copy = up(a)!;
    for (let i = 0; i < 8; i++) a.spotter.shot(copy.rig.collider!, copy.center, 2, 'shotgun');
    // Nothing is decided on the guest.
    expect(copy.phase).toBe('search');
    g.step(0.1);
    expect(g.relay.sent('spothit')).toHaveLength(1);
    expect(up(g.host)!.hp).toBe(24);
    a.spotter.shot(copy.rig.collider!, copy.center, 30, 'smg');
    g.step(0.3);
    expect(up(g.host)).toBeNull();
    expect(g.host.spotter.all[0]!.phase).toBe('fall');
    expect(a.award).toHaveBeenCalledWith(50, 'SPOTTER DRONE', undefined);
    expect(a.earn).toHaveBeenCalledWith(50);
    for (const other of [b, g.host]) expect(other!.award).not.toHaveBeenCalled();
    // It comes down on every screen, and lies there.
    g.step(4);
    for (const s of g.sides) {
      expect(s.spotter.all[0]!.phase).toBe('wreck');
      expect(s.spotter.all[0]!.pos.y).toBeLessThan(0.3);
    }
    g.dispose();
  });

  it('refuses nonsense, and a player who is down', () => {
    const g = game(1);
    g.host.spotter.launchNow();
    g.step(2);
    const d = up(g.host)!;
    for (const bad of [{ id: d.id, dmg: NaN }, { id: d.id, dmg: -5 }, { id: 99, dmg: 5 }, { id: 'x', dmg: 5 }, { id: d.id }]) g.sendFrom(0, { t: 'spothit', ...bad });
    g.step(0.1);
    expect(d.hp).toBe(40);
    expect(g.hw.spotters.stats.hitsRefused).toBe(5);
    g.dispose();
  });

  it('goes from every screen when it comes home, and when the run ends', () => {
    const g = game(1);
    g.host.spotter.launchNow();
    g.step(2);
    expect(up(g.guests[0]!)).not.toBeNull();
    g.host.spotter.reset();
    g.step(0.3);
    expect(up(g.guests[0]!)).toBeNull();
    expect(g.guests[0]!.spotter.all[0]!.rig.shown).toBe(false);
    // And the lane goes quiet.
    g.step(1);
    const sent = g.hw.spotters.stats.sent;
    g.step(1);
    expect(g.hw.spotters.stats.sent).toBe(sent);
    g.dispose();
  });

  it('a player who arrives late has it at once', () => {
    const g = game(2);
    g.host.spotter.launchNow();
    g.step(2);
    const late = g.guests[1]!;
    for (const d of late.spotter.all) d.off();
    (g.hw as unknown as { spotters: { catchUp(id: string): void } }).spotters.catchUp('guest-peer-2');
    g.relay.flush();
    expect(up(late)!.id).toBe(up(g.host)!.id);
    expect(up(late)!.pos.distanceTo(up(g.host)!.pos)).toBeLessThan(0.1);
    g.dispose();
  });
});
