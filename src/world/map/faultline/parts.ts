/**
 * Building parts for the two big combined-arms PVP maps (Salt Fault here, Iron Front in `../frontline`). Each part draws its
 * geometry and lays its colliders in one call, in world space, so a base can be mirrored by calling the same builder twice.
 *
 * Layers on a ground at height y, so painted surfaces never share a plane: ground y, crust patches +0.015, aprons +0.03,
 * roads +0.045, paint +0.06, and paint on paint +0.07. None has a collider.
 */
import { FACE, type Mat } from '../../kit/geo';
import { type Kit, surfaceOf, type WallOpts } from '../../kit/kit';
import type { SurfaceKind } from '../../../core/contracts';

export type Rgb = readonly [number, number, number];
export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
export interface Rect { x0: number; z0: number; x1: number; z1: number }

export const LAYER = { crust: 0.015, apron: 0.03, road: 0.045, paint: 0.06, mark: 0.07 } as const;

/** `outer` minus every hole, as rectangles that do not overlap. Holes may overlap each other and stick out of `outer`. */
export function subtractRects(outer: Rect, holes: readonly Rect[]): Rect[] {
  const xs = new Set<number>([outer.x0, outer.x1]);
  for (const h of holes) {
    if (h.x0 > outer.x0 && h.x0 < outer.x1) xs.add(h.x0);
    if (h.x1 > outer.x0 && h.x1 < outer.x1) xs.add(h.x1);
  }
  const cuts = [...xs].sort((a, b) => a - b);
  const out: Rect[] = [];
  let open: Rect[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const xa = cuts[i]!, xb = cuts[i + 1]!;
    const spans = holes
      .filter(h => h.x0 < xb && h.x1 > xa && h.z0 < outer.z1 && h.z1 > outer.z0)
      .map(h => [Math.max(h.z0, outer.z0), Math.min(h.z1, outer.z1)] as const)
      .sort((a, b) => a[0] - b[0]);
    const strip: Rect[] = [];
    let z = outer.z0;
    for (const [a, b] of spans) {
      if (a > z) strip.push({ x0: xa, z0: z, x1: xb, z1: a });
      z = Math.max(z, b);
    }
    if (z < outer.z1) strip.push({ x0: xa, z0: z, x1: xb, z1: outer.z1 });
    // A strip's rectangle carries on from the last strip's when it has the same ends.
    const next: Rect[] = [];
    for (const r of strip) {
      const prev = open.find(p => p.z0 === r.z0 && p.z1 === r.z1 && p.x1 === r.x0);
      if (prev) { prev.x1 = r.x1; next.push(prev); } else { out.push(r); next.push(r); }
    }
    open = next;
  }
  return out;
}

/** A flat tinted sheet facing up, no collider. */
export function groundPatch(k: Kit, mat: Mat, tint: Rgb, x0: number, z0: number, x1: number, z1: number, y: number, step: number): void {
  const g = k.geo.use(mat).tint(tint[0], tint[1], tint[2]);
  g.gridStep(x0, y, z1, x1 - x0, 0, 0, 0, 0, z0 - z1, step);
  g.tint(1);
}

/** Ground over each rectangle: a sheet on top and one box under it, `thick` deep. */
export function layGround(k: Kit, rects: readonly Rect[], mat: Mat, tint: Rgb, y: number, thick: number, step: number, surface: SurfaceKind): void {
  for (const r of rects) {
    groundPatch(k, mat, tint, r.x0, r.z0, r.x1, r.z1, y, step);
    k.collide((r.x0 + r.x1) / 2, y - thick / 2, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, thick / 2, (r.z1 - r.z0) / 2, surface);
  }
}

/** Paint on a flat surface: one quad facing up. */
export function paint(k: Kit, mat: Mat, tint: Rgb, x0: number, z0: number, x1: number, z1: number, y: number): void {
  const g = k.geo.use(mat).tint(tint[0], tint[1], tint[2]);
  g.quad(x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0);
  g.tint(1);
}

