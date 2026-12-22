/**
 * Custom prebuilt head mesh for the `faceDent` bare-hand execution: replaces the victim's head on the punch frame.
 * Never deformed live per frame — the 4.5 cm facial bowl dent, flattened nose, broken cheekbones, torn upper lip,
 * exposed teeth and jawbone, ruined eye sockets, and heavy wet blood are all baked once into a `Soup` on the unit head
 * and warped to any archetype via `StumpFit`.
 *
 * Two companion pieces come from the same module:
 *  - `buildDanglingEye`: the victim's right eye (-X) bulging half out of its ruined socket on an optic nerve stalk,
 *    built with `eyeball` from `head.ts` as a separate child mesh pivoted at the socket so the scene swings it live.
 *  - `eyeballGibGeometry`: a free eyeball + short nerve cord built with `eyeball` from `head.ts` for the popped left eye
 *    (+X) physics gib (and the detached right eye at the knee burst).
 *
 * Coordinate space: origin at the head joint, +Y up, +Z face (toward player), +X victim's left (-X victim's right).
 */
import * as THREE from 'three';
import { registerFarPropGeometry } from '../../characters/Character';
import type { CharacterInstance } from '../../core/contracts';
import { fitFaceShell } from './faceShell';
import { cookable } from '../cooked';
import { bakeSeenAttributes } from './far';
import {
  eyeball, neckColumn, NECK_AXIS_Z, SCALP, scrap,
} from './head';
import {
  ball, blob, clamp01, curve, fan, loft, mix, noise, Paint, ring, Soup, sstep, thickShell, tissue, tube,
} from './kit';
import { stumpMaterial, stumpMaterialInfo, type StumpPatch } from './material';
import { NECK_R } from './neck';
import { NECK_Z, UNIT_HEAD, UNIT_NECK, type StumpFit } from './index';

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const _pt = new Paint();

const HEAD_Z = -0.004;
// Horizontal sections of the trooper under the helmet, measured in millimetres
// from the head joint in trooper.bin. Exclude the visor and respirator where
// they break away. Keep the nearly straight temples and the forward chin.
const HOOD = [
  // height, half width, back, front
  [-34, 0, 53, 53], [-29, 48, -28, 81], [-17, 72, -77, 93],
  [2, 82, -91, 100], [30, 88, -99, 103], [63, 91, -109, 102],
  [90, 92, -114, 102], [116, 91, -115, 101], [137, 87, -110, 96],
  [158, 78, -100, 86], [179, 62, -82, 68], [195, 43, -59, 43],
  [205, 24, -35, 20], [208, 0, -8, -8],
] as const;

export function hoodAt(d: THREE.Vector3, inset: number, out: THREE.Vector3): void {
  const y = 87 + 121 * d.y;
  let i = 1;
  while (i < HOOD.length - 1 && y > HOOD[i]![0]) i++;
  const a = HOOD[i - 1]!, b = HOOD[i]!;
  const t = (y - a[0]) / (b[0] - a[0]);
  const half = mix(a[1], b[1], t), back = mix(a[2], b[2], t), front = mix(a[3], b[3], t);
  const length = Math.hypot(d.x, d.z) || 1;
  const u = d.x / length, v = d.z / length;
  // Broad cheek planes taper into a narrower chin. The crown stays round.
  const cheek = sstep(146, 72, y) * sstep(-28, 18, y) * sstep(-0.2, 0.6, v);
  const square = 1 + 0.38 * cheek * u * u * v * v;
  const x = half * u * square;
  const z = mix(back, front, (1 + v * square) * 0.5) - 14 * sstep(38, -12, y) * sstep(0.2, 0.86, v);
  const fold = Math.sin(0.31 * y + 0.09 * z + 1.7 * Math.sin(x * 0.04)) * sstep(0.45, 0.95, Math.abs(u));
  out.set(x * 0.001, y * 0.001, z * 0.001);
  // Recess the backing under the actual NPC surface except inside the wound.
  const underHood = 1 - sstep(0.02, 0.069, out.z) * sstep(0.17, 0.12, out.y);
  out.addScaledVector(d, fold * 0.0017 - inset - 0.012 * underHood);
}

/** Unit-head centre of the facial dent (the bridge/tip of the nose). */
export const FACE_DENT_CENTER = v3(0, 0.088, 0.104);
/** Maximum inward crush depth at the centre of the dent (metres, unit head; spec: 4 to 5 cm). */
export const FACE_DENT_DEPTH = 0.046;
/** Unit-head socket pivot where the dangling right eye (-X) attaches and swings. */
export const RIGHT_EYE_SOCKET = v3(-0.032, 0.108, 0.068);
/** Unit-head socket where the left eye (+X) popped out completely. */
export const LEFT_EYE_SOCKET = v3(0.032, 0.108, 0.068);

const HEAD_LOW = -0.028;
/** Swollen skin on the slope of the dent: a deep bruise. */
export const BRUISE = new THREE.Color(0x4a1f3c);

/**
 * Inward dent displacement (metres, >= 0) for a point on the unit head surface.
 * Produces a 4.6 cm deep bowl centred on the nose with a crumpled brow/cheek rim and no artificial shelf.
 */
export function dentAmountAt(p: THREE.Vector3): number {
  if (p.z <= 0.012) return 0;
  const front = sstep(0.014, 0.052, p.z);
  const dx = p.x / 0.070;
  const dy = (p.y - 0.094) / 0.074;
  const r = Math.hypot(dx, dy);
  if (r >= 1.25) return 0;
  const bowl = (1 - sstep(0, 1.0, r)) ** 1.18;
  const crumple = 1 + 0.10 * noise(p.x * 55, p.y * 55, p.z * 55);
  // Subtle swollen ridge just outside the crater rim so the dent reads dramatically in profile and front view.
  const rim = Math.exp(-(((r - 0.98) / 0.18) ** 2)) * 0.003;
  return Math.max(0, (FACE_DENT_DEPTH * bowl * crumple - rim) * front);
}

