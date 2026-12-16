import { Vector3 as V } from 'three';
import type { DamageCell } from './damageMemory';
import { TEAR_STEP, type WoundSpec } from './wounds';

// The two bands share the twenty directions already measured by the skin
// fitter. The masks use material coordinates and never follow a shader slot.
export const SECTORS = 20;
export const ALL_SECTORS = (1 << SECTORS) - 1;
export const rimPhase = (x: number, y: number, z: number) => x * 41.7 + y * 17.23 + z * 69.1;
export function sampleRim(phase: number, i: number): number {
  const v = Math.sin(phase * 19 + i * 47.31) * 794.73;
  return v - Math.floor(v);
}
export const rimAngle = (phase: number, i: number) =>
  phase + (i + 0.68 * sampleRim(phase, i % SECTORS)) * 2 * Math.PI / SECTORS;

const normal = new V(), right = new V(), up = new V(), radial = new V();
const point = new V(), half = new V(), axis = new V(), offset = new V();

/** Distance to a finite stroke, in the plane normal to its penetration.
 * Test the two radial bands independently. A surface cut cannot remove
 * the deep lip of another opening on the back of the same joint. */
function intersects(w: WoundSpec, r: number, depth: number, width: number, inv: number): boolean {
  point.copy(offset).addScaledVector(radial, r).addScaledVector(normal, -depth);
  point.addScaledVector(half, -Math.max(-1, Math.min(1, point.dot(half) * inv)));
  const along = point.dot(axis);
  if (along < -width || along > w.depth + width) return false;
  return point.lengthSq() - along*along < width*width;
}

/** Spend a local hit on the already missing material. A grazing return
 * nicks its own side of the opening. A new, overlapping entrance and a
 * travelling cut can both take a bite out of an older patch. */
export function partSolids(cells: readonly DamageCell[], struck: DamageCell, w: WoundSpec, sweep: boolean,
    travel?: V): boolean {
  if (!sweep && !struck.surface) return false;
  let changed = false;
  axis.set(w.nx, w.ny, w.nz).normalize();
  half.set(w.hx, w.hy, w.hz);
  const reach = sweep ? half.length() : 0;
  const inv = reach > 1e-6 ? 1 / (reach * reach) : 0;
  for (const c of cells) {
    if (!c.surface || !c.tear || !c.visible || c.bone !== struck.bone || !(c.regions & w.regions)) continue;
    const r = c.radius + c.tear * TEAR_STEP;
    offset.set(c.cx - w.cx, c.cy - w.cy, c.cz - w.cz);
    if (offset.lengthSq() > (reach + r + w.radius + 0.021) ** 2) continue;
    normal.set(-c.nx, -c.ny, -c.nz).normalize();
    if (!sweep && normal.dot(axis) > -0.55) continue;
    right.set(0, 1, 0);
    if (Math.abs(normal.y) >= 0.9) right.set(1, 0, 0);
    right.crossVectors(normal, right).normalize();
    up.crossVectors(normal, right);
    const phase = rimPhase(c.cx, c.cy, c.cz);
    let inner = c.chips ?? 0, outer = c.undercut ?? 0;
    for (let i = 0; i < SECTORS; i++) {
      const bit = 1 << i;
      if (inner & outer & bit) continue;
      const a = (rimAngle(phase, i) + rimAngle(phase, i + 1)) * 0.5;
      radial.copy(right).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      if (struck !== c) {
        const width = w.radius * (sweep ? 0.76 : 0.94) + Math.min(0.004, r * 0.11);
        if (intersects(w, r * 0.61, 0.011, width, inv)) inner |= bit;
        if (intersects(w, r * 0.92, 0.008, width, inv)) outer |= bit;
        continue;
      }
      const side = -offset.dot(radial) / Math.max(0.01, r) + (travel ? travel.dot(radial) * 0.43 : 0);
      const work = Math.max(0, c.loss - 1.5) / 5.55;
      const local = Math.max(-0.09, Math.min(0.54, side)) + work;
      // Distinct strengths let a tongue remain attached sideways after
      // its base tears. Neither band grows back after another direction wins.
      if (0.12 + 0.84 * local > sampleRim(phase, 167 + i)) inner |= bit;
      if (0.025 + 0.57 * local > sampleRim(phase, 239 + i)) outer |= bit;
    }
    if (inner !== (c.chips ?? 0)) { c.chips = inner; changed = true; }
    if (outer !== (c.undercut ?? 0)) { c.undercut = outer; changed = true; }
  }
  return changed;
}

/** Keep inner material only if it can reach an anchored outer block
 * through a shared face. A point or edge contact alone cannot carry it. */
export function connectedLip(outer: number, inner: number): number {
  let held = outer & inner;
  while (held) {
    const left = (held << 1) | (held >>> (SECTORS - 1));
    const right = (held >>> 1) | ((held & 1) << (SECTORS - 1));
    const next = (left | held | right) & inner;
    if (next === held) break;
    held = next;
  }
  return held;
}
