/**
 * Special Quiver missile flight, guidance, fuzing, warheads, MIRV bus splitting, delayed-fuse lodging & ragdoll thrust,
 * and helix endings (Braid charge, Air burst).
 *
 * `Projectiles.ts` delegates Quiver-tagged rockets (`p.quiver.active`) here so every mod stays modular, pooled,
 * allocation-free in hot paths, and bounded by hard caps (especially MIRV x Cluster and Delayed Fuse lodging).
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CG, type CharacterInstance, type Ctx, type ExplosionKind, type RayHit } from '../core/contracts';
import type { EnemyInstance, ExplosionSpec, MissileTarget, ProjectileSpec, ShotSpec } from '../core/gameplay';
import { clamp, rand, randomInCone } from '../core/math';
import { bombletCarpet, type BombletSpec } from '../frame/bomblets';
import type { GoreRegion } from '../characters/rig';
import type { Combat } from './Combat';
import type { Projectile } from './Projectiles';
import { TUNING } from './data';
import { retarget, turnToward } from './swarm';
import {
  HELIX_END, MOTOR, QUIVER_MODS, WARHEAD, WARHEAD_SOURCE, charged, clearQuiverRound, emptyRound, flyingKind, isNanoRound, quiverSpecial,
  ramBodies, samFirst, type QuiverRound,
} from './quiverMods';
import {
  burstOf, burstWarhead, clearRun, endBraid, endRing, endSky, endStep, jumboBlast, jumboLook, jumboPlaces, pickUnder, ramThrough, sendNails, upthrust,
  walkTrail, type Burst,
} from './quiverEndings';

declare module '../core/contracts' {
  interface GoreSystem {
    /**
     * Continuous rocket-motor thrust on a ragdoll bone at `point` (Delayed Fuse), the whole body thrown up to `maxSpeed` m/s.
     * Returns true if the body is owned/active. Cosmetic on every screen: a ragdoll is each screen's own.
     */
    thrustBone?(char: CharacterInstance, bone: number, point: THREE.Vector3, impulse: THREE.Vector3, maxSpeed?: number): boolean;
  }
}

export const QPHASE = {
  normal: 0,
  climb: 1,
  circle: 2,
  dive: 3,
  lodged: 4,
  /** Cordon: opening out from the point to its place on the ring. */
  open: 5,
  /** Procession: going on past the point to its own step. */
  walk: 6,
  /** Loiter on a right click: turning over the point until somebody comes. */
  hover: 7,
  /** Ground runner: down on the floor and running. */
  skim: 8,
} as const;
export type QuiverPhase = (typeof QPHASE)[keyof typeof QPHASE];

/** Pooled per-projectile state for Quiver mods. Zero allocations after pool creation. */
export interface QuiverState {
  active: boolean;
  round: QuiverRound;
  phase: QuiverPhase;
  timer: number;
  /** Previous unit line-of-sight vector for SAM proportional navigation. */
  prevLos: THREE.Vector3;
  hasLos: boolean;
  /** Previous target position for velocity estimation when a target lacks `.velocity`. */
  prevTargetPos: THREE.Vector3;
  hasTargetPos: boolean;
  /** Orbit center (Loiter) or target ground point (Top Attack). */
  anchor: THREE.Vector3;
  /** Ceiling-clamped cruise altitude (Loiter / Top Attack). */
  climbY: number;
  /** Orbit direction (+1 or -1) for Loiter. */
  orbitSign: number;
  /** Delayed fuse lodging state (self-contained: bone, enemy, or world/vehicle collider). */
  lodgeChar: CharacterInstance | null;
  /** The pooled body's number when it was struck (`CharacterInstance.epoch`): a different one is a different body. */
  lodgeEpoch: number;
  lodgeEnemy: EnemyInstance | null;
  /** The enemy's uid when it was struck: a pooled enemy given to someone else has another. */
  lodgeUid: number;
  lodgeBone: number;
  lodgeLocal: THREE.Vector3;
  lodgeAxis: THREE.Vector3;
  lodgeNormal: THREE.Vector3;
  lodgeColl: RAPIER.Collider | null;
  lodgeCollLocal: THREE.Vector3;
  lodgeCollAxis: THREE.Vector3;
  /** Lodged aircraft / vehicle target (SAM + Delayed Fuse). */
  lodgeTarget: MissileTarget | null;
  lodgeAir: boolean;
  lodgeSmoke: number;
  lodgeSparks: number;
  lodgeWobble: number;
  /** Cached missile travel unit direction for Tandem/Flechette/Braid/Airburst. */
  lastDir: THREE.Vector3;
  /** Ram motor: men it may still go through. */
  rams: number;
  /** Its ending let it live on (a Cordon opening, a fuse thrown in): whoever ended it must not. Read and cleared at once. */
  stay: boolean;
  /** It has already waited over its point (Loiter on a right click). */
  waited: boolean;
  /** Cordon: metres out to its place. Procession: metres still to walk. */
  span: number;
  /** Cordon: its place round the ring, radians. Procession: metres to its next puff. */
  turn: number;
}

export function createQuiverState(): QuiverState {
  return {
    active: false,
    round: emptyRound(),
    phase: QPHASE.normal,
    timer: 0,
    prevLos: new THREE.Vector3(),
    hasLos: false,
    prevTargetPos: new THREE.Vector3(),
    hasTargetPos: false,
    anchor: new THREE.Vector3(),
    climbY: 0,
    orbitSign: 1,
    lodgeChar: null,
    lodgeEpoch: 0,
    lodgeEnemy: null,
    lodgeUid: 0,
    lodgeBone: -1,
    lodgeLocal: new THREE.Vector3(),
    lodgeAxis: new THREE.Vector3(0, 0, -1),
    lodgeNormal: new THREE.Vector3(),
    lodgeColl: null,
    lodgeCollLocal: new THREE.Vector3(),
    lodgeCollAxis: new THREE.Vector3(0, 0, -1),
    lodgeTarget: null,
    lodgeAir: false,
    lodgeSmoke: 0,
    lodgeSparks: 0,
    lodgeWobble: 0,
    lastDir: new THREE.Vector3(0, 0, -1),
    rams: 0,
    stay: false,
    waited: false,
    span: 0,
    turn: 0,
  };
}

export function clearQuiverState(s: QuiverState): void {
  s.active = false;
  clearQuiverRound(s.round);
  s.phase = QPHASE.normal;
  s.timer = 0;
  s.hasLos = false;
  s.hasTargetPos = false;
  s.climbY = 0;
  s.orbitSign = 1;
  s.lodgeChar = null;
  s.lodgeEpoch = 0;
  s.lodgeEnemy = null;
  s.lodgeUid = 0;
  s.lodgeBone = -1;
  s.lodgeNormal.set(0, 0, 0);
  s.lodgeColl = null;
  s.lodgeTarget = null;
  s.lodgeAir = false;
  s.lodgeSmoke = 0;
  s.lodgeSparks = 0;
  s.lodgeWobble = 0;
  s.lastDir.set(0, 0, -1);
  s.rams = 0;
  s.stay = s.waited = false;
  s.span = s.turn = 0;
}

// ---------------------------------------------------------------------------------------------
// Scratch vectors & reusable specs (zero hot-path allocations)
// ---------------------------------------------------------------------------------------------

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _v6 = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
/** A Cluster or Flechette round's mark (`warheadLine`, `checkStandoff`), apart from the scratch the callers hold. */
const _aimAt = new THREE.Vector3();
const _aimTo = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _near: EnemyInstance[] = [];
const _hulls: MissileTarget[] = [];
const _cands: MissileTarget[] = [];
const _mirvTargets: (MissileTarget | null)[] = [];
const EMPTY_LIVE: readonly Projectile[] = [];
const _bombletSpec: BombletSpec = {
  count: 7, length: 7, width: 5.5, ripple: 0.45, blastRadius: 2.4, damage: 48,
  circular: false, source: 'quiver_cluster', cosmetic: false,
};
const _blastSpec: ExplosionSpec = {
  radius: 5, damage: 170, kind: 'rocket', source: 'quiver', team: 'player',
};
const _dartSpec: ShotSpec = {
  damage: 34, source: 'quiver_flechette', team: 'player', maxDistance: 24,
  force: 16, severMult: 3.2, type: 'pellet', pierce: 2, impactScale: 1.15, tracer: 'flechette',
};
const _childSpec: ProjectileSpec = {
  origin: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'rocket', team: 'player',
  damage: 55, source: 'quiver',
};
const _childRound: QuiverRound = { ...emptyRound(), child: true };
const _childExplosion: Omit<ExplosionSpec, 'team' | 'source'> = { radius: 3, damage: 55, kind: 'rocket' };

/** Active nano rockets (`micro && child`), counted directly from `live` so Micro + MIRV stays within pool caps. */
function countNano(live: readonly Projectile[]): number {
  let n = 0;
  for (let i = 0; i < live.length; i++) {
    const q = live[i]!.quiver;
    if (q.active && isNanoRound(q.round)) n++;
  }
  return n;
}

/** Global caps for active loiterers and active lodged fuse rounds, counted directly from `live`. */
function countPhase(live: readonly Projectile[], phase: QuiverPhase, motor?: number): number {
  let n = 0;
  for (let i = 0; i < live.length; i++) {
    const q = live[i]!.quiver;
    if (!q.active) continue;
    if (phase === QPHASE.lodged) {
      if (q.phase === QPHASE.lodged) n++;
    } else if (motor !== undefined && q.round.motor === motor && (q.phase === QPHASE.climb || q.phase === QPHASE.circle)) {
      n++;
    }
  }
  return n;
}

