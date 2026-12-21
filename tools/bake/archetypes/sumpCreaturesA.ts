/**
 * The Sump (Form 7743-R), first four Tallow bodies: Bile Spitter, Graft-Hound, Hook Butcher, Vat Bloater.
 * The sheet they are built to is `docs/notes/sump-models.md`, sections 3.1 to 3.4. Socket positions there are in metres at
 * final size; a builder works at modelling scale, so every one is divided by the archetype's scale here.
 *
 * What each outline is made of:
 *   - **spitter**: a vat-worker in rubber waders and an apron, a hood split by the swollen head, a tallow belly, and three
 *     lit sacs up the spine, the big one behind the shoulders. Each sac sits in a torn collar of skin.
 *   - **hound**: four legs on `houndRig`. A barrel-chested front half and a lean dog-jointed rear in two skins that do not
 *     match, stitched at the loin under a hinged steel spine brace; the left flank open to the ribs; a long low skull.
 *   - **butcher**: a bull-necked brute in a floor-length apron behind a riveted muzzle plate. The right arm ends at the
 *     elbow in a three-ring graft collar and a cleaver; chain is wound round the left forearm.
 *   - **bloater**: a pear-shaped barrel with a small head sunk in the top. The arms hang in a deep fold down each flank
 *     (the trunk is wider than the shoulders, so a fold is the only place a bind-pose arm can be). Four wet craters where
 *     the `bloaterCyst` props sit, and small cysts baked all round.
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import { HoundBone } from '../../../src/characters/rig';
import { DETAIL_METAL, DETAIL_RUBBER, DETAIL_SKIN, type Mat, type MatSample, type Model } from '../model';
import {
  add, at, blend, capsule, clamp, cone, cross, cut, cyl, displace, dot, ellipsoid, fbm, frameE, frameY, hexBolt, inter, mix,
  noise, norm, offset, rbox, ridged, scale, shell, smax, sphere, spline, sstep, sub, torus, toWorld, tube, union,
  type Frame, type Shape, type V3,
} from '../sdf';
import { buildBody, humanHead, muscleOn } from '../parts/body';
import { boot, conform, headP, hosePath, padOn, torsoBand } from '../parts/gear';
import { bone, glow, hexc, muscle, paintedMetal, steel } from '../parts/materials';
import { handSocket, quatFromBasis, standardSockets } from '../parts/sockets';
import { B, type Side, type Sk } from '../parts/skeleton';

const BOTH: readonly Side[] = [1, -1];

// ---------------------------------------------------------------------------------------------------------------------
// Palette (sump-models.md, "Colour")
// ---------------------------------------------------------------------------------------------------------------------

const VAT: V3 = hexc(0x8f9a96);
const TALLOW: V3 = hexc(0xd9cf9e);
const BLOOD: V3 = hexc(0xc8101e);
const RIB: V3 = hexc(0xe8e2d0);

const mixTo = (o: MatSample, c: V3, t: number): void => {
  o.r += (c[0] - o.r) * t; o.g += (c[1] - o.g) * t; o.b += (c[2] - o.b) * t;
};

/** Vat flesh: pale grey-green, mottled, with blue-grey veins close under it. `veins` 0..2, `marks` adds raw red stretch marks. */
export function vatSkin(base: V3 = VAT, o: { veins?: number; marks?: number; rough?: number; sores?: number } = {}): Mat {
  const veins = o.veins ?? 1;
  const marks = o.marks ?? 0;
  const sores = o.sores ?? 0;
  return {
    albedo: base, rough: o.rough ?? 0.48, detail: DETAIL_SKIN,
    paint: (x, y, z, s) => {
      const m = fbm(x * 6, y * 6, z * 6, 4);
      const f = 0.9 + m * 0.34;
      s.r *= f; s.g *= f; s.b *= f;
      // Drowned blotches, cold and a little green.
      const blotch = sstep(0.1, 0.38, fbm(x * 3.2 + 8, y * 3.2, z * 3.2, 3));
      mixTo(s, [0.36, 0.42, 0.43], blotch * 0.35);
      // Lividity: the blood has settled, so the skin darkens and greys toward the ground and in the hollows.
      const livid = sstep(0.9, 0.1, y) * 0.22 + sstep(0.2, 0.5, fbm(x * 2.2 + 4, y * 2.2, z * 2.2 + 9, 2)) * 0.3;
      mixTo(s, [0.33, 0.3, 0.36], livid);
      if (veins > 0) {
        const v = sstep(0.7, 0.82, ridged(x * 19, y * 13, z * 19, 3)) * 0.24 * Math.min(1, veins);
        mixTo(s, [0.3, 0.36, 0.48], v);
        if (veins > 1) mixTo(s, [0.27, 0.33, 0.47], sstep(0.7, 0.8, ridged(x * 6 + 3, y * 5, z * 6, 2)) * 0.36 * (veins - 1));
      }
      if (sores > 0) {
        // Where the skin has sloughed: raw muscle in ragged patches with a bruised margin.
        const v = fbm(x * 4.6 + 2, y * 3.4, z * 4.6, 3) + (ridged(x * 10, y * 5, z * 10, 2) - 0.5) * 0.3 - (0.36 - sores * 0.14);
        const edge = sstep(-0.06, 0.0, v);
        mixTo(s, [0.34, 0.2, 0.26], edge * 0.6);
        const open = sstep(0.0, 0.02, v);
        if (open > 0) {
          const fibre = 0.72 + noise(x * 150, y * 16, z * 150) * 0.4;
          mixTo(s, [0.5 * fibre, 0.07 * fibre, 0.085 * fibre], open);
          s.rough += (0.3 - s.rough) * open;
        }
      }
      if (marks > 0) {
        // Stretch marks: short raw streaks that run round the bulge, thickest where the skin is tightest.
        const band = sstep(0.6, 0.78, ridged(x * 4.5, y * 26, z * 4.5, 2)) * sstep(-0.12, 0.2, fbm(x * 2.4 + 3, y * 2.4, z * 2.4, 2));
        mixTo(s, [0.66, 0.13, 0.15], band * 0.62 * marks);
        s.rough += (0.34 - s.rough) * band * marks;
      }
    },
  };
}

/** Tallow: waxy cream, a little translucent-looking, never glowing. */
export const tallow: Mat = {
  albedo: TALLOW, rough: 0.35, detail: DETAIL_SKIN,
  paint: (x, y, z, s) => {
    const n = fbm(x * 14, y * 14, z * 14, 3);
    const f = 0.86 + n * 0.3;
    s.r *= f; s.g *= f; s.b *= f * (1 - Math.max(0, n) * 0.25);
    s.rough += n * 0.15;
  },
};

/** Works rubber: black, with a wet sheen in streaks. `wear` puts a grey scuffed band at height `wearY`. */
export function worksRubber(o: { wearY?: number; blood?: number; bile?: number } = {}): Mat {
  return {
    albedo: hexc(0x15181c), rough: 0.5, detail: DETAIL_RUBBER, wear: 0.25,
    paint: (x, y, z, s) => {
      const n = fbm(x * 12, y * 12, z * 12, 3);
      const f = 0.85 + n * 0.5;
      s.r *= f; s.g *= f; s.b *= f;
      // Run-off: long vertical streaks where it has been hosed down.
      const wet = sstep(0.1, 0.5, noise(x * 26, y * 2.2, z * 26));
      s.rough = clamp(s.rough - wet * 0.22 + n * 0.1);
      if (o.wearY !== undefined) {
        // Scuffed grey where the knees work against it: a broken line, heaviest over each knee.
        const d = (y - o.wearY + noise(x * 5, 0, z * 5) * 0.03) / 0.045;
        const knee = 0.35 + 0.65 * sstep(0.26, 0.1, Math.abs(Math.abs(x) - 0.15));
        const w = Math.exp(-d * d) * knee * sstep(-0.25, 0.35, fbm(x * 30, y * 60, z * 30, 3));
        if (w > 0.02) { mixTo(s, [0.2, 0.225, 0.25], clamp(w) * 0.7); s.rough += (0.8 - s.rough) * clamp(w); }
      }
      if (o.blood) {
        // A spatter across the chest and belly, runs down from it, and a soaked hem. Saturated red, never brown.
        const zone = sstep(0.0, 0.3, fbm(x * 3 + 2, y * 2.2, z * 3, 2) + 0.1 - Math.abs(y - 1.12) * 0.5);
        const fleck = sstep(0.22, 0.3, fbm(x * 34 + 5, y * 34, z * 34, 3)) * zone;
        const smear = sstep(0.26, 0.36, fbm(x * 9 + 1, y * 5, z * 9, 3)) * zone * 0.9;
        const run = sstep(0.42, 0.6, noise(x * 46 + 4, y * 3.2, z * 46)) * sstep(1.25, 0.9, y) * sstep(0.1, 0.34, fbm(x * 4 + 7, y * 1.5, z * 4, 2) + 0.12);
        const hem = sstep(0.24, 0.05, y + fbm(x * 12, y * 3, z * 12, 2) * 0.16) * sstep(-0.3, 0.2, noise(x * 22 + 3, y * 2, z * 22) + (0.14 - y) * 2.2);
        const b = clamp(Math.max(fleck, smear, run * 0.85, hem) * o.blood);
        if (b > 0.01) { mixTo(s, [BLOOD[0] * 0.8, BLOOD[1], BLOOD[2] * 0.9], b * 0.92); s.rough += (0.2 - s.rough) * b; }
      }
      if (o.bile) {
        // What the jaw sac drips: a sour yellow-green run down the bib. Dull, so the sacs stay the bright thing.
        const run = sstep(0.25, 0.6, noise(x * 34 + 9, y * 2.4, z * 34)) * sstep(0.1, 0.02, Math.abs(x)) * sstep(0.5, 1.2, y);
        mixTo(s, [0.34, 0.37, 0.1], clamp(run * o.bile) * 0.7);
      }
    },
  };
}

/** Dark works steel with a worn pale edge. */
export const worksSteel = (): Mat => paintedMetal(0x2a2f36, 0.5, 1);
const wornSteel: Mat = { ...steel, albedo: hexc(0x59636e), rough: 0.4, wear: 0.6 };
const blackThread: Mat = { albedo: [0.03, 0.03, 0.035], rough: 0.7, detail: DETAIL_RUBBER };
const pit: Mat = { albedo: [0.05, 0.012, 0.014], rough: 0.3, detail: DETAIL_SKIN };

/** An open body: saturated wet red over deeper muscle. */
export const wetRaw: Mat = {
  albedo: [0.6, 0.05, 0.07], rough: 0.2, detail: DETAIL_SKIN,
  paint: (x, y, z, s) => {
    const n = fbm(x * 30, y * 30, z * 30, 3);
    const f = 0.62 + (n + 0.5) * 0.7;
    s.r *= f; s.g *= f; s.b *= f;
    const deep = sstep(0.1, 0.3, fbm(x * 11 + 5, y * 11, z * 11, 2));
    mixTo(s, [0.3, 0.03, 0.06], deep * 0.6);
    s.rough += n * 0.12;
  },
};

/** Skin where it has torn round something growing through it: pale lip, raw toward the hole. */
function tornLip(skinMat: Mat): Mat {
  return {
    ...skinMat,
    paint: (x, y, z, s) => {
      skinMat.paint?.(x, y, z, s);
      const t = sstep(-0.12, 0.22, fbm(x * 20 + 3, y * 20, z * 20, 3));
      mixTo(s, [0.62, 0.08, 0.1], t * 0.85);
      s.rough += (0.24 - s.rough) * t;
    },
  };
}

/**
 * A membrane lit from inside. `t` runs 0 at the root to 1 at the far side along `away`; the lit colour gathers in soft
 * patches that get larger away from the root, and dark veins cross it. This is light seen through skin, not a lamp.
 */
