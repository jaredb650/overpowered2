/**
 * Shared ground for The Remainder's model: its sizes, its colours, the mass's shape as one function, and the few
 * geometry tools the parts are cut with. Sizes come from `docs/notes/sump-models.md` 5.2 and the Kettle's plan.
 *
 * Space: the model's own frame is the Kettle's. The column's axis is +Y through the origin, the floor is y 0, north
 * is -Z. A place round the column is a bearing in radians, clockwise from north seen from above, as in
 * `onBearing()` of `sumpKettle/plan.ts`.
 */
import * as THREE from 'three';
import { HANG, LID } from '../../../../../world/map/sumpKettle/plan';
import { TALLOW, canvasTexture, patched } from '../../../../../world/kit/tallowKit/core';

export const RAD = Math.PI / 180;
export const TAU = Math.PI * 2;

export const DIM = {
  top: HANG.columnTop,
  skirtTop: 4.6,
  skirtR0: 5.5,
  skirtR1: 3.6,
  shaftR: 3.5,
  flanges: [4.6, 8.4, 12.2, 16] as readonly number[],
  /** The crown: a flare off the shaft, then an open lantern of eight posts round the core, a roof and the flue. */
  flareTop: 17.5,
  crownR: 4.6,
  crownTop: 23.1,
  roofTop: 23.95,
  flueR: 1.5,
  coreY: HANG.core,
  vesselR: 1.45,
  cageR: 2.0,
  lidY: LID.y,
  /** Rope arms. */
  armPivotY: 15.35,
  armPivotR: 3.62,
  segments: 12,
  segLen: 1.5,
  armR0: 0.7,
  armR1: 0.36,
  grabLen: 1.45,
  /** Intakes. */
  intakeLipR: 8.3,
  mawR: 7.6,
  mawY: 1.9,
} as const;

/** Colours the sheet's table does not name, beside the kit's `TALLOW`. */
export const C = {
  ...TALLOW,
  scab: '#cfd4c2',
  gold: '#ffe6a0',
  fleshDark: '#6d7975',
  fleshPale: '#b4b8a4',
  tooth: '#aeb6bb',
  sleeve: '#141518',
  carrier: '#4a4e55',
  coat: '#4c4f3d',
  coatDark: '#35382c',
  cable: '#1d2126',
} as const;

