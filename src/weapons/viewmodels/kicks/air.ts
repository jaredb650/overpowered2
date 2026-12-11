/**
 * The air family (plan 8.1, job `air`): the dive kick, the flying side kick, the flying knee, the tornado (L/R), the boost
 * kick and the spring off a body.
 *
 * Every move follows its moment-by-moment table (plan 7.9 to 7.14), the owner's overrides for the flying side kick and
 * flying knee, and the nine laws (`laws.test.ts`). No allocations in `anim`; all phase times come from `timesOf(move)`.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import {
  DIVE_KICK, FLYING_KNEE, FLYING_SIDE_KICK, KICK_CONTACT, TORNADO, reachOf, timesOf,
} from '../../melee/kickData';
import { bend, DRIVES, driveAnim, ease as smooth } from './drive';
import { followArc, SHIN, THIGH, along, clamp01, kneeOf, lerp3, mix, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut, LegPose } from './types';

export { SIDE_TIMES } from './drive';

export type AirMove = 'diveKick' | 'flyingSideKick' | 'flyingKnee' | 'tornadoL' | 'tornadoR' | 'boostKick' | 'springOff';

/** Moves that obey the nine laws (`laws.test.ts`). */
export const DONE: KickMove[] = [
  'diveKick',
  'flyingSideKick',
  'flyingKnee',
  'tornadoL',
  'tornadoR',
  'boostKick',
  'springOff',
];

/**
 * Tuned by eye from the camera, view space (x right, y up, -z ahead, eye at the origin).
 * For homing kicks, the striking point reaches out to `reachOf(move)` (+ body contact distance from the hip point
 * `[0, -KICK_CONTACT.hipDrop, 0]`) right at `impactAt`.
 */
const KNEE_LINE_LEN = Math.hypot(-0.11, 0.70, -0.70);
const KNEE_LINE = [-0.11 / KNEE_LINE_LEN, 0.70 / KNEE_LINE_LEN, -0.70 / KNEE_LINE_LEN] as const;

export const POSES = {
  diveKick: DRIVES.diveKick,
  sideKick: DRIVES.flyingSideKick,
  /**
   * 7.11 Flying knee (switch knee, docs/proposals/flying-knee-sheet.md, slowed 2026-12-06): left lead knee rises first, then
   * the switch, the right knee driving higher along KNEE_LINE with its shin tilted 46 deg out to the right so the calf faces
   * the camera. `rCock` is the old drive's start; the slowed drive starts nearer (`R_CHAMBER`), so the knee is seen rising.
   */
  knee: {
    rRest: { knee: [0.063, -0.519, -0.186], hip: [0.17, -0.50, 0.14], shin: [0.02, -0.92, 0.38], toe: [0, -0.35, -0.94] },
    rCock: {
      knee: [0.000 - 0.66 * KNEE_LINE[0], -0.085 - 0.66 * KNEE_LINE[1], -0.550 - 0.66 * KNEE_LINE[2]],
      hip: [0.17, -0.50, 0.14],
      shin: [0.03, -0.80, 0.60],
      toe: [0, -0.60, -0.80],
    },
    rStrike: { knee: [0.000, -0.085, -0.550], hip: [0.085, -0.39, -0.21], shin: [0.77, -0.59, 0.245], toe: [0.42, -0.86, -0.28] },
    rGone: { knee: [0.14, -0.72, -0.02], hip: [0.17, -0.50, 0.14], shin: [0.02, -0.95, 0.30], toe: [0, -0.35, -0.94] },
    lRest: { knee: [-0.17, -0.60, -0.16], hip: [-0.15, -0.46, 0.14], shin: [-0.02, -0.95, 0.30], toe: [0, -0.35, -0.94] },
    lUp: { knee: [-0.13, -0.17, -0.50], hip: [-0.15, -0.42, -0.10], shin: [-0.03, -0.88, 0.47], toe: [0, -0.80, -0.60] },
    lLow: { knee: [-0.22, -0.27, -0.50], hip: [-0.17, -0.48, -0.08], shin: [0.04, -0.64, -0.77], toe: [0.03, -0.25, -0.97] },
    lGone: { knee: [-0.24, -0.56, -0.36], hip: [-0.17, -0.52, 0.10], shin: [0.03, -0.80, -0.60], toe: [0.03, -0.35, -0.94] },
  },
  /**
   * 7.12 Tornado kick (written for tornadoL: right leg strikes right -> left; tornadoR mirrors X):
   * Left knee flashes up first as the body spins, then the right leg whips in a single tilted plane across head height.
   */
  tornado: {
    hipRest: [0.18, -0.46, 0.14],
    hipChamber: [0.10, -0.34, -0.18],
    hipSweep: [0.06, -0.36, -0.18],
    rest: [0.22, -0.92, 0.10],
    // Other leg (left for tornadoL): flashes up clearly through lower-left of picture 0..0.09 as the body spins.
    turnHip: [-0.18, -0.44, 0.02],
    turnRest: [-0.24, -0.92, 0.08],
    turnPeak: [-0.18, -0.34, -0.48],
  },
  boostKick: DRIVES.boostKick,
} as const;