export function sacMat(c: V3, r: number, away: V3, core: V3, rim: V3, strength = 1, veinDark: V3 = [0.09, 0.1, 0.03]): Mat {
  const [cx, cy, cz] = c;
  const [ax, ay, az] = norm(away);
  return {
    albedo: rim, rough: 0.26, detail: DETAIL_SKIN, emissive: strength,
    paint: (x, y, z, s) => {
      const t = clamp(0.5 + ((x - cx) * ax + (y - cy) * ay + (z - cz) * az) / (2 * r));
      const patch = sstep(-0.22, 0.3, fbm(x * 7 + 1, y * 7, z * 7, 3) + (t - 0.5) * 0.7);
      s.r = rim[0] + (core[0] - rim[0]) * patch;
      s.g = rim[1] + (core[1] - rim[1]) * patch;
      s.b = rim[2] + (core[2] - rim[2]) * patch;
      const vein = Math.max(sstep(0.62, 0.76, ridged(x * 17, y * 17, z * 17, 3)), sstep(0.7, 0.82, ridged(x * 7 + 4, y * 7, z * 7, 2)));
      mixTo(s, veinDark, vein * 0.9);
      // Thick skin at the root, where it grows out of the back.
      const root = sstep(0.24, 0.02, t);
      mixTo(s, [0.33, 0.37, 0.2], root * 0.75);
      s.emissive = strength * (0.3 + 0.7 * patch) * (1 - vein * 0.92) * (1 - root * 0.85);
      s.rough = 0.22 + vein * 0.2 + root * 0.25;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------------

/** Signed distance to a closed polygon in a plane (after Quilez). */
function polygon2(pts: readonly (readonly [number, number])[]): (u: number, v: number) => number {
  const n = pts.length;
  const px = Float64Array.from(pts, p => p[0]);
  const py = Float64Array.from(pts, p => p[1]);
  return (u, v) => {
    let d = (u - px[0]!) ** 2 + (v - py[0]!) ** 2;
    let s = 1;
    for (let i = 0, j = n - 1; i < n; j = i, i++) {
      const ex = px[j]! - px[i]!, ey = py[j]! - py[i]!;
      const wx = u - px[i]!, wy = v - py[i]!;
      const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
      const bx = wx - ex * t, by = wy - ey * t;
      const dd = bx * bx + by * by;
      if (dd < d) d = dd;
      const c1 = v >= py[i]!, c2 = v < py[j]!, c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}

/**
 * A flat forged piece: `profile` in the local YZ plane, `half(z)` thick either side of it along local X. Authored round
 * the origin; place with `at`. `box` is [y0, y1, z0, z1].
 */
function slab(profile: (u: number, v: number) => number, half: (v: number) => number, box: readonly [number, number, number, number], maxHalf: number, bevel = 0.004): Shape {
  return {
    f: (x, y, z) => smax(profile(y, z), Math.abs(x) - half(z), bevel),
    lo: [-maxHalf, box[0], box[2]],
    hi: [maxHalf, box[1], box[3]],
  };
}

/**
 * An apron skirt: the front of an elliptical cone, hanging from `top` to `bottom`, pleated toward the hem. Radii are the
 * half-width and half-depth at the top and at the hem. `back` is how far behind the hips the cloth wraps (negative z).
 */
function apronSkirt(o: { top: number; bottom: number; rx0: number; rz0: number; rx1: number; rz1: number; thick: number; back: number; pleats?: number; seed?: number }): Shape {
  const h = o.thick / 2;
  const span = o.top - o.bottom;
  const pleats = o.pleats ?? 9;
  const seed = o.seed ?? 0;
  const mx = Math.max(o.rx0, o.rx1) + 0.03, mz = Math.max(o.rz0, o.rz1) + 0.03;
  return {
    f: (x, y, z) => {
      const t = clamp((o.top - y) / span);
      const rx = o.rx0 + (o.rx1 - o.rx0) * t, rz = o.rz0 + (o.rz1 - o.rz0) * t;
      const k0 = Math.sqrt((x * x) / (rx * rx) + (z * z) / (rz * rz));
      const k1 = Math.sqrt((x * x) / (rx * rx * rx * rx) + (z * z) / (rz * rz * rz * rz)) || 1e-6;
      let d = (k0 * (k0 - 1)) / k1;
      const a = Math.atan2(x, z);
      d -= Math.sin(a * pleats + noise(a * 2 + seed, y * 2.4, seed) * 1.8) * 0.011 * (0.15 + 0.85 * t);
      const sh = Math.abs(d) - h;
      // A ragged hem, and the cloth stops a little behind the hips.
      const hem = o.bottom + noise(a * 5 + seed, 0, seed) * 0.014 - y;
      const cap = y - o.top;
      const rear = o.back + (o.top - y) * 0.06 - z;
      return smax(smax(sh, hem > cap ? hem : cap, 0.004), rear, 0.006);
    },
    lo: [-mx, o.bottom - 0.02, o.back - 0.08],
    hi: [mx, o.top, mz],
  };
}

/** A hoop round an elliptical waist: a tie or a belt. */
function waistHoop(y: number, rx: number, rz: number, halfH: number, thick: number): Shape {
  return {
    f: (x, py, z) => {
      const k0 = Math.sqrt((x * x) / (rx * rx) + (z * z) / (rz * rz));
      const k1 = Math.sqrt((x * x) / (rx * rx * rx * rx) + (z * z) / (rz * rz * rz * rz)) || 1e-6;
      const d = Math.abs((k0 * (k0 - 1)) / k1) - thick / 2;
      const e = Math.abs(py - y) - halfH;
      return smax(d, e, 0.003);
    },
    lo: [-rx - thick, y - halfH, -rz - thick],
    hi: [rx + thick, y + halfH, rz + thick],
  };
}

/** Chain: links threaded along `pts`, alternately lying across `side` and standing on it. */
function chainLinks(m: Model, pts: readonly V3[], side: (i: number) => V3, R: number, r: number, mat: Mat, bone: number): void {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
    const t = norm(sub(b, a));
    const out = norm(sub(side(i), scale(t, dot(side(i), t))));
    const axis = i % 2 ? out : cross(t, out);
    // Long links: an oval reads as chain where a ring reads as beads.
    const link = at(frameY(pts[i]!, axis, t), {
      f: (x, y, z) => {
        const lz = Math.abs(z) - R * 0.38;
        const q = Math.sqrt(x * x + (lz > 0 ? lz * lz : 0)) - R * 0.62;
        return Math.sqrt(q * q + y * y) - r;
      },
      lo: [-R - r, -r, -R - r], hi: [R + r, r, R + r],
    });
    m.add(link, mat, bone, { rigid: true });
  }
}

/**
 * First point on `base` marching from `from` along `dir`, in short steps. `surfaceHit` in gear.ts trusts the distance it is
 * given, and a body snapshot answers 1 m in any cell no edit touches: from open air it can step clean through a limb.
 */
function land(base: Shape, from: V3, dir: V3, maxDist = 0.7): V3 {
  const d = norm(dir);
  let t = 0;
  for (let i = 0; i < 600 && t < maxDist; i++) {
    const p = add(from, scale(d, t));
    const v = base.f(p[0], p[1], p[2]);
    if (v < 0.0008) return p;
    t += Math.min(Math.max(v * 0.7, 0.001), 0.012);
  }
  return add(from, scale(d, Math.min(t, maxDist)));
}

/** Grey skin over a raw body, torn open wherever `tear` is positive, the edge of each tear curled into a lip. */
function flayedSkin(m: Model, body: Shape, skinMat: Mat, tear: (x: number, y: number, z: number) => number, thick = 0.004): void {
  const f = body.f;
  m.add({
    f: (x, y, z) => {
      const d = f(x, y, z) - thick;
      if (d > 0.03 || d < -0.03) return d;
      const t = tear(x, y, z);
      return smax(d - Math.max(0, 0.012 - Math.abs(t) * 0.1) * 0.12, t * 0.05, 0.003);
    },
    lo: body.lo, hi: body.hi,
  }, skinMat, -1);
}

/**
 * A flat strap along a polyline, each length of it closed at both ends. `strap` in sdf.ts leaves its lengths open along
 * their own direction, which is harmless where the overshoot is buried in a body and a fan of fins where it is not: a
 * strap that crosses a back on the diagonal, or stands off a shoulder.
 */
function band(pts: readonly V3[], width: number, thick: number, up: V3): Shape {
  const n = pts.length - 1;
  const segs: { a: V3; t: V3; L: number; s: V3; u: V3 }[] = [];
  let side = norm(cross(norm(sub(pts[1]!, pts[0]!)), up));
  for (let i = 0; i < n; i++) {
    const a = pts[i]!, d = sub(pts[i + 1]!, a);
    const L = Math.hypot(d[0], d[1], d[2]) || 1e-6;
    const t: V3 = [d[0] / L, d[1] / L, d[2] / L];
    side = norm(sub(side, scale(t, dot(side, t))));
    segs.push({ a, t, L, s: side, u: cross(side, t) });
  }
  const w = width / 2, h = thick / 2;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const q of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, q[k]!); hi[k] = Math.max(hi[k]!, q[k]!); }
  const pad = Math.max(w, h);
  return {
    f: (x, y, z) => {
      let best = 1e9;
      for (let i = 0; i < n; i++) {
        const g = segs[i]!;
        const px = x - g.a[0], py = y - g.a[1], pz = z - g.a[2];
        const al = px * g.t[0] + py * g.t[1] + pz * g.t[2];
        const over = al < 0 ? -al : al > g.L ? al - g.L : 0;
        const across = Math.abs(px * g.s[0] + py * g.s[1] + pz * g.s[2]) - w;
        const face = Math.abs(px * g.u[0] + py * g.u[1] + pz * g.u[2]) - h;
        const ox = across > 0 ? across : 0, oy = face > 0 ? face : 0;
        const d = Math.sqrt(ox * ox + oy * oy + over * over) + (over > 0 ? 0 : Math.min(Math.max(across, face), 0));
        if (d < best) best = d;
      }
      return best - 0.002;
    },
    lo: [lo[0]! - pad, lo[1]! - pad, lo[2]! - pad],
    hi: [hi[0]! + pad, hi[1]! + pad, hi[2]! + pad],
  };
}

const socketAt = (bone: number, pos: V3, rot: readonly [number, number, number, number] = [0, 0, 0, 1]): Socket => ({ bone, pos: [pos[0], pos[1], pos[2]], rot: [rot[0], rot[1], rot[2], rot[3]] });

/** Outward normal of `s` at `p`, by central differences. */
function normalAt(s: Shape, p: V3, e = 0.02): V3 {
  return norm([
    s.f(p[0] + e, p[1], p[2]) - s.f(p[0] - e, p[1], p[2]),
    s.f(p[0], p[1] + e, p[2]) - s.f(p[0], p[1] - e, p[2]),
    s.f(p[0], p[1], p[2] + e) - s.f(p[0], p[1], p[2] - e),
  ]);
}

// =====================================================================================================================
// 3.1 Bile Spitter
// =====================================================================================================================

/** Where the spitter's sockets sit, in metres at final size (sump-models.md 3.1). `sacMid` and `sacLow` are this lane's. */
export const SPITTER_SOCKETS = {
  sac: { bone: B.chest, pos: [0, 0.28, -0.20] as V3, radius: 0.22 },
  sacMid: { bone: B.spine, pos: [0.05, 0.10, -0.20] as V3, radius: 0.15 },
  sacLow: { bone: B.hips, pos: [-0.045, 0.0, -0.17] as V3, radius: 0.10 },
  jawSac: { bone: B.head, pos: [0, -0.10, 0.09] as V3, radius: 0.07 },
} as const;

export function spitter(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const S = def.proportions.scale;
  const P = headP(sk);
  const flesh = vatSkin(VAT, { veins: 1 });
  const rubberMat = worksRubber();
  const apronMat = worksRubber({ bile: 1 });
  const buckle = worksSteel();
  const sacCore: V3 = hexc(0xffc21e), sacRim: V3 = hexc(0x8ed62c);
  const accent = glow([def.accent[0], def.accent[1], def.accent[2]], 0.55);

  // ---- Body: thin limbs, a belly swollen with tallow, a hump for the sacs to stand on --------------------------------
  const rawMat = muscle([0, 1, 0]);
  buildBody(m, sk, { mass: 0.9, skin: rawMat, hands: 'claw', feet: 'none' });
  humanHead(m, sk, rawMat, { gaunt: 0.6 });
  m.add(ellipsoid([0, 1.11, 0.07], [0.19, 0.17, 0.165]), rawMat, B.spine, { k: 0.06 });
  m.add(ellipsoid([0, 0.995, 0.08], [0.185, 0.13, 0.16]), rawMat, B.hips, { k: 0.06 });
  m.add(ellipsoid([0, 1.43, -0.08], [0.2, 0.15, 0.11]), rawMat, B.chest, { k: 0.06 });
  for (const s of BOTH) {
    const { upper, fore, hand } = sk.armBones(s);
    m.add(muscleOn(sk.pos[upper]!, sk.pos[fore]!, 0.4, [0, 0, 0], [0.052, 0.13, 0.055]), rawMat, upper, { k: 0.03 });
    m.add(muscleOn(sk.pos[fore]!, sk.pos[hand]!, 0.35, [0, 0, 0], [0.042, 0.11, 0.044]), rawMat, fore, { k: 0.025 });
  }
  const body = m.snapshot();
  // Vat skin over it, split where the sacs have stretched it: across the shoulders and down the upper arms.
  flayedSkin(m, body, flesh, (x, y, z) => {
    const rip = ridged(x * 8, y * 4, z * 8, 2) - 0.56 + fbm(x * 3.6 + 4, y * 3, z * 3.6, 3) * 0.9;
    const back = sstep(0.02, -0.1, z) * sstep(1.0, 1.3, y) * 0.16;
    return rip - 0.2 + back + sstep(1.2, 1.5, y) * 0.07;
  });

  // ---- Waders, boots, gauntlets ---------------------------------------------------------------------------------------
  const armsOff = BOTH.map(s => {
    const { fore, hand } = sk.armBones(s);
    return capsule(sk.pos[fore]!, sk.on(fore, hand, 1.6), 0.12);
  });
  {
    const f = body.f;
    const exf = union(rbox([0, 1.56, 0], [0.8, 0.52, 0.7], 0.002), ...armsOff).f;
    m.add({
      f: (x, y, z) => {
        const d0 = f(x, y, z) - 0.012;
        if (d0 > 0.04 || d0 < -0.04) return d0;
        // Rubber does not crease like cloth: a few heavy folds, mostly at the knee and ankle.
        const fold = Math.max(0, ridged(x * 6, y * 13, z * 6, 2) - 0.6) * 0.022;
        return smax(d0 - fold, -exf(x, y, z), 0.006);
      },
      lo: body.lo, hi: body.hi,
    }, rubberMat, -1);
  }
  m.add(padOn(body, 0.026, torsoBand(sk, 1.045, 0.02)), rubberMat, B.hips);
  for (const s of BOTH) {
    boot(m, sk, s, rubberMat, { height: 0.3 });
    const { fore, hand } = sk.armBones(s);
    m.add(padOn(body, 0.006, sphere(sk.on(fore, hand, 1.08), 0.2)), rubberMat, -1);
    m.add(torus(sk.on(fore, hand, 0.4), sub(sk.pos[hand]!, sk.pos[fore]!), 0.052, 0.011), rubberMat, fore, { rigid: true });
    // Wader braces over the shoulders, buckled at the chest.
    // They ride the chest alone: a strap shared between bones is pulled into fins the moment the back bends.
    const a = land(body, [s * 0.105, 1.5, 0.35], [0, 0, -1]);
    const b = land(body, [s * 0.13, 1.25, 0.4], [0, 0, -1]);
    const c = land(body, [s * 0.125, 1.52, -0.35], [0, 0, 1]);
    const d = land(body, [s * 0.165, 1.27, -0.35], [0, 0, 1]);
    m.add(band(spline([add(b, [0, 0, 0.004]), add(a, [0, 0, 0.014]), [s * 0.125, 1.585, -0.01], add(c, [0, 0, -0.014]), add(d, [0, 0, -0.006])], 22), 0.036, 0.012, [0, 0, 1]), rubberMat, B.chest, { rigid: true });
    m.add(rbox(add(mix(a, b, 0.25), [0, 0, 0.018]), [0.026, 0.02, 0.008], 0.004), buckle, B.chest, { rigid: true });
  }

  // ---- Apron: a bib over the belly, a skirt to the shins ---------------------------------------------------------------
  const bib = union(rbox([0, 1.31, 0.2], [0.125, 0.13, 0.2], 0.03), rbox([0, 1.1, 0.2], [0.2, 0.125, 0.2], 0.045));
  m.add(conform(body, 0.026, 0.016, bib), apronMat, -1);
  m.add(apronSkirt({ top: 1.01, bottom: 0.4, rx0: 0.212, rz0: 0.276, rx1: 0.275, rz1: 0.3, thick: 0.016, back: -0.02, pleats: 8, seed: 2 }), apronMat, B.hips, { rigid: true });
  m.add(waistHoop(1.0, 0.218, 0.283, 0.02, 0.016), rubberMat, B.hips, { rigid: true });
  m.add(rbox([0.07, 1.0, 0.288], [0.03, 0.026, 0.01], 0.004), buckle, B.hips, { rigid: true });
  // Neck loop, with a buckle at each corner of the bib.
  for (const s of BOTH) {
    const corner = land(body, [s * 0.1, 1.42, 0.4], [0, 0, -1]);
    m.add(band(spline([add(corner, [0, 0, 0.03]), [s * 0.09, 1.53, 0.05], [s * 0.075, 1.56, -0.045], [0, 1.55, -0.085]], 14), 0.026, 0.012, [0, 0, 1]), rubberMat, B.chest, { rigid: true });
    m.add(rbox(add(corner, [0, 0.0, 0.036]), [0.022, 0.018, 0.008], 0.004), buckle, B.chest, { rigid: true });
  }
  // Tallow sweating out at the edges of the bib and over the wader top.
  for (const [x, y, L] of [[0.212, 1.12, 0.07], [-0.215, 1.07, 0.09], [0.15, 1.24, 0.05], [-0.148, 1.29, 0.06], [0.216, 1.03, 0.05], [-0.2, 1.16, 0.04]] as const) {
    const h = land(body, [x, y, 0.5], [0, 0, -1]);
    m.add(blend(0.012, ellipsoid(h, [0.026, 0.03, 0.026]), cone(h, add(h, [0, -L, 0.004]), 0.016, 0.006)), tallow, y > 1.2 ? B.chest : B.spine, { k: 0.01 });
  }

  // ---- Head: a rubber hood split from the brow over the crown, the swollen head pushing through ----------------------
  {
    const dome = blend(0.04,
      ellipsoid(P(0, 0.104, -0.008), [0.094, 0.106, 0.11]),
      ellipsoid(P(0, 0.05, 0.02), [0.08, 0.094, 0.086]),
      // It stops at the jaw: a longer skirt stands out like a ruff when the head goes back.
      cone(P(0, 0.03, -0.015), P(0, -0.035, -0.018), 0.078, 0.08));
    const tear = tube(spline([P(0.026, 0.03, 0.1), P(0.05, 0.11, 0.1), P(0.05, 0.2, 0.03), P(0.03, 0.21, -0.06), P(0.0, 0.15, -0.115)], 18), t => 0.01 + 0.024 * Math.sin(t * Math.PI));
    m.add(cut(displace(dome, (x, y, z) => ridged(x * 18, y * 26, z * 18, 2) * 0.004, 0.006), tear, 0.008), rubberMat, B.head, { k: 0.01 });
    m.add(displace(ellipsoid(P(0.046, 0.165, 0.025), [0.03, 0.034, 0.055]), (x, y, z) => fbm(x * 40, y * 40, z * 40, 2) * 0.008, 0.006), vatSkin(hexc(0xa3aca6), { veins: 2 }), B.head, { k: 0.008 });
    m.add(ellipsoid(P(0.05, 0.19, -0.03), [0.02, 0.016, 0.026]), tallow, B.head, { k: 0.008 });
    // Respirator: a snout and a cracked filter can, with the feed line to the big sac.
    const snout = blend(0.02, ellipsoid(P(0, 0.03, 0.098), [0.062, 0.05, 0.044]), cone(P(0, 0.024, 0.12), P(0, 0.008, 0.172), 0.04, 0.03));
    m.add(snout, rubberMat, B.head, { rigid: true, k: 0.012 });
    const fa = P(0, 0.006, 0.166), fb = P(0, -0.004, 0.208);
    m.add(cyl(fa, fb, 0.041, 0.005), buckle, B.head, { rigid: true });
    for (let i = 0; i < 3; i++) m.cut(torus(mix(fa, fb, 0.25 + i * 0.25), sub(fb, fa), 0.042, 0.0026), { detail: true });
    m.cut(cone(add(fb, [0.03, 0.03, 0.01]), add(fb, [-0.01, -0.01, -0.02]), 0.012, 0.004), { k: 0.003, mat: pit });
    // Goggle lenses: the right one whole and lit dull bile, the left one put out by the split.
    for (const s of BOTH) {
      const a = P(s * 0.037, 0.094, 0.082), b = P(s * 0.042, 0.097, 0.124);
      m.add(cyl(a, b, 0.029, 0.005), buckle, B.head, { rigid: true });
      m.cut(cyl(mix(a, b, 0.72), add(b, [0, 0, 0.012]), 0.021, 0.002), { mat: pit });
      if (s < 0) m.add(ellipsoid(mix(a, b, 0.74), [0.02, 0.02, 0.006]), accent, B.head, { rigid: true });
      else m.add(sphere(mix(a, b, 0.6), 0.008), accent, B.head, { rigid: true });
    }
  }

  // ---- The jaw sac: a throat pouch under the mask, where the glob comes from ------------------------------------------
  const J = SPITTER_SOCKETS.jawSac;
  const jaw = P(J.pos[0] / S, J.pos[1] / S, J.pos[2] / S);
  {
    const pouch = blend(0.03, ellipsoid(add(jaw, [0, -0.004, 0.004]), [0.06, 0.066, 0.058]), ellipsoid(add(jaw, [0, 0.05, -0.02]), [0.042, 0.04, 0.042]), sphere(add(jaw, [0.03, -0.03, 0.02]), 0.03));
    m.add(displace(pouch, (x, y, z) => fbm(x * 30, y * 30, z * 30, 2) * 0.006, 0.005), sacMat(jaw, 0.07, [0, -0.5, 1], sacCore, sacRim, 0.5), B.head, { k: 0.012 });
  }
  m.add(tube(spline([P(-0.05, 0.012, 0.11), P(-0.105, -0.03, 0.04), [-0.14, 1.555, -0.05], [-0.12, 1.52, -0.17]], 28), 0.014, { ribs: 110, ribDepth: 0.002 }), rubberMat, B.chest, { rigid: true });

  // ---- Dorsal sacs. Each grows out of a tear in the back: a raw ring, a curled lip of skin, then the membrane ---------
  const sacs: { key: 'sac' | 'sacMid' | 'sacLow'; away: V3; squash: V3 }[] = [
    { key: 'sac', away: [0, 0.5, -1], squash: [1.05, 1.08, 0.91] },
    { key: 'sacMid', away: [0, 0.12, -1], squash: [1, 1, 0.94] },
    { key: 'sacLow', away: [0, -0.15, -1], squash: [1.04, 0.98, 0.96] },
  ];
  const lip = tornLip(flesh);
  const sockets = standardSockets(sk);
  for (const d of sacs) {
    const spec = SPITTER_SOCKETS[d.key];
    const c = sk.p(spec.bone, spec.pos[0] / S, spec.pos[1] / S, spec.pos[2] / S);
    const R = (spec.radius / S) * (d.key === 'sac' ? 0.97 : 0.86);
    m.paint(sphere(c, R + 0.035), wetRaw, 0.012);
    const collar = inter(shell(sphere(c, R + 0.012), 0.03), offset(body, 0.022), 0.012);
    m.add(displace(collar, (x, y, z) => fbm(x * 14, y * 14, z * 14, 2) * 0.008, 0.008), lip, spec.bone, { k: 0.016 });
    const cc = add(c, d.key === 'sac' ? [0, 0.016, -0.028] as V3 : [0, 0, 0]);
    let bag: Shape = blend(0.035,
      ellipsoid(cc, [R * d.squash[0], R * d.squash[1], R * d.squash[2]]),
      sphere(add(cc, [R * 0.62, R * 0.2, -R * 0.42]), R * 0.4),
      sphere(add(cc, [-R * 0.55, -R * 0.4, -R * 0.48]), R * 0.36),
      sphere(add(cc, [-R * 0.2, R * 0.72, -R * 0.4]), R * 0.34));
    bag = displace(bag, (x, y, z) => fbm(x * 11, y * 11, z * 11, 3) * 0.016, 0.012);
    // The big one must leave the skull room: a saddle where the back of the hood rests.
    if (d.key === 'sac') bag = cut(bag, sphere(P(0, 0.1, 0.0), 0.136), 0.03);
    m.add(bag, sacMat(c, R, d.away, sacCore, sacRim, 0.63), spec.bone, { rigid: true });
    sockets[d.key] = socketAt(spec.bone, [spec.pos[0] / S, spec.pos[1] / S, spec.pos[2] / S]);
  }
  // Tallow crusted round the tears.
  for (const [x, y, z] of [[0.17, 1.34, -0.13], [-0.19, 1.45, -0.12], [0.13, 1.1, -0.12], [-0.1, 0.98, -0.14], [0.2, 1.56, -0.1]] as const) {
    const h = land(body, [x, y, z - 0.35], [0, 0, 1]);
    m.add(displace(ellipsoid(h, [0.034, 0.03, 0.022]), (px, py, pz) => fbm(px * 40, py * 40, pz * 40, 2) * 0.01, 0.008), tallow, y > 1.25 ? B.chest : y > 1.05 ? B.spine : B.hips, { k: 0.012 });
  }

  // A ruptured twin-pressure vessel. The big sac has blown out through the cage
  // on the left. Two return hoses run under the arms of the cage into the bib.
  for (const s of BOTH) {
    const c: V3 = [s * 0.196, s > 0 ? 1.63 : 1.545, -0.194];
    const r = s > 0 ? 0.152 : 0.104;
    m.add(ellipsoid(c, [r, r * 1.19, r * 0.9]), sacMat(c, r, [s, 0.4, 0], sacCore, sacRim, 0.62),
      B.chest, { rigid: true, k: 0.026 });
    const port = add(c, [s * r * 0.74, 0.043, 0.048]);
    m.add(torus(port, [s, 0.3, 0.65], 0.049, 0.021), lip, B.chest, { rigid: true });
    m.add(cyl(port, add(port, [s * 0.045, 0.012, 0.025]), 0.047, 0.007), buckle, B.chest, { rigid: true });
    const intake: V3 = [s * 0.104, 1.338, 0.129];
    m.add(tube(spline([port, [s * 0.375, 1.635, -0.078], [s * 0.303, 1.64, 0.124],
      [s * 0.18, 1.533, 0.173], intake], 21), 0.026, { ribs: 62, ribDepth: 0.005 }), rubberMat, B.chest, { rigid: true });
    m.add(cyl(add(intake, [0, -0.034, -0.031]), add(intake, [0, 0.052, 0.015]), 0.047, 0.007), wornSteel, B.chest, { rigid: true });
    m.add(tube(spline([[s * 0.13, 1.386, -0.112], [s * 0.183, 1.56, -0.36],
      [s * 0.121, 1.756, -0.348], [s * 0.092, 1.791, -0.201], [s * 0.133, 1.68, -0.041]], 24),
      0.021), buckle, B.chest, { rigid: true });
  }
  // A torn, everted nozzle aligned with the head's 35 cm projectile origin.
  m.add(cone(P(0, 0, 0.185), P(0, -0.009, 0.303), 0.036, 0.062), wetRaw, B.head, { rigid: true });
  m.add(torus(P(0, -0.009, 0.302), [0, 0, 1], 0.057, 0.017), lip, B.head, { rigid: true });
  m.cut(ellipsoid(P(0, -0.009, 0.353), [0.047, 0.047, 0.09]), { mat: pit });
  m.add(torus(P(0, -0.009, 0.299), [0, 0, 1], 0.039, 0.007), accent, B.head, { rigid: true });
  for (const z of [0.203, 0.237]) m.add(torus(P(0, -0.006, z), [0, 0, 1], 0.044, 0.011), wornSteel, B.head, { rigid: true });

  sockets.jawSac = socketAt(B.head, [J.pos[0] / S, J.pos[1] / S, J.pos[2] / S]);
  return sockets;
}

// =====================================================================================================================
// 3.2 Graft-Hound
// =====================================================================================================================

/** Where the two skins meet, on the loin just behind the `spine` joint. */
const HOUND_SEAM_Z = -0.135;

export function hound(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const H = HoundBone;
  const front: V3 = hexc(0x626e74), rear: V3 = hexc(0xb6a68f);
  // One hide in two colours, changing along a ragged line at the seam: no blend, because they were never one animal.
  const base = vatSkin(front, { veins: 1, sores: 0.75 });
  const hide: Mat = {
    ...base,
    paint: (x, y, z, s) => {
      const back = z < HOUND_SEAM_Z + noise(x * 16, y * 16, 3) * 0.012;
      if (back) { s.r = rear[0]; s.g = rear[1]; s.b = rear[2]; }
      base.paint!(x, y, z, s);
      if (back) {
        // The rear animal was something leaner and drier: a faint brindle.
        const br = sstep(0.1, 0.4, noise(x * 9, y * 30 + z * 22, z * 5));
        s.r *= 1 - br * 0.16; s.g *= 1 - br * 0.18; s.b *= 1 - br * 0.2;
      }
      // Sore red right at the join.
      const sore = sstep(0.05, 0.0, Math.abs(z - HOUND_SEAM_Z)) * sstep(-0.2, 0.3, noise(x * 30, y * 30, z * 30));
      mixTo(s, [0.6, 0.12, 0.14], sore * 0.6);
    },
  };
  const claw: Mat = { ...bone, albedo: [0.2, 0.17, 0.15], rough: 0.36 };
  const tooth: Mat = { ...bone, albedo: [0.8, 0.76, 0.62], rough: 0.36 };
  const ribMat: Mat = { ...bone, albedo: RIB, rough: 0.4 };
  const braceMat = worksSteel();
  const eye = glow([def.accent[0], def.accent[1], def.accent[2]], 1);
  const raw = muscle([0, 0.3, 1]);
  const p = (b: number, dx = 0, dy = 0, dz = 0): V3 => sk.p(b, dx, dy, dz);

  // ---- Trunk: a barrel chest under a grafted hump, a tucked loin, a narrow croup --------------------------------------
  m.add(ellipsoid([0, 0.63, 0.3], [0.218, 0.25, 0.28]), hide, H.chest, { k: 0.06 });
  m.add(ellipsoid([0, 0.79, 0.24], [0.185, 0.132, 0.205]), hide, H.chest, { k: 0.07 });
  m.add(ellipsoid([0, 0.54, 0.42], [0.16, 0.15, 0.15]), hide, H.chest, { k: 0.05 });
  m.add(cone([0, 0.665, -0.2], [0, 0.66, 0.1], 0.15, 0.2), hide, H.spine, { k: 0.06 });
  m.add(ellipsoid([0, 0.585, -0.04], [0.125, 0.095, 0.2]), hide, H.spine, { k: 0.05 });
  m.add(ellipsoid([0, 0.66, -0.42], [0.148, 0.148, 0.2]), hide, H.pelvis, { k: 0.06 });
  m.add(ellipsoid([0, 0.63, -0.6], [0.125, 0.12, 0.11]), hide, H.pelvis, { k: 0.05 });
  // The rear animal's spine and hip bones stand under its thin skin.
  for (let i = 0; i < 6; i++) m.add(ellipsoid([0, 0.808 - i * 0.004 + (i > 3 ? -0.012 * (i - 3) : 0), -0.2 - i * 0.07], [0.02, 0.026, 0.026]), hide, i < 1 ? H.spine : H.pelvis, { k: 0.016 });
  for (const s of BOTH) m.add(ellipsoid([s * 0.085, 0.775, -0.5], [0.03, 0.022, 0.05]), hide, H.pelvis, { k: 0.02 });

  // ---- Neck and the long low skull --------------------------------------------------------------------------------------
  m.add(cone([0, 0.73, 0.46], p(H.head, 0, 0.02, 0.0), 0.14, 0.108), hide, H.neck, { k: 0.06 });
  m.add(ellipsoid([0, 0.795, 0.56], [0.09, 0.075, 0.16]), hide, H.neck, { k: 0.04 });
  for (const s of BOTH) m.add(capsule([s * 0.07, 0.66, 0.5], p(H.head, s * 0.07, -0.03, 0.0), 0.05), hide, H.neck, { k: 0.04 });
  // Loose skin in rolls down the neck, and the right ribs standing under the hide of the chest.
  for (let i = 0; i < 4; i++) {
    const t = 0.12 + i * 0.24;
    const c = mix([0, 0.735, 0.47] as V3, p(H.head, 0, 0.02, 0.0), t);
    m.add(torus(c, [0, -0.36, 1], 0.118 - t * 0.022, 0.03), hide, H.neck, { k: 0.03 });
  }
  for (let i = 0; i < 5; i++) {
    const z = 0.16 + i * 0.06;
    m.add(at(frameE([-0.205 + Math.abs(i - 2) * 0.012, 0.6, z], 0.18, 0, 0.1), ellipsoid([0, 0, 0], [0.03, 0.15, 0.018])), hide, H.chest, { k: 0.03 });
  }
  // Cranium with a crest down the middle, jaw muscle either side, then a deep square muzzle.
  m.add(ellipsoid(p(H.head, 0, 0.028, 0.07), [0.1, 0.088, 0.122]), hide, H.head, { k: 0.03 });
  m.add(ellipsoid(p(H.head, 0, 0.1, 0.03), [0.02, 0.028, 0.095]), hide, H.head, { k: 0.02 });
  m.add(cone(p(H.head, 0, 0.02, 0.14), p(H.head, 0, -0.004, 0.34), 0.054, 0.04), hide, H.head, { k: 0.025 });
  m.add(rbox(p(H.head, 0, -0.016, 0.26), [0.05, 0.036, 0.118], 0.02), hide, H.head, { k: 0.02 });
  m.add(ellipsoid(p(H.head, 0, 0.002, 0.368), [0.036, 0.028, 0.022]), { ...pit, albedo: [0.06, 0.05, 0.05], rough: 0.4 }, H.head, { k: 0.01 });
  for (const s of BOTH) {
    m.add(ellipsoid(p(H.head, s * 0.086, -0.012, 0.07), [0.04, 0.062, 0.072]), hide, H.head, { k: 0.02 });
    // A heavy brow and a cheekbone make the socket; the eye burns at the back of it.
    m.add(at(frameE(p(H.head, s * 0.052, 0.07, 0.155), 0.3, s * 0.4, -s * 0.34), ellipsoid([0, 0, 0], [0.046, 0.022, 0.05])), hide, H.head, { k: 0.016 });
    m.add(ellipsoid(p(H.head, s * 0.074, -0.004, 0.16), [0.026, 0.024, 0.056]), hide, H.head, { k: 0.016 });
    m.cut(ellipsoid(p(H.head, s * 0.064, 0.032, 0.172), [0.026, 0.02, 0.03]), { k: 0.006, mat: pit });
    m.add(sphere(p(H.head, s * 0.061, 0.033, 0.171), 0.0195), eye, H.head, { rigid: true });
    // Cropped ears: two ragged stubs.
    m.add(at(frameE(p(H.head, s * 0.088, 0.062, -0.02), 0.5, 0, -s * 0.7), ellipsoid([0, 0, 0], [0.012, 0.03, 0.036])), wetRaw, H.head, { k: 0.01 });
    // The lip is gone: gum and a row of teeth along the upper jaw, a long canine at the front.
    m.add(capsule(p(H.head, s * 0.05, -0.05, 0.15), p(H.head, s * 0.04, -0.05, 0.34), 0.014), wetRaw, H.head, { k: 0.006 });
    for (let i = 0; i < 6; i++) {
      const z = 0.16 + i * 0.033;
      const big = i === 5;
      m.add(cone(p(H.head, s * (0.051 - i * 0.0022), -0.052, z), p(H.head, s * (0.052 - i * 0.0022), big ? -0.135 : -0.088 - (i % 2) * 0.008, z + 0.004), big ? 0.0145 : 0.0105, 0.003), tooth, H.head, { rigid: true });
    }
  }
  for (let i = -1; i <= 1; i++) m.add(cone(p(H.head, i * 0.02, -0.05, 0.352), p(H.head, i * 0.021, -0.082, 0.358), 0.0095, 0.003), tooth, H.head, { rigid: true });
  // Staples over a skull seam, and a feed port bolted into the nape.
  for (let i = 0; i < 6; i++) {
    const top = land(m.snapshot(), p(H.head, 0.034, 0.25, -0.02 + i * 0.03), [0, -1, 0]);
    m.add(capsule(add(top, [-0.018, 0.003, 0]), add(top, [0.02, 0.003, 0.005]), 0.007), wornSteel, H.head, { rigid: true });
  }
  m.add(cyl([0.055, 0.84, 0.6], [0.082, 0.895, 0.6], 0.034, 0.006), braceMat, H.neck, { rigid: true });
  m.add(hexBolt([0.086, 0.903, 0.6], [0.45, 0.9, 0], 0.022, 0.009), wornSteel, H.neck, { rigid: true });

  // ---- Jaw: a heavy mandible that never quite shuts ---------------------------------------------------------------------
  // Author open so the mesher leaves air between opposing teeth and the jaw
  // can hinge without stretching triangles between the two rows.
  const jawFrame = frameE(sk.pos[H.jaw]!, 0.435, 0, 0);
  const jaw = (v: V3) => toWorld(jawFrame, v);
  {
    const tip = jaw([0, -0.034, 0.285]);
    for (const s of BOTH) {
      m.add(cone(jaw([s * 0.062, 0.02, -0.02]), jaw([s * 0.05, -0.012, 0.1]), 0.03, 0.025), hide, H.jaw, { rigid: true });
      m.add(cone(jaw([s * 0.05, -0.012, 0.1]), add(tip, [s * 0.022, 0, 0]), 0.025, 0.02), hide, H.jaw, { rigid: true });
    }
    m.add(at(jawFrame, ellipsoid([0, -0.03, 0.13], [0.048, 0.02, 0.14])), hide, H.jaw, { rigid: true });
    m.add(ellipsoid(add(tip, [0, 0.0, 0.004]), [0.036, 0.024, 0.026]), hide, H.jaw, { rigid: true });
    m.add(at(jawFrame, ellipsoid([0, -0.012, 0.15], [0.03, 0.011, 0.12])), wetRaw, H.jaw, { rigid: true });
    for (const s of BOTH) {
      for (let i = 0; i < 5; i++) {
        const z = 0.1 + i * 0.04;
        const big = i === 4;
        m.add(cone(jaw([s * (0.047 - i * 0.005), -0.01 - i * 0.005, z]), jaw([s * (0.048 - i * 0.005), big ? 0.062 : 0.026, z + 0.002]), big ? 0.014 : 0.0105, 0.003), tooth, H.jaw, { rigid: true });
      }
      // Hinge bolt through the cheek.
      m.add(hexBolt(jaw([s * 0.094, 0.02, -0.016]), [s, 0, 0], 0.018, 0.009), wornSteel, H.head, { rigid: true });
    }
  }

  // ---- Forelimbs: arms that walk on their knuckles. The elbow points back ----------------------------------------------
  for (const s of BOTH) {
    const u = s > 0 ? H.upperFL : H.upperFR, l = u + 1, pw = u + 2;
    const U = sk.pos[u]!, L = sk.pos[l]!, Pw = sk.pos[pw]!;
    m.add(ellipsoid(add(U, [s * 0.016, 0.04, 0.0]), [0.09, 0.135, 0.12]), hide, u, { k: 0.05 });
    m.add(cone(U, L, 0.082, 0.056), hide, u, { k: 0.04 });
    m.add(muscleOn(U, L, 0.42, [s * 0.014, 0, -0.046], [0.06, 0.14, 0.062]), hide, u, { k: 0.028 });
    m.add(muscleOn(U, L, 0.36, [s * 0.016, 0, 0.042], [0.056, 0.115, 0.052]), hide, u, { k: 0.028 });
    m.add(sphere(add(L, [0, 0, -0.014]), 0.054), hide, l, { k: 0.028 });
    m.add(cone(add(L, [0, 0.01, -0.04]), add(L, [0, 0.07, -0.105]), 0.032, 0.012), hide, l, { k: 0.016 });
    m.add(cone(L, Pw, 0.052, 0.04), hide, l, { k: 0.028 });
    m.add(muscleOn(L, Pw, 0.24, [s * 0.01, 0, -0.016], [0.062, 0.1, 0.058]), hide, l, { k: 0.022 });
    m.add(muscleOn(L, Pw, 0.3, [-s * 0.012, 0, 0.022], [0.04, 0.09, 0.036]), hide, l, { k: 0.02 });
    // The fist: wrist rolled over, four knuckles on the floor, a thumb claw standing up behind them.
    m.add(ellipsoid(add(Pw, [0, -0.012, 0.04]), [0.064, 0.052, 0.076]), hide, pw, { k: 0.022 });
    for (let i = 0; i < 4; i++) {
      const x = s * (-0.045 + i * 0.03);
      m.add(sphere(add(Pw, [x, -0.04, 0.096 - Math.abs(i - 1.5) * 0.009]), 0.024), hide, pw, { k: 0.01 });
      m.add(cone(add(Pw, [x, -0.05, 0.06]), add(Pw, [x, -0.056, 0.0]), 0.016, 0.012), hide, pw, { k: 0.008 });
    }
    m.add(cone(add(Pw, [-s * 0.055, -0.01, 0.04]), add(Pw, [-s * 0.085, 0.04, 0.09]), 0.018, 0.004), claw, pw, { k: 0.006 });
  }

  // ---- Hind limbs: haunch, stifle forward, hock back, a dog's foot -----------------------------------------------------
  for (const s of BOTH) {
    const t = s > 0 ? H.thighBL : H.thighBR, sh = t + 1, hk = t + 2, pw = t + 3;
    const T = sk.pos[t]!, K = sk.pos[sh]!, Hk = sk.pos[hk]!, Pb = sk.pos[pw]!;
    m.add(cone(T, K, 0.086, 0.054), hide, t, { k: 0.04 });
    m.add(muscleOn(T, K, 0.36, [s * 0.012, 0, -0.035], [0.066, 0.15, 0.085]), hide, t, { k: 0.04 });
    m.add(muscleOn(T, K, 0.5, [s * 0.006, 0, 0.03], [0.05, 0.12, 0.05]), hide, t, { k: 0.03 });
    m.add(sphere(add(K, [0, 0, 0.008]), 0.05), hide, sh, { k: 0.025 });
    m.add(cone(K, Hk, 0.05, 0.03), hide, sh, { k: 0.025 });
    m.add(muscleOn(K, Hk, 0.3, [0, 0, -0.02], [0.04, 0.085, 0.045]), hide, sh, { k: 0.02 });
    m.add(sphere(Hk, 0.034), hide, hk, { k: 0.016 });
    m.add(cone(add(Hk, [0, 0.0, -0.01]), add(Hk, [0, 0.045, -0.06]), 0.022, 0.01), hide, hk, { k: 0.012 });
    m.add(cone(Hk, Pb, 0.031, 0.027), hide, hk, { k: 0.016 });
    m.add(ellipsoid(add(Pb, [0, 0.0, 0.036]), [0.042, 0.03, 0.062]), hide, pw, { k: 0.02 });
    for (let i = -1; i <= 1; i++) {
      m.add(ellipsoid(add(Pb, [i * 0.026, -0.004, 0.082 - Math.abs(i) * 0.012]), [0.016, 0.02, 0.028]), hide, pw, { k: 0.01 });
      m.add(cone(add(Pb, [i * 0.027, -0.004, 0.1 - Math.abs(i) * 0.012]), add(Pb, [i * 0.03, -0.022, 0.136 - Math.abs(i) * 0.014]), 0.0105, 0.003), claw, pw, { k: 0.005 });
    }
  }

  // ---- Docked tail and the feed hose still plugged into it -------------------------------------------------------------
  {
    const T = sk.pos[H.tail]!;
    const end = add(T, [0, 0.04, -0.14]);
    m.add(cone(add(T, [0, -0.02, 0.05]), end, 0.058, 0.04), hide, H.tail, { k: 0.04 });
    m.add(cyl(add(end, [0, -0.004, 0.012]), add(end, [0, 0.008, -0.03]), 0.046, 0.006), braceMat, H.tail, { rigid: true });
    const path = spline([add(end, [0, 0.008, -0.03]), add(end, [0.008, -0.03, -0.12]), add(end, [0.026, -0.2, -0.2]), add(end, [0.03, -0.4, -0.2]), add(end, [0.0, -0.52, -0.25])], 26);
    m.add(tube(path, 0.024, { ribs: 70, ribDepth: 0.004 }), worksRubber(), H.tail, { rigid: true });
    const last = path[path.length - 1]!, prev = path[path.length - 3]!;
    const dir = norm(sub(last, prev));
    m.add(cyl(add(last, scale(dir, -0.02)), add(last, scale(dir, 0.035)), 0.031, 0.005), wornSteel, H.tail, { rigid: true });
    m.cut(cyl(add(last, scale(dir, 0.012)), add(last, scale(dir, 0.06)), 0.019, 0.002), { mat: pit });
  }

  const skinned = m.snapshot();

  // ---- The seam: a raised weal right round the loin, laced with heavy black stitches -----------------------------------
  {
    const N = 15;
    const ring: V3[] = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + 0.2;
      const dir: V3 = [Math.sin(a), Math.cos(a), 0];
      ring.push(land(skinned, [dir[0] * 0.4, 0.655 + dir[1] * 0.4, HOUND_SEAM_Z], scale(dir, -1)));
    }
    ring.push(ring[0]!);
    m.add(tube(spline(ring, N * 4), 0.017), tornLip(vatSkin(hexc(0x9a8f8a))), H.spine, { k: 0.012 });
    for (let i = 0; i < N; i++) {
      const q = ring[i]!;
      const out = norm([q[0], q[1] - 0.655, 0]);
      const lift = add(q, scale(out, 0.016));
      const skew = i % 2 ? 0.014 : -0.014;
      m.add(capsule(add(lift, [-out[1] * skew, out[0] * skew, -0.038]), add(lift, [out[1] * skew, -out[0] * skew, 0.038]), 0.0085), blackThread, H.spine, { rigid: true });
    }
    // A second line of stitches where the hump was sewn on.
    for (let i = 0; i < 7; i++) {
      const a = -0.9 + i * 0.3;
      const q = land(skinned, [Math.sin(a) * 0.5, 1.1, 0.02 + Math.abs(Math.sin(a)) * 0.06], [-Math.sin(a) * 0.5, -0.5, 0.2]);
      m.add(capsule(add(q, [0, 0.01, -0.03]), add(q, [0, 0.012, 0.03]), 0.0075), blackThread, H.chest, { rigid: true });
    }
  }

  // ---- The spine brace: a plate bolted to each animal, a hinged bar across the join, two clamps down the flanks -------
  {
    const chestPlate = frameE([0, 0.928, 0.17], 0.16, 0, 0);
    m.add(at(chestPlate, rbox([0, 0, 0], [0.058, 0.016, 0.12], 0.007)), braceMat, H.chest, { rigid: true });
    for (const [x, z] of [[0.032, 0.085], [-0.032, 0.085], [0.032, -0.08], [-0.032, -0.08]] as const) {
      m.add(at(chestPlate, hexBolt([x * 1.2, 0.02, z], [0, 1, 0], 0.016, 0.008)), wornSteel, H.chest, { rigid: true });
    }
    m.add(cyl([0, 0.9, 0.2], [0, 0.94, 0.2], 0.018, 0.003), braceMat, H.chest, { rigid: true });
    const a: V3 = [0, 0.908, 0.045], b: V3 = [0, 0.852, -0.345];
    const bar = frameY(mix(a, b, 0.5), sub(a, b), [1, 0, 0]);
    const L = Math.hypot(a[1] - b[1], a[2] - b[2]);
    m.add(at(bar, rbox([0, 0, 0], [0.025, L / 2, 0.024], 0.006)), braceMat, H.spine, { rigid: true });
    m.add(at(bar, rbox([0, 0, 0], [0.009, L / 2 - 0.03, 0.034], 0.004)), wornSteel, H.spine, { rigid: true });
    for (const t of [0.2, 0.5, 0.8]) {
      const q = mix(a, b, t);
      const foot = land(skinned, q, [0, -1, 0]);
      m.add(cyl(add(foot, [0, -0.02, 0]), q, 0.016, 0.003), wornSteel, H.spine, { rigid: true });
      m.add(cyl(add(foot, [0, -0.004, 0]), add(foot, [0, 0.012, 0]), 0.032, 0.005), braceMat, H.spine, { rigid: true });
    }
    for (const [q, bn] of [[a, H.chest], [b, H.pelvis]] as const) {
      m.add(cyl(add(q, [-0.058, 0, 0]), add(q, [0.058, 0, 0]), 0.03, 0.006), braceMat, bn, { rigid: true });
      for (const s of BOTH) m.add(hexBolt(add(q, [s * 0.064, 0, 0]), [s, 0, 0], 0.019, 0.008), wornSteel, bn, { rigid: true });
    }
    const hipPlate = frameE([0, 0.826, -0.45], 0.06, 0, 0);
    m.add(at(hipPlate, rbox([0, 0, 0], [0.058, 0.016, 0.105], 0.007)), braceMat, H.pelvis, { rigid: true });
    for (const [x, z] of [[0.032, 0.07], [-0.032, 0.07], [0.032, -0.07], [-0.032, -0.07]] as const) {
      m.add(at(hipPlate, hexBolt([x * 1.2, 0.02, z], [0, 1, 0], 0.016, 0.008)), wornSteel, H.pelvis, { rigid: true });
    }
    // Clamps reach down either flank beside the seam and are bolted through.
    for (const s of BOTH) {
      const z = HOUND_SEAM_Z + 0.07;
      const top: V3 = [s * 0.02, mix(a, b, 0.42)[1], z];
      const mid = land(skinned, [s * 0.4, 0.8, z], [-s, -0.2, 0]);
      const low = land(skinned, [s * 0.4, 0.69, z], [-s, 0, 0]);
      m.add(tube(spline([top, add(mid, [s * 0.018, 0.014, 0]), add(low, [s * 0.012, 0, 0])], 12), 0.0145), braceMat, H.spine, { rigid: true });
      m.add(hexBolt(add(low, [s * 0.02, 0.01, 0]), [s, 0, 0], 0.02, 0.009), wornSteel, H.spine, { rigid: true });
    }
  }

  // ---- The open left flank: skin gone over six ribs, deep red behind them ----------------------------------------------
  {
    const c: V3 = [0.232, 0.61, 0.19];
    const ragged = (x: number, y: number, z: number) => fbm(x * 0 + y * 9, y * 9, z * 9, 3) * 0.05;
    m.cut(displace(ellipsoid(c, [0.062, 0.14, 0.17]), ragged, 0.03), { k: 0.014, mat: raw });
    m.paint(displace(ellipsoid(c, [0.1, 0.165, 0.195]), ragged, 0.03), wetRaw, 0.02);
    for (let i = 0; i < 6; i++) {
      const z = 0.055 + i * 0.054;
      const pts: V3[] = [];
      for (const y of [0.765, 0.7, 0.62, 0.54, 0.47]) {
        const q = land(skinned, [0.5, y, z + (0.62 - y) * 0.22], [-1, 0, 0]);
        pts.push(add(q, [-0.012, 0, 0]));
      }
      m.add(tube(spline(pts, 14), t => 0.0125 * (1 - t * 0.25)), ribMat, H.chest, { rigid: true });
    }
    // The skin curls back round the hole.
    const edge: V3[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const py = c[1] + Math.cos(a) * 0.15, pz = c[2] + Math.sin(a) * 0.18;
      const g = 1 + ragged(0, py, pz) / 0.16;
      edge.push(land(skinned, [0.5, c[1] + Math.cos(a) * 0.15 * g, c[2] + Math.sin(a) * 0.18 * g], [-1, 0, 0]));
    }
    edge[edge.length - 1] = edge[0]!;
    m.add(displace(tube(spline(edge, 44), 0.013), (x, y, z) => fbm(x * 40, y * 40, z * 40, 2) * 0.012, 0.008), tornLip(base), H.chest, { k: 0.008 });
  }

  // A pair of split iron traps. The upper catches grow out of the zygoma and
  // the lower cutters belong to the jaw all the way to their swept tips.
  for (const s of BOTH) {
    const cheek = p(H.head, s * 0.11, -0.014, 0.071);
    m.add(cyl(cheek, add(cheek, [s * 0.036, 0, 0]), 0.058, 0.009), braceMat, H.head, { rigid: true });
    m.add(hexBolt(add(cheek, [s * 0.04, 0, 0]), [s, 0, 0], 0.03, 0.014), wornSteel, H.head, { rigid: true });
    m.add(tube(spline([cheek, p(H.head, s * 0.097, -0.035, 0.224), p(H.head, s * 0.065, -0.035, 0.338)], 9),
      0.022), braceMat, H.head, { rigid: true });
    for (let i = 0; i < 3; i++) {
      const z = 0.205 + 0.066 * i;
      m.add(tube(spline([p(H.head, s * (0.101 - 0.016 * i), -0.04, z), p(H.head, s * 0.086, -0.106, z + 0.023),
        p(H.head, s * 0.068, -0.147 - 0.024 * i, z - 0.015)], 9), t => 0.024 - 0.021 * t), tooth, H.head, { rigid: true });
    }
    m.add(tube(spline([jaw([s * 0.067, 0.01, 0]), jaw([s * 0.081, -0.052, 0.164]),
      jaw([s * 0.066, -0.054, 0.29]), jaw([s * 0.049, 0.062, 0.365])], 15),
      t => 0.031 - 0.028 * t ** 3), wornSteel, H.jaw, { rigid: true });
    m.add(capsule(jaw([s * 0.05, -0.011, 0.12]), jaw([s * 0.09, -0.046, 0.165]), 0.023), wetRaw, H.jaw, { rigid: true });
    // The two banks of exhaust are socketed in the hump, angled like raised hackles.
    for (let i = 0; i < 4; i++) {
      const a: V3 = [s * 0.104, 0.782, 0.43 - i * 0.091];
      const b = add(a, [s * (0.107 + i * 0.016), 0.317 - i * 0.048, -0.166]);
      const axis = norm(sub(b, a));
      m.add(cone(a, mix(a, b, 0.47), 0.081, 0.053), wetRaw, H.chest, { k: 0.019 });
      m.add(cyl(mix(a, b, 0.35), b, 0.041, 0.005), braceMat, H.chest, { rigid: true });
      m.add(torus(add(b, scale(axis, -0.026)), axis, 0.04, 0.008), wornSteel, H.chest, { rigid: true });
      m.cut(cyl(add(b, scale(axis, -0.049)), add(b, scale(axis, 0.011)), 0.027, 0.002), { mat: pit });
    }
    const paw = s > 0 ? H.pawFL : H.pawFR;
    for (let i = -1; i <= 1; i++) m.add(cone(p(paw, i * 0.036, -0.028, 0.084),
      p(paw, i * 0.05, -0.056, 0.186 - Math.abs(i) * 0.02), 0.024, 0.004), claw, paw, { rigid: true });
  }

  const sockets: Record<string, Socket> = {
    bite: socketAt(H.jaw, sub(jaw([0, -0.02, 0.20]), sk.pos[H.jaw]!)),
    eyeL: socketAt(H.head, [0.061, 0.033, 0.171]),
    eyeR: socketAt(H.head, [-0.061, 0.033, 0.171]),
    brace: socketAt(H.chest, [0, 0.26, 0]),
    head: socketAt(H.head, [0, 0, 0]),
  };
  return sockets;
}

// =====================================================================================================================
// 3.3 Hook Butcher
// =====================================================================================================================

/** Final-size numbers the butcher is built to (sump-models.md 3.3), and what the hook prop shares with the body. */
export const BUTCHER = {
  /** `cleaverArm` on `foreArmR`: the middle of the graft collar. */
  collar: [0, -0.04, 0] as V3,
  collarRadius: 0.14,
  /** `bladeTip` on `handR`. The blade's axis runs from the elbow to here. */
  bladeTip: [0, -0.62, 0] as V3,
  /** `chainAnchor` on `foreArmL`. */
  chainAnchor: [0, -0.12, 0] as V3,
  bladeLength: 0.85,
  bladeDepth: 0.36,
  glow: hexc(0xff7a1a),
} as const;

export function butcher(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const S = def.proportions.scale;
  const P = headP(sk);
  const flesh = vatSkin(VAT, { veins: 1 });
  const rubberMat = worksRubber();
  const apronMat = worksRubber({ wearY: 0.5, blood: 1 });
  const plateMat = worksSteel();
  const hot = glow(BUTCHER.glow, 1);

  // ---- Body: a slab of a torso, a gut, traps that swallow the neck, arms as thick as their hit capsules --------------
  const rawMat = muscle([0, 1, 0]);
  buildBody(m, sk, { mass: 1.45, skin: rawMat, hands: 'fist', handsL: 'grip', feet: 'none' });
  humanHead(m, sk, rawMat, { gaunt: 0 });
  m.add(ellipsoid([0, 1.13, 0.07], [0.27, 0.2, 0.2]), rawMat, B.spine, { k: 0.07 });
  m.add(ellipsoid([0, 1.0, 0.06], [0.265, 0.14, 0.19]), rawMat, B.hips, { k: 0.06 });
  m.add(ellipsoid([0, 1.44, -0.07], [0.3, 0.17, 0.14]), rawMat, B.chest, { k: 0.07 });
  for (const s of BOTH) {
    m.add(at(frameE([s * 0.135, 1.575, -0.02], 0, 0, -s * 0.5), ellipsoid([0, 0, 0], [0.15, 0.075, 0.105])), rawMat, B.chest, { k: 0.05 });
    m.add(at(frameE([s * 0.135, 1.4, 0.115], -0.15, 0, s * 0.12), ellipsoid([0, 0, 0], [0.135, 0.105, 0.075])), rawMat, B.chest, { k: 0.04 });
    const { upper, fore, hand } = sk.armBones(s);
    const U = sk.pos[upper]!, F = sk.pos[fore]!, Hn = sk.pos[hand]!;
    m.add(ellipsoid(add(U, [s * 0.02, 0.005, 0]), [0.115, 0.115, 0.12]), rawMat, upper, { k: 0.05 });
    m.add(muscleOn(U, F, 0.5, [0, 0, 0.022], [0.082, 0.14, 0.08]), rawMat, upper, { k: 0.035 });
    m.add(muscleOn(U, F, 0.52, [s * 0.008, 0, -0.03], [0.08, 0.15, 0.078]), rawMat, upper, { k: 0.035 });
    if (s > 0) {
      m.add(sphere(F, 0.066), rawMat, fore, { k: 0.03 });
      m.add(muscleOn(F, Hn, 0.32, [s * 0.006, 0, 0.004], [0.078, 0.13, 0.074]), rawMat, fore, { k: 0.03 });
      m.add(cone(F, Hn, 0.068, 0.05), rawMat, fore, { k: 0.03 });
    }
    const { thigh, shin, foot } = sk.legBones(s);
    m.add(muscleOn(sk.pos[shin]!, sk.pos[foot]!, 0.32, [0, 0, -0.02], [0.082, 0.16, 0.085]), rawMat, shin, { k: 0.03 });
    void thigh;
  }
  m.add(cone([0, 1.47, -0.01], [0, 1.65, 0.012], 0.125, 0.1), rawMat, B.neck, { k: 0.05 });
  m.add(ellipsoid([0, 1.6, -0.06], [0.1, 0.07, 0.07]), rawMat, B.neck, { k: 0.04 });

  // The right arm stops a hand's width past the elbow. The stump is what the collar is bolted round.
  const armR = sk.armBones(-1);
  const E = sk.pos[armR.fore]!;
  const W = sk.pos[armR.hand]!;
  const tipW = add(W, scale(BUTCHER.bladeTip, 1 / S));
  const U = norm(sub(tipW, E));
  const fR = norm(sub(W, E));
  m.cut(cyl(add(E, scale(fR, 0.05)), add(W, scale(fR, 0.36)), 0.2, 0.004), { mat: wetRaw });
  const body = m.snapshot();
  // Skin over the muscle. It has split over the biggest of it: the shoulders, the right arm above the graft, the back.
  flayedSkin(m, body, flesh, (x, y, z) => {
    const rip = ridged(x * 6.5, y * 3.6, z * 6.5, 2) - 0.56 + fbm(x * 3 + 7, y * 2.6, z * 3, 3) * 0.9;
    const graft = sstep(0.34, 0.1, Math.hypot(x - E[0], y - E[1] - 0.1, z - E[2])) * 0.2;
    const face = sstep(0.2, 0.12, Math.hypot(x, y - 1.72, z - 0.02)) * 0.5;
    return rip - 0.22 + graft - face + sstep(1.3, 1.55, y) * 0.06;
  });

  // ---- Waders and boots under the apron ---------------------------------------------------------------------------------
  {
    const f = body.f;
    const armL = sk.armBones(1);
    const exf = union(rbox([0, 1.52, 0], [0.9, 0.5, 0.7], 0.002), capsule(sk.pos[armL.fore]!, sk.on(armL.fore, armL.hand, 1.7), 0.15), sphere(add(E, [0, -0.1, 0]), 0.2)).f;
    m.add({
      f: (x, y, z) => {
        const d0 = f(x, y, z) - 0.013;
        if (d0 > 0.04 || d0 < -0.04) return d0;
        const fold = Math.max(0, ridged(x * 5, y * 11, z * 5, 2) - 0.6) * 0.026;
        return smax(d0 - fold, -exf(x, y, z), 0.006);
      },
      lo: body.lo, hi: body.hi,
    }, rubberMat, -1);
    for (const s of BOTH) boot(m, sk, s, rubberMat, { height: 0.32 });
  }

  // ---- The apron: a bib on a neck chain, a skirt to the floor, a wide belt ----------------------------------------------
  const bib = union(rbox([0, 1.34, 0.2], [0.17, 0.135, 0.22], 0.03), rbox([0, 1.12, 0.2], [0.265, 0.13, 0.22], 0.05));
  m.add(conform(body, 0.022, 0.018, bib), apronMat, -1);
  // The belt is kept narrow at the sides: in bind the chained forearm hangs a hand's width from it, and anything it
  // touches there is skinned to the arm.
  m.add(apronSkirt({ top: 1.02, bottom: 0.045, rx0: 0.298, rz0: 0.3, rx1: 0.39, rz1: 0.37, thick: 0.018, back: -0.04, pleats: 9, seed: 5 }), apronMat, B.hips, { rigid: true });
  m.add(waistHoop(1.01, 0.303, 0.308, 0.034, 0.02), worksRubber(), B.hips, { rigid: true });
  m.add(rbox([0, 1.01, 0.318], [0.05, 0.044, 0.014], 0.006), plateMat, B.hips, { rigid: true });
  for (const [x, y] of [[-0.034, 0.028], [0.034, 0.028], [-0.034, -0.028], [0.034, -0.028]] as const) m.add(sphere([x, 1.01 + y, 0.334], 0.009), wornSteel, B.hips, { rigid: true });
  // A knife scabbard and a sharpening steel hang off the belt on the left hip.
  m.add(at(frameE([0.262, 0.86, 0.19], 0.1, 0.5, 0.12), rbox([0, 0, 0], [0.024, 0.15, 0.04], 0.012)), worksRubber(), B.hips, { rigid: true });
  m.add(cyl([0.262, 1.0, 0.19], [0.268, 1.07, 0.194], 0.016, 0.004), wornSteel, B.hips, { rigid: true });
  for (const s of BOTH) {
    const corner = land(body, [s * 0.14, 1.455, 0.45], [0, 0, -1]);
    m.add(rbox(add(corner, [0, 0, 0.03]), [0.028, 0.022, 0.01], 0.004), plateMat, B.chest, { rigid: true });
    const pts = spline([add(corner, [0, 0.01, 0.03]), [s * 0.125, 1.56, 0.07], [s * 0.1, 1.635, -0.04], [s * 0.03, 1.6, -0.125]], 9);
    chainLinks(m, pts, () => [s * 0.3, 1, 0.3], 0.024, 0.0085, wornSteel, B.chest);
  }
  // Cross-straps over the bare back, riveted where they meet. They ride the chest alone and stop at a buckle above the
  // belt: shared with the arms or the hips they are dragged into fins by the first overhead swing.
  for (const s of BOTH) {
    const a = land(body, [s * 0.2, 1.52, -0.5], [0, 0, 1]);
    const b = land(body, [-s * 0.19, 1.14, -0.5], [0, 0, 1]);
    const mid = land(body, [0, 1.32, -0.5], [0, 0, 1]);
    const top: V3 = [s * 0.15, 1.612, -0.075];
    m.add(band(spline([top, add(a, [0, 0, -0.014]), add(mid, [0, 0, -0.02]), add(b, [0, 0, -0.014])], 20), 0.056, 0.02, [0, 1, 0.3]), rubberMat, B.chest, { rigid: true });
    m.add(rbox(add(b, [0, -0.006, -0.02]), [0.036, 0.028, 0.012], 0.005), plateMat, B.chest, { rigid: true });
    if (s > 0) m.add(cyl(add(mid, [0, 0, -0.014]), add(mid, [0, 0, -0.042]), 0.034, 0.006), plateMat, B.chest, { rigid: true });
  }

  // ---- Head: bald, sunk between the traps, behind a riveted muzzle plate -----------------------------------------------
  {
    const head = m.snapshot();
    const muzzle = inter(rbox(P(0, 0.018, 0.075), [0.086, 0.064, 0.075], 0.022), rbox(P(0, 0.02, 0.2), [0.2, 0.2, 0.19], 0.002), 0.004);
    m.add(conform(head, 0.014, 0.017, muzzle, 0.005), plateMat, B.head, { rigid: true });
    m.add(at(frameE(P(0, 0.03, 0.118), -0.12, 0, 0), rbox([0, 0, 0], [0.04, 0.052, 0.022], 0.012)), plateMat, B.head, { rigid: true });
    const plated = m.snapshot();
    for (let i = -2; i <= 2; i++) m.cut(rbox(P(i * 0.014, 0.022, 0.14), [0.0038, 0.03, 0.03], 0.0015), { mat: pit });
    for (const s of BOTH) {
      for (const [y, z] of [[0.07, 0.06], [0.02, 0.03], [-0.03, 0.05]] as const) {
        const q = land(plated, P(s * 0.25, y, z), [-s, 0, 0]);
        m.add(sphere(q, 0.0085), wornSteel, B.head, { rigid: true });
      }
      m.add(sphere(land(plated, P(s * 0.04, 0.066, 0.3), [0, 0, -1]), 0.0085), wornSteel, B.head, { rigid: true });
      // Small dead eyes over the plate's rim.
      m.add(sphere(P(s * 0.035, 0.092, 0.082), 0.0135), { albedo: [0.62, 0.6, 0.52], rough: 0.25, detail: DETAIL_SKIN }, B.head);
      m.add(capsule(P(s * 0.015, 0.118, 0.092), P(s * 0.062, 0.112, 0.082), 0.016), flesh, B.head, { k: 0.016 });
    }
    // The strap that holds it on, round the back of the skull.
    m.add(conform(head, 0.008, 0.012, rbox(P(0, 0.03, -0.03), [0.2, 0.017, 0.11], 0.004), 0.003), rubberMat, B.head, { rigid: true });
    // A tallow scab down the left of the scalp, and staples closing a split in it.
    m.add(displace(ellipsoid(P(0.066, 0.13, -0.03), [0.03, 0.045, 0.06]), (x, y, z) => fbm(x * 40, y * 40, z * 40, 2) * 0.008, 0.006), tallow, B.head, { k: 0.014 });
    for (let i = 0; i < 5; i++) {
      const q = land(head, P(-0.03, 0.4, -0.06 + i * 0.03), [0, -1, 0]);
      m.add(capsule(add(q, [-0.018, 0.003, 0]), add(q, [0.018, 0.003, 0.004]), 0.0062), wornSteel, B.head, { rigid: true });
    }
  }

  // A hinged slaughter shield. The viewing slit is punched through both layers,
  // with a strip of firelight recessed between them.
  const shield = at(frameE(P(0, 0.114, 0.078), -0.22, 0, 0),
    inter(rbox([0, 0, 0], [0.132, 0.157, 0.066], 0.026),
      ellipsoid([0, 0.042, -0.028], [0.164, 0.205, 0.106]), 0.009));
  m.add(shield, paintedMetal(0x474043, 0.43, 1), B.head, { rigid: true });
  m.cut(rbox(P(0, 0.096, 0.156), [0.107, 0.019, 0.074], 0.012), { mat: pit });
  m.add(capsule(P(-0.088, 0.096, 0.106), P(0.088, 0.096, 0.106), 0.008), hot, B.head, { rigid: true });
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.084, 0.09, 0.02), P(s * 0.149, 0.09, 0.02), 0.049, 0.009), plateMat, B.head, { rigid: true });
    m.add(hexBolt(P(s * 0.15, 0.09, 0.02), [s, 0, 0], 0.027, 0.013), wornSteel, B.head, { rigid: true });
    m.add(capsule(P(s * 0.113, 0.025, 0.116), P(s * 0.114, 0.231, 0.08), 0.014), plateMat, B.head, { rigid: true });
    // Scarred shoulder, cinched into a steel socket. The curved blades ride the upper arm.
    const b = sk.armBones(s).upper;
    const dome = ellipsoid(sk.p(b, s * 0.036, 0.027, -0.01), [0.157, 0.144, 0.164]);
    m.add(dome, wetRaw, b, { k: 0.04 });
    for (let i = 0; i < 3; i++) {
      const z = -0.094 + i * 0.092;
      const pad = (x: number, y: number) => sk.p(b, s * x, y, z);
      m.add(tube(spline([pad(0, 0.096), pad(0.095, 0.14), pad(0.172, 0.071), pad(0.168, -0.053)], 14),
        0.026), plateMat, b, { rigid: true });
      m.add(hexBolt(pad(0.18, -0.032), [s, 0, 0], 0.018, 0.013), wornSteel, b, { rigid: true });
    }
    // Meat hooks threaded through the shoulder rail, with a broken shank on his left.
    const hook = (x: number, y: number) => sk.p(b, s * x, y, -0.086);
    const pts = [hook(0.06, 0.12), hook(0.064, 0.255), hook(0.13, 0.36), hook(0.216, 0.339), hook(0.241, 0.278)];
    if (s < 0) pts.push(hook(0.212, 0.219), hook(0.166, 0.205));
    m.add(tube(spline(pts, 18), t => 0.034 - 0.03 * t ** 3), wornSteel, b, { rigid: true });
  }

  // ---- The right arm: a ring of raw graft, the three-ring collar, and the cleaver ---------------------------------------
  {
    const upDir = norm(sub(sk.pos[armR.upper]!, E));
    // Where the graft runs hot the flesh is swollen and sore above the steel.
    m.add(displace(torus(add(E, scale(upDir, 0.026)), upDir, 0.08, 0.026), (x, y, z) => fbm(x * 16, y * 16, z * 16, 2) * 0.008, 0.008), wetRaw, armR.upper, { k: 0.02 });
    // Blade frame: +Y down the blade, +Z toward the edge (forward in bind), +X through its thickness.
    // Cant the cutting edge outboard to show the blade face during the approach.
    const edgeDir: V3 = [-0.64, 0, 0.77];
    const zAx = norm(sub(edgeDir, scale(U, dot(U, edgeDir))));
    const fr: Frame = { o: E, x: cross(U, zAx), y: U, z: zAx };
    const yy = (d: number, x = 0, z = 0): V3 => [x, d, z];
    // Collar: a lit core under four steel bands, so the light shows as three thin rings.
    const c0 = -0.022, c1 = 0.092;
    m.add(at(fr, cyl(yy(c0 + 0.004), yy(c1 - 0.004), 0.083, 0.003)), hot, armR.fore, { rigid: true });
    const bandH = 0.017, gap = (c1 - c0 - 4 * bandH) / 3;
    for (let i = 0; i < 4; i++) {
      const y0 = c0 + i * (bandH + gap);
      m.add(at(fr, cyl(yy(y0), yy(y0 + bandH), i === 0 || i === 3 ? 0.098 : 0.094, 0.004)), plateMat, armR.fore, { rigid: true });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.26;
      const x = Math.cos(a) * 0.099, z = Math.sin(a) * 0.099;
      m.add(at(fr, hexBolt([x, c0 + bandH / 2, z], [x, 0, z], 0.012, 0.007)), wornSteel, armR.fore, { rigid: true });
      m.add(at(fr, hexBolt([x, c1 - bandH / 2, z], [x, 0, z], 0.012, 0.007)), wornSteel, armR.fore, { rigid: true });
    }
    // Two tie-bars clamp the bands together down the outside of the arm.
    for (const z of [-0.05, 0.05]) m.add(at(fr, rbox([0.1, (c0 + c1) / 2, z], [0.012, (c1 - c0) / 2 + 0.006, 0.014], 0.005)), plateMat, armR.fore, { rigid: true });

    // The cleaver. 0.85 m of blade past the collar at final size, 0.36 m deep, spine to the rear.
    const y0 = c1 - 0.012;
    const yTip = Math.hypot(tipW[0] - E[0], tipW[1] - E[1], tipW[2] - E[2]);
    const zS = -0.1, zE = zS + BUTCHER.bladeDepth / S;
    const profile = polygon2([
      [y0, -0.06], [y0 + 0.05, zS], [yTip - 0.07, zS], [yTip, zS + 0.06], [yTip, zE], [yTip - 0.12, zE - 0.034],
      [y0 + 0.14, zE], [y0 + 0.105, zE - 0.016], [y0 + 0.07, 0.085], [y0, 0.062],
    ]);
    // A wedge: thick at the spine, thin at the edge, and it swells a little into the collar.
    const half = (z: number) => 0.0195 - 0.0125 * clamp((z - zS) / (zE - zS));
    let bladeShape: Shape = slab(profile, half, [y0, yTip, zS, zE], 0.022);
    bladeShape = cut(bladeShape, at(frameE([0, yTip - 0.085, zS + 0.062], 0, 0, Math.PI / 2), cyl([0, -0.05, 0], [0, 0.05, 0], 0.024, 0.002)), 0.003);
    for (let i = 0; i < 5; i++) {
      const y = y0 + 0.192 + 0.073 * i;
      bladeShape = cut(bladeShape, cyl([-0.06, y, zE], [0.06, y, zE], 0.03, 0.002), 0.003);
    }
    // Chips knocked out of the edge.
    for (const [yc, r] of [[y0 + 0.3, 0.018], [yTip - 0.19, 0.013], [y0 + 0.47, 0.01]] as const) bladeShape = cut(bladeShape, sphere([0, yc, zE + r * 0.35], r), 0.003);
    const edgeBright: V3 = [0.5, 0.53, 0.56];
    const base = worksSteel();
    const bladeMat: Mat = {
      ...base, wear: 0.6,
      paint: (x, y, z, s) => {
        base.paint!(x, y, z, s);
        const dx = x - E[0], dy = y - E[1], dz = z - E[2];
        const lz = dx * fr.z[0] + dy * fr.z[1] + dz * fr.z[2];
        const ly = dx * fr.y[0] + dy * fr.y[1] + dz * fr.y[2];
        // The ground bevel: a worn bright band along the edge, scratched across.
        const bevel = sstep(zE - 0.05, zE - 0.034, lz + noise(ly * 30, 0, 2) * 0.006) * 0.85;
        const scratch = 0.82 + noise(ly * 260, lz * 14, 1) * 0.2;
        mixTo(s, [edgeBright[0] * scratch, edgeBright[1] * scratch, edgeBright[2] * scratch], bevel * 0.92);
        s.metal += (1 - s.metal) * bevel; s.rough += (0.26 - s.rough) * bevel;
        // Fresh blood down the lower half, thickest toward the edge.
        const wet = sstep(0.1, 0.2, fbm(x * 11 + 4, y * 7, z * 11, 3) + (ly - yTip * 0.7) * 0.45 + (lz - zE) * 0.9);
        if (wet > 0.01) { mixTo(s, BLOOD, wet * 0.9); s.metal *= 1 - wet; s.rough += (0.2 - s.rough) * wet; }
      },
    };
    m.add(at(fr, bladeShape), bladeMat, armR.fore, { rigid: true });
    // Fuller along the flat, and a stamped works number: texture only.
    for (const x of [-0.03, 0.03]) m.cut(at(fr, rbox([x, (y0 + yTip) / 2 + 0.02, zS + 0.075], [0.016, (yTip - y0) / 2 - 0.13, 0.011], 0.006)), { detail: true, k: 0.002 });
    // Spine strap: a riveted bar along the back of the blade, running up into the collar.
    m.add(at(fr, rbox([0, (y0 + yTip) / 2 - 0.05, zS + 0.012], [0.027, (yTip - y0) / 2 - 0.06, 0.022], 0.007)), plateMat, armR.fore, { rigid: true });
    for (let i = 0; i < 7; i++) {
      const y = y0 + 0.07 + i * ((yTip - y0 - 0.2) / 6);
      for (const x of [-0.028, 0.028]) m.add(at(fr, sphere([x, y, zS + 0.012], 0.0095)), wornSteel, armR.fore, { rigid: true });
    }
    // Tang block: where the blade is forged into the collar.
    m.add(at(fr, rbox([0, y0 + 0.022, 0.0], [0.04, 0.04, 0.072], 0.014)), plateMat, armR.fore, { rigid: true });
  }

  // ---- The left arm: chain wound three times round the forearm, shackled at `chainAnchor` -------------------------------
  const armL = sk.armBones(1);
  {
    const F = sk.pos[armL.fore]!, Hn = sk.pos[armL.hand]!;
    const axis = norm(sub(Hn, F));
    const frA = frameY(F, axis);
    const len = Math.hypot(Hn[0] - F[0], Hn[1] - F[1], Hn[2] - F[2]);
    const turns = 3, per = 9;
    const pts: V3[] = [];
    for (let i = 0; i <= turns * per; i++) {
      const t = i / (turns * per);
      const a = t * turns * Math.PI * 2 + 0.6;
      const r = 0.088 - t * 0.012;
      const d = 0.2 * len + t * 0.62 * len;
      pts.push(add(F, add(scale(axis, d), add(scale(frA.x, Math.cos(a) * r), scale(frA.z, Math.sin(a) * r)))));
    }
    const onAxis = (q: V3) => add(F, scale(axis, dot(sub(q, F), axis)));
    chainLinks(m, pts, i => sub(pts[i]!, onAxis(pts[i]!)), 0.029, 0.0098, wornSteel, armL.fore);
    // The anchor: a steel cuff bolted through the arm with a shackle on its outer face.
    const anchor = add(F, scale(BUTCHER.chainAnchor, 1 / S));
    const cuffC = add(F, scale(axis, dot(sub(anchor, F), axis)));
    m.add(cyl(add(cuffC, scale(axis, -0.022)), add(cuffC, scale(axis, 0.022)), 0.086, 0.005), plateMat, armL.fore, { rigid: true });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const o = add(scale(frA.x, Math.cos(a) * 0.087), scale(frA.z, Math.sin(a) * 0.087));
      m.add(hexBolt(add(cuffC, o), o, 0.012, 0.007), wornSteel, armL.fore, { rigid: true });
    }
    const out: V3 = norm([1, 0.15, -0.1]);
    m.add(torus(add(cuffC, scale(out, 0.105)), cross(axis, out), 0.03, 0.0105), plateMat, armL.fore, { rigid: true });
  }

  const sockets = standardSockets(sk);
  sockets.hookGrip = handSocket(sk, 1);
  sockets.cleaverArm = socketAt(armR.fore, scale(BUTCHER.collar, 1 / S));
  sockets.chainAnchor = socketAt(armL.fore, scale(BUTCHER.chainAnchor, 1 / S));
  sockets.bladeTip = socketAt(armR.hand, scale(BUTCHER.bladeTip, 1 / S));
  return sockets;
}

