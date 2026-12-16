import { Matrix4, Vector3, type Object3D } from 'three';
import type { MaterialCuts } from './cutField';
import { BODY_X, BODY_Y, BODY_Z, HEAD_REGION, type VolumeShape } from './volumeShape';

const inverse = new Matrix4();
const center = new Vector3(), normal = new Vector3(), slip = new Vector3();
const start = { bone: -1, cx: 0, cy: 0, cz: 0 };
const weights = new Float32Array(BODY_X * BODY_Y * BODY_Z);

/** A collider is slightly smaller than the fitted surface. Project a
 * footprint onto the rows carried by the contacting bone. Other rows
 * receive force through the existing pressure and shear links, never by
 * sharing a world-space radius through a bent elbow or a divided cell.
 * The caller consumes this scratch immediately, before any other query. */
export function footprint(s: VolumeShape, cuts: MaterialCuts | undefined, bone: number, joint: Object3D,
    bind: Vector3, point: Vector3, inward: Vector3, drag: Vector3): boolean {
  inverse.copy(joint.matrixWorld).invert();
  center.copy(point).applyMatrix4(inverse).add(bind);
  normal.copy(inward).transformDirection(inverse);
  if (!(normal.lengthSq() > 0.99)) return false;
  slip.copy(drag).transformDirection(inverse);
  slip.addScaledVector(normal, -slip.dot(normal)).multiplyScalar(Math.min(1, drag.length()));
  start.bone = bone;
  start.cx = center.x;
  start.cy = center.y;
  start.cz = center.z;
  const width = s.x * s.z;
  const radius = Math.max((!s.region ? 0.18 : 0.115) * s.scale, 1.16 / s.invHeight);
  const depth = (!s.region ? 0.114 : 0.072) * s.scale;
  const p = s.positions;
  let peak = 0;
  for (let j = 0; j < s.y; j++) {
    if (s.bones[j] !== bone) continue;
    for (let i = j * width; i < (j + 1) * width; i++) {
      const n = 3 * i;
      const x = p[n] - center.x, y = p[n + 1] - center.y, z = p[n + 2] - center.z;
      const d = x * normal.x + y * normal.y + z * normal.z;
      // The force falls off rapidly behind the surface. Material already
      // poking into the support can share the press over a wider plane.
      const plane = d / (d > 0 ? depth : depth * 1.45);
      const falloff = 1 - plane * plane - (x * x + y * y + z * z - d * d) / (radius * radius);
      const w = falloff > 0 && !cuts?.crosses(start, p[n], p[n + 1], p[n + 2]) ? falloff : 0;
      weights[i] = w;
      peak = Math.max(peak, w);
    }
  }
  return peak > 0.06;
}

/** Initial compression plus a bounded velocity in the same material
 * frame. Centre, rim and far side then recover on the common 120 Hz
 * solver. Support and fracture history are read-only here. */
export function compress(s: VolumeShape, bone: number, u: Float32Array, v: Float32Array, load: number): void {
  const strength = Math.min(1, load) * s.scale * (s.region === HEAD_REGION ? 0.004 : 0.007);
  const width = s.x * s.z;
  for (let j = 0; j < s.y; j++) {
    if (s.bones[j] !== bone) continue;
    for (let i = j * width; i < (j + 1) * width; i++) {
      const n = 4 * i, support = u[n + 3];
      if (!weights[i] || !support) continue;
      const amplitude = strength * weights[i] * (1 + (1 - support) * 0.52);
      for (let axis = 0; axis < 3; axis++) {
        const a = amplitude * (normal.getComponent(axis) + 0.56 * slip.getComponent(axis));
        u[n + axis] += a;
        v[n + axis] += a * 0.78;
      }
      cap(u, n, 0.018 * s.scale);
      cap(v, n, 0.009 * s.scale);
    }
  }
}

/** A supported body integrates one moving footprint on the same clock as
 * its springs. The force expires after one measured sample interval and
 * never follows a saved or separated body. */
export class SupportLoad {
  region = -1;
  private through = -Infinity;
  private readonly velocity = new Vector3();
  private readonly mask = new Float32Array(weights.length);

  set(s: VolumeShape, bone: number, now: number, seconds: number, speed: number, step: number): void {
    this.region = s.region;
    this.through = now + Math.min(0.05, seconds);
    this.velocity.copy(normal).addScaledVector(slip, 0.56)
      .multiplyScalar(0.62 * Math.min(38, speed / seconds) * step * step);
    const width = s.x * s.z;
    for (let j = 0; j < s.y; j++) {
      const on = s.bones[j] === bone;
      for (let i = j * width; i < (j + 1) * width; i++) this.mask[i] = on ? weights[i] : 0;
    }
  }

  apply(time: number, s: VolumeShape, u: Float32Array, v: Float32Array): void {
    if (time > this.through + 1e-8) { this.region = -1; return; }
    for (let n = 0; n < u.length; n += 4) {
      const w = this.mask[n >> 2], support = u[n + 3];
      if (!w || !support) continue;
      const a = w * (1 + (1 - support) * 0.52);
      for (let i = 0; i < 3; i++) v[n + i] = v[n + i] * (1 - 0.11 * w) + a * this.velocity.getComponent(i);
      cap(v, n, 0.009 * s.scale);
    }
  }
}

export function cap(a: Float32Array, n: number, maximum: number): void {
  const sq = a[n] ** 2 + a[n + 1] ** 2 + a[n + 2] ** 2;
  if (sq <= maximum * maximum) return;
  const factor = maximum / Math.sqrt(sq);
  a[n] *= factor;
  a[n + 1] *= factor;
  a[n + 2] *= factor;
}
