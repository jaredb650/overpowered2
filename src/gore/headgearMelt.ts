/**
 * Headgear in the fire (the owner, 2026-12-02: "we arent melting helmets to reveal the skulls we made"). A helmet (any prop
 * worn on the head bone: the Trooper's, the Gunner's bucket, the Rocketeer's with its monocle, the Riot dome, an Endless
 * Humans plate helmet) burns with the man under it, from the same burn every screen already has: how far the fire has
 * opened the skin at his brow (`Character.fireOpenOver`), and thermite's rate.
 *
 *  - It blackens (his kit's charred material) and blisters as soon as the fire reaches his head (`from`).
 *  - It goes soft: the crown sinks, the lower shell spreads and slumps forward over the face, and the rim runs down in
 *    drips (`deformHeadgear`, a real change of its shape on a pooled copy of its mesh, not the prop moved about).
 *  - By the time his face has burnt through (`through`) it has sloughed off, alive or dead, and drops as a charred,
 *    misshapen piece that slumps flatter where it lands; the burnt face is what is left.
 *
 * Its progress `m` (0..1, past 1 once it is lying in a heap) never goes back, and moves toward what his brow says at no more
 * than `speed` a second times his fire's rate (thermite's 6), so a sudden flash still shows a melt, and thermite runs it
 * as fast as it runs the rest of his fire. Nothing here goes on the wire: the drips come from his uid.
 */
import * as THREE from 'three';
import { clamp } from '../core/math';

export const HeadgearTuning = {
  /** Burn-open at his brow where it starts to blacken and blister, and where his face has burnt through: off by then. */
  from: 0.04,
  through: 0.45,
  /** The most it melts in a second of ordinary fire (times the fire's rate). */
  speed: 0.85,
  /** Share of its blister phase in the melt, and the blisters' height (share of its size). */
  blisterBy: 0.35,
  blister: 0.045,
  /** At full melt: the crown sinks this share of its height, the lower shell spreads, the whole slumps forward. */
  sag: 0.34,
  spread: 0.16,
  forward: 0.16,
  /** Drips round the rim: how many, the longest (share of its height), and how wide each (radians). */
  drips: 7,
  drip: 0.6,
  dripWidth: 0.32,
  /** Where it lies, it goes on to this, flatter, over `slump` seconds. */
  heap: 1.4,
  slump: 1.6,
  /** Melting or lying at once, at most; past it the oldest lying one is taken. */
  pieces: 16,
  /** Pieces whose shape is redrawn in one frame, at most, and the least change worth a redraw. */
  perFrame: 6,
  step: 0.012,
};

/** How far the headgear should have melted, 0..1, for this burn-open at his brow. */
export function meltTarget(headOpen: number): number {
  const t = HeadgearTuning;
  const u = clamp((headOpen - t.from) / (t.through - t.from));
  return u * u * (3 - 2 * u) * (headOpen > t.from ? 1 : 0);
}

/** One step of its melt toward `target`: never back, and at most `speed * rate` a second. */
export function advanceMelt(m: number, target: number, dt: number, rate = 1): number {
  if (target <= m) return m;
  // The last step lands on it: the smoothstep reaches 1 only at `through` itself.
  const t = target >= 0.995 ? 1 : target;
  return Math.min(t, m + HeadgearTuning.speed * Math.max(1, rate) * Math.max(0, dt));
}

