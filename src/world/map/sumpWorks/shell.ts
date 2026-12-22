/**
 * The Rendering Works' shared pieces: walls cut round their doors, the steel round every gate, floors, roofs, lamps,
 * HOLDFAST crates and meat rails. Every height comes from plan.ts, so the map moves with the plan.
 *
 * A gate's leaf is not here: the mission's doors (src/campaign/doors.ts) make the leaves from plan.GATES and move them.
 * This file leaves the opening and builds the frame the leaf runs in.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { signPanel } from '../../kit/props';
import { blot, type Rng, runs, wrapped, WET } from '../../kit/remains';
import { signId, type SignName } from '../../kit/signs';
import { stencil, type StencilName } from '../../kit/stencil';
import { noise, type Shade, weather } from '../../kit/weather';
import type { MapSpec } from '../spec';
import type { Gate } from './plan';

export type Rgb = readonly [number, number, number];

/** Lamp colours. Sodium everywhere but the Drop; the vats glow cyan; the lift is the one cold white thing. */
export const SODIUM = 0xffa347;
export const COLD_WHITE = 0xd4e8ff;
/** The dim blue between the lamps: enough to see a man standing in it, too little to be a light. */
export const FILL = 0x5f7fa6;
export const VAT_CYAN = 0x46d2e8;
export const WARN_RED = 0xff2a24;

/** What a wall face is finished in. */
export type Look = 'works' | 'tile' | 'steel' | 'gallery' | 'bay' | 'rock';

export interface Hole { a: number; b: number; y0: number; y1: number }

export interface WallDef {
  /** 'x': the wall runs along X at z = `at`. 'z': it runs along Z at x = `at`. */
  axis: 'x' | 'z';
  /** Its middle plane. */
  at: number;
  thick: number;
  from: number;
  to: number;
  y0: number;
  y1: number;
  /** Finish on the side of smaller z (or x), and of larger. A side with none faces rock and is not drawn. */
  lo?: Look;
  hi?: Look;
  /** The floor a finish measures its bands from. The wall's foot unless it says otherwise. */
  base?: number;
  /** Draw a side's finish between these heights only. */
  loClip?: readonly [number, number];
  hiClip?: readonly [number, number];
  holes?: readonly Hole[];
}

/** The collider stands this far proud of the core, and every finish sits inside it. */
const SKIN = 0.022;

