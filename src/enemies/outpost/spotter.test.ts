/**
 * The spotter drone over the real physics and the soldiers' real route finder: two rooms with one low door between them, or an open
 * yard. Who launches and when, what it finds and whom it tells, losing him, every way of bringing it down, and a run's end.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RayHit } from '../../core/contracts';
import { CG } from '../../core/contracts';
import type { ExplosionSpec, MissileTarget } from '../../core/gameplay';
import { Physics } from '../../physics/Physics';
import { makeWorld, man } from './chatter/testKit';
import { Intel } from './perception';
import { RouteFinder, type NavGrid } from './routes';
import { SPOTTER, SpotterDrones } from './spotter';
import { OutpostSquad } from './squad';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const HALF = 9;
/** A 18 x 18 m floor cut in two at z = 0 by a wall with a door 1.6 m wide and 2.1 m high at x = 0; `roof` puts a lid on it at 3 m. */
const DOOR = { half: 0.8, tall: 2.1 };

function grid(open: boolean): NavGrid {
  const px: number[] = [], pz: number[] = [], colStart = [0];
  for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) {
    const cx = x + 0.5, cz = z + 0.5;
    // Nodes at the middle of each metre; the wall is thin and lies between two rows, so its row is taken out but for the door.
    if (open || !(Math.abs(cz) < 1) || Math.abs(cx) < 1) { px.push(cx); pz.push(cz); }
    colStart.push(px.length);
  }
  const n = px.length;
  const zero = () => new Float32Array(n);
  return {
    nodeCount: n, px: Float32Array.from(px), py: zero(), pz: Float32Array.from(pz), slopeX: zero(), slopeZ: zero(), clearance: new Uint8Array(n).fill(3),
    minX: -HALF, minZ: -HALF, nx: HALF * 2, nz: HALF * 2, cell: 1, colStart: Int32Array.from(colStart),
    locate(p) {
      let best = -1, d = Infinity;
      for (let i = 0; i < n; i++) {
        const k = (px[i]! - p.x) ** 2 + (pz[i]! - p.z) ** 2;
        if (k < d) { d = k; best = i; }
      }
      return best;
    },
  };
}

