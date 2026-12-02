/**
 * The plan as cells. Turns the carves of plan.ts into a grid, merges cells into as few boxes as will cover them, and finds
 * every face where something stands above a floor.
 */
import { CARVES, CELL, type Floor, LV, MASS_H, MASS_HEIGHTS, type MassLook, type Rect, SANDGLASS_BOUNDS, SLATE } from './plan';

export const NX = (SANDGLASS_BOUNDS.x1 - SANDGLASS_BOUNDS.x0) / CELL;
export const NZ = (SANDGLASS_BOUNDS.z1 - SANDGLASS_BOUNDS.z0) / CELL;

const FLOOR_Y: Record<Floor, number> = { low: LV.low, ground: LV.ground, high: LV.high };

export interface Cell {
  /** Null for a building mass. */
  floor: Floor | null;
  /** Height of whatever is here: the floor, or the roof of the mass. */
  top: number;
  look: MassLook;
}

const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;

function build(): Cell[] {
  const cells: Cell[] = [];
  for (let iz = 0; iz < NZ; iz++) {
    for (let ix = 0; ix < NX; ix++) {
      const x = SANDGLASS_BOUNDS.x0 + (ix + 0.5) * CELL, z = SANDGLASS_BOUNDS.z0 + (iz + 0.5) * CELL;
      let floor: Floor | null = null;
      for (const c of CARVES) if (inside(c, x, z)) floor = c.floor;
      const look: MassLook = SLATE.some(s => inside(s, x, z)) ? 'slate' : 'sandstone';
      const top = floor ? FLOOR_Y[floor] : MASS_HEIGHTS.find(m => inside(m, x, z))?.h ?? MASS_H;
      cells.push({ floor, top, look });
    }
  }
  return cells;
}

export const CELLS: readonly Cell[] = build();
const OUTSIDE: Cell = { floor: null, top: MASS_H, look: 'sandstone' };
export const cellAt = (ix: number, iz: number): Cell => (ix < 0 || iz < 0 || ix >= NX || iz >= NZ ? OUTSIDE : CELLS[iz * NX + ix]!);
export const worldX = (ix: number) => SANDGLASS_BOUNDS.x0 + ix * CELL;
export const worldZ = (iz: number) => SANDGLASS_BOUNDS.z0 + iz * CELL;

/** The floor under a point, or null inside a mass. Ramps are not known here: they sit on the lower floor. */
export function floorAt(x: number, z: number): number | null {
  const c = cellAt(Math.floor((x - SANDGLASS_BOUNDS.x0) / CELL), Math.floor((z - SANDGLASS_BOUNDS.z0) / CELL));
  return c.floor ? c.top : null;
}

export interface Box extends Rect { top: number; floor: Floor | null; look: MassLook }

/** Greedy cover: rows of like cells, then rows stacked while they match. */
export function boxes(): Box[] {
  const key = (c: Cell) => `${c.floor ?? 'm'}:${c.top}:${c.floor ? '' : c.look}`;
  const used = new Uint8Array(NX * NZ);
  const out: Box[] = [];
  for (let iz = 0; iz < NZ; iz++) {
    for (let ix = 0; ix < NX; ix++) {
      if (used[iz * NX + ix]) continue;
      const c = cellAt(ix, iz), k = key(c);
      let w = 1;
      while (ix + w < NX && !used[iz * NX + ix + w] && key(cellAt(ix + w, iz)) === k) w++;
      let d = 1;
      grow: while (iz + d < NZ) {
        for (let i = 0; i < w; i++) if (used[(iz + d) * NX + ix + i] || key(cellAt(ix + i, iz + d)) !== k) break grow;
        d++;
      }
      for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) used[(iz + j) * NX + ix + i] = 1;
      out.push({ x0: worldX(ix), z0: worldZ(iz), x1: worldX(ix + w), z1: worldZ(iz + d), top: c.top, floor: c.floor, look: c.look });
    }
  }
  return out;
}

export interface FaceRun {
  /** Ends on the grid line, in the order that puts the face on the right of travel (the kit's convention). */
  ax: number; az: number; bx: number; bz: number;
  y0: number; y1: number;
  look: MassLook;
  /** The lower side is a floor, so someone stands in front of this. */
  seen: boolean;
  /** The upper side is a floor too: a retaining wall, not a building. */
  retaining: boolean;
}

/** Every vertical face between two cells of different height, merged along its grid line. */
export function faces(): FaceRun[] {
  const out: FaceRun[] = [];
  interface Seg { y0: number; y1: number; look: MassLook; seen: boolean; retaining: boolean; dir: 1 | -1 }
  const same = (a: Seg | null, b: Seg | null) =>
    !!a && !!b && a.y0 === b.y0 && a.y1 === b.y1 && a.look === b.look && a.seen === b.seen && a.retaining === b.retaining && a.dir === b.dir;
  const between = (a: Cell, b: Cell): Seg | null => {
    if (a.top === b.top) return null;
    // `dir` 1: the face looks toward the second cell.
    const hi = a.top > b.top ? a : b, lo = a.top > b.top ? b : a;
    return { y0: lo.top, y1: hi.top, look: hi.look, seen: lo.floor !== null, retaining: hi.floor !== null, dir: a.top > b.top ? 1 : -1 };
  };
  // Lines of constant x, walked along z.
  for (let ix = 0; ix <= NX; ix++) {
    let run: Seg | null = null, start = 0;
    for (let iz = 0; iz <= NZ; iz++) {
      const s = iz < NZ ? between(cellAt(ix - 1, iz), cellAt(ix, iz)) : null;
      if (same(run, s)) continue;
      if (run) {
        const x = worldX(ix), z0 = worldZ(start), z1 = worldZ(iz);
        // Looking +X the front must be on the right of travel: travel is -Z.
        out.push(run.dir > 0 ? { ax: x, az: z1, bx: x, bz: z0, ...run } : { ax: x, az: z0, bx: x, bz: z1, ...run });
      }
      run = s; start = iz;
    }
  }
  // Lines of constant z, walked along x.
  for (let iz = 0; iz <= NZ; iz++) {
    let run: Seg | null = null, start = 0;
    for (let ix = 0; ix <= NX; ix++) {
      const s = ix < NX ? between(cellAt(ix, iz - 1), cellAt(ix, iz)) : null;
      if (same(run, s)) continue;
      if (run) {
        const z = worldZ(iz), x0 = worldX(start), x1 = worldX(ix);
        // Looking +Z the front is on the right of travel when travel is +X.
        out.push(run.dir > 0 ? { ax: x0, az: z, bx: x1, bz: z, ...run } : { ax: x1, az: z, bx: x0, bz: z, ...run });
      }
      run = s; start = ix;
    }
  }
  return out;
}
