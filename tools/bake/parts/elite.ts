/**
 * The Elite Troops' kit (docs/notes/elite-looks.md): the shapes and materials every Elite body, helmet and weapon is
 * built from. Angular on purpose: chamfered boxes and bevelled 2D outlines rather than the ellipsoid pads the other
 * soldiers wear, so their plate reads as faceted slab at any range. All black, two metals and a ribbed knit; ruined
 * flesh where any skin shows; red light only in the eyes and in thin inset lines (an owner-approved exception to
 * "warm colour only for the player").
 */
import { Op, type Edit, type Mat, type MatSample, type Model } from '../model';
import {
  add, at, capsule, cyl, fbm, frameE, frameY, frameZ, mix, noise, norm, scale, sphere, spline, sstep, sub, torus, tube,
  type Frame, type Shape, type V3,
} from '../sdf';
import { cloth, darkSteel, hexc, rubber, steel } from './materials';
import { B, type Side, type Sk } from './skeleton';

// ---------------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------------

const S2 = Math.SQRT1_2;

/** A box with all twelve edges cut flat at 45 degrees. `h` is the half size, `ch` how much of each edge is taken. */
export function cbox(c: V3, h: V3, ch = 0.008): Shape {
  const [cx, cy, cz] = c;
  const [hx, hy, hz] = h;
  const e1 = hx + hy - ch, e2 = hy + hz - ch, e3 = hx + hz - ch;
  return {
    f: (x, y, z) => {
      const ax = Math.abs(x - cx), ay = Math.abs(y - cy), az = Math.abs(z - cz);
      let d = Math.max(ax - hx, ay - hy, az - hz);
      const a = (ax + ay - e1) * S2;
      if (a > d) d = a;
      const b = (ay + az - e2) * S2;
      if (b > d) d = b;
      const g = (ax + az - e3) * S2;
      return g > d ? g : d;
    },
    lo: sub(c, h),
    hi: add(c, h),
  };
}

/**
 * First point on the surface of `base`, marching from `from` along `dir`. gear.ts `surfaceHit` takes whole steps of what
 * the field says, and a model's field says 1 m in empty space, so from far out it jumps clean through the body: this one
 * never steps more than 3 cm. Throws if nothing is there, so a piece cannot quietly land somewhere else.
 */
export function hitOn(base: Shape, from: V3, dir: V3, maxDist = 0.9): V3 {
  const d = norm(dir);
  let t = 0;
  while (t < maxDist) {
    const p = add(from, scale(d, t));
    const v = base.f(p[0], p[1], p[2]);
    if (v < 0.0008) return p;
    t += Math.min(0.03, Math.max(v * 0.7, 0.001));
  }
  throw new Error(`nothing along ${dir.join(',')} from ${from.map(n => n.toFixed(3)).join(',')}`);
}

/** `cbox` turned: placed at `pos` with Euler angles (radians). */
export const plateBox = (pos: V3, h: V3, rot: V3 = [0, 0, 0], ch = 0.008): Shape => at(frameE(pos, rot[0], rot[1], rot[2]), cbox([0, 0, 0], h, ch));

/** Signed distance from (x, y) to a closed polygon: negative inside. */
function polyDist(pts: readonly (readonly [number, number])[], x: number, y: number): number {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[i]![0], ay = pts[i]![1], bx = pts[j]![0], by = pts[j]![1];
    const ex = bx - ax, ey = by - ay;
    const wx = x - ax, wy = y - ay;
    let t = (wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-12);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = wx - ex * t, py = wy - ey * t;
    const dd = px * px + py * py;
    if (dd < d) d = dd;
    if ((ay > y) !== (by > y) && x < ax + (ex * (y - ay)) / (ey || 1e-12)) inside = !inside;
  }
  return inside ? -Math.sqrt(d) : Math.sqrt(d);
}

/**
 * A bevelled 2D profile: the outline in the XY plane, `t` thick along Z, with a `ch` chamfer round both faces. The
 * quality bar's "bevelled 2D profile": a pauldron, a shield slab, a helmet's cheek plate.
 */