/** A solid bevelled block from corner to corner, tinted, with its collider. */
export function solid(
  k: Kit, mat: Mat, tint: Rgb, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
  opts: { bev?: number; noClimb?: boolean; collide?: boolean; surface?: SurfaceKind } = {},
): void {
  const g = k.geo.use(mat).tint(tint[0], tint[1], tint[2]);
  g.bevel((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, opts.bev ?? 0.08);
  g.tint(1);
  if (opts.collide === false) return;
  const put = () => k.collide((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, opts.surface ?? surfaceOf(mat));
  if (opts.noClimb) k.noClimb(put); else put();
}

/**
 * A walkable slab with its top at exactly `y`: a tessellated top, an underside and edges, and one collider. For decks, roofs
 * and shelves a man stands on, where the height must be a nav level to the centimetre.
 */
export function deck(
  k: Kit, mat: Mat, tint: Rgb, x0: number, z0: number, x1: number, z1: number, y: number, thick: number,
  opts: { step?: number; under?: Mat; surface?: SurfaceKind; faces?: number } = {},
): void {
  const g = k.geo;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  const faces = opts.faces ?? FACE.all;
  g.use(mat).tint(tint[0], tint[1], tint[2]);
  g.slab(cx, y - thick / 2, cz, hx, thick / 2, hz, opts.step ?? 4, faces & (FACE.py | FACE.sides));
  if (faces & FACE.ny) {
    g.use(opts.under ?? 'concreteDark').tint(tint[0] * 0.7, tint[1] * 0.7, tint[2] * 0.72);
    g.slab(cx, y - thick / 2, cz, hx, thick / 2, hz, 6, FACE.ny);
  }
  g.tint(1);
  k.collide(cx, y - thick / 2, cz, hx, thick / 2, hz, opts.surface ?? surfaceOf(mat));
}

/** A paved road along `pts` at `y`: the strip, a worn line down each side and dashes down the middle. */
export function road(
  k: Kit, pts: readonly Vec2[], width: number, y: number,
  look: { mat: Mat; tint: Rgb; edge: Rgb; dash: Rgb | null },
): void {
  const g = k.geo;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    k.along(a[0], y, a[1], b[0], y, b[1], len => {
      // The strip runs half a width past each end, so two legs of a bend close the corner between them.
      const over = i + 2 < pts.length || i > 0 ? width / 2 : 0;
      const u0 = i > 0 ? -over : 0, u1 = i + 2 < pts.length ? len + over : len;
      g.use(look.mat).tint(look.tint[0], look.tint[1], look.tint[2]);
      g.gridStep(u0, i * 0.004, width / 2, u1 - u0, 0, 0, 0, 0, -width, 12);
      g.use('paintWhite').tint(look.edge[0], look.edge[1], look.edge[2]);
      for (const s of [-1, 1]) g.box(len / 2, 0.016 + i * 0.004, s * (width / 2 - 0.5), len / 2, 0.004, 0.14, FACE.py);
      if (look.dash) {
        g.use('paintYellow').tint(look.dash[0], look.dash[1], look.dash[2]);
        for (let u = 5; u < len - 5; u += 11) g.box(u, 0.016 + i * 0.004, 0, 2.2, 0.004, 0.13, FACE.py);
      }
      g.tint(1);
    });
  }
}

/** A solid ramp: the plane to run on, a retaining wall down each side, and boxes under it so nothing gets beneath. */
export function solidRamp(
  k: Kit, ax: number, az: number, y0: number, bx: number, bz: number, y1: number, w: number, mat: Mat, tint: Rgb, wallMat: Mat = 'concrete',
): void {
  const g = k.geo;
  const dx = bx - ax, dz = bz - az;
  const run = Math.hypot(dx, dz);
  const nx = -dz / run, nz = dx / run;
  g.tint(tint[0], tint[1], tint[2]);
  k.ramp(ax, az, y0, bx, bz, y1, w, mat, 0.6, false);
  g.tint(1);
  // A retaining wall down each side, from the ground up to the plane. Where the plane meets the ground the wall is a
  // triangle: the kit's own sloped wall draws a face with no area there, which shades as a glare spot.
  const foot0 = Math.min(y0, y1);
  const segs = Math.max(2, Math.ceil(run / 5));
  k.along(ax, 0, az, bx, 0, bz, len => {
    for (const side of [-1, 1]) {
      const z = (side * w) / 2;
      for (let i = 0; i < segs; i++) {
        const u0 = (i / segs) * len, u1 = ((i + 1) / segs) * len;
        const t0 = y0 + ((y1 - y0) * i) / segs, t1 = y0 + ((y1 - y0) * (i + 1)) / segs;
        const shade = 0.78 + ((i * 7 + (side > 0 ? 3 : 0)) % 5) * 0.045;
        g.use(wallMat).tint(tint[0] * shade, tint[1] * shade, tint[2] * shade);
        if (t0 - foot0 < 1e-4) {
          if (side > 0) g.tri(u0, foot0, z, u1, foot0, z, u1, t1, z); else g.tri(u0, foot0, z, u1, t1, z, u1, foot0, z);
        } else if (t1 - foot0 < 1e-4) {
          if (side > 0) g.tri(u0, foot0, z, u1, foot0, z, u0, t0, z); else g.tri(u0, foot0, z, u0, t0, z, u1, foot0, z);
        } else if (side > 0) g.quad(u0, foot0, z, u1, foot0, z, u1, t1, z, u0, t0, z);
        else g.quad(u1, foot0, z, u0, foot0, z, u0, t0, z, u1, t1, z);
      }
    }
    g.tint(1);
  });
  const hw = w / 2;
  // The high end, closed.
  const top = Math.max(y0, y1), foot = Math.min(y0, y1);
  const hxEnd = y1 > y0 ? bx : ax, hzEnd = y1 > y0 ? bz : az;
  k.push(hxEnd, 0, hzEnd, Math.atan2(-dz, dx));
  g.use(wallMat).tint(0.82);
  const face = y1 > y0 ? 1 : -1;
  g.box(face * 0.02, (top + foot) / 2 - 0.3, 0, 0.02, (top - foot) / 2 - 0.3, hw, face > 0 ? FACE.px : FACE.nx);
  g.tint(1);
  k.pop();
  // Steps of solid under the plane, kept below it.
  const steps = Math.max(2, Math.ceil(run / 4));
  for (let i = 0; i < steps; i++) {
    const f0 = i / steps, f1 = (i + 1) / steps;
    const lowY = y0 + (y1 - y0) * (y1 > y0 ? f0 : f1);
    const h = lowY - foot - 0.7;
    if (h < 0.4) continue;
    const mx = ax + dx * (f0 + f1) / 2, mz = az + dz * (f0 + f1) / 2;
    k.push(mx, foot, mz, Math.atan2(-dz, dx));
    k.collide(0, h / 2, 0, run / steps / 2, h / 2, w / 2, surfaceOf(mat));
    k.pop();
  }
}

/**
 * A wall from A to B whose panelled front looks toward (nx, nz). The kit puts the front on the right of travel, so the ends are
 * swapped when that is the wrong side, and openings are measured from A either way.
 */
export function wallFacing(k: Kit, ax: number, az: number, bx: number, bz: number, nx: number, nz: number, y0: number, y1: number, opts: WallOpts = {}): void {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if ((-dz) * nx + dx * nz >= 0) { k.wall(ax, az, bx, bz, y0, y1, opts); return; }
  const openings = opts.openings?.map(o => ({ ...o, u0: len - o.u1, u1: len - o.u0 }));
  k.wall(bx, bz, ax, az, y0, y1, openings ? { ...opts, openings } : opts);
}

/** A crenellated parapet along the line A to B, its foot at `y`: merlons with firing gaps between, each with a collider. */
export function parapet(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, tint: Rgb, opts: { h?: number; thick?: number; merlon?: number; gap?: number } = {}): void {
  const h = opts.h ?? 1.25, t = opts.thick ?? 0.5, m = opts.merlon ?? 3.4, gap = opts.gap ?? 1.1;
  const g = k.geo;
  k.along(ax, y, az, bx, y, bz, len => {
    const n = Math.max(1, Math.round((len + gap) / (m + gap)));
    const ml = (len - (n - 1) * gap) / n;
    // The low kerb under the gaps: cover for a man lying down, and it keeps a body on the wall.
    g.use('concreteDark').tint(tint[0] * 0.78, tint[1] * 0.78, tint[2] * 0.8);
    g.bevel(len / 2, 0.22, 0, len / 2, 0.22, t / 2 + 0.04, 0.04);
    k.collide(len / 2, 0.22, 0, len / 2, 0.22, t / 2, 'concrete', false);
    for (let i = 0; i < n; i++) {
      const u = i * (ml + gap) + ml / 2;
      const shade = 0.9 + ((i * 37) % 11) / 60;
      g.use('concrete').tint(tint[0] * shade, tint[1] * shade, tint[2] * shade);
      g.bevel(u, h / 2 + 0.2, 0, ml / 2, h / 2 - 0.2, t / 2, 0.07);
      k.collide(u, h / 2 + 0.2, 0, ml / 2, h / 2 - 0.2, t / 2, 'concrete', false);
    }
    g.tint(1);
  });
}

/** Landing pad paint: a ring, a centre H (unless `letter` is false) and eight edge lamps set flush. `y` is the surface it lies on. */
export function helipadMarks(k: Kit, x: number, y: number, z: number, r: number, tint: Rgb, lamp: Mat = 'emissiveWhite', letter = true): void {
  const g = k.geo;
  const seg = 28;
  g.use('paintWhite').tint(tint[0], tint[1], tint[2]);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const ri = r - 0.45;
    g.quad(
      x + Math.cos(a0) * ri, y + LAYER.paint, z + Math.sin(a0) * ri, x + Math.cos(a1) * ri, y + LAYER.paint, z + Math.sin(a1) * ri,
      x + Math.cos(a1) * r, y + LAYER.paint, z + Math.sin(a1) * r, x + Math.cos(a0) * r, y + LAYER.paint, z + Math.sin(a0) * r,
    );
  }
  if (letter) {
    const s = r * 0.34;
    g.box(x - s, y + LAYER.paint, z, 0.32, 0.004, s * 1.25, FACE.py);
    g.box(x + s, y + LAYER.paint, z, 0.32, 0.004, s * 1.25, FACE.py);
    g.box(x, y + LAYER.paint, z, s - 0.32, 0.004, 0.32, FACE.py);
  }
  g.use(lamp).tint(1);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    g.box(x + Math.cos(a) * (r + 0.5), y + 0.05, z + Math.sin(a) * (r + 0.5), 0.14, 0.05, 0.14);
  }
  g.tint(1);
}