/** Applies the baked facial dent and ruined eye-socket recesses to a unit-head point. */
function applyDent(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(p);
  const d = dentAmountAt(p);
  if (d > 0) {
    out.z -= d;
    // Slight inward pull toward the centre of the bowl so the face visibly caves in.
    const pull = (d / FACE_DENT_DEPTH) * 0.0065;
    out.x -= Math.sign(out.x) * Math.min(Math.abs(out.x), pull);
    out.y += (0.092 - out.y) * (d / FACE_DENT_DEPTH) * 0.05;
  }
  // Carve recessed orbital sockets on both sides so the ruined cavities read deeply dark.
  if (p.z > 0.028) {
    for (const sx of [-0.032, 0.032]) {
      const er = Math.hypot((p.x - sx) / 0.019, (p.y - 0.108) / 0.0155);
      if (er < 1) {
        const cav = (1 - er * er) ** 1.15 * 0.018;
        out.z -= cav;
      }
    }
  }
  return out;
}

/**
 * Signed keep distance for the outer skin/scalp shell: negative cuts open the torn upper lip,
 * exposed left-cheek jawbone window, and small bone-splinter tears over both broken cheekbones.
 */
function skinKeep(p: THREE.Vector3): number {
  const low = p.y - HEAD_LOW;
  if (p.z < 0.025) return low;

  // Torn upper lip & mouth opening, widening onto his left side (+X) to expose the jawbone and teeth.
  const mouthDx = (p.x - 0.012) / 0.045;
  const mouthDy = (p.y - 0.044) / 0.020;
  const mouthHole = Math.hypot(mouthDx, mouthDy) - (0.94 + 0.16 * noise(p.x * 70, p.y * 70, 2.1));

  // Exposed jawbone gash extending back along the left mandible (+X cheek).
  const jawDx = (p.x - 0.048) / 0.025;
  const jawDy = (p.y - 0.036) / 0.018;
  const jawHole = Math.hypot(jawDx, jawDy) - (0.92 + 0.14 * noise(p.x * 80, p.y * 80, 4.7));

  // Small cheek skin splits where broken cheekbones push through.
  const cheekL = Math.hypot((p.x - 0.054) / 0.016, (p.y - 0.078) / 0.012) - 0.85;
  const cheekR = Math.hypot((p.x + 0.054) / 0.016, (p.y - 0.078) / 0.012) - 0.85;

  // Scale normalized hole distances to approximate metres (~0.025 m).
  const cut = Math.min(mouthHole, jawHole, cheekL, cheekR) * 0.024;
  return Math.min(low, cut);
}

/** One sculpted tooth (compact version matching the anatomical style of `stumps/models.ts`). */
function addTooth(
  s: Soup, base: THREE.Vector3, along: THREE.Vector3, up: THREE.Vector3,
  w: number, d: number, h: number, broken: boolean, seed: number,
): void {
  const across = new THREE.Vector3().crossVectors(up, along).normalize();
  const sides = 6;
  const loop = (y: number, sw: number, sd: number) => {
    const out: THREE.Vector3[] = [];
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      out.push(v3(0, 0, 0).copy(base).addScaledVector(up, y)
        .addScaledVector(along, c * w * sw * 0.5)
        .addScaledVector(across, -sn * d * sd * 0.5));
    }
    return out;
  };
  const rings = broken
    ? [loop(-h * 0.2, 0.85, 0.85), loop(h * 0.25, 0.98, 0.92), loop(h * 0.48, 0.78, 0.72)]
    : [loop(-h * 0.2, 0.84, 0.85), loop(h * 0.42, 1.0, 0.96), loop(h * 0.88, 0.96, 0.42), loop(h, 0.88, 0.2)];
  const ids = loft(s, rings, (p, out, i) =>
    tissue.tooth(out, 0.84 + 0.16 * noise(p.x * 280 + seed, p.y * 280, p.z * 280))
      .stain((i === 0 ? 0.72 : 0.34) + 0.36 * noise(p.x * 120 + seed, p.y * 90, p.z * 120)),
  );
  const last = rings[rings.length - 1]!;
  const c = v3(0, 0, 0);
  for (const p of last) c.add(p);
  c.multiplyScalar(1 / last.length).addScaledVector(up, h * 0.04);
  fan(s, ids[ids.length - 1]!, c, broken ? tissue.sponge(_pt, 0.5).blood(0.45) : tissue.tooth(_pt, 0.82).stain(0.42));
}

const ARCH: readonly (readonly [number, number, number, number, number])[] = [
  [0.0052, 0.070, 0.0068, 0.0056, 0.0095],
  [0.0142, 0.067, 0.0068, 0.0058, 0.0092],
  [0.0226, 0.061, 0.0072, 0.0068, 0.0098],
  [0.0298, 0.053, 0.0076, 0.0074, 0.0080],
  [0.0352, 0.044, 0.0082, 0.0078, 0.0074],
];

