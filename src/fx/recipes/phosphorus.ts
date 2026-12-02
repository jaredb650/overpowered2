/**
 * White phosphorus burning on a body (gore overhaul 2, stage 3c; gore/phosphorus.ts says where and how often). Not
 * flames: a white-hot point where each speck sits, short white sparks it spits that fall and bounce, and thick white smoke
 * rolling up off him. The dots and the smoke are the smoke ring's, the sparks the streak ring's.
 */
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';

/** The speck itself: far over white, so the bloom gives it its halo. A little blue in the halo, none in the heart. */
const HEART = hot(0xffffff, 9);
const HALO = hot(0xdfe9ff, 1.6);
/** Its sparks: white-hot, with the odd one a touch yellow as it cools. */
const SPARK_WHITE = hot(0xffffff, 7);
const SPARK_COOL = hot(0xfff6dc, 5);
/** Phosphorus smoke: dense, bright white, a little blue in its shadows (the clouds' own colour, `0xf4f7fa`). */
const SMOKE = hot(0xf4f7fa, 0.95);
const SMOKE_GREY = hot(0xdfe3e8, 0.92);

/**
 * One white-hot dot at a speck, `size` its radius in metres: a hard bright heart and, now and then, a soft halo round it.
 * Short-lived and fed many times a second, so it reads as a steady point that flickers.
 */
export function phosSpeck(core: FxCore, x: number, y: number, z: number, size: number, heat: number, life: number): void {
  const s = core.smoke;
  const k = 0.55 + 0.45 * heat;
  const heart = Math.max(size * 2.4, 0.05);
  s.begin(HEART, k, core.birth, life, heart, heart * rand(0.8, 1.3), 1, 0, 0.35, SmokeMode.Glow);
  s.add(x, y, z, 0, 0, 0);
  if (Math.random() < 0.5) {
    s.begin(HALO, 0.4 * k, core.birth, life * 1.6, heart * 2.6, heart * rand(3.2, 4.4), 1, 0.2, 0.15, SmokeMode.Glow);
    s.add(x, y, z, 0, 0, 0);
  }
}

/**
 * A spit of white sparks off a speck: `count` short, fast streaks thrown out along `nx, ny, nz` (the way out of the skin)
 * and up, falling, and bouncing once off `floor`.
 */
export function phosSpit(core: FxCore, x: number, y: number, z: number, nx: number, ny: number, nz: number, count: number, floor: number): void {
  for (let i = 0; i < count; i++) {
    const st = core.streaks.begin(Math.random() < 0.75 ? SPARK_WHITE : SPARK_COOL, core.birth, rand(0.25, 0.7), -11, floor, 0.026, 0.2, 0.6, 0, 0.45, 0.5);
    const out = rand(1.2, 3.4);
    st.add(x, y, z, nx * out + rand(-1.1, 1.1), ny * out + rand(0.4, 2.2), nz * out + rand(-1.1, 1.1), rand(0.008, 0.015));
  }
}

/**
 * A puff of thick white smoke off a burning speck, `size` metres across at its start: it rolls up off him and spreads.
 */
export function phosSmoke(core: FxCore, x: number, y: number, z: number, size: number): void {
  const s = core.smoke;
  s.begin(Math.random() < 0.7 ? SMOKE : SMOKE_GREY, rand(0.42, 0.62), core.birth, rand(1.8, 3.2), size, size * rand(4.2, 6.5), 0.9, 1.7, 0.3, SmokeMode.Lit);
  s.add(x, y, z, rand(-0.18, 0.18), rand(0.5, 1.1), rand(-0.18, 0.18), rand(-0.8, 0.8));
}