/** A painted vehicle bay: a box outline `hw` by `hl` (half sizes, long way along the heading) and a chevron at its nose. */
export function bayMarks(k: Kit, x: number, y: number, z: number, yaw: number, hw: number, hl: number, tint: Rgb, mat: Mat = 'paintYellow'): void {
  const g = k.geo;
  // Local +X is the bay's long way.
  k.push(x, y + LAYER.paint, z, yaw);
  g.use(mat).tint(tint[0], tint[1], tint[2]);
  g.box(0, 0, hw, hl, 0.004, 0.11, FACE.py);
  g.box(0, 0, -hw, hl, 0.004, 0.11, FACE.py);
  g.box(-hl, 0, 0, 0.11, 0.004, hw - 0.11, FACE.py);
  // The two arms of the chevron, each wound to face up.
  const e = hw * 0.55;
  g.quad(hl - 1.6, 0.004, 0.12, hl - 2.6, 0.004, e, hl - 1.5, 0.004, e, hl - 0.5, 0.004, 0.12);
  g.quad(hl - 1.6, 0.004, -0.12, hl - 0.5, 0.004, -0.12, hl - 1.5, 0.004, -e, hl - 2.6, 0.004, -e);
  g.tint(1);
  k.pop();
}

/**
 * A row of bollards from A toward B, every 2 m, each in the middle of a nav cell so the cell between stays open: a man and a
 * motorcycle pass between, a Jackal and anything wider do not.
 */
