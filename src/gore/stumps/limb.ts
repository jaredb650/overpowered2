/**
 * Torn limb stumps (gore overhaul 2, stage 2c; docs/notes/stumps.md, "Limb stumps"): what is left at a shoulder, elbow,
 * wrist, hip, knee or ankle when the limb is shot off, and the matching torn end of the limb that left. A limb does not
 * come off clean: the skin tears in tongues, the muscle is pulled long and stringy, and the bone either comes out of its
 * joint bare or snaps into splinters.
 *
 * One builder makes them all from a `LimbSpec`: a torn collar of skin with its line of fat (the neck's own shell, cut
 * along a far more ragged edge), a dark wet floor, muscle bundles of uneven length that end in strings, thin bones with
 * the end the tear gave them, pale tendons, and strips of skin left hanging. Four tears a joint, each on both sides of
 * the cut: 48 models, built once each on first use.
 *
 * Space: a round limb of radius `LIMB_R`, its axis +Y **out of what is left** (toward the part that has gone), the joint
 * at the origin. On the body that is down the missing limb; on the loose limb it is back toward the body. +Z is the
 * front of the body, +X its left. `limbs.ts` scales a model to a limb's own half width and half depth.
 */
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';
import {
  blob, clamp01, crease, disc, fan, fbm, gridTris, join, loft, mix, noise, Paint, ring, Soup, sstep, thickShell, tissue, tube,
  type Painter,
} from './kit';
import { NECK_R, SKIN } from './neck';

/** The limb every model is built on. */
export const LIMB_R = NECK_R;

export type LimbJoint = 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle';
export const LIMB_JOINTS: readonly LimbJoint[] = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];

/**
 * How it came off. `pull`: out of the joint, the bone end bare and whole, the muscle drawn out long. `snap`: the bone
 * broke, and stands out as a long splinter with its marrow showing. `shred`: a shotgun or a blast, everything chewed short
 * and ragged, the bone shattered. `flap`: torn across on a slant, one side low and the other a long flap of skin, the
 * bone bare a long way with meat still on it.
 */
export type LimbTear = 'pull' | 'snap' | 'shred' | 'flap';
export const LIMB_TEARS: readonly LimbTear[] = ['pull', 'snap', 'shred', 'flap'];

/** Which side of the cut: what is left on the body, or the end of the limb that came off. */
export type LimbSide = 'body' | 'limb';

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const _pt = new Paint();
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** How far the model reaches back into the body, hidden under its skin. */
export const LIMB_FOOT = -0.1;

/**
 * How finely a model is built. 0 is the stump up close; 1 is the same stump for a body a few metres off (a settled corpse
 * from 4 to 7 m, any body from 26 m): the same outline and the same bones in a quarter of the triangles.
 */
export type LimbDetail = 0 | 1;
interface Quality { nu: number; step: number; sides: number; path: number; fray: number; thread: number; bone: number; boneStep: number; ball: readonly [number, number]; floor: readonly [number, number]; strip: number }
const QUALITY: readonly Quality[] = [
  { nu: 30, step: 0.012, sides: 5, path: 4, fray: 1, thread: 3, bone: 9, boneStep: 0.011, ball: [8, 6], floor: [3, 18], strip: 6 },
  { nu: 15, step: 0.022, sides: 4, path: 2, fray: 0.34, thread: 3, bone: 6, boneStep: 0.02, ball: [6, 4], floor: [2, 10], strip: 4 },
];
let q: Quality = QUALITY[0]!;

// ---------------------------------------------------------------------------------------------------------------------
// The spec
// ---------------------------------------------------------------------------------------------------------------------

/** A tongue of skin standing past the tear (`h` > 0) or a bite out of it (`h` < 0): `w` radians wide at angle `a`, `p` how pointed. */
interface Tongue { a: number; w: number; h: number; p: number; curl: number }

type BoneEnd =
  /** Broken across: a hollow shaft with spikes and the marrow in it. */
  | 'splinter'
  /** The round head of a humerus or a femur, out of its socket. */
  | 'ball'
  /** The two knuckles at the far end of a humerus or a femur, or the flat top of a shin bone. */
  | 'condyles'
  /** A blunt flared end with its cartilage on: a forearm or shin bone at the wrist or ankle. */
  | 'stub'
  /** The cup the ball came out of. */
  | 'socket'
  /** A cluster of small round bones: a wrist's, an ankle's. */
  | 'nubs';

interface BoneSpec {
  x: number; z: number;
  /** The shaft's radius. */
  r: number;
  end: BoneEnd;
  /** How far past the joint it stands. */
  top: number;
  /** A splinter's spikes: [angle, half width in radians, height]. */
  spikes?: readonly (readonly [number, number, number])[];
  /** Leans by this much x and z a metre. */
  lean?: readonly [number, number];
  /** Shreds of meat still on it. */
  cling?: number;
}

