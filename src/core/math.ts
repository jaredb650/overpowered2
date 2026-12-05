import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => clamp((v - a) / (b - a));
export const remap = (v: number, a: number, b: number, c: number, d: number) => lerp(c, d, invLerp(a, b, v));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = invLerp(a, b, v);
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential approach. `rate` is 1/seconds. */
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
export const dampAngle = (a: number, b: number, rate: number, dt: number) =>
  a + wrapAngle(b - a) * (1 - Math.exp(-rate * dt));

/** Mulberry32. Deterministic RNG for map generation and tests. */
export function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = (lo = 0, hi = 1) => lo + Math.random() * (hi - lo);
export const randInt = (lo: number, hi: number) => Math.floor(rand(lo, hi + 1));
export const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]!;
export const chance = (p: number) => Math.random() < p;

const _v = new THREE.Vector3();
/** Uniform random unit vector written into `out`. `random`: where the numbers come from, when not `Math.random`. */
export function randomUnit(out: THREE.Vector3, random: () => number = Math.random): THREE.Vector3 {
  const z = -1 + random() * 2;
  const a = random() * TAU;
  const r = Math.sqrt(1 - z * z);
  return out.set(r * Math.cos(a), z, r * Math.sin(a));
}
/**
 * Random direction within `angle` radians of `dir`, written into `out`. `random`: a seeded source, so two machines given the
 * same seed draw the same spread (co-op: a friend's pellets, weapons/watch.ts).
 */
export function randomInCone(dir: THREE.Vector3, angle: number, out: THREE.Vector3, random: () => number = Math.random): THREE.Vector3 {
  randomUnit(_v, random);
  out.copy(dir).addScaledVector(_v, Math.tan(angle) * Math.sqrt(random()));
  return out.normalize();
}

/**
 * Random direction strictly inside `angle` radians of the unit vector `dir`, written into `out` (which may be `dir`): an
 * off-axis angle `angle * sqrt(u)` and a roll about `dir` from its own level right and up, so it lands evenly over the disc and
 * never past its edge. `randomInCone` adds a random vector and normalizes, which can stray a hair past `angle`. For the SPRIG's
 * Auto Sear, whose rounds must all land inside the circle on the crosshair (weapons/sprig.ts). Two numbers from `random`.
 */
export function randomInConeExact(dir: THREE.Vector3, angle: number, out: THREE.Vector3, random: () => number = Math.random): THREE.Vector3 {
  const t = angle * Math.sqrt(random());
  const a = random() * TAU;
  const dx = dir.x, dy = dir.y, dz = dir.z;
  // Right = dir x up (level), up' = right x dir: both at right angles to dir and to each other.
  let rx = -dz, rz = dx;
  let rl = Math.sqrt(rx * rx + rz * rz);
  if (rl < 1e-6) { rx = 1; rz = 0; rl = 1; }
  rx /= rl;
  rz /= rl;
  const ux = -rz * dy, uy = rz * dx - rx * dz, uz = rx * dy;
  const ca = Math.cos(a) * Math.sin(t), sa = Math.sin(a) * Math.sin(t), ct = Math.cos(t);
  return out.set(dx * ct + rx * ca + ux * sa, dy * ct + uy * sa, dz * ct + rz * ca + uz * sa).normalize();
}

/** A cone's stretch across and up (a gun row's `ellipse`): each a multiplier on its half-angle. */
export interface Ellipse {
  readonly x: number;
  readonly y: number;
}

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const UP_Y = new THREE.Vector3(0, 1, 0);

/**
 * A pellet's direction in a gun's pattern: `randomInCone` when `ellipse` is undefined (the same draws, so a round cone is as it
 * always was), else the same draw stretched `ellipse.x` times across and `ellipse.y` times up and down, about the level right
 * and the up of `dir` (screen horizontal and vertical for the eye that aims it). It takes as many numbers from `random` as
 * `randomInCone`, so a co-op seed draws the same pattern on every screen.
 */
export function randomInSpread(dir: THREE.Vector3, angle: number, ellipse: Ellipse | undefined, out: THREE.Vector3, random: () => number = Math.random): THREE.Vector3 {
  if (!ellipse) return randomInCone(dir, angle, out, random);
  randomUnit(_v, random);
  const r = Math.sqrt(random());
  _right.crossVectors(dir, UP_Y);
  if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0);
  _right.normalize();
  _up.crossVectors(_right, dir).normalize();
  const across = _v.dot(_right) * Math.tan(angle * ellipse.x) * r;
  const upDown = _v.dot(_up) * Math.tan(angle * ellipse.y) * r;
  out.copy(dir).addScaledVector(_right, across).addScaledVector(_up, upDown);
  return out.normalize();
}

/**
 * Mulberry32 as one reusable object: `seed` it, then `next` is a `() => number` to hand to `randomInCone`. Nothing is
 * allocated a shot.
 */
export class SeededRandom {
  private s = 0;
  readonly next = (): number => {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  seed(seed: number): () => number {
    this.s = seed >>> 0;
    return this.next;
  }
}
