/** Desert Raid on foot: the guns, the men on the towers and ropes, the lamps, the clearing up and Quist's sightings, each on a stub world. */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import { MOUNT_LEVELS } from '../../vehicles/emplacement';
import { WARREN_MINIGUN } from '../../world/map/desert/plan';
import { GameHost } from '../host';
import type { CampaignHud } from '../hud';
import { DESERT_RAID } from '../missions/desertRaid';
import { MissionRunner } from '../runner';
import { FakeHost } from '../testkit';
import { CAVE_LAMPS, CaveLamps, DARK_AT } from './caveLamps';
import { Footing } from './footing';
import { Leaving } from './leaving';
import { DesertOnFoot, GROUND } from './onFoot';
import { PERCH_TAGS, Perches, ROPE_TAG, ROPES, weakenTimber } from './perches';
import { QuistSightings, SIGHTINGS } from './sightings';
import { CREW_TAG, ROOF_GUN, STREET_GUN, STREET_GUN_OUT, WarrenGuns } from './warrenGuns';

interface Hit { distance: number }

function world(ray: (from: THREE.Vector3, dir: THREE.Vector3, max: number) => Hit | null = () => null) {
  const alive: Enemy[] = [];
  const withdrawn: number[] = [];
  const damage: { uid: number; info: DamageInfo }[] = [];
  const knocked: number[] = [];
  const feeds: string[] = [];
  const signals: string[] = [];
  const removed: number[] = [];
  const books = new Map<string, { spawned: number; men: Enemy[] }>();
  const baked: number[] = [];
  let handle = 1, uid = 1;
  const make = (id: string, at: THREE.Vector3): Enemy => {
    const e = {
      uid: uid++, id, alive: true, position: at.clone(), center: at.clone().setY(at.y + 1.1), velocity: new THREE.Vector3(), yaw: 0, groundY: at.y,
      groundSampleAt: new THREE.Vector2(), lastProgress: new THREE.Vector3(), airborne: false, verticalSpeed: 0, downed: false, carried: false, pinned: false,
      entrance: 'none', machine: false, scriptedNpc: false, nonHostile: false, laser: -1, plates: [{}], armor: 5, combatBounds: null, damageFilter: null,
      char: { root: new THREE.Group(), bones: [], anim: { play: vi.fn(), setPosture: vi.fn(), disarm: vi.fn() } }, squad: { directed: false }, silent: true,
    } as unknown as Enemy;
    alive.push(e);
    return e;
  };
  const colliders = new Set<number>();
  const ctx = {
    time: { elapsed: 0 },
    events: { on: () => () => {}, emit: vi.fn() },
    render: {
      scene: new THREE.Scene(), materials: { patch: <T>(m: T) => m }, lights: { flash: vi.fn() }, setBakedLightScale: (s: number) => baked.push(s),
    },
    physics: {
      raycast: (from: THREE.Vector3, dir: THREE.Vector3, max: number) => ray(from, dir, max),
      addStaticBox: () => { const c = { handle: handle++ }; colliders.add(c.handle); return c; },
      markNoClimb: () => {},
      world: { removeCollider: (c: { handle: number }) => { removed.push(c.handle); colliders.delete(c.handle); } },
    },
    world: { objects: { colliderHitHandler: null, damageExplosivesInRadius: vi.fn(), destruction: { allClusters: () => clusters } } },
    fx: { sparks: vi.fn(), dust: vi.fn(), smoke: vi.fn(), chips: vi.fn() },
    audio: { play: vi.fn() },
    hud: { feed: (t: string) => feeds.push(t), follow: vi.fn(() => vi.fn()) },
    camera: { addTrauma: vi.fn() },
    player: { position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.6, 0), forward: new THREE.Vector3(0, 0, -1), alive: true },
    enemies: {
      alive,
      vehicles: { live: [] as unknown[] },
      spawn: (id: string, at: THREE.Vector3) => make(id, at),
      withdraw: (e: Enemy) => { e.alive = false; withdrawn.push(e.uid); alive.splice(alive.indexOf(e), 1); },
      knockdown: (e: Enemy) => { knocked.push(e.uid); return true; },
      applyDamage: (e: Enemy, info: DamageInfo) => damage.push({ uid: e.uid, info }),
    },
    progression: {},
  };
  const clusters: { id: string; tag: string; nodes: { hp: number; maxHp: number; spec: { kind: string; breakaway?: boolean } }[] }[] = [];
  const host = {
    bodies: (tag: string, out: Enemy[]) => { out.length = 0; for (const e of books.get(tag)?.men ?? []) if (e.alive) out.push(e); return out; },
    callOff: vi.fn(), sweep: vi.fn(), war: { crew: vi.fn() },
  };
  const runner = {
    host,
    spawned: (tag: string) => books.get(tag)?.spawned ?? 0,
    left: (tag: string) => books.get(tag)?.men.filter(e => e.alive).length ?? 0,
    signal: (s: string) => signals.push(s),
  } as unknown as MissionRunner;
  const enlist = (tag: string, id: string, at: THREE.Vector3): Enemy => {
    const e = make(id, at);
    const b = books.get(tag) ?? { spawned: 0, men: [] };
    b.spawned++;
    b.men.push(e);
    books.set(tag, b);
    return e;
  };
  return { ctx: ctx as unknown as Ctx, raw: ctx, runner, host, alive, withdrawn, damage, knocked, feeds, signals, removed, colliders, baked, clusters, make, enlist };
}