export interface LimbSpec {
  seed: number;
  /** The tear's own slant: height a metre of x and of z, and its height at the axis. */
  tilt: readonly [number, number];
  rise: number;
  /** How rough the edge is between its tongues, 0..2. */
  rag: number;
  tongues: readonly Tongue[];
  /** Muscle: how many bundles, how far past the tear the longest reach and the shortest, and strings to each. */
  bundles: number;
  reach: readonly [number, number];
  frays: number;
  /** The side (radians) where the muscle is longest, and by how much it leads (0 = evenly). */
  lead: readonly [number, number];
  bones: readonly BoneSpec[];
  /** Pale cords off the bone end, and strips of skin left hanging from the edge. */
  tendons: number;
  strips: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// The torn collar
// ---------------------------------------------------------------------------------------------------------------------

/** Height of the torn skin edge at angle `a` (0 the front, toward +X). */
export function tornEdge(spec: LimbSpec, a: number, tongues: readonly Tongue[] = spec.tongues): number {
  const x = Math.sin(a) * LIMB_R, z = Math.cos(a) * LIMB_R;
  const s = spec.seed;
  let y = spec.rise + spec.tilt[0] * x + spec.tilt[1] * z
    + spec.rag * (noise(a * 2.6 + s, 1.7, 0.3) * 0.005 + noise(a * 6.3 + s, 4.1, 0.9) * 0.0042 + noise(a * 15 + s, 2.2, 6.1) * 0.0026);
  for (const f of tongues) {
    const d = Math.abs(wrap(a - f.a)) / f.w;
    // Not a neat petal: its sides are notched, and it leans to one side of its own middle.
    if (d < 1) y += f.h * (1 - d) ** f.p * (1 + 0.4 * noise(a * 11 + s, f.a * 3, 2.7) * Math.min(1, d * 3));
  }
  return y;
}

const NO_TONGUES: readonly Tongue[] = [];

/**
 * The limb's radius at height `y`: a hair proud of the skin it stands in where it is torn, and drawn well in under it at
 * the foot, so that it comes out of the body's own skin as that folds away and never stands round it as a cuff.
 */
const collarR = (y: number) => LIMB_R * (0.66 + 0.38 * sstep(LIMB_FOOT, LIMB_FOOT + 0.07, y));

/**
 * The skin from the foot up to the torn edge, with thickness: the edge shows the covering, a line of yellow fat, then
 * red. Tongues peel outward as they rise. Blood has soaked back from the edge in streaks.
 */
function collar(s: Soup, spec: LimbSpec): void {
  const nu = q.nu;
  const step = q.step;
  let lo = 0, hi = 0;
  for (let j = 0; j < nu * 2; j++) {
    const a = (j / (nu * 2)) * Math.PI * 2;
    const d = tornEdge(spec, a) - tornEdge(spec, a, NO_TONGUES);
    lo = Math.min(lo, d); hi = Math.max(hi, d);
  }
  lo -= 0.012;
  const plain = (a: number) => tornEdge(spec, a, NO_TONGUES);
  /** How bloody the skin is `d` below the edge: soaked near it, run back in streaks. */
  const bloody = (a: number, d: number) => {
    const run = 0.03 + 0.085 * Math.max(0, noise(a * 3.1 + spec.seed, 8.3, 2.2)) + 0.035 * Math.max(0, noise(a * 9.7, spec.seed, 5.1));
    return clamp01(Math.max(sstep(0.03, 0.004, d), 0.85 * sstep(run, run * 0.2, d)));
  };
  const skin: Painter = (p, out) => {
    const a = Math.atan2(p.x, p.z);
    return tissue.neck(out, 0.75 + 0.25 * noise(p.x * 40, p.y * 40, p.z * 40)).stain(bloody(a, tornEdge(spec, a) - p.y));
  };
  const point = (a: number, y: number, inset: number) => {
    const r = collarR(y) - inset;
    return v3(Math.sin(a) * r, y, Math.cos(a) * r);
  };
  const angles = Array.from({ length: nu }, (_, j) => (j / nu) * Math.PI * 2);
  const base = angles.map(plain);
  const edge = angles.map(a => tornEdge(spec, a));
  loft(s, [0, 0.3, 0.62, 1].map(t => angles.map((a, j) => point(a, mix(LIMB_FOOT, base[j]! + lo, t), 0))), skin);
  const n = Math.max(3, Math.ceil((hi + 0.004 - lo) / step) + 1);
  const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = [], keep: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < nu; j++) {
      const a = angles[j]!, e = edge[j]!;
      const y = base[j]! + lo + i * step;
      const up = clamp01((y - base[j]!) / 0.03);
      // A tongue peels away from the meat as it rises, and thins toward its tip.
      let curl = 0;
      for (const f of spec.tongues) {
        if (!f.curl) continue;
        const d = Math.abs(wrap(a - f.a)) / f.w;
        if (d < 1) curl += f.curl * (1 - d * d) * up ** 1.6 * 0.012;
      }
      const lip = curl + Math.max(0, y - (e - 0.008)) * 0.14;
      outer.push(point(a, y, -lip));
      inner.push(point(a, y, SKIN * (1 - 0.45 * up) - lip));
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
      if (band === 0) return tissue.neck(out, 0.85).stain(0.65 + 0.3 * k);
      // Fat shows in runs, not as a ring: where it does not, the edge is dark with blood.
      if (band === 1) {
        const run = noise(p.x * 85 + spec.seed, p.y * 40, p.z * 85);
        return run > 0.05 ? tissue.fat(out, 0.3 + 0.5 * k).blood(0.4 + 0.3 * Math.max(0, -k) + 0.3 * sstep(0.35, 0.05, run)) : tissue.muscle(out, 0.3 + 0.2 * k).blood(0.6, 0.6);
      }
      return tissue.muscle(out, 0.5 + 0.3 * k).blood(0.3, 0.4);
    },
    rimAt: (p, t) => { p.y += (t > 0.2 && t < 0.8 ? 0.001 : t >= 0.8 ? -0.0018 : 0) + noise(p.x * 180, p.z * 180, t * 3) * 0.0009; },
  });
}

/**
 * Torn meat across the inside of the collar: a lumpy mass, higher toward the bones, with a wall under its edge so that
 * nothing shows past it. Not level and not a mirror: a wet flat face turns into a pale sheet under the game's light.
 */
