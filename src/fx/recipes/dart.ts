import * as THREE from 'three';
import type { TracerKind } from '../../core/contracts';
import { TAU, rand } from '../../core/math';
import type { FxCore } from '../core';
import { hot, type Rgb } from '../layers/shared';
import { tangents } from './bursts';

/**
 * The Sabot's dart in flight (owner, 2026-12-30: "the tracer effect is cheesy"; before, a white-blue needle ruled from the muzzle to the
 * wall with a string of puffs). Now what is seen is what a discarding round does:
 *
 * - Three amber petals let go of the dart just off the muzzle, flung out in a three-pointed star, tumble away downrange and clatter.
 * - The dart itself is a short white-hot needle that crosses the shot in a frame or three, its light all in its head.
 * - Behind it the air is torn, not painted: a hair of heat that cools to vapour and breaks up, bent light down the path, and bent hoops
 *   that snap open one after the other where it went by.
 *
 * `dartFast` is the accelerator's: near instant, a longer, whiter needle, more hoops and closer. `dartPyro` burns all the way: it drops
 * sparks along its path. A shot that goes on past a wall, or bends to the next man, is one shot: its later pieces start when it gets there.
 */
export type DartKind = Extract<TracerKind, 'dart' | 'dartFast' | 'dartPyro'>;
export const isDartKind = (kind: TracerKind): kind is DartKind => kind === 'dart' || kind === 'dartFast' || kind === 'dartPyro';

interface DartFx {
  bolt: { speed: number; length: number; width: number; color: Rgb; core: number; minPx: number };
  nose: { length: number; width: number; color: Rgb; core: number; minPx: number };
  vapor: { linger: number; width: number; wander: number; alpha: number; color: Rgb; heat: Rgb };
  /** The thread of heat down the middle of the vapour. */
  thread: Rgb;
  shimmer: { radius: number; linger: number; strength: number };
  /** Bent hoops: the first this far out, one every so many metres, how many, how wide, how long and how strong. */
  hoops: { first: number; every: number; most: number; radius: number; life: number; strength: number };
}

const plain: DartFx = {
  bolt: { speed: 1300, length: 8, width: 0.013, color: hot(0xffe4bd, 2.5), core: 7, minPx: 1.1 },
  nose: { length: 0.6, width: 0.024, color: hot(0xfff6e4, 3), core: 10, minPx: 1.7 },
  vapor: { linger: 0.55, width: 0.026, wander: 0.1, alpha: 0.62, color: hot(0xd4dee8, 0.9), heat: hot(0xffc489, 1.9) },
  thread: hot(0xffa45a, 1.5),
  shimmer: { radius: 0.06, linger: 0.24, strength: 0.6 },
  hoops: { first: 4, every: 6.5, most: 5, radius: 0.42, life: 0.16, strength: 0.5 },
};

export const DARTS: Record<DartKind, DartFx> = {
  dart: plain,
  dartFast: {
    thread: hot(0xffb878, 2.2),
    bolt: { ...plain.bolt, speed: 3000, length: 18, width: 0.013, color: hot(0xfff0dc, 3.2), core: 9 },
    nose: { ...plain.nose, length: 0.9, width: 0.026 },
    vapor: { ...plain.vapor, linger: 0.75, width: 0.022, wander: 0.07, alpha: 0.7, heat: hot(0xffd9b0, 2.6) },
    shimmer: { radius: 0.07, linger: 0.38, strength: 0.9 },
    hoops: { first: 3, every: 3.5, most: 10, radius: 0.34, life: 0.2, strength: 0.9 },
  },
  dartPyro: {
    ...plain,
    thread: hot(0xff6a1c, 3),
    bolt: { ...plain.bolt, width: 0.019, color: hot(0xffb45a, 3.6), core: 8 },
    nose: { ...plain.nose, width: 0.036, color: hot(0xfff2c8, 4) },
    vapor: { ...plain.vapor, linger: 0.6, width: 0.03, alpha: 0.6, heat: hot(0xff7a26, 3) },
  },
};

/** The petals: how far out they let go, how fast they go on and apart, how long they lie before they fade. */
export const PETALS = { at: 0.5, on: 8.5, apart: 2.9, up: 1.5, size: 0.046, life: 3.4, gravity: -13, bounce: 0.36 } as const;
const PETAL_CODE = 4;
const AMBER = hot(0xc8701c, 0.95);
const EMBER = hot(0xffa040, 3.4);

/** Seconds after one piece that the next may still be the same dart's, if it starts where that ended. */
const CHAIN = 0.2;
const chain = { core: null as FxCore | null, at: -1, end: new THREE.Vector3(), arrive: 0, left: 0 };
const _dir = new THREE.Vector3();
const _t = new THREE.Vector3();
const _b = new THREE.Vector3();