export function bollards(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, tint: Rgb): void {
  const g = k.geo;
  const len = Math.hypot(bx - ax, bz - az) || 1;
  const n = Math.floor(len / 2);
  for (let i = 0; i <= n; i++) {
    const x = Math.floor(ax + ((bx - ax) / len) * i * 2) + 0.5, z = Math.floor(az + ((bz - az) / len) * i * 2) + 0.5;
    g.use('concrete').tint(tint[0], tint[1], tint[2]);
    g.bevel(x, y + 0.5, z, 0.28, 0.5, 0.28, 0.09);
    g.use('paintYellow').tint(0.86, 0.66, 0.2);
    g.box(x, y + 0.82, z, 0.29, 0.07, 0.29, FACE.sides);
    g.tint(1);
    k.collide(x, y + 0.5, z, 0.28, 0.5, 0.28, 'concrete', false);
  }
}

/** A rock outcrop: three stacked bevelled masses, each turned a little, darker at the foot. One no-climb collider. */
export function crag(
  k: Kit, x: number, z: number, rx: number, rz: number, h: number, yaw: number, dark: Rgb, light: Rgb,
  opts: { y?: number; collide?: boolean; blocks?: Rect[] } = {},
): void {
  const g = k.geo;
  const y = opts.y ?? 0;
  const r = Math.min(rx, rz);
  k.push(x, y, z, yaw);
  g.use('concreteDark').tint(dark[0], dark[1], dark[2]);
  g.bevel(0, h * 0.24, 0, rx, h * 0.24, rz, r * 0.2);
  k.push(rx * 0.06, 0, -rz * 0.05, 0.22);
  g.use('concrete').tint((dark[0] + light[0]) / 2, (dark[1] + light[1]) / 2, (dark[2] + light[2]) / 2);
  g.bevel(0, h * 0.6, 0, rx * 0.76, h * 0.3, rz * 0.74, r * 0.16);
  k.pop();
  k.push(-rx * 0.08, 0, rz * 0.06, -0.31);
  g.use('concrete').tint(light[0], light[1], light[2]);
  g.bevel(0, h * 0.9, 0, rx * 0.5, h * 0.1, rz * 0.52, r * 0.1);
  k.pop();
  g.tint(1);
  if (opts.collide !== false) {
    k.noClimb(() => k.collide(0, h * 0.45, 0, rx * 0.86, h * 0.45, rz * 0.86, 'concrete'));
    if (opts.blocks) {
      const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
      const ex = rx * 0.86 * c + rz * 0.86 * s, ez = rx * 0.86 * s + rz * 0.86 * c;
      opts.blocks.push({ x0: x - ex, z0: z - ez, x1: x + ex, z1: z + ez });
    }
  }
  k.pop();
}

