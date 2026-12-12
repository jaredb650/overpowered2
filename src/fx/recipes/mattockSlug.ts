import * as THREE from 'three';
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';

/**
 * The Mattock slug's tracer (owner, 2026-12-04: "make the tracer more impressive than just a line"). A 23 mm lead cannonball
 * that skewers five men and knocks the rest flat: it should read as heavy and hot, and still as one round on one line.
 *
 * - The round: a fat hot-orange streak (`rim`, twice the old 0.03 m) with a short white-hot head on its nose (`head`), at the
 *   slug's 380 m/s.
 * - The heat: a warm path from the muzzle to where it stopped (`heat`), revealed behind the head and narrowing away over half a second.
 * - The air: a tube of bent air laid along the path and uncovered by the round (`wake`, the shimmer layer's refraction), each
 *   point hanging about half a second; and pressure hoops of bent air every `hoops.every` m as it passes.
 * - Smoke: a thin grey trail (`smoke`), one small puff every `smoke.every` m, born as the round passes and gone in about
 *   half a second, drifting a little.
 * - The pressure ring: up to three faint warm rings across the path (`rings`), opening as the round passes them.
 *
 * Warm for what the player does, cold grey smoke for the world. Everything is written once, when the shot is fired, into the
 * fixed rings the layers own (lines, shimmer, smoke, trail rings): nothing allocated, nothing touched again, at most
 * `hoops.max` hoops, `smoke.max` puffs and `rings.at.length` rings a shot. The other Mattock loads keep their subtle streaks
 * (muzzle.ts `TRACERS`, `MATTOCK_TRAILS`).
 */
export const SLUG_TRACER = {
  rim: { gain: 3.8, width: 0.085, speed: 380, length: 11, core: 7, minPx: 2.5 },
  head: { gain: 5.5, width: 0.075, length: 1.8, core: 14, minPx: 3 },
  heat: { gain: 1.05, width: 0.024, life: 0.52, core: 2.4, minPx: 1.5 },
  wake: { radius: 0.22, linger: 0.52, strength: 0.1 },
  hoops: { every: 3, max: 8, clear: 1, radius: 0.44, life: 0.22, strength: 0.35 },
  smoke: { every: 1.2, max: 18, start: 1.2, alpha: 0.22, life: 0.6, size0: 0.14, size1: 0.6 },
  /** Metres from the muzzle each ring stands at (none past where it stopped), its radius, life and brightness. */
  rings: { at: [3.5, 9, 15] as readonly number[], radius: 0.8, life: 0.28, alpha: 0.25 },
} as const;

const RIM = hot(0xff7a24, SLUG_TRACER.rim.gain);
const HEAD = hot(0xfff4e2, SLUG_TRACER.head.gain);
const HEAT = hot(0xff9a50, SLUG_TRACER.heat.gain);
const SMOKE_GREY = hot(0x8e98a3, 0.9);
const RING = hot(0xffc07a, 1.6);

const _dir = new THREE.Vector3();

/** How many hoops and puffs a path `dist` m long gets: one every `every` m from `start`, none within `clear` of its end, at most `max`. */
export function stations(dist: number, every: number, start: number, clear: number, max: number): number {
  if (dist - clear < start) return 0;
  return Math.min(max, Math.floor((dist - clear - start) / every) + 1);
}

export function mattockSlugTracer(core: FxCore, from: THREE.Vector3, to: THREE.Vector3): void {
  const { rim, head, heat, wake, hoops, smoke, rings } = SLUG_TRACER;
  _dir.subVectors(to, from);
  const dist = _dir.length();
  if (dist < 1e-3) return;
  _dir.multiplyScalar(1 / dist);
  const birth = core.birth;

  const l = core.lines;
  l.tracer(from, to, RIM, rim.width, birth, rim.speed, rim.length, rim.core, rim.minPx);
  l.bolt(from, to, HEAD, head.width, birth, rim.speed, head.length, head.core, head.minPx);
  l.wake(from, to, HEAT, heat.width, birth, heat.life, rim.speed, heat.core, heat.minPx);
  if (dist < 0.5) return;

  const s = core.shimmer;
  s.tube(from.x, from.y, from.z, to.x, to.y, to.z, wake.radius, birth, rim.speed, wake.linger, wake.strength, 0);
  const nh = stations(dist, hoops.every, hoops.every, hoops.clear, hoops.max);
  for (let i = 0; i < nh; i++) {
    const d = hoops.every + i * Math.max(hoops.every, (dist - hoops.clear - hoops.every) / (hoops.max - 1));
    s.hoop(from.x + _dir.x * d, from.y + _dir.y * d, from.z + _dir.z * d, _dir.x, _dir.y, _dir.z, hoops.radius, birth + d / rim.speed, hoops.life, hoops.strength);
  }

  const ns = stations(dist, smoke.every, smoke.start, 0.3, smoke.max);
  for (let i = 0; i < ns; i++) {
    const step = Math.max(smoke.every, (dist - smoke.start - 0.3) / (smoke.max - 1));
    const d = smoke.start + step * i + rand(-0.3, 0.3);
    core.smoke.begin(SMOKE_GREY, smoke.alpha, birth + d / rim.speed, smoke.life * rand(0.85, 1.15), smoke.size0, smoke.size1, 3, 0.35, 0.3, SmokeMode.Lit);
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
      RING, rings.alpha, birth + d / rim.speed, rings.life, rings.radius, 0.12, 0.4, 1,
    );
  }
}
