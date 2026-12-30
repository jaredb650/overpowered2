/**
 * The men of the Commander's second version (docs/proposals/commander-2.md), each against the owner's rule for him: smoke comes from a
 * hand you can stop, traps are set by men you can kill and pay when you deal with them, the jam dies with the man or his box, a cloak
 * hides a man who stands still from everything, and the doors open when somebody in the room dies.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { noop } from '../../core/stubs';
import { makeCtx } from '../../sandbox/harness';
import type { AiWorld } from '../aiWorld';
import { PlayerSense } from '../aiWorld';
import type { EnemyManager } from '../EnemyManager';
import type { Outpost } from '../outpost';
import { defaultDoctrine } from '../outpost/doctrine';
import type { Soldier } from '../outpost/soldier';
import type { Door } from '../outpost/squad';
import { MOST_AMBUSHES } from './ambush';
import { RECLOAK } from './cloakers';
import type { UnitKind } from './director';
import { Commander } from './index';
import { ASK_AGAIN, BLIND_FOR } from './mortars';
import { MOST, SETTING } from './sappers';
import { WINDUP } from './thrower';

const V = (x: number, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function make() {
  const player = { position: V(0), eye: V(0, 1.6), velocity: V(0), alive: true, health: 100, maxHealth: 100 };
  const ctx = makeCtx({ player } as never) as Ctx & Record<string, unknown>;
  const thrown: { source: string; trail?: string }[] = [];
  const pickups = [{ active: true, position: V(40, 0, 10), kind: 'health' }];
  Object.assign(ctx, {
    render: { scene: new THREE.Scene(), materials: { patch: (m: THREE.Material) => m, world: () => new THREE.MeshBasicMaterial() }, highlight: vi.fn(), lights: { flash: vi.fn() }, decals: { add: vi.fn() } },
    physics: { ...noop<object>('physics'), raycast: vi.fn(() => null), raycastInto: vi.fn(() => false), radialListeners: new Set(), addStaticBox: vi.fn(() => ({})), world: { removeCollider: vi.fn() } },
    world: { zoneAt: () => null, zones: [], nav: { nearest: (p: THREE.Vector3, _r: number, out: THREE.Vector3) => (out.copy(p), true) }, spawnPoints: [] },
    progression: { pickups, spawnPickup: vi.fn() },
    combat: { spawnProjectile: (p: { source: string; trail?: string }) => thrown.push(p), explode: vi.fn(), blasting: null },
  });
  const sense = new PlayerSense();
  sense.alive = true;
  let sees = false;
  const w = { ctx, player: sense, now: 1, director: { clearLine: () => sees }, telegraphs: { acquireLaser: vi.fn(() => 1), releaseLaser: vi.fn(), aimLaser: vi.fn(), zone: vi.fn(), glint: vi.fn() }, enemies: {} } as unknown as AiWorld & { now: number };
  const soldiers: Soldier[] = [];
  const o = {
    crowd: null, soldiers, squads: [], doors: [], hostile: 5, stillFor: 0, doctrine: defaultDoctrine(), noise: vi.fn(), comms: { relay: vi.fn(), say: vi.fn() },
    waves: { phase: 'spawning', nextWaveIn: 0 }, cover: { spots: [] }, routes: { setClosed: vi.fn() }, focus: () => {}, shunAhead: vi.fn(), variants: { force: vi.fn() },
    // A man told to go somewhere is there.
    order: (s: Soldier, at: THREE.Vector3) => { s.e.position.copy(at); s.e.center.copy(at).setY(at.y + 1); },
    soldierOf: (e: { s?: Soldier }) => e.s ?? null,
    playerDistance: (at: THREE.Vector3) => sense.position.distanceTo(at), seenByAny: () => false, quarryOf: () => null,
  } as unknown as Outpost;
  const c = new Commander(w, o, {} as EnemyManager);
  c.init();
  c.reset();
  c.roofed = false;
  vi.spyOn(c.props, 'fit').mockImplementation(() => undefined as never);
  vi.spyOn(c.props, 'remove').mockImplementation(() => undefined as never);
  let uid = 0;
  const man = (at: THREE.Vector3, squad = { directed: false, members: [] as Soldier[] }): Soldier => {
    const s = {
      fighting: true, state: 'steady', role: 'rifle', task: 'hold', hasOrder: false, sees: false, squad, firedAt: -99, seat: 0, notice: 0, silent: false, cancelOrder: vi.fn(),
      e: { id: 'trooper', uid: ++uid, dist: 40, hasLos: false, alive: true, downed: false, burning: 0, health: 100, maxHealth: 100, maim: { arms: 2, legs: 2 }, def: { eyeHeight: 1.6 }, yaw: 0, attack: null,
        position: at.clone(), center: at.clone().setY(at.y + 1), velocity: V(0), attacks: ['gun'], thinkAt: 0, behaviourUntil: 0,
        char: { root: new THREE.Group(), mesh: Object.assign(new THREE.Mesh(), { castShadow: true }), bones: [], anim: { play: vi.fn(), setPosture: vi.fn(), posture: 'stand' } } },
    } as unknown as Soldier;
    (s.e as unknown as { s: Soldier }).s = s;
    squad.members.push(s);
    soldiers.push(s);
    return s;
  };
  const job = (kind: UnitKind, at: THREE.Vector3, squad?: { directed: boolean; members: Soldier[] }) => {
    const s = man(at, squad ?? { directed: true, members: [] });
    return c.units.enrol(s, kind);
  };
  const die = (s: Soldier) => { (s.e as { alive: boolean }).alive = false; (s as { fighting: boolean }).fighting = false; c.onDetach(s); };
  const run = (seconds: number, each?: () => void) => {
    for (let t = 0; t < seconds; t += 0.1) {
      w.now += 0.1;
      c.units.update();
      c.sappers.update();
      c.thrower.update();
      c.cloakers.update(w.now);
      c.ambush.update(w.now);
      c.jam.update();
      each?.();
    }
  };
  return { c, ctx, w, o, sense, soldiers, thrown, man, job, die, run, see: (v: boolean) => { sees = v; } };
}

describe('red smoke comes from a man\'s hand', () => {
  const mortar = () => {
    const g = make();
    g.see(true);
    const spotter = g.job('spotter', V(30));
    spotter.placed = spotter.arrived = true;
    const crew = g.job('mortar', V(60));
    crew.arrived = true;
    vi.spyOn(g.c.units, 'update').mockImplementation(() => {});
    const m = g.c.mortars as unknown as { tube: object; stage: string; missions: number; update(dt: number): void };
    m.tube = {};
    const thrower = g.man(V(14));
    return { ...g, m, spotter, thrower, tick: (seconds: number) => g.run(seconds, () => m.update(0.1)) };
  };

  it('with nobody in his sights the spotter has a man near the player throw it, and the shells come to where it lands', () => {
    const g = mortar();
    g.tick(BLIND_FOR + 0.3);
    expect(g.m.stage).toBe('marking');
    expect(g.thrown).toHaveLength(0);
    g.tick(WINDUP + 0.2);
    expect(g.thrown).toMatchObject([{ source: 'smoke', trail: 'marker' }]);
    g.tick(2.5);
    expect(g.m.missions).toBe(1);
  });

  it('kill him before it leaves his hand and nothing comes, for a while', () => {
    const g = mortar();
    g.tick(BLIND_FOR + 0.3);
    g.die(g.thrower);
    g.man(V(12));
    g.tick(ASK_AGAIN - 1.5);
    expect(g.thrown).toHaveLength(0);
    expect(g.m.missions).toBe(0);
    g.tick(3);
    expect(g.thrown).toHaveLength(1);
  });

  it('with nobody near enough to throw it there is no strike', () => {
    const g = mortar();
    g.die(g.thrower);
    g.tick(20);
    expect(g.m.missions).toBe(0);
  });
});

describe('the sappers', () => {
  const crew = (n = 3) => {
    const g = make();
    for (let i = 0; i < 40; i++) g.c.tracker.sample(0.25, 30 + (i % 10) * 8, 0, 40, 5, true, null);
    const squad = { directed: true, members: [] as Soldier[] };
    const men = Array.from({ length: n }, (_, i) => g.job('sapper', V(70 + i, 0, 40), squad));
    g.c.sappers.orders(5);
    return { ...g, men };
  };
  const traps = (g: ReturnType<typeof make>) => g.c.devices.live.filter(d => d.kind !== 'tube' && d.kind !== 'jammer').length;

  it('nothing is on the floor until one of them has knelt over it', () => {
    const g = crew();
    expect(g.c.sappers.asked).toBe(MOST);
    g.run(SETTING - 0.5);
    expect(traps(g)).toBe(0);
    g.run(4);
    expect(traps(g)).toBeGreaterThan(0);
    g.run(60);
    expect(g.c.sappers.set).toBeGreaterThanOrEqual(3);
  });

  it('killed early there are none, and he hears about it', () => {
    const g = crew();
    g.run(1);
    for (const u of g.men) g.die(u.s);
    g.run(40);
    expect(traps(g)).toBe(0);
    expect(g.c.tracker.round.sappersShot).toBe(3);
  });

  it('a trap shot from a distance pays, one already going off does not, and what is left is swept when the round ends', () => {
    const g = make();
    const paid: string[] = [];
    g.ctx.events.on('commander:defused', e => paid.push(e.kind));
    const mine = g.c.devices.mine(V(10));
    g.c.devices.shoot(mine, V(1));
    const lit = g.c.devices.mine(V(20));
    g.c.devices.trigger(lit, 1);
    g.c.devices.shoot(lit, V(1));
    const wire = g.c.devices.tripwire(V(30), V(30, 0, 3));
    g.c.devices.shoot(wire, V(1));
    expect(paid).toEqual(['mine', 'tripwire']);
    // The player's blast pays for what it finds. His own shells do not.
    g.c.devices.charge(V(50), 'rigged', 0);
    g.c.devices.onBlast(V(50), 4, false);
    expect(paid).toHaveLength(2);
    g.c.devices.charge(V(70), 'rigged', 0);
    g.c.devices.onBlast(V(70), 4, true);
    expect(paid).toHaveLength(3);
    g.c.sappers.sweep();
    expect(g.c.devices.live).toHaveLength(0);
  });
});

describe('the jammer', () => {
  const op = () => {
    const g = make();
    vi.spyOn(g.c.posts, 'farRoom').mockImplementation((_min, out) => (out.set(50, 0, 50 + Math.random()), true));
    return { ...g, u: g.job('jammer', V(80, 0, 50)) };
  };

  it('jams only while the box is down and he is at it', () => {
    const g = op();
    expect(g.c.jammer.working).toBe(false);
    g.run(4);
    expect(g.c.jammer.working).toBe(true);
    expect(g.c.jam.jammed).toBe(true);
    // Somebody comes near: he packs it up and goes.
    (g.u.s.e as { dist: number }).dist = 14;
    g.run(0.9);
    (g.u.s.e as { dist: number }).dist = 40;
    g.run(1.2);
    expect(g.c.jammer.box).toBeNull();
    g.run(4);
    expect(g.c.jammer.working).toBe(true);
  });

  it('dies with him, and with the box, which pays', () => {
    const a = op();
    a.run(4);
    a.die(a.u.s);
    a.run(0.5);
    expect(a.c.jam.jammed).toBe(false);
    expect(a.c.devices.count('jammer')).toBe(0);
    const b = op();
    const paid: string[] = [];
    b.ctx.events.on('commander:defused', e => paid.push(e.kind));
    b.run(4);
    b.c.devices.shoot(b.c.jammer.box!, V(1));
    b.run(6);
    expect(b.c.jam.jammed).toBe(false);
    expect(paid).toEqual(['jammer']);
    expect(b.c.tracker.round.jammersBroken).toBe(1);
  });

  it('run into him and he has a gun', () => {
    const g = op();
    g.run(4);
    Object.assign(g.u.s.e, { dist: 6, hasLos: true });
    g.run(0.6);
    expect(g.u.pose).toBeNull();
    expect(g.u.s.e.attacks.length).toBeGreaterThan(0);
  });
});

describe('the cloaker', () => {
  const two = () => {
    const g = make();
    const squad = { directed: true, members: [] as Soldier[] };
    const a = g.job('cloaker', V(30), squad), b = g.job('cloaker', V(32), squad);
    vi.spyOn(g.c.posts, 'farRoom').mockImplementation((_min, out) => (out.set(30, 0, 0), true));
    g.run(1);
    return { ...g, a, b };
  };

  it('is on the radar walking and on nothing standing still', () => {
    const g = two();
    expect(g.c.cloakers.isOn(g.a.s)).toBe(true);
    g.a.s.e.velocity.set(3, 0, 0);
    g.run(0.3);
    expect(g.c.cloakers.unseen(g.a.s)).toBe(false);
    g.a.s.e.velocity.set(0, 0, 0);
    g.run(0.3);
    expect(g.c.cloakers.unseen(g.a.s)).toBe(true);
    expect(g.c.gearOf(g.a.s)).toBeGreaterThan(1 << 13);
  });

  it('both open up when one is found, the cloak drops, and comes back after a quiet moment', () => {
    const g = two();
    expect(g.a.s.e.attacks).toHaveLength(0);
    Object.assign(g.a.s.e, { dist: 6, hasLos: true });
    g.run(0.6);
    for (const u of [g.a, g.b]) {
      expect(g.c.cloakers.isOn(u.s)).toBe(false);
      expect(u.s.e.attacks.length).toBeGreaterThan(0);
    }
    g.run(RECLOAK + 0.5);
    expect(g.c.cloakers.isOn(g.b.s)).toBe(true);
    (g.b.s.e as { health: number }).health -= 10;
    g.run(0.2);
    expect(g.c.cloakers.isOn(g.b.s)).toBe(false);
  });
});

describe('the room whose doors shut', () => {
  const room = () => {
    const g = make();
    g.c.roofed = true;
    const doors: Door[] = [{ x: 0, z: 5, dx: 1, dz: 0, w: 2, y: 0, h: 3 }, { x: 10, z: 5, dx: 1, dz: 0, w: 2, y: 0, h: 3 }];
    const floor = new Set<number>(), spots: THREE.Vector3[] = [];
    for (let x = 0; x < 10; x++) for (let z = 0; z < 10; z++) { floor.add(x * 4096 + z); spots.push(V(x + 0.5, 0, z + 0.5)); }
    g.c.ambush.rooms = [{ doors, y: 0, area: 100, floor, spots }];
    Object.assign(g.c, { doorList: doors });
    g.sense.position.set(40, 0, 40);
    const player = g.ctx.player as unknown as { position: THREE.Vector3; alive: boolean; health: number; maxHealth: number };
    Object.assign(player, { alive: true, health: 100, maxHealth: 100 });
    player.position.set(40, 0, 40);
    expect(g.c.ambush.prepare()).toBe(true);
    const squad = { directed: true, members: [] as Soldier[] };
    const a = g.job('cloaker', V(30), squad), b = g.job('cloaker', V(32), squad);
    g.run(2);
    return { ...g, a, b, player };
  };

  it('waits for the player to be well in, shuts every door, and opens them all the moment one man dies', () => {
    const g = room();
    expect(g.c.barricades.count).toBe(0);
    g.player.position.set(0.8, 0, 5);
    g.run(0.3);
    expect(g.c.barricades.count, 'not on somebody in the doorway').toBe(0);
    g.player.position.set(5, 0, 5);
    g.run(0.2);
    expect(g.c.barricades.count).toBe(2);
    g.run(1);
    expect(g.c.cloakers.isOn(g.a.s)).toBe(false);
    expect(g.c.barricades.count).toBe(2);
    g.ctx.events.emit('enemy:killed', { enemy: g.a.s.e, damage: { source: 'smg' }, headshot: false, distance: 4 } as never);
    g.run(0.2);
    expect(g.c.barricades.count).toBe(0);
    expect(g.c.tracker.round.ambushes).toBe(1);
  });

  it('is never sprung on somebody nearly dead, on an empty room, or in the Kill House, and twice a run at the most', () => {
    const weak = room();
    weak.player.health = 20;
    weak.player.position.set(5, 0, 5);
    weak.run(1);
    expect(weak.c.barricades.count).toBe(0);
    const empty = room();
    empty.die(empty.a.s);
    empty.die(empty.b.s);
    empty.player.position.set(5, 0, 5);
    empty.run(1);
    expect(empty.c.barricades.count).toBe(0);
    const g = make();
    expect(g.c.ambush.allowed).toBe(false);
    g.c.roofed = true;
    g.c.ambush.sprung = MOST_AMBUSHES;
    expect(g.c.ambush.allowed).toBe(false);
  });
});
