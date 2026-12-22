/**
 * The Sump (Form 7743-R), the other four bodies: Haywire Clone, Static Howler, Pipe Lurker, Turned Bailiff, and the two
 * props that dress the Damaged Titan. The sheet they are built to is `docs/notes/sump-models.md`, sections 3.5 to 3.7, 4.1
 * and 4.2. Socket positions there are in metres at final size; a builder works at modelling scale, so every one is divided
 * by the archetype's scale here.
 *
 * What each outline is made of:
 *   - **clone_haywire**: the Contractor's own body and kit (`contractor.ts`, piece for piece), ruined. The left sleeve is
 *     gone to raw print-muscle, the front plate of the carrier hangs open off one strap, three print sprues stand on the
 *     spine, and the smoked visor is a pair of lit crimson lenses. Nothing else on it is red.
 *   - **howler**: a starved body with the chest levered open, five ribs a side standing out like the bars of a cage, and a
 *     rectangular PA horn bolted through the cheeks where the jaw was. The driver coil in its throat is the weakspot.
 *   - **lurker**: a stretched pale thing built to hang: long trunk and neck, arms past the knees, fingers and toes that
 *     close round a pipe. Gold-white filaments run under the skin of the back from pelvis to skull.
 *   - **turned_bailiff**: the Bailiff (`bailiffs.ts`) the works got to. The faceplate is split and half of it is gone,
 *     tallow climbs the left of the neck and shoulder round a shoulder beacon that still burns cold white, the harness
 *     has slipped off the right shoulder, and a meat hook has been through the chest plate.
 */
import type { ArchetypeDef } from '../../../src/characters/archetypes';
import type { Socket } from '../../../src/characters/format';
import { DETAIL_METAL, DETAIL_RUBBER, DETAIL_SKIN, Model, type Mat, type MatSample } from '../model';
import {
  add, at, blend, capsule, clamp, cone, cross, cut, cyl, displace, dot, ellipsoid, fbm, frameE, frameY, hexBolt, inter, mix,
  noise, norm, offset, rbox, ridged, scale, smax, sphere, spline, sstep, sub, torus, toWorld, tube, union,
  type Frame, type Shape, type V3,
} from '../sdf';
import { buildBody, handFrame, humanHead, muscleOn } from '../parts/body';
import {
  belt, boot, bracer, conform, cuirass, elbowPad, feet, groove, handsAndHead, headP, kneePad, lineH, lineV, padOn, plate, pouch, shinGuard, suit,
} from '../parts/gear';
import { bone, cloth, darkSteel, glow, hexc, leather, muscle, paintedMetal, steel } from '../parts/materials';
import { standardSockets } from '../parts/sockets';
import { B, type Side, type Sk } from '../parts/skeleton';
import { clothedBody } from './soldiers';
import { tallow, vatSkin, wetRaw, worksRubber, worksSteel } from './sumpCreaturesA';

const BOTH: readonly Side[] = [1, -1];

// ---------------------------------------------------------------------------------------------------------------------
// Palette (sump-models.md, "Colour")
// ---------------------------------------------------------------------------------------------------------------------

const BUREAU_RED: V3 = hexc(0xff2a22);
const BLOOD: V3 = hexc(0xc8101e);
const TALLOW: V3 = hexc(0xd9cf9e);
const RIB: V3 = hexc(0xe8e2d0);
const GOLD: V3 = hexc(0xffe6a0);

const mixTo = (o: MatSample, c: V3, t: number): void => {
  o.r += (c[0] - o.r) * t; o.g += (c[1] - o.g) * t; o.b += (c[2] - o.b) * t;
};

const pit: Mat = { albedo: [0.05, 0.012, 0.014], rough: 0.3, detail: DETAIL_SKIN };
const blackPit: Mat = { albedo: [0.012, 0.013, 0.016], rough: 0.5, detail: DETAIL_METAL };
const wornSteel: Mat = { ...steel, albedo: hexc(0x59636e), rough: 0.4, wear: 0.6 };
const stencilInk: Mat = { albedo: [0.78, 0.8, 0.76], rough: 0.6, detail: DETAIL_METAL, wear: 0.4 };

/**
 * What the vat leaves on kit: soaked dark and slick below a tide line at `lineY`, a pale crust along the line, and runs
 * of it below. The line wanders, so it never reads as a ruled stripe.
 */
