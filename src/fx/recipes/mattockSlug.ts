import * as THREE from 'three';
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';
import { tracer, TRACERS } from './muzzle';

/** The slug adds a short white-hot head, shimmer, smoke and pressure rings to its curved wake. */
export const SLUG_TRACER = {
  head: { gain: 5.5, width: 0.075, length: 1.8, core: 14, minPx: 3 },
  wake: { radius: 0.22, linger: 0.52, strength: 0.1 },
  hoops: { every: 3, max: 8, clear: 1, radius: 0.44, life: 0.22, strength: 0.35 },
  smoke: { every: 1.2, max: 18, start: 1.2, alpha: 0.22, life: 0.6, size0: 0.14, size1: 0.6 },
  /** Metres from the muzzle each ring stands at (none past where it stopped), its radius, life and brightness. */
  rings: { at: [3.5, 9, 15] as readonly number[], radius: 0.8, life: 0.28, alpha: 0.25 },
} as const;

const HEAD = hot(0xfff4e2, SLUG_TRACER.head.gain);
const SMOKE_GREY = hot(0x8e98a3, 0.9);
const RING = hot(0xffc07a, 1.6);

const _dir = new THREE.Vector3();

/** How many hoops and puffs a path `dist` m long gets: one every `every` m from `start`, none within `clear` of its end, at most `max`. */
export function stations(dist: number, every: number, start: number, clear: number, max: number): number {
  if (dist - clear < start) return 0;
  return Math.min(max, Math.floor((dist - clear - start) / every) + 1);
}

export function mattockSlugTracer(core: FxCore, from: THREE.Vector3, to: THREE.Vector3): void {
  const { head, wake, hoops, smoke, rings } = SLUG_TRACER;
  const { speed } = TRACERS.mattockSlug;
  _dir.subVectors(to, from);
  const dist = _dir.length();
  if (dist < 1e-3) return;
  _dir.multiplyScalar(1 / dist);
  const birth = core.birth;

  tracer(core, from, to, 'mattockSlug');
  core.lines.bolt(from, to, HEAD, head.width, birth, speed, head.length, head.core, head.minPx);
  if (dist < 0.5) return;

  const s = core.shimmer;
  s.tube(from.x, from.y, from.z, to.x, to.y, to.z, wake.radius, birth, speed, wake.linger, wake.strength, 0);
  const nh = stations(dist, hoops.every, hoops.every, hoops.clear, hoops.max);
  for (let i = 0; i < nh; i++) {
    const d = hoops.every + i * Math.max(hoops.every, (dist - hoops.clear - hoops.every) / (hoops.max - 1));
    s.hoop(from.x + _dir.x * d, from.y + _dir.y * d, from.z + _dir.z * d, _dir.x, _dir.y, _dir.z, hoops.radius, birth + d / speed, hoops.life, hoops.strength);
  }

  const ns = stations(dist, smoke.every, smoke.start, 0.3, smoke.max);
  for (let i = 0; i < ns; i++) {
    const step = Math.max(smoke.every, (dist - smoke.start - 0.3) / (smoke.max - 1));
    const d = smoke.start + step * i + rand(-0.3, 0.3);
    core.smoke.begin(SMOKE_GREY, smoke.alpha, birth + d / speed, smoke.life * rand(0.85, 1.15), smoke.size0, smoke.size1, 3, 0.35, 0.3, SmokeMode.Lit);
    core.smoke.add(
      from.x + _dir.x * d, from.y + _dir.y * d, from.z + _dir.z * d,
      _dir.x * 0.8 + rand(-0.25, 0.25), _dir.y * 0.8 + rand(0.1, 0.4), _dir.z * 0.8 + rand(-0.25, 0.25), rand(-0.5, 0.5),
    );
  }

  for (let i = 0; i < rings.at.length; i++) {
    const d = rings.at[i]!;
    if (d > dist - 0.5) break;
    core.trailRings.add(
      from.x + _dir.x * d, from.y + _dir.y * d, from.z + _dir.z * d, _dir.x, _dir.y, _dir.z,
      RING, rings.alpha, birth + d / speed, rings.life, rings.radius, 0.12, 0.4, 1,
    );
  }
}
