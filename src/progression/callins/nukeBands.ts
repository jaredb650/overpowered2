import { clamp } from '../../core/math';
import { NUKE } from '../data';

/** Metres on a full-size map, seconds from first light unless otherwise noted. */
export const Fallout = {
  vapor: 22,
  strip: 55,
  half: 110,
  ignite: 200,
  fullSpan: 344,
  minScale: 0.2,
  fireballHeight: 4,
  initialSpeed: 38,
  accelerateAfter: 0.6,
  acceleration: 48,
  coreRadius: 11,
  white: 0.39,
  exposure: 2.1,
  glareHold: 0.33,
  glareFade: 0.66,
  xray: 0.51,
  char: 0.56,
  shieldEyes: 0.34,
  bindSpread: 0.14,
  vaporStart: 0.15,
  vaporEnd: 0.79,
  boneFlash: 0.13,
  tear: 0.72,
  tearSpread: 0.16,
  stand: 0.39,
  standSpread: 0.16,
  wind: 10,
  boneSpeed: 5.5,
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
  settle: 3.5,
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

/** Integrated speed, independent of frame size. */
export function frontAt(seconds: number): number {
  const f = Fallout,
    delta = NUKE.frontSpeed - f.initialSpeed;
  const ramp = clamp(seconds - f.accelerateAfter, 0, delta / f.acceleration);
  return f.initialSpeed * seconds + 0.5 * f.acceleration * ramp * ramp + delta * Math.max(0, seconds - f.accelerateAfter - ramp);
}