function finish(k: Kit, w: WallDef, s: 1 | -1, look: Look, u0: number, u1: number, v0: number, v1: number): void {
  const g = k.geo;
  const t = w.thick / 2;
  const x = w.axis === 'x';
  const base = w.base ?? w.y0;
  const um = (u0 + u1) / 2, hu = (u1 - u0) / 2;
  const face = x ? (s > 0 ? FACE.pz : FACE.nz) : (s > 0 ? FACE.px : FACE.nx);
  const ends = x ? FACE.px | FACE.nx : FACE.pz | FACE.nz;
  /** A band between two absolute heights, `d` off the core. */
  const band = (mat: Mat, tint: Rgb, a: number, b: number, d: number, step = 1.6) => {
    const lo = Math.max(v0, a), hi = Math.min(v1, b);
    if (hi - lo < 0.02) return;
    g.use(mat).tint(tint[0], tint[1], tint[2]);
    if (x) g.slab(um, (lo + hi) / 2, w.at, hu, (hi - lo) / 2, t + d, step, face);
    else g.slab(w.at, (lo + hi) / 2, um, t + d, (hi - lo) / 2, hu, step, face);
  };
  /** The same, measured from the floor. */
  const put = (mat: Mat, tint: Rgb, a: number, b: number, d: number, step = 1.6) => band(mat, tint, base + a, base + b, d, step);
  /** Upright ribs every `every` metres, lined up along the wall whatever the strip. */
  const ribs = (every: number, a: number, b: number, tint: Rgb, hw = 0.07, proud = 0.05) => {
    const lo = Math.max(v0, base + a), hi = Math.min(v1, base + b);
    if (hi - lo < 0.3) return;
    g.use('steelDark').tint(tint[0], tint[1], tint[2]);
    for (let u = Math.ceil((u0 + 0.4) / every) * every; u <= u1 - 0.4; u += every) {
      const d = w.at + s * (t + proud / 2);
      if (x) g.box(u, (lo + hi) / 2, d, hw, (hi - lo) / 2, proud / 2, face | ends);
      else g.box(d, (lo + hi) / 2, u, proud / 2, (hi - lo) / 2, hw, face | ends);
    }
  };
  switch (look) {
    case 'works':
      // Stained concrete to head height, cold sheet steel above, a rusted foot.
      put('concrete', [0.78, 0.83, 0.9], 0, 2.4, 0.004);
      put('panel', [0.62, 0.7, 0.8], 2.4, 99, 0.004);
      put('rust', [0.62, 0.52, 0.46], 0, 0.3, 0.014, 8);
      put('steelDark', [0.8, 0.86, 0.94], 2.34, 2.5, 0.018, 8);
      ribs(4, 2.5, 99, [0.6, 0.66, 0.76], 0.11, 0.12);
      break;
    case 'tile':
      // The slaughter floor's wall: grimy white tile to three metres, so it hoses down.
      put('tile', [1, 1, 0.97], 0, 3, 0.005, 1);
      put('panel', [0.56, 0.64, 0.74], 3, 99, 0.004);
      put('steel', [0.7, 0.76, 0.84], 2.95, 3.1, 0.018, 8);
      put('rubber', [0.2, 0.22, 0.26], 0, 0.14, 0.016, 8);
      ribs(5, 3.1, 99, [0.56, 0.62, 0.72], 0.12, 0.14);
      break;
    case 'steel':
      put('steel', [0.62, 0.68, 0.76], 0, 99, 0.004);
      // A plain yellow line: the hazard texture cut this thin reads as teeth.
      put('paintYellow', [0.78, 0.6, 0.12], 0.9, 1.04, 0.012, 8);
      put('steelDark', [0.3, 0.33, 0.38], 0, 0.25, 0.016, 8);
      ribs(2, 1.06, 99, [0.3, 0.33, 0.39], 0.05, 0.04);
      break;
    case 'gallery':
      // Clean, dark and quiet: one thin cyan line at the foot of the wall.
      put('panel', [0.36, 0.42, 0.5], 0, 99, 0.004);
      put('steelDark', [0.4, 0.45, 0.52], 1.0, 1.08, 0.016, 8);
      put('emissiveCyan', [0.16, 0.16, 0.16], 0.16, 0.19, 0.012, 8);
      break;
    case 'bay':
      put('concreteDark', [0.44, 0.52, 0.6], 0, 99, 0.004, 2);
      break;
    case 'rock':
      // The shaft: poured in four-metre lifts, a dark joint between each.
      band('concrete', [0.66, 0.72, 0.82], -999, 999, 0.004, 2);
      for (let y = Math.ceil(v0 / 4) * 4; y < v1; y += 4) band('steelDark', [0.26, 0.28, 0.33], y, y + 0.07, 0.012, 12);
      ribs(8, -999, 999, [0.5, 0.55, 0.64], 0.2, 0.16);
      break;
  }
  g.tint(1);
}

