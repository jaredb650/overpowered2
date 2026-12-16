import type { SolidPose } from './solidMotion';
import type { Vector3 } from 'three';

/** One point relative to the current fitted geometry. A far snapshot only
 * needs the bend. A live handoff to a detached chain also carries velocity. */
export function takeBend(out: Int16Array, at: number, point: Vector3, rest: Vector3, velocity?: Vector3): number {
  out[at++] = Math.round((point.x - rest.x) * 100000);
  out[at++] = Math.round((point.y - rest.y) * 100000);
  out[at++] = Math.round((point.z - rest.z) * 100000);
  if (velocity) {
    out[at++] = Math.round(velocity.x * 10000);
    out[at++] = Math.round(velocity.y * 10000);
    out[at++] = Math.round(velocity.z * 10000);
  }
  return at;
}

export function layBend(input: Int16Array, at: number, point: Vector3, rest: Vector3, velocity?: Vector3): number {
  point.set(rest.x + input[at++]! * 1e-5, rest.y + input[at++]! * 1e-5, rest.z + input[at++]! * 1e-5);
  if (velocity) velocity.fromArray(input, at).multiplyScalar(1e-4);
  return at + (velocity ? 3 : 0);
}

/** Offsets have the same order as the fitted spans. A changed fit cannot
 * apply a saved bend to a different bundle, even if the vertex counts match. */
export interface FoldPose {
  bone: number;
  slot: number;
  x: number;
  y: number;
  z: number;
  layout: string;
  points: Int16Array;
  /** Only present when a live branch takes a still-tearing strip. */
  seams?: Float32Array;
  solid?: SolidPose;
}
