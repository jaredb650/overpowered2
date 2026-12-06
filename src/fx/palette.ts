import { hot } from './layers/shared';

/**
 * Every colour here but blood is a spec hex from the first game, in linear space.
 *
 * Khronos Neutral mixes toward white as peak rises, and after the sRGB curve even a 10% mix turns a
 * saturated red into salmon. So flat bodies stay near 1.1, which lands on screen as the original hex,
 * and heat comes from a small fraction of hot pixels: the chip shader lights the facet facing the
 * eye, and fire carries a white-hot heart. Those pixels drive the bloom, whose hue stays clean because
 * it is added on top rather than pushed through the body.
 */
export const CHIP = {
  yellow: hot(0xffff00, 1.15),
  amber: hot(0xffaa00, 1.15),
  orange: hot(0xff6600, 1.15),
  red: hot(0xff0000, 1.15),
  grey: hot(0x8a96a6, 0.7),
  greyLight: hot(0xcccccc, 0.9),
  white: hot(0xffffff, 1.4),
  debris: hot(0x525a64, 0.8),
  cyan: hot(0x33ddff, 1.15),
  blueWhite: hot(0xbfe8ff, 1.3),
  magenta: hot(0xff2288, 1.15),
  violet: hot(0x9933ff, 1.15),
  brass: hot(0xd4a23a, 0.9),
  brassDark: hot(0xa87a22, 0.8),
  steel: hot(0x8fa2b4, 0.8),
  glass: hot(0xbfeaff, 1.1),
  dirt: hot(0x5c4f40, 0.85),
  ice: hot(0x9fe6ff, 1.1),
  iceWhite: hot(0xe6f8ff, 1.3),
  acid: hot(0x3ce820, 1.25),
  acidBright: hot(0xb4ff44, 1.45),
};

export const SPARK = {
  yellow: hot(0xffee55, 5),
  amber: hot(0xffaa22, 4),
  orange: hot(0xff6a10, 3),
  white: hot(0xffffff, 6),
  cyan: hot(0x44ddff, 4),
  red: hot(0xff2010, 3),
  magenta: hot(0xff2299, 3),
  ember: hot(0xff5a10, 2.6),
  acid: hot(0x66ff28, 4.2),
};

/**
 * Albedo, not light: the blood layer is lit by the scene, so these are what the surface reflects and what
 * reaches the screen depends on where it is. Deep and dark, and a long way under the bloom. Arterial is
 * oxygenated and brighter, venous nearly black.
 */
export const BLOOD = {
  venous: { r: 0.052, g: 0.0011, b: 0.0018 },
  arterial: { r: 0.2, g: 0.0042, b: 0.0052 },
};

/** Where a burst sits between the two. */
export const BLOOD_TONE = { venous: 0.06, wound: 0.22, arterial: 1 };

/** Flat layers of a fireball, coolest outside. Only the heart and the core may clip to white. */
export const FIRE = {
  red: hot(0xff1a00, 1.12),
  orange: hot(0xff5a00, 1.15),
  amber: hot(0xffa000, 1.25),
  yellow: hot(0xffe040, 2.6),
  core: hot(0xffffff, 30),
  /** Additive halo, hand-made bloom that stays saturated. */
  glow: hot(0xff4a10, 0.34),
};

/** Atmospheric grey-slate smoke kept well above pbrNeutral's dark toe so plumes read soft and never crush to black. */
export const SMOKE = {
  dark: hot(0x88929e, 0.95),
  mid: hot(0xa2acb6, 0.95),
  light: hot(0xbcc4cc, 0.95),
  dust: hot(0xa8a6a0, 0.95),
  /** Footfall dust. Small and low, so it can be bright enough to show on a cold floor. Blasts must not use it. */
  kick: hot(0x9fb0c2, 0.95),
  trail: hot(0xd2d6dc, 0.85),
  shell: hot(0xb4b8be, 0.78),
  frost: hot(0xbfe8ff, 1.0),
};
