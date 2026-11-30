/**
 * The neck in cross-section, in pieces every stump can use: the skin as a torn collar with its layer of fat, the muscles as
 * separate bundles standing in pooled blood, a neck vertebra with the spinal cord in its canal, the windpipe and the gullet
 * behind it, the carotid arteries and jugular veins, and blood run over the edge and down the outside.
 *
 * All of it is built round a `NeckCut`: where the neck's axis is, how wide it is, and the height of the cut at any point.
 * Units are metres on a body of scale 1; +Y is up the neck, +Z the front, +X his left.
 */
import * as THREE from 'three';
import {
  clamp01, crease, curve, disc, fan, fbm, gridTris, join, loft, mix, noise, Paint, ring, Soup, sstep, thickShell, tissue, tube,
  bring, type Painter,
} from './kit';

/** The neck every stump is modelled on: `fit.neck` scales it to a body's. */
export const NECK_R = 0.07;

export interface NeckCut {
  /** The neck's axis is the line x = 0, z = `cz`. */
  cz: number;
  /** Height of the cut over (x, z), before the edge's raggedness. */
  plane: (x: number, z: number) => number;
  /** Where the column ends below, hidden inside the body. */
  bottom: number;
  seed: number;
}

const X = new THREE.Vector3(1, 0, 0);
const _pt = new Paint();
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A tongue of skin left standing above the cut (`h` > 0) or a bite out of it (`h` < 0), `w` radians wide at angle `a`. */
export interface Flap { a: number; w: number; h: number; curl?: number }

const NO_FLAPS: readonly Flap[] = [];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Height of the torn skin edge at angle `a` (0 the front, toward +X). */
export function skinEdge(cut: NeckCut, flaps: readonly Flap[], a: number, r = NECK_R): number {
  const x = Math.sin(a) * r, z = cut.cz + Math.cos(a) * r;
  let y = cut.plane(x, z) + noise(a * 2.6 + cut.seed, 1.7, 0.3) * 0.004 + noise(a * 7.3 + cut.seed, 4.1, 0.9) * 0.0025;
  for (const f of flaps) {
    const d = Math.abs(wrap(a - f.a)) / f.w;
    if (d < 1) y += f.h * (1 - d * d) ** 1.5;
  }
  return y;
}

/** How thick the skin and the fat under it are together. */
export const SKIN = 0.0062;

/**
 * The neck's skin from `cut.bottom` up to a torn edge, with thickness: the edge shows the covering, a line of yellow fat,
 * then red. Blood has soaked down from the edge. `r` is the radius over (angle, height) if the neck is not a plain column.
 */
