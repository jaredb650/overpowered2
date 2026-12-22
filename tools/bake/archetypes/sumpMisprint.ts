/**
 * The Sump (Form 7743-R), mid-boss: Batch 7712-Ø, "The Misprint" (`docs/notes/sump-models.md`, section 5.1).
 *
 * A print-run of the Contractor that never came apart. Two prints of the same man lie over each other, out of register
 * like a badly printed page, and the join is a stapled seam from between the two necks to the right hip:
 *
 *   - **the first print** is the head, the right shoulder and the right arm: grown far too big, the arm too long and
 *     ending in a fist the size of a head that hangs by the knee;
 *   - **the second print** is everything on the other side of the seam, pushed up and to its left: so its head, its
 *     shoulder and a stunted arm stand out of the first print's left shoulder (bones `echoNeck` .. `echoHand`).
 *
 * It wears the Contractor's kit, outgrown: the plate carrier split in two along the seam, the trousers torn, one bracer
 * left. Both heads wear the twin crimson goggles. On the first head one lens blazes and the other is a broken socket
 * with a lit crack through it; on the second head one lens is dim and the other has grown over.
 *
 * It cannot stand by itself, so the Works bolted a steel harness to it: a yoke over each shoulder, a shackle plate
 * between the shoulder blades (`cableTether`), a flanged hose port sunk in the nape (`cableFeed`), a filament manifold
 * on the small of the back (`cableRepair`) and a hoop round the hips with a ring at each side.
 *
 * Positions in the sheet are metres at final size; a builder works at modelling scale, so they are divided by 1.3 here.
 * Steel pieces are rigid to one bone each and never bridge a joint, or the first swing drags them into fins.
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import { MisprintBone } from '../../../src/characters/rig';
import { DETAIL_METAL, DETAIL_SKIN, type Mat, type MatSample, type Model } from '../model';
import {
  add, at, capsule, clamp, cone, cross, cut, cyl, displace, dot, ellipsoid, fbm, frameE, frameY, hexBolt, inter, mix,
  noise, norm, rbox, ridged, rows, scale, smax, sphere, spline, sstep, sub, toWorld, torus, tube,
  type Fn, type Frame, type Shape, type V3,
} from '../sdf';
import { buildBody, handFrame, muscleOn, type HandPose } from '../parts/body';
import { boot, conform, foldField, groove, kneePad, lineH, lineV, padOn, shinGuard } from '../parts/gear';
import { bone as boneMat, cloth, glow, hexc, leather, muscle, paintedMetal, rubber, steel } from '../parts/materials';
import { quatFromBasis, standardSockets } from '../parts/sockets';
import { B, type Side, type Sk } from '../parts/skeleton';
import { tallow, vatSkin, wetRaw, worksSteel } from './sumpCreaturesA';

const BOTH: readonly Side[] = [1, -1];
const E = MisprintBone;

// ---------------------------------------------------------------------------------------------------------------------
// Palette (sump-models.md, "Colour" and the Misprint's row)
// ---------------------------------------------------------------------------------------------------------------------

const VAT: V3 = hexc(0x8f9a96);
const BLOOD: V3 = hexc(0xc8101e);
/** Bureau red: the goggles and nothing else. */
const RED: V3 = hexc(0xff2a22);

const mixTo = (o: MatSample, c: V3, t: number): void => {
  o.r += (c[0] - o.r) * t; o.g += (c[1] - o.g) * t; o.b += (c[2] - o.b) * t;
};

// ---------------------------------------------------------------------------------------------------------------------
// The seam: where the two prints overlap. A plane through the body, from between the necks to the right hip.
// ---------------------------------------------------------------------------------------------------------------------

const SEAM_A: readonly [number, number] = [0.13, 1.62];
const SEAM_B: readonly [number, number] = [-0.2, 0.98];
const SEAM_L = Math.hypot(SEAM_B[0] - SEAM_A[0], SEAM_B[1] - SEAM_A[1]);
/** Along the seam, top to bottom. */
const SD: readonly [number, number] = [(SEAM_B[0] - SEAM_A[0]) / SEAM_L, (SEAM_B[1] - SEAM_A[1]) / SEAM_L];
/** Across it, toward the second print (its left, and down). */
const SN: readonly [number, number] = [-SD[1], SD[0]];

/** How far the seam wanders off its line. */
const seamWobble = (y: number, z: number): number => noise(y * 7.3, z * 4.1, 3.7) * 0.016;
/** Signed distance across the seam: positive on the second print. */
const seamS = (x: number, y: number, z: number): number => (x - SEAM_A[0]) * SN[0] + (y - SEAM_A[1]) * SN[1] + seamWobble(y, z);
/** Distance along it from the top. */
const seamT = (x: number, y: number): number => (x - SEAM_A[0]) * SD[0] + (y - SEAM_A[1]) * SD[1];
/** 1 where the seam exists (the trunk), 0 past its ends. */
const seamGate = (x: number, y: number): number => {
  const t = seamT(x, y);
  return sstep(-0.1, -0.05, t) * sstep(SEAM_L + 0.035, SEAM_L, t);
};
/** The point on the seam line `t` metres down it. */
const seamPoint = (t: number): readonly [number, number] => [SEAM_A[0] + SD[0] * t, SEAM_A[1] + SD[1] * t];

/** Blood out of the seam: soaked just under it, then long runs. Saturated red, never brown. */
function seamBleed(x: number, y: number, z: number, o: MatSample, amount = 1): void {
  if (y < 0.86 || y > 1.68 || x > 0.34 || x < -0.34) return;
  const g = seamGate(x, y);
  if (g <= 0) return;
  // Height of the seam straight above this point.
  const ys = SEAM_A[1] + ((x - SEAM_A[0]) * SD[1]) / SD[0];
  const below = ys - y + seamWobble(y, z) * 1.6;
  if (below < -0.014 || below > 0.36) return;
  const run = sstep(0.34, 0.58, noise(x * 54 + 3, y * 2.4, z * 54)) * sstep(0.36, 0.04, below) * sstep(-0.3, 0.25, fbm(x * 5 + 1, 2, z * 5, 2) + 0.12);
  const soak = sstep(0.034, 0.004, below) * sstep(-0.014, -0.004, below);
  const b = clamp(Math.max(run, soak) * g * amount);
  if (b < 0.01) return;
  mixTo(o, [BLOOD[0] * 0.92, BLOOD[1] * 0.7, BLOOD[2] * 0.7], b * 0.94);
  o.rough += (0.16 - o.rough) * b;
  o.metal *= 1 - b;
}

/** Any material, bled on by the seam above it. */
function bled(mat: Mat, amount = 1): Mat {
  return { ...mat, paint: (x, y, z, o) => { mat.paint?.(x, y, z, o); seamBleed(x, y, z, o, amount); } };
}

/**
 * The skin of both prints in one material. They are not the same batch: the second print is paler and waxier, and the
 * margin of the seam is bruised where the staples pull.
 */
function printSkin(): Mat {
  const base = vatSkin(VAT, { veins: 2, marks: 0.8, sores: 0.22 });
  return {
    ...base,
    paint: (x, y, z, o) => {
      base.paint!(x, y, z, o);
      const s = seamS(x, y, z);
      const second = sstep(-0.004, 0.004, s);
      // The first print is the older and the darker: drowned grey-green, blotched where the blood has settled.
      const first = (1 - second) * (0.9 - sstep(0.0, 0.4, fbm(x * 2.6 + 11, y * 2.6, z * 2.6, 3)) * 0.14);
      o.r *= 1 - (1 - first) * (1 - second); o.g *= 1 - (1 - first) * (1 - second) * 0.9; o.b *= 1 - (1 - first) * (1 - second) * 0.85;
      o.r += (Math.min(1, o.r * 1.17 + 0.03) - o.r) * second;
      o.g += (Math.min(1, o.g * 1.13 + 0.025) - o.g) * second;
      o.b += (o.b * 0.98 - o.b) * second;
      o.rough -= 0.07 * second;
      const g = seamGate(x, y);
      if (g > 0) {
        const margin = sstep(0.06, 0.012, Math.abs(s)) * g;
        mixTo(o, [0.44, 0.15, 0.2], margin * 0.62);
      }
      seamBleed(x, y, z, o);
    },
  };
}

