/**
 * The Deep Lines' shared parts: walls with holes for the gates, ceilings, door portals, pipe mains that collide, cage
 * lamps and hanging chain. Every room file builds from these, so the five rooms read as one works.
 *
 * Walls. A room's walls stand outside its plan rectangle, so the room keeps its size. A wall with a gate in it is centred
 * on the gate instead: the mission's door leaf (0.3 m, `campaign/doors.ts`) then slides inside the wall's thickness.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit, Opening, WallOpts } from '../../kit/kit';
import { pipe } from '../../kit/props';
import type { MapSpec } from '../spec';
import type { Gate } from './plan';

export type Rgb = readonly [number, number, number];

/** The works' colours: soot over concrete, tallow-stained steel, the cold room's enamel. */
export const TONE = {
  soot: [0.5, 0.47, 0.44],
  sootDark: [0.3, 0.28, 0.27],
  steel: [0.5, 0.52, 0.56],
  steelDark: [0.3, 0.31, 0.34],
  tallowPipe: [0.62, 0.5, 0.34],
  tallowStain: [0.42, 0.3, 0.16],
  enamel: [0.82, 0.88, 0.92],
  frost: [0.9, 0.96, 1],
  shroud: [0.58, 0.6, 0.6],
  shroudDark: [0.36, 0.38, 0.4],
  pressGreen: [0.3, 0.38, 0.36],
  pressDark: [0.2, 0.23, 0.25],
} as const satisfies Record<string, Rgb>;

/** Lamp colours. Fire in the gallery, the boil under the bridge, cold tubes in the Tallow Line, gold behind the bulkhead. */
export const GLOW = {
  fire: 0xff7a2e,
  ember: 0xff5a1c,
  boil: 0xff9a3c,
  boilDeep: 0xc86a22,
  cold: 0xcfe4ff,
  booth: 0xc4ead6,
  gold: 0xffc65e,
} as const;

/** A hole in a wall, by where it is in the world: the middle of its foot, how wide, and from what height to what height. */
export interface Hole { x: number; z: number; w: number; y0: number; y1: number }

export const holeOf = (g: Gate): Hole => ({ x: g.at[0], z: g.at[2], w: g.width, y0: g.at[1], y1: g.at[1] + g.height });

/**
 * A wall from A to B with holes cut in it. Its finished face is on the right of travel, so walk it with the room on your
 * right: a north wall west to east, a south wall east to west, a west wall south to north, an east wall north to south.
 */
export function wall(k: Kit, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, holes: readonly Hole[] = [], o: WallOpts = {}): void {
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const openings: Opening[] = holes.map(h => {
    const u = (h.x - ax) * ux + (h.z - az) * uz;
    return { u0: u - h.w / 2, u1: u + h.w / 2, v0: h.y0, v1: h.y1 };
  });
  k.wall(ax, az, bx, bz, y0, y1, { thick: 1, cap: false, bay: 4, lift: 2.5, ...o, openings });
}

/** A slab overhead: its underside is at `y`. Only the underside is drawn; nobody sees the rest. */
export function ceiling(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, mat: Mat = 'concreteDark', tint: Rgb = TONE.sootDark, thick = 0.8): void {
  const g = k.geo.use(mat).tint(tint[0], tint[1], tint[2]);
  g.slab((x0 + x1) / 2, y + thick / 2, (z0 + z1) / 2, (x1 - x0) / 2, thick / 2, (z1 - z0) / 2, 4, FACE.ny);
  g.tint(1);
  k.collide((x0 + x1) / 2, y + thick / 2, (z0 + z1) / 2, (x1 - x0) / 2, thick / 2, (z1 - z0) / 2, 'concrete');
}

