/** Head-local tooth centres, in metres relative to the upper dental arch on a unit rig.
 * The mesh, contact test and loose jaw all use the same ordering. */
export const ROW = 14;
export const ROW_MASK = (1 << ROW) - 1;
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
