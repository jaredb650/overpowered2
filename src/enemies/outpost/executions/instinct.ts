/**
 * Katana Instinct mode pure target picking and short/long scene selection rules.
 *
 * Single-player only (same `allowed()` rules as executions):
 * - Active while holding RMB (guard) with the katana drawn.
 * - Highlights every already-executable soldier within `INSTINCT_RADIUS` (12 m).
 * - Picks the highlighted soldier nearest to the crosshair (smallest angle) within
 *   `INSTINCT_HOMING_RANGE` (8 m) who has clear line of sight.
 * - Short vs long rule: if ANY OTHER executable soldier is inside `INSTINCT_RADIUS` when LMB is
 *   clicked, pick a SHORT katana execution scene (`SHORT_KATANA_SCENES`); otherwise pick normally.
 */
import type { ExecId } from './scene';

/** Radius in metres within which executable soldiers are highlighted during Instinct. */
export const INSTINCT_RADIUS = 12;
/** Max range in metres for Instinct lock-on and homing execution. */
export const INSTINCT_HOMING_RANGE = 8;
/** Speed in m/s of the homing lunge toward an Instinct target (48 m/s closes 8 m in ~0.13 s). */
export const INSTINCT_HOMING_SPEED = 48;
/** Distance in metres from target feet at which the homing lunge hands off into the execution scene. */
export const INSTINCT_HOMING_STOP = 1.65;
/** Safety timeout in seconds so a blocked homing lunge never hangs. */
export const INSTINCT_HOMING_MAX_TIME = 0.65;
/** Small overlap past `INSTINCT_HOMING_STOP` so fixed-step braking never stops short of hand-off. */
const INSTINCT_STOP_MARGIN = 0.12;
/** One physics tick at 120 Hz, minimum lunge duration. */
const INSTINCT_MIN_LUNGE_DT = 1 / 120;

/**
 * Computes the `kickLunge` duration needed to close from `horizDist` into `INSTINCT_HOMING_STOP`
 * at `INSTINCT_HOMING_SPEED` without overshooting past the target or stopping short.
 */
export function instinctLungeSeconds(horizDist: number, remainingTime: number): number {
  const cap = Math.max(INSTINCT_MIN_LUNGE_DT, remainingTime);
  const travel = Math.max(0, horizDist - INSTINCT_HOMING_STOP + INSTINCT_STOP_MARGIN);
  return Math.min(cap, Math.max(INSTINCT_MIN_LUNGE_DT, travel / INSTINCT_HOMING_SPEED));
}

/** Closest horizontal (XZ) distance from point `(px, pz)` to line segment `(ax, az) -> (bx, bz)`. */
export function instinctSegmentDistXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (pz - az) * abz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}
/** Lateral push radius in metres for shoving bystanders aside during Instinct homing (no damage/cuts). */
export const INSTINCT_BYSTANDER_RADIUS = 1.35;
/** Lateral shove impulse in m/s applied to bystanders in the homing path. */
export const INSTINCT_BYSTANDER_PUSH = 8.0;
/** Minimum forward cosine (~60 deg half-cone) so enemies behind the player are not picked. */
export const INSTINCT_MAX_CONE_COS = Math.cos(Math.PI / 3);

/**
 * Short katana execution scenes used when another executable soldier is inside `INSTINCT_RADIUS`
 * so the player can rapidly chain executions:
 * - `katanaStab`: 1.10 s (floor / downed)
 * - `katanaReversal`: 1.49 s (floor / downed)
 * - `katanaRise`: 1.50 s (stand / kneel)
 * - `katanaSpin`: 1.65 s (stand)
 */
export const SHORT_KATANA_SCENES: ReadonlySet<ExecId> = new Set<ExecId>([
  'katanaStab',
  'katanaReversal',
  'katanaRise',
  'katanaSpin',
]);

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface InstinctCandidate<T> {
  readonly item: T;
  readonly point: Vec3Like;
  readonly dist: number;
  readonly hasLos: boolean;
}

/**
 * Picks the highlighted candidate nearest to the crosshair (largest dot product with `forward`)
 * inside `maxRange` (default 8 m) with clear LOS and within the forward cone `minCos`.
 */
export function pickInstinctTarget<T>(
  eye: Vec3Like,
  forward: Vec3Like,
  candidates: readonly InstinctCandidate<T>[],
  maxRange = INSTINCT_HOMING_RANGE,
  minCos = INSTINCT_MAX_CONE_COS,
): T | null {
  let best: T | null = null;
  let bestCos = -Infinity;
  let bestDist = Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    if (!c.hasLos || c.dist > maxRange) continue;
    const dx = c.point.x - eye.x;
    const dy = c.point.y - eye.y;
    const dz = c.point.z - eye.z;
    const len = Math.hypot(dx, dy, dz);
    const cos = len > 1e-5 ? (dx * forward.x + dy * forward.y + dz * forward.z) / len : 1;
    if (cos < minCos) continue;
    if (cos > bestCos + 1e-5 || (Math.abs(cos - bestCos) <= 1e-5 && c.dist < bestDist)) {
      best = c.item;
      bestCos = cos;
      bestDist = c.dist;
    }
  }
  return best;
}

/**
 * True when another executable soldier besides the target is inside `INSTINCT_RADIUS` (12 m),
 * calling for a short katana execution scene for fast chaining.
 */
export function shouldUseShortInstinctScene(executableInRadiusCount: number): boolean {
  return executableInRadiusCount > 1;
}

/**
 * Filters a list of placeable execution scenes according to the short/long rule.
 * When `shortOnly` is true, prefers scenes in `SHORT_KATANA_SCENES`, falling back to `placeable`
 * if none of the placeable scenes are in the short set.
 */
export function selectInstinctScenes<T extends { readonly id: ExecId }>(
  placeable: readonly T[],
  shortOnly: boolean,
): readonly T[] {
  if (!shortOnly) return placeable;
  const short = placeable.filter(sc => SHORT_KATANA_SCENES.has(sc.id));
  return short.length > 0 ? short : placeable;
}