// =====================================================================================================================
// 3.4 Vat Bloater
// =====================================================================================================================

/** The four brood cysts (sump-models.md 3.4), in metres at final size. `bloaterCyst` is authored at `CYST_UNIT` radius. */
export const BLOATER_CYSTS = [
  { name: 'cyst1', bone: B.chest, pos: [-0.30, -0.10, 0.42] as V3, radius: 0.20 },
  { name: 'cyst2', bone: B.spine, pos: [0.33, 0.05, 0.50] as V3, radius: 0.20 },
  { name: 'cyst3', bone: B.hips, pos: [-0.10, 0.02, 0.52] as V3, radius: 0.17 },
  { name: 'cyst4', bone: B.hips, pos: [0.40, -0.12, 0.40] as V3, radius: 0.13 },
] as const;
export const CYST_UNIT = 0.2;
export const CYST_AMBER: V3 = hexc(0xffb84a);
export const CYST_CORE: V3 = hexc(0xfff0c4);

export function bloater(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const S = def.proportions.scale;
  const P = headP(sk);
  const pale = vatSkin(hexc(0x9b9086), { veins: 2, marks: 1.5, rough: 0.34, sores: 0.7 });
  const limb = vatSkin(hexc(0xa2aaa5), { veins: 1.4 });
  const nail: Mat = { ...bone, albedo: [0.4, 0.4, 0.36], rough: 0.4 };

  // The fold down each flank where the arm hangs and swings. The trunk is wider than the shoulders, so a bind-pose arm is
  // inside its width and has to be somewhere: the pocket is the arm swept outward from where it hangs, a hand's width
  // each side. It is cut out of every trunk shape itself, not with `m.cut`: skinning asks each bone's shapes who is
  // nearest, and an arm standing inside an uncut lobe would be given to the trunk.
  const sweeps: Shape[] = [];
  for (const s of BOTH) {
    const { upper, hand } = sk.armBones(s);
    const Sh = sk.pos[upper]!, Hd = sk.pos[hand]!;
    const v = sub(Hd, Sh);
    for (const a of [-0.06, 0.3, 0.66, 1.02]) {
      const c = Math.cos(a * s), sn = Math.sin(a * s);
      const end: V3 = [Sh[0] + (v[0] * c - v[1] * sn) * 1.3, Sh[1] + (v[0] * sn + v[1] * c) * 1.3, Sh[2] + v[2] + 0.01];
      sweeps.push(cone(add(Sh, [0, 0.02, 0.005]), end, 0.169, 0.207));
    }
  }
  const pocket = blend(0.06, ...sweeps);
  const trunk = (shape: Shape): Shape => cut(shape, pocket, 0.07);

  // ---- The barrel: three lobes, one to each trunk bone, widest low and narrowing to the shoulders ---------------------
  const lobes: [V3, V3, number][] = [
    [[0, 0.85, -0.03], [0.69, 0.36, 0.585], B.hips],
    [[0, 1.03, 0.02], [0.61, 0.33, 0.565], B.spine],
    [[0, 1.27, 0.0], [0.48, 0.3, 0.45], B.chest],
  ];
  for (const [c, r, bn] of lobes) m.add(trunk(ellipsoid(c, r)), pale, bn, { k: 0.12 });
  // Shoulder yoke, a roll of fat round the neck that the head sits down into, and a sag under the belly.
  m.add(trunk(ellipsoid([0, 1.47, -0.03], [0.36, 0.16, 0.27])), pale, B.chest, { k: 0.1 });
  m.add(torus([0, 1.585, -0.005], [0, 1, 0.08], 0.11, 0.07), pale, B.chest, { k: 0.05 });
  m.add(ellipsoid([0, 1.57, -0.14], [0.17, 0.085, 0.1]), pale, B.chest, { k: 0.05 });
  m.add(trunk(ellipsoid([0.05, 0.66, 0.2], [0.42, 0.2, 0.3])), pale, B.hips, { k: 0.1 });
  m.add(trunk(ellipsoid([-0.03, 0.74, -0.3], [0.44, 0.24, 0.3])), pale, B.hips, { k: 0.1 });
  // It hangs heavier on its left, so no two sides match.
  m.add(trunk(ellipsoid([0.3, 1.0, 0.27], [0.36, 0.26, 0.33])), pale, B.spine, { k: 0.12 });
  m.add(trunk(ellipsoid([-0.34, 0.92, -0.24], [0.3, 0.22, 0.32])), pale, B.hips, { k: 0.1 });
  // A roll of fat stands either side of each fold, so it reads as a crease between two masses and not a slot.
  for (const s of BOTH) {
    m.add(trunk(at(frameE([s * 0.5, 1.08, 0.2], 0, 0, s * 0.3), ellipsoid([0, 0, 0], [0.16, 0.3, 0.12]))), pale, B.spine, { k: 0.08 });
    m.add(trunk(at(frameE([s * 0.48, 1.08, -0.16], 0, 0, s * 0.3), ellipsoid([0, 0, 0], [0.15, 0.3, 0.12]))), pale, B.spine, { k: 0.08 });
  }

  // Round each shoulder the trunk's skin is pinned to the chest. Left to the skinning it would be shared with the upper
  // arm, as an armpit is, and the walls of the fold would be dragged out with the arm like a web.
  {
    const hull = m.snapshot();
    for (const s of BOTH) {
      const Sh = sk.pos[sk.armBones(s).upper]!;
      m.add(inter(offset(hull, 0.003), sphere(Sh, 0.26), 0.02), pale, B.chest, { rigid: true });
    }
  }

  // Re-open the pockets after blending the rolls. Leave an uninterrupted air gap
  // at both wrists, including enough space beneath the palm for the fingertips.
  for (const s of BOTH) {
    const { fore, hand } = sk.armBones(s);
    m.cut(capsule(sk.pos[fore]!, sk.p(hand, 0.049 * s, -0.155, 0.014), 0.13), { k: 0.009 });
  }
  // ---- Limbs and head: fat arms pushed out by the bulk, short thick legs, a small head ---------------------------------
  buildBody(m, sk, { mass: 1.25, skin: limb, hands: 'open', nails: 0.008, nailMat: nail, feet: 'bare' });
  humanHead(m, sk, limb, { gaunt: 0 });
  for (const s of BOTH) {
    const { upper, fore, hand } = sk.armBones(s);
    const U = sk.pos[upper]!, F = sk.pos[fore]!, Hn = sk.pos[hand]!;
    m.add(ellipsoid(add(U, [s * 0.01, -0.01, 0]), [0.1, 0.11, 0.105]), limb, upper, { k: 0.03 });
    m.add(muscleOn(U, F, 0.55, [s * 0.012, 0, 0], [0.088, 0.15, 0.094]), limb, upper, { k: 0.025 });
    m.add(sphere(add(F, [s * 0.006, 0, 0]), 0.072), limb, fore, { k: 0.025 });
    m.add(muscleOn(F, Hn, 0.36, [s * 0.006, 0, 0], [0.074, 0.115, 0.076]), limb, fore, { k: 0.025 });
    m.add(muscleOn(F, Hn, 0.9, [0, 0, 0], [0.05, 0.05, 0.05]), limb, fore, { k: 0.02 });
    m.add(ellipsoid(sk.p(hand, s * 0.004, -0.045, 0.004), [0.036, 0.05, 0.05]), limb, hand, { k: 0.02 });
    const { thigh, shin, foot } = sk.legBones(s);
    const T = sk.pos[thigh]!, K = sk.pos[shin]!, A = sk.pos[foot]!;
    m.add(muscleOn(T, K, 0.6, [s * 0.02, 0, 0], [0.16, 0.21, 0.165]), limb, thigh, { k: 0.06 });
    m.add(cone(add(K, [s * 0.012, 0.02, 0.005]), add(A, [s * 0.006, 0.07, -0.004]), 0.132, 0.092), limb, shin, { k: 0.06 });
    m.add(ellipsoid(add(K, [s * 0.014, -0.005, 0.07]), [0.085, 0.07, 0.06]), limb, shin, { k: 0.04 });
    m.add(muscleOn(K, A, 0.42, [s * 0.012, 0, -0.045], [0.1, 0.15, 0.09]), limb, shin, { k: 0.05 });
    // The ankle is lost under a fold that sags onto the foot.
    m.add(ellipsoid(add(A, [s * 0.006, 0.05, 0.012]), [0.105, 0.05, 0.11]), limb, shin, { k: 0.035 });
    m.add(ellipsoid([A[0] + s * 0.006, 0.042, 0.065], [0.082, 0.042, 0.135]), limb, foot, { k: 0.03 });
  }
  // Jowls and a second chin: the face is small in the middle of them.
  m.add(ellipsoid(P(0, 0.005, 0.03), [0.086, 0.06, 0.075]), limb, B.head, { k: 0.03 });
  for (const s of BOTH) {
    m.add(ellipsoid(P(s * 0.062, 0.03, 0.02), [0.04, 0.055, 0.06]), limb, B.head, { k: 0.025 });
    m.add(sphere(P(s * 0.035, 0.09, 0.083), 0.0125), { albedo: [0.05, 0.05, 0.06], rough: 0.15, detail: DETAIL_SKIN }, B.head);
  }
  m.cut(ellipsoid(P(0, 0.018, 0.105), [0.03, 0.011, 0.03]), { k: 0.006, mat: pit });

  const body = m.snapshot();

  // ---- Seams the belly will split along, and the navel -------------------------------------------------------------------
  const seam: Mat = { albedo: [0.44, 0.1, 0.13], rough: 0.3, detail: DETAIL_SKIN };
  for (const [ctrl, r] of [
    [[[-0.06, 1.36, 0.6], [-0.02, 1.1, 0.75], [0.07, 0.86, 0.75], [0.1, 0.62, 0.6]], 0.011],
    [[[-0.52, 1.12, 0.45], [-0.22, 1.08, 0.72], [0.05, 1.12, 0.75]], 0.009],
    [[[0.14, 0.95, 0.75], [0.42, 1.02, 0.6], [0.62, 1.1, 0.3]], 0.009],
  ] as [V3[], number][]) {
    const on = spline(ctrl, 30).map(q => land(body, q, [-q[0] * 0.5, 1.0 - q[1], -q[2]], 0.9));
    m.cut(tube(on, r), { k: 0.012, mat: seam });
  }
  m.cut(ellipsoid(land(body, [0.02, 0.98, 0.9], [0, 0, -1], 0.9), [0.03, 0.022, 0.04]), { k: 0.02, mat: seam });

  // ---- Small cysts all round: amber under the skin, dim. They break the outline; they are not the four that matter -----
  const small: [number, number, number, number][] = [
    [0.6, 1.02, -0.36, 0.085], [-0.66, 0.84, 0.2, 0.075], [0.2, 1.4, -0.42, 0.07], [-0.32, 1.36, -0.36, 0.085],
    [0.1, 0.72, -0.62, 0.09], [-0.5, 1.12, -0.42, 0.07], [0.73, 0.735, -0.324, 0.065], [0.36, 1.42, 0.3, 0.06],
    [-0.16, 1.5, 0.22, 0.05], [0.42, 0.62, 0.42, 0.07], [-0.44, 0.66, 0.36, 0.08], [0.0, 1.2, -0.62, 0.075],
  ];
  small.forEach(([x, y, z, r], i) => {
    const dir = norm([x, (y - 1.02) * 0.8, z]);
    const q = land(body, add([0, 1.02, 0], scale(dir, 1.0)), scale(dir, -1), 0.9);
    const bn = y > 1.22 ? B.chest : y > 0.98 ? B.spine : B.hips;
    const c = add(q, scale(dir, r * 0.12));
    // A mound of skin first, so the cyst stands on a swelling; then the blister, most of it out in the air.
    m.add(sphere(add(q, scale(dir, -r * 0.5)), r * 1.5), pale, bn, { k: r * 0.9 });
    m.add(displace(sphere(c, r), (px, py, pz) => fbm(px * 22 + i, py * 22, pz * 22, 2) * r * 0.2, r * 0.14), sacMat(c, r, dir, CYST_AMBER, hexc(0xa89a80), 0.38, [0.32, 0.12, 0.1]), bn, { k: r * 0.3 });
  });

  // ---- The four brood cysts: a boss of tight skin on the socket's own bone, then the wet crater the prop sits in -------
  const sockets = standardSockets(sk);
  // The rim: stretched skin gone red and thin where the cyst pushes through it.
  const rimSkin: Mat = {
    ...pale,
    paint: (x, y, z, s) => {
      pale.paint!(x, y, z, s);
      mixTo(s, [0.6, 0.2, 0.2], 0.42 + fbm(x * 18, y * 18, z * 18, 2) * 0.3);
      s.rough = 0.32;
    },
  };
  for (const cy of BLOATER_CYSTS) {
    const c = sk.p(cy.bone, cy.pos[0] / S, cy.pos[1] / S, cy.pos[2] / S);
    const r = cy.radius / S;
    const n = normalAt(body, c, 0.05);
    // The boss: the skin swells up round the cyst, so its rim stands out of the belly and rides the socket's bone.
    m.add(trunk(at(frameY(add(c, scale(n, -r * 0.5)), n), ellipsoid([0, 0, 0], [r * 1.5, r * 0.75, r * 1.5]))), pale, cy.bone, { k: r * 0.5 });
    const lipC = add(c, scale(n, r * 0.12));
    m.add(displace(torus(lipC, n, r * 0.98, r * 0.17), (x, y, z) => fbm(x * 22, y * 22, z * 22, 2) * r * 0.07, r * 0.06), rimSkin, cy.bone, { k: r * 0.22 });
    // The crater: what shows when the cyst has popped. Wet, pitted, with a deeper hole where the brood was rooted.
    m.cut(sphere(add(c, scale(n, r * 0.16)), r * 0.86), { k: r * 0.12, mat: wetRaw });
    m.cut(ellipsoid(add(c, scale(n, -r * 0.62)), [r * 0.34, r * 0.34, r * 0.34]), { k: r * 0.2, mat: pit });
    for (let i = 0; i < 5; i++) {
      // Strands of membrane left across it.
      const a = (i / 5) * Math.PI * 2 + cy.radius * 20;
      const t = norm(cross(n, [Math.cos(a), Math.sin(a), 0.3]));
      const b = cross(n, t);
      const from = add(c, add(scale(t, r * 0.8), scale(n, r * 0.05)));
      const to = add(c, add(scale(b, r * 0.5 * (i % 2 ? 1 : -1)), scale(n, -r * 0.5)));
      m.add(cone(from, to, r * 0.07, r * 0.035), tallow, cy.bone, { k: r * 0.06 });
    }
    // Prop axes: +Z out of the body, +Y as near up as the surface lets it be.
    const x = norm(cross([0, 1, 0], n));
    sockets[cy.name] = socketAt(cy.bone, [cy.pos[0] / S, cy.pos[1] / S, cy.pos[2] / S], quatFromBasis(x, cross(n, x), n));
  }
  // The rendering vessel has split. Hoops peeled away from the pressure and
  // left the brood exposed. The low hoop sits entirely on the pelvis, below the arm pockets.
  const iron = worksSteel();
  for (const s of BOTH) {
    const hoop: V3[] = [[s * 0.19, 0.802, -0.55], [s * 0.606, 0.783, -0.419],
      [s * 0.731, 0.738, -0.055], [s * 0.643, 0.69, 0.319], [s * 0.338, 0.603, 0.51]];
    m.add(tube(spline(hoop, 22), 0.051), iron, B.hips, { rigid: true });
    for (const end of hoop.slice(1)) {
      const d = norm([end[0], 0, end[2]]);
      m.add(cyl(add(end, scale(d, -0.07)), add(end, scale(d, 0.052)), 0.065, 0.011), iron, B.hips, { rigid: true });
      m.add(hexBolt(add(end, scale(d, 0.06)), d, 0.037, 0.019), wornSteel, B.hips, { rigid: true });
    }
    // Paired pressure vents punched through the fat behind the shoulders.
    const vent: V3 = [s * 0.34, s > 0 ? 1.73 : 1.605, -0.33];
    const root: V3 = [s * 0.21, 1.25, -0.27];
    const d = norm(sub(vent, root));
    m.add(cone(root, mix(root, vent, 0.59), 0.185, 0.123), pale, B.chest, { k: 0.08 });
    m.add(torus(mix(root, vent, 0.74), d, 0.094, 0.032), rimSkin, B.chest, { rigid: true });
    m.add(cyl(mix(root, vent, 0.56), vent, 0.087, 0.009), iron, B.chest, { rigid: true });
    m.add(torus(vent, d, 0.087, 0.018), wornSteel, B.chest, { rigid: true });
    m.cut(cyl(add(vent, scale(d, -0.081)), add(vent, scale(d, 0.04)), 0.066, 0.005), { mat: pit });
    // The regulator is screwed through the collar. Keep its hoses and grille
    // off the chin so the little head can turn independently.
    m.add(tube(spline([[s * 0.078, 1.562, 0.108], [s * 0.158, 1.581, 0.222],
      [s * 0.143, 1.525, 0.292], [s * 0.068, 1.51, 0.315]], 15),
      0.022, { ribs: 49, ribDepth: 0.005 }), iron, B.chest, { rigid: true });
  }
  m.add(cone([0, 1.502, 0.154], [0, 1.528, 0.326], 0.094, 0.106), rimSkin, B.chest, { rigid: true });
  m.add(torus([0, 1.55, 0.358], [0, 0.44, 1], 0.088, 0.021), iron, B.chest, { rigid: true });
  m.cut(ellipsoid([0, 1.564, 0.405], [0.068, 0.071, 0.089]), { mat: pit });
  for (let i = -2; i <= 2; i++) m.add(capsule([0.029 * i, 1.479, 0.397], [0.029 * i, 1.62, 0.343], 0.009),
    wornSteel, B.chest, { rigid: true });
  m.cut(rbox([0, 0.25, 0], [0.014, 0.228, 0.171], 0.011), { k: 0.013, mat: limb });
  sockets.mist = socketAt(B.spine, [0, 0.1 / S, 0]);
  return sockets;
}

