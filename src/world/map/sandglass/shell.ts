/**
 * Floors, masses and everything structural. A mass is one plain box; what is seen is a skin of stone panels, a plinth
 * and a cornice that all sit inside 0.14 m of the box, so nothing visible can catch a capsule.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { boxes, type FaceRun, faces } from './grid';
import {
  FOOT, LID, LV, type MassLook, RAMPS, type RampDef, type Rgb, ROOFS, SANDGLASS_BOUNDS, SPACES, THIN_WALLS, type ThinWall,
} from './plan';

/** Bleached sandstone, its trim, and the cool brutalist concrete beside it. */
export const STONE: Rgb = [1.0, 0.8, 0.55];
export const STONE_TRIM: Rgb = [0.95, 0.84, 0.64];
export const STONE_DARK: Rgb = [0.66, 0.5, 0.34];
export const SLATE_RGB: Rgb = [0.72, 0.8, 0.92];
export const SLATE_DARK: Rgb = [0.5, 0.56, 0.66];
const PAVING: Rgb = [1.0, 0.88, 0.68];

const BAY = 4;
const LIFT = 3.2;

function floors(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  for (const b of boxes()) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2;
    if (b.floor) {
      k.collide(cx, (FOOT + b.top) / 2, cz, hx, (b.top - FOOT) / 2, hz, 'concrete');
      const tunnel = SPACES.find(s => s.id.startsWith('transit') && cx > s.x0 && cx < s.x1 && cz > s.z0 && cz < s.z1);
      const site = b.floor === 'high';
      if (tunnel) g.use('concreteDark').tint(0.92, 0.96, 1);
      else if (site) g.use('concrete').tint(1.0, 0.92, 0.76);
      else g.use('concrete').tint(PAVING[0], PAVING[1], PAVING[2]);
      g.gridStep(b.x0, b.top, b.z1, b.x1 - b.x0, 0, 0, 0, 0, b.z0 - b.z1, 2);
      g.tint(1);
      continue;
    }
    k.collide(cx, (FOOT + b.top) / 2, cz, hx, (b.top - FOOT) / 2, hz, 'concrete');
    // Roofs: gravel-grey, seen from the top of a rocket jump and from the sky.
    g.use('concreteDark').tint(b.look === 'slate' ? 0.7 : 0.82, b.look === 'slate' ? 0.74 : 0.78, b.look === 'slate' ? 0.82 : 0.7);
    g.gridStep(b.x0, b.top, b.z1, b.x1 - b.x0, 0, 0, 0, 0, b.z0 - b.z1, 4);
    g.tint(1);
    spec.plan?.blocks.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
  }
}

const tone = (look: MassLook): Rgb => (look === 'slate' ? SLATE_RGB : STONE);
const dark = (look: MassLook): Rgb => (look === 'slate' ? SLATE_DARK : STONE_DARK);

