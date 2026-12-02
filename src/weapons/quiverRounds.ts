/**
 * Special Quiver missile flight, guidance, fuzing, warheads, MIRV bus splitting, delayed-fuse lodging & ragdoll thrust,
 * and helix endings (Braid charge, Air burst).
 *
 * `Projectiles.ts` delegates Quiver-tagged rockets (`p.quiver.active`) here so all 16 mods stay modular, pooled,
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
import { retarget, turnToward, weave } from './swarm';
import {
  HELIX_END, MOTOR, QUIVER_MODS, WARHEAD, airborne, charged, clearQuiverRound, quiverSpecial, samFirst,
  type QuiverRound,
} from './quiverMods';

declare module '../core/contracts' {
  interface GoreSystem {
    /** Continuous rocket-motor thrust on a ragdoll bone at `point` (Delayed Fuse). Returns true if the body is owned/active. */
    thrustBone?(char: CharacterInstance, bone: number, point: THREE.Vector3, impulse: THREE.Vector3): boolean;
  }
}

export const QPHASE = {
  normal: 0,
  climb: 1,
  circle: 2,
  dive: 3,
  lodged: 4,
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
  lodgeEnemy: EnemyInstance | null;
  lodgeBone: number;
  lodgeLocal: THREE.Vector3;
  lodgeAxis: THREE.Vector3;
  lodgeNormal: THREE.Vector3;
  lodgeColl: RAPIER.Collider | null;
  lodgeCollLocal: THREE.Vector3;
  lodgeCollAxis: THREE.Vector3;
  lodgeSmoke: number;
  lodgeSparks: number;
  lodgeWobble: number;
  /** Cached missile travel unit direction for Tandem/Flechette/Braid/Airburst. */
  lastDir: THREE.Vector3;
}

