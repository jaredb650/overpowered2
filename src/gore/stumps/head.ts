/**
 * The head in pieces, for the partial stumps: the scalp and the skull as two shells cut along one ragged surface (the
 * skull's broken edge shows its two hard tables and the red spongy bone between them, and the scalp is torn back from
 * it), the brain as a lump pressed flat wherever it was cut, an eye, and blood run down what is left.
 *
 * The head is one generic shape, an egg with a chin, which is what a hooded or masked head is; `fit.head` scales it to a
 * body's. Origin at the head joint, +Y up, +Z the face, +X his left. Metres on a body of scale 1.
 */
import * as THREE from 'three';
import {
  ball, blob, clamp01, loft, mix, noise, ring, Soup, sstep, thickShell, tissue, tube, curve, type Ball, type Painter,
} from './kit';
import { drip, NECK_R } from './neck';

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const _d = new THREE.Vector3();

/** The middle of the head, which every direction is measured from. */
export const HEAD_C = v3(0, 0.1, -0.004);
/** The neck's axis under the head. */
export const NECK_AXIS_Z = -0.015;
/** Scalp (or hood) over the skull, and the skull's own thickness. */
export const SCALP = 0.005;
export const BONE_T = 0.0075;

/** Distance from `HEAD_C` to the head's surface along unit `d`. */
export function headR(d: THREE.Vector3): number {
  // Narrower and longer toward the chin, flatter at the back of the skull's base.
  const low = sstep(0.1, -0.75, d.y);
  const a = mix(0.092, 0.07, low);
  const b = d.y > 0 ? 0.108 : 0.105 + 0.03 * sstep(-0.2, 0.6, d.z);
  const c = d.z > 0 ? mix(0.106, 0.098, low) : mix(0.112, 0.086, low);
  return 1 / Math.sqrt((d.x / a) ** 2 + (d.y / b) ** 2 + (d.z / c) ** 2);
}

/** The point of the head's surface along `d`, `inset` metres under it. */
export function headAt(d: THREE.Vector3, inset: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(HEAD_C).addScaledVector(d, headR(d) - inset);
}

/** The surface point at `turn` round the head (0 the face, toward +X) and `down` from the crown, radians. */
export function headPolar(turn: number, down: number, inset: number, out: THREE.Vector3): THREE.Vector3 {
  _d.set(Math.sin(down) * Math.sin(turn), Math.cos(down), Math.sin(down) * Math.cos(turn));
  return headAt(_d, inset, out);
}

export interface HeadGrid extends Ball {
  dirs: THREE.Vector3[];
  /** The grid's points `inset` under the surface; `floor` flattens what is lower than it into the floor of the skull. */
  layer(inset: number, floor?: number): THREE.Vector3[];
}

export function headGrid(nu = 30, nv = 18): HeadGrid {
  const dirs: THREE.Vector3[] = [];
  const b = ball(nu, nv, (d, out) => { dirs.push(d.clone()); headAt(d, 0, out); });
  return {
    ...b, dirs,
    layer: (inset, floor) => dirs.map(d => {
      const p = headAt(d, inset, v3(0, 0, 0));
      if (floor !== undefined && p.y < floor) {
        // The floor of the skull: not flat, three shallow hollows stepping down to the back.
        const f = floor - 0.006 * sstep(0.02, -0.06, p.z) + 0.004 * Math.abs(p.x) / 0.08;
        if (p.y < f) { const k = (f - HEAD_C.y) / (p.y - HEAD_C.y); p.set(HEAD_C.x + (p.x - HEAD_C.x) * k, f, HEAD_C.z + (p.z - HEAD_C.z) * k); }
      }
      return p;
    }),
  };
}

export interface HeadCut {
  /** What is kept of the head: positive inside what stays, in metres from the break. */
  keep: (p: THREE.Vector3) => number;
  /** How far the scalp is torn back from the bone's edge at a point, metres. */
  retract?: (p: THREE.Vector3) => number;
  /** Blood on the outside of what is left, 0..1: `k` is the distance from the scalp's edge. */
  stain?: (p: THREE.Vector3, k: number) => number;
  /** Moves a point of the shells by how near the break it is (an edge blown outward). */
  move?: (p: THREE.Vector3, k: number, d: THREE.Vector3) => void;
  /** The scalp's inside face is seen (nothing lies under it). */
  inside?: boolean;
}

const defaultRetract = (p: THREE.Vector3) => 0.007 + 0.005 * noise(p.x * 30, p.y * 30, p.z * 30) + 0.003 * noise(p.x * 90, p.y * 90, p.z * 90);
const defaultStain = (_p: THREE.Vector3, k: number) => sstep(0.05, 0.004, k);

/** Whatever is below this is the neck's: the head's shells stop here. */
const HEAD_LOW = -0.028;