// Reusable scratch vectors (zero allocation in anim).
const _a = new THREE.Vector3();
const _h = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _k = new THREE.Vector3();
const _d = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _line = new THREE.Vector3();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

const easeOutCubic = (t: number): number => {
  const c = clamp01(t);
  return 1 - (1 - c) ** 3;
};

interface KneeKey {
  readonly knee: readonly [number, number, number];
  readonly hip: readonly [number, number, number];
  readonly shin: readonly [number, number, number];
  readonly toe: readonly [number, number, number];
}

/** Places one leg from knee point, hip hint, shin direction and toe direction (flying-knee-sheet.md §3). Zero allocations. */
function setKneeLeg(
  leg: LegPose,
  knee: THREE.Vector3,
  hipHint: THREE.Vector3,
  shin: THREE.Vector3,
  toe: THREE.Vector3,
): void {
  _d.subVectors(knee, hipHint);
  const dLen = _d.length();
  if (dLen > 1e-6) _h.copy(knee).addScaledVector(_d, -THIGH / dLen);
  else _h.copy(hipHint);
  if (shin.lengthSq() > 1e-8) shin.normalize();
  if (toe.lengthSq() > 1e-8) toe.normalize();
  _a.copy(knee).addScaledVector(shin, SHIN);
  _pole.copy(knee).sub(_mid.addVectors(_h, _a).multiplyScalar(0.5));
  setLeg(leg, _h, _a, _pole, toe);
}

/** Blends two `KneeKey` poses linearly on knee/hipHint and as normalized directions on shin/toe. */
function blendKneeKey(leg: LegPose, a: KneeKey, b: KneeKey, t: number): void {
  lerp3(a.knee, b.knee, t, _k);
  lerp3(a.hip, b.hip, t, _h);
  lerp3(a.shin, b.shin, t, _v2);
  lerp3(a.toe, b.toe, t, _toe);
  setKneeLeg(leg, _k, _h, _v2, _toe);
}

/**
 * 0 to 1 over `s` (0 to 1): speeding up over the first `a` of it, then at a steady speed to the end, so a leg that leaves
 * the picture this way never crosses it faster than it must.
 */
function accelThenSteady(s: number, a: number): number {
  const c = clamp01(s);
  return c < a ? (c * c) / (a * (2 - a)) : (2 * c - a) / (2 - a);
}

/** How far down the 1440x900 picture (%) a view-space point is (metrics.ts `PIC_Y`: 0.554 of its depth to the edge). */
const downOf = (y: number, z: number): number => 50 - (50 * y) / (0.554 * -z);

/**
 * The point on the line from `a` through `b` that sits `down` % down the picture, into `out`; returns its share of the way
 * from `a` to `b`. A line in view space is a line on the picture, so this moves a point along its 3D line at a speed set on
 * the screen.
 */
function onLineAtDown(a: THREE.Vector3, b: THREE.Vector3, down: number, out: THREE.Vector3): number {
  const k = (0.554 * (down - 50)) / 50;
  // -y = k * depth along the line: -(a.y + e (b.y - a.y)) = -k (a.z + e (b.z - a.z)).
  const den = (b.y - a.y) - k * (b.z - a.z);
  const e = Math.abs(den) > 1e-9 ? (k * a.z - a.y) / den : 0;
  out.copy(a).lerp(b, e);
  return e;
}

/** The slowed flying knee's moments (owner, 2026-12-06; then 25 % faster, every time / 1.25), seconds from the press; the hit and live times are `FLYING_KNEE`'s. */
export const KNEE_TIMES = {
  /** The left knee reaches its peak, easing out, then floats up (`L_FLOAT`) until the switch (`chamberEnd`). */
  leftPeak: 0.144,
  /** The float begins this long before the peak, so the knee never stops there, and ends this long into the sweep. */
  floatLead: 0.024,
  floatEnd: 0.216,
  /** The left leg sweeps out of the bottom of the picture from `chamberEnd` to this, then is gone. */
  leftGone: 0.336,
  /** The right knee's drive (`chamberEnd` to `impactAt`): its height on the picture eases in, `u ** drivePow`. */
  drivePow: 2.5,
  /** The right knee's drive: the last stretch of `KNEE_LINE` to the strike (m), from just under the picture's bottom. */
  driveLen: 0.22,
  /** A miss carries the knee on, up the picture, this far (m, square to its line, about 3 % of the height) by `carryEnd`. */
  carry: 0.03,
  carryEnd: 0.40,
  /** On a hit the knee is knocked back `load` m along its line over `loadTime` s, then held (to `FLYING_KNEE.holdEnd`). */
  load: 0.05,
  loadTime: 0.0272,
  /** A late hit is held at least this long after its knock-back. */
  lateHold: 0.048,
  /** The drop: back down the knee's line until it is `dropDown` % down the picture (out of it), by `dropEnd`; then gone. */
  dropEnd: 0.556,
  dropDown: 108,
  /** The gun starts back this long after the drop begins, once the knee is clear of the middle. */
  dipBackAfter: 0.056,
} as const;