/**
 * A vertical rock face from A to B, looking to the right of travel, from y0 up to y1: the face and columnar prisms of uneven
 * height standing up to half a metre proud of it, so a quarried wall reads as basalt and not as a poured block. No colliders.
 */
export function rockColumns(k: Kit, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, dark: Rgb, light: Rgb, pitch = 2.4): void {
  const g = k.geo;
  k.along(ax, y0, az, bx, y0, bz, len => {
    const n = Math.max(1, Math.round(len / pitch));
    const w = len / n;
    const h = y1 - y0;
    // The face itself, behind the prisms: it shows in the joints between them and over their broken tops.
    g.use('concreteDark').tint(dark[0] * 0.8, dark[1] * 0.8, dark[2] * 0.82);
    g.gridStep(0, 0, 0, len, 0, 0, 0, h, 0, 5);
    for (let i = 0; i < n; i++) {
      const f = k.rng();
      const top = h - 0.15 - f * Math.min(1.6, h * 0.22);
      const proud = 0.16 + k.rng() * 0.34;
      const mix = 0.25 + k.rng() * 0.75;
      g.use(i % 3 === 0 ? 'concrete' : 'concreteDark').tint(
        dark[0] + (light[0] - dark[0]) * mix, dark[1] + (light[1] - dark[1]) * mix, dark[2] + (light[2] - dark[2]) * mix,
      );
      g.bevel((i + 0.5) * w, top / 2, proud / 2, w / 2 - 0.03, top / 2, proud / 2 + 0.12, 0.09);
    }
    g.tint(1);
  });
}