// =====================================================================================================================
// Props (registered in ../props.ts)
// =====================================================================================================================

/**
 * `butcherHook`: a meat hook on a T-handle. The bar lies along +Y in the fist, the shank leaves between the fingers along
 * +Z and bends forward into the hook, so in the Butcher's hanging hand it hangs point-forward below the fist. The chain
 * (drawn at run time) ties to the `chain` socket, the eye on the bar's end. Authored at the Butcher's modelling scale:
 * the library scales a prop by its wearer.
 */
export function buildButcherHook(m: Model): Record<string, Socket> {
  const iron = worksSteel();
  const grip = worksRubber();
  m.add(capsule([0, -0.062, 0], [0, 0.062, 0], 0.019), grip, 0);
  for (const y of [-0.07, 0.07]) m.add(cyl([0, y - 0.009, 0], [0, y + 0.009, 0], 0.026, 0.004), iron, 0);
  // The eye for the chain.
  m.add(torus([0, -0.108, 0], [1, 0, 0], 0.03, 0.0105), iron, 0);
  // Shank, forged square where it leaves the bar.
  m.add(rbox([0, 0, 0.03], [0.02, 0.022, 0.03], 0.006), iron, 0);
  const R = 0.118, zc = 0.262, yc = R;
  const pts: V3[] = [[0, 0, 0.04], [0, 0, 0.16]];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI * 1.18;
    pts.push([0, yc - Math.cos(a) * R, zc + Math.sin(a) * R]);
  }
  const lastA = Math.PI * 1.18;
  const end: V3 = [0, yc - Math.cos(lastA) * R, zc + Math.sin(lastA) * R];
  const tip: V3 = [0, end[1] - 0.012, end[2] - 0.105];
  pts.push(mix(end, tip, 0.5), tip);
  const hookMat: Mat = {
    ...iron,
    paint: (x, y, z, s) => {
      iron.paint!(x, y, z, s);
      // Worn bright on the inside of the bend, wet at the point.
      const inner = sstep(R * 0.98, R * 0.86, Math.hypot(y - yc, z - zc)) * sstep(zc - 0.02, zc + 0.03, z);
      mixTo(s, [0.6, 0.63, 0.66], inner * 0.7);
      s.metal += (1 - s.metal) * inner;
      const wet = sstep(0.1, 0.0, Math.hypot(y - tip[1], z - tip[2]) - 0.05 + noise(x * 60, y * 60, z * 60) * 0.02) * sstep(yc, yc + 0.03, y);
      if (wet > 0.01) { mixTo(s, BLOOD, wet * 0.9); s.metal *= 1 - wet; s.rough += (0.2 - s.rough) * wet; }
    },
  };
  const n = pts.length - 1;
  m.add(tube(spline(pts, 40), t => (t > 0.86 ? 0.018 * (1 - (t - 0.86) / 0.14) + 0.003 : 0.018 + Math.sin(Math.min(1, t / 0.86) * Math.PI) * 0.003)), hookMat, 0);
  void n;
  // A barb cut back from the point.
  m.add(cone(mix(end, tip, 0.45), add(mix(end, tip, 0.05), [0, -0.034, 0.0]), 0.011, 0.003), hookMat, 0);
  return {
    chain: { bone: 0, pos: [0, -0.138, 0], rot: [0, 0, 0, 1] },
    point: { bone: 0, pos: [tip[0], tip[1], tip[2]], rot: [0, 0, 0, 1] },
  };
}

