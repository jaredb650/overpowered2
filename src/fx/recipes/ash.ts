/**
 * What a round, a blade or a burst knocks out of a burnt body, in place of blood (gore/index.ts `ashPuff`): soft flakes
 * of ash and a breath of dark soot that ride the air up and go, and, while the body is still hot, a few glowing flakes
 * among them. All soft sprites on the smoke ring, so nothing is a hard shape: the embers this replaced were the streak
 * layer's slivers, which at the speed of a drifting flake are triangles, and they hung in the air glowing on cold bodies
 * (gore overhaul audit b, "The orange triangles").
 */
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot, type Rgb } from '../layers/shared';

/** Flakes of ash, charcoal grey, a little warm. Lit from above, so they read on a dark floor and against the sky. */
const FLAKE = hot(0x4a4542, 0.9);
const FLAKE_PALE = hot(0x6a6560, 0.9);
/** Soot, darker than any smoke the fire itself gives off. */
const SOOT = hot(0x34302e, 0.9);
/** A flake still burning: dull orange. Its brightness goes with the heat. */
const GLOW = hot(0xff6a1c, 1.5);
const _glow: Rgb = { r: 0, g: 0, b: 0 };

export const AshTuning = {
  /** Flakes for `size` 1 (a round's worth), and how many more each unit of size adds. A burst is size 3 or 4. */
  flakes: 4,
  flakesPer: 2,
  /** Most flakes in one puff, whatever its size. */
  most: 14,
  /** Metres across, at birth and as it dies. */
  flakeSize: [0.012, 0.026] as readonly [number, number],
  /** Seconds a flake lasts. */
  flakeLife: [1.1, 2.1] as readonly [number, number],
  /** Up-draught on a flake (m/s² through the smoke ring's drag), and its drag. */
  lift: 0.55,
  drag: 2.4,
  /** Glowing flakes at full heat for size 1, and their life. None below `glowFrom` heat. */
  glowing: 2,
  glowLife: [0.5, 1.1] as readonly [number, number],
  glowFrom: 0.05,
};

/**
 * Ash out of a burnt body at a point. `size` 1 is a round's worth. `heat` 0..1 is how hot the body still is
 * (`FireField.heatOf`): above `glowFrom` some flakes glow, more and brighter the hotter it is. A cold body gives grey
 * ash and soot only.
 */
export function ashFlakes(core: FxCore, x: number, y: number, z: number, size: number, heat: number): void {
  const t = AshTuning;
  const s = core.smoke;
  const b = core.birth;
  const n = Math.min(t.most, Math.round(t.flakes + (size - 1) * t.flakesPer));
  const spread = 0.35 + size * 0.12;
  for (let i = 0; i < n; i++) {
    const w = rand(t.flakeSize[0], t.flakeSize[1]) * (0.8 + size * 0.2);
    s.begin(Math.random() < 0.3 ? FLAKE_PALE : FLAKE, 0.95, b, rand(t.flakeLife[0], t.flakeLife[1]), w * 0.8, w, t.drag, t.lift * rand(0.6, 1.3), 0.22, SmokeMode.Lit);
    s.add(x + rand(-0.02, 0.02), y + rand(-0.02, 0.02), z + rand(-0.02, 0.02), rand(-spread, spread), rand(0.25, 0.9) * (0.7 + size * 0.3), rand(-spread, spread), rand(-5, 5));
  }
  // A breath of soot, small and dark, that thins as it climbs.
  const p = 0.05 + size * 0.03;
  s.begin(SOOT, 0.32, b, rand(0.8, 1.3), p, p * rand(2.6, 3.4), 1.6, 0.9, 0.3, SmokeMode.Lit);
  s.add(x, y, z, rand(-0.1, 0.1), rand(0.2, 0.45), rand(-0.1, 0.1), rand(-1, 1));
  if (heat < t.glowFrom) return;
  const k = Math.min(1, heat);
  const g = Math.max(1, Math.round(t.glowing * size * Math.min(1, heat * 1.6)));
  _glow.r = GLOW.r * (0.45 + 0.55 * k);
  _glow.g = GLOW.g * (0.45 + 0.55 * k);
  _glow.b = GLOW.b * (0.45 + 0.55 * k);
  for (let i = 0; i < g; i++) {
    const w = rand(0.006, 0.012);
    s.begin(_glow, 1, b, rand(t.glowLife[0], t.glowLife[1]) * (0.6 + 0.4 * k), w, w * 0.4, t.drag * 0.8, t.lift * 2.2, 0.35, SmokeMode.Glow);
    s.add(x + rand(-0.02, 0.02), y, z + rand(-0.02, 0.02), rand(-spread, spread) * 0.8, rand(0.4, 1.1), rand(-spread, spread) * 0.8, 0);
  }
}