function vatStained(base: Mat, lineY: number, strength = 1): Mat {
  return {
    ...base,
    paint: (x, y, z, s) => {
      base.paint?.(x, y, z, s);
      const d = y - (lineY + fbm(x * 5 + 3, 0.3, z * 5, 2) * 0.07 + noise(x * 22, 1, z * 22) * 0.012);
      const below = sstep(0.012, -0.02, d) * strength;
      const f = 1 - below * 0.34;
      s.r *= f; s.g *= f; s.b *= f;
      mixTo(s, [0.06, 0.085, 0.08], below * 0.22);
      s.rough += (0.28 - s.rough) * below * 0.6;
      // A broken scum line, greyer than tallow: it must not read as a painted band.
      const crust = Math.exp(-((d / 0.007) ** 2)) * sstep(-0.05, 0.22, fbm(x * 34, y * 10, z * 34, 3)) * strength;
      mixTo(s, [0.4, 0.41, 0.36], crust * 0.6);
      s.rough += (0.75 - s.rough) * crust;
      const run = sstep(0.42, 0.7, noise(x * 44 + 2, y * 2.4, z * 44)) * sstep(0.01, -0.01, d) * sstep(-0.4, -0.04, d) * strength;
      mixTo(s, [0.4, 0.4, 0.34], run * 0.35);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Shapes and placement. `land`, `band` and `flayedSkin` are lane F6's (sumpCreaturesA.ts keeps them private): the two
// traps they work round are in the shared kit, which this lane does not edit either.
// ---------------------------------------------------------------------------------------------------------------------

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

/** Skin over a raw body, torn open wherever `tear` is positive, the edge of each tear curled into a lip. */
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
 * their own direction: buried in a body that is harmless, standing free it bakes as a fan of black fins.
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

/** Distance from a point to the segment `a`..`b`. */
function segDist(x: number, y: number, z: number, a: V3, b: V3): number {
  const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp((px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez || 1e-9));
  return Math.hypot(px - ex * t, py - ey * t, pz - ez * t);
}

/** A frame that turns whatever is placed in it about the point `c` (Euler XYZ), leaving `c` where it is. */
function pivot(c: V3, rx: number, ry: number, rz: number): Frame {
  const fr = frameE([0, 0, 0], rx, ry, rz);
  const rc = toWorld(fr, c);
  return { ...fr, o: sub(c, rc) };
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
 * Tallow that has run over a surface and set: a low mound of wax on `base` at `c`, `size` across, smaller mounds round
 * it, and a run `L` long down the surface below, ending in a bead. Low and wide on purpose: a ball of it standing proud
 * reads as a horn, and a thin crust copies every fold under it and reads as crumpled paper.
 */
function tallowRun(m: Model, base: Shape, c: V3, size: number, L: number, bone: number, lumps = 3): void {
  const mound = (q: V3, r: number): Shape => {
    const n = normalAt(base, q);
    return at(frameY(add(q, scale(n, -r * 0.1)), n), ellipsoid([0, 0, 0], [r, r * 0.4, r * 0.86]));
  };
  const n0 = normalAt(base, c);
  const fr = frameY(c, n0);
  const parts: Shape[] = [mound(c, size)];
  for (let i = 0; i < lumps; i++) {
    const a = i * 2.4 + c[0] * 37 + c[1] * 11;
    const d = size * (0.72 + 0.2 * Math.sin(i * 5.1 + c[2] * 50));
    const p = add(c, add(scale(fr.x, Math.cos(a) * d), scale(fr.z, Math.sin(a) * d)));
    parts.push(mound(land(base, add(p, scale(n0, 0.07)), scale(n0, -1), 0.16), size * (0.5 + 0.12 * Math.cos(i * 3.3))));
  }
  const wax = displace(blend(size * 0.45, ...parts), (x, y, z) => fbm(x * 16, y * 16, z * 16, 2) * 0.006, 0.004);
  m.add(wax, tallow, bone, { k: 0.008 });
  if (L > 0) {
    // The run follows the surface down from the mound's lower edge.
    const h: V3 = norm([n0[0], 0, n0[2]]);
    const out: V3 = Math.hypot(n0[0], n0[2]) > 0.25 ? h : n0;
    const pts: V3[] = [];
    for (let j = 0; j <= 6; j++) {
      const t = j / 6;
      const p: V3 = [c[0] + Math.sin(t * 3 + c[0] * 60) * 0.006, c[1] - size * 0.3 - L * t, c[2]];
      pts.push(land(base, add(p, scale(out, 0.09)), scale(out, -1), 0.2));
    }
    m.add(tube(pts, t => 0.0115 - t * 0.0045), tallow, bone, { k: 0.006 });
    m.add(sphere(add(pts[6]!, scale(out, 0.004)), 0.0115), tallow, bone, { k: 0.006 });
  }
}

/** A steel staple bridging a seam at `p`: `across` is the way it spans, `out` the surface normal. */
function staple(m: Model, p: V3, across: V3, out: V3, bone: number, half = 0.017): void {
  const a = norm(across), o = norm(out);
  const c = add(p, scale(o, 0.004));
  m.add(capsule(add(c, scale(a, -half)), add(c, scale(a, half)), 0.0058), wornSteel, bone, { rigid: true });
}

/** Seven-segment strokes: enough of a stencil face for a batch number. */
const SEGMENTS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g',
};

/**
 * Stencilled characters, `h` tall, starting at `o` and running along +X, in the frame `fr`. `skin` wraps each stroke's
 * box, so the caller can keep the ink on one surface where two lie behind each other.
 */
function stencilText(m: Model, text: string, fr: Frame, o: V3, h: number, skin: (box: Shape) => Shape, ink: Mat = stencilInk): void {
  const w = h * 0.5, step = h * 0.78, t = h * 0.075;
  let cx = o[0] + w / 2;
  for (const ch of text) {
    const segs = SEGMENTS[ch] ?? '';
    const bar = (x: number, y: number, hx: number, hy: number) => m.paint(at(fr, skin(rbox([cx + x, o[1] + y, o[2]], [hx, hy, 0.08], 0.0004))), ink, 0.0008);
    for (const s of segs) {
      if (s === 'a') bar(0, h / 2 - t, w / 2, t);
      else if (s === 'g') bar(0, 0, w / 2, t);
      else if (s === 'd') bar(0, -h / 2 + t, w / 2, t);
      else if (s === 'f') bar(-w / 2 + t, h / 4, t, h / 4);
      else if (s === 'b') bar(w / 2 - t, h / 4, t, h / 4);
      else if (s === 'e') bar(-w / 2 + t, -h / 4, t, h / 4);
      else if (s === 'c') bar(w / 2 - t, -h / 4, t, h / 4);
    }
    cx += step;
  }
}

// =====================================================================================================================
// 3.5 Haywire Clone
// =====================================================================================================================

/** Where the clone's own sockets sit, in metres at final size (sump-models.md 3.5). The sprues are this lane's. */
export const CLONE_SOCKETS = {
  goggles: { bone: B.head, pos: [0, 0.075, 0.10] as V3 },
  /** Each sprue's root on the spine; it stands `len` out along `dir`. */
  sprues: [
    { name: 'sprue1', bone: B.chest, at: [0.012, 1.535, -0.085] as V3, dir: [0.1, 0.5, -1] as V3, len: 0.13 },
    { name: 'sprue2', bone: B.chest, at: [-0.008, 1.335, -0.135] as V3, dir: [-0.14, 0.22, -1] as V3, len: 0.15 },
    { name: 'sprue3', bone: B.spine, at: [0.01, 1.125, -0.105] as V3, dir: [0.1, 0.0, -1] as V3, len: 0.11 },
  ],
} as const;

/** Print resin: what the vat casts a body in before the skin takes. Waxy, a shade greyer than tallow. */
const resin: Mat = {
  albedo: [0.74, 0.72, 0.6], rough: 0.32, detail: DETAIL_SKIN,
  paint: (x, y, z, s) => {
    const n = fbm(x * 22, y * 22, z * 22, 3);
    const f = 0.84 + n * 0.3;
    s.r *= f; s.g *= f; s.b *= f;
    // Layer lines, the way a print shows them.
    const layer = 0.94 + 0.06 * Math.sin(z * 900);
    s.r *= layer; s.g *= layer; s.b *= layer;
  },
};

/** One of the twin lenses: Bureau red, lit, a dark ring between the hot centre and the rim. `cracked` puts a dead line across it. */
function lensMat(c: V3, strength: number, cracked: boolean): Mat {
  return {
    albedo: BUREAU_RED, rough: 0.12, emissive: strength, detail: DETAIL_METAL,
    paint: (x, y, _z, s) => {
      const dx = x - c[0], dy = y - c[1];
      const r = Math.hypot(dx, dy);
      const ring = sstep(0.0118, 0.0136, r) * sstep(0.0176, 0.0158, r);
      const core = sstep(0.0115, 0.004, r);
      s.r = 1; s.g = BUREAU_RED[1] + core * 0.2; s.b = BUREAU_RED[2] + core * 0.1;
      let e = strength * (0.62 + 0.38 * core) * (1 - ring * 0.9);
      const dark = ring * 0.85;
      s.r *= 1 - dark; s.g *= 1 - dark; s.b *= 1 - dark;
      if (cracked) {
        const line = Math.abs(dx * 0.5 + dy * 0.87 + 0.003 + Math.sin(dx * 500) * 0.0012);
        const k = sstep(0.0026, 0.0012, line);
        s.r *= 1 - k * 0.9; s.g *= 1 - k * 0.9; s.b *= 1 - k * 0.9;
        e *= 1 - k;
      }
      s.emissive = e;
    },
  };
}

export function clone_haywire(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const S = def.proportions.scale;
  const P = headP(sk);
  const TIDE = 1.245;
  // The Contractor's own kit colours (contractor.ts), under what the vat left on them.
  const sleeve = vatStained(cloth(0x141518, 0.2), TIDE);
  const web = cloth(0x1d1f23, 0.2);
  const polymer = vatStained(paintedMetal(0x4a4e55, 0.55, 0.6), TIDE, 0.8);
  const carbon = paintedMetal(0x26282c, 0.36, 0.5);
  const glove = leather(0x25272b);
  const flesh = vatSkin(hexc(0x9ba6a1), { veins: 1.5, rough: 0.34 });
  const raw = muscle([0, 1, 0]);

  // ---- The body: print-muscle first, then vat skin over it, which never took on the left arm and neck -----------------
  buildBody(m, sk, { mass: 1.06, skin: raw, hands: 'grip', feet: 'none' });
  humanHead(m, sk, raw, { gaunt: 0.2 });
  const body = m.snapshot();
  const armL = sk.armBones(1);
  const U = sk.pos[armL.upper]!, F = sk.pos[armL.fore]!, H = sk.pos[armL.hand]!;
  const neckL: V3 = sk.p(B.neck, 0.06, 0.02, 0);
  flayedSkin(m, body, flesh, (x, y, z) => {
    const n = fbm(x * 5.5 + 2, y * 4.2, z * 5.5, 3) + (ridged(x * 9, y * 4, z * 9, 2) - 0.55) * 0.25;
    const arm = sstep(0.13, 0.06, Math.min(segDist(x, y, z, U, F), segDist(x, y, z, F, H))) * sstep(H[1] - 0.01, H[1] + 0.07, y);
    const neck = sstep(0.12, 0.045, Math.hypot(x - neckL[0], (y - neckL[1]) * 0.75, z - neckL[2]));
    return n - 0.62 + Math.max(arm, neck) * 0.78;
  });

  // ---- The combat sleeve. The left arm of it is gone from the shoulder, and it has split at the neck and one thigh ------
  const ragged = (s: Shape, amp = 0.02): Shape => displace(s, (x, y, z) => fbm(x * 26, y * 26, z * 26, 2) * amp * 2, amp);
  const thighR = sk.legBones(-1);
  // Cut from the skinned body, not the raw one: a fold in the cloth dips 5 mm, and skin 4 mm thick would show through it.
  const skinned = m.snapshot();
  suit(m, skinned, sleeve, {
    folds: 1.1,
    exclude: [
      ...handsAndHead(sk, false), sphere(P(0, 0.1, 0.012), 0.166), ...feet(sk),
      ragged(capsule(mix(U, F, 0.2), sk.on(armL.fore, armL.hand, 1.3), 0.092)),
      ragged(sphere(sk.p(B.neck, 0.085, 0.0, 0.0), 0.068), 0.014),
      ragged(ellipsoid(sk.on(thighR.thigh, thighR.shin, 0.36, -0.05, 0, 0.05), [0.05, 0.085, 0.06]), 0.016),
    ],
  });
  m.add(padOn(skinned, 0.003, sphere(sk.p(B.handR, -0.02, 0, 0), 0.17)), glove, -1);
  for (const s of BOTH) boot(m, sk, s, leather(0x18191c));
  const under = m.snapshot();

  // ---- The carrier. The back plate is where it was; the front plate has come off its left strap and hangs open --------
  const top = 1.46, bottom = 1.2, w = 0.16, yc = (top + bottom) / 2, ph = top - bottom;
  const back = plate(m, body, 0.02, 0.016, rbox([0, yc, -0.1], [w, ph / 2, 0.14], 0.03), polymer, B.chest);
  for (const s of BOTH) groove(m, back, lineV(s * w * 0.5, bottom, top, -0.1));
  groove(m, back, lineH(yc, -w, w, -0.1));
  const hang = pivot([-0.12, 1.45, 0.13], -0.08, -0.4, -0.15);
  const frontLocal = conform(body, 0.02, 0.016, rbox([0, yc, 0.08], [w, ph / 2, 0.14], 0.03), 0.004);
  m.add(at(hang, frontLocal), polymer, B.chest, { rigid: true });
  {
    // Its seams, cut in the plate's own frame so they hang with it.
    const g = (mask: Shape) => {
      const mf = mask.f, sf = frontLocal.f;
      m.cut(at(hang, { f: (x, y, z) => { const a = mf(x, y, z); return a > 0.012 ? a : smax(a, -(sf(x, y, z) + 0.0032), 0.0008); }, lo: mask.lo, hi: mask.hi }), { detail: true, k: 0.0014 });
    };
    g(lineV(0, bottom, top - ph * 0.1, 0.1));
    g(lineH(top - ph * 0.24, -w, w, 0.1));
    g(lineH(bottom + ph * 0.22, -w, w, 0.1));
    for (const s of BOTH) g(lineV(s * w * 0.62, bottom + ph * 0.22, top - ph * 0.24, 0.1));
    // The batch stencil across it. The last three digits are each clone's own, so the bake leaves them rubbed out.
    const onPlate = (box: Shape): Shape => ({
      f: (x, y, z) => { const b = box.f(x, y, z); return b > 0.01 ? b : Math.max(b, Math.abs(body.f(x, y, z) - 0.03) - 0.014); },
      lo: box.lo, hi: box.hi,
    });
    stencilText(m, '7712-', hang, [-0.128, 1.352, 0.16], 0.04, onPlate);
    const smear: Mat = {
      ...stencilInk,
      paint: (x, y, z, s) => { const k = sstep(0.0, 0.35, fbm(x * 70, y * 30, z * 20, 3) + 0.12) * 0.55; mixTo(s, [0.2, 0.21, 0.23], 1 - k); },
    };
    for (let i = 0; i < 3; i++) m.paint(at(hang, onPlate(rbox([0.038 + i * 0.0312, 1.352, 0.16], [0.01, 0.019, 0.08], 0.002))), smear, 0.003);
  }
  // Straps. The right one still holds the plate; the left one snapped at the front and its two ends hang.
  {
    const a = land(under, [-0.11, 1.44, 0.4], [0, 0, -1]);
    const c = land(under, [-0.11, 1.44, -0.4], [0, 0, 1]);
    const o = land(under, [-0.125, 1.8, 0], [0, -1, 0]);
    m.add(blend(0.01, capsule(add(a, [0, 0, 0.014]), add(o, [0, 0.01, 0.03]), 0.016), capsule(add(o, [0, 0.01, 0.03]), add(o, [0, 0.01, -0.03]), 0.016),
      capsule(add(o, [0, 0.01, -0.03]), add(c, [0, 0, -0.012]), 0.016)), web, B.chest, { k: 0.006 });
    const cl = land(under, [0.11, 1.44, -0.4], [0, 0, 1]);
    const ol = land(under, [0.118, 1.8, -0.02], [0, -1, 0]);
    const fl = land(under, [0.1, 1.5, 0.4], [0, 0, -1]);
    m.add(blend(0.01, capsule(add(cl, [0, 0, -0.012]), add(ol, [0, 0.01, -0.02]), 0.016), capsule(add(ol, [0, 0.01, -0.02]), add(fl, [0, 0.006, 0.012]), 0.016),
      capsule(add(fl, [0, 0.006, 0.012]), add(fl, [0.012, -0.06, 0.02]), 0.014)), web, B.chest, { k: 0.006 });
    // The plate's half of it: a stub standing off the top corner.
    m.add(capsule(toWorld(hang, [0.112, 1.44, 0.165]), toWorld(hang, [0.14, 1.505, 0.15]), 0.014), web, B.chest, { rigid: true });
    m.add(rbox(toWorld(hang, [0.112, 1.43, 0.168]), [0.02, 0.014, 0.008], 0.003), darkSteel, B.chest, { rigid: true });
  }
  belt(m, sk, under, 1.02, web, steel, { width: 0.026 });
  // What is left of the pouches and the belt kit, and the straps that held the rest.
  pouch(m, land(under, [-0.09, 1.13, 0.4], [0, 0, -1]), web, { bone: B.spine, size: [0.036, 0.046, 0.022] });
  // Cast from inside the hanging arms, or belt gear welds the wrists to the pelvis.
  pouch(m, land(under, [0.266, 0.98, 0.02], [-1, 0, 0]), web, { bone: B.hips, size: [0.028, 0.044, 0.034] });
  for (const [x, z, L, lean] of [[0.1, 1, 0.19, 0.03], [-0.035, 1, 0.12, -0.015], [-0.215, 0.1, 0.24, -0.02]] as const) {
    const side = Math.abs(z) < 0.5;
    const h = side ? land(under, [x * 1.24, 1.0, 0.01], [-Math.sign(x), 0, 0]) : land(under, [x, 1.0, z * 0.45], [0, 0, -z]);
    const out: V3 = side ? [Math.sign(x), 0, 0] : [0, 0, z];
    const p0 = add(h, scale(out, 0.02)), p1 = add(h, add(scale(out, 0.034), [lean * 0.4, -L * 0.5, 0])), p2 = add(h, add(scale(out, 0.026), [lean, -L, side ? 0.012 : 0]));
    m.add(band(spline([p0, p1, p2], 8), 0.028, 0.011, out), web, B.hips, { rigid: true });
  }
  for (const s of BOTH) {
    if (s < 0) {
      kneePad(m, body, sk, s, carbon, 0.95);
      shinGuard(m, body, sk, s, polymer);
      bracer(m, body, sk, s, polymer);
    } else {
      // The left knee pad has lost its top strap and slid down the shin, skewed.
      const { shin, foot } = sk.legBones(s);
      plate(m, body, 0.016, 0.014, at(frameE(sk.on(shin, foot, 0.2, 0.012, 0, 0.05), 0.1, 0, 0.36), ellipsoid([0, 0, 0], [0.06, 0.078, 0.07])), carbon, shin);
    }
  }
  // The wrist computer is still strapped to the bare left arm. Its screen is dead.
  {
    const wrist = sk.on(armL.fore, armL.hand, 0.7, 0.0, 0.0, 0.0);
    const ax = norm(sub(H, F));
    m.add(cut(cyl(add(wrist, scale(ax, -0.014)), add(wrist, scale(ax, 0.014)), 0.043, 0.003), cyl(add(wrist, scale(ax, -0.03)), add(wrist, scale(ax, 0.03)), 0.031, 0.002)), web, armL.fore, { rigid: true });
    const box = add(wrist, [0.04, 0, 0]);
    m.add(rbox(box, [0.012, 0.032, 0.026], 0.005), darkSteel, armL.fore, { rigid: true });
    m.add(rbox(add(box, [0.0125, 0, 0]), [0.002, 0.026, 0.02], 0.002), blackPit, armL.fore, { rigid: true, detail: true });
  }
  // Holster on the right thigh, empty; knife on the left.
  m.add(rbox(sk.on(B.thighR, B.shinR, 0.3, -0.088, 0, 0.01), [0.018, 0.08, 0.036], 0.012), web, B.thighR, { rigid: true });
  m.add(rbox(sk.on(B.thighL, B.shinL, 0.35, 0.09, 0, 0.0), [0.012, 0.07, 0.02], 0.008), leather(0x1c1d20), B.thighL, { rigid: true });
  // Rolled collar, torn away on the left with the rest.
  m.add(cut(torus(sk.p(B.neck, 0, -0.03, -0.005), [0, 1, 0.12], 0.07, 0.018), sphere(sk.p(B.neck, 0.09, 0.0, 0.02), 0.07), 0.01), sleeve, B.chest, { k: 0.01 });

  // ---- Print sprues: three runners the vat never trimmed, standing on the spine ----------------------------------------
  const sockets = standardSockets(sk);
  const lipMat: Mat = { ...flesh, paint: (x, y, z, s) => { flesh.paint?.(x, y, z, s); mixTo(s, [0.6, 0.08, 0.1], sstep(-0.1, 0.25, fbm(x * 22 + 3, y * 22, z * 22, 3)) * 0.8); s.rough = 0.26; } };
  for (const sp of CLONE_SOCKETS.sprues) {
    const dir = norm(sp.dir);
    const root = land(m.snapshot(), add(sp.at, scale(dir, 0.25)), scale(dir, -1), 0.4);
    const tip = add(root, scale(dir, sp.len));
    // It has pushed out through plate and cloth: a torn hole, a swollen collar of skin, then the runner.
    m.cut(sphere(add(root, scale(dir, 0.006)), 0.04), { k: 0.008, mat: wetRaw });
    m.add(displace(torus(add(root, scale(dir, -0.012)), dir, 0.032, 0.015), (x, y, z) => fbm(x * 30, y * 30, z * 30, 2) * 0.008, 0.006), lipMat, sp.bone, { rigid: true, k: 0.006 });
    m.add(cone(add(root, scale(dir, -0.03)), tip, 0.025, 0.016), resin, sp.bone, { rigid: true });
    // The gate it was snapped at: a flange, and a stub of the cross-runner either side.
    m.add(cyl(add(tip, scale(dir, -0.008)), add(tip, scale(dir, 0.008)), 0.027, 0.004), resin, sp.bone, { rigid: true });
    const cross1 = norm(cross(dir, [0.3, 1, 0]));
    m.add(cone(add(tip, scale(dir, 0.0)), add(tip, add(scale(cross1, 0.06), scale(dir, 0.014))), 0.013, 0.009), resin, sp.bone, { rigid: true });
    m.add(cone(add(tip, scale(dir, 0.0)), add(tip, add(scale(cross1, -0.034), scale(dir, 0.006))), 0.013, 0.01), resin, sp.bone, { rigid: true });
    sockets[sp.name] = socketAt(sp.bone, scale(sub(tip, sk.pos[sp.bone]!), 1));
  }

  // ---- Head: your jaw and mouth, pale and slack, under your helmet --------------------------------------------------------
  for (const s of BOTH) m.add(ellipsoid(P(s * 0.042, -0.002, 0.058), [0.022, 0.02, 0.028]), flesh, B.head, { k: 0.026 });
  m.cut(ellipsoid(P(0.002, 0.027, 0.103), [0.02, 0.0105, 0.022]), { k: 0.004, mat: pit });
  m.add(capsule(P(-0.013, 0.017, 0.092), P(0.014, 0.0165, 0.092), 0.0064), flesh, B.head, { k: 0.008 });
  cloneHelmet(m, sk, vatStained(paintedMetal(0x4a4e55, 0.55, 0.6), 9), carbon);
  // Earpiece, dead.
  m.add(ellipsoid(P(0.088, 0.07, 0.0), [0.01, 0.018, 0.014]), darkSteel, B.head, { rigid: true });

  // ---- Staples: where the vat closed what it could not grow shut ---------------------------------------------------------
  {
    const skin2 = m.snapshot();
    // Round the stump of the sleeve at the left shoulder.
    const axis = norm(sub(F, U));
    const frA = frameY(mix(U, F, 0.2), axis);
    for (let i = 0; i < 6; i++) {
      const a = -0.5 + i * 0.62;
      const out = add(scale(frA.x, Math.cos(a)), scale(frA.z, Math.sin(a)));
      const q = land(skin2, add(frA.o, scale(out, 0.2)), scale(out, -1), 0.3);
      staple(m, q, axis, out, armL.upper);
    }
    // Up the left of the neck, and across the split thigh.
    for (let i = 0; i < 4; i++) {
      const q = land(skin2, sk.p(B.neck, 0.2, -0.03 + i * 0.026, 0.035 - i * 0.012), [-1, 0, 0], 0.3);
      staple(m, q, [0, 0.4, 1], [1, 0, 0], B.neck, 0.014);
    }
    for (let i = 0; i < 3; i++) {
      const q = land(skin2, sk.on(thighR.thigh, thighR.shin, 0.28 + i * 0.075, -0.05, 0, 0.3), [0, 0, -1], 0.4);
      staple(m, q, [1, 0, 0], [0, 0, 1], thighR.thigh);
    }
  }

  // ---- Tallow that has run and set on it -------------------------------------------------------------------------------
  {
    const s2 = m.snapshot();
    tallowRun(m, s2, land(s2, [0.16, 1.9, 0.01], [0, -1, 0], 0.7), 0.05, 0, B.chest);
    tallowRun(m, s2, land(s2, [0.17, 1.5, 0.4], [0, 0, -1], 0.7), 0.03, 0.09, B.chest, 1);
    tallowRun(m, s2, land(s2, [-0.19, 1.9, -0.03], [0, -1, 0], 0.7), 0.034, 0, B.chest, 2);
    tallowRun(m, s2, land(s2, add(toWorld(hang, [0.07, 1.42, 0.16]), [0, 0, 0.2]), [0, 0, -1], 0.4), 0.034, 0.1, B.chest, 2);
    tallowRun(m, s2, land(s2, [-0.1, 0.86, 0.4], [0, 0, -1]), 0.034, 0.07, B.thighR, 2);
    tallowRun(m, s2, land(s2, [0.03, 1.27, -0.4], [0, 0, 1]), 0.04, 0.08, B.chest, 2);
  }

  // Half of the mould stayed on his back. One untrimmed runner terminates
  // in a spare hand reaching up beside his helmet. Both arms stay free for the SMG.
  const socket: V3 = [0.156, 1.506, -0.091];
  const wrist: V3 = [0.297, 1.72, -0.127];
  m.add(cone(socket, wrist, 0.097, 0.041), wetRaw, B.chest, { k: 0.025 });
  m.add(torus(mix(socket, wrist, 0.65), sub(wrist, socket), 0.061, 0.017), carbon, B.chest, { rigid: true });
  m.add(at(frameE(add(wrist, [0.012, 0.051, 0]), 0, 0.31, -0.27),
    ellipsoid([0, 0, 0], [0.066, 0.085, 0.031])), resin, B.chest, { k: 0.016 });
  for (let i = 0; i < 4; i++) {
    const x = 0.277 + 0.03 * i, y = 1.898 - 0.014 * Math.abs(i - 1);
    const a: V3 = [x, 1.806, -0.116 - 0.009 * i];
    const b: V3 = [x + 0.018 * i, y, a[2] + 0.009];
    m.add(cone(a, b, 0.017, 0.012), resin, B.chest, { k: 0.006 });
    m.add(cone(b, add(b, [-0.012, i % 2 ? 0.014 : 0.032, 0.046]), 0.013, 0.007), resin, B.chest, { k: 0.005 });
  }
  m.add(cone([0.27, 1.76, -0.11], [0.207, 1.805, -0.076], 0.025, 0.014), resin, B.chest, { k: 0.009 });
  m.add(tube(spline([socket, [0.343, 1.53, -0.157], [0.423, 1.676, -0.18], wrist], 17),
    0.017, { ribs: 58, ribDepth: 0.003 }), carbon, B.chest, { rigid: true });
  // Print resin lifting the left side of the helmet, with torn leads down the cheek.
  m.add(displace(ellipsoid(P(0.09, 0.157, -0.004), [0.077, 0.11, 0.09]),
    (x, y, z) => fbm(x * 21, y * 16, z * 25, 3) * 0.037, 0.03), wetRaw, B.head, { rigid: true });
  for (let i = 0; i < 3; i++) {
    const z = 0.046 - i * 0.041;
    const a = P(0.035, 0.193, z), b = P(0.157, 0.115, z);
    m.add(tube(spline([a, P(0.124, 0.243 - i * 0.008, z), b, P(0.172 + i * 0.018, -0.021, 0.05),
      P(0.09, -0.06 - i * 0.016, 0.091), P(0.042, 0.016, 0.071)], 20), i === 1 ? 0.012 : 0.009),
      i === 1 ? wornSteel : carbon, B.head, { rigid: true });
  }

  const g = CLONE_SOCKETS.goggles;
  sockets.goggles = socketAt(g.bone, scale(g.pos, 1 / S));
  return sockets;
}

/**
 * The Contractor's helmet (contractor.ts, `helmetAndVisor`), after the vat: the same shell with a bite out of the left
 * temple and a crack running back from it, the red stripe and the status light gone, the chin strap hanging on one side.
 * Where the smoked visor was, a goggle band with twin round lenses, lit: the one red thing on the body.
 */
function cloneHelmet(m: Model, sk: Sk, shellMat: Mat, trim: Mat): void {
  const P = headP(sk);
  const hy = sk.pos[B.head]![1], hz = sk.pos[B.head]![2];
  const dome = ellipsoid(P(0, 0.118, -0.008), [0.106, 0.108, 0.122]);
  const below = rbox(P(0, 0.0, -0.02), [0.2, 0.072, 0.3], 0.002);
  const ears = union(...BOTH.map(s => ellipsoid(P(s * 0.1, 0.07, 0.004), [0.05, 0.038, 0.042])));
  const brow = rbox(P(0, 0.06, 0.15), [0.12, 0.072, 0.1], 0.004);
  const bite = displace(sphere(P(0.098, 0.168, 0.07), 0.042), (x, y, z) => fbm(x * 40, y * 40, z * 40, 2) * 0.016, 0.01);
  const shell = cut(cut(cut(cut(dome, below, 0.01), ears, 0.012), brow, 0.012), bite, 0.003);
  m.add(shell, shellMat, B.head, { rigid: true });
  const cuts = union(below, ears, brow);
  m.paint(cut(offset(cuts, 0.009), cuts), trim, 0.002);
  groove(m, shell, lineH(hy + 0.17, -0.14, 0.14, hz, 0.0016, 0.2));
  // The crack: from the bite back over the crown.
  groove(m, shell, tube(spline([P(0.075, 0.2, 0.05), P(0.05, 0.228, 0.0), P(0.062, 0.215, -0.045), P(0.03, 0.2, -0.09)], 14), 0.0028), 0.005);
  m.paint(tube(spline([P(0.075, 0.2, 0.05), P(0.05, 0.228, 0.0), P(0.062, 0.215, -0.045), P(0.03, 0.2, -0.09)], 14), 0.0034), blackPit, 0.001);
  // Brow guard.
  const guard = inter(ellipsoid(P(0, 0.112, 0.0), [0.112, 0.112, 0.136]), rbox(P(0, 0.138, 0.1), [0.11, 0.009, 0.07], 0.004), 0.003);
  m.add(cut(guard, ellipsoid(P(0, 0.112, -0.004), [0.1, 0.1, 0.122])), trim, B.head, { rigid: true });
  // The goggle band: the visor's own curve, cut down to a strap across the eyes.
  const outer = ellipsoid(P(0, 0.078, 0.0), [0.114, 0.112, 0.15]);
  const inner = ellipsoid(P(0, 0.078, 0.0), [0.1, 0.098, 0.136]);
  m.add(inter(cut(outer, inner), rbox(P(0, 0.091, 0.11), [0.13, 0.027, 0.1], 0.008), 0.004), trim, B.head, { rigid: true });
  // Twin lenses in steel bezels. His left one is cracked.
  for (const s of BOTH) {
    const a = P(s * 0.038, 0.09, 0.112), b = P(s * 0.042, 0.09, 0.163);
    m.add(cyl(a, b, 0.0315, 0.004), wornSteel, B.head, { rigid: true });
    m.cut(cyl(mix(a, b, 0.84), add(b, [0, 0, 0.012]), 0.0245, 0.002), { mat: blackPit });
    const c = mix(a, b, 0.84);
    m.add(cyl(mix(a, b, 0.5), mix(a, b, 0.86), 0.0246, 0.002), lensMat(c, s > 0 ? 0.85 : 1, s > 0), B.head, { rigid: true });
  }
  m.add(rbox(P(0, 0.092, 0.148), [0.012, 0.011, 0.01], 0.004), trim, B.head, { rigid: true });
  // Hinges at the temples, as the visor had.
  for (const s of BOTH) {
    m.add(cyl(P(s * 0.1, 0.112, 0.03), P(s * 0.118, 0.112, 0.03), 0.017, 0.004), trim, B.head, { rigid: true });
    m.add(rbox(P(s * 0.104, 0.112, -0.04), [0.008, 0.01, 0.05], 0.003), trim, B.head, { rigid: true });
  }
  // Chin strap: the right side holds; the left hangs from behind the ear.
  const webMat = cloth(0x1d1f23, 0.2);
  m.add(tube(spline([P(-0.094, 0.08, -0.03), P(-0.084, 0.03, -0.012), P(-0.066, -0.014, 0.024), P(-0.03, -0.042, 0.052), P(0, -0.046, 0.058)], 14), 0.0052), webMat, B.head, { rigid: true });
  m.add(rbox(P(0, -0.046, 0.058), [0.012, 0.006, 0.008], 0.002), darkSteel, B.head, { rigid: true });
  m.add(tube(spline([P(0.094, 0.08, -0.03), P(0.09, 0.03, -0.016), P(0.094, -0.03, -0.006), P(0.088, -0.075, 0.006)], 10), 0.0052), webMat, B.head, { rigid: true });
  // Tallow down the side of the shell from the bite.
  {
    const s2 = m.snapshot();
    tallowRun(m, s2, land(s2, P(0.3, 0.17, 0.0), [-1, 0, 0], 0.4), 0.03, 0.022, B.head, 2);
  }
}

// =====================================================================================================================
// 3.6 Static Howler
// =====================================================================================================================

/** The howler's own sockets, in metres at final size (sump-models.md 3.6). `speaker` is the weakspot, radius 0.20 m. */
export const HOWLER_SOCKETS = {
  speaker: { bone: B.head, pos: [0, -0.02, 0.16] as V3, radius: 0.2 },
  /** The mouth of the bell, where the wave starts. The horn's axis runs through both. */
  shriek: { bone: B.head, pos: [0, -0.02, 0.34] as V3 },
  /** The bell's mouth, final size: 0.49 m wide. */
  bellWidth: 0.49,
  bellHeight: 0.21,
} as const;

export function howler(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const S = def.proportions.scale;
  const P = headP(sk);
  const flesh = vatSkin(hexc(0x87928f), { veins: 2, sores: 0.35, rough: 0.44 });
  const raw = muscle([0, 1, 0]);
  const nail: Mat = { ...bone, albedo: [0.13, 0.13, 0.14], rough: 0.4 };
  const rubberMat = worksRubber();
  const iron = worksSteel();

  // ---- A starved body: every knuckle of the spine, the shoulder blades, the hip crests, a belly gone hollow ----------
  buildBody(m, sk, { mass: 0.58, skin: raw, hands: 'claw', nails: 0.03, nailMat: nail });
  humanHead(m, sk, raw, { gaunt: 1 });
  for (let i = 0; i < 11; i++) {
    const y = 1.52 - i * 0.052;
    m.add(ellipsoid([0, y, -0.1 + Math.abs(i - 4) * 0.003], [0.012, 0.018, 0.017]), raw, i < 6 ? B.chest : B.spine, { k: 0.016 });
  }
  for (const s of BOTH) {
    m.add(at(frameE([s * 0.082, 1.39, -0.108], 0, 0, s * 0.25), ellipsoid([0, 0, 0], [0.036, 0.062, 0.02])), raw, B.chest, { k: 0.018 });
    m.add(ellipsoid([s * 0.095, 1.0, 0.03], [0.03, 0.03, 0.06]), raw, B.hips, { k: 0.02 });
    // Clavicles standing proud.
    m.add(capsule([s * 0.02, 1.535, 0.07], [s * 0.13, 1.5, 0.03], 0.011), raw, B.chest, { k: 0.01 });
  }
  m.cut(ellipsoid([0, 1.12, 0.16], [0.1, 0.085, 0.075]), { k: 0.05 });
  // The chest, levered open: a raw trough from the collarbones to the bottom of the breastbone.
  const cav: V3 = [0, 1.345, 0.14], cavR: V3 = [0.08, 0.132, 0.096];
  m.cut(ellipsoid(cav, cavR), { k: 0.018, mat: wetRaw });
  // What is left inside: the front of the spine, and something dark that still moves.
  for (let i = 0; i < 5; i++) m.add(ellipsoid([0, 1.44 - i * 0.045, 0.036], [0.017, 0.019, 0.016]), { ...bone, albedo: [0.62, 0.3, 0.27] }, B.chest, { k: 0.006 });
  m.add(ellipsoid([0.026, 1.345, 0.056], [0.03, 0.042, 0.026]), { ...wetRaw, albedo: [0.36, 0.03, 0.05] }, B.chest, { k: 0.012 });
  // The jaw is gone, and the cheeks with it.
  m.cut(blend(0.02, rbox(P(0, -0.014, 0.085), [0.058, 0.04, 0.06], 0.02), ellipsoid(P(0, 0.02, 0.1), [0.04, 0.03, 0.04])), { k: 0.012, mat: wetRaw });
  const body = m.snapshot();
  const jawC = P(0, -0.012, 0.08);
  flayedSkin(m, body, flesh, (x, y, z) => {
    const rip = ridged(x * 8, y * 4, z * 8, 2) - 0.56 + fbm(x * 4 + 2, y * 3, z * 4, 3) * 0.9;
    const c = Math.hypot((x - cav[0]) / cavR[0], (y - cav[1]) / cavR[1], (z - cav[2]) / cavR[2]) - 1;
    const chest = sstep(0.32, -0.05, c) * 0.9;
    const jaw = sstep(0.1, 0.05, Math.hypot(x - jawC[0], (y - jawC[1]) * 1.2, z - jawC[2])) * 0.9;
    const skull = sstep(0.14, 0.1, Math.hypot(x, y - sk.pos[B.head]![1] - 0.12, z)) * 0.3;
    return rip - 0.38 + chest + jaw - skull;
  }, 0.0035);
  const skinned = m.snapshot();

  // ---- The ribs: five a side, broken off the breastbone and stood outward like the bars of an opened cage --------------
  const ribMat: Mat = {
    ...bone, albedo: RIB, rough: 0.42,
    paint: (x, y, z, s) => {
      const n = fbm(x * 40, y * 40, z * 40, 3);
      const f = 0.84 + n * 0.3;
      s.r *= f; s.g *= f; s.b *= f;
      // Wet red where each one leaves the body, and a smear along it.
      const root = sstep(0.17, 0.085, Math.abs(x)) + sstep(0.3, 0.6, fbm(x * 14 + 3, y * 30, z * 14, 2) + 0.2) * 0.5;
      mixTo(s, BLOOD, clamp(root) * 0.88);
      s.rough += (0.22 - s.rough) * clamp(root);
    },
  };
  const REACH = [0.352, 0.419, 0.446, 0.394, 0.315], RISE = [0.312, 0.237, 0.136, 0.071, 0.013], DROOP = [-0.05, -0.05, 0.016, 0.072, 0.132];
  for (const s of BOTH) {
    for (let i = 0; i < 5; i++) {
      const y = 1.452 - i * 0.05 + (s > 0 ? 0.006 : 0) * (i % 2 ? 1 : -1);
      // One on his right snapped short when the chest was opened.
      const snapped = s < 0 && i === 3;
      const reach = REACH[i]! * (s > 0 ? 1 : 0.96), rise = RISE[i]!, droop = DROOP[i]!;
      const ctrl: V3[] = [
        [s * 0.045, y - 0.01, 0.062], [s * 0.085, y + 0.004, 0.125], [s * 0.15, y + rise * 0.7, 0.205],
        [s * reach * 0.74, y + rise, 0.246],
      ];
      // They arch out, then the tips curl back and droop, as ribs do.
      if (!snapped) ctrl.push([s * reach, y + rise - droop * 0.45, 0.236], [s * (reach + 0.03), y + rise - droop, i === 0 ? 0.118 : 0.188]);
      const pts = spline(ctrl, snapped ? 12 : 20);
      m.add(tube(pts, t => (t > 0.9 && !snapped ? 0.013 - (t - 0.9) * 0.08 : 0.025 - t * 0.013)), ribMat, B.chest, { rigid: true });
    }
  }

  // ---- Works rubber: trousers gone to rags at the shin, a rolled waist, the braces hanging ---------------------------------
  {
    const f = skinned.f;
    const maskf = rbox([0, 0.68, 0], [0.2, 0.36, 0.3], 0.002).f;
    m.add({
      f: (x, y, z) => {
        const k = maskf(x, y, z);
        if (k > 0.03) return k;
        const d0 = f(x, y, z) - 0.011;
        if (d0 > 0.04 || d0 < -0.04) return Math.max(d0, k);
        const fold = Math.max(0, ridged(x * 6, y * 13, z * 6, 2) - 0.6) * 0.02;
        const hem = 0.39 + fbm(x * 16 + 2, 0.5, z * 16, 2) * 0.12 - y;
        return smax(smax(d0 - fold, hem, 0.004), k, 0.004);
      },
      lo: [-0.22, 0.3, -0.3], hi: [0.22, 1.05, 0.3],
    }, rubberMat, -1);
    m.add(padOn(skinned, 0.02, rbox([0, 1.015, 0], [0.19, 0.02, 0.3], 0.004), 0.006), rubberMat, B.hips);
    for (const [x, L, lean] of [[0.07, 0.3, 0.03], [-0.085, 0.22, -0.02]] as const) {
      const h = land(skinned, [x, 1.0, 0.4], [0, 0, -1]);
      m.add(band(spline([add(h, [0, 0, 0.026]), add(h, [lean * 0.5, -L * 0.5, 0.045]), add(h, [lean, -L, 0.04])], 8), 0.03, 0.011, [0, 0, 1]), rubberMat, B.hips, { rigid: true });
      m.add(rbox(add(h, [lean, -L - 0.004, 0.044]), [0.019, 0.016, 0.008], 0.004), iron, B.hips, { rigid: true });
    }
  }

  // ---- The eye sockets: all the face it has left -----------------------------------------------------------------------
  for (const s of BOTH) {
    m.cut(sphere(P(s * 0.036, 0.093, 0.1), 0.021), { k: 0.006, mat: pit });
    m.add(sphere(P(s * 0.035, 0.092, 0.079), 0.0105), { albedo: [0.7, 0.7, 0.62], rough: 0.2, detail: DETAIL_SKIN }, B.head, { rigid: true });
  }

  // ---- The horn ----------------------------------------------------------------------------------------------------------
  const amber: V3 = [def.accent[0], def.accent[1], def.accent[2]];
  paHorn(m, sk, S, amber);

  // Teeth have started growing on the rolled lip of the loudspeaker. Its glowing
  // voice coil sits deeper than the bite, so the opening stays legible from the side.
  const bell = HOWLER_SOCKETS.shriek.pos;
  const bellY = bell[1] / S, bellZ = bell[2] / S;
  for (const s of BOTH) {
    const y = bellY + s * (HOWLER_SOCKETS.bellHeight / S / 2 - 0.009);
    m.add(capsule(P(-0.178, y, bellZ), P(0.178, y, bellZ), 0.017), wetRaw, B.head, { rigid: true });
    for (let i = -5; i <= 5; i++) {
      const x = i * 0.034 + 0.008 * s;
      const h = 0.043 + 0.032 * Math.abs(Math.sin(i * 2.4 + s));
      m.add(cone(P(x, y, bellZ), P(x * 0.94, y - s * h, bellZ + 0.017), 0.015, 0.002),
        bone, B.head, { rigid: true });
    }
    // Rib tips fan up around the shoulders. The two return cables and a row of
    // ferrules turn the upper pair into the terminals of a giant tuning fork.
    const end: V3 = [s * 0.382, 1.808, 0.118];
    m.add(tube(spline([[s * 0.064, 1.41, -0.054], [s * 0.252, 1.455, -0.12],
      [s * 0.407, 1.626, -0.049], end], 15), 0.018, { ribs: 65, ribDepth: 0.004 }), rubberMat, B.chest, { rigid: true });
    m.add(cyl(add(end, [0, -0.05, 0]), add(end, [0, 0.064, 0]), 0.031, 0.006), iron, B.chest, { rigid: true });
    for (const dy of [0.012, 0.04]) m.add(torus(add(end, [0, dy, 0]), [0, 1, 0], 0.031, 0.006),
      glow(amber, 0.65), B.chest, { rigid: true });
  }
  m.add(torus(P(0, bellY, bellZ - 0.066), [0, 0, 1], 0.049, 0.008), glow(amber, 0.95), B.head, { rigid: true });

  // ---- The cable: out of the driver, in at the throat, and down into the open chest. Each length rides one bone, and each
  // joint between them is buried in a grommet, so the head can go right back without the cable parting.
  {
    const hb = sk.pos[B.head]!;
    const top: V3 = [hb[0] + 0.004, hb[1] - 0.068, hb[2] + 0.03];
    const pitT: V3 = [0.006, 1.515, 0.058];
    m.add(sphere(top, 0.026), rubberMat, B.head, { rigid: true });
    m.add(tube(spline([top, [0.012, 1.535, 0.052], pitT], 8), 0.0135, { ribs: 110, ribDepth: 0.002 }), rubberMat, B.neck, { rigid: true });
    m.add(displace(sphere(pitT, 0.027), (x, y, z) => fbm(x * 30, y * 30, z * 30, 2) * 0.006, 0.005), { ...wetRaw, albedo: [0.5, 0.12, 0.13] }, B.chest, { rigid: true });
    m.add(tube(spline([pitT, [0.0, 1.47, 0.085], [-0.014, 1.4, 0.082], [0.02, 1.34, 0.06]], 16), 0.0135, { ribs: 110, ribDepth: 0.002 }), rubberMat, B.chest, { rigid: true });
    // Thin comms wire pulled out between the ribs on his left, hanging to the waist.
    const wire: Mat = { albedo: [0.07, 0.075, 0.085], rough: 0.5, detail: DETAIL_RUBBER };
    m.add(tube(spline([[0.03, 1.33, 0.07], [0.09, 1.3, 0.13], [0.13, 1.2, 0.14], [0.125, 1.08, 0.115], [0.14, 1.0, 0.11]], 18), 0.0068), wire, B.chest, { rigid: true });
    m.add(tube(spline([[0.02, 1.38, 0.07], [0.07, 1.36, 0.14], [0.155, 1.3, 0.17], [0.17, 1.16, 0.14]], 14), 0.0064), wire, B.chest, { rigid: true });
    // And down the back to a junction box bolted to the left shoulder blade.
    const jb: V3 = [0.075, 1.36, -0.135];
    m.add(rbox(jb, [0.036, 0.046, 0.018], 0.006), paintedMetal(0x4a4e55, 0.5, 1), B.chest, { rigid: true });
    for (const [dx, dy] of [[-0.024, 0.034], [0.024, 0.034], [-0.024, -0.034], [0.024, -0.034]] as const) m.add(sphere(add(jb, [dx, dy, -0.018]), 0.0075), wornSteel, B.chest, { rigid: true });
    m.add(tube(spline([add(jb, [0, 0.046, -0.004]), [0.06, 1.5, -0.105], [0.03, 1.56, -0.07]], 10), 0.0075), wire, B.chest, { rigid: true });
    m.add(tube(spline([add(jb, [-0.01, -0.046, -0.004]), [0.03, 1.22, -0.125], [0.05, 1.08, -0.12]], 10), 0.0068), wire, B.chest, { rigid: true });
  }

  const sockets = standardSockets(sk);
  // The ragged trousers must split above the knees to allow opposite strides.
  m.cut(rbox([0, 0.364, 0], [0.012, 0.484, 0.255], 0.01), { k: 0.012, mat: rubberMat });
  sockets.speaker = socketAt(B.head, scale(HOWLER_SOCKETS.speaker.pos, 1 / S));
  sockets.shriek = socketAt(B.head, scale(HOWLER_SOCKETS.shriek.pos, 1 / S));
  return sockets;
}

/**
 * The PA horn: a rectangular bell that flares from a throat where the jaw was to a mouth wider than the skull, on a
 * driver can bolted through the cheeks. Bureau grey chipped to steel, a faded band and an asset number stencilled on
 * it, a crack down from the top rim. Deep in the throat a grille, and behind it the driver coil: thin lit amber lines.
 */
function paHorn(m: Model, sk: Sk, S: number, amber: V3): void {
  const P = headP(sk);
  const hb = sk.pos[B.head]!;
  const ox = hb[0], oy = hb[1] + HOWLER_SOCKETS.shriek.pos[1] / S, oz = hb[2];
  const z0 = 0.042, z1 = HOWLER_SOCKETS.shriek.pos[2] / S;
  const W0 = 0.043, W1 = HOWLER_SOCKETS.bellWidth / S / 2, H0 = 0.034, H1 = HOWLER_SOCKETS.bellHeight / S / 2;
  const WALL = 0.0115, FLARE = 2.3;
  /** Distance to the bell's mid-surface in the plane across the axis: negative inside. */
  const d2 = (x: number, y: number, lz: number): number => {
    const t = clamp((lz - z0) / (z1 - z0));
    const e = Math.pow(t, FLARE);
    const rc = 0.012 + 0.022 * t;
    const qx = Math.abs(x - ox) - (W0 + (W1 - W0) * e - rc), qy = Math.abs(y - oy) - (H0 + (H1 - H0) * e - rc);
    return Math.hypot(qx > 0 ? qx : 0, qy > 0 ? qy : 0) + Math.min(Math.max(qx, qy), 0) - rc;
  };
  const lo: V3 = [ox - W1 - 0.03, oy - H1 - 0.03, oz + z0 - 0.01], hi: V3 = [ox + W1 + 0.03, oy + H1 + 0.03, oz + z1 + 0.02];
  // A bite out of the top rim on his right, where the crack starts.
  const chipC: V3 = [ox - 0.085, oy + H1, oz + z1];
  const bell: Shape = {
    // The wall slopes up to 58 degrees at the mouth, so the in-plane distance overstates the true one: scaled down to stay honest.
    f: (x, y, z) => {
      const lz = z - oz;
      const wall = (Math.abs(d2(x, y, lz)) - WALL) * 0.54;
      const cap = lz < z0 ? z0 - lz : lz - z1;
      return smax(wall, cap, 0.003);
    },
    lo, hi,
  };
  const base = paintedMetal(0x4a4e55, 0.5, 1);
  const hornMat: Mat = {
    ...base,
    paint: (x, y, z, s) => {
      base.paint!(x, y, z, s);
      const lz = z - oz;
      const t = clamp((lz - z0) / (z1 - z0));
      if (d2(x, y, lz) < 0) {
        // Inside the bell: unpainted, sooted toward the throat.
        const soot = sstep(0.75, 0.05, t);
        s.r *= 0.62; s.g *= 0.64; s.b *= 0.68;
        mixTo(s, [0.025, 0.027, 0.032], soot * 0.85);
        s.rough += (0.75 - s.rough) * soot;
      } else {
        // A faded stencil band round the outside, a hand's width back from the rim.
        const bandK = sstep(0.045, 0.036, Math.abs(t - 0.84)) * sstep(-0.2, 0.25, fbm(x * 26 + 4, y * 26, z * 26, 3) + 0.1);
        mixTo(s, [0.66, 0.67, 0.62], bandK * 0.6);
      }
    },
  };
  m.add(cut(bell, displace(sphere(chipC, 0.034), (x, y, z) => fbm(x * 50, y * 50, z * 50, 2) * 0.014, 0.008), 0.003), hornMat, B.head, { rigid: true });
  // A rolled bead round the mouth, and a stiffening band two-thirds of the way out.
  const ring = (zr: number, r: number, outside: number): Shape => ({
    f: (x, y, z) => Math.hypot(d2(x, y, zr) - outside, z - oz - zr) - r,
    lo: [lo[0], lo[1], oz + zr - r - 0.01], hi: [hi[0], hi[1], oz + zr + r + 0.01],
  });
  m.add(cut(ring(z1 - 0.004, 0.0135, 0.004), sphere(chipC, 0.036), 0.003), iron2, B.head, { rigid: true });
  m.add(ring(z0 + (z1 - z0) * 0.62, 0.0095, WALL + 0.003), iron2, B.head, { rigid: true });
  // Gussets: four fins from the driver out along the top and bottom of the bell, dying away before the band.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const fx = ox + sx * 0.03;
      m.add({
        f: (x, y, z) => {
          const lz = z - oz;
          const t = clamp((lz - z0) / (z1 - z0));
          const d = d2(x, y, lz);
          const h = 0.034 * (1 - t / 0.6);
          const cap = lz < z0 - 0.02 ? z0 - 0.02 - lz : lz - z1;
          return Math.max(Math.abs(x - fx - sx * t * 0.07) - 0.0075, (d - WALL - h) * 0.54, -d * 0.54, (oy - y) * sy + 0.01, cap);
        },
        lo: [fx - 0.09, oy - H1 - 0.05, oz + z0 - 0.03], hi: [fx + 0.09, oy + H1 + 0.05, oz + z0 + (z1 - z0) * 0.62],
      }, iron2, B.head, { rigid: true });
    }
  }
  // The crack: down the top of the bell from the bite, and through to the inside face.
  {
    const topY = (lz: number) => { const t = clamp((lz - z0) / (z1 - z0)); return oy + H0 + (H1 - H0) * Math.pow(t, FLARE); };
    const path = (dy: number): V3[] => [[1, 0.0], [0.86, 0.02], [0.74, -0.012], [0.6, 0.026], [0.46, 0.012], [0.34, 0.03]].map(([t, wob]) => {
      const lz = z0 + (z1 - z0) * t!;
      return [ox - 0.08 + (1 - t!) * 0.09 + wob!, topY(lz) + dy, oz + lz] as V3;
    });
    for (const dy of [WALL, -WALL]) {
      m.cut(tube(path(dy), 0.0038), { detail: true, mat: blackPit });
      m.paint(tube(path(dy), 0.0042), blackPit, 0.0012);
    }
    // The asset number, stencilled on the top where a rigger would read it: glyph tops toward the driver.
    const fr: Frame = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] };
    const zc = oz + z0 + (z1 - z0) * 0.8;
    // The wrapper is handed the stroke in the text's own frame (x across, y toward the driver, z up): back to the bell's to test it.
    const outside = (box: Shape): Shape => ({ f: (x, y, z) => Math.max(box.f(x, y, z), 0.003 - d2(x, z, -y - oz)), lo: box.lo, hi: box.hi });
    stencilText(m, '7743-12', fr, [ox + 0.03, -zc, topY(z0 + (z1 - z0) * 0.8) + 0.01], 0.03, outside);
  }
  // The driver: a finned can behind the throat, where the jaw hinged.
  const dA: V3 = [ox, oy - 0.004, oz - 0.012], dB: V3 = [ox, oy, oz + z0 + 0.014];
  m.add(cyl(dA, dB, 0.047, 0.006), darkSteel, B.head, { rigid: true });
  for (const t of [0.22, 0.52]) m.add(cyl(mix(dA, dB, t - 0.07), mix(dA, dB, t + 0.07), 0.056, 0.003), iron2, B.head, { rigid: true });
  m.add(rbox([ox, oy, oz + z0 + 0.012], [W0 + 0.016, H0 + 0.016, 0.012], 0.006), iron2, B.head, { rigid: true });
  // The yoke: a strap up each side to a bolt through what is left of the cheek.
  for (const s of BOTH) {
    const cheek = P(s * 0.079, 0.056, 0.012);
    m.add(blend(0.006, capsule([ox + s * 0.05, oy + 0.004, oz + 0.018], add(cheek, [0, -0.006, 0.004]), 0.0105), ellipsoid(cheek, [0.009, 0.022, 0.022])), iron2, B.head, { rigid: true });
    m.add(hexBolt(add(cheek, [s * 0.008, 0, 0]), [s, 0, 0.05], 0.0135, 0.009), wornSteel, B.head, { rigid: true });
    m.add(hexBolt([ox + s * 0.058, oy + 0.004, oz + 0.02], [s, 0, 0], 0.011, 0.007), wornSteel, B.head, { rigid: true });
  }
  // The grille across the throat. Slats of dark steel; between them the coil shows as thin amber lines.
  const zg = z0 + 0.03;
  const gw = W0 + (W1 - W0) * Math.pow((zg - z0) / (z1 - z0), FLARE), gh = H0 + (H1 - H0) * Math.pow((zg - z0) / (z1 - z0), FLARE);
  const PITCH = 0.0125;
  const grille: Mat = {
    albedo: [0.06, 0.063, 0.07], rough: 0.5, metal: 0.8, detail: DETAIL_METAL,
    paint: (x, y, _z, s) => {
      const u = (y - oy) / PITCH + 0.5;
      const fr = u - Math.floor(u);
      const slot = sstep(0.3, 0.4, fr) * sstep(0.7, 0.6, fr) * sstep(gw - 0.004, gw - 0.012, Math.abs(x - ox)) * sstep(gh - 0.002, gh - 0.008, Math.abs(y - oy));
      // The coil is hottest in the middle.
      const hot = 1 - 0.45 * clamp(Math.hypot((x - ox) / gw, (y - oy) / gh));
      s.r += (amber[0] - s.r) * slot; s.g += (amber[1] * (0.75 + 0.25 * hot) - s.g) * slot; s.b += (amber[2] - s.b) * slot;
      s.emissive = slot * hot;
      s.metal *= 1 - slot;
    },
  };
  m.add(rbox([ox, oy, oz + zg], [gw + 0.012, gh + 0.012, 0.007], 0.003), grille, B.head, { rigid: true });
}