/**
 * Where the left knee starts: straight under its peak, just under the picture (about 121 % down), so it lifts 0.25 m into
 * view (law 1) and comes in at no more than about 5 % of the picture a frame at 60 fps.
 */
const L_START: KneeKey = { ...POSES.knee.lRest, knee: [-0.14, -0.42, -0.53] };
/** The left knee's float above its peak: about 2.6 % of the picture's height, 2 % of it after the peak. */
const L_FLOAT: KneeKey = {
  ...POSES.knee.lUp,
  knee: [POSES.knee.lUp.knee[0], POSES.knee.lUp.knee[1] + 0.0145, POSES.knee.lUp.knee[2]],
};
/** The left leg's sweep down and forward: halfway (lower leg kicking forward), and just under the picture's bottom. */
const L_MID: KneeKey = { ...POSES.knee.lLow, knee: [-0.19, -0.235, -0.50] };
const L_OUT: KneeKey = { ...POSES.knee.lGone, knee: [-0.24, -0.33, -0.48] };

/** The right knee where its drive starts: `driveLen` back down `KNEE_LINE` from the strike, just under the bottom middle. */
const R_CHAMBER: KneeKey = {
  knee: [
    POSES.knee.rStrike.knee[0] - KNEE_TIMES.driveLen * KNEE_LINE[0],
    POSES.knee.rStrike.knee[1] - KNEE_TIMES.driveLen * KNEE_LINE[1],
    POSES.knee.rStrike.knee[2] - KNEE_TIMES.driveLen * KNEE_LINE[2],
  ],
  // The old drive's hip at the same point of its line (0.22 of 0.66 m from the strike).
  hip: [0.113, -0.427, -0.093],
  shin: POSES.knee.rCock.shin,
  toe: POSES.knee.rCock.toe,
};

/** Square to `KNEE_LINE`, toward the top of the picture: a miss carries the knee on this way, so its reach does not grow. */
const KNEE_UP = [0, Math.SQRT1_2, Math.SQRT1_2] as const;
const _c = new THREE.Vector3();

/** When the knee's hold on a hit (struck at `from`, s from the press) ends, and the drop begins. */
const kneeHoldEnd = (from: number): number =>
  Math.min(Math.max(FLYING_KNEE.holdEnd, from + KNEE_TIMES.loadTime + KNEE_TIMES.lateHold), KNEE_TIMES.dropEnd - 0.064);

/**
 * 7.11 Flying knee, slowed (owner, 2026-12-06: "way too fast, you can't even see it", "like a stop-motion picture"), then
 * made 25 % faster (every time / 1.25; owner, 2026-12-06: "it's twice as slow now, it should be 25% faster"). Every
 * stretch is one eased curve, sampled every frame, and no stretch ends still where the next starts fast. Heights are on the
 * 1440x900 picture.
 *  - 0..144 ms: the left (lead) knee rises from below the picture to about (35 %, 80 %), easing out, its shin hanging under
 *    it; the gun dips over the same time.
 *  - 120..216 ms: it floats up about 2 % more (overlapping the rise and the sweep, so it never stops at either).
 *  - 192..304 ms, the switch: the left leg sweeps down and forward out of the bottom (gone by 336 ms) as the right knee
 *    drives up the last 0.22 m of `KNEE_LINE`, from just under the bottom middle to the strike at about (50 %, 64 %), its
 *    height easing in (`u ** 2.5`), so its last 48 ms are the fastest; its shin turns 46 degrees out (the calf to the camera)
 *    as it comes into the picture.
 *  - 304 ms, the hit (`impactAt`). On a hit: knocked back 0.05 m over 27 ms and held dead still to `holdEnd` (416 ms). On a
 *    miss: carried on about 3 % up the picture, easing out by 400 ms, then still.
 *  - From the hold's end: the knee goes back down its line, speeding up and then steady, out of the bottom by 556 ms; the
 *    gun is back by the end.
 * A late hit (to `liveEnd`) is knocked back from where the knee has carried to and held at least 48 ms; the drop is shorter.
 */