function rayDist(ctx: Ctx, origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number {
  const phys = ctx.physics;
  if (!phys) return Infinity;
  if (typeof phys.raycastInto === 'function') {
    return phys.raycastInto(origin, dir, maxDist, CG.World, _hit) ? _hit.distance : Infinity;
  }
  const h = phys.raycast?.(origin, dir, maxDist, CG.World);
  return h ? h.distance : Infinity;
}

function ceilingAt(ctx: Ctx, x: number, y: number, z: number, maxH: number): number {
  _v5.set(x, y + 0.5, z);
  const d = rayDist(ctx, _v5, UP, maxH);
  return Number.isFinite(d) ? y + 0.5 + d : Infinity;
}

/**
 * The height a loiterer may circle at over (`ax`, `az`), climbing from (`x`, `y`, `z`): `want`, or 2 m under the lower of
 * the ceilings over the shooter and over the orbit, whichever is lower. Top attack's rule (`initQuiverProjectile`).
 */
function loiterCeiling(ctx: Ctx, x: number, y: number, z: number, ax: number, az: number, want: number): number {
  const reach = want - y + 6;
  const here = ceilingAt(ctx, x, y, z, reach);
  const there = ceilingAt(ctx, ax, y, az, reach);
  return Math.min(want, Math.min(here, there) - 2);
}

function basisFrom(dir: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3): void {
  if (Math.abs(dir.y) > 0.94) right.set(1, 0, 0).cross(dir);
  else right.crossVectors(dir, UP);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  else right.normalize();
  up.crossVectors(right, dir).normalize();
}

// ---------------------------------------------------------------------------------------------
// Initialization on spawn
// ---------------------------------------------------------------------------------------------

/** Initializes `p.quiver` from `spec.quiver` when a Quiver missile spawns. */
export function initQuiverProjectile(ctx: Ctx, p: Projectile, spec: ProjectileSpec, live: readonly Projectile[]): void {
  const qs = p.quiver;
  clearQuiverState(qs);
  if (!quiverSpecial(spec.quiver)) return;
  const src = spec.quiver;
  qs.active = true;
  Object.assign(qs.round, src);
  if (p.velocity.lengthSq() > 1e-6) qs.lastDir.copy(p.velocity).normalize();
  qs.rams = ramBodies(src);

  // Ground runner: down onto the floor as soon as it is out of the tube. Not after an aircraft.
  if (src.motor === MOTOR.skim && !p.helix && !src.child && !(p.target && samAirTarget(ctx, p.target))) qs.phase = QPHASE.skim;

  // Loiter motor: dumb-fired missiles climb and circle hunting for targets (within global cap).
  // With SAM fitted, climbs to a higher CAP orbit (`sam.loiterHeight`) hunting aircraft first, then vehicles & ground troops.
  if (src.motor === MOTOR.loiter && !p.target && !p.helix && !src.child) {
    if (countPhase(live, QPHASE.climb, MOTOR.loiter) < QUIVER_MODS.loiter.flying) {
      const m = QUIVER_MODS.loiter;
      const wantH = src.sam ? QUIVER_MODS.sam.loiterHeight : m.height;
      // Anchor slightly ahead of the shooter so the orbit sits cleanly downrange.
      _v6.copy(p.position).addScaledVector(qs.lastDir, src.sam ? 20 : 12);
      const climbY = loiterCeiling(ctx, p.position.x, p.position.y, p.position.z, _v6.x, _v6.z, p.position.y + wantH);
      // Indoors (less than `least` m of room under the ceiling) it does not loiter: it flies on as a plain missile.
      if (climbY - p.position.y >= m.least) {
        qs.phase = QPHASE.climb;
        qs.timer = m.climb;
        qs.orbitSign = (p.serial & 1) === 0 ? 1 : -1;
        qs.anchor.copy(_v6);
        qs.climbY = climbY;
        // Extend lifetime to cover climb + full loiter + terminal dive.
        p.life = Math.max(p.life, m.climb + m.seconds + (src.sam ? 6.0 : 4.5));
      }
    }
  } else if (src.motor === MOTOR.top && !p.helix && !src.child) {
    // Top attack: SAM skips top attack against aircraft (keeps lead pursuit + proximity fuse) or steep sky dumb-shots,
    // and flies a fast high top-attack loft against ground targets (tanks, vehicles, sites, soldiers).
    const samSkipAir = src.sam && ((p.target && samAirTarget(ctx, p.target)) || (!p.target && qs.lastDir.y > 0.35));
    if (!samSkipAir) {
      const m = QUIVER_MODS.top;
      const wantH = src.sam ? QUIVER_MODS.sam.topHeight : m.height;
      const dumbReach = src.sam ? 45 : 28;
      const tx = p.target ? p.target.center.x : p.position.x + qs.lastDir.x * dumbReach;
      const ty = p.target ? p.target.center.y : p.position.y;
      const tz = p.target ? p.target.center.z : p.position.z + qs.lastDir.z * dumbReach;
      const ceilHere = ceilingAt(ctx, p.position.x, p.position.y, p.position.z, wantH + 8);
      // Start the ceiling ray clear of a tall target's own hull/turret (e.g. a tank's 3 m turret sits in CG.World).
      const targetClear = p.target ? Math.min(3.5, Math.max(0.5, (p.target.paintRadius ?? 0) * 0.75 + 0.5)) : 0.5;
      const ceilThere = ceilingAt(ctx, tx, ty + targetClear - 0.5, tz, wantH + 8);
      const maxY = Math.min(ceilHere, ceilThere) - m.clearance;
      const baseY = Math.max(p.position.y, ty);
      if (maxY - baseY >= m.least) {
        qs.phase = QPHASE.climb;
        qs.anchor.set(tx, ty, tz);
        qs.climbY = Math.min(ty + wantH, maxY);
        p.life = Math.max(p.life, 8.5);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Pure guidance math (exported for unit tests)
// ---------------------------------------------------------------------------------------------

/**
 * Computes the unit intercept direction for a missile at `pos` (speed `missileSpeed`) chasing a target at `targetPos`
 * moving at `targetVel` (lead pursuit + 3D Proportional Navigation acceleration blended by `pnGain`).
 * Writes into `out` and returns it.
 */
export function computeSamGuidance(
  pos: THREE.Vector3,
  vel: THREE.Vector3,
  targetPos: THREE.Vector3,
  targetVel: THREE.Vector3,
  prevLos: THREE.Vector3,
  hasPrevLos: boolean,
  dt: number,
  topSpeed: number,
  pnGain: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const rx = targetPos.x - pos.x;
  const ry = targetPos.y - pos.y;
  const rz = targetPos.z - pos.z;
  const dist = Math.hypot(rx, ry, rz);
  if (dist < 1e-3) return out.copy(vel).normalize();
  const invD = 1 / dist;
  const lx = rx * invD, ly = ry * invD, lz = rz * invD;

  // Quadratic intercept time: |R + Vt * t|^2 = (Vm * t)^2.
  const vm = Math.max(vel.length(), topSpeed * 0.85, 40);
  const vtx = targetVel.x, vty = targetVel.y, vtz = targetVel.z;
  const a = vtx * vtx + vty * vty + vtz * vtz - vm * vm;
  const b = 2 * (rx * vtx + ry * vty + rz * vtz);
  const c = dist * dist;
  let tGo = dist / vm;
  if (Math.abs(a) < 1e-4) {
    if (b < -1e-4) tGo = clamp(-c / b, 0, 5.5);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      const t1 = (-b - s) / (2 * a);
      const t2 = (-b + s) / (2 * a);
      let best = Infinity;
      if (t1 > 0) best = t1;
      if (t2 > 0 && t2 < best) best = t2;
      if (Number.isFinite(best)) tGo = clamp(best, 0, 5.5);
    }
  }
  out.set(rx + vtx * tGo, ry + vty * tGo, rz + vtz * tGo);
  if (out.lengthSq() > 1e-6) out.normalize();
  else out.set(lx, ly, lz);

  // Add 3D Proportional Navigation rate term: N * (omega x los) nudges the nose ahead of target maneuvers.
  if (hasPrevLos && dt > 1e-4) {
    const ox = (prevLos.y * lz - prevLos.z * ly) / dt;
    const oy = (prevLos.z * lx - prevLos.x * lz) / dt;
    const oz = (prevLos.x * ly - prevLos.y * lx) / dt;
    // omega x los gives transverse LOS rotation direction
    const px = oy * lz - oz * ly;
    const py = oz * lx - ox * lz;
    const pz = ox * ly - oy * lx;
    const pnScale = clamp(pnGain * 0.14, 0, 0.75);
    out.x += px * pnScale;
    out.y += py * pnScale;
    out.z += pz * pnScale;
    if (out.lengthSq() > 1e-6) out.normalize();
  }
  return out;
}

/**
 * Closest distance between moving segment `[a, b]` and point `pt`, plus fraction `s` in [0, 1] along `[a, b]`.
 * Used by SAM proximity fuse so high-speed (190 m/s) missiles never tunnel past fast jets.
 */
export function segmentPointClosest(
  a: THREE.Vector3,
  b: THREE.Vector3,
  pt: THREE.Vector3,
  outPoint: THREE.Vector3,
): { readonly dist: number; readonly s: number } {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const ab2 = abx * abx + aby * aby + abz * abz;
  let s = 0;
  if (ab2 > 1e-8) {
    s = clamp(((pt.x - a.x) * abx + (pt.y - a.y) * aby + (pt.z - a.z) * abz) / ab2, 0, 1);
  }
  outPoint.set(a.x + abx * s, a.y + aby * s, a.z + abz * s);
  // One shared answer, filled again by the next call: read it at once (the SAM fuse asks once per hull per frame).
  _closest.dist = outPoint.distanceTo(pt);
  _closest.s = s;
  return _closest;
}

const _closest = { dist: 0, s: 0 };

// ---------------------------------------------------------------------------------------------
// Per-frame guidance overrides (SAM, Loiter, Top Attack)
// ---------------------------------------------------------------------------------------------

/**
 * Guides a special Quiver missile for one step. Returns true if it handled guidance (replacing plain `Projectiles.guide`).
 * It never speeds the missile up: `Projectiles.step` does that once a frame for every guided round, this one or not.
 */
export function guideQuiverMissile(ctx: Ctx, p: Projectile, dt: number): boolean {
  const qs = p.quiver;
  if (!qs.active) return false;
  const r = qs.round;
  // The motor's push is the caller's, once a frame for every round (`Projectiles.step`), before this steers.

  // 0. Wire seeker: no mark of its own, so it goes where the shooter is looking now, braided or alone.
  if (r.wire && !p.target && p.laser.on && !r.plunge && p.age >= p.steerDelay && (qs.phase === QPHASE.normal || qs.phase === QPHASE.skim)) {
    if (p.helix) {
      steerHelix(p, dt);
      return true;
    }
    if (qs.phase === QPHASE.normal) {
      _v1.subVectors(p.laser.at, p.position);
      const d = _v1.length();
      if (d > 1) {
        turnToward(p.velocity, _v1.divideScalar(d), Math.max(QUIVER_MODS.wire.turn, r.sam ? p.velocity.length() / 14 : 0) * dt);
        p.line.copy(p.velocity).normalize();
      }
      return true;
    }
  }

  if (qs.phase === QPHASE.skim) {
    skimAlong(ctx, p, dt);
    return true;
  }

  // 1. Loiter motor (climb -> circle & hunt -> dive). Runs before plain SAM PN so SAM + Loiter flies a high CAP orbit!
  if (r.motor === MOTOR.loiter && !p.helix) {
    // If fired with a target that later died and nobody is ahead, transition into loiter climb/circle!
    if (qs.phase === QPHASE.normal && p.target && !p.target.alive) {
      if (r.sam) {
        const nextSam = findSamTarget(ctx, p.position, p.velocity);
        if (nextSam) {
          p.target = nextSam;
          qs.hasLos = false;
          qs.hasTargetPos = false;
        }
      }
      if (!p.target || !p.target.alive) {
        const m = QUIVER_MODS.loiter;
        const climbY = loiterCeiling(
          ctx, p.position.x, p.position.y, p.position.z, p.position.x, p.position.z, p.position.y + (r.sam ? 14 : 8),
        );
        // Room to circle: it circles there. Under a low ceiling it is left to the plain retarget (`Projectiles.guide`).
        if (climbY - p.position.y >= m.least * 0.5) {
          p.target = null;
          qs.phase = QPHASE.circle;
          qs.timer = m.seconds;
          qs.anchor.copy(p.position);
          qs.climbY = climbY;
          p.life = Math.max(p.life, m.seconds + (r.sam ? 5.0 : 3.5));
        }
      }
    }
    const orbitRadius = r.sam ? QUIVER_MODS.sam.loiterRadius : QUIVER_MODS.loiter.radius;
    const cruiseSpeed = r.sam ? QUIVER_MODS.sam.loiterSpeed : QUIVER_MODS.loiter.speed;
    if (qs.phase === QPHASE.climb) {
      const m = QUIVER_MODS.loiter;
      qs.timer -= dt;
      // It climbs on the orbit's own heading (a rising turn onto the circle), nose up by how far it still has to go, so it
      // levels off as it reaches `climbY` instead of arriving nose-up and coasting 8 m over it.
      loiterWant(p, qs, clamp((qs.climbY - p.position.y) * 0.3, -0.5, 1.6), orbitRadius);
      turnToward(p.velocity, _v1, Math.max(m.turn * 1.4, r.sam ? 5.5 : 0) * dt);
      // Throttle down to loiter cruise speed. The motor has already pushed this frame (`Projectiles.step`), so the brake
      // takes that push back as well: without it the round flew the climb and the orbit at top speed, twice as high and wide.
      const spd = p.velocity.length();
      if (spd > cruiseSpeed) p.velocity.multiplyScalar(Math.max(cruiseSpeed, spd - (28 + p.accel) * dt) / spd);
      if (qs.timer <= 0 || p.position.y >= qs.climbY - 1.5) {
        qs.phase = QPHASE.circle;
        qs.timer = m.seconds;
      }
      return true;
    }
    if (qs.phase === QPHASE.circle) {
      const m = QUIVER_MODS.loiter;
      qs.timer -= dt;
      // Hunt for any live enemy or vehicle inside `look` m with clear LOS (SAM CAP checks aircraft & vehicles out to 160 m first).
      const found = r.sam
        ? findSamLoiterTarget(ctx, p.position, QUIVER_MODS.sam.loiterLook, m.look)
        : findLoiterTarget(ctx, p.position, m.look);
      if (found) {
        p.target = found;
        if (r.sam && samAirTarget(ctx, found)) {
          // Aircraft spotted from CAP orbit: hand off straight to SAM proportional navigation + proximity fuse!
          qs.phase = QPHASE.normal;
          qs.hasLos = false;
          qs.hasTargetPos = false;
          p.accel = Math.max(p.accel, QUIVER_MODS.sam.accel);
          p.topSpeed = Math.max(p.topSpeed, QUIVER_MODS.sam.topSpeed);
          return true;
        }
        qs.phase = QPHASE.dive;
        p.accel = Math.max(p.accel, r.sam ? QUIVER_MODS.sam.accel : TUNING.quiver.accel * 1.3);
        p.topSpeed = Math.max(p.topSpeed, r.sam ? QUIVER_MODS.sam.topSpeed : TUNING.quiver.topSpeed * 1.15);
        return true;
      }
      if (qs.timer <= 0) {
        // Out of loiter time: dive down on the anchor point!
        qs.phase = QPHASE.dive;
        p.line.set(qs.anchor.x - p.position.x, -Math.max(12, p.position.y - qs.anchor.y + 10), qs.anchor.z - p.position.z).normalize();
        return true;
      }
      // Circular holding orbit around `anchor` at altitude `climbY` and radius `orbitRadius`.
      loiterWant(p, qs, clamp((qs.climbY - p.position.y) * 0.25, -0.5, 0.5), orbitRadius);
      turnToward(p.velocity, _v1, Math.max(m.turn, r.sam ? 4.5 : 0) * dt);
      const spd = p.velocity.length();
      if (spd > 1e-3) {
        // The motor's push this frame is taken back too (see the climb).
        const nextSpd = spd + clamp(cruiseSpeed - spd, -(25 + p.accel) * dt, 25 * dt);
        p.velocity.multiplyScalar(nextSpd / spd);
      }
      return true;
    }
    if (qs.phase === QPHASE.dive) {
      const t = p.target;
      const spd = Math.max(p.velocity.length(), 1);
      if (t && t.alive) {
        _v1.copy(t.center);
        _v1.y += t.aimLift ?? 0;
        if (r.sam) {
          const rawVel = (t as { velocity?: THREE.Vector3 }).velocity;
          if (rawVel && Number.isFinite(rawVel.x)) {
            const tGo = clamp(_v1.distanceTo(p.position) / spd, 0, 0.8);
            _v1.addScaledVector(rawVel, tGo);
          }
        }
        _v1.sub(p.position);
        if (_v1.lengthSq() > 1e-6) {
          _v1.normalize();
          turnToward(p.velocity, _v1, Math.max(p.turnRate, r.sam ? spd / 5.5 : 5.5) * dt);
        }
      } else {
        turnToward(p.velocity, p.line, Math.max(p.turnRate, 4.5) * dt);
      }
      return true;
    }
  }

  // 2. Top attack motor (climb over cover -> tip straight down onto target). Runs before plain SAM PN for ground targets!
  if (r.motor === MOTOR.top && !p.helix && qs.phase !== QPHASE.normal) {
    // Safety net: if a SAM's target became airborne, hand off to SAM proportional navigation immediately.
    if (r.sam && p.target && p.target.alive && samAirTarget(ctx, p.target)) {
      qs.phase = QPHASE.normal;
    } else {
      const m = QUIVER_MODS.top;
      if (p.age < p.steerDelay * 0.5) return true;
      const tVel = _v2.set(0, 0, 0);
      if (p.target && p.target.alive) {
        qs.anchor.copy(p.target.center);
        qs.anchor.y += p.target.aimLift ?? 0;
        const rawVel = (p.target as { velocity?: THREE.Vector3 }).velocity;
        if (rawVel && Number.isFinite(rawVel.x)) {
          tVel.copy(rawVel);
        } else if (qs.hasTargetPos && dt > 1e-4) {
          tVel.subVectors(qs.anchor, qs.prevTargetPos).divideScalar(dt);
        }
        qs.prevTargetPos.copy(qs.anchor);
        qs.hasTargetPos = true;
      }
      const dx = qs.anchor.x - p.position.x;
      const dz = qs.anchor.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      const spd = Math.max(p.velocity.length(), 1);
      if (qs.phase === QPHASE.climb) {
        const climbH = Math.max(1, qs.climbY - qs.anchor.y);
        const samTip = Math.max(m.tip, Math.min(spd * 0.075, climbH * 0.75));
        const shouldTip = r.sam
          ? ((p.position.y >= qs.climbY - 2.5 && horiz <= samTip * 1.35) || horiz <= m.tip * 0.75)
          : (horiz <= m.tip || (p.position.y >= qs.climbY - 1.5 && horiz <= m.tip * 1.8));
        if (shouldTip) {
          qs.phase = QPHASE.dive;
        } else {
          // Steer steeply up and forward toward the point `climbY` directly over the target.
          const dy = qs.climbY - p.position.y;
          const ahead = r.sam
            ? Math.min(horiz, dy > 3 ? Math.max(5, horiz * 0.4) : 14)
            : Math.min(horiz, 10);
          const hScale = horiz > 1e-3 ? ahead / horiz : 0;
          _v1.set(dx * hScale, dy, dz * hScale).normalize();
          const climbTurn = Math.max(m.turn, p.turnRate, spd / 7.5);
          turnToward(p.velocity, _v1, climbTurn * dt);
          return true;
        }
      }
      if (qs.phase === QPHASE.dive) {
        _v1.copy(qs.anchor);
        if (tVel.lengthSq() > 1e-4) {
          const tGo = clamp(_v1.distanceTo(p.position) / spd, 0, 0.8);
          _v1.addScaledVector(tVel, tGo);
        }
        _v1.sub(p.position);
        if (_v1.lengthSq() > 1e-6) {
          _v1.normalize();
          const diveTurn = Math.max(m.turn * 1.4, p.turnRate, spd / 5.5);
          turnToward(p.velocity, _v1, diveTurn * dt);
        }
        return true;
      }
    }
  }

  // 3. SAM proportional navigation + intercept lead (all aircraft targets, plain/sprint SAM, and SAM Loiter air intercept).
  if (r.sam) {
    if (p.age < p.steerDelay) return true;
    // Retarget onto nearest live aircraft/vehicle if current target died.
    if (p.target && !p.target.alive) {
      p.target = findSamTarget(ctx, p.position, p.velocity);
      qs.hasLos = false;
      qs.hasTargetPos = false;
      if (!p.target) p.line.copy(p.velocity).normalize();
    }
    const t = p.target;
    if (!t) {
      turnToward(p.velocity, p.line, p.turnRate * dt);
      return true;
    }
    const tPos = _v1.copy(t.center);
    tPos.y += t.aimLift ?? 0;
    const tVel = _v2;
    const rawVel = (t as { velocity?: THREE.Vector3 }).velocity;
    if (rawVel && Number.isFinite(rawVel.x)) {
      tVel.copy(rawVel);
    } else if (qs.hasTargetPos && dt > 1e-4) {
      tVel.subVectors(tPos, qs.prevTargetPos).divideScalar(dt);
    } else {
      tVel.set(0, 0, 0);
    }
    qs.prevTargetPos.copy(tPos);
    qs.hasTargetPos = true;

    const want = computeSamGuidance(
      p.position, p.velocity, tPos, tVel, qs.prevLos, qs.hasLos, dt, p.topSpeed, QUIVER_MODS.sam.gain, _v3,
    );
    _v4.subVectors(tPos, p.position);
    if (_v4.lengthSq() > 1e-6) {
      qs.prevLos.copy(_v4).normalize();
      qs.hasLos = true;
    }
    turnToward(p.velocity, want, p.turnRate * dt);
    return true;
  }

  return false;
}

/**
 * A braided salvo on the wire: the line it winds round turns toward the crosshair, and its point is wherever that is now. Every
 * missile of the salvo turns alike, so the braid holds together.
 */
function steerHelix(p: Projectile, dt: number): void {
  const h = p.helix!;
  const r = p.quiver.round;
  _v1.subVectors(p.position, p.helixOffset);
  _v2.copy(p.laser.at);
  if (r.helix === HELIX_END.airburst) _v2.y += r.motor === MOTOR.skim ? QUIVER_MODS.skim.burst : QUIVER_MODS.airburst.height;
  else if (r.motor === MOTOR.loiter) _v2.y += QUIVER_MODS.hover.over;
  _v2.sub(_v1);
  const d = _v2.length();
  if (d < 3) return;
  turnToward(p.velocity, _v2.divideScalar(d), QUIVER_MODS.wire.helixTurn * dt);
  const line = _v3.copy(p.velocity).normalize();
  basisFrom(line, p.helixRight, p.helixUp);
  p.line.copy(line);
  h.reach = p.helixTravel + d - (r.helix === HELIX_END.ring || r.helix === HELIX_END.line ? 1.6 : 0);
}

/** Ground runner: along the floor under its mark, up over what it can clear, into what it cannot, and up at him from `pop` m out. */
function skimAlong(ctx: Ctx, p: Projectile, dt: number): void {
  const qs = p.quiver;
  const S = QUIVER_MODS.skim;
  if (p.age < p.steerDelay * 0.5) return;
  const wire = qs.round.wire && !p.target && p.laser.on;
  if (p.target && !p.target.alive) {
    p.target = findSkimTarget(ctx, p);
    if (!p.target) p.line.copy(p.velocity).setY(0).normalize();
  }
  const spd = Math.max(1, p.velocity.length());
  const rate = Math.max(S.turn, p.turnRate, spd / 7) * dt;
  if (p.target || wire) {
    if (p.target) markPoint(p.target, _v1);
    else _v1.copy(p.laser.at);
    _v1.sub(p.position);
    const flat = Math.hypot(_v1.x, _v1.z);
    if (flat < S.pop + (p.target?.paintRadius ?? 0)) {
      // Up and into him.
      if (_v1.lengthSq() > 1e-6) turnToward(p.velocity, _v1.normalize(), rate * 2);
      return;
    }
    _v1.y = 0;
    _v1.divideScalar(flat);
  } else {
    _v1.set(p.line.x, 0, p.line.z);
    if (_v1.lengthSq() < 1e-6) return;
    _v1.normalize();
  }
  _v2.copy(p.position);
  const under = rayDist(ctx, _v2, DOWN, 40);
  let slope = Number.isFinite(under) ? clamp((S.height - under) * 0.55, -1.1, 0.8) : -0.6;
  if (rayDist(ctx, p.position, _v1, S.look) < S.look) {
    // Something in the way: over it if there is air 2.4 m up, else into it.
    _v2.y += 2.4;
    slope = rayDist(ctx, _v2, _v1, S.look + 1.5) >= S.look + 1.5 ? 1.2 : 0;
  }
  _v1.y = slope;
  turnToward(p.velocity, _v1.normalize(), rate);
}

function findSkimTarget(ctx: Ctx, p: Projectile): MissileTarget | null {
  const n = ctx.enemies.query(p.position, TUNING.quiver.retargetRange, _near) || 0;
  _cands.length = 0;
  for (let i = 0; i < n; i++) _cands.push(_near[i]!);
  const best = retarget(p.position, p.velocity, _cands, TUNING.quiver.retargetRange);
  _cands.length = _near.length = 0;
  return best;
}

function findSamTarget(ctx: Ctx, pos: THREE.Vector3, vel: THREE.Vector3): MissileTarget | null {
  _cands.length = 0;
  const v = ctx.enemies.vehicles;
  if (v && typeof v.paintable === 'function') {
    const m = v.paintable(_hulls);
    for (let i = 0; i < m; i++) {
      const h = _hulls[i]!;
      if (h.alive && samFirst(h)) _cands.push(h);
    }
    _hulls.length = 0;
  }
  const bestAir = retarget(pos, vel, _cands, QUIVER_MODS.sam.range);
  _cands.length = 0;
  if (bestAir) return bestAir;
  const n = ctx.enemies.query(pos, TUNING.quiver.retargetRange, _near) || 0;
  for (let i = 0; i < n; i++) _cands.push(_near[i]!);
  const best = retarget(pos, vel, _cands, TUNING.quiver.retargetRange);
  _cands.length = 0;
  _near.length = 0;
  return best;
}

/**
 * The Loiter orbit's heading into `_v1`: along the circle of `QUIVER_MODS.loiter.radius` round `anchor` (with a pull back
 * onto it), and `up` of rise for each unit of that. The climb and the circle both steer by it.
 */
function loiterWant(p: Projectile, qs: QuiverState, up: number, radius: number = QUIVER_MODS.loiter.radius): void {
  const dx = p.position.x - qs.anchor.x;
  const dz = p.position.z - qs.anchor.z;
  const rad = Math.hypot(dx, dz);
  const rx = rad > 1e-3 ? dx / rad : 1;
  const rz = rad > 1e-3 ? dz / rad : 0;
  // Tangent direction around anchor (+ radial correction to keep orbit radius tight).
  const tx = -rz * qs.orbitSign;
  const tz = rx * qs.orbitSign;
  const radErr = clamp((radius - rad) / radius, -0.7, 0.7);
  _v1.set(tx + rx * radErr, 0, tz + rz * radErr);
  const flat = _v1.length();
  _v1.y = up * flat;
  _v1.normalize();
}

function findLoiterTarget(ctx: Ctx, pos: THREE.Vector3, range: number): MissileTarget | null {
  let best: MissileTarget | null = null;
  let bestD2 = range * range;
  const n = ctx.enemies.query(pos, range, _near) || 0;
  for (let i = 0; i < n; i++) {
    const e = _near[i]!;
    if (!e.alive) continue;
    const d2 = e.center.distanceToSquared(pos);
    if (d2 >= bestD2 || d2 < 1) continue;
    _v2.subVectors(e.center, pos);
    const d = Math.sqrt(d2);
    _v2.divideScalar(d);
    const wall = rayDist(ctx, pos, _v2, d);
    if (wall < d - 0.8) continue;
    bestD2 = d2;
    best = e;
  }
  _near.length = 0;
  const v = ctx.enemies.vehicles;
  if (!best && v && typeof v.paintable === 'function') {
    const m = v.paintable(_hulls);
    for (let i = 0; i < m; i++) {
      const h = _hulls[i]!;
      if (!h.alive) continue;
      const d2 = h.center.distanceToSquared(pos);
      if (d2 >= bestD2 || d2 < 4) continue;
      bestD2 = d2;
      best = h;
    }
    _hulls.length = 0;
  }
  return best;
}

/** SAM CAP loiter scan: prioritizes aircraft inside `airRange`, then ground vehicles inside `airRange * 0.65`, then soldiers inside `groundRange`. */
function findSamLoiterTarget(ctx: Ctx, pos: THREE.Vector3, airRange: number, groundRange: number): MissileTarget | null {
  let bestAir: MissileTarget | null = null;
  let bestAirD2 = airRange * airRange;
  let bestVeh: MissileTarget | null = null;
  let bestVehD2 = (airRange * 0.65) * (airRange * 0.65);
  const v = ctx.enemies.vehicles;
  if (v && typeof v.paintable === 'function') {
    const m = v.paintable(_hulls);
    for (let i = 0; i < m; i++) {
      const h = _hulls[i]!;
      if (!h.alive) continue;
      const d2 = h.center.distanceToSquared(pos);
      if (d2 < 4) continue;
      if (samAirTarget(ctx, h)) {
        if (d2 < bestAirD2) { bestAirD2 = d2; bestAir = h; }
      } else if (d2 < bestVehD2) {
        bestVehD2 = d2;
        bestVeh = h;
      }
    }
    _hulls.length = 0;
  }
  if (bestAir) return bestAir;
  if (bestVeh) return bestVeh;
  return findLoiterTarget(ctx, pos, groundRange);
}

/** Multi-target picker for SAM + MIRV interceptor buses: distributes children across distinct live aircraft/vehicles/enemies ahead. */
function findMirvTargets(
  ctx: Ctx,
  pos: THREE.Vector3,
  dir: THREE.Vector3,
  primary: MissileTarget | null,
  count: number,
  out: (MissileTarget | null)[],
): void {
  out.length = 0;
  _cands.length = 0;
  if (primary && primary.alive) _cands.push(primary);
  const v = ctx.enemies.vehicles;
  if (v && typeof v.paintable === 'function') {
    const maxR2 = QUIVER_MODS.sam.range * QUIVER_MODS.sam.range;
    const m = v.paintable(_hulls);
    for (let i = 0; i < m; i++) {
      const h = _hulls[i]!;
      if (!h.alive || h === primary) continue;
      const d2 = h.center.distanceToSquared(pos);
      if (d2 > maxR2 || d2 < 4) continue;
      _v5.subVectors(h.center, pos).normalize();
      if (_v5.dot(dir) < 0.15) continue;
      _cands.push(h);
    }
    _hulls.length = 0;
  }
  if (_cands.length < count) {
    const n = ctx.enemies.query(pos, 65, _near) || 0;
    for (let i = 0; i < n; i++) {
      const e = _near[i]!;
      if (!e.alive || e === primary) continue;
      _v5.subVectors(e.center, pos);
      if (_v5.lengthSq() < 4) continue;
      _v5.normalize();
      if (_v5.dot(dir) < 0.2) continue;
      _cands.push(e);
    }
    _near.length = 0;
  }
  if (_cands.length === 0) {
    for (let i = 0; i < count; i++) out.push(primary);
  } else {
    for (let i = 0; i < count; i++) out.push(_cands[i % _cands.length]!);
  }
  _cands.length = 0;
}

// ---------------------------------------------------------------------------------------------
// Pre-step checks: MIRV split, SAM proximity fuse, Cluster/Flechette standoff, Airburst/Braid arrival
// ---------------------------------------------------------------------------------------------

/**
 * Runs Quiver mid-flight fuzes/splits before wall & enemy sweeps.
 * Returns `true` if the missile already split or detonated this step (so caller skips normal movement).
 */
export function preStepQuiver(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  dir: THREE.Vector3,
  len: number,
  spawnChild: (spec: ProjectileSpec) => void,
  live: readonly Projectile[] = EMPTY_LIVE,
): boolean {
  const qs = p.quiver;
  if (!qs.active) return false;
  const r = qs.round;
  qs.lastDir.copy(dir);

  // 0. A salvo that is already past its point: opening into a ring, walking on, or waiting over it.
  if (qs.phase === QPHASE.open || qs.phase === QPHASE.walk || qs.phase === QPHASE.hover) {
    stepSalvo(ctx, combat, p, len / Math.max(1e-3, p.velocity.length()));
    return true;
  }

  // 1. A helix salvo at its point (`helixTravel >= helix.reach`). A bare one with nothing to do there flies on into what it was aimed at.
  if (p.helix && p.helixTravel >= p.helix.reach && (r.helix !== HELIX_END.plain || r.plunge || (r.motor === MOTOR.loiter && !qs.waited))) {
    if (r.plunge) plunge(ctx, p);
    else if (r.motor === MOTOR.loiter && !qs.waited && !pickUnder(ctx, p.position, QUIVER_MODS.hover.sense, 0)) {
      qs.waited = true;
      qs.phase = QPHASE.hover;
      qs.timer = QUIVER_MODS.hover.seconds;
      qs.anchor.copy(p.position);
      p.life = Math.max(p.life, qs.timer + 1);
      ctx.audio?.play?.('quiver_lock', { position: p.position, volume: 0.6, pitch: 0.7 });
    } else finishSalvo(ctx, combat, p, dir, undefined);
    return true;
  }

  // 2. MIRV bus split: full-size (16 m / 0.55 s), micro nano easter egg (10 m / 0.42 s, pool-capped), SAM bus (28 m / 0.55 s).
  if (r.mirv > 0 && !r.child && p.age >= 0.14) {
    const M = QUIVER_MODS.mirv;
    const splitDist = r.micro ? M.nanoSplit : r.sam ? M.samSplit : M.split;
    const dumbTime = r.micro ? M.nanoDumb : M.dumb;
    let shouldSplit = false;
    if (p.target && p.target.alive) {
      const dist = p.position.distanceTo(p.target.center);
      // Don't split while Top Attack / Loiter is still climbing away from the target.
      const readyPhase = qs.phase === QPHASE.normal || qs.phase === QPHASE.dive;
      if (readyPhase && dist <= splitDist) shouldSplit = true;
    } else if (qs.phase !== QPHASE.climb && qs.phase !== QPHASE.circle && p.age >= dumbTime) {
      shouldSplit = true;
    }
    if (shouldSplit) {
      if (r.micro && countNano(live) + 2 > M.maxNano) {
        // Pool cap reached for nano rockets: let this micro missile continue intact without blowing the pool!
      } else {
        // Ended before its children are made: a full pool then recycles something else, never this parent mid-split.
        p.live = false;
        splitMirvBus(ctx, p, dir, spawnChild, live);
        return true;
      }
    }
  }

  // 3. SAM proximity fuse vs aircraft (`QUIVER_MODS.sam.fuse = 9 m`, mini-SAM `6 m`).
  if (r.sam && p.age >= 0.08) {
    const res = checkSamProx(ctx, combat, p, dir, len, live);
    if (res === 'detonated') {
      p.live = false;
      return true;
    }
    if (res === 'lodged') return true;
  }

  // 4. Cluster or Flechette standoff fuze (skip while still climbing/circling or just launched).
  if ((r.warhead === WARHEAD.cluster || r.warhead === WARHEAD.flechette) && !(p.helix && r.helix !== HELIX_END.plain) && p.age >= 0.07 && qs.phase !== QPHASE.climb && qs.phase !== QPHASE.circle) {
    // Match Cluster standoff to carpet scale so smaller Micro/Nano carpets blanket the target instead of landing short.
    const standoffScale = isNanoRound(r) ? 0.42 : r.warhead === WARHEAD.cluster && r.micro ? 0.6 : r.warhead === WARHEAD.cluster && r.child ? 0.75 : 1;
    const standoff = (r.warhead === WARHEAD.cluster ? QUIVER_MODS.cluster.standoff : QUIVER_MODS.flechette.standoff) * standoffScale;
    const prox = (r.warhead === WARHEAD.cluster ? QUIVER_MODS.cluster.prox : QUIVER_MODS.flechette.prox) * (isNanoRound(r) ? 0.65 : 1);
    const at = checkStandoff(ctx, p, dir, len, standoff, prox, _v1);
    if (at) {
      p.position.copy(at);
      if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);
      if (r.warhead === WARHEAD.cluster) detonateQuiverCluster(ctx, p, dir);
      else detonateFlechette(ctx, combat, p, dir);
      p.live = false;
      return true;
    }
  }

  return false;
}

function splitMirvBus(
  ctx: Ctx,
  p: Projectile,
  dir: THREE.Vector3,
  spawnChild: (spec: ProjectileSpec) => void,
  live: readonly Projectile[],
): void {
  const r = p.quiver.round;
  const M = QUIVER_MODS.mirv;
  const nano = r.micro;
  const samBus = r.sam;
  let count = clamp(r.mirv, 2, nano ? M.nanoChargedChildren : M.chargedChildren);
  if (nano) count = Math.min(count, Math.max(2, M.maxNano - countNano(live)));

  // Separation pop tailored to bus class: tiny sparkling chirp for nano, big booster pop for SAM, crisp gold pop for standard.
  if (nano) {
    ctx.fx?.ring?.(p.position, dir, '#ffe87c', 1.25);
    ctx.fx?.sparks?.(p.position, dir, 12, '#fff2b0');
    ctx.fx?.sparks?.(p.position, dir, 6, '#ffa4cc');
    ctx.fx?.smoke?.(p.position, 0xfff0d8, 0.45, 0.4);
    ctx.audio?.play?.('quiver_lock', { position: p.position, volume: 0.48, pitch: 2.35 });
    ctx.audio?.play?.('30mmshell_explode', { position: p.position, volume: 0.2, pitch: 2.25 });
  } else if (samBus) {
    ctx.fx?.ring?.(p.position, dir, '#ffaa44', 3.6);
    ctx.fx?.sparks?.(p.position, dir, 28, '#ffe090');
    ctx.fx?.smoke?.(p.position, 0xd8dce0, 1.6, 0.9);
    ctx.audio?.play?.('quiver_lock', { position: p.position, volume: 0.85, pitch: 1.45 });
    ctx.audio?.play?.('30mmshell_explode', { position: p.position, volume: 0.48, pitch: 1.2 });
  } else {
    ctx.fx?.ring?.(p.position, dir, '#ffcf66', 2.6);
    ctx.fx?.sparks?.(p.position, dir, 18, '#ffe090');
    ctx.fx?.smoke?.(p.position, 0xd8dce0, 1.1, 0.7);
    ctx.audio?.play?.('quiver_lock', { position: p.position, volume: 0.75, pitch: 1.75 });
    ctx.audio?.play?.('30mmshell_explode', { position: p.position, volume: 0.35, pitch: 1.5 });
  }

  basisFrom(dir, _right, _up);
  const speedMul = nano ? M.nanoSpeed : samBus ? M.samSpeed : M.speed;
  const speed = Math.max(p.velocity.length() * speedMul, nano ? 22 : samBus ? 60 : 26);
  const topSpeed = Math.max(p.topSpeed * speedMul, samBus ? 145 : speed);
  const fan = nano ? M.nanoFan : M.fan;
  const lead = nano ? M.nanoLead : M.lead;
  const ripple = nano ? M.nanoRipple : M.ripple;
  // Nanos let go in a dive (Top attack, Loiter) have ten metres to turn in at full speed: they need a tighter circle for it.
  const turnRate = nano ? (p.quiver.phase === QPHASE.dive ? Math.max(M.nanoTurnRate, speed / 2.6) : Math.max(M.nanoTurnRate, topSpeed / 5)) : samBus ? Math.max(p.turnRate * 0.9, 10)
    // A faster bus (Sprint, Ram) throws faster children, which need a turn to match or they fly round their man for good.
    : Math.max(M.turnRate, topSpeed / 7.2);
  const splitRef = nano ? M.nanoSplit : samBus ? M.samSplit : M.split;
  const share = nano ? M.nanoBudget / count : M.share;

  // Multi-target distribution for SAM interceptor buses (splits across distinct aircraft/vehicles/enemies ahead!).
  if (samBus) {
    findMirvTargets(ctx, p.position, dir, p.target, count, _mirvTargets);
  }

  // Room under the bus, for the children fanned downward (the floor is often a metre or two below it).
  const room = rayDist(ctx, p.position, DOWN, 40);
  // A bus that split close (its mark turned up near, or it flew dumb at one) spreads for less time, so all of it turns in.
  const t = p.target && p.target.alive ? p.target : null;
  const near = t ? Math.min(1, Math.max(0.4, p.position.distanceTo(t.center) / splitRef)) : 1;

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.35;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const delay = (lead + i * ripple) * near;
    // Fan out radially around the parent axis.
    _v1.copy(dir)
      .addScaledVector(_right, ca * fan)
      .addScaledVector(_up, sa * fan)
      .normalize();
    // One fanned down goes no steeper than keeps it `clear` m off the floor over its straight run and the turn back in; the
    // rest of its spread goes sideways. Without this the low ones struck the ground 14 m short of the mark.
    if (_v1.y < 0 && Number.isFinite(room)) {
      const run = speed * delay + speed / turnRate;
      const steep = Math.max(0, room - M.clear) / run;
      const flat = Math.hypot(_v1.x, _v1.z);
      if (-_v1.y > steep && flat > 1e-3 && steep < 1) {
        const k = Math.sqrt(1 - steep * steep) / flat;
        _v1.set(_v1.x * k, -steep, _v1.z * k);
      }
    }

    _childRound.warhead = r.warhead;
    _childRound.motor = MOTOR.plain; // Children dive straight back onto the mark instead of re-climbing.
    _childRound.mirv = 0;
    _childRound.charge = r.charge;
    _childRound.sam = samBus;
    _childRound.micro = r.micro;
    _childRound.child = true;
    _childRound.helix = samBus ? r.helix : HELIX_END.plain;
    _childRound.salvo = 0;
    _childRound.salvoId = 0;
    _childRound.share = 1;
    _childRound.slot = 0;
    _childRound.hops = 0;
    _childRound.wire = false;
    _childRound.plunge = false;

    const offset = nano ? 0.11 : samBus ? 0.34 : 0.22;
    _childSpec.origin.copy(p.position).addScaledVector(_right, ca * offset).addScaledVector(_up, sa * offset);
    _childSpec.velocity.copy(_v1).multiplyScalar(speed);
    _childSpec.kind = 'rocket';
    _childSpec.team = p.team;
    _childSpec.damage = p.damage * share;
    _childSpec.source = p.source;
    _childSpec.trail = p.trail === 'hellfire' ? 'hellfire' : samBus ? 'missile' : 'swarm';
    _childSpec.lifetime = Math.min(p.life + 2.5, samBus ? 6 : 5);
    _childSpec.target = samBus ? (_mirvTargets[i] ?? p.target) : p.target;
    _childSpec.turnRate = turnRate;
    // Stagger steerDelay so the children spread out visibly and then converge in a crisp ripple!
    _childSpec.steerDelay = delay;
    _childSpec.weave = nano ? 0.14 : samBus ? 0.03 : 0.08;
    _childSpec.accel = p.accel * 1.1;
    _childSpec.topSpeed = topSpeed;
    _childSpec.size = nano ? M.nanoSize : samBus ? M.samSize : M.size;
    _childSpec.gib = p.gib;
    _childSpec.cosmetic = p.cosmetic;
    _childSpec.tag = 0;
    _childSpec.quiver = _childRound;

    _childExplosion.radius = nano ? Math.max(0.9, p.blastRadius * M.nanoRadius) : p.blastRadius * (samBus ? M.samRadius : M.radius);
    _childExplosion.damage = p.blastDamage * (samBus ? M.samBlastShare : share);
    _childExplosion.kind = nano ? 'hellfireBullet' : p.blastKind;
    _childExplosion.instakill = p.blastInstakill;
    _childExplosion.scale = nano ? 0.24 : (p.blastScale ?? 0.7) * (samBus ? M.samScale : 0.72);
    _childExplosion.shake = nano ? 0.004 : (p.blastShake ?? 0.025) * (samBus ? 0.3 : 0.7);
    _childSpec.explosion = _childExplosion;

    spawnChild(_childSpec);
  }
  _mirvTargets.length = 0;
}

/** What the SAM's fuse found this step: the hull it goes off for, how close, and where on the step. Module scratch. */
let _samTarget: MissileTarget | null = null;
let _samBest = 0;
const _samAt = new THREE.Vector3();
const _samEnd = new THREE.Vector3();
const _samNear = new THREE.Vector3();

/**
 * True for a target the SAM's air blast is for: an aircraft by its kind (`flyingKind`: choppers, jets, drones), or, for one
 * that does not say, a centre more than 6 m over the ground under it. A ground hull, a gun emplacement, a ship or a site is
 * not, however big: it takes the SAM's ordinary blast.
 */
export function samAirTarget(ctx: Ctx, t: MissileTarget): boolean {
  const k = flyingKind(t);
  if (k !== null) return k;
  const below = rayDist(ctx, t.center, DOWN, 60);
  return !Number.isFinite(below) || below > 6;
}

function samConsider(ctx: Ctx, p: Projectile, t: MissileTarget): void {
  if (!t.alive) return;
  const res = segmentPointClosest(p.position, _samEnd, t.center, _samNear);
  if (res.dist > _samBest) return;
  const dist = res.dist;
  const s = res.s;
  // Trigger at dead-on (<= 4.5 m) OR at closest point of approach (s < 1 means CPA occurred inside this step!).
  if (s >= 0.999 && dist > 4.5) {
    const vel = (t as { velocity?: THREE.Vector3 }).velocity;
    const rvx = p.velocity.x - (vel?.x ?? 0);
    const rvy = p.velocity.y - (vel?.y ?? 0);
    const rvz = p.velocity.z - (vel?.z ?? 0);
    const toX = t.center.x - _samEnd.x, toY = t.center.y - _samEnd.y, toZ = t.center.z - _samEnd.z;
    // Still closing: the closest pass is on a later step.
    if (toX * rvx + toY * rvy + toZ * rvz > 0) return;
  }
  // Only now (a hull within the fuse) the question of what it is, which may cost a ray down.
  if (!samAirTarget(ctx, t)) return;
  _samBest = dist;
  _samAt.copy(_samNear);
  _samTarget = t;
}

function checkSamProx(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  dir: THREE.Vector3,
  len: number,
  live: readonly Projectile[],
): 'detonated' | 'lodged' | 'none' {
  const r = p.quiver.round;
  const S = QUIVER_MODS.sam;
  const fuse = r.child ? QUIVER_MODS.mirv.samFuse : S.fuse;
  _samEnd.copy(p.position).addScaledVector(dir, len);
  _samTarget = null;
  _samBest = fuse;
  if (p.target) samConsider(ctx, p, p.target);
  const v = ctx.enemies.vehicles;
  if (v && typeof v.paintable === 'function') {
    const m = v.paintable(_hulls);
    for (let i = 0; i < m; i++) samConsider(ctx, p, _hulls[i]!);
    _hulls.length = 0;
  }
  const found = _samTarget as MissileTarget | null;
  _samTarget = null;
  if (!found) return 'none';

  p.position.copy(_samAt);

  // SAM + Delayed Fuse: latches onto the aircraft fuselage, burns with roaring sparks, then blows it out of the sky!
  if (r.warhead === WARHEAD.fuse) {
    if (lodgeFuseOnAirTarget(ctx, combat, p, found, dir, live)) return 'lodged';
    return 'detonated';
  }

  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);

  const airDmg = r.child ? QUIVER_MODS.mirv.samAir : S.air;
  const cMult = 1 + r.charge * 0.4;
  const fxScale = r.child ? 0.72 : 1;

  // SAM + Airburst: flak proximity blast with a dark flak smoke cloud and wide shrapnel burst aimed at the aircraft!
  if (r.helix === HELIX_END.airburst) {
    detonateSamFlak(ctx, combat, p, dir, found, fuse, airDmg * cMult, fxScale);
    return 'detonated';
  }

  // Standard SAM air-burst proximity blast: big enough radius + QUIVER_MODS.sam.air (1600) to one-shot jets reliably!
  ctx.fx?.ring?.(p.position, dir, '#ffaa44', fuse * 1.9 * fxScale);
  ctx.fx?.sparks?.(p.position, dir, Math.round(40 * fxScale), '#ffe088');
  ctx.render?.lights?.flash?.(p.position, 0xffaa40, 28 * fxScale, 28 * fxScale, 0.18);

  if (!p.cosmetic) {
    _blastSpec.radius = Math.max(S.radius * fxScale, fuse + 2.5) * cMult;
    _blastSpec.damage = airDmg * cMult;
    _blastSpec.kind = 'rocket';
    _blastSpec.source = 'quiver_sam';
    _blastSpec.team = p.team;
    _blastSpec.scale = S.scale * fxScale * cMult;
    _blastSpec.shake = r.child ? 0.03 : S.shake;
    _blastSpec.cosmetic = false;
    _blastSpec.ignoresCover = false;
    _blastSpec.normal = undefined;
    combat.explode(p.position, _blastSpec);
  }

  // Fitted warhead also triggers its signature effect at the proximity point!
  if (r.warhead === WARHEAD.tandem) {
    _v6.subVectors(found.center, p.position);
    if (_v6.lengthSq() > 1e-6) _v6.normalize();
    else _v6.copy(dir);
    detonateTandem(ctx, combat, p, _v6, null, null);
  } else if (r.warhead === WARHEAD.cluster) {
    detonateQuiverCluster(ctx, p, dir);
  } else if (r.warhead === WARHEAD.flechette) {
    _v6.subVectors(found.center, p.position);
    if (_v6.lengthSq() > 1e-6) _v6.normalize();
    else _v6.copy(dir);
    detonateFlechette(ctx, combat, p, _v6);
  } else if (r.warhead > WARHEAD.flechette) {
    burstWarhead(ctx, combat, burstOf(p, dir, undefined));
  }
  return 'detonated';
}

/** SAM + Airburst flak detonation: dark flak puff + proximity blast + wide shrapnel dart burst around the aircraft. */
function detonateSamFlak(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  dir: THREE.Vector3,
  target: MissileTarget,
  fuse: number,
  airDmg: number,
  fxScale: number,
): void {
  const S = QUIVER_MODS.sam;
  const r = p.quiver.round;
  const from = _v1.copy(p.position);
  const aim = _v2.subVectors(target.center, from);
  if (aim.lengthSq() > 1e-6) aim.normalize();
  else aim.copy(dir);

  ctx.fx?.ring?.(from, aim, '#ff8828', fuse * 2.1 * fxScale);
  ctx.fx?.sparks?.(from, aim, Math.round(48 * fxScale), '#ffd878');
  ctx.fx?.smoke?.(from, 0x2c3038, 3.5 * fxScale, 2.0);
  ctx.render?.lights?.flash?.(from, 0xffaa44, 30 * fxScale, 28 * fxScale, 0.18);
  ctx.audio?.play?.('30mmshell_explode', { position: from, volume: 0.9, pitch: 0.72 });

  if (!p.cosmetic) {
    _blastSpec.radius = Math.max(S.radius * fxScale, fuse + 3.0);
    _blastSpec.damage = airDmg;
    _blastSpec.kind = 'shell';
    _blastSpec.source = 'quiver_sam_flak';
    _blastSpec.team = p.team;
    _blastSpec.scale = S.scale * fxScale;
    _blastSpec.shake = r.child ? 0.03 : S.shake;
    _blastSpec.cosmetic = false;
    _blastSpec.ignoresCover = false;
    _blastSpec.normal = undefined;
    combat.explode(from, _blastSpec);
  }

  const darts = r.child ? Math.round(S.airburstDarts * 0.45) : S.airburstDarts;
  _dartSpec.damage = S.airburstDamage * (r.child ? 0.65 : 1);
  _dartSpec.source = 'quiver_sam_flak';
  _dartSpec.team = p.team;
  _dartSpec.maxDistance = 30;
  _dartSpec.pierce = 2;
  _dartSpec.severMult = 2.6;
  _dartSpec.tracer = 'heavy';
  _dartSpec.armorPiercing = false;
  for (let i = 0; i < darts; i++) {
    randomInCone(aim, S.airburstCone, _v3);
    combat.fireRay(from, _v3, _dartSpec);
  }
}

/** Cute tiny sparkling pop for Micro-missile pod + MIRV nano rockets (plain warhead). */
export function detonateNanoPop(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  dir: THREE.Vector3,
  normal: THREE.Vector3 | undefined,
  struckEnemy: EnemyInstance | null,
  wall: RayHit | null,
): void {
  const at = _v1.copy(p.position);
  const cBoost = 1 + p.quiver.round.charge * 0.25;
  const popDir = normal ?? dir;
  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, at);

  // Cute bright sparkle pop: small golden ring, two-tone twinkling sparks, tiny flash & soft puff, high-pitched bang!
  ctx.fx?.ring?.(at, popDir, '#ffe680', 1.35 * cBoost);
  ctx.fx?.sparks?.(at, popDir, 10, '#fff4b8');
  ctx.fx?.sparks?.(at, popDir, 6, '#ffb8d8');
  ctx.fx?.smoke?.(at, 0xfff2e0, 0.45 * cBoost, 0.45);
  ctx.render?.lights?.flash?.(at, 0xffe088, 7 * cBoost, 5 * cBoost, 0.07);
  ctx.audio?.play?.('hellfirebullet_explode', { position: at, volume: 0.42, pitch: 2.0 + rand(-0.2, 0.2) });
  ctx.audio?.play?.('30mmshell_explode', { position: at, volume: 0.16, pitch: 2.35 + rand(-0.12, 0.12) });

  if (p.cosmetic) return;

  if (struckEnemy && struckEnemy.alive) {
    const o = combat.strikeOptions('explosive', p.source);
    o.gib = false;
    combat.strike(struckEnemy, at, _v6.copy(dir).negate(), dir, undefined, 'chest', p.damage, o);
  } else if (wall?.collider) {
    ctx.enemies.vehicles?.direct(wall.collider, at, p.damage, 'rocket', p.source);
    ctx.world.objects?.damageExplosive(wall.collider, p.damage, p.source, at);
  }

  _blastSpec.radius = Math.max(0.9, p.blastRadius);
  _blastSpec.damage = p.blastDamage;
  _blastSpec.kind = 'hellfireBullet';
  _blastSpec.source = p.source;
  _blastSpec.team = p.team;
  _blastSpec.scale = 0.24 * cBoost;
  _blastSpec.shake = 0.004;
  _blastSpec.cosmetic = false;
  _blastSpec.ignoresCover = false;
  _blastSpec.normal = normal;
  combat.explode(at, _blastSpec);
}