const iron2: Mat = paintedMetal(0x2a2f36, 0.5, 1);

// =====================================================================================================================
// 3.7 Pipe Lurker
// =====================================================================================================================

/** The lurker's own sockets, in metres at final size (sump-models.md 3.7). */
export const LURKER_SOCKETS = {
  /** Where the snare leaves. */
  tendril: { bone: B.head, pos: [0, -0.03, 0.12] as V3 },
  /** `filament0..5`: heights up the back, pelvis to skull, at modelling scale; each rides the bone beside it. */
  filaments: [
    { bone: B.hips, y: 1.0 }, { bone: B.spine, y: 1.17 }, { bone: B.chest, y: 1.34 }, { bone: B.chest, y: 1.52 }, { bone: B.neck, y: 1.69 }, { bone: B.head, y: 1.85 },
  ],
} as const;

/**
 * Paler than any other Tallow body, close to hairless, almost bloodless: thin skin with the cold showing through. The
 * sheet's `#c9cdc6` is the lightest it gets; under the works' lamps a flat coat of that burns out to white, so it is
 * broken with grey-blue in the hollows and a web of veins.
 */
const lurkerSkin: Mat = {
  albedo: hexc(0xc9cdc6), rough: 0.42, detail: DETAIL_SKIN,
  paint: (x, y, z, s) => {
    const n = fbm(x * 6, y * 6, z * 6, 4);
    const f = 0.8 + n * 0.26;
    s.r *= f; s.g *= f; s.b *= f;
    mixTo(s, [0.5, 0.56, 0.6], sstep(0.05, 0.42, fbm(x * 3 + 8, y * 3, z * 3, 3)) * 0.42);
    mixTo(s, [0.4, 0.47, 0.6], sstep(0.68, 0.82, ridged(x * 15, y * 9, z * 15, 3)) * 0.3);
    mixTo(s, [0.42, 0.47, 0.58], sstep(0.72, 0.82, ridged(x * 5 + 3, y * 4, z * 5, 2)) * 0.28);
    s.rough += n * 0.12;
  },
};
/** What the skin goes to at the ends of the fingers and toes. */
const lurkerDark: Mat = { albedo: [0.1, 0.105, 0.125], rough: 0.5, detail: DETAIL_SKIN };