export function prism(pts: readonly (readonly [number, number])[], t: number, ch = 0.006): Shape {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const h = t / 2;
  return {
    f: (x, y, z) => {
      const dz = Math.abs(z) - h;
      if (x < x0 - 0.04 || x > x1 + 0.04 || y < y0 - 0.04 || y > y1 + 0.04 || dz > 0.04) {
        return Math.max(x0 - x, x - x1, y0 - y, y - y1, dz);
      }
      const d2 = polyDist(pts, x, y);
      const c = (d2 + dz + ch) * S2;
      return Math.max(d2, dz, c);
    },
    lo: [x0, y0, -h],
    hi: [x1, y1, h],
  };
}

/** `prism` placed at `pos`, turned by Euler angles. Its face looks +Z before the turn. */
export const slab = (pos: V3, pts: readonly (readonly [number, number])[], t: number, rot: V3 = [0, 0, 0], ch = 0.006): Shape =>
  at(frameE(pos, rot[0], rot[1], rot[2]), prism(pts, t, ch));

/** `prism` on any frame. */
export const slabOn = (fr: Frame, pts: readonly (readonly [number, number])[], t: number, ch = 0.006): Shape => at(fr, prism(pts, t, ch));

/** The outline mirrored in x, kept counter-clockwise either way (the distance test does not care). */
export const mirrorPts = (pts: readonly (readonly [number, number])[]): [number, number][] => pts.map(([x, y]) => [-x, y]);

/** A regular polygon outline: a hex knee cap, an octagonal boss. */
export function ngon(n: number, rx: number, ry = rx, turn = Math.PI / 2): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * Math.PI * 2;
    out.push([Math.cos(a) * rx, Math.sin(a) * ry]);
  }
  return out;
}

/**
 * A flat strap along a polyline, closed at the ends of every run. sdf.ts `strap` measures only across and through the
 * strap, so past the end of a run it goes on for ever: at every bend a thin fin shoots out. `up` is the face's normal at
 * the first run.
 */
export function band(pts: readonly V3[], width: number, thick: number, up: V3): Shape {
  const segs: { a: V3; t: V3; l: number; s: V3; u: V3 }[] = [];
  const unit = (v: V3): V3 => norm(v);
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let sideways = unit(cross(unit(sub(pts[1]!, pts[0]!)), up));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]!); hi[k] = Math.max(hi[k]!, p[k]!); }
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const d = sub(pts[i + 1]!, a);
    const t = unit(d);
    const along = sideways[0] * t[0] + sideways[1] * t[1] + sideways[2] * t[2];
    sideways = unit(sub(sideways, scale(t, along)));
    segs.push({ a, t, l: Math.hypot(d[0], d[1], d[2]), s: sideways, u: cross(sideways, t) });
  }
  const w = width / 2, h = thick / 2, pad = Math.max(w, h);
  return {
    f: (x, y, z) => {
      let best = 1e9;
      for (let i = 0; i < segs.length; i++) {
        const g = segs[i]!;
        const px = x - g.a[0], py = y - g.a[1], pz = z - g.a[2];
        const k = px * g.t[0] + py * g.t[1] + pz * g.t[2];
        // Past either end by more than half the thickness is outside: the half overlaps the next run at a bend.
        const end = Math.max(-k, k - g.l) - h * 0.9;
        const across = Math.abs(px * g.s[0] + py * g.s[1] + pz * g.s[2]) - w;
        const face = Math.abs(px * g.u[0] + py * g.u[1] + pz * g.u[2]) - h;
        const ox = across > 0 ? across : 0, oy = face > 0 ? face : 0, oz = end > 0 ? end : 0;
        const d = Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(across, face, end), 0);
        if (d < best) best = d;
      }
      return best;
    },
    lo: [lo[0]! - pad, lo[1]! - pad, lo[2]! - pad],
    hi: [hi[0]! + pad, hi[1]! + pad, hi[2]! + pad],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------------------------------

const mixTo = (o: MatSample, c: V3, t: number) => {
  o.r += (c[0] - o.r) * t; o.g += (c[1] - o.g) * t; o.b += (c[2] - o.b) * t;
};

