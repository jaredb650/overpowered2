/**
 * Pure ballistic intercept & lead solvers for TIAMAT's anti-air attacks:
 *  - `solveThrownVehicleArc`: solves exact 3D launch velocity for hurling a car/truck/tank/wreck
 *    (or grabbed soldier) under gravity `g` to intercept a hovering or moving helicopter.
 *  - `solveLeadIntercept`: exact linear-velocity intercept point & fuse time for 105 mm flak airburst
 *    shells and swept eye-beams against fast jets.
 *
 * Zero heap allocations per call.
 */
import * as THREE from 'three';

export interface ThrowArcOptions {
  /** Preferred launch speed (m/s) when choosing flight time; balances fast hit rate with readable arc. */
  readonly preferredSpeed: number;
  /** Minimum allowable launch speed (m/s). */
  readonly minSpeed: number;
  /** Maximum allowable launch speed (m/s). */
  readonly maxSpeed: number;
  /** Minimum flight time (s). */
  readonly minTime: number;
  /** Maximum flight time (s) so curving helicopters don't turn out from under a very long lob. */
  readonly maxTime: number;
  /** Minimum Y coordinate allowed for the predicted intercept (prevents aiming into the ground). */
  readonly minInterceptY?: number;
}

export const CAR_THROW_ARC_OPTS: ThrowArcOptions = {
  preferredSpeed: 56,
  minSpeed: 22,
  maxSpeed: 82,
  minTime: 0.38,
  maxTime: 2.35,
  minInterceptY: 2.0,
};

export const SOLDIER_AIR_THROW_OPTS: ThrowArcOptions = {
  preferredSpeed: 50,
  minSpeed: 20,
  maxSpeed: 74,
  minTime: 0.35,
  maxTime: 2.1,
  minInterceptY: 2.0,
};

export interface ThrowArcSolution {
  readonly feasible: boolean;
  readonly flightTime: number;
  readonly launchSpeed: number;
  readonly velocity: THREE.Vector3;
  readonly intercept: THREE.Vector3;
}

export interface LeadSolution {
  readonly feasible: boolean;
  readonly time: number;
  readonly intercept: THREE.Vector3;
}

/**
 * Solves an exact ballistic throw velocity `outVel` so a projectile launched from `origin` under
 * downward acceleration `gravity` meets a target moving from `targetPos` with velocity `targetVel`.
 *
 * Analytically, for any flight time `t > 0`:
 *   P(t) = targetPos + targetVel * t
 *   v(t) = (P(t) - origin) / t + (0, 0.5 * g * t, 0)
 *
 * Searches `t ∈ [minTime, maxTime]` to find the cleanest intercept closest to `preferredSpeed`
 * within `[minSpeed, maxSpeed]`, then refines with golden-section / local steps for sub-cm accuracy.
 */
export function solveThrownVehicleArc(
  origin: THREE.Vector3,
  targetPos: THREE.Vector3,
  targetVel: THREE.Vector3,
  gravity: number,
  opts: ThrowArcOptions,
  outVel: THREE.Vector3,
  outIntercept: THREE.Vector3,
): { feasible: boolean; flightTime: number; launchSpeed: number } {
  const minT = Math.max(0.1, opts.minTime);
  const maxT = Math.max(minT + 0.05, opts.maxTime);
  const minY = opts.minInterceptY ?? -Infinity;
  const steps = 28;
  const dt = (maxT - minT) / steps;

  let bestT = -1;
  let bestCost = Infinity;
  let bestSpeed = 0;

  // Coarse scan across flight times
  for (let i = 0; i <= steps; i++) {
    const t = minT + dt * i;
    const ix = targetPos.x + targetVel.x * t;
    const iy = Math.max(minY, targetPos.y + targetVel.y * t);
    const iz = targetPos.z + targetVel.z * t;
    const vx = (ix - origin.x) / t;
    const vy = (iy - origin.y + 0.5 * gravity * t * t) / t;
    const vz = (iz - origin.z) / t;
    const speed = Math.hypot(vx, vy, vz);
    if (speed < opts.minSpeed || speed > opts.maxSpeed) continue;
    // Prefer launch speeds close to preferredSpeed and shorter flight times (less target curve error)
    const speedErr = Math.abs(speed - opts.preferredSpeed);
    const cost = speedErr + t * 4.5;
    if (cost < bestCost) {
      bestCost = cost;
      bestT = t;
      bestSpeed = speed;
    }
  }

  if (bestT < 0) {
    // Fallback: pick fastest feasible intercept within maxSpeed (even if slower than minSpeed)
    for (let i = 0; i <= steps; i++) {
      const t = minT + dt * i;
      const ix = targetPos.x + targetVel.x * t;
      const iy = Math.max(minY, targetPos.y + targetVel.y * t);
      const iz = targetPos.z + targetVel.z * t;
      const vx = (ix - origin.x) / t;
      const vy = (iy - origin.y + 0.5 * gravity * t * t) / t;
      const vz = (iz - origin.z) / t;
      const speed = Math.hypot(vx, vy, vz);
      if (speed <= opts.maxSpeed && speed < bestCost) {
        bestCost = speed;
        bestT = t;
        bestSpeed = speed;
      }
    }
  }

  if (bestT < 0) {
    outIntercept.copy(targetPos);
    outVel.subVectors(targetPos, origin).normalize().multiplyScalar(opts.preferredSpeed);
    return { feasible: false, flightTime: 0, launchSpeed: opts.preferredSpeed };
  }

  // Local refinement around bestT
  let lo = Math.max(minT, bestT - dt);
  let hi = Math.min(maxT, bestT + dt);
  for (let k = 0; k < 6; k++) {
    const mid1 = lo + (hi - lo) * 0.382;
    const mid2 = lo + (hi - lo) * 0.618;
    const c1 = evalArcCost(origin, targetPos, targetVel, gravity, minY, opts, mid1);
    const c2 = evalArcCost(origin, targetPos, targetVel, gravity, minY, opts, mid2);
    if (c1 < c2) {
      hi = mid2;
      if (c1 < bestCost) {
        bestCost = c1;
        bestT = mid1;
      }
    } else {
      lo = mid1;
      if (c2 < bestCost) {
        bestCost = c2;
        bestT = mid2;
      }
    }
  }

  const ix = targetPos.x + targetVel.x * bestT;
  const iy = Math.max(minY, targetPos.y + targetVel.y * bestT);
  const iz = targetPos.z + targetVel.z * bestT;
  outIntercept.set(ix, iy, iz);
  const vx = (ix - origin.x) / bestT;
  const vy = (iy - origin.y + 0.5 * gravity * bestT * bestT) / bestT;
  const vz = (iz - origin.z) / bestT;
  outVel.set(vx, vy, vz);
  bestSpeed = outVel.length();

  return {
    feasible: bestSpeed <= opts.maxSpeed * 1.02,
    flightTime: bestT,
    launchSpeed: bestSpeed,
  };
}