export function createQuiverState(): QuiverState {
  return {
    active: false,
    round: { warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0 },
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
    lodgeEnemy: null,
    lodgeBone: -1,
    lodgeLocal: new THREE.Vector3(),
    lodgeAxis: new THREE.Vector3(0, 0, -1),
    lodgeNormal: new THREE.Vector3(),
    lodgeColl: null,
    lodgeCollLocal: new THREE.Vector3(),
    lodgeCollAxis: new THREE.Vector3(0, 0, -1),
    lodgeSmoke: 0,
    lodgeSparks: 0,
    lodgeWobble: 0,
    lastDir: new THREE.Vector3(0, 0, -1),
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
  s.lodgeEnemy = null;
  s.lodgeBone = -1;
  s.lodgeNormal.set(0, 0, 0);
  s.lodgeColl = null;
  s.lodgeSmoke = 0;
  s.lodgeSparks = 0;
  s.lodgeWobble = 0;
  s.lastDir.set(0, 0, -1);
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
const _inv = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _near: EnemyInstance[] = [];
const _hulls: MissileTarget[] = [];
const _cands: MissileTarget[] = [];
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
const _childRound: QuiverRound = { warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: true, helix: 0, salvo: 0 };
const _childExplosion: Omit<ExplosionSpec, 'team' | 'source'> = { radius: 3, damage: 55, kind: 'rocket' };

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

  // Loiter motor: dumb-fired missiles climb and circle hunting for targets (within global cap).
  if (src.motor === MOTOR.loiter && !p.target && !p.helix && !src.child) {
    if (countPhase(live, QPHASE.climb, MOTOR.loiter) < QUIVER_MODS.loiter.flying) {
      const m = QUIVER_MODS.loiter;
      qs.phase = QPHASE.climb;
      qs.timer = m.climb;
      qs.orbitSign = (p.serial & 1) === 0 ? 1 : -1;
      // Anchor slightly ahead of the shooter so the orbit sits cleanly downrange.
      qs.anchor.copy(p.position).addScaledVector(qs.lastDir, 12);
      const ceil = ceilingAt(ctx, qs.anchor.x, p.position.y, qs.anchor.z, m.height + 6);
      qs.climbY = Math.min(p.position.y + m.height, ceil - 2);
      // Extend lifetime to cover climb + full loiter + terminal dive.
      p.life = Math.max(p.life, m.climb + m.seconds + 4.5);
    }
  } else if (src.motor === MOTOR.top && !p.helix && !src.child) {
    // Top attack: check ceiling clearance above shooter & target; indoors (< least) falls back to direct.
    const m = QUIVER_MODS.top;
    const tx = p.target ? p.target.center.x : p.position.x + qs.lastDir.x * 28;
    const ty = p.target ? p.target.center.y : p.position.y;
    const tz = p.target ? p.target.center.z : p.position.z + qs.lastDir.z * 28;
    const ceilHere = ceilingAt(ctx, p.position.x, p.position.y, p.position.z, m.height + 8);
    const ceilThere = ceilingAt(ctx, tx, ty, tz, m.height + 8);
    const maxY = Math.min(ceilHere, ceilThere) - m.clearance;
    const baseY = Math.max(p.position.y, ty);
    if (maxY - baseY >= m.least) {
      qs.phase = QPHASE.climb;
      qs.anchor.set(tx, ty, tz);
      qs.climbY = Math.min(ty + m.height, maxY);
      p.life = Math.max(p.life, 8.5);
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
): { dist: number; s: number } {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const ab2 = abx * abx + aby * aby + abz * abz;
  let s = 0;
  if (ab2 > 1e-8) {
    s = clamp(((pt.x - a.x) * abx + (pt.y - a.y) * aby + (pt.z - a.z) * abz) / ab2, 0, 1);
  }
  outPoint.set(a.x + abx * s, a.y + aby * s, a.z + abz * s);
  return { dist: outPoint.distanceTo(pt), s };
}

// ---------------------------------------------------------------------------------------------
// Per-frame guidance overrides (SAM, Loiter, Top Attack)
// ---------------------------------------------------------------------------------------------

/**
 * Guides a special Quiver missile for one step. Returns true if it handled guidance (replacing plain `Projectiles.guide`).
 */
export function guideQuiverMissile(ctx: Ctx, p: Projectile, dt: number): boolean {
  const qs = p.quiver;
  if (!qs.active) return false;
  const r = qs.round;

  // Accelerate motor first.
  if (p.accel > 0) {
    const speed = p.velocity.length();
    if (speed < p.topSpeed && speed > 1e-3) {
      p.velocity.multiplyScalar(Math.min(p.topSpeed, speed + p.accel * dt) / speed);
    }
  }

  // 1. SAM proportional navigation + intercept lead.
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

  // 2. Loiter motor (climb -> circle & hunt -> dive).
  if (r.motor === MOTOR.loiter && !p.helix) {
    // If fired with a target that later died and nobody is ahead, transition into loiter climb/circle!
    if (qs.phase === QPHASE.normal && p.target && !p.target.alive) {
      p.target = null;
      const m = QUIVER_MODS.loiter;
      qs.phase = QPHASE.circle;
      qs.timer = m.seconds;
      qs.anchor.copy(p.position);
      const ceil = ceilingAt(ctx, qs.anchor.x, p.position.y, qs.anchor.z, m.height + 6);
      qs.climbY = Math.min(Math.max(p.position.y, p.position.y + 8), ceil - 2);
      p.life = Math.max(p.life, m.seconds + 3.5);
    }
    if (qs.phase === QPHASE.climb) {
      const m = QUIVER_MODS.loiter;
      qs.timer -= dt;
      _v1.set(qs.anchor.x - p.position.x, qs.climbY - p.position.y, qs.anchor.z - p.position.z);
      if (_v1.lengthSq() > 1e-4) _v1.normalize();
      else _v1.copy(UP);
      turnToward(p.velocity, _v1, m.turn * 1.4 * dt);
      // Throttle smoothly down to loiter cruise speed near apex.
      const spd = p.velocity.length();
      if (spd > m.speed) p.velocity.multiplyScalar(Math.max(m.speed, spd - 28 * dt) / spd);
      if (qs.timer <= 0 || p.position.y >= qs.climbY - 1.5) {
        qs.phase = QPHASE.circle;
        qs.timer = m.seconds;
      }
      return true;
    }
    if (qs.phase === QPHASE.circle) {
      const m = QUIVER_MODS.loiter;
      qs.timer -= dt;
      // Hunt for any live enemy or vehicle inside `look` m with clear LOS.
      const found = findLoiterTarget(ctx, p.position, m.look);
      if (found) {
        p.target = found;
        qs.phase = QPHASE.dive;
        p.accel = Math.max(p.accel, TUNING.quiver.accel * 1.3);
        p.topSpeed = Math.max(p.topSpeed, TUNING.quiver.topSpeed * 1.15);
        return true;
      }
      if (qs.timer <= 0) {
        // Out of loiter time: dive down on the anchor point!
        qs.phase = QPHASE.dive;
        p.line.set(qs.anchor.x - p.position.x, -Math.max(12, p.position.y - qs.anchor.y + 10), qs.anchor.z - p.position.z).normalize();
        return true;
      }
      // Circular holding orbit around `anchor` at altitude `climbY` and radius `m.radius`.
      const dx = p.position.x - qs.anchor.x;
      const dz = p.position.z - qs.anchor.z;
      const rad = Math.hypot(dx, dz);
      const rx = rad > 1e-3 ? dx / rad : 1;
      const rz = rad > 1e-3 ? dz / rad : 0;
      // Tangent direction around anchor (+ radial correction to keep orbit radius tight).
      const tx = -rz * qs.orbitSign;
      const tz = rx * qs.orbitSign;
      const radErr = clamp((m.radius - rad) / m.radius, -0.7, 0.7);
      const altErr = clamp((qs.climbY - p.position.y) * 0.25, -0.5, 0.5);
      _v1.set(tx + rx * radErr, altErr, tz + rz * radErr).normalize();
      turnToward(p.velocity, _v1, m.turn * dt);
      const spd = p.velocity.length();
      if (spd > 1e-3) {
        const nextSpd = spd + clamp(m.speed - spd, -25 * dt, 25 * dt);
        p.velocity.multiplyScalar(nextSpd / spd);
      }
      return true;
    }
    if (qs.phase === QPHASE.dive) {
      const t = p.target;
      if (t && t.alive) {
        _v1.copy(t.center);
        _v1.y += t.aimLift ?? 0;
        _v1.sub(p.position);
        if (_v1.lengthSq() > 1e-6) {
          _v1.normalize();
          turnToward(p.velocity, _v1, Math.max(p.turnRate, 5.5) * dt);
        }
      } else {
        turnToward(p.velocity, p.line, Math.max(p.turnRate, 4.5) * dt);
      }
      return true;
    }
  }

  // 3. Top attack motor (climb over cover -> tip straight down onto target).
  if (r.motor === MOTOR.top && !p.helix && qs.phase !== QPHASE.normal) {
    const m = QUIVER_MODS.top;
    if (p.age < p.steerDelay * 0.5) return true;
    if (p.target && p.target.alive) {
      qs.anchor.copy(p.target.center);
      qs.anchor.y += p.target.aimLift ?? 0;
    }
    const dx = qs.anchor.x - p.position.x;
    const dz = qs.anchor.z - p.position.z;
    const horiz = Math.hypot(dx, dz);
    if (qs.phase === QPHASE.climb) {
      if (horiz <= m.tip || (p.position.y >= qs.climbY - 1.5 && horiz <= m.tip * 1.8)) {
        qs.phase = QPHASE.dive;
      } else {
        // Steer steeply up and forward toward the point `climbY` directly over the target.
        const dy = qs.climbY - p.position.y;
        const ahead = Math.min(horiz, 10);
        const hScale = horiz > 1e-3 ? ahead / horiz : 0;
        _v1.set(dx * hScale, dy, dz * hScale).normalize();
        turnToward(p.velocity, _v1, m.turn * dt);
        return true;
      }
    }
    if (qs.phase === QPHASE.dive) {
      _v1.subVectors(qs.anchor, p.position);
      if (_v1.lengthSq() > 1e-6) {
        _v1.normalize();
        turnToward(p.velocity, _v1, Math.max(m.turn * 1.4, p.turnRate) * dt);
      }
      return true;
    }
  }

  return false;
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
): boolean {
  const qs = p.quiver;
  if (!qs.active) return false;
  const r = qs.round;
  qs.lastDir.copy(dir);

  // 1. Helix Airburst / Braid convergence arrival check (`helixTravel >= helix.reach`).
  if (p.helix && r.helix !== HELIX_END.plain && p.helixTravel >= p.helix.reach) {
    if (r.helix === HELIX_END.airburst) {
      detonateAirburst(ctx, combat, p, dir);
      p.live = false;
      return true;
    }
    if (r.helix === HELIX_END.braid) {
      detonateBraid(ctx, combat, p, dir, undefined);
      p.live = false;
      return true;
    }
  }

  // 2. MIRV bus split: `MIRV.split` (16 m) short of target, or `MIRV.dumb` (0.55 s) when flying dumb!
  if (r.mirv > 0 && !r.child && p.age >= 0.14) {
    let shouldSplit = false;
    if (p.target && p.target.alive) {
      const dist = p.position.distanceTo(p.target.center);
      // Don't split while Top Attack / Loiter is still climbing away from the target.
      const readyPhase = qs.phase === QPHASE.normal || qs.phase === QPHASE.dive;
      if (readyPhase && dist <= QUIVER_MODS.mirv.split) shouldSplit = true;
    } else if (qs.phase !== QPHASE.climb && qs.phase !== QPHASE.circle && p.age >= QUIVER_MODS.mirv.dumb) {
      shouldSplit = true;
    }
    if (shouldSplit) {
      splitMirvBus(ctx, p, dir, spawnChild);
      p.live = false;
      return true;
    }
  }

  // 3. SAM proximity fuse vs aircraft (`QUIVER_MODS.sam.fuse = 9 m`).
  if (r.sam && p.age >= 0.08) {
    if (checkSamProx(ctx, combat, p, dir, len)) {
      p.live = false;
      return true;
    }
  }

  // 4. Cluster or Flechette standoff fuze (skip while still climbing/circling or just launched).
  if ((r.warhead === WARHEAD.cluster || r.warhead === WARHEAD.flechette) && p.age >= 0.07 && qs.phase !== QPHASE.climb && qs.phase !== QPHASE.circle) {
    const standoff = r.warhead === WARHEAD.cluster ? QUIVER_MODS.cluster.standoff : QUIVER_MODS.flechette.standoff;
    const prox = r.warhead === WARHEAD.cluster ? QUIVER_MODS.cluster.prox : QUIVER_MODS.flechette.prox;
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
): void {
  const r = p.quiver.round;
  const count = clamp(r.mirv, 2, QUIVER_MODS.mirv.chargedChildren);
  const M = QUIVER_MODS.mirv;
  // Crisp separation pop: ring, bright gold-white sparks, smoke puff, pop sound.
  ctx.fx?.ring?.(p.position, dir, '#ffcf66', 2.6);
  ctx.fx?.sparks?.(p.position, dir, 18, '#ffe090');
  ctx.fx?.smoke?.(p.position, 0xd8dce0, 1.1, 0.7);
  ctx.audio?.play?.('quiver_lock', { position: p.position, volume: 0.75, pitch: 1.75 });
  ctx.audio?.play?.('30mmshell_explode', { position: p.position, volume: 0.35, pitch: 1.5 });

  basisFrom(dir, _right, _up);
  const speed = Math.max(p.velocity.length() * M.speed, 26);
  const topSpeed = Math.max(p.topSpeed * M.speed, speed);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.35;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    // Fan out radially around the parent axis.
    _v1.copy(dir)
      .addScaledVector(_right, ca * M.fan)
      .addScaledVector(_up, sa * M.fan)
      .normalize();

    _childRound.warhead = r.warhead;
    _childRound.motor = MOTOR.plain; // Children dive straight back onto the mark instead of re-climbing.
    _childRound.mirv = 0;
    _childRound.charge = r.charge;
    _childRound.sam = false;
    _childRound.micro = r.micro;
    _childRound.child = true;
    _childRound.helix = HELIX_END.plain;
    _childRound.salvo = 0;

    _childSpec.origin.copy(p.position).addScaledVector(_right, ca * 0.22).addScaledVector(_up, sa * 0.22);
    _childSpec.velocity.copy(_v1).multiplyScalar(speed);
    _childSpec.kind = 'rocket';
    _childSpec.team = p.team;
    _childSpec.damage = p.damage * M.share;
    _childSpec.source = p.source;
    _childSpec.trail = 'swarm';
    _childSpec.lifetime = Math.min(p.life + 2.5, 5);
    _childSpec.target = p.target;
    _childSpec.turnRate = M.turnRate;
    // Stagger steerDelay so the children spread out visibly and then converge in a crisp ripple!
    _childSpec.steerDelay = 0.14 + i * M.ripple;
    _childSpec.weave = 0.08;
    _childSpec.accel = p.accel * 1.1;
    _childSpec.topSpeed = topSpeed;
    _childSpec.size = M.size;
    _childSpec.gib = p.gib;
    _childSpec.cosmetic = p.cosmetic;
    _childSpec.tag = 0;
    _childSpec.quiver = _childRound;

    _childExplosion.radius = p.blastRadius * M.radius;
    _childExplosion.damage = p.blastDamage * M.share;
    _childExplosion.kind = p.blastKind;
    _childExplosion.instakill = p.blastInstakill;
    _childExplosion.scale = (p.blastScale ?? 0.7) * 0.72;
    _childExplosion.shake = (p.blastShake ?? 0.025) * 0.7;
    _childSpec.explosion = _childExplosion;

    spawnChild(_childSpec);
  }
}

function checkSamProx(ctx: Ctx, combat: Combat, p: Projectile, dir: THREE.Vector3, len: number): boolean {
  const fuse = QUIVER_MODS.sam.fuse;
  const end = _v2.copy(p.position).addScaledVector(dir, len);
  const groundY = ctx.player?.position?.y ?? 0;
  let triggerTarget: MissileTarget | null = null;
  let bestDist: number = fuse;
  let bestAt = _v3;

  // Check primary target first if airborne (or large hull).
  const check = (t: MissileTarget): void => {
    if (!t.alive) return;
    const isAir = airborne(t, groundY) || (t.paintRadius ?? 0) >= 6;
    if (!isAir) return;
    const res = segmentPointClosest(p.position, end, t.center, _v4);
    if (res.dist > bestDist) return;
    // Trigger at dead-on (<= 4.5 m) OR at closest point of approach (s < 1 means CPA occurred inside this step!).
    const vel = (t as { velocity?: THREE.Vector3 }).velocity;
    let closing = false;
    if (res.s >= 0.999 && res.dist > 4.5) {
      const rvx = p.velocity.x - (vel?.x ?? 0);
      const rvy = p.velocity.y - (vel?.y ?? 0);
      const rvz = p.velocity.z - (vel?.z ?? 0);
      const toX = t.center.x - end.x, toY = t.center.y - end.y, toZ = t.center.z - end.z;
      closing = (toX * rvx + toY * rvy + toZ * rvz) > 0;
    }
    if (!closing) {
      bestDist = res.dist;
      bestAt.copy(_v4);
      triggerTarget = t;
    }
  };

  if (p.target) check(p.target);
  const v = ctx.enemies.vehicles;
  if (v && typeof v.paintable === 'function') {
    const m = v.paintable(_hulls);
    for (let i = 0; i < m; i++) check(_hulls[i]!);
    _hulls.length = 0;
  }
  if (!triggerTarget) return false;

  p.position.copy(bestAt);
  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);

  // Air-burst proximity blast: big enough radius + QUIVER_MODS.sam.air (1600) to one-shot jets reliably!
  const S = QUIVER_MODS.sam;
  const cMult = 1 + p.quiver.round.charge * 0.4;
  ctx.fx?.ring?.(p.position, dir, '#ffaa44', fuse * 1.9);
  ctx.fx?.sparks?.(p.position, dir, 40, '#ffe088');
  ctx.render?.lights?.flash?.(p.position, 0xffaa40, 28, 28, 0.18);

  if (!p.cosmetic) {
    _blastSpec.radius = Math.max(S.radius, S.fuse + 2.5) * cMult;
    _blastSpec.damage = S.air * cMult;
    _blastSpec.kind = 'rocket';
    _blastSpec.source = 'quiver_sam';
    _blastSpec.team = p.team;
    _blastSpec.scale = S.scale * cMult;
    _blastSpec.shake = 0.04;
    _blastSpec.cosmetic = false;
    _blastSpec.ignoresCover = false;
    _blastSpec.normal = undefined;
    combat.explode(p.position, _blastSpec);
  }
  return true;
}

function checkStandoff(
  ctx: Ctx,
  p: Projectile,
  dir: THREE.Vector3,
  step: number,
  standoff: number,
  prox: number,
  out: THREE.Vector3,
): THREE.Vector3 | null {
  const wallDist = rayDist(ctx, p.position, dir, step + standoff);
  const wallAt = wallDist === Infinity ? Infinity : wallDist - standoff;

  let bodyAt = Infinity;
  const look = step + standoff + prox;
  const mid = _v5.copy(p.position).addScaledVector(dir, look * 0.5);
  const n = ctx.enemies.query(mid, look * 0.5 + prox, _near) || 0;
  const prox2 = prox * prox;
  for (let i = 0; i < n; i++) {
    const e = _near[i]!;
    if (!e.alive) continue;
    _v6.subVectors(e.center, p.position);
    const along = _v6.dot(dir);
    if (along <= 0 || along > look) continue;
    _v6.addScaledVector(dir, -along);
    if (_v6.lengthSq() <= prox2 && along - standoff < bodyAt) bodyAt = along - standoff;
  }
  _near.length = 0;

  if (p.target && p.target.alive) {
    _v6.subVectors(p.target.center, p.position);
    const along = _v6.dot(dir);
    if (along > 0 && along <= look) {
      _v6.addScaledVector(dir, -along);
      const r = Math.max(prox, p.target.paintRadius ?? prox);
      if (_v6.lengthSq() <= r * r && along - standoff < bodyAt) bodyAt = along - standoff;
    }
  }

  const first = Math.min(wallAt, bodyAt);
  if (first > step) return null;
  return out.copy(p.position).addScaledVector(dir, Math.max(0, first));
}

// ---------------------------------------------------------------------------------------------
// Warhead detonations: Cluster, Tandem, Flechette, Delayed Fuse, Braid, Airburst
// ---------------------------------------------------------------------------------------------

/** Cluster heads: standoff pop + bomblet carpet via `src/frame/bomblets.ts`. */
export function detonateQuiverCluster(ctx: Ctx, p: Projectile, dir: THREE.Vector3): void {
  const r = p.quiver.round;
  const C = QUIVER_MODS.cluster;
  let count: number;
  if (r.micro) count = C.micro;
  else if (r.child) count = C.child;
  else count = charged(C.count, C.chargedCount, r.charge);

  const scale = r.micro ? 0.55 : r.child ? 0.72 : 1 + r.charge * 0.2;
  ctx.fx?.ring?.(p.position, dir, '#ffb038', 3.4 * scale);
  ctx.fx?.sparks?.(p.position, dir, 22, '#ffd478');
  ctx.fx?.smoke?.(p.position, 0xd4d8de, 1.8 * scale, 1.3);
  ctx.render?.lights?.flash?.(p.position, 0xffaa40, 14, 14, 0.14);
  ctx.audio?.play?.('30mmshell_explode', { position: p.position, volume: 0.85, pitch: 0.9 });

  _bombletSpec.count = count;
  _bombletSpec.length = C.length * scale;
  _bombletSpec.width = C.width * scale;
  _bombletSpec.ripple = C.ripple;
  _bombletSpec.blastRadius = C.radius * (r.micro ? 0.7 : 1);
  _bombletSpec.damage = C.damage * (r.micro ? 0.6 : 1);
  _bombletSpec.circular = false;
  _bombletSpec.source = 'quiver_cluster';
  _bombletSpec.cosmetic = p.cosmetic;
  bombletCarpet(ctx, p.position, dir, _bombletSpec);
}

/** Flechette heads: small canister pop (no fireball!) + dense visible cone of severing dart tracers. */
export function detonateFlechette(ctx: Ctx, combat: Combat, p: Projectile, dir: THREE.Vector3): void {
  const r = p.quiver.round;
  const F = QUIVER_MODS.flechette;
  let darts: number;
  if (r.micro) darts = F.micro;
  else if (r.child) darts = F.child;
  else darts = charged(F.darts, F.chargedDarts, r.charge);

  const cone = F.cone + (F.chargedCone - F.cone) * r.charge;
  const from = _v1.copy(p.position);
  const line = _v2.copy(dir).normalize();

  // Small sharp canister pop — deliberately NO fireball!
  ctx.fx?.ring?.(from, line, '#e8f0ff', 2.4);
  ctx.fx?.sparks?.(from, line, 24, '#ffd088');
  ctx.fx?.smoke?.(from, 0xccd2da, 1.0, 0.6);
  ctx.render?.lights?.flash?.(from, 0xffd090, 12, 10, 0.08);
  ctx.audio?.play?.('shotgun_fire', { position: from, volume: 0.85, pitch: 0.85 });

  _dartSpec.damage = F.damage * (r.micro ? 0.65 : r.child ? 0.8 : 1);
  _dartSpec.source = 'quiver_flechette';
  _dartSpec.team = p.team;
  _dartSpec.maxDistance = F.reach;
  _dartSpec.pierce = F.pierce;
  _dartSpec.severMult = F.severMult;
  _dartSpec.tracer = 'flechette';
  _dartSpec.armorPiercing = true;

  // Aimed guarantee: up to `F.aimed` enemies inside the cone each receive a dart straight at them.
  let aimed = 0;
  const maxAimed = r.micro ? 2 : r.child ? 4 : F.aimed;
  const n = ctx.enemies.query(from, F.reach, _near) || 0;
  const cosCone = Math.cos(cone + 0.06);
  for (let i = 0; i < n && aimed < maxAimed; i++) {
    const e = _near[i]!;
    if (!e.alive) continue;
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
 * Tandem penetrator: small precursor pop, then a bright thin copper-white shaped-charge jet that spears forward
 * through armor, vehicles, bosses, and multiple bodies with spall sparks spraying out the far side.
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
  const scale = r.micro ? T.micro : r.child ? T.child : 1;
  const reach = charged(T.reach, T.chargedReach, r.charge) * (r.micro ? 0.65 : 1);
  const maxBodies = r.micro ? 1 : r.child ? 2 : charged(T.bodies, T.chargedBodies, r.charge);
  const line = _v1.copy(dir).normalize();
  const origin = _v2.copy(p.position);

  // 1. Precursor pop at impact point.
  ctx.fx?.ring?.(origin, line, '#ff9038', T.radius * 1.4);
  ctx.fx?.sparks?.(origin, line, 20, '#ffbb55');
  ctx.render?.lights?.flash?.(origin, 0xffaa44, 18, 12, 0.1);
  ctx.audio?.play?.('30mmshell_explode', { position: origin, volume: 0.75, pitch: 1.15 });
  ctx.audio?.play?.('sabot_fire', { position: origin, volume: 0.65, pitch: 1.25 });

  if (!p.cosmetic) {
    _blastSpec.radius = T.radius * (r.micro ? 0.7 : 1);
    _blastSpec.damage = T.blast * scale;
    _blastSpec.kind = 'shell';
    _blastSpec.source = 'quiver_tandem';
    _blastSpec.team = p.team;
    _blastSpec.scale = 0.42;
    _blastSpec.shake = 0.015;
    _blastSpec.cosmetic = false;
    _blastSpec.ignoresCover = false;
    _blastSpec.normal = wall?.normal;
    combat.explode(origin, _blastSpec);
  }

  // 2. Shaped-charge copper-white jet forward along `line`.
  let jetEndDist = reach;
  const wallLimit = r.charge > 0.4 ? T.wall : 0;
  if (wall) {
    if (!p.cosmetic && wall.collider) {
      ctx.enemies.vehicles?.direct(wall.collider, origin, T.damage * T.vehicle * scale, 'rocket', 'quiver_tandem');
      ctx.world.objects?.damageExplosivesInRadius(origin, 2.2, T.damage * 1.4 * scale, 'quiver_tandem');
    }
    if (wallLimit > 0) {
      // Overcharged tandem punches through thin walls up to `T.wall` m!
      const farProbe = _v3.copy(origin).addScaledVector(line, wallLimit);
      const back = _v4.copy(line).negate();
      const backHit = ctx.physics.raycast(farProbe, back, wallLimit, CG.World);
      if (backHit) {
        ctx.fx?.sparks?.(backHit.point, line, 26, '#ffaa44');
        ctx.fx?.ring?.(backHit.point, line, '#ffe0aa', 1.4);
      }
    } else {
      jetEndDist = Math.min(reach, 2.2);
    }
  } else {
    const wHit = ctx.physics.raycast(origin, line, reach, CG.World);
    if (wHit) {
      jetEndDist = wHit.distance;
      if (!p.cosmetic && wHit.collider) {
        ctx.enemies.vehicles?.direct(wHit.collider, wHit.point, T.damage * T.vehicle * scale, 'rocket', 'quiver_tandem');
      }
      ctx.fx?.sparks?.(wHit.point, wHit.normal, 22, '#ffaa44');
    }
  }

  // Sweep enemies along the shaped-charge jet, ignoring armor plates (`pierces = true`).
  const jetStart = _v3.copy(origin).addScaledVector(line, -0.35);
  let dmg = T.damage * scale;
  let bossDmg = T.boss * scale;
  let hitCount = 0;

  if (!p.cosmetic) {
    const hits = ctx.enemies.raycastAll(jetStart, line, jetEndDist + 0.35, maxBodies + 2);
    if (hits) {
      for (let i = 0; i < hits.length && hitCount < maxBodies; i++) {
        const h = hits[i]!;
        if (!h.enemy.alive) continue;
        const o = combat.strikeOptions('bullet', 'quiver_tandem');
        o.pierces = true;
        o.force = 48;
        o.severMult = 2.6;
        o.gib = false;
        o.bossDamage = bossDmg;
        combat.strike(h.enemy, h.point, h.normal, line, h.bone, h.region, dmg, o);
        // Bright molten copper spall sparks bursting out the far side of the penetrated body!
        const spallAt = _v4.copy(h.point).addScaledVector(line, 0.55);
        ctx.fx?.sparks?.(spallAt, line, 24, '#ffaa38');
        ctx.fx?.sparks?.(spallAt, line, 10, '#fff2d0');
        ctx.fx?.ring?.(spallAt, line, '#ffbb55', 0.9);
        dmg *= T.falloff;
        bossDmg *= T.falloff;
        hitCount++;
      }
    } else if (struckEnemy && struckEnemy.alive) {
      const o = combat.strikeOptions('bullet', 'quiver_tandem');
      o.pierces = true;
      o.force = 48;
      o.severMult = 2.6;
      o.bossDamage = bossDmg;
      combat.strike(struckEnemy, origin, line, line, 1, 'chest', dmg, o);
      const spallAt = _v4.copy(origin).addScaledVector(line, 0.55);
      ctx.fx?.sparks?.(spallAt, line, 24, '#ffaa38');
    }
  } else {
    // Co-op cosmetic spall sparks out the far side.
    const spallAt = _v4.copy(origin).addScaledVector(line, Math.min(jetEndDist, 1.4));
    ctx.fx?.sparks?.(spallAt, line, 24, '#ffaa38');
    ctx.fx?.sparks?.(spallAt, line, 10, '#fff2d0');
  }

  // Draw the signature bright thin copper-white shaped-charge jet beam!
  const jetEnd = _v4.copy(origin).addScaledVector(line, jetEndDist);
  ctx.fx?.tracer?.(origin, jetEnd, 'sabot');
  ctx.fx?.tracer?.(origin, jetEnd, 'hellfire');
  ctx.fx?.tracer?.(origin, jetEnd, 'rail');
  // Extra far-side spall flash at the jet tip.
  ctx.fx?.sparks?.(jetEnd, line, 18, '#ff9933');
}

/**
 * Braid charge: helix salvo converges into ONE massive wall-breaching blast + a second blast `through` m on the far side!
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

  // Only the lead missile (`salvo > 0`) triggers the unified massive blast; companion missiles add bright convergence sparks.
  if (r.salvo <= 0) {
    ctx.fx?.sparks?.(p.position, dir, 14, '#ffbb55');
    ctx.fx?.ring?.(p.position, dir, '#ff8833', 2.4);
    return;
  }

  const line = _v1.copy(dir).normalize();
  const nearAt = _v2.copy(p.position);
  if (normal) nearAt.addScaledVector(normal, 0.15);
  const farAt = _v3.copy(p.position).addScaledVector(line, B.through);
  const totalDmg = B.damage * Math.max(1, r.salvo);

  ctx.fx?.ring?.(nearAt, line, '#ff7722', B.radius * 2.1);
  ctx.fx?.ring?.(farAt, line, '#ffbb44', B.radius * 1.5);
  ctx.fx?.sparks?.(farAt, line, 36, '#ffcc66');
  ctx.render?.lights?.flash?.(nearAt, 0xff8830, 36, 36, 0.24);

  if (p.cosmetic) return;

  // Shatter destructible walls / cover hard on the near side.
  ctx.world.objects?.damageExplosivesInRadius(nearAt, B.radius, B.wreck, 'ac130_bomb');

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
  const from = _v1.copy(p.position);
  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, from);

  ctx.fx?.ring?.(from, DOWN, '#ff9938', A.radius * 2.2);
  ctx.fx?.sparks?.(from, DOWN, 28, '#ffd478');
  ctx.fx?.smoke?.(from, 0xd4d8de, 2.0, 1.3);
  ctx.render?.lights?.flash?.(from, 0xffaa44, 18, 16, 0.14);
  ctx.audio?.play?.('30mmshell_explode', { position: from, volume: 0.75, pitch: 1.05 });

  if (!p.cosmetic) {
    _blastSpec.radius = A.radius;
    _blastSpec.damage = A.blast;
    _blastSpec.kind = 'shell';
    _blastSpec.source = 'quiver_airburst';
    _blastSpec.team = p.team;
    _blastSpec.scale = 0.65;
    _blastSpec.shake = 0.015;
    _blastSpec.cosmetic = false;
    _blastSpec.ignoresCover = false;
    _blastSpec.normal = undefined;
    combat.explode(from, _blastSpec);
  }

  _dartSpec.damage = A.damage;
  _dartSpec.source = 'quiver_airburst';
  _dartSpec.team = p.team;
  _dartSpec.maxDistance = A.reach;
  _dartSpec.pierce = A.pierce;
  _dartSpec.severMult = 2.4;
  _dartSpec.tracer = 'heavy';
  _dartSpec.armorPiercing = false;

  // Aimed shrapnel straight down at enemies hiding under cover.
  let aimed = 0;
  const n = ctx.enemies.query(from, A.reach, _near) || 0;
  const cosCone = Math.cos(A.cone + 0.08);
  for (let i = 0; i < n && aimed < A.aimed; i++) {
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

  for (let i = 0; i < A.pellets; i++) {
    randomInCone(DOWN, A.cone, _v3);
    combat.fireRay(from, _v3, _dartSpec);
  }
  void dir;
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

  if (r.helix === HELIX_END.braid) {
    detonateBraid(ctx, combat, p, dir, undefined);
    p.live = false;
    return true;
  }
  if (r.helix === HELIX_END.airburst) {
    detonateAirburst(ctx, combat, p, dir);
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
  return false;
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
  if (r.helix === HELIX_END.airburst) {
    detonateAirburst(ctx, combat, p, dir);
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
  const scale = r.micro ? F.micro : r.child ? F.child : 1;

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

  const bIdx = bone !== undefined && enemy.char?.bones?.[bone] ? bone : 1;
  const boneObj = enemy.char?.bones?.[bIdx];
  qs.lodgeEnemy = enemy;
  qs.lodgeChar = enemy.char ?? null;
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
  const scale = r.micro ? F.micro : r.child ? F.child : 1;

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
  qs.lodgeColl = wall.collider ?? null;
  p.resting = true;
  p.life = burn + 0.5;
  p.trail = 'none';
  p.position.copy(wall.point);
  p.velocity.copy(dir).normalize().multiplyScalar(0.05);
  qs.lodgeAxis.copy(dir).normalize();

  // If lodged on a moving collider (e.g. vehicle part), store offset in collider local space!
  if (wall.collider) {
    const tr = wall.collider.translation();
    const rot = wall.collider.rotation();
    _q.set(rot.x, rot.y, rot.z, rot.w);
    _qInv.copy(_q).conjugate();
    qs.lodgeCollLocal.set(wall.point.x - tr.x, wall.point.y - tr.y, wall.point.z - tr.z).applyQuaternion(_qInv);
    qs.lodgeCollAxis.copy(dir).normalize().applyQuaternion(_qInv);
  }
  if (p.tag !== 0 && !p.cosmetic) {
    ctx.coop?.world?.stuck?.(p.tag, p.position, qs.lodgeAxis, 0, -1);
  }
}

/** Co-op receiver: lodges a cosmetic Delayed Fuse copy on the exact enemy bone or world point. */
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
  qs.phase = QPHASE.lodged;
  qs.timer = burn;
  qs.lodgeWobble = 0;
  qs.lodgeSmoke = 0;
  qs.lodgeSparks = 0;
  p.resting = true;
  p.life = burn + 0.5;
  p.trail = 'none';
  if (uid > 0 && bone >= 0) {
    const alive = ctx.enemies.alive;
    let enemy: EnemyInstance | null = null;
    for (let i = 0; i < alive.length; i++) if (alive[i]!.uid === uid) { enemy = alive[i]!; break; }
    if (enemy && enemy.char?.bones?.[bone]) {
      qs.lodgeEnemy = enemy;
      qs.lodgeChar = enemy.char;
      qs.lodgeBone = bone;
      qs.lodgeLocal.copy(at);
      qs.lodgeAxis.copy(axis).normalize();
      return true;
    }
  }
  qs.lodgeChar = null;
  qs.lodgeEnemy = null;
  qs.lodgeBone = -1;
  p.position.copy(at);
  qs.lodgeAxis.copy(axis).normalize();
  p.velocity.copy(qs.lodgeAxis).multiplyScalar(0.05);
  return true;
}

/** Per-frame update for a lodged Delayed Fuse missile: tracks bone/vehicle, thrusts & whips ragdoll, emits flame/smoke, then booms! */
export function stepLodgedFuse(ctx: Ctx, combat: Combat, p: Projectile, dt: number): void {
  const qs = p.quiver;
  const r = qs.round;
  const F = QUIVER_MODS.fuse;
  const scale = r.micro ? F.micro : r.child ? F.child : 1;

  qs.timer -= dt;
  qs.lodgeWobble += dt;

  // 1. Follow lodged bone, live enemy, or moving collider.
  const thrustDir = _v1.copy(qs.lodgeAxis);
  let trackedBone = false;
  if (qs.lodgeChar && qs.lodgeBone >= 0 && qs.lodgeChar.live !== false) {
    const boneObj = qs.lodgeChar.bones[qs.lodgeBone];
    if (boneObj && boneObj.parent) {
      boneObj.updateWorldMatrix(true, false);
      p.position.copy(qs.lodgeLocal).applyMatrix4(boneObj.matrixWorld);
      thrustDir.copy(qs.lodgeAxis).transformDirection(boneObj.matrixWorld).normalize();
      trackedBone = true;
    }
  }
  if (!trackedBone && qs.lodgeEnemy && qs.lodgeEnemy.alive) {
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

  // 2. Apply wild rocket-motor thrust at the lodge point!
  if (!p.cosmetic && dt > 0) {
    basisFrom(thrustDir, _right, _up);
    const w1 = Math.sin(qs.lodgeWobble * 14.5) * F.wobble;
    const w2 = Math.cos(qs.lodgeWobble * 19.3) * F.wobble + 0.34; // slight lift so ragdolls flick airborne!
    const pushDir = _v2.copy(thrustDir).addScaledVector(_right, w1).addScaledVector(_up, w2).normalize();
    let pushedRag = false;
    if (qs.lodgeChar && qs.lodgeBone >= 0 && ctx.gore?.thrustBone) {
      const imp = _v3.copy(pushDir).multiplyScalar(F.force * dt * scale);
      pushedRag = ctx.gore.thrustBone(qs.lodgeChar, qs.lodgeBone, p.position, imp);
    }
    // Living survivor or boss: shove them horizontally along the thrust vector while keeping center synced!
    if (!pushedRag && qs.lodgeEnemy && qs.lodgeEnemy.alive) {
      const shove = F.shove * dt * scale * 0.35;
      const dx = pushDir.x * shove;
      const dz = pushDir.z * shove;
      qs.lodgeEnemy.position.x += dx;
      qs.lodgeEnemy.position.z += dz;
      qs.lodgeEnemy.center.x += dx;
      qs.lodgeEnemy.center.z += dz;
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
  const r = p.quiver.round;
  const F = QUIVER_MODS.fuse;
  const scale = (r.micro ? F.micro : r.child ? F.child : 1) * (1 + (F.chargedScale - 1) * r.charge);
  if (p.tag !== 0 && !p.cosmetic) ctx.coop?.world?.landed(p.tag, p.position);

  ctx.fx?.ring?.(p.position, UP, '#ff7828', F.radius * 1.9 * scale);
  ctx.fx?.sparks?.(p.position, UP, 32, '#ffcc66');
  if (p.cosmetic) return;

  _blastSpec.radius = F.radius * scale;
  _blastSpec.damage = F.damage * scale;
  _blastSpec.kind = 'rocket';
  _blastSpec.source = 'quiver_fuse';
  _blastSpec.team = p.team;
  _blastSpec.scale = 1.15 * scale;
  _blastSpec.shake = 0.045 * scale;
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
  if (r.helix === HELIX_END.airburst) {
    detonateAirburst(ctx, combat, p, dir);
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
    return true;
  }
  return false;
}

/**
 * Encodes/decodes `QuiverRound` as a compact 7-number tuple for co-op wire (`ProjEvent.qv`).
 * Tuple: [warhead, motor, mirv, charge*100, flags(sam=1,micro=2,child=4), helix, salvo].
 */
export function encodeQuiverWire(r: QuiverRound): number[] {
  const flags = (r.sam ? 1 : 0) | (r.micro ? 2 : 0) | (r.child ? 4 : 0);
  return [r.warhead, r.motor, r.mirv, Math.round(r.charge * 100), flags, r.helix, r.salvo];
}

export function decodeQuiverWire(arr: unknown, out: QuiverRound): boolean {
  if (!Array.isArray(arr) || arr.length !== 7) return false;
  for (let i = 0; i < 7; i++) {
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
  if (w < 0 || w > 4 || m < 0 || m > 3 || mirv < 0 || mirv > 8 || hx < 0 || hx > 2 || salvo < 0 || salvo > 16) return false;
  out.warhead = w as QuiverRound['warhead'];
  out.motor = m as QuiverRound['motor'];
  out.mirv = mirv;
  out.charge = ch;
  out.sam = (flags & 1) !== 0;
  out.micro = (flags & 2) !== 0;
  out.child = (flags & 4) !== 0;
  out.helix = hx as QuiverRound['helix'];
  out.salvo = salvo;
  return quiverSpecial(out);
}

/** Helper to compute airburst ceiling-clamped target point over `groundPoint` (used by `Weapons.ts` for `quiverAirburst`). */
export function airburstPointOver(ctx: Ctx, groundPoint: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const A = QUIVER_MODS.airburst;
  const ceil = ceilingAt(ctx, groundPoint.x, groundPoint.y, groundPoint.z, A.height + 2);
  const h = Number.isFinite(ceil) ? Math.max(1.2, Math.min(A.height, ceil - groundPoint.y - A.clearance)) : A.height;
  return out.set(groundPoint.x, groundPoint.y + h, groundPoint.z);
}

/** Suppress unused type warning when ExplosionKind is imported for strict checks. */
export type _QuiverBlastKind = ExplosionKind;