/** Sandbag wall from A to B: three courses of rounded bags, staggered. One collider. */
export function sandbags(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, tint: Rgb, courses = 3): void {
  const g = k.geo;
  k.along(ax, y, az, bx, y, bz, len => {
    for (let c = 0; c < courses; c++) {
      const n = Math.max(1, Math.round(len / 0.9));
      const w = len / n;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5 + (c % 2) * 0.5) * w;
        if (u > len - w * 0.2) continue;
        const shade = 0.86 + ((i * 13 + c * 7) % 9) / 40;
        g.use('dirt').tint(tint[0] * shade, tint[1] * shade, tint[2] * shade);
        g.bevel(u, 0.17 + c * 0.3, 0, w / 2 - 0.02, 0.17, 0.3 - c * 0.02, 0.11);
      }
    }
    g.tint(1);
    k.collide(len / 2, courses * 0.15, 0, len / 2, courses * 0.15, 0.3, 'dirt');
  });
}

/** A pickup or vehicle pad's plinth: a low chamfered disc sunk flush, with a thin ring of light. Marks where a layout puts things. */
export function padDisc(k: Kit, x: number, y: number, z: number, r: number, ring: Mat, tint: Rgb): void {
  const g = k.geo;
  g.use('steelDark').tint(tint[0], tint[1], tint[2]);
  g.cyl(x, y, z, x, y + 0.035, z, r, r - 0.06, 16, false, true);
  g.use(ring).tint(1);
  const seg = 16, ri = r * 0.78, ro = r * 0.84;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 0.72) / seg) * Math.PI * 2;
    g.quad(
      x + Math.cos(a0) * ri, y + 0.042, z + Math.sin(a0) * ri, x + Math.cos(a1) * ri, y + 0.042, z + Math.sin(a1) * ri,
      x + Math.cos(a1) * ro, y + 0.042, z + Math.sin(a1) * ro, x + Math.cos(a0) * ro, y + 0.042, z + Math.sin(a0) * ro,
    );
  }
  g.tint(1);
}

/**
 * A skeletal dish aerial: ribs and hoops of tube on a parabola, a feed horn on three struts. `(x, y, z)` is the hub at the back of
 * the bowl, `yaw` turns it and `tilt` leans its axis up from the horizon (0 looks level, PI / 2 straight up). No collider.
 */
