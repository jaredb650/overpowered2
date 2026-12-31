/**
 * The spinning kicks: the roundhouse and the tornado (owner, 2026-12-31: every kick to the standard of the side kicks). They
 * used to point straight up the look at the hit, so the leg was a boot seen end on. Now the knee comes up folded on the
 * kicking side with the heel behind it, the lower leg whips round the knee, and the whole leg lies across the picture from
 * the edge to the crosshair as it lands; then the hip turns over and carries it out the other side.
 *
 * The boot stays in one tilted plane all the way (law 7): the knee slides in it and the shin turns in it. Written for the right
 * leg going right to left; `dir` +1 mirrors it. No allocation in `anim`.
 */
import * as THREE from 'three';
import { timesOf } from '../../melee/kickData';
import { bend, ease } from './drive';
import { SHIN, clamp01, followArc, lerp3, mix } from './solve';
import type { KickAnim, KickOut } from './types';

type Point = readonly [number, number, number];
/** A point of the plane: metres right, metres ahead. */
type Flat = readonly [number, number];

export interface Whip {
  /** The plane: its height straight under the eye, and how much it rises a metre to the right and a metre ahead. */
  readonly y: number;
  readonly right: number;
  readonly ahead: number;
  /** The knee at the wind-up, at the hit and at the end of the swing. */
  readonly knee: readonly [Flat, Flat, Flat];
  /** The boot's bearing from the knee then, degrees (0 ahead, + right). */
  readonly turn: readonly [number, number, number];
  /** Knee to hip then. */
  readonly thigh: readonly [Point, Point, Point];
  /** Seconds the wind-up is held past `chamberEnd`, and how hard the whip speeds up. */
  readonly hold: number;
  readonly power: number;
  /** Metres given to the hit along the arc. */
  readonly give: number;
  /** Seconds the swing goes on past `liveEnd`. */
  readonly over: number;
}

export const WHIPS = {
  roundhouse: {
    y: -0.17, right: -0.02, ahead: 0.075,
    knee: [[0.31, 0.90], [0.33, 1.00], [-0.44, 0.76]],
    turn: [100, -44, -96],
    thigh: [[0.42, -0.70, 0.58], [0.70, -0.42, 0.58], [0.62, -0.62, 0.48]],
    hold: 0.007, power: 1.16, give: 0.05, over: 0.03,
  },
  tornado: {
    y: -0.12, right: 0.05, ahead: 0.10,
    knee: [[0.32, 0.90], [0.36, 1.02], [-0.50, 0.76]],
    turn: [102, -46, -98],
    thigh: [[0.40, -0.72, 0.57], [0.66, -0.52, 0.54], [0.60, -0.66, 0.45]],
    hold: 0.007, power: 1.18, give: 0.06, over: 0.01,
  },
} as const satisfies Record<string, Whip>;

const _knee = new THREE.Vector3();
const _way = new THREE.Vector3();
const _shin = new THREE.Vector3();
const _hip = new THREE.Vector3();

/** `move`'s swing with the leg on the side it comes from: `dir` -1 is the right leg going left, +1 its mirror. */
export function whipAnim(move: 'roundhouseL' | 'tornadoL', dir: 1 | -1, extra?: (t: number, out: KickOut) => void): KickAnim {
  const W: Whip = move === 'roundhouseL' ? WHIPS.roundhouse : WHIPS.tornado;
  const T = timesOf(move);
  const s = -dir;
  const from = T.chamberEnd + W.hold;
  const seat = T.impactAt - 0.001;
  const end = T.liveEnd + W.over;
  const RAD = Math.PI / 180;

  return (f, out) => {
    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    other.visible = false;
    const t = f.t;
    const up = T.chamberEnd - 0.012;
    const lift = 1 - (1 - clamp01(t / up)) ** 1.9;
    const go = t < T.impactAt ? 0 : followArc(t, f.hitT, T.impactAt, end, W.give) - 1;
    // Knocked back by him, the shin gives round the knee the way it came.
    const whip = clamp01((t - from) / (seat - from)) ** W.power + Math.min(0, go);
    const fall = ease((t - end + 0.03) / (f.duration - end + 0.03));

    // The knee and the shin's bearing: up to the hit, then on with the hip.
    const kx = go > 0 ? mix(W.knee[1][0], W.knee[2][0], go) : mix(W.knee[0][0], W.knee[1][0], whip);
    const kd = go > 0 ? mix(W.knee[1][1], W.knee[2][1], go) : mix(W.knee[0][1], W.knee[1][1], whip);
    const turn = (go > 0 ? mix(W.turn[1], W.turn[2], go) : mix(W.turn[0], W.turn[1], whip)) * RAD;
    const aim = f.aim * 0.55 * (go > 0 ? 1 : whip);
    _knee.set(kx, W.y + W.right * kx + W.ahead * kd + aim, -kd);
    // Out from the knee, in the plane.
    _way.set(Math.sin(turn), W.right * Math.sin(turn) + W.ahead * Math.cos(turn), -Math.cos(turn)).normalize();
    if (go > 0) lerp3(W.thigh[1], W.thigh[2], go, _hip);
    else lerp3(W.thigh[0], W.thigh[1], whip, _hip);
    _hip.normalize();
    strike.ankle.copy(_knee).addScaledVector(_way, SHIN);

    // Up from under the near corner; down and folding out of the far one.
    const rise = 1 - lift;
    strike.ankle.x += 0.10 * rise - 0.42 * fall;
    strike.ankle.y -= 0.40 * rise + 0.80 * fall;
    strike.ankle.z += 0.16 * fall;
    _shin.copy(_way).negate();
    _shin.y += 0.55 * fall;
    _shin.normalize();
    _hip.y -= 0.5 * fall;
    _hip.normalize();

    // Toes pointed down the shin, bent a hair the way the boot is going, so the instep lands flat.
    const lead = 0.05;
    strike.toe.copy(_way);
    strike.toe.x -= lead * Math.cos(turn);
    strike.toe.z -= lead * Math.sin(turn);
    strike.toe.normalize();

    strike.ankle.x *= s;
    _shin.x *= s;
    _hip.x *= s;
    strike.toe.x *= s;
    bend(strike, _shin, _hip);
    extra?.(t, out);
    out.dip = ease(t / 0.055) * (1 - ease((t - end) / (f.duration - end)));
  };
}