/** A wall with its holes cut out: a clean box collider for every solid piece, a finish on each side that can be seen. */
export function wall(k: Kit, spec: MapSpec, w: WallDef): void {
  const t = w.thick / 2;
  const x = w.axis === 'x';
  const holes = w.holes ?? [];
  const base = w.base ?? w.y0;
  const metal = (w.lo ?? w.hi) === 'steel' || (w.lo ?? w.hi) === 'gallery';
  const edges = [...new Set([w.from, w.to, ...holes.flatMap(h => [h.a, h.b])])].filter(u => u >= w.from && u <= w.to).sort((a, b) => a - b);
  let run: number | null = null;
  const endRun = (u: number) => {
    if (run === null) return;
    spec.plan?.walls.push(x ? { ax: run, az: w.at, bx: u, bz: w.at, half: t } : { ax: w.at, az: run, bx: w.at, bz: u, half: t });
    run = null;
  };
  for (let i = 0; i < edges.length - 1; i++) {
    const u0 = edges[i]!, u1 = edges[i + 1]!, um = (u0 + u1) / 2, hu = (u1 - u0) / 2;
    if (hu < 0.005) continue;
    const cuts = holes.filter(h => um > h.a && um < h.b).map(h => [h.y0, h.y1] as const).sort((a, b) => a[0] - b[0]);
    // The chart shows a wall where it is solid at the height of a knee.
    if (cuts.some(([a, b]) => a <= base + 0.5 && b > base + 0.5)) endRun(u0);
    else run ??= u0;
    const spans: [number, number][] = [];
    let y = w.y0;
    for (const [a, b] of cuts) {
      if (a > y) spans.push([y, a]);
      y = Math.max(y, b);
    }
    if (y < w.y1) spans.push([y, w.y1]);
    for (const [v0, v1] of spans) {
      if (v1 - v0 < 0.02) continue;
      const cy = (v0 + v1) / 2, hy = (v1 - v0) / 2;
      if (x) k.collide(um, cy, w.at, hu, hy, t + SKIN, metal ? 'metal' : 'concrete');
      else k.collide(w.at, cy, um, t + SKIN, hy, hu, metal ? 'metal' : 'concrete');
      if (w.lo) finish(k, w, -1, w.lo, u0, u1, Math.max(v0, w.loClip?.[0] ?? -999), Math.min(v1, w.loClip?.[1] ?? 999));
      if (w.hi) finish(k, w, 1, w.hi, u0, u1, Math.max(v0, w.hiClip?.[0] ?? -999), Math.min(v1, w.hiClip?.[1] ?? 999));
    }
  }
  endRun(edges[edges.length - 1]!);
}

export interface PortalOpts {
  /** The frame's outer faces along the way through, in world coordinates: the wall's faces and a little more. */
  lo: number;
  hi: number;
  sign?: SignName;
  /** Which face carries the sign: -1 the low side, 1 the high side, 0 both. */
  signSide?: -1 | 0 | 1;
  /** A shutter's roll housing over the head, on that side (0 both). */
  housing?: -1 | 0 | 1;
  /** The thin line of light on the head. Sodium unless it says otherwise. */
  glow?: Mat;
}

/**
 * The steel round a gate: two jambs, a head, a threshold, hazard on the jambs and one thin line of light. It returns the
 * hole to cut in the wall. The leaf itself belongs to the mission.
 */