function addDentalArch(s: Soup, y: number, up: 1 | -1, skip: readonly number[], broken: readonly number[]): void {
  // Wet bloody gum ridge.
  const pts: THREE.Vector3[] = [];
  for (let i = ARCH.length - 1; i >= 0; i--) pts.push(v3(-ARCH[i]![0], y - up * 0.003, ARCH[i]![1] - 0.002));
  for (let i = 0; i < ARCH.length; i++) pts.push(v3(ARCH[i]![0], y - up * 0.003, ARCH[i]![1] - 0.002));
  tube(s, curve(pts, 18), i => 0.0048 + 0.0007 * noise(i * 2.1, up, 0.8),
    (p, out) => tissue.gum(out, 0.35 + 0.55 * noise(p.x * 160, p.y * 160, p.z * 160)).blood(0.42 + 0.35 * Math.max(0, noise(p.x * 80, 1.4, p.z * 80)), 0.35),
    { sides: 6, side: v3(0, up, 0) });

  for (const side of [-1, 1] as const) {
    for (let i = 0; i < ARCH.length; i++) {
      const key = side > 0 ? i : -(i + 1);
      if (skip.includes(key)) continue;
      const [x, z, w, d, h] = ARCH[i]!;
      const prev = ARCH[Math.max(0, i - 1)]!;
      const next = ARCH[Math.min(ARCH.length - 1, i + 1)]!;
      const along = v3((next[0] - prev[0]) * side, 0, next[1] - prev[1]).normalize();
      if (i === 0) along.set(side, 0, -0.15).normalize();
      if (side * up < 0) along.negate();
      addTooth(s, v3(x * side, y, z), along, v3(0, up, 0), w * 1.18, d * 1.12, h * 1.15, broken.includes(key), i * 5.7 + side * 3 + up);
    }
  }
}

