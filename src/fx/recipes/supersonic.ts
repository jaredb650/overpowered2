import * as THREE from 'three';
import type { TracerKind } from '../../core/contracts';
import type { FxCore } from '../core';
import { hot, type Rgb } from '../layers/shared';

/**
 * The fast rifle rounds: the Awl's (`scout`) and every long barrel's (`scoutLong`: the Gimlet's, the Shear's and the Awl's
 * own). Owner, 2026-12-02: the old look, three ruled lines laid muzzle to impact at once, read as a laser and not a bullet.
 * What says "very fast" now is motion and torn air, never a constant-width line:
 *
 * - The bolt (`LineLayer.bolt`): a short dart that crosses a 50 m shot in two and a half frames (three for the Awl's). Its
 *   light is in a rounded white head and dies away down a tapered tail, it flickers frame to frame, and a hot nose rides on it.
 * - The wake (`VaporLayer`): a thread of torn air uncovered behind the bolt as it goes. For a few hundredths of a second each
 *   point of it gives off a little warm light (the hot streak chasing the head); then it is cold vapour that widens, wanders off
 *   the line in slow waves, rises a touch, breaks into pieces and is gone, from the muzzle forward, in about half a second.
 * - The long barrel also bends the air along the path (`ShimmerLayer.tube`, the Heat Slug's refraction, weaker and thinner).
 *
 * Warm only on what the player's round is doing (the bolt, the nose, the heat); the air it leaves is the world's cold grey.
 * Everything is written once, when the shot is fired, into three fixed rings; nothing is allocated and nothing is touched again.
 * A shot that goes on past a wall is one shot: its later pieces start when the bolt gets there.
 */
export type SupersonicKind = Extract<TracerKind, 'scout' | 'scoutLong' | 'piledriver' | 'piledriverRaufoss'>;

export function isSupersonic(kind: TracerKind): kind is SupersonicKind {
  return kind === 'scout' || kind === 'scoutLong' || kind === 'piledriver' || kind === 'piledriverRaufoss';
}

interface BoltFx {
  speed: number;
  length: number;
  width: number;
  color: Rgb;
  core: number;
  minPx: number;
}

interface SupersonicFx {
  bolt: BoltFx;
  /** The hot tip riding on the bolt. Same speed. */
  nose: { length: number; width: number; color: Rgb; core: number; minPx: number };
  /** The torn air: how long a point of it hangs, its width fresh (it grows about threefold), how far it wanders, its look. */
  vapor: { linger: number; width: number; wander: number; alpha: number; color: Rgb; heat: Rgb };
  /** Refraction along the path, or none. */
  shimmer: { radius: number; linger: number; strength: number } | null;
}

// At eight rounds a second the wake should break up before a third one stacks over it.
const heavyBall: SupersonicFx = {
  bolt: { speed: 890, length: 11, width: 0.017, color: hot(0xffdfae, 2.4), core: 6, minPx: 1.15 },
  nose: { length: 0.84, width: 0.032, color: hot(0xfff3db, 2.3), core: 8, minPx: 1.8 },
  vapor: { linger: 0.23, width: 0.022, wander: 0.074, alpha: 0.45, color: hot(0xd6e0ea, 0.9), heat: hot(0xffd7a3, 1.6) },
  shimmer: { radius: 0.046, linger: 0.135, strength: 0.45 },
};

export const SUPERSONIC: Record<SupersonicKind, SupersonicFx> = {
  piledriver: heavyBall,
  piledriverRaufoss: {
    ...heavyBall,
    bolt: { ...heavyBall.bolt, width: 0.027, color: hot(0xff9b37, 3.6), core: 8 },
    nose: { ...heavyBall.nose, width: 0.048, color: hot(0xffcf6b, 3.4) },
    vapor: { ...heavyBall.vapor, heat: hot(0xff8422, 2.1) },
  },
  scout: {
    bolt: { speed: 950, length: 10, width: 0.009, color: hot(0xffe8cc, 1.8), core: 4, minPx: 0.9 },
    nose: { length: 0.7, width: 0.02, color: hot(0xffe2b8, 1.4), core: 5, minPx: 1.4 },
    vapor: { linger: 0.38, width: 0.011, wander: 0.07, alpha: 0.3, color: hot(0xd2dce6, 0.85), heat: hot(0xffe0bc, 0.9) },
    shimmer: null,
  },
  // The long barrel: faster, longer, brighter, and its air hangs half as long again and bends the picture behind it.
  scoutLong: {
    bolt: { speed: 1200, length: 14, width: 0.012, color: hot(0xfff0d8, 2.6), core: 7, minPx: 1.1 },
    nose: { length: 0.9, width: 0.03, color: hot(0xffe2b0, 2), core: 9, minPx: 1.8 },
    vapor: { linger: 0.55, width: 0.016, wander: 0.11, alpha: 0.45, color: hot(0xd6e0ea, 0.9), heat: hot(0xffe8c8, 1.5) },
    shimmer: { radius: 0.05, linger: 0.3, strength: 0.6 },
  },
};

/** A shot's later pieces (past a wall) are the same shot: they start when the bolt gets there. */
const chain = { core: null as FxCore | null, now: -1, end: new THREE.Vector3(), arrive: 0 };

export function supersonic(core: FxCore, from: THREE.Vector3, to: THREE.Vector3, kind: SupersonicKind): void {
  const f = SUPERSONIC[kind];
  const dist = from.distanceTo(to);
  if (dist < 1e-3) return;
  const now = core.now;
  const carriesOn = chain.core === core && chain.now === now && chain.end.distanceToSquared(from) < 4;
  // No pre-roll: the first frame shows the bolt part way down the path, so it is seen to travel (two or three frames over 50 m).
  const birth = carriesOn ? chain.arrive : core.now;
  chain.core = core;
  chain.now = now;
  chain.end.copy(to);
  chain.arrive = birth + dist / f.bolt.speed;

  const b = f.bolt;
  const n = f.nose;
  core.lines.bolt(from, to, b.color, b.width, birth, b.speed, b.length, b.core, b.minPx);
  core.lines.bolt(from, to, n.color, n.width, birth, b.speed, n.length, n.core, n.minPx);
  const v = f.vapor;
  core.vapor.add(from, to, birth, b.speed, v.linger, v.color, v.alpha, v.width, v.wander, v.heat, Math.random() * 100);
  const s = f.shimmer;
  if (s && dist > 1) {
    core.shimmer.tube(from.x, from.y, from.z, to.x, to.y, to.z, s.radius, birth, b.speed, s.linger, s.strength, carriesOn ? 1 : 0);
  }
}