/** Dried and fresh blood run down a surface: sparse vertical drips and the odd splash. `amount` 0..1. */
export function bloodOn(o: MatSample, x: number, y: number, z: number, amount: number): void {
  if (amount <= 0) return;
  // Patches of it, not stripes all over: splashes, with the odd run down from them.
  const patch = fbm(x * 4.2 + 3.1, y * 3.4, z * 4.2, 2);
  if (patch < 0.2 - amount * 0.26) return;
  const run = noise(x * 48, y * 7 + noise(x * 20, y * 3, z * 20) * 1.4, z * 48);
  const splat = fbm(x * 27 + 9, y * 27, z * 27, 2);
  const t = Math.max(sstep(0.44, 0.56, run), sstep(0.27, 0.4, splat) * 0.9);
  if (t <= 0) return;
  mixTo(o, [0.17, 0.008, 0.008], t * 0.92);
  o.rough += (0.18 - o.rough) * t;
  o.metal += (0.05 - o.metal) * t;
}

/** The black composite plate: matte, scuffed to gunmetal on its edges, spattered here and there. */
export function carbon(blood = 0.16, color = 0x20242c): Mat {
  return {
    // Rough and part metal so a weapon light finds little shine; the bevels wear to a dull grey and draw every plane.
    albedo: hexc(color), rough: 0.8, metal: 0.3, detail: 2, wear: 0.95, soft: 1,
    paint: (x, y, z, o) => {
      // Low and gentle: noisy paint and roughness are what make an atlas big.
      const f = 0.94 + fbm(x * 6, y * 6, z * 6, 2) * 0.16;
      o.r *= f; o.g *= f; o.b *= f;
      bloodOn(o, x, y, z, blood);
    },
  };
}

/** The second metal: bolted gunmetal frames, rims and brackets, lighter than the plate so the layers separate. */
export function gunmetal(blood = 0.1): Mat {
  return {
    albedo: hexc(0x363d49), rough: 0.68, metal: 0.45, detail: 2, wear: 0.85, soft: 1,
    paint: (x, y, z, o) => {
      const n = fbm(x * 11 + 2, y * 11, z * 11, 2);
      const f = 0.88 + n * 0.26;
      o.r *= f; o.g *= f; o.b *= f;
      bloodOn(o, x, y, z, blood);
    },
  };
}

/** Ribbed black knit under the plate (the third surface: soft, matte, a cold cast so it separates from the black metal). */
export function knit(blood = 0.12): Mat {
  const base = cloth(0x0b0d12, 0.1);
  return {
    ...base,
    paint: (x, y, z, o) => {
      base.paint!(x, y, z, o);
      // Ribs round the limbs, about 17 mm apart.
      const rib = Math.abs(Math.sin(y * 185));
      const f = 0.8 + rib * 0.28;
      o.r *= f; o.g *= f; o.b *= f;
      bloodOn(o, x, y, z, blood);
    },
  };
}

/** Webbing straps and pouches. */
export const webbing = (): Mat => cloth(0x191b20, 0.25);
export const strapMat = (): Mat => ({ albedo: hexc(0x23252b), rough: 0.7, detail: 3 });

/**
 * Ruined skin: grey-violet, bruised, split with raw red, wet where it bleeds. The only skin an Elite shows, and none of it
 * clean.
 */
export function ruin(wet = 0.5): Mat {
  return {
    albedo: [0.42, 0.29, 0.28], rough: 0.46, detail: 0,
    paint: (x, y, z, o) => {
      const m = fbm(x * 23, y * 23, z * 23, 3);
      const f = 0.82 + m * 0.55;
      o.r *= f; o.g *= f; o.b *= f;
      // Bruising: violet-brown blotches.
      mixTo(o, [0.26, 0.12, 0.2], sstep(0.0, 0.3, fbm(x * 12 + 7, y * 12, z * 12, 2)) * 0.75);
      // Raw patches where the skin has gone.
      const raw = sstep(0.1, 0.24, fbm(x * 34 + 2, y * 34, z * 34, 3));
      if (raw > 0) {
        mixTo(o, [0.36, 0.035, 0.03], raw);
        o.rough += (0.16 - o.rough) * raw;
      }
      // Blood run off it.
      const run = sstep(0.28, 0.44, noise(x * 90, y * 11, z * 90)) * wet;
      if (run > 0) {
        mixTo(o, [0.2, 0.006, 0.006], run);
        o.rough += (0.1 - o.rough) * run;
      }
    },
  };
}

