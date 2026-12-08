/**
 * Sizes the baker and the game both read, so a model and the code that moves it or stands behind it agree. No three.js
 * here: `tools/bake` imports it.
 */
import { ELITE_SHIELD as ELITE_SHIELD_PLAN } from '../../enemies/outpost/elite/plan';

/** The Elite Bulwark's body scale (`archetypes.ts`, `elite_riot`), which his shield is drawn at. */
export const ELITE_RIOT_SCALE = 1.1;

/**
 * The Bulwark's siege shield in world metres. Its size is the game's hit surface (plan.ts `ELITE_SHIELD`): a flat middle,
 * two wings raked back from it, shins left showing, and a firing window on his right. Here are added only the folded
 * wing's angle (as body.ts and shield.ts fold it) and where his hand holds.
 */
export const ELITE_SHIELD_WORLD = {
  ...ELITE_SHIELD_PLAN,
  folded: Math.PI * 0.53,
  /** Where his shield hand holds: over his feet, to his left, ahead. */
  grip: { y: 1.34, left: 0.18, ahead: 0.38 },
} as const;

const w = ELITE_SHIELD_WORLD;
const u = (metres: number): number => metres / ELITE_RIOT_SCALE;
const middle = (w.top + w.bottom) / 2;

/** The same shield in modelling units (before the body's scale), measured from the slab's middle. */
export const ELITE_SHIELD = {
  centreHalf: u(w.centre / 2),
  /** Each wing, hinge to tip. */
  wingWidth: u((w.width - w.centre) / 2 / Math.cos(w.cant)),
  height: u(w.top - w.bottom),
  thick: 0.05,
  /** The handle against the slab: across from the centre line, above the middle, behind the face. */
  gripX: u(w.grip.left),
  gripRise: u(w.grip.y - middle),
  gripForward: u(w.forward - w.grip.ahead),
  /** The viewing slit's height over the middle: at his eyes. */
  slitHeight: u(1.74 - middle),
  /** The window's edges from the centre line (x, negative is his right) and the middle. */
  port: { x0: -u(w.port.to), x1: -u(w.port.from), y0: u(w.port.low - middle), y1: u(w.port.high - middle) },
} as const;