export function portal(k: Kit, spec: MapSpec, gate: Pick<Gate, 'at' | 'yaw' | 'width' | 'height'>, o: PortalOpts): Hole {
  const g = k.geo;
  // A gate you walk east or west through sits in a wall that runs along Z.
  const zWall = Math.abs(Math.sin(gate.yaw)) > 0.5;
  const [gx, y, gz] = gate.at;
  const c = zWall ? gz : gx, plane = zWall ? gx : gz;
  const a = c - gate.width / 2, b = c + gate.width / 2, h = gate.height;
  const { lo, hi } = o;
  const box = (mat: Mat, tint: Rgb, u0: number, u1: number, v0: number, v1: number, d0: number, d1: number, bev = 0.05, faces = 0) => {
    g.use(mat).tint(tint[0], tint[1], tint[2]);
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, cd = (d0 + d1) / 2, hu = (u1 - u0) / 2, hv = (v1 - v0) / 2, hd = (d1 - d0) / 2;
    if (faces) {
      if (zWall) g.box(cd, cv, cu, hd, hv, hu, faces);
      else g.box(cu, cv, cd, hu, hv, hd, faces);
    } else if (zWall) g.bevel(cd, cv, cu, hd, hv, hu, bev);
    else g.bevel(cu, cv, cd, hu, hv, hd, bev);
  };
  const steel: Rgb = [0.4, 0.44, 0.5];
  const J = 0.5, H = 0.6;
  box('steelDark', steel, a - J, a, y, y + h + H, lo, hi);
  box('steelDark', steel, b, b + J, y, y + h + H, lo, hi);
  box('steelDark', steel, a - J, b + J, y + h, y + h + H, lo, hi);
  // Hazard down both jambs and the line of light across the head, on each face.
  for (const s of [-1, 1] as const) {
    const d = s < 0 ? lo : hi;
    const out = zWall ? (s > 0 ? FACE.px : FACE.nx) : (s > 0 ? FACE.pz : FACE.nz);
    for (const u of [a - J + 0.09, b + 0.09]) box('hazard', [0.8, 0.8, 0.8], u, u + J - 0.18, y + 0.12, y + h - 0.1, d - 0.012, d + 0.012, 0, out);
    box(o.glow ?? 'emissiveOrange', [1, 1, 1], a + 0.3, b - 0.3, y + h + 0.05, y + h + 0.09, d - 0.014, d + 0.014, 0, out | FACE.ny);
    if (o.housing !== undefined && (o.housing === 0 || o.housing === s)) {
      // The roll housing, proud of the wall over the head.
      const front = d + s * 0.5;
      box('panel', [0.3, 0.34, 0.4], a - J, b + J, y + h + H, y + h + H + 0.8, Math.min(d, front), Math.max(d, front), 0.12);
      box('hazard', [0.75, 0.75, 0.75], a - J + 0.2, b + J - 0.2, y + h + H + 0.08, y + h + H + 0.2, front - 0.012, front + 0.012, 0, out);
    }
    if (o.sign && (o.signSide === undefined || o.signSide === 0 || o.signSide === s)) {
      const yaw = zWall ? (s > 0 ? Math.PI / 2 : -Math.PI / 2) : (s > 0 ? 0 : Math.PI);
      const sd = d + s * 0.1;
      signPanel(k, zWall ? sd : c, y + h + 0.36, zWall ? c : sd, yaw, 1.84, 0.46, signId(o.sign), false);
    }
  }
  // Guide channels the leaf runs in.
  box('steel', [0.5, 0.54, 0.6], a - 0.05, a + 0.02, y, y + h, plane - 0.26, plane + 0.26, 0.01);
  box('steel', [0.5, 0.54, 0.6], b - 0.02, b + 0.05, y, y + h, plane - 0.26, plane + 0.26, 0.01);
  // Threshold: a steel plate with a hazard edge on each side.
  box('steel', [0.46, 0.5, 0.56], a, b, y, y + 0.024, lo - 0.25, hi + 0.25, 0.01);
  for (const d of [lo - 0.5, hi + 0.25]) box('hazard', [0.8, 0.8, 0.8], a, b, y + 0.012, y + 0.014, d, d + 0.25, 0, FACE.py);
  g.tint(1);
  spec.plan?.doors.push(zWall ? { x: plane, z: c, dx: 1, dz: 0, w: gate.width } : { x: c, z: plane, dx: 0, dz: 1, w: gate.width });
  spec.plan?.gates.push({ x: gx, z: gz, yaw: gate.yaw, w: gate.width, bay: true });
  return { a, b, y0: y, y1: y + h };
}

/** A floor: one clean slab to stand on, a tessellated top to look at. */
export function slabFloor(k: Kit, mat: Mat, tint: Rgb, x0: number, z0: number, x1: number, z1: number, y: number, step = 1.5, thick = 1): void {
  k.geo.use(mat).tint(tint[0], tint[1], tint[2]).gridStep(x0, y, z1, x1 - x0, 0, 0, 0, 0, z0 - z1, step);
  k.geo.tint(1);
  k.collide((x0 + x1) / 2, y - thick / 2, (z0 + z1) / 2, (x1 - x0) / 2, thick / 2, (z1 - z0) / 2, mat === 'steel' || mat === 'steelDark' ? 'metal' : 'concrete');
}

/** A roof over a room: a metre of slab with its underside at `y`. It is what keeps the night out of the light bake. */
export function lid(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, tint: Rgb, mat: Mat = 'panel', step = 4): void {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  k.collide(cx, y + 0.5, cz, hx, 0.5, hz, 'metal');
  // Every roof here was authored near black: lifted, so the lamps have something to land on.
  k.geo.use(mat).tint(tint[0] * 1.8, tint[1] * 1.8, tint[2] * 1.8).slab(cx, y + 0.5, cz, hx, 0.5, hz, step, FACE.ny);
  k.geo.use('concreteDark').tint(0.4).slab(cx, y + 0.5, cz, hx, 0.5, hz, 16, FACE.py);
  k.geo.tint(1);
}

/** Paint or a plate lying on a floor: a flat quad a hair above it. */
export function mark(k: Kit, mat: Mat, tint: Rgb | number, x0: number, z0: number, x1: number, z1: number, y: number): void {
  const g = k.geo.use(mat);
  if (typeof tint === 'number') g.tint(tint); else g.tint(tint[0], tint[1], tint[2]);
  g.box((x0 + x1) / 2, y, (z0 + z1) / 2, (x1 - x0) / 2, 0.001, (z1 - z0) / 2, FACE.py);
  g.tint(1);
}

