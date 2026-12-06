/**
 * A shot cut in two by the katana's guard (docs/proposals/katana-animation.md, section 4): from the cut point its two
 * glowing halves fly on, `SPLIT` either side of the shot's line, past the player's two sides, and are gone in `SECONDS`.
 * Two short bolts on the line layer, which is pooled with a hard cap like every layer: nothing here allocates. They hurt
 * nothing and leave no mark.
 */
import * as THREE from 'three';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';

export const HALVES = {
  /** Radians either side of the shot's line. */
  split: (15 * Math.PI) / 180,
  /** Metres each half flies: from the cut point (0.6 m ahead) to 0.8 m past the player. */
  travel: 1.4,
  /** Seconds to fly it. */
  seconds: 0.09,
  /** Metres of glowing streak behind each half's head. */
  length: 0.14,
  width: 0.011,
} as const;

const COLOR = hot(0xffb468, 4);
/** A parry's halves are hotter and a little wider: the same cut, more of it. */
const PARRY = hot(0xffe0b0, 6);

const UP = new THREE.Vector3(0, 1, 0);
const _side = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _to = new THREE.Vector3();

/** The two halves from `at`, going `dir` (the way the shot was travelling). */
export function bulletHalves(core: FxCore, at: THREE.Vector3, dir: THREE.Vector3, parry = false): void {
  const H = HALVES;
  // Spread across the line, level, so the halves pass the player's left and right.
  _side.crossVectors(dir, UP);
  if (_side.lengthSq() < 1e-8) _side.set(1, 0, 0);
  _side.normalize();
  const speed = H.travel / H.seconds;
  const color = parry ? PARRY : COLOR;
  const width = H.width * (parry ? 1.4 : 1);
  const cos = Math.cos(H.split);
  const sin = Math.sin(H.split);
  for (let k = -1; k <= 1; k += 2) {
    _dir.copy(dir).normalize().multiplyScalar(cos).addScaledVector(_side, k * sin);
    _to.copy(at).addScaledVector(_dir, H.travel);
    core.lines.bolt(at, _to, color, width, core.now, speed, H.length, 3.5, 1.4);
  }
}