/**
 * The lurker's arms and legs. The stock limbs are sized for a man's hips: on a pelvis this narrow the thighs fuse into
 * one column. These are bone and cord: thin shafts, a knot at each joint, a strap of muscle on each length.
 */
function lurkerLimbs(m: Model, sk: Sk, mat: Mat): void {
  for (const s of BOTH) {
    const { upper, fore, hand } = sk.armBones(s);
    const U = sk.pos[upper]!, F = sk.pos[fore]!, H = sk.pos[hand]!;
    m.add(cone(U, F, 0.035, 0.025), mat, upper, { k: 0.03 });
    m.add(sphere(add(U, [s * 0.004, 0.004, 0]), 0.045), mat, upper, { k: 0.03 });
    m.add(muscleOn(U, F, 0.34, [0, 0, 0.012], [0.028, 0.1, 0.03]), mat, upper, { k: 0.02 });
    m.add(muscleOn(U, F, 0.42, [s * 0.006, 0, -0.014], [0.027, 0.12, 0.028]), mat, upper, { k: 0.02 });
    m.add(sphere(add(F, [0, 0, -0.01]), 0.034), mat, fore, { k: 0.02 });
    m.add(cone(F, H, 0.027, 0.018), mat, fore, { k: 0.02 });
    m.add(muscleOn(F, H, 0.24, [s * 0.005, 0, 0.006], [0.027, 0.095, 0.027]), mat, fore, { k: 0.018 });
    m.add(ellipsoid(add(H, [s * 0.004, 0.01, 0]), [0.022, 0.02, 0.028]), mat, fore, { k: 0.012 });
    const { thigh, shin, foot } = sk.legBones(s);
    const T = sk.pos[thigh]!, K = sk.pos[shin]!, A = sk.pos[foot]!;
    m.add(cone(T, K, 0.05, 0.033), mat, thigh, { k: 0.04 });
    m.add(muscleOn(T, K, 0.36, [s * 0.006, 0, 0.02], [0.036, 0.17, 0.04]), mat, thigh, { k: 0.025 });
    m.add(muscleOn(T, K, 0.42, [s * 0.008, 0, -0.024], [0.034, 0.17, 0.036]), mat, thigh, { k: 0.025 });
    m.add(ellipsoid(add(K, [0, 0.004, 0.016]), [0.037, 0.045, 0.04]), mat, shin, { k: 0.02 });
    m.add(cone(K, A, 0.032, 0.021), mat, shin, { k: 0.02 });
    m.add(muscleOn(K, A, 0.26, [s * 0.004, 0, -0.02], [0.029, 0.11, 0.032]), mat, shin, { k: 0.02 });
    m.add(sphere(A, 0.026), mat, foot, { k: 0.014 });
  }
}