/** One wall face: backing, panels to a 4 m module, a plinth where it meets a floor and a cornice on top. */
function face(k: Kit, f: FaceRun): void {
  const g = k.geo;
  const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
  const h = f.y1 - f.y0;
  k.push(f.ax, 0, f.az, Math.atan2(-(f.bz - f.az), f.bx - f.ax));
  const t = tone(f.look), d = dark(f.look);
  if (!f.seen) {
    // The step between two roofs: nobody stands in front of it.
    g.use('concreteDark').tint(d[0], d[1], d[2]).box(len / 2, (f.y0 + f.y1) / 2, 0, len / 2, h / 2, 0.01, FACE.pz);
    g.tint(1);
    k.pop();
    return;
  }
  g.use('concreteDark').tint(d[0] * 0.7, d[1] * 0.7, d[2] * 0.7).box(len / 2, (f.y0 + f.y1) / 2, 0, len / 2, h / 2, 0.012, FACE.pz);
  // Panels line up along the whole grid line, whatever run they are on.
  const along = Math.abs(f.bx - f.ax) > 0.01;
  const origin = along ? f.ax : f.az, sign = along ? Math.sign(f.bx - f.ax) : Math.sign(f.bz - f.az);
  const first = sign > 0 ? Math.floor(origin / BAY) * BAY : Math.ceil(origin / BAY) * BAY;
  const offset = (first - origin) * sign;
  const mat: Mat = f.look === 'slate' ? 'concreteDark' : 'concrete';
  for (let u = offset; u < len; u += BAY) {
    const a = Math.max(0, u) + 0.04, b = Math.min(len, u + BAY) - 0.04;
    if (b - a < 0.3) continue;
    for (let v = f.y0; v < f.y1 - 0.2; v += LIFT) {
      const c = v + 0.04, e = Math.min(f.y1, v + LIFT) - 0.04;
      if (e - c < 0.2) continue;
      const shade = 0.84 + k.rng() * 0.2;
      g.use(mat).tint(Math.min(1, t[0] * shade), t[1] * shade, t[2] * shade);
      g.bevel((a + b) / 2, (c + e) / 2, 0.03 + k.rng() * 0.03, (b - a) / 2, (e - c) / 2, 0.05, 0.03);
    }
  }
  if (!f.retaining) {
    // Pilasters at every second joint, a plinth and a cornice: what makes it a building and not a box.
    for (let u = offset; u <= len + 0.01; u += BAY * 2) {
      if (u < 0.5 || u > len - 0.5) continue;
      g.use(mat).tint(t[0] * 0.8, t[1] * 0.8, t[2] * 0.8).bevel(u, (f.y0 + f.y1) / 2, 0.11, 0.34, h / 2, 0.1, 0.05);
    }
    g.use('concreteDark').tint(d[0], d[1], d[2]).bevel(len / 2, f.y0 + 0.3, 0.07, len / 2, 0.3, 0.11, 0.05);
    if (h > 3) {
      g.use('plaster').tint(STONE_TRIM[0] * (f.look === 'slate' ? 0.7 : 1), STONE_TRIM[1] * (f.look === 'slate' ? 0.76 : 1), STONE_TRIM[2] * (f.look === 'slate' ? 0.92 : 1));
      g.bevel(len / 2, f.y1 - 0.22, 0.06, len / 2 + 0.06, 0.22, 0.13, 0.05);
      g.use('steelDark').tint(0.6).box(len / 2, f.y1 + 0.03, 0.02, len / 2 + 0.08, 0.03, 0.16, FACE.py | FACE.pz | FACE.px | FACE.nx);
    }
  } else {
    // A retaining wall: a stone coping, flush with the floor above it.
    g.use('plaster').tint(STONE_TRIM[0] * 0.92, STONE_TRIM[1] * 0.92, STONE_TRIM[2] * 0.92);
    g.bevel(len / 2, f.y1 - 0.09, 0.05, len / 2, 0.09, 0.09, 0.03);
  }
  g.tint(1);
  k.pop();
}

/** Centre line of a ramp from its foot to its head, and its width. */
function line(r: RampDef): { ax: number; az: number; bx: number; bz: number; w: number } {
  const mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2;
  switch (r.up) {
    case 'n': return { ax: mx, az: r.z1, bx: mx, bz: r.z0, w: r.x1 - r.x0 };
    case 's': return { ax: mx, az: r.z0, bx: mx, bz: r.z1, w: r.x1 - r.x0 };
    case 'e': return { ax: r.x0, az: mz, bx: r.x1, bz: mz, w: r.z1 - r.z0 };
    default: return { ax: r.x1, az: mz, bx: r.x0, bz: mz, w: r.z1 - r.z0 };
  }
}