/**
 * Where on this step a Cluster or Flechette round's standoff fuse goes, or null. With a live mark it goes as it comes within
 * `standoff` m of its hull (or paint sphere), wherever the round is pointing, so a child that turns
 * in beside its man still bursts at him; a wall or the floor counts only when it is not short of the mark (a round skimming
 * low or fanned down at the split is still steering for him, and if it does strike the ground first it bursts there, aimed).
 * Without a mark, as before: `standoff` m short of the first wall, or of the first body within `prox` m of its line.
 */
function checkStandoff(
  ctx: Ctx,
  p: Projectile,
  dir: THREE.Vector3,
  step: number,
  standoff: number,
  prox: number,
  out: THREE.Vector3,
): THREE.Vector3 | null {
  const t = p.target && p.target.alive ? p.target : null;
  // With a measured hull, a surface short of the target must not trip the fuze while still steering.
  const wallDist = t?.hullDistance ? Infinity : rayDist(ctx, p.position, dir, step + standoff);
  let wallAt = wallDist - standoff;
  let bodyAt = Infinity;
  if (t?.hullDistance) {
    // Interpolate the crossing on this step, including side-on passes under the rotor.
    const gap = t.hullDistance(p.position) - standoff;
    if (gap <= 0) bodyAt = 0;
    else if (gap <= step) {
      const endGap = t.hullDistance(_aimAt.copy(p.position).addScaledVector(dir, step)) - standoff;
      if (endGap <= 0) bodyAt = step * gap / (gap - endGap);
    }
  } else if (t) {
    markPoint(t, _aimAt);
    _aimTo.subVectors(_aimAt, p.position);
    const d2 = _aimTo.lengthSq();
    const ring = standoff + (t.paintRadius ?? 0);
    if (d2 <= ring * ring) bodyAt = 0;
    else {
      const along = _aimTo.dot(dir);
      const perp2 = d2 - along * along;
      if (along > 0 && perp2 <= ring * ring) bodyAt = along - Math.sqrt(ring * ring - perp2);
    }
    // The surface is short of the mark: no reason to burst yet.
    if (wallDist < Math.sqrt(d2) - 1) wallAt = Infinity;
  }

  const look = step + standoff + prox;
  const mid = _v5.copy(p.position).addScaledVector(dir, look * 0.5);
  const n = ctx.enemies.query(mid, look * 0.5 + prox, _near) || 0;
  const prox2 = prox * prox;
  for (let i = 0; i < n; i++) {
    const e = _near[i]!;
    // A Ram motor's round goes through him first and bursts at the next.
    if (!e.alive || e === t || (p.quiver.rams > 0 && !e.isBoss)) continue;
    _v6.subVectors(e.center, p.position);
    const along = _v6.dot(dir);
    if (along <= 0 || along > look) continue;
    _v6.addScaledVector(dir, -along);
    if (_v6.lengthSq() <= prox2 && along - standoff < bodyAt) bodyAt = along - standoff;
  }
  _near.length = 0;

  const first = Math.min(wallAt, bodyAt);
  if (first > step) return null;
  return out.copy(p.position).addScaledVector(dir, Math.max(0, first));
}