/** A bevelled box with a collider, tinted. */
export function solid(k: Kit, mat: Mat, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tint: Rgb | null = null, bev = 0.05): void {
  const g = k.geo.use(mat);
  if (tint) g.tint(tint[0], tint[1], tint[2]);
  g.bevel((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, bev);
  g.tint(1);
  const surface = mat === 'concrete' || mat === 'concreteDark' || mat === 'tile' ? 'concrete' : 'metal';
  k.collide((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, surface);
}

/** A bevelled box to look at, tinted, no collider. */
export function trim(k: Kit, mat: Mat, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tint: Rgb | null = null, bev = 0.03): void {
  const g = k.geo.use(mat);
  if (tint) g.tint(tint[0], tint[1], tint[2]);
  g.bevel((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, bev);
  g.tint(1);
}

export interface PortalOpts {
  /** How far the frame stands off the gate's plane, either way. The wall it sits in is 0.5 either way. */
  depth?: number;
  /** Width of a jamb. */
  jamb?: number;
  /** The thin lit line over the door: warm for the way on, none for a door that should not be seen in the dark. */
  line?: Mat | null;
  /** Hazard paint on the header. */
  hazard?: boolean;
  /** Which faces carry the lit line: both, or only the side the player arrives from (`-1`), or leaves by (`1`). */
  lineSide?: -1 | 0 | 1;
}

/**
 * The steel frame round a gate: two jambs, a header and a sill plate, with a slot down the middle for the leaf. Drawn in
 * the gate's own frame: local X is across the opening, local -Z the way through it.
 */
export function portal(k: Kit, spec: MapSpec, gate: Gate, o: PortalOpts = {}): void {
  const depth = o.depth ?? 0.72;
  const jamb = o.jamb ?? 0.5;
  const [x, y, z] = gate.at;
  const hw = gate.width / 2, h = gate.height;
  const g = k.geo;
  k.push(x, y, z, gate.yaw);
  // Each jamb and the header are two halves with a 0.36 m slot between them, where the leaf runs.
  for (const s of [1, -1]) {
    const zc = s * (0.18 + (depth - 0.18) / 2), hz = (depth - 0.18) / 2;
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
    for (const side of [1, -1]) g.bevel(side * (hw + jamb / 2), h / 2 + jamb / 2, zc, jamb / 2, h / 2 + jamb / 2, hz, 0.05);
    g.bevel(0, h + jamb / 2, zc, hw, jamb / 2, hz, 0.05);
    // Bolted cover plates up each jamb, so it reads as fabricated, not cast.
    g.use('steel').tint(TONE.steel[0], TONE.steel[1], TONE.steel[2]);
    for (const side of [1, -1]) {
      for (let v = 0.5; v < h - 0.2; v += 1.1) g.bevel(side * (hw + jamb / 2), v, s * (depth + 0.012), jamb / 2 - 0.09, 0.2, 0.014, 0.01);
    }
    if (o.hazard !== false) {
      g.use('hazard').tint(0.7);
      g.box(0, h + jamb / 2, s * (depth + 0.008), hw - 0.1, jamb / 2 - 0.1, 0.008, s > 0 ? FACE.pz : FACE.nz);
    }
    const line = o.line === undefined ? 'emissiveOrange' : o.line;
    if (line && (o.lineSide === undefined || o.lineSide === 0 || o.lineSide === s)) {
      g.use(line).tint(1);
      g.box(0, h + 0.05, s * (depth + 0.01), hw - 0.25, 0.018, 0.01, s > 0 ? FACE.pz : FACE.nz);
    }
  }
  g.tint(1);
  // The sill: a steel threshold flush with the floor.
  g.use('steel').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  g.box(0, 0.012, 0, hw, 0.012, depth, FACE.py);
  g.tint(1);
  // The jambs are solid; the header is too.
  for (const side of [1, -1]) k.collide(side * (hw + jamb / 2), h / 2, 0, jamb / 2, h / 2, depth, 'metal');
  k.collide(0, h + jamb / 2, 0, hw + jamb, jamb / 2, depth, 'metal');
  k.pop();
  const through = [-Math.sin(gate.yaw), -Math.cos(gate.yaw)] as const;
  spec.plan?.doors.push({ x, z, dx: through[0], dz: through[1], w: gate.width });
  spec.plan?.gates.push({ x, z, yaw: gate.yaw, w: gate.width, bay: true });
}

/**
 * A pipe main along axis-aligned points, with a box collider on every straight so nobody walks through it. `collide`
 * false is for runs overhead.
 */
export function main(k: Kit, pts: readonly number[], r: number, mat: Mat = 'rust', tint: Rgb = TONE.tallowPipe, collide = true, every = 4): void {
  k.geo.tint(tint[0], tint[1], tint[2]);
  pipe(k, pts, r, mat, every, 12, false);
  k.geo.tint(1);
  if (!collide) return;
  const n = pts.length / 3;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i * 3]!, ay = pts[i * 3 + 1]!, az = pts[i * 3 + 2]!;
    const bx = pts[i * 3 + 3]!, by = pts[i * 3 + 4]!, bz = pts[i * 3 + 5]!;
    k.collide((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, Math.abs(bx - ax) / 2 + r, Math.abs(by - ay) / 2 + r, Math.abs(bz - az) / 2 + r, 'metal');
  }
}

/** A saddle clamp holding a pipe of radius `r` to a wall or floor: a strap and a foot. `axis` is the way the pipe runs. */
export function saddle(k: Kit, x: number, y: number, z: number, r: number, axis: 'x' | 'z', footDx: number, footDy: number, footDz: number): void {
  const g = k.geo.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  const w = 0.09;
  if (axis === 'x') g.cyl(x - w, y, z, x + w, y, z, r * 1.12, r * 1.12, 12, true, true);
  else g.cyl(x, y, z - w, x, y, z + w, r * 1.12, r * 1.12, 12, true, true);
  const fx = x + footDx / 2, fy = y + footDy / 2, fz = z + footDz / 2;
  g.bevel(fx, fy, fz, Math.max(Math.abs(footDx) / 2, axis === 'x' ? w : 0.07), Math.max(Math.abs(footDy) / 2, 0.07), Math.max(Math.abs(footDz) / 2, axis === 'z' ? w : 0.07), 0.02);
  g.tint(1);
}

/** A handwheel valve standing off a pipe: stem, yoke and a spoked wheel facing along `axis`, the way `dir` says. */
export function valve(k: Kit, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', r = 0.28, paint: Mat = 'paintRed', dir: 1 | -1 = 1): void {
  const g = k.geo;
  const d: [number, number, number] = axis === 'x' ? [dir, 0, 0] : axis === 'y' ? [0, dir, 0] : [0, 0, dir];
  g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  g.cyl(x, y, z, x + d[0] * 0.5, y + d[1] * 0.5, z + d[2] * 0.5, 0.05, 0.05, 8, false, true);
  g.cyl(x, y, z, x + d[0] * 0.2, y + d[1] * 0.2, z + d[2] * 0.2, 0.13, 0.1, 10, false, true);
  g.use(paint).tint(0.7, 0.34, 0.26);
  const wx = x + d[0] * 0.5, wy = y + d[1] * 0.5, wz = z + d[2] * 0.5;
  // The rim, as a ring of short tubes, and four spokes.
  const ring: number[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
    if (axis === 'x') ring.push(wx, wy + c, wz + s);
    else if (axis === 'y') ring.push(wx + c, wy, wz + s);
    else ring.push(wx + c, wy + s, wz);
  }
  g.tube(ring, 0.028, 6);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
    if (axis === 'x') g.tube([wx, wy, wz, wx, wy + c, wz + s], 0.018, 5);
    else if (axis === 'y') g.tube([wx, wy, wz, wx + c, wy, wz + s], 0.018, 5);
    else g.tube([wx, wy, wz, wx + c, wy + s, wz], 0.018, 5);
  }
  g.tint(1);
}

/**
 * A bulkhead lamp in a wire cage on a wall or ceiling, with its baked light. `nx`, `ny`, `nz` is the way it faces (out of
 * the surface). The lens is a thin inset line, not a glowing brick.
 */
export function cageLamp(k: Kit, x: number, y: number, z: number, nx: number, ny: number, nz: number, lens: Mat, color: number, intensity: number, radius: number): void {
  const g = k.geo;
  // A frame whose local +Z is the facing direction.
  const yaw = Math.atan2(nx, nz), pitch = 0;
  if (Math.abs(ny) > 0.5) k.push(x, y, z, 0, 0, 0);
  else k.push(x, y, z, yaw, pitch);
  if (Math.abs(ny) > 0.5) {
    const s = Math.sign(ny);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]).bevel(0, s * 0.05, 0, 0.3, 0.05, 0.16, 0.02);
    g.use(lens).tint(1).box(0, s * 0.13, 0, 0.22, 0.03, 0.06, FACE.all);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
    for (const u of [-0.24, -0.08, 0.08, 0.24]) g.box(u, s * 0.14, 0, 0.008, 0.06, 0.12, FACE.all);
    g.box(0, s * 0.2, 0, 0.26, 0.008, 0.008, FACE.all);
  } else {
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]).bevel(0, 0, 0.05, 0.16, 0.3, 0.05, 0.02);
    g.use(lens).tint(1).box(0, 0, 0.13, 0.06, 0.22, 0.03, FACE.all);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
    for (const v of [-0.24, -0.08, 0.08, 0.24]) g.box(0, v, 0.14, 0.12, 0.008, 0.06, FACE.all);
    g.box(0, 0, 0.2, 0.008, 0.26, 0.008, FACE.all);
  }
  g.tint(1);
  k.pop();
  if (intensity > 0) k.light(x + nx * 0.9, y + ny * 0.9, z + nz * 0.9, color, intensity, radius);
}