/** A stand-in for the call-in manager's guns: places what it is given. */
function guns(w: ReturnType<typeof world>) {
  const all: { spec: { pos: THREE.Vector3; mount?: unknown }; hostile: boolean; destroyed: boolean; widen: ReturnType<typeof vi.fn> }[] = [];
  const e = {
    all,
    place: vi.fn((spec: { pos: THREE.Vector3; mount?: unknown }) => { const g = { spec, hostile: false, destroyed: false, widen: vi.fn() }; all.push(g); return g; }),
    remove: vi.fn((g: (typeof all)[number]) => { all.splice(all.indexOf(g), 1); }),
  };
  (w.raw.progression as { callInsManager?: unknown }).callInsManager = { emplacements: e };
  return e;
}

describe('the Warren\'s guns', () => {
  it('replaces the map\'s gun with one that dips far enough to hit a man in the street from the edge of the deck out', () => {
    const w = world(), g = guns(w);
    g.place({ pos: new THREE.Vector3(...WARREN_MINIGUN.pos) });
    const wg = new WarrenGuns(w.ctx, w.runner);
    wg.start();
    expect(g.remove).toHaveBeenCalledTimes(1);
    expect(g.all).toHaveLength(2);
    const roof = g.all[0]!.spec as unknown as { pos: THREE.Vector3; pitchMin: number; sheltered: boolean; mount: { gun: unknown; maxHp: number } };
    expect(roof.mount.gun).toBe(MOUNT_LEVELS[2]!.gun);
    expect(roof.sheltered).toBe(true);
    // Muzzle 1.2 m over the deck; a chest in the street is 1.2 m up. Nearest he can be and still be hit.
    const nearest = (roof.pos.y + 1.2 - 1.2) / Math.tan(-roof.pitchMin);
    expect(nearest).toBeLessThan(5.2);
    // And the arc takes in the avenue, the pump yard and the street to the east.
    for (const [x, z] of [[-9, 17], [0, 6], [0, -20], [5, 22], [22, 16]] as const) {
      const yaw = Math.atan2(-(x - roof.pos.x), -(z - roof.pos.z));
      expect(Math.abs(Math.atan2(Math.sin(yaw - ROOF_GUN.yaw), Math.cos(yaw - ROOF_GUN.yaw)))).toBeLessThan(ROOF_GUN.arc);
    }
    // Started again after a death: the same two guns, not four.
    wg.clear();
    wg.start();
    expect(g.all).toHaveLength(2);
  });

  it('crews the street gun before its men arrive, leaves the way round it open, and hands it over when they are dead', () => {
    const w = world(), g = guns(w);
    const wg = new WarrenGuns(w.ctx, w.runner);
    wg.start();
    const street = g.all[1]!;
    expect(w.host.war.crew).toHaveBeenCalledWith(street, CREW_TAG);
    // The avenue is in its arc; the alleys either side of the street by it are not.
    const off = (x: number, z: number) => {
      const yaw = Math.atan2(-(x - STREET_GUN.pos[0]), -(z - STREET_GUN.pos[2]));
      return Math.abs(Math.atan2(Math.sin(yaw - STREET_GUN.yaw), Math.cos(yaw - STREET_GUN.yaw)));
    };
    for (const [x, z] of [[0, 40], [-2, 34], [-6, 26]] as const) expect(off(x, z)).toBeLessThan(STREET_GUN.arc);
    // Nor is the gate, where he starts and starts again.
    for (const [x, z] of [[0, 52], [0, 47], [11, 34], [11, 24], [20, 22], [21, 12]] as const) expect(off(x, z)).toBeGreaterThan(STREET_GUN.arc);

    wg.update();
    expect(w.signals).toEqual([]);
    const man = w.enlist(CREW_TAG, 'gunner', new THREE.Vector3(8, 0, 14));
    wg.update();
    street.hostile = true;
    wg.update();
    expect(w.signals).toEqual([]);
    man.alive = false;
    street.hostile = false;
    wg.update();
    wg.update();
    expect(w.signals).toEqual([STREET_GUN_OUT]);
    expect(street.widen).toHaveBeenCalledWith(STREET_GUN.takenArc);
    expect(w.feeds).toEqual(['STREET GUN SILENT — IT IS YOURS']);
  });

  it('opens the shack ahead of the truck, one wall at a time', () => {
    const w = world();
    guns(w);
    const wg = new WarrenGuns(w.ctx, w.runner);
    wg.start();
    const truck = { alive: true, tag: 'warren_truck', position: new THREE.Vector3(50, 0, 2) };
    w.raw.enemies.vehicles.live.push(truck);
    const blast = w.raw.world.objects.damageExplosivesInRadius;
    wg.update();
    expect(blast).toHaveBeenCalledTimes(0);
    truck.position.x = 30;
    wg.update();
    wg.update();
    expect(blast).toHaveBeenCalledTimes(1);
    truck.position.x = 24;
    wg.update();
    wg.update();
    expect(blast).toHaveBeenCalledTimes(2);
  });
});