export function latticeDish(k: Kit, x: number, y: number, z: number, yaw: number, tilt: number, r: number, mat: Mat = 'steelDark'): void {
  const g = k.geo;
  const depth = r * 0.34;
  const ribs = 16;
  const member = Math.max(0.05, r * 0.018);
  // Local +Y is the dish's axis: roll the frame so it leans over toward local +Z.
  k.push(x, y, z, yaw, 0, Math.PI / 2 - tilt);
  g.use(mat).tint(0.9, 0.94, 1);
  const at = (a: number, f: number): [number, number, number] => [Math.cos(a) * r * f, depth * f * f, Math.sin(a) * r * f];
  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * Math.PI * 2;
    g.tube([...at(a, 0.08), ...at(a, 0.4), ...at(a, 0.72), ...at(a, 1)], member, 5);
  }
  for (const f of [0.4, 0.72, 1]) {
    const ring: number[] = [];
    for (let i = 0; i <= ribs; i++) ring.push(...at((i / ribs) * Math.PI * 2, f));
    g.tube(ring, f === 1 ? member * 1.5 : member, 5);
  }
  // Hub, feed horn and its struts.
  g.cyl(0, -r * 0.1, 0, 0, depth * 0.05, 0, r * 0.12, r * 0.1, 10, true, true);
  const horn = depth + r * 0.42;
  g.cyl(0, horn - r * 0.08, 0, 0, horn, 0, r * 0.05, r * 0.08, 8, true, true);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const p = at(a, 0.72);
    g.cyl(p[0], p[1], p[2], 0, horn - r * 0.04, 0, member * 0.9, member * 0.9, 5, false, false);
  }
  g.tint(1);
  k.pop();
}

/**
 * The walls of pits cut in the ground: for every hole, a face on each edge that is not shared with another hole, looking into
 * the hole, from y0 up to y1. The ground's own collider is the wall; this is what is seen of it.
 */
export function pitFaces(k: Kit, holes: readonly Rect[], y0: number, y1: number, mat: Mat, tint: Rgb, step = 4): void {
  const g = k.geo.use(mat).tint(tint[0], tint[1], tint[2]);
  const h = y1 - y0;
  /** [a, b] minus every span, as the pieces left over. */
  const left = (a: number, b: number, spans: (readonly [number, number])[]): [number, number][] => {
    const out: [number, number][] = [];
    let at = a;
    for (const [s0, s1] of spans.sort((p, q) => p[0] - q[0])) {
      if (s0 > at) out.push([at, Math.min(s0, b)]);
      at = Math.max(at, s1);
    }
    if (at < b) out.push([at, b]);
    return out.filter(([p, q]) => q - p > 0.01);
  };
  for (const r of holes) {
    const others = holes.filter(o => o !== r);
    const xs = (z: number, north: boolean) => others
      .filter(o => (north ? o.z1 === z : o.z0 === z) && o.x0 < r.x1 && o.x1 > r.x0)
      .map(o => [Math.max(o.x0, r.x0), Math.min(o.x1, r.x1)] as const);
    const zs = (x: number, west: boolean) => others
      .filter(o => (west ? o.x1 === x : o.x0 === x) && o.z0 < r.z1 && o.z1 > r.z0)
      .map(o => [Math.max(o.z0, r.z0), Math.min(o.z1, r.z1)] as const);
    for (const [a, b] of left(r.x0, r.x1, xs(r.z0, true))) g.gridStep(a, y0, r.z0, b - a, 0, 0, 0, h, 0, step);
    for (const [a, b] of left(r.x0, r.x1, xs(r.z1, false))) g.gridStep(b, y0, r.z1, a - b, 0, 0, 0, h, 0, step);
    for (const [a, b] of left(r.z0, r.z1, zs(r.x0, true))) g.gridStep(r.x0, y0, b, 0, 0, a - b, 0, h, 0, step);
    for (const [a, b] of left(r.z0, r.z1, zs(r.x1, false))) g.gridStep(r.x1, y0, a, 0, 0, b - a, 0, h, 0, step);
  }
  g.tint(1);
}

