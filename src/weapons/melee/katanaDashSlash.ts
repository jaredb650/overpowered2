/**
 * Katana Dash Slash pure math & target selection (unit-testable, zero hot-loop allocations).
 *
 * Triggered only from the sheath (Shift + click within 0.15 s in either order).
 * Runs a high-speed dash (72 m/s * 0.18 s = 12.96 m, ~4x normal dash length),
 * cuts everyone within `DASH_SLASH_RADIUS` (1.6 m, plus extra body radius for wide enemies) of the path,
 * kills every soldier (armored or not; bosses keep `bossHit` 900), and holds their slice split until
 * `DASH_SLASH_SPLIT_DELAY` (0.3 s) after the dash ends so all cut enemies fall apart together.
 */
import { clamp } from '../../core/math';
import { bossHit } from '../data';

/** Lateral cut radius from the dash line to a standard soldier's centre, in metres (player 0.45 + body ~0.45 + slack 0.7). */
export const DASH_SLASH_RADIUS = 1.6;
/** Standard soldier body radius baseline used to add extra reach for wider enemies (e.g. Brutes). */
const STANDARD_BODY_RADIUS = 0.45;
/** Vertical tolerance between dash feet height and an enemy's feet height (covers feet to above head), in metres. */
export const DASH_SLASH_HEIGHT = 2.6;
/** Dash speed in m/s (72 m/s * 0.18 s = 12.96 m). */
export const DASH_SLASH_SPEED = 72;
/** Duration of the Dash Slash lunge in seconds (72 * 0.18 = 12.96 m). */
export const DASH_SLASH_TIME = 0.18;
/** Total nominal Dash Slash distance in metres (`DASH_SLASH_SPEED * DASH_SLASH_TIME` = 12.96 m). */
export const DASH_SLASH_DISTANCE = DASH_SLASH_SPEED * DASH_SLASH_TIME;
/** Exit speed left when the dash ends, in m/s. */
export const DASH_SLASH_EXIT = 8;
/** Seconds cut enemies stand still after the dash passes before splitting apart together. */
export const DASH_SLASH_SPLIT_DELAY = 0.3;
/** Legacy heavy multiplier constant kept for exports; bosses use `bossHit(true, DASH_SLASH_LETHAL)` (900). */
export const DASH_SLASH_HEAVY_MULT = 2.2;
/** Instant-kill damage on every non-boss soldier (armored or unarmored); `bossHit` maps >= 9999 to 900 on bosses. */
export const DASH_SLASH_LETHAL = 9999;

/** Slant of both sheath cuts, in degrees (katanaDraw's `SLANT`: 36). */
const IAI_SLANT = (36 * Math.PI) / 180;
/**
 * Screen direction the blade travels in both sheath cuts (draw slash and Dash Slash): out of the left-hip sheath, low left
 * to high right (`/` from the player's eye). x = across the screen (right +), y = up. The slash line and the cut plane are
 * built from this, so they go the way the blade goes.
 */
export const IAI_SWEEP_X = Math.cos(IAI_SLANT);
export const IAI_SWEEP_Y = Math.sin(IAI_SLANT);

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface DashSlashCandidate<T> {
  readonly item: T;
  readonly position: Vec3Like;
  readonly alive: boolean;
  /** Optional body radius in metres; wider enemies (> 0.45 m) get the extra width added to `radius`. */
  readonly radius?: number;
}

export interface DashSlashHit<T> {
  readonly item: T;
  /** Normalized progress along segment A -> B (0..1). */
  readonly t: number;
  /** Horizontal distance from the enemy to the segment, in metres. */
  readonly dist: number;
}

/**
 * Horizontal (XZ) distance from point P to segment A -> B, plus the projection parameter `t` in [0, 1].
 */
export function pointToSegmentDistXZ(
  px: number, pz: number,
  ax: number, az: number,
  bx: number, bz: number,
): { dist: number; t: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 1e-8 ? clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1) : 0;
  const cx = ax + abx * t;
  const cz = az + abz * t;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

/**
 * Selects every alive candidate whose body touches within `radius` (default 1.6 m, plus any extra body width
 * beyond 0.45 m) of the horizontal dash segment `segA -> segB` at any height within `DASH_SLASH_HEIGHT` (2.6 m)
 * that has not already been struck during this dash, sorted front-to-back along the path.
 */
export function findDashSlashTargets<T>(
  segA: Vec3Like,
  segB: Vec3Like,
  candidates: readonly DashSlashCandidate<T>[],
  alreadyStruck: ReadonlySet<T>,
  radius = DASH_SLASH_RADIUS,
): DashSlashHit<T>[] {
  const hits: DashSlashHit<T>[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    if (!c.alive || alreadyStruck.has(c.item)) continue;
    const { dist, t } = pointToSegmentDistXZ(
      c.position.x, c.position.z,
      segA.x, segA.z,
      segB.x, segB.z,
    );
    const bodyExtra = c.radius !== undefined && c.radius > STANDARD_BODY_RADIUS ? c.radius - STANDARD_BODY_RADIUS : 0;
    if (dist > radius + bodyExtra) continue;
    const pathY = segA.y + (segB.y - segA.y) * t;
    if (Math.abs(c.position.y - pathY) > DASH_SLASH_HEIGHT) continue;
    hits.push({ item: c.item, t, dist });
  }
  hits.sort((a, b) => a.t - b.t);
  return hits;
}

/**
 * Computes Dash Slash damage: every non-boss soldier (armored or unarmored) dies outright (`DASH_SLASH_LETHAL` = 9999),
 * while bosses follow the global `bossHit` rule (instakill >= 9999 -> 900 hit).
 */
export function dashSlashDamage(
  isBoss: boolean,
  _armor: number,
  _baseSwordDamage: number,
  _meleeMult: number,
): { amount: number; bossDamage: number | undefined; effectiveBossAmount: number } {
  const amount = DASH_SLASH_LETHAL;
  return {
    amount,
    bossDamage: undefined,
    effectiveBossAmount: bossHit(isBoss, amount),
  };
}

/**
 * Computes the `sliceOpts.hold` delay (clamped to gore's [0.14, 0.6] range) so that every enemy cut
 * along the dash path splits simultaneously `DASH_SLASH_SPLIT_DELAY` (0.3 s) after the dash ends.
 */
export function dashSlashHoldDelay(dashRemaining: number): number {
  return clamp(Math.max(0, dashRemaining) + DASH_SLASH_SPLIT_DELAY, 0.14, 0.6);
}