describe('footing', () => {
  it('drops a man whose floor is gone, once, and hurts him by the height; leaves everyone with a floor alone', () => {
    let floor = 3.6;
    const w = world((from, dir, max) => {
      if (dir.y > -0.5) return null;
      const top = from.x > 0 ? floor : 3.6;
      const d = from.y - top;
      return d <= max ? { distance: d } : null;
    });
    const over = w.make('sniper', new THREE.Vector3(5, 3.6, 0));
    const safe = w.make('sniper', new THREE.Vector3(-5, 3.6, 0));
    const f = new Footing(w.ctx);
    const step = (s: number) => { for (let t = 0; t < s; t += 0.05) f.update(0.05); };
    step(1);
    expect(f.dropped).toBe(0);
    floor = 0;
    step(0.5);
    expect(w.knocked).toEqual([over.uid]);
    over.downed = true;
    step(1.5);
    expect(f.dropped).toBe(1);
    expect(w.damage).toHaveLength(1);
    expect(w.damage[0]!.uid).toBe(over.uid);
    expect(w.damage[0]!.info.amount).toBeGreaterThan(70);
    expect(safe.airborne).toBe(false);
  });

  it('ignores a man on a rope, in the air or on the ground', () => {
    const w = world();
    w.make('trooper', new THREE.Vector3(0, 6, 0)).pinned = true;
    w.make('trooper', new THREE.Vector3(0, 6, 0)).airborne = true;
    w.make('trooper', new THREE.Vector3(0, 0, 0));
    const f = new Footing(w.ctx);
    for (let i = 0; i < 40; i++) f.update(0.05);
    expect(f.dropped).toBe(0);
  });
});