/** Chain hanging straight down from (x, y1, z) to y0: alternate flat links, cheap and readable. */
export function chain(k: Kit, x: number, y0: number, y1: number, z: number, link = 0.16): void {
  const g = k.geo.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  let i = 0;
  for (let y = y1 - link / 2; y > y0; y -= link * 0.82) {
    if (i++ % 2 === 0) g.box(x, y, z, 0.035, link / 2, 0.012, FACE.sides);
    else g.box(x, y, z, 0.012, link / 2, 0.035, FACE.sides);
  }
  g.tint(1);
}

/** A hook drawn as one bent bar: shank down from (x, y, z), then the J. It opens toward +`open` on the given axis. */
export function hook(k: Kit, x: number, y: number, z: number, size: number, axis: 'x' | 'z' = 'x', r = size * 0.11, mat: Mat = 'steel'): void {
  const pts: number[] = [];
  const put = (u: number, v: number) => (axis === 'x' ? pts.push(x + u, y + v, z) : pts.push(x, y + v, z + u));
  put(0, 0);
  put(0, -size * 0.7);
  // The bowl: a three-quarter circle of radius `size / 2` to the +u side of the shank's foot.
  const R = size * 0.5;
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI + (i / 10) * Math.PI * 1.25;
    put(R + Math.cos(a) * R, -size * 0.7 + Math.sin(a) * R);
  }
  k.geo.use(mat).tint(TONE.steel[0], TONE.steel[1], TONE.steel[2]).tube(pts, r, 8);
  k.geo.tint(1);
}

