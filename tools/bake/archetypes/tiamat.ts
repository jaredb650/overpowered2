/**
 * TIAMAT — Council Annihilation Engine (`tools/bake/archetypes/tiamat.ts`).
 *
 * A hulking Council war engine, about a head taller than a Juggernaut (scale 1.94, bulk 1.9, reach 1.12: head top about
 * 3.5 m, 2.4 m across the pauldrons). Battle-scarred gunmetal under distressed crimson war-stripes. What makes his outline:
 *   - **massive dome pauldrons** in three tiers, each a piece of one sphere centred on the shoulder joint, so they turn with
 *     the arm and never leave their own outline; three horn-spikes curve up out of the right one;
 *   - a barrel chest with a slatted furnace grille glowing in the sternum, a bolted war-belt, layered tassets, and a
 *     tattered red tabard front and back;
 *   - a furnace pack: glowing slatted vent on its rear face, twin canted exhaust stacks that rise above the shoulders, the
 *     rotary ammo drum on its right side, and the howitzer's hinge bracket and stow rest on its left;
 *   - thick plated thighs, pointed diamond knee-guards, wide overlapping greaves that flare down into bolted stompers with
 *     segmented toe caps and heel spurs;
 *   - a small horned skull helm: red eyes in deep sockets, three stripes over the dome, four tusks round the ventilator;
 *   - **no right forearm**: the right arm ends past the armoured elbow in a rotary-weapon coupling cuff that runs straight
 *     down the forearm bone, and the three-barrel rotary cannon is fitted to it at run time (`src/allies/tiamat/model.ts`).
 *
 * Fitted at run time, on bones: the folding howitzer and the belt's drum port on `chest`, the rotary cannon on `foreArmR`,
 * the four-talon power claw on `handL`. `TIAMAT_MOUNTS` below is where the sculpt expects them; keep the two files in step.
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import type { Mat, Model } from '../model';
import {
  add, at, cone, cut, cyl, displace, ellipsoid, fbm, frameE, frameY, frameZ, frustum, inter, mix, noise, norm, rbox, scale,
  shell, sphere, spline, sstep, sub, torus, tube, type Fn, type Shape, type V3,
} from '../sdf';
import { headP, hood, hosePath } from '../parts/gear';
import { bone, cloth, darkSteel, glow, hexc, paintedMetal, rubber, rust, steel } from '../parts/materials';
import { B, type Side, type Sk } from '../parts/skeleton';
import { clothedBody } from './soldiers';

const BOTH: readonly Side[] = [1, -1];

/**
 * Where the run-time gear meets the sculpt, at modelling scale (multiply by the archetype's scale for metres). The rig in
 * `src/allies/tiamat/model.ts` repeats these numbers; re-bake and re-check both if either moves.
 *   - `cuffEnd`: how far down the right forearm bone (-Y from the elbow) the coupling flange ends.
 *   - `drumPort`: the mouth of the feed chute on the ammo drum, where the belt goes in.
 *   - `howitzerHinge`: the middle of the pin that stands out of the pack's left shoulder. The howitzer's swing arm turns on it.
 *   - `chestFurnace`, `backFurnace`: the floor of each furnace recess (centre, half width, half height), behind the slats.
 *   - `stacks`: each exhaust stack's foot and lip (left one; the right is its mirror), and the part of its length that glows.
 */
export const TIAMAT_MOUNTS = {
  cuffEnd: 0.150,
  drumPort: [-0.5, 1.045, -0.27] as V3,
  howitzerHinge: [0.37, 1.56, -0.32] as V3,
  chestFurnace: { c: [0, 1.3, 0.207] as V3, w: 0.104, h: 0.056 },
  backFurnace: { c: [0, 1.33, -0.407] as V3, w: 0.088, h: 0.098 },
  stacks: { foot: [0.115, 1.52, -0.31] as V3, lip: [0.16, 1.93, -0.36] as V3, glow: [0.5, 0.8] as const, coreR: 0.046 },
} as const;

/**
 * A box whose X and Z half-sizes change along Y: `(1 + tx)` of `h` at the top, `(1 - tx)` at the bottom. Armour that
 * tapers like a limb does, where a plain box reads as a crate. Authored round the origin; place it with `at`.
 */
function taperBox(h: V3, tx: number, tz: number, r = 0.012): Shape {
  const [hx, hy, hz] = h;
  const mx = hx * (1 + Math.abs(tx)), mz = hz * (1 + Math.abs(tz));
  const by = hy - r;
  return {
    f: (x, y, z) => {
      const t = y / hy;
      const tc = t < -1 ? -1 : t > 1 ? 1 : t;
      const qx = Math.abs(x) - (hx * (1 + tx * tc) - r), qy = Math.abs(y) - by, qz = Math.abs(z) - (hz * (1 + tz * tc) - r);
      const ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, oz = qz > 0 ? qz : 0;
      const mm = qx > qy ? (qx > qz ? qx : qz) : qy > qz ? qy : qz;
      // The sloped faces shorten the true distance a little; 0.9 keeps the field from overshooting.
      return (Math.sqrt(ox * ox + oy * oy + oz * oz) + (mm < 0 ? mm : 0) - r) * 0.9;
    },
    lo: [-mx, -hy, -mz],
    hi: [mx, hy, mz],
  };
}

/** A flat blade: a cone from `a` to `b` squeezed between two faces `thick` apart, broad side facing `face`. */
function blade(a: V3, b: V3, r1: number, r2: number, face: V3, thick: number): Shape {
  const mid = mix(a, b, 0.5);
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const slab = at(frameZ(mid, face, sub(b, a)), rbox([0, 0, 0], [Math.max(r1, r2) + 0.02, L / 2 + 0.03, thick / 2], thick * 0.3));
  return inter(cone(a, b, r1, r2), slab, 0.004);
}

/**
 * A pointed diamond boss, authored round the origin: a rhombus `2 hw` wide and `2 hh` tall in XY whose faces rise to a
 * point `hz` out along +Z, on a slab `back` thick behind it.
 */
function diamondBoss(hw: number, hh: number, hz: number, back: number): Shape {
  const k = 1 / Math.hypot(1 / hw, 1 / hh, 1 / hz);
  return {
    f: (x, y, z) => {
      const p = (Math.abs(x) / hw + Math.abs(y) / hh + (z > 0 ? z : 0) / hz - 1) * k;
      const b = -z - back;
      return (p > b ? p : b) - 0.004;
    },
    lo: [-hw, -hh, -back],
    hi: [hw, hh, hz],
  };
}

/** The outline of a lozenge `2 hw` by `2 hh` in XY, `t` wide, for painting a mark. */
function lozengeRing(hw: number, hh: number, t: number): Shape {
  const k = 1 / Math.hypot(1 / hw, 1 / hh);
  return {
    f: (x, y, z) => {
      const d = (Math.abs(x) / hw + Math.abs(y) / hh - 1) * k;
      const ring = Math.abs(d + t / 2) - t / 2;
      const slab = Math.abs(z) - 0.05;
      return ring > slab ? ring : slab;
    },
    lo: [-hw, -hh, -0.05],
    hi: [hw, hh, 0.05],
  };
}

/** Plate that has been out in the weather: patches of rust-brown bloom over whatever paint it carries. */
function scarred(base: Mat, amount = 1): Mat {
  return {
    ...base,
    paint: (x, y, z, o) => {
      base.paint?.(x, y, z, o);
      const bloom = sstep(0.08, 0.3, fbm(x * 6 + 31, y * 6, z * 6 + 9, 3) + fbm(x * 38, y * 38 + 7, z * 38, 2) * 0.35) * 0.5 * amount;
      if (bloom <= 0) return;
      o.r += (0.2 - o.r) * bloom; o.g += (0.125 - o.g) * bloom; o.b += (0.085 - o.b) * bloom;
      o.rough += (0.78 - o.rough) * bloom;
      o.metal += (0.3 - o.metal) * bloom;
    },
  };
}

const BIG = 0.5;
/** Everything further than `h` from `c` along `axis`. */
const beyond = (c: V3, axis: V3, h: number): Shape =>
  at(frameY(add(c, scale(norm(axis), h + BIG)), axis), rbox([0, 0, 0], [BIG, BIG, BIG], 0.004));