/** Open wet meat: round a port, in a tear. */
export const raw: Mat = {
  albedo: [0.27, 0.018, 0.016], rough: 0.14, detail: 0,
  paint: (x, y, z, o) => {
    const n = fbm(x * 55, y * 55, z * 55, 3);
    const f = 0.7 + n * 0.8;
    o.r *= f; o.g *= f; o.b *= f;
  },
};

/** A translucent line full of dark blood, as near as an opaque surface gets: wet and glossy over deep red. */
export const fluid: Mat = {
  albedo: [0.2, 0.012, 0.02], rough: 0.1, metal: 0.3, detail: 2,
  paint: (x, y, z, o) => {
    const n = noise(x * 40, y * 40, z * 40);
    const f = 0.75 + n * 0.6;
    o.r *= f; o.g *= f; o.b *= f;
  },
};

export const tooth: Mat = {
  albedo: [0.6, 0.53, 0.4], rough: 0.34, detail: 0,
  paint: (x, y, z, o) => {
    const n = fbm(x * 90, y * 90, z * 90, 2);
    const f = 0.82 + n * 0.45;
    o.r *= f; o.g *= f; o.b *= f;
    bloodOn(o, x, y, z, 0.25);
  },
};

export const thread: Mat = { albedo: [0.025, 0.02, 0.022], rough: 0.6, detail: 3 };

/** Dull black lens glass. */
export const lensGlass: Mat = { albedo: [0.015, 0.016, 0.022], rough: 0.06, metal: 0.75, detail: 2 };

/** The Elites' red, 1 is full eye brightness. */
export const redGlow = (strength = 1): Mat => ({ albedo: [1, 0.055, 0.035], rough: 0.35, emissive: strength, detail: 2 });

/** Sooty brass for ammunition in belts and racks. */
export const brass: Mat = { albedo: [0.46, 0.33, 0.14], rough: 0.36, metal: 1, detail: 2, wear: 0.45 };

/** Dull tank and canister paint: dark graphite green so a pressure vessel is not mistaken for plate. */
export const tankPaint = (): Mat => carbon(0.1, 0x1d2422);

// ---------------------------------------------------------------------------------------------------------------------
// Details
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A thin red line set into a plate: a dark recess painted round a lit core. `c` its middle on the surface, `dir` along
 * its length, `n` the surface's normal. Texture only, so it costs no triangles.
 */
export const insets = new WeakMap<Edit, number[]>();

export function inset(m: Model, c: V3, dir: V3, n: V3, len: number, w = 0.0072, strength = 0.8): void {
  const on = seat(m, c, norm(n));
  const fr = frameZ(on.at, on.n, norm(dir));
  // frameZ: z along the surface's normal, y near dir, so the line runs along local y. The groove is a millimetre deep:
  // any deeper and the texels projected into it slide sideways along a tilted face.
  m.cut(at(fr, cbox([0, 0, 0.0055], [w * 1.15, len / 2 + 0.004, 0.0065], 0.0015)), { detail: true, mat: darkSteel });
  m.paint(at(fr, cbox([0, 0, 0], [w / 2, len / 2, 0.03], 0.001)), redGlow(strength), 0.0028);
  insets.set(m.edits[m.edits.length - 1]!, [...add(fr.o, scale(fr.z, 0.002)), ...scale(fr.x, w / 2), ...scale(fr.y, len / 2)]);
}

/**
 * The surface really there under a point given for it, and which way it faces. A line placed a millimetre or two off a
 * tilted face baked as a zigzag. Left as given where nothing is found within 2.5 cm.
 */
