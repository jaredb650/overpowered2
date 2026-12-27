import { MOVE } from '../../player/tuning';
import { isLow } from '../pose';
import type { RemotePlayer } from '../remote';
import type { Vec } from './wire';

/** A pose can arrive just before an attack, while the rendered body is still at spawn or
 * behind a dash. Check both the shot and its damage against the newest received position. */
export function attackEye(remote: RemotePlayer): Vec {
  const pose = remote.buffer?.latest?.()?.pose;
  if (pose) {
    const [x, y, z] = pose.position;
    const height = pose.move === 'downed' ? 0.4 : pose.move === 'slide' ? MOVE.eyeSlide
      : isLow(pose.move) ? MOVE.eyeCrouch : MOVE.eyeStand;
    return [x, y + height, z];
  }
  const p = remote.char.root.position, eye = remote.eye;
  const aligned = eye && Math.abs(eye.x - p.x) < 0.05 && Math.abs(eye.z - p.z) < 0.05 && eye.y > p.y + 0.1;
  return [p.x, aligned ? eye.y : p.y + MOVE.eyeStand, p.z];
}