function evalArcCost(
  origin: THREE.Vector3,
  targetPos: THREE.Vector3,
  targetVel: THREE.Vector3,
  gravity: number,
  minY: number,
  opts: ThrowArcOptions,
  t: number,
): number {
  const ix = targetPos.x + targetVel.x * t;
  const iy = Math.max(minY, targetPos.y + targetVel.y * t);
  const iz = targetPos.z + targetVel.z * t;
  const vx = (ix - origin.x) / t;
  const vy = (iy - origin.y + 0.5 * gravity * t * t) / t;
  const vz = (iz - origin.z) / t;
  const speed = Math.hypot(vx, vy, vz);
  if (speed < opts.minSpeed || speed > opts.maxSpeed) return 1e6 + Math.abs(speed - opts.preferredSpeed);
  return Math.abs(speed - opts.preferredSpeed) + t * 4.5;
}

/**
 * Exact quadratic lead solver for a fast straight-line projectile (e.g. 105 mm AA flak shell)
 * fired from `origin` at constant speed `projectileSpeed` against a target at `targetPos` moving at `targetVel`.
 *
 * Solves `|r + v*t|^2 = (s*t)^2` for the smallest positive `t <= maxLeadTime`.
 */
export function solveLeadIntercept(
  origin: THREE.Vector3,
  targetPos: THREE.Vector3,
  targetVel: THREE.Vector3,
  projectileSpeed: number,
  maxLeadTime: number,
  outIntercept: THREE.Vector3,
): { feasible: boolean; time: number } {
  const rx = targetPos.x - origin.x;
  const ry = targetPos.y - origin.y;
  const rz = targetPos.z - origin.z;

  const a = targetVel.x * targetVel.x + targetVel.y * targetVel.y + targetVel.z * targetVel.z - projectileSpeed * projectileSpeed;
  const b = 2 * (rx * targetVel.x + ry * targetVel.y + rz * targetVel.z);
  const c = rx * rx + ry * ry + rz * rz;

  let t = -1;
  if (Math.abs(a) < 1e-5) {
    if (Math.abs(b) > 1e-5) {
      const cand = -c / b;
      if (cand > 0) t = cand;
    }
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const root = Math.sqrt(disc);
      const t1 = (-b - root) / (2 * a);
      const t2 = (-b + root) / (2 * a);
      if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
      else if (t1 > 0) t = t1;
      else if (t2 > 0) t = t2;
    }
  }

  if (t <= 0 || t > maxLeadTime) {
    // Fallback clamped lead so fast receding jets still get tracked cleanly up to maxLeadTime
    const dist = Math.sqrt(c);
    const est = Math.min(maxLeadTime, dist / Math.max(1, projectileSpeed));
    outIntercept.set(
      targetPos.x + targetVel.x * est,
      targetPos.y + targetVel.y * est,
      targetPos.z + targetVel.z * est,
    );
    return { feasible: false, time: est };
  }

  outIntercept.set(
    targetPos.x + targetVel.x * t,
    targetPos.y + targetVel.y * t,
    targetPos.z + targetVel.z * t,
  );
  return { feasible: true, time: t };
}