const kneeAnim: KickAnim = (f, out) => {
  const P = POSES.knee;
  const K = KNEE_TIMES;
  const t = f.t;
  const c0 = FLYING_KNEE.chamberEnd;
  const imp = FLYING_KNEE.impactAt;

  // --- Left leg (lead knee): on the press clock, hit or no hit ---
  if (t < K.leftGone) {
    // Up its line from just under the picture, its height easing out (soft arrival), `1 - (1 - r) ** 1.5`: gentler than a
    // square so it comes into the picture at no more than about 5.5 % a frame at 60 fps in the faster knee.
    const r = clamp01(t / K.leftPeak);
    _c.set(L_START.knee[0], L_START.knee[1], L_START.knee[2]);
    _d.set(P.lUp.knee[0], P.lUp.knee[1], P.lUp.knee[2]);
    const rise = clamp01(onLineAtDown(_c, _d, mix(downOf(_c.y, _c.z), downOf(_d.y, _d.z), 1 - Math.pow(1 - r, 1.5)), _k));
    // The float overlaps the end of the rise and the start of the sweep, so the knee never stops at either.
    const floatFrom = K.leftPeak - K.floatLead;
    _k.y += (L_FLOAT.knee[1] - P.lUp.knee[1]) * smooth((t - floatFrom) / (K.floatEnd - floatFrom));
    if (t < c0) {
      lerp3(L_START.hip, P.lUp.hip, rise, _h);
      lerp3(L_START.shin, P.lUp.shin, rise, _v2);
      lerp3(L_START.toe, P.lUp.toe, rise, _toe);
    } else {
      // The sweep down and forward, out of the bottom: added to where the float has the knee.
      const e = accelThenSteady((t - c0) / (K.leftGone - c0), 0.45);
      along(L_FLOAT.knee, L_MID.knee, L_OUT.knee, e, _a);
      _k.x += _a.x - L_FLOAT.knee[0];
      _k.y += _a.y - L_FLOAT.knee[1];
      _k.z += _a.z - L_FLOAT.knee[2];
      along(L_FLOAT.hip, L_MID.hip, L_OUT.hip, e, _h);
      along(L_FLOAT.shin, L_MID.shin, L_OUT.shin, e, _v2);
      along(L_FLOAT.toe, L_MID.toe, L_OUT.toe, e, _toe);
    }
    setKneeLeg(out.L, _k, _h, _v2, _toe);
  } else {
    blendKneeKey(out.L, L_OUT, L_OUT, 0);
    out.L.visible = false;
  }

  // --- Right leg (striking knee) ---
  const aimY = Math.max(-0.10, Math.min(0.12, f.aim * 0.6));
  _v0.set(R_CHAMBER.knee[0], R_CHAMBER.knee[1], R_CHAMBER.knee[2]);
  _v1.set(P.rStrike.knee[0], P.rStrike.knee[1] + aimY, P.rStrike.knee[2]);
  _line.subVectors(_v1, _v0).normalize();
  // If contact comes during the drop, finish withdrawing from that pose.
  // Restarting the hold here would snap the knee back up to the apex.
  const hitAt = f.hitT >= 0 && t - f.hitT <= FLYING_KNEE.holdEnd ? t - f.hitT : -1;

  if (t < c0) {
    // Under the picture, unseen while the left knee shows: from the rest to the drive's start.
    blendKneeKey(out.R, P.rRest, R_CHAMBER, smooth(t / c0));
  } else if (t < imp) {
    // (A hit is only ever struck from `impactAt`; one reported earlier takes effect there.)
    const u = (t - c0) / (imp - c0);
    const d0 = downOf(_v0.y, _v0.z);
    const d1 = downOf(_v1.y, _v1.z);
    const e = onLineAtDown(_v0, _v1, mix(d0, d1, Math.pow(clamp01(u), K.drivePow)), _k);
    const es = smooth(u / 0.6);
    lerp3(R_CHAMBER.hip, P.rStrike.hip, e, _h);
    lerp3(R_CHAMBER.shin, P.rStrike.shin, es, _v2);
    lerp3(R_CHAMBER.toe, P.rStrike.toe, es, _toe);
    setKneeLeg(out.R, _k, _h, _v2, _toe);
  } else {
    // Struck (knocked back from where it had carried to) or carried on (a miss); held; then dropped.
    const from = hitAt >= 0 ? Math.max(imp, hitAt) : imp;
    const carriedTo = hitAt >= 0 ? from : Math.min(t, K.carryEnd);
    const carried = K.carry * easeOutCubic((carriedTo - imp) / (K.carryEnd - imp));
    const load = hitAt >= 0 ? K.load * smooth((t - from) / K.loadTime) : 0;
    const holdEnd = hitAt >= 0 ? kneeHoldEnd(from) : FLYING_KNEE.holdEnd;
    // The carry swings the knee up round the drive's start, so it goes no further out than the strike (law 5).
    const reach = _c.subVectors(_v1, _v0).length();
    const swing = carried / reach;
    _d.set(KNEE_UP[0], KNEE_UP[1], KNEE_UP[2]);
    _k.copy(_v0).addScaledVector(_line, reach * Math.cos(swing) - load).addScaledVector(_d, reach * Math.sin(swing));
    if (t < holdEnd) {
      _h.set(P.rStrike.hip[0], P.rStrike.hip[1], P.rStrike.hip[2]);
      _v2.set(P.rStrike.shin[0], P.rStrike.shin[1], P.rStrike.shin[2]);
      _toe.set(P.rStrike.toe[0], P.rStrike.toe[1], P.rStrike.toe[2]);
      setKneeLeg(out.R, _k, _h, _v2, _toe);
    } else if (t < K.dropEnd) {
      // Back down its line (parallel to the drive, through where it is held) and out of the bottom of the picture.
      const s = accelThenSteady((t - holdEnd) / (K.dropEnd - holdEnd), 0.35);
      _c.copy(_k).sub(_line);
      const e = onLineAtDown(_k, _c, mix(downOf(_k.y, _k.z), K.dropDown, s), _k);
      const es = smooth(s / 0.8);
      lerp3(P.rStrike.hip, R_CHAMBER.hip, Math.min(1, e / K.driveLen), _h);
      lerp3(P.rStrike.shin, R_CHAMBER.shin, es, _v2);
      lerp3(P.rStrike.toe, R_CHAMBER.toe, es, _toe);
      setKneeLeg(out.R, _k, _h, _v2, _toe);
    } else {
      blendKneeKey(out.R, R_CHAMBER, R_CHAMBER, 0);
      out.R.visible = false;
    }
  }

  // --- Gun dip: down as the left knee rises, back once the right knee is clear of the middle ---
  if (t < K.leftPeak) {
    out.dip = easeOutCubic(t / K.leftPeak);
  } else {
    const holdEnd = hitAt >= 0 ? kneeHoldEnd(Math.max(imp, hitAt)) : FLYING_KNEE.holdEnd;
    // (A late hit brings it back sooner, so it is always back by the end.)
    const back = Math.min(holdEnd + K.dipBackAfter, f.duration - 0.048);
    out.dip = t < back ? 1 : 1 - smooth((t - back) / (f.duration - back));
  }
};

