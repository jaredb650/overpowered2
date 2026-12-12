import { Vector3 } from 'three';
import { inOut, seg } from '../../../weapons/viewmodels/curves';
import { smoothstep } from '../../../core/math';
import type { CamKey, KatanaTurn, SceneApi, VictimKey } from './scene';

/** The last part of the dive. The hands arrive while the feet are still descending.
 * Follow the body down, giving the shoulders time to fold before the eye passes them. */
export function landingHeight(start: number, height: number, t: number, contact: number): number {
  const strike = Math.min(start, Math.max(0.5, height - 1.09));
  if (t < contact) {
    const u = t / contact;
    return start + (strike - start) * u * (0.60 + 0.40 * u);
  }
  return strike * (1 - smoothstep(contact, contact + 0.225, t));
}

export function landingPitch(start: number, tilt: number, glide: number, t: number, contact: number, end: number): number {
  // Give a player looking level longer to turn down than one already tracking the target.
  const down = Math.min(glide, smoothstep(0, Math.min(0.14, Math.abs(start + 1.26) * 0.12 + 0.04), t));
  return (start + (-1.26 - start) * down + tilt) * (1 - smoothstep(contact + 0.14, end, t));
}

/** Wind opposite the blow, follow it a few degrees, dip at the knees on landing. */
export function landingCamera(contact: number, length: number, turn: number): readonly CamKey[] {
  return [
    { t: 0, yaw: 0, pitch: 0 },
    { t: contact - 0.09, yaw: -turn, pitch: 0 },
    { t: contact, yaw: turn, pitch: 0, drop: 0.025 },
    { t: contact + 0.08, yaw: turn * 1.35, pitch: -0.02, drop: 0.055 },
    { t: contact + 0.23, yaw: turn * 0.7, pitch: -0.04, drop: 0.32, hold: true },
    { t: length, yaw: 0, pitch: 0, drop: 0 },
  ];
}

/** Flinch upward, then fold at contact. Keep the hips where the dive found them. */
export function landingVictim(contact: number): readonly VictimKey[] {
  return [
    { t: 0, shape: { head: -0.16, bend: 0.02, hands: 1, x: 0.24, y: 0.10, z: 0.22, flare: 0.35 }, rate: 24 },
    { t: contact - 0.095, shape: { head: -0.36, bend: 0.03, hands: 1, x: 0.21, y: 0.38, z: 0.16, flare: 0.64 }, rate: 32 },
    { t: contact - 0.025, shape: { head: 0.08, bend: 0.13, drop: 0.09, hands: 1, x: 0.34, y: 0.16, z: 0.25, flare: 0.86 }, rate: 38 },
  ];
}

const guard = new Vector3();
const dir = new Vector3();
const edge = new Vector3();

/** Offset the hilt from the camera so the length of the blade reads during the swing.
 * Both arcs pass the centre of the view three quarters of the way through the cut. */
export function landingCut(
  api: SceneApi, t: number, start: number, stop: number, hold: number, hide: number,
  grip: KatanaTurn, plane: 'diagonal' | 'vertical',
): void {
  if (t >= hide) {
    api.katana.trail(false);
    return;
  }
  const arc = seg(t, start, stop);
  const recover = inOut(seg(t, hold, hide));
  const diagonal = plane === 'diagonal';
  const angle = ((diagonal ? 27 : 42) - 76 * arc * arc + 17 * recover) * Math.PI / 180;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  if (diagonal) {
    dir.set(0.94 * sin, 0.341 * sin, -cos);
    edge.set(-0.94 * cos, -0.341 * cos, -sin);
    guard.set(0.205, 0.025, -0.09);
  } else {
    dir.set(-0.2 * cos, sin, -0.98 * cos);
    edge.set(-0.2 * sin, -cos, -0.98 * sin);
    guard.set(0.16, -0.045, -0.09);
  }
  guard.addScaledVector(dir, 0.39);
  guard.y -= 0.50 * recover;
  api.katana.pose(guard, dir, edge, diagonal ? 'one' : 'two', grip);
  api.katana.trail(t >= start && t < stop + 0.03);
}