/** The scalp, or the hood: the outside of what is left, torn back from the bone, its edge showing skin over red. */
export function scalp(s: Soup, g: HeadGrid, cut: HeadCut): void {
  const outer = g.layer(0), inner = g.layer(SCALP);
  const retract = cut.retract ?? defaultRetract;
  const keepOf = (p: THREE.Vector3) => Math.min(cut.keep(p) - retract(p), p.y - HEAD_LOW);
  const keep = outer.map(keepOf);
  if (cut.move) outer.forEach((p, i) => { const k = cut.keep(p); cut.move!(p, k, g.dirs[i]!); cut.move!(inner[i]!, k, g.dirs[i]!); });
  const stain = cut.stain ?? defaultStain;
  const q = new THREE.Vector3();
  thickShell(s, {
    tris: g.tris, outer, inner, keep,
    paintOuter: (p, out, i, onCut) => {
      // The break is measured where the point was before any `move`.
      const k = onCut ? 0 : Math.max(0, cut.keep(headAt(g.dirs[i]!, 0, q)) - retract(q));
      return tissue.head(out, 0.78 + 0.22 * noise(p.x * 40, p.y * 40, p.z * 40)).stain(stain(p, k));
    },
    paintInner: cut.inside ? (p, out) => tissue.muscle(out, 0.3 + 0.25 * noise(p.x * 60, p.y * 60, p.z * 60)).blood(0.45, 0.5) : undefined,
    bands: 2,
    paintRim: (p, out, _t, band) => (band === 0
      ? tissue.head(out, 0.8).stain(0.7 + 0.3 * noise(p.x * 90, p.y * 90, p.z * 90))
      : tissue.muscle(out, 0.55 + 0.3 * noise(p.x * 120, p.y * 120, p.z * 120)).blood(0.3, 0.3)),
    rimAt: (p, t) => { if (t > 0.2) p.addScaledVector(q.copy(p).sub(HEAD_C).normalize(), -0.0006); },
  });
}

/**
 * The skull: bare, bloody bone showing between the scalp's edge and its own broken edge, the edge itself in three layers
 * (hard, spongy red, hard), and the inside of the skull, wet and dark, where the brain is gone.
 */
export function skull(s: Soup, g: HeadGrid, cut: HeadCut, o: { floor?: number; jag?: number; pale?: boolean } = {}): void {
  const outer = g.layer(SCALP), inner = g.layer(SCALP + BONE_T, o.floor ?? 0.06);
  const retract = cut.retract ?? defaultRetract;
  const raw = g.layer(0);
  // Not stopped at the neck as the scalp is: the skull's floor is the low part of its inside face.
  const keepBone = raw.map(p => cut.keep(p));
  const keepSkin = raw.map(p => cut.keep(p) - retract(p));
  if (cut.move) outer.forEach((p, i) => { const k = cut.keep(raw[i]!); cut.move!(p, k, g.dirs[i]!); cut.move!(inner[i]!, k, g.dirs[i]!); });
  const jag = o.jag ?? 0.0034;
  const q = new THREE.Vector3();
  thickShell(s, {
    tris: g.tris, outer, inner, keep: keepBone,
    // Under the scalp the bone's outside is never seen.
    skipOuter: (a, b, c) => keepSkin[a]! > 0.004 && keepSkin[b]! > 0.004 && keepSkin[c]! > 0.004,
    paintOuter: (p, out) => tissue.bone(out, 0.75 + 0.25 * noise(p.x * 70, p.y * 70, p.z * 70)).stain(0.5 + 0.45 * noise(p.x * 45, p.y * 45, p.z * 45)),
    // The inside of the skull: pale bone under a film of blood, darker and wetter low down where it pools.
    paintInner: (p, out) => {
      tissue.bone(out, 0.7 + 0.2 * noise(p.x * 60, p.y * 60, p.z * 60)).stain((o.pale ? 0.36 : 0.62) + 0.3 * noise(p.x * 22, p.y * 22, p.z * 22) + 0.4 * sstep(0.1, 0.06, p.y));
      out.wet = o.pale ? 0.3 : 0.5;
      return out;
    },
    bands: 3,
    rimMax: BONE_T * 2.6,
    paintRim: (p, out, _t, band) => {
      const n = noise(p.x * 160, p.y * 160, p.z * 160);
      return band === 1 ? tissue.sponge(out, 0.3 + 0.5 * n).blood(0.35, 0.5) : tissue.bone(out, 0.85 + 0.15 * n).stain(0.42 + 0.4 * noise(p.x * 70, p.y * 70, p.z * 70));
    },
    // A broken edge is not a flat ribbon: the spongy layer is eaten back and the tables stand proud, jagged.
    rimAt: (p, t) => {
      const n = noise(p.x * 230, p.y * 230, p.z * 230);
      q.copy(p).sub(HEAD_C).normalize();
      const along = (t > 0.2 && t < 0.8 ? -jag * 0.9 : jag * 0.5 * n);
      // Along the shell, away from what is kept: approximated by the direction of falling `keep`.
      const e = 0.002;
      const k0 = cut.keep(p);
      const gx = cut.keep(_d.set(p.x + e, p.y, p.z)) - k0, gy = cut.keep(_d.set(p.x, p.y + e, p.z)) - k0, gz = cut.keep(_d.set(p.x, p.y, p.z + e)) - k0;
      const gl = Math.hypot(gx, gy, gz) || 1;
      p.x -= (gx / gl) * along; p.y -= (gy / gl) * along; p.z -= (gz / gl) * along;
    },
  });
}