export type LampHue = 'sodium' | 'white' | 'cyan' | 'red';
const HUES: Record<LampHue, { mat: Mat; rgb: number }> = {
  sodium: { mat: 'emissiveOrange', rgb: SODIUM },
  white: { mat: 'emissiveWhite', rgb: COLD_WHITE },
  cyan: { mat: 'emissiveCyan', rgb: VAT_CYAN },
  red: { mat: 'emissiveRed', rgb: WARN_RED },
};

/** A strip lamp, `len` long after `yaw`, hung `drop` metres under a roof on two rods. */
export function lamp(k: Kit, x: number, y: number, z: number, yaw: number, len: number, hue: LampHue, intensity: number, radius: number, drop = 0): void {
  const g = k.geo;
  k.push(x, y, z, yaw);
  g.use('steelDark').tint(0.5).bevel(0, 0.09, 0, len / 2 + 0.1, 0.09, 0.2, 0.03);
  if (drop > 0) for (const u of [-len / 3, len / 3]) g.box(u, 0.18 + drop / 2, 0, 0.018, drop / 2, 0.018, FACE.sides);
  g.tint(1).use(HUES[hue].mat).box(0, -0.02, 0, len / 2, 0.03, 0.12, FACE.ny | FACE.pz | FACE.nz);
  if (intensity > 0) k.light(0, -1.2, 0, HUES[hue].rgb, intensity, radius);
  k.pop();
}

export function sign(k: Kit, name: SignName, x: number, y: number, z: number, yaw: number, w = 2.6, lit = false): void {
  // Clear of the ribs, which stand 0.14 m off the wall.
  signPanel(k, x + Math.sin(yaw) * 0.05, y, z + Math.cos(yaw) * 0.05, yaw, w, w / 4, signId(name), lit);
}

const INK: Rgb = [1, 0.96, 0.78];

/** Numerals sprayed in the local XY plane facing +Z, centred on (x, y). */
export function numerals(k: Kit, text: string, x: number, y: number, z: number, h: number, rgb: Rgb = INK): void {
  const a = h * 0.58;
  for (let i = 0; i < text.length; i++) stencil(k, text[i] as StencilName, x + (i - (text.length - 1) / 2) * a, y, z, h, rgb);
}

/** The batch mark on every crate from Holdfast, "7742-F": four stencilled numerals, then a dash and an F in the same paint. */
export function batchMark(k: Kit, x: number, y: number, z: number, h: number, rgb: Rgb = INK): void {
  const a = h * 0.58;
  const at = (i: number) => x + (i - 2.5) * a;
  for (let i = 0; i < 4; i++) stencil(k, '7742'[i] as StencilName, at(i), y, z, h, rgb);
  const g = k.geo.use('paintWhite').tint(rgb[0], rgb[1], rgb[2]);
  g.box(at(4), y, z, a * 0.28, h * 0.05, 0.001, FACE.pz);
  g.box(at(5) - a * 0.24, y, z, h * 0.06, h * 0.36, 0.001, FACE.pz);
  g.box(at(5) + a * 0.04, y + h * 0.3, z, a * 0.3, h * 0.06, 0.001, FACE.pz);
  g.box(at(5) - a * 0.02, y + h * 0.02, z, a * 0.22, h * 0.055, 0.001, FACE.pz);
  g.tint(1);
}

export interface CrateOpts {
  sx?: number;
  sy?: number;
  sz?: number;
  /** Which faces carry the HOLDFAST label: 1 the local +Z face, -1 the other, 0 both, null neither. */
  label?: -1 | 0 | 1 | null;
  collide?: boolean;
}

/**
 * A HOLDFAST 7742-F crate: sheet steel in a welded frame, a hazard line under the lid, the port's name on a label and the
 * batch sprayed under it (in paint, not the hazard texture: that is for faces a metre wide). Its foot is at (x, y, z).
 */
