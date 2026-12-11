import { hold, inOut, inQuad, seg } from '../curves';
import type { Anim } from '../def';
import { HANDS } from '../poses';

/** Damped impulse. Displacement starts at contact, peaks a few frames later, then rebounds once.
 * Sample from clip time so a skipped frame or cancelled clip can't leave spring state behind. */
export function impact(p: number, contact: number, duration: number): number {
  const t = seg(p, contact, contact + duration);
  return 2 * Math.sin(2 * Math.PI * t) * Math.exp(-3.8 * t) * (1 - t * t);
}

/** Keep the wrist on the same socket through the whole arc, including the turnaround below frame. */
export function rifleSwap(a: Anim, grab: number, out: number, low: number, rise: number, seat: number, sweep: number): void {
  const p = a.reload;
  const draw = inOut(seg(p, out, low));
  const turn = inOut(seg(p, low, rise));
  moveMagazine(a, rise, seat, sweep, draw, turn);
  if (low < p && p < rise) a.parts.mag!.visible = false;
  if (turn > 0.5) a.parts.magRound!.visible = true;

  const h = a.left;
  h.to('magHold', inOut(seg(p, grab, out)));
  h.shape(HANDS.cup, hold(p, grab, out, seat + 0.02, seat + 0.09));
}

/** The inbound path is shared. A free drop leaves the hand available for the entire approach. */
export function moveMagazine(a: Anim, rise: number, seat: number, sweep: number, draw = 1, turn = 1): void {
  const mag = a.parts.mag!;
  const lift = seg(a.reload, rise, seat);
  // Brake the rising hand before the final short push. Let the wrist trail the vertical motion.
  const away = draw * (1 - 0.84 * inOut(seg(lift, 0, 0.76)) - 0.16 * inQuad(lift));
  const arc = inOut(seg(away, 0.105, 0.9));
  mag.position.y -= 0.415 * away;
  mag.position.z += (0.026 + 0.038 * turn) * arc;
  mag.position.x -= (0.042 + (sweep - 0.042) * turn) * arc;
  mag.rotation.z += (0.08 - 0.26 * turn) * arc;
  mag.rotation.x -= 0.23 * arc;
  mag.rotation.y += (0.44 * turn - 0.14) * arc;
}