describe('leaving', () => {
  it('takes a section\'s last men off only when nobody can see them, one at a time', () => {
    let wall = false;
    const w = world((_f, _d, max) => (wall ? { distance: max / 2 } : null));
    w.enlist('old', 'trooper', new THREE.Vector3(0, 0, -20));
    w.enlist('old', 'trooper', new THREE.Vector3(3, 0, -22));
    const behind = w.enlist('old', 'trooper', new THREE.Vector3(0, 0, 30));
    const l = new Leaving(w.ctx, w.runner);
    l.leave(['old', 'nobody']);
    expect(w.host.callOff).toHaveBeenCalledTimes(2);
    expect(l.waiting).toBe(1);
    const step = (s: number) => { for (let t = 0; t < s; t += 0.05) l.update(0.05); };
    step(3);
    expect(w.withdrawn).toEqual([behind.uid]);
    wall = true;
    step(0.4);
    expect(w.withdrawn).toHaveLength(2);
    step(1);
    expect(w.withdrawn).toHaveLength(3);
    expect(l.waiting).toBe(0);
  });

  it('never takes one the player is on top of, wall or no wall', () => {
    const w = world((_f, _d, max) => ({ distance: max / 2 }));
    w.enlist('old', 'trooper', new THREE.Vector3(0, 0, -4));
    const l = new Leaving(w.ctx, w.runner);
    l.leave(['old']);
    for (let i = 0; i < 200; i++) l.update(0.05);
    expect(w.withdrawn).toEqual([]);
  });
});

describe('perches', () => {
  it('makes the legs of towers, tents and gantries something a rifle can cut, and nothing else', () => {
    const w = world();
    const node = (kind: string) => ({ hp: 100, maxHp: 100, spec: { kind } as { kind: string; breakaway?: boolean } });
    w.clusters.push({ id: 'terraces.tower.0', tag: 'terraces.tower.0', nodes: [node('column'), node('slab')] }, { id: 'warren.shack.3', tag: 'warren.shack.3', nodes: [node('column')] });
    expect(weakenTimber(w.ctx)).toBe(1);
    expect(w.clusters[0]!.nodes[0]!.spec.breakaway).toBe(true);
    expect(w.clusters[0]!.nodes[1]!.spec.breakaway).toBeUndefined();
    expect(w.clusters[1]!.nodes[0]!.spec.breakaway).toBeUndefined();
    const hp = w.clusters[0]!.nodes[0]!.hp;
    // A second run of the mission does not make them stouter again.
    expect(weakenTimber(w.ctx)).toBe(0);
    expect(w.clusters[0]!.nodes[0]!.hp).toBe(hp);
  });

  it('counts the snipers down', () => {
    const w = world();
    const p = new Perches(w.ctx, w.runner);
    const men = PERCH_TAGS.map((tag, i) => w.enlist(tag, 'sniper', new THREE.Vector3(i, 3.6, 0)));
    const step = () => { for (let i = 0; i < 4; i++) p.update(0.05); };
    step();
    expect(w.feeds).toEqual([]);
    men[0]!.alive = false;
    step();
    for (const m of men) m.alive = false;
    step();
    expect(w.feeds).toEqual(['SNIPER DOWN — 3 STILL ON THE TOWERS', 'THE TOWERS ARE CLEAR']);
  });

  it('slides men down the lines onto the terrace, and lets one who is shot off it fall', () => {
    const w = world();
    const p = new Perches(w.ctx, w.runner);
    const a = w.enlist(ROPE_TAG, 'trooper', new THREE.Vector3());
    const b = w.enlist(ROPE_TAG, 'trooper', new THREE.Vector3());
    p.update(0.06);
    expect(p.onRopes).toBe(2);
    expect(a.position.y).toBeGreaterThan(13);
    expect(a.position.z).not.toBe(b.position.z);
    for (let i = 0; i < 10; i++) p.update(0.05);
    b.downed = true;
    p.update(0.05);
    expect(b.pinned).toBe(false);
    for (let i = 0; i < 60; i++) p.update(0.05);
    expect(p.onRopes).toBe(0);
    expect(a.pinned).toBe(false);
    expect(a.position.y).toBeCloseTo(3.6, 1);
    expect(a.position.x).toBeGreaterThan(-38.5);
    expect(ROPES.every(r => r.to[1] === 3.6)).toBe(true);
  });
});

