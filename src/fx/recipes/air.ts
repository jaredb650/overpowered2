import * as THREE from 'three';
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';
import { tangents } from './bursts';

/** What a shot-up room leaves in the air. Kept thin on purpose: three veils deep still lets four fifths of a man through. */
export const AirTuning = {
  /** Veils hanging at once in the whole world, by graphics level, and within `near` metres of one spot. */
  most: [3, 6, 10, 14] as readonly number[],
  spot: 2,
  near: 1.7,
  alpha: 0.065,
  life: 6.5,
};

/** Which veils still hang, so a magazine into one wall keeps a haze there and never builds a fog. */
export class HazeBudget {
  private readonly veils: { x: number; y: number; z: number; until: number }[] =
    Array.from({ length: Math.max(...AirTuning.most) }, () => ({ x: 0, y: 0, z: 0, until: -Infinity }));

  /** True if there is room for one more here. */
  take(x: number, y: number, z: number, now: number, quality: number): boolean {
    let live = 0, near = 0, free = null as (typeof this.veils)[number] | null;
    for (const v of this.veils) {
      if (v.until <= now) { free ??= v; continue; }
      live++;
      if ((v.x - x) ** 2 + (v.y - y) ** 2 + (v.z - z) ** 2 < AirTuning.near ** 2) near++;
    }
    if (!free || near >= AirTuning.spot || live >= (AirTuning.most[quality] ?? AirTuning.most[3]!)) return false;
    free.x = x; free.y = y; free.z = z;
    free.until = now + AirTuning.life;
    return true;
  }

  clear(): void {
    for (const v of this.veils) v.until = -Infinity;
  }
}

const PLASTER = hot(0xc4c0b6, 0.95);
const WATER = hot(0x8fb4c8, 0.42), SPLASH = hot(0xb9d6e6, 0.7), MIST = hot(0xb4c6d0, 0.9);
const u = new THREE.Vector3(), v = new THREE.Vector3();

/** One wide faint veil of plaster dust that rolls off the wall, hangs in the light and thins out. */
export function haze(core: FxCore, at: THREE.Vector3, normal: THREE.Vector3, size = 1): void {
  if (!core.hazes.take(at.x, at.y, at.z, core.now, core.ctx.render.qualityLevel ?? 3)) return;
  const end = rand(2, 2.8) * size;
  core.smoke.begin(PLASTER, AirTuning.alpha, core.birth, AirTuning.life * rand(0.85, 1), end * 0.3, end, 1.5, -0.015, 0.75, SmokeMode.Lit);
  core.smoke.add(at.x + normal.x * 0.45, at.y + normal.y * 0.45, at.z + normal.z * 0.45,
    normal.x * 0.9 + rand(-0.15, 0.15), normal.y * 0.6 + rand(-0.05, 0.08), normal.z * 0.9 + rand(-0.15, 0.15), rand(-0.12, 0.12));
}

/**
 * `count` drops of a leak under pressure, thrown along `dir`: a tight jet out of a holed pipe, or with `wide` the umbrella under a
 * broken sprinkler. They fall, splash low and are gone. The caller paces it.
 */
export function water(core: FxCore, at: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, wide = false): void {
  if (count <= 0) return;
  const { x, y, z } = at;
  tangents(dir, u, v);
  const floor = core.floorAt(x + dir.x * 0.5, y - 0.05, z + dir.z * 0.5);
  const s = core.streaks.begin(WATER, core.birth, 1.15, -12, floor, 0.032, 0.34, 0.25, 0, 0.16, 0.5);
  for (let i = 0; i < count; i++) {
    const a = rand(0, 6.2832), side = wide ? rand(0.55, 1.3) : rand(0, 0.09), k = speed * rand(0.8, 1.1);
    const c = Math.cos(a) * side, d = Math.sin(a) * side;
    s.setLife(rand(0.8, 1.2));
    s.add(x, y, z, (dir.x + u.x * c + v.x * d) * k, (dir.y + u.y * c + v.y * d) * k, (dir.z + u.z * c + v.z * d) * k, rand(0.006, 0.014));
  }
  if (Math.random() < 0.2) {
    const g = core.chips.begin('gem', SPLASH, core.birth, 0.6, -12, floor, 0.1, 0.4);
    g.add(x, y, z, dir.x * speed * 0.7 + rand(-0.5, 0.5), dir.y * speed * 0.7, dir.z * speed * 0.7 + rand(-0.5, 0.5), rand(0.006, 0.012), rand(-9, 9), rand(-9, 9), rand(-9, 9));
  }
  if (Math.random() < 0.07) {
    core.smoke.begin(MIST, 0.07, core.birth, rand(0.7, 1.1), 0.12, wide ? 0.9 : 0.5, 3, -0.3, 0.6, SmokeMode.Lit);
    core.smoke.add(x, y, z, dir.x * speed * 0.5, dir.y * speed * 0.5, dir.z * speed * 0.5, rand(-0.4, 0.4));
  }
}
