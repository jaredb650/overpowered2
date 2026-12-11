import * as THREE from 'three';

const rotation = new THREE.Euler();
const start = new THREE.Quaternion();
const end = new THREE.Quaternion();

/**
 * Free travel between two grips, outside the constrained part of a cut. The elbows carry the hands
 * on an arc, with the turn of the wrists trailing them. Lift and depth are metres at the midpoint,
 * lag is a fraction of the turn. Use an eased weight so both velocities vanish at the endpoints.
 * Short transfers taper to nothing when a chain already placed the hands at the next key.
 */
export function carryPose(
  out: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, u: number,
  lift = 0, depth = 0, lag = 0,
): void {
  const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!, dz = b[2]! - a[2]!;
  const arc = 4 * u * (1 - u);
  const bend = arc * Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / 0.32);
  out[0] = a[0]! + dx * u;
  out[1] = a[1]! + dy * u + lift * bend;
  out[2] = a[2]! + dz * u + depth * bend;
  start.setFromEuler(rotation.set(a[3]!, a[4]!, a[5]!));
  end.setFromEuler(rotation.set(b[3]!, b[4]!, b[5]!));
  rotation.setFromQuaternion(start.slerp(end, u - lag * arc));
  out[3] = rotation.x;
  out[4] = rotation.y;
  out[5] = rotation.z;
}