/** The point a missile steers for on its mark (`Projectiles.guide`): its centre, lifted by `aimLift`. */
function markPoint(t: MissileTarget, out: THREE.Vector3): THREE.Vector3 {
  out.copy(t.center);
  out.y += t.aimLift ?? 0;
  return out;
}

/**
 * The line a Cluster or Flechette round throws its load down: from where it bursts at its live mark's centre, when the mark is
 * inside `reach` and not behind it (more than 90 degrees off the way it flies), else the way it flies. The shooter and a
 * watcher's copy (which has the same mark, `remoteFire.ts`) draw it alike. Returns the mark it aims at, or null.
 */
function warheadLine(p: Projectile, dir: THREE.Vector3, reach: number, out: THREE.Vector3): MissileTarget | null {
  out.copy(dir).normalize();
  const t = p.target;
  if (!t || !t.alive) return null;
  _aimTo.subVectors(markPoint(t, _aimAt), p.position);
  const d = _aimTo.length();
  if (d < 0.3 || d > reach) return null;
  _aimTo.divideScalar(d);
  if (_aimTo.dot(out) < 0) return null;
  out.copy(_aimTo);
  return t;
}

// ---------------------------------------------------------------------------------------------
// Warhead detonations: Cluster, Tandem, Flechette, Delayed Fuse, Braid, Airburst
// ---------------------------------------------------------------------------------------------

/** Cluster heads: standoff pop + bomblet carpet via `src/frame/bomblets.ts`. */
export function detonateQuiverCluster(ctx: Ctx, p: Projectile, dir: THREE.Vector3): void {
  const r = p.quiver.round;
  const C = QUIVER_MODS.cluster;
  const nano = isNanoRound(r);
  let count: number;
  if (nano) count = C.nano;
  else if (r.sam && !r.child) count = charged(C.sam, C.samCharged, r.charge);
  else if (r.micro) count = charged(C.micro, C.microCharged, r.charge);
  else if (r.child) count = C.child;
  else count = charged(C.count, C.chargedCount, r.charge);

  const scale = nano ? 0.35 : r.sam && !r.child ? 2.4 + r.charge * 0.3 : r.micro ? 0.55 + r.charge * 0.15 : r.child ? 0.72 : 1 + r.charge * 0.2;
  ctx.fx?.ring?.(p.position, dir, nano ? '#ffe680' : '#ffb038', 3.4 * scale);
  ctx.fx?.sparks?.(p.position, dir, nano ? 10 : 22, nano ? '#fff2b0' : '#ffd478');
  ctx.fx?.smoke?.(p.position, 0xd4d8de, 1.8 * scale, nano ? 0.6 : 1.3);
  ctx.render?.lights?.flash?.(p.position, 0xffaa40, 14 * scale, 14 * scale, nano ? 0.08 : 0.14);
  ctx.audio?.play?.('30mmshell_explode', { position: p.position, volume: nano ? 0.35 : 0.85, pitch: nano ? 1.95 : 0.9 });

  // The carpet runs on toward a live mark from where it opened (a MIRV child that turned in beside him included).
  warheadLine(p, dir, C.length + C.standoff, _v2);

  _bombletSpec.count = count;
  _bombletSpec.length = C.length * scale;
  _bombletSpec.width = C.width * scale;
  _bombletSpec.ripple = nano ? C.ripple * 0.65 : C.ripple;
  _bombletSpec.blastRadius = C.radius * (nano ? 0.52 : r.micro ? 0.7 : r.sam && !r.child ? 1.45 : 1);
  _bombletSpec.damage = C.damage * (nano ? 0.42 : r.micro ? 0.6 : r.sam && !r.child ? 1.5 : 1);
  // Steep downward approach (Top attack / Loiter): open a circular overhead carpet straight onto the target area!
  _bombletSpec.circular = _v2.y < -0.65;
  _bombletSpec.source = 'quiver_cluster';
  _bombletSpec.cosmetic = p.cosmetic;
  bombletCarpet(ctx, p.position, _v2, _bombletSpec);
  if (r.sam && !r.child) {
    // The jumbo's case goes with a bang of its own.
    jumboLook(ctx, p.position, r.warhead, 14);
    ctx.audio?.play?.('tank_cannon', { position: p.position, volume: 0.9, pitch: 0.75 });
  }
}

/** Flechette heads: small canister pop (no fireball!) + dense visible cone of severing dart tracers. */
export function detonateFlechette(ctx: Ctx, combat: Combat, p: Projectile, dir: THREE.Vector3): void {
  const r = p.quiver.round;
  const F = QUIVER_MODS.flechette;
  const nano = isNanoRound(r);
  let darts: number;
  if (nano) darts = F.nano;
  else if (r.sam && !r.child) darts = charged(F.sam, F.samCharged, r.charge);
  else if (r.micro) darts = charged(F.micro, F.microCharged, r.charge);
  else if (r.child) darts = F.child;
  else darts = charged(F.darts, F.chargedDarts, r.charge);

  const cone = F.cone + (F.chargedCone - F.cone) * r.charge;
  // At its live mark when it has one in reach (whichever way the round was pointing as it burst), else down its own line.
  // Taken before `from`: a watcher's copy hands its line in `_v1` (`landCosmeticQuiver`).
  const line = _v2;
  const mark = warheadLine(p, dir, F.reach, line);
  const from = _v1.copy(p.position);

  // Small sharp canister pop — deliberately NO fireball!
  ctx.fx?.ring?.(from, line, nano ? '#fff0a0' : '#e8f0ff', nano ? 1.1 : r.sam ? 3.2 : 2.4);
  ctx.fx?.sparks?.(from, line, nano ? 10 : r.sam ? 34 : 24, '#ffd088');
  ctx.fx?.smoke?.(from, 0xccd2da, nano ? 0.45 : 1.0, nano ? 0.35 : 0.6);
  ctx.render?.lights?.flash?.(from, 0xffd090, nano ? 6 : 12, nano ? 5 : 10, 0.08);
  ctx.audio?.play?.('shotgun_fire', { position: from, volume: nano ? 0.42 : 0.85, pitch: nano ? 1.85 : 0.85 });

  _dartSpec.damage = F.damage * (nano ? 0.45 : r.sam && !r.child ? 1.15 : r.micro ? 0.65 : r.child ? 0.8 : 1);
  _dartSpec.source = 'quiver_flechette';
  _dartSpec.team = p.team;
  _dartSpec.maxDistance = F.reach;
  _dartSpec.pierce = F.pierce;
  _dartSpec.severMult = F.severMult;
  _dartSpec.tracer = 'flechette';
  _dartSpec.armorPiercing = true;

  if (r.sam && !r.child) {
    // The jumbo's hundred and thirty: poured over a third of a second, not all on one frame.
    ctx.fx?.ring?.(from, line, '#ffd8a0', 7);
    jumboLook(ctx, from, r.warhead, 12);
    ctx.audio?.play?.('shotgun_fire', { position: from, volume: 1, pitch: 0.55 });
    if (sendNails(combat, p, from, line, darts, 0.34, cone * 1.35, F.reach * 1.5, _dartSpec.damage)) return;
  }

  // Aimed guarantee: up to `F.aimed` enemies inside the cone each receive a dart straight at them, its mark first.
  let aimed = 0;
  const maxAimed = nano ? 1 : r.sam && !r.child ? F.aimed + 4 : r.micro ? 2 : r.child ? 4 : F.aimed;
  const cosCone = Math.cos(cone + 0.06);
  if (mark) {
    // The line is already at him, and inside the reach.
    combat.fireRay(from, _v3.copy(line), _dartSpec);
    aimed++;
  }
  const n = ctx.enemies.query(from, F.reach, _near) || 0;
  for (let i = 0; i < n && aimed < maxAimed; i++) {
    const e = _near[i]!;
    if (!e.alive || e === mark) continue;
    _v3.subVectors(e.center, from);
    const d = _v3.length();
    if (d < 0.2 || d > F.reach) continue;
    _v3.divideScalar(d);
    if (_v3.dot(line) < cosCone) continue;
    combat.fireRay(from, _v3, _dartSpec);
    aimed++;
  }
  _near.length = 0;

  for (let i = 0; i < darts; i++) {
    randomInCone(line, cone, _v3);
    combat.fireRay(from, _v3, _dartSpec);
  }
}

/**
 * The far face of a wall whose near face is `near` m down `line` from `origin`, if it is no more than `limit` m thick:
 * its distance from `origin`, else -1 (thicker, or solid all the way). A ray back from `limit` m past the near face: one
 * that starts inside the wall meets it at once (Rapier's solid casts), and so the pierce is refused.
 */
export function wallFarFace(ctx: Ctx, origin: THREE.Vector3, line: THREE.Vector3, near: number, limit: number): number {
  if (limit <= 0) return -1;
  const probe = _v5.copy(origin).addScaledVector(line, near + limit);
  _v6.copy(line).negate();
  const back = rayDist(ctx, probe, _v6, limit);
  if (!Number.isFinite(back) || back < 1e-3) return -1;
  return near + limit - back;
}

/**
 * How far the tandem jet goes from `origin` down `line`, at most `reach`: to the first wall, or, with a `pierce` allowance
 * (overcharged), through one wall no thicker than that and on to the next. `wallAt` is a wall already known to stand
 * there (the round hit it), 0 m from `origin`. `farOut` gets the far face of a pierced wall's distance, or -1.
 */
export function tandemJetLength(
  ctx: Ctx, origin: THREE.Vector3, line: THREE.Vector3, reach: number, pierce: number, wallAt: number | null, farOut: { far: number },
): number {
  farOut.far = -1;
  const first = wallAt ?? rayDist(ctx, origin, line, reach);
  if (!Number.isFinite(first) || first >= reach) return reach;
  const far = wallFarFace(ctx, origin, line, first, pierce);
  if (far < 0) return first;
  farOut.far = far;
  // On from the far face to the next wall, or to the end of its reach.
  const from = _v4.copy(origin).addScaledVector(line, far + 0.02);
  const next = rayDist(ctx, from, line, Math.max(0, reach - far - 0.02));
  return Number.isFinite(next) ? far + 0.02 + next : reach;
}