export const sat = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 at `a`, 1 at `b`, eased at both ends. */
export const ramp = (a: number, b: number, v: number): number => {
  const t = sat((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const ease = (t: number): number => {
  const u = sat(t);
  return u * u * (3 - 2 * u);
};
export const easeIn = (t: number): number => {
  const u = sat(t);
  return u * u;
};
export const easeOut = (t: number): number => {
  const u = 1 - sat(t);
  return 1 - u * u;
};

/** The point `r` metres from the axis on `bearing` (radians), at height `y`. */
export function polar(out: THREE.Vector3, bearing: number, r: number, y: number): THREE.Vector3 {
  return out.set(r * Math.sin(bearing), y, -r * Math.cos(bearing));
}
/** The bearing of a point seen from the axis. */
export const bearingOf = (x: number, z: number): number => Math.atan2(x, -z);
/** Yaw for a group whose own +Z should point outward along `bearing`. Its +X is then to the right seen from outside. */
export const yawOut = (bearing: number): number => Math.PI - bearing;
/** The angle `lathe()` wants for a bearing (its angle 0 is +X, a quarter turn is +Z). */
export const latheAngle = (bearing: number): number => bearing - Math.PI / 2;
/** Euler that turns a part built with +X outward (a radial fin) to stand on `bearing`. */
export const radialRot = (bearing: number): readonly [number, number, number] => [0, Math.PI / 2 - bearing, 0];

// ---------------------------------------------------------------------------------------------------------------------
// Noise: small, seeded, and able to wrap round the column
// ---------------------------------------------------------------------------------------------------------------------

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Value noise in 0..1. `wrapX` lattice cells make one turn, so the pattern closes on itself round the column. */
export function noise2(x: number, y: number, seed: number, wrapX = 0): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const w = (i: number): number => (wrapX > 0 ? ((i % wrapX) + wrapX) % wrapX : i);
  const a = hash2(w(x0), y0, seed), b = hash2(w(x0 + 1), y0, seed);
  const c = hash2(w(x0), y0 + 1, seed), d = hash2(w(x0 + 1), y0 + 1, seed);
  return mix(mix(a, b, ux), mix(c, d, ux), uy);
}

/** Three octaves, -1..1. `cells` is how many lattice cells go round the column at the first octave. */
export function fbm(bearing: number, y: number, seed: number, cells: number, yScale: number): number {
  let u = ((bearing / TAU) % 1 + 1) % 1;
  let sum = 0, amp = 0.55, norm = 0, c = cells, ys = yScale;
  for (let o = 0; o < 3; o++) {
    sum += noise2(u * c, y * ys, seed + o * 17, c) * amp;
    norm += amp;
    amp *= 0.5; c *= 2; ys *= 2;
  }
  u = sum / norm;
  return u * 2 - 1;
}

// ---------------------------------------------------------------------------------------------------------------------
// The column's outline and the mass on it
// ---------------------------------------------------------------------------------------------------------------------

/** Radius of the bare steel at height `y`. */
export function steelR(y: number): number {
  const D = DIM;
  if (y < 0.42) return D.skirtR0 + 0.12;
  if (y < D.skirtTop) return mix(D.skirtR0, D.skirtR1, (y - 0.42) / (D.skirtTop - 0.42));
  if (y < 16) return D.shaftR;
  if (y < D.flareTop) return mix(D.shaftR, D.crownR, (y - 16) / (D.flareTop - 16));
  if (y < D.crownTop + 0.2) return D.crownR;
  if (y < D.roofTop) return mix(D.crownR, D.flueR + 0.1, (y - D.crownTop - 0.2) / (D.roofTop - D.crownTop - 0.2));
  return D.flueR;
}

/** Where a scab plate stands: the controller's own numbers (three rings of four, growing upward). */
export function plateSite(i: number): { bearing: number; y: number; r: number } {
  const ring = Math.floor(i / 4), slot = i % 4;
  return { bearing: (slot * 90 + ring * 45) * RAD, y: 2.0 + ring * 2.8, r: 5.4 - ring * 0.7 };
}

/** Outer radius of the heap that buries the skirt and the foot of the shaft, before the drapes start. */
function heapR(y: number): number {
  if (y < 2) return mix(6.45, 5.5, y / 2);
  if (y < 4.8) return mix(5.5, 4.78, (y - 2) / 2.8);
  if (y < 7.6) return mix(4.78, 4.08, (y - 4.8) / 2.8);
  return mix(4.08, 3.72, sat((y - 7.6) / 1.8));
}

const INTAKE_BEARINGS = [0, 120 * RAD, 240 * RAD];
const ARM_BEARINGS = [90 * RAD, 270 * RAD];
const wrapPi = (a: number): number => {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
};

/** A drape: one tongue of mass hanging down the shaft, thickest and widest at its drip. */
interface Tongue { b: number; top: number; bottom: number; w: number; thick: number }
const TONGUES: readonly Tongue[] = (() => {
  const list: Tongue[] = [];
  let s = 0x51ab;
  const rnd = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 15; i++) {
    const fromCollar = rnd() < 0.62;
    const top = fromCollar ? 16.4 : 10.5 + rnd() * 4.5;
    const len = 3.5 + rnd() * (fromCollar ? 7.5 : 5);
    list.push({ b: (i / 15) * TAU + (rnd() - 0.5) * 0.34, top, bottom: Math.max(5.6, top - len), w: 0.6 + rnd() * 0.85, thick: 0.55 + rnd() * 0.6 });
  }
  return list;
})();

/**
 * How thick the mass lies on the steel at a bearing and a height, in metres. Zero or less means bare steel there:
 * the value goes on smoothly below zero, so a sheet built from it dives under the steel and its edge is the clean
 * line where the two meet. One function, so the three sheets, the bodies sunk in them and the limbs rooted on them
 * all agree.
 */
export function massThickness(bearing: number, y: number): number {
  const sR = steelR(y);
  const lump = fbm(bearing, y, 11, 9, 0.22);
  const fine = fbm(bearing, y, 29, 26, 0.7);
  if (y > DIM.flareTop + 0.1 && y < DIM.crownTop) return -0.3;

  // The cap on the roof and the flue: ragged, thinning out to nothing at a different height all the way round.
  if (y >= DIM.crownTop) {
    const reach = 24.6 + 0.8 * fbm(bearing, 0, 41, 14, 1);
    return (0.36 + lump * 0.18 + fine * 0.07) * (1 - 1.7 * ramp(reach - 0.9, reach, y));
  }

  // Drapes down the shaft, with the steel bare between them.
  let t = -0.3;
  for (const g of TONGUES) {
    if (y > g.top + 0.6 || y < g.bottom - 0.2) continue;
    const down = sat((g.top - y) / (g.top - g.bottom));
    const u = (wrapPi(bearing - g.b) * 3.9) / (g.w * (0.7 + 0.55 * down));
    if (u > 1.3 || u < -1.3) continue;
    const foot = Math.max(0, (g.bottom + 0.9 - y) / 0.9), head = Math.max(0, (y - g.top) / 0.5);
    const d = 1 - u * u - foot * foot - head * head;
    t = Math.max(t, g.thick * (0.5 + 0.7 * down) * d);
  }
  t += lump * 0.1 + fine * 0.05;

  // The heap that buries the skirt and the foot of the shaft: slumped in lobes and rolls, no steel showing.
  if (y < 9.8) {
    const lobe = fbm(bearing, y, 3, 5, 0.12);
    const roll = Math.pow(Math.max(0, Math.sin(y * 2.1 + lobe * 4)), 3);
    const heap = heapR(y) - sR + 0.12 + lobe * 0.42 + roll * 0.2 + lump * 0.18 + fine * 0.07 - 1.4 * ramp(7.0, 9.8, y);
    t = Math.max(t, heap);
  }
  // A collar of mass under the flare, always closed.
  if (y > 14.8) t = Math.max(t, 0.34 + lump * 0.16 + fine * 0.06 - 1.2 * (1 - ramp(14.9, 15.9, y)));

  // Scab plates sit flush: the mass under each is pressed flat to the plate's back. (Plate 0 lies on a hopper.)
  for (let i = 1; i < 12; i++) {
    const p = plateSite(i);
    const d = Math.hypot(wrapPi(bearing - p.bearing) * p.r, y - p.y);
    if (d < 2.0) t = mix(t, p.r - 0.2 - sR, 1 - ramp(1.05, 2.0, d));
  }
  // Nothing grows inside a hopper's throat.
  if (y < 4.5) {
    for (const b of INTAKE_BEARINGS) {
      const across = Math.abs(wrapPi(bearing - b)) * 5;
      if (across < 2.3) t = Math.min(t, mix(4.85 - sR, t, ramp(1.7, 2.3, across)));
    }
  }
  // The davits: a window in the drape, shut by the tear patch until the arm comes out.
  if (y > 12.2 && y < 16.2) {
    for (const b of ARM_BEARINGS) {
      const across = Math.abs(wrapPi(bearing - b)) * 3.9;
      if (across < 1.9) t = Math.min(t, mix(t, -0.3, (1 - ramp(1.35, 1.9, across)) * ramp(12.2, 12.7, y) * (1 - ramp(15.7, 16.2, y))));
    }
  }
  return t;
}

/** The mass's colour at a place: darkest at the floor, palest at the crown, raw where it is thin, waxy in streaks. */
const _flesh = new THREE.Color(), _tmp = new THREE.Color();
export function massColor(out: THREE.Color, bearing: number, y: number, thickness: number): THREE.Color {
  const up = sat(y / 25);
  out.set(C.fleshDark).lerp(_flesh.set(C.flesh), ramp(0, 0.42, up)).lerp(_tmp.set(C.fleshPale), ramp(0.5, 0.95, up));
  const blotch = fbm(bearing, y, 71, 16, 0.5);
  out.multiplyScalar(0.86 + blotch * 0.16);
  // Tallow runs down it in streaks.
  const streak = noise2(((bearing / TAU) % 1 + 1) % 1 * 46, y * 0.11, 53, 46);
  if (streak > 0.56) out.lerp(_tmp.set(C.tallow).multiplyScalar(0.62), ramp(0.56, 0.9, streak) * 0.55);
  // Thin mass is wet muscle; so are the creases.
  const raw = (1 - ramp(0.04, 0.24, thickness)) * 0.85 + ramp(0.25, 0.6, -blotch) * 0.45;
  if (raw > 0) out.lerp(_tmp.set(C.muscle), sat(raw));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry tools
// ---------------------------------------------------------------------------------------------------------------------

/** A convex face from corner points, fanned so it faces away from `inside`. */
export function pushFace(out: number[], pts: readonly (readonly number[])[], inside: readonly number[] = [0, 0, 0]): void {
  const a = pts[0]!, b = pts[1]!, c = pts[2]!;
  const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) { cx += p[0]!; cy += p[1]!; cz += p[2]!; }
  cx = cx / pts.length - inside[0]!; cy = cy / pts.length - inside[1]!; cz = cz / pts.length - inside[2]!;
  const order = nx * cx + ny * cy + nz * cz < 0 ? [...pts].reverse() : pts;
  for (let i = 1; i + 1 < order.length; i++) out.push(...order[0]!, ...order[i]!, ...order[i + 1]!);
}

export function fromPositions(out: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3));
  g.computeVertexNormals();
  return g;
}

