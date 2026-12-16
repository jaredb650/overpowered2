/** Head-local tooth centres, in metres relative to the upper dental arch on a unit rig.
 * The mesh, contact test and loose jaw all use the same ordering. */
export const ROW = 14;
export const ROW_MASK = (1 << ROW) - 1;
/** Rotation already fitted into the lower arch's aFibre.xy in build.ts. */
export const GAPE = 0.32;

/** Transient rotations on the seated anatomy. Eye pairs are tangents of
 * half angles, in the head's horizontal and vertical directions. */
export interface FacePose {
  jaw: number;
  left: { x: number; y: number };
  right: { x: number; y: number };
}

// The ten spare bits above each 14-bit tooth mask fit exactly even on a
// completely stripped row. Zero means use the authored pose. Never carry a
// transient rotation through a pool, far bake or split as permanent damage.
export const JAW_UNIT = 4096;
export const EYE_UNIT = 64;
function tilt(x: number, y: number): number {
  return (Math.round(x * EYE_UNIT) & 31) | ((Math.round(y * EYE_UNIT) & 31) << 5);
}
export function writeFacePose(data: Float32Array, at: number, pose?: FacePose): boolean {
  const jaw = (data[at]! & ROW_MASK) | (pose ? Math.round(Math.tan(pose.jaw * 0.5) * JAW_UNIT) << ROW : 0);
  const left = (data[at + 2]! & ROW_MASK) | (pose ? tilt(pose.left.x, pose.left.y) << ROW : 0);
  const right = (data[at + 3]! & ROW_MASK) | (pose ? tilt(pose.right.x, pose.right.y) << ROW : 0);
  if (jaw === data[at] && left === data[at + 2] && right === data[at + 3]) return false;
  data[at] = jaw;
  data[at + 2] = left;
  data[at + 3] = right;
  return true;
}
export const TEETH = Array.from({ length: ROW * 2 }, (_, id) => {
  const lower = id >= ROW, slot = id % ROW;
  const u = -0.93 + 1.86 * slot / (ROW - 1);
  const a = u * 1.4;
  const w = (lower ? 0.0275 : 0.03) / Math.sin(1.4);
  const d = (lower ? 0.037 : 0.04) / (1 - Math.cos(1.4));
  const root = lower ? -0.0215 : 0.005, tip = lower ? -0.0105 : -0.0075;
  return {
    id, slot, lower, u, root, tip,
    x: w * Math.sin(a), y: (root + tip) / 2, z: d * (Math.cos(a) - 1) - (lower ? 0.0035 : 0),
    dx: w * Math.cos(a), dz: -d * Math.sin(a),
  };
});

/** A detached jaw has one spare float per instance. Fourteen base-three digits
 * (whole, chipped, missing) fit exactly in a float32, even at the last molar. */
export function jawDentition(missing: number, chipped: number): number {
  let state = 0;
  for (let i = ROW; i < 2 * ROW; i++) {
    const bit = 1 << i;
    state += (missing & bit ? 2 : chipped & bit ? 1 : 0) * 3 ** (i - ROW);
  }
  return state;
}