export function crate(k: Kit, x: number, y: number, z: number, yaw: number, o: CrateOpts = {}): void {
  const g = k.geo;
  const sx = o.sx ?? 1.2, sy = o.sy ?? 1.0, sz = o.sz ?? 1.2;
  const hx = sx / 2, hz = sz / 2;
  const shade = 0.82 + k.rng() * 0.3;
  k.push(x, y, z, yaw);
  g.use('panel').tint(0.62 * shade, 0.7 * shade, 0.8 * shade).bevel(0, sy / 2, 0, hx - 0.03, sy / 2 - 0.02, hz - 0.03, 0.04);
  g.use('steelDark').tint(0.42, 0.46, 0.52);
  for (const ax of [1, -1]) for (const az of [1, -1]) g.box(ax * (hx - 0.035), sy / 2, az * (hz - 0.035), 0.035, sy / 2, 0.035, FACE.sides);
  g.bevel(0, sy - 0.04, 0, hx, 0.04, hz, 0.015);
  g.bevel(0, 0.04, 0, hx, 0.04, hz, 0.015);
  g.use('paintYellow').tint(0.74, 0.58, 0.12).box(0, sy - 0.15, 0, hx - 0.027, 0.04, hz - 0.027, FACE.sides);
  g.tint(1);
  const label = o.label === undefined ? 0 : o.label;
  if (label !== null) {
    for (const s of [1, -1] as const) {
      if (label !== 0 && label !== s) continue;
      k.push(0, 0, 0, s > 0 ? 0 : Math.PI);
      g.use('signs').quadUV(-0.4, sy * 0.56, hz - 0.025, 0.4, sy * 0.56 + 0.2, signId('HOLDFAST'));
      batchMark(k, 0, sy * 0.3, hz - 0.025, 0.32);
      k.pop();
    }
    // The freight number again on both ends, so it reads from either way along a belt.
    for (const s of [1, -1]) {
      k.push(0, 0, 0, (s * Math.PI) / 2);
      batchMark(k, 0, sy * 0.44, hx - 0.025, 0.3);
      k.pop();
    }
  }
  if (o.collide !== false) k.collide(0, sy / 2, 0, hx, sy / 2, hz, 'metal');
  k.pop();
}

/** Four crates on a pallet and up to two more on top: cover a metre high with a taller corner. `yaw` turns the labels. */
export function crateStack(k: Kit, x: number, y: number, z: number, yaw: number, top = 1): void {
  const g = k.geo;
  k.push(x, y, z, yaw);
  g.use('plywood').tint(0.5, 0.4, 0.28).bevel(0, 0.07, 0, 1.3, 0.07, 1.3, 0.012);
  g.tint(1);
  for (const [cx, cz] of [[-0.62, -0.62], [0.62, -0.62], [-0.62, 0.62], [0.62, 0.62]] as const) {
    crate(k, cx, 0.14, cz, 0, { collide: false, label: cz > 0 ? 1 : -1 });
  }
  k.collide(0, 0.57, 0, 1.24, 0.57, 1.24, 'metal');
  if (top >= 1) crate(k, -0.5, 1.14, 0.42, k.rand(-0.12, 0.12));
  if (top >= 2) crate(k, 0.66, 1.14, -0.5, k.rand(-0.2, 0.2), { sy: 0.8 });
  k.pop();
}

/** What a hook carries, hung by its feet from the local origin. `len` is its height, `v` 0 to 1 is which one it is. */
function stock(k: Kit, u: number, v: number, len: number, which: number): void {
  let seed = which;
  const rng: Rng = () => (seed = (seed * 7.31 + 0.137) % 1);
  k.push(u, v, 0, which * 6.28, 0, Math.PI);
  wrapped(k, len, rng, which > 0.6 ? [0.42, 0.44, 0.46] : [0.66, 0.63, 0.58], which < 0.7, true);
  k.pop();
}

/** A gambrel hook under (x, y, z): a bent bar with its point turned up. */
export function hook(k: Kit, x: number, y: number, z: number): void {
  k.geo.use('steel').tint(0.75, 0.8, 0.88).tube([x, y, z, x + 0.02, y - 0.09, z, x - 0.03, y - 0.19, z, x - 0.11, y - 0.19, z, x - 0.14, y - 0.1, z], 0.017, 5);
}