/** One piece of its flight: from the muzzle, a wall's far face or the last man, to what it met next. */
export function dart(core: FxCore, from: THREE.Vector3, to: THREE.Vector3, kind: DartKind): void {
  const f = DARTS[kind];
  _dir.subVectors(to, from);
  const dist = _dir.length();
  if (dist < 1e-3) return;
  _dir.multiplyScalar(1 / dist);
  const now = core.now;
  // A seeking dart's later legs come a few frames apart (weapons/seeker.ts): still the one dart, with its petals long gone.
  const on = chain.core === core && now >= chain.at && now - chain.at < CHAIN && chain.end.distanceToSquared(from) < (now === chain.at ? 4 : 0.25);
  const birth = on ? Math.max(now, chain.arrive) : now;
  if (!on) {
    chain.left = f.hoops.most;
    petals(core, from, dist);
  }
  chain.core = core;
  chain.at = now;
  chain.end.copy(to);
  const { speed } = f.bolt;
  chain.arrive = birth + dist / speed;

  const b = f.bolt, n = f.nose, v = f.vapor, s = f.shimmer;
  core.lines.bolt(from, to, b.color, b.width, birth, speed, b.length, b.core, b.minPx);
  core.lines.bolt(from, to, n.color, n.width, birth, speed, n.length, n.core, n.minPx);
  core.vapor.add(from, to, birth, speed, v.linger, v.color, v.alpha, v.width, v.wander, v.heat, Math.random() * 100);
  // The path itself still hot: a thread that comes apart while it cools.
  core.vapor.add(from, to, birth, speed, v.linger * 0.55, f.thread, 0.5, v.width * 0.45, v.wander * 0.6, v.heat, Math.random() * 100);
  if (dist > 1) core.shimmer.tube(from.x, from.y, from.z, to.x, to.y, to.z, s.radius, birth, speed, s.linger, s.strength, on ? 1 : 0);
  const h = f.hoops;
  for (let d = on ? h.every * 0.5 : h.first; d < dist - 0.8 && chain.left > 0; d += h.every, chain.left--) {
    core.shimmer.hoop(from.x + _dir.x * d, from.y + _dir.y * d, from.z + _dir.z * d, _dir.x, _dir.y, _dir.z, h.radius, birth + d / speed, h.life, h.strength);
  }
  if (kind === 'dartPyro') {
    const most = Math.min(26, Math.floor(dist * 0.9));
    const e = core.streaks.begin(EMBER, core.birth, 0.5, -7, -1e6, 0.01, 0.4);
    for (let i = 0; i < most; i++) {
      const d = 2 + Math.random() * (dist - 2);
      e.add(from.x + _dir.x * d, from.y + _dir.y * d, from.z + _dir.z * d, _dir.x * 6 + rand(-1.4, 1.4), _dir.y * 6 + rand(-0.6, 1.2), _dir.z * 6 + rand(-1.4, 1.4), rand(0.002, 0.005));
    }
  }
}

/** Three petals off the dart, a third of a turn apart. Against a near wall they are thrown no further than it. `_dir` is the shot's way. */
function petals(core: FxCore, from: THREE.Vector3, dist: number): void {
  if (dist < 1) return;
  tangents(_dir, _t, _b);
  const x = from.x + _dir.x * PETALS.at, y = from.y + _dir.y * PETALS.at, z = from.z + _dir.z * PETALS.at;
  const floor = core.floorAt(x, y, z);
  const on = Math.min(PETALS.on, dist * 1.3);
  const c = core.chips.begin('petal', AMBER, core.birth, PETALS.life, PETALS.gravity, floor, PETALS.bounce, 0.5, 0.86);
  // Their clatter, once for the three, where they come down (`CASINGS` in fx/index.ts: the petal is its fifth).
  const h = y - floor;
  if (floor > -1e5 && h >= 0) {
    const t = (PETALS.up + Math.sqrt(PETALS.up ** 2 - 2 * PETALS.gravity * h)) / -PETALS.gravity;
    core.bookTinkle(t, x + _dir.x * on * t * 0.8, floor, z + _dir.z * on * t * 0.8, PETAL_CODE + 0.5);
  }
  const start = rand(0, TAU);
  for (let i = 0; i < 3; i++) {
    const a = start + (i * TAU) / 3 + rand(-0.15, 0.15);
    const ca = Math.cos(a), sa = Math.sin(a);
    const ox = _t.x * ca + _b.x * sa, oy = _t.y * ca + _b.y * sa, oz = _t.z * ca + _b.z * sa;
    const apart = PETALS.apart * rand(0.8, 1.2), go = on * rand(0.75, 1.1);
    const vx = _dir.x * go + ox * apart, vy = _dir.y * go + oy * apart + PETALS.up, vz = _dir.z * go + oz * apart;
    c.add(x + ox * 0.03, y + oy * 0.03, z + oz * 0.03, vx, vy, vz, PETALS.size, rand(-34, 34), rand(-34, 34), rand(-20, 20));
  }
}