/**
 * 7.12 Tornado kick (`tornadoL`: dir = -1, right leg strikes right -> left; `tornadoR`: dir = +1, exact mirror in X):
 *  - 0.00..0.09: other knee flashes up through bottom of picture (first half of spin), then drops out.
 *  - 0.00..0.09: striking knee chambers high at the right/left edge, folded tight (`fold <= 0.55`, `kneeSeen`).
 *  - hold straddling 0.09 (`0.080..0.094`), then whips in ONE tilted plane (`offPlane == 0`) across head height,
 *    reaching apex (pure sideways tangent across centre so instep faces dead into target!) right at `impactAt = 0.12`.
 *  - hit: 0.06 m give back along the arc (on-plane) for 0.028 s, then sweeping follow-through across to opposite side
 *    and smooth fold down and out the bottom.
 *  - miss: continues around the same plane at ~1/3 speed until `liveEnd` (0.30), then folds smoothly down and out.
 */
const TORNADO_TIMES = timesOf('tornadoL');
const TORNADO_CH_ARRIVE = TORNADO_TIMES.chamberEnd - 0.012; // 0.078
const TORNADO_HOLD_END = TORNADO_TIMES.chamberEnd + 0.007; // 0.098 -> hold ~0.020 s straddling 0.09 (i=20..23 still)
const TORNADO_EXT_END = TORNADO_TIMES.impactAt; // 0.120 -> ext ~0.022 s, full right at iImp=29 (0.1208)

/** Point on the tornado's single tilted sweep plane via affine coordinates (a, b) on Pch, Pimp, Pend (exact offPlane = 0). */
function tornadoPlanePoint(dir: 1 | -1, a: number, b: number, aim: number, out: THREE.Vector3): THREE.Vector3 {
  // Written for tornadoL (dir = -1, right leg sweeping right -> left); tornadoR (dir = +1) mirrors X exactly.
  // Pch = [0.14, -0.32, -0.58], Pimp = [0.04, 0.02, -1.08], Pend = [-0.74, -0.22, -0.62].
  const xL = 0.14 + a * (0.04 - 0.14) + b * (-0.74 - 0.14);
  const y = -0.32 + a * (0.02 - -0.32) + b * (-0.22 - -0.32) + aim;
  const z = -0.58 + a * (-1.08 - -0.58) + b * (-0.62 - -0.58);
  return out.set(-dir * xL, y, z);
}