/**
 * `bloaterCyst`: a brood cyst at 0.20 m radius, bulging along +Z from the socket at the origin. Scale it by the socket's
 * radius over `CYST_UNIT`. A baked prop cannot be see-through, so the membrane is painted as it would look lit from
 * behind: bright cream where the core is nearest the skin, amber to the rim, and across the middle the dark folded
 * shape of the Skitter inside, one red eye toward the top.
 */
export function buildBloaterCyst(m: Model): Record<string, Socket> {
  const R = CYST_UNIT;
  // The Skitter, drawn in the dome's own XY: a body, a head, six legs folded up round it.
  const seg = (ax: number, ay: number, bx: number, by: number) => (x: number, y: number) => {
    const ex = bx - ax, ey = by - ay;
    const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
    return Math.hypot(x - ax - ex * t, y - ay - ey * t);
  };
  const legs: ((x: number, y: number) => number)[] = [];
  for (const s of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const y0 = 0.028 - i * 0.03;
      const kx = s * (0.098 - i * 0.008), ky = y0 + 0.058 - i * 0.03;
      const fx = s * (0.062 + i * 0.012), fy = ky - 0.09 - i * 0.012;
      legs.push(seg(s * 0.04, y0, kx, ky), seg(kx, ky, fx, fy));
    }
  }
  const eye: V3 = [0.004, 0.07, 0];
  const membrane: Mat = {
    albedo: CYST_AMBER, rough: 0.2, detail: DETAIL_SKIN, emissive: 1,
    paint: (x, y, z, s) => {
      const out = clamp(z / R);
      // Lit core: brightest where the dome faces straight out.
      const core = sstep(0.35, 0.98, out) * (0.75 + fbm(x * 12, y * 12, z * 12, 2) * 0.5);
      s.r = CYST_AMBER[0] + (CYST_CORE[0] - CYST_AMBER[0]) * core;
      s.g = CYST_AMBER[1] + (CYST_CORE[1] - CYST_AMBER[1]) * core;
      s.b = CYST_AMBER[2] + (CYST_CORE[2] - CYST_AMBER[2]) * core;
      let e = 0.5 + 0.5 * core;
      // Fine red capillaries in the membrane.
      const vein = Math.max(sstep(0.64, 0.76, ridged(x * 15, y * 15, z * 15, 3)), sstep(0.72, 0.82, ridged(x * 6 + 2, y * 6, z * 6, 2)));
      mixTo(s, [0.5, 0.1, 0.06], vein * 0.7);
      e *= 1 - vein * 0.6;
      // The thing inside, soft-edged because it is seen through fluid. It only shows through the outward face.
      let d = Math.min(Math.hypot(x / 0.07, (y + 0.012) / 0.058) - 1, Math.hypot(x / 0.036, (y - 0.058) / 0.034) - 1) * 0.05;
      for (const leg of legs) d = Math.min(d, leg(x, y) - 0.0085);
      const shadow = sstep(0.012, -0.006, d) * sstep(0.25, 0.5, out);
      mixTo(s, [0.07, 0.03, 0.03], shadow * 0.94);
      e *= 1 - shadow * 0.96;
      const ed = Math.hypot(x - eye[0], y - eye[1]);
      const lit = sstep(0.0135, 0.008, ed) * sstep(0.25, 0.5, out);
      if (lit > 0) { s.r += (1 - s.r) * lit; s.g += (0.125 - s.g) * lit; s.b += (0.19 - s.b) * lit; e += (1 - e) * lit; }
      // Thick and opaque where it roots into the belly.
      const root = sstep(0.12, -0.2, out);
      mixTo(s, [0.56, 0.5, 0.42], root * 0.8);
      e *= 1 - root * 0.9;
      s.emissive = clamp(e);
      s.rough = 0.18 + vein * 0.15 + root * 0.3;
    },
  };
  const dome = displace(sphere([0, 0, 0], R), (x, y, z) => fbm(x * 9, y * 9, z * 9, 2) * 0.012 + Math.max(0, 0.02 - Math.abs(Math.hypot(x, y + 0.01) - 0.085)) * 0.25 * sstep(0, R * 0.5, z), 0.014);
  m.add(inter(dome, rbox([0, 0, 0.5 - R * 0.42], [0.5, 0.5, 0.5], 0.01), 0.012), membrane, 0);
  // A wrinkled root where it grows out of the crater.
  m.add(displace(torus([0, 0, -R * 0.3], [0, 0, 1], R * 0.86, R * 0.13), (x, y, z) => ridged(x * 30, y * 30, z * 30, 2) * 0.01, 0.01), { ...tallow, albedo: [0.62, 0.55, 0.47], rough: 0.4 }, 0, { k: 0.02 });
  return { eye: { bone: 0, pos: [eye[0], eye[1], R * 0.96], rot: [0, 0, 0, 1] } };
}

void DETAIL_METAL;
