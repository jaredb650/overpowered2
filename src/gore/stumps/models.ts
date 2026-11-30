/**
 * The six stumps (docs/notes/stumps.md), each built once into a `Soup` on the unit body: a neck of radius `NECK_R` and the
 * head of `head.ts`. `index.ts` fits them to a body.
 *
 * The five partial stumps have their origin at the head joint; the neck hole has its at the neck joint. +Y is up, +Z the
 * way he faces, +X his left.
 */
import * as THREE from 'three';
import { blob, clamp01, curve, disc, fan, fbm, loft, noise, Paint, Soup, sstep, tissue, tube } from './kit';
import {
  brain, edgeDown, eyeball, headAt, headDrip, headGrid, headRing, hindbrain, HEAD_C, neckColumn, NECK_AXIS_Z, SCALP, scalp, scrap,
  skull, headFill, type HeadCut,
} from './head';
import {
  bloodFloor, neckDrips, neckMuscles, neckSkin, NECK_R, pipe, SPINE_Z, vertebra, vessels, windpipe, type Flap, type NeckCut,
} from './neck';

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const _pt = new Paint();
const _a = new THREE.Vector3();

/** Signed distance of `p` in front of the plane through `at` facing `n`. */
const over = (p: THREE.Vector3, at: THREE.Vector3, n: THREE.Vector3) => (p.x - at.x) * n.x + (p.y - at.y) * n.y + (p.z - at.z) * n.z;

/** Blood run down the neck under a head wound: heavier on the side `toward` (radians round the neck, 0 the front). */
const neckRun = (toward: number, amount = 1) => (p: THREE.Vector3) => {
  const a = Math.atan2(p.x, p.z - NECK_AXIS_Z);
  const side = 0.5 + 0.5 * Math.cos(a - toward);
  const streak = 0.55 + 0.45 * noise(a * 3.3, 1.7, 0.4);
  return clamp01(amount * side ** 1.5 * streak * sstep(-0.12, 0.02, p.y) * 1.05);
};

// ---------------------------------------------------------------------------------------------------------------------
// 1. Brain pan
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The top of the skull gone on a slope from the back of the crown down to the bridge of the nose, and a bite out of the
 * right temple. What is left is an open bowl: the skull's broken rim, the scalp torn back from it, the brain cut across
 * and scooped out at the front right with blood lying in the hollow, and an eye out on his cheek.
 */