describe('the cave\'s lamps', () => {
  const start = () => {
    const w = world();
    const lamps = new CaveLamps(w.ctx, w.runner);
    lamps.start();
    w.raw.player.position.set(0, -2.5, -170);
    const step = (s: number) => { for (let t = 0; t < s; t += 0.05) lamps.update(0.05); };
    const hit = w.raw.world.objects as unknown as { colliderHitHandler: ((c: RAPIER.Collider, a: number, s: string) => boolean) | null };
    return { w, lamps, step, hit };
  };

  it('goes dark a lamp at a time as they are shot, and says so once', () => {
    const { w, lamps, step, hit } = start();
    const handles = [...w.colliders];
    expect(handles).toHaveLength(CAVE_LAMPS.length);
    step(1);
    expect(lamps.level).toBe(1);
    for (let i = 0; i < DARK_AT - 1; i++) expect(hit.colliderHitHandler!({ handle: handles[i]! } as RAPIER.Collider, 30, 'flail')).toBe(true);
    step(2);
    expect(lamps.level).toBeLessThan(1);
    expect(w.signals).toEqual([]);
    for (const h of handles) hit.colliderHitHandler!({ handle: h } as RAPIER.Collider, 30, 'flail');
    step(3);
    expect(w.signals).toEqual(['dr:cave_dark']);
    expect(lamps.level).toBeLessThan(0.2);
    expect(lamps.level).toBeGreaterThan(0);
    // Outside, daylight.
    w.raw.player.position.set(0, 0, -140);
    step(3);
    expect(lamps.level).toBe(1);
    lamps.clear();
    expect(hit.colliderHitHandler).toBeNull();
    expect(w.baked.at(-1)).toBe(1);
  });

  it('Quist\'s breaker is enough to bring them on by itself', () => {
    const { w, lamps, step } = start();
    lamps.cut();
    lamps.cut();
    step(3);
    expect(lamps.lampsOut).toBe(DARK_AT);
    expect(w.signals).toEqual(['dr:cave_dark']);
  });
});

describe('Quist, seen ahead', () => {
  it('cannot be hurt, runs when shot at, and is gone at the end of his way', () => {
    const w = world((_f, dir, max) => (dir.y < -0.9 ? { distance: 1.1 } : { distance: max / 2 }));
    w.raw.player.position.set(0, 0, 0);
    const s = new QuistSightings(w.ctx);
    s.show('pumpStation');
    const e = w.alive[0]!;
    expect(e.scriptedNpc && e.nonHostile).toBe(true);
    s.update(0.05);
    expect(s.fleeing).toBe(false);
    expect(e.damageFilter!({ source: 'ally_rifle' } as DamageInfo)).toBe(false);
    expect(s.fleeing).toBe(false);
    expect(e.damageFilter!({ source: 'flail' } as DamageInfo)).toBe(false);
    expect(s.fleeing).toBe(true);
    for (let i = 0; i < 600 && s.showing; i++) s.update(0.05);
    expect(s.showing).toBe(false);
    expect(w.withdrawn).toEqual([e.uid]);
    const end = SIGHTINGS.pumpStation.path.at(-1)!;
    expect(Math.hypot(e.position.x - end[0], e.position.z - end[2])).toBeLessThan(0.6);
  });

  it('leaves by himself if the player only watches, and lets go of a body the pool has taken back', () => {
    const w = world(() => ({ distance: 1.1 }));
    w.raw.player.position.set(0, 0, 60);
    const s = new QuistSightings(w.ctx);
    s.show('terraceLedge');
    for (let i = 0; i < 20 * (SIGHTINGS.terraceLedge.seconds + 1); i++) s.update(0.05);
    expect(s.fleeing).toBe(true);
    w.alive[0]!.alive = false;
    s.update(0.05);
    expect(s.showing).toBe(false);
  });
});