/** The brain's own shape: the two halves with the cleft between them. */
function brainAt(d: THREE.Vector3, out: THREE.Vector3): void {
  out.set(d.x * 0.071, 0.122 + d.y * 0.066, -0.012 + d.z * 0.084);
  // The cleft between the halves, and a flatter underside.
  if (d.y > -0.2) out.y -= 0.009 * Math.exp(-((d.x / 0.11) ** 2)) * sstep(-0.2, 0.3, d.y);
  if (d.y < 0) out.y = Math.max(out.y, 0.122 - 0.05);
  // Lumpy: the folds are real swellings, not only drawn on.
  const lump = noise(d.x * 5.2 + 3, d.y * 5.2, d.z * 5.2) * 0.0042 + noise(d.x * 11, d.y * 11 + 5, d.z * 11) * 0.002;
  out.x += d.x * lump; out.y += d.y * lump * (d.y > 0 ? 1 : 0.3); out.z += d.z * lump;
}

/**
 * The brain. `press` may move each of its points (flat onto a cut, down into a crater) and returns how much of a cut face
 * the point now is, 0..1: uncut it is folded pink cortex, cut it is pale white matter, wet with blood. `depth` is how far
 * the point was moved, which paints the rim of a cut as cortex.
 */
export function brain(s: Soup, press: (p: THREE.Vector3) => number, o: { nu?: number; nv?: number; blood?: (p: THREE.Vector3) => number } = {}): void {
  const from = new THREE.Vector3();
  let cutness = 0;
  blob(s, o.nu ?? 24, o.nv ?? 15, (d, out) => { brainAt(d, out); }, (p, out) => {
    from.copy(p);
    cutness = clamp01(press(p));
    const moved = from.distanceTo(p);
    const n = noise(p.x * 80, p.y * 80, p.z * 80);
    const b = o.blood?.(p) ?? 0;
    if (cutness < 0.5) return tissue.brain(out, 0.35 + 0.55 * n).blood(b + 0.16 + 0.22 * Math.max(0, noise(p.x * 30, p.y * 30, p.z * 30)), 0.2).stain(0.34 + 0.3 * noise(p.x * 24, p.y * 24, p.z * 24));
    // A cut face: the folds in section, which the shader draws, with blood lying in it.
    tissue.whiteMatter(out, 0.6 + 0.4 * n);
    out.wet = 0.5;
    // Cortex is a ribbon round the outside: thick with folds near the cut's rim, mostly white in the middle.
    out.slice = 0.7 + 0.3 * sstep(0.03, 0.006, moved);
    return out.blood(clamp01(b + 0.22 + 0.3 * Math.max(0, noise(p.x * 55, p.y * 55, p.z * 55))), 0.3).stain(0.24 + 0.3 * noise(p.x * 30, p.y * 30, p.z * 30));
  });
}

/** The cerebellum under the back of the brain, finer-folded and darker, and the stem going down to the spinal cord. */
export function hindbrain(s: Soup, press: (p: THREE.Vector3) => number): void {
  blob(s, 12, 8, (d, out) => { out.set(d.x * 0.043, 0.071 + d.y * 0.02, -0.058 + d.z * 0.03); }, (p, out) => {
    const c = clamp01(press(p));
    tissue.brain(out, 0.25 + 0.3 * noise(p.x * 140, p.y * 140, p.z * 140)).tint(new THREE.Color(0x9a5a60), 0.5);
    if (c > 0.5) { out.sulci = 0; out.slice = 0.8; } else out.sulci = 0.85;
    return out.blood(0.15 + 0.2 * c);
  });
}