const _farOut = { far: -1 };
const _jetFrom = new THREE.Vector3();
const _wallNormal = new THREE.Vector3();

/**
 * Tandem penetrator: small precursor pop, then a bright copper-white shaped-charge jet that spears forward through armor,
 * vehicles, bosses, and up to `bodies` bodies with spall sparks spraying out the far side. A wall stops the jet at its face;
 * overcharged, it goes through one wall up to `QUIVER_MODS.tandem.wall` thick (there must be a far face that close).
 */
export function detonateTandem(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  dir: THREE.Vector3,
  struckEnemy: EnemyInstance | null,
  wall: RayHit | null,
): void {
  const r = p.quiver.round;
  const T = QUIVER_MODS.tandem;
  const nano = r.micro && r.child;
  const samMult = r.sam ? (r.child ? 0.7 : T.samMult) : 1;
  const scale = nano ? T.nano : r.micro ? T.micro : r.child ? T.child : 1;
  const vehicleScale = nano ? T.nanoVehicle : r.micro ? T.microVehicle : r.child ? T.child : 1;
  const chargeBoost = 1 + r.charge * 0.2;
  // The jet's amount on a vehicle. Armour raises it (`directDamage`, `TANDEM_ARMOUR_GAIN`); a boss, a jet or a site takes it as is.
  const vehicleDmg = T.damage * T.vehicle * vehicleScale * samMult * chargeBoost;
  const reach = charged(T.reach, T.chargedReach, r.charge) * (nano ? 0.45 : r.micro ? 0.65 : r.sam && !r.child ? T.samReach : 1);
  const jumbo = r.sam && !r.child;
  const maxBodies = nano ? 1 : r.micro ? (r.charge > 0.5 ? 2 : 1) : r.child ? 2 : jumbo ? T.samBodies : charged(T.bodies, T.chargedBodies, r.charge);
  const line = _v1.copy(dir).normalize();
  const origin = _v2.copy(p.position);
  const fxScale = nano ? 0.36 : r.micro ? 0.55 : r.child ? 0.75 : r.sam ? T.samFx : 1;
  const wallNormal = wall ? _wallNormal.copy(wall.normal) : null;

  // 1. Precursor visual flash at impact point (damage blast runs after the jet so it never kills/moves targets before the jet fires).
  ctx.fx?.muzzleFlash?.(origin, line, 'rocket', false);
  ctx.fx?.ring?.(origin, line, '#ff9038', T.radius * 1.4 * fxScale);
  ctx.fx?.sparks?.(origin, line, Math.max(6, Math.round(20 * fxScale)), '#ffbb55');
  ctx.render?.lights?.flash?.(origin, 0xffd8a0, 26 * fxScale, 14 * fxScale, 0.12);
  ctx.audio?.play?.('30mmshell_explode', { position: origin, volume: nano ? 0.38 : 0.75, pitch: nano ? 2.05 : 1.15 });
  ctx.audio?.play?.('sabot_fire', { position: origin, volume: nano ? 0.35 : 0.65, pitch: nano ? 1.85 : 1.25 });

  // 2. The jet's length and vehicle penetration (evaluated before the precursor blast so colliders are still live).
  let hitVehicle = false;
  if (!p.cosmetic && wall?.collider) {
    hitVehicle = !!ctx.enemies.vehicles?.direct(wall.collider, origin, vehicleDmg, 'rocket', 'quiver_tandem');
    ctx.world.objects?.damageExplosive(wall.collider, vehicleDmg * 0.6, 'quiver_tandem', origin);
    ctx.world.objects?.damageExplosivesInRadius(origin, 2.8, vehicleDmg * 0.6, 'quiver_tandem');
  }
  const pierce = jumbo ? T.samWall : r.charge > 0.4 ? T.wall : 0;
  const jetLen = tandemJetLength(ctx, origin, line, reach, pierce, wall ? 0 : null, _farOut);
  const far = _farOut.far;
  if (!p.cosmetic && !hitVehicle) {
    // Check the first surface the jet meets (even if overcharge pierced it — e.g. a thin tank turret hit after a roof gunner).
    if (!wall) {
      const firstHit = ctx.physics.raycast(origin, line, reach, CG.World);
      if (firstHit?.collider) {
        hitVehicle = !!ctx.enemies.vehicles?.direct(firstHit.collider, firstHit.point, vehicleDmg, 'rocket', 'quiver_tandem');
        if (hitVehicle) ctx.world.objects?.damageExplosivesInRadius(firstHit.point, 2.2, vehicleDmg * 0.5, 'quiver_tandem');
      }
    }
    // Overcharged jet pierced a thin non-vehicle wall: check for a vehicle behind the far face as well.
    if (!hitVehicle && far >= 0 && jetLen < reach) {
      const afterWall = _v3.copy(origin).addScaledVector(line, far + 0.02);
      const behindHit = ctx.physics.raycast(afterWall, line, Math.max(0.05, jetLen - far + 0.05), CG.World);
      if (behindHit?.collider) {
        hitVehicle = !!ctx.enemies.vehicles?.direct(behindHit.collider, behindHit.point, vehicleDmg, 'rocket', 'quiver_tandem');
      }
    }
  }

  // 3. Bodies along the jet, nearest first, plates ignored (`pierces`).
  // A directly struck enemy is always hit first even if they stand flush against a wall (jetLen === 0).
  const enemyJetLen = hitVehicle ? Math.max(jetLen, Math.min(reach, 4.5)) : jetLen;
  if (!p.cosmetic && (enemyJetLen > 0 || struckEnemy !== null)) {
    let dmg = T.damage * scale * samMult;
    let bossDmg = T.boss * scale * samMult;
    let hitCount = 0;

    if (struckEnemy && struckEnemy.alive) {
      const o = combat.strikeOptions('bullet', 'quiver_tandem');
      o.pierces = true;
      o.force = 48 * fxScale;
      o.severMult = 2.6;
      o.gib = false;
      o.bossDamage = bossDmg;
      const rev = _v6.copy(line).negate();
      combat.strike(struckEnemy, origin, rev, line, undefined, 'chest', dmg, o);
      const spallAt = _v4.copy(origin).addScaledVector(line, 0.55);
      ctx.fx?.sparks?.(spallAt, line, Math.max(8, Math.round(26 * fxScale)), '#ffaa38');
      ctx.fx?.sparks?.(spallAt, line, Math.max(4, Math.round(12 * fxScale)), '#fff2d0');
      ctx.fx?.ring?.(spallAt, line, '#ffbb55', 0.9 * fxScale);
      dmg *= T.falloff;
      bossDmg *= T.falloff;
      hitCount++;
    }

    if (enemyJetLen > 0 && hitCount < maxBodies) {
      const jetStart = _v3.copy(origin).addScaledVector(line, -0.35);
      const hits = ctx.enemies.raycastAll(jetStart, line, enemyJetLen + 0.35, maxBodies + 3);
      if (hits) {
        for (let i = 0; i < hits.length && hitCount < maxBodies; i++) {
          const h = hits[i]!;
          if (!h.enemy.alive || h.enemy === struckEnemy) continue;
          const o = combat.strikeOptions('bullet', 'quiver_tandem');
          o.pierces = true;
          o.force = 48 * fxScale;
          o.severMult = 2.6;
          o.gib = false;
          o.bossDamage = bossDmg;
          combat.strike(h.enemy, h.point, h.normal, line, h.bone, h.region, dmg, o);
          // Molten copper spall out of the far side of the body.
          const spallAt = _v4.copy(h.point).addScaledVector(line, 0.55);
          ctx.fx?.sparks?.(spallAt, line, Math.max(8, Math.round(26 * fxScale)), '#ffaa38');
          ctx.fx?.sparks?.(spallAt, line, Math.max(4, Math.round(12 * fxScale)), '#fff2d0');
          ctx.fx?.ring?.(spallAt, line, '#ffbb55', 0.9 * fxScale);
          dmg *= T.falloff;
          bossDmg *= T.falloff;
          hitCount++;
        }
      }
    }
  }

  // 4. Precursor splash blast at impact point (after jet hits so it never disrupts the jet).
  if (!p.cosmetic) {
    _blastSpec.radius = jumbo ? T.samRadius : T.radius * (nano ? 0.55 : r.micro ? 0.7 : 1);
    _blastSpec.damage = jumbo ? T.samBlast : T.blast * scale;
    _blastSpec.kind = nano ? 'hellfireBullet' : 'shell';
    _blastSpec.source = 'quiver_tandem';
    _blastSpec.team = p.team;
    _blastSpec.scale = 0.42 * fxScale;
    _blastSpec.shake = 0.015 * fxScale;
    _blastSpec.cosmetic = false;
    _blastSpec.ignoresCover = false;
    _blastSpec.normal = wallNormal ?? undefined;
    combat.explode(origin, _blastSpec);
  }

  if (jumbo) {
    // A jet as long as a street: shock rings down the length of it, and the missile's own dome behind.
    for (let d = 2; d < jetLen; d += 5) ctx.fx?.ring?.(_v3.copy(origin).addScaledVector(line, d), line, '#ffc070', 3.2 + d * 0.05);
    jumboLook(ctx, origin, r.warhead, 13);
    ctx.audio?.play?.('tank_cannon', { position: origin, volume: 1, pitch: 0.8 });
  }

  // 5. The jet itself: a thick copper-white line that holds for a sixth of a second, from a hand's width before the
  // impact (where the charge forms it) to where it stopped, with spall where it ends.
  const tail = hitVehicle ? Math.max(jetLen, Math.min(reach, 4.5)) : Math.max(jetLen, 0.25);
  _jetFrom.copy(origin).addScaledVector(line, -0.6 * fxScale);
  const jetEnd = _v4.copy(origin).addScaledVector(line, tail);
  ctx.fx?.beam?.(_jetFrom, jetEnd, 'jet', 0.15 * fxScale, 0.18);
  ctx.fx?.beam?.(_jetFrom, jetEnd, 'jet', 0.05 * fxScale, 0.11);
  ctx.fx?.tracer?.(_jetFrom, jetEnd, 'sabot');
  ctx.render?.lights?.flash?.(jetEnd, 0xffc080, 16 * fxScale, Math.max(6, tail), 0.16);
  if (far >= 0) {
    // Out of the far face of the wall it went through: a spray of spall and a ring on the back of the wall.
    const exit = _v3.copy(origin).addScaledVector(line, far);
    ctx.fx?.sparks?.(exit, line, Math.max(8, Math.round(34 * fxScale)), '#ffaa44');
    ctx.fx?.sparks?.(exit, line, Math.max(4, Math.round(14 * fxScale)), '#fff2d0');
    ctx.fx?.ring?.(exit, line, '#ffe0aa', 1.4 * fxScale);
  }
  if (!hitVehicle && jetLen < reach) {
    // Stopped on a wall: it splashes back off the face.
    _v6.copy(line).negate();
    ctx.fx?.sparks?.(jetEnd, _v6, Math.max(6, Math.round(22 * fxScale)), '#ffaa44');
  } else {
    ctx.fx?.sparks?.(jetEnd, line, Math.max(6, Math.round(18 * fxScale)), '#ff9933');
  }
}

/**
 * Braid salvos that have blown on this screen, by number (own and watched copies apart): whichever missile of a salvo ends
 * first sets off its one blast, the rest add sparks. A ring of the last 32: a salvo is over in a second or two.
 */
const BRAID_RING = 32;
const _braidBlown = new Float64Array(BRAID_RING).fill(-1);
let _braidNext = 0;

/** True the first time salvo `id` asks (on this screen, as the shooter's own or as a watcher's copy), false after. */
export function braidFirst(id: number, cosmetic: boolean): boolean {
  if (id <= 0) return true;
  const key = id * 2 + (cosmetic ? 1 : 0);
  for (let i = 0; i < BRAID_RING; i++) if (_braidBlown[i] === key) return false;
  _braidBlown[_braidNext] = key;
  _braidNext = (_braidNext + 1) % BRAID_RING;
  return true;
}

/** Forgets every braid salvo (a new run, tests). */
export function resetBraids(): void {
  _braidBlown.fill(-1);
  _braidNext = 0;
}

/**
 * Braid charge: the helix salvo converges into ONE wall-breaching blast + a second blast `through` m on the far side. The
 * first missile of the salvo to end, however it ends (its point, a body, a wall, a near miss, its time running out), sets it
 * off for the whole salvo; the others add convergence sparks. Damage: `damage` a missile times the salvo, times the share a
 * missile carries (`QuiverRound.share`), so a full salvo is worth the plain four-tube one whatever the pod.
 */
export function detonateBraid(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  dir: THREE.Vector3,
  normal: THREE.Vector3 | undefined,
): void {
  const r = p.quiver.round;
  const B = QUIVER_MODS.braid;
  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);

  if (!braidFirst(r.salvoId, p.cosmetic)) {
    ctx.fx?.sparks?.(p.position, dir, 14, '#ffbb55');
    ctx.fx?.ring?.(p.position, dir, '#ff8833', 2.4);
    return;
  }

  if (r.warhead !== WARHEAD.plain) {
    endBraid(ctx, combat, salvoBurst(p, dir, normal, true));
    return;
  }

  const line = _v1.copy(dir).normalize();
  const nearAt = _v2.copy(p.position);
  if (normal) nearAt.addScaledVector(normal, 0.15);
  const farAt = _v3.copy(p.position).addScaledVector(line, B.through);
  const totalDmg = B.damage * Math.max(1, r.salvo) * r.share * (1 + r.charge * 0.6);

  ctx.fx?.ring?.(nearAt, line, '#ff7722', B.radius * 2.1);
  ctx.fx?.ring?.(farAt, line, '#ffbb44', B.radius * 1.5);
  ctx.fx?.sparks?.(farAt, line, 36, '#ffcc66');
  ctx.render?.lights?.flash?.(nearAt, 0xff8830, 36, 36, 0.24);
  if (r.sam) jumboBlast(ctx, nearAt, 26);

  if (p.cosmetic) return;

  // Shatter destructible walls / cover on the near side: the Quiver's own source, so it breaks what a rocket breaks.
  ctx.world.objects?.damageExplosivesInRadius(nearAt, B.radius, B.wreck * (r.sam ? 1.5 : r.share), 'quiver');

  // Primary breaching blast (ignoresCover = true!).
  _blastSpec.radius = B.radius;
  _blastSpec.damage = totalDmg;
  _blastSpec.kind = 'howitzer';
  _blastSpec.source = 'quiver_braid';
  _blastSpec.team = p.team;
  _blastSpec.scale = B.scale;
  _blastSpec.shake = B.shake;
  _blastSpec.cosmetic = false;
  _blastSpec.ignoresCover = true;
  _blastSpec.normal = normal;
  combat.explode(nearAt, _blastSpec);

  // Secondary blast on the far side of the breached cover!
  _blastSpec.radius = B.radius * 0.78;
  _blastSpec.damage = totalDmg * B.far;
  _blastSpec.kind = 'rocket';
  _blastSpec.source = 'quiver_braid_far';
  _blastSpec.scale = B.scale * 0.78;
  _blastSpec.shake = B.shake * 0.6;
  _blastSpec.ignoresCover = false;
  _blastSpec.normal = undefined;
  combat.explode(farAt, _blastSpec);
  _blastSpec.ignoresCover = false;
}

/**
 * Air burst: helix salvo bursts overhead of its aimed point and rains shrapnel straight down over cover!
 */
export function detonateAirburst(ctx: Ctx, combat: Combat, p: Projectile, dir: THREE.Vector3): void {
  const A = QUIVER_MODS.airburst;
  const r = p.quiver.round;
  // A missile's share of a salvo (`QuiverRound.share`): eight micro missiles hit as hard as four plain ones; SAM = single heavy flak burst.
  const share = r.share;
  const samFlak = r.sam;
  const low = r.motor === MOTOR.skim;
  if (r.warhead === WARHEAD.fuse) {
    lawnDart(ctx, p);
    return;
  }
  const from = _v1.copy(p.position);
  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, from);
  if (r.warhead !== WARHEAD.plain) {
    const first = braidFirst(r.salvoId, p.cosmetic);
    // The SAM's one missile is the whole salvo: four places' worth, from the one case.
    for (let k = 0; k < (samFlak ? 4 : 1); k++) {
      const b = salvoBurst(p, dir, undefined, false);
      if (samFlak) {
        b.slot = k;
        b.count = 4;
      }
      endSky(ctx, combat, b, first && k === 0, samFlak ? 5 * b.power : Math.max(1, r.salvo) * b.power, low);
    }
    if (samFlak && r.warhead !== WARHEAD.thermo) jumboLook(ctx, p.position, r.warhead, 16);
    return;
  }
  if (samFlak) jumboBlast(ctx, from, 18);

  ctx.fx?.ring?.(from, DOWN, samFlak ? '#ff8828' : '#ff9938', A.radius * (samFlak ? 2.8 : 2.2));
  ctx.fx?.sparks?.(from, DOWN, samFlak ? 44 : 28, '#ffd478');
  ctx.fx?.smoke?.(from, samFlak ? 0x2c3038 : 0xd4d8de, samFlak ? 3.4 : 2.0, samFlak ? 2.0 : 1.3);
  ctx.render?.lights?.flash?.(from, 0xffaa44, samFlak ? 28 : 18, samFlak ? 24 : 16, 0.16);
  ctx.audio?.play?.('30mmshell_explode', { position: from, volume: samFlak ? 0.9 : 0.75, pitch: samFlak ? 0.75 : 1.05 });

  if (!p.cosmetic) {
    _blastSpec.radius = A.radius * (samFlak ? 1.45 : 1);
    _blastSpec.damage = A.blast * share;
    _blastSpec.kind = 'shell';
    _blastSpec.source = 'quiver_airburst';
    _blastSpec.team = p.team;
    _blastSpec.scale = samFlak ? 1.05 : 0.65;
    _blastSpec.shake = samFlak ? 0.035 : 0.015;
    _blastSpec.cosmetic = false;
    _blastSpec.ignoresCover = false;
    _blastSpec.normal = undefined;
    combat.explode(from, _blastSpec);
  }

  _dartSpec.damage = samFlak ? QUIVER_MODS.sam.airburstDamage : A.damage * share;
  _dartSpec.source = 'quiver_airburst';
  _dartSpec.team = p.team;
  _dartSpec.maxDistance = A.reach;
  _dartSpec.pierce = A.pierce;
  _dartSpec.severMult = 2.4;
  _dartSpec.tracer = 'heavy';
  _dartSpec.armorPiercing = false;

  // Aimed shrapnel straight down at enemies hiding under cover.
  let aimed = 0;
  const maxAimed = samFlak ? A.aimed + 4 : A.aimed;
  const n = ctx.enemies.query(from, A.reach, _near) || 0;
  // A Ground runner's bursts waist high, so it sprays out and not down.
  const cone = low ? QUIVER_MODS.skim.cone : A.cone;
  const cosCone = Math.cos(cone + 0.08);
  for (let i = 0; i < n && aimed < maxAimed; i++) {
    const e = _near[i]!;
    if (!e.alive) continue;
    _v3.subVectors(e.center, from);
    const d = _v3.length();
    if (d < 0.3 || d > A.reach) continue;
    _v3.divideScalar(d);
    if (_v3.dot(DOWN) < cosCone) continue;
    combat.fireRay(from, _v3, _dartSpec);
    aimed++;
  }
  _near.length = 0;

  const pellets = Math.round((samFlak ? QUIVER_MODS.sam.airburstDarts * 2 : A.pellets) * (1 + r.charge * 0.7));
  for (let i = 0; i < pellets; i++) {
    randomInCone(DOWN, cone, _v3);
    combat.fireRay(from, _v3, _dartSpec);
  }
  void dir;
}