async function field(kind: 'rooms' | 'yard' = 'rooms', wave = 5) {
  const t = makeWorld();
  const { w, o, soldiers, squads } = t;
  const physics = await Physics.create();
  const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => physics.addStaticBox(V(x, y, z), V(hx, hy, hz), null, 'concrete');
  box(0, -0.25, 0, 60, 0.25, 60);
  if (kind === 'rooms') {
    for (const s of [-1, 1]) {
      box(s * (DOOR.half + (HALF - DOOR.half) / 2), 1.5, 0, (HALF - DOOR.half) / 2, 1.5, 0.12);
      box(s * (HALF + 0.12), 1.5, 0, 0.12, 1.5, HALF);
      box(0, 1.5, s * (HALF + 0.12), HALF, 1.5, 0.12);
    }
    box(0, (3 + DOOR.tall) / 2, 0, DOOR.half, (3 - DOOR.tall) / 2, 0.12);
    box(0, 3.1, 0, HALF, 0.1, HALF);
  }
  physics.world.step();
  const routes = new RouteFinder();
  const nav = grid(kind === 'yard');
  routes.build(nav);
  const objects: Record<string, unknown> = { colliderHitHandler: null };
  const extras = new Set<unknown>();
  const award = vi.fn(), earn = vi.fn();
  Object.assign(w.player, { alive: true, ghost: false, mount: 'foot', eye: V(0, 1.6, 0), chest: V(0, 1.2, 0) });
  Object.assign(w.ctx, {
    physics, render: { scene: new THREE.Scene(), materials: { patch: (m: THREE.Material) => m } },
    player: { position: V(0, -50, 0), eye: V(0, 1.6, 0), health: 100, maxHealth: 100 },
    time: { frame: 0, dt: 0.02, elapsed: 0 }, audio: { play: vi.fn(), startLoop: vi.fn(() => null) }, fx: { sparks: vi.fn(), smoke: vi.fn() },
    hud: { hitMarker: vi.fn(), feed: vi.fn() }, progression: { award }, contracts: { wallet: { earn } }, waves: { wave },
    enemies: { vehicles: { addExtra: (x: unknown) => extras.add(x), removeExtra: (x: unknown) => extras.delete(x) } },
    world: {
      objects, bounds: new THREE.Box3(V(-HALF, -1, -HALF), V(HALF, 20, HALF)), pickupSpots: [],
      nav: { nearest: (p: THREE.Vector3, _m: number, out: THREE.Vector3) => { const i = nav.locate(p); out.set(nav.px[i]!, 0, nav.pz[i]!); return true; } },
    },
  });
  const say = vi.spyOn(t.comms, 'say').mockReturnValue(0);
  const zone = (id: string, z: number) => ({ id, name: id, bounds: new THREE.Box3(V(-HALF, 0, z - 4), V(HALF, 3, z + 4)), center: V(0, 1.5, z), isIndoorRoom: true, exits: [] });
  Object.assign(o, {
    w, comms: t.comms, routes, intel: new Intel(physics), waves: { wave }, doors: kind === 'rooms' ? [{ x: 0, z: 0, dx: 0, dz: 1, w: 1.6 }] : [],
    platoon: { graph: { rooms: kind === 'rooms' ? [zone('south', -4.5), zone('north', 4.5)] : [] } }, takeRoute: () => true, crowd: null, isStealthMode: false,
    commander: { smoke: { blocks: () => false } },
  });
  /** A squad of three; the second man has the radio. */
  const squad = (name: string, x: number, z: number) => {
    const q = new OutpostSquad(squads.length + 1, name, o);
    squads.push(q);
    for (let i = 0; i < 3; i++) {
      const s = man(q, soldiers, soldiers.length, x + i);
      s.e.position.z = s.e.center.z = z;
      Object.assign(s.e, { pressure: 0, thinkAt: 0, behaviours: [], attack: null, char: { anim: { setPosture: vi.fn() } } });
    }
    return q;
  };
  const spotter = new SpotterDrones(o);
  Object.assign(o, { spotter });
  w.now = 100;
  o.intel.report(V(0, 1, -5), 99, true);
  const put = (x: number, z: number) => { w.player.position.set(x, 0, z); w.player.eye.set(x, 1.6, z); w.player.chest.set(x, 1.2, z); };
  put(0, -5);
  const step = (seconds: number, each?: () => void, dt = 0.02) => {
    for (let k = Math.round(seconds / dt); k > 0; k--) {
      w.now += dt;
      Object.assign(w.ctx.time, { frame: w.ctx.time.frame + 1, elapsed: w.now, dt });
      physics.world.step();
      spotter.update(dt, w.now);
      each?.();
    }
  };
  const until = (what: () => boolean, seconds: number, each?: () => void): boolean => {
    for (let k = 0; k < seconds / 0.02 && !what(); k++) step(0.02, each);
    return what();
  };
  const said = () => say.mock.calls.map(c => c[0]);
  /** A round straight at it, by the two roads a bullet takes (Combat.playerRay). */
  const round = (damage: number, source = 'smg') => {
    const d = spotter.all.find(x => x.alive)!;
    const c = d.rig.collider!;
    (objects.colliderHitHandler as (c: unknown, a: number, s: string) => boolean)(c, damage, source);
    return spotter.shot(c, d.center, damage, source);
  };
  return { ...t, physics, objects, extras, award, earn, spotter, squad, put, step, until, said, round, drone: () => spotter.all.find(x => x.alive) ?? null };
}

beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('who sends one up, and when', () => {
  it('goes up after 7 s with no sighting, from the radio man, on his knee for 1.2 s', async () => {
    const f = await field();
    const q = f.squad('Alpha', -4, 5);
    q.seenAt = 100;
    f.step(6.5);
    expect(f.spotter.active).toBe(false);
    expect(f.spotter.canFind).toBe(true);
    expect(f.until(() => f.spotter.active, 1.5)).toBe(true);
    const d = f.drone()!;
    expect(d.op).toBe(q.radioman);
    expect(d.phase).toBe('spool');
    expect(q.radioman!.e.behaviours[0]!.name).toBe('launchDrone');
    expect(q.radioman!.e.behaviours[0]!.score(q.radioman!.e, f.w)).toBeGreaterThan(3);
    f.step(1.3);
    expect(f.said()).toContain('droneUp');
    // His hands are his own again.
    expect(q.radioman!.e.behaviours[0]!.score(q.radioman!.e, f.w)).toBe(0);
    f.step(1.5);
    expect(d.pos.y).toBeGreaterThan(1.8);
  });

  it('never before round 3, in a directed squad, an Elite one, in stealth, or in a mission that has not asked', async () => {
    const f = await field('rooms', 2);
    const q = f.squad('Alpha', -4, 5);
    f.step(12);
    expect(f.spotter.active || f.spotter.canFind).toBe(false);
    Object.assign(f.o.waves, { wave: 3 });
    expect(f.spotter.canFind).toBe(true);
    q.directed = true;
    expect(f.spotter.canFind).toBe(false);
    q.directed = false;
    Object.assign(f.o, { isStealthMode: true });
    expect(f.spotter.canFind).toBe(false);
    Object.assign(f.o, { isStealthMode: false });
    f.spotter.enabled = false;
    f.step(12);
    expect(f.spotter.active || f.spotter.canFind).toBe(false);
  });

  it('waits while he is being shot at', async () => {
    const f = await field();
    const q = f.squad('Alpha', -4, 5);
    f.step(10, () => { q.radioman!.hitAt = f.w.now; });
    expect(f.spotter.active).toBe(false);
    expect(f.until(() => f.spotter.active, 5)).toBe(true);
  });

  it('one at a time to round 6, two from round 7', async () => {
    for (const [wave, most] of [[6, 1], [7, 2]] as const) {
      const f = await field('yard', wave);
      f.squad('Alpha', -4, 5);
      f.squad('Bravo', 4, 5);
      Object.assign(f.w.player, { ghost: true });
      let up = 0;
      f.step(25, () => { up = Math.max(up, f.spotter.all.filter(d => d.alive).length); });
      expect(up).toBe(most);
    }
  });

  it('35 s after one is lost before the next, and two is all one man has', async () => {
    const f = await field();
    f.squad('Alpha', -4, 5);
    Object.assign(f.w.player, { ghost: true });
    f.until(() => f.drone()?.phase === 'search', 20);
    f.round(60);
    expect(f.spotter.active).toBe(false);
    expect(f.spotter.canFind).toBe(true);
    f.step(34);
    expect(f.spotter.active).toBe(false);
    expect(f.until(() => f.drone()?.phase === 'search', 12)).toBe(true);
    f.round(60);
    expect(f.spotter.canFind).toBe(false);
    f.step(60);
    expect(f.spotter.active).toBe(false);
  });

  it('goes home and folds up after 12 s of plain contact', async () => {
    const f = await field();
    const q = f.squad('Alpha', -4, 5);
    Object.assign(f.w.player, { ghost: true });
    f.until(() => f.drone()?.phase === 'search', 20);
    f.step(3);
    f.step(11, () => { q.seenAt = f.w.now; });
    expect(f.drone()!.phase).toBe('search');
    f.step(2, () => { q.seenAt = f.w.now; });
    expect(f.drone()!.phase).toBe('home');
    expect(f.until(() => !f.spotter.active, 30, () => { q.seenAt = f.w.now; })).toBe(true);
    expect(f.spotter.all.every(d => d.phase === 'off')).toBe(true);
    expect(f.award).not.toHaveBeenCalled();
    expect(f.extras.size).toBe(0);
    expect(f.objects.colliderHitHandler).toBeNull();
  });
});

