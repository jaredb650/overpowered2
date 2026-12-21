import type { MoveClip, MoveKey } from '../../../../characters/animation/moveClip';
import { DAMAGED_TITAN_DEFAULTS as D } from '../../enemies/variants';

type Point = MoveKey['hips'];
// The hammer extends another 42 cm beyond the wrist in clip space. Plant wide, clear the floor on the backswing.
function key(t: number, hips: Point, spine: Point, hammer: Point, stump: Point = [-0.48, -0.36, 0.14]): MoveKey {
  return {
    t, hips, rot: [0, spine[1] * 0.27, 0], spine,
    fl: { p: [0.26, 0.06, -0.09], plant: true }, fr: { p: [-0.25, 0.06, 0.12], plant: true },
    hl: { p: hammer }, hr: { p: stump },
  };
}
function clip(name: string, ...keys: MoveKey[]): MoveClip {
  return { name, keys, fadeIn: 0.12, fadeOut: 0.22 };
}
const stand = (t: number) => key(t, [0, 0.91, 0], [0.14, 0, 0], [0.52, -0.33, 0.19]);

export const FALL = clip('titanLoose',
  { ...key(0, [0, 0.98, 0], [0.42, 0.1, -0.12], [0.46, -0.36, 0.23]), head: [0.5, 0, 0], legs: 0 },
  { ...key(1, [0, 0.97, 0], [0.18, -0.1, 0.06], [0.69, -0.21, 0.22]), legs: 0 });
export const LAND = clip('titanCatch',
  stand(0),
  { ...key(D.dropLandImpactTime, [0.05, 0.55, -0.14], [0.57, 0.16, -0.15], [0.55, -0.24, 0.36]), stop: true },
  key(0.48, [0.05, 0.63, -0.09], [0.5, 0.1, -0.12], [0.58, -0.22, 0.35]),
  stand(1.45));
export const STUMP = clip('titanMisfire',
  stand(0),
  key(0.55, [0, 0.89, 0], [0.09, 0.25, 0], [0.53, -0.35, 0], [-0.28, 0.24, 0.71]),
  { ...key(1.1, [0, 0.88, 0], [0.13, 0.12, 0.05], [0.55, -0.31, 0], [-0.35, 0.05, 0.59]), head: [0.43, -0.61, 0] },
  key(1.48, [0, 0.91, 0], [0.02, -0.28, 0], [0.61, 0.37, 0.45]));
export function sweep(windup: number) {
  return clip('titanBackhand',
    stand(0),
    key(windup * 0.7, [0.1, 0.82, -0.1], [0.19, 0.78, -0.14], [0.94, 0.26, -0.1]),
    key(windup * 0.88, [0.05, 0.73, -0.07], [0.31, 0.49, -0.11], [0.9, 0.04, 0.27]),
    key(windup, [-0.08, 0.64, 0.09], [0.56, -0.34, 0.04], [0.31, -0.05, 0.69]),
    key(windup + 0.23, [-0.12, 0.69, 0.1], [0.41, -1.1, 0.16], [0.25, 0.1, 0.62]),
    stand(windup + 0.94));
}
// The eyes follow the cutting point on the floor while the planted chassis holds the advertised line.
export const TRACK: MoveClip = {
  ...clip('titanSight', ...[0, 1].map(t => ({ ...stand(t), arms: 0, legs: 0, body: 0, look: 1 }))),
  loop: true,
};
export const STOMP = clip('titanStamp',
  stand(0),
  { ...key(0.55, [0.2, 0.91, 0], [-0.05, 0.2, -0.14], [0.68, 0.1, 0.11]), fr: { p: [-0.15, 0.47, 0.39] } },
  { ...key(D.stompWindupSec, [0, 0.69, 0.06], [0.4, 0, 0.1], [0.58, -0.25, 0.24]), stop: true },
  stand(1.43));
export const COLLAPSE = clip('titanQuench',
  stand(0),
  key(0.44, [0, 0.84, -0.1], [-0.39, 0.16, -0.12], [0.72, 0.38, 0.26]),
  key(0.88, [0.11, 0.61, -0.14], [0.42, 0, -0.19], [0.62, -0.16, 0.4]),
  { ...key(1.28, [0.13, 0.42, -0.12], [0.8, 0.21, -0.31], [0.61, -0.04, 0.39]), stop: true },
  key(2.4, [0.13, 0.38, -0.08], [1.03, 0.23, -0.33], [0.65, 0.02, 0.4]));