export function neckSkin(
  s: Soup, cut: NeckCut, flaps: readonly Flap[],
  o: { nu?: number; paint?: (out: Paint, k: number) => Paint; r?: (a: number, y: number) => number } = {},
): void {
  const nu = o.nu ?? 36;
  const base = o.paint ?? tissue.neck;
  const radius = o.r ?? (() => NECK_R);
  // Rows follow the plain cut, so only the edge's own raggedness needs rows: `lo` and `hi` are measured from it.
  let lo = 0, hi = 0;
  for (let j = 0; j < nu * 2; j++) {
    const a = (j / (nu * 2)) * Math.PI * 2;
    const d = skinEdge(cut, flaps, a) - skinEdge(cut, NO_FLAPS, a);
    lo = Math.min(lo, d); hi = Math.max(hi, d);
  }
  lo -= 0.014;
  /** How bloody the skin is `d` below the edge: soaked near it, and run down in streaks. */
  const bloody = (a: number, d: number) => {
    const run = 0.022 + 0.075 * Math.max(0, noise(a * 3.1 + cut.seed, 8.3, 2.2)) + 0.03 * Math.max(0, noise(a * 9.7, cut.seed, 5.1));
    return clamp01(Math.max(sstep(0.022, 0.003, d), 0.8 * sstep(run, run * 0.2, d)));
  };
  const skin: Painter = (p, out) => {
    const a = Math.atan2(p.x, p.z - cut.cz);
    const e = skinEdge(cut, flaps, a);
    return base(out, 0.75 + 0.25 * noise(p.x * 40, p.y * 40, p.z * 40)).stain(bloody(a, e - p.y));
  };
  const point = (ang: number, y: number, inset: number) => {
    const r = radius(ang, y) - inset;
    return v3(Math.sin(ang) * r, y, cut.cz + Math.cos(ang) * r);
  };
  const plain = (ang: number) => skinEdge(cut, NO_FLAPS, ang);
  // The plain column below, where nothing is torn.
  const angles = Array.from({ length: nu }, (_, j) => (j / nu) * Math.PI * 2);
  loft(s, [0, 0.34, 0.67, 1].map(t => angles.map(a => point(a, mix(cut.bottom, plain(a) + lo, t), 0))), skin);
  // The torn band: a shell with both faces, cut along the edge.
  const step = 0.0058;
  const n = Math.max(3, Math.ceil((hi + 0.003 - lo) / step) + 1);
  const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = [], keep: number[] = [];
  for (let i = 0; i < n; i++) {
    for (const ang of angles) {
      const y = plain(ang) + lo + i * step;
      const e = skinEdge(cut, flaps, ang);
      let curl = 0;
      for (const f of flaps) {
        const d = Math.abs(wrap(ang - f.a)) / f.w;
        if (d < 1 && f.curl) curl += f.curl * (1 - d * d) * clamp01((y - plain(ang)) / 0.015) ** 1.5 * 0.006;
      }
      const lip = curl + Math.max(0, y - (e - 0.006)) * 0.12;
      outer.push(point(ang, y, -lip));
      inner.push(point(ang, y, SKIN - lip));
      keep.push(e - y);
    }
  }
  thickShell(s, {
    tris: gridTris(n, nu, true), outer, inner, keep,
    paintOuter: skin,
    paintInner: (p, out) => tissue.muscle(out, 0.2 + 0.2 * noise(p.x * 60, p.y * 60, p.z * 60)).blood(0.5, 0.5),
    bands: 3,
    paintRim: (p, out, _t, band) => {
      const k = noise(p.x * 90, p.y * 90, p.z * 90);
      if (band === 0) return base(out, 0.85).stain(0.6 + 0.3 * k);
      if (band === 1) return tissue.fat(out, 0.6 + 0.4 * k).blood(0.2 + 0.25 * Math.max(0, -k));
      return tissue.muscle(out, 0.5 + 0.3 * k).blood(0.3, 0.4);
    },
    rimAt: (p, t) => { p.y += (t > 0.2 && t < 0.8 ? 0.0009 : t >= 0.8 ? -0.0016 : 0) + noise(p.x * 180, p.z * 180, t * 3) * 0.0007; },
  });
}

/**
 * Blood lying in the cut: a dark wet floor inside the skin, which the muscles stand up out of, and the wall of meat under
 * its edge, so a bite out of the skin shows flesh.
 */
export function bloodFloor(s: Soup, cut: NeckCut, sink = 0.006, r = NECK_R - SKIN + 0.0012): void {
  const edge = disc(s, 4, 28, (t, a, out) => {
    const x = Math.cos(a) * r * t, z = cut.cz - Math.sin(a) * r * t;
    out.set(x, cut.plane(x, z) - sink + 0.003 * t ** 3 + fbm(x * 55, 0.5, z * 55, 2) * 0.0012, z);
  }, (p, out) => tissue.pool(out, 0.72 + 0.28 * noise(p.x * 70, 3, p.z * 70)));
  const p = new THREE.Vector3();
  const wall = crease(s, edge, (q, out) => tissue.muscle(out, 0.3 + 0.2 * noise(q.x * 80, q.y * 80, q.z * 80)).blood(0.5, 0.5));
  const low = edge.map(id => {
    s.point(id, p);
    p.y -= 0.03;
    return s.add(p, tissue.muscle(_pt, 0.25).blood(0.3, 0.5));
  });
  join(s, [low, wall]);
}

/** A muscle in the cut: a wedge between two angles (degrees from the front) and two radii, or an oval if `oval`. */
interface Bundle { a0: number; a1: number; r0: number; r1: number; lift: number; tone: number; gland?: boolean }

/**
 * The neck's muscles on one side (+X) as an anatomy plate shows them at the fourth vertebra, packed so that only thin dark
 * lines of blood show between them: the strap muscles in front of the windpipe, the sternomastoid at the front corner, the
 * scalenes and the levator at the side, the trapezius under the skin of the back, the deep muscles each side of the
 * spine, and a lobe of the thyroid against the windpipe.
 */