/** Builds the unit-head `Soup` for the caved-in face-dent head. */
export function buildFaceDentSoup(): Soup {
  const s = new Soup();
  const rawInner: THREE.Vector3[] = [];
  const g = ball(34, 24, (d, p) => {
    hoodAt(d, 0, p);
    const inner = new THREE.Vector3();
    hoodAt(d, SCALP, inner);
    rawInner.push(inner);
  });
  const rawOuter = g.points;
  const outer = rawOuter.map(p => applyDent(p, v3(0, 0, 0)));
  const inner = rawInner.map(p => applyDent(p, v3(0, 0, 0)));
  const keep = rawOuter.map(p => skinKeep(p));

  // 1. Dented head shell with torn upper lip, cheek bone splits, and ruined eye sockets.
  thickShell(s, {
    tris: g.tris,
    outer,
    inner,
    keep,
    paintOuter: (p, out, i) => {
      const raw = rawOuter[i]!;
      const d = dentAmountAt(raw);
      const dentFrac = clamp01(d / FACE_DENT_DEPTH);
      // Dark bloody eye sockets on both sides.
      let socket = 0;
      if (raw.z > 0.028) {
        const eL = Math.hypot((raw.x - 0.032) / 0.021, (raw.y - 0.108) / 0.017);
        const eR = Math.hypot((raw.x + 0.032) / 0.021, (raw.y - 0.108) / 0.017);
        socket = Math.max(sstep(1.15, 0.30, eL), sstep(1.15, 0.30, eR));
      }
      // Heavy crimson blood & bruised raw flesh across the dented bowl and running down the chin.
      const chinRun = raw.z > 0.02 ? sstep(0.095, 0.008, raw.y) * sstep(0.072, 0.01, Math.abs(raw.x)) * (0.65 + 0.35 * noise(raw.x * 35, raw.y * 22, 1.3)) : 0;
      const n = noise(p.x * 48, p.y * 48, p.z * 48);
      const edge = sstep(0.024, 0.002, keep[i]!);
      // The bowl is read by its tones, not only its shape (it was one flat red all over: a mask). Its slope is swollen,
      // bruised skin, purple going to raw; the blood lies in the bottom of it, in the sockets and where it has run; and
      // the bottom is in its own shadow, nearly black.
      const slope = sstep(0.03, 0.22, dentFrac) * (1 - sstep(0.4, 0.75, dentFrac + 0.1 * n));
      const pooled = sstep(0.42, 0.85, dentFrac + 0.12 * n);
      const stain = clamp01(Math.max(pooled * 1.1, socket * 1.1, chinRun * 0.95, edge * 0.95) * (0.80 + 0.20 * n));
      const deepBlood = clamp01(Math.max(sstep(0.38, 0.82, dentFrac + 0.12 * n), socket * 0.95, edge * 0.72));
      tissue.head(out, (0.78 + 0.22 * n) * (1 - 0.45 * deepBlood)).stain(stain);
      if (slope > 0.02) {
        const bruise = slope * (0.6 + 0.3 * n);
        out.tint(BRUISE, bruise);
        out.head *= 1 - bruise * 0.75;
      }
      if (deepBlood > 0.05) out.blood(deepBlood * 0.92, 0.92);
      out.shade(1 - 0.6 * sstep(0.55, 1, dentFrac));
      if (stain > 0.35) out.wet = Math.max(out.wet, 0.82 * stain);
      return out;
    },
    paintInner: (p, out) => tissue.muscle(out, 0.2 + 0.2 * noise(p.x * 90, p.y * 90, p.z * 90)).blood(0.65, 0.8),
    bands: 2,
    paintRim: (p, out, _t, band) =>
      band === 0
        ? tissue.head(out, 0.72).stain(0.92)
        : tissue.muscle(out, 0.42 + 0.3 * noise(p.x * 140, p.y * 140, p.z * 140)).blood(0.55, 0.75),
  });

  // 2. Dark wet backing inside the torn mouth / jaw opening so no gap ever shows through.
  blob(s, 14, 10, (d, out) => {
    out.set(0.012 + d.x * 0.056, 0.044 + d.y * 0.032, 0.042 + d.z * 0.018);
  }, (p, out) => tissue.muscle(out, 0.16 + 0.18 * noise(p.x * 110, p.y * 110, p.z * 110)).blood(0.78, 0.85));

  // 3. Flattened, crushed nose bridge & torn cartilage pressed into the centre of the dent.
  blob(s, 12, 8, (d, out) => {
    const n = noise(d.x * 5, d.y * 5, d.z * 5) * 0.003;
    out.set(-0.003 + d.x * 0.019 + n, 0.084 + d.y * 0.014, 0.055 + d.z * 0.007);
  }, (p, out) => {
    const bonePeek = sstep(0.086, 0.095, p.y) * sstep(0.012, 0.002, Math.abs(p.x));
    return bonePeek > 0.45
      ? tissue.bone(out, 0.78).stain(0.55).blood(0.3, 0.8)
      : tissue.muscle(out, 0.3 + 0.25 * noise(p.x * 160, p.y * 160, p.z * 160)).blood(0.68, 0.9);
  });

  // 4. Broken cheekbones with pale fractured bone edges jutting through the cheek rim on both sides.
  for (const side of [-1, 1] as const) {
    // Fractured zygomatic arch ridge.
    const cheekPath = curve([
      v3(side * 0.042, 0.075, 0.068),
      v3(side * 0.056, 0.080, 0.062),
      v3(side * 0.067, 0.082, 0.046),
    ], 7);
    tube(s, cheekPath, (_i, t) => 0.0068 * (1 - 0.3 * t) + 0.0014 * Math.abs(noise(t * 9, side, 1.2)),
      (p, out) => tissue.bone(out, 0.82 + 0.18 * noise(p.x * 140, p.y * 140, p.z * 140)).stain(0.38 + 0.32 * noise(p.x * 70, p.y * 70, p.z * 70)).blood(0.22, 0.75),
      { sides: 6, squash: 0.58, side: v3(0, 1, 0) });
    // Jagged white bone splinter jutting slightly outward at the fractured zygoma.
    const splPath = curve([
      v3(side * 0.050, 0.079, 0.065),
      v3(side * 0.058, 0.074, 0.073),
      v3(side * 0.062, 0.070, 0.077),
    ], 5);
    tube(s, splPath, (_i, t) => 0.0046 * (1 - 0.65 * t),
      (p, out) => tissue.bone(out, 0.9).stain(0.28 + 0.3 * noise(p.x * 180, p.y * 180, p.z * 180)),
      { sides: 5, squash: 0.45, side: v3(0, 1, 0) });
  }

  // 5. Exposed jawbone (mandible) on his left side (+X) where the cheek and upper lip are torn open.
  const jawPath = curve([
    v3(0.008, 0.025, 0.076),
    v3(0.032, 0.027, 0.071),
    v3(0.053, 0.034, 0.054),
    v3(0.064, 0.052, 0.032),
  ], 10);
  tube(s, jawPath, (_i, t) => 0.0092 * (1 - 0.12 * t) + 0.001 * noise(t * 11, 2.3, 0.9),
    (p, out) => tissue.bone(out, 0.84 + 0.16 * noise(p.x * 130, p.y * 130, p.z * 130))
      .stain(0.32 + 0.36 * noise(p.x * 65, p.y * 65, p.z * 65)).blood(0.18, 0.8),
    { sides: 7, squash: 0.52, side: v3(0, 1, 0) });

  // 6. Exposed teeth: upper row (with 1 knocked out, 2 chipped) and lower row showing behind the torn lip.
  addDentalArch(s, 0.052, -1, [0], [1, -1]);
  addDentalArch(s, 0.033, 1, [-2], [0, 2]);

  // 7. Ruined eye socket bone rims & torn nerve stub inside the empty LEFT socket (+X).
  for (const side of [-1, 1] as const) {
    const sx = side * 0.032;
    const rimPts = ring(v3(sx, 0.108, 0.063), v3(0, 0, 1), v3(1, 0, 0), 10, a => 0.0155 + 0.002 * noise(Math.cos(a) * 4, Math.sin(a) * 4, side), 0.78);
    tube(s, [...rimPts, rimPts[0]!], () => 0.0034,
      (p, out) => (p.y > 0.114 || Math.abs(p.x) > 0.041
        ? tissue.bone(out, 0.78).stain(0.55).blood(0.35, 0.85)
        : tissue.muscle(out, 0.25).blood(0.75, 0.9)),
      { sides: 5 });
  }
  // Short torn optic nerve stub recessed in the empty left socket (+X).
  tube(s, curve([v3(0.030, 0.108, 0.048), v3(0.032, 0.105, 0.058), v3(0.035, 0.100, 0.064)], 5),
    (_i, t) => 0.0036 * (1 - 0.35 * t),
    (p, out) => tissue.cord(out, 0.65).tint(new THREE.Color(0x9a2028), 0.6).blood(0.55, 0.9),
    { sides: 5 });

  // 8. Torn upper-lip flesh scraps hanging at the ragged mouth margin.
  scrap(s, v3(-0.016, 0.060, 0.069), v3(-0.022, 0.044, 0.075), 0.0065,
    (p, out) => tissue.muscle(out, 0.38 + 0.25 * noise(p.x * 140, p.y * 140, p.z * 140)).blood(0.65, 0.9), 0.15);
  scrap(s, v3(0.022, 0.058, 0.067), v3(0.030, 0.040, 0.074), 0.007,
    (p, out) => tissue.muscle(out, 0.35 + 0.25 * noise(p.x * 140, p.y * 140, p.z * 140)).blood(0.65, 0.9), 0.18);

  // 9. Wet raised blood rivulets hugging the dented face bowl, cheeks, chin, and neck.
  const _dp = v3(0, 0, 0);
  const _dq = v3(0, 0, 0);
  const addDentedDrip = (turn: number, d0: number, d1: number, width: number) => {
    const steps = Math.max(7, Math.round(((d1 - d0) * 0.1) / 0.0075));
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const down = mix(d0, d1, t ** 1.08);
      const tr = turn + Math.sin(t * 6 + turn * 5) * 0.02 * t;
      _dp.set(Math.sin(down) * Math.sin(tr), Math.cos(down), Math.sin(down) * Math.cos(tr));
      hoodAt(_dp, -0.0012, _dq);
      applyDent(_dq, _dq);
      pts.push(_dq.clone());
    }
    tube(s, pts, (_i, t) => width * 0.42 * (0.65 + 0.55 * Math.sin(t * Math.PI)),
      (p, out) => tissue.pool(out, 0.72 + 0.28 * noise(p.x * 110, p.y * 110, p.z * 110)),
      { sides: 5, squash: 0.36, side: v3(0, 0, 1) });
  };
  for (const [turn, d0, d1, w] of [
    [0.04, 1.55, 2.55, 0.0075],
    [-0.18, 1.48, 2.48, 0.007],
    [0.32, 1.45, 2.42, 0.007],
    [-0.42, 1.50, 2.38, 0.0065],
    [0.60, 1.62, 2.36, 0.006],
    [-0.65, 1.65, 2.32, 0.006],
  ] as const) {
    addDentedDrip(turn, d0, d1, w);
  }

  // 10. Neck column soaked down the front from the bleeding face and chin.
  neckColumn(s, p => {
    const a = Math.atan2(p.x, p.z - NECK_AXIS_Z);
    const front = 0.5 + 0.5 * Math.cos(a);
    const streak = 0.55 + 0.45 * noise(a * 4.1, 1.9, 0.6);
    return clamp01(front ** 1.4 * streak * sstep(-0.11, 0.02, p.y) * 1.15);
  }, { top: 0.035, bottom: -0.09 });

  return s;
}