function seat(m: Model, c: V3, n: V3): { at: V3; n: V3 } {
  const s = m.snapshot();
  const f = (p: V3) => s.f(p[0], p[1], p[2]);
  const along = (t: number) => f(add(c, scale(n, t)));
  if (along(0.016) <= 0) return { at: c, n };
  for (let t = 0.015; t >= -0.025; t -= 0.001) {
    if (along(t) > 0) continue;
    let lo = t, hi = t + 0.001;
    for (let i = 0; i < 5; i++) {
      const mid = (lo + hi) / 2;
      if (along(mid) <= 0) lo = mid;
      else hi = mid;
    }
    const q = add(c, scale(n, hi));
    const e = 0.0025;
    const g = norm([
      f(add(q, [e, 0, 0])) - f(add(q, [-e, 0, 0])), f(add(q, [0, e, 0])) - f(add(q, [0, -e, 0])), f(add(q, [0, 0, e])) - f(add(q, [0, 0, -e])),
    ]);
    return { at: q, n: g[0] * n[0] + g[1] * n[1] + g[2] * n[2] > 0.85 ? g : n };
  }
  return { at: c, n };
}

/** A bolt head standing off a surface. */
export function stud(m: Model, c: V3, bone: number, r = 0.0058, mat: Mat = steel): void {
  m.add(sphere(c, r), mat, bone, { detail: true });
}

/** A round data port: a bolted steel collar with a dark socket in it, and raw flesh round the foot if it is in skin. */
export function port(m: Model, c: V3, n: V3, bone: number, r = 0.019, inFlesh = false): void {
  const d = norm(n);
  if (inFlesh) m.add(torus(add(c, scale(d, 0.001)), d, r * 1.12, r * 0.36), raw, bone, { rigid: true });
  m.add(cyl(sub(c, scale(d, 0.012)), add(c, scale(d, 0.011)), r, 0.003), gunmetal(0.4), bone, { rigid: true });
  m.add(torus(add(c, scale(d, 0.012)), d, r * 0.62, r * 0.17), steel, bone, { rigid: true });
  m.cut(cyl(add(c, scale(d, 0.003)), add(c, scale(d, 0.03)), r * 0.42, 0.001), { mat: rubber, detail: true });
}

/** A ribbed black power cable or breathing hose, with a steel collar at each end. */
export function cable(m: Model, ctrl: readonly V3[], bone: number, r = 0.011, collars = true): void {
  const pts = spline(ctrl, ctrl.length * 8);
  m.add(tube(pts, r, { ribs: 105, ribDepth: Math.min(0.0024, r * 0.22) }), rubber, bone);
  if (!collars) return;
  for (const [a, b] of [[pts[0]!, pts[1]!], [pts[pts.length - 1]!, pts[pts.length - 2]!]] as const) {
    const d = norm(sub(b, a));
    m.add(cyl(a, add(a, scale(d, r * 1.5)), r * 1.45, 0.002), gunmetal(0.3), bone, { rigid: true });
  }
}

/**
 * A thick glass line of dark blood between two ports: the "tubes into the body". `ends` says which ends have a fitting: a
 * line that runs from one bone to another is two calls, one on each, joined bare.
 */
export function bloodLine(m: Model, ctrl: readonly V3[], bone: number, r = 0.0125, ends: readonly [boolean, boolean] = [true, true]): void {
  const pts = spline(ctrl, ctrl.length * 8);
  m.add(tube(pts, r), fluid, bone);
  for (const [i, a, b] of [[0, pts[0]!, pts[1]!], [1, pts[pts.length - 1]!, pts[pts.length - 2]!]] as const) {
    if (!ends[i]) continue;
    const d = norm(sub(b, a));
    m.add(torus(add(a, scale(d, r * 0.7)), d, r * 1.12, r * 0.42), steel, bone, { rigid: true });
    m.add(cyl(sub(a, scale(d, 0.004)), add(a, scale(d, r * 1.7)), r * 1.32, 0.002), gunmetal(0.55), bone, { rigid: true });
    m.paint(sphere(a, r * 2.6), raw, r * 1.4);
  }
}

/** A hydraulic strut: a steel rod sliding into a darker barrel, an eye at each end. */
export function piston(m: Model, a: V3, b: V3, bone: number, r = 0.0115): void {
  const mid = mix(a, b, 0.55);
  m.add(capsule(a, mid, r), gunmetal(0.3), bone, { rigid: true });
  m.add(capsule(mid, b, r * 0.62), steel, bone, { rigid: true });
  const d = norm(sub(b, a));
  m.add(torus(mid, d, r * 0.95, r * 0.28), darkSteel, bone, { rigid: true });
  m.add(sphere(a, r * 1.25), darkSteel, bone, { rigid: true });
  m.add(sphere(b, r * 1.1), darkSteel, bone, { rigid: true });
}