export function brainpan(): Soup {
  const s = new Soup();
  const g = headGrid();
  const n = v3(0, 0.94, 0.34).normalize();
  const at = v3(0, 0.138, 0);
  const bite = v3(-0.072, 0.122, 0.05);
  const cut: HeadCut = {
    keep: p => Math.min(
      -over(p, at, n) + fbm(p.x * 16, p.y * 16, p.z * 16, 2) * 0.014 + noise(p.x * 55, p.y * 55, p.z * 55) * 0.006,
      p.distanceTo(bite) - 0.036 + noise(p.x * 40, p.y * 40, p.z * 40) * 0.006,
    ),
    // Soaked under the edge, and run down over the face and the right temple.
    stain: (p, k) => Math.max(
      sstep(0.04, 0.004, k),
      0.9 * sstep(0.15, 0.03, k) * Math.max(sstep(-0.01, 0.07, p.z), sstep(-0.02, -0.07, p.x) * sstep(-0.04, 0.03, p.z)) * (0.6 + 0.4 * noise(p.x * 9, 2.2, p.z * 9)),
    ),
  };
  scalp(s, g, cut);
  skull(s, g, cut);
  // The brain, bared: whole and folded where the cap came off it, and torn open in a deep hollow from the right temple to
  // the middle of the front, white inside, with blood lying level in the bottom of it.
  const hollow = v3(-0.03, 0.15, 0.03);
  const pool = 0.109;
  brain(s, p => {
    const r = Math.hypot((p.x - hollow.x) / 0.047, (p.z - hollow.z) / 0.05);
    const edge = 1 + 0.22 * noise(p.x * 45, 1.3, p.z * 45);
    if (r >= edge || p.y < 0.1) return 0;
    const floor = 0.103 + 0.05 * (r / edge) ** 2.6 + fbm(p.x * 60, 2, p.z * 60, 2) * 0.004;
    if (p.y <= floor) return 0;
    p.y = Math.max(floor, pool + noise(p.x * 60, 1, p.z * 60) * 0.0004);
    return 1;
  }, { nu: 28, nv: 18, blood: p => sstep(pool + 0.003, pool + 0.0006, p.y) * 1.3 });
  // An eye, out of the broken socket and hanging on its nerve against the cheek.
  const eye = headAt(_a.set(0.3, -0.44, 0.85).normalize(), -0.0105, v3(0, 0, 0));
  eyeball(s, eye, v3(0.35, -0.5, 0.8), headAt(_a.set(0.26, -0.2, 0.96).normalize(), 0.003, v3(0, 0, 0)));
  // Scraps of scalp and membrane hanging from the rim.
  const hang = (turn: number, len: number, w: number) => {
    const d0 = edgeDown(cut, turn);
    const a = headAt(v3(Math.sin(d0) * Math.sin(turn), Math.cos(d0), Math.sin(d0) * Math.cos(turn)), -0.001, v3(0, 0, 0));
    const d1 = d0 + len / 0.1;
    const b = headAt(v3(Math.sin(d1) * Math.sin(turn + 0.12), Math.cos(d1), Math.sin(d1) * Math.cos(turn + 0.12)), -0.004, v3(0, 0, 0));
    scrap(s, a, b, w, (p, out) => tissue.muscle(out, 0.4 + 0.3 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.35, 0.3), 0.08);
  };
  hang(1.9, 0.035, 0.006);
  hang(-2.5, 0.028, 0.005);
  hang(-0.55, 0.03, 0.0045);
  for (const [turn, len, w] of [[0.12, 0.085, 0.007], [-0.4, 0.06, 0.006], [0.75, 0.05, 0.006], [-1.25, 0.075, 0.007], [2.6, 0.035, 0.005], [1.45, 0.04, 0.0055]] as const) {
    const d0 = edgeDown(cut, turn);
    headDrip(s, turn, d0 - 0.02, d0 + len / 0.1, w);
  }
  neckColumn(s, neckRun(-0.3, 0.75), { top: 0.02 });
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Jaw
// ---------------------------------------------------------------------------------------------------------------------

/** One tooth standing on `base`: `along` the row, `w` along it, `d` across, `h` tall. */
function tooth(s: Soup, base: THREE.Vector3, along: THREE.Vector3, up: THREE.Vector3, w: number, d: number, h: number, kind: 'molar' | 'point' | 'blade' | 'stub', seed: number): void {
  const across = new THREE.Vector3().crossVectors(up, along).normalize();
  const sides = kind === 'molar' ? 8 : 6;
  const loop = (y: number, sw: number, sd: number) => {
    const out: THREE.Vector3[] = [];
    for (let j = 0; j < sides; j++) {
      const t = (j / sides) * Math.PI * 2 + (kind === 'molar' ? Math.PI / 8 : 0);
      const c = Math.cos(t), sn = Math.sin(t);
      const e = kind === 'molar' ? 0.6 : 1;
      // Anticlockwise seen from the tip.
      out.push(v3(0, 0, 0).copy(base).addScaledVector(up, y)
        .addScaledVector(along, Math.sign(c) * Math.abs(c) ** e * w * sw * 0.5)
        .addScaledVector(across, -Math.sign(sn) * Math.abs(sn) ** e * d * sd * 0.5));
    }
    return out;
  };
  const rings = kind === 'blade'
    ? [loop(-h * 0.25, 0.8, 0.85), loop(h * 0.4, 1, 1), loop(h * 0.85, 1.05, 0.45), loop(h, 0.95, 0.16)]
    : kind === 'point'
      ? [loop(-h * 0.25, 0.85, 0.85), loop(h * 0.35, 1, 1), loop(h * 0.8, 0.62, 0.62), loop(h * 1.05, 0.2, 0.2)]
      : kind === 'stub'
        ? [loop(-h * 0.25, 0.85, 0.85), loop(h * 0.2, 1, 1), loop(h * 0.42, 0.85, 0.8)]
        : [loop(-h * 0.25, 0.86, 0.86), loop(h * 0.4, 1, 1), loop(h * 0.86, 0.98, 0.96), loop(h, 0.72, 0.68)];
  const stained = (p: THREE.Vector3, out: Paint, i: number) => tissue.tooth(out, 0.82 + 0.18 * noise(p.x * 300 + seed, p.y * 300, p.z * 300))
    .stain((i === 0 ? 0.75 : 0.28) + 0.4 * noise(p.x * 130 + seed, p.y * 90, p.z * 130));
  const ids = loft(s, rings, stained);
  const last = rings[rings.length - 1]!;
  const c = v3(0, 0, 0);
  for (const p of last) c.add(p);
  c.multiplyScalar(1 / last.length).addScaledVector(up, kind === 'molar' ? -h * 0.1 : kind === 'stub' ? h * 0.05 : h * 0.03);
  fan(s, ids[ids.length - 1]!, c, kind === 'stub' ? tissue.sponge(_pt, 0.5).blood(0.4) : tissue.tooth(_pt, 0.8).stain(0.45));
}

/** The row of the lower teeth, front middle to the last molar on +X: x, z, and what the tooth there is. */
const ARCH: readonly (readonly [number, number, 'molar' | 'point' | 'blade', number, number, number])[] = [
  [0.0048, 0.0842, 'blade', 0.0062, 0.0058, 0.0095],
  [0.0138, 0.0812, 'blade', 0.0066, 0.006, 0.0092],
  [0.0222, 0.0752, 'point', 0.0072, 0.0074, 0.0105],
  [0.0292, 0.0672, 'molar', 0.0074, 0.008, 0.0078],
  [0.0344, 0.0582, 'molar', 0.0076, 0.0086, 0.0074],
  [0.039, 0.0472, 'molar', 0.0108, 0.0102, 0.007],
  [0.0424, 0.0346, 'molar', 0.0108, 0.0104, 0.0068],
];

/** A row of teeth: `side` +1 or -1, `up` +1 for the lower jaw; `skip` are teeth knocked out, `stubs` broken off. */
function toothRow(s: Soup, side: number, y: number, up: number, o: { skip?: readonly number[]; stubs?: readonly number[]; from?: number; to?: number; shift?: THREE.Vector3 } = {}): void {
  for (let i = o.from ?? 0; i < (o.to ?? ARCH.length); i++) {
    if (o.skip?.includes(i)) continue;
    const [x, z, kind, w, d, h] = ARCH[i]!;
    const prev = ARCH[Math.max(0, i - 1)]!, next = ARCH[Math.min(ARCH.length - 1, i + 1)]!;
    const along = v3((next[0] - prev[0]) * side, 0, next[1] - prev[1]).normalize();
    if (i === 0) along.set(side, 0, -0.15).normalize();
    const base = v3(x * side, y, z);
    if (o.shift) base.add(o.shift);
    // Seen from its tip a tooth's outline must run the same way on both sides and both jaws.
    if (side * up < 0) along.negate();
    tooth(s, base, along, v3(0, up, 0), w * 1.22, d * 1.18, h * 1.3 * (0.92 + 0.16 * noise(i * 3.1, side, up)), o.stubs?.includes(i) ? 'stub' : kind, i * 7.3 + side * 2 + up);
  }
}

/** The gum the lower teeth stand in: a wet pink ridge round the row. */
function gum(s: Soup, y: number, o: { from?: number; to?: number } = {}): void {
  const pts: THREE.Vector3[] = [];
  const row = ARCH.slice(o.from ?? 0, o.to ?? ARCH.length);
  for (const [x, z] of [...row].reverse()) pts.push(v3(-x, y, z));
  for (const [x, z] of row) pts.push(v3(x, y, z));
  const end = row[row.length - 1]!;
  pts.unshift(v3(-end[0] - 0.002, y - 0.004, end[1] - 0.012));
  pts.push(v3(end[0] + 0.002, y - 0.004, end[1] - 0.012));
  tube(s, curve(pts, 24), i => 0.005 + 0.0009 * noise(i * 1.9, 3.3, 0.7), (p, out) => tissue.gum(out, 0.3 + 0.6 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.3 + 0.4 * Math.max(0, noise(p.x * 70, 2, p.z * 70)), 0.3), { sides: 7, side: v3(0, 1, 0) });
}

/**
 * Everything above the lower jaw gone. The jaw is left with its teeth (two knocked out, two broken), the tongue lying in
 * it, the throat open behind the tongue, the top of the spine and the muscles of the nape behind that, the cheeks torn
 * to a low ragged wall of skin, and the two broken uprights of the jawbone standing at the back.
 */
export function jaw(): Soup {
  const s = new Soup();
  const g = headGrid(32, 22);
  const edge = (p: THREE.Vector3) => {
    const turn = Math.atan2(p.x, p.z - HEAD_C.z);
    // Low across the lip, higher over the cheeks, highest at the nape; one strip of cheek left standing on his right.
    let y = 0.029 - 0.009 * Math.cos(turn) + 0.004 * Math.cos(turn * 2) + noise(turn * 2.2, 3.1, 0.4) * 0.006 + noise(turn * 6.5, 1.2, 0.7) * 0.003;
    const strip = Math.abs(Math.atan2(Math.sin(turn + 1.25), Math.cos(turn + 1.25))) / 0.2;
    if (strip < 1) y += 0.024 * (1 - strip * strip) ** 1.5;
    const bite = Math.abs(Math.atan2(Math.sin(turn - 0.85), Math.cos(turn - 0.85))) / 0.3;
    if (bite < 1) y -= 0.012 * (1 - bite * bite);
    return y;
  };
  const cut: HeadCut = {
    keep: p => edge(p) - p.y,
    retract: () => 0,
    inside: true,
    stain: (p, k) => Math.max(sstep(0.022, 0.003, k), 0.85 * sstep(0.06, 0.015, k) * (0.55 + 0.45 * noise(p.x * 11, 2.2, p.z * 11))),
  };
  scalp(s, g, cut);
  // The floor of the mouth: blood lying inside the wall of skin. At the back the head's underside curves in under the
  // skull, so there the floor reaches out over the top of the neck instead, and a wall of meat goes down from its edge.
  const q = new THREE.Vector3();
  const floorY = 0.0075;
  const rim = disc(s, 4, 26, (t, a, out) => {
    // `disc` wants its points anticlockwise seen from above: x by cos, z by minus sin.
    headRing(floorY, Math.PI / 2 + a, SCALP - 0.001, q);
    let dx = q.x, dz = q.z - NECK_AXIS_Z;
    const r = Math.hypot(dx, dz), least = NECK_R + 0.003;
    if (r < least) { dx = Math.cos(a) * least; dz = -Math.sin(a) * least; }
    out.set(dx * t, floorY + 0.0035 * t ** 3 + fbm(dx * t * 50, 1, dz * t * 50, 2) * 0.0012, NECK_AXIS_Z + dz * t);
  }, (p, out) => tissue.pool(out, 0.7 + 0.3 * noise(p.x * 70, 3, p.z * 70)));
  const wall = rim.map(id => { s.point(id, q); return s.add(q, tissue.muscle(_pt, 0.3).blood(0.5, 0.5)); });
  const foot = rim.map(id => { s.point(id, q); q.y -= 0.022; return s.add(q, tissue.muscle(_pt, 0.25).blood(0.4, 0.5)); });
  foot.forEach((id, j) => { const k = (j + 1) % foot.length; s.quad(id, foot[k]!, wall[k]!, wall[j]!); });
  const toothY = 0.0215;
  gum(s, toothY - 0.0035);
  toothRow(s, 1, toothY, 1, { skip: [4], stubs: [1] });
  toothRow(s, -1, toothY, 1, { skip: [0], stubs: [5] });
  // The tongue: flat and broad, grooved down the middle, its tip lolled over the left teeth, its root going down the throat.
  blob(s, 16, 12, (d, out) => {
    const tip = sstep(0.2, 1, d.z), root = sstep(-0.3, -1, d.z);
    out.set(d.x * 0.0225 * (1 - 0.35 * tip), 0.0235 + d.y * 0.0105 * (1 - 0.4 * tip), 0.036 + d.z * 0.042);
    if (d.y > 0) out.y -= 0.003 * Math.exp(-((out.x / 0.0045) ** 2)) * (1 - tip);
    out.x += 0.012 * tip ** 1.5 + 0.003;
    out.y += 0.0055 * tip ** 2 - 0.022 * root ** 1.5;
    out.z += 0.004 * tip;
  }, (p, out) => tissue.tongue(out, 0.45 + 0.4 * noise(p.x * 160, p.y * 160, p.z * 160)).blood(0.18 + 0.4 * Math.max(0, noise(p.x * 45, p.y * 45, p.z * 45)) + 0.5 * sstep(0.004, -0.02, p.z)));
  // The throat, open behind the tongue.
  pipe(s, v3(0, -0.02, -0.012), v3(0, 0.013, -0.009), 0.0135, 0.0098,
    (p, out) => tissue.tongue(out, 0.35 + 0.3 * noise(p.x * 200, p.y * 60, p.z * 200)).blood(0.35),
    (_p, out, t) => tissue.gum(out, 0.6 - 0.3 * t).blood(0.2 + t * 0.5), { sides: 12, squash: 0.72, depth: 0.02, lean: 0.25 });
  // The spine behind it, and the muscles of the nape round the spine.
  vertebra(s, v3(0, 0.014, -0.034), { tilt: new THREE.Euler(-0.12, 0.04, 0.08), cord: 0.009, scale: 0.86 });
  const nape: NeckCut = { cz: NECK_AXIS_Z, bottom: -0.05, seed: 9.1, plane: (x, z) => 0.021 - 0.12 * (z + 0.03) + 0.05 * x };
  neckMuscles(s, nape, { k: 1.08, skip: [0, 1, 6, 7], floor: 0.012 });
  // The uprights of the jawbone, broken off: his left one longer.
  for (const [side, h] of [[1, 0.05], [-1, 0.032]] as const) {
    const path = curve([v3(side * 0.05, -0.006, 0.014), v3(side * 0.054, 0.016, 0.004), v3(side * 0.056, h, -0.004 - side * 0.003)], 5);
    const ids = tube(s, path, (i) => 0.0108 - i * 0.0006, (p, out, i) => tissue.bone(out, 0.75 + 0.25 * noise(p.x * 120, p.y * 120, p.z * 120)).stain(0.2 + 0.35 * noise(p.x * 50, p.y * 50, p.z * 50) + (i < 2 ? 0.5 : 0)),
      { sides: 7, squash: 0.42, side: v3(0, 0, 1), start: 'open', end: 'open' });
    // The break: a jagged end, spongy inside.
    const top = path[path.length - 1]!;
    const jag = ids[ids.length - 1]!.map((id, j) => {
      s.point(id, q);
      q.y += 0.003 + 0.005 * Math.abs(noise(j * 2.3, side, 1.1));
      return s.add(q, tissue.bone(_pt, 0.9).stain(0.3));
    });
    ids[ids.length - 1]!.forEach((id, j) => { const k = (j + 1) % jag.length; s.quad(id, ids[ids.length - 1]![k]!, jag[k]!, jag[j]!); });
    fan(s, jag, v3(top.x, top.y - 0.001, top.z), tissue.sponge(_pt, 0.5).blood(0.35, 0.3));
    // The chewing muscle torn off it, hanging down the outside.
    scrap(s, v3(side * 0.06, h * 0.75, 0.008), v3(side * 0.073, 0.012, 0.022), 0.009, (p, out) => tissue.muscle(out, 0.5 + 0.3 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.2), 0.05);
  }
  for (const [turn, len, w] of [[0.1, 0.03, 0.006], [0.9, 0.04, 0.006], [-0.6, 0.022, 0.005], [-1.9, 0.03, 0.006], [2.5, 0.025, 0.005], [-2.9, 0.035, 0.006]] as const) {
    const d0 = edgeDown(cut, turn);
    headDrip(s, turn, d0 - 0.015, d0 + len / 0.1, w);
  }
  neckColumn(s, neckRun(0.4, 0.8), { top: 0.0 });
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Shear
// ---------------------------------------------------------------------------------------------------------------------

/**
 * His left side sheared off on one diagonal, from the right of the crown down through the left of the mouth, stopping at
 * the jawline. The cut is one flat ragged face across everything: scalp, skull, the brain in section (grey rim, white
 * inside), the hollows of the nose and mouth with teeth in them, meat and the pale bone of the palate and jaw.
 * Mirror it (`scale.x = -1`) for a blow from the other side.
 */
export function shear(): Soup {
  const s = new Soup();
  const g = headGrid();
  const n = v3(1, 0.3, 0.05).normalize();
  const at = v3(0.002, 0.1, 0);
  const ledge = 0.006;
  const rag = (p: THREE.Vector3) => fbm(p.x * 20, p.y * 20, p.z * 20, 2) * 0.006 + noise(p.x * 70, p.y * 70, p.z * 70) * 0.002;
  const cut: HeadCut = {
    keep: p => Math.max(-over(p, at, n) + rag(p), ledge - p.y + noise(p.x * 30, 2, p.z * 30) * 0.005),
    retract: p => 0.004 + 0.004 * noise(p.x * 40, p.y * 40, p.z * 40),
    stain: (p, k) => Math.max(sstep(0.03, 0.004, k), 0.9 * sstep(0.12, 0.02, k) * sstep(0.2, 0.0, p.y - 0.02) * (0.55 + 0.45 * noise(p.x * 9, 2.2, p.z * 9))),
  };
  scalp(s, g, cut);
  skull(s, g, cut, { jag: 0.0012 });
  // Everything soft is pressed flat onto the cut, a few millimetres under the bone's edge.
  const flat = (p: THREE.Vector3, under: number) => {
    const d = over(p, at, n) + under - fbm(p.x * 50, p.y * 50, p.z * 50, 2) * 0.0022;
    if (d <= 0 || p.y < ledge) return 0;
    p.addScaledVector(n, -d);
    return 1;
  };
  headFill(s, p => flat(p, 0.0065));
  brain(s, p => flat(p, 0.003));
  hindbrain(s, p => flat(p, 0.003));
  // The face in section. Hollows are pushed back from the cut: the nose's two chambers, and the mouth.
  const hollow = (p: THREE.Vector3) => Math.max(
    sstep(1, 0.55, Math.hypot((p.y - 0.07) / 0.016, (p.z - 0.058) / 0.02)),
    sstep(1, 0.6, Math.hypot((p.y - 0.0305) / 0.0085, (p.z - 0.05) / 0.034)),
  );
  blob(s, 22, 14, (d, out) => {
    out.set(d.x * 0.064, 0.036 + d.y * 0.052, 0.026 + d.z * 0.072);
    out.y = Math.min(out.y, 0.082);
  }, (p, out) => {
    const cutFace = flat(p, 0.0045);
    if (!cutFace) return tissue.muscle(out, 0.3).blood(0.5, 0.5);
    const h = hollow(p);
    p.addScaledVector(n, -0.016 * h);
    if (h > 0.5) return tissue.lumen(out).tint(new THREE.Color(0x7a1216), 0.55 * (1 - h) + 0.2);
    // Pale bone where the cut crosses the palate, the cheekbone and the jaw; red meat between.
    const palate = sstep(0.0042, 0.002, Math.abs(p.y - 0.0455)) * sstep(0.0, 0.02, p.z) * sstep(0.1, 0.085, p.z);
    if (palate > 0.5) return tissue.bone(out, 0.85).stain(0.3 + 0.35 * noise(p.x * 90, p.y * 90, p.z * 90));
    return tissue.muscle(out, 0.45 + 0.4 * noise(p.x * 70, p.y * 70, p.z * 70)).blood(0.2 + 0.25 * Math.max(0, noise(p.x * 35, p.y * 35, p.z * 35)), 0.3);
  });
  // Teeth where the cut crosses the mouth: the upper row hanging, the lower standing, in the hollow.
  const back = v3(0, 0, 0).copy(n).multiplyScalar(-0.011);
  toothRow(s, 1, 0.0235, 1, { from: 1, to: 6, shift: back.clone().add(v3(-0.006, 0, 0)), stubs: [3] });
  toothRow(s, 1, 0.0385, -1, { from: 1, to: 6, shift: back.clone().add(v3(-0.004, 0, 0)), skip: [2] });
  // The tongue, cut through, lying in the mouth.
  blob(s, 12, 8, (d, out) => { out.set(-0.004 + d.x * 0.02, 0.0285 + d.y * 0.0062, 0.04 + d.z * 0.032); }, (p, out) => {
    const c = flat(p, 0.012);
    return tissue.tongue(out, c ? 0.75 : 0.45).blood(c ? 0.15 : 0.3);
  });
  // Blood down the cut and off its lower edge, and down the neck under it.
  for (const [turn, len, w] of [[1.15, 0.05, 0.007], [1.75, 0.035, 0.006], [0.55, 0.06, 0.007], [2.3, 0.03, 0.005], [-0.9, 0.03, 0.005]] as const) {
    const d0 = edgeDown(cut, turn);
    headDrip(s, turn, d0 - 0.02, d0 + len / 0.1, w);
  }
  neckColumn(s, neckRun(1.3, 1), { top: 0.0 });
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// 4. Shell
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The face blown out from behind. The back of the skull is left as a shell open to the front, its edge burst outward in
 * petals; inside it the dark wet wall of the skull and what is left of the brain against the back; under it the head in
 * section down to the throat, which is torn open with the windpipe standing in it.
 */
export function shell(): Soup {
  const s = new Soup();
  const g = headGrid();
  const n = v3(0, 0.22, 1).normalize();
  const at = v3(0, 0.1, -0.012);
  const low = -0.014;
  const cut: HeadCut = {
    keep: p => Math.max(
      -over(p, at, n) + fbm(p.x * 11, p.y * 11, p.z * 11, 2) * 0.026 + noise(p.x * 48, p.y * 48, p.z * 48) * 0.005,
      low - p.y + noise(p.x * 30, 2, p.z * 30) * 0.004,
    ),
    retract: p => 0.006 + 0.006 * noise(p.x * 30, p.y * 30, p.z * 30),
    // The edge is burst outward, the more the nearer the break.
    move: (p, k, d) => { if (p.y > 0.0) p.addScaledVector(d, 0.015 * sstep(0.045, 0, k) ** 1.6 * sstep(0.0, 0.03, p.y)); },
    stain: (p, k) => Math.max(sstep(0.035, 0.004, k), 0.6 * sstep(0.09, 0.03, k) * (0.5 + 0.5 * noise(p.x * 12, p.y * 12, p.z * 12))),
  };
  scalp(s, g, cut);
  skull(s, g, cut, { floor: 0.062, jag: 0.003 });
  // What is left of the brain, torn off 3 cm inside the opening: ragged, bloody, some folds still whole.
  const torn = (p: THREE.Vector3, back: number, rough: number) => {
    const d = over(p, at, n) + back - fbm(p.x * 26, p.y * 26, p.z * 26, 2) * rough;
    if (d <= 0) return 0;
    p.addScaledVector(n, -d);
    return 1;
  };
  brain(s, p => torn(p, 0.034, 0.02), { nu: 22, nv: 14, blood: () => 0.12 });
  hindbrain(s, p => torn(p, 0.022, 0.008));
  // The head in section under the skull: meat, the pale bone of the skull's base and the jaw's hinges, the throat.
  blob(s, 18, 12, (d, out) => { out.set(d.x * 0.066, 0.024 + d.y * 0.039, -0.006 + d.z * 0.06); }, (p, out) => {
    const c = torn(p, 0.004, 0.006);
    if (!c) return tissue.muscle(out, 0.3).blood(0.5, 0.5);
    const throat = sstep(1, 0.6, Math.hypot(p.x / 0.015, (p.y - 0.012) / 0.013));
    p.addScaledVector(n, -0.02 * throat);
    if (throat > 0.5) return tissue.lumen(out).tint(new THREE.Color(0x7a1216), 0.5 * (1 - throat) + 0.15);
    const base = sstep(1, 0.75, Math.hypot(p.x / 0.03, (p.y - 0.05) / 0.0085));
    const hinge = sstep(1, 0.7, Math.hypot((Math.abs(p.x) - 0.052) / 0.0085, (p.y - 0.04) / 0.0105));
    if (Math.max(base, hinge) > 0.5) return tissue.bone(out, 0.85).stain(0.35 + 0.35 * noise(p.x * 90, p.y * 90, p.z * 90));
    return tissue.muscle(out, 0.45 + 0.4 * noise(p.x * 70, p.y * 70, p.z * 70)).blood(0.22 + 0.25 * Math.max(0, noise(p.x * 35, p.y * 35, p.z * 35)), 0.3);
  });
  // Shards of bone and scraps hanging off the petals.
  const hang = (turn: number, len: number, w: number) => {
    const d0 = edgeDown(cut, turn);
    const a = headAt(v3(Math.sin(d0) * Math.sin(turn), Math.cos(d0), Math.sin(d0) * Math.cos(turn)), -0.012, v3(0, 0, 0));
    scrap(s, a, v3(a.x * 1.05, a.y - len, a.z + 0.012), w, (p, out) => tissue.muscle(out, 0.4 + 0.3 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.35, 0.3), 0.05);
  };
  hang(1.5, 0.04, 0.006);
  hang(-1.35, 0.05, 0.007);
  hang(0.8, 0.03, 0.005);
  // The throat under it: the neck torn open at the front, the windpipe standing in it.
  const throat: NeckCut = { cz: NECK_AXIS_Z, bottom: -0.115, seed: 2.7, plane: (x, z) => -0.014 - 0.2 * (z - NECK_AXIS_Z) + 0.06 * x };
  const flaps: Flap[] = [{ a: 0.5, w: 0.4, h: -0.009 }, { a: -0.8, w: 0.3, h: 0.009, curl: 0.8 }, { a: 1.5, w: 0.3, h: 0.006 }];
  neckSkin(s, throat, flaps, { nu: 26 });
  bloodFloor(s, throat);
  neckMuscles(s, throat, { skip: [2, 3, 4, 5, 7] });
  windpipe(s, throat, 0.006);
  neckDrips(s, throat, flaps, [[0.2, 0.06, 0.12], [-0.5, 0.04, 0.1], [0.9, 0.05, 0.11], [-1.3, 0.03, 0.09]]);
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// 5. Spike
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Almost nothing left: the neck torn off low and ragged, four bare vertebrae standing out of it with the spinal cord
 * hanging from the top one, and behind them one long shard of the back of the skull, still in its scalp, pointing up.
 */
export function spike(): Soup {
  const s = new Soup();
  const cut: NeckCut = { cz: NECK_AXIS_Z, bottom: -0.115, seed: 6.4, plane: (x, z) => -0.034 - 0.2 * (z - NECK_AXIS_Z) - 0.08 * x };
  const flaps: Flap[] = [
    { a: 2.6, w: 0.42, h: 0.03, curl: 1.2 }, { a: -2.2, w: 0.3, h: 0.018, curl: 0.5 }, { a: 0.3, w: 0.45, h: -0.012 },
    { a: -0.9, w: 0.25, h: 0.012, curl: 1 }, { a: 1.4, w: 0.3, h: -0.008 }, { a: 1.0, w: 0.14, h: 0.014 },
  ];
  neckSkin(s, cut, flaps, { nu: 30 });
  bloodFloor(s, cut);
  neckMuscles(s, cut, { skip: [5, 6, 7] });
  windpipe(s, cut, 0.011, { lean: 0.004 });
  vessels(s, cut, 0.006);
  // The spine: four vertebrae standing bare, leaning a little, the cord out of the top.
  const sz = cut.cz + SPINE_Z - 0.004;
  const y0 = cut.plane(0, sz) - 0.012;
  const lean = new THREE.Euler(-0.1, 0.06, 0.07);
  const step = v3(0.0014, 0.0182, -0.0018);
  for (let i = 0; i < 5; i++) {
    const p = v3(0, y0, sz).addScaledVector(step, i);
    if (i > 0) vertebra(s, p, { tilt: new THREE.Euler(lean.x * (1 + i * 0.3), lean.y, lean.z * (1 + i * 0.4)), scale: 1.0 - i * 0.02, broken: i === 4, blood: 0.35 - i * 0.05 });
    // The disc between two vertebrae: a pad of cartilage.
    if (i > 0 && i < 4) {
      const c = p.clone().add(v3(0.0008, 0.0146, 0.0008));
      loft(s, [0, 0.0034].map(dy => Array.from({ length: 10 }, (_, j) => v3(c.x + Math.cos(j * Math.PI / 5) * 0.014, c.y + dy, c.z - Math.sin(j * Math.PI / 5) * 0.0098))),
        (q, out) => tissue.cartilage(out, 0.7).stain(0.45 + 0.4 * noise(q.x * 200, q.y * 200, q.z * 200)));
    }
  }
  // The cord, out of the top and fallen forward over the bone.
  const top = v3(0, y0, sz).addScaledVector(step, 4).add(v3(0, 0.013, -0.019));
  tube(s, curve([top.clone().add(v3(0, -0.02, 0)), top, top.clone().add(v3(0.004, 0.015, 0.004)), top.clone().add(v3(0.012, 0.016, 0.02)), top.clone().add(v3(0.016, 0.0, 0.033))], 10),
    (_i, t) => 0.0044 - 0.0016 * t, (p, out, i) => tissue.cord(out, 0.8 + 0.2 * noise(p.x * 200, p.y * 200, p.z * 200)).stain(0.25 + 0.3 * noise(p.x * 80, p.y * 80, p.z * 80) + (i > 8 ? 0.5 : 0)), { sides: 6, start: 'open' });
  // The shard: a long splinter of the back of the skull, in its scalp, with the muscles of the nape holding it.
  const g = headGrid(36, 22);
  const shard: HeadCut = {
    keep: p => Math.min(
      0.142 - p.y - 3.1 * Math.abs(p.x + 0.012 + 0.01 * Math.sin(p.y * 60)) + noise(p.x * 40, p.y * 40, p.z * 40) * 0.008,
      -0.04 - p.z,
    ),
    retract: p => 0.008 + 0.016 * sstep(0.03, 0.11, p.y) + 0.004 * noise(p.x * 50, p.y * 50, p.z * 50),
    stain: (_p, k) => sstep(0.05, 0.004, k),
    // The head's back is 6 cm behind the spine; the shard has dropped forward against it and leans back.
    move: p => { p.z += 0.022 - 0.1 * Math.max(0, p.y - 0.02); p.y += 0.012; },
  };
  scalp(s, g, shard);
  skull(s, g, shard, { floor: -1, jag: 0.0026, pale: true });
  scrap(s, v3(-0.03, 0.07, -0.068), v3(-0.045, 0.02, -0.06), 0.006, (p, out) => tissue.muscle(out, 0.4 + 0.3 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.35, 0.3), 0.1);
  scrap(s, v3(0.012, 0.05, -0.07), v3(0.03, 0.005, -0.066), 0.005, (p, out) => tissue.muscle(out, 0.4 + 0.3 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.35, 0.3), 0.1);
  neckDrips(s, cut, flaps, [[0.3, 0.05, 0.12], [1.25, 0.035, 0.1], [-1.4, 0.06, 0.12], [-0.4, 0.03, 0.09], [-2.7, 0.04, 0.1]]);
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// 6. Neck hole
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The neck hole: a whole decapitation, seen from above. Seated on the neck joint. The cut leans, lower at his front left;
 * the skin is a torn collar with one tongue left standing at the back and a bite out of the front.
 */
export function neckhole(): Soup {
  const s = new Soup();
  const cut: NeckCut = { cz: 0.004, bottom: -0.05, seed: 4.2, plane: (x, z) => 0.042 - 0.1 * x - 0.07 * z };
  const flaps: Flap[] = [
    { a: 2.75, w: 0.5, h: 0.017, curl: 1 }, { a: -1.9, w: 0.32, h: 0.011, curl: 0.6 }, { a: 0.5, w: 0.4, h: -0.009 },
    { a: -0.7, w: 0.22, h: 0.007 }, { a: 1.55, w: 0.28, h: -0.006 },
  ];
  neckSkin(s, cut, flaps);
  bloodFloor(s, cut);
  neckMuscles(s, cut);
  const sz = cut.cz + SPINE_Z;
  vertebra(s, v3(0, cut.plane(0, sz) - 0.008, sz), { tilt: new THREE.Euler(0.16, 0.05, -0.12), cord: 0.006, scale: 0.84 });
  windpipe(s, cut);
  vessels(s, cut);
  neckDrips(s, cut, flaps, [[0.35, 0.05, 0.12], [1.3, 0.03, 0.1], [-1.2, 0.062, 0.13], [2.2, 0.024, 0.09], [-2.6, 0.04, 0.11], [-0.3, 0.02, 0.08], [0.62, 0.018, 0.07]]);
  return s;
}

