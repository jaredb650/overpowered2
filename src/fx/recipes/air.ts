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
    const a = rand(0, 6.2832), side = wide ? rand(0.3, 1.45) : rand(0, 0.09), k = speed * rand(0.8, 1.1);
    const c = Math.cos(a) * side, d = Math.sin(a) * side;
    s.setLife(rand(0.8, 1.2));
    s.add(x, y, z, (dir.x + u.x * c + v.x * d) * k, (dir.y + u.y * c + v.y * d) * k, (dir.z + u.z * c + v.z * d) * k, wide ? rand(0.009, 0.02) : rand(0.006, 0.014));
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

const STEAM = hot(0xe6edf2, 0.95), STEAM_THIN = hot(0xcfd8de, 0.9), SHEET = hot(0xa9cbdc, 0.62);

/** Water on fire: a white burst that leaps up off it, then a slower column that climbs, leans and thins out. */
export function steam(core: FxCore, at: THREE.Vector3, size = 1): void {
  const s = core.smoke, { x, y, z } = at;
  s.begin(STEAM, 0.3, core.birth, rand(0.5, 0.8), 0.3 * size, 1.25 * size, 2.6, 1.6, 0.08, SmokeMode.Soot);
  for (let i = 0; i < 3; i++) s.add(x + rand(-0.2, 0.2) * size, y + 0.1, z + rand(-0.2, 0.2) * size, rand(-1.1, 1.1) * size, rand(1.1, 2.4), rand(-1.1, 1.1) * size, rand(-1.4, 1.4));
  s.begin(STEAM_THIN, 0.2, core.birth, rand(1.6, 2.4), 0.45 * size, 1.9 * size, 0.9, 0.9, 0.2, SmokeMode.Soot);
  for (let i = 0; i < 2; i++) s.add(x + rand(-0.15, 0.15), y + 0.25, z + rand(-0.15, 0.15), rand(-0.25, 0.25), rand(0.7, 1.2), rand(-0.25, 0.25), rand(-0.5, 0.5));
}

/** A tank let go: see `FxSystem.splash`. */
export function splash(core: FxCore, at: THREE.Vector3, push: THREE.Vector3, litres: number): void {
  const { x, y, z } = at, k = Math.min(1.6, Math.sqrt(litres / 15));
  const floor = core.floorAt(x, y - 0.05, z);
  // The water keeps the tank's shape for an instant and then tears: long ropes out and down, most of them the way it was hit.
  const st = core.streaks.begin(SHEET, core.birth, 1.2, -13, floor, 0.05, 0.42, 0.3, 0, 0.2, 0.55);
  const n = Math.round(150 * k);
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.2832), out = rand(0.5, 3.6) * k, h = rand(-0.17, 0.17);
    st.setLife(rand(0.7, 1.3));
    st.add(x + Math.cos(a) * 0.13, y + h, z + Math.sin(a) * 0.13, Math.cos(a) * out + push.x * rand(0.2, 1), rand(-1, 2.6) + push.y * 0.4, Math.sin(a) * out + push.z * rand(0.2, 1), rand(0.009, 0.026));
  }
  const g = core.chips.begin('gem', SPLASH, core.birth, 0.8, -13, floor, 0.12, 0.4);
  for (let i = 0; i < 26 * k; i++) {
    const a = rand(0, 6.2832), out = rand(0.6, 3) * k;
    g.add(x, y + rand(-0.15, 0.15), z, Math.cos(a) * out + push.x * 0.6, rand(0, 3), Math.sin(a) * out + push.z * 0.6, rand(0.01, 0.024), rand(-9, 9), rand(-9, 9), rand(-9, 9));
  }
  // Where it hits the floor: a low crown running outward, and the mist that hangs.
  const crown = core.streaks.begin(WATER, core.birth, 0.75, -11, floor, 0.035, 0.36, 0.2, 0, 0.12, 0.6);
  for (let i = 0; i < 60 * k; i++) {
    const a = rand(0, 6.2832), out = rand(1.6, 3.6) * k;
    crown.add(x + Math.cos(a) * 0.3, floor + 0.04, z + Math.sin(a) * 0.3, Math.cos(a) * out, rand(1, 2.6), Math.sin(a) * out, rand(0.007, 0.016));
  }
  core.smoke.begin(MIST, 0.16, core.birth, rand(0.8, 1.2), 0.25, 1.1 * k, 2.6, -0.2, 0.3, SmokeMode.Lit);
  for (let i = 0; i < 5; i++) core.smoke.add(x + rand(-0.2, 0.2), y + rand(-0.4, 0.2), z + rand(-0.2, 0.2), rand(-1.2, 1.2) + push.x * 0.3, rand(-0.2, 0.8), rand(-1.2, 1.2) + push.z * 0.3, rand(-0.5, 0.5));
}