const BUNDLES: readonly Bundle[] = [
  { a0: 2, a1: 32, r0: 0.047, r1: 0.0634, lift: -0.0012, tone: 0.55 },
  { a0: 34.5, a1: 81, r0: 0.0395, r1: 0.0636, lift: 0.0022, tone: 0.85 },
  { a0: 83.5, a1: 122, r0: 0.043, r1: 0.0634, lift: 0.0002, tone: 0.5 },
  { a0: 124.5, a1: 178.5, r0: 0.0515, r1: 0.0636, lift: -0.0008, tone: 0.9 },
  { a0: 129, a1: 174, r0: 0.0265, r1: 0.0498, lift: 0.0018, tone: 0.65 },
  { a0: 72, a1: 126.5, r0: 0.03, r1: 0.0412, lift: -0.0016, tone: 0.4 },
  { a0: 20, a1: 46, r0: 0.0125, r1: 0.021, lift: -0.002, tone: 0.3 },
  { a0: 21, a1: 41, r0: 0.0365, r1: 0.0455, lift: -0.0005, tone: 0.2, gland: true },
];

const GLAND = new THREE.Color(0x6a1a22);

/** One bundle: its cut end flat with a bevelled shoulder, its sides going down into the blood. */
function bundle(s: Soup, cut: NeckCut, m: Bundle, side: number, floor: number, seed: number, k: number): void {
  const span = ((m.a1 - m.a0) * Math.PI) / 180;
  const mid = (((m.a0 + m.a1) / 2) * Math.PI) / 180;
  const n = Math.max(10, Math.min(18, Math.round((span * (m.r0 + m.r1) / 2 + (m.r1 - m.r0)) / 0.0068)));
  const loop = (scale: number, y: (x: number, z: number) => number) => {
    const out: THREE.Vector3[] = [];
    for (let j = 0; j < n; j++) {
      const t = (j / n) * Math.PI * 2;
      // A squared-off outline in (angle, radius), uneven round its edge.
      const c = Math.cos(t), sn = Math.sin(t);
      const wob = 1 + 0.05 * noise(c * 1.7 + seed, sn * 1.7, seed * 0.37);
      const u = Math.sign(c) * Math.abs(c) ** 0.42 * scale * wob, w = Math.sign(sn) * Math.abs(sn) ** 0.42 * scale * wob;
      const ang = side * (mid + u * span * 0.5), r = ((m.r0 + m.r1) / 2 + w * (m.r1 - m.r0) / 2) * k;
      const x = Math.sin(ang) * r, z = cut.cz + Math.cos(ang) * r;
      out.push(v3(x, y(x, z), z));
    }
    // Anticlockwise seen from above.
    return side > 0 ? out.reverse() : out;
  };
  const top = (x: number, z: number) => cut.plane(x, z) + m.lift + noise(x * 150 + seed, 1.3, z * 150) * 0.0004;
  const bevel = 0.0022;
  const rings = [
    loop(1.02, (x, z) => cut.plane(x, z) - floor - 0.004),
    loop(1.0, (x, z) => top(x, z) - bevel),
    loop(0.9, (x, z) => top(x, z)),
  ];
  const tone = (out: Paint, t: number) => (m.gland ? tissue.gum(out, t).tint(GLAND, 0.7) : tissue.muscle(out, t));
  const ids = loft(s, rings, (p, out, i) => {
    const g = 0.5 + 0.5 * noise(p.x * 110 + seed, p.y * 30, p.z * 110);
    if (i === 0) return tone(out, 0.1).blood(0.8, 0.7);
    if (i === 1) return tone(out, m.tone * 0.4 + 0.1 * g).blood(0.35, 0.5);
    return tone(out, m.tone * (0.7 + 0.3 * g));
  });
  let cx = 0, cy = 0, cz = 0;
  for (const p of rings[2]!) { cx += p.x; cy += p.y; cz += p.z; }
  fan(s, ids[2]!, v3(cx / n, cy / n + 0.0007, cz / n), tone(_pt, Math.min(1, m.tone + 0.12)));
}

/** Every muscle of the neck, both sides. `k` shrinks the layout for a thinner stub; `skip` leaves bundles out. */
export function neckMuscles(s: Soup, cut: NeckCut, o: { k?: number; floor?: number; skip?: readonly number[] } = {}): void {
  BUNDLES.forEach((m, i) => {
    if (o.skip?.includes(i)) return;
    for (const side of [1, -1]) bundle(s, cut, m, side, o.floor ?? 0.006, cut.seed + i * 3.7 + side, o.k ?? 1);
  });
}

