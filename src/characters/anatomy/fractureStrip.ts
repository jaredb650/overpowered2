import type { BufferGeometry } from 'three';
import type { DamageCell } from './damageMemory';

type Sites = readonly Readonly<DamageCell>[];

export interface Strip {
  cell: DamageCell;
  hits: number;
  threshold: number;
  /** Three triangles, in order along the actual joined ends. */
  ids: number[];
}
export interface FittedStrips {
  geometry: BufferGeometry;
  strips: readonly Strip[];
}

// The source is captured by the wound planner *before* a synchronous
// rebuild. No event survives the contact that replaced the old geometry.
const fitted = new WeakMap<Sites, FittedStrips>();
export function fittedStrips(cells?: Sites): FittedStrips | undefined {
  return cells?.length ? fitted.get(cells) : undefined;
}

export function bindStrips(cells: Sites, geometry?: BufferGeometry, strips?: Strip[]): void {
  if (!strips?.length || !geometry) { fitted.delete(cells); return; }
  fitted.set(cells, { geometry, strips });
  // A returned actor can keep its empty sites array. Do not retain the
  // former patch buffers through that pool or clear a replacement fit.
  geometry.addEventListener('dispose', () => {
    if (fitted.get(cells)?.geometry === geometry) fitted.delete(cells);
  });
}

/** A refit, LOD switch, loss of visibility or slot eviction alone cannot
 * free a strip. The same cell must cross its resistance on this hit. */
export function brokenStrips(old: FittedStrips, cells: Sites, bone: number): Strip[] | undefined {
  const current = fitted.get(cells);
  if (old === current) return;
  let lost: Strip[] | undefined;
  for (const strip of old.strips) {
    const c = strip.cell;
    if (c.bone !== bone || c.hits !== strip.hits + 1 || !c.visible || c.slot < 0 ||
        c.fracture < strip.threshold + 0.25 * c.boneIntegrity || !cells.includes(c)) continue;
    // A wider opening can shift the representative contour. Prefer its
    // surviving connection to a second copy in flight.
    if (!current?.strips.some(s => s.cell === c)) (lost ??= []).push(strip);
  }
  return lost;
}
