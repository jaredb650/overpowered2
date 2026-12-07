/**
 * Endless Humans: Overtime — Stage 5A unit & behavior test suite (`strikes.test.ts`).
 *
 * Proves all finish-line & stage-5A invariants:
 *  1. Warning duration is NEVER shorter than `STRIKES[kind].warn` across 100 generated strikes (100/100).
 *  2. Absolute Roof Safety: 0 hits in 200 trials (100 Office indoors + 100 Kill House catwalk deck),
 *     even when explosions land directly outside the doorway/catwalk edge.
 *  3. Lethality vs Escape Fairness: stationary bot in center takes >= 80 dmg or dies; running bot that moves
 *     out when the mark appears takes <= 20 dmg in >= 95/100 trials.
 *  4. Air Liaison linkage: alive (`observerUp` true, accurate strikes) vs dead (`observerUp` false, spread >= 12 m
 *     from last-seen, and every 3rd strike cancelled).
 *  5. Strafe jet shoot-down before impact cancels the run (`overtime:strikeCancelled`, 0 cannon impacts after).
 *  6. Spacing & strict gating: never 2 marks within 3 s on same player before R24; 0 strikes on rounds 1–10,
 *     round 11, machine rounds, and boss rounds.
 *  7. Bomb stick worst-case frame stays well under 2 ms.
 *  8. Air Liaison registration, seating (R12+, 1/squad, 1 alive / 2 from R20), and 2 m whip aerial geometry.
 *  9. Staged dialogue JSON (`tools/voice/ot-5a-strikes-lines.json`) schema & `< 110` char constraint.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../../core/events';
import { CG, type Ctx, type GameEvents, type PhysicsSystem, type PlayerSystem, type RayHit } from '../../../core/contracts';
import type { Enemy } from '../../Enemy';
import type { EnemyManager } from '../../EnemyManager';
import type { Outpost } from '../index';
import type { Soldier } from '../soldier';
import { KILLHOUSE_MARKS } from '../../../world/map/killhouse/plan';
import { OFFICE_MARKS } from '../../../world/map/office/plan';
import { LIAISON_RULES, overtimeRound, STRIKES, STRIKE_KINDS, TROOPS, type OvertimeMarks, type StrikeKind, type StrikeOrder } from './plan';
import { SkySlots } from './sky';
import {
  computeBlindTarget, generateStrikeImpacts, isUnderRoof, OvertimeStrikes, ROOF_SKY_MASK, seededRng, STRAFE_JET_HP,
} from './strikes';
import { isBuilt, TroopLedger } from './troops';
import {
  AIR_LIAISON_AERIAL_HEIGHT, enlistAirLiaison, isObserverUp, measureAirLiaisonGeometry, resetAirLiaisons,
} from './troops/airLiaison';

// ---------------------------------------------------------------------------------------------------------------------------
// Test Harnesses: Analytical AABB Roof/Deck Physics + Fake Ctx / Outpost / Player
// ---------------------------------------------------------------------------------------------------------------------------

interface RoofBox {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
}

/** Ray-vs-AABB intersection (returns hit distance >= 0 or Infinity). */
function rayBoxDist(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, b: RoofBox): number {
  let tmin = 0;
  let tmax = maxDist;
  const axes: readonly [number, number, number, number][] = [
    [origin.x, dir.x, b.minX, b.maxX],
    [origin.y, dir.y, b.minY, b.maxY],
    [origin.z, dir.z, b.minZ, b.maxZ],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return Infinity;
    } else {
      let t1 = (lo - o) / d;
      let t2 = (hi - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin >= 0 && tmin <= maxDist ? tmin : Infinity;
}

/** Builds a fast analytical PhysicsSystem with solid ground plane at y = 0 plus roof / catwalk deck slabs. */
function makeRoofPhysics(slabs: readonly RoofBox[]): PhysicsSystem {
  const raycast = (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask?: number): RayHit | null => {
    if (mask !== undefined && (mask & CG.World) === 0 && (mask & CG.Air) === 0) return null;
    let bestT = Infinity;
    let normalY = 1;

    // Ground plane y = 0
    if (dir.y < -1e-6 && origin.y >= 0) {
      const tGround = -origin.y / dir.y;
      if (tGround >= 0 && tGround <= maxDist && tGround < bestT) {
        bestT = tGround;
        normalY = 1;
      }
    }

    // Roof / catwalk slabs
    for (const s of slabs) {
      const t = rayBoxDist(origin, dir, maxDist, s);
      if (t < bestT) {
        bestT = t;
        normalY = dir.y > 0 ? -1 : 1;
      }
    }

    if (!Number.isFinite(bestT)) return null;
    const point = origin.clone().addScaledVector(dir, bestT);
    return {
      point,
      normal: new THREE.Vector3(0, normalY, 0),
      distance: bestT,
      surface: 'concrete',
      collider: null as unknown as RayHit['collider'],
    };
  };

  return {
    raycast,
  } as unknown as PhysicsSystem;
}

/** Office indoor roof slabs (ground floor & lobby ceiling at y = 4.6..5.2, upper floor slab at y = 10.2..10.8) + open central plaza. */
const OFFICE_ROOF_SLABS: readonly RoofBox[] = [
  // Main office wing / lobby ceiling over x: [-28, -4], z: [-24, 24]
  { minX: -28, maxX: -4, minY: 4.6, maxY: 5.2, minZ: -24, maxZ: 24 },
  // East indoor office suite over x: [14, 34], z: [-22, 22]
  { minX: 14, maxX: 34, minY: 4.6, maxY: 5.2, minZ: -22, maxZ: 22 },
  // Second-story roof slab over west wing
  { minX: -28, maxX: -4, minY: 10.2, maxY: 10.8, minZ: -24, maxZ: 24 },
];

/** Kill House perimeter catwalk decks (y = 3.9..4.35) overhanging the open central courtyard. */
const KILLHOUSE_CATWALK_SLABS: readonly RoofBox[] = [
  // North catwalk deck overhanging z: [-18, -11]
  { minX: -22, maxX: 22, minY: 3.9, maxY: 4.35, minZ: -18, maxZ: -11 },
  // South catwalk deck overhanging z: [11, 18]
  { minX: -22, maxX: 22, minY: 3.9, maxY: 4.35, minZ: 11, maxZ: 18 },
  // West kill-house room roof over x: [-22, -12], z: [-11, 11]
  { minX: -22, maxX: -12, minY: 3.9, maxY: 4.35, minZ: -11, maxZ: 11 },
];

interface FakeHarness {
  ctx: Ctx;
  events: EventBus<GameEvents>;
  outpost: Outpost;
  manager: EnemyManager;
  sky: SkySlots;
  strikes: OvertimeStrikes;
  player: {
    position: THREE.Vector3;
    eye: THREE.Vector3;
    health: number;
    maxHealth: number;
    alive: boolean;
    damageTaken: number;
    hitCount: number;
    takeDamage(dmg: { amount: number }): void;
  };
  time: { elapsed: number; dt: number };
  orders: StrikeOrder[];
  cancelledIds: number[];
  explosions: number;
  setTime(t: number): void;
  advance(totalSec: number, stepSec?: number, onStep?: (t: number, dt: number) => void): void;
}

function makeHarness(opts: {
  slabs?: readonly RoofBox[];
  marks?: OvertimeMarks | null;
  playerPos?: THREE.Vector3;
  playerHp?: number;
} = {}): FakeHarness {
  const events = new EventBus<GameEvents>();
  const time = { elapsed: 10, dt: 1 / 60 };
  const physics = makeRoofPhysics(opts.slabs ?? []);

  const pos = (opts.playerPos ?? new THREE.Vector3(0, 0, 0)).clone();
  const player = {
    position: pos,
    eye: pos.clone().add(new THREE.Vector3(0, 1.65, 0)),
    health: opts.playerHp ?? 100,
    maxHealth: opts.playerHp ?? 100,
    alive: true,
    damageTaken: 0,
    hitCount: 0,
    takeDamage(dmg: { amount: number }) {
      if (!this.alive || dmg.amount <= 0) return;
      this.damageTaken += dmg.amount;
      this.hitCount++;
      this.health = Math.max(0, this.health - dmg.amount);
      if (this.health <= 0) this.alive = false;
    },
  };

  let explosions = 0;
  const ctx = {
    events,
    time,
    physics,
    player: player as unknown as PlayerSystem,
    combat: {
      explode: () => { explosions++; },
    },
    audio: { play: () => {} },
    fx: {
      smoke: () => {},
      sparks: () => {},
      explosion: () => {},
    },
    hud: {
      feed: () => {},
      hitMarker: () => {},
    },
    enemies: {
      alive: [],
      query: () => 0,
      applyDamage: () => ({}),
    },
    world: {
      nav: { groundHeight: () => 0 },
    },
    progression: {
      award: () => {},
    },
    render: null,
  } as unknown as Ctx;

  const outpost = {
    soldiers: [] as Soldier[],
    w: { ctx },
    comms: {
      speak: () => true,
      say: () => true,
      relay: () => {},
    },
    crowd: null,
  } as unknown as Outpost;

  const extraTargets: unknown[] = [];
  const manager = {
    alive: [],
    vehicles: {
      addExtra: (t: unknown) => extraTargets.push(t),
      removeExtra: (t: unknown) => {
        const i = extraTargets.indexOf(t);
        if (i >= 0) extraTargets.splice(i, 1);
      },
    },
  } as unknown as EnemyManager;

  const sky = new SkySlots();
  const strikes = new OvertimeStrikes(ctx, outpost, manager, sky, opts.marks ?? KILLHOUSE_MARKS);
  strikes.setRoll(seededRng(0x5a1234));

  const orders: StrikeOrder[] = [];
  const cancelledIds: number[] = [];
  events.on('overtime:strike', s => orders.push(s));
  events.on('overtime:strikeCancelled', e => cancelledIds.push(e.id));

  const setTime = (t: number) => {
    time.elapsed = t;
    player.eye.set(player.position.x, player.position.y + 1.65, player.position.z);
  };

  const advance = (totalSec: number, stepSec = 1 / 20, onStep?: (t: number, dt: number) => void) => {
    const steps = Math.max(1, Math.ceil(totalSec / stepSec));
    const dt = totalSec / steps;
    for (let i = 0; i < steps; i++) {
      time.elapsed += dt;
      time.dt = dt;
      onStep?.(time.elapsed, dt);
      player.eye.set(player.position.x, player.position.y + 1.65, player.position.z);
      strikes.update(dt, false);
    }
  };

  return {
    ctx,
    events,
    outpost,
    manager,
    sky,
    strikes,
    player,
    time,
    orders,
    cancelledIds,
    get explosions() { return explosions; },
    setTime,
    advance,
  };
}

let fakeUid = 100;

/** Creates a minimal Soldier mock suitable for `enlistAirLiaison`. */
function makeFakeSoldier(pos: THREE.Vector3, _ctx: Ctx, outpost: Outpost): { soldier: Soldier; enemy: Enemy } {
  const uid = fakeUid++;
  const enemy = {
    id: 'trooper',
    uid,
    alive: true,
    position: pos.clone(),
    yaw: 0,
    hp: 100,
    maxHp: 100,
    behaviours: [] as unknown[],
    char: null,
  } as unknown as Enemy;
  const soldier = {
    e: enemy,
    squad: { members: [] as Soldier[], outpost },
    fighting: true,
    sees: true,
    baseMorale: 1,
    morale: 1,
    mag: 30,
    reserve: 120,
    def: null,
  } as unknown as Soldier;
  soldier.squad.members.push(soldier);
  (outpost.soldiers as Soldier[]).push(soldier);
  return { soldier, enemy };
}

afterEach(() => {
  resetAirLiaisons();
});

// ---------------------------------------------------------------------------------------------------------------------------
// 1. Warning duration invariant (100/100)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Strike warning duration (100/100)', () => {
  it('never issues a warning shorter than STRIKES[kind].warn across 100 generated strikes', () => {
    const h = makeHarness({ marks: KILLHOUSE_MARKS });
    h.strikes.begin(overtimeRound(25)); // all 4 strike kinds unlocked, minMarkGap = 0
    h.strikes.setRoll(seededRng(20260501));

    const generated: StrikeOrder[] = [];
    for (let i = 0; i < 100; i++) {
      const kind = STRIKE_KINDS[i % STRIKE_KINDS.length]!;
      h.setTime(20 + i * 5);
      const order = h.strikes.triggerStrike(kind, {
        forceAccurate: true,
        at: { x: ((i % 7) - 3) * 3, y: 0, z: (Math.floor(i / 7) % 5 - 2) * 3 },
      });
      expect(order).not.toBeNull();
      generated.push(order!);
      // Clear active between trials so pool stays fresh
      h.strikes.clearActive();
    }

    expect(generated.length).toBe(100);
    let passed = 0;
    for (const order of generated) {
      const warn = order.hitsAt - order.markAt;
      const minWarn = STRIKES[order.kind].warn;
      expect(warn).toBeGreaterThanOrEqual(minWarn - 1e-9);
      if (warn >= minWarn - 1e-9) passed++;
    }
    expect(passed).toBe(100);
  });

  it('produces exact deterministic impact counts and footprints for all 4 strike kinds', () => {
    for (const kind of STRIKE_KINDS) {
      const order: StrikeOrder = {
        id: 1,
        kind,
        target: null,
        at: { x: 2, y: 0, z: -3 },
        yaw: 0.7,
        markAt: 10,
        hitsAt: 10 + STRIKES[kind].warn,
        seed: 0xdeadbeef,
        accurate: true,
      };
      const a = generateStrikeImpacts(order);
      const b = generateStrikeImpacts(order);
      expect(a).toEqual(b); // deterministic from seed for Stage 5N replication

      if (kind === 'shelling') {
        expect(a.length).toBe(STRIKES.shelling.count); // 4 shells
        expect(a.every(i => i.damage === STRIKES.shelling.damage && i.radius === STRIKES.shelling.radius)).toBe(true);
      } else if (kind === 'strafe') {
        expect(a.length).toBe(34);
        expect(a.every(i => i.damage === STRIKES.strafe.damage)).toBe(true);
        const span = Math.hypot(a[a.length - 1]!.x - a[0]!.x, a[a.length - 1]!.z - a[0]!.z);
        expect(span).toBeGreaterThanOrEqual(52);
        expect(span).toBeLessThanOrEqual(STRIKES.strafe.length + 0.5);
      } else if (kind === 'rocket') {
        expect(a.length).toBe(STRIKES.rocket.count); // 8 rockets
        for (const imp of a) {
          const d = Math.hypot(imp.x - order.at.x, imp.z - order.at.z);
          expect(d).toBeLessThanOrEqual(STRIKES.rocket.radius + 0.01); // inside 12 m ring (6 m radius)
        }
      } else if (kind === 'bombs') {
        expect(a.length).toBe(STRIKES.bombs.count); // 5 bombs
        expect(a.every(i => i.damage === STRIKES.bombs.damage && i.radius === STRIKES.bombs.radius)).toBe(true);
        const span = Math.hypot(a[a.length - 1]!.x - a[0]!.x, a[a.length - 1]!.z - a[0]!.z);
        expect(span).toBeCloseTo(STRIKES.bombs.length, 3); // 50 m stick
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 2. Absolute Roof Safety (0 hits in 200 trials: 100 Office indoors + 100 Kill House catwalk deck)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Absolute Roof Safety (0 hits in 200 trials)', () => {
  it('deals 0 hits in 100 Office indoor trials AND 100 Kill House catwalk deck trials (including blasts right outside doorways/edges)', () => {
    const rng = seededRng(0x700f5afe);
    let totalHits = 0;

    // 100 trials in Office indoors (west lobby & east suite, including spots right beside the open central plaza)
    for (let trial = 0; trial < 100; trial++) {
      const east = trial % 2 === 1;
      const px = east ? 14.4 + rng() * 18 : -4.4 - rng() * 22;
      const pz = (rng() - 0.5) * 40;
      const playerPos = new THREE.Vector3(px, 0, pz);
      const h = makeHarness({ slabs: OFFICE_ROOF_SLABS, marks: OFFICE_MARKS, playerPos });
      h.strikes.begin(overtimeRound(25));

      // Sanity check that overhead roof detection agrees
      expect(isUnderRoof(h.ctx.physics, playerPos, OFFICE_MARKS.ceiling)).toBe(true);

      const kind = STRIKE_KINDS[trial % STRIKE_KINDS.length]!;
      // Half the trials drop directly on the roof above the player; half drop right on the open plaza edge 1.5 m away
      // (so a naive blast radius of 9 m would reach inside if roof-safety wasn't absolute!).
      const targetAt = trial % 3 === 0
        ? { x: east ? 12.8 : -2.8, y: 0, z: pz }
        : { x: px, y: 0, z: pz };

      h.strikes.triggerStrike(kind, {
        at: targetAt,
        yaw: rng() * Math.PI * 2,
        seed: 1000 + trial,
        forceAccurate: true,
      });
      h.advance(8.0, 0.05);
      totalHits += h.player.hitCount;
      expect(h.player.damageTaken, `Office indoor trial ${trial} (${kind})`).toBe(0);
    }

    // 100 trials under Kill House catwalk decks (north, south, west) including blasts on the open yard right beside the catwalk
    for (let trial = 0; trial < 100; trial++) {
      const zone = trial % 3;
      let px = 0;
      let pz = 0;
      let edgeX = 0;
      let edgeZ = 0;
      if (zone === 0) {
        // Under north catwalk deck
        px = (rng() - 0.5) * 40;
        pz = -11.4 - rng() * 6;
        edgeX = px;
        edgeZ = -9.6; // open yard 1.8 m outside catwalk overhang
      } else if (zone === 1) {
        // Under south catwalk deck
        px = (rng() - 0.5) * 40;
        pz = 11.4 + rng() * 6;
        edgeX = px;
        edgeZ = 9.6;
      } else {
        // Under west kill-house roof
        px = -12.4 - rng() * 9;
        pz = (rng() - 0.5) * 20;
        edgeX = -10.5;
        edgeZ = pz;
      }
      const playerPos = new THREE.Vector3(px, 0, pz);
      const h = makeHarness({ slabs: KILLHOUSE_CATWALK_SLABS, marks: KILLHOUSE_MARKS, playerPos });
      h.strikes.begin(overtimeRound(25));

      expect(isUnderRoof(h.ctx.physics, playerPos, KILLHOUSE_MARKS.ceiling)).toBe(true);

      const kind = STRIKE_KINDS[trial % STRIKE_KINDS.length]!;
      const targetAt = trial % 2 === 0 ? { x: edgeX, y: 0, z: edgeZ } : { x: px, y: 0, z: pz };

      h.strikes.triggerStrike(kind, {
        at: targetAt,
        yaw: rng() * Math.PI * 2,
        seed: 5000 + trial,
        forceAccurate: true,
      });
      h.advance(8.0, 0.05);
      totalHits += h.player.hitCount;
      expect(h.player.damageTaken, `Kill House catwalk trial ${trial} (${kind})`).toBe(0);
    }

    expect(totalHits).toBe(0);
    expect(ROOF_SKY_MASK).toBe(CG.World | CG.Air);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 3. Lethality vs Escape Fairness (stationary >= 80 dmg or dies; runner <= 20 dmg in >= 95/100 trials)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Stationary lethality vs Runner escape fairness', () => {
  it('deals >= 80 damage or kills a stationary bot in the center of each strike mark', () => {
    for (const kind of STRIKE_KINDS) {
      let avgDamage = 0;
      let lethalCount = 0;
      const trials = 16;
      for (let i = 0; i < trials; i++) {
        const h = makeHarness({ slabs: [], marks: KILLHOUSE_MARKS, playerPos: new THREE.Vector3(0, 0, 0), playerHp: 200 });
        h.strikes.begin(overtimeRound(25));
        h.strikes.triggerStrike(kind, {
          at: { x: 0, y: 0, z: 0 },
          yaw: (i / trials) * Math.PI * 2,
          seed: 900 + i * 31,
          forceAccurate: true,
        });
        h.advance(8.0, 0.04);
        avgDamage += h.player.damageTaken;
        if (h.player.damageTaken >= 80 || !h.player.alive) lethalCount++;
      }
      avgDamage /= trials;
      expect(avgDamage, `stationary avg damage for ${kind}`).toBeGreaterThanOrEqual(80);
      expect(lethalCount, `stationary >=80 dmg count for ${kind}`).toBeGreaterThanOrEqual(trials - 1);
    }
  });

  it('allows a bot that runs out when the mark appears to take <= 20 damage in >= 95/100 trials', () => {
    const rng = seededRng(0xe5ca9e01);
    const RUN_SPEED = 9.0; // player run speed (~8.5–10 m/s)
    const REACTION_DELAY = 0.25; // realistic 250 ms human reaction time after mark appears
    let safeEscapes = 0;

    for (let trial = 0; trial < 100; trial++) {
      const kind = STRIKE_KINDS[trial % STRIKE_KINDS.length]!;
      const yaw = rng() * Math.PI * 2;
      const h = makeHarness({ slabs: [], marks: KILLHOUSE_MARKS, playerPos: new THREE.Vector3(0, 0, 0), playerHp: 100 });
      h.strikes.begin(overtimeRound(25));

      const order = h.strikes.triggerStrike(kind, {
        at: { x: 0, y: 0, z: 0 },
        yaw,
        seed: 7700 + trial,
        forceAccurate: true,
      })!;
      expect(order).not.toBeNull();

      // For linear strikes (strafe, bombs), run perpendicular to the line; for circular (shelling, rocket), run straight out.
      const escapeDir = (kind === 'strafe' || kind === 'bombs')
        ? new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).normalize()
        : new THREE.Vector3(Math.cos(trial), 0, Math.sin(trial)).normalize();

      h.advance(8.0, 0.04, (t, dt) => {
        if (t >= order.markAt + REACTION_DELAY) {
          h.player.position.addScaledVector(escapeDir, RUN_SPEED * dt);
        }
      });

      if (h.player.damageTaken <= 20) safeEscapes++;
    }

    expect(safeEscapes).toBeGreaterThanOrEqual(95);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 4. Air Liaison alive vs dead (observerUp, >= 12 m spread, every 3rd cancelled)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Air Liaison accuracy, observerUp fact, and blind-fire degradation', () => {
  it('keeps strikes accurate and observerUp=true while Air Liaison is alive with LOS', () => {
    const h = makeHarness({ slabs: [], marks: KILLHOUSE_MARKS, playerPos: new THREE.Vector3(4, 0, -2) });
    const facts: boolean[] = [];
    h.events.on('overtime:fact', f => {
      if (f.fact === 'observerUp') facts.push(f.on);
    });

    const { soldier } = makeFakeSoldier(new THREE.Vector3(24, 0, -2), h.ctx, h.outpost);
    enlistAirLiaison(soldier);
    expect(isObserverUp()).toBe(true);
    expect(facts[facts.length - 1]).toBe(true);

    h.strikes.begin(overtimeRound(25));
    const order = h.strikes.triggerStrike('shelling', { seed: 42 })!;
    expect(order).not.toBeNull();
    expect(order.accurate).toBe(true);
    expect(Math.hypot(order.at.x - 4, order.at.z - -2)).toBeLessThan(0.01);
  });

  it('scatters >= 12 m from last-seen AND cancels every 3rd strike when Air Liaison is dead', () => {
    const h = makeHarness({ slabs: [], marks: KILLHOUSE_MARKS, playerPos: new THREE.Vector3(0, 0, 0) });
    const { soldier, enemy } = makeFakeSoldier(new THREE.Vector3(22, 0, 0), h.ctx, h.outpost);
    enlistAirLiaison(soldier);
    expect(isObserverUp()).toBe(true);

    // Record last-seen location while Liaison is alive, then kill him!
    const lastSeen = { x: 5, y: 0, z: -4 };
    h.strikes.recordSighting(null, lastSeen);
    enemy.alive = false;
    h.events.emit('enemy:killed', { enemy } as unknown as GameEvents['enemy:killed']);
    h.strikes.update(0.05, false);
    expect(isObserverUp()).toBe(false);

    // Move player somewhere else to ensure blind strikes anchor to lastSeen, not live position
    h.player.position.set(-15, 0, 12);

    h.strikes.begin(overtimeRound(25));
    h.strikes.setRoll(seededRng(0xb11ad5));

    let orderedCount = 0;
    let cancelledCount = 0;
    const totalAttempts = 30;
    for (let i = 0; i < totalAttempts; i++) {
      h.setTime(50 + i * 6);
      const order = h.strikes.triggerStrike('shelling', { seed: 300 + i });
      if (order === null) {
        cancelledCount++;
      } else {
        orderedCount++;
        expect(order.accurate).toBe(false);
        const distFromLastSeen = Math.hypot(order.at.x - lastSeen.x, order.at.z - lastSeen.z);
        expect(distFromLastSeen).toBeGreaterThanOrEqual(LIAISON_RULES.missWide - 1e-6); // >= 12 m!
        h.strikes.clearActive();
      }
    }

    // Exactly every 3rd blind strike cancelled (10 out of 30)
    expect(cancelledCount).toBe(10);
    expect(orderedCount).toBe(20);
    expect(h.strikes.stats.cancelledBlind).toBe(10);
    expect(h.cancelledIds.length).toBe(10);

    // Direct helper test across 50 seeds confirms spread >= 12 m always
    const rng = seededRng(0x9999);
    for (let i = 0; i < 50; i++) {
      const blind = computeBlindTarget(lastSeen, rng);
      expect(Math.hypot(blind.x - lastSeen.x, blind.z - lastSeen.z)).toBeGreaterThanOrEqual(12 - 1e-6);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 5. Strafe jet shoot-down cancels the run
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Shooting down the strafe jet cancels the run', () => {
  it('cancels the strafing run with 0 impacts when the incoming jet is shot down before hitsAt', () => {
    const h = makeHarness({ slabs: [], marks: KILLHOUSE_MARKS, playerPos: new THREE.Vector3(0, 0, 0) });
    h.strikes.begin(overtimeRound(19)); // R19 ordinary round with strafe unlocked

    const order = h.strikes.triggerStrike('strafe', {
      at: { x: 0, y: 0, z: 0 },
      yaw: 0,
      seed: 1234,
      forceAccurate: true,
    })!;
    expect(order).not.toBeNull();
    expect(order.kind).toBe('strafe');

    // Advance 1.2 s into the 3.0 s warning window: jet is inbound, no impacts yet
    h.advance(1.2, 0.05);
    const jet = h.strikes.jetOf(order.id);
    expect(jet).not.toBeNull();
    expect(jet!.alive).toBe(true);
    expect(h.strikes.stats.impacts).toBe(0);

    // Shoot down the jet with sufficient damage!
    const downed = jet!.damage(STRAFE_JET_HP + 25, 'railgun');
    expect(downed).toBe(true);
    expect(jet!.alive).toBe(false);
    expect(h.strikes.stats.cancelledJetDown).toBe(1);
    expect(h.cancelledIds).toContain(order.id);

    // Advance well past hitsAt: ZERO cannon impacts and ZERO player damage!
    h.advance(6.0, 0.05);
    expect(h.strikes.stats.impacts).toBe(0);
    expect(h.player.damageTaken).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 6. Spacing (`minMarkGap` = 3 s before R24) & Strict Round Gating
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Spacing & Strict Round Gating', () => {
  it('never places 2 marks within 3 s on the same player before round 24, and permits tighter spacing from R24+', () => {
    const h = makeHarness({ marks: KILLHOUSE_MARKS });
    h.strikes.begin(overtimeRound(19)); // R19: minMarkGap = 3 s

    h.setTime(100);
    const first = h.strikes.triggerStrike('shelling', { forceAccurate: true, targetId: 'p1' });
    expect(first).not.toBeNull();

    // 1.5 s later (< 3 s) on same player -> blocked!
    h.setTime(101.5);
    const blocked = h.strikes.triggerStrike('rocket', { forceAccurate: true, targetId: 'p1' });
    expect(blocked).toBeNull();

    // 2.95 s later (< 3 s) on same player -> still blocked!
    h.setTime(102.95);
    expect(h.strikes.triggerStrike('strafe', { forceAccurate: true, targetId: 'p1' })).toBeNull();

    // Different player at 101.5 s -> allowed!
    h.setTime(101.5);
    expect(h.strikes.triggerStrike('rocket', { forceAccurate: true, targetId: 'p2' })).not.toBeNull();

    // 3.05 s later (>= 3 s) on p1 -> allowed!
    h.setTime(103.05);
    expect(h.strikes.triggerStrike('bombs', { forceAccurate: true, targetId: 'p1' })).not.toBeNull();

    // From round 25+ (first ordinary round >= 24; R24 is a boss round!), minMarkGap is 0
    const r25 = overtimeRound(25);
    expect(r25.sky.minMarkGap).toBe(0);
    h.strikes.begin(r25);
    h.setTime(200);
    expect(h.strikes.triggerStrike('shelling', { forceAccurate: true, targetId: 'p1' })).not.toBeNull();
    h.setTime(200.5);
    expect(h.strikes.triggerStrike('rocket', { forceAccurate: true, targetId: 'p1' })).not.toBeNull();
  });

  it('produces 0 strikes on rounds 1–10, round 11, all machine rounds, and all boss rounds', () => {
    const h = makeHarness({ marks: KILLHOUSE_MARKS });

    // Before Overtime begins (rounds 1–10: `begin` is never called / round is null)
    expect(h.strikes.triggerStrike('shelling')).toBeNull();
    h.advance(60, 0.5);
    expect(h.orders.length).toBe(0);

    // Every special / non-strike round across R11..R40 (round 11 + all machine rounds + all boss rounds)
    let specialCount = 0;
    for (let rNum = 11; rNum <= 40; rNum++) {
      const r = overtimeRound(rNum);
      if (r.round >= 12 && r.miniBoss === null && r.boss === null) continue;
      specialCount++;
      expect(h.strikes.isRoundEligible(r), `round ${rNum} eligibility`).toBe(false);
      h.strikes.begin(r);
      for (const kind of STRIKE_KINDS) {
        expect(h.strikes.triggerStrike(kind), `round ${rNum} ${kind}`).toBeNull();
      }
      // Run active combat for 60 s and confirm 0 automatic strikes fire
      for (let t = 0; t < 120; t++) {
        h.time.elapsed += 0.5;
        h.strikes.update(0.5, true);
      }
      expect(h.orders.length, `round ${rNum} orders`).toBe(0);
    }
    expect(specialCount).toBeGreaterThanOrEqual(8);

    // Ordinary round 12 -> shelling only (not strafe/rocket/bombs)
    h.strikes.begin(overtimeRound(12));
    expect(h.strikes.triggerStrike('strafe')).toBeNull();
    expect(h.strikes.triggerStrike('rocket')).toBeNull();
    expect(h.strikes.triggerStrike('bombs')).toBeNull();
    expect(h.strikes.triggerStrike('shelling', { forceAccurate: true })).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 7. Bomb stick performance budget (< 2 ms worst frame)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Bomb stick performance (< 2 ms worst frame)', () => {
  it('completes a full 5-bomb stick tick loop well under 2 ms on its worst frame', () => {
    const h = makeHarness({ slabs: KILLHOUSE_CATWALK_SLABS, marks: KILLHOUSE_MARKS, playerPos: new THREE.Vector3(0, 0, 0) });
    h.strikes.begin(overtimeRound(25));

    // Trigger two overlapping bomb sticks to stress-test the worst case
    h.strikes.triggerStrike('bombs', { at: { x: 0, y: 0, z: 0 }, yaw: 0.4, seed: 111, forceAccurate: true });
    h.strikes.triggerStrike('bombs', { at: { x: 8, y: 0, z: -6 }, yaw: 1.2, seed: 222, forceAccurate: true });

    let worstMs = 0;
    for (let i = 0; i < 400; i++) {
      h.time.elapsed += 1 / 60;
      const t0 = performance.now();
      h.strikes.update(1 / 60, false);
      const dtMs = performance.now() - t0;
      if (dtMs > worstMs) worstMs = dtMs;
    }

    expect(h.strikes.stats.impacts).toBe(10); // 2 x 5 bombs
    expect(worstMs).toBeLessThan(2.0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 8. Air Liaison registration, seating, and 2 m whip aerial geometry
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Air Liaison registration, seating, and geometry', () => {
  it('registers airLiaison cleanly and follows TROOPS.airLiaison seating caps (R12+, 1 alive / 2 from R20)', () => {
    expect(isBuilt('airLiaison')).toBe(true);
    expect(TROOPS.airLiaison.from).toBe(12);
    expect(TROOPS.airLiaison.numbers.aerial).toBe(2);

    const ledger = new TroopLedger();
    // Round 11: before from=12 -> never seated
    ledger.begin(overtimeRound(11));
    expect(ledger.seat({ members: ['trooper', 'trooper', 'gunner'], way: 'gate' })).not.toBe('airLiaison');

    // Round 12: airLiaison available (max 1 alive)
    const r12 = overtimeRound(12);
    const l12 = r12.troops.find(t => t.troop === 'airLiaison');
    expect(l12).toBeDefined();
    expect(l12!.alive).toBe(1);
    expect(TROOPS.airLiaison.ration.perSquad).toBe(1);

    // Round 20+: max 2 alive
    const r20 = overtimeRound(20);
    const l20 = r20.troops.find(t => t.troop === 'airLiaison');
    expect(l20).toBeDefined();
    expect(l20!.alive).toBe(2);
    expect(TROOPS.airLiaison.ration.alive).toEqual([{ from: 12, n: 1 }, { from: 20, n: 2 }]);
  });

  it('builds a 2.0 m whip aerial with visible pennant, radio pack, and boxy eye designator', () => {
    const geom = measureAirLiaisonGeometry();
    expect(geom.aerialHeight).toBeGreaterThanOrEqual(AIR_LIAISON_AERIAL_HEIGHT - 0.05);
    expect(geom.aerialHeight).toBeLessThanOrEqual(AIR_LIAISON_AERIAL_HEIGHT + 0.15);
    // Top of aerial towers clearly above the ~1.85 m plain trooper silhouette (readable at 25 m!)
    expect(geom.aerialTopWorldY).toBeGreaterThanOrEqual(3.2);
    expect(geom.pennantHeight).toBeGreaterThanOrEqual(0.12);
    expect(geom.pennantLength).toBeGreaterThanOrEqual(0.22);
    expect(geom.hasDesignator).toBe(true);
    expect(geom.hasRadioPack).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 9. Staged dialogue JSON validation (tools/voice/ot-5a-strikes-lines.json)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 5A: Staged dialogue lines for Stage 3W', () => {
  it('contains >= 12 Air Liaison lines, mid-count cut-offs, squad warnings, >= 4 Whitcombe exchanges, all < 110 chars', () => {
    const raw = readFileSync(resolve(process.cwd(), 'tools/voice/ot-5a-strikes-lines.json'), 'utf8');
    const data = JSON.parse(raw) as {
      troop: string;
      stage: string;
      own: { id: string; text: string }[];
      cutoff: { id: string; text: string }[];
      squad: { id: string; text: string }[];
      commandExchanges: { id: string; participants: string[]; turns: { id: string; text: string }[] }[];
    };

    expect(data.troop).toBe('airLiaison');
    expect(data.stage).toBe('5A');
    expect(data.own.length).toBeGreaterThanOrEqual(12);
    expect(data.cutoff.length).toBeGreaterThanOrEqual(2);
    expect(data.squad.length).toBeGreaterThanOrEqual(6);
    const whitcombeExchanges = data.commandExchanges.filter(ex => ex.participants.includes('gwhit'));
    expect(whitcombeExchanges.length).toBeGreaterThanOrEqual(4);

    // Confirm signature mid-count cut-off & squad warnings are present
    expect(data.cutoff.some(l => l.text.includes('—'))).toBe(true);
    expect(data.squad.some(l => l.text.includes('Fast air inbound'))).toBe(true);
    expect(data.squad.some(l => l.text.includes("Observer's down"))).toBe(true);

    const allTexts = [
      ...data.own.map(l => ({ id: l.id, text: l.text })),
      ...data.cutoff.map(l => ({ id: l.id, text: l.text })),
      ...data.squad.map(l => ({ id: l.id, text: l.text })),
      ...data.commandExchanges.flatMap(ex => ex.turns.map(t => ({ id: t.id, text: t.text }))),
    ];
    const seenIds = new Set<string>();
    for (const item of allTexts) {
      expect(seenIds.has(item.id), `duplicate id ${item.id}`).toBe(false);
      seenIds.add(item.id);
      expect(item.text.length, `${item.id} length`).toBeLessThan(110);
      expect(item.text.trim().length, `${item.id} non-empty`).toBeGreaterThan(4);
    }
  });
});