/** A chain of finger bones in a hand's frame: `curl` bends each toward the palm (+x), `splay` leans it toward the thumb. */
function digit(fr: Frame, base: V3, lens: readonly number[], curl: readonly number[], splay: number): V3[] {
  const pts: V3[] = [base];
  let ang = 0, cur = base;
  for (let i = 0; i < lens.length; i++) {
    ang += curl[i]!;
    cur = add(cur, scale(norm([Math.sin(ang), Math.cos(ang), splay]), lens[i]!));
    pts.push(cur);
  }
  return pts.map(p => add(fr.o, add(add(scale(fr.x, p[0]), scale(fr.y, p[1])), scale(fr.z, p[2]))));
}

export function lurker(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const S = def.proportions.scale;
  const P = headP(sk);
  const skinM = lurkerSkin;
  const hipY = sk.pos[B.hips]![1], chestY = sk.pos[B.chest]![1], neckP = sk.pos[B.neck]!, headPos = sk.pos[B.head]!;
  const shY = sk.pos[B.upperArmL]![1], shX = sk.pos[B.upperArmL]![0];

  // ---- The trunk: its own, because the rig's is stretched. A narrow pelvis, a long pinched waist, a deep keel of a chest ---
  m.add(ellipsoid([0, hipY + 0.005, -0.004], [0.1, 0.1, 0.086]), skinM, B.hips, { k: 0.05 });
  for (const s of BOTH) {
    m.add(ellipsoid([s * 0.056, hipY - 0.055, -0.058], [0.058, 0.085, 0.062]), skinM, B.hips, { k: 0.04 });
    m.add(ellipsoid([s * 0.082, hipY + 0.05, 0.022], [0.024, 0.03, 0.055]), skinM, B.hips, { k: 0.02 });
  }
  m.add(ellipsoid([0, hipY + 0.16, 0.0], [0.078, 0.14, 0.064]), skinM, B.spine, { k: 0.06 });
  const rc: V3 = [0, chestY + 0.13, 0.004], rr: V3 = [0.116, 0.215, 0.098];
  m.add(ellipsoid(rc, rr), skinM, B.chest, { k: 0.07 });
  for (const s of BOTH) {
    m.add(ellipsoid([s * 0.05, chestY + 0.02, 0.03], [0.06, 0.09, 0.07]), skinM, B.chest, { k: 0.04 });
    // Collarbones, and the shoulder blades standing off the back.
    m.add(cone([s * 0.022, shY + 0.036, 0.03], [s * (shX - 0.006), shY + 0.012, 0.0], 0.019, 0.026), skinM, B.chest, { k: 0.03 });
    m.add(at(frameE([s * 0.07, shY - 0.06, -0.078], 0.1, 0, s * 0.3), ellipsoid([0, 0, 0], [0.024, 0.056, 0.014])), skinM, B.chest, { k: 0.04 });
    m.add(cone([s * 0.03, shY + 0.01, -0.03], [s * shX, shY, -0.006], 0.04, 0.034), skinM, B.chest, { k: 0.04 });
  }
  // The belly, sucked in under the ribs.
  m.cut(ellipsoid([0, hipY + 0.19, 0.1], [0.064, 0.1, 0.05]), { k: 0.05 });
  // The neck: twice a man's, corded at the front.
  m.add(cone([0, shY + 0.02, 0.0], [0, headPos[1] + 0.03, headPos[2]], 0.046, 0.035), skinM, B.neck, { k: 0.035 });
  for (const s of BOTH) m.add(capsule([s * 0.012, shY + 0.035, 0.036], [s * 0.05, headPos[1] + 0.04, headPos[2] - 0.012], 0.012), skinM, B.neck, { k: 0.014 });
  // Ribs under the skin, round the flanks from the spine to the keel.
  for (const s of BOTH) {
    for (let i = 0; i < 8; i++) {
      const y0 = rc[1] + 0.15 - i * 0.043;
      const pts: V3[] = [];
      for (let j = 0; j <= 7; j++) {
        const th = 2.7 - (j / 7) * 2.25;
        const y = y0 - (j / 7) * 0.05;
        const k = Math.sqrt(Math.max(0.02, 1 - ((y - rc[1]) / rr[1]) ** 2)) * 0.97;
        pts.push([s * rr[0] * Math.sin(th) * k, y, rc[2] + rr[2] * Math.cos(th) * k]);
      }
      m.add(tube(spline(pts, 14), 0.0095), skinM, B.chest, { k: 0.012 });
    }
  }

  // ---- Limbs ----------------------------------------------------------------------------------------------------------------
  lurkerLimbs(m, sk, skinM);

  // ---- Hands: a long palm and four fingers that close into a hook, each joint a knot, the thumb set against them ----------
  const sockets = standardSockets(sk);
  const tips: V3[] = [];
  for (const s of BOTH) {
    const hb = sk.armBones(s).hand;
    const fr = handFrame(sk, s);
    const W = (p: V3): V3 => add(fr.o, add(add(scale(fr.x, p[0]), scale(fr.y, p[1])), scale(fr.z, p[2])));
    m.add(at({ o: W([0, 0.062, 0]), x: fr.x, y: fr.y, z: fr.z }, rbox([0, 0, 0], [0.014, 0.062, 0.036], 0.012)), skinM, hb, { k: 0.016 });
    const zs = [0.028, 0.0095, -0.0095, -0.028], lf = [0.96, 1.06, 1, 0.8];
    for (let f = 0; f < 4; f++) {
      const l = lf[f]!;
      const pts = digit(fr, [0.002, 0.12, zs[f]!], [0.07 * l, 0.05 * l, 0.04 * l], [0.42, 0.85, 0.95], (f - 1.5) * 0.06);
      for (let i = 0; i < 3; i++) {
        m.add(cone(pts[i]!, pts[i + 1]!, 0.0092 - i * 0.0008, 0.0084 - i * 0.0008), skinM, hb, { k: 0.004 });
        m.add(sphere(pts[i]!, 0.0112 - i * 0.0008), skinM, hb, { k: 0.004 });
      }
      const tip = pts[3]!, d = norm(sub(pts[3]!, pts[2]!));
      m.add(cone(tip, add(tip, scale(d, 0.026)), 0.0075, 0.0015), lurkerDark, hb, { k: 0.002 });
      tips.push(tip);
    }
    const th = digit(fr, [0.012, 0.03, 0.034], [0.05, 0.042, 0.034], [0.5, 0.45, 0.5], 0.9);
    for (let i = 0; i < 3; i++) m.add(cone(th[i]!, th[i + 1]!, 0.0118 - i * 0.0014, 0.0104 - i * 0.0014), skinM, hb, { k: 0.006 });
    m.add(cone(th[3]!, add(th[3]!, scale(norm(sub(th[3]!, th[2]!)), 0.022)), 0.007, 0.0015), lurkerDark, hb, { k: 0.002 });
    tips.push(th[3]!);
    // `gripL`, `gripR`: the hollow of the hook, where a pipe sits.
    const grip = add(scale(fr.x, 0.032), scale(fr.y, 0.155));
    sockets[s > 0 ? 'gripL' : 'gripR'] = socketAt(hb, grip);
  }

  // ---- Feet: a second pair of hands. A narrow heel, a long arch, four toes that curl and a big toe set apart ---------------
  for (const s of BOTH) {
    const { foot } = sk.legBones(s);
    const x = sk.pos[foot]![0];
    const parts: Shape[] = [
      ellipsoid([x, 0.036, -0.04], [0.029, 0.038, 0.046]),
      cone([x, 0.06, -0.006], [x + s * 0.002, 0.036, 0.115], 0.03, 0.025),
      ellipsoid([x + s * 0.004, 0.027, 0.125], [0.04, 0.025, 0.04]),
    ];
    const toes: Shape[] = [];
    for (let i = 0; i < 4; i++) {
      const tx = x + s * (0.03 - i * 0.017), spread = s * (0.012 - i * 0.008);
      const L = 1 - i * 0.07;
      const pts: V3[] = [[tx, 0.024, 0.15], [tx + spread * 0.5, 0.036, 0.15 + 0.052 * L], [tx + spread, 0.03, 0.15 + 0.092 * L], [tx + spread * 1.2, 0.012, 0.15 + 0.118 * L]];
      toes.push(tube(spline(pts, 10), t => 0.0105 - t * 0.0035));
      for (const j of [1, 2]) toes.push(sphere(pts[j]!, 0.0115 - j * 0.001));
      tips.push(pts[3]!);
    }
    // The big toe turns inward, with clearance between the two feet at bind.
    const b0: V3 = [x - s * 0.026, 0.026, 0.11], b1: V3 = [x - s * 0.043, 0.03, 0.158], b2: V3 = [x - s * 0.045, 0.014, 0.196];
    toes.push(tube(spline([b0, b1, b2], 8), t => 0.0135 - t * 0.004), sphere(b1, 0.0135));
    tips.push(b2);
    const whole = blend(0.018, ...parts, blend(0.005, ...toes));
    m.add(inter(whole, rbox([x, 0.25, 0.06], [0.2, 0.25, 0.4], 0.001), 0.006), skinM, foot, { k: 0.016 });
    sockets[s > 0 ? 'toeL' : 'toeR'] = socketAt(foot, [0, -0.045, 0.2]);
  }

  // ---- Head: a long hairless skull, the nose gone to two slits, a round mouth low on the face for the snare to leave by ----
  humanHead(m, sk, skinM, { gaunt: 0.9 });
  m.add(ellipsoid(P(0, 0.128, -0.045), [0.074, 0.084, 0.098]), skinM, B.head, { k: 0.03 });
  m.cut(ellipsoid(P(0, 0.08, 0.13), [0.034, 0.042, 0.024]), { k: 0.014 });
  for (const s of BOTH) {
    m.cut(capsule(P(s * 0.009, 0.066, 0.107), P(s * 0.013, 0.05, 0.106), 0.0042), { k: 0.002, mat: pit });
    // The brow comes down over the eye.
    m.add(capsule(P(s * 0.014, 0.116, 0.09), P(s * 0.062, 0.108, 0.07), 0.012), skinM, B.head, { k: 0.016 });
  }
  const T = LURKER_SOCKETS.tendril;
  const mouth = P(T.pos[0] / S, T.pos[1] / S + 0.03, T.pos[2] / S - 0.008);
  m.add(ellipsoid(add(mouth, [0, -0.004, -0.014]), [0.03, 0.03, 0.026]), skinM, B.head, { k: 0.016 });
  m.cut(ellipsoid(add(mouth, [0, 0, 0.012]), [0.013, 0.016, 0.022]), { k: 0.006, mat: pit });
  // Puckers round it: texture only.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    m.cut(capsule(add(mouth, [Math.cos(a) * 0.015, Math.sin(a) * 0.018, 0.01]), add(mouth, [Math.cos(a) * 0.027, Math.sin(a) * 0.03, 0.002]), 0.002), { detail: true });
  }
  // Eyes: small, deep, lit the colour of tallow.
  const eyeMat = glow(GOLD, 0.45);
  for (const s of BOTH) {
    m.cut(sphere(P(s * 0.036, 0.09, 0.098), 0.019), { k: 0.006, mat: blackPit });
    m.add(sphere(P(s * 0.035, 0.09, 0.08), 0.0098), eyeMat, B.head, { rigid: true });
  }

  // ---- The spine: every vertebra standing off the back from the pelvis to the skull ----------------------------------------
  const bodySnap = m.snapshot();
  const backAt = (y: number, x = 0): V3 => land(bodySnap, [x, y, -0.4], [0, 0, 1], 0.6);
  const yTop = headPos[1] + 0.03;
  const boneOf = (y: number): number => (y > headPos[1] ? B.head : y > neckP[1] + 0.01 ? B.neck : y > chestY ? B.chest : y > sk.pos[B.spine]![1] ? B.spine : B.hips);
  const NV = 20;
  for (let i = 0; i < NV; i++) {
    const y = hipY + 0.01 + (i / (NV - 1)) * (yTop - hipY - 0.01);
    const q = backAt(y);
    const neck = y > neckP[1] + 0.01;
    m.add(ellipsoid(add(q, [0, 0, 0.007]), neck ? [0.0105, 0.014, 0.012] : [0.012, 0.016, 0.014]), skinM, boneOf(y), { k: 0.016 });
  }

  // ---- The filaments. Fine gold-white threads under the skin either side of the spine, pelvis to skull, a short branch at
  // each vertebra: the one strange thing about it, and thin on purpose (one or two texels, strength 0.35).
  {
    const snap = m.snapshot();
    // The march must land on the back. Where the body is narrower than the ask, come in until it does.
    const back2 = (y: number, x: number): V3 => {
      for (let k = 0; k < 8; k++) {
        const q = land(snap, [x * (1 - k * 0.12), y, -0.4], [0, 0, 1], 0.42);
        if (q[2] < 0.01) return q;
      }
      return land(snap, [0, y, -0.4], [0, 0, 1], 0.6);
    };
    const thread = glow(GOLD, 0.35);
    const halo: Mat = { albedo: [0.8, 0.79, 0.7], rough: 0.36, detail: DETAIL_SKIN };
    for (const s of BOTH) {
      const main: V3[] = [];
      for (let i = 0; i <= 44; i++) {
        const y = hipY + 0.005 + (i / 44) * (yTop + 0.02 - hipY);
        const wav = Math.sin(i * 0.9 + s) * 0.0035;
        main.push(back2(y, s * (y > neckP[1] ? 0.019 : 0.024) + wav));
      }
      m.paint(tube(main, 0.007), halo, 0.01);
      m.paint(tube(main, 0.0031), thread, 0.001);
      // Branches between the vertebrae, longest on the chest.
      for (let i = 0; i < NV - 1; i++) {
        const y = hipY + 0.01 + ((i + 0.5) / (NV - 1)) * (yTop - hipY - 0.01);
        const len = y > neckP[1] ? 0.022 : 0.035 + 0.03 * Math.sin(((y - hipY) / (neckP[1] - hipY)) * Math.PI);
        const a = back2(y, s * 0.024), b = back2(y - 0.012, s * (0.024 + len * 0.55)), c = back2(y - 0.03, s * (0.024 + len));
        m.paint(tube([a, b, c], 0.0055), halo, 0.008);
        m.paint(tube([a, b, c], 0.0027), thread, 0.001);
      }
      // Over the back of the skull they fan and die out.
      for (const k of [0.6, 1.5]) {
        const a = back2(yTop + 0.02, s * 0.019);
        const top: V3 = P(s * 0.03 * k, 0.2, -0.085 + k * 0.02);
        const q = land(snap, add(top, [0, 0.12, -0.2]), [0, -0.5, 1], 0.5);
        m.paint(tube(spline([a, P(s * 0.024 * k, 0.11, -0.2), q], 8).map(p => back2(p[1], p[0])), 0.0027), thread, 0.001);
      }
    }
    LURKER_SOCKETS.filaments.forEach((fl, i) => {
      const q = backAt(fl.y);
      sockets[`filament${i}`] = socketAt(fl.bone, sub(q, sk.pos[fl.bone]!));
    });
  }

  // ---- A rag of works rubber knotted round the hips: all it kept --------------------------------------------------------------
  {
    const rag = worksRubber();
    const f = bodySnap.f;
    m.add({
      f: (x, y, z) => {
        const d0 = f(x, y, z) - 0.011;
        if (d0 > 0.04 || d0 < -0.04) return d0;
        const top = y - (hipY + 0.055 + fbm(x * 9, 1, z * 9, 2) * 0.03 - x * 0.12);
        // Torn to a long tail on his right and almost nothing on his left.
        const hem = hipY - 0.1 + x * 0.55 + fbm(x * 12 + 3, 2, z * 12, 2) * 0.16 - y;
        const side = Math.abs(x) - 0.16;
        return smax(d0 - Math.max(0, ridged(x * 7, y * 14, z * 7, 2) - 0.6) * 0.02, Math.max(top, hem, side), 0.004);
      },
      lo: [-0.18, hipY - 0.3, -0.2], hi: [0.18, hipY + 0.12, 0.2],
    }, rag, -1);
    const h = land(bodySnap, [-0.05, hipY + 0.04, 0.4], [0, 0, -1]);
    m.add(sphere(add(h, [0, 0, 0.018]), 0.024), rag, B.hips, { rigid: true, k: 0.004 });
    m.add(band(spline([add(h, [0, -0.01, 0.026]), add(h, [-0.012, -0.09, 0.04]), add(h, [-0.02, -0.16, 0.034])], 8), 0.03, 0.011, [0, 0, 1]), rag, B.hips, { rigid: true });
  }

  // ---- Dark at the ends of the fingers and toes -------------------------------------------------------------------------------
  for (const t of tips) m.paint(sphere(t, 0.03), lurkerDark, 0.04);

  // A drain parasite. The head has grown backwards along the pipe wall.
  // Its rasp and feelers turn with the snare, leaving a clear bore down the centre.
  m.add(cone(P(0, 0.139, -0.065), P(0, 0.166, -0.222), 0.08, 0.048), skinM, B.head, { k: 0.038 });
  m.add(torus(mouth, [0, 0, 1], 0.047, 0.021), wetRaw, B.head, { rigid: true });
  m.cut(ellipsoid(mouth, [0.04, 0.043, 0.057]), { mat: pit });
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const point = (r: number, z: number) => add(mouth, [r * Math.cos(a), r * Math.sin(a), z]);
    m.add(cone(point(0.044, 0.012), point(0.023, 0.035), 0.009, 0.003), bone, B.head, { rigid: true });
  }
  for (const s of BOTH) {
    for (let i = 0; i < 2; i++) {
      const end = P(s * (0.17 - i * 0.097), -0.237 - i * 0.097, 0.258 - i * 0.047);
      m.add(tube(spline([P(s * 0.047, 0, 0.079), P(s * (0.126 - i * 0.05), -0.067, 0.162),
        P(s * (0.107 - i * 0.064), -0.189, 0.202), end], 16), t => 0.015 - 0.01 * t), lurkerDark, B.head, { rigid: true });
      m.add(sphere(end, 0.01), eyeMat, B.head, { rigid: true });
    }
    // Folded climbing spurs on the scapulae. Each terminates in a hooked foot like
    // the real hands below. The outer span stays behind the long swinging arms.
    for (let i = 0; i < 2; i++) {
      const a: V3 = [s * 0.06, 1.47 - i * 0.107, -0.04];
      const b: V3 = [s * (0.273 + i * 0.065), 1.768 - i * 0.171, -0.25];
      const c: V3 = [s * (0.443 + i * 0.095), 1.5 - i * 0.211, -0.078];
      m.add(cone(a, b, 0.045, 0.024), skinM, B.chest, { k: 0.024 });
      m.add(torus(mix(a, b, 0.72), sub(b, a), 0.031, 0.011), darkSteel, B.chest, { rigid: true });
      m.add(sphere(b, 0.039), skinM, B.chest, { rigid: true });
      m.add(cone(b, c, 0.029, 0.014), lurkerDark, B.chest, { rigid: true });
      m.add(tube(spline([c, add(c, [s * 0.024, -0.092, 0.05]), add(c, [-s * 0.045, -0.158, 0.118])], 9),
        t => 0.018 - 0.016 * t), bone, B.chest, { rigid: true });
    }
    const { fore, hand } = sk.armBones(s);
    const a = sk.pos[fore]!, b = sk.pos[hand]!;
    m.paint(capsule(mix(a, b, 0.6), add(b, [s * 0.06, -0.121, 0]), 0.117), lurkerDark, 0.083);
    for (const t of [0.43, 0.51]) m.add(torus(mix(a, b, t), sub(b, a), 0.033, 0.01), wornSteel, fore, { rigid: true });
  }

  sockets.tendril = socketAt(B.head, scale(T.pos, 1 / S));
  return sockets;
}