function floor(s: Soup, spec: LimbSpec, sink: number): void {
  const r = LIMB_R - SKIN + 0.0015;
  const at = (x: number, z: number) => spec.rise + spec.tilt[0] * x + spec.tilt[1] * z;
  const edge = disc(s, q.floor[0], q.floor[1], (t, a, out) => {
    const x = Math.cos(a) * r * t, z = -Math.sin(a) * r * t;
    const lump = fbm(x * 38 + spec.seed, 0.5, z * 38, 3) * 0.011 + noise(x * 120, spec.seed, z * 120) * 0.0025;
    out.set(x, at(x, z) - sink * (0.3 + 0.7 * t * t) + lump * (1 - 0.6 * t ** 4), z);
  }, (p, out) => {
    tissue.muscle(out, 0.04 + 0.16 * (0.5 + 0.5 * noise(p.x * 60, 3, p.z * 60))).blood(0.6 + 0.3 * noise(p.x * 45 + 9, 1, p.z * 45), 0.9);
    out.fibre = 0.35;
    out.wet = 0.16;
    return out;
  });
  const wall = crease(s, edge, (qq, out) => { tissue.muscle(out, 0.25 + 0.2 * noise(qq.x * 80, qq.y * 80, qq.z * 80)).blood(0.5, 0.6); out.wet = 0.4; return out; });
  const p = new THREE.Vector3();
  const low = edge.map(id => {
    s.point(id, p);
    p.y -= 0.04;
    return s.add(p, tissue.muscle(_pt, 0.25).blood(0.3, 0.5));
  });
  join(s, [low, wall]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Muscle, strings and strips
// ---------------------------------------------------------------------------------------------------------------------

/** A string: a thin tube from `a` that wanders `len` along `dir`, thinning to nothing. */
function thread(s: Soup, a: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, seed: number, paint: Painter, sides = q.thread): void {
  const n = q.thread + 1;
  const path: THREE.Vector3[] = [];
  const side = v3(noise(seed, 1.1, 0.4), 0, noise(seed, 5.3, 2.7)).multiplyScalar(0.9);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Limp: it leaves the way it was pulled and then wanders off to one side.
    path.push(v3(0, 0, 0).copy(a).addScaledVector(dir, len * t).addScaledVector(side, len * t * t)
      .add(_w.set(noise(seed + t * 3.1, 2, 0.3), 0, noise(seed + t * 3.1, 7, 1.9)).multiplyScalar(len * 0.1 * t)));
  }
  tube(s, path, (_i, t) => r * (1 - 0.8 * t), paint, { sides, start: 'open' });
}
const _w = new THREE.Vector3();

interface ShredAt { x: number; z: number; r: number; top: number; tone: number; seed: number; frays: number; turn: number }

/**
 * One shred of torn muscle: a flat ragged ribbon out of the meat, thick where it leaves and thinning unevenly to nothing,
 * its end going on as strings. Its grain runs along it (the shader's runs along Y).
 */
function shred(s: Soup, spec: LimbSpec, m: ShredAt, base: number): void {
  const n = q.path;
  const flat = v3(Math.cos(m.turn), 0, -Math.sin(m.turn));
  const across = v3(Math.sin(m.turn), 0, Math.cos(m.turn));
  const len = m.top - base;
  const lean = noise(m.seed, 3.3, 1.2) * 0.02;
  const sway = noise(m.seed, 9.1, 4.4) * 0.02;
  const path: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const past = Math.max(0, base + len * t - spec.rise) / 0.04;
    path.push(v3(m.x, base + len * t, m.z).addScaledVector(across, lean * past ** 1.3 + noise(m.seed + t * 4, 1, 1) * 0.003 * past)
      .addScaledVector(flat, sway * past ** 1.3));
  }
  const radius = (_i: number, t: number) => m.r * Math.max(0.08, (1 - 0.9 * t ** 1.7) * (1 + 0.3 * noise(m.seed + t * 5, 6.1, 2.2)));
  tube(s, path, radius, (p, o, i) => {
    const g = 0.5 + 0.5 * noise(p.x * 130 + m.seed, p.y * 24, p.z * 130);
    const t = i / n;
    tissue.muscle(o, m.tone * (0.35 + 0.65 * g));
    // Dark where it comes out of the meat, raw toward the torn end, never glassy.
    o.blood(mix(0.5, 0.08, sstep(0, 0.5, t)) + 0.25 * Math.max(0, noise(p.x * 70, p.y * 50 + m.seed, p.z * 70)), 0.7);
    o.wet = 0.42 + 0.2 * g;
    return o;
  }, { sides: q.sides, squash: 0.38, side: flat, start: 'open' });
  const tip = path[n]!;
  const along = v3(0, 0, 0).subVectors(path[n]!, path[n - 1]!).normalize();
  for (let k = 0; k < Math.round(m.frays * q.fray); k++) {
    const sd = m.seed * 3.1 + k * 7.7;
    const from = v3(0, 0, 0).lerpVectors(path[Math.max(0, n - 1 - k)]!, tip, 0.5);
    const dir = v3(0, 0, 0).copy(along).addScaledVector(across, noise(sd, 8, 3) * 0.7).addScaledVector(flat, noise(sd, 2, 9) * 0.7).normalize();
    thread(s, from, dir, 0.018 + 0.04 * (0.5 + 0.5 * noise(sd, 6, 6)), 0.0011 + 0.0009 * (0.5 + 0.5 * noise(sd, 3, 1)), sd, (p, o, i) => {
      tissue.muscle(o, 0.3 + 0.3 * noise(p.x * 200, p.y * 60, p.z * 200)).blood(0.3 + 0.12 * i, 0.6);
      o.wet = 0.5;
      return o;
    });
  }
}

/**
 * The muscle of a torn limb. Muscle lies in sheaths round the bone, and tears as sheets: so it is built as rings of thick
 * sheet inside one another, each cut along its own very ragged edge. A ring is split into bellies by deep slits, every
 * belly torn off at its own height (longest on the side the limb left by), its edge toothed, and here and there a narrow
 * tongue drawn out long. Shreds and strings stand off the tops. Dark gaps are left between the rings.
 */