/**
 * A meat rail: a level I-beam from A to B hung from the roof at `ceil`, with a trolley and a hook every `every` metres.
 * `sacks` is the share of hooks that carry something. Nothing on it has a collider: it is all above the heads.
 */
export function hookRail(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, ceil: number, every = 2.4, sacks = 0, hookDrop = 0.5): void {
  const g = k.geo;
  k.ibeam(ax, y, az, bx, y, bz, 0.3, 0.22, 'steelDark');
  k.along(ax, y, az, bx, y, bz, len => {
    const rods = Math.max(1, Math.round(len / 6));
    g.use('steelDark').tint(0.45);
    for (let i = 0; i <= rods; i++) g.box((i / rods) * len, (ceil - y) / 2 + 0.15, 0, 0.025, (ceil - y) / 2 - 0.15, 0.025, FACE.sides);
    for (let u = every / 2; u < len - 0.3; u += every) {
      g.use('steel').tint(0.75, 0.8, 0.88).bevel(u, -0.22, 0, 0.1, 0.07, 0.06, 0.02);
      g.box(u, -0.29 - hookDrop / 2, 0, 0.014, hookDrop / 2, 0.014, FACE.sides);
      hook(k, u, -0.29 - hookDrop, 0);
      if (k.rng() < sacks) stock(k, u, -0.33 - hookDrop, 1.6 + k.rng() * 0.35, k.rng());
    }
    g.tint(1);
  });
}

/** Blood, as everything here leaves it. */
export const BLOOD: Rgb = [0.42, 0.02, 0.022];
export const RUST_RUN: Rgb = [0.34, 0.2, 0.13];
export const GREASE: Rgb = [0.05, 0.055, 0.06];

/** Runs down a wall face at (x, z): `yaw` turns +Z out of the wall, `w` is how wide the stained part is. */
export function drips(k: Kit, rng: Rng, x: number, z: number, yaw: number, w: number, y0: number, y1: number, count: number, rgb: Rgb): void {
  k.push(x, 0, z, yaw);
  runs(k, rgb, -w / 2, w / 2, y0, y1, 0.026, count, rng);
  k.pop();
}

/** A wet patch or an old stain on a floor. Each one lies a hair higher than the last, so two that overlap never flicker. */
export function stain(k: Kit, rng: Rng, x: number, y: number, z: number, r: number, rgb: Rgb, stretch = 1, yaw = 0): void {
  blot(k, 'wet', rgb === BLOOD ? WET.blood : rgb === GREASE ? WET.grease : rgb, x, y + 0.0165 + rng() * 0.006, z, r, rng, stretch, yaw);
}

const grime = (x: number, y: number, z: number): number => 0.62 + 0.38 * noise(x * 0.23, y * 0.23, z * 0.23) - 0.26 * Math.max(0, noise(x * 0.9 + 40, y * 0.9, z * 0.9) - 0.5);

/** Walls: dark at the foot and streaked down their height. Floors: worn paths and black grease. */
const mineral: Shade = (x, y, z, up, out) => {
  let v = grime(x, y, z);
  if (up > 0.5) v *= 0.72 + 0.5 * noise(x * 0.5, 9, z * 0.5);
  else {
    v *= 0.7 + 0.42 * noise(x * 1.3, y * 0.12, z * 1.3);
    const foot = y > -1 ? y : 9;
    if (foot < 1.2) v *= 0.55 + 0.38 * Math.max(0, foot);
  }
  out[0] = v; out[1] = v * 0.99; out[2] = v * 0.97;
};
/** Sheet metal: the same, with rust where the damp has sat. */
const metal: Shade = (x, y, z, _up, out) => {
  const v = grime(x, y, z) * (0.78 + 0.32 * noise(x * 1.1, y * 0.14, z * 1.1));
  const rust = Math.min(1, Math.max(0, noise(x * 0.42 + 7, y * 0.3, z * 0.42) - 0.6) * 4);
  out[0] = v * (1 + 0.12 * rust); out[1] = v * (1 - 0.3 * rust); out[2] = v * (1 - 0.52 * rust);
};

/** The last thing done to the map: age every big surface in place. */
export function age(k: Kit): void {
  weather(k, { concrete: mineral, concreteDark: mineral, tile: mineral, panel: metal, steel: metal, steelDark: metal, rust: metal });
}