/**
 * Where the hanging eye's middle is from its socket (the mesh's own origin), unit head: under it and out in front of his
 * cheek, on 4 cm of stalk. The way it hangs at rest; the scene turns the mesh from this to wherever it is swinging.
 */
export const DANGLING_EYE_REST: readonly [number, number, number] = [-0.006, -0.036, 0.022];

const _eyeD = new THREE.Vector3();
const SCLERA = new THREE.Color(0xd8cfbd);
const PUPIL = new THREE.Color(0x050505);
const IRIS = new THREE.Color(0x4f7260);
const IRIS_DARK = new THREE.Color(0x17241f);
const VEIN = new THREE.Color(0x9a1418);

/**
 * An eye out of its socket, hanging: `eyeball` (head.ts) with what a close look wants. A little egg-shaped with the bulge
 * of the cornea, the white yellowed and run through with red veins that thicken toward the back, a dark ring round a
 * streaked iris and a pupil blown wide, blood from the socket running down over the top of it, and a thicker stalk in a
 * sheath of torn muscle. So it reads as an eye and not as a white ball.
 */
export function eyeGlobe(s: Soup, at: THREE.Vector3, look: THREE.Vector3, r: number, detail = 1, bloodshot = false): void {
  const l = look.clone().normalize();
  // In close-ups align the mesh rings with the pupil, so the iris stays round as the eye swings.
  const orient = detail > 1 ? new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), l) : null;
  blob(s, 14 * detail, orient ? 32 : 10, (d, out) => {
    if (orient) d.applyQuaternion(orient);
    const a = d.dot(l);
    // Longer front to back than across, and the cornea stands out of the front of it.
    out.copy(at).addScaledVector(d, r * (0.96 + 0.05 * a * a + 0.06 * sstep(0.8, 0.97, a)));
  }, (p, out) => {
    const a = _eyeD.copy(p).sub(at).normalize().dot(l);
    if (a > (orient ? 0.978 : 0.95)) return out.set(PUPIL, 1);
    if (a > (orient ? 0.87 : 0.79)) {
      // The iris: streaked out from the pupil, dark at its rim.
      const rim = 1 - (orient ? sstep(0.88, 0.92, a) : sstep(0.79, 0.83, a));
      const streak = 0.5 + 0.5 * noise(p.x * 900, p.y * 900, p.z * 900);
      return out.set(IRIS, 1).tint(IRIS_DARK, clamp01(rim * 0.85 + (1 - streak) * 0.45));
    }
    out.set(SCLERA, 1);
    if (orient) out.tint(VEIN, 0.20 + 0.13 * Math.sin(p.y * 260 + p.z * 100));
    // Veins: thin branching lines of red, more of them and wider toward the back of it.
    const back = sstep(0.7, -0.6, a);
    const n = noise(p.x * 430, p.y * 430, p.z * 430);
    const vein = sstep(0.16, 0.02, Math.abs(n)) * (0.25 + 0.75 * back);
    out.tint(VEIN, clamp01(back * back * 0.8 + vein * 0.85));
    if (bloodshot) {
      // Dismissed's one open eye. A broken vessel pools along the outer corner, with
      // winding capillaries coming in from both lids. Keep a lighter ring by the iris.
      const x = _eyeD.x, y = _eyeD.y;
      const pool = sstep(0.46, 0.8, -x + 0.3 * y + 0.19 * n);
      const angle = Math.atan2(y - l.y, x - l.x);
      const veins = sstep(0.52, 0.08, Math.abs(Math.sin(angle * 9 + 1.8 * n + 4 * a)));
      out.tint(VEIN, clamp01(0.48 + 0.48 * (1 - a) + 0.49 * veins + 0.51 * pool));
    }
    // Blood from the socket has run down over the top of it and gathers under it.
    const up = (p.y - at.y) / r;
    const run = noise(p.x * 150, 2.7, p.z * 150);
    const film = clamp01(sstep(orient ? -0.16 : 0.15, 0.85, up) * (0.55 + 0.45 * run) + sstep(-0.7, -1, up) * 0.6);
    if (film > 0.04) out.blood(film * 0.9, 0.55);
    out.wet = 1;
    return out;
  });
}

