import { Quaternion, Vector3 } from 'three';
import type { SectionCuts } from './cutField';
import { CUBE, projectVolume, volume6 } from './tetra';
import type { VolumeShape } from './volumeShape';
import { cap } from './volumeContact';

/** Shared, fitted once for each torso. Only the positions and velocities
 * in VolumeState belong to a character. Scratch expires at the end of a
 * fixed step, including on a live transfer. */
class Interior {
  readonly corners: Uint16Array;
  readonly rest: Float64Array;
  readonly alpha: Float64Array;
  readonly point: Float64Array;
  readonly before: Float64Array;
  readonly awake: Uint8Array;
  readonly released: Uint8Array;
  readonly turn: Quaternion[];
  readonly back: Quaternion[];

  constructor(s: VolumeShape) {
    const cells = s.corners.length / 32;
    this.point = new Float64Array(s.positions.length);
    this.before = new Float64Array(s.positions.length);
    this.awake = new Uint8Array(s.anchoring.length);
    this.released = new Uint8Array(s.anchoring.length);
    this.turn = Array.from({ length: s.y }, () => new Quaternion());
    this.back = Array.from({ length: s.y }, () => new Quaternion());
    const ids = this.corners = new Uint16Array(cells * 24);
    this.rest = new Float64Array(cells * 6);
    this.alpha = new Float64Array(cells * 6);
    for (let cell = 0; cell < cells; cell++) {
      for (let i = 0; i < 24; i++) ids[cell * 24 + i] = 3 * (s.corners[cell * 32 + 4 * CUBE[i]] >> 2);
      for (let i = cell * 24; i < cell * 24 + 24; i += 4) {
        const vol = volume6(s.positions, ids[i], ids[i+1], ids[i+2], ids[i+3]);
        this.rest[i >> 2] = vol;
        // Compliance of the determinant constraint scales as length⁴.
        this.alpha[i >> 2] = 24 * Math.abs(vol * Math.cbrt(vol));
      }
    }
  }
}

const fitted = new WeakMap<VolumeShape, Interior>();
const displacement = new Vector3();
const MASS = 0.23; // soft mass relative to its supporting frame node

/** One fixed 120 Hz step. Predict in a common torso frame, then project
 * the connected tetrahedra and return the reaction to the outer grid.
 * Pose itself is never interpreted as strain. */
