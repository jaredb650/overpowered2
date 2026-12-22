import { clamp } from '../../core/math';
import { NUKE } from '../data';

/** Metres on a full-size map, seconds from first light unless otherwise noted. */
export const Fallout = {
  vapor: 12,
  strip: 32,
  half: 75,
  ignite: 140,
  fullSpan: 344,
  minScale: 0.2,
  fireballHeight: 4,
  initialSpeed: 38,
  accelerateAfter: 0.6,
  acceleration: 48,
  growFrom: 1.78,
  growTo: 2.38,
  playerDelay: 1.39,
  playerShove: 2.6,
  dropDelay: { A: 2.2, B: 1.75, C: 1.32, D: 1.32, E: 1.32 },
  heroes: 4,
  perHero: 5,
  tearBeat: 0.24,
  stride: 1.85,
  impact: 4.2,
  white: 0.39,
  exposure: 2.1,
  glareHold: 0.33,
  glareFade: 0.66,
  xray: 0.51,
  char: 0.56,
  shieldEyes: 0.34,
  bindStart: 0.04,
  bindSpread: 0.14,
  revealCloud: 0.1,
  vaporStart: 0.15,
  vaporEnd: 0.79,
  boneFlash: 0.13,
  tear: 0.72,
  tearSpread: 0.16,
  stand: 0.39,
  standSpread: 0.16,
  wind: 10,
  lift: 0.55,
  gravity: 15,
  smoke: 5,
  keep: 45,
  shadowStretch: 1.65,
  wallReach: 3.6,
  hotBoots: 0.23,
  full: 10,
  slots: 112,
  flakes: 4608,
  marks: 24,
  heavyRate: 305,
  lightRate: 32,
  ashBurst: 110,
  settle: 9,
} as const;
export type Fate = 'A' | 'B' | 'C' | 'D' | 'E';

export function bandScale(span: number): number {
  return clamp(span / Fallout.fullSpan, Fallout.minScale, 1);
}

export function fateAt(distance: number, scale: number, blocked: boolean): Fate {
  const d = distance / scale;
  if (d < Fallout.vapor) return blocked ? 'B' : 'A';
  if (blocked || d >= Fallout.ignite) return 'E';
  return d < Fallout.strip ? 'B' : d < Fallout.half ? 'C' : 'D';
}

export function throwSpeed(distance: number): number {
  return NUKE.throwNear + (NUKE.throwFar - NUKE.throwNear) * clamp(distance / NUKE.throwFalloff);
}

/** Integrated speed, independent of frame size. */
export function frontAt(seconds: number): number {
  const f = Fallout,
    delta = NUKE.frontSpeed - f.initialSpeed;
  const ramp = clamp(seconds - f.accelerateAfter, 0, delta / f.acceleration);
  return (
    f.initialSpeed * seconds +
    0.5 * f.acceleration * ramp * ramp +
    delta * Math.max(0, seconds - f.accelerateAfter - ramp)
  );
}