function hangingEye(s: Soup, at: THREE.Vector3, look: THREE.Vector3, root: THREE.Vector3, r: number): void {
  const l = look.clone().normalize();
  eyeGlobe(s, at, l, r);
  // The stalk: from the socket, sagging, to the back of the eye. Thick where it leaves the socket, wet and red.
  const back = at.clone().addScaledVector(l, -r * 0.88);
  const mid = back.clone().lerp(root, 0.5);
  mid.y -= back.distanceTo(root) * 0.12;
  mid.z += 0.004;
  const path = curve([root, mid, back], 8);
  tube(s, path, (_i, t) => 0.0042 - 0.0016 * t, (p, out) =>
    tissue.cord(out, 0.7).tint(new THREE.Color(0xa0303a), 0.6).blood(0.45 + 0.35 * Math.max(0, noise(p.x * 200, p.y * 200, p.z * 200)), 0.4), { sides: 6 });
  // Two shreds of the muscle that held it, torn off with it.
  scrap(s, root.clone().add(v3(0.003, 0.001, 0.002)), mid.clone().add(v3(0.004, -0.004, 0.002)), 0.0034,
    (p, out) => tissue.muscle(out, 0.3 + 0.3 * noise(p.x * 220, p.y * 220, p.z * 220)).blood(0.6, 0.7), 0.3);
  scrap(s, root.clone().add(v3(-0.003, 0, 0.001)), mid.clone().add(v3(-0.005, -0.008, -0.001)), 0.003,
    (p, out) => tissue.muscle(out, 0.3 + 0.3 * noise(p.x * 240, p.y * 200, p.z * 220)).blood(0.7, 0.7), 0.35);
}

/** Builds the dangling right eye soup (-X) in local pivot space (origin = socket pivot): hanging under it on its stalk. */
export function buildDanglingEyeSoup(): Soup {
  const s = new Soup();
  const eyePos = v3(DANGLING_EYE_REST[0], DANGLING_EYE_REST[1], DANGLING_EYE_REST[2]);
  // It looks out and down, so the iris is toward anyone in front of him.
  const look = v3(-0.12, -0.42, 0.9).normalize();
  const root = v3(0, 0, -0.006);
  hangingEye(s, eyePos, look, root, 0.0128);
  return s;
}

/** Builds the popped-out free eyeball gib soup (centered at origin, with trailing torn optic nerve cord). */
export function buildEyeballGibSoup(): Soup {
  const s = new Soup();
  const eyePos = v3(0, 0, 0);
  const look = v3(0, 0, 1);
  const root = v3(0.002, 0.003, -0.028);
  eyeball(s, eyePos, look, root, 0.014);
  return s;
}

/** Compact ~120-triangle far-batch proxy for settled corpses wearing the face-dent head. */
function buildFarFaceDentSoup(): Soup {
  const s = new Soup();
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= 2; i++) {
    const t = i / 2;
    const y = -0.115 + 0.145 * t;
    const r = NECK_R * (1.02 - 0.05 * t);
    rings.push(ring(v3(0, y, NECK_AXIS_Z), v3(0, 1, 0), v3(1, 0, 0), 10, () => r));
  }
  loft(s, rings, (p, out) => tissue.neck(out).stain(sstep(-0.08, 0.03, p.y) * 0.75));
  blob(s, 10, 7, (d, out) => {
    hoodAt(d, 0, out);
    applyDent(out.clone(), out);
  }, (p, out) => {
    if (p.z > 0.035 && p.y > 0.025 && p.y < 0.14) return tissue.muscle(out, 0.35).blood(0.72, 0.8);
    return tissue.head(out).stain(sstep(0.01, 0.06, p.z) * 0.8);
  });
  return s;
}

export function makeWarp(fit: Pick<StumpFit, 'neck' | 'head'>): (p: THREE.Vector3) => void {
  const nx = fit.neck[0] / UNIT_NECK, nz = fit.neck[1] / UNIT_NECK;
  const hx = fit.head[0] / UNIT_HEAD[0], hy = fit.head[1] / UNIT_HEAD[1], hz = fit.head[2] / UNIT_HEAD[2];
  return p => {
    // The neck can be much wider than the face on a heavy soldier.
    // Its fit ends behind the jaw, even where the chin hangs below y=0.
    const w = (1 - sstep(0, 0.05, p.y)) * (1 - sstep(0.035, 0.062, p.z));
    const x = p.x * (hx + (nx - hx) * w);
    const zn = (p.z - NECK_Z) * nz + NECK_Z;
    const zh = (p.z - HEAD_Z) * hz + HEAD_Z;
    p.set(x, p.y > 0 ? p.y * hy : p.y, zh + (zn - zh) * w);
  };
}

let headSoupCache: Soup | null = null;
let eyeSoupCache: Soup | null = null;
let gibSoupCache: Soup | null = null;
let farSoupCache: Soup | null = null;

const headSoup = (): Soup => (headSoupCache ??= buildFaceDentSoup());
const eyeSoup = (): Soup => (eyeSoupCache ??= buildDanglingEyeSoup());
const gibSoup = (): Soup => (gibSoupCache ??= buildEyeballGibSoup());
const farSoup = (): Soup => (farSoupCache ??= buildFarFaceDentSoup());

const headGeos = new Map<string, THREE.BufferGeometry>();
const eyeGeos = new Map<string, THREE.BufferGeometry>();
const farGeos = new Map<string, THREE.BufferGeometry>();
/** The fit each dented head was made to, for its stand-in in the far batch. */
export const headGeoMeta = new WeakMap<THREE.BufferGeometry, Pick<StumpFit, 'neck' | 'head'>>();
let gibGeoCache: THREE.BufferGeometry | null = null;
let gibMatCache: THREE.MeshPhysicalMaterial | null = null;

/** Triangle count of the prebuilt face-dent head mesh. */
export const faceDentTriangles = (): number => headSoup().triangles;

/** Cached warped BufferGeometry for the face-dent head. Built once per fit. */
export function faceDentGeometry(fit: Pick<StumpFit, 'neck' | 'head' | 'headColor'>): THREE.BufferGeometry {
  const hood = new THREE.Color(fit.headColor);
  const key = [fit.neck, fit.head, hood.getHex()].join('|');
  let g = headGeos.get(key);
  if (g) return g;
  g = headSoup().geometry(makeWarp(fit));
  dyeHood(g, hood);
  g.name = 'stump:faceDent';
  headGeos.set(key, g);
  return g;
}