export function pressMounted(s: VolumeShape, motion: Float32Array, frame: Float32Array, velocity: Float32Array,
    cuts?: SectionCuts, lowerToUpper?: readonly Quaternion[]): void {
  let fit = fitted.get(s);
  if (!fit) { fit = new Interior(s); fitted.set(s, fit); }
  const { before, point, awake, released, turn, back, corners, rest, alpha } = fit;
  const width = s.x * s.z;
  const threshold = (0.000024 * s.scale) ** 2;
  // The soft attachment yields along the finite stroke before the
  // denser frame finishes separating. A loose mass here must not pull
  // the banks back together or slow their travelling separation.
  released.fill(0);
  if (cuts) for (let i = 0; i < cuts.pressure.length; i++) {
    if (!cuts.scored?.[i] && cuts.pressure[i] < 255) continue;
    for (let k = i*32; k < i*32+32; k += 4) released[s.corners[k] >> 2] = 1;
  }
  let any = false;
  for (let row = s.y - 1; row >= 0; row--) {
    const q = turn[row];
    if (row === s.y - 1) q.identity();
    else {
      q.copy(turn[row + 1]);
      if (lowerToUpper && s.bones[row] !== s.bones[row + 1]) q.multiply(lowerToUpper[row + 1]);
    }
    back[row].copy(q).invert();
    for (let n = row * width; n < (row + 1) * width; n++) {
      const i = 4*n, j = 6*n, k = 3*n, support = frame[i+3];
      if (!support) {
        motion.fill(0, j, j + 6);
        awake[n] = 0;
        continue;
      }
      // Exchange the spring and relative drag impulses. The smaller
      // ambient damping accounts for losses further inside the tissue.
      const spring = 0.058 + 0.061 * support;
      for (let axis = 0; axis < 3; axis++) {
        const v = motion[j+3+axis];
        const impulse = (frame[i+axis] - motion[j+axis]) * spring + 0.066 * (velocity[i+axis] - v);
        motion[j+3+axis] = v * 0.917 + impulse;
        if (!released[n]) velocity[i+axis] -= MASS * impulse;
      }
      displacement.set(motion[j] + motion[j+3], motion[j+1] + motion[j+4], motion[j+2] + motion[j+5]);
      awake[n] = +(displacement.lengthSq() > threshold);
      any ||= !!awake[n];
      if (lowerToUpper) displacement.applyQuaternion(q);
      point[k] = s.positions[k] + displacement.x;
      point[k+1] = s.positions[k+1] + displacement.y;
      point[k+2] = s.positions[k+2] + displacement.z;
    }
  }
  if (any) {
    before.set(point);
    for (let cell = 0, at = 0; at < corners.length; cell++, at += 24) {
      const loss = cuts ? cuts.pressure[cell] : 0;
      if (loss === 255 || cuts?.scored?.[cell]) continue;
      let active = 0, strength = 1;
      for (let i = cell * 32; i < cell * 32 + 32; i += 4) {
        const top = s.corners[i];
        active |= awake[top >> 2];
        strength = Math.min(strength, frame[top+3]);
      }
      if (!active || !strength) continue;
      // Once an edge separates, a diagonal must not reconnect it across
      // a partial slit while the rest of the pressure cell still holds.
      if (cuts) {
        for (let i = cell * 12; i < cell * 12 + 12; i++) {
          if (cuts.edge[s.cellEdges[i]] === 255) { strength = 0; break; }
        }
        if (!strength) continue;
      }
      const soft = 1 / (strength * (1 - loss / 255));
      for (let t = at; t < at + 24; t += 4) {
        projectVolume(point, corners[t], corners[t+1], corners[t+2], corners[t+3], rest[t >> 2], alpha[t >> 2] * soft);
      }
    }
  }
  const limit = 0.012 * s.scale;
  for (let n = 0; n < awake.length; n++) {
    const i = 4*n, j = 6*n, k = 3*n;
    if (!frame[i+3]) continue;
    if (any) {
      displacement.set(point[k] - before[k], point[k+1] - before[k+1], point[k+2] - before[k+2]);
      if (lowerToUpper) displacement.applyQuaternion(back[Math.floor(n / width)]);
      motion[j+3] += displacement.x;
      motion[j+4] += displacement.y;
      motion[j+5] += displacement.z;
    }
    cap(motion, j + 3, 0.009 * s.scale);
    motion[j] += motion[j+3];
    motion[j+1] += motion[j+4];
    motion[j+2] += motion[j+5];
    const x = motion[j] - frame[i], y = motion[j+1] - frame[i+1], z = motion[j+2] - frame[i+2];
    const r2 = x*x + y*y + z*z;
    if (r2 <= limit*limit) continue;
    const pull = limit / Math.sqrt(r2);
    const outward = x*(motion[j+3] - velocity[i]) + y*(motion[j+4] - velocity[i+1]) + z*(motion[j+5] - velocity[i+2]);
    const mass = released[n] ? 0 : MASS;
    const brake = Math.max(0, outward) / (r2 * (1 + mass));
    motion[j] = frame[i] + x*pull;
    motion[j+1] = frame[i+1] + y*pull;
    motion[j+2] = frame[i+2] + z*pull;
    motion[j+3] -= brake*x;
    motion[j+4] -= brake*y;
    motion[j+5] -= brake*z;
    velocity[i] += mass*brake*x;
    velocity[i+1] += mass*brake*y;
    velocity[i+2] += mass*brake*z;
  }
}