/** The carrier's moulded polymer: one flat grey, scuffed pale on its edges, with the vat's tide marks down it. */
function carrierPolymer(): Mat {
  return {
    albedo: hexc(0x4a4e55), rough: 0.56, metal: 0.12, detail: DETAIL_METAL, wear: 0.45,
    paint: (x, y, z, o) => {
      const n = fbm(x * 8, y * 8, z * 8, 3);
      const f = 0.86 + n * 0.26;
      o.r *= f; o.g *= f; o.b *= f;
      // Long scrapes, and a darker stain where the vat's surface sat.
      // Everything below the vat's surface is stained a shade darker, to a soft line.
      const tide = sstep(1.34, 1.29, y + fbm(x * 5, 3, z * 5, 2) * 0.05);
      mixTo(o, [0.17, 0.18, 0.185], tide * 0.42);
      o.rough = clamp(o.rough + n * 0.18);
    },
  };
}

/** Bared gum and the torn edge of a lip: dark and wet, not lipstick. */
const gum: Mat = {
  albedo: [0.34, 0.045, 0.06], rough: 0.24, detail: DETAIL_SKIN,
  paint: (x, y, z, o) => {
    const f = 0.7 + (fbm(x * 60, y * 60, z * 60, 2) + 0.5) * 0.6;
    o.r *= f; o.g *= f; o.b *= f;
  },
};

const pit: Mat = { albedo: [0.05, 0.012, 0.014], rough: 0.3, detail: DETAIL_SKIN };
const stapleMat: Mat = { albedo: [0.03, 0.03, 0.036], rough: 0.42, metal: 0.85, detail: DETAIL_METAL, wear: 0.25 };
const wornSteel: Mat = { ...steel, albedo: hexc(0x59636e), rough: 0.4, wear: 0.6 };
/** Goggle rims: dark, so the lens is the bright thing and not the steel round it. */
const rimMat: Mat = { albedo: [0.1, 0.105, 0.115], rough: 0.42, metal: 0.9, detail: DETAIL_METAL, wear: 0.7 };
const deadGlass: Mat = { albedo: [0.05, 0.012, 0.014], rough: 0.1, metal: 0.4, detail: DETAIL_METAL };
const stencilInk: Mat = { albedo: [0.8, 0.81, 0.76], rough: 0.6, detail: DETAIL_METAL, wear: 0.3 };
/** The same stencil a second time, a finger's width off: the register slipping. */
const ghostInk: Mat = { albedo: [0.4, 0.13, 0.13], rough: 0.6, detail: DETAIL_METAL };

// ---------------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------------

/**
 * First point on `base` marching from `from` along `dir`, in short steps. `surfaceHit` in gear.ts trusts the distance it is
 * given, and a body snapshot answers 1 m in any cell no edit touches: from open air it can step clean through a limb.
 */
function land(base: Shape, from: V3, dir: V3, maxDist = 0.8): V3 {
  const d = norm(dir);
  let t = 0;
  for (let i = 0; i < 700 && t < maxDist; i++) {
    const p = add(from, scale(d, t));
    const v = base.f(p[0], p[1], p[2]);
    if (v < 0.0008) return p;
    t += Math.min(Math.max(v * 0.7, 0.001), 0.012);
  }
  return add(from, scale(d, Math.min(t, maxDist)));
}

/** The point where a march from inside `base` along `dir` first leaves it. */
function leave(base: Shape, from: V3, dir: V3, maxDist = 0.5): V3 {
  const d = norm(dir);
  let t = 0;
  for (; t < maxDist; t += 0.003) {
    const p = add(from, scale(d, t));
    if (base.f(p[0], p[1], p[2]) > 0) break;
  }
  return add(from, scale(d, t));
}

/** Outward normal of `s` at `p`, by central differences. */
function normalAt(s: Shape, p: V3, e = 0.012): V3 {
  return norm([
    s.f(p[0] + e, p[1], p[2]) - s.f(p[0] - e, p[1], p[2]),
    s.f(p[0], p[1] + e, p[2]) - s.f(p[0], p[1] - e, p[2]),
    s.f(p[0], p[1], p[2] + e) - s.f(p[0], p[1], p[2] - e),
  ]);
}

/**
 * A flat strap along a polyline, each length of it closed at both ends. `strap` in sdf.ts leaves its lengths open along
 * their own direction, and an end that is not buried in a body bakes as a black fin.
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
  const pad = Math.max(w, h) + 0.004;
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
      return best - 0.003;
    },
    lo: [lo[0]! - pad, lo[1]! - pad, lo[2]! - pad],
    hi: [hi[0]! + pad, hi[1]! + pad, hi[2]! + pad],
  };
}

/** The half of space on one side of the seam, `gap` clear of it, with a torn edge. `side` +1 is the second print. */
function seamSide(side: 1 | -1, gap: number, ragged = 0.012): Shape {
  return {
    f: (x, y, z) => gap - side * seamS(x, y, z) + fbm(x * 30, y * 30, z * 9, 2) * ragged,
    lo: [-1, 0, -1], hi: [1, 2.2, 1],
  };
}

/** A stroke of stencil paint on the front of the body: a line in X and Y, right through in Z ahead of `zMin`. */
function inkStroke(ax: number, ay: number, bx: number, by: number, w: number, zMin: number): Shape {
  const ex = bx - ax, ey = by - ay;
  const il = 1 / (ex * ex + ey * ey || 1e-9);
  return {
    f: (x, y, z) => {
      const t = clamp(((x - ax) * ex + (y - ay) * ey) * il);
      // Square ends: a stencil is cut with a knife.
      const dx = x - ax - ex * t, dy = y - ay - ey * t;
      const d = Math.max(Math.abs(dx), Math.abs(dy)) - w;
      return Math.max(d, zMin - z);
    },
    lo: [Math.min(ax, bx) - w, Math.min(ay, by) - w, zMin],
    hi: [Math.max(ax, bx) + w, Math.max(ay, by) + w, 0.6],
  };
}

/** A painted ring on the front of the body, right through in Z. */
function shell2(cx: number, cy: number, R: number, w: number): Shape {
  return {
    f: (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - R) - w,
    lo: [cx - R - w, cy - R - w, 0.03], hi: [cx + R + w, cy + R + w, 0.6],
  };
}
const frontOnly: Shape = { f: (_x, _y, z) => 0.03 - z, lo: [-1, 0, 0.03], hi: [1, 2.2, 0.6] };

/** Stencil glyphs on a 4 by 6 grid, as strokes. Each bar stops short of its neighbour, the way a cut stencil has to. */
const GLYPHS: Record<string, readonly (readonly [number, number, number, number])[]> = {
  '7': [[0, 6, 4, 6], [4, 5, 1.6, 0]],
  '1': [[2.2, 6, 2.2, 0], [0.8, 4.8, 1.6, 5.6]],
  '2': [[0, 6, 4, 6], [4, 5.1, 4, 3.5], [4, 3, 0, 3], [0, 2.5, 0, 0.9], [0, 0, 4, 0]],
  '-': [[0.6, 3, 3.4, 3]],
  // The slashed nought of the batch number.
  'Ø': [[0, 5.2, 0, 0.8], [4, 5.2, 4, 0.8], [0.7, 6, 3.3, 6], [0.7, 0, 3.3, 0], [-0.3, -0.7, 4.3, 6.7]],
};

function stencilText(m: Model, text: string, left: number, bottom: number, ux: number, uy: number, w: number, ink: Mat, zMin: number): void {
  let pen = left;
  for (const ch of text) {
    for (const [ax, ay, bx, by] of GLYPHS[ch] ?? []) {
      m.paint(inkStroke(pen + ax * ux, bottom + ay * uy, pen + bx * ux, bottom + by * uy, w, zMin), ink, 0.001);
    }
    pen += ux * 5.7;
  }
}

/** Grey skin over a raw body, torn open wherever `tear` is positive, the edge of each tear curled into a lip. */
function flayedSkin(m: Model, body: Shape, skinMat: Mat, tear: Fn, thick: Fn): void {
  const f = body.f;
  m.add({
    f: (x, y, z) => {
      const d0 = f(x, y, z);
      if (d0 > 0.05 || d0 < -0.05) return d0;
      const d = d0 - thick(x, y, z);
      const t = tear(x, y, z);
      return smax(d - Math.max(0, 0.012 - Math.abs(t) * 0.1) * 0.14, t * 0.05, 0.003);
    },
    lo: body.lo, hi: body.hi,
  }, skinMat, -1);
}

/** Cloth lying on `base` wherever `mask` is negative. */
function garment(m: Model, base: Shape, mat: Mat, mask: Fn, off = 0.011, folds = 1, seed = 0): void {
  const f = base.f;
  const fold = foldField(folds, seed);
  m.add({
    f: (x, y, z) => {
      const d0 = f(x, y, z) - off;
      if (d0 > 0.04 || d0 < -0.04) return d0;
      const d = d0 - Math.max(fold(x, y, z), -off * 0.7);
      return smax(d, mask(x, y, z), 0.006);
    },
    lo: base.lo, hi: base.hi,
  }, mat, -1);
}