/**
 * Smooth planar arc on the tornado's tilted plane, parameterised by `s` in [0, 2]:
 *   - s = 0 (chamber): (a=0, b=0) -> [0.14, -0.32, -0.58] (knee clearly on screen, fold ~0.40 m)
 *   - s = 0..1 (whip): arcs wide out to the right (-b) and past apex (a2 > 1), then lashes right -> left across head
 *     height to (a=1, b=0) with tangent slightly back-and-down so the pointed instep hits square (face < 15 deg)
 *   - s = 1..2 (follow): C1-continuous carry across to (a=0, b=1) -> [-0.74, -0.22, -0.62]
 */
function tornadoArc(dir: 1 | -1, s: number, aim: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.max(0, Math.min(2.05, s));
  if (c <= 1) {
    const u = 1 - c;
    const a = 3 * u * u * c * 0.48 + 3 * u * c * c * 1.18 + c * c * c * 1.0;
    const b = 3 * u * u * c * -0.56 + 3 * u * c * c * -0.36;
    return tornadoPlanePoint(dir, a, b, aim, out);
  }
  const k = Math.min(1, c - 1);
  const u = 1 - k;
  const a = u * u * 1.0 + 2 * u * k * 0.73;
  const b = 2 * u * k * 0.54 + k * k * 1.0;
  return tornadoPlanePoint(dir, a, b, aim, out);
}

function tornadoAnim(dir: 1 | -1): KickAnim {
  const T = TORNADO_TIMES;
  return (f: KickFrame, out: KickOut): void => {
    const P = POSES.tornado;
    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    const t = f.t;

    // Other leg: first half of the spin, knee flashes up through bottom of picture 0..0.09, then off-screen hidden.
    if (t < 0.09) {
      const k = Math.sin((t / 0.09) * Math.PI);
      _h.set(dir * -P.turnHip[0], P.turnHip[1], P.turnHip[2]);
      _a.set(
        dir * mix(-P.turnRest[0], -P.turnPeak[0], k),
        mix(P.turnRest[1], P.turnPeak[1], k),
        mix(P.turnRest[2], P.turnPeak[2], k),
      );
      _toe.set(dir * 0.25, 0.38, -0.89);
      setLeg(other, _h, _a, _pole.set(dir * 0.35, 0.85, -0.35), _toe);
    } else {
      other.visible = false;
    }

    const restX = -dir * P.rest[0];
    const restY = P.rest[1];
    const restZ = P.rest[2];
    const hipChX = -dir * P.hipChamber[0];
    const hipSwX = -dir * P.hipSweep[0];

    let arcS = -1;
    let foldOutT = 0;

    // Constant outward-upward pole: knee stays cleanly in picture at chamber, ankle leads through whip, zero pop.
    _pole.set(-dir * 0.42, 0.90, 0.16);

    if (t < TORNADO_CH_ARRIVE) {
      const e = 1 - (1 - t / TORNADO_CH_ARRIVE) ** 1.78;
      tornadoArc(dir, 0, f.aim, _v0);
      _a.set(mix(restX, _v0.x, e), mix(restY, _v0.y, e), mix(restZ, _v0.z, e));
      _h.set(-dir * mix(P.hipRest[0], P.hipChamber[0], e), mix(P.hipRest[1], P.hipChamber[1], e), mix(P.hipRest[2], P.hipChamber[2], e));
    } else if (t < TORNADO_HOLD_END) {
      arcS = 0;
      tornadoArc(dir, 0, f.aim, _a);
      _h.set(hipChX, P.hipChamber[1], P.hipChamber[2]);
    } else if (t < TORNADO_EXT_END) {
      const u = clamp01((t - TORNADO_HOLD_END) / (TORNADO_EXT_END - TORNADO_HOLD_END));
      arcS = Math.pow(u, 1.58);
      tornadoArc(dir, arcS, f.aim, _a);
      _h.set(
        mix(hipChX, hipSwX, arcS),
        mix(P.hipChamber[1], P.hipSweep[1], arcS),
        mix(P.hipChamber[2], P.hipSweep[2], arcS),
      );
      // Unfold the leg quickly in the first half (ankle leads knee) and lock straight right at impactAt (arcS = 1).
      _d.subVectors(_h, _a);
      const curD = _d.length();
      const wantD = mix(0.402, THIGH + SHIN + 0.02, Math.pow(arcS, 0.55));
      if (curD > wantD && curD > 1e-5) {
        _h.copy(_a).addScaledVector(_d, wantD / curD);
      }
    } else {
      // No rewind to centre if the instep met the target partway round the arc.
      arcS = followArc(t, f.hitT, T.impactAt, T.liveEnd, 0.058);
      const e = clamp01(arcS - 1);
      foldOutT = smooth((t - T.liveEnd) / (f.duration - T.liveEnd));
      tornadoArc(dir, arcS, f.aim, _a);
      _a.lerp(_v0.set(dir * 0.58, -0.94, -0.42), foldOutT);
      _h.set(mix(hipSwX, -dir * 0.16, e), mix(P.hipSweep[1], -0.44, e) - 0.29 * foldOutT, mix(P.hipSweep[2], 0.02, e));
    }

    // Toe `POINT`: align pointed toes perpendicular to the sweep tangent in the (shin, tangent) plane so the instep
    // (+Y_boot, the component of `knee -> ankle` reversed perpendicular to toe) faces straight into the whip!
    if (arcS >= 0) {
      const s0 = Math.max(0, arcS - 0.015);
      const s1 = Math.min(2.0, arcS + 0.015);
      tornadoArc(dir, s0, f.aim, _v0);
      tornadoArc(dir, s1, f.aim, _v1);
      _v1.sub(_v0);
      if (_v1.lengthSq() > 1e-8) _v1.normalize();
      else _v1.set(dir, 0, 0);
      kneeOf(_h, _a, _pole, _k);
      _v2.subVectors(_a, _k).normalize(); // outward along shin (toes point out along leg!)
      _toe.copy(_v2).addScaledVector(_v1, 0.18);
      if (_toe.lengthSq() > 1e-6) _toe.normalize();
      else _toe.set(0, 0, -1);
    } else {
      _toe.set(-dir * 0.35, 0.35, -0.87);
    }

    setLeg(strike, _h, _a, _pole, _toe);
    out.dip = smooth(t / 0.044) * (1 - smooth((t - T.liveEnd) / (f.duration - T.liveEnd)));
  };
}