function muscles(s: Soup, spec: LimbSpec): void {
  const rnd = mulberry32(Math.round(spec.seed * 977) + 31);
  const plane = (x: number, z: number) => spec.rise + spec.tilt[0] * x + spec.tilt[1] * z;
  const boneReach = Math.max(0, ...spec.bones.filter(b => b.end !== 'socket').map(b => Math.hypot(b.x, b.z) + b.r));
  const rings: [number, number, number][] = [[0.79, 0.019, 1], [0.54, 0.017, 0.85]];
  if (boneReach < LIMB_R * 0.2) rings.push([0.31, 0.013, 0.7]);
  const tops: { x: number; z: number; y: number; a: number; k: number; tone: number }[] = [];
  rings.forEach(([share, thick, tall], ri) => {
    const r0 = LIMB_R * share;
    const sd = spec.seed * 19 + ri * 7.3;
    // Not rings of a target: each sheath is off the limb's middle its own way, and lopsided.
    const ox = (rnd() - 0.5) * LIMB_R * 0.22, oz = (rnd() - 0.5) * LIMB_R * 0.22;
    // Bellies: where each starts round the ring, how high it was torn off, and its tone.
    const count = Math.max(3, Math.round((ri === 0 ? 0.62 : ri === 1 ? 0.42 : 0.26) * spec.bundles));
    const turn = rnd() * Math.PI * 2;
    const starts: number[] = [], heights: number[] = [], tones: number[] = [], slopes: number[] = [];
    for (let i = 0; i < count; i++) {
      starts.push(turn + ((i + (rnd() - 0.5) * 0.55) / count) * Math.PI * 2);
      tones.push(0.2 + 0.55 * rnd());
      slopes.push((rnd() - 0.5) * 0.04);
    }
    for (let i = 0; i < count; i++) {
      const mid = (starts[i]! + (i + 1 < count ? starts[i + 1]! : starts[0]! + Math.PI * 2)) / 2;
      const side = 0.5 + 0.5 * Math.cos(mid - spec.lead[0]);
      const k0 = rnd() ** 1.5;
      const k = clamp01(k0 * (1 - spec.lead[1]) + side * spec.lead[1] * (0.3 + 0.7 * k0));
      heights.push(mix(spec.reach[0], spec.reach[1] * 0.62, k) * tall);
      tops.push({ x: Math.sin(mid) * r0, z: Math.cos(mid) * r0, y: 0, a: mid, k, tone: tones[i]! });
    }
    // A few narrow tongues drawn out long.
    const strings: [number, number, number][] = [];
    for (let i = 0; i < Math.round(spec.frays * (ri === 0 ? 1.6 : 1)); i++) strings.push([rnd() * Math.PI * 2, 0.09 + 0.08 * rnd(), (0.014 + 0.036 * rnd() ** 1.3) * (0.5 + spec.reach[1] / 0.07)]);
    const belly = (a: number) => {
      let best = 0, gap = 9;
      for (let i = 0; i < count; i++) {
        const d = wrap(a - starts[i]!);
        if (d >= 0 && d < gap) { gap = d; best = i; }
      }
      return best;
    };
    const edge = (a: number) => {
      const x = Math.sin(a) * r0, z = Math.cos(a) * r0;
      // A belly's top slopes its own way and is toothed: never level.
      const bi = belly(a);
      const across = wrap(a - starts[bi]!) * count / (Math.PI * 2) - 0.5;
      let y = plane(x, z) + heights[bi]! + across * slopes[bi]! + noise(a * 11 + sd, 2.2, 0.8) * 0.011 + noise(a * 25 + sd, 5.1, 3.3) * 0.009 + noise(a * 47 + sd, 1.4, 6.6) * 0.005;
      // The slit between two bellies.
      for (const st of starts) {
        const d = Math.abs(wrap(a - st)) / 0.085;
        if (d < 1) y -= 0.03 * (1 - d) ** 0.8;
      }
      for (const [sa, sw, sh] of strings) {
        const d = Math.abs(wrap(a - sa)) / sw;
        if (d < 1) y += sh * (1 - d) ** 1.5;
      }
      return y;
    };
    const nu = Math.max(8, Math.round(q.nu * (ri === 0 ? 1.1 : ri === 1 ? 0.75 : 0.4)));
    // Rows only carry the sheet's lean: its torn edge is cut across them, as ragged as its columns are close.
    const step = q.step * 1.5;
    let lo = Infinity, hi = -Infinity;
    // Every third outline sample is a column of the sheet. The profile is
    // constant up that column, including its bundle assignment.
    const ends = new Float64Array(nu), bulges = new Float64Array(nu);
    for (let j = 0; j < nu * 3; j++) {
      const a = (j / (nu * 3)) * Math.PI * 2;
      const e = edge(a);
      lo = Math.min(lo, e); hi = Math.max(hi, e);
      if (j % 3 === 0) {
        ends[j / 3] = e;
        bulges[j / 3] = 0.05 * Math.sin(wrap(a - starts[belly(a)]!) * count * 0.5);
      }
    }
    const y0 = Math.min(lo - 0.006, spec.rise - 0.03);
    const n = Math.max(3, Math.ceil((hi + 0.003 - y0) / step) + 1);
    const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = [], keep: number[] = [];
    for (let i = 0; i < n; i++) {
      const y = y0 + i * step;
      for (let j = 0; j < nu; j++) {
        const a = (j / nu) * Math.PI * 2;
        const x = Math.sin(a) * r0, z = Math.cos(a) * r0;
        const up = clamp01((y - plane(x, z)) / 0.05);
        // Not a pipe: each belly bulges, and what stands past the tear leans its own way and thins.
        const swell = 1 + 0.16 * noise(a * 1.9 + sd, y * 24, 1.9) + 0.07 * noise(a * 5.3 + sd, y * 30, 7.7) + bulges[j]!;
        const lean = noise(a * 2.2 + sd, 7.7, 4.1) * 0.016 * up ** 1.4;
        const t = thick * (1 - 0.62 * up);
        const rr = r0 * swell + lean;
        outer.push(v3(ox + Math.sin(a) * (rr + t / 2), y, oz + Math.cos(a) * (rr + t / 2)));
        inner.push(v3(ox + Math.sin(a) * (rr - t / 2), y, oz + Math.cos(a) * (rr - t / 2)));
        keep.push(ends[j]! - y);
      }
    }
    const meat: Painter = (p, o) => {
      const a = Math.atan2(p.x, p.z);
      const g = 0.5 + 0.5 * noise(p.x * 130 + sd, p.y * 22, p.z * 130);
      const d = edge(a) - p.y;
      tissue.muscle(o, tones[belly(a)]! * (0.3 + 0.7 * g));
      // Dark and bloody down in the gaps, raw at the torn edge.
      o.blood(mix(0.12, 0.66, sstep(0.004, 0.04, d)) + 0.25 * Math.max(0, noise(p.x * 60 + sd, p.y * 60, p.z * 60)), 0.8);
      o.wet = 0.3 + 0.25 * g;
      return o;
    };
    thickShell(s, {
      tris: gridTris(n, nu, true), outer, inner, keep,
      paintOuter: meat, paintInner: meat,
      bands: 1,
      paintRim: (p, o) => {
        tissue.muscle(o, 0.55 + 0.4 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.14 + 0.2 * Math.max(0, noise(p.x * 80, 4, p.z * 80)), 0.5);
        // Seen end on, the grain is stipple, not strands.
        o.fibre = 0.45;
        o.wet = 0.5;
        return o;
      },
      rimAt: (p, t) => { p.y += Math.sin(t * Math.PI) * 0.0028 + noise(p.x * 210, p.z * 210, t * 3) * 0.0014; },
    });
    for (let i = 0; i < count; i++) tops[tops.length - count + i]!.y = plane(tops[tops.length - count + i]!.x, tops[tops.length - count + i]!.z) + heights[i]!;
  });
  // Shreds off the bellies' tops, longest where the belly is, and strings off those.
  for (let i = 0; i < tops.length; i++) {
    const m = tops[i]!;
    const k0 = rnd(), k1 = rnd(), k2 = rnd(), k3 = rnd();
    if (k1 > 0.3 + 0.6 * m.k) continue;
    const k = clamp01(m.k * (0.55 + 0.6 * k0));
    shred(s, spec, {
      x: m.x, z: m.z, r: LIMB_R * (0.09 + 0.08 * k3), top: m.y + 0.008 + (spec.reach[1] - spec.reach[0]) * 0.6 * k * (0.35 + 0.65 * k0), tone: Math.min(1, m.tone + 0.15),
      seed: spec.seed * 13 + i * 5.3, turn: m.a + (k2 - 0.5) * 1.6,
      frays: Math.min(3, Math.round(spec.frays * (0.35 + 0.9 * k3))),
    }, m.y - 0.014);
  }
}

/** A strip of skin left hanging from the edge at angle `a`: the covering outside, red inside, thinning to a point. */
function strip(s: Soup, spec: LimbSpec, a: number, len: number, w: number, seed: number): void {
  const out = v3(Math.sin(a), 0, Math.cos(a));
  const tangent = v3(Math.cos(a), 0, -Math.sin(a));
  const from = v3(0, 0, 0).copy(out).multiplyScalar(collarR(0) + 0.001);
  from.y = tornEdge(spec, a) - 0.004;
  const n = q.path;
  const path: THREE.Vector3[] = [];
  const drift = noise(seed, 2.2, 7.1) * 0.5;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    path.push(v3(0, 0, 0).copy(from).addScaledVector(Y, len * t).addScaledVector(out, len * (0.06 * t + 0.3 * t * t + 0.05 * Math.sin(t * 7 + seed)))
      .addScaledVector(tangent, len * (drift * t * t + 0.06 * Math.sin(t * 9 + seed * 2))));
  }
  // Thin across the limb: one face is the covering, the other the red under it.
  tube(s, path, (_i, t) => w * (1 - 0.86 * t ** 1.1) * (1 + 0.25 * noise(seed + t * 6, 1.4, 3.3)), (p, o, i, j) => {
    const outside = j >= 0 && j < q.strip / 2;
    if (outside) return tissue.neck(o, 0.8).stain(0.55 + 0.4 * noise(p.x * 70, p.y * 70, p.z * 70) + 0.2 * (i / n));
    return tissue.muscle(o, 0.4 + 0.3 * noise(p.x * 90, p.y * 40, p.z * 90)).blood(0.4, 0.5);
  }, { sides: q.strip, squash: 0.13, side: tangent, start: 'open' });
}