/** A solid between two loops of the same number of corners (a tapered plate, a wedge, a tooth). Flat faces. */
export function loft(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): THREE.BufferGeometry {
  const out: number[] = [];
  const c = [0, 0, 0];
  for (const p of [...a, ...b]) { c[0]! += p[0]!; c[1]! += p[1]!; c[2]! += p[2]!; }
  const n = a.length * 2;
  const mid = [c[0]! / n, c[1]! / n, c[2]! / n];
  pushFace(out, a, mid);
  pushFace(out, b, mid);
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    pushFace(out, [a[i]!, a[j]!, b[j]!, b[i]!], mid);
  }
  return fromPositions(out);
}

/** A flat bar from a to b: `width` across X, `thick` through. For members that lie in a plane of constant x. */
export function barYZ(a: readonly [number, number], b: readonly [number, number], width: number, thick: number, x = 0): THREE.BufferGeometry {
  const [ay, az] = a, [by, bz] = b;
  const len = Math.hypot(by - ay, bz - az);
  const g = new THREE.BoxGeometry(width, len, thick);
  g.rotateX(Math.atan2(bz - az, by - ay));
  g.translate(x, (ay + by) / 2, (az + bz) / 2);
  return g;
}

const NO_SHIFT: readonly [number, number] = [0, 0];