/** The neck under a head that is still on it: a plain column from inside the body up into the head. */
export function neckColumn(s: Soup, stain: (p: THREE.Vector3) => number, o: { top?: number; bottom?: number; nu?: number } = {}): void {
  const nu = o.nu ?? 24;
  const top = o.top ?? 0.045, bottom = o.bottom ?? -0.115;
  const rows = [0, 0.25, 0.5, 0.75, 1].map(t => mix(bottom, top, t));
  // Wider toward the shoulders, as a neck is.
  loft(s, rows.map(y => ring(v3(0, y, NECK_AXIS_Z), v3(0, 1, 0), v3(0, 0, 1), nu, () => NECK_R * (1 + 0.16 * sstep(-0.015, -0.11, y)))),
    (p, out) => tissue.neck(out, 0.75 + 0.25 * noise(p.x * 40, p.y * 40, p.z * 40)).stain(stain(p)));
}

/** A drip down the outside of the head from `down0` to `down1` (radians from the crown) at `turn` round it. */
export function headDrip(s: Soup, turn: number, down0: number, down1: number, width = 0.006, o: { thick?: number } = {}): void {
  const len = (down1 - down0) * 0.1;
  drip(s, (t, across, lift, out) => {
    const down = mix(down0, down1, t ** 1.1);
    const w = across * width * 0.5 / (0.1 * Math.max(0.3, Math.sin(down)));
    headPolar(turn + w + Math.sin(t * 6 + turn * 5) * 0.02 * t, down, -lift, out);
  }, { n: Math.max(6, Math.round(len / 0.0075)), thick: o.thick });
}

/** An eye out of its socket: a wet ball looking along `look`, on a cord of nerve back to `root`. */
export function eyeball(s: Soup, at: THREE.Vector3, look: THREE.Vector3, root: THREE.Vector3, r = 0.0125): void {
  const l = look.clone().normalize();
  blob(s, 10, 8, (d, out) => { out.copy(at).addScaledVector(d, r); }, (p, out) => {
    const a = _d.copy(p).sub(at).normalize().dot(l);
    out.set(new THREE.Color(0xe6e0d2), 1);
    if (a > 0.93) return out.set(new THREE.Color(0x070707), 1);
    if (a > 0.78) return out.set(new THREE.Color(0x3d5a4a), 1);
    return out.tint(new THREE.Color(0x9a1418), sstep(0.2, -0.7, a) * 0.85 + 0.15 * Math.max(0, noise(p.x * 400, p.y * 400, p.z * 400)));
  });
  const back = at.clone().addScaledVector(l, -r * 0.9);
  const mid = back.clone().lerp(root, 0.5);
  mid.y -= back.distanceTo(root) * 0.25;
  tube(s, curve([root, mid, back], 6), (_i, t) => 0.0032 - 0.001 * t, (p, out) => tissue.cord(out, 0.7).tint(new THREE.Color(0xa0303a), 0.6).blood(0.3 * Math.max(0, noise(p.x * 200, p.y * 200, p.z * 200))), { sides: 5 });
}

/** A scrap of torn tissue hanging from `a`: a flat tapering ribbon with a twist, not a tube. */
export function scrap(s: Soup, a: THREE.Vector3, b: THREE.Vector3, w: number, paint: Painter, sag = 0.25): void {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= a.distanceTo(b) * sag;
  tube(s, curve([a, mid, b], 6), (_i, t) => w * (1 - 0.7 * t ** 1.5), paint, { sides: 6, squash: 0.28, start: 'open' });
}

/** The point of the head's surface at height `y` and `turn` round it, `inset` under the surface. */
export function headRing(y: number, turn: number, inset: number, out: THREE.Vector3): THREE.Vector3 {
  let lo = 0.05, hi = Math.PI - 0.05;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (headPolar(turn, mid, inset, out).y > y) lo = mid; else hi = mid;
  }
  return headPolar(turn, (lo + hi) / 2, inset, out);
}

/** How far down from the crown the scalp's torn edge is at `turn`: where a drip starts. */
export function edgeDown(cut: HeadCut, turn: number): number {
  const p = new THREE.Vector3();
  const retract = cut.retract ?? defaultRetract;
  for (let down = 0.05; down < Math.PI - 0.3; down += 0.02) {
    headPolar(turn, down, 0, p);
    if (cut.keep(p) - retract(p) > 0.001) return down;
  }
  return Math.PI - 0.3;
}

/**
 * Meat filling the whole head under the bone, pressed onto a cut: the dark red backing a cut face needs, so that nothing
 * shows through between the brain, the bone and whatever else lies in it.
 */
export function headFill(s: Soup, press: (p: THREE.Vector3) => number, o: { nu?: number; nv?: number; inset?: number } = {}): void {
  blob(s, o.nu ?? 20, o.nv ?? 12, (d, out) => { headAt(d, o.inset ?? SCALP + BONE_T * 0.6, out); }, (p, out) => {
    const c = press(p);
    return tissue.muscle(out, c ? 0.25 + 0.3 * noise(p.x * 70, p.y * 70, p.z * 70) : 0.2).blood(0.45 + 0.3 * Math.max(0, noise(p.x * 40, p.y * 40, p.z * 40)), 0.6);
  });
}