const _salvo: Burst = {
  warhead: 0, at: new THREE.Vector3(), dir: new THREE.Vector3(), normal: undefined, power: 1, size: 1, charge: 0, cosmetic: false, team: 'player',
  slot: 0, count: 1,
};
const _salvoNormal = new THREE.Vector3();

/**
 * A helix salvo's missile as one of the endings' bursts (quiverEndings.ts): its share of the salvo, or with `whole` the lot. The
 * pod does not come into it (eight micros are worth four plain ones); the SAM's one missile is every share, and bigger.
 */
function salvoBurst(p: Projectile, dir: THREE.Vector3, normal: THREE.Vector3 | undefined, whole: boolean): Burst {
  const r = p.quiver.round;
  const b = _salvo;
  const hot = 1 + r.charge * 0.6;
  b.warhead = r.warhead;
  b.at.copy(p.position);
  b.dir.copy(dir).normalize();
  b.normal = normal ? _salvoNormal.copy(normal) : undefined;
  b.power = (whole ? Math.max(1, r.salvo) * r.share : r.sam ? 1 : r.share) * hot;
  b.size = (r.sam ? 1.5 : 1) * (1 + r.charge * 0.2);
  b.charge = r.charge;
  b.cosmetic = p.cosmetic;
  b.team = p.team;
  b.slot = r.slot;
  b.count = Math.max(1, r.salvo);
  return b;
}

/** Ends a helix salvo's missile at its point the way its charge says. It lives on (`stay`) where the ending is a further flight. */
function finishSalvo(ctx: Ctx, combat: Combat, p: Projectile, dir: THREE.Vector3, normal: THREE.Vector3 | undefined): void {
  const qs = p.quiver;
  const r = qs.round;
  qs.stay = false;
  if (r.helix === HELIX_END.airburst) detonateAirburst(ctx, combat, p, dir);
  else if (r.helix === HELIX_END.braid) detonateBraid(ctx, combat, p, dir, normal);
  else if (r.helix === HELIX_END.ring) openRing(ctx, combat, p, dir);
  else if (r.helix === HELIX_END.line) startWalk(ctx, combat, p, dir);
  else {
    p.helix = null;
    // No charge fitted (it only waited over its point): each goes off as itself.
    if (!endQuiverRound(ctx, combat, p, DOWN, undefined, null, EMPTY_LIVE)) combat.projectiles.explode(p, undefined);
  }
  if (!qs.stay) p.live = false;
  qs.stay = false;
}

/**
 * A strand of an Air burst, a Cordon or a Procession that struck something well short of its point (a corner, a railing, a man in
 * the way) goes off there as the one missile it is. It must not have the salvo's storm or snow with it: that belongs over the
 * point, to the first that gets there. (A Braid's blast is had wherever the first of it ends: it is a breaching charge.)
 */
function fellShort(p: Projectile): boolean {
  const r = p.quiver.round;
  if (!p.helix || r.helix <= HELIX_END.braid || (!r.plunge && p.helix.reach - p.helixTravel < 6)) return false;
  p.helix = null;
  r.helix = HELIX_END.plain;
  r.plunge = false;
  return true;
}

/** Turns the salvo over at the top of its climb: the same braid again, straight down. */
function plunge(ctx: Ctx, p: Projectile): void {
  const r = p.quiver.round;
  const h = p.helix!;
  r.plunge = false;
  const depth = rayDist(ctx, p.position, DOWN, 90);
  const over = r.helix === HELIX_END.airburst ? QUIVER_MODS.airburst.height
    : r.helix === HELIX_END.ring ? QUIVER_MODS.ring.height : r.helix === HELIX_END.line ? QUIVER_MODS.line.height : 0;
  h.reach = Math.max(1, (Number.isFinite(depth) ? depth : 30) - over);
  h.startRadius = 0;
  h.convergence = Math.min(h.convergence, h.reach * 0.6);
  p.helixTravel = 0;
  p.helixOffset.set(0, 0, 0);
  p.helixRight.set(1, 0, 0);
  p.helixUp.set(0, 0, -1);
  p.velocity.set(0, -Math.max(46, p.velocity.length()), 0);
  p.line.copy(DOWN);
  ctx.fx?.ring?.(p.position, UP, '#ffcf80', 2.2);
}

/** Air burst + Delayed fuse: they turn over at the top and go down like darts, one a man, and burn in the floor or in him. */
function lawnDart(ctx: Ctx, p: Projectile): void {
  const r = p.quiver.round;
  const mark = pickUnder(ctx, p.position, r.motor === MOTOR.skim ? 12 : 7, r.slot);
  if (mark) _v4.subVectors(mark.center, p.position).normalize();
  else {
    const t = (r.slot / Math.max(1, r.salvo)) * Math.PI * 2 + 0.5;
    _v4.set(Math.cos(t) * 0.35, -1, Math.sin(t) * 0.35).normalize();
  }
  ctx.fx?.ring?.(p.position, UP, '#ff9038', 2.6);
  ctx.fx?.sparks?.(p.position, UP, 12, '#ffcc66');
  ctx.audio?.play?.('quiver_fire', { position: p.position, volume: 0.6, pitch: 1.3 });
  throwOn(p, _v4, 52, mark);
}

/** The missile flies on from where it is as an ordinary one, out of its braid: `speed` m/s along `dir`, after `mark` if there is one. */
function throwOn(p: Projectile, dir: THREE.Vector3, speed: number, mark: MissileTarget | null): void {
  const qs = p.quiver;
  const r = qs.round;
  p.helix = null;
  r.helix = HELIX_END.plain;
  r.wire = false;
  r.motor = MOTOR.plain;
  qs.phase = QPHASE.normal;
  qs.stay = true;
  qs.rams = 0;
  p.velocity.copy(dir).multiplyScalar(speed);
  p.line.copy(dir);
  p.target = mark;
  p.turnRate = mark ? 9 : 0;
  p.steerDelay = 0;
  p.weave = 0;
  p.topSpeed = speed;
  p.life = Math.max(p.life, 1.2);
}

/** Cordon: from the point out to its own place round it. */
function openRing(ctx: Ctx, combat: Combat, p: Projectile, dir: THREE.Vector3): void {
  const qs = p.quiver;
  const r = qs.round;
  const R = QUIVER_MODS.ring;
  if (r.sam) {
    if (r.warhead === WARHEAD.fuse) {
      lawnDart(ctx, p);
      return;
    }
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);
    const b = salvoBurst(p, dir, undefined, false);
    jumboPlaces(ctx, combat, b, true, 6, R.radius * 1.65, dir, 0.85 * b.power, 1.45);
    return;
  }
  qs.stay = true;
  qs.phase = QPHASE.open;
  qs.timer = 0;
  qs.turn = (r.slot / Math.max(1, r.salvo)) * Math.PI * 2 + 0.35;
  qs.anchor.copy(p.position);
  p.helix = null;
  // Chest high round the point, whether it got there along the floor or from over it (Loiter).
  const under = rayDist(ctx, qs.anchor, DOWN, 9);
  qs.climbY = qs.anchor.y;
  if (Number.isFinite(under)) qs.anchor.y += R.height - under;
  _v4.set(Math.cos(qs.turn), 0, Math.sin(qs.turn));
  qs.span = Math.max(0.6, clearRun(ctx, qs.anchor, _v4, R.radius));
  p.velocity.copy(_v4).multiplyScalar(18);
  p.life = Math.max(p.life, 1.5);
  if (r.slot === 0) {
    ctx.fx?.ring?.(qs.anchor, UP, '#ffcf80', R.radius * 2);
    ctx.audio?.play?.('quiver_fire', { position: qs.anchor, volume: 0.7, pitch: 1.45 });
  }
}

/** Procession: on past the point, flat along the floor, or along the wall if there is one in the way. */
function startWalk(ctx: Ctx, combat: Combat, p: Projectile, dir: THREE.Vector3): void {
  const qs = p.quiver;
  const r = qs.round;
  const L = QUIVER_MODS.line;
  const flat = _v4.set(dir.x, 0, dir.z);
  // Straight down (Top attack): the way it came from the shooter.
  if (flat.lengthSq() < 0.05) flat.set(p.position.x - p.spawnOrigin.x, 0, p.position.z - p.spawnOrigin.z);
  if (flat.lengthSq() < 1e-4) flat.set(0, 0, -1);
  flat.normalize();
  let steps = r.slot;
  if (clearRun(ctx, p.position, flat, 2.6) < 1.7) {
    // A wall: the walk goes both ways along it.
    flat.set(-flat.z, 0, flat.x);
    if (r.slot % 2 === 1) flat.negate();
    steps = Math.ceil(r.slot / 2);
  }
  if (r.sam) {
    if (r.warhead === WARHEAD.fuse) {
      lawnDart(ctx, p);
      return;
    }
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);
    const b = salvoBurst(p, dir, undefined, false);
    jumboPlaces(ctx, combat, b, false, 5, 6, flat, b.power, 1.45);
    return;
  }
  qs.stay = true;
  qs.phase = QPHASE.walk;
  qs.timer = 0;
  qs.turn = 0;
  qs.span = clearRun(ctx, p.position, flat, steps * L.step);
  p.helix = null;
  p.velocity.copy(flat).multiplyScalar(L.speed);
  p.line.copy(flat);
  p.life = Math.max(p.life, 2);
}

/** One step of a salvo's missile that is past its point. */
function stepSalvo(ctx: Ctx, combat: Combat, p: Projectile, dt: number): void {
  const qs = p.quiver;
  const r = qs.round;
  qs.timer += qs.phase === QPHASE.hover ? -dt : dt;
  if (qs.phase === QPHASE.hover) {
    const H = QUIVER_MODS.hover;
    const t = qs.timer * -H.spin + (r.slot / Math.max(1, r.salvo)) * Math.PI * 2;
    const rad = r.sam ? 0.35 : H.radius;
    p.position.set(qs.anchor.x + Math.cos(t) * rad, qs.anchor.y + Math.sin(t * 0.5) * 0.12, qs.anchor.z + Math.sin(t) * rad);
    p.velocity.set(-Math.sin(t), 0.02, Math.cos(t)).multiplyScalar(8);
    if (qs.timer > 0 && !pickUnder(ctx, qs.anchor, H.sense, 0)) return;
    p.position.copy(qs.anchor);
    qs.phase = QPHASE.normal;
    // Over their heads when it goes: down is the way it was going.
    finishSalvo(ctx, combat, p, DOWN, undefined);
    return;
  }
  if (qs.phase === QPHASE.open) {
    const R = QUIVER_MODS.ring;
    const k = clamp(qs.timer / R.open, 0, 1);
    const out = 1 - (1 - k) * (1 - k);
    // A quarter turn on the way out, so it opens like a flower and not like a cross.
    const t = qs.turn - (1 - out) * 1.2;
    p.position.set(qs.anchor.x + Math.cos(t) * qs.span * out, qs.anchor.y + (qs.climbY - qs.anchor.y) * (1 - out), qs.anchor.z + Math.sin(t) * qs.span * out);
    p.velocity.set(Math.cos(t), 0, Math.sin(t)).multiplyScalar(k < 0.75 ? 18 : -18);
    if (qs.timer >= R.open + R.hang) placeOff(ctx, combat, p);
    return;
  }
  const L = QUIVER_MODS.line;
  const go = Math.min(qs.span, L.speed * dt);
  p.position.addScaledVector(p.line, go);
  qs.span -= go;
  qs.turn -= go;
  const under = rayDist(ctx, p.position, DOWN, 12);
  if (Number.isFinite(under)) p.position.y += clamp(L.height - under, -16 * dt, 16 * dt);
  p.velocity.copy(p.line).multiplyScalar(L.speed);
  if (qs.turn <= 0) {
    qs.turn = 1.2;
    walkTrail(ctx, combat, p);
  }
  if (qs.span <= 0.01) placeOff(ctx, combat, p);
}

/** Its place reached: a Cordon's missile goes off inward, a Procession's where it stands. */
function placeOff(ctx: Ctx, combat: Combat, p: Projectile): void {
  const qs = p.quiver;
  const r = qs.round;
  const ring = qs.phase === QPHASE.open;
  if (ring) _v4.set(-Math.cos(qs.turn), 0, -Math.sin(qs.turn));
  else _v4.copy(p.line);
  if (r.warhead === WARHEAD.fuse) {
    // Thrown in from all round, or stood in the floor: the fuse itself does the rest.
    if (ring) {
      const mark = pickUnder(ctx, _v5.copy(qs.anchor).setY(qs.anchor.y + 1.5), qs.span, r.slot);
      if (mark) _v4.subVectors(mark.center, p.position).normalize();
      throwOn(p, _v4, 38, mark);
      p.life = Math.min(p.life, (qs.span * 2) / 38);
    } else throwOn(p, _v4.set(p.line.x * 0.2, -1, p.line.z * 0.2).normalize(), 40, null);
    qs.stay = false;
    return;
  }
  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);
  const b = salvoBurst(p, _v4, undefined, false);
  if (ring) {
    const t = qs.turn + (Math.PI * 2) / Math.max(1, r.salvo);
    _v6.set(qs.anchor.x + Math.cos(t) * qs.span, qs.anchor.y, qs.anchor.z + Math.sin(t) * qs.span);
    endRing(ctx, combat, b, qs.span, _v6);
  } else endStep(ctx, combat, b);
  p.live = false;
}

/** True, once, when an ending gave the round a further flight: the caller must leave it alive. */
export function quiverStays(p: Projectile): boolean {
  const qs = p.quiver;
  const stay = qs.stay;
  qs.stay = false;
  return stay || qs.phase === QPHASE.lodged;
}

const _hopRound: QuiverRound = emptyRound();
const _hopSpec: ProjectileSpec = {
  origin: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'rocket', team: 'player', damage: 1, source: 'quiver',
};
const _hopBlast: Omit<ExplosionSpec, 'team' | 'source'> = { radius: 3, damage: 60, kind: 'rocket' };

/**
 * What a round leaves behind the moment it is gone (`Projectiles.update`): the Ground runner's kick upward, and the Chain
 * bus's next missile. The hop is a missile of its own, told to the other screens as any is, so only the shooter's makes one.
 */
export function afterQuiver(ctx: Ctx, combat: Combat, p: Projectile): void {
  const r = p.quiver.round;
  if (r.motor === MOTOR.skim && !r.child && r.mirv === 0 && r.slot === 0) upthrust(ctx, p.position, r.micro ? 0.5 : r.sam ? 1.8 : 1);
  if (r.hops <= 0 || p.cosmetic || p.team !== 'player') return;
  const C = QUIVER_MODS.chain;
  // The nearest left standing; a salvo that went off together shares them out.
  const n = ctx.enemies.query(p.position, C.range, _near) || 0;
  let live = 0;
  for (let i = 0; i < n; i++) if (_near[i]!.alive && _near[i]!.center.distanceTo(p.position) <= C.range) _near[live++] = _near[i]!;
  _near.length = live;
  if (live === 0) return;
  _near.sort((a, b) => a.center.distanceToSquared(p.position) - b.center.distanceToSquared(p.position));
  // Not the man it has just gone off on, unless he is the only one there.
  let first = 0;
  while (first < live - 1 && _near[first]!.center.distanceTo(p.position) < C.clear) first++;
  const mark = _near[first + (r.slot % (live - first))]!;
  _near.length = 0;
  Object.assign(_hopRound, r);
  _hopRound.child = true;
  _hopRound.motor = MOTOR.plain;
  _hopRound.helix = HELIX_END.plain;
  _hopRound.mirv = _hopRound.salvo = _hopRound.salvoId = 0;
  _hopRound.share = 1;
  _hopRound.wire = _hopRound.plunge = false;
  _hopRound.hops = r.hops - 1;
  const s = _hopSpec;
  s.origin.copy(p.position).addScaledVector(p.quiver.lastDir, -0.5);
  s.origin.y += 0.7;
  s.velocity.subVectors(mark.center, s.origin).setY(0);
  if (s.velocity.lengthSq() > 1e-4) s.velocity.normalize();
  s.velocity.y = C.lift;
  s.velocity.normalize().multiplyScalar(C.speed);
  s.damage = p.damage * C.share;
  s.source = p.source;
  s.team = p.team;
  s.trail = p.trail === 'none' ? 'swarm' : p.trail;
  s.lifetime = 4;
  s.target = mark;
  s.turnRate = C.turnRate;
  s.steerDelay = C.steer;
  s.weave = 0.04;
  s.accel = 95;
  s.topSpeed = C.topSpeed;
  s.size = p.size * (r.child ? 1 : C.size);
  s.gib = p.gib;
  s.quiver = _hopRound;
  _hopBlast.radius = p.blastRadius * C.radius;
  _hopBlast.damage = p.blastDamage * C.share;
  _hopBlast.kind = p.blastKind;
  _hopBlast.instakill = p.blastInstakill;
  _hopBlast.scale = (p.blastScale ?? 0.6) * 0.85;
  _hopBlast.shake = (p.blastShake ?? 0.02) * 0.7;
  s.explosion = _hopBlast;
  combat.spawnProjectile(s);
  ctx.audio?.play?.('quiver_fire', { position: p.position, volume: 0.55, pitch: 1.5 });
}

/**
 * A Quiver round that ends without striking anything square: its near-miss fuse went (`near`, the body it went off for),
 * its time ran out, or it was shot down. Every warhead still goes off as itself (`Projectiles.sweepEnemies`, `expire`), never
 * as a plain blast. Returns false for a round with nothing special to end with: the caller's plain blast is then right.
 * True with the round lodged (`p.quiver.phase === QPHASE.lodged`, a Delayed fuse beside its mark) means it lives on.
 */