/** Cached BufferGeometry for the dangling right eye + stalk (local origin at socket pivot). */
export function danglingEyeGeometry(fit: Pick<StumpFit, 'head'>): THREE.BufferGeometry {
  const key = fit.head.join(',');
  let g = eyeGeos.get(key);
  if (g) return g;
  const s = (fit.head[0] / UNIT_HEAD[0] + fit.head[1] / UNIT_HEAD[1] + fit.head[2] / UNIT_HEAD[2]) / 3;
  g = eyeSoup().geometry(p => { p.multiplyScalar(s); });
  g.name = 'stump:faceDentEye';
  eyeGeos.set(key, g);
  return g;
}

/** Warped socket pivot position (head-bone local space, before `fit.scale`) for the dangling right eye. */
export function rightEyePivot(fit: Pick<StumpFit, 'neck' | 'head'>, out = new THREE.Vector3()): THREE.Vector3 {
  out.copy(RIGHT_EYE_SOCKET);
  makeWarp(fit)(out);
  return out;
}

/** Warped socket position (head-bone local space, before `fit.scale`) for the popped left eye. */
export function leftEyeSocket(fit: Pick<StumpFit, 'neck' | 'head'>, out = new THREE.Vector3()): THREE.Vector3 {
  out.copy(LEFT_EYE_SOCKET);
  makeWarp(fit)(out);
  return out;
}

/**
 * Baked BufferGeometry (with sRGB-linearized `color` attribute) and glossy wet material for the free eyeball physics gib
 * built with `eyeball` from `head.ts`. Ready for `ChunkField.register('part:eyeball', ...)`.
 */
