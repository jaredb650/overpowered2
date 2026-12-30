/**
 * What the Shear's model files share: its key axes and stations, its finishes, and the outline helper its lofts are drawn with.
 * The gun is models/shear.ts; its body is models/shearBody.ts, its barrels and muzzles models/shearFront.ts, its magazines
 * models/shearMags.ts. Metres, origin near the top of the pistol grip, -Z forward.
 *
 * Proportions were taken off side photographs of the real delayed-blowback burst rifle it is based on (owner, 2026-12-27), scaled
 * to its 943 mm; the trigger sits 3 cm further ahead of the grip than on the real one because that is where this game's hand is.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type V3 } from '../kit/mesher';
import type { V2 } from '../kit/shapes';

export const BORE = 0.048;
/** The fixed tube under the barrel: the barrel and everything on it slides back over it when the gun fires. */
export const GUIDE_Y = 0.0245;
/** The iron sights' line, level. */
export const SIGHT_Y = 0.098;
/** The rear sight's wheel. */
export const REAR_Z = 0.029;
/** The receiver's lower edge and its top deck. */
export const BELLY = 0.0215;
export const DECK = 0.0815;
/** The two-piece handguard, back to front. */
export const GUARD_REAR = -0.150;
export const GUARD_FRONT = -0.352;

/** Where each barrel ends and its muzzle device seats, and the front sight's middle on it. */
export const TIP_AT = -0.538;
export const TIP_LONG = -0.648;
export const TIP_SHORT = -0.458;
export const FRONT_SIGHT = -0.496;
export const FRONT_SIGHT_LONG = -0.606;
export const FRONT_SIGHT_SHORT = -0.4175;
export const LONG_SHIFT = TIP_LONG - TIP_AT;
export const SHORT_SHIFT = TIP_SHORT - TIP_AT;
/** How far each muzzle device reaches ahead of the barrel's end. */
export const BRAKE_LEN = 0.080;
export const COMP_LEN = 0.096;
export const CAN_LEN = 0.168;

/** The magazine's pivot, and its lean to the right (the bottom swings to +X). */
export const MAG_AT: V3 = [0.004, 0.0165, -0.080];
export const MAG_CANT = 0.25;

/** The frame: glass-filled polymer with a satin skin, so the long flat sides still catch the light. */
export const FRAME: Finish = { color: 0x484b51, rough: 0.5, metal: 0.2, wear: 0 };
/** The cover over the action: worked steel, a shade darker and shinier than the frame. */
export const COVER: Finish = { color: 0x35383e, rough: 0.36, metal: 0.8, wear: 0, kind: Kind.brushed };
/** Handguard, grip and stock. */
export const FURNITURE: Finish = { color: 0x25272a, rough: 0.58, metal: 0.04, wear: 0 };
export const FURNITURE_RIB: Finish = { color: 0x303236, rough: 0.5, metal: 0.06, wear: 0 };
export const FURNITURE_GRIP: Finish = { color: 0x27292d, rough: 0.8, metal: 0.02, wear: 0, kind: Kind.stipple };
export const STEEL_BLACK: Finish = { color: 0x2f3238, rough: 0.38, metal: 0.85, wear: 0, kind: Kind.brushed };
/** Bare worked steel: the guide tube, the bolt, the pins. */
export const STEEL_RAW: Finish = { color: 0x9aa1aa, rough: 0.3, metal: 0.95, wear: 0, kind: Kind.brushed };
export const BARREL: Finish = { color: 0x2a2d32, rough: 0.33, metal: 0.9, wear: 0, heat: 1, kind: Kind.brushed };
/** The red-brown plastic of the magazines. */
export const PLUM: Finish = { color: 0x4d3028, rough: 0.4, metal: 0.04, wear: 0 };
export const PLUM_DARK: Finish = { ...PLUM, color: 0x37231e, rough: 0.5 };
export const BLACK = F.black;

/**
 * A closed outline given by the points of its right half, bottom to top, mirrored to the left, every corner rounded by its own
 * radius. Always the same number of points for the same number of corners, so any two can be lofted into each other.
 */
export function rounded(half: readonly (readonly [x: number, y: number, r?: number])[], radius = 0.003): V2[] {
  const all = [...half, ...[...half].reverse().map(([x, y, r]) => [-x, y, r] as const)];
  return all.flatMap((p, i): V2[] => {
    const r = p[2] ?? radius;
    const end = (q: readonly [number, number, number?]): V2 => {
      const k = Math.min(0.46, r / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1));
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    const a = end(all[(i + all.length - 1) % all.length]!);
    const b = end(all[(i + 1) % all.length]!);
    return [0, 1 / 3, 2 / 3, 1].map((t): V2 => [
      a[0] * (1 - t) ** 2 + p[0] * 2 * t * (1 - t) + b[0] * t * t,
      a[1] * (1 - t) ** 2 + p[1] * 2 * t * (1 - t) + b[1] * t * t,
    ]);
  });
}

/** A smooth value at `z` through a table of [z, value...] rows, in the table's own order. Column 0 is z. */
export function along(rows: readonly (readonly number[])[], z: number, column: number): number {
  const up = rows[0]![0]! < rows[rows.length - 1]![0]!;
  let i = 0;
  while (i < rows.length - 2 && (up ? z > rows[i + 1]![0]! : z < rows[i + 1]![0]!)) i++;
  const at = (k: number): number => rows[Math.min(rows.length - 1, Math.max(0, k))]![column]!;
  const t = Math.min(1, Math.max(0, (z - rows[i]![0]!) / (rows[i + 1]![0]! - rows[i]![0]!)));
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

/** `n` steps from `a` to `b`, both included. */
export const steps = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