/** A stain on the floor: a flat dark patch a hair above it. */
export function stain(k: Kit, x: number, y: number, z: number, hx: number, hz: number, tint: Rgb = TONE.tallowStain, mat: Mat = 'rubber'): void {
  k.geo.use(mat).tint(tint[0], tint[1], tint[2]).box(x, y + 0.006, z, hx, 0.004, hz, FACE.py);
  k.geo.tint(1);
}

/** A grating let into a floor: a hazard-edged frame and the grate itself. Looked at only; the floor under it holds you. */
export function floorGrate(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number): void {
  const g = k.geo;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]).box(cx, y + 0.012, cz, hx + 0.14, 0.012, hz + 0.14, FACE.py | FACE.sides);
  g.use('rubber').tint(0.04, 0.04, 0.05).box(cx, y + 0.02, cz, hx, 0.006, hz, FACE.py);
  g.use('grate').tint(0.55, 0.57, 0.62).slab(cx, y + 0.034, cz, hx, 0.008, hz, 2, FACE.py);
  g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  const bars = Math.max(1, Math.round((x1 - x0) / 2));
  for (let i = 1; i < bars; i++) g.box(x0 + ((x1 - x0) * i) / bars, y + 0.04, cz, 0.05, 0.012, hz, FACE.py | FACE.px | FACE.nx);
  g.tint(1);
}