/**
 * A skin over a patch of cylinder, as a thin closed solid: the front bulges by `bulge(x, y)` metres, the back lies
 * `thick` behind it. In its own frame the cylinder's axis is Y through (0, 0, 0) and the patch faces +Z at x 0.
 * `x0..x1` are metres along the arc at radius `R`. `which` keeps one face only, for when the two are painted apart
 * (the rim that joins them goes with the back). With `pinch` off the edges keep their thickness and get that rim.
 */
export function skinPatch(
  R: number, x0: number, x1: number, y0: number, y1: number, nx: number, ny: number,
  bulge: (x: number, y: number) => number, thick: number, which: 'both' | 'front' | 'back' = 'both', pinch = true,
  /** Moves the two side edges with height (metres added to x0 and to x1 at `y`), for a seam that is not a ruled line. */
  sides?: (y: number) => readonly [number, number],
): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const row = nx + 1;
  for (let layer = 0; layer < 2; layer++) {
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const y = mix(y0, y1, j / ny);
        const off = sides ? sides(y) : NO_SHIFT;
        const x = mix(x0 + off[0], x1 + off[1], i / nx);
        const edge = pinch && Math.min(i, nx - i, j, ny - j) === 0;
        const b = edge ? 0.02 : Math.max(0.03, bulge(x, y));
        const r = layer === 0 ? R + b : R + Math.max(-0.02, b - thick);
        const a = x / R;
        pos.push(r * Math.sin(a), y, r * Math.cos(a));
      }
    }
  }
  const n = row * (ny + 1);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      if (which !== 'back') idx.push(a, b, d, a, d, c);
      if (which !== 'front') idx.push(n + a, n + d, n + b, n + a, n + c, n + d);
    }
  }
  if (!pinch && which !== 'front') {
    const rim = (a: number, b: number): void => { idx.push(a, n + a, n + b, a, n + b, b); };
    for (let i = 0; i < nx; i++) { rim(i + 1, i); rim(ny * row + i, ny * row + i + 1); }
    for (let j = 0; j < ny; j++) { rim(j * row, (j + 1) * row); rim((j + 1) * row + nx, j * row + nx); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Gives a merged, unindexed geometry the UVs a tiling detail texture needs: flat across X and Y, `tile` metres a repeat. */
export function planarUv(g: THREE.BufferGeometry, tile: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / tile;
    uv[i * 2 + 1] = (pos.getY(i) + pos.getZ(i) * 0.35) / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** The same, wrapped round the column: `tiles` repeats to a turn, and no triangle is stretched across the join. */
export function cylinderUv(g: THREE.BufferGeometry, tiles: number, tile: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i + 2 < pos.count; i += 3) {
    let lo = Infinity, hi = -Infinity;
    const u = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      u[k] = (Math.atan2(pos.getX(i + k), -pos.getZ(i + k)) / TAU + 0.5) * tiles;
      lo = Math.min(lo, u[k]!); hi = Math.max(hi, u[k]!);
    }
    for (let k = 0; k < 3; k++) {
      if (hi - lo > tiles / 2 && u[k]! < tiles / 2) u[k]! += tiles;
      uv[(i + k) * 2] = u[k]!;
      uv[(i + k) * 2 + 1] = pos.getY(i + k) / tile;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** The same, wrapped round the Z axis of a rope's bundle: `v0` carries the pattern on from the bundle before. */
export function axialUv(g: THREE.BufferGeometry, tiles: number, v0: number, tile: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i + 2 < pos.count; i += 3) {
    let lo = Infinity, hi = -Infinity;
    const u = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      u[k] = (Math.atan2(pos.getY(i + k), pos.getX(i + k)) / TAU + 0.5) * tiles;
      lo = Math.min(lo, u[k]!); hi = Math.max(hi, u[k]!);
    }
    for (let k = 0; k < 3; k++) {
      if (hi - lo > tiles / 2 && u[k]! < tiles / 2) u[k]! += tiles;
      uv[(i + k) * 2] = u[k]!;
      uv[(i + k) * 2 + 1] = v0 + pos.getZ(i + k) / tile;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------------------------------------------------------------------------------------------------------------------
// Paint
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The detail of the mass, drawn once and tiled: a relief of the dead lying over and under one another, about life
 * size at 5 m a repeat. Two pictures from the same bodies: how high the surface stands (the bump) and how it is
 * shaded (pale on what stands proud, dark and red in the gaps). The vertex colour under it still says what is flesh,
 * what is wax and what is raw.
 */
function drawBodies(c: CanvasRenderingContext2D, w: number, h: number, bump: boolean): void {
  let s = 0x9e3779b9;
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const M = w / 5;
  c.fillStyle = bump ? '#2e2e2e' : '#a98f8f';
  c.fillRect(0, 0, w, h);
  const gap = bump ? 'rgba(0,0,0,0.55)' : 'rgba(96,30,36,0.42)';
  const tones = bump ? ['#7c7c7c', '#b4b4b4', '#e6e6e6'] : ['#d6d2ce', '#e9e7e3', '#f8f7f4'];
  c.lineCap = 'round';
  /** A limb: a dark gap round it, then three strokes that round it off. */
  const limb = (x0: number, y0: number, x1: number, y1: number, width: number): void => {
    const strokes: readonly (readonly [string, number])[] = [[gap, width + 0.07 * M], [tones[0]!, width], [tones[1]!, width * 0.6], [tones[2]!, width * 0.24]];
    for (const [col, lw] of strokes) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.stroke();
    }
  };
  const lump = (x: number, y: number, rx: number, ry: number): void => {
    c.fillStyle = gap;
    c.beginPath();
    c.ellipse(x, y, rx + 0.035 * M, ry + 0.035 * M, 0, 0, TAU);
    c.fill();
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    const g = c.createRadialGradient(-0.15, -0.15, 0.05, 0, 0, 1);
    g.addColorStop(0, tones[2]!);
    g.addColorStop(0.55, tones[1]!);
    g.addColorStop(1, tones[0]!);
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, 1, 0, TAU);
    c.fill();
    c.restore();
  };
  for (let i = 0; i < 40; i++) {
    const x = rnd() * w, y = rnd() * h, turn = (rnd() < 0.3 ? Math.PI : 0) + (rnd() - 0.5) * 2.2, k = (0.85 + rnd() * 0.5) * M;
    const pose = [0, 1, 2, 3, 4, 5, 6, 7].map(() => rnd());
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      c.save();
      c.translate(x + ox, y + oy);
      c.rotate(turn);
      // Legs, arms, then the trunk over them and the head over that. Head toward -y.
      for (const sx of [-1, 1]) {
        const p = sx < 0 ? 0 : 4;
        const hipX = sx * 0.1 * k, kneeX = hipX + sx * (0.02 + pose[p]! * 0.2) * k, kneeY = 0.72 * k;
        limb(hipX, 0.32 * k, kneeX, kneeY, 0.15 * k);
        limb(kneeX, kneeY, kneeX + sx * (pose[p + 1]! - 0.6) * 0.3 * k, kneeY + 0.4 * k, 0.11 * k);
        const shX = sx * 0.2 * k, elX = shX + sx * (0.05 + pose[p + 2]! * 0.24) * k, elY = (-0.2 + (pose[p + 3]! - 0.3) * 0.5) * k;
        limb(shX, -0.22 * k, elX, elY, 0.1 * k);
        limb(elX, elY, elX + sx * (pose[p + 1]! - 0.3) * 0.26 * k, elY + (pose[p]! - 0.6) * 0.5 * k, 0.08 * k);
      }
      lump(0, 0.24 * k, 0.17 * k, 0.15 * k);
      lump(0, -0.06 * k, 0.21 * k, 0.26 * k);
      lump((pose[3]! - 0.5) * 0.08 * k, -0.42 * k, 0.1 * k, 0.12 * k);
      c.restore();
    }
  }
}

/** The mass's own lit material: vertex colour under the tiling relief of bodies, which is also its bump. */
export function biomassMaterial(): { material: THREE.MeshStandardMaterial; dispose(): void } {
  const map = canvasTexture(512, 512, (c, w, h) => drawBodies(c, w, h, false));
  const bump = canvasTexture(512, 512, (c, w, h) => drawBodies(c, w, h, true));
  bump.colorSpace = THREE.NoColorSpace;
  for (const t of [map, bump]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const material = patched(new THREE.MeshStandardMaterial({
    vertexColors: true, map, bumpMap: bump, bumpScale: 3.5, metalness: 0, roughness: 0.82,
  }));
  return { material, dispose: () => { map.dispose(); bump.dispose(); material.dispose(); } };
}

/** What a part hands back so the model can free it. */
export class Trash {
  private readonly items: { dispose(): void }[] = [];
  add<T extends { dispose(): void }>(item: T): T {
    this.items.push(item);
    return item;
  }
  dispose(): void {
    for (const i of this.items) i.dispose();
    this.items.length = 0;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------------------------------------------------

export interface ClipSpec {
  readonly duration: number;
  readonly loop: boolean;
  readonly marks: Readonly<Record<string, number>>;
}

const sortedMarks = new WeakMap<object, readonly (readonly [string, number])[]>();

/** One move playing on one part: its clock, and the marks it passes. */
export class Clip<M extends string> {
  move: M | null = null;
  /** Seconds since the move started. */
  t = 0;
  dur = 0;
  loop = false;
  private marks: readonly (readonly [string, number])[] = [];
  private next = 0;

  start(move: M, spec: ClipSpec): void {
    this.move = move;
    this.t = 0;
    this.dur = spec.duration;
    this.loop = spec.loop;
    let m = sortedMarks.get(spec);
    if (!m) sortedMarks.set(spec, (m = Object.entries(spec.marks).sort((a, b) => a[1] - b[1])));
    this.marks = m;
    this.next = 0;
  }

  stop(): void {
    this.move = null;
    this.t = 0;
  }

  /** Advances the clock. True on the step a move that does not loop ends; it is then no longer playing. */
  step(dt: number, onMark?: (move: M, mark: string, at: number) => void): boolean {
    const move = this.move;
    if (move === null) return false;
    this.t += dt;
    while (this.next < this.marks.length && this.t >= this.marks[this.next]![1]) {
      const mark = this.marks[this.next++]!;
      onMark?.(move, mark[0], mark[1]);
    }
    if (!this.loop && this.t >= this.dur) {
      this.move = null;
      return true;
    }
    return false;
  }
}