// =====================================================================================================================
// 4.1 Turned Bailiff
// =====================================================================================================================

/** The beacon's place on the sheet (sump-models.md 4.1), metres at final size from the chest bone. The lamp is clipped to the strap nearest it. */
export const TURNED_BAILIFF = {
  beaconAsk: [0.19, 0.22, 0.03] as V3,
  beaconColour: hexc(0xe2f5ff),
  stripe: hexc(0x8a1d24),
} as const;

/** The helmet's gloss black, as the Bailiff wears it (bailiffs.ts). */
const shellBlack: Mat = { albedo: [0.03, 0.032, 0.036], rough: 0.22, metal: 0.45, detail: DETAIL_METAL };

export function turned_bailiff(m: Model, sk: Sk, def: ArchetypeDef): Record<string, Socket> {
  const S = def.proportions.scale;
  // The Bailiff's own kit (bailiffs.ts): matte black suit, charcoal plate cut close, grey webbing.
  const black = cloth(0x0d0e10, 0.3);
  const plates = paintedMetal(0x24262b, 0.6, 0.3);
  const web = cloth(0x4c5056, 0.4);
  const { body, sockets } = clothedBody(m, sk, { suit: black, mass: 0.94, folds: 0.8, glove: leather(0x121214), bootMat: leather(0x0c0c0e) });
  const under = m.snapshot();
  cuirass(m, body, sk, plates, { off: 0.018, top: 1.46, bottom: 1.17, width: 0.15 });
  const plated = m.snapshot();

  // ---- What the hook did: three gouges dragged down across the chest plate, to bright steel -------------------------------
  const bare: Mat = {
    ...steel, albedo: [0.5, 0.52, 0.55], rough: 0.3,
    paint: (x, y, z, s) => {
      const n = noise(x * 20, y * 240, z * 20);
      const f = 0.8 + n * 0.3;
      s.r *= f; s.g *= f; s.b *= f;
      // Blood in the bottom of each, and running out of the low end.
      const wet = sstep(0.0, 0.3, fbm(x * 18 + 2, y * 9, z * 18, 3) + 0.12);
      mixTo(s, BLOOD, wet * 0.85); s.metal *= 1 - wet; s.rough += (0.2 - s.rough) * wet;
    },
  };
  for (const [x0, y0, x1, y1, r] of [[-0.105, 1.445, 0.03, 1.27, 0.012], [-0.06, 1.455, 0.085, 1.285, 0.014], [-0.01, 1.45, 0.118, 1.32, 0.01]] as const) {
    const pts: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const q = land(plated, [x0 + (x1 - x0) * t + Math.sin(t * 9 + x0 * 40) * 0.006, y0 + (y1 - y0) * t, 0.45], [0, 0, -1]);
      pts.push(add(q, [0, 0, 0.002]));
    }
    m.cut(displace(tube(pts, t => 0.003 + r * 0.62 * Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.6), (x, y, z) => fbm(x * 60, y * 60, z * 60, 2) * 0.003, 0.002), { k: 0.003, mat: bare });
    // The run below it.
    const end = pts[8]!;
    m.paint(tube([end, add(end, [0.005, -0.03, 0]), add(end, [-0.002, -0.06 - r * 3, -0.004])], 0.0075), { albedo: BLOOD, rough: 0.22, detail: DETAIL_SKIN }, 0.008);
  }
  // And where it went in: through the suit over the right collarbone, into the meat.
  const wound = land(under, [-0.1, 1.505, 0.4], [0, 0, -1]);
  m.cut(displace(ellipsoid(add(wound, [0, 0, -0.004]), [0.022, 0.034, 0.03]), (x, y, z) => fbm(x * 50, y * 50, z * 50, 2) * 0.012, 0.008), { k: 0.006, mat: wetRaw });
  m.paint(displace(ellipsoid(add(wound, [0.004, -0.035, 0]), [0.03, 0.07, 0.05]), (x, y, z) => fbm(x * 30, y * 30, z * 30, 2) * 0.02, 0.012), { albedo: [BLOOD[0] * 0.8, BLOOD[1], BLOOD[2]], rough: 0.25, detail: DETAIL_SKIN }, 0.02);

  // ---- The harness. His left strap still sits; the right one has slipped off the shoulder and hangs round the arm ---------
  {
    const a = land(under, [0.11, 1.44, 0.4], [0, 0, -1]);
    const c = land(under, [0.11, 1.44, -0.4], [0, 0, 1]);
    const o = land(under, [0.125, 1.8, 0], [0, -1, 0]);
    m.add(blend(0.01, capsule(add(a, [0, 0, 0.012]), add(o, [0, 0.01, 0.03]), 0.016), capsule(add(o, [0, 0.01, 0.03]), add(o, [0, 0.01, -0.03]), 0.016),
      capsule(add(o, [0, 0.01, -0.03]), add(c, [0, 0, -0.012]), 0.016)), web, B.chest, { k: 0.006 });
    const ar = land(under, [-0.11, 1.44, 0.4], [0, 0, -1]);
    const cr = land(under, [-0.11, 1.44, -0.4], [0, 0, 1]);
    const U = sk.pos[B.upperArmR]!;
    const loop = spline([add(ar, [0, 0, 0.014]), [U[0] - 0.02, U[1] - 0.02, 0.1], [U[0] - 0.1, U[1] - 0.085, 0.02], [U[0] - 0.03, U[1] - 0.03, -0.095], add(cr, [0, 0, -0.014])], 20);
    m.add(band(loop, 0.034, 0.012, [0, 0.3, 1]), web, B.chest, { rigid: true });
    m.add(rbox(add(ar, [-0.004, 0.004, 0.02]), [0.02, 0.016, 0.009], 0.004), darkSteel, B.chest, { rigid: true });
  }
  belt(m, sk, under, 1.03, web, darkSteel, { width: 0.024 });
  pouch(m, land(under, [0.1, 1.1, 0.4], [0, 0, -1]), web, { bone: B.spine, size: [0.036, 0.046, 0.022] });
  pouch(m, land(under, [-0.4, 0.97, 0.02], [1, 0, 0]), web, { bone: B.hips, size: [0.026, 0.044, 0.032] });
  // The right chest pouch is torn off; its strap hangs.
  {
    const h = land(under, [-0.1, 1.12, 0.4], [0, 0, -1]);
    m.add(band(spline([add(h, [0, 0.02, 0.014]), add(h, [-0.006, -0.05, 0.024]), add(h, [-0.014, -0.13, 0.03])], 8), 0.026, 0.011, [0, 0, 1]), web, B.spine, { rigid: true });
  }
  for (const s of BOTH) {
    kneePad(m, body, sk, s, plates, 0.9);
    if (s > 0) elbowPad(m, body, sk, s, plates);
    bracer(m, body, sk, s, plates);
  }
  m.add(rbox(sk.on(B.thighR, B.shinR, 0.3, -0.086, 0, 0.01), [0.016, 0.075, 0.032], 0.012), plates, B.thighR, { rigid: true });
  for (const s of BOTH) {
    const { thigh, shin } = sk.legBones(s);
    m.add(cut(cyl(sk.on(thigh, shin, 0.4, 0, 0.012, 0), sk.on(thigh, shin, 0.4, 0, -0.012, 0), 0.094, 0.004), cyl(sk.on(thigh, shin, 0.4, 0, 0.03, 0), sk.on(thigh, shin, 0.4, 0, -0.03, 0), 0.084, 0.002)), web, thigh, { rigid: true });
  }
  // A collar that rises into the hood.
  m.add(cut(cone(sk.p(B.neck, 0, -0.05, -0.005), sk.p(B.neck, 0, 0.06, -0.01), 0.11, 0.1), cyl(sk.p(B.neck, 0, -0.1, 0), sk.p(B.neck, 0, 0.2, -0.01), 0.085, 0.003)), black, B.chest, { rigid: true });
  // The stripe down the left sleeve: a living Bailiff's is lit. This one is dull, dark, and scuffed half away.
  {
    const dull: Mat = { albedo: TURNED_BAILIFF.stripe, rough: 0.7, emissive: 0, detail: 1 };
    const { upper, fore, hand } = sk.armBones(1);
    const scuff = (sh: Shape): Shape => ({ f: (x, y, z) => Math.max(sh.f(x, y, z), 0.012 - (fbm(x * 30, y * 22, z * 30, 3) + 0.2) * 0.05), lo: sh.lo, hi: sh.hi });
    m.paint(scuff(capsule(sk.on(upper, fore, 0.12, 0.055, 0, 0), sk.on(upper, fore, 0.95, 0.053, 0, 0), 0.0085)), dull, 0.001);
    m.paint(scuff(capsule(sk.on(fore, hand, 0.05, 0.047, 0, 0), sk.on(fore, hand, 0.55, 0.04, 0, 0), 0.008)), dull, 0.001);
  }

  turnedHead(m, sk, def);

  // ---- Tallow: a growth up the left of the neck and over the shoulder, and a run of it down the carrier ----------------
  {
    const s2 = m.snapshot();
    const neckY = sk.pos[B.neck]![1];
    tallowRun(m, s2, land(s2, [0.15, 1.9, 0.0], [0, -1, 0], 0.7), 0.062, 0, B.chest, 4);
    tallowRun(m, s2, land(s2, [0.215, 1.9, 0.01], [0, -1, 0], 0.7), 0.04, 0, B.chest, 2);
    tallowRun(m, s2, land(s2, [0.4, neckY + 0.05, 0.0], [-1, 0, 0]), 0.046, 0, B.neck, 3);
    tallowRun(m, s2, land(s2, [0.4, neckY + 0.14, -0.01], [-1, 0, 0]), 0.034, 0, B.head, 2);
    tallowRun(m, s2, land(s2, [0.075, 1.425, 0.4], [0, 0, -1]), 0.04, 0.15, B.chest, 2);
    tallowRun(m, s2, land(s2, [0.14, 1.5, -0.4], [0, 0, 1]), 0.045, 0.1, B.chest, 3);
    tallowRun(m, s2, land(s2, [-0.09, 0.5, 0.4], [0, 0, -1]), 0.036, 0.06, B.shinR, 2);
  }

  // ---- The shoulder beacon, still on: clipped to the left strap high on the chest, cold white -----------------------------
  {
    const s4 = m.snapshot();
    const q = land(s4, [0.118, 1.495, 0.4], [0, 0, -1]);
    m.add(rbox(add(q, [0, 0, 0.008]), [0.024, 0.03, 0.012], 0.005), darkSteel, B.chest, { rigid: true });
    m.add(cyl(add(q, [0, 0.002, 0.012]), add(q, [0, 0.002, 0.038]), 0.0205, 0.004), wornSteel, B.chest, { rigid: true });
    m.cut(cyl(add(q, [0, 0.002, 0.03]), add(q, [0, 0.002, 0.05]), 0.0155, 0.002), { mat: blackPit });
    const lens = add(q, [0, 0.002, 0.034]);
    m.add(ellipsoid(add(q, [0, 0.002, 0.028]), [0.0158, 0.0158, 0.012]), glow(TURNED_BAILIFF.beaconColour, 1), B.chest, { rigid: true });
    sockets.beacon = socketAt(B.chest, sub(lens, sk.pos[B.chest]!));
  }
  void S;
  return sockets;
}