/** Where the spine runs in the neck, off the neck's axis: the vertebra's body is behind the middle. */
export const SPINE_Z = -0.003;
/** The windpipe is at the front. */
export const WINDPIPE_Z = 0.0335;

let vertebraShape: THREE.BufferGeometry | null = null;
/** A neck vertebra seen from above, 1 unit = 1 m, lying in XZ with its body's middle at the origin and 14 mm thick (y 0..0.014). */
function vertebraGeometry(): THREE.BufferGeometry {
  if (vertebraShape) return vertebraShape;
  // The right half of the outline, front to back: body, the side process with its two bumps, the arch, the forked spine.
  const half: [number, number][] = [
    [0.0102, 0.0115], [0.0168, 0.0045], [0.0172, -0.004], [0.0245, -0.0052], [0.0278, -0.0112], [0.0222, -0.0165],
    [0.0155, -0.019], [0.0138, -0.0268], [0.0068, -0.0338], [0.0052, -0.0432], [0.0018, -0.0402],
  ];
  // Shape space is (x, -z): extruded along its own z, then laid flat.
  const pts: THREE.Vector3[] = [v3(0, -0.013, 0)];
  for (const [x, z] of half) pts.push(v3(x, -z, 0));
  pts.push(v3(0, 0.0392, 0));
  for (const [x, z] of [...half].reverse()) pts.push(v3(-x, -z, 0));
  const outline = new THREE.CatmullRomCurve3(pts, true, 'centripetal').getPoints(32).slice(0, 32).map(p => new THREE.Vector2(p.x, p.y));
  const shape = new THREE.Shape(outline);
  const canal: THREE.Vector2[] = [];
  for (let j = 0; j < 8; j++) canal.push(new THREE.Vector2(Math.cos(-j * Math.PI / 4) * 0.0076, 0.0198 + Math.sin(-j * Math.PI / 4) * 0.0062));
  shape.holes.push(new THREE.Path(canal));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.011, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0013, bevelSegments: 1, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0.0015, 0);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  vertebraShape = g;
  return g;
}

/**
 * A neck vertebra, its top face the break (red spongy bone inside a hard pale rim), with the spinal cord standing in the
 * canal. `at` is the middle of its body's underside; `tilt` leans it; `cord` is how far the cord stands above the bone
 * (0 for none).
 */
export function vertebra(s: Soup, at: THREE.Vector3, o: { tilt?: THREE.Euler; scale?: number; cord?: number; blood?: number; broken?: boolean } = {}): void {
  const k = o.scale ?? 1;
  const m = new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(o.tilt ?? new THREE.Euler()), v3(k, k, k));
  const inv = new THREE.Matrix4().copy(m).invert();
  const local = new THREE.Vector3();
  const blood = o.blood ?? 0.25;
  bring(s, vertebraGeometry(), m, (p, out) => {
    local.copy(p).applyMatrix4(inv);
    const n = noise(p.x * 130, p.y * 130, p.z * 130);
    return tissue.bone(out, 0.72 + 0.28 * n).stain(blood + 0.2 + 0.4 * noise(p.x * 60 + 4, p.y * 60, p.z * 60) + (local.y > 0.0128 ? 0.12 : 0));
  }, 2e-5);
  if (o.broken !== false) {
    // The break across the body: red spongy bone, rough, inside the hard pale rim.
    disc(s, 3, 14, (t, a, out) => {
      const x = Math.cos(a) * 0.0138 * t, z = 0.0008 - Math.sin(a) * 0.0096 * t;
      out.set(x, 0.0143 - (1 - t * t) * 0.0012 + fbm(x * 420, 2, z * 420, 2) * 0.0013 * (1 - t ** 4), z).applyMatrix4(m);
    }, (p, out, i) => {
      tissue.sponge(out, 0.2 + 0.6 * noise(p.x * 260, p.y * 260, p.z * 260)).blood(i === 3 ? 0.15 : 0.3 + 0.3 * Math.max(0, noise(p.x * 170, 3, p.z * 170)), 0.6);
      out.wet = 0.35;
      return out;
    });
  }
  if (o.cord) {
    const a = v3(0, -0.004, -0.0198).applyMatrix4(m), b = v3(0, 0.014, -0.0198).applyMatrix4(m);
    const c = v3(0.0012, 0.014 + o.cord / k, -0.0185).applyMatrix4(m);
    tube(s, [a, b, c], (i) => (i === 2 ? 0.0036 : 0.0047) * k, (p, out, i, j) => (j < 0
      ? tissue.cord(out, 0.9).tint(new THREE.Color(0xb86a70), 0.55)
      : tissue.cord(out, 0.8 + 0.2 * noise(p.x * 200, p.y * 200, p.z * 200)).stain(i === 0 ? 0.8 : 0.3)), { sides: 7, start: 'open' });
  }
}