/**
 * 7.13 Boost kick: jet-driven side kick dead down the centre, heel first, leg rock-solid like an iron bar (no leg
 * shudder; shake lives in the camera).
 */
const BOOST_TIMES = timesOf('boostKick');

/**
 * 7.14 Spring off a body (0.22 s, animation only): both knees flash low at bottom of screen (0..0.04), both legs stamp
 * straight down and back (0.04..0.10), then gone (0.10..0.22). Gun dip <= 0.35, back to 0 by 0.12.
 */
const springOffAnim: KickAnim = (f, out) => {
  const t = f.t;
  if (t >= 0.10) {
    out.L.visible = false;
    out.R.visible = false;
  } else {
    for (let i = 0; i < 2; i++) {
      const isR = i === 1;
      const leg = isR ? out.R : out.L;
      const side = isR ? 1 : -1;
      const peak = isR ? 0.04 : 0.047;
      const tuck = smooth(t / peak) * (1 - smooth((t - peak) / (0.10 - peak)));
      leg.ankle.set(side * (0.24 - 0.052 * tuck), -0.83 + 0.25 * tuck, -0.39 - 0.06 * tuck);
      leg.toe.set(side * 0.10, 0.50, -0.86);
      bend(leg, _d.set(side * 0.16, 0.86, -0.48).normalize(), _k.set(-side * 0.11, -0.72, 0.68).normalize());
    }
  }
  if (t < 0.04) out.dip = 0.35 * smooth(t / 0.04);
  else if (t < 0.12) out.dip = 0.35 * (1 - smooth((t - 0.04) / 0.08));
  else out.dip = 0;
};

/** Helper to read full reach of a move from the hip point (used by tests and reports). */
export function airFootReach(move: AirMove): number {
  const r = reachOf(move);
  if (r <= 0) return 0;
  const hipY = -KICK_CONTACT.hipDrop;
  if (move === 'flyingSideKick') {
    const p = POSES.sideKick.thrust;
    return Math.hypot(p[0], p[1] - hipY, p[2]) + 0.115;
  }
  if (move === 'boostKick') {
    const p = POSES.boostKick.thrust;
    return Math.hypot(p[0], p[1] - hipY, p[2]) + 0.115;
  }
  if (move === 'diveKick') {
    const p = POSES.diveKick.thrust;
    return Math.hypot(p[0], p[1] - hipY, p[2]) + 0.115;
  }
  if (move === 'flyingKnee') {
    const p = POSES.knee.rStrike.knee;
    return Math.hypot(p[0], p[2]);
  }
  tornadoArc(-1, 1, 0, _v0);
  return Math.hypot(_v0.x, _v0.y - hipY, _v0.z) + 0.115;
}

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law']): KickDef => ({ anim, space: 'view', cues, law });