// ---------------------------------------------------------------------------------------------------------------------
// Bone
// ---------------------------------------------------------------------------------------------------------------------

const boneBase = (spec: LimbSpec) => spec.rise - 0.05;
const BONE_TONE = new THREE.Color(0xcdbb96);
const TENDON = new THREE.Color(0xc98f86);

/** Bone as it comes out of meat: pale, pitted, bloodier low down where it stood in it. */
const bonePaint = (spec: LimbSpec, b: BoneSpec, blood = 0.3): Painter => (p, out) => {
  const n = noise(p.x * 130, p.y * 130, p.z * 130);
  const low = sstep(spec.rise + 0.02, spec.rise - 0.012, p.y);
  tissue.bone(out, 0.7 + 0.24 * n).tint(BONE_TONE, 0.5).stain(blood + 0.12 + 0.45 * low + 0.34 * noise(p.x * 55 + b.x * 90, p.y * 40, p.z * 55));
  out.wet = 0.22;
  return out;
};

/** Where a bone's axis is at height `y`. */
const boneAxis = (spec: LimbSpec, b: BoneSpec, y: number, out: THREE.Vector3) => {
  const d = y - boneBase(spec);
  return out.set(b.x + (b.lean?.[0] ?? 0) * d, y, b.z + (b.lean?.[1] ?? 0) * d);
};

/**
 * A long bone broken across: a hollow shaft whose wall is cut along spikes, the break showing the hard pale wall and the
 * red spongy bone inside it, and the marrow standing dark in the hollow.
 */
function splinter(s: Soup, spec: LimbSpec, b: BoneSpec): void {
  const nu = q.bone;
  const step = q.boneStep;
  const y0 = boneBase(spec);
  const spikes = b.spikes ?? [];
  const sd = spec.seed * 7 + b.x * 300;
  const edge = (a: number) => {
    let y = b.top + noise(a * 2.3 + sd, 3.1, 0.7) * 0.006 + noise(a * 6.1 + sd, 1.2, 4.4) * 0.003;
    for (const [sa, sw, sh] of spikes) {
      const d = Math.abs(wrap(a - sa)) / sw;
      if (d < 1) y += sh * (1 - d) ** 1.25;
    }
    return y;
  };
  let hi = b.top, lo = b.top;
  for (let j = 0; j < 40; j++) { const e = edge((j / 40) * Math.PI * 2); hi = Math.max(hi, e); lo = Math.min(lo, e); }
  const n = Math.ceil((hi + 0.003 - y0) / step) + 1;
  const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = [], keep: number[] = [];
  const c = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const y = y0 + i * step;
    boneAxis(spec, b, y, c);
    for (let j = 0; j < nu; j++) {
      const a = (j / nu) * Math.PI * 2;
      // A shaft is not round: three flat sides, as a shin or an upper arm bone has.
      const r = b.r * (1 + 0.1 * Math.cos(a * 3 + sd)) * (1 + 0.05 * noise(a * 2 + sd, y * 60, 1.3));
      // A spike thins toward its point.
      const thin = 1 - 0.35 * clamp01((y - b.top) / 0.04);
      outer.push(v3(c.x + Math.sin(a) * r, y, c.z + Math.cos(a) * r));
      inner.push(v3(c.x + Math.sin(a) * r * 0.5 * thin, y, c.z + Math.cos(a) * r * 0.5 * thin));
      keep.push(edge(a) - y);
    }
  }
  const outside = bonePaint(spec, b);
  thickShell(s, {
    tris: gridTris(n, nu, true), outer, inner, keep,
    paintOuter: outside,
    paintInner: (p, out) => tissue.sponge(out, 0.25 + 0.4 * noise(p.x * 200, p.y * 200, p.z * 200)).blood(0.35, 0.6),
    bands: 2,
    paintRim: (p, out, _t, band) => (band === 0
      ? tissue.bone(out, 0.95).stain(0.12 + 0.2 * noise(p.x * 160, p.y * 160, p.z * 160))
      : tissue.sponge(out, 0.35 + 0.5 * noise(p.x * 240, p.y * 240, p.z * 240)).blood(0.2, 0.5)),
    rimAt: (p, t) => { p.y += noise(p.x * 260, p.z * 260, t * 2) * 0.0008; },
  });
  // The marrow: dark, wet, a little under the lowest of the break.
  boneAxis(spec, b, lo - 0.004, c);
  const cy = lo - 0.004;
  disc(s, 2, Math.max(6, q.bone - 2), (t, a, out) => {
    out.set(c.x + Math.cos(a) * b.r * 0.56 * t, cy + (1 - t * t) * 0.0025 + noise(a * 3, t * 4, sd) * 0.0008, c.z - Math.sin(a) * b.r * 0.56 * t);
  }, (p, out) => { tissue.sponge(out, 0.1 + 0.25 * noise(p.x * 300, p.y * 300, p.z * 300)).blood(0.55, 0.75); out.wet = 0.8; return out; });
}

/** A bone that is a row of rings and a rounded end: `profile` is [height over the base as a share of its length, radius x, radius z]. */
function turned(s: Soup, spec: LimbSpec, b: BoneSpec, profile: readonly (readonly [number, number, number])[], paint: Painter, shift?: (t: number, out: THREE.Vector3) => void): number[][] {
  const y0 = boneBase(spec);
  const c = new THREE.Vector3();
  const rings = profile.map(([t, rx, rz]) => {
    boneAxis(spec, b, mix(y0, b.top, t), c);
    shift?.(t, c);
    return ring(c.clone(), Y, X, q.bone, () => rx, rz / rx);
  });
  const ids = loft(s, rings, paint);
  const last = profile[profile.length - 1]!;
  boneAxis(spec, b, mix(y0, b.top, last[0]), c);
  shift?.(last[0], c);
  c.y += Math.min(last[1], last[2]) * 0.7;
  fan(s, ids[ids.length - 1]!, c, paint(c, _pt, profile.length - 1, -1));
  return ids;
}

/** Cartilage on a joint's face: pale and wet, blood run over it. */
const cartilage = (spec: LimbSpec, from: number): Painter => {
  const bone = bonePaint(spec, { x: 0, z: 0, r: 0, end: 'ball', top: 0 });
  return (p, out, i, j) => {
    if (p.y < from) return bone(p, out, i, j);
    // Pale, but not porcelain: bone shows through it, blood has run over it, and it is only damp.
    tissue.cartilage(out, 0.7 + 0.2 * noise(p.x * 90, p.y * 90, p.z * 90)).tint(BONE_TONE, 0.45)
      .stain(0.42 + 0.4 * noise(p.x * 60 + 3, p.y * 45, p.z * 60) + 0.3 * sstep(from + 0.012, from, p.y));
    out.bone = 0.35;
    out.wet = 0.4;
    return out;
  };
};