/**
 * The Bailiff's head (bailiffs.ts, `bureauHead`), broken: the hood, and in it the smooth black helmet with half its
 * faceplate gone. Behind the break is the man, pale, one dead eye. What is left of the slit burns a dark crimson.
 */
function turnedHead(m: Model, sk: Sk, def: ArchetypeDef): void {
  const P = headP(sk);
  const hoodMat = cloth(0x0d0e10, 0.3);
  // Lighter than the vat bodies: it sits in the helmet's shadow, and it has to read as a face.
  const pale = vatSkin(hexc(0xd2d8d2), { veins: 1.2, rough: 0.4 });
  const dome = blend(0.04,
    ellipsoid(P(0, 0.104, -0.008), [0.092 * 1.2, 0.104 * 1.2, 0.108 * 1.2]),
    ellipsoid(P(0, 0.05, 0.02), [0.078 * 1.2, 0.092 * 1.2, 0.084 * 1.2]),
    cone(P(0, 0.03, -0.015), P(0, -0.1, -0.02), 0.076, 0.082));
  m.add(displace(dome, (x, y, z) => ridged(x * 18, y * 26, z * 18, 2) * 0.002, 0.006), hoodMat, B.head, { k: 0.01 });
  m.cut(ellipsoid(P(0, 0.07, 0.13), [0.082, 0.1, 0.07]), { k: 0.012 });
  // The helmet, hollow behind the face so that a broken plate shows what is in it.
  const solid = blend(0.03, ellipsoid(P(0, 0.104, 0.0), [0.1, 0.108, 0.116]), ellipsoid(P(0, 0.05, 0.05), [0.084, 0.098, 0.09]));
  const room = inter(offset(solid, -0.014), sphere(P(0.05, 0.05, 0.085), 0.125), 0.004);
  const shell = cut(solid, room);
  m.add(shell, shellBlack, B.head, { rigid: true });
  const z = 0.13;
  m.add(ellipsoid(P(0, 0.094, z - 0.03), [0.07, 0.016, 0.04]), darkSteel, B.head, { rigid: true });
  m.add(ellipsoid(P(0, 0.094, z - 0.026), [0.064, 0.0075, 0.04]), glow([def.accent[0], def.accent[1], def.accent[2]], 0.5), B.head, { rigid: true });
  groove(m, solid, lineH(sk.pos[B.head]![1] + 0.13, -0.12, 0.12, sk.pos[B.head]![2] + 0.1, 0.0016, 0.1));
  // The break: his left half of the plate, brow to chin, is gone, and the slit with it.
  const gone = displace(blend(0.02, rbox(P(0.082, 0.042, 0.125), [0.076, 0.086, 0.086], 0.014), sphere(P(0.02, 0.008, 0.135), 0.042)), (x, y, zz) => fbm(x * 36, y * 36, zz * 36, 2) * 0.024, 0.012);
  m.cut(gone, { k: 0.002, mat: { albedo: [0.1, 0.105, 0.115], rough: 0.5, metal: 0.3, detail: DETAIL_METAL } });
  // The split runs on across what is left of it.
  {
    const path = spline([P(0.012, 0.064, 0.2), P(-0.02, 0.078, 0.2), P(-0.045, 0.058, 0.2), P(-0.07, 0.074, 0.2), P(-0.088, 0.066, 0.2)], 12).map(p => land(solid, p, [0, 0, -1], 0.3));
    groove(m, solid, tube(path, 0.0034), 0.005);
    m.paint(tube(path, 0.0036), blackPit, 0.001);
  }
  // The man in it. His head blends into the walls of the helmet round it (the stock head joins softly), and takes their
  // black with it: so the face is painted back its own colour, on the head's own volume and nowhere else.
  humanHead(m, sk, pale, { gaunt: 0.5 });
  {
    const hm = new Model();
    humanHead(hm, sk, pale, { gaunt: 0.5 });
    m.paint(inter(offset(hm.snapshot(), 0.004), offset(gone, 0.012)), pale, 0.002);
  }
  m.cut(sphere(P(0.036, 0.091, 0.1), 0.017), { k: 0.005, mat: pit });
  m.add(sphere(P(0.035, 0.09, 0.084), 0.0125), { albedo: [0.74, 0.74, 0.64], rough: 0.2, detail: DETAIL_SKIN }, B.head, { rigid: true });
  m.cut(capsule(P(0.004, 0.03, 0.1), P(0.03, 0.028, 0.094), 0.0036), { k: 0.003, mat: pit });
}