function ramp(k: Kit, r: RampDef): void {
  const g = k.geo;
  const { ax, az, bx, bz, w } = line(r);
  if (r.stairs) {
    k.stairs(ax, az, r.y0, bx, bz, r.y1, w, r.mat, false);
  } else {
    k.along(ax, r.y0, az, bx, r.y1, bz, len => {
      g.use(r.mat).tint(r.tint[0], r.tint[1], r.tint[2]);
      g.gridStep(0, 0, w / 2, len, 0, 0, 0, 0, -w, 2);
      g.tint(1);
      // Thick, so the space under it is solid from the side.
      k.collide(len / 2, -0.5, 0, len / 2, 0.5, w / 2, 'concrete');
      // Grip lines across the slope, the one mark a ramp needs to read as a ramp from its top.
      g.use('concreteDark').tint(0.7, 0.66, 0.6);
      for (let u = 1; u < len - 0.5; u += 1.5) g.box(u, 0.012, 0, 0.05, 0.001, w / 2 - 0.3, FACE.py);
      g.tint(1);
    });
  }
  if (!r.parapet) return;
  // The open side: a wall from the ground to a metre over the slope, one tilted box.
  const run = Math.hypot(bx - ax, bz - az);
  const nx = -(bz - az) / run, nz = (bx - ax) / run;
  const side = r.parapet === 'r' ? 1 : -1;
  const ox = nx * (w / 2 - 0.25) * side, oz = nz * (w / 2 - 0.25) * side;
  k.sideWall(ax + ox, az + oz, r.y0 + 1, bx + ox, bz + oz, r.y1 + 1, r.y0, 'concrete', 0.5);
  k.along(ax + ox, r.y0, az + oz, bx + ox, r.y1, bz + oz, len => {
    k.collide(len / 2, -0.9, 0, len / 2, 1.85, 0.3, 'concrete');
  });
}

/** A roof over a carved lane: solid from the ceiling up, with ribs and haunches so the tunnel reads as an arch. */
function roof(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, top: number, lamp?: 'white' | 'cyan' | 'orange'): void {
  const g = k.geo;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  k.collide(cx, (y + top) / 2, cz, hx, (top - y) / 2, hz, 'concrete');
  g.use('concreteDark').tint(0.62, 0.66, 0.74).slab(cx, (y + top) / 2, cz, hx, (top - y) / 2, hz, 2, FACE.ny);
  g.use('concreteDark').tint(0.74, 0.76, 0.8).slab(cx, (y + top) / 2, cz, hx, (top - y) / 2, hz, 4, FACE.py);
  g.tint(1);
  const alongZ = hz >= hx;
  const span = alongZ ? hx * 2 : hz * 2, length = alongZ ? hz * 2 : hx * 2;
  if (span < 3.5 || length < 5) return;
  // Ribs across the span every 4 m, each with a haunch at both springings: a flat arch in concrete.
  const n = Math.max(1, Math.round(length / 4));
  for (let i = 0; i <= n; i++) {
    const u = -length / 2 + (i / n) * length;
    const px = alongZ ? cx : cx + u, pz = alongZ ? cz + u : cz;
    k.push(px, y, pz, alongZ ? 0 : Math.PI / 2);
    g.use('concrete').tint(0.78, 0.84, 0.94).bevel(0, -0.16, 0, span / 2, 0.16, 0.26, 0.05);
    for (const s of [1, -1]) {
      k.push(s * (span / 2 - 0.45), -0.45, 0, 0, -s * (Math.PI / 4));
      g.bevel(0, 0, 0, 0.62, 0.14, 0.24, 0.04);
      k.pop();
      g.use('concreteDark').tint(0.6, 0.66, 0.76).bevel(s * (span / 2 - 0.1), -0.92, 0, 0.12, 0.2, 0.28, 0.04);
      g.use('concrete').tint(0.78, 0.84, 0.94);
    }
    g.tint(1);
    k.pop();
  }
  if (lamp) {
    const lights = Math.max(1, Math.round(length / 6));
    for (let i = 0; i < lights; i++) {
      const u = -length / 2 + ((i + 0.5) / lights) * length;
      const px = alongZ ? cx : cx + u, pz = alongZ ? cz + u : cz;
      k.lampBar(px, y - 0.1, pz, alongZ ? Math.PI / 2 : 0, 1.6, lamp, lamp === 'orange' ? 34 : 32, 14);
    }
  }
}

