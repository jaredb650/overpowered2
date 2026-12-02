/**
 * Bone flecks (gore overhaul 2, stage 2c): what a heavy round knocks out of a body besides blood. Pale chips of bone, a
 * few millimetres across, thrown out along the shot and back from it, that fall, bounce once and are gone. They are the
 * chip layer's opaque shards, so they cost one instance each in a draw that happens anyway, and nothing lasts.
 */
import * as THREE from 'three';
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';

/**
 * Ivory, and a fleck with blood on it. Chips are lit by nothing (they are their own colour) and feed the bloom, so these
 * are kept well under white: at full brightness a handful of flecks was one white glare.
 */
const BONE = hot(0xd8cba8, 0.4);
const BONE_PALE = hot(0xeee6cf, 0.46);
const BLOODY = hot(0x8a2a22, 0.45);

export const BoneFleckTuning = {
  /** Most in one call. */
  most: 14,
  /** Metres across. */
  size: [0.004, 0.011] as readonly [number, number],
  /** Seconds a fleck lasts; it holds its size for most of that, then shrinks away. */
  life: [0.9, 1.7] as readonly [number, number],
  /** Speed out of the wound, m/s. */
  speed: [1.6, 5.2] as readonly [number, number],
};

const _v = new THREE.Vector3();

/** `count` flecks of bone out of `position`: most on along `dir`, the rest thrown back and up. */
export function boneFlecks(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, count: number): void {
  const t = BoneFleckTuning;
  const { x, y, z } = position;
  const floor = core.floorAt(x, y, z);
  const n = Math.min(t.most, Math.max(1, Math.round(count)));
  for (let i = 0; i < n; i++) {
    const roll = Math.random();
    const chips = core.chips.begin(i % 3 === 0 ? 'plate' : 'shard', roll < 0.22 ? BLOODY : roll < 0.6 ? BONE_PALE : BONE, core.birth, rand(t.life[0], t.life[1]), -12, floor, 0.3, 0.55, 0.7);
    const back = i % 4 === 3 ? -0.5 : 1;
    _v.set(dir.x * back + rand(-0.7, 0.7), dir.y * back + rand(-0.1, 0.9), dir.z * back + rand(-0.7, 0.7)).normalize().multiplyScalar(rand(t.speed[0], t.speed[1]));
    chips.add(x + rand(-0.015, 0.015), y + rand(-0.015, 0.015), z + rand(-0.015, 0.015), _v.x, _v.y, _v.z, rand(t.size[0], t.size[1]), rand(-18, 18), rand(-18, 18), rand(-18, 18));
  }
}
