/** Player ray tests shared by the client, Quick Host and the headless dedicated server. */
import { PVP_PLAYER_FLAG as F, type PvpHitZone } from './types';

export type PvpStance = 'stand' | 'crouch' | 'slide';
export const stanceOf = (flags: number): PvpStance => (flags & F.slide ? 'slide' : flags & F.crouch ? 'crouch' : 'stand');

/** A capsule in the body's own frame: +Y up, -Z ahead, +X to its right; the origin is between the feet. */
type Capsule = readonly [ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number];
interface BodyShape {
  head: readonly [x: number, y: number, z: number, r: number];
  torso: Capsule;
  limbs: readonly Capsule[];
}

const pair = (c: Capsule): Capsule[] => [c, [-c[0], c[1], c[2], -c[3], c[4], c[5], c[6]]];

/** Where the drawn body is in each stance (`RemotePlayerManager.pose` draws to the same numbers). */
const SHAPES: Readonly<Record<PvpStance, BodyShape>> = {
  stand: {
    head: [0, 1.6, -0.03, 0.17],
    torso: [0, 0.96, 0, 0, 1.36, -0.02, 0.27],
    limbs: [...pair([0.13, 0.9, 0, 0.15, 0.12, 0, 0.13]), ...pair([0.31, 1.36, -0.02, 0.2, 1.16, -0.42, 0.09])],
  },
  crouch: {
    head: [0, 0.97, -0.3, 0.17],
    torso: [0, 0.46, -0.02, 0, 0.78, -0.2, 0.27],
    limbs: [...pair([0.14, 0.42, 0, 0.17, 0.12, -0.36, 0.14]), ...pair([0.31, 0.78, -0.2, 0.2, 0.66, -0.6, 0.09])],
  },
  slide: {
    head: [0, 0.72, 0.46, 0.17],
    torso: [0, 0.33, 0.03, 0, 0.57, 0.32, 0.26],
    limbs: [...pair([0.13, 0.3, 0, 0.15, 0.2, -0.9, 0.13]), ...pair([0.3, 0.57, 0.32, 0.2, 0.52, -0.12, 0.09])],
  },
};

/** Entry distance of a ray into a sphere, or -1. A ray that starts inside enters at 0. */
function raySphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cy: number, cz: number, r: number): number {
  const x = ox - cx, y = oy - cy, z = oz - cz;
  const b = x * dx + y * dy + z * dz;
  const c = x * x + y * y + z * z - r * r;
  if (c <= 0) return 0;
  const h = b * b - c;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  return t >= 0 ? t : -1;
}

/** Entry distance of a ray into a capsule, or -1. */
function rayCapsule(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, c: Capsule): number {
  const bax = c[3] - c[0], bay = c[4] - c[1], baz = c[5] - c[2];
  const oax = ox - c[0], oay = oy - c[1], oaz = oz - c[2];
  const baba = bax * bax + bay * bay + baz * baz;
  const bard = bax * dx + bay * dy + baz * dz;
  const baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = dx * oax + dy * oay + dz * oaz;
  const oaoa = oax * oax + oay * oay + oaz * oaz;
  const r = c[6];
  const a = baba - bard * bard;
  if (a > 1e-9) {
    const b = baba * rdoa - baoa * bard;
    const k = baba * oaoa - baoa * baoa - r * r * baba;
    const h = b * b - a * k;
    if (h < 0) return -1;
    const t = (-b - Math.sqrt(h)) / a;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t >= 0 ? t : k <= 0 ? 0 : -1;
  }
  // The round ends, and a ray that runs along the axis.
  const t0 = raySphere(ox, oy, oz, dx, dy, dz, c[0], c[1], c[2], r);
  const t1 = raySphere(ox, oy, oz, dx, dy, dz, c[3], c[4], c[5], r);
  return t0 < 0 ? t1 : t1 < 0 ? t0 : Math.min(t0, t1);
}

export interface PvpBodyHit {
  zone: PvpHitZone;
  /** Metres along the ray. */
  dist: number;
}

/**
 * Does a ray hit a player standing at (px, py, pz), feet on that point, facing `yaw`? `dir` is a unit vector. The head wins
 * over the torso and the torso over a limb wherever the ray passes through more than one, so an arm held in front of the
 * chest never turns a chest shot into a limb shot. Fills `out` and returns true on a hit within `maxDist`.
 */
export function intersectPlayerHitbox(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number,
  px: number, py: number, pz: number, yaw: number, stance: PvpStance, out: PvpBodyHit,
): boolean {
  const rx = ox - px, ry = oy - py, rz = oz - pz;
  // Nothing of a body is further than this from its middle.
  const mx = rx, my = ry - 0.85, mz = rz;
  const along = -(mx * dx + my * dy + mz * dz);
  const off = mx * mx + my * my + mz * mz - along * along;
  if (off > 1.5 * 1.5 || along < -1.5 || along > maxDist + 1.5) return false;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const lox = rx * cos - rz * sin, loz = rx * sin + rz * cos;
  const ldx = dx * cos - dz * sin, ldz = dx * sin + dz * cos;
  const shape = SHAPES[stance];
  const h = shape.head;
  let t = raySphere(lox, ry, loz, ldx, dy, ldz, h[0], h[1], h[2], h[3]);
  let zone: PvpHitZone = 'head';
  if (t < 0) {
    t = rayCapsule(lox, ry, loz, ldx, dy, ldz, shape.torso);
    zone = 'torso';
  }
  if (t < 0) {
    zone = 'limb';
    for (let i = 0; i < shape.limbs.length; i++) {
      const tl = rayCapsule(lox, ry, loz, ldx, dy, ldz, shape.limbs[i]);
      if (tl >= 0 && (t < 0 || tl < t)) t = tl;
    }
  }
  if (t < 0 || t > maxDist) return false;
  out.zone = zone;
  out.dist = t;
  return true;
}
