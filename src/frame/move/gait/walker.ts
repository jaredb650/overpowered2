/** Standard reverse-jointed walker gait: exact default Frame parameters. */
import { Vector3 } from 'three';
import type { WalkerIntent } from '../../controller';
import { FRAME } from '../../data';
import type { GaitPlugin, MoveState } from './types';

export const WALKER_GAIT: GaitPlugin = {
  kind: 'walker',
  stepHeight: FRAME.body.step,
  minWalkY: FRAME.body.minWalkY,
};

const W = FRAME.walk;
// Offset the exponential so a full-speed change finishes in the same time as the
// old constant acceleration. Even a tiny input or release reaches its target exactly.
const LAUNCH_BIAS = W.forward / Math.expm1(W.launchRate * W.forward / W.accel);
const BRAKE_BIAS = W.forward / Math.expm1(W.brakeRate * W.forward / W.decel);

const wish = new Vector3();

type LegResponse = { accel: number; brake: number; air: number };

/** Shared by articulated legs. Keep the extra traction on the ground. */
export function walkLegs(s: MoveState, h: number, intent: WalkerIntent, response?: LegResponse): boolean {
  if (s.recover > 0) wish.set(0, 0, 0);
  else s.wish(intent, wish);
  const v = s.velocity;
  const dx = wish.x - v.x, dz = wish.z - v.z;
  const gap = Math.hypot(dx, dz);
  if (gap === 0) return true;
  const accel = response?.accel ?? 1, brake = response?.brake ?? 1;
  const now = Math.hypot(v.x, v.z), target = Math.hypot(wish.x, wish.z);
  const dot = v.x * wish.x + v.z * wish.z;
  let step: number;
  if (s.grounded) {
    const gaining = target > now;
    const rate = gaining ? W.launchRate * accel : W.brakeRate * brake;
    step = (gap + (gaining ? LAUNCH_BIAS : BRAKE_BIAS)) * (1 - Math.exp(-rate * h));
    if (target > 0) {
      // Brake against the old heading. Scale by the lateral share of the correction
      // so a sideways cut stays firm all the way through, even as the gap closes.
      const cut = dot < 0 ? 1 : Math.abs(dx * wish.z - dz * wish.x) / (gap * target);
      step = Math.max(step, W.decel * W.cut * brake * h * cut);
    }
  } else {
    // Standard and Hound jets assist turns. Other legs use their own thrust and braking.
    const control = s.jetting ? 1 : response?.air ?? W.air;
    const turning = !response && target > 0 && now > 0.2 && dot / Math.max(0.01, target * now) < 0.75;
    const gaining = target > now && (!response || dot >= 0);
    step = (turning ? W.decel * 1.38 : gaining ? W.accel * accel : W.decel * brake) * control * h;
  }
  if (gap <= step) {
    v.x = wish.x;
    v.z = wish.z;
  } else {
    v.x += dx * (step / gap);
    v.z += dz * (step / gap);
  }
  return true;
}
