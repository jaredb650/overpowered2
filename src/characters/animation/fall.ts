import type { Vector3 } from 'three';
import { clamp } from '../../core/math';
import { isLegRegion, type GoreRegion } from '../rig';

/** An upright collapse, expressed in actor space. The physics drive and the
 * animation share this choice. No random draw or second momentum source. */
export interface FallPose {
  side: number;
  turn: number;
  pitch: number;
  sink: number;
  forward: number;
}

export function fallPose(region: GoreRegion, across: number, direction: Vector3, motion: Vector3,
  yaw: number, weakLeg: number): FallPose {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const dx = direction.x * c - direction.z * s, dz = direction.x * s + direction.z * c;
  const low = region === 'abdomen' || isLegRegion(region);
  const x = clamp(across, -1, 1);
  // A running character carries across the contact. Stationary, the loaded
  // knee and the actual side of the wound decide which shoulder goes down.
  const carry = clamp((motion.x * c - motion.z * s) * 0.3, -1, 1);
  const forward = clamp(dz * 0.82 + (motion.x * s + motion.z * c) * 0.28, -1, 1);
  const into = (low ? 0.7 : 0.32) * weakLeg + 0.58 * x + dx * 0.54 + carry * 0.72;
  const side = Math.abs(into) < 0.2 ? weakLeg * 0.32 : clamp(into, -1, 1);
  return {
    side,
    forward,
    turn: clamp(dx * 0.21 - x * dz * 0.49 - carry * 0.23, -0.55, 0.55),
    pitch: low ? 0.47 : forward * 0.36,
    sink: low ? 0.092 : 0.027 + 0.028 * Math.abs(side),
  };
}

declare module '../../core/contracts' {
  interface CharacterAnimation {
    /** Only for a normal deathStumble. A scripted pose can decline the transition. */
    beginFall?(pose: FallPose): boolean;
  }
}