const tornadoCues = (dir: 1 | -1): Cue[] => [
  { at: 0, sound: ['kick_swing', 1.1, 1.24, 0.04], camTurn: [-0.016, dir * 0.042, 0.26], cam: [0, 0, -dir * 0.025] },
  { at: TORNADO_HOLD_END, camTurn: [-0.028, -dir * 0.110, 0.37], cam: [0, 0, dir * 0.072], fov: [4.8, 0.18] },
  { at: 'hit', cam: [0.036, -dir * 0.025, -dir * 0.030], fov: [4.2, 0.16], shake: TORNADO.shake },
];

export const DEFS: KickDefs<AirMove> = {
  diveKick: def(driveAnim('diveKick'), [
    { at: 0, sound: ['kick_swing', 1.12, 0.86, 0.04], camTurn: [-0.018, 0, 0.20] },
    { at: DIVE_KICK.chamberEnd, cam: [-0.014, 0, 0.015], fov: [4.2, 0.18] },
    { at: 'hit', cam: [0.044, 0, 0.018], fov: [4.8, 0.16], shake: DIVE_KICK.shake },
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),

  flyingSideKick: def(driveAnim('flyingSideKick'), [
    // Draw the shoulder back, then drive the view through the strike. The jolt belongs to contact alone.
    { at: 0, sound: ['gear_rustle', 0.50, 0.88, 0.05], camTurn: [-0.025, -0.048, 0.58], camY: [-0.045, 0.52] },
    { at: FLYING_SIDE_KICK.chamberEnd, sound: ['kick_swing', 1.22, 0.74, 0.04],
      camTurn: [0.012, 0.059, 0.21], camY: [0.048, 0.23], fov: [5.6, 0.23] },
    { at: 'hit', cam: [0.043, 0, 0], fov: [3.4, 0.16], shake: FLYING_SIDE_KICK.shake },
  ], {
    kind: 'thrust', leg: 'R', face: 'blade',
    slow: { holdMax: 0.12, extendMax: 0.06, path: 0.55, peakSpeed: 14, recoilWithin: 0.23 },
  }),

  flyingKnee: def(kneeAnim, [
    // A: the wind-up. The view dips about 5 degrees and drops as the left knee rises, eased in by 144 ms (a turn, not a
    // kick of the view: a kick lands in one frame and read as stop motion), and eases back over the rest. The left knee's
    // whoosh is the swing pitched low (0.75) and a little quieter (0.85 of the drive's), owner 2026-12-06.
    { at: 0, sound: ['kick_swing', 1.05 * 0.85, 0.75, 0.04], camTurn: [-0.087, 0, 0.576], camY: [-0.035, 0.576] },
    // B: the switch. The view tips up about 8 degrees with the right knee and rises, there by the strike (304 ms); the
    // right knee's drive gets the normal whoosh.
    { at: FLYING_KNEE.chamberEnd, sound: ['kick_swing', 1.05, 1.08, 0.04], camTurn: [0.140, 0, 0.448], camY: [0.05, 0.448] },
    // C: the hit. A nod into him, a hard short punch and shake. Nothing after it.
    { at: 'hit', cam: [-0.050, 0, 0], fov: [5.5, 0.12], shake: 0.9 },
  ], {
    kind: 'knee', leg: 'R', face: 'knee', camPitch: 0.45, chamberLeg: 'L',
    slow: { holdMax: 0.12, extendMax: 0.13, path: 0.18, peakSpeed: 3.5, recoilWithin: 0.22 },
  }),
  tornadoL: def(tornadoAnim(-1), tornadoCues(-1), { kind: 'swing', leg: 'R', face: 'instep' }),
  tornadoR: def(tornadoAnim(1), tornadoCues(1), { kind: 'swing', leg: 'L', face: 'instep' }),

  boostKick: def(driveAnim('boostKick'), [
    { at: 0, sound: ['kick_swing', 1.2, 0.7, 0.04], cam: [0.012, 0, 0.020] },
    { at: BOOST_TIMES.chamberEnd, shake: 0.12 },
    { at: BOOST_TIMES.chamberEnd + 0.004, sound: ['dash', 0.9, 0.8], cam: [-0.026, 0.015, -0.080], fov: [5.0, 0.30] },
    { at: 0.15, shake: 0.12 },
    { at: 0.225, shake: 0.12 },
    { at: 'hit', cam: [0.042, 0, 0.050], fov: [4.0, 0.20], shake: 0.75 },
    { at: 'miss', fov: [-3.0, 0.20] },
  ], { kind: 'thrust', leg: 'R', face: 'heel' }),

  springOff: def(springOffAnim, [
    { at: 0, sound: ['player_jump', 1.0, 1.1], fov: [2.5, 0.20] },
    { at: 0.04, sound: ['kick_impact', 0.5, 1.2], cam: [-0.020, 0, 0] },
  ], { kind: 'step', leg: 'R', face: 'sole' }),
};