/** A head's own space: a frame at the head bone and a size. Local axes: +Y crown, +Z face. */
interface HeadSpace { fr: Frame; q: number }

/** A shape authored in a head's space, at human size, placed and scaled into the model. */
function inHead(h: HeadSpace, s: Shape): Shape {
  const q = h.q, f = s.f;
  return at(h.fr, { f: (x, y, z) => f(x / q, y / q, z / q) * q, lo: scale(s.lo, q), hi: scale(s.hi, q) });
}
const headPoint = (h: HeadSpace, x: number, y: number, z: number): V3 => toWorld(h.fr, [x * h.q, y * h.q, z * h.q]);

/** A human head built in its own space, so the second head can sit tilted. */
function headAt(m: Model, h: HeadSpace, bone: number, mat: Mat): void {
  const L = (s: Shape): Shape => inHead(h, s);
  m.add(L(ellipsoid([0, 0.106, -0.008], [0.082, 0.094, 0.098])), mat, bone, { k: 0.02 });
  m.add(L(ellipsoid([0, 0.058, 0.03], [0.066, 0.088, 0.07])), mat, bone, { k: 0.03 });
  for (const s of BOTH) {
    m.add(L(cone([s * 0.06, 0.05, 0.005], [s * 0.03, -0.018, 0.068], 0.024, 0.017)), mat, bone, { k: 0.018 });
    m.add(L(ellipsoid([s * 0.056, 0.078, 0.06], [0.022, 0.016, 0.022])), mat, bone, { k: 0.016 });
    m.add(L(ellipsoid([s * 0.084, 0.072, -0.004], [0.007, 0.03, 0.019])), mat, bone, { k: 0.008 });
  }
  m.add(L(ellipsoid([0, -0.016, 0.082], [0.028, 0.024, 0.022])), mat, bone, { k: 0.018 });
  m.add(L(capsule([-0.05, 0.116, 0.086], [0.05, 0.116, 0.086], 0.0135)), mat, bone, { k: 0.02 });
  m.add(L(cone([0, 0.108, 0.095], [0, 0.062, 0.114], 0.0085, 0.0135)), mat, bone, { k: 0.011 });
  for (const s of BOTH) m.cut(L(ellipsoid([s * 0.036, 0.09, 0.101], [0.021, 0.015, 0.018])), { k: 0.012 });
}

/** A hand of any size in any frame (after `hand` in parts/body.ts). Frame: +Y down the fingers, +X palm, +Z thumb. */
function handAt(m: Model, fr: Frame, bone: number, pose: HandPose, mat: Mat, q: number): void {
  const W = (p: V3): V3 => toWorld(fr, scale(p, q));
  m.add(at({ o: W([0, 0.052, 0]), x: fr.x, y: fr.y, z: fr.z }, rbox([0, 0, 0], [0.017 * q, 0.05 * q, 0.043 * q], 0.015 * q)), mat, bone, { k: 0.016 * q });
  m.add(sphere(W([0.012, 0.04, 0.03]), 0.019 * q), mat, bone, { k: 0.01 * q });
  const curls: Record<HandPose, readonly number[]> = {
    fist: [1.45, 1.5, 1.2],
    grip: [1.1, 1.05, 0.95],
    claw: [0.5, 0.75, 0.75],
    open: [0.28, 0.32, 0.25],
  };
  const lensBase = pose === 'claw' ? 1.28 : 1;
  const zs = [0.031, 0.011, -0.01, -0.03];
  const scaleF = [0.98, 1.06, 1, 0.82];
  for (let f = 0; f < 4; f++) {
    const l = lensBase * scaleF[f]!;
    const lens = [0.04 * l, 0.028 * l, 0.022 * l];
    const splay = (f - 1.5) * (pose === 'claw' ? 0.13 : 0.03);
    const pts: V3[] = [[0.002, 0.098, zs[f]!]];
    let ang = 0;
    for (let i = 0; i < 3; i++) {
      ang += curls[pose][i]!;
      const d = norm([Math.sin(ang), Math.cos(ang), splay]);
      pts.push(add(pts[i]!, scale(d, lens[i]!)));
    }
    const r = 0.0098 * (f === 3 ? 0.88 : 1) * q;
    // A fist this size shows its knuckles.
    if (pose === 'fist') m.add(sphere(W(pts[1]!), r * 1.22), mat, bone, { k: 0.006 * q });
    for (let i = 0; i < 3; i++) m.add(cone(W(pts[i]!), W(pts[i + 1]!), r * (1 - i * 0.09), r * (0.9 - i * 0.09)), mat, bone, { k: 0.005 * q });
  }
  const tc = pose === 'open' ? 0.2 : pose === 'claw' ? 0.35 : 0.8;
  const t0: V3 = [0.01, 0.03, 0.04];
  const t1 = add(t0, [0.012 * (1 + tc), 0.03, 0.026]);
  const t2 = add(t1, [0.016 * tc + 0.004, 0.028, 0.008 - 0.012 * tc]);
  m.add(cone(W(t0), W(t1), 0.0145 * q, 0.0115 * q), mat, bone, { k: 0.008 * q });
  m.add(cone(W(t1), W(t2), 0.0112 * q, 0.0095 * q), mat, bone, { k: 0.004 * q });
}

type Lens = { kind: 'lit'; level: number } | { kind: 'shattered' } | { kind: 'overgrown'; skin: Mat };

/**
 * The Contractor's twin goggles on a head built by `headAt`. `left` is the wearer's left lens (+X in the head's frame).
 * A lit lens sits a centimetre back inside its rim, so it is a disc of light in a steel ring and not a lamp.
 */
function goggles(m: Model, h: HeadSpace, bone: number, head: Shape, frameMat: Mat, left: Lens, right: Lens): void {
  const L = (s: Shape): Shape => inHead(h, s);
  const EY = 0.092, EX = 0.04;
  // The strap first, so the housings sit on it.
  m.add(conform(head, 0.005, 0.012, L(rbox([0, EY, -0.02], [0.094, 0.016, 0.1], 0.004)), 0.003), rubber, bone, { rigid: true });
  for (const s of BOTH) {
    const lens = s > 0 ? left : right;
    const cx = s * EX;
    let housing: Shape = cut(cyl([cx, EY, 0.062], [cx, EY, 0.13], 0.0355, 0.007), cyl([cx, EY, 0.098], [cx, EY, 0.15], 0.0275, 0.002));
    if (lens.kind === 'shattered') {
      // A bite out of the rim where whatever broke the lens went in.
      housing = cut(housing, at(frameE([cx + s * 0.026, EY + 0.024, 0.132], 0, 0, s * 0.6), rbox([0, 0, 0], [0.02, 0.014, 0.022], 0.003)), 0.003);
    }
    m.add(L(housing), frameMat, bone, { rigid: true });
    m.add(L(torus([cx, EY, 0.13], [0, 0, 1], 0.0305, 0.0066)), rimMat, bone, { rigid: true });
    // A buckle block where the strap meets the housing.
    m.add(L(rbox([s * 0.078, EY, 0.07], [0.008, 0.015, 0.014], 0.004)), wornSteel, bone, { rigid: true });
    if (lens.kind === 'lit') {
      m.add(L(cyl([cx, EY, 0.09], [cx, EY, 0.1225], 0.0285, 0.002)), glow(RED, lens.level), bone, { rigid: true });
    } else if (lens.kind === 'shattered') {
      // The socket, dark and wet, with the last of the glass round its edge and one crack still carrying light.
      m.add(L(cyl([cx, EY, 0.088], [cx, EY, 0.106], 0.0285, 0.002)), pit, bone, { rigid: true });
      for (const [a, len] of [[0.5, 0.013], [2.4, 0.016], [3.7, 0.011], [5.1, 0.014]] as const) {
        const c: V3 = [cx + Math.cos(a) * 0.017, EY + Math.sin(a) * 0.017, 0.116];
        m.add(L(at(frameE(c, 0.3, 0, a), rbox([0, 0, 0], [len, 0.0065, 0.005], 0.002))), deadGlass, bone, { rigid: true });
      }
      m.paint(L(rbox([cx - s * 0.004, EY - 0.002, 0.11], [0.019, 0.0021, 0.03], 0.0008)), glow(RED, 0.55), 0.0008);
      m.paint(L(at(frameE([cx + s * 0.006, EY + 0.008, 0.11], 0, 0, 1.1), rbox([0, 0, 0], [0.012, 0.0018, 0.03], 0.0008))), glow(RED, 0.4), 0.0008);
    } else {
      // Skin has closed over the lens. The light is still on behind it, and shows through a slit.
      m.add(L(ellipsoid([cx, EY, 0.112], [0.043, 0.042, 0.03])), lens.skin, bone, { k: 0.003 });
      m.paint(L(at(frameE([cx, EY, 0.13], 0, 0, s * 0.25), rbox([0, 0, 0], [0.018, 0.0026, 0.04], 0.0008))), glow(RED, 0.34), 0.001);
    }
  }
  // The bridge over the nose.
  m.add(L(rbox([0, EY + 0.002, 0.112], [0.014, 0.009, 0.014], 0.004)), frameMat, bone, { rigid: true });
}