function thin(k: Kit, spec: MapSpec, w: ThinWall): void {
  const g = k.geo;
  const len = Math.hypot(w.bx - w.ax, w.bz - w.az);
  const t = w.thick / 2, h = w.y1 - w.y0, cy = (w.y0 + w.y1) / 2;
  k.push(w.ax, 0, w.az, Math.atan2(-(w.bz - w.az), w.bx - w.ax));
  k.collide(len / 2, cy, 0, len / 2, h / 2, t + 0.04, w.look === 'armour' ? 'metal' : 'concrete');
  spec.plan?.walls.push({ ax: w.ax, az: w.az, bx: w.bx, bz: w.bz, half: t });
  if (w.look === 'armour') {
    // An armoured leaf: a plate in a frame, two rails of rivets, a kick plate and one hazard edge at the gap.
    g.use('steelDark').tint(0.5, 0.54, 0.62).bevel(len / 2, cy, 0, len / 2, h / 2, t, 0.03);
    for (const s of [1, -1]) {
      g.use('steel').tint(0.56, 0.62, 0.72).bevel(len / 2, cy, s * (t + 0.012), len / 2 - 0.16, h / 2 - 0.16, 0.014, 0.01);
      g.use('steelDark').tint(0.36);
      for (const v of [w.y0 + 0.5, w.y0 + h * 0.5, w.y1 - 0.5]) g.box(len / 2, v, s * (t + 0.03), len / 2 - 0.2, 0.05, 0.012, FACE.all);
      for (let u = 0.4; u < len - 0.2; u += 0.6) g.box(u, w.y0 + h * 0.5, s * (t + 0.046), 0.035, 0.035, 0.008, FACE.all);
      g.use('hazard').tint(0.8).box(len / 2, w.y0 + 0.16, s * (t + 0.031), len / 2 - 0.2, 0.12, 0.004, s > 0 ? FACE.pz : FACE.nz);
    }
    g.tint(1);
  } else {
    const stone = w.look === 'stone';
    g.use('concrete').tint(stone ? STONE[0] * 0.95 : SLATE_RGB[0], stone ? STONE[1] * 0.95 : SLATE_RGB[1], stone ? STONE[2] * 0.95 : SLATE_RGB[2]);
    g.bevel(len / 2, cy - 0.05, 0, len / 2, h / 2 - 0.05, t, 0.04);
    g.use('plaster').tint(STONE_TRIM[0], STONE_TRIM[1], STONE_TRIM[2]).bevel(len / 2, w.y1 - 0.06, 0, len / 2 + 0.03, 0.07, t + 0.06, 0.03);
    g.tint(1);
  }
  k.pop();
}

/** The beam over the mid doors: it frames the gap without closing it. */
function midLintel(k: Kit): void {
  const g = k.geo;
  g.use('concrete').tint(SLATE_RGB[0], SLATE_RGB[1], SLATE_RGB[2]).bevel(0, 2.95, -2, 6, 0.45, 0.5, 0.08);
  g.use('steelDark').tint(0.5).bevel(0, 2.44, -2, 6, 0.06, 0.3, 0.02);
  g.tint(1);
  k.collide(0, 2.95, -2, 6, 0.45, 0.5, 'concrete');
  // Posts either side of the gap, floor to beam: the eye finds the slot from the top of mid.
  for (const s of [1, -1]) {
    g.use('steelDark').tint(0.42, 0.46, 0.54).bevel(s * 1.06, (LV.low + 2.4) / 2, -2, 0.07, (2.4 - LV.low) / 2, 0.26, 0.02);
    g.use('emissiveOrange').box(s * 1.0, 0.4, -2, 0.012, 1.7, 0.03, s > 0 ? FACE.nx : FACE.px);
  }
  k.light(0, 1.6, -3.2, 'orange', 14, 9);
}

export function authorShell(k: Kit, spec: MapSpec): void {
  floors(k, spec);
  for (const f of faces()) face(k, f);
  for (const r of RAMPS) ramp(k, r);
  for (const r of ROOFS) roof(k, r.x0, r.z0, r.x1, r.z1, r.y, r.top, r.lamp);
  for (const w of THIN_WALLS) thin(k, spec, w);
  midLintel(k);
  // The lid: nothing leaves over the perimeter.
  const B = SANDGLASS_BOUNDS;
  k.containment(0, LID, 0, (B.x1 - B.x0) / 2, 0.5, (B.z1 - B.z0) / 2);
  for (const [cx, cz, hx, hz] of [[0, B.z0 + 1, 56, 1], [0, B.z1 - 1, 56, 1], [B.x0 + 1, 0, 1, 46], [B.x1 - 1, 0, 1, 46]] as const) {
    k.containment(cx, (7.6 + LID) / 2, cz, hx, (LID - 7.6) / 2, hz);
  }
}