export interface JetSwatOptions {
  /** Crouch windup duration before TIAMAT leaves the ground (s). */
  readonly windupDuration: number;
  /** Minimum leap airborne duration (s). */
  readonly minAirDuration: number;
  /** Maximum leap airborne duration (s). */
  readonly maxAirDuration: number;
  /** Minimum jet height above TIAMAT's feet to treat as a mid-air swat (m). */
  readonly minAltitude: number;
  /** Maximum claw apex height above TIAMAT's feet (m). */
  readonly maxClawAltitude: number;
  /** Claw vertical reach above TIAMAT's feet at apex (m). */
  readonly clawHeightOffset: number;
  /** Maximum horizontal distance from TIAMAT to the apex intercept (m). */
  readonly maxApexHorizDist: number;
  /** Maximum total horizontal leap landing distance (m). */
  readonly maxLandingDist: number;
}

export const JET_SWAT_OPTS: JetSwatOptions = {
  windupDuration: 0.24,
  minAirDuration: 0.56,
  maxAirDuration: 1.48,
  minAltitude: 5.5,
  maxClawAltitude: 27.5,
  clawHeightOffset: 3.3,
  maxApexHorizDist: 26,
  maxLandingDist: 48,
};

export interface JetSwatSolution {
  feasible: boolean;
  /** Total time from leap start (including windup) until TIAMAT reaches apex intercept (s). */
  interceptTime: number;
  /** Airborne leap duration (s) so apex (`u = 0.5`) lands on `interceptTime`. */
  airDuration: number;
  /** Required parabola `peakY` above start/landing height (m). */
  peakY: number;
  /** Predicted 3D jet position at apex intercept. */
  readonly intercept: THREE.Vector3;
  /** Ground landing point (XZ; Y set to `origin.y`) so `lerp(origin, landing, 0.5)` equals `intercept` XZ. */
  readonly landing: THREE.Vector3;
}

/**
 * Solves whether an enemy jet passing at `(jetPos, jetVel)` will cross low and close enough for
 * TIAMAT to leap from `origin` and claw it out of the sky at the apex (`u = 0.5`) of his leap.
 *
 * Zero heap allocations: writes directly into `out`.
 */
export function solveJetSwatLeap(
  origin: THREE.Vector3,
  jetPos: THREE.Vector3,
  jetVel: THREE.Vector3,
  opts: JetSwatOptions,
  out: JetSwatSolution,
): boolean {
  const steps = 24;
  const minT = opts.windupDuration + opts.minAirDuration * 0.5;
  const maxT = opts.windupDuration + opts.maxAirDuration * 0.5;
  const dt = (maxT - minT) / steps;

  let bestScore = Infinity;
  let bestTime = -1;
  let bestIx = 0;
  let bestIy = 0;
  let bestIz = 0;

  for (let i = 0; i <= steps; i++) {
    const t = minT + dt * i;
    const ix = jetPos.x + jetVel.x * t;
    const iy = jetPos.y + jetVel.y * t;
    const iz = jetPos.z + jetVel.z * t;

    const alt = iy - origin.y;
    if (alt < opts.minAltitude || alt > opts.maxClawAltitude) continue;

    const dx = ix - origin.x;
    const dz = iz - origin.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz > opts.maxApexHorizDist) continue;

    // Prefer close horizontal apex intercepts and crisp mid-range leap times (~0.65-0.95 s total)
    const airDur = (t - opts.windupDuration) * 2;
    const score = horiz + Math.abs(airDur - 0.88) * 10 + Math.max(0, alt - 18) * 0.7;
    if (score < bestScore) {
      bestScore = score;
      bestTime = t;
      bestIx = ix;
      bestIy = iy;
      bestIz = iz;
    }
  }

  if (bestTime < 0) {
    out.feasible = false;
    out.interceptTime = 0;
    out.airDuration = 0;
    out.peakY = 0;
    out.intercept.copy(jetPos);
    out.landing.copy(origin);
    return false;
  }

  const airDuration = Math.max(opts.minAirDuration, Math.min(opts.maxAirDuration, (bestTime - opts.windupDuration) * 2));
  const dx = bestIx - origin.x;
  const dz = bestIz - origin.z;
  let landDx = dx * 2;
  let landDz = dz * 2;
  const landDist = Math.hypot(landDx, landDz);
  if (landDist > opts.maxLandingDist && landDist > 1e-4) {
    const s = opts.maxLandingDist / landDist;
    landDx *= s;
    landDz *= s;
  }

  const peakY = Math.max(5.2, Math.min(opts.maxClawAltitude - opts.clawHeightOffset, bestIy - origin.y - opts.clawHeightOffset));

  out.feasible = true;
  out.interceptTime = bestTime;
  out.airDuration = airDuration;
  out.peakY = peakY;
  out.intercept.set(bestIx, bestIy, bestIz);
  out.landing.set(origin.x + landDx, origin.y, origin.z + landDz);
  return true;
}