describe('the search', () => {
  it('goes through the low door to a player hidden in the other room, touching nothing, and tells the squads that have a radio', async () => {
    const f = await field();
    const alpha = f.squad('Alpha', -4, 6), bravo = f.squad('Bravo', 3, 6), far = f.squad('Charlie', 0, 6);
    // Bravo has lost its radio man but stands beside Alpha. Charlie has lost its too, and is a street away.
    for (const q of [bravo, far]) q.radioman!.downed = true;
    for (const m of far.members) m.e.position.set(80, 0, 80);
    // Tucked into the corner beside the door: nobody sees him who has not come through it.
    f.put(-7.5, -1.2);
    f.w.player.eye.y = 1.2;
    f.o.intel.report(V(-5, 1, 5), f.w.now, true);
    let lowest = Infinity, worst = Infinity;
    const hit: RayHit = { point: V(0, 0, 0), normal: V(0, 0, 0), distance: 0, surface: 'concrete', collider: null };
    const watch = () => {
      const d = f.drone();
      if (!d || d.phase === 'spool') return;
      if (Math.abs(d.pos.z) < 0.3) {
        lowest = Math.min(lowest, DOOR.tall - d.pos.y);
        expect(Math.abs(d.pos.x)).toBeLessThan(DOOR.half - 0.28);
      }
      for (const dir of [V(1, 0, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 0, -1), V(0, 1, 0)]) {
        const from = d.pos.clone().addScaledVector(dir, dir.y ? 0.2 : 0.27);
        if (f.physics.raycastInto(from, dir.clone().negate(), dir.y ? 0.19 : 0.26, CG.World, hit) && hit.collider?.handle !== d.rig.collider?.handle) worst = 0;
        else worst = Math.min(worst, 1);
      }
    };
    expect(f.until(() => f.said().includes('droneFound'), 60, watch)).toBe(true);
    expect(worst).toBe(1);
    // Ducked under the lintel, hull and all.
    expect(lowest).toBeGreaterThan(0.1);
    expect(lowest).toBeLessThan(5);
    expect(f.o.intel.seenAt).toBeCloseTo(f.w.now, 1);
    expect(f.o.intel.position.x).toBeCloseTo(-7.5);
    expect(alpha.knownAt).toBeCloseTo(f.w.now, 1);
    expect(bravo.knownAt).toBeCloseTo(f.w.now, 1);
    expect(far.knownAt).toBeLessThan(0);
    // Nobody on the ground has seen him: only the drone has.
    expect(alpha.seenAt).toBeLessThan(0);
    // And again a second later, for as long as it holds him.
    const first = f.w.now;
    f.step(1.2);
    expect(alpha.knownAt).toBeGreaterThan(first + 0.9);
  });

  it('is stopped by a shut door, at any speed, and looks elsewhere', async () => {
    const f = await field();
    f.squad('Alpha', -4, 5);
    f.put(0, -5);
    f.o.intel.report(V(0, 1, -5), f.w.now, true);
    f.physics.addStaticBox(V(0, 1.05, 0), V(DOOR.half, 1.05, 0.03), null, 'metal');
    let least = Infinity;
    f.step(45, () => { const d = f.drone(); if (d) least = Math.min(least, d.pos.z); });
    // It went up to it, and its hull never reached it.
    expect(least).toBeLessThan(1.5);
    expect(least).toBeGreaterThan(0.27);
    expect(f.said()).not.toContain('droneFound');
    expect(f.spotter.active).toBe(true);
  });

  it('needs him in view for 0.8 s, and gives him up after 4 s without', async () => {
    const f = await field();
    f.squad('Alpha', -4, 5);
    f.put(0, -5);
    expect(f.until(() => (f.drone()?.show.lock ?? 0) > 0, 40)).toBe(true);
    const from = f.w.now;
    expect(f.until(() => f.said().includes('droneFound'), 3)).toBe(true);
    expect(f.w.now - from).toBeGreaterThan(0.7);
    expect(f.w.now - from).toBeLessThan(1.1);
    // Out of its world altogether.
    Object.assign(f.w.player, { ghost: true });
    f.step(3.7);
    expect(f.drone()!.phase).toBe('track');
    f.step(0.6);
    expect(f.drone()!.phase).toBe('search');
    expect(f.said()).toContain('droneLost');
  });

  it('does not see a ghost, or through smoke', async () => {
    const f = await field();
    f.squad('Alpha', -4, 5);
    Object.assign(f.w.player, { ghost: true });
    f.step(40);
    expect(f.said()).not.toContain('droneFound');
    Object.assign(f.w.player, { ghost: false });
    Object.assign(f.o.commander.smoke, { blocks: () => true });
    f.step(25);
    expect(f.said()).not.toContain('droneFound');
    Object.assign(f.o.commander.smoke, { blocks: () => false });
    expect(f.until(() => f.said().includes('droneFound'), 40)).toBe(true);
  });

  it('climbs 12 to 16 m in the open, sees him from there and circles him', async () => {
    const f = await field('yard');
    f.squad('Alpha', -7, 7);
    f.put(6, -6);
    expect(f.until(() => f.said().includes('droneFound'), 40)).toBe(true);
    let near = Infinity, high = 0;
    f.step(8, () => {
      const d = f.drone()!;
      near = Math.min(near, Math.hypot(d.pos.x - 6, d.pos.z + 6));
      high = Math.max(high, d.pos.y);
    });
    expect(f.drone()!.phase).toBe('track');
    expect(high).toBeGreaterThan(12);
    expect(high).toBeLessThan(16);
    expect(near).toBeGreaterThan(4);
  });
});