describe('a mission\'s sweep', () => {
  it('leaves the prisoner on the player\'s arm, and still takes everyone else', () => {
    const fake = new FakeHost();
    const alive: { uid: number; escorted: boolean }[] = [{ uid: 1, escorted: false }, { uid: 2, escorted: true }, { uid: 3, escorted: false }];
    const withdraw = vi.fn((e: { uid: number }) => { alive.splice(alive.findIndex(o => o.uid === e.uid), 1); });
    const ctx = { enemies: { alive, withdraw }, events: fake.bus, time: { elapsed: 0, realDt: 0 } } as unknown as Ctx;
    const host = new GameHost(ctx, {} as CampaignHud);
    host.runner = new MissionRunner(DESERT_RAID, fake);
    host.sweep();
    expect(alive.map(e => e.uid)).toEqual([2]);
  });
});

describe('the sections together', () => {
  it('shuts the convoy\'s road while the player is on foot and opens it for the convoy, and keeps each garrison to its ground', () => {
    const w = world();
    guns(w);
    const foot = new DesertOnFoot(w.ctx, w.runner);
    foot.warren();
    const shut = w.colliders.size;
    expect(shut).toBe(1);
    foot.pump();
    foot.terraces();
    expect(w.colliders.size).toBe(1);
    const man = w.enlist('plane_bay1', 'gunner', new THREE.Vector3(0, 1.5, -226));
    foot.update(0.5);
    expect(man.combatBounds).toBe(GROUND.plane_bay1);
    expect(GROUND.plane_bay1!.containsPoint(man.position)).toBe(true);
    foot.exfil();
    expect(w.colliders.size).toBe(0);
    foot.clear();
  });
});

describe('where a squad arrives', () => {
  it('takes the first of its places no player can see into, and its own mark when every one of them is in view', () => {
    for (const [seen, want] of [[[], 0], [[0], 1], [[0, 10], 2], [[0, 10, 20], 0]] as const) {
      const fake = new FakeHost();
      const spawnedAt: number[] = [];
      // One wall per hidden place: a look at x = `seen` is clear, any other is stopped.
      const raycast = (from: THREE.Vector3, dir: THREE.Vector3, max: number) =>
        ((seen as readonly number[]).includes(Math.round(from.x + dir.x * (max + 0.3))) ? null : { distance: 1 });
      const ctx = {
        enemies: { alive: [], outpost: { hostile: 0, formSquad: vi.fn(), squads: [] }, spawn: (_id: string, at: THREE.Vector3) => { spawnedAt.push(at.x); return { uid: 1 }; } },
        events: fake.bus, time: { elapsed: 0, realDt: 0 }, player: { eye: new THREE.Vector3(0, 1.6, 60), position: new THREE.Vector3(0, 0, 60) },
        physics: { raycast }, world: { nav: { nearest: (_p: THREE.Vector3, _d: number, out: THREE.Vector3) => !!out } },
      } as unknown as Ctx;
      const host = new GameHost(ctx, {} as CampaignHud);
      host.runner = new MissionRunner(DESERT_RAID, fake);
      host.squad({ do: 'squad', tag: 't', men: ['trooper'], at: 'm' }, { at: [0, 0, 0], or: [[10, 0, 0], [20, 0, 0]] });
      const next = (host as unknown as { spawnNext(dt: number): void }).spawnNext.bind(host);
      next(1);
      if (seen.length === 3) {
        // It waits for somebody to look away before it settles for being seen.
        expect(spawnedAt).toEqual([]);
        for (let i = 0; i < 12; i++) next(0.5);
      }
      expect(spawnedAt).toEqual([[0, 10, 20][want]]);
    }
  });
});