/** The round head of an upper arm or thigh bone, on its neck, leaning in toward where its socket was. */
function ballEnd(s: Soup, spec: LimbSpec, b: BoneSpec): void {
  const len = b.top - boneBase(spec);
  const head = b.r * 1.85;
  const from = b.top - head * 1.25;
  // The neck leans off the shaft's line, as a femur's does.
  const off = (t: number, out: THREE.Vector3) => { out.x += -Math.sign(b.x || 1) * b.r * 1.1 * sstep(0.62, 1, t); };
  const k = head / len;
  turned(s, spec, b, [
    [0, b.r, b.r], [0.4, b.r * 0.96, b.r * 0.96], [1 - k * 2.5, b.r * 1.02, b.r * 0.98], [1 - k * 1.75, b.r * 1.3, b.r * 1.2],
    [1 - k * 1.2, head * 0.92, head * 0.9], [1 - k * 0.6, head, head], [1 - k * 0.1, head * 0.78, head * 0.78],
  ], cartilage(spec, from), off);
}

/** The broad far end of an upper arm or thigh bone with its two knuckles, or the flat top of a shin bone. */
function condyleEnd(s: Soup, spec: LimbSpec, b: BoneSpec): void {
  const len = b.top - boneBase(spec);
  const wide = b.r * 1.9, deep = b.r * 1.35;
  const k = wide / len;
  const from = b.top - wide * 0.75;
  const paint = cartilage(spec, from);
  turned(s, spec, b, [
    [0, b.r, b.r], [0.35, b.r * 0.96, b.r * 0.96], [1 - k * 1.5, b.r * 1.05, b.r], [1 - k * 0.9, wide * 0.72, deep * 0.8],
    [1 - k * 0.4, wide * 0.94, deep * 0.95], [1, wide * 0.8, deep * 0.8],
  ], paint);
  const c = new THREE.Vector3();
  boneAxis(spec, b, b.top, c);
  for (const side of [-1, 1]) {
    const cx = c.x + side * wide * 0.47, cy = b.top - wide * 0.06, cz = c.z + deep * 0.08;
    blob(s, q.ball[0], q.ball[1], (d, out) => out.set(cx + d.x * wide * 0.47, cy + d.y * wide * 0.4, cz + d.z * deep * 0.9), paint);
  }
}

/** A blunt flared end with its cartilage on. */
function stubEnd(s: Soup, spec: LimbSpec, b: BoneSpec): void {
  const from = b.top - b.r * 1.3;
  turned(s, spec, b, [
    [0, b.r, b.r], [0.5, b.r * 0.95, b.r * 0.95], [0.78, b.r * 1.05, b.r * 1.0], [0.9, b.r * 1.5, b.r * 1.3], [1, b.r * 1.42, b.r * 1.22],
  ], cartilage(spec, from));
}

/** The cup a ball came out of: a shallow dish of cartilage with a bony lip, set in the meat. */
function socketEnd(s: Soup, spec: LimbSpec, b: BoneSpec): void {
  const r = b.r;
  const tiltX = -Math.sign(b.x || 1) * 0.35;
  const rim = disc(s, 3, q.bone + 2, (t, a, out) => {
    const x = Math.cos(a) * r * t, z = -Math.sin(a) * r * t;
    out.set(b.x + x, b.top - r * 0.5 * (1 - t * t) + x * tiltX + noise(a * 2, t * 3, spec.seed) * 0.0012, b.z + z);
  }, (p, out, i) => (i === 3
    ? tissue.bone(out, 0.9).stain(0.3 + 0.3 * noise(p.x * 90, p.y * 90, p.z * 90))
    : tissue.cartilage(out, 0.85).stain(0.2 + 0.45 * Math.max(0, noise(p.x * 70, 2, p.z * 70)) + (i === 0 ? 0.3 : 0))));
  const wall = crease(s, rim, (p, out) => tissue.bone(out, 0.8).stain(0.45 + 0.3 * noise(p.x * 90, p.y * 90, p.z * 90)));
  const p = new THREE.Vector3();
  const low = rim.map(id => {
    s.point(id, p);
    p.set(b.x + (p.x - b.x) * 1.12, p.y - r * 1.1, b.z + (p.z - b.z) * 1.12);
    return s.add(p, tissue.bone(_pt, 0.7).stain(0.8));
  });
  join(s, [low, wall]);
}

/** Small round bones in a cluster. */
function nubEnd(s: Soup, spec: LimbSpec, b: BoneSpec): void {
  const paint = cartilage(spec, -1);
  const rnd = mulberry32(Math.round(spec.seed * 331) + 7);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + rnd() * 2;
    const cx = b.x + Math.sin(a) * b.r * 0.9, cz = b.z + Math.cos(a) * b.r * 0.9;
    const cy = b.top - b.r * (0.5 + rnd() * 0.9);
    const rr = b.r * (0.85 + 0.4 * rnd());
    blob(s, q.ball[0], q.ball[1], (d, out) => out.set(cx + d.x * rr * (1 + 0.15 * noise(d.x * 2, d.y * 2, i)), cy + d.y * rr * 0.85, cz + d.z * rr), paint);
  }
}

/** Shreds of meat still on a bone: thin flat tongues lying along it. */
function cling(s: Soup, spec: LimbSpec, b: BoneSpec): void {
  const n = b.cling ?? 0;
  const c = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const sd = spec.seed * 5 + i * 9.3 + b.x * 200;
    const a = (i / Math.max(1, n)) * Math.PI * 2 + sd;
    const out = v3(Math.sin(a), 0, Math.cos(a));
    const len = (b.top - spec.rise) * (0.45 + 0.4 * (0.5 + 0.5 * noise(sd, 2, 3)));
    const path: THREE.Vector3[] = [];
    for (let k = 0; k <= 4; k++) {
      const y = spec.rise - 0.012 + (len + 0.012) * (k / 4);
      boneAxis(spec, b, y, c);
      path.push(c.clone().addScaledVector(out, b.r * (1.02 + 0.25 * (1 - k / 4))));
    }
    tube(s, path, (_i, t) => b.r * 0.62 * (1 - 0.75 * t), (p, o) => tissue.muscle(o, 0.4 + 0.35 * noise(p.x * 120, p.y * 30, p.z * 120)).blood(0.3, 0.5),
      { sides: Math.min(5, q.sides), squash: 0.35, side: v3(Math.cos(a), 0, -Math.sin(a)), start: 'open' });
  }
}

function bone(s: Soup, spec: LimbSpec, b: BoneSpec): void {
  if (b.end === 'splinter') splinter(s, spec, b);
  else if (b.end === 'ball') ballEnd(s, spec, b);
  else if (b.end === 'condyles') condyleEnd(s, spec, b);
  else if (b.end === 'stub') stubEnd(s, spec, b);
  else if (b.end === 'socket') socketEnd(s, spec, b);
  else nubEnd(s, spec, b);
  if (b.end !== 'socket') cling(s, spec, b);
}

