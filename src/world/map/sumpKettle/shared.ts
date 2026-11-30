/**
 * What every part of the Kettle is built with: the round room's frames, quads that are told which way to face, a mesh
 * collider that is told the same, and the rock the light bake has to find all round the cavern.
 */
import type { SurfaceKind } from '../../../core/contracts';
import type { Geo, Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { BORE, HANG, KETTLE, LV, THROAT } from './plan';

export const RAD = Math.PI / 180;
export type P3 = readonly [number, number, number];
export type Rgb = readonly [number, number, number];

/** The Kettle's wall is 48 flat faces, one for each city of the hologram: face `i` is centred on bearing `i * 7.5`. */
export const SEG = 48;
export const FACET = 360 / SEG;
/** Half a face, in radians, and half its width where it stands. */
export const HALF = (FACET / 2) * RAD;
export const WALL_R = KETTLE.radius;
export const WALL_HALF = WALL_R * Math.tan(HALF);

/** Warm greys: the concrete has had tallow smoke on it for a long time. */
export const TINT = {
  wall: [0.74, 0.68, 0.58],
  wallDark: [0.5, 0.46, 0.4],
  floor: [0.7, 0.65, 0.56],
  floorDark: [0.5, 0.46, 0.4],
  dome: [0.46, 0.42, 0.37],
  steel: [0.66, 0.6, 0.5],
  steelDark: [0.5, 0.46, 0.4],
  rust: [0.8, 0.66, 0.5],
  soot: [0.28, 0.26, 0.24],
  cold: [0.62, 0.7, 0.84],
  coldDark: [0.42, 0.48, 0.6],
} as const satisfies Record<string, Rgb>;

/** Colours of the baked lights. Gold is the Kettle's; moon is what comes down the Bore. */
export const GLOW = { gold: 0xffb24a, amber: 0xff8a2c, ember: 0xff5a26, warm: 0xffe0ae, grey: 0xcdd6e6, moon: 0x9fc2ff } as const;

export const use = (k: Kit, mat: Mat, t: Rgb, shade = 1): Geo => k.geo.use(mat).tint(t[0] * shade, t[1] * shade, t[2] * shade);

// ------------------------------------------------------------------------------------------------
// The round room
// ------------------------------------------------------------------------------------------------

/** Yaw of the frame on `bearing`: local +X runs out from the centre, +Z clockwise round the room (toward greater bearings). */
export const frameYaw = (bearing: number): number => Math.PI / 2 - bearing * RAD;

/** Runs `fn` in the frame on `bearing`. */
export function onRay(k: Kit, bearing: number, fn: () => void): void {
  k.push(0, 0, 0, frameYaw(bearing));
  fn();
  k.pop();
}

/** A point of the frame on `bearing`, in the world. */
export function toWorld(bearing: number, x: number, y: number, z: number): P3 {
  const s = Math.sin(bearing * RAD), c = Math.cos(bearing * RAD);
  return [s * x + c * z, y, -c * x + s * z];
}

/** The point `r` out on `bearing`, at height `y`. */
export const ring = (bearing: number, r: number, y: number): P3 => toWorld(bearing, r, y, 0);

/** The roof, from the top of the wall in to the Lid's collar: radius and height, wall first. An arch, not a cone. */
export const DOME: readonly (readonly [number, number])[] = [[36, 20], [35, 23], [32.5, 25.6], [28, 27.8], [22, 29.2], [15, 30]];

/** Height of the roof `r` metres from the centre. */
export function domeY(r: number): number {
  if (r >= DOME[0]![0]) return DOME[0]![1];
  for (let i = 0; i < DOME.length - 1; i++) {
    const [r0, y0] = DOME[i]!, [r1, y1] = DOME[i + 1]!;
    if (r <= r0 && r >= r1) return y0 + ((y1 - y0) * (r0 - r)) / (r0 - r1);
  }
  return HANG.lid;
}

// ------------------------------------------------------------------------------------------------
// Faces that know which way to look
// ------------------------------------------------------------------------------------------------

const facing = (a: P3, b: P3, d: P3, t: P3): number => {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  return (uy * vz - uz * vy) * (t[0] - a[0]) + (uz * vx - ux * vz) * (t[1] - a[1]) + (ux * vy - uy * vx) * (t[2] - a[2]);
};

/** A quad through `a b c d` (in order round its edge) whose front looks at `toward`. Points are in the current frame. */
export function face(g: Geo, a: P3, b: P3, c: P3, d: P3, toward: P3): void {
  if (facing(a, b, d, toward) >= 0) g.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  else g.quad(a[0], a[1], a[2], d[0], d[1], d[2], c[0], c[1], c[2], b[0], b[1], b[2]);
}

/** A triangle whose front looks at `toward`. */
export function faceTri(g: Geo, a: P3, b: P3, c: P3, toward: P3): void {
  if (facing(a, b, c, toward) >= 0) g.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  else g.tri(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
}

const mix = (a: P3, b: P3, f: number): P3 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];

/** The same quad cut into `nu` by `nv`, so a big surface has vertices for the bake to shade. `a b` is one edge, `d c` the one opposite. */
export function patch(g: Geo, a: P3, b: P3, c: P3, d: P3, toward: P3, nu = 1, nv = 1): void {
  for (let j = 0; j < nv; j++) {
    const l0 = mix(a, d, j / nv), l1 = mix(a, d, (j + 1) / nv), r0 = mix(b, c, j / nv), r1 = mix(b, c, (j + 1) / nv);
    for (let i = 0; i < nu; i++) {
      face(g, mix(l0, r0, i / nu), mix(l0, r0, (i + 1) / nu), mix(l1, r1, (i + 1) / nu), mix(l1, r1, i / nu), toward);
    }
  }
}

/**
 * A collider made of loose faces, for what a box cannot be: the roof, the Throat, the Bore. Points are in the world.
 * A face is wound toward the air it shuts in, so a ray from the air meets its front.
 */
export class Sheet {
  private readonly v: number[] = [];
  private readonly idx: number[] = [];

  quad(a: P3, b: P3, c: P3, d: P3, toward: P3): void {
    const n = this.v.length / 3;
    if (facing(a, b, d, toward) >= 0) this.v.push(...a, ...b, ...c, ...d);
    else this.v.push(...a, ...d, ...c, ...b);
    this.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  tri(a: P3, b: P3, c: P3, toward: P3): void {
    const n = this.v.length / 3;
    if (facing(a, b, c, toward) >= 0) this.v.push(...a, ...b, ...c);
    else this.v.push(...a, ...c, ...b);
    this.idx.push(n, n + 1, n + 2);
  }

  /** `vox` false: the rock all round is marked by `fillRock`, which is exact where a sampled sheet is not. */
  build(k: Kit, surface: SurfaceKind, vox = false): void {
    if (this.idx.length) k.collideMesh(new Float32Array(this.v), new Uint32Array(this.idx), surface, vox);
  }
}

// ------------------------------------------------------------------------------------------------
// Rock
// ------------------------------------------------------------------------------------------------

/**
 * The lid is drawn and moved by the mission, so the map cannot know whether it is open. The bake takes it as open: what
 * sky there is at the top of the Bore reaches the head of the column. False shuts the Kettle off from it altogether.
 */
export const BAKE_LID_OPEN = true;

/** The Throat's ceiling above its own floor, `s` metres out from its centre line. Below 0: no tunnel there. */
export const THROAT_SECTION = { half: THROAT.width / 2, wallTop: 3, crownHalf: 2, crown: 4.8 } as const;
export function throatCeiling(s: number): number {
  const a = Math.abs(s), T = THROAT_SECTION;
  if (a > T.half) return -1;
  return a <= T.crownHalf ? T.crown : T.crown - ((T.crown - T.wallTop) * (a - T.crownHalf)) / (T.half - T.crownHalf);
}

/** The cache alcove: so many degrees either side of the middle of the bend, this far out from the Throat's centre line. */
export const ALCOVE = { halfAngle: 5.625, depth: 9, height: 3 } as const;
/** The Bulkhead Landing, wall face to wall face. */
export const LANDING = { x0: 26.5, x1: 42, z0: 60, z1: 71, y: LV.throatTop, ceil: LV.throatTop + 5.2 } as const;
/** The Kettle door's passage through the wall. */
export const PASSAGE = { half: THROAT.width / 2, z0: 35.4, z1: THROAT.cz, ceil: 5 } as const;

/** True where there is air to light: the Kettle, the Bore, the Throat, the landing. Everything else in the light's box is rock. */
export function isAir(x: number, y: number, z: number): boolean {
  const r = Math.hypot(x, z);
  if (y >= 0 && r < WALL_R && y < domeY(r)) return true;
  if (r < BORE.radius && y >= HANG.lid) return BAKE_LID_OPEN || y >= HANG.lid + 2;
  if (Math.abs(x) < PASSAGE.half && z >= PASSAGE.z0 - 1 && z < PASSAGE.z1 + 0.5 && y >= 0 && y < PASSAGE.ceil) return true;
  const L = LANDING;
  if (x >= THROAT.cx && x < L.x1 && z > L.z0 && z < L.z1 && y >= L.y && y < L.ceil) return true;
  const dx = THROAT.cx - x, dz = z - THROAT.cz;
  if (dx < 0 || dz < 0) return false;
  const a = Math.atan2(dz, dx);
  const floor = THROAT.topY + ((THROAT.bottomY - THROAT.topY) * (Math.PI / 2 - a)) / (Math.PI / 2);
  const s = Math.hypot(dx, dz) - THROAT.radius, h = y - floor;
  if (h < 0) return false;
  if (h < throatCeiling(s)) return true;
  return Math.abs(a / RAD - 45) < ALCOVE.halfAngle && s >= THROAT_SECTION.half && s < ALCOVE.depth && h < ALCOVE.height;
}

/**
 * Marks every cell of the box that `air` does not claim as solid, for the light bake and the vertex shading: nothing here
 * is a collider. The bake takes whatever lies outside its grid for open sky, so a cavern is only dark if the rock round it
 * is in the grid. Cells are marked one by one through a quarter-turned frame, which takes `fillBox` off its axis-aligned
 * path: that path also marks the cells a box only touches.
 */
export function fillRock(k: Kit, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, air: (x: number, y: number, z: number) => boolean): void {
  k.push(0, 0, 0, Math.PI / 2);
  const m = k.geo.m;
  for (let y = y0; y < y1; y++) {
    for (let z = z0; z < z1; z++) {
      let start = x0;
      for (let x = x0; x <= x1; x++) {
        const solid = x < x1 && !air(x + 0.5, y + 0.5, z + 0.5);
        if (solid) continue;
        // Local +X is the world's -Z and local +Z its +X, so a run along the world's X is long in local Z.
        if (x > start) k.vox.fillBox(m, -(z + 0.5), y + 0.5, (start + x) / 2, 0.5, 0.5, (x - start) / 2 - 0.05);
        start = x + 1;
      }
    }
  }
  k.pop();
}