/** The slab between `h0` and `h1` from `c` along `axis`. */
const between = (c: V3, axis: V3, h0: number, h1: number): Shape =>
  at(frameY(add(c, scale(norm(axis), (h0 + h1) / 2)), axis), rbox([0, 0, 0], [BIG, (h1 - h0) / 2, BIG], 0.002));

const WAR_RED: V3 = hexc(0x86160f);

/**
 * Plate with a distressed crimson war-stripe painted over it. `u` gives the stripe coordinate at a point: paint lies where
 * its fractional part is under `duty`. The paint is chipped everywhere and worn away most along each stripe's edges.
 */
function warPaint(base: Mat, u: Fn, duty = 0.5): Mat {
  return {
    ...base,
    paint: (x, y, z, o) => {
      base.paint?.(x, y, z, o);
      const w = u(x, y, z) + noise(x * 7, y * 7, z * 7) * 0.06;
      const f = w - Math.floor(w);
      if (f > duty) return;
      const edge = Math.min(f, duty - f) / duty;
      const worn = fbm(x * 44 + 3, y * 44, z * 44, 3) + fbm(x * 10, y * 10 + 5, z * 10, 2) * 0.8;
      const thr = 0.0 + edge * 0.62;
      const t = (1 - sstep(thr - 0.05, thr, worn)) * sstep(0, 0.06, edge);
      if (t <= 0) return;
      const shade = 0.78 + fbm(x * 16, y * 16, z * 16, 2) * 0.6;
      o.r += (WAR_RED[0] * shade - o.r) * t;
      o.g += (WAR_RED[1] * shade - o.g) * t;
      o.b += (WAR_RED[2] * shade - o.b) * t;
      o.metal += (0.18 - o.metal) * t;
      o.rough += (0.56 - o.rough) * t;
    },
  };
}