export function endQuiverRound(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  dir: THREE.Vector3,
  normal: THREE.Vector3 | undefined,
  near: EnemyInstance | null,
  live: readonly Projectile[],
): boolean {
  const qs = p.quiver;
  if (!qs.active) return false;
  const r = qs.round;
  fellShort(p);
  if (r.helix === HELIX_END.braid) {
    detonateBraid(ctx, combat, p, dir, normal);
    return true;
  }
  if (r.helix === HELIX_END.airburst && p.helix) {
    detonateAirburst(ctx, combat, p, dir);
    return true;
  }
  if (p.helix && (r.helix === HELIX_END.ring || r.helix === HELIX_END.line)) {
    if (r.helix === HELIX_END.ring) openRing(ctx, combat, p, dir);
    else startWalk(ctx, combat, p, dir);
    return true;
  }
  if (r.warhead > WARHEAD.flechette) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);
    if (near && near.alive && !p.cosmetic) strikeHead(combat, p, near, near.center, _v5.copy(dir).negate(), dir, undefined, undefined);
    burstWarhead(ctx, combat, burstOf(p, dir, normal));
    return true;
  }
  if (r.warhead === WARHEAD.cluster) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);
    detonateQuiverCluster(ctx, p, dir);
    return true;
  }
  if (r.warhead === WARHEAD.flechette) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);
    detonateFlechette(ctx, combat, p, dir);
    return true;
  }
  if (r.warhead === WARHEAD.tandem) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);
    // A near miss: the jet goes at the body it went off for, not on down a line that passes it by.
    const aim = _v6.copy(dir);
    if (near && near.alive) {
      aim.subVectors(near.center, p.position);
      if (aim.lengthSq() > 1e-6) aim.normalize();
      else aim.copy(dir);
    }
    detonateTandem(ctx, combat, p, aim, near, null);
    return true;
  }
  if (r.warhead === WARHEAD.fuse) {
    if (near && near.alive) {
      // Its near-miss fuse went beside its mark: it takes the body as a strike would (chest), lodges and burns there. The
      // round stays alive, lodged (`QPHASE.lodged`), and the caller must not end it.
      _v5.copy(dir).negate();
      lodgeFuseOnEnemy(ctx, combat, p, near, near.center, _v5, dir, undefined, undefined, live);
      return true;
    }
    // Nothing to lodge in: the warhead goes off where it is.
    detonateDelayedFuse(ctx, combat, p, normal);
    return true;
  }
  if (isNanoRound(r)) {
    detonateNanoPop(ctx, combat, p, dir, normal, near, null);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Delayed fuse: punch, sever, lodge on bone/surface, burn & flick ragdoll, then boom!
// ---------------------------------------------------------------------------------------------

/**
 * Handles impact for a Quiver projectile whose warhead intercepts contact (Tandem, Delayed Fuse, Cluster, Flechette, Braid).
 * Returns `true` if handled (caller does NOT run default impact explosion).
 */
export function onQuiverEnemyHit(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  enemy: EnemyInstance,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  dir: THREE.Vector3,
  bone: number | undefined,
  region: GoreRegion | undefined,
  live: readonly Projectile[],
): boolean {
  const qs = p.quiver;
  if (!qs.active) return false;
  const r = qs.round;

  // Ram motor: through him and on. His mark, a boss, a machine or a shield is where it stops.
  if (qs.rams > 0 && enemy !== p.target && enemy.alive && !enemy.isBoss && !enemy.machine && !(enemy as { shield?: boolean }).shield) {
    const M = QUIVER_MODS.ram;
    qs.rams--;
    p.lastHit = enemy.uid;
    ramThrough(ctx, point, dir);
    if (!p.cosmetic) {
      const o = combat.strikeOptions('bullet', 'quiver_ram');
      o.force = M.force;
      o.severMult = M.sever;
      o.pierces = true;
      combat.strike(enemy, point, normal, dir, bone, region, p.damage * M.damage, o);
    }
    return true;
  }

  // Direct hit from any modded Quiver rocket warhead shatters an active frontal riot shield before the warhead fires.
  if (!p.cosmetic && enemy.alive && r.warhead !== WARHEAD.fuse && (enemy as { shield?: boolean }).shield) {
    const so = combat.strikeOptions('explosive', p.source);
    so.shieldMode = 'directBlast';
    so.quiet = true;
    so.force = 0;
    combat.strike(enemy, point, normal, dir, bone, region, 0.01, so);
  }

  if (r.helix === HELIX_END.braid) {
    detonateBraid(ctx, combat, p, dir, undefined);
    p.live = false;
    return true;
  }
  if (p.helix && r.helix > HELIX_END.braid && !fellShort(p)) {
    // Short of its point with somebody in the way: the ending is had here.
    if (r.helix === HELIX_END.ring || r.helix === HELIX_END.line) p.position.addScaledVector(dir, -0.8);
    finishSalvo(ctx, combat, p, dir, undefined);
    return true;
  }
  if (r.warhead > WARHEAD.flechette) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, point);
    if (!p.cosmetic) strikeHead(combat, p, enemy, point, normal, dir, bone, region);
    burstWarhead(ctx, combat, burstOf(p, dir, undefined));
    p.live = false;
    return true;
  }
  if (r.warhead === WARHEAD.cluster) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, point);
    detonateQuiverCluster(ctx, p, dir);
    p.live = false;
    return true;
  }
  if (r.warhead === WARHEAD.flechette) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, point);
    detonateFlechette(ctx, combat, p, dir);
    p.live = false;
    return true;
  }
  if (r.warhead === WARHEAD.tandem) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, point);
    detonateTandem(ctx, combat, p, dir, enemy, null);
    p.live = false;
    return true;
  }
  if (r.warhead === WARHEAD.fuse) {
    lodgeFuseOnEnemy(ctx, combat, p, enemy, point, normal, dir, bone, region, live);
    return true;
  }
  if (isNanoRound(r)) {
    detonateNanoPop(ctx, combat, p, dir, normal, enemy, null);
    p.live = false;
    return true;
  }
  return false;
}

/** The missile itself arriving in a man, before its warhead does what it does. */
function strikeHead(
  combat: Combat, p: Projectile, enemy: EnemyInstance, point: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3,
  bone: number | undefined, region: GoreRegion | undefined,
): void {
  const o = combat.strikeOptions('explosive', WARHEAD_SOURCE[p.quiver.round.warhead] ?? p.source);
  o.force = p.force;
  o.shieldMode = 'directBlast';
  o.killStop = p.killStop;
  combat.strike(enemy, point, normal, dir, bone, region, p.damage, o);
}

/** Handles world/vehicle hit for special Quiver warheads. Returns `true` if handled. */
export function onQuiverWorldHit(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  wall: RayHit,
  dir: THREE.Vector3,
  live: readonly Projectile[],
): boolean {
  const qs = p.quiver;
  if (!qs.active) return false;
  const r = qs.round;

  if (r.helix === HELIX_END.braid) {
    detonateBraid(ctx, combat, p, dir, wall.normal);
    p.live = false;
    return true;
  }
  if (p.helix && r.helix > HELIX_END.braid && !fellShort(p)) {
    if (r.helix === HELIX_END.ring || r.helix === HELIX_END.line) p.position.addScaledVector(wall.normal, 1.3);
    finishSalvo(ctx, combat, p, dir, wall.normal);
    return true;
  }
  if (r.warhead > WARHEAD.flechette) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, wall.point);
    if (!p.cosmetic && wall.collider) {
      const src = WARHEAD_SOURCE[r.warhead]!;
      ctx.enemies.vehicles?.direct(wall.collider, wall.point, p.damage, 'rocket', src);
      ctx.world.objects?.damageExplosive(wall.collider, p.damage, src, wall.point);
    }
    burstWarhead(ctx, combat, burstOf(p, dir, wall.normal));
    p.live = false;
    return true;
  }
  if (r.warhead === WARHEAD.cluster) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, wall.point);
    detonateQuiverCluster(ctx, p, dir);
    p.live = false;
    return true;
  }
  if (r.warhead === WARHEAD.flechette) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, wall.point);
    detonateFlechette(ctx, combat, p, dir);
    p.live = false;
    return true;
  }
  if (r.warhead === WARHEAD.tandem) {
    if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, wall.point);
    detonateTandem(ctx, combat, p, dir, null, wall);
    p.live = false;
    return true;
  }
  if (r.warhead === WARHEAD.fuse) {
    lodgeFuseOnWorld(ctx, combat, p, wall, dir, live);
    return true;
  }
  if (isNanoRound(r)) {
    detonateNanoPop(ctx, combat, p, dir, wall.normal, null, wall);
    p.live = false;
    return true;
  }
  return false;
}

function lodgeFuseOnEnemy(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  enemy: EnemyInstance,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  dir: THREE.Vector3,
  bone: number | undefined,
  region: GoreRegion | undefined,
  live: readonly Projectile[],
): void {
  const qs = p.quiver;
  const r = qs.round;
  const F = QUIVER_MODS.fuse;
  const scale = isNanoRound(r) ? F.nano : r.sam && !r.child ? 1.35 : r.micro ? F.micro : r.child ? F.child : 1;

  // Beyond global lodged cap: detonate immediately on contact.
  if (countPhase(live, QPHASE.lodged) >= F.lodged) {
    detonateDelayedFuse(ctx, combat, p, undefined);
    p.live = false;
    return;
  }

  // Punch the body: heavy non-gib hit with high severMult so chunks/limbs fly off and regular bodies ragdoll intact!
  if (!p.cosmetic) {
    const o = combat.strikeOptions('bullet', 'quiver_fuse_impact');
    o.gib = false;
    o.force = 48 * scale;
    o.severMult = F.severMult;
    o.headshotMult = 1.5;
    o.killStop = 0.025;
    o.shieldMode = 'directBlast';
    const punchDmg = Math.max(p.damage, 125 * scale);
    combat.strike(enemy, point, normal, dir, bone, region, punchDmg, o);
    // If a non-boss normal enemy survived the punch, knock them into a ragdoll so the burning motor still flings them!
    if (enemy.alive && !enemy.isBoss && enemy.char) {
      const imp = _v5.copy(dir).multiplyScalar(42 * scale);
      imp.y += 14 * scale;
      ctx.gore?.knockdown?.(enemy.char, {
        impulses: [{ bone: bone ?? 1, point: _v6.copy(point), impulse: imp }],
        impact: { dir: _v1.copy(dir), strength: 1 },
        topple: _v4.copy(dir).multiplyScalar(6 * scale),
        lie: F.thrust + 1.2,
        hurt: 1,
      });
    }
  }

  ctx.fx?.sparks?.(point, dir, 14, '#ff8830');
  ctx.audio?.play?.('body_thud', { position: point, volume: 0.9, pitch: 0.72 });
  ctx.audio?.play?.('quiver_fire', { position: point, volume: 0.65, pitch: 1.25 });

  // Lodge on the struck bone (or chest fallback).
  const burn = F.thrust + (F.chargedThrust - F.thrust) * r.charge;
  qs.phase = QPHASE.lodged;
  qs.timer = burn;
  qs.lodgeWobble = rand(0, Math.PI * 2);
  qs.lodgeSmoke = 0;
  qs.lodgeSparks = 0;
  qs.lodgeNormal.set(0, 0, 0);
  qs.lodgeColl = null;
  p.resting = true;
  p.life = burn + 0.5;
  p.trail = 'none';
  p.velocity.copy(dir).normalize().multiplyScalar(0.05);
  p.position.copy(point);
  // The line it flew, which its motor keeps driving the body down (`stepLodgedFuse`).
  qs.lastDir.copy(dir).normalize();

  const bIdx = bone !== undefined && enemy.char?.bones?.[bone] ? bone : 1;
  const boneObj = enemy.char?.bones?.[bIdx];
  qs.lodgeEnemy = enemy;
  qs.lodgeUid = enemy.uid;
  qs.lodgeChar = enemy.char ?? null;
  qs.lodgeEpoch = enemy.char?.epoch ?? 0;
  qs.lodgeBone = bIdx;
  if (boneObj) {
    boneObj.updateWorldMatrix(true, false);
    _inv.copy(boneObj.matrixWorld).invert();
    qs.lodgeLocal.copy(point).applyMatrix4(_inv);
    qs.lodgeAxis.copy(dir).normalize().transformDirection(_inv).normalize();
    // Co-op: tell teammates the exact bone & local offset so their copy rides the same ragdoll!
    if (p.tag !== 0 && !p.cosmetic) {
      ctx.coop?.world?.stuck?.(p.tag, qs.lodgeLocal, qs.lodgeAxis, enemy.uid, bIdx);
    }
  } else {
    qs.lodgeLocal.set(0, 0, 0);
    qs.lodgeAxis.copy(dir).normalize();
    if (p.tag !== 0 && !p.cosmetic) {
      ctx.coop?.world?.stuck?.(p.tag, p.position, qs.lodgeAxis, 0, -1);
    }
  }
}

function lodgeFuseOnWorld(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  wall: RayHit,
  dir: THREE.Vector3,
  live: readonly Projectile[],
): void {
  const qs = p.quiver;
  const r = qs.round;
  const F = QUIVER_MODS.fuse;
  const scale = isNanoRound(r) ? F.nano : r.sam && !r.child ? 1.35 : r.micro ? F.micro : r.child ? F.child : 1;

  if (countPhase(live, QPHASE.lodged) >= F.lodged) {
    detonateDelayedFuse(ctx, combat, p, wall.normal);
    p.live = false;
    return;
  }

  // Initial impact thump on vehicle/world.
  if (!p.cosmetic && wall.collider) {
    ctx.enemies.vehicles?.direct(wall.collider, wall.point, p.damage * 0.6 * scale, 'rocket', 'quiver_fuse_impact');
    ctx.world.objects?.damageExplosive(wall.collider, p.damage * 0.5, 'quiver_fuse_impact', wall.point);
  }
  ctx.fx?.sparks?.(wall.point, wall.normal, 18, '#ff9038');
  ctx.audio?.play?.('mgl_stick', { position: wall.point, volume: 0.85, pitch: 0.72 });
  ctx.audio?.play?.('quiver_fire', { position: wall.point, volume: 0.55, pitch: 1.2 });

  const burn = F.thrust + (F.chargedThrust - F.thrust) * r.charge;
  qs.phase = QPHASE.lodged;
  qs.timer = burn;
  qs.lodgeWobble = rand(0, Math.PI * 2);
  qs.lodgeSmoke = 0;
  qs.lodgeSparks = 0;
  qs.lodgeChar = null;
  qs.lodgeEnemy = null;
  qs.lodgeBone = -1;
  qs.lodgeNormal.copy(wall.normal);
  // The impact can shear off the very part the charge struck. In that case it burns at the impact point.
  qs.lodgeColl = wall.collider?.isValid?.() === false ? null : wall.collider;
  p.resting = true;
  p.life = burn + 0.5;
  p.trail = 'none';
  p.position.copy(wall.point);
  p.velocity.copy(dir).normalize().multiplyScalar(0.05);
  qs.lodgeAxis.copy(dir).normalize();

  // If lodged on a moving collider (e.g. vehicle part), store offset in collider local space!
  if (qs.lodgeColl) {
    const tr = qs.lodgeColl.translation();
    const rot = qs.lodgeColl.rotation();
    _q.set(rot.x, rot.y, rot.z, rot.w);
    _qInv.copy(_q).conjugate();
    qs.lodgeCollLocal.set(wall.point.x - tr.x, wall.point.y - tr.y, wall.point.z - tr.z).applyQuaternion(_qInv);
    qs.lodgeCollAxis.copy(dir).normalize().applyQuaternion(_qInv);
  }
  if (p.tag !== 0 && !p.cosmetic) {
    ctx.coop?.world?.stuck?.(p.tag, p.position, qs.lodgeAxis, 0, -1);
  }
}

/** SAM + Delayed Fuse: lodges on an aircraft in flight, burns with roaring flame/sparks, then blows it out of the sky! */
function lodgeFuseOnAirTarget(
  ctx: Ctx,
  combat: Combat,
  p: Projectile,
  target: MissileTarget,
  dir: THREE.Vector3,
  live: readonly Projectile[],
): boolean {
  const qs = p.quiver;
  const r = qs.round;
  const F = QUIVER_MODS.fuse;
  if (countPhase(live, QPHASE.lodged) >= F.lodged) {
    qs.lodgeAir = true;
    detonateDelayedFuse(ctx, combat, p, undefined);
    return false;
  }

  ctx.fx?.sparks?.(p.position, dir, 26, '#ffaa40');
  ctx.audio?.play?.('mgl_stick', { position: p.position, volume: 0.9, pitch: 0.68 });
  ctx.audio?.play?.('quiver_fire', { position: p.position, volume: 0.65, pitch: 1.15 });

  const burn = F.thrust + (F.chargedThrust - F.thrust) * r.charge;
  qs.phase = QPHASE.lodged;
  qs.timer = burn;
  qs.lodgeWobble = rand(0, Math.PI * 2);
  qs.lodgeSmoke = 0;
  qs.lodgeSparks = 0;
  qs.lodgeChar = null;
  qs.lodgeEnemy = null;
  qs.lodgeBone = -1;
  qs.lodgeColl = null;
  qs.lodgeTarget = target;
  qs.lodgeAir = true;
  qs.lodgeNormal.set(0, 0, 0);
  // Clamp lodge offset close to the fuselage so the burning SAM visibly rides the aircraft!
  qs.lodgeLocal.subVectors(p.position, target.center);
  const d = qs.lodgeLocal.length();
  if (d > F.airLodgeDist) qs.lodgeLocal.multiplyScalar(F.airLodgeDist / d);
  p.position.copy(target.center).add(qs.lodgeLocal);
  qs.lodgeAxis.copy(dir).normalize();
  p.resting = true;
  p.life = burn + 0.5;
  p.trail = 'none';
  p.velocity.copy(qs.lodgeAxis).multiplyScalar(0.05);
  if (p.tag !== 0 && !p.cosmetic) {
    ctx.coop?.world?.stuck?.(p.tag, p.position, qs.lodgeAxis, 0, -1);
  }
  return true;
}

/**
 * Bodies the Delayed fuse may be told about after their owner died (a co-op watcher hears of the kill before the stick): the
 * last few deaths by uid, with the body as it was then (`noteFuseDeath`, from `enemy:killed`). Checked against the body's
 * epoch, so a pooled body given to someone else is never taken for it.
 */
const DEATHS = 16;
const _deathUid = new Float64Array(DEATHS);
const _deathChar: (CharacterInstance | null)[] = Array.from({ length: DEATHS }, () => null);
const _deathEpoch = new Float64Array(DEATHS);
let _deathNext = 0;

export function noteFuseDeath(enemy: EnemyInstance): void {
  if (!enemy.char) return;
  _deathUid[_deathNext] = enemy.uid;
  _deathChar[_deathNext] = enemy.char;
  _deathEpoch[_deathNext] = enemy.char.epoch ?? 0;
  _deathNext = (_deathNext + 1) % DEATHS;
}

/** Forgets the bodies above (a new run, tests). */
export function resetFuseDeaths(): void {
  _deathUid.fill(0);
  _deathChar.fill(null);
  _deathNext = 0;
}

function bodyOf(ctx: Ctx, uid: number): { enemy: EnemyInstance | null; char: CharacterInstance | null } {
  const alive = ctx.enemies.alive;
  for (let i = 0; i < alive.length; i++) {
    const e = alive[i]!;
    if (e.uid === uid) {
      _body.enemy = e;
      _body.char = e.char ?? null;
      return _body;
    }
  }
  _body.enemy = null;
  _body.char = null;
  for (let i = 0; i < DEATHS; i++) {
    const c = _deathChar[i];
    if (!c || _deathUid[i] !== uid) continue;
    if (c.live === false || (c.epoch ?? 0) !== _deathEpoch[i]) continue;
    _body.char = c;
    break;
  }
  return _body;
}
const _body: { enemy: EnemyInstance | null; char: CharacterInstance | null } = { enemy: null, char: null };

/**
 * Co-op receiver: lodges a cosmetic Delayed Fuse copy on the exact enemy bone (`uid` above 0: `at` and `axis` in that bone's
 * own space) or at a world point. The body may already be dead here: the recent deaths are looked in too. A body this screen
 * does not have leaves the copy where its own flight left it (never at a bone-space point read as a world one).
 */