/** Pale cords torn off a joint: tendon and ligament, off the bone end and off the meat round it. */
function tendons(s: Soup, spec: LimbSpec): void {
  const anchor = spec.bones.find(b => b.end !== 'socket') ?? spec.bones[0];
  for (let i = 0; i < spec.tendons; i++) {
    const sd = spec.seed * 11 + i * 4.1;
    const a = (i / Math.max(1, spec.tendons)) * Math.PI * 2 + sd;
    const out = v3(Math.sin(a), 0, Math.cos(a));
    const rr = anchor ? anchor.r * 1.6 + 0.008 * (0.5 + 0.5 * noise(sd, 1, 1)) : LIMB_R * 0.4;
    const from = v3((anchor?.x ?? 0) + out.x * rr, spec.rise + 0.006 * noise(sd, 3, 3), (anchor?.z ?? 0) + out.z * rr);
    const dir = v3(out.x * 0.35, 1, out.z * 0.35).normalize();
    thread(s, from, dir, 0.03 + 0.035 * (0.5 + 0.5 * noise(sd, 7, 2)), 0.0017, sd, (p, o, k) => {
      tissue.cord(o, 0.7).tint(TENDON, 0.65).stain(0.45 + 0.35 * noise(p.x * 150, p.y * 60, p.z * 150) + (k === 0 ? 0.4 : 0));
      o.wet = 0.5;
      return o;
    }, q.thread + 1);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The models
// ---------------------------------------------------------------------------------------------------------------------

/** One stump from its spec. */
export function buildLimbSoup(spec: LimbSpec, detail: LimbDetail = 0): Soup {
  const s = new Soup();
  q = QUALITY[detail]!;
  collar(s, spec);
  floor(s, spec, 0.014);
  muscles(s, spec);
  for (const b of spec.bones) bone(s, spec, b);
  tendons(s, spec);
  const rnd = mulberry32(Math.round(spec.seed * 613) + 3);
  for (let i = 0; i < spec.strips; i++) {
    const a = ((i + rnd() * 0.7) / spec.strips) * Math.PI * 2;
    strip(s, spec, a, 0.03 + 0.045 * rnd(), 0.0075 + 0.005 * rnd(), spec.seed * 3 + i * 2.9);
  }
  q = QUALITY[0]!;
  return s;
}

/**
 * How far past the joint the tear is. The body's own skin does not end at a joint: what was weighted to the limb that
 * left folds into a blunt cone that reaches a centimetre or two past it, and the meat has to lie over that.
 */
const LIFT = 0.026;

/** What each tear does to the skin and the muscle, before a joint's own bones are put in it. */
function tearBase(tear: LimbTear, seed: number): Omit<LimbSpec, 'bones'> {
  const rnd = mulberry32(Math.round(seed * 1009) + 17);
  const turn = rnd() * Math.PI * 2;
  const tongues: Tongue[] = [];
  const add = (a: number, w: number, h: number, p = 1.25, curl = 0) => tongues.push({ a: wrap(turn + a), w, h, p, curl });
  if (tear === 'pull') {
    // Drawn out: several long tongues, the skin dragged after the limb.
    add(0.2, 0.42, 0.034, 1.3, 0.7); add(1.5, 0.3, 0.02, 1.2, 0.4); add(2.5, 0.5, 0.042, 1.5, 0.9); add(-1.2, 0.36, 0.026, 1.2, 0.5);
    add(-2.3, 0.3, -0.016, 1); add(0.9, 0.24, -0.012, 1);
    return { seed, tilt: [(rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.25], rise: LIFT + 0.006, rag: 1.1, tongues, bundles: 11, reach: [0.004, 0.07], frays: 2.4, lead: [turn, 0.25], tendons: 5, strips: 2 };
  }
  if (tear === 'snap') {
    // Broken through: one long tongue left, the rest torn off near level.
    add(0.4, 0.5, 0.058, 1.6, 1.1); add(2.2, 0.3, 0.018, 1.2, 0.3); add(-1.6, 0.34, 0.022, 1.2, 0.4);
    add(-0.6, 0.3, -0.02, 1); add(3, 0.28, -0.014, 1);
    return { seed, tilt: [(rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.5], rise: LIFT + 0.002, rag: 1.2, tongues, bundles: 10, reach: [-0.006, 0.04], frays: 1.4, lead: [turn + 0.4, 0.4], tendons: 2, strips: 2 };
  }
  if (tear === 'shred') {
    // Chewed: a dozen narrow tongues and bites, nothing long, nothing level.
    for (let i = 0; i < 12; i++) {
      const up = i % 3 !== 2;
      add((i / 12) * Math.PI * 2 + (rnd() - 0.5) * 0.3, 0.2 + 0.14 * rnd(), up ? 0.012 + 0.03 * rnd() : -(0.01 + 0.02 * rnd()), 1 + 0.5 * rnd(), up ? 0.8 * rnd() : 0);
    }
    return { seed, tilt: [(rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.3], rise: LIFT - 0.002, rag: 1.7, tongues, bundles: 12, reach: [-0.014, 0.038], frays: 2.6, lead: [turn, 0.1], tendons: 3, strips: 5 };
  }
  // Torn across on a slant: low on one side, a long broad flap on the other.
  add(0, 0.95, 0.05, 1.7, 1.5); add(0.9, 0.3, 0.02, 1.2, 0.6); add(-1.1, 0.26, 0.016, 1.2, 0.5);
  add(Math.PI, 0.5, -0.022, 1.2); add(2.2, 0.26, -0.012, 1);
  return { seed, tilt: [Math.sin(turn) * 0.42, Math.cos(turn) * 0.42], rise: LIFT, rag: 1.25, tongues, bundles: 10, reach: [-0.012, 0.05], frays: 1.8, lead: [turn, 0.7], tendons: 3, strips: 3 };
}

/** The spikes of a broken shaft: long and few where the bone snapped, short and many where it was shattered. */
function spikesOf(tear: LimbTear, seed: number): [number, number, number][] {
  const rnd = mulberry32(Math.round(seed * 409) + 5);
  const t = rnd() * 6;
  if (tear === 'shred') return [[t, 0.7, 0.02 + 0.012 * rnd()], [t + 2.1, 0.55, 0.012 + 0.012 * rnd()], [t + 4, 0.6, 0.016 + 0.014 * rnd()], [t + 5.2, 0.4, 0.008]];
  return [[t, 0.85, 0.045 + 0.02 * rnd()], [t + 2.6, 0.6, 0.016 + 0.012 * rnd()]];
}

/** The long bone of an upper arm or a thigh, and the pair in a forearm or a shin. */
const SHAFT = 0.0128;
const PAIR: readonly [number, number] = [0.0098, 0.0078];

/**
 * A joint's bones for a tear and a side. Out of its joint, a bone shows the end it has there; snapped or shattered, the
 * break is in the shaft next to the joint, and both sides show a broken shaft.
 */
function bonesOf(joint: LimbJoint, tear: LimbTear, side: LimbSide, seed: number): BoneSpec[] {
  const broken = tear === 'snap' || tear === 'shred';
  const top = LIFT + (tear === 'snap' ? 0.03 : tear === 'shred' ? 0.01 : tear === 'flap' ? 0.058 : 0.044);
  const cl = tear === 'flap' ? 3 : tear === 'pull' ? 1 : 2;
  const spikes = (k: number) => spikesOf(tear, seed + k * 1.7);
  /** One long bone, at the middle. */
  const one = (end: BoneEnd, r = SHAFT, lift = 0): BoneSpec[] => [{ x: 0.002, z: -0.004, r, end: broken ? 'splinter' : end, top: top + lift, spikes: spikes(0), lean: [0.12, -0.08], cling: cl }];
  /** Two bones side by side. */
  const two = (end: BoneEnd, big = PAIR[0], small = PAIR[1]): BoneSpec[] => [
    { x: -0.017, z: 0.002, r: big, end: broken ? 'splinter' : end, top, spikes: spikes(0), lean: [-0.1, 0.05], cling: cl },
    { x: 0.019, z: -0.006, r: small, end: broken ? 'splinter' : end, top: LIFT + (top - LIFT) * (broken ? 0.55 : 0.86), spikes: spikes(1), lean: [0.14, -0.06], cling: Math.max(0, cl - 1) },
  ];
  const body = side === 'body';
  switch (joint) {
    case 'shoulder':
      // Out of its joint the body keeps the cup and the arm takes the ball. The shoulder blade's edge stands by the cup.
      if (body) return broken ? one('ball') : [{ x: 0.004, z: -0.006, r: 0.021, end: 'socket', top: LIFT + (tear === 'flap' ? 0.012 : 0.004) }];
      return one('ball');
    case 'hip':
      if (body) return broken ? one('ball', SHAFT * 1.12) : [{ x: 0.004, z: -0.004, r: 0.024, end: 'socket', top: LIFT + (tear === 'flap' ? 0.012 : 0.004) }];
      return one('ball', SHAFT * 1.12);
    case 'elbow':
      return body ? one('condyles', SHAFT * 0.95) : two('stub');
    case 'knee':
      // The shin's flat top, and the thin bone beside it.
      return body ? one('condyles', SHAFT * 1.1) : two('condyles', 0.0125, 0.0062);
    case 'wrist':
      return body ? two('stub') : [{ x: 0, z: -0.002, r: 0.0125, end: broken ? 'splinter' : 'nubs', top: LIFT + (top - LIFT) * 0.8, spikes: spikes(0), cling: 1 }];
    default:
      // The ankle: the shin's two bones above it, the dome of the foot's own bone below.
      return body ? two('stub', 0.0125, 0.0066) : [{ x: 0, z: -0.004, r: 0.015, end: broken ? 'splinter' : 'stub', top: LIFT + (top - LIFT) * 0.75, spikes: spikes(0), cling: 1 }];
  }
}

/** The spec of one stump. */
export function limbSpec(joint: LimbJoint, tear: LimbTear, side: LimbSide): LimbSpec {
  const seed = 1.37 + LIMB_JOINTS.indexOf(joint) * 2.71 + LIMB_TEARS.indexOf(tear) * 5.13 + (side === 'limb' ? 9.41 : 0);
  return { ...tearBase(tear, seed), bones: bonesOf(joint, tear, side, seed) };
}

const soups = new Map<string, Soup>();

/** A stump's soup, built on first use and kept. */
export function limbSoup(joint: LimbJoint, tear: LimbTear, side: LimbSide, detail: LimbDetail = 0): Soup {
  const key = `${joint}|${tear}|${side}|${detail}`;
  let s = soups.get(key);
  if (!s) soups.set(key, (s = buildLimbSoup(limbSpec(joint, tear, side), detail)));
  return s;
}

/**
 * The same stump from far away, about a hundred triangles: the collar with its torn outline, a red cap, and the bone as
 * a pale stick standing out of it. What a body's far level of detail and the far batch draw.
 */
export function buildLimbFarSoup(spec: LimbSpec): Soup {
  const s = new Soup();
  const nu = 10;
  const angles = Array.from({ length: nu }, (_, j) => (j / nu) * Math.PI * 2);
  const at = (a: number, y: number, r: number) => v3(Math.sin(a) * r, y, Math.cos(a) * r);
  const rings = [
    angles.map(a => at(a, LIMB_FOOT, collarR(LIMB_FOOT))),
    angles.map(a => at(a, -0.03, collarR(-0.03))),
    // The torn edge, sampled at its tongues' tips so that the outline keeps them.
    angles.map(a => {
      let y = tornEdge(spec, a);
      for (const f of spec.tongues) if (f.h > 0.015 && Math.abs(wrap(a - f.a)) < Math.PI / nu) y = Math.max(y, tornEdge(spec, f.a) * 0.85);
      return at(a, y, collarR(0) * 1.03);
    }),
  ];
  const ids = loft(s, rings, (p, out, i) => tissue.neck(out).stain(i === 2 ? 0.9 : sstep(-0.07, 0, p.y) * 0.8));
  const top = crease(s, ids[2]!, (_p, out) => tissue.muscle(out, 0.4).blood(0.55, 0.4));
  fan(s, top, v3(0, spec.rise + 0.012, 0), tissue.muscle(_pt, 0.5).blood(0.4, 0.3));
  for (const b of spec.bones) {
    if (b.end === 'socket') continue;
    const tip = b.top + (b.end === 'splinter' ? Math.max(0, ...(b.spikes ?? []).map(k => k[2])) * 0.8 : 0);
    const wide = b.end === 'ball' ? 1.8 : b.end === 'condyles' ? 1.9 : b.end === 'splinter' ? 0.45 : 1.3;
    const c0 = boneAxis(spec, b, spec.rise - 0.01, new THREE.Vector3());
    const c1 = boneAxis(spec, b, tip, new THREE.Vector3());
    const shaft = [ring(c0, Y, X, 5, () => b.r * 1.15), ring(c1, Y, X, 5, () => b.r * 1.15 * wide)];
    const bid = loft(s, shaft, (_p, out, i) => tissue.bone(out, 0.85).stain(i === 0 ? 0.7 : 0.2));
    fan(s, bid[1]!, c1.clone().setY(tip + b.r * 0.6 * wide), tissue.bone(_pt, 0.9).stain(0.15));
  }
  return s;
}

const farSoups = new Map<string, Soup>();

export function limbFarSoup(joint: LimbJoint, tear: LimbTear, side: LimbSide): Soup {
  const key = `${joint}|${tear}|${side}`;
  let s = farSoups.get(key);
  if (!s) farSoups.set(key, (s = buildLimbFarSoup(limbSpec(joint, tear, side))));
  return s;
}