export function tiamat(m: Model, sk: Sk, _def: ArchetypeDef): Record<string, Socket> {
  const P = headP(sk);

  // Battle-scarred gunmetal, darker iron and near-black obsidian plate, crimson war-paint, bone horn, forged tusks.
  const gunmetal = scarred(paintedMetal(0x2e3338, 0.46, 1.0));
  const slate = scarred(paintedMetal(0x40474e, 0.42, 1.0));
  const iron = scarred(paintedMetal(0x202428, 0.5, 1.0));
  const obsidian = scarred(paintedMetal(0x15181c, 0.36, 0.9), 0.6);
  const crimson = scarred(paintedMetal(0x8e1810, 0.46, 0.9), 0.7);
  const bioSuit = cloth(0x1c2120, 0.52);
  const hornMat: Mat = { ...bone, albedo: [0.56, 0.48, 0.37], rough: 0.5, metal: 0.1, wear: 0.65 };
  const hornTip: Mat = { ...bone, albedo: [0.74, 0.67, 0.56], rough: 0.4, metal: 0.2 };
  const tuskSteel: Mat = { ...steel, albedo: [0.66, 0.68, 0.69], rough: 0.3, metal: 0.92, wear: 0.1 };
  const tuskBone: Mat = { ...bone, albedo: [0.82, 0.78, 0.68], rough: 0.36, metal: 0.12, wear: 0.2 };
  const brass: Mat = { ...steel, albedo: [0.66, 0.5, 0.22], rough: 0.34, metal: 0.95 };
  const eyeGlow = glow([1.0, 0.16, 0.05], 1.0);
  const ventAmber = glow([1.0, 0.42, 0.08], 0.9);
  const ventHot = glow([1.0, 0.62, 0.2], 1.0);
  // Parts that sit half inside other parts: with full edge wear their buried seams bake as pale fuzz.
  const inner = (mat: Mat): Mat => ({ ...mat, wear: 0.2 });
  const tabardRed: Mat = {
    ...cloth(0x7e1712, 0.6),
    paint: (x, y, z, o) => {
      const n = fbm(x * 12, y * 5, z * 12, 3);
      const f = 0.72 + n * 0.7;
      o.r *= f; o.g *= f; o.b *= f;
      // Soot rising from the hem.
      const soot = sstep(0.62, 0.38, y) * (0.45 + noise(x * 30, y * 14, z * 30) * 0.4);
      o.r *= 1 - soot * 0.7; o.g *= 1 - soot * 0.7; o.b *= 1 - soot * 0.7;
    },
  };
  const tabardMark: Mat = { albedo: [0.72, 0.68, 0.6], rough: 0.7, detail: 1, wear: 0.3 };

  // War-stripes: wide verticals across X for the flat plates, and diagonals for the legs.
  const stripesX = (period: number, phase = 0): Fn => x => Math.abs(x) / period + phase;
  const stripesDiag = (period: number, phase = 0): Fn => (x, y) => (Math.abs(x) * 0.8 + y * 0.6) / period + phase;
  const stripedGun = warPaint(gunmetal, stripesX(0.13, 0.2), 0.52);
  const stripedIron = warPaint(iron, stripesDiag(0.17, 0.1), 0.5);
  const stripedSlate = warPaint(slate, stripesDiag(0.2, 0.55), 0.55);

  // ---- 1. Body: heavy through the chest and hips, and no right forearm ------------------------------------------
  const { sockets } = clothedBody(m, sk, { suit: bioSuit, mass: 1.55, folds: 0.4, hands: 'fist', bootMat: iron });

  // The right forearm and fist come off a hand's width past the elbow. What is left is the coupling the cannon bolts to.
  const armR = sk.armBones(-1);
  const elR = sk.pos[armR.fore]!;
  const wrR = sk.pos[armR.hand]!;
  const fR = norm(sub(wrR, elR));
  m.cut(cyl(add(elR, scale(fR, 0.05)), add(wrR, scale(fR, 0.3)), 0.18, 0.004), { mat: iron });

  // ---- 2. Barrel chest, the sternum furnace, segmented abdomen ---------------------------------------------------
  // One solid hull, so no under-suit is left hidden beneath the plates for the unwrap to mistake for them.
  const hull = inter(ellipsoid([0, 1.375, 0.01], [0.33, 0.24, 0.228]), rbox([0, 1.415, 0], [0.4, 0.228, 0.3], 0.03), 0.02);
  m.add(hull, gunmetal, B.chest, { rigid: true });
  /** A plate standing `off` proud of the hull wherever `mask` crosses its front. */
  const onHull = (off: number, mask: Shape, mat: Mat): void => {
    m.add(inter(inter(ellipsoid([0, 1.375, 0.01], [0.33 + off, 0.24 + off, 0.228 + off]), rbox([0, 1.42, 0], [0.42, 0.24, 0.32], 0.02), 0.01), mask, 0.008), mat, B.chest, { rigid: true });
  };
  // Pectoral war-plates: two raked slabs that meet in a notch over the furnace, painted and chipped.
  for (const s of BOTH) {
    onHull(0.02, at(frameE([s * 0.168, 1.462, 0.14], 0, 0, s * 0.2), rbox([0, 0, 0], [0.15, 0.078, 0.2], 0.02)), stripedGun);
    onHull(0.034, at(frameE([s * 0.2, 1.49, 0.14], 0, 0, s * 0.28), rbox([0, 0, 0], [0.105, 0.04, 0.2], 0.014)), iron);
    // Rib plates raked down toward the belt, under each pectoral.
    onHull(0.016, at(frameE([s * 0.215, 1.285, 0.14], 0, 0, s * 0.55), rbox([0, 0, 0], [0.1, 0.034, 0.2], 0.012)), slate);
    onHull(0.012, at(frameE([s * 0.205, 1.225, 0.14], 0, 0, s * 0.42), rbox([0, 0, 0], [0.085, 0.022, 0.2], 0.01)), iron);
    // Bolts along the pectoral's lower edge.
    for (let i = 0; i < 4; i++) {
      const bx = s * (0.07 + i * 0.062), by = 1.405 - i * 0.004 + Math.abs(bx) * 0.2;
      const bz = 0.01 + 0.248 * Math.sqrt(Math.max(0.05, 1 - (bx / 0.35) ** 2 - ((by - 1.375) / 0.26) ** 2));
      m.add(sphere([bx, by, bz], 0.012), steel, B.chest, { rigid: true });
    }
  }
  // Back plates over the shoulder blades.
  for (const s of BOTH) {
    onHull(0.018, at(frameE([s * 0.19, 1.43, -0.14], 0, 0, -s * 0.18), rbox([0, 0, 0], [0.13, 0.11, 0.2], 0.02)), stripedIron);
  }

  // The furnace: a keystone housing in the sternum, a recess glowing behind four dark slats.
  {
    const F = TIAMAT_MOUNTS.chestFurnace;
    const yc = F.c[1];
    m.add(at(frameE([0, yc, 0.192], 0, 0, 0), taperBox([0.14, 0.088, 0.062], 0.18, 0, 0.014)), iron, B.chest, { rigid: true });
    m.add(at(frameE([0, yc + 0.082, 0.215], 0.3, 0, 0), taperBox([0.15, 0.022, 0.05], 0.1, 0, 0.01)), obsidian, B.chest, { rigid: true });
    m.cut(at(frameE([0, yc, F.c[2] + 0.04], 0, 0, 0), taperBox([F.w + 0.004, F.h + 0.004, 0.04], 0.18, 0, 0.004)), { mat: ventHot });
    for (const x of [-0.064, -0.0215, 0.0215, 0.064]) {
      m.add(rbox([x, yc, 0.232], [0.0085, F.h + 0.006, 0.014], 0.003), obsidian, B.chest, { rigid: true });
    }
    // Bezel bolts at the four corners and a crimson keystone under the sill.
    for (const [bx, by] of [[-0.142, 0.066], [0.142, 0.066], [-0.108, -0.07], [0.108, -0.07]] as const) {
      m.add(sphere([bx, yc + by, 0.25], 0.011), steel, B.chest, { rigid: true });
    }
    m.add(at(frameE([0, yc - 0.105, 0.222], -0.12, 0, 0), taperBox([0.05, 0.022, 0.03], 0.3, 0, 0.008)), crimson, B.chest, { rigid: true });
  }

  // Abdomen: three stacked lames, each a little narrower, with a pair of ribbed feed hoses down each flank.
  for (let i = 0; i < 3; i++) {
    const lame = inter(ellipsoid([0, 1.135 - i * 0.058, 0.004], [0.3 - i * 0.008, 0.07, 0.192 - i * 0.006]), rbox([0, 1.135 - i * 0.058, 0], [0.4, 0.034, 0.3], 0.012), 0.01);
    m.add(lame, i === 1 ? gunmetal : iron, i < 2 ? B.spine : B.hips, { rigid: true });
  }
  for (const s of BOTH) {
    hosePath(m, [[s * 0.15, 1.22, 0.2], [s * 0.19, 1.13, 0.2], [s * 0.18, 1.02, 0.19]], B.spine, { r: 0.017, mat: rubber });
    hosePath(m, [[s * 0.235, 1.21, 0.165], [s * 0.26, 1.12, 0.16], [s * 0.245, 1.02, 0.15]], B.spine, { r: 0.014, mat: rubber });
  }

  // ---- 3. War-belt, pelvis, and the tattered tabard ---------------------------------------------------------------
  const BELT_Y = 0.97;
  m.add(inter(ellipsoid([0, 0.9, 0], [0.31, 0.15, 0.185]), rbox([0, 0.88, 0], [0.4, 0.085, 0.3], 0.02), 0.02), iron, B.hips, { rigid: true });
  const beltDisc = (grow: number, half: number): Shape =>
    inter(ellipsoid([0, BELT_Y, 0], [0.335 + grow, 0.3, 0.205 + grow]), rbox([0, BELT_Y, 0], [0.45, half, 0.35], 0.008), 0.006);
  m.add(beltDisc(0, 0.046), obsidian, B.hips, { rigid: true });
  m.add(beltDisc(0.008, 0.012), steel, B.hips, { rigid: true });
  // Bolted belt blocks all the way round, and a square buckle with a crimson lozenge.
  for (let i = 0; i < 14; i++) {
    const a = ((i + 0.5) / 14) * Math.PI * 2;
    const bx = Math.sin(a) * 0.335, bz = Math.cos(a) * 0.205;
    if (Math.abs(bx) < 0.08 && bz > 0) continue;
    const fr = frameE([bx, BELT_Y, bz], 0, Math.atan2(bx / 0.335, bz / 0.205), 0);
    m.add(at(fr, rbox([0, 0, 0.006], [0.036, 0.04, 0.016], 0.006)), i % 2 ? gunmetal : slate, B.hips, { rigid: true });
    m.add(at(fr, sphere([0, 0, 0.024], 0.01)), steel, B.hips, { rigid: true });
  }
  m.add(rbox([0, BELT_Y, 0.215], [0.07, 0.056, 0.026], 0.01), gunmetal, B.hips, { rigid: true });
  m.add(at(frameE([0, BELT_Y, 0.238], 0, 0, Math.PI / 4), rbox([0, 0, 0], [0.028, 0.028, 0.01], 0.004)), crimson, B.hips, { rigid: true });
  for (const s of BOTH) {
    // Ammunition boxes on the belt, either side of the buckle.
    m.add(at(frameE([s * 0.165, BELT_Y - 0.012, 0.2], 0, s * 0.42, 0), rbox([0, 0, 0], [0.05, 0.05, 0.03], 0.008)), slate, B.hips, { rigid: true });
    m.add(at(frameE([s * 0.165, BELT_Y + 0.022, 0.214], 0, s * 0.42, 0), rbox([0, 0, 0], [0.052, 0.016, 0.022], 0.006)), iron, B.hips, { rigid: true });
  }

  /** A hanging cloth: wider at the top, its hem torn into ragged tongues. Authored hanging down -Y from the origin. */
  const tabard = (top: V3, L: number, w0: number, w1: number, lean: number, seed: number): void => {
    const fr = frameE(top, lean, 0, 0);
    const clothShape = displace(
      at(frameE([0, -L / 2, 0], 0, 0, 0), taperBox([(w0 + w1) / 2, L / 2, 0.011], (w0 - w1) / (w0 + w1), 0, 0.006)),
      (x, y, z) => Math.sin(x * 46 + noise(x * 6 + seed, y * 2.4, seed) * 2.4) * 0.006 * sstep(0, -L, y) + noise(x * 24, y * 9 + seed, z * 9) * 0.003,
      0.012,
    );
    let shape = clothShape;
    // Tears: wedges up from the hem, and one bite out of each edge.
    const tears: [number, number, number][] = [[-0.62, 0.3, 0.22], [-0.2, 0.2, 0.16], [0.18, 0.34, 0.2], [0.6, 0.24, 0.24], [-0.95, 0.16, 0.2], [0.98, 0.2, 0.18]];
    for (const [tx, th, tw] of tears) {
      const x = tx * w1;
      shape = cut(shape, cone([x + seed * 0.004, -L - 0.02, 0], [x, -L + th * L * 0.62, 0], tw * w1 + 0.006, 0.002), 0.003);
    }
    shape = cut(shape, sphere([w0 * 0.98, -L * 0.52, 0], 0.03), 0.004);
    shape = cut(shape, sphere([-w0 * 0.92, -L * 0.74, 0], 0.024), 0.004);
    m.add(at(fr, shape), tabardRed, B.hips, { rigid: true });
    // A pale mark worn nearly through: an open lozenge round a pip, over a short bar.
    const ink = (s: Shape): void => {
      m.paint(at(fr, displace(s, (x, y, z) => fbm(x * 60 + seed, y * 60, z * 60, 2) * 0.014, 0.01)), tabardMark, 0.003);
    };
    ink(at(frameE([0, -L * 0.36, 0], 0, 0, 0), lozengeRing(w0 * 0.5, w0 * 0.78, w0 * 0.15)));
    ink(at(frameE([0, -L * 0.36, 0], 0, 0, 0), diamondBoss(w0 * 0.14, w0 * 0.22, 0.04, 0.04)));
    ink(rbox([0, -L * 0.36 - w0 * 1.3, 0], [w0 * 0.085, w0 * 0.34, 0.05], 0.002));
  };
  tabard([0, 0.925, 0.222], 0.5, 0.082, 0.07, -0.05, 0);
  tabard([0, 0.925, -0.208], 0.52, 0.11, 0.092, 0.06, 3);
  m.add(rbox([0, 0.915, -0.2], [0.12, 0.022, 0.018], 0.008), gunmetal, B.hips, { rigid: true });

  // ---- 4. Arms: sleeves, the left gauntlet, the right coupling cuff ----------------------------------------------
  for (const s of BOTH) {
    const { upper, fore, hand } = sk.armBones(s);
    const sh = sk.pos[upper]!;
    const el = sk.pos[fore]!;
    const w = sk.pos[hand]!;
    const uDir = norm(sub(el, sh));
    const fDir = norm(sub(w, el));

    // Shoulder ball under the pauldron, and a thick plated sleeve drawn in toward the elbow.
    m.add(sphere(sh, 0.128), iron, upper, { rigid: true });
    const uMid = mix(sh, el, 0.6);
    m.add(at(frameY(uMid, uDir), ellipsoid([0, 0, 0], [0.098, 0.17, 0.098])), bioSuit, upper, { k: 0.02 });
    m.add(at(frameY(add(uMid, [s * 0.012, 0.012, 0.004]), uDir), taperBox([0.1, 0.118, 0.108], -0.12, -0.1, 0.03)), gunmetal, upper, { rigid: true });
    m.add(at(frameY(add(uMid, [s * 0.034, 0.008, 0.0]), uDir), taperBox([0.086, 0.08, 0.118], -0.1, -0.08, 0.022)), stripedIron, upper, { rigid: true });
    m.add(at(frameY(add(uMid, [s * 0.016, -0.085, 0.0]), uDir), rbox([0, 0, 0], [0.104, 0.016, 0.112], 0.008)), obsidian, upper, { rigid: true });

    if (s === 1) {
      // LEFT: an armoured elbow, a gauntlet of three flared cuffs that widens to the wrist, the fist block and the hub the
      // power claw's talons hinge round.
      m.add(at(frameY(add(el, [s * 0.012, 0, -0.016]), fDir), ellipsoid([0, 0, 0], [0.096, 0.1, 0.1])), slate, fore, { rigid: true });
      m.add(cone(add(el, [0, 0.0, -0.08]), add(el, [s * 0.014, 0.05, -0.18]), 0.034, 0.005), tuskSteel, fore, { rigid: true });
      m.add(cone(sk.on(fore, hand, 0.02), sk.on(fore, hand, 0.98), 0.082, 0.094), iron, fore, { rigid: true });
      const cuffMats = [gunmetal, stripedSlate, gunmetal];
      for (let i = 0; i < 3; i++) {
        const a = sk.on(fore, hand, 0.06 + i * 0.3), b = sk.on(fore, hand, 0.44 + i * 0.3);
        m.add(frustum(a, b, 0.092 + i * 0.008, 0.116 + i * 0.01, 0.01), cuffMats[i]!, fore, { rigid: true });
        m.add(torus(mix(a, b, 0.93), fDir, 0.117 + i * 0.01, 0.009), obsidian, fore, { rigid: true });
      }
      // Two pistons down the back of the gauntlet.
      for (const z of [-0.06, 0.06]) {
        m.add(cyl(sk.on(fore, hand, 0.08, -s * 0.105, 0, z), sk.on(fore, hand, 0.96, -s * 0.125, 0, z), 0.015, 0.003), steel, fore, { rigid: true });
      }
      // The fist block, knuckle plate, and a ringed hub on its end for the claw.
      const fist = add(w, scale(fDir, 0.092));
      m.add(at(frameY(fist, fDir), rbox([0, 0, 0], [0.104, 0.1, 0.106], 0.03)), slate, hand, { rigid: true });
      m.add(at(frameY(add(fist, [s * 0.06, 0, 0]), fDir), rbox([0, 0.01, 0], [0.056, 0.07, 0.092], 0.016)), stripedGun, hand, { rigid: true });
      m.add(cyl(add(fist, scale(fDir, 0.085)), add(fist, scale(fDir, 0.125)), 0.084, 0.008), iron, hand, { rigid: true });
      m.add(torus(add(fist, scale(fDir, 0.105)), fDir, 0.086, 0.009), steel, hand, { rigid: true });
      m.add(cyl(add(fist, scale(fDir, 0.12)), add(fist, scale(fDir, 0.135)), 0.042, 0.004), ventAmber, hand, { rigid: true });
    } else {
      // RIGHT: an elbow knuckle on a trunnion pin, then the coupling cuff straight down the forearm bone (-Y). There is no
      // forearm: the cannon's receiver starts at the flange, on the same axis.
      const dn = (d: number, x = 0, z = 0): V3 => [el[0] + x, el[1] - d, el[2] + z];
      m.add(sphere(el, 0.094), slate, fore, { rigid: true });
      m.add(cyl(dn(0, -0.11), dn(0, 0.11), 0.05, 0.008), steel, fore, { rigid: true });
      for (const x of [-0.112, 0.112]) m.add(cyl(dn(0, x - 0.012), dn(0, x + 0.012), 0.064, 0.006), darkSteel, fore, { rigid: true });
      m.add(frustum(dn(0.03), dn(0.118), 0.084, 0.096, 0.006), gunmetal, fore, { rigid: true });
      m.add(cyl(dn(0.062), dn(0.086), 0.0945, 0.004), crimson, fore, { rigid: true });
      // Locking flange with a recessed socket and a ring of eight bolts.
      const end = TIAMAT_MOUNTS.cuffEnd;
      m.add(cut(cyl(dn(end - 0.036), dn(end), 0.106, 0.006), cyl(dn(end - 0.012), dn(end + 0.02), 0.07, 0.003)), iron, fore, { rigid: true });
      m.add(cyl(dn(end - 0.016), dn(end - 0.008), 0.068, 0.002), darkSteel, fore, { rigid: true });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        m.add(cyl(dn(end - 0.044, Math.cos(a) * 0.09, Math.sin(a) * 0.09), dn(end - 0.03, Math.cos(a) * 0.09, Math.sin(a) * 0.09), 0.013, 0.003), steel, fore, { rigid: true });
      }
      // Three short recoil dampers between the knuckle and the flange.
      for (const a of [Math.PI * 0.5, Math.PI * 1.17, Math.PI * 1.83]) {
        const x = Math.cos(a) * 0.098, z = Math.sin(a) * 0.098;
        m.add(cyl(dn(0.02, x * 0.86, z * 0.86), dn(end - 0.03, x, z), 0.014, 0.003), steel, fore, { rigid: true });
        m.add(cyl(dn(0.024, x * 0.86, z * 0.86), dn(0.066, x * 0.92, z * 0.92), 0.02, 0.004), darkSteel, fore, { rigid: true });
      }
    }
  }
  // Left arm power hose (the right is fed by the ammo belt).
  hosePath(m, [[0.2, 1.4, -0.21], [0.33, 1.34, -0.2], sk.on(B.upperArmL, B.foreArmL, 0.8, 0.02, 0, -0.1)], B.chest, { r: 0.017, mat: rubber });

  // ---- 5. Dome pauldrons: three tiers of one sphere round the shoulder joint, riding the arm ----------------------
  // Every tier is a cap of a sphere centred on the joint, so however the arm turns the pauldron stays inside the same
  // ball and cannot swing into the chest, the head or the howitzer above it.
  for (const s of BOTH) {
    const { upper } = sk.armBones(s);
    const c = sk.pos[upper]!;
    // Stripes run down the dome like the gores of a melon, round the vertical through the joint.
    const gores: Fn = (x, _y, z) => (Math.atan2(z, (x - c[0]) * s) / (Math.PI * 2)) * 4.6 + 0.37;
    const domeTop = warPaint(obsidian, gores, 0.42);
    const domeMid = warPaint(gunmetal, (x, y, z) => gores(x, y, z) + 0.14, 0.5);
    const domeLow = warPaint(iron, (x, y, z) => gores(x, y, z) + 0.3, 0.46);
    const tiers: { R: number; axis: V3; h: number; mat: Mat }[] = [
      { R: 0.238, axis: [s * 0.42, 0.9, 0], h: 0.062, mat: domeTop },
      { R: 0.222, axis: [s * 0.74, 0.67, 0], h: -0.012, mat: domeMid },
      { R: 0.206, axis: [s * 0.95, 0.3, 0], h: -0.075, mat: domeLow },
    ];
    for (const t of tiers) {
      m.add(inter(shell(sphere(c, t.R), 0.03), beyond(c, t.axis, t.h), 0.008), t.mat, upper, { rigid: true });
      // A bolted rim along each tier's lower edge.
      m.add(inter(shell(sphere(c, t.R + 0.003), 0.04), between(c, t.axis, t.h, t.h + 0.03), 0.004), obsidian, upper, { rigid: true });
      const ax = norm(t.axis);
      const u = norm([-ax[1], ax[0], 0]);
      const rr = Math.sqrt(Math.max(1e-4, (t.R + 0.016) ** 2 - (t.h + 0.015) ** 2));
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        const p = add(add(c, scale(ax, t.h + 0.015)), add(scale(u, Math.cos(a) * rr), [0, 0, Math.sin(a) * rr]));
        // The inboard bolts would sit inside the collar; leave them out.
        if ((p[0] - c[0]) * s < -0.1) continue;
        m.add(sphere(p, 0.012), steel, upper, { rigid: true });
      }
    }
    // The lowest lame flares out and down over the sleeve.
    const lip = add(c, [s * 0.05, -0.085, 0]);
    m.add(
      inter(shell(ellipsoid(lip, [0.185, 0.15, 0.2]), 0.026), inter(beyond(lip, [s * 0.86, -0.5, 0], 0.02), between(lip, [0, -1, 0], -0.04, 0.2), 0.006), 0.008),
      domeLow, upper, { rigid: true },
    );

    if (s === -1) {
      // RIGHT: three horn-spikes curve up out of the dome, the tallest in the middle, and two steel studs behind them.
      const horns: [number, number, number, number][] = [[0.05, 0.26, 0.046, 0.84], [-0.03, 0.315, 0.054, 1.0], [-0.115, 0.235, 0.042, 0.72]];
      for (const [hz, rise, r0, reach] of horns) {
        const dir = norm([-0.78, 0.6, hz * 2.4]);
        const base = add(c, scale(dir, 0.205));
        const pts = spline([
          base,
          add(base, [-0.11 * reach, 0.045, hz * 0.5]),
          add(base, [-0.19 * reach, rise * 0.55, hz * 0.9]),
          add(base, [-0.165 * reach, rise, hz * 1.1]),
        ], 14);
        m.add(tube(pts, t => r0 * (1 - t * 0.84), { ribs: 46, ribDepth: 0.003 }), hornMat, upper, { rigid: true });
        m.add(torus(add(base, scale(dir, 0.026)), dir, r0 + 0.006, 0.011), obsidian, upper, { rigid: true });
        m.add(cone(pts[12]!, add(pts[14]!, scale(norm(sub(pts[14]!, pts[12]!)), 0.03)), r0 * 0.26, 0.002), hornTip, upper, { rigid: true });
      }
      for (const z of [-0.15, 0.135]) {
        const dir = norm([-0.5, 0.62, z * 4.2]);
        m.add(cone(add(c, scale(dir, 0.21)), add(c, scale(dir, 0.33)), 0.026, 0.004), tuskSteel, upper, { rigid: true });
      }
    } else {
      // LEFT: nothing tall, because the howitzer lies over this shoulder. A ridge of low studs instead.
      for (const z of [-0.12, -0.04, 0.04, 0.12]) {
        const dir = norm([0.62, 0.72, z * 3.2]);
        m.add(cone(add(c, scale(dir, 0.225)), add(c, scale(dir, 0.262)), 0.024, 0.01), tuskSteel, upper, { rigid: true });
      }
    }
  }
  // Shoulder yokes fixed to the chest, under the domes: what shows when an arm goes overhead.
  for (const s of BOTH) {
    m.add(at(frameE([s * 0.225, 1.535, -0.02], 0, 0, -s * 0.18), rbox([0, 0, 0], [0.13, 0.05, 0.13], 0.03)), iron, B.chest, { rigid: true });
  }

  // ---- 6. Legs: thick cuisses, tassets, diamond knee-guards, flared greaves, stompers ----------------------------
  for (const s of BOTH) {
    const { thigh, shin, foot } = sk.legBones(s);
    const T = sk.pos[thigh]!, K = sk.pos[shin]!, A = sk.pos[foot]!;
    const x0 = T[0];
    const up = sub(T, K);
    const tc = mix(T, K, 0.52);

    // Cuisse: a thick tapered block, an outer slab with the war-stripe, a rear plate.
    m.add(at(frameY(tc, up), ellipsoid([0, 0, 0], [0.12, 0.24, 0.13])), inner(iron), thigh, { rigid: true });
    m.add(at(frameY(add(tc, [s * 0.012, 0, 0.004]), up), taperBox([0.124, 0.198, 0.146], 0.12, 0.1, 0.036)), gunmetal, thigh, { rigid: true });
    m.add(at(frameY(add(tc, [s * 0.04, 0.0, 0.0]), up), taperBox([0.106, 0.14, 0.158], 0.12, 0.08, 0.024)), stripedIron, thigh, { rigid: true });
    m.add(at(frameY(add(tc, [s * 0.016, -0.02, 0.118]), up), taperBox([0.092, 0.12, 0.05], 0.16, 0, 0.02)), stripedSlate, thigh, { rigid: true });
    m.add(at(frameY(add(tc, [s * 0.016, -0.168, 0.0]), up), rbox([0, 0, 0], [0.122, 0.018, 0.15], 0.008)), obsidian, thigh, { rigid: true });
    for (const z of [-0.09, 0.09]) m.add(sphere(add(tc, [s * 0.15, -0.09, z]), 0.013), steel, thigh, { rigid: true });

    // Side tassets: three lames down the outside of the hip, each flaring further out.
    for (let i = 0; i < 3; i++) {
      const fr = frameE([x0 + s * (0.142 + i * 0.02), T[1] + 0.02 - i * 0.092, 0.0], 0, 0, s * (0.16 + i * 0.09));
      m.add(at(fr, taperBox([0.022, 0.07, 0.13 - i * 0.008], 0, -0.14, 0.012)), i === 1 ? stripedSlate : stripedGun, thigh, { rigid: true });
      m.add(at(fr, rbox([s * 0.003, -0.058, 0], [0.024, 0.012, 0.122 - i * 0.008], 0.006)), obsidian, thigh, { rigid: true });
      for (const z of [-0.07, 0.07]) m.add(at(fr, sphere([s * 0.024, 0.03, z], 0.011)), steel, thigh, { rigid: true });
    }
    // Front tassets: two overlapping tongues over the top of the thigh, the lower one pointed.
    {
      const f0 = frameE([x0 + s * 0.022, T[1] - 0.085, 0.176], -0.12, 0, s * 0.05);
      m.add(at(f0, taperBox([0.108, 0.098, 0.02], 0.14, 0, 0.01)), stripedGun, thigh, { rigid: true });
      m.add(at(f0, rbox([0, -0.086, 0.004], [0.094, 0.012, 0.02], 0.005)), obsidian, thigh, { rigid: true });
      const f1 = frameE([x0 + s * 0.022, T[1] - 0.215, 0.194], -0.16, 0, s * 0.05);
      m.add(at(f1, inter(diamondBoss(0.092, 0.2, 0.03, 0.016), rbox([0, -0.08, 0], [0.2, 0.125, 0.1], 0.004), 0.004)), stripedIron, thigh, { rigid: true });
    }
    // Rear tasset.
    {
      const f0 = frameE([x0 + s * 0.02, T[1] - 0.1, -0.172], 0.12, 0, s * 0.05);
      m.add(at(f0, taperBox([0.11, 0.105, 0.02], 0.14, 0, 0.01)), stripedIron, thigh, { rigid: true });
      m.add(at(f0, rbox([0, -0.092, -0.004], [0.096, 0.012, 0.02], 0.005)), obsidian, thigh, { rigid: true });
    }

    // Knee: a round cop, and over it a pointed diamond guard that stands up past the joint.
    m.add(sphere(sk.p(shin, 0, 0.0, 0.03), 0.112), inner(slate), shin, { rigid: true });
    const kneeFr = frameE(sk.p(shin, 0, 0.012, 0.142), -0.1, 0, 0);
    m.add(at(kneeFr, diamondBoss(0.122, 0.2, 0.075, 0.03)), warPaint(gunmetal, x => Math.abs(x - x0) / 0.16 + 0.82, 0.36), shin, { rigid: true });
    m.add(at(kneeFr, inter(diamondBoss(0.136, 0.218, 0.03, 0.036), cut(rbox([0, 0, 0], [0.3, 0.3, 0.1], 0.002), diamondBoss(0.104, 0.172, 0.4, 0.2)), 0.003)), obsidian, shin, { rigid: true });
    for (const [bx, by] of [[0.088, 0], [-0.088, 0], [0, 0.15], [0, -0.15]] as const) m.add(at(kneeFr, sphere([bx, by, 0.012], 0.012)), steel, shin, { rigid: true });

    // Greave: three overlapping skirts right round the shin, each wider than the one above, so the leg flares down
    // into the boot. Every skirt has a dark hem and bolts on its front and sides.
    const sc = mix(K, A, 0.5);
    const shinUp = sub(K, A);
    m.add(at(frameY(add(sc, [0, 0, 0.004]), shinUp), taperBox([0.108, 0.2, 0.116], -0.12, -0.1, 0.034)), inner(iron), shin, { rigid: true });
    const skirtMats = [stripedSlate, gunmetal, stripedIron];
    for (let j = 0; j < 3; j++) {
      const hx = 0.116 + j * 0.013, hy = 0.08, hz = 0.128 + j * 0.014;
      const fr = frameE([K[0], K[1] - 0.09 - j * 0.118, 0.006 + j * 0.006], -0.05, 0, 0);
      m.add(at(fr, taperBox([hx, hy, hz], -0.13, -0.13, 0.03)), skirtMats[j]!, shin, { rigid: true });
      m.add(at(fr, rbox([0, -hy + 0.012, 0], [hx * 1.13 + 0.005, 0.012, hz * 1.13 + 0.005], 0.012)), obsidian, shin, { rigid: true });
      const grow = 1 + 0.13 * 0.3;
      for (const bx of [-0.6, 0.6]) m.add(at(fr, sphere([bx * hx, -hy * 0.3, hz * grow], 0.012)), steel, shin, { rigid: true });
      for (const o of [-1, 1]) for (const bz of [-0.5, 0.45]) m.add(at(fr, sphere([o * hx * grow, -hy * 0.3, bz * hz], 0.012)), steel, shin, { rigid: true });
    }
    // A raised keel down the front of the middle skirt, and a swept fin on the outside of the top one.
    m.add(at(frameE([K[0], K[1] - 0.215, 0.146], -0.12, 0, 0), diamondBoss(0.05, 0.11, 0.03, 0.02)), obsidian, shin, { rigid: true });
    m.add(blade([K[0] + s * 0.118, K[1] - 0.13, -0.02], [K[0] + s * 0.2, K[1] - 0.02, -0.11], 0.05, 0.006, [0, 0.3, 1], 0.026), tuskSteel, shin, { rigid: true });
    // A piston up the back of the calf and a heavy ankle ring.
    m.add(cyl(add(tc, [s * 0.05, -0.1, -0.12]), add(sc, [s * 0.05, 0.06, -0.135]), 0.017, 0.003), steel, shin, { rigid: true });
    m.add(cyl(sk.p(foot, 0, 0.07, 0.0), sk.p(foot, 0, 0.115, 0.0), 0.128, 0.012), obsidian, shin, { rigid: true });

    // Stomper: a slab sole, a bolted hull, three segmented toe caps, a heel block with a spur and a spur at each ankle.
    const fx = A[0];
    m.add(rbox([fx, 0.032, 0.05], [0.152, 0.032, 0.226], 0.012), obsidian, foot, { rigid: true });
    m.add(at(frameE([fx, 0.118, 0.012], 0, 0, 0), taperBox([0.14, 0.066, 0.176], -0.1, -0.08, 0.02)), inner(gunmetal), foot, { rigid: true });
    const ground = rbox([fx, 0.3, 0.1], [0.4, 0.292, 0.6], 0.002);
    const caps: [number, number, Mat][] = [[0.118, 0.1, gunmetal], [0.178, 0.086, warPaint(slate, x => Math.abs(x - fx) / 0.11 + 0.7, 0.5)], [0.232, 0.068, iron]];
    for (const [cz, cr, mat] of caps) {
      m.add(inter(ellipsoid([fx, 0.058, cz], [0.156, cr, cr * 0.82]), ground, 0.006), mat, foot, { rigid: true });
      m.add(inter(torus([fx, 0.058, cz - cr * 0.5], [0, 0, 1], cr * 1.02, 0.01), ground, 0.004), obsidian, foot, { rigid: true });
    }
    for (const bx of [-0.085, 0, 0.085]) m.add(sphere([fx + bx, 0.058, 0.288], 0.012), steel, foot, { rigid: true });
    m.add(rbox([fx, 0.09, -0.135], [0.116, 0.082, 0.056], 0.016), inner(iron), foot, { rigid: true });
    m.add(cone([fx, 0.1, -0.17], [fx, 0.19, -0.3], 0.04, 0.005), tuskSteel, foot, { rigid: true });
    for (const o of [1, -1] as const) {
      m.add(cone([fx + o * 0.12, 0.125, -0.05], [fx + o * (o * s > 0 ? 0.215 : 0.17), 0.175, -0.13], 0.028, 0.004), tuskSteel, foot, { rigid: true });
      for (const z of [-0.05, 0.05, 0.14]) m.add(sphere([fx + o * 0.143, 0.115, z], 0.012), steel, foot, { rigid: true });
    }

    // Hip hoses from the pack.
    hosePath(m, [[s * 0.12, 1.02, -0.19], [s * 0.21, 0.92, -0.2], add(mix(T, K, 0.3), [0, 0, -0.14])], B.hips, { r: 0.015, mat: rubber });
  }

  // ---- 7. Furnace pack: rear vent, twin canted stacks, ammo drum on the right, howitzer hinge on the left ---------
  m.add(at(frameE([0, 1.34, -0.3], 0, 0, 0), taperBox([0.2, 0.215, 0.1], 0.06, 0, 0.03)), gunmetal, B.chest, { rigid: true });
  m.add(rbox([0, 1.548, -0.3], [0.21, 0.02, 0.105], 0.01), obsidian, B.chest, { rigid: true });
  m.add(rbox([0, 1.14, -0.3], [0.19, 0.024, 0.1], 0.012), iron, B.chest, { rigid: true });
  {
    const F = TIAMAT_MOUNTS.backFurnace;
    const yc = F.c[1];
    m.add(rbox([0, yc, -0.408], [0.118, 0.128, 0.03], 0.012), iron, B.chest, { rigid: true });
    m.cut(rbox([0, yc, F.c[2] - 0.04], [F.w + 0.004, F.h + 0.004, 0.04], 0.004), { mat: ventHot });
    for (const x of [-0.044, 0, 0.044]) m.add(rbox([x, yc, -0.426], [0.0105, F.h + 0.006, 0.011], 0.003), obsidian, B.chest, { rigid: true });
    for (const [bx, by] of [[-0.104, 0.114], [0.104, 0.114], [-0.104, -0.114], [0.104, -0.114]] as const) {
      m.add(sphere([bx, yc + by, -0.438], 0.011), steel, B.chest, { rigid: true });
    }
    // A coolant canister either side of the vent, and feed pipes out of the pack's foot.
    for (const s of BOTH) {
      m.add(cyl([s * 0.162, 1.2, -0.412], [s * 0.162, 1.46, -0.412], 0.036, 0.01), slate, B.chest, { rigid: true });
      m.add(cyl([s * 0.162, 1.445, -0.412], [s * 0.162, 1.475, -0.412], 0.04, 0.004), brass, B.chest, { rigid: true });
      m.add(cyl([s * 0.162, 1.3, -0.412], [s * 0.162, 1.325, -0.412], 0.0385, 0.003), crimson, B.chest, { rigid: true });
      hosePath(m, [[s * 0.09, 1.13, -0.36], [s * 0.1, 1.05, -0.3], [s * 0.08, 0.99, -0.2]], B.spine, { r: 0.018, mat: rubber });
    }
  }
  // A crest of three blades between the stacks, behind the head.
  for (const [x, rise] of [[0, 0.2], [-0.06, 0.13], [0.06, 0.13]] as const) {
    m.add(blade([x, 1.55, -0.25], [x * 1.3, 1.58 + rise, -0.3 - rise * 0.25], 0.04, 0.004, [1, 0, 0], 0.024), obsidian, B.chest, { rigid: true });
  }
  for (const s of BOTH) {
    // Stacks canted out and back, tall enough to stand above the shoulders. The upper half is a cage over a glowing core.
    const S = TIAMAT_MOUNTS.stacks;
    const foot: V3 = [s * S.foot[0], S.foot[1], S.foot[2]];
    const lip: V3 = [s * S.lip[0], S.lip[1], S.lip[2]];
    const d = norm(sub(lip, foot));
    const L = Math.hypot(lip[0] - foot[0], lip[1] - foot[1], lip[2] - foot[2]);
    const fr = frameY(foot, d);
    const y = (t: number): V3 => [0, t * L, 0];
    m.add(at(fr, cyl(y(-0.06), y(S.glow[0] + 0.02), 0.058, 0.006)), slate, B.chest, { rigid: true });
    m.add(at(fr, cyl(y(-0.02), y(0.08), 0.07, 0.01)), obsidian, B.chest, { rigid: true });
    m.add(at(fr, cyl(y(0.3), y(0.36), 0.0605, 0.004)), crimson, B.chest, { rigid: true });
    m.add(at(fr, cyl(y(S.glow[0] - 0.02), y(S.glow[1] + 0.02), S.coreR, 0.002)), ventHot, B.chest, { rigid: true });
    for (const t of [S.glow[0], (S.glow[0] + S.glow[1]) / 2, S.glow[1]]) {
      m.add(at(fr, torus(y(t), [0, 1, 0], 0.056, 0.0085)), obsidian, B.chest, { rigid: true });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bx = Math.cos(a) * 0.056, bz = Math.sin(a) * 0.056;
      m.add(at(fr, cyl([bx, S.glow[0] * L, bz], [bx, S.glow[1] * L, bz], 0.008, 0.002)), obsidian, B.chest, { rigid: true });
    }
    m.add(
      at(fr, cut(frustum(y(S.glow[1]), y(1.0), 0.058, 0.074, 0.005), cyl(y(S.glow[1] + 0.06), y(1.1), 0.054, 0.002))),
      rust, B.chest, { rigid: true },
    );
    m.add(at(fr, cyl(y(S.glow[1] + 0.03), y(S.glow[1] + 0.07), 0.052, 0.002)), ventAmber, B.chest, { rigid: true });
  }
  {
    // The rotary ammo drum hangs on the right side of the pack, its round face to the rear under a crimson cross-brace.
    // The belt leaves by a chute on its outboard side (`TIAMAT_MOUNTS.drumPort`) and hangs to the cannon's breech.
    const cx = -0.325, cy = 1.165, R = 0.135;
    const Z0 = -0.402, Z1 = -0.252;
    m.add(cyl([cx, cy, Z0], [cx, cy, Z1], R, 0.014), gunmetal, B.chest, { rigid: true });
    for (const z of [Z0 + 0.014, Z1 - 0.014]) m.add(cyl([cx, cy, z - 0.014], [cx, cy, z + 0.014], R + 0.009, 0.006), obsidian, B.chest, { rigid: true });
    m.add(cyl([cx, cy, -0.345], [cx, cy, -0.32], R + 0.0035, 0.003), crimson, B.chest, { rigid: true });
    // Rear face: hub, cross-brace, a ring of bolts.
    m.add(cyl([cx, cy, Z0 - 0.02], [cx, cy, Z0 + 0.01], 0.046, 0.006), steel, B.chest, { rigid: true });
    m.add(cyl([cx, cy, Z0 - 0.03], [cx, cy, Z0 - 0.016], 0.022, 0.003), brass, B.chest, { rigid: true });
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      m.add(at(frameE([cx, cy, Z0 - 0.006], 0, 0, a), rbox([0, 0, 0], [R - 0.008, 0.017, 0.009], 0.004)), crimson, B.chest, { rigid: true });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      m.add(sphere([cx + Math.cos(a) * (R - 0.022), cy + Math.sin(a) * (R - 0.022), Z0 - 0.004], 0.01), steel, B.chest, { rigid: true });
    }
    // Saddle to the pack.
    m.add(rbox([-0.205, cy + 0.03, -0.32], [0.04, 0.09, 0.06], 0.014), iron, B.chest, { rigid: true });
    // Feed chute on the drum's outboard side: a neck, then a hooded throat whose mouth faces down and forward, with a
    // guide roller on each lip. The belt goes in at the middle of that mouth, lying across the slot.
    const port = TIAMAT_MOUNTS.drumPort;
    const tilt = 0.6;
    m.add(rbox([-0.456, 1.115, -0.31], [0.05, 0.05, 0.048], 0.014), iron, B.chest, { rigid: true });
    const throat = frameE(add(port, [0, 0.052 * Math.cos(tilt), -0.052 * Math.sin(tilt)]), tilt, 0, 0);
    m.add(
      cut(at(throat, taperBox([0.064, 0.06, 0.046], 0.1, 0.12, 0.012)), at(throat, rbox([0, -0.05, 0], [0.056, 0.03, 0.026], 0.004))),
      slate, B.chest, { rigid: true },
    );
    m.add(at(throat, rbox([0, -0.012, 0], [0.057, 0.008, 0.027], 0.003)), darkSteel, B.chest, { rigid: true });
    for (const z of [-0.044, 0.044]) m.add(at(throat, cyl([-0.066, -0.056, z], [0.066, -0.056, z], 0.014, 0.003)), steel, B.chest, { rigid: true });
    m.add(at(throat, rbox([0, 0.03, 0.047], [0.05, 0.008, 0.004], 0.002)), crimson, B.chest, { rigid: true });
  }
  {
    // The howitzer's hinge: a block on the pack's left shoulder with one heavy lug, and a pin standing out of it
    // (`TIAMAT_MOUNTS.howitzerHinge` is the pin's middle). The swing arm's hub rides the pin, held on by an end cap, and
    // goes right round the back of it, so nothing else may stand near the pin.
    const Hn = TIAMAT_MOUNTS.howitzerHinge;
    m.add(rbox([0.245, Hn[1] - 0.035, Hn[2] + 0.005], [0.07, 0.075, 0.078], 0.018), iron, B.chest, { rigid: true });
    m.add(rbox([0.25, Hn[1] - 0.035, Hn[2] + 0.005], [0.03, 0.082, 0.084], 0.01), stripedGun, B.chest, { rigid: true });
    m.add(cyl([Hn[0] - 0.084, Hn[1], Hn[2]], [Hn[0] - 0.054, Hn[1], Hn[2]], 0.056, 0.008), slate, B.chest, { rigid: true });
    m.add(cyl([Hn[0] - 0.07, Hn[1], Hn[2]], [Hn[0] + 0.062, Hn[1], Hn[2]], 0.022, 0.003), steel, B.chest, { rigid: true });
    m.add(cyl([Hn[0] + 0.054, Hn[1], Hn[2]], [Hn[0] + 0.07, Hn[1], Hn[2]], 0.034, 0.004), steel, B.chest, { rigid: true });
    // The stow rest: a padded shelf low on the pack's left side that the folded gun's cradle sits back against.
    m.add(rbox([0.3, 1.19, -0.335], [0.11, 0.024, 0.04], 0.01), iron, B.chest, { rigid: true });
    m.add(rbox([0.33, 1.19, -0.38], [0.075, 0.03, 0.008], 0.005), rubber, B.chest, { rigid: true });
  }

  // ---- 8. Spiked gorget and the horned skull helm ----------------------------------------------------------------
  // Two tiers: a broad apron over the collarbones and a narrower collar standing in it, open for the neck.
  const neckBore = cyl(sk.p(B.neck, 0, -0.2, 0), sk.p(B.neck, 0, 0.3, 0), 0.1, 0.003);
  m.add(cut(frustum(sk.p(B.neck, 0, -0.07, -0.02), sk.p(B.neck, 0, 0.03, -0.006), 0.262, 0.2, 0.014), neckBore), stripedGun, B.chest, { rigid: true });
  m.add(torus(sk.p(B.neck, 0, 0.03, -0.006), [0, 1, 0], 0.2, 0.013), obsidian, B.chest, { rigid: true });
  m.add(cut(frustum(sk.p(B.neck, 0, 0.0, -0.01), sk.p(B.neck, 0, 0.1, 0.006), 0.186, 0.14, 0.012), neckBore), iron, B.chest, { rigid: true });
  m.add(torus(sk.p(B.neck, 0, 0.098, 0.006), [0, 1, 0], 0.14, 0.013), obsidian, B.chest, { rigid: true });
  for (let i = 0; i < 9; i++) {
    const a = ((i - 4) / 9) * Math.PI * 1.5;
    m.add(sphere(sk.p(B.neck, Math.sin(a) * 0.218, -0.005, Math.cos(a) * 0.218 - 0.012), 0.012), steel, B.chest, { rigid: true });
  }
  // Spikes round the sides and back of the collar; the front is left open for the jaw.
  for (const deg of [62, 100, 140, 180, 220, 260, 298]) {
    const a = (deg * Math.PI) / 180;
    const dx = Math.sin(a), dz = Math.cos(a);
    const base = sk.p(B.neck, dx * 0.19, 0.02, dz * 0.19 - 0.006);
    m.add(cone(base, add(base, [dx * 0.075, 0.125, dz * 0.075]), 0.026, 0.004), tuskSteel, B.chest, { rigid: true });
  }
  hood(m, sk, rubber, { size: 0.88 });

  // The skull: a round dome, a heavy brow over deep sockets, cheekbones, and a boxed ventilator for a jaw.
  const dome = ellipsoid(P(0, 0.1, -0.004), [0.099, 0.108, 0.112]);
  const face = rbox(P(0, 0.072, 0.03), [0.084, 0.078, 0.09], 0.03);
  m.add(dome, obsidian, B.head, { rigid: true });
  m.add(face, gunmetal, B.head, { rigid: true, k: 0.012 });
  // Three stripes over the dome, front to back, chipped.
  for (const [x, hw] of [[0, 0.013], [-0.04, 0.0095], [0.04, 0.0095]] as const) {
    const bar = rbox(P(x, 0.16, -0.01), [hw, 0.08, 0.12], 0.002);
    m.paint(displace(bar, (px, py, pz) => fbm(px * 70, py * 70, pz * 70, 3) * 0.011, 0.008), crimson, 0.002);
  }
  for (const s of BOTH) {
    // Brow: a thick ridge slanting down to the nose, so the sockets scowl.
    m.add(at(frameE(P(s * 0.04, 0.118, 0.098), 0.2, -s * 0.2, -s * 0.34), rbox([0, 0, 0], [0.046, 0.015, 0.026], 0.006)), slate, B.head, { rigid: true });
    // Socket: cut deep and dark, with a slanted burning eye at the back of it.
    m.cut(at(frameE(P(s * 0.039, 0.089, 0.118), 0, 0, -s * 0.3), ellipsoid([0, 0, 0], [0.03, 0.017, 0.034])), { k: 0.004, mat: obsidian });
    m.add(at(frameE(P(s * 0.036, 0.089, 0.092), 0, -s * 0.1, -s * 0.3), ellipsoid([0, 0, 0], [0.02, 0.0085, 0.01])), eyeGlow, B.head, { rigid: true });
    // Cheekbone and the plate under it.
    m.add(at(frameE(P(s * 0.066, 0.056, 0.082), 0.1, s * 0.3, -s * 0.2), rbox([0, 0, 0], [0.026, 0.02, 0.034], 0.008)), slate, B.head, { rigid: true });
    m.add(at(frameE(P(s * 0.074, 0.02, 0.05), 0, s * 0.25, -s * 0.08), rbox([0, 0, 0], [0.02, 0.036, 0.042], 0.009)), iron, B.head, { rigid: true });
    // Temple bolt.
    m.add(sphere(P(s * 0.094, 0.085, 0.03), 0.011), steel, B.head, { rigid: true });
  }
  // Nasal cavity.
  m.cut(cone(P(0, 0.07, 0.125), P(0, 0.044, 0.125), 0.006, 0.02), { k: 0.003, mat: obsidian });
  // Upper teeth: a steel bar scored into teeth.
  m.add(rbox(P(0, 0.03, 0.112), [0.045, 0.012, 0.012], 0.004), tuskSteel, B.head, { rigid: true });
  for (let i = -3; i <= 3; i++) m.cut(rbox(P(i * 0.0125 + 0.006, 0.028, 0.124), [0.0022, 0.012, 0.01], 0.001), { mat: obsidian });
  // Ventilator: a box with a dull ember behind five slats.
  m.add(rbox(P(0, -0.006, 0.088), [0.04, 0.03, 0.04], 0.01), iron, B.head, { rigid: true });
  m.add(rbox(P(0, -0.006, 0.122), [0.028, 0.018, 0.008], 0.003), ventAmber, B.head, { rigid: true });
  for (let i = -2; i <= 2; i++) m.add(rbox(P(i * 0.0115, -0.006, 0.13), [0.0036, 0.022, 0.006], 0.0012), obsidian, B.head, { rigid: true });
  for (const s of BOTH) {
    // Four tusks: a long pair from the corners of the jaw, a shorter pair beside the ventilator.
    const big = spline([P(s * 0.06, -0.03, 0.09), P(s * 0.08, 0.012, 0.126), P(s * 0.09, 0.064, 0.142), P(s * 0.084, 0.118, 0.138)], 10);
    m.add(tube(big, t => 0.0215 * (1 - t * 0.8)), tuskBone, B.head, { rigid: true });
    m.add(torus(P(s * 0.063, -0.02, 0.097), norm([s * 0.3, 0.7, 0.6]), 0.023, 0.007), obsidian, B.head, { rigid: true });
    const small = spline([P(s * 0.03, -0.036, 0.12), P(s * 0.04, 0.0, 0.146), P(s * 0.043, 0.046, 0.153)], 8);
    m.add(tube(small, t => 0.0145 * (1 - t * 0.78)), tuskBone, B.head, { rigid: true });
  }
  // Horns: thick at the temple, sweeping out and then up, ribbed like bone, with an iron collar at the root.
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.066, 0.132, 0.004), P(s * 0.11, 0.146, 0.008), 0.04, 0.008), iron, B.head, { rigid: true });
    m.add(torus(P(s * 0.108, 0.145, 0.008), norm([s * 0.94, 0.3, 0.08]), 0.039, 0.007), obsidian, B.head, { rigid: true });
    const pts = spline([
      P(s * 0.088, 0.14, 0.006),
      P(s * 0.165, 0.152, 0.018),
      P(s * 0.226, 0.2, 0.034),
      P(s * 0.242, 0.272, 0.046),
      P(s * 0.218, 0.335, 0.054),
    ], 18);
    m.add(tube(pts, t => 0.036 * (1 - t * 0.8), { ribs: 52, ribDepth: 0.0028 }), hornMat, B.head, { rigid: true });
    m.add(cone(pts[15]!, add(pts[18]!, scale(norm(sub(pts[18]!, pts[16]!)), 0.02)), 0.012, 0.002), hornTip, B.head, { rigid: true });
  }

  return sockets;
}