describe('bringing it down', () => {
  const up = async () => {
    const f = await field();
    const q = f.squad('Alpha', -4, 5);
    Object.assign(f.w.player, { ghost: true });
    f.until(() => (f.drone()?.pos.y ?? 0) > 1.9, 20);
    return { ...f, q };
  };

  it('a bullet takes both roads and counts once; 40 health; 50 points and credits; it falls, bounces and lies there', async () => {
    const f = await up();
    const d = f.drone()!;
    expect(f.extras.has(f.spotter)).toBe(true);
    expect(f.round(15)).toBe(true);
    expect(d.hp).toBe(SPOTTER.health - 15);
    // Eight pellets in one frame are eight hits.
    d.hp = 40;
    for (let i = 0; i < 8; i++) f.round(4, 'shotgun');
    expect(d.hp).toBe(8);
    f.round(9);
    expect(d.phase).toBe('fall');
    expect(f.award).toHaveBeenCalledWith(50, 'SPOTTER DRONE', expect.anything());
    expect(f.earn).toHaveBeenCalledWith(50);
    expect(f.said()).toContain('droneDown');
    f.step(4);
    expect(d.phase).toBe('wreck');
    expect(d.pos.y).toBeGreaterThan(0);
    expect(d.pos.y).toBeLessThan(0.3);
    expect(d.rig.shown).toBe(true);
    f.step(SPOTTER.wreck);
    expect(d.phase).toBe('off');
    expect(d.rig.shown).toBe(false);
  });

  it('a blade or a flame, which only meets a collider, and a rocket, which only lands on a machine', async () => {
    const f = await up();
    const d = f.drone()!;
    const hit = f.objects.colliderHitHandler as (c: unknown, a: number, s: string) => boolean;
    expect(hit(d.rig.collider, 10, 'sword')).toBe(true);
    expect(d.hp).toBe(30);
    expect(hit({ handle: 1e9 }, 10, 'sword')).toBe(false);
    f.step(0.04);
    expect(f.spotter.direct(d.rig.collider!, d.center, 5, 'rocket', 'rocket')).toBe(true);
    expect(d.phase).toBe('fall');
  });

  it('a blast in the room, not one through the wall, and never the garrison\'s own rounds', async () => {
    const f = await up();
    const d = f.drone()!;
    const spec = { radius: 12, damage: 120, kind: 'grenade', source: 'grenade', team: 'player' } as unknown as ExplosionSpec;
    // The far corner of the other room.
    expect(f.spotter.blast(V(-8, 0.3, -1.5), spec)).toBe(0);
    expect(f.spotter.blast(d.center.clone().setY(0.3), { ...spec, team: 'enemy' })).toBe(0);
    (f.objects.colliderHitHandler as (c: unknown, a: number, s: string) => boolean)(d.rig.collider, 30, 'trooper');
    expect(d.hp).toBe(40);
    expect(f.spotter.blast(d.center.clone().setY(0.3), spec)).toBe(1);
    expect(d.phase).toBe('fall');
  });

  it('is a mark for a lock-on launcher while it flies', async () => {
    const f = await up();
    const out: MissileTarget[] = [];
    f.spotter.paintable(out);
    expect(out).toEqual([f.drone()]);
    f.round(60);
    out.length = 0;
    f.spotter.paintable(out);
    expect(out).toEqual([]);
  });

  it('hangs 1.5 s and drops dead by itself when its man dies or breaks, and nobody is paid', async () => {
    for (const how of ['dies', 'breaks'] as const) {
      const f = await up();
      const d = f.drone()!, r = f.q.radioman!;
      if (how === 'dies') Object.assign(r.e, { alive: false });
      else r.state = 'broken';
      f.step(0.1);
      expect(d.phase).toBe('orphan');
      f.step(1.2);
      expect(d.phase).toBe('orphan');
      f.step(0.4);
      expect(d.phase).toBe('fall');
      f.step(3);
      expect(d.phase).toBe('wreck');
      expect(f.award).not.toHaveBeenCalled();
      expect(f.spotter.active).toBe(false);
    }
  });

  it('keeps to its pool: never more than five bodies, however many come down', async () => {
    const f = await field('yard', 9);
    Object.assign(f.w.player, { ghost: true });
    for (let i = 0; i < 9; i++) {
      f.squad(`S${i}`, -4, 5);
      expect(f.spotter.launchNow()).toBe(true);
      f.step(1.6);
      f.round(60);
      f.step(0.1);
    }
    expect(f.spotter.all.length).toBeLessThanOrEqual(5);
  });

  it('a run that ends leaves nothing: no drone, no wreck, no hook in the weapons, every man\'s hands free', async () => {
    const f = await up();
    f.round(60);
    f.squad('Bravo', 4, 5);
    f.spotter.launchNow();
    f.spotter.reset();
    expect(f.spotter.all.every(d => d.phase === 'off' && !d.rig.shown)).toBe(true);
    expect(f.extras.size).toBe(0);
    expect(f.objects.colliderHitHandler).toBeNull();
    for (const s of f.soldiers) for (const b of s.e.behaviours) expect(b.score(s.e, f.w)).toBe(0);
  });
});
