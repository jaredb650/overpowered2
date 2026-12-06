/**
 * The katana's guard (right click held past the stab, `windup` in the rig) and the reaction to a blocked shot (`a.parry`,
 * started by Rig.swing('block') or Rig.deflect). Split from sword.ts with no change in behaviour; swordClip.ts plays every
 * other move. A deflected shot's cut point arrives in `a.deflect` (n goes up by one per shot).
 *
 * Poses are the sword's position in view space, then Euler X, Y, Z, as in swordClip.ts.
 */
import { clamp } from '../../../core/math';
import { outBack, outCubic, seg } from '../curves';
import type { Anim } from '../def';

type Pose = readonly [number, number, number, number, number, number];

/** The guard: across the body. */
export const COCK: Pose = [0.3, -0.13, -0.4, 0.5, -0.5, -0.95];
/** Where a blocked shot knocks the blade. */
export const PARRY: Pose = [0.08, -0.14, -0.44, 0.72, 0.42, -1.25];

function mix(out: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, t: number): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]! + (b[i]! - a[i]!) * t;
}

/**
 * The `windup` move: across the body while the button is held, and home to `rest` again when it is let go. `cur` is the
 * sword's pose, written in place; `from` is where the move started.
 */
export function guardClip(a: Anim, cur: Float64Array, from: Float64Array, rest: Pose): void {
  const p = a.swingP;
  if (a.charge > 0) mix(cur, from, COCK, outCubic(clamp(p * 1.6)));
  else mix(cur, cur, rest, 1 - Math.exp(-16 * a.dt));
}

/** A blocked shot rides on top of whatever the guard is doing: snap across the body, ring, and settle. */
export function blockOverlay(a: Anim, cur: Float64Array): void {
  if (a.parry < 0) return;
  const k = outBack(seg(a.parry, 0, 0.3)) * (1 - seg(a.parry, 0.45, 1));
  for (let i = 0; i < 6; i++) cur[i] = cur[i]! + (PARRY[i]! - cur[i]!) * k * 0.85;
  cur[3] = cur[3]! + Math.sin(a.parry * 40) * 0.02 * (1 - a.parry);
}