const socketAt = (bone: number, pos: V3, rot: readonly [number, number, number, number] = [0, 0, 0, 1]): Socket => ({ bone, pos: [pos[0], pos[1], pos[2]], rot: [rot[0], rot[1], rot[2], rot[3]] });

/** A socket whose +Y points along `out`: the way a line leaves the body there. */
function lineSocket(sk: Sk, bone: number, world: V3, out: V3): Socket {
  const y = norm(out);
  let x: V3 = cross(y, [0, 0, 1]);
  if (Math.hypot(x[0], x[1], x[2]) < 1e-4) x = [1, 0, 0];
  x = norm(x);
  return socketAt(bone, sub(world, sk.pos[bone]!), quatFromBasis(x, y, cross(x, y)));
}

// =====================================================================================================================
// 5.1 Batch 7712-Ø
// =====================================================================================================================

/**
 * Where the harness meets the lines, in metres at final size, bone-local (sump-models.md 5.1 gives the targets). `out`
 * is the way the line leaves. The baked `sockets` table is the measured truth; this is what the builder aims at.
 */
export const MISPRINT_ANCHORS = {
  cableFeed: { bone: B.neck, pos: [0, 0.03, -0.09] as V3, out: [0, 0.82, -0.57] as V3 },
  cableRepair: { bone: B.spine, pos: [0, 0.10, -0.17] as V3, out: [0, 0.8, -0.6] as V3 },
  cableTether: { bone: B.chest, pos: [0, 0.26, -0.22] as V3, out: [0, 0.6, -0.8] as V3 },
} as const;

/** Both heads, against a man's. */
const HEAD_SIZE = 1.1;