/**
 * A thick-walled pipe standing up: its outside, the cut ring of its wall, and the dark inside going down. For the
 * windpipe, the gullet and the vessels.
 */
export function pipe(
  s: Soup, from: THREE.Vector3, to: THREE.Vector3, rOut: number, rIn: number,
  wall: Painter, rimPaint: Painter, o: { sides?: number; squash?: number; ribs?: number; depth?: number; side?: THREE.Vector3; lean?: number } = {},
): void {
  const sides = o.sides ?? 10;
  const axis = new THREE.Vector3().subVectors(to, from);
  const len = axis.length();
  axis.normalize();
  const side = o.side ?? X;
  const steps = o.ribs ? o.ribs * 2 + 1 : 2;
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rib = o.ribs && i % 2 === 1 ? 1.08 : 1;
    rings.push(ring(v3(0, 0, 0).copy(from).addScaledVector(axis, len * t), axis, side, sides, () => rOut * rib, o.squash ?? 1));
  }
  // The cut is not square to the pipe.
  const lean = o.lean ?? 0.25;
  const topOf = (r: number) => ring(to, axis, side, sides, () => r, o.squash ?? 1).map(p => p.addScaledVector(axis, (p.x - to.x) * lean + noise(p.x * 300, p.z * 300, 1) * rOut * 0.12));
  rings[steps] = topOf(rOut);
  const ids = loft(s, rings, wall);
  const outerTop = crease(s, ids[steps]!, (p, out, j) => rimPaint(p, out, 0, j));
  const innerPts = topOf(rIn);
  const innerTop = innerPts.map((p, j) => s.add(p, rimPaint(p, _pt, 1, j)));
  join(s, [innerTop, outerTop], { flip: true });
  const depth = o.depth ?? rOut * 2.2;
  const down = innerPts.map(p => p.clone().addScaledVector(axis, -depth).lerp(v3(0, 0, 0).copy(to).addScaledVector(axis, -depth), 0.25));
  const inside = loft(s, [innerPts, down], (_p, out, i) => tissue.lumen(out).tint(new THREE.Color(0x6a0a0c), i === 0 ? 0.6 : 0));
  fan(s, inside[1]!, v3(0, 0, 0).copy(to).addScaledVector(axis, -depth), tissue.lumen(_pt));
}

/** The windpipe: rings of pale cartilage, open and dark inside, standing `up` above the cut; the gullet flat behind it. */
export function windpipe(s: Soup, cut: NeckCut, up = 0.007, o: { z?: number; lean?: number } = {}): void {
  const z = cut.cz + (o.z ?? WINDPIPE_Z);
  const y = cut.plane(0, z);
  pipe(s, v3(0, y - 0.022, z - 0.001), v3(0, y + up, z + (o.lean ?? 0.001)), 0.0108, 0.0079,
    (p, out, i) => (i % 2 === 1 ? tissue.cartilage(out, 0.85) : tissue.cartilage(out, 0.8).tint(new THREE.Color(0xc79a8c), 0.5)).stain(0.5 + 0.35 * sstep(y + 0.004, y - 0.012, p.y)),
    (p, out, t) => tissue.cartilage(out, 1).stain(0.3 + t * 0.3 + 0.3 * noise(p.x * 300, p.y * 300, p.z * 300)),
    { sides: 10, ribs: 2, lean: 0.2 });
  // The gullet: a flattened muscular tube, collapsed to a slit.
  const gz = z - 0.0158;
  const gy = cut.plane(0, gz);
  pipe(s, v3(0, gy - 0.018, gz), v3(0.0008, gy + up * 0.45, gz + 0.0005), 0.0074, 0.0042,
    (p, out) => tissue.tongue(out, 0.4 + 0.3 * noise(p.x * 200, p.y * 60, p.z * 200)).blood(0.3),
    (_p, out, t) => tissue.gum(out, 0.7 - t * 0.3).blood(t * 0.5),
    { sides: 10, squash: 0.5, depth: 0.012 });
}

