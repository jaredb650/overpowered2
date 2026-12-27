/**
 * The Office's breakaway faces (world/facing.ts): every room's walls and ceiling, the lobby's columns and the garage's. Read off the
 * same plan the walls are built from, so a wall that moves takes its facing along, and wearing what `wallLook.ts` puts on it.
 */
import type { Backing, FaceKind, FacingSpec } from '../../facing';
import type { MapSpec } from '../spec';
import { CEILING } from './build';
import { faceLooks } from './wallLook';
import { INNER, LIFT_WALLS, LV, OUTER, ROOMS, TOWER_CORE, TOWER_WALLS, type Rgb, type Room, T_IN, type WallLine, ceilY, floorY } from './plan';

/** Board on studs unless a room says otherwise. The core and the public rooms are masonry. */
const BACKINGS: readonly (readonly [RegExp, Backing])[] = [[/lobby|stair|lift|corridor/, 'block'], [/server/, 'concrete']];
const NO_CEILING = /stair|lift|server|refurb|plant/;
const DADO = 1.05;

/** One room's side of a wall, a face for every stretch with a finish of its own (`wallLook.ts`). */
function faces(r: Room, line: WallLine, sign: 1 | -1): FacingSpec[] {
  const alongX = line.axis === 'x';
  const u0 = Math.max(line.from, alongX ? r.x0 : r.z0) + 0.15, u1 = Math.min(line.to, alongX ? r.x1 : r.z1) - 0.15;
  const v0 = Math.max(line.y0, floorY(r.floor)), v1 = Math.min(line.y1, ceilY(r.floor));
  if (u1 - u0 < 0.3 || v1 - v0 < 0.5) return [];
  const backing = BACKINGS.find(f => f[0].test(r.id))?.[1] ?? 'studs';
  return faceLooks(line.axis, line.at, sign, u0, u1, v0 + 0.01).map(l => {
    const kind: FaceKind = l.wall.mat === 'marble' ? 'stone' : l.wall.mat === 'glazed' ? 'tile' : backing === 'studs' ? 'drywall' : 'plaster';
    return {
      axis: alongX ? 'z' : 'x', sign, at: line.at + sign * (line.t ?? T_IN) / 2, u0: l.from, u1: l.to, v0, v1, kind, backing,
      holes: line.holes.map(h => ({ u0: h.at - h.w / 2, u1: h.at + h.w / 2, v0: h.y0 ?? line.y0, v1: h.y1 })),
      // Just past the dado's rail.
      tint: l.wall.tint, low: l.dado.tint, lowTo: v0 + DADO, proud: 0.02,
    };
  });
}

/** The four sides of a square column `half` across, from `y0` to `y1`. */
function column(spec: MapSpec, x: number, z: number, half: number, y0: number, y1: number, kind: FaceKind, tint: Rgb, proud?: number): void {
  for (const sign of [1, -1] as const) {
    spec.facings.push({ axis: 'z', sign, at: z + sign * half, u0: x - half, u1: x + half, v0: y0, v1: y1, kind, backing: 'concrete', tint, proud });
    spec.facings.push({ axis: 'x', sign, at: x + sign * half, u0: z - half, u1: z + half, v0: y0, v1: y1, kind, backing: 'concrete', tint, proud });
  }
}

export function authorFacings(spec: MapSpec): void {
  for (const r of ROOMS) if (r.mat === 'weave') spec.floors.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y: floorY(r.floor), finish: 'carpet' });
  const lines = [...INNER.filter(w => !w.glass), ...LIFT_WALLS, ...OUTER], high = [...TOWER_CORE, ...TOWER_WALLS.filter(w => !w.glass)];
  for (const r of ROOMS) {
    // The tower's walls are looked through for its own rooms and the lobby under it only.
    const upper = r.floor !== 'g' && r.floor !== 'f2';
    for (const w of upper ? high : [...lines, ...TOWER_CORE]) {
      if (w.y1 <= floorY(r.floor) || w.y0 >= ceilY(r.floor)) continue;
      const [lo, hi] = w.axis === 'x' ? [r.z0, r.z1] : [r.x0, r.x1];
      if (w.at !== lo && w.at !== hi) continue;
      spec.facings.push(...faces(r, w, w.at === lo ? 1 : -1));
    }
    if (NO_CEILING.test(r.id)) continue;
    // Two panels to a tile, in the grid `ceilTile` draws from the world's origin: 1.2 m across from 0, 0.6 m deep from 0.3.
    const u0 = Math.floor(r.x0 / 1.2) * 1.2, v0 = Math.floor((r.z0 - 0.3) / 1.2) * 1.2 + 0.3;
    spec.facings.push({
      axis: 'y', sign: -1, at: ceilY(r.floor), u0, u1: r.x1 - 0.15, v0, v1: r.z1 - 0.15, kind: 'ceiling', backing: 'void',
      holes: [{ u0: r.x0 - 2, u1: r.x1, v0: v0 - 1, v1: r.z0 + 0.15 }, { u0: u0 - 1, u1: r.x0 + 0.15, v0: v0 - 1, v1: r.z1 }], tint: CEILING, proud: 0.004, panels: 2,
    });
  }
  // The lobby's pair stand in timber slats 7 cm deep. The garage's are painted to head height.
  for (const x of [0, 10]) column(spec, x, 12, 0.45, 0.25, ceilY('g'), 'stone', [0.72, 0.74, 0.78], 0.078);
  for (const x of [46, 59]) for (const z of [-12, 0, 12]) for (const y of [LV.g, LV.f2]) column(spec, x, z, 0.4, y, y + 3.55, 'plaster', [0.7, 0.72, 0.72], 0.02);
}