/** A row of crude stitches along a line on the skin: the puckered cut under, the thread across it. */
export function stitches(m: Model, a: V3, b: V3, n: V3, bone: number, count = 6, w = 0.011): void {
  const along = norm(sub(b, a));
  const nn = norm(n);
  const across: V3 = norm([along[1] * nn[2] - along[2] * nn[1], along[2] * nn[0] - along[0] * nn[2], along[0] * nn[1] - along[1] * nn[0]]);
  m.paint(capsule(a, b, 0.0075), raw, 0.003);
  m.cut(capsule(a, b, 0.0026), { detail: true, k: 0.0015 });
  for (let i = 0; i < count; i++) {
    const c = add(mix(a, b, (i + 0.5) / count), scale(nn, 0.0016));
    m.add(capsule(sub(c, scale(across, w)), add(c, scale(across, w)), 0.0021), thread, bone, { detail: true });
  }
}

/**
 * Skin laid bare over a patch of the body: the knit torn away and ruined flesh showing, a ragged raw rim round it.
 * `pad` is the body (a snapshot) the patch lies on.
 */
export function bared(m: Model, patch: Shape, bone: number, rim?: Shape): void {
  if (rim) m.add(rim, raw, bone);
  m.add(patch, ruin(0.8), bone);
}

/** An armour strap with a buckle. */
export function buckle(m: Model, c: V3, rot: V3, bone: number, w = 0.036, h = 0.026): void {
  m.add(plateBox(c, [w / 2, h / 2, 0.009], rot, 0.004), gunmetal(0.15), bone, { rigid: true });
  m.cut(plateBox(c, [w * 0.24, h * 0.22, 0.03], rot, 0.002), { mat: rubber, detail: true });
}

/** The bones on one side, named. */
export const sides: readonly Side[] = [1, -1];

export const headBone = B.head;
export type { Sk, V3 };
export { frameY };

/**
 * Trims the hard pieces on one bone back from the pieces on another, leaving `gap` between them. Where two overlap in the
 * rest pose the baker welds them into one skin, and when the joint moves it drags that skin out in long fans. Run after a
 * body is built. `gap` is more than two voxels. `rigidOnly` keeps clear of hard pieces only, not of flesh and cloth.
 */
export function clearance(m: Model, trim: number, away: number, rigidOnly = false, gap = 0.012): void {
  const others = m.edits.filter(e => e.op === Op.Add && !e.detail && e.bone === away && (e.rigid || !rigidOnly));
  for (const e of m.edits) {
    if (e.op !== Op.Add || !e.rigid || e.bone !== trim) continue;
    const s = e.shape;
    const near = others.filter(o => [0, 1, 2].every(i => o.shape.lo[i]! - gap < s.hi[i]! && o.shape.hi[i]! + gap > s.lo[i]!)).map(o => o.shape);
    if (!near.length) continue;
    e.shape = {
      lo: s.lo,
      hi: s.hi,
      f: (x, y, z) => {
        let d = s.f(x, y, z);
        for (const o of near) {
          const g = gap - o.f(x, y, z);
          if (g > d) d = g;
        }
        return d;
      },
    };
  }
}

/**
 * Keeps the hard pieces on a leg's bone to that leg's side of the body. Two plates that reach across the midline are
 * welded into one skin, and the first stride draws it out into a web between the legs.
 */
export function ownSide(m: Model, bone: number, side: Side, gap = 0.009): void {
  for (const e of m.edits) {
    if (e.op !== Op.Add || !e.rigid || e.bone !== bone) continue;
    const s = e.shape;
    if (side * (side > 0 ? s.lo[0] : s.hi[0]) >= gap) continue;
    e.shape = { lo: s.lo, hi: s.hi, f: (x, y, z) => Math.max(s.f(x, y, z), gap - side * x) };
  }
}