/**
 * A row of earth-filled barrier baskets from A to B: chest-high blocks a vehicle cannot push through and a bullet cannot pass.
 * One collider for the row.
 */
export function hescoRow(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, tint: Rgb, opts: { h?: number; w?: number; unit?: number } = {}): void {
  const h = opts.h ?? 1.5, w = opts.w ?? 1.1, unit = opts.unit ?? 5;
  const g = k.geo;
  k.along(ax, y, az, bx, y, bz, len => {
    const n = Math.max(1, Math.round(len / unit));
    const l = len / n;
    for (let i = 0; i < n; i++) {
      const shade = 0.88 + ((i * 29) % 13) / 60;
      g.use('dirt').tint(tint[0] * shade, tint[1] * shade, tint[2] * shade);
      g.bevel((i + 0.5) * l, h / 2, 0, l / 2 - 0.04, h / 2, w / 2, 0.12);
      g.use('steelDark').tint(0.62, 0.64, 0.66);
      g.box((i + 0.5) * l, h - 0.06, 0, l / 2 - 0.02, 0.03, w / 2 + 0.02, FACE.sides);
    }
    g.tint(1);
    k.collide(len / 2, h / 2, 0, len / 2, h / 2, w / 2, 'dirt');
  });
}

/** Openings in a blockhouse's walls, per side. `u` runs west to east on the north and south walls, north to south on the others; `v` is height above its floor. */
export interface BlockhouseOpts {
  y?: number;
  wallH: number;
  roof?: number;
  thick?: number;
  tint: Rgb;
  /** True when a man is meant to stand on the roof: its top is then exactly y + wallH + roof, a nav level. */
  walkRoof?: boolean;
  overhang?: number;
  n?: readonly { u0: number; u1: number; v0: number; v1: number }[];
  s?: readonly { u0: number; u1: number; v0: number; v1: number }[];
  e?: readonly { u0: number; u1: number; v0: number; v1: number }[];
  w?: readonly { u0: number; u1: number; v0: number; v1: number }[];
}

/** A concrete blockhouse over a rectangle: four panelled walls with doors and slits, and a slab roof. */
export function blockhouse(k: Kit, r: Rect, o: BlockhouseOpts): void {
  const y = o.y ?? 0, t = o.thick ?? 0.7, top = y + o.wallH, roof = o.roof ?? 0.8, ov = o.overhang ?? 0.45;
  const base = { thick: t, back: true, bay: 4, lift: o.wallH, cap: false, pilasters: false } as const;
  const lift = (ops?: readonly { u0: number; u1: number; v0: number; v1: number }[], shift = 0) =>
    (ops ?? []).map(p => ({ u0: p.u0 - shift, u1: p.u1 - shift, v0: y + p.v0, v1: y + p.v1 }));
  // The north and south walls run corner to corner; the other two fit between them.
  wallFacing(k, r.x0, r.z0 + t / 2, r.x1, r.z0 + t / 2, 0, -1, y, top, { ...base, openings: lift(o.n) });
  wallFacing(k, r.x0, r.z1 - t / 2, r.x1, r.z1 - t / 2, 0, 1, y, top, { ...base, openings: lift(o.s) });
  wallFacing(k, r.x0 + t / 2, r.z0 + t, r.x0 + t / 2, r.z1 - t, -1, 0, y, top, { ...base, openings: lift(o.w, t) });
  wallFacing(k, r.x1 - t / 2, r.z0 + t, r.x1 - t / 2, r.z1 - t, 1, 0, y, top, { ...base, openings: lift(o.e, t) });
  if (o.walkRoof) deck(k, 'concrete', o.tint, r.x0 - ov, r.z0 - ov, r.x1 + ov, r.z1 + ov, top + roof, roof, { step: 4 });
  else solid(k, 'concrete', o.tint, r.x0 - ov, top, r.z0 - ov, r.x1 + ov, top + roof, r.z1 + ov, { bev: 0.16 });
}