/** A small hash noise in 0..1 for the lattice point (i, j, k). */
function hash3(i: number, j: number, k: number, seed: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(k, 0x9e3779b1) ^ Math.imul(seed | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in 0..1. */
function noise3(x: number, y: number, z: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const fx = x - i, fy = y - j, fz = z - k;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const a = hash3(i, j, k, seed) + (hash3(i + 1, j, k, seed) - hash3(i, j, k, seed)) * u;
  const b = hash3(i, j + 1, k, seed) + (hash3(i + 1, j + 1, k, seed) - hash3(i, j + 1, k, seed)) * u;
  const c = hash3(i, j, k + 1, seed) + (hash3(i + 1, j, k + 1, seed) - hash3(i, j, k + 1, seed)) * u;
  const d = hash3(i, j + 1, k + 1, seed) + (hash3(i + 1, j + 1, k + 1, seed) - hash3(i, j + 1, k + 1, seed)) * u;
  const ab = a + (b - a) * v;
  const cd = c + (d - c) * v;
  return ab + (cd - ab) * w;
}

/** Where its drips hang (radians round it) and how long each is (0..1), from the wearer's uid. */
export function dripsFor(seed: number, angles: Float32Array, lengths: Float32Array): void {
  const n = angles.length;
  for (let i = 0; i < n; i++) {
    angles[i] = ((i + 0.15 + hash3(i, 7, 3, seed) * 0.7) / n) * Math.PI * 2;
    lengths[i] = 0.35 + 0.65 * hash3(i, 11, 5, seed);
  }
}

/** The box a shape is melted within: its lowest and highest y, its middle in x and z, and its height. */
export interface MeltBox { y0: number; h: number; cx: number; cz: number; size: number }

export function meltBoxOf(pos: ArrayLike<number>, count: number, out: MeltBox): MeltBox {
  // By where most of it is, not its extremes: an aerial, a monocle arm or a strap would set the scale of the whole melt.
  const ys = new Float32Array(count), xs = new Float32Array(count), zs = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    xs[i] = pos[i * 3]!;
    ys[i] = pos[i * 3 + 1]!;
    zs[i] = pos[i * 3 + 2]!;
  }
  ys.sort(); xs.sort(); zs.sort();
  const at = (a: Float32Array, q: number) => a[Math.min(count - 1, Math.max(0, Math.round(q * (count - 1))))]!;
  const y0 = ys[0]!, y1 = at(ys, 0.97);
  const x0 = at(xs, 0.02), x1 = at(xs, 0.98), z0 = at(zs, 0.02), z1 = at(zs, 0.98);
  out.y0 = y0;
  out.h = Math.max(1e-4, y1 - y0);
  out.cx = (x0 + x1) / 2;
  out.cz = (z0 + z1) / 2;
  out.size = Math.max(out.h, x1 - x0, z1 - z0);
  return out;
}

/**
 * Its shape at melt `m` (0..1, up to `heap` lying on the floor): from its own positions (`pos`) into
 * `out`. Blisters first, then the sag, the spread, the slump over the face and the drips off the rim. Allocates nothing.
 */
export function deformHeadgear(
  pos: ArrayLike<number>, count: number, box: MeltBox, m: number,
  seed: number, dripAngles: Float32Array, dripLengths: Float32Array, out: Float32Array,
): void {
  const t = HeadgearTuning;
  const H = box.h;
  const soft = clamp(m / 1);
  const heap = Math.max(0, m - 1);
  const blister = clamp(m / t.blisterBy) * (1 - 0.6 * soft) * t.blister * box.size;
  const sagK = t.sag * H * (Math.pow(soft, 1.2) + heap * 1.6);
  const spreadK = t.spread * (soft + heap * 1.2);
  const forwardK = t.forward * H * soft;
  const dripK = t.drip * H * Math.pow(soft, 1.6) * (1 - heap * 0.5);
  const freq = 1 / Math.max(0.01, box.size * 0.11);
  const nd = dripAngles.length;
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    let x = pos[o]!, y = pos[o + 1]!, z = pos[o + 2]!;
    const u = clamp((y - box.y0) / H);
    // Blisters: raised outward where a coarse noise peaks. Outward from its middle and not along the normal: the shape is a
    // function of where a vertex is alone, so vertices split along a hard edge move together and no crack opens.
    if (blister > 0) {
      const n = noise3(x * freq, y * freq, z * freq, seed);
      if (n > 0.55) {
        const b = ((n - 0.55) / 0.45) * blister;
        const ox = x - box.cx, oy = y - (box.y0 + 0.25 * H), oz = z - box.cz;
        const l = Math.hypot(ox, oy, oz) || 1;
        x += (ox / l) * b; y += (oy / l) * b; z += (oz / l) * b;
      }
    }
    const rx = x - box.cx, rz = z - box.cz;
    // Drips: the rim runs down in a few long tongues, thinner at the tip.
    let drip = 0;
    if (dripK > 0 && u < 0.5) {
      const a = Math.atan2(rz, rx);
      let best = 0;
      for (let d = 0; d < nd; d++) {
        let da = Math.abs(a - dripAngles[d]!);
        if (da > Math.PI) da = Math.PI * 2 - da;
        const k = da < t.dripWidth * 2.5 ? Math.exp(-(da * da) / (t.dripWidth * t.dripWidth)) * dripLengths[d]! : 0;
        if (k > best) best = k;
      }
      const low = (0.5 - u) / 0.5;
      drip = best * low * low;
    }
    // The lower shell spreads as it softens, the crown draws in a little, the tongues of a drip narrow.
    const r = 1 + spreadK * (1 - u) - 0.06 * soft * u - 0.3 * drip * soft;
    x = box.cx + rx * r;
    z = box.cz + rz * r;
    // The crown sinks most, lumpy; the whole slides forward over the face; the drips hang below the rim.
    const lump = 0.75 + 0.5 * noise3(x * freq * 0.5, 3.1, z * freq * 0.5, seed + 1);
    y -= sagK * Math.pow(u, 1.5) * lump + dripK * drip;
    z += forwardK * u;
    // What stands up out of it (an aerial, a strap) wilts over into it.
    const above = (pos[o + 1]! - box.y0) / H - 1;
    if (above > 0 && soft > 0) {
      const wilt = Math.min(1, soft * 1.4);
      const l = Math.hypot(rx, rz) || 1;
      y -= above * H * 0.8 * wilt;
      x += (rx / l) * above * H * 0.6 * wilt;
      z += (rz / l) * above * H * 0.6 * wilt;
    }
    out[o] = x; out[o + 1] = y; out[o + 2] = z;
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

function addTo(out: Float32Array, v: number): void {
  out[v * 3] = out[v * 3]! + _c.x;
  out[v * 3 + 1] = out[v * 3 + 1]! + _c.y;
  out[v * 3 + 2] = out[v * 3 + 2]! + _c.z;
}

/** Normals of `pos` (by `index`, or every three vertices a triangle) into `out`, weighted by area. Allocates nothing. */
export function normalsOf(pos: Float32Array, index: ArrayLike<number> | null, count: number, out: Float32Array): void {
  out.fill(0, 0, count * 3);
  const tris = index ? index.length / 3 : count / 3;
  for (let t = 0; t < tris; t++) {
    const i0 = index ? index[t * 3]! : t * 3, i1 = index ? index[t * 3 + 1]! : t * 3 + 1, i2 = index ? index[t * 3 + 2]! : t * 3 + 2;
    _a.set(pos[i1 * 3]! - pos[i0 * 3]!, pos[i1 * 3 + 1]! - pos[i0 * 3 + 1]!, pos[i1 * 3 + 2]! - pos[i0 * 3 + 2]!);
    _b.set(pos[i2 * 3]! - pos[i0 * 3]!, pos[i2 * 3 + 1]! - pos[i0 * 3 + 1]!, pos[i2 * 3 + 2]! - pos[i0 * 3 + 2]!);
    _c.crossVectors(_a, _b);
    addTo(out, i0);
    addTo(out, i1);
    addTo(out, i2);
  }
  for (let i = 0; i < count; i++) {
    const x = out[i * 3]!, y = out[i * 3 + 1]!, z = out[i * 3 + 2]!;
    const l = Math.hypot(x, y, z) || 1;
    out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
  }
}