// =====================================================================================================================
// 4.2 Damaged Titan: the two props that dress it (registered in ../props.ts)
// =====================================================================================================================

/** The Titan's own iron and hull paint (creatures.ts), so what is bolted to it is the same metal. */
const titanIron = (): Mat => paintedMetal(0x2a2826, 0.6, 1);
const titanHull = (): Mat => paintedMetal(0x3a3632, 0.55, 1);
const FURNACE: V3 = hexc(0xff5a1e);

/**
 * `titanStumpCables`: what hangs out of the Titan's arm where the cannon was. Authored at the Titan's modelling scale
 * (the library scales a prop by its wearer) with the stump's face at the origin and everything hanging along -Y: mount
 * it on the upper-arm bone at the elbow with -Y turned down the arm. A torn collar of hull plate, two hydraulic hoses
 * cut through, and a power cable stripped back to its copper. `spark` is the bare end, for the sparks; `stump` the mount.
 */
export function buildTitanStumpCables(m: Model): Record<string, Socket> {
  const hull = titanHull();
  const hose = worksRubber();
  const copper: Mat = {
    albedo: [0.8, 0.44, 0.2], rough: 0.3, metal: 1, detail: DETAIL_METAL,
    paint: (x, y, z, s) => { const f = 0.8 + noise(x * 300, y * 40, z * 300) * 0.35; s.r *= f; s.g *= f; s.b *= f; },
  };
  // The collar: a ring of plate, one side of it ripped away.
  const ring = cut(cyl([0, 0.008, 0], [0, -0.02, 0], 0.062, 0.005), cyl([0, 0.03, 0], [0, -0.04, 0], 0.036, 0.003));
  const rip = displace(sphere([0.058, -0.004, 0.036], 0.042), (x, y, z) => fbm(x * 40, y * 40, z * 40, 2) * 0.02, 0.012);
  m.add(cut(ring, rip, 0.003), hull, 0);
  for (let i = 0; i < 5; i++) {
    const a = 1.5 + i * 0.95;
    m.add(hexBolt([Math.cos(a) * 0.05, 0.009, Math.sin(a) * 0.05], [0, 1, 0], 0.0095, 0.006), wornSteel, 0);
  }
  // A plug of torn packing in the middle, which is what the lines come out of.
  m.add(displace(ellipsoid([0, -0.008, 0], [0.04, 0.016, 0.04]), (x, y, z) => fbm(x * 50, y * 50, z * 50, 2) * 0.008, 0.006), blackPit, 0);
  // The fat hose, cut clean through: a ferrule and an open bore.
  const a0: V3[] = [[0.012, -0.004, 0.012], [0.03, -0.09, 0.026], [0.04, -0.2, 0.004], [0.02, -0.3, -0.022]];
  const pa = spline(a0, 18);
  m.add(tube(pa, 0.0165, { ribs: 70, ribDepth: 0.003 }), hose, 0);
  const ea = pa[pa.length - 1]!, da = norm(sub(ea, pa[pa.length - 3]!));
  m.add(cyl(add(ea, scale(da, -0.02)), add(ea, scale(da, 0.012)), 0.0205, 0.003), wornSteel, 0);
  m.cut(cyl(add(ea, scale(da, 0.0)), add(ea, scale(da, 0.03)), 0.0125, 0.002), { mat: blackPit });
  // The thin one, kinked, shorter.
  const pb = spline([[-0.022, -0.004, -0.004], [-0.042, -0.07, -0.016], [-0.03, -0.14, 0.008], [-0.04, -0.19, 0.024]], 14);
  m.add(tube(pb, 0.0115, { ribs: 90, ribDepth: 0.002 }), hose, 0);
  const eb = pb[pb.length - 1]!, db = norm(sub(eb, pb[pb.length - 3]!));
  m.add(cyl(add(eb, scale(db, -0.014)), add(eb, scale(db, 0.008)), 0.0145, 0.003), wornSteel, 0);
  // The power cable: sheath stripped back, the copper splayed, its ends still hot.
  const pc = spline([[0.004, -0.004, -0.026], [0.0, -0.08, -0.046], [-0.014, -0.15, -0.04]], 12);
  m.add(tube(pc, 0.0095), hose, 0);
  const ec = pc[pc.length - 1]!, dc = norm(sub(ec, pc[pc.length - 3]!));
  const side = norm(cross(dc, [1, 0, 0])), side2 = cross(dc, side);
  let tip: V3 = ec;
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + 0.4;
    const out = add(scale(side, Math.cos(a)), scale(side2, Math.sin(a)));
    const end = add(ec, add(scale(dc, 0.034 + i * 0.004), scale(out, 0.014 + i * 0.003)));
    m.add(cone(ec, end, 0.0052, 0.0034), copper, 0);
    m.add(sphere(end, 0.0036), glow(FURNACE, 1), 0);
    if (i === 0) tip = end;
  }
  return { stump: socketAt(0, [0, 0, 0]), spark: socketAt(0, tip) };
}

/**
 * `titanHoistShackle`: the lifting yoke the rendering crane holds the Titan by. Authored at the Titan's modelling scale
 * with the origin on its `back` socket: a forged beam across the back of the smokestack housing, a clamp round each end
 * of it, and standing on the beam a clevis with a bow shackle through it, behind the stacks. `hook` is the inside of the
 * top of the bow, where the crane's hook bears.
 */
export function buildTitanHoistShackle(m: Model): Record<string, Socket> {
  const iron = titanIron();
  const hull = titanHull();
  // The Titan's housing behind the socket runs 0.26 either side and from 0.03 in front of it to 0.15 behind.
  const beamZ = -0.186, beamY = 0.15;
  // The beam: deep in the middle where the load is, tapering to the clamps.
  const beam: Shape = {
    f: (x, y, z) => {
      const ax = Math.abs(x);
      const h = 0.052 - 0.02 * sstep(0.06, 0.3, ax);
      const dx = ax - 0.3, dy = Math.abs(y - beamY) - h, dz = Math.abs(z - beamZ) - 0.03;
      return smax(smax(dx, dy, 0.008), dz, 0.008);
    },
    lo: [-0.31, beamY - 0.06, beamZ - 0.04], hi: [0.31, beamY + 0.06, beamZ + 0.04],
  };
  m.add(beam, iron, 0);
  // A lightening slot each side, and the working-load number stencilled between them.
  // A lightening slot on one side and the working-load number stencilled on the other: texture only, the bow gets the triangles.
  m.cut(rbox([0.17, beamY, beamZ - 0.03], [0.06, 0.012, 0.012], 0.008), { detail: true, k: 0.003, mat: blackPit });
  stencilText(m, '7743', { o: [0, 0, 0], x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] }, [0.095, beamY - 0.002, -beamZ + 0.03], 0.04, box => box);
  for (const s of BOTH) {
    // The clamp: a jaw that comes forward round the end of the housing, pinched by two bolts.
    m.add(rbox([s * 0.287, beamY, -0.1], [0.024, 0.04, 0.1], 0.01), hull, 0);
    for (const dy of [-0.02, 0.02]) {
      m.add(hexBolt([s * 0.312, beamY + dy, -0.07], [s, 0, 0], 0.013, 0.008), wornSteel, 0, { detail: true });
      m.add(hexBolt([s * 0.312, beamY + dy, -0.13], [s, 0, 0], 0.013, 0.008), wornSteel, 0, { detail: true });
    }
    // A brace from each end up to the clevis.
    m.add(cone([s * 0.24, beamY + 0.02, beamZ], [s * 0.045, beamY + 0.13, beamZ], 0.016, 0.014), iron, 0);
  }
  // The clevis: two cheeks and the pin through them.
  const pinY = beamY + 0.15;
  for (const dz of [-0.036, 0.036]) {
    m.add(blend(0.01, rbox([0, beamY + 0.09, beamZ + dz], [0.05, 0.06, 0.011], 0.006), cyl([0, pinY, beamZ + dz - 0.011], [0, pinY, beamZ + dz + 0.011], 0.04, 0.004)), hull, 0);
  }
  m.add(cyl([0, pinY, beamZ - 0.06], [0, pinY, beamZ + 0.06], 0.019, 0.003), wornSteel, 0);
  // The bow: a ring big enough for the crane's hook, worn bright inside where it rides.
  const R = 0.09, r = 0.024;
  const ringC: V3 = [0, pinY + R, beamZ];
  const ringMat: Mat = {
    ...iron,
    paint: (x, y, z, s) => {
      iron.paint!(x, y, z, s);
      const inner = sstep(R * 0.96, R * 0.82, Math.hypot(x - ringC[0], y - ringC[1])) * sstep(ringC[1], ringC[1] + 0.03, y);
      mixTo(s, [0.6, 0.62, 0.65], inner * 0.75);
      s.metal += (1 - s.metal) * inner; s.rough += (0.3 - s.rough) * inner;
    },
  };
  m.add(torus(ringC, [0, 0, 1], R, r), ringMat, 0);
  return { hook: socketAt(0, [0, pinY + 2 * R - r, beamZ]), mount: socketAt(0, [0, 0, 0]) };
}