export function lodgeCosmeticFuse(
  ctx: Ctx,
  p: Projectile,
  at: THREE.Vector3,
  axis: THREE.Vector3,
  uid: number,
  bone: number,
): boolean {
  const qs = p.quiver;
  if (!qs.active || qs.round.warhead !== WARHEAD.fuse) return false;
  const F = QUIVER_MODS.fuse;
  const burn = F.thrust + (F.chargedThrust - F.thrust) * qs.round.charge;
  const already = qs.phase === QPHASE.lodged;
  qs.phase = QPHASE.lodged;
  if (!already) {
    qs.timer = burn;
    qs.lodgeWobble = 0;
    qs.lodgeSmoke = 0;
    qs.lodgeSparks = 0;
  }
  p.resting = true;
  p.life = Math.max(qs.timer, 0) + 0.5;
  p.trail = 'none';
  if (uid > 0 && bone >= 0) {
    const found = bodyOf(ctx, uid);
    const char = found.char;
    if (char && char.bones?.[bone]) {
      qs.lodgeEnemy = found.enemy;
      qs.lodgeUid = uid;
      qs.lodgeChar = char;
      qs.lodgeEpoch = char.epoch ?? 0;
      qs.lodgeBone = bone;
      qs.lodgeLocal.copy(at);
      qs.lodgeAxis.copy(axis).normalize();
      return true;
    }
    // Not on this screen: stay where this copy's own flight (or its own lodge) left it.
    if (!already) {
      qs.lodgeChar = null;
      qs.lodgeEnemy = null;
      qs.lodgeBone = -1;
      qs.lodgeAxis.copy(axis).normalize();
      p.velocity.copy(qs.lodgeAxis).multiplyScalar(0.05);
    }
    return true;
  }
  qs.lodgeChar = null;
  qs.lodgeEnemy = null;
  qs.lodgeBone = -1;
  qs.lodgeAxis.copy(axis).normalize();
  p.velocity.copy(qs.lodgeAxis).multiplyScalar(0.05);
  // A SAM's fuse took hold of an aircraft on the shooter's screen: this copy takes hold of the same one here and rides it
  // (`stepLodgedFuse` follows `lodgeTarget`), instead of hanging at the world point while the jet flies on.
  const air = qs.round.sam ? cosmeticAirTarget(ctx, p, at) : null;
  if (air) {
    qs.lodgeTarget = air;
    qs.lodgeAir = true;
    qs.lodgeLocal.subVectors(at, air.center);
    const d = qs.lodgeLocal.length();
    if (d > F.airLodgeDist) qs.lodgeLocal.multiplyScalar(F.airLodgeDist / d);
    p.position.copy(air.center).add(qs.lodgeLocal);
    return true;
  }
  qs.lodgeTarget = null;
  p.position.copy(at);
  return true;
}

/**
 * How far from a SAM fuse's lodge point (sent by the shooter) a watcher looks for the aircraft it lodged in. The shooter's
 * point is at most `airLodgeDist` from the hull's centre there; the rest is the hull moving while the message travels.
 */
export const COSMETIC_AIR_CATCH = 14;

/** The live aircraft nearest `at` within `COSMETIC_AIR_CATCH` on this screen (the round's own target first), or null. */
function cosmeticAirTarget(ctx: Ctx, p: Projectile, at: THREE.Vector3): MissileTarget | null {
  _airBest = null;
  _airBestD = COSMETIC_AIR_CATCH;
  considerAir(ctx, p.target, at);
  const v = ctx.enemies.vehicles;
  if (v && typeof v.paintable === 'function') {
    const m = v.paintable(_hulls);
    for (let i = 0; i < m; i++) considerAir(ctx, _hulls[i], at);
    _hulls.length = 0;
  }
  const best = _airBest;
  _airBest = null;
  return best;
}
let _airBest: MissileTarget | null = null;
let _airBestD = 0;
function considerAir(ctx: Ctx, t: MissileTarget | null | undefined, at: THREE.Vector3): void {
  if (!t || !t.alive) return;
  const d = t.center.distanceTo(at);
  if (d > _airBestD || !samAirTarget(ctx, t)) return;
  _airBest = t;
  _airBestD = d;
}

/** Per-frame update for a lodged Delayed Fuse missile: tracks bone/vehicle, thrusts & whips ragdoll, emits flame/smoke, then booms! */
export function stepLodgedFuse(ctx: Ctx, combat: Combat, p: Projectile, dt: number): void {
  const qs = p.quiver;
  const r = qs.round;
  const F = QUIVER_MODS.fuse;
  const scale = isNanoRound(r) ? F.nano : r.sam && !r.child ? 1.35 : r.micro ? F.micro : r.child ? F.child : 1;

  qs.timer -= dt;
  qs.lodgeWobble += dt;

  // A body given back to its pool (gibbed, cleared away) and handed to someone else has another epoch, and an enemy object
  // given to another spawn another uid: the fuse lets go of both (`weapons/hold.ts` has the same rule for planted charges).
  if (qs.lodgeChar && (qs.lodgeChar.live === false || (qs.lodgeChar.epoch ?? 0) !== qs.lodgeEpoch)) {
    qs.lodgeChar = null;
    qs.lodgeBone = -1;
  }
  if (qs.lodgeEnemy && qs.lodgeEnemy.uid !== qs.lodgeUid) qs.lodgeEnemy = null;

  // 1. Follow lodged bone, live enemy, or moving collider.
  const thrustDir = _v1.copy(qs.lodgeAxis);
  let trackedBone = false;
  if (qs.lodgeChar && qs.lodgeBone >= 0) {
    const boneObj = qs.lodgeChar.bones[qs.lodgeBone];
    if (boneObj && boneObj.parent) {
      boneObj.updateWorldMatrix(true, false);
      p.position.copy(qs.lodgeLocal).applyMatrix4(boneObj.matrixWorld);
      thrustDir.copy(qs.lodgeAxis).transformDirection(boneObj.matrixWorld).normalize();
      trackedBone = true;
    }
  }
  if (!trackedBone && qs.lodgeTarget) {
    if (!qs.lodgeTarget.alive) {
      qs.timer = 0;
    } else {
      p.position.copy(qs.lodgeTarget.center).add(qs.lodgeLocal);
    }
  } else if (!trackedBone && qs.lodgeEnemy && qs.lodgeEnemy.alive) {
    p.position.copy(qs.lodgeEnemy.center);
  } else if (!trackedBone && qs.lodgeColl && qs.lodgeColl.isValid?.()) {
    const tr = qs.lodgeColl.translation();
    const rot = qs.lodgeColl.rotation();
    _q.set(rot.x, rot.y, rot.z, rot.w);
    p.position.copy(qs.lodgeCollLocal).applyQuaternion(_q).add(_v2.set(tr.x, tr.y, tr.z));
    thrustDir.copy(qs.lodgeCollAxis).applyQuaternion(_q).normalize();
  }

  // Keep velocity pointing along the lodged nose so ProjectileVisuals draws the missile & roaring tail flame cleanly!
  p.velocity.copy(thrustDir).multiplyScalar(0.12);

  // 2. Apply wild rocket-motor thrust at the lodge point. A ragdoll is every screen's own, so a watcher's copy throws its
  // copy of the body the same way (cosmetic: nothing is hurt). A living body is the host's to move: only the shooter's own.
  if (dt > 0) {
    basisFrom(thrustDir, _right, _up);
    const w1 = Math.sin(qs.lodgeWobble * 14.5) * F.wobble;
    const w2 = Math.cos(qs.lodgeWobble * 19.3) * F.wobble;
    // The motor drives on down the line the round flew (`lastDir`), with the nose's own turn in the body (`thrustDir`) for
    // the whip, and world-up lift: the body is thrown off the floor and away from the shooter, never dragged along the floor
    // or turned back onto him by a tumble.
    const pushDir = _v2.copy(qs.lastDir).multiplyScalar(F.drive).addScaledVector(thrustDir, 1 - F.drive)
      .addScaledVector(_right, w1).addScaledVector(_up, w2).addScaledVector(UP, F.lift).normalize();
    let pushedRag = false;
    if (qs.lodgeChar && qs.lodgeBone >= 0 && ctx.gore?.thrustBone) {
      const imp = _v3.copy(pushDir).multiplyScalar(F.force * dt * scale);
      pushedRag = ctx.gore.thrustBone(qs.lodgeChar, qs.lodgeBone, p.position, imp, F.maxSpeed);
    }
    // Living survivor or boss: the motor's push is knockback, through the enemy's own movement (`Enemy.push`, which the
    // steering integrates on the nav mesh), so it never carries him through a wall.
    const e = qs.lodgeEnemy as (EnemyInstance & { push?: THREE.Vector3 }) | null;
    if (!pushedRag && !p.cosmetic && e && e.alive && e.push) {
      const k = F.shove * dt * scale * (e.isBoss ? 0.1 : 1) * 4;
      e.push.x += pushDir.x * k;
      e.push.z += pushDir.z * k;
      const most = F.shove * (e.isBoss ? 0.15 : 1);
      const h = Math.hypot(e.push.x, e.push.z);
      if (h > most) {
        e.push.x *= most / h;
        e.push.z *= most / h;
      }
    }
  }

  // 3. Burning motor exhaust visuals: bright sparks, thick smoke, flickering tail light.
  const backDir = _v3.copy(thrustDir).negate();
  const tailAt = _v4.copy(p.position).addScaledVector(backDir, 0.36 * p.size);
  qs.lodgeSmoke += dt;
  qs.lodgeSparks += dt;
  if (qs.lodgeSmoke >= 0.025) {
    qs.lodgeSmoke = 0;
    ctx.fx?.smoke?.(tailAt, 0xffaa44, 0.35 * p.size, 0.25);
    ctx.fx?.smoke?.(tailAt, 0xd8d8d4, 0.52 * p.size, 0.9);
  }
  if (qs.lodgeSparks >= 0.04) {
    qs.lodgeSparks = 0;
    ctx.fx?.sparks?.(tailAt, backDir, 6, '#ffaa38');
    ctx.render?.lights?.flash?.(tailAt, 0xff8828, 7, 6, 0.06);
  }

  // 4. Detonate with a powerful boom when burn finishes!
  if (qs.timer <= 0) {
    detonateDelayedFuse(ctx, combat, p, qs.lodgeNormal.lengthSq() > 0 ? qs.lodgeNormal : undefined);
    p.live = false;
  }
}

function detonateDelayedFuse(ctx: Ctx, combat: Combat, p: Projectile, normal: THREE.Vector3 | undefined): void {
  const qs = p.quiver;
  const r = qs.round;
  const F = QUIVER_MODS.fuse;
  const nano = isNanoRound(r);
  const cBoost = 1 + (F.chargedScale - 1) * r.charge;
  const scale = (nano ? F.nano : r.sam && !r.child ? 1.35 : r.micro ? F.micro : r.child ? F.child : 1) * cBoost;
  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);

  const airBlast = qs.lodgeAir && r.sam;
  const heavy = r.sam && !r.child;
  const radius = airBlast ? Math.max(QUIVER_MODS.sam.radius, QUIVER_MODS.sam.fuse + 2.5) * (1 + r.charge * 0.3)
    : heavy ? F.samRadius * cBoost : F.radius * scale;
  const damage = airBlast
    ? (r.child ? QUIVER_MODS.mirv.samAir : F.samAir) * (1 + r.charge * 0.4)
    : (r.sam && !r.child ? F.samGround : F.damage) * (r.sam && !r.child ? cBoost : scale);

  ctx.fx?.ring?.(p.position, UP, nano ? '#ffe680' : '#ff7828', radius * 1.9);
  ctx.fx?.sparks?.(p.position, UP, nano ? 12 : 32, '#ffcc66');
  if (nano) ctx.audio?.play?.('hellfirebullet_explode', { position: p.position, volume: 0.42, pitch: 2.05 });
  if (heavy && !airBlast) jumboBlast(ctx, p.position, QUIVER_MODS.sam.dome);
  if (p.cosmetic) return;

  // Lifted off the face it stands in, or every line from it to a man starts inside the floor and the blast hurts nobody.
  if (normal) p.position.addScaledVector(normal, 0.2);

  // If lodged on a vehicle collider, apply direct hull damage before the splash so moving/rotating armour takes full force.
  if (qs.lodgeColl && qs.lodgeColl.isValid?.()) {
    ctx.enemies.vehicles?.direct(qs.lodgeColl, p.position, damage, 'rocket', 'quiver_fuse');
  }

  _blastSpec.radius = radius;
  _blastSpec.damage = damage;
  _blastSpec.kind = nano ? 'hellfireBullet' : 'rocket';
  _blastSpec.source = airBlast ? 'quiver_sam' : 'quiver_fuse';
  _blastSpec.team = p.team;
  _blastSpec.scale = nano ? 0.3 : heavy ? QUIVER_MODS.sam.scale * cBoost : 1.15 * scale;
  _blastSpec.shake = nano ? 0.008 : heavy ? QUIVER_MODS.sam.shake : Math.min(0.06, 0.045 * scale);
  _blastSpec.cosmetic = false;
  _blastSpec.ignoresCover = false;
  _blastSpec.normal = normal;
  combat.explode(p.position, _blastSpec);
}

/**
 * Co-op `land()` handler for cosmetic Quiver copies: runs the warhead's visual burst where the shooter's real missile ended!
 * Returns `true` if the copy should STAY ALIVE (e.g. Delayed Fuse still lodged) or was specially handled.
 */
export function landCosmeticQuiver(ctx: Ctx, combat: Combat, p: Projectile, at: THREE.Vector3): boolean {
  const qs = p.quiver;
  if (!qs.active) return false;
  const r = qs.round;
  p.position.copy(at);
  const dir = _v1.copy(p.velocity);
  if (dir.lengthSq() > 1e-6) dir.normalize();
  else dir.copy(qs.lastDir);

  if (r.helix === HELIX_END.braid) {
    detonateBraid(ctx, combat, p, dir, undefined);
    return true;
  }
  if (r.helix === HELIX_END.airburst && p.helix) {
    detonateAirburst(ctx, combat, p, dir);
    return true;
  }
  if (r.helix === HELIX_END.ring || r.helix === HELIX_END.line) {
    // Theirs is at its place already: so is this one.
    if (r.sam) finishSalvo(ctx, combat, p, dir, undefined);
    else {
      if (p.helix || qs.phase === QPHASE.normal || qs.phase === QPHASE.hover) {
        if (r.helix === HELIX_END.ring) {
          qs.turn = (r.slot / Math.max(1, r.salvo)) * Math.PI * 2 + 0.35;
          qs.span = QUIVER_MODS.ring.radius;
        } else p.line.copy(dir).setY(0).normalize();
        qs.phase = r.helix === HELIX_END.ring ? QPHASE.open : QPHASE.walk;
      }
      if (qs.phase === QPHASE.open) qs.anchor.set(at.x - Math.cos(qs.turn) * qs.span, at.y, at.z - Math.sin(qs.turn) * qs.span);
      placeOff(ctx, combat, p);
    }
    return true;
  }
  if (r.warhead > WARHEAD.flechette) {
    burstWarhead(ctx, combat, burstOf(p, dir, undefined));
    return true;
  }
  if (r.warhead === WARHEAD.plain && r.sam && !r.child) {
    jumboBlast(ctx, at, QUIVER_MODS.sam.dome);
    return true;
  }
  if (r.warhead === WARHEAD.cluster) {
    detonateQuiverCluster(ctx, p, dir);
    return true;
  }
  if (r.warhead === WARHEAD.flechette) {
    detonateFlechette(ctx, combat, p, dir);
    return true;
  }
  if (r.warhead === WARHEAD.tandem) {
    detonateTandem(ctx, combat, p, dir, null, null);
    return true;
  }
  if (r.warhead === WARHEAD.fuse) {
    ctx.fx?.ring?.(at, UP, '#ff7828', QUIVER_MODS.fuse.radius * 1.6);
    ctx.fx?.sparks?.(at, UP, 24, '#ffcc66');
    if (r.sam && !r.child && !qs.lodgeAir) jumboBlast(ctx, at, QUIVER_MODS.sam.dome);
    return true;
  }
  if (isNanoRound(r)) {
    detonateNanoPop(ctx, combat, p, dir, undefined, null, null);
    return true;
  }
  return false;
}

/**
 * Encodes/decodes `QuiverRound` as a compact 10-number tuple for co-op wire (`ProjEvent.qv`).
 * Tuple: [warhead, motor, mirv, charge*100, flags(sam=1,micro=2,child=4,wire=8,plunge=16), helix, salvo, salvoId, slot, hops]. `share` stays home: a
 * watcher's copy hurts nothing. A 7-number tuple (no salvo number) and an 8-number one (no place, no hops) are still read.
 */
export function encodeQuiverWire(r: QuiverRound): number[] {
  const flags = (r.sam ? 1 : 0) | (r.micro ? 2 : 0) | (r.child ? 4 : 0) | (r.wire ? 8 : 0) | (r.plunge ? 16 : 0);
  return [r.warhead, r.motor, r.mirv, Math.round(r.charge * 100), flags, r.helix, r.salvo, r.salvoId, r.slot, r.hops];
}

export function decodeQuiverWire(arr: unknown, out: QuiverRound): boolean {
  if (!Array.isArray(arr) || (arr.length !== 7 && arr.length !== 8 && arr.length !== 10)) return false;
  for (let i = 0; i < arr.length; i++) {
    const n = arr[i];
    if (typeof n !== 'number' || !Number.isFinite(n)) return false;
  }
  const w = Math.floor(arr[0] as number);
  const m = Math.floor(arr[1] as number);
  const mirv = Math.floor(arr[2] as number);
  const ch = clamp((arr[3] as number) / 100, 0, 1);
  const flags = Math.floor(arr[4] as number);
  const hx = Math.floor(arr[5] as number);
  const salvo = Math.floor(arr[6] as number);
  const salvoId = arr.length >= 8 ? Math.floor(arr[7] as number) : 0;
  const slot = arr.length === 10 ? Math.floor(arr[8] as number) : 0;
  const hops = arr.length === 10 ? Math.floor(arr[9] as number) : 0;
  if (w < 0 || w > 10 || m < 0 || m > 5 || mirv < 0 || mirv > 8 || hx < 0 || hx > 4 || salvo < 0 || salvo > 32) return false;
  if (salvoId < 0 || salvoId > 0xfffff || slot < 0 || slot > 32 || hops < 0 || hops > 4) return false;
  out.warhead = w as QuiverRound['warhead'];
  out.motor = m as QuiverRound['motor'];
  out.mirv = mirv;
  out.charge = ch;
  out.sam = (flags & 1) !== 0;
  out.micro = (flags & 2) !== 0;
  out.child = (flags & 4) !== 0;
  out.helix = hx as QuiverRound['helix'];
  out.salvo = salvo;
  out.salvoId = salvoId;
  out.share = 1;
  out.slot = slot;
  out.hops = hops;
  out.wire = (flags & 8) !== 0;
  out.plunge = (flags & 16) !== 0;
  return quiverSpecial(out);
}

/** Helper to compute airburst ceiling-clamped target point over `groundPoint` (used by `Weapons.ts` for `quiverAirburst`). */
export function airburstPointOver(ctx: Ctx, groundPoint: THREE.Vector3, out: THREE.Vector3, height: number = QUIVER_MODS.airburst.height): THREE.Vector3 {
  const A = QUIVER_MODS.airburst;
  const ceil = ceilingAt(ctx, groundPoint.x, groundPoint.y, groundPoint.z, height + 2);
  const h = Number.isFinite(ceil) ? Math.max(1.2, Math.min(height, ceil - groundPoint.y - A.clearance)) : height;
  return out.set(groundPoint.x, groundPoint.y + h, groundPoint.z);
}

/** Suppress unused type warning when ExplosionKind is imported for strict checks. */
export type _QuiverBlastKind = ExplosionKind;