/** A carotid artery (pale, thick-walled, open) and a jugular vein (dark, thin, flattened) each side of the windpipe. */
export function vessels(s: Soup, cut: NeckCut, up = 0.004, k = 1): void {
  for (const side of [1, -1]) {
    const ax = side * 0.0195 * k, az = cut.cz + 0.0195 * k;
    const ay = cut.plane(ax, az);
    pipe(s, v3(ax, ay - 0.016, az), v3(ax + side * 0.0012, ay + up, az + 0.001), 0.0046, 0.0027,
      (p, out) => tissue.artery(out, 0.8 + 0.2 * noise(p.x * 200, p.y * 200, p.z * 200)).blood(0.3 * sstep(ay, ay - 0.012, p.y)),
      (_p, out, t) => tissue.artery(out, 1).blood(t * 0.5), { sides: 8, depth: 0.008 });
    const vx = side * 0.0305 * k, vz = cut.cz + 0.0165 * k;
    const vy = cut.plane(vx, vz);
    pipe(s, v3(vx, vy - 0.016, vz), v3(vx + side * 0.002, vy + up * 0.6, vz - 0.001), 0.0058, 0.0044,
      (p, out) => tissue.vein(out, 0.8 + 0.2 * noise(p.x * 200, p.y * 200, p.z * 200)).blood(0.25),
      (_p, out, t) => tissue.vein(out, 0.9).blood(t * 0.6, 0.5), { sides: 8, squash: 0.62, depth: 0.008, side: v3(Math.cos(side * 0.6), 0, Math.sin(side * 0.6)) });
  }
}

/**
 * Blood run over an edge and down a surface: a thin raised tongue that ends in a bead. `at(t, across)` gives the point
 * `t` of the way down it (0..1), `across` -1..1 over its width, lying on the surface.
 */
export function drip(s: Soup, at: (t: number, across: number, lift: number, out: THREE.Vector3) => void, o: { n?: number; thick?: number; dark?: number } = {}): void {
  const n = o.n ?? 8;
  const thick = o.thick ?? 0.0017;
  const cols = [-1, -0.6, 0, 0.6, 1];
  const rows: number[][] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Wide where it leaves the edge, narrow where it runs, swelling to a round bead at the end.
    const run = mix(1, 0.5, sstep(0, 0.3, t));
    const w = t < 0.78 ? run : Math.max(0.03, 0.82 * Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.14) ** 2)));
    const bead = t > 0.7 ? 1 + 1.1 * Math.sin(clamp01((t - 0.7) / 0.3) * Math.PI) ** 0.7 : 1;
    rows.push(cols.map(c => {
      const lift = (1 - c * c) ** 0.7 * thick * bead + 0.0002;
      at(t, c * w, i === n ? 0.0002 : lift, p);
      return s.add(p, tissue.blood(_pt, (o.dark ?? 0.1) + 0.3 * Math.abs(c)));
    }));
  }
  // Rows run down the surface and columns toward growing angle: `flip` turns the faces outward.
  join(s, rows, { open: true, flip: true });
}

/** Drips down the outside of a neck column from its torn edge: `list` is [angle, length, width in radians]. */
export function neckDrips(s: Soup, cut: NeckCut, flaps: readonly Flap[], list: readonly (readonly [number, number, number])[], r: (a: number, y: number) => number = () => NECK_R): void {
  for (const [a0, len, w] of list) {
    drip(s, (t, across, lift, out) => {
      const a = a0 + across * w * 0.5 + Math.sin(t * 5 + a0 * 7) * 0.02 * t;
      const top = skinEdge(cut, flaps, a) + 0.0008;
      // Over the lip first, then down.
      const y = top - len * t ** 1.15;
      const rr = r(a, y) + lift + (t < 0.08 ? -0.002 * (1 - t / 0.08) : 0);
      out.set(Math.sin(a) * rr, y, cut.cz + Math.cos(a) * rr);
    }, { n: Math.max(6, Math.round(len / 0.0075)) });
  }
}

/** A string of torn tissue from `a` hanging to `b`, sagging. */
export function strand(s: Soup, a: THREE.Vector3, b: THREE.Vector3, r: number, paint: Painter, sag = 0.3): void {
  const mid = v3(0, 0, 0).lerpVectors(a, b, 0.5);
  mid.y -= a.distanceTo(b) * sag;
  const path = curve([a, mid, b], 5);
  tube(s, path, (_i, t) => r * (1 - 0.55 * t), paint, { sides: 5, start: 'open' });
}
