/**
 * The land round Surplus: one height field, drawn, collided and driven on from the same triangles.
 *
 * The town, the terraces, the cave road and the plane basin are flat (y = 0, x = -84..84, z = -291..96) and belong to `dunes.ts`,
 * which has the pits in it. Everything outside that is this field: rolling ground on the ride in, dunes on its flanks, a sea of them
 * to the horizon. `groundY` is the exact surface, so a wheel, a plume of dust or a wreck placed at that height touches the sand.
 */
import { APPROACH_POSTS, CONVOY_PATHS, DESERT_BOUNDS, NEEDLE_ARCH } from './plan';

const { sin, abs, max, min, hypot } = Math;
const smooth = (a: number, b: number, v: number): number => {
  const t = max(0, min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The flat town floor's edges. */
export const TOWN = { x: 84, z0: -291, z1: 96 } as const;

/** Where the road in runs at `z`: the convoy's own line, straight between its waypoints. */
export function laneX(z: number): number {
  const p = CONVOY_PATHS.approach;
  if (z >= p[0]![2]) return p[0]![0];
  for (let i = 1; i < p.length; i++) {
    const [ax, , az] = p[i - 1]!, [bx, , bz] = p[i]!;
    if (z >= bz) return ax + ((bx - ax) * (az - z)) / (az - bz);
  }
  return 0;
}

/** The shape of the land before it is cut into triangles. */
function height(x: number, z: number): number {
  const ride = smooth(TOWN.z1, 132, z);
  // Clear of the town on the other three sides.
  const beside = z < TOWN.z1 ? smooth(TOWN.x, 150, abs(x)) : 1;
  const behind = z < TOWN.z0 ? smooth(TOWN.z0, -360, z) : 0;
  const out = max(ride, z < TOWN.z1 ? max(beside, behind) : smooth(TOWN.x, 150, abs(x)));
  if (out <= 0) return 0;
  const lane = abs(x - laneX(z)) + 100 * smooth(TOWN.z1, 40, z);
  // The road itself rolls: long swells with a shorter one across them, never under the flat.
  const swell = max(0, 0.95 + 0.98 * sin(z * 0.112 + x * 0.014 + 0.5) + 0.42 * sin(z * 0.224 - x * 0.035 + 1.7));
  // Dunes: a slow field of crests, sharper on the lee side, that climbs away from the road.
  const w = sin(x * 0.034 + z * 0.021 + 1.4 * sin(z * 0.017 + 0.8)) + 0.5 * sin(z * 0.047 - x * 0.026 + 2.1);
  const crest = (1.5 + w) ** 2 * 1.45;
  const flank = smooth(19, 92, lane) * crest * 1.35 * (0.6 + 0.4 * smooth(60, 220, max(abs(x), abs(z - 60) - 220)));
  let level = 1;
  for (const p of APPROACH_POSTS) level *= smooth(6.5, 21, hypot(x - p.x, z - p.z));
  for (const s of [-1, 1]) level *= smooth(5, 18, hypot(x - NEEDLE_ARCH.x - s * (NEEDLE_ARCH.span / 2 + 3), z - NEEDLE_ARCH.z));
  return out * level * (swell * (1 - 0.6 * smooth(40, 90, lane)) + flank);
}

/** Grid lines: 3 m where vehicles drive, 9 m to the edge of play, 60 m to the horizon. */
function lines(fine0: number, fine1: number, edge0: number, edge1: number, far: number): number[] {
  const out: number[] = [];
  for (let v = fine0; v <= fine1; v += 3) out.push(v);
  for (let v = fine0 - 9; v >= edge0; v -= 9) out.unshift(v);
  for (let v = fine1 + 9; v <= edge1; v += 9) out.push(v);
  for (let v = out[0]! - 60; v > -far; v -= 60) out.unshift(v);
  for (let v = out[out.length - 1]! + 60; v < far; v += 60) out.push(v);
  return out;
}
export const LINES_X = lines(-90, 90, -180, 180, 1000);
export const LINES_Z = lines(TOWN.z1, 432, TOWN.z0, 432, 1100);
const NX = LINES_X.length, NZ = LINES_Z.length;

/** Height at every crossing of the grid lines, row by row along z. */
export const FIELD = (() => {
  const f = new Float32Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const x = LINES_X[i]!, z = LINES_Z[j]!;
    f[j * NX + i] = abs(x) <= TOWN.x && z <= TOWN.z1 && z >= TOWN.z0 ? 0 : height(x, z);
  }
  return f;
})();

/** True where the flat floor is, and the field is not drawn. */
export const inTown = (x: number, z: number): boolean => abs(x) < TOWN.x && z < TOWN.z1 && z > TOWN.z0;

function cell(at: readonly number[], v: number): number {
  let lo = 0, hi = at.length - 2;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (at[m]! <= v) lo = m; else hi = m - 1;
  }
  return lo;
}

/** The sand's exact height at a point: the triangle the player sees there. 0 anywhere in the town. No allocation. */
export function groundY(x: number, z: number): number {
  if (inTown(x, z)) return 0;
  const i = cell(LINES_X, x), j = cell(LINES_Z, z);
  const x0 = LINES_X[i]!, z0 = LINES_Z[j]!;
  const u = max(0, min(1, (x - x0) / (LINES_X[i + 1]! - x0)));
  const v = max(0, min(1, (z - z0) / (LINES_Z[j + 1]! - z0)));
  const a = FIELD[j * NX + i]!, b = FIELD[j * NX + i + 1]!, c = FIELD[(j + 1) * NX + i + 1]!, d = FIELD[(j + 1) * NX + i]!;
  // Cells are cut from (x0, z0) to (x1, z1).
  return u > v ? a + (b - a) * u + (c - b) * v : a + (c - d) * u + (d - a) * v;
}

/** The field's slope at a point, as rise per metre along x and along z, taken over `span` metres. For pitching and rolling a vehicle. */
export function groundSlope(x: number, z: number, out: { x: number; z: number }, span = 3): { x: number; z: number } {
  out.x = (groundY(x + span / 2, z) - groundY(x - span / 2, z)) / span;
  out.z = (groundY(x, z + span / 2) - groundY(x, z - span / 2)) / span;
  return out;
}

export const inBounds = (x: number, z: number): boolean =>
  x >= DESERT_BOUNDS.x0 && x <= DESERT_BOUNDS.x1 && z >= DESERT_BOUNDS.z0 && z <= DESERT_BOUNDS.z1;