export function misprint(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const S = def.proportions.scale;
  const raw = muscle([0, 1, 0]);
  const flesh = printSkin();
  const sleeve = bled(cloth(0x141518, 0.2));
  const polymer = bled(carrierPolymer());
  const carbon = paintedMetal(0x26282c, 0.36, 0.3);
  const iron = worksSteel();

  // ---- The first print's body: a slab of a torso, a bull neck, the right arm far too big ------------------------------
  buildBody(m, sk, { mass: 1.42, skin: raw, hands: 'fist', handsL: 'claw', feet: 'none' });
  m.add(ellipsoid([0, 1.33, 0.018], [0.238, 0.2, 0.178]), raw, B.chest, { k: 0.07 });
  m.add(ellipsoid([0, 1.12, 0.05], [0.214, 0.17, 0.17]), raw, B.spine, { k: 0.07 });
  m.add(ellipsoid([0, 1.0, 0.03], [0.226, 0.13, 0.154]), raw, B.hips, { k: 0.06 });
  // A hunched upper back, flat enough between the shoulder blades to bolt a plate to.
  m.add(ellipsoid([0.01, 1.43, -0.058], [0.29, 0.17, 0.112]), raw, B.chest, { k: 0.07 });
  for (const s of BOTH) {
    m.add(at(frameE([s * 0.13, 1.57, -0.02], 0, 0, -s * 0.5), ellipsoid([0, 0, 0], [0.14, 0.07, 0.1])), raw, B.chest, { k: 0.05 });
    m.add(at(frameE([s * 0.125, 1.4, 0.122], -0.15, 0, s * 0.12), ellipsoid([0, 0, 0], [0.125, 0.1, 0.07])), raw, B.chest, { k: 0.04 });
    const { shin, foot } = sk.legBones(s);
    m.add(muscleOn(sk.pos[shin]!, sk.pos[foot]!, 0.32, [0, 0, -0.02], [0.076, 0.15, 0.08]), raw, shin, { k: 0.03 });
  }
  m.add(cone([0, 1.47, -0.012], [0, 1.64, 0.012], 0.108, 0.088), raw, B.neck, { k: 0.05 });
  {
    // The right arm: every muscle of it a size up, the forearm as thick as a thigh.
    const U = sk.pos[B.upperArmR]!, F = sk.pos[B.foreArmR]!, H = sk.pos[B.handR]!;
    m.add(ellipsoid(add(U, [-0.022, 0.006, 0]), [0.122, 0.122, 0.126]), raw, B.upperArmR, { k: 0.05 });
    m.add(muscleOn(U, F, 0.5, [0, 0, 0.024], [0.086, 0.15, 0.084]), raw, B.upperArmR, { k: 0.035 });
    m.add(muscleOn(U, F, 0.52, [-0.008, 0, -0.03], [0.083, 0.155, 0.08]), raw, B.upperArmR, { k: 0.035 });
    m.add(sphere(F, 0.072), raw, B.foreArmR, { k: 0.03 });
    m.add(muscleOn(F, H, 0.3, [-0.006, 0, 0.004], [0.088, 0.14, 0.083]), raw, B.foreArmR, { k: 0.03 });
    m.add(cone(F, H, 0.074, 0.06), raw, B.foreArmR, { k: 0.03 });
    // The fist hangs a hand lower than the wrist bone, which is what makes the arm read too long.
    const hf = handFrame(sk, -1);
    const drop = add(H, scale(hf.y, 0.045));
    m.add(cone(H, drop, 0.06, 0.056), raw, B.handR, { k: 0.02 });
    handAt(m, { ...hf, o: drop }, B.handR, 'fist', raw, 1.85);
  }
  {
    // The left arm belongs to the second print: the build it was meant to have, a little wasted.
    const U = sk.pos[B.upperArmL]!;
    m.add(ellipsoid(add(U, [0.01, -0.01, 0]), [0.092, 0.096, 0.1]), raw, B.upperArmL, { k: 0.04 });
  }

  // ---- The second print, out of register: a shoulder, a neck and a head, and one stunted arm ---------------------------
  const eN = sk.pos[E.echoNeck]!, eHd = sk.pos[E.echoHead]!;
  const eS = sk.pos[E.echoUpperArm]!, eE = sk.pos[E.echoForeArm]!, eH = sk.pos[E.echoHand]!;
  m.add(ellipsoid([0.25, 1.555, -0.04], [0.122, 0.082, 0.112]), raw, B.chest, { k: 0.05 });
  m.add(ellipsoid(add(eS, [0.01, -0.012, 0]), [0.07, 0.066, 0.072]), raw, B.chest, { k: 0.04 });
  m.add(cone(add(eN, [0, -0.035, 0]), add(eHd, [0, 0.03, 0]), 0.056, 0.047), raw, E.echoNeck, { k: 0.04 });
  // A web of flesh from the second neck to the first, low down: the two were one sheet.
  m.add(capsule([0.05, 1.56, -0.03], add(eN, [0, 0.0, -0.01]), 0.05), raw, B.chest, { k: 0.05 });
  m.add(cone(eS, eE, 0.05, 0.036), raw, E.echoUpperArm, { k: 0.03 });
  m.add(muscleOn(eS, eE, 0.42, [0, 0.014, 0.01], [0.042, 0.082, 0.044]), raw, E.echoUpperArm, { k: 0.02 });
  m.add(sphere(eE, 0.041), raw, E.echoForeArm, { k: 0.02 });
  m.add(cone(eE, eH, 0.036, 0.025), raw, E.echoForeArm, { k: 0.02 });
  m.add(muscleOn(eE, eH, 0.26, [0, 0, 0.006], [0.036, 0.07, 0.034]), raw, E.echoForeArm, { k: 0.02 });
  const echoHandFr: Frame = (() => {
    const y = norm(sub(eH, eE));
    const z = norm(sub([0, 0, 1], scale(y, y[2])));
    return { o: eH, x: cross(y, z), y, z };
  })();
  handAt(m, echoHandFr, E.echoHand, 'claw', raw, 1.33);

  // The two heads. The second leans away from the first and looks past it.
  // Both a size up on a man's: the goggles are how the player knows whose face this is, and they have to carry.
  const head: HeadSpace = { fr: frameE(sk.pos[B.head]!), q: HEAD_SIZE };
  const echo: HeadSpace = { fr: frameE(add(eHd, [0, 0.012, 0]), 0.2, 0.32, -0.36), q: HEAD_SIZE };
  headAt(m, head, B.head, raw);
  headAt(m, echo, E.echoHead, raw);
  const HP = (x: number, y: number, z: number): V3 => headPoint(head, x, y, z);
  const EP = (x: number, y: number, z: number): V3 => headPoint(echo, x, y, z);
  const HL = (sh: Shape): Shape => inHead(head, sh);
  const EL = (sh: Shape): Shape => inHead(echo, sh);
  // The first head: a heavy brow and jaw.
  m.add(HL(capsule([-0.05, 0.12, 0.084], [0.05, 0.12, 0.084], 0.018)), raw, B.head, { k: 0.02 });
  for (const s of BOTH) m.add(HL(ellipsoid([s * 0.045, -0.002, 0.056], [0.026, 0.024, 0.03])), raw, B.head, { k: 0.026 });
  // The second head: gaunt, the cheeks never filled.
  for (const s of BOTH) m.cut(EL(ellipsoid([s * 0.064, 0.034, 0.062], [0.016, 0.03, 0.03])), { k: 0.02 });
  m.add(EL(capsule([-0.046, 0.118, 0.086], [0.046, 0.118, 0.086], 0.015)), raw, E.echoHead, { k: 0.018 });

  const body = m.snapshot();

  // ---- Skin over both prints, split wherever the body outgrew it ------------------------------------------------------
  const armR = sk.pos[B.upperArmR]!;
  flayedSkin(m, body, flesh, (x, y, z) => {
    const g = seamGate(x, y);
    const open = g > 0 ? (0.012 - Math.abs(seamS(x, y, z))) * 9 * g : -1;
    let rip = ridged(x * 6.5, y * 3.6, z * 6.5, 2) - 0.56 + fbm(x * 3 + 7, y * 2.6, z * 3, 3) * 0.9 - 0.27;
    // The right shoulder and arm have burst their skin; the faces and the hands keep theirs.
    rip += sstep(0.36, 0.12, Math.hypot(x - armR[0] + 0.03, (y - armR[1] + 0.12) * 0.6, z)) * 0.2;
    // Round the root of the second arm and neck the skin never joined.
    const root = Math.hypot(x - 0.27, y - 1.565, z + 0.035);
    rip += sstep(0.05, 0.0, Math.abs(root - 0.125)) * sstep(1.6, 1.5, y) * 0.24;
    rip -= sstep(0.17, 0.1, Math.hypot(x, y - 1.71, z - 0.03)) * 0.6;
    rip -= sstep(0.17, 0.1, Math.hypot(x - 0.262, y - 1.725, z - 0.01)) * 0.6;
    return open > rip ? open : rip;
  }, (x, y, z) => 0.004 + 0.008 * sstep(-0.003, 0.003, seamS(x, y, z)) * seamGate(x, y));
  // The seam itself: open, wet and red.
  m.paint({
    f: (x, y, z) => {
      const g = seamGate(x, y);
      return g > 0.5 ? Math.abs(seamS(x, y, z)) - 0.012 : 0.05;
    },
    lo: [-0.36, 0.9, -0.4], hi: [0.36, 1.7, 0.4],
  }, wetRaw, 0.004);

  // The mouths, cut after the skin so they stay open through it. The first head has no lips left: the teeth are bared
  // to the gum. The second head's mouth never finished closing.
  m.paint(HL(ellipsoid([0, 0.03, 0.088], [0.041, 0.023, 0.03])), gum, 0.01);
  m.cut(HL(ellipsoid([0, 0.03, 0.106], [0.035, 0.0175, 0.024])), { k: 0.004, mat: pit });
  // Two bars of teeth, clenched, with the gaps between them scored in.
  m.add(HL(rbox([0, 0.0388, 0.0935], [0.0285, 0.0082, 0.009], 0.004)), boneMat, B.head, { rigid: true });
  m.add(HL(rbox([0, 0.0212, 0.0925], [0.0265, 0.0078, 0.009], 0.004)), boneMat, B.head, { rigid: true });
  // `rows` counts its copies from the origin, so the row is authored there and moved into place.
  m.paint(HL(at(frameE([-0.0235, 0, 0]), rows(rbox([0, 0.03, 0.1], [0.0013, 0.019, 0.014], 0.0005), 0, 0.0094, 6))), gum, 0.0006);
  m.paint(HL(rbox([0, 0.03, 0.1], [0.03, 0.0012, 0.014], 0.0005)), pit, 0.0006);
  m.paint(EL(ellipsoid([0.004, 0.016, 0.09], [0.031, 0.04, 0.034])), gum, 0.012);
  m.cut(EL(ellipsoid([0.004, 0.014, 0.102], [0.023, 0.034, 0.03])), { k: 0.006, mat: pit });
  m.add(EL(rbox([0.004, 0.041, 0.09], [0.019, 0.0072, 0.008], 0.0035)), boneMat, E.echoHead, { rigid: true });
  m.paint(EL(at(frameE([-0.0095, 0, 0]), rows(rbox([0, 0.04, 0.097], [0.0013, 0.012, 0.014], 0.0005), 0, 0.009, 4))), gum, 0.0006);

  const skinned = m.snapshot();

  // ---- Staples: heavy black wire across the seam, front, back and over the shoulder -----------------------------------
  {
    const stapleAt = (c: V3, across: V3, n: V3, boneId: number): void => {
      const tan = norm(sub(across, scale(n, dot(across, n))));
      const ends = [-1, 1].map(sg => {
        const p = add(c, scale(tan, sg * 0.036));
        return land(skinned, add(p, scale(n, 0.07)), scale(n, -1), 0.14);
      });
      const a = add(ends[0]!, scale(n, 0.0075)), b = add(ends[1]!, scale(n, 0.0075));
      m.add(capsule(a, b, 0.0088), stapleMat, boneId, { rigid: true });
      m.add(capsule(a, add(ends[0]!, scale(n, -0.012)), 0.0088), stapleMat, boneId, { rigid: true });
      m.add(capsule(b, add(ends[1]!, scale(n, -0.012)), 0.0088), stapleMat, boneId, { rigid: true });
    };
    const across: V3 = [SN[0], SN[1], 0];
    for (const front of [1, -1]) {
      for (let t = 0.075; t < SEAM_L - 0.09; t += 0.058) {
        const [lx, ly] = seamPoint(t);
        let p = land(skinned, [lx, ly, front * 0.6], [0, 0, -front]);
        const w = seamWobble(ly, p[2]);
        p = land(skinned, [lx - SN[0] * w, ly - SN[1] * w, front * 0.6], [0, 0, -front]);
        // Each one a little crooked: they were put in by a machine that could not see.
        const skew = noise(t * 31, front * 3, 1.5) * 0.5;
        const dir: V3 = [across[0] + SD[0] * skew, across[1] + SD[1] * skew, 0];
        stapleAt(p, dir, normalAt(skinned, p), p[1] > 1.25 ? B.chest : p[1] > 1.08 ? B.spine : B.hips);
      }
    }
    // Over the top, between the two necks.
    for (const z of [-0.07, -0.01, 0.05]) {
      let x = SEAM_A[0] - 0.012;
      let p: V3 = [x, 1.6, z];
      for (let i = 0; i < 3; i++) {
        p = land(skinned, [x, 1.95, z], [0, -1, 0]);
        x = SEAM_A[0] + ((p[1] - SEAM_A[1]) * SD[0]) / SD[1] - seamWobble(p[1], z) / SN[0];
      }
      stapleAt(p, [1, 0, noise(z * 40, 2, 2) * 0.5], normalAt(skinned, p), B.chest);
    }
  }

  // ---- The Contractor's kit, outgrown ----------------------------------------------------------------------------------
  // Trousers, torn; the left sleeve from the elbow down; rags under the carrier.
  const carrierMain = inter(rbox([0, 1.33, 0.14], [0.205, 0.158, 0.2], 0.04), seamSide(-1, 0.04), 0.004);
  const carrierEcho = inter(rbox([0.05, 1.32, 0.14], [0.205, 0.158, 0.2], 0.04), seamSide(1, 0.04), 0.004);
  {
    const FL = sk.pos[B.foreArmL]!, HL = sk.pos[B.handL]!, UL = sk.pos[B.upperArmL]!;
    const foreSleeve = capsule(mix(UL, FL, 0.72), mix(FL, HL, 0.9), 0.12).f;
    const handOut = sphere(add(HL, [0.02, -0.06, 0.01]), 0.115).f;
    const underPlate = [carrierMain.f, carrierEcho.f];
    // The right sleeve tore off at the elbow and its last turn is still round the joint, cutting in.
    const cuffR = sphere(sk.on(B.foreArmR, B.handR, 0.07), 0.128).f;
    garment(m, skinned, sleeve, (x, y, z) => {
      const rag = fbm(x * 11, y * 11, z * 11, 3);
      const hole = fbm(x * 5 + 3, y * 3.2, z * 5, 3) + (ridged(x * 9, y * 4, z * 9, 2) - 0.5) * 0.35 - 0.33;
      // Trousers to a ragged waist, split most over the right thigh where the first print outgrew them.
      // The arms hang beside the hips: the cloth stops short of them.
      const waist = Math.max(y - (1.07 + rag * 0.035), Math.abs(x) - 0.315);
      const thigh = sstep(0.0, -0.16, x) * sstep(0.56, 0.7, y) * sstep(0.98, 0.84, y) * 0.16;
      let d = Math.max(waist, (hole + thigh) * 0.09);
      // The sleeve below the left elbow, frayed where the rest tore away.
      const sl = Math.max(foreSleeve(x, y, z) + rag * 0.05, -handOut(x, y, z));
      if (sl < d) d = sl;
      const cr = cuffR(x, y, z) + rag * 0.05;
      if (cr < d) d = cr;
      // What is left of the shirt lives under the plates and hangs out round their edges.
      for (const f of underPlate) {
        const u = f(x, y, z) - 0.014 + rag * 0.045;
        if (u < d) d = u;
      }
      // Nothing lies in the seam: the staples go through skin.
      const g = seamGate(x, y);
      if (g > 0) d = Math.max(d, (0.05 - Math.abs(seamS(x, y, z))) * g);
      return d;
    }, 0.011, 1.1, 7);
  }
  const clothed = m.snapshot();

  // The plate carrier, split along the seam. Each half rides its own print, so they no longer line up.
  const front = conform(skinned, 0.034, 0.02, carrierMain, 0.005);
  m.add(front, polymer, B.chest, { rigid: true });
  const frontEcho = conform(skinned, 0.04, 0.02, carrierEcho, 0.005);
  m.add(frontEcho, polymer, B.chest, { rigid: true });
  groove(m, front, lineH(1.345, -0.21, 0.1, 0.12));
  groove(m, front, lineH(1.25, -0.21, 0.1, 0.12));
  groove(m, front, lineV(-0.13, 1.25, 1.345, 0.12));
  // The same panel lines as the other half, a hand higher and to the side: nothing meets across the seam.
  groove(m, frontEcho, lineH(1.305, -0.1, 0.27, 0.12));
  groove(m, frontEcho, lineV(0.15, 1.17, 1.305, 0.12));
  // The batch stencil, and the same stencil again a finger's width off.
  stencilText(m, '7712-Ø', -0.192, 1.364, 0.0049, 0.0066, 0.0031, ghostInk, 0.03);
  stencilText(m, '7712-Ø', -0.2, 1.357, 0.0049, 0.0066, 0.0031, stencilInk, 0.03);
  // A printer's register mark on the second half, and its twin where the first print put it.
  for (const [cx, cy, ink] of [[0.136, 1.236, ghostInk], [0.122, 1.222, stencilInk]] as const) {
    m.paint(inter(shell2(cx, cy, 0.017, 0.0028), frontOnly, 0), ink, 0.001);
    m.paint(inkStroke(cx - 0.027, cy, cx + 0.027, cy, 0.0022, 0.03), ink, 0.001);
    m.paint(inkStroke(cx, cy - 0.027, cx, cy + 0.027, 0.0022, 0.03), ink, 0.001);
  }
  for (const s of BOTH) {
    kneePad(m, skinned, sk, s, carbon, 1.18);
    shinGuard(m, skinned, sk, s, polymer);
    boot(m, sk, s, leather(0x18191c), { height: 0.27 });
    // The stock boot's toe cap is bright steel; his are blacked.
    const fx = sk.pos[sk.legBones(s).foot]![0];
    m.paint(ellipsoid([fx + s * 0.005, 0.066, 0.158], [0.054, 0.04, 0.054]), iron, 0.004);
  }
  {
    // The left bracer and its wrist computer, still strapped on. The screen is dead but for one line.
    const F = sk.pos[B.foreArmL]!, H = sk.pos[B.handL]!;
    const mid = mix(F, H, 0.56);
    m.add(conform(clothed, 0.012, 0.015, at(frameY(mid, sub(H, F)), rbox([0, 0, 0], [0.1, 0.085, 0.1], 0.006)), 0.004), carbon, B.foreArmL, { rigid: true });
    const wrist = add(land(clothed, add(mix(F, H, 0.6), [0.3, 0, 0]), [-1, 0, 0], 0.4), [0.014, 0, 0]);
    m.add(rbox(wrist, [0.014, 0.036, 0.03], 0.005), paintedMetal(0x15171a, 0.4, 0.4), B.foreArmL, { rigid: true });
    m.add(rbox(add(wrist, [0.0142, 0.006, 0]), [0.002, 0.0026, 0.02], 0.001), glow(RED, 0.3), B.foreArmL, { rigid: true, detail: true });
  }

  // ---- The harness: what the three lines hold on to --------------------------------------------------------------------
  const armored = m.snapshot();
  const anchor = (k: keyof typeof MISPRINT_ANCHORS): V3 => add(sk.pos[MISPRINT_ANCHORS[k].bone]!, scale(MISPRINT_ANCHORS[k].pos, 1 / S));

  // TETHER: a chamfered plate bolted between the shoulder blades, two cheeks, a pin, and a ring as thick as a thumb.
  const tetherOut = norm(MISPRINT_ANCHORS.cableTether.out);
  const plateC: V3 = [0, 1.425, -0.15];
  const plateMask = inter(rbox(plateC, [0.105, 0.078, 0.14], 0.012), at(frameE(plateC, 0, 0, Math.PI / 4), rbox([0, 0, 0], [0.112, 0.112, 0.14], 0.01)), 0.004);
  const tetherPlate = conform(skinned, 0.015, 0.024, plateMask, 0.006);
  m.add(tetherPlate, iron, B.chest, { rigid: true });
  // The flesh round it is raw where the bolts go in.
  m.paint(conform(skinned, 0.0, 0.03, rbox(plateC, [0.125, 0.098, 0.14], 0.03), 0.004), wetRaw, 0.012);
  const plated = m.snapshot();
  for (const [bx, by] of [[-0.082, 0.03], [0.082, 0.03], [-0.082, -0.03], [0.082, -0.03], [-0.035, 0.058], [0.035, 0.058], [-0.035, -0.058], [0.035, -0.058]] as const) {
    const q = land(plated, [bx, plateC[1] + by, -0.6], [0, 0, 1]);
    m.add(hexBolt(add(q, [0, 0, -0.004]), [0, 0, -1], 0.0125, 0.008), wornSteel, B.chest, { rigid: true });
  }
  const hinge = add(land(plated, [0, 1.418, -0.6], [0, 0, 1]), [0, 0, -0.02]);
  for (const s of BOTH) m.add(rbox(add(hinge, [s * 0.033, 0, 0.008]), [0.011, 0.026, 0.026], 0.005), iron, B.chest, { rigid: true });
  m.add(cyl(add(hinge, [-0.05, 0, 0]), add(hinge, [0.05, 0, 0]), 0.0105, 0.003), wornSteel, B.chest, { rigid: true });
  const RING = 0.042;
  const ringC = add(hinge, scale(tetherOut, RING));
  m.add(torus(ringC, cross([1, 0, 0], tetherOut), RING, 0.0125), wornSteel, B.chest, { rigid: true });
  const tetherAt = add(hinge, scale(tetherOut, RING * 2 - 0.012));

  // The yokes: a steel band over each shoulder from the plate to a bolted tab on the collarbone.
  for (const s of BOTH) {
    const x = s * 0.108;
    const C: V3 = [x, 1.36, -0.01];
    const pts: V3[] = [];
    const dirs: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (-1.02 + (i / 8) * 1.98) * 1.2;
      const dir: V3 = [0, Math.cos(a), Math.sin(a)];
      const hit = land(armored, add(C, scale(dir, 0.6)), scale(dir, -1), 0.6);
      pts.push(add(hit, scale(dir, 0.011)));
      dirs.push(dir);
    }
    m.add(band(spline(pts, 30), 0.052, 0.019, dirs[0]!), iron, B.chest, { rigid: true });
    const tab = pts[pts.length - 1]!;
    m.add(rbox(add(tab, [0, -0.008, 0.004]), [0.04, 0.03, 0.013], 0.006), iron, B.chest, { rigid: true });
    for (const bx of [-0.021, 0.021]) m.add(hexBolt(add(tab, [bx, -0.008, 0.018]), [0, 0, 1], 0.0105, 0.007), wornSteel, B.chest, { rigid: true });
    // Rivets along the band.
    for (const i of [2, 3, 5, 6]) m.add(sphere(add(pts[i]!, scale(dirs[i]!, 0.011)), 0.0075), wornSteel, B.chest, { rigid: true, detail: true });
  }

  // FEED: a flanged steel port sunk in the nape, big enough for a hose as thick as its neck.
  const feedAt = anchor('cableFeed');
  const feedOut = norm(MISPRINT_ANCHORS.cableFeed.out);
  {
    const up = (d: number): V3 => add(feedAt, scale(feedOut, d));
    // Sore, swollen flesh where the steel goes in.
    m.add(displace(torus(up(-0.03), feedOut, 0.088, 0.03), (x, y, z) => fbm(x * 16, y * 16, z * 16, 2) * 0.008, 0.008), wetRaw, B.neck, { k: 0.02 });
    m.add(cut(cyl(up(-0.03), up(0.098), 0.084, 0.006), cyl(up(-0.004), up(0.13), 0.0655, 0.002)), iron, B.neck, { rigid: true });
    m.add(torus(up(0.098), feedOut, 0.0745, 0.0115), wornSteel, B.neck, { rigid: true });
    m.add(torus(up(0.03), feedOut, 0.088, 0.013), iron, B.neck, { rigid: true });
    // Two clamp bands, and the latch dogs that hold the hose in.
    m.add(torus(up(0.064), feedOut, 0.0855, 0.006), wornSteel, B.neck, { rigid: true });
    m.add(cyl(up(-0.012), up(0.0), 0.0655, 0.002), pit, B.neck, { rigid: true });
    const fx: V3 = [1, 0, 0], fz = cross(fx, feedOut);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.39;
      const r = add(scale(fx, Math.cos(a) * 0.09), scale(fz, Math.sin(a) * 0.09));
      m.add(hexBolt(add(up(0.044), r), feedOut, 0.0105, 0.0075), wornSteel, B.neck, { rigid: true });
    }
  }

  // REPAIR: a manifold block on the small of the back, six ferrules for six filaments, and old stitching round it.
  const repairOut = norm(MISPRINT_ANCHORS.cableRepair.out);
  let repairAt: V3;
  {
    const zs = land(skinned, [0, 1.125, -0.6], [0, 0, 1])[2];
    const c: V3 = [0, 1.122, zs - 0.012];
    m.add(rbox(c, [0.088, 0.046, 0.03], 0.012), iron, B.spine, { rigid: true });
    m.add(rbox(add(c, [0, 0.004, -0.028]), [0.07, 0.026, 0.008], 0.004), wornSteel, B.spine, { rigid: true });
    m.paint(conform(skinned, 0.0, 0.03, rbox(c, [0.108, 0.064, 0.1], 0.03), 0.004), wetRaw, 0.012);
    for (const [bx, by] of [[-0.07, 0.028], [0.07, 0.028], [-0.07, -0.028], [0.07, -0.028]] as const) {
      m.add(hexBolt(add(c, [bx, by, -0.031]), [0, 0, -1], 0.011, 0.007), wornSteel, B.spine, { rigid: true });
    }
    const top = add(c, [0, 0.044, -0.008]);
    for (let i = 0; i < 6; i++) {
      const p = add(top, [(i % 3 - 1) * 0.034, 0, i < 3 ? 0.012 : -0.012]);
      m.add(cyl(add(p, scale(repairOut, -0.008)), add(p, scale(repairOut, 0.026)), 0.0115, 0.003), wornSteel, B.spine, { rigid: true });
      m.cut(cyl(add(p, scale(repairOut, 0.014)), add(p, scale(repairOut, 0.04)), 0.0058, 0.001), { detail: true, mat: pit });
    }
    repairAt = add(top, scale(repairOut, 0.022));
    // A ribbed conduit up the spine to the shackle plate: the three lines are one machine.
    m.add(tube(spline([add(c, [0.05, 0.04, -0.012]), [0.062, 1.24, zs - 0.012], [0.05, 1.32, -0.158], [0.04, 1.36, -0.16]], 16), 0.014, { ribs: 90, ribDepth: 0.0028 }), rubber, B.chest);
  }

  // The hip hoop, with a ring at each side for the rigging crew's hooks.
  {
    m.add(padOn(clothed, 0.019, rbox([0, 1.0, 0], [0.264, 0.03, 0.23], 0.006), 0.004), iron, B.hips, { rigid: true });
    const hooped = m.snapshot();
    const fr = land(hooped, [0.02, 1.0, 0.6], [0, 0, -1]);
    m.add(rbox(add(fr, [0, 0, 0.004]), [0.05, 0.04, 0.012], 0.006), iron, B.hips, { rigid: true });
    for (const [bx, by] of [[-0.033, 0.024], [0.033, 0.024], [-0.033, -0.024], [0.033, -0.024]] as const) {
      m.add(hexBolt(add(fr, [bx, by, 0.017]), [0, 0, 1], 0.0095, 0.006), wornSteel, B.hips, { rigid: true });
    }
    for (const s of BOTH) {
      // Keep the rings in front of the ram at full extension.
      const p = leave(hooped, [s * 0.149, 1.0, 0.04], [0, 0, 1]);
      m.add(rbox(add(p, [0, 0, 0.008]), [0.016, 0.026, 0.024], 0.006), iron, B.hips, { rigid: true });
      m.add(torus(add(p, [0, -0.038, 0.026]), [0, 0, 1], 0.03, 0.0098), wornSteel, B.hips, { rigid: true });
      for (const bz of [-0.05, 0.05]) m.add(hexBolt(add(leave(hooped, [s * 0.1, 1.0, bz], [s, 0, 0]), [s * 0.004, 0, 0]), [s, 0, 0], 0.0095, 0.006), wornSteel, B.hips, { rigid: true });
    }
  }

  // ---- The goggles, and what is left of the helmet ---------------------------------------------------------------------
  {
    const heads = m.snapshot();
    // The first head: its right lens blazes, the left is a broken socket.
    goggles(m, head, B.head, heads, carbon, { kind: 'shattered' }, { kind: 'lit', level: 1 });
    // The second head: one dim lens on the outside, the inner one grown over.
    goggles(m, echo, E.echoHead, heads, carbon, { kind: 'lit', level: 0.2 }, { kind: 'overgrown', skin: flesh });
    // A quarter of the helmet shell, split and pushed back over the right of the skull by a head that kept growing.
    const L = HL;
    const dome = cut(ellipsoid([-0.004, 0.124, -0.014], [0.108, 0.108, 0.124]), ellipsoid([-0.004, 0.122, -0.014], [0.093, 0.094, 0.109]));
    const keep: Shape = {
      f: (x, y, z) => {
        const n = fbm(x * 26, y * 26, z * 26, 2);
        return Math.max(x - 0.012 + n * 0.03, z - 0.05 - x * 0.5 + n * 0.02, 0.066 - y + n * 0.012);
      },
      lo: [-0.2, 0, -0.2], hi: [0.2, 0.3, 0.2],
    };
    const shellPiece = L(inter(dome, keep, 0.003));
    m.add(shellPiece, bled(paintedMetal(0x4a4e55, 0.5, 0.7), 0), B.head, { rigid: true });
    // The Bureau's stripe over the crown, dead paint now.
    m.paint(inter(L(rbox([-0.03, 0.2, -0.03], [0.007, 0.07, 0.16], 0.002)), shellPiece), { albedo: [0.5, 0.07, 0.06], rough: 0.55, detail: DETAIL_METAL, wear: 0.5 }, 0.0015);
  }

  // ---- Tallow: it was hauled out of the vat and never cleaned -----------------------------------------------------------
  {
    const blobs: readonly (readonly [V3, V3, number])[] = [
      [[0.3, 1.63, -0.07], [0.05, 0.03, 0.05], E.echoUpperArm],
      [[-0.2, 1.6, -0.06], [0.06, 0.028, 0.055], B.chest],
      [[0.19, 1.59, -0.1], [0.04, 0.03, 0.04], B.chest],
      [[-0.3, 1.5, -0.07], [0.04, 0.05, 0.04], B.upperArmR],
    ];
    for (const [c, r, boneId] of blobs) {
      m.add(displace(ellipsoid(c, r), (x, y, z) => fbm(x * 34, y * 34, z * 34, 2) * 0.009, 0.007), tallow, boneId, { k: 0.016 });
    }
    // Runs of it, set hard part-way down the back.
    for (const [x, y0, len] of [[-0.21, 1.57, 0.13], [-0.16, 1.58, 0.07], [0.2, 1.57, 0.1]] as const) {
      const a = land(armored, [x, y0, -0.6], [0, 0, 1]);
      const b = land(armored, [x + 0.006, y0 - len, -0.6], [0, 0, 1]);
      m.add(cone(add(a, [0, 0, 0.004]), add(b, [0, 0, 0.002]), 0.014, 0.0075), tallow, B.chest, { k: 0.008 });
    }
  }

  // The press tore free on the first print's side. Five surplus ribs have grown around
  // its guide rail. Keep this assembly behind the swinging right deltoid and clear of the feed.
  const hubs: V3[] = [];
  for (let i = 0; i < 5; i++) {
    const x = -0.135 - i * 0.038, h = 1.61 - i * 0.025;
    const root: V3 = [x, h - 0.065, -0.087];
    const hub: V3 = [x - 0.065 - 0.05 * i, h + 0.17 - 0.021 * i, -0.137];
    const tip: V3 = [hub[0] - 0.03 - 0.041 * i, hub[1] + 0.17 - i * 0.054, 0.045 + i * 0.025];
    hubs.push(hub);
    m.add(cone(root, hub, 0.077 - i * 0.005, 0.043), wetRaw, B.chest, { k: 0.022 });
    m.add(tube(spline([root, hub, add(mix(hub, tip, 0.55), [-0.01, 0.043, -0.025]), tip], 14),
      t => 0.004 + 0.045 * (1 - t * t)), boneMat, B.chest, { rigid: true });
    m.add(cyl(add(hub, [0, 0, -0.075]), add(hub, [0, 0, 0.065]), 0.054, 0.009), iron, B.chest, { rigid: true });
    m.add(hexBolt(add(hub, [0, 0, 0.07]), [0, 0, 1], 0.031, 0.016), wornSteel, B.chest, { rigid: true });
  }
  m.add(tube(spline(hubs, 10), 0.038), carbon, B.chest, { rigid: true });
  m.add(tube(spline([hubs[4]!, [-0.52, 1.38, -0.22], [-0.31, 1.21, -0.215], [-0.14, 1.39, -0.13]], 18),
    0.022, { ribs: 46, ribDepth: 0.004 }), iron, B.chest, { rigid: true });

  // The muscle has burst through a hydraulic ram. Bands, piston and knuckles rotate on
  // their respective side of the wrist, so a strike can still curl the hand.
  const F = sk.pos[B.foreArmR]!, H = sk.pos[B.handR]!;
  const axis = norm(sub(H, F));
  const ram = (t: number, x = 0, z = 0) => add(mix(F, H, t), [x, 0, z]);
  m.add(cone(ram(0.27, -0.058), ram(0.78, -0.048), 0.135, 0.095), wetRaw, B.foreArmR, { k: 0.026 });
  for (const t of [0.23, 0.8]) {
    m.add(cyl(ram(t - 0.084, -0.063), ram(t + 0.084, -0.063), 0.168 - 0.055 * t, 0.011), iron, B.foreArmR, { rigid: true });
    m.add(torus(ram(t, -0.063), axis, 0.163 - 0.055 * t, 0.011), wornSteel, B.foreArmR, { rigid: true });
  }
  for (const z of [-0.09, 0, 0.09]) {
    const a = ram(0.16, z ? -0.179 : -0.217, z), b = ram(0.89, z ? -0.143 : -0.191, z * 0.8);
    m.add(cyl(a, b, 0.023, 0.005), steel, B.foreArmR, { rigid: true });
    m.add(cyl(a, mix(a, b, 0.44), 0.038, 0.006), carbon, B.foreArmR, { rigid: true });
  }
  const hf = handFrame(sk, -1);
  for (let i = -1; i <= 1; i++) {
    const knuckle = (x: number, y: number): V3 => toWorld(hf, [x, y, i * 0.067]);
    m.add(cone(knuckle(-0.018, 0.04), knuckle(-0.042, 0.21), 0.056, 0.042), flesh, B.handR, { k: 0.012 });
    m.add(tube(spline([knuckle(-0.042, 0.19), knuckle(-0.032, 0.28), knuckle(0.043, 0.34 - Math.abs(i) * 0.032)], 10),
      t => 0.037 - 0.033 * t), boneMat, B.handR, { rigid: true });
  }

  // The split in the carrier has a second set of jaws. Stagger the two rows along
  // the diagonal seam, so they interlock instead of forming a zipper.
  for (const side of BOTH) {
    for (let i = 0; i < 7; i++) {
      const t = 0.095 + i * 0.057 + side * 0.012;
      const [x, y] = seamPoint(t);
      const offset = (d: number, z: number): V3 => [x + side * SN[0] * d, y + side * SN[1] * d, z];
      const root = land(armored, offset(0.059, 0.5), [0, 0, -1]);
      const bn = y < 1.23 ? B.spine : B.chest;
      const gum = offset(0.052, root[2] + 0.023);
      m.add(cone(add(root, [0, 0, -0.026]), gum, 0.041, 0.031), wetRaw, bn, { k: 0.015 });
      m.add(tube(spline([gum, offset(0.037, gum[2] + 0.034), offset(i % 3 ? 0.007 : -0.014, gum[2] + 0.05)], 7),
        t => 0.018 - t * 0.015), boneMat, bn, { rigid: true });
    }
  }
  // The failed head has no chin. Two rows of rooting teeth hang below the goggles.
  m.add(EL(ellipsoid([0, -0.02, 0.065], [0.064, 0.093, 0.051])), wetRaw, E.echoHead, { rigid: true });
  m.cut(EL(ellipsoid([0, -0.021, 0.106], [0.045, 0.072, 0.053])), { mat: { albedo: [0.06, 0.01, 0.018], rough: 0.18, detail: DETAIL_SKIN } });
  for (let i = -2; i <= 2; i++) for (const side of BOTH) {
    const y = -0.021 + side * (0.064 - 0.005 * Math.abs(i));
    m.add(EL(cone([i * 0.015, y, 0.087], [i * 0.014, y - side * (i % 2 ? 0.043 : 0.029), 0.11], 0.01, 0.003)),
      boneMat, E.echoHead, { rigid: true });
  }

  // ---- Sockets ---------------------------------------------------------------------------------------------------------
  const sockets = standardSockets(sk);
  // The fist, not a grip: where a swing lands.
  {
    const hf = handFrame(sk, -1);
    sockets.handR = { ...sockets.handR!, pos: scale(hf.y, 0.045 + 0.075 * 1.85) };
  }
  sockets.cableFeed = lineSocket(sk, B.neck, feedAt, feedOut);
  sockets.cableRepair = lineSocket(sk, B.spine, repairAt, repairOut);
  sockets.cableTether = lineSocket(sk, B.chest, tetherAt, tetherOut);
  sockets.goggles = socketAt(B.head, sub(HP(0, 0.092, 0.128), sk.pos[B.head]!));
  // The one lens that is fully lit: where the flare and the flicker go.
  sockets.gogglesLit = socketAt(B.head, sub(HP(-0.04, 0.092, 0.128), sk.pos[B.head]!));
  // The second head's sockets face the way it does: +Z out of the lens.
  const echoRot = quatFromBasis(echo.fr.x, echo.fr.y, echo.fr.z);
  sockets.echoGoggles = socketAt(E.echoHead, sub(EP(0, 0.092, 0.128), eHd), echoRot);
  sockets.echoEye = socketAt(E.echoHead, sub(EP(0.04, 0.092, 0.128), eHd), echoRot);
  sockets.echoHead = socketAt(E.echoHead, [0, 0, 0], echoRot);
  sockets.echoHand = socketAt(E.echoHand, add(scale(echoHandFr.x, 0.02), scale(echoHandFr.y, 0.08)));
  // Three points down the seam, front of the body, for the blood.
  for (const [name, t] of [['seamTop', 0.14], ['seamMid', 0.36], ['seamLow', 0.56]] as const) {
    const [lx, ly] = seamPoint(t);
    const p = land(skinned, [lx, ly, 0.6], [0, 0, -1]);
    const b = ly > 1.25 ? B.chest : ly > 1.08 ? B.spine : B.hips;
    sockets[name] = socketAt(b, sub(p, sk.pos[b]!));
  }
  return sockets;
}