export function eyeballGibAsset(): { geometry: THREE.BufferGeometry; material: THREE.MeshPhysicalMaterial; half: THREE.Vector3 } {
  if (!gibGeoCache) {
    const s = gibSoup();
    const g = s.geometry();
    // Bake seen colours cleanly so standard MeshPhysicalMaterial renders sclera, iris, pupil, and bloody nerve cord.
    const { aColor } = bakeSeenAttributes(s, 0x702020, 0x702020, 'fresh', false);
    const col = new Float32Array(aColor.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < aColor.count; i++) {
      c.setRGB(aColor.getX(i) / 255, aColor.getY(i) / 255, aColor.getZ(i) / 255, THREE.SRGBColorSpace);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeBoundingBox();
    g.name = 'gib:eyeball';
    gibGeoCache = g;
  }
  if (!gibMatCache) {
    gibMatCache = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.14,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    cookable(gibMatCache);
    gibMatCache.name = 'gib:eyeballMat';
  }
  const bb = gibGeoCache.boundingBox!;
  const half = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  return { geometry: gibGeoCache, material: gibMatCache, half };
}

/** Compact far-batch geometry for the face-dent head. */
export function faceDentFarGeometry(
  fit: Pick<StumpFit, 'neck' | 'head' | 'neckColor' | 'headColor' | 'look'>,
  charred = false,
): THREE.BufferGeometry {
  const neckCol = new THREE.Color(fit.neckColor);
  const headCol = new THREE.Color(fit.headColor);
  const look = fit.look ?? 'fresh';
  const key = `${fit.neck.join(',')}|${fit.head.join(',')}|${neckCol.getHexString()}|${headCol.getHexString()}|${look}|${charred ? 1 : 0}`;
  let g = farGeos.get(key);
  if (g) return g;
  const s = farSoup();
  g = s.geometry(makeWarp(fit));
  const { aColor, aMat } = bakeSeenAttributes(s, neckCol, headCol, look, charred);
  g.setAttribute('aColor', aColor);
  g.setAttribute('aMat', aMat);
  g.name = 'stumpFar:faceDent';
  farGeos.set(key, g);
  return g;
}

registerFarPropGeometry(mesh => {
  const gMeta = headGeoMeta.get(mesh.geometry);
  if (!gMeta) return null;
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const mMeta = mat ? stumpMaterialInfo(mat) : undefined;
  if (!mMeta) return null;
  return faceDentFarGeometry({
    ...gMeta,
    neckColor: mMeta.neck,
    headColor: mMeta.head,
    look: mMeta.look,
  }, mMeta.charred);
});

/**
 * Builds a ready-to-mount face-dent head mesh + attached swinging right-eye child mesh.
 * Mount `head` on `HB.head` via `char.standIn(HB.head, head)`; rotate `danglingEye.rotation` per frame to swing the eye.
 */
export function buildFaceDent(fit: StumpFit, patch?: StumpPatch, char?: CharacterInstance): { head: THREE.Mesh; danglingEye: THREE.Mesh } {
  const geometry = fitFaceShell(faceDentGeometry(fit), char, fit.scale, true);
  headGeoMeta.set(geometry, { neck: fit.neck, head: fit.head });
  const mat = stumpMaterial({ neck: fit.neckColor, head: fit.headColor, look: fit.look }, patch);
  const head = new THREE.Mesh(geometry, mat);
  head.name = 'stump:faceDent';
  head.scale.setScalar(fit.scale);
  head.castShadow = true;
  head.receiveShadow = true;

  const danglingEye = new THREE.Mesh(danglingEyeGeometry(fit), mat);
  danglingEye.name = 'faceDent:danglingEye';
  rightEyePivot(fit, danglingEye.position);
  danglingEye.castShadow = true;
  danglingEye.receiveShadow = true;
  head.add(danglingEye);

  return { head, danglingEye };
}

/** Dismissed's first right drives the cheek in on one side. The other orbit
 * and the jaw are intact here, so the second hit can break the whole face. */
function bentCheek(): Soup {
  const s = new Soup();
  const skin = new THREE.Color(0x905b50);
  const cheek = (p: THREE.Vector3) => sstep(0.062, 0, Math.hypot(p.x - 0.032, p.y - 0.083)) * sstep(0.03, 0.075, p.z);
  blob(s, 52, 40, (d, p) => {
    hoodAt(d, 0, p);
    if (p.z < 0.02) return;
    const dent = cheek(p);
    const socket = Math.hypot((Math.abs(p.x) - 0.032) / 0.024, (p.y - 0.108) / 0.018);
    p.z -= 0.019 * dent + 0.012 * sstep(1.2, 0, socket);
    p.x -= 0.006 * dent;
  }, (p, out) => {
    const dent = cheek(p);
    const n = noise(p.x * 140, p.y * 130, p.z * 90);
    const gash = sstep(0.013, 0.003, Math.abs(p.y - 0.072 - p.x * 0.32 + 0.005 * n)) * dent;
    // Keep the balaclava outside the eye slit and the split over the cheek.
    const slit = Math.hypot(p.x / 0.061, (p.y - 0.108) / 0.019);
    if (p.z < 0.03 || (slit > 1 + 0.1 * n && dent < 0.36 + 0.15 * n)) {
      return tissue.head(out).stain(0.78 * dent + (p.z > 0.05 && p.y < 0.077 ? 0.28 * (1 + n) : 0));
    }
    return out.set(skin, 0.36).tint(BRUISE, 0.48 + 0.34 * dent).shade(0.68 + 0.22 * n)
      .blood(gash, 0.6).stain(dent * 0.76 + gash);
  });
  for (const side of [-1, 1]) {
    const x = 0.032 * side, z = side > 0 ? 0.068 : 0.082;
    const y = side > 0 ? 0.104 : 0.108;
    eyeGlobe(s, v3(x, y, z), v3(-0.09, 0.12, 1), 0.012, side < 0 ? 2 : 1, side < 0);
    for (const sign of [-1, 1]) {
      const height = side > 0 ? 0.005 : 0.009;
      tube(s, curve([v3(x - 0.018, y, z), v3(x, y + sign * height, z + 0.011), v3(x + 0.018, y, z)], 10),
        () => side > 0 ? 0.006 : 0.004, (_, out) => out.set(skin, 0.37).tint(BRUISE, side > 0 ? 0.77 : 0.45));
    }
  }
  // Crumpled fabric over the bridge, with a split running up onto the cheekbone.
  tube(s, curve([v3(0, 0.122, 0.091), v3(-0.004, 0.097, 0.095), v3(-0.01, 0.075, 0.098)], 10),
    (_, t) => 0.006 + t * 0.008, (_, out) => tissue.head(out).stain(0.44));
  tube(s, curve([v3(-0.006, 0.069, 0.106), v3(0.01, 0.074, 0.091), v3(0.028, 0.078, 0.079),
    v3(0.041, 0.09, 0.073), v3(0.062, 0.086, 0.058)], 14),
    (_, t) => 0.002 + 0.005 * Math.sin(t * Math.PI), (p, out) => tissue.muscle(out).blood(0.68, 0.32).shade(0.7 + 0.3 * noise(p.x * 280, p.y * 200, 0)));
  tube(s, curve([v3(-0.01, 0.068, 0.105), v3(-0.014, 0.053, 0.091), v3(-0.012, 0.042, 0.087), v3(-0.019, 0.014, 0.066)], 12),
    (_, t) => 0.003 - 0.0016 * t, (_, out) => tissue.pool(out));
  neckColumn(s, () => 0.08, { top: 0.035, bottom: -0.09 });
  return s;
}

// Tint the cloth before interpolation. Interpolating both the white fabric
// and its dark dye across the exposed skin would leave a bright outline.
export function dyeHood(g: THREE.BufferGeometry, hood: THREE.Color): void {
  const c = g.getAttribute('color'), coat = g.getAttribute('aCoat');
  for (let i = 0; i < c.count; i++) {
    const t = coat.getZ(i);
    if (!t) continue;
    const shade = 1 - 0.97 * Math.sin(Math.PI * t);
    c.setXYZ(i, c.getX(i) * mix(1, hood.r, t) * shade, c.getY(i) * mix(1, hood.g, t) * shade, c.getZ(i) * mix(1, hood.b, t) * shade);
    coat.setZ(i, 0);
  }
}

const punchGeos = new Map<string, { bruised: THREE.BufferGeometry; left: THREE.BufferGeometry }>();

function punchGeometry(fit: StumpFit) {
  const hood = new THREE.Color(fit.headColor);
  const key = [fit.neck, fit.head, hood.getHex()].join('|');
  const cached = punchGeos.get(key);
  if (cached) return cached;
  const bruised = bentCheek().geometry(makeWarp(fit));
  dyeHood(bruised, hood);
  const eye = new Soup();
  hangingEye(eye, v3(0.009, -0.058, 0.021), v3(0.42, -0.61, 0.65), v3(0, 0, -0.006), 0.0128);
  const left = eye.geometry(p => p.multiplyScalar(fit.head[0] / UNIT_HEAD[0]));
  const built = { bruised, left };
  punchGeos.set(key, built);
  return built;
}

/** Both globes remain on their stalks. Keep the head and eyes together as
 * one prop so the loose head inherits the exact pose on the cut frame. */
export function buildPunchFaces(fit: StumpFit, patch?: StumpPatch, char?: CharacterInstance) {
  const geo = punchGeometry(fit);
  const { head, danglingEye: right } = buildFaceDent(fit, patch, char);
  const bruised = new THREE.Mesh(fitFaceShell(geo.bruised, char, fit.scale, false), head.material);
  bruised.name = 'dismissed:cheek';
  bruised.scale.copy(head.scale);
  bruised.castShadow = bruised.receiveShadow = true;
  const left = new THREE.Mesh(geo.left, head.material);
  left.name = 'dismissed:leftEye';
  left.castShadow = left.receiveShadow = true;
  leftEyeSocket(fit, left.position);
  head.add(left);
  return { bruised, shattered: head, right, left };
}
