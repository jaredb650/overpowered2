import * as THREE from 'three';
import { clamp } from '../../../core/math';

type Pose = ArrayLike<number>;
const rotation = new THREE.Euler();
const q = new THREE.Quaternion();
const qRef = new THREE.Quaternion();
const sample = new Float64Array(7);

// Keep adjacent quaternions in the same hemisphere. The track can roll through ±π
// without either hand taking the long way round between two keys.
function key(pose: Pose, near?: Float64Array, out: Float64Array = new Float64Array(7)): Float64Array {
  out[0] = pose[0]!;
  out[1] = pose[1]!;
  out[2] = pose[2]!;
  q.setFromEuler(rotation.set(pose[3]!, pose[4]!, pose[5]!));
  const sign = near && q.dot(qRef.fromArray(near, 3)) < 0 ? -1 : 1;
  out[3] = sign * q.x;
  out[4] = sign * q.y;
  out[5] = sign * q.z;
  out[6] = sign * q.w;
  return out;
}

/**
 * Nonuniform cubic through view-space hilt positions and unit quaternions.
 * Keys are built once. The first tangent comes from the last two rendered poses,
 * even when a buffered attack cuts the previous arc short.
 */
export class ClaymoreMotion {
  private readonly times = [0];
  private readonly keys: Float64Array[] = [new Float64Array(7)];
  private readonly previous = new Float64Array(7);
  private entry = 0;

  constructor(...points: [number, Pose][]) {
    for (const [t, pose] of points) {
      this.times.push(t);
      this.keys.push(key(pose, this.keys.at(-1)));
    }
  }

  begin(from: Pose, prev: Pose, dt: number, duration: number): void {
    const start = key(from, this.keys[1], this.keys[0]);
    const prevKey = key(prev, start, this.previous);
    // Bound extrapolation after a deflect snap or a single very short frame.
    const distance = Math.hypot(start[0]! - prevKey[0]!, start[1]! - prevKey[1]!, start[2]! - prevKey[2]!);
    const turn = q.fromArray(start, 3).angleTo(qRef.fromArray(prevKey, 3));
    this.entry = dt > 0 ? Math.min(this.times[1]! * duration / dt, 0.64 / Math.max(distance, 0.001), 2.8 / Math.max(turn, 0.001)) : 0;
  }

  sample(out: Float64Array, t: number): void {
    const times = this.times, keys = this.keys;
    let i = 0;
    while (i < times.length - 2 && t > times[i + 1]!) i++;
    const a = keys[i]!, b = keys[i + 1]!, prev = keys[i - 1], next = keys[i + 2];
    const span = times[i + 1]! - times[i]!;
    const u = clamp((t - times[i]!) / span);
    const w = u * u * (3 - 2 * u);
    const left = u * (1 - u) ** 2 * (prev ? span / (times[i + 1]! - times[i - 1]!) : this.entry);
    const right = next ? u * u * (1 - u) * span / (times[i + 2]! - times[i]!) : 0;
    for (let j = 0; j < 7; j++) {
      const incoming = prev ? b[j]! - prev[j]! : a[j]! - this.previous[j]!;
      sample[j] = a[j]! + (b[j]! - a[j]!) * w + incoming * left - (next ? next[j]! - a[j]! : 0) * right;
    }
    rotation.setFromQuaternion(q.fromArray(sample, 3).normalize());
    out[0] = sample[0]!;
    out[1] = sample[1]!;
    out[2] = sample[2]!;
    out[3] = rotation.x;
    out[4] = rotation.y;
    out[5] = rotation.z;
  }
}
