/**
 * The katana's moves in first person: rest, the three cuts, the stab, the flurry, the tornado (`spin`), the flying slash
 * (`wave`), the cleave, and the draw. The guard and the block reaction live in swordGuard.ts; the smear in swordSmear.ts.
 *
 * No cut is keyed by hand. Each one is an arc in a cutting plane that goes out through the target, swung from a pivot behind
 * the chest (swordCut.ts): the hands ride the arc, so they cross the screen; the blade lies in the plane, reaching out
 * ahead of the hands with its edge into the target; and nothing turns it but a turn about the plane's normal, so it
 * cannot land with its flat or roll about its own length. This file drives each arc through time:
 *   load (wound back along the same arc, the blade already set, still for its last moments) -> strike (the hands speeding
 *   up into contact at `a.impact`, the blade carried in as it is) -> follow-through (the hands brake hard; the blade, let
 *   go, whips through to the far side of the target) -> hold -> set (the one place the edge turns over: across to where
 *   the next cut winds up from).
 * The stab and the flurry are thrusts: the blade travels along its own line, which runs through the crosshair.
 * If `a.impact` is 0 (hits on the click), the cuts, the stab and the tornado skip the load and start cutting on frame one.
 */
import * as THREE from 'three';
import type { SwordLoad } from '../../../core/gameplay';
import { clamp, damp } from '../../../core/math';
import { inOut, outCubic, outQuad, seg } from '../curves';
import type { Anim } from '../def';
import { bladeGlintRun, blockOverlay, COCK, guardClip, whiffClip } from './swordGuard';
import { cutPose, cutReach, cutThrough, leverPose, thrustPose, type Cut, type Vec3 } from './swordCut';
import { carryPose } from './swordMotion';
import { setSteelSmearStyle, type SteelSmearStyle } from './swordSmear';

/** Pose of the sword in view space: position (metres), then Euler X, Y, Z (radians). */
export type Pose = readonly [number, number, number, number, number, number];

export const REST: Pose = [0.2, -0.205, -0.43, 0.88, 0.14, -0.72];

const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------------------------
// The cuts (58 degree view camera; the screen is 1440 by 900 in the notes below, as across %, down %)
// ---------------------------------------------------------------------------------------------

/**
 * The three cuts share one build (swordCut.ts, `cutThrough`). Each cutting plane runs from beside the eye out to a point on
 * the line of sight 1.25 to 1.65 m ahead, where the target is cut: it goes out through whoever stands at the crosshair
 * instead of facing the camera. The eye is 0.22 to 0.24 m off the plane, so a cut is seen about 14 degrees from one side:
 * at less the blade is a needle seen from its back, at more it stands up and wipes across the screen again.
 *
 * The hands lead and the blade trails them, reaching out ahead with its edge into the target. It is carried in already
 * set (it turns 14 degrees in the whole strike), lands 55 to 62 degrees off the line to the target, and is let go as it
 * lands: it whips through to the other side of the target in the follow-through. So the edge faces what it cuts from the
 * end of the wind-up until it has cut, and the only thing that ever turns the edge over is the set between two cuts.
 *
 * The pivot is 0.4 m behind the eye (the turn of the hips and shoulders behind the arms): from there the hands' arc is
 * flat enough to cross the 58 degree view from edge to edge 0.56 to 0.7 m ahead, far enough that the gloves stay small.
 */
const PIVOT = [-0.4, 0] as const;
/**
 * Swing 1: shoulder to hip, down and to the left, in a plane 28 degrees from level (steeper and the blade stands too far
 * above level as it lands). Wound up by the right shoulder with the blade already over the target, edge down into him and
 * its back to the eye; the hands drive down to the left hip and the blade chops down after them.
 */
const CUT1 = cutThrough({ side: 28, off: 0.244, aim: 1.25, pivot: PIVOT, hilt: [[0.56, 0.38], [0.68, -0.34], [0.66, -0.41]], blade: [69, 55, -13], whip: 1 });
/** Swing 2: rising, up and to the right from the left hip, the blade low and reaching out, edge up into the target. */
const CUT2 = cutThrough({ side: 218, off: -0.22, aim: 1.3, pivot: PIVOT, hilt: [[0.66, 0.37], [0.66, -0.12], [0.64, -0.25]], blade: [76, 62, -50], whip: 1 });
/**
 * Swing 3: the big flat cut, right to left. The plane is level from side to side and the blade lies in it the whole way,
 * seen a little from above; the hands cross the bottom third of the screen from edge to edge.
 */
function levelCut(end: number): Cut {
  return cutThrough({
    side: 0, off: 0.24, aim: 1.65, pivot: PIVOT,
    hilt: [[0.56, 0.4], [0.7, -0.35], [0.64, -0.46]], blade: [70, 56, end], whip: 1,
  });
}
// Brake while the point still reads beyond the gloves. The spin carries on
// farther so its stand-up can turn about the edge.
const CUT3 = levelCut(-14);
const SPIN_CUT = levelCut(-40);
/**
 * The flying slash: swing 3's plane and contact picture, laid back to the right and braked 14 degrees past contact so the
 * blade stops long across the screen while the crescent flies away.
 */
const WAVE_CUT = cutThrough({
  side: 0, off: 0.24, aim: 1.65, pivot: PIVOT,
  hilt: [[0.56, 0.18], [0.7, -0.35], [0.69, -0.39]], blade: [78, 56, 42], whip: 1,
});
/**
 * The cleave: vertical plane 0.54 m to the right of the eye crossing the line of sight 1.2 m ahead (seen 24 degrees from
 * its left so the blade shows its flat), lifting off the top of the screen and driving down through the crosshair into the
 * floor ahead.
 */
const CLEAVE_CUT = cutThrough({
  side: 90, off: 0.54, aim: 1.2, pivot: [0, 0],
  // HIGH lowered four 2% steps from (84, 38) (0.07 m) to (84, 46) (0.022 m) so the left sleeve exits the bottom edge cleanly.
  hilt: [[0.56, 0.022], [0.6, -0.14], [0.6, -0.155]], blade: [97, -27, -28], whip: 1,
});
/**
 * Shockwave ground slam: overhead vertical drive straight down into the floor ahead, planted hard on landing,
 * trembling in the slab, then drawn back along the blade axis into guard.
 */
const GROUND_SLAM_CUT = cutThrough({
  side: 90, off: 0.36, aim: 1.15, pivot: [0.06, -0.04],
  hilt: [[0.50, 0.16], [0.60, -0.18], [0.58, -0.22]], blade: [108, -32, -38], whip: 1,
});
/** Heavy right-to-left cleave: level plane a hand's width under the eye, bigger brother of CUT3. */
const HEAVY_RIGHT = cutThrough({
  side: 0, off: 0.24, aim: 1.65, pivot: [-0.4, 0],
  hilt: [[0.42, 0.50], [0.72, -0.33], [0.62, -0.47]], blade: [72, 52, -52], whip: 1,
});
/** Heavy left-to-right cleave: exact mirror of HEAVY_RIGHT. */
const HEAVY_LEFT = cutThrough({
  side: 180, off: -0.24, aim: 1.65, pivot: [-0.4, 0],
  hilt: [[0.42, 0.50], [0.72, -0.33], [0.62, -0.47]], blade: [72, 52, -52], whip: 1,
});
// v2 (was: off -0.30, aim 1.25, hilt [[0.44, 0.40], [0.68, -0.06], [0.56, -0.22]], blade [18, 40, -54] as built)
const HEAVY_UP = cutThrough({ side: 270, off: -0.52, aim: 0.80, pivot: [-0.3, 0.5],
  hilt: [[0.43, 0.31], [0.74, 0.07], [0.72, -0.07]], blade: [8, 12, -58], whip: 1 });
// v3 (clear crosshair on load, steep downward chop at stop; was: pivot [-0.04, -0.26], hilt [[0.46, 0.20], [0.60, -0.16], [0.50, -0.28]], blade [84, 14, 0])
const HEAVY_OVERHEAD = cutThrough({ side: 90, off: 0, aim: 1.25, pivot: [0.20, -0.05],
  hilt: [[0.46, 0.245], [0.60, -0.18], [0.56, -0.275]], blade: [112, 18, -38], whip: 1 });

/** Minimum heavy charge (0..1) that switches a katana heavy swing onto its exaggerated full-follow-through clip. */
export const HEAVY_CHARGED_THRESHOLD = 0.85;

/**
 * Fully charged directional heavy cuts: deeper coil, harder acceleration, and full all-the-way-through follow-through
 * in the exact same cutting planes as the uncharged heavies so release from `load` stays in-plane with zero pop.
 */
const HEAVY_RIGHT_CHARGED = cutThrough({
  side: 0, off: 0.24, aim: 1.65, pivot: [-0.4, 0],
  hilt: [[0.38, 0.54], [0.74, -0.28], [0.48, -0.62]], blade: [92, 44, -102], whip: 1,
});
const HEAVY_LEFT_CHARGED = cutThrough({
  side: 180, off: -0.24, aim: 1.65, pivot: [-0.4, 0],
  hilt: [[0.38, 0.54], [0.74, -0.28], [0.48, -0.62]], blade: [92, 44, -102], whip: 1,
});
const HEAVY_UP_CHARGED = cutThrough({
  side: 270, off: -0.52, aim: 0.80, pivot: [-0.3, 0.5],
  hilt: [[0.40, 0.37], [0.74, 0.05], [0.52, -0.25]], blade: [28, 6, -112], whip: 1,
});
const HEAVY_OVERHEAD_CHARGED = cutThrough({
  side: 90, off: 0, aim: 1.25, pivot: [0.20, -0.05],
  hilt: [[0.45, 0.265], [0.62, -0.16], [0.46, -0.36]], blade: [132, 14, -88], whip: 1,
});

/** Load stance shares and creep amounts per direction (Section 4.2). For `thrust`, `creep` is metres back along TH. */
export const LOAD = {
  up: { share: 0.55, creep: 0.10 },
  overhead: { share: 0.91, creep: 0.06 },
  left: { share: 0.62, creep: 0.08 },
  right: { share: 0.62, creep: 0.08 },
  thrust: { share: 0, creep: 0.26 },
} as const;

const LOAD_CUTS = {
  up: HEAVY_UP,
  overhead: HEAVY_OVERHEAD,
  left: HEAVY_LEFT,
  right: HEAVY_RIGHT,
} as const;

const HEAVY_DIR = {
  heavyUp: 'up',
  heavyOverhead: 'overhead',
  heavyLeft: 'left',
  heavyRight: 'right',
} as const;

/** A cut through time. Times are shares of the move at its own hit time; `a.impact` moves the hit and the rest with it. */
interface Swing {
  readonly cut: Cut;
  /** The sword has reached the wind-up, the strike starts, the blow lands. A light has no pause between cock and load. */
  readonly cock: number;
  readonly load: number;
  readonly hit: number;
  /** The follow-through's far end; back from the overshoot; the set starts (it ends with the move). */
  readonly stop: number;
  readonly settle: number;
  readonly set: number;
  /** Radians the wind-up creeps further back between `cock` and `load`, and radians the follow-through goes too far. */
  readonly creep: number;
  readonly over: number;
  /** How the strike speeds up: the angle left to go falls as 1 - u^ease. Higher: later and harder. */
  readonly ease: number;
  /** First slope of the wrists' whip step after contact (`LET_GO` by default; higher snaps faster through follow-through). */
  readonly whipLetGo: number;
  /** Where the set carries the sword: the next cut's wind-up, or `REST` when `rest` is true. Null: stays at cut.to. */
  readonly next: ArrayLike<number> | null;
  /** Optional midpoint pose for `set -> 1` recovery so extreme follow-throughs return cleanly across the front. */
  readonly returnMid: ArrayLike<number> | null;
  /** True for a move that drops its wind-up when `a.impact` is 0. */
  readonly skip: boolean;
  /** The follow-through's braking curve, worked out so the blade's speed has no jolt at contact. */
  brake?: number;
}

/** The pose of `cut` with its lever at `angle`, as a new array: for the named positions. */
function poseAt(cut: Cut, angle: number): Float64Array {
  const out = new Float64Array(6);
  cutPose(out, cut, angle);
  return out;
}

/**
 * How hard the wrists let go as the blow lands: the first slope of the blade's whip through the follow-through (a smooth
 * step from its angle at contact to its angle at the end, over hit to stop). 1.5: fastest at once and a moment after.
 */
const LET_GO = 1.5;

function swing(
  cut: Cut,
  ms: number,
  t: { cock: number; load: number; hit: number; stop: number; settle: number; set: number },
  o: {
    next?: Cut | null;
    rest?: boolean;
    skip?: boolean;
    ease?: number;
    creep?: number;
    over?: number;
    whipLetGo?: number;
    returnMid?: ArrayLike<number> | null;
  } = {},
): Swing {
  const creep = o.creep ?? 1.6 * DEG;
  return {
    cut, cock: t.cock / ms, load: t.load / ms, hit: t.hit / ms, stop: t.stop / ms, settle: t.settle / ms, set: t.set / ms,
    creep, over: o.over ?? 2 * DEG, ease: o.ease ?? 2, whipLetGo: o.whipLetGo ?? LET_GO,
    skip: o.skip ?? true,
    next: o.rest ? REST : o.next ? poseAt(o.next, o.next.from + creep) : null,
    returnMid: o.returnMid ?? null,
  };
}

const SWINGS = {
  // A light uses the whole load to arrive from the previous pose. If the last swing ran to
  // completion it has already done most of the travel, leaving only a few degrees of preload.
  // Start changing sides near the combo window, before the next tap can interrupt the recovery.
  light1: swing(CUT1, 250, { cock: 32, load: 32, hit: 70, stop: 112, settle: 143, set: 158 }, { next: CUT2 }),
  // 300 ms, the blow at 70.
  light2: swing(CUT2, 300, { cock: 32, load: 32, hit: 70, stop: 116, settle: 151, set: 181 }, { next: CUT3 }),
  // 350 ms, the blow at 100. The set is the long one: up and over the head to the right shoulder, so held fire loops.
  light3: swing(CUT3, 350, { cock: 52, load: 52, hit: 100, stop: 152, settle: 191, set: 211 }, { next: CUT1 }),
  // The flying slash: laid back to the right, held glowing, stopping under the crosshair (420 ms, the blow at 168).
  wave: swing(WAVE_CUT, 420, { cock: 40, load: 120, hit: 168, stop: 200, settle: 230, set: 420 }, { skip: false, creep: 1.45 * DEG, over: 1 * DEG }),
  // The cleave (500 ms, the blade in the floor at 180): no follow-through to speak of, it stops in the floor.
  cleave: swing(CLEAVE_CUT, 500, { cock: 80, load: 128, hit: 180, stop: 190, settle: 205, set: 500 }, { skip: false, ease: 2.4, creep: 2 * DEG, over: 0.5 * DEG }),
  // Shockwave ground slam (560 ms, blade slams into floor at 82 ms, trembles embedded, pulls cleanly out into guard).
  groundSlam: swing(GROUND_SLAM_CUT, 560, { cock: 22, load: 34, hit: 82, stop: 102, settle: 132, set: 465 }, { skip: false, rest: true, ease: 2.6, creep: 1 * DEG, over: 0.6 * DEG }),
  // Directional heavy cuts (Section 4.3).
  heavyRight: swing(HEAVY_RIGHT, 560, { cock: 55, load: 70, hit: 150, stop: 215, settle: 255, set: 340 }, { skip: false, rest: true, ease: 2.2, creep: 1 * DEG, over: 3 * DEG }),
  heavyLeft: swing(HEAVY_LEFT, 560, { cock: 55, load: 70, hit: 150, stop: 215, settle: 255, set: 340 }, { skip: false, rest: true, ease: 2.2, creep: 1 * DEG, over: 3 * DEG }),
  heavyUp: swing(HEAVY_UP, 520, { cock: 45, load: 60, hit: 135, stop: 195, settle: 230, set: 300 }, { skip: false, rest: true, ease: 2.2, creep: 1 * DEG, over: 3 * DEG }),
  heavyOverhead: swing(HEAVY_OVERHEAD, 600, { cock: 65, load: 80, hit: 160, stop: 182, settle: 205, set: 330 }, { skip: false, rest: true, ease: 2.0, creep: 1 * DEG, over: 1 * DEG }),
} as const;

const CHARGED_SWINGS = {
  heavyRight: swing(
    HEAVY_RIGHT_CHARGED, 560,
    { cock: 60, load: 78, hit: 150, stop: 235, settle: 270, set: 325 },
    { skip: false, rest: true, ease: 2.9, creep: 2 * DEG, over: 8 * DEG, whipLetGo: 2.4, returnMid: poseAt(HEAVY_RIGHT, HEAVY_RIGHT.to) },
  ),
  heavyLeft: swing(
    HEAVY_LEFT_CHARGED, 560,
    { cock: 60, load: 78, hit: 150, stop: 235, settle: 270, set: 325 },
    { skip: false, rest: true, ease: 2.9, creep: 2 * DEG, over: 8 * DEG, whipLetGo: 2.4, returnMid: poseAt(HEAVY_LEFT, HEAVY_LEFT.to) },
  ),
  heavyUp: swing(
    HEAVY_UP_CHARGED, 520,
    { cock: 50, load: 66, hit: 135, stop: 220, settle: 260, set: 340 },
    { skip: false, rest: true, ease: 2.9, creep: 2 * DEG, over: 7 * DEG, whipLetGo: 2.4, returnMid: poseAt(HEAVY_UP, HEAVY_UP.to) },
  ),
  heavyOverhead: swing(
    HEAVY_OVERHEAD_CHARGED, 600,
    { cock: 72, load: 90, hit: 160, stop: 222, settle: 260, set: 335 },
    { skip: false, rest: true, ease: 2.9, creep: 2 * DEG, over: 5 * DEG, whipLetGo: 2.4, returnMid: poseAt(HEAVY_OVERHEAD, HEAVY_OVERHEAD.to) },
  ),
} as const;

/** The lever's angle `t` (nominal share, at or past `load`) into a swing. */
function swingAngle(sw: Swing, t: number): number {
  const cut = sw.cut;
  const start = sw.cock < sw.load ? cut.from - sw.creep : cut.from;
  if (t < sw.hit) return start * (1 - ((t - sw.load) / (sw.hit - sw.load)) ** sw.ease);
  const far = cut.to + sw.over;
  if (t < sw.stop) {
    // Braking: the curve whose first speed is the strike's last, so nothing jolts at contact (kept inside sane bounds).
    const brake = (sw.brake ??= clamp((sw.ease * -start * (sw.stop - sw.hit)) / (far * (sw.hit - sw.load)), 1.5, 3));
    return far * (1 - (1 - (t - sw.hit) / (sw.stop - sw.hit)) ** brake);
  }
  if (t < sw.settle) return far - sw.over * inOut((t - sw.stop) / (sw.settle - sw.stop));
  return cut.to;
}

/** The share (0..1) of the whip done `u` (0..1) through the follow-through. */
function whip(u: number, letGo = LET_GO): number {
  const u2 = u * u;
  return letGo * (u2 * u - 2 * u2 + u) + 3 * u2 - 2 * u2 * u;
}

/**
 * The sword's pose `t` (nominal share, at or past `load`) into a swing. Up to the blow the lever's angle gives the whole
 * pose. From the blow on the hands brake along the arc and the blade, let go, whips through on the clock: the wrists do
 * not wait on how far the hands have still to go.
 */
function swingPose(out: Float64Array, sw: Swing, t: number): void {
  const cut = sw.cut;
  const angle = swingAngle(sw, t);
  if (t <= sw.hit) {
    cutPose(out, cut, angle);
    return;
  }
  // Finish drawing the elbows in at the brake, not partway through it when the lever crosses
  // cut.to. The wrists run on a little after the hands and release the tension through the hold.
  const u = seg(t, sw.hit, sw.stop);
  const reach = t >= sw.stop ? cut.reach[2] : cutReach(cut, cut.to * angle / (cut.to + sw.over));
  const wrist = cut.wrist[1] + (cut.wrist[2] - cut.wrist[1]) * whip(u, sw.whipLetGo);
  const give = sw.next ? sw.over * 0.65 * inOut(seg(t, sw.hit, sw.settle)) * (1 - inOut(seg(t, sw.settle, sw.set))) : 0;
  leverPose(out, cut, angle, reach, wrist + give);
}

// ---------------------------------------------------------------------------------------------
// The tornado: swing 3's lever carried twice round, three times across the front, then stood up
// ---------------------------------------------------------------------------------------------

/**
 * [ms into the 500 ms move, the lever's angle in degrees, 1 where it stands still]: wound up, pass 1, round the back,
 * pass 2, round the back, pass 3, the brake.
 */
const SPIN_TURN: readonly (readonly [number, number, number?])[] = [
  [0, -45, 1], [20, -44], [34, -43, 1],
  [60, 0], [84, 40],
  [137, 322], [160, 360], [184, 400],
  [237, 682], [260, 720],
  [274, 729], [308, 727, 1], [500, 727, 1],
];
const SPIN_MS = 500;
/** The last pass meets the front at 260 ms, brakes by 308, stands up by 380 and settles by 420. */
const SPIN_LAST = 260;
const SPIN_LAST_STOP = 308;
const SPIN_STAND = 380;
const SPIN_SETTLE = 420;
const SPIN_HIT = 60 / SPIN_MS;
/** While the lever is round the back (between these angles, degrees) the arms draw in and come out again. */
const SPIN_BACK = [30, 330] as const;
/** Raised pose after the tornado brakes: blade standing up on the left, flat toward the eye. */
const SPIN_RAISED: Pose = [-0.185, -0.219, -0.58, 1.328, 0.307, -2.208];
/** The cut's end pose where the tornado brakes (308 ms, lever at 727 deg, wrists whipped through). */
const SPIN_END = (() => {
  const out = new Float64Array(6);
  const a = 7 * DEG;
  leverPose(out, SPIN_CUT, a, cutReach(SPIN_CUT, Math.min(a, SPIN_CUT.to)), SPIN_CUT.wrist[2]);
  return out;
})();
/** 3 degrees past RAISED about the exact stand-up axis from SPIN_END to SPIN_RAISED, for the 380 to 420 ms settle. */
const SPIN_RAISED_OVER: Pose = (() => {
  const q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(SPIN_END[3], SPIN_END[4], SPIN_END[5], 'XYZ'));
  const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(SPIN_RAISED[3], SPIN_RAISED[4], SPIN_RAISED[5], 'XYZ'));
  const rel = q1.clone().multiply(q0.clone().invert());
  if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
  const axis = new THREE.Vector3(rel.x, rel.y, rel.z).normalize();
  const qOver = new THREE.Quaternion().setFromAxisAngle(axis, 3 * DEG).multiply(q1);
  const e = new THREE.Euler().setFromQuaternion(qOver, 'XYZ');
  return [SPIN_RAISED[0], SPIN_RAISED[1], SPIN_RAISED[2], e.x, e.y, e.z] as const;
})();

/** The lever's angle (radians) `ms` into the tornado: a smooth curve through SPIN_TURN. */
export function spinAngle(ms: number): number {
  const k = SPIN_TURN;
  let i = 1;
  while (i < k.length - 1 && ms > k[i]![0]) i++;
  const a = k[i - 1]!;
  const b = k[i]!;
  const u = clamp((ms - a[0]) / (b[0] - a[0]));
  // Slopes from the neighbours either side (flat at the two ends), so the turn has no corners.
  const p = k[i - 2];
  const n = k[i + 1];
  const ma = p && !a[2] ? (b[1] - p[1]) / (b[0] - p[0]) : 0;
  const mb = n && !b[2] ? (n[1] - a[1]) / (n[0] - a[0]) : 0;
  const h = b[0] - a[0];
  const u2 = u * u;
  const u3 = u2 * u;
  return ((2 * u3 - 3 * u2 + 1) * a[1] + (u3 - 2 * u2 + u) * h * ma + (-2 * u3 + 3 * u2) * b[1] + (u3 - u2) * h * mb) * DEG;
}

function spinPose(out: Float64Array, ms: number): void {
  if (ms >= SPIN_SETTLE) {
    set(out, SPIN_RAISED);
    return;
  }
  if (ms >= SPIN_STAND) {
    const u = (ms - SPIN_STAND) / (SPIN_SETTLE - SPIN_STAND);
    const k = u < 0.5 ? inOut(u * 2) : inOut((1 - u) * 2);
    carryPose(out, SPIN_RAISED, SPIN_RAISED_OVER, k);
    return;
  }
  if (ms > SPIN_LAST_STOP) {
    carryPose(out, SPIN_END, SPIN_RAISED, inOut((ms - SPIN_LAST_STOP) / (SPIN_STAND - SPIN_LAST_STOP)), -0.036, 0.04, 0.11);
    return;
  }
  const cut = SPIN_CUT;
  const angle = spinAngle(ms);
  const deg = angle / DEG;
  // Up to the first blow: the cut itself.
  if (deg <= 0) {
    cutPose(out, cut, angle);
    return;
  }
  const turn = Math.PI * 2;
  if (deg < 720) {
    // Carried round: the blade stays level, trailing the hands with its edge leading, as it was when the blow landed;
    // behind the back the arms draw in to where the cut winds up from. Every pass arrives as the first did.
    const rem = deg % 360;
    const remRad = rem * DEG;
    const k = inOut(seg(rem, SPIN_BACK[0], SPIN_BACK[1]));
    // The two sides of the arc have different radii. Blend all the way to the
    // incoming radius behind the camera, so the elbows never jump at 180 degrees.
    const reach = cutReach(cut, Math.min(remRad, cut.to));
    const coming = cutReach(cut, Math.max(remRad - turn, cut.from));
    leverPose(out, cut, remRad, reach + (coming - reach) * k, cut.wrist[1]);
    return;
  }
  // The last blow has landed: the blade is let go and whips through as the turn stops.
  const a = angle - turn * 2;
  leverPose(out, cut, a, cutReach(cut, Math.min(a, cut.to)), cut.wrist[1] + (cut.wrist[2] - cut.wrist[1]) * whip(clamp((ms - SPIN_LAST) / (SPIN_LAST_STOP - SPIN_LAST))));
}

// ---------------------------------------------------------------------------------------------
// The stab: loaded at the hip, a lunge down the blade's own line to the crosshair, buried, wrenched, ripped out
// ---------------------------------------------------------------------------------------------

/**
 * The stab's line: the point on the line of sight the tip arrives at, and where the hilt is at that moment, 0.98 m short
 * of it (the tip is 0.98 m from the middle of the hilt). The hilt only ever moves along this line.
 */
const STAB_AIM: Vec3 = [0, 0, -1.47];
const STAB_HILT: Vec3 = [0.105, -0.108, -0.502];
const STAB_LINE: Vec3 = (() => {
  const x = STAB_AIM[0] - STAB_HILT[0];
  const y = STAB_AIM[1] - STAB_HILT[1];
  const z = STAB_AIM[2] - STAB_HILT[2];
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l] as const;
})();
/**
 * The stab through time, as shares of the move, and its distances along the line.
 *
 * Once the tip has met a body the hands do not run on the clock: they follow the steel. The game hides the blade as it
 * goes in (`a.sink`, melee/stabSink.ts) and the hilt is driven on by the same share of `bury` as the blade is buried, and
 * ripped back by the share that has come out, so what the hands do and what steel shows cannot drift apart, whenever the
 * blow lands and whatever curve the game gives the buried length. `in`, `hold` and `out` are only for a stab at the air
 * (and are stabSink's own shares, so the two look alike).
 */
export const STAB = {
  /** At the hip by `cock`, still until `load`, then the lunge; the tip arrives at `hit`. */
  cock: 0.085, load: 0.13, hit: 0.2, in: 0.32, hold: 0.825, out: 0.935,
  /**
   * Metres the hilt is drawn back along the line before the lunge: far enough that the hands leave the bottom right of the
   * view and only the blade shows, levelled at the crosshair (owner, 2026-12-05: twice the first build's 0.3).
   */
  back: 0.6,
  /**
   * Metres it drives on past the tip's arrival with the blade `full` metres or more into a body, and at the air. Either
   * way the arms end thrown straight out (the hilt 0.65 to 0.8 m ahead of the eye).
   */
  bury: 0.3, full: 0.6, air: 0.15,
  /** Metres ripped back from there: it ends 16 cm short of where the tip arrived. */
  rip: 0.46,
  /** The wrench, while buried: from, to (shares), and how far the hilt is levered (metres, right and down) about the wound. */
  wrench: [0.42, 0.55] as const, lever: [0.02, -0.03] as const,
} as const;

export interface Thrust {
  readonly hilt: Vec3;
  readonly aim: Vec3;
  readonly line: Vec3;
  /** The way the hilt travels, when it is not down the blade's own line: the blade keeps its direction and slides. */
  readonly slide: Vec3 | null;
  /** Metres along `line` (or `slide`) from `hilt` where the tip arrives (0 for stabs; +0.42 for heavyThrust where `hilt` is HOLD). */
  readonly arrive: number;
  readonly back: number;
  readonly cock: number;
  readonly load: number;
  readonly hit: number;
  readonly in: number;
  readonly hold: number;
  readonly out: number;
  readonly air: number;
  readonly bury: number;
  readonly full: number;
  readonly rip: number;
  readonly shudder: number;
  readonly wrench: readonly [number, number] | null;
  readonly lever: readonly [number, number];
  readonly lungeEase: number;
  readonly next: 'stab2' | 'stab3' | 'rest' | null;
}

function unitLine(hilt: Vec3, aim: Vec3): Vec3 {
  const x = aim[0] - hilt[0];
  const y = aim[1] - hilt[1];
  const z = aim[2] - hilt[2];
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l] as const;
}

function thrustSpec(
  ms: number,
  p: {
    hilt: Vec3; aim: Vec3; slide?: Vec3 | null; arrive?: number; back: number;
    cock: number; load: number; hit: number; in: number; hold: number; out: number;
    air: number; bury: number; full: number; rip: number; shudder: number;
    wrench?: readonly [number, number] | null; lever?: readonly [number, number];
    lungeEase?: number;
    next: 'stab2' | 'stab3' | 'rest' | null;
  },
): Thrust {
  return {
    hilt: p.hilt, aim: p.aim, line: unitLine(p.hilt, p.aim), slide: p.slide ?? null, arrive: p.arrive ?? 0, back: p.back,
    cock: p.cock / ms, load: p.load / ms, hit: p.hit / ms, in: p.in / ms, hold: p.hold / ms, out: p.out / ms,
    air: p.air, bury: p.bury, full: p.full, rip: p.rip, shudder: p.shudder,
    wrench: p.wrench ? [p.wrench[0] / ms, p.wrench[1] / ms] as const : null,
    lever: p.lever ?? [0, 0] as const,
    lungeEase: p.lungeEase ?? 2,
    next: p.next,
  };
}

const STAB_SPEC: Thrust = {
  hilt: STAB_HILT, aim: STAB_AIM, line: STAB_LINE, slide: null, arrive: 0, back: STAB.back,
  cock: STAB.cock, load: STAB.load, hit: STAB.hit, in: STAB.in, hold: STAB.hold, out: STAB.out,
  air: STAB.air, bury: STAB.bury, full: STAB.full, rip: STAB.rip, shudder: 0.008,
  wrench: STAB.wrench, lever: STAB.lever, lungeEase: 2, next: null,
};

/**
 * 3-hit light stab chain (Section 4.1) and heavy long thrust (Section 4.4).
 * Pass 2 tuning (within Section 5.5 0.04 m limit): T1.hilt [0.15, -0.10, -0.50] -> [0.125, -0.085, -0.52] and
 * T2.hilt [-0.16, -0.05, -0.52] -> [-0.16, -0.035, -0.53] so STILL..arrive tip stays within 27 px of crosshair while
 * keeping both stab1->stab2 and stab2->stab3 guard arrival spacing >= 250 px even at 60 Hz.
 * T3 stays at the plan's exact pose (0.04 m cannot bring STILL under 27 px).
 */
const T1 = thrustSpec(220, {
  hilt: [0.125, -0.085, -0.52], aim: [0, 0, -1.47], back: 0.26,
  cock: 22, load: 34, hit: 60, in: 86, hold: 120, out: 160,
  air: 0.10, bury: 0.18, full: 0.35, rip: 0.22, shudder: 0.004, next: 'stab2',
});
const T2 = thrustSpec(240, {
  hilt: [-0.16, -0.035, -0.53], aim: [0, 0, -1.49], back: 0.24,
  cock: 26, load: 38, hit: 64, in: 92, hold: 128, out: 170,
  air: 0.10, bury: 0.18, full: 0.35, rip: 0.22, shudder: 0.004, next: 'stab3',
});
const T3 = thrustSpec(300, {
  hilt: [0.05, -0.17, -0.52], aim: [0, 0, -1.49], back: 0.34,
  cock: 30, load: 50, hit: 84, in: 120, hold: 190, out: 236,
  air: 0.14, bury: 0.26, full: 0.50, rip: 0.32, shudder: 0.008,
  wrench: [140, 175], lever: [0.012, -0.018], next: 'rest',
});
// v2 (was: arrive 0.22, back 0.10, bury 0.30, rip 0.48, no slide)
const TH = thrustSpec(620, {
  hilt: [0.17, -0.17, -0.36], aim: [0, 0, -1.325], slide: [0, 0, -1], arrive: 0.42, back: 0.45,
  cock: 60, load: 75, hit: 150, in: 205, hold: 400, out: 480,
  air: 0.12, bury: 0.22, full: 0.70, rip: 0.60, shudder: 0.012,
  wrench: [250, 330], lever: [0.035, -0.050], next: 'rest',
});
/** Fully charged heavy thrust: deeper pull-back, harder lunge acceleration, longer drive-through and wrench. */
const TH_CHARGED = thrustSpec(620, {
  hilt: [0.17, -0.17, -0.36], aim: [0, 0, -1.325], slide: [0, 0, -1], arrive: 0.45, back: 0.64,
  cock: 68, load: 84, hit: 150, in: 210, hold: 410, out: 495,
  air: 0.17, bury: 0.22, full: 0.70, rip: 0.69, shudder: 0.022,
  wrench: [255, 345], lever: [0.055, -0.075], lungeEase: 2.8, next: 'rest',
});

export const THRUSTS = { stab1: T1, stab2: T2, stab3: T3, heavyThrust: TH } as const;
export const CHARGED_THRUSTS = { heavyThrust: TH_CHARGED } as const;

/** The deepest the blade has been in a body this stab (metres hidden): what the rip-out is measured against. */
const _stab = { peak: 0 };

/**
 * Metres the hilt is along the thrust's line from `S.hilt` (negative: drawn back), `t` (share) into the move
 * with `sink` metres of blade in a body.
 */
function stabAlong(S: Thrust, t: number, sink: number): number {
  if (t < S.load) return -S.back;
  if (t < S.hit) {
    const u = (t - S.load) / (S.hit - S.load);
    return -S.back + (S.arrive + S.back) * u ** S.lungeEase;
  }
  const end = S.arrive + S.bury - S.rip;
  // At the air: a short drive on, held, then drawn back (slow, yanked, settling).
  let s = S.arrive + S.air * (1 - (1 - clamp((t - S.hit) / (S.in - S.hit))) ** 2);
  if (t > S.hold) {
    const left = 1 - clamp((t - S.hold) / (S.out - S.hold));
    s = end + (s - end) * left * left * (3 - 2 * left);
  }
  if (sink > _stab.peak) _stab.peak = sink;
  const peak = _stab.peak;
  if (peak > 0) {
    // In a body: in with the steel, and out with it.
    s += (S.arrive + S.bury - s) * Math.min(1, peak / S.full);
    if (sink < peak) s = end + (s - end) * (sink / peak);
  }
  // Old stab (`next === null`): free hands give 3 cm. New thrusts run a SET slerp after `S.out` instead.
  return S.next === null && t > S.out ? s + 0.03 * inOut((t - S.out) / (1 - S.out)) * (peak > 0 ? 1 - sink / peak : 1) : s;
}

/** The thrust's pose with the hilt `s` metres along its line; `sink` metres of blade are in a body and `wrench` (0..1) levers it. */
function stabPose(out: Float64Array, S: Thrust, s: number, sink: number, wrench: number): void {
  const L = S.line;
  if (S.slide) {
    // The hilt slides along `slide`; the blade keeps the direction `line` (so with `slide` down the line of sight and
    // `aim` on it, the tip never leaves the crosshair, however far the hilt is drawn back or driven on).
    const M = S.slide;
    const x = S.hilt[0] + M[0] * s;
    const y = S.hilt[1] + M[1] * s;
    const z = S.hilt[2] + M[2] * s;
    if (wrench > 0) {
      const e = 0.98 - sink;
      thrustPose(out, x + S.lever[0] * wrench, y + S.lever[1] * wrench, z, x + L[0] * e, y + L[1] * e, z + L[2] * e);
      return;
    }
    thrustPose(out, x, y, z, x + L[0], y + L[1], z + L[2]);
    return;
  }
  const x = S.hilt[0] + L[0] * s;
  const y = S.hilt[1] + L[1] * s;
  const z = S.hilt[2] + L[2] * s;
  if (wrench > 0) {
    // The wrench: the hilt levered about the wound (where the steel that shows ends), which stays where it is, so the
    // blade turns in him and never about its own length.
    const e = s + 0.98 - sink;
    thrustPose(out, x + S.lever[0] * wrench, y + S.lever[1] * wrench, z, S.hilt[0] + L[0] * e, S.hilt[1] + L[1] * e, S.hilt[2] + L[2] * e);
    return;
  }
  thrustPose(out, x, y, z, S.aim[0], S.aim[1], S.aim[2]);
}

function stabAt(S: Thrust, s: number): Float64Array {
  const out = new Float64Array(6);
  stabPose(out, S, s, 0, 0);
  return out;
}

const THRUST_NEXT: Readonly<Record<'stab2' | 'stab3' | 'rest', ArrayLike<number>>> = {
  stab2: stabAt(T2, -T2.back),
  stab3: stabAt(T3, -T3.back),
  rest: REST,
};

/** The flurry: six stabs (550 ms) on alternating right/left lines round the crosshair, times as shares of 550 ms. */
const FLURRY_MS = 550;
interface FlurryLine {
  readonly out: number;
  readonly hilt: Vec3;
  readonly aim: Vec3;
  readonly line: Vec3;
  readonly back: number;
  readonly outPose: Float64Array;
  readonly backPose: Float64Array;
}
function flurryLine(ms: number, hilt: Vec3, aim: Vec3, back: number): FlurryLine {
  const dx = aim[0] - hilt[0];
  const dy = aim[1] - hilt[1];
  const dz = aim[2] - hilt[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  const line: Vec3 = [dx / l, dy / l, dz / l];
  const outPose = new Float64Array(6);
  thrustPose(outPose, hilt[0], hilt[1], hilt[2], aim[0], aim[1], aim[2]);
  const backPose = new Float64Array(6);
  thrustPose(backPose, hilt[0] - line[0] * back, hilt[1] - line[1] * back, hilt[2] - line[2] * back, aim[0], aim[1], aim[2]);
  return { out: ms / FLURRY_MS, hilt, aim, line, back, outPose, backPose };
}
const FLURRY_LINES: readonly FlurryLine[] = [
  flurryLine(25, [0.166, -0.127, -0.520], [0.052, -0.049, -1.47], 0),
  flurryLine(92, [-0.166, -0.127, -0.520], [-0.078, 0.033, -1.47], 0.22),
  flurryLine(183, [0.080, -0.183, -0.500], [0.078, 0.049, -1.47], 0.22),
  flurryLine(275, [-0.080, -0.183, -0.500], [-0.052, -0.049, -1.47], 0.22),
  flurryLine(367, [0.166, -0.127, -0.520], [0.026, 0.065, -1.47], 0.22),
  flurryLine(458, STAB_HILT, STAB_AIM, 0.25),
];
const FLURRY = {
  thrust: 30 / FLURRY_MS,
  stick: 14 / FLURRY_MS,
  driveTo: 490 / FLURRY_MS,
  drive: 0.15,
} as const;
/**
 * The flurry's stabs as the hands draw them, for the blade hidden in a body (melee/stabSink.ts `flurrySinkDepth`): the share
 * of the move each stab is all the way out (`out`), and how long the thrust before it (`thrust`) and the stick at it (`stick`)
 * take, then how far back along its line the hands cross to the next (`back`, metres).
 */
export const FLURRY_STABS = {
  out: FLURRY_LINES.map(l => l.out) as readonly number[],
  back: FLURRY_LINES.map(l => l.back) as readonly number[],
  thrust: FLURRY.thrust,
  stick: FLURRY.stick,
} as const;

/** A cut's named positions: wound up, where the blow lands, where it ends. */
export interface CutPoses {
  readonly load: ArrayLike<number>;
  readonly contact: ArrayLike<number>;
  readonly end: ArrayLike<number>;
}

function cutPoses(cut: Cut): CutPoses {
  return { load: poseAt(cut, cut.from), contact: poseAt(cut, 0), end: poseAt(cut, cut.to) };
}

function thrustPoses(S: Thrust): CutPoses {
  return { load: stabAt(S, -S.back), contact: stabAt(S, S.arrive), end: stabAt(S, S.arrive + S.bury) };
}

/**
 * The katana's named positions, for the guard clip and for the execution scenes to start from or return to. Scenes use
 * these; they do not copy the numbers. Each is worked out from its cut's arc (the stab's from its line).
 */
export const KATANA_POSES = {
  rest: REST,
  guard: COCK,
  light1: cutPoses(CUT1),
  light2: cutPoses(CUT2),
  light3: cutPoses(CUT3),
  stab: thrustPoses(STAB_SPEC),
  stab1: thrustPoses(T1),
  stab2: thrustPoses(T2),
  stab3: thrustPoses(T3),
  spin: { ...cutPoses(SPIN_CUT), raised: SPIN_RAISED },
  wave: cutPoses(WAVE_CUT),
  cleave: cutPoses(CLEAVE_CUT),
  heavyUp: cutPoses(HEAVY_UP),
  heavyOverhead: cutPoses(HEAVY_OVERHEAD),
  heavyLeft: cutPoses(HEAVY_LEFT),
  heavyRight: cutPoses(HEAVY_RIGHT),
  heavyThrust: thrustPoses(TH),
  loadUp: poseAt(HEAVY_UP, HEAVY_UP.from * LOAD.up.share),
  loadOverhead: poseAt(HEAVY_OVERHEAD, HEAVY_OVERHEAD.from * LOAD.overhead.share),
  loadLeft: poseAt(HEAVY_LEFT, HEAVY_LEFT.from * LOAD.left.share),
  loadRight: poseAt(HEAVY_RIGHT, HEAVY_RIGHT.from * LOAD.right.share),
  loadThrust: stabAt(TH, 0),
} as const;

/** The cuts' arcs and their times (shares of each move), for the proof scripts and the tests that measure them. */
export const KATANA_CUTS = {
  light1: CUT1, light2: CUT2, light3: CUT3, wave: WAVE_CUT, cleave: CLEAVE_CUT, groundSlam: GROUND_SLAM_CUT,
  heavyUp: HEAVY_UP, heavyOverhead: HEAVY_OVERHEAD, heavyLeft: HEAVY_LEFT, heavyRight: HEAVY_RIGHT,
} as const;
export const KATANA_BEATS: Readonly<Record<keyof typeof SWINGS, Pick<Swing, 'cock' | 'load' | 'hit' | 'stop' | 'settle' | 'set'>>> = SWINGS;
export const KATANA_CHARGED_CUTS = {
  heavyUp: HEAVY_UP_CHARGED,
  heavyOverhead: HEAVY_OVERHEAD_CHARGED,
  heavyLeft: HEAVY_LEFT_CHARGED,
  heavyRight: HEAVY_RIGHT_CHARGED,
} as const;
export const KATANA_CHARGED_BEATS: Readonly<Record<keyof typeof CHARGED_SWINGS, Pick<Swing, 'cock' | 'load' | 'hit' | 'stop' | 'settle' | 'set'>>> = CHARGED_SWINGS;
export const KATANA_CHARGED_POSES = {
  heavyUp: cutPoses(HEAVY_UP_CHARGED),
  heavyOverhead: cutPoses(HEAVY_OVERHEAD_CHARGED),
  heavyLeft: cutPoses(HEAVY_LEFT_CHARGED),
  heavyRight: cutPoses(HEAVY_RIGHT_CHARGED),
  heavyThrust: thrustPoses(TH_CHARGED),
} as const;

/** The sword's pose this frame, and the pose the current move started from. */
const cur = new Float64Array(6);
const from = new Float64Array(6);
const tmp = new Float64Array(6);
const _hold = { move: null as Anim['swing'], p: 0 };
const _load = {
  dir: null as SwordLoad | null,
  angle: 0,
  onArc: false,
  thrustS: 0,
  tremorX: 0,
  tremorY: 0,
  glintAt: -1,
  glintStage: 0,
};
const _fromLoad = {
  dir: null as SwordLoad | null,
  angle: 0,
  onArc: false,
  thrustS: 0,
  tremorX: 0,
  tremorY: 0,
};
let _restSince = 1;

// Scratch math objects for zero-allocation slerp and pull-out maths.
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qC = new THREE.Quaternion();
const _qD = new THREE.Quaternion();
const _eA = new THREE.Euler(0, 0, 0, 'XYZ');
const _vA = new THREE.Vector3();
const SLAM_PULL = 0.14;

function pullBack(pose: Float64Array, metres: number): void {
  _eA.set(pose[3]!, pose[4]!, pose[5]!);
  _vA.set(0, 0, 1).applyEuler(_eA);
  pose[0] += _vA.x * metres;
  pose[1] += _vA.y * metres;
  pose[2] += _vA.z * metres;
}

function set(out: Float64Array, a: ArrayLike<number>): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]!;
}

function differsFromRest(p: ArrayLike<number>): boolean {
  for (let i = 0; i < 6; i++) if (Math.abs(p[i]! - REST[i]!) > 1e-6) return true;
  return false;
}

/**
 * Quadratic Bezier position + De Casteljau quaternion slerp from `a` to `b` guided by `mid`. Keeps extreme follow-through
 * recoveries sweeping cleanly back across the front instead of flipping near quaternion antipodes.
 */
function slerpPoseVia(out: Float64Array, a: ArrayLike<number>, mid: ArrayLike<number>, b: ArrayLike<number>, t: number): void {
  const om = 1 - t;
  const w0 = om * om;
  const w1 = 2 * om * t;
  const w2 = t * t;
  out[0] = w0 * a[0]! + w1 * mid[0]! + w2 * b[0]!;
  out[1] = w0 * a[1]! + w1 * mid[1]! + w2 * b[1]!;
  out[2] = w0 * a[2]! + w1 * mid[2]! + w2 * b[2]!;
  _eA.set(a[3]!, a[4]!, a[5]!, 'XYZ');
  _qA.setFromEuler(_eA);
  _eA.set(mid[3]!, mid[4]!, mid[5]!, 'XYZ');
  _qB.setFromEuler(_eA);
  _eA.set(b[3]!, b[4]!, b[5]!, 'XYZ');
  _qC.setFromEuler(_eA);
  // Lead with the elbows on the way back from a deep cut.
  out[1] -= 0.07 * w1;
  out[2] -= 0.09 * w1;
  const turn = t - 0.16 * w1;
  _qD.copy(_qB).slerp(_qC, turn);
  _qA.slerp(_qB, turn).slerp(_qD, turn);
  _eA.setFromQuaternion(_qA, 'XYZ');
  out[3] = _eA.x;
  out[4] = _eA.y;
  out[5] = _eA.z;
}

/**
 * The move's own time for progress `p`: `hit` is the share the move was authored to land at, `impact` the share it is to
 * land at this time (`a.impact`). Time before the blow and after it are stretched each to fit.
 */
function nominal(p: number, hit: number, impact: number): number {
  const at = impact > 0 ? clamp(impact, 0.04, 0.9) : hit;
  if (Math.abs(at - hit) < 1e-4) return p;
  return p <= at ? (p / at) * hit : hit + ((p - at) / Math.max(1e-4, 1 - at)) * (1 - hit);
}

/**
 * A swing at progress `p` (0..1), from wherever the sword was (`start`), into `out`. Returns the move's own time, so the
 * smear and the rest can tell which part of the cut this is. With `impact` 0 and `sw.skip` the wind-up is dropped: the
 * strike starts on frame one and the rest of the move keeps its shape over the whole time.
 * When `startAngle` is given (a heavy released from a held `load` of its own direction), 0..`cock` rides the cut's own
 * arc with `inOut` instead of slerping.
 */
function sampleSwing(
  out: Float64Array,
  sw: Swing,
  start: Float64Array,
  p: number,
  impact: number,
  startAngle?: number,
  fromOwnLoad = false,
): number {
  const cut = sw.cut;
  const c = clamp(p);
  let t: number;
  if (sw.skip && impact <= 0) {
    t = sw.load + c * (1 - sw.load);
    if (t < sw.hit) {
      // No wind-up to start from: the sword is carried onto the arc as the strike runs.
      cutPose(tmp, cut, swingAngle(sw, t));
      carryPose(out, start, tmp, outQuad((t - sw.load) / (sw.hit - sw.load)));
      return t;
    }
  } else {
    t = nominal(c, sw.hit, impact);
    if (t < sw.cock) {
      if (startAngle !== undefined) {
        cutPose(out, cut, startAngle + (cut.from - startAngle) * inOut(t / sw.cock));
      } else {
        cutPose(tmp, cut, cut.from);
        const u = inOut(t / sw.cock);
        if (fromOwnLoad) carryPose(out, start, tmp, u);
        else carryPose(out, start, tmp, u, cut === CUT2 ? -0.026 : 0.026, 0.035, 0.10);
      }
      return t;
    }
    if (t < sw.load) {
      // The moment before: the last of the wind-up, drawn back a few degrees more, all but still.
      const u = (t - sw.cock) / (sw.load - sw.cock);
      cutPose(out, cut, cut.from - sw.creep * inOut(u));
      return t;
    }
  }
  if (t < sw.set || !sw.next) {
    swingPose(out, sw, Math.min(t, sw.set));
    return t;
  }
  cutPose(tmp, cut, cut.to);
  if (cut === GROUND_SLAM_CUT) pullBack(tmp, SLAM_PULL);
  const k = inOut((t - sw.set) / (1 - sw.set));
  if (sw.returnMid) slerpPoseVia(out, tmp, sw.returnMid, sw.next, k);
  else if (cut === CUT1) carryPose(out, tmp, sw.next, k, -0.018, 0.055, 0.09);
  else if (cut === CUT2) carryPose(out, tmp, sw.next, k, 0.022, 0.038, 0.11);
  else if (cut === CUT3) carryPose(out, tmp, sw.next, k, 0.052, 0.064, 0.13);
  else carryPose(out, tmp, sw.next, k, -0.038, 0.048, 0.10);
  return t;
}

/**
 * The bite. The game lands a blow on the first frame its own clock is at or past the hit time, and the rig's clock runs
 * one frame ahead of that one (weapons update before the viewmodel), so a clip played straight shows the blade a frame or
 * two past the crosshair when the blood comes: at these speeds, a third of the screen. So a move with a hit time is shown
 * one frame behind the rig until its blow lands; on the frame the blade meets something (`a.contact` starts) it is shown
 * exactly where the blow lands; and the time held back is given back over the next tenth of a second, after the rig's drag.
 * A swing at the air gives its frame back just after the hit time. Returns the share of the move to hold back this frame.
 */
const _bite = { held: 0, since: -1 };
const BITE_SECONDS = 0.12;

function bite(a: Anim, hit: number): number {
  if (a.impact <= 0 || a.swingP >= 1) {
    _bite.since = -1;
    return 0;
  }
  const at = clamp(a.impact, 0.04, 0.9) || hit;
  const frame = a.dt / a.swingSeconds;
  if (a.contact < 0) {
    _bite.since = -1;
    // Let anticipation start on the input frame. The short lead fades out before
    // impact so the contact frame still lands exactly on the authored silhouette.
    const lead = 0.48 * (1 - inOut(clamp(a.swingP / at)));
    return frame * (1 - lead) * (1 - inOut(clamp(((a.swingP - frame - at) * a.swingSeconds) / 0.05)));
  }
  if (_bite.since < 0) {
    _bite.since = a.contact;
    // Only a blade near its mark is put on it: one that meets a second body late in the cut is left where it is.
    const off = a.swingP - at;
    _bite.held = Math.abs(off) < frame * 3 + 0.02 ? off : 0;
  }
  // Given back slowly at first, so the rig's drag shows: the blade sticks in what it met, then tears through.
  return _bite.held * (1 - inOut(clamp((a.contact - _bite.since) / BITE_SECONDS)));
}

/** For the proof scripts: a pose (position, Euler X, Y, Z) to show in place of the clip's own. Null in the game. */
export const clipProbe: { pose: ArrayLike<number> | null } = { pose: null };

/** 2-stage release glint counter (0 -> 1 -> 2) fired once per fully-charged heavy strike as the cut accelerates out of load. */
let _heavyReleaseGlint = 0;

/** Puts the sword at rest: when the model is built. */
export function resetClip(): void {
  set(cur, REST);
  set(from, REST);
  _hold.move = null;
  _hold.p = 0;
  _bite.since = -1;
  _stab.peak = 0;
  _load.dir = null;
  _load.onArc = false;
  _load.glintAt = -1;
  _load.glintStage = 0;
  _fromLoad.dir = null;
  _fromLoad.onArc = false;
  _restSince = 1;
  _heavyReleaseGlint = 0;
  setSteelSmearStyle('light', 0);
}

/** The whole katana clip for one frame: the move, the block reaction over it, the blade's heat, the draw. */
export function clip(a: Anim): void {
  const move = a.swing;
  // A new move starts from wherever the blade is, so a chain flows instead of popping back to guard.
  const loadSwitched = move === 'load' && a.load !== _load.dir;
  if (move !== _hold.move || a.swingP < _hold.p || loadSwitched) {
    if (_hold.move === 'groundSlam' && move !== 'groundSlam') a.sink = 0;
    if (_hold.move === 'load' && move !== 'load') {
      _fromLoad.dir = _load.dir;
      _fromLoad.angle = _load.angle;
      _fromLoad.onArc = _load.onArc;
      _fromLoad.thrustS = _load.thrustS;
      _fromLoad.tremorX = _load.tremorX;
      _fromLoad.tremorY = _load.tremorY;
    } else if (move !== 'load') {
      _fromLoad.dir = null;
      _fromLoad.onArc = false;
    }
    from.set(cur);
    _hold.move = move;
    _bite.since = -1;
    _stab.peak = 0;
    _heavyReleaseGlint = 0;
    if (move === 'load') {
      _load.dir = a.load;
      _load.onArc = false;
      _load.thrustS = 0;
      _load.tremorX = 0;
      _load.tremorY = 0;
      _load.glintAt = -1;
      _load.glintStage = 0;
    } else {
      _load.dir = null;
      // A kick or other interruption can end a move well before its normal recovery.
      if (move === null) _restSince = 0;
    }
  }
  _hold.p = a.swingP;
  const p = a.swingP;
  // Past 1 the move is recovering, over the rig's recover time.
  const back = move && move !== 'windup' && move !== 'load' && p > 1 ? clamp((p - 1) / (a.recover / a.swingSeconds)) : 0;
  let heat = 0;
  let smear = 0;
  let smearStyle: SteelSmearStyle = 'light';

  if (
    move === 'light1' || move === 'light2' || move === 'light3' || move === 'wave' || move === 'cleave' || move === 'groundSlam'
    || move === 'heavyUp' || move === 'heavyOverhead' || move === 'heavyLeft' || move === 'heavyRight'
  ) {
    const isHeavy = move === 'heavyUp' || move === 'heavyOverhead' || move === 'heavyLeft' || move === 'heavyRight';
    const isLight = move === 'light1' || move === 'light2' || move === 'light3';
    const charged = isHeavy && a.heavyCharge >= HEAVY_CHARGED_THRESHOLD;
    const sw = isHeavy && charged ? CHARGED_SWINGS[move] : SWINGS[move];
    smearStyle = move === 'groundSlam' ? 'heavy' : isHeavy ? (charged ? 'heavyCharged' : 'heavy') : isLight ? 'light' : 'special';
    const fromOwnLoad = isHeavy && _fromLoad.dir === HEAVY_DIR[move];
    // Load rides on the uncharged cut's arc; for a charged swing we slerp in-plane from `from` to the deeper charged coil.
    const startAngle = fromOwnLoad && _fromLoad.onArc && !charged ? _fromLoad.angle : undefined;
    const t = sampleSwing(cur, sw, from, p - bite(a, sw.hit), a.impact, startAngle, fromOwnLoad);
    clipTime.t = t;
    // The steel smear: from the strike's start to the far end of the follow-through.
    if (p <= 1 && t >= sw.load && t <= sw.stop) {
      smear = move === 'groundSlam' ? 0.85 : isHeavy ? (charged ? 1.0 : 0.72) : isLight ? 0.55 : 0.62;
    }
    if (isLight) {
      if (p <= 1 && t >= sw.load && t <= sw.stop) heat = 0.10;
    } else if (isHeavy) {
      if (charged) {
        if (t >= sw.load && t <= sw.stop) heat = 1.0;
      } else if (t >= sw.load && t <= sw.hit) {
        heat = 0.48;
      }
      if (charged && p <= 1 && t >= sw.load && _heavyReleaseGlint < 2) {
        if (_heavyReleaseGlint < 1) {
          bladeGlintRun(a, cur, 0.55);
          _heavyReleaseGlint = 1;
        }
        if (_heavyReleaseGlint < 2 && t >= sw.load + (sw.hit - sw.load) * 0.45) {
          bladeGlintRun(a, cur, 0.95);
          _heavyReleaseGlint = 2;
        }
      }
      const shudderEnd = charged ? 305 / 600 : 300 / 600;
      const shudderFade = charged ? 280 / 600 : 270 / 600;
      if (move === 'heavyOverhead' && t > sw.stop && t < shudderEnd && back <= 0) {
        // Section 4.3: stop shudder dying out cleanly before the dead-still hold prior to `sw.set`.
        const since = (t - sw.stop) * a.swingSeconds;
        const shudder = Math.exp(-since * 18) * (1 - seg(t, shudderFade, shudderEnd)) * (charged ? 0.022 : 0.014);
        cur[1] -= Math.sin(since * 82) * shudder;
        cur[3] = cur[3]! + Math.sin(since * 69) * shudder * 1.4;
      }
    } else if (move === 'wave') {
      if (t > sw.stop && t < 280 / 420 && back <= 0) {
        const since = (t - sw.stop) * a.swingSeconds;
        const shudder = Math.exp(-since * 38) * (1 - seg(t, 250 / 420, 280 / 420)) * 0.01;
        cur[1] = cur[1]! + Math.sin(since * 82) * shudder;
        cur[3] = cur[3]! + Math.sin(since * 69) * shudder * 1.4;
      }
      heat = t < sw.load ? t / sw.load : t < sw.hit ? 1 : t < 250 / 420 ? 1 - 0.8 * seg(t, sw.hit, 250 / 420) : 0.2 * (1 - seg(t, 250 / 420, 1));
    } else if (move === 'cleave') {
      // Into the floor: a shudder that dies away while it stands there.
      if (t > sw.stop && t < 0.7 && back <= 0) {
        const since = (t - sw.stop) * a.swingSeconds;
        const shudder = Math.exp(-since * 18) * (1 - seg(t, 0.56, 0.64)) * 0.014;
        cur[1] = cur[1]! + Math.sin(since * 82) * shudder;
        cur[3] = cur[3]! + Math.sin(since * 69) * shudder * 1.4;
      }
      if (t > 0.8) {
        pullBack(cur, 0.12 * inOut(seg(t, 0.8, 1)));
      }
      heat = seg(t, 0.05, sw.hit);
    } else if (move === 'groundSlam') {
      // Shockwave floor plunge: sharp impact shudder, tip sunk into concrete, then crisp axial pull-out back to guard.
      if (t > sw.stop && t < 0.70 && back <= 0) {
        const since = (t - sw.stop) * a.swingSeconds;
        const shudder = Math.exp(-since * 16) * (1 - seg(t, 0.56, 0.68)) * 0.018;
        cur[1] = cur[1]! + Math.sin(since * 82) * shudder;
        cur[3] = cur[3]! + Math.sin(since * 69) * shudder * 1.5;
      }
      if (back > 0 || t >= sw.set) {
        a.sink = 0;
      } else if (t >= sw.hit) {
        const inShare = seg(t, sw.hit, sw.stop);
        const outShare = 1 - inOut(seg(t, 0.68, sw.set));
        a.sink = 0.16 * inShare * outShare;
      } else {
        a.sink = 0;
      }
      if (t > 0.68 && t < sw.set) {
        pullBack(cur, SLAM_PULL * inOut(seg(t, 0.68, sw.set)));
      }
      heat = t < sw.hit ? seg(t, 0.02, sw.hit) : 0.75 * (1 - seg(t, sw.hit, 0.66));
    }
    if (back > 0) carryPose(cur, cur, REST, inOut(back), -0.035, 0.04, 0.10);
  } else if (move === 'load' && a.load) {
    const T = p * a.swingSeconds;
    const dir = a.load;
    clipTime.t = T;
    if (dir === 'thrust') {
      if (T < 0.16) {
        _load.onArc = false;
        _load.thrustS = 0;
        _load.tremorX = 0;
        _load.tremorY = 0;
        stabPose(tmp, TH, 0, 0, 0);
        carryPose(cur, from, tmp, inOut(T / 0.16), -0.03, 0.028, 0.09);
      } else {
        _load.onArc = true;
        const creepU = inOut(seg(T, 0.16, 0.9));
        const s = -LOAD.thrust.creep * creepU;
        _load.thrustS = s;
        const tremW = clamp((T - 0.5) / (1.1 - 0.5));
        const tx = tremW * 0.0015 * Math.sin(2 * Math.PI * 9 * T);
        const ty = tremW * 0.0012 * Math.cos(2 * Math.PI * 11 * T);
        _load.tremorX = tx;
        _load.tremorY = ty;
        const L = TH.line;
        const M = TH.slide ?? L;
        const hx = TH.hilt[0] + M[0] * s, hy = TH.hilt[1] + M[1] * s, hz = TH.hilt[2] + M[2] * s;
        thrustPose(cur, hx + tx, hy + ty, hz, hx + L[0] * 0.98, hy + L[1] * 0.98, hz + L[2] * 0.98);
      }
    } else {
      const cut = LOAD_CUTS[dir];
      const spec = LOAD[dir];
      const entryAngle = cut.from * spec.share;
      if (T < 0.16) {
        _load.onArc = false;
        _load.angle = entryAngle;
        cutPose(tmp, cut, entryAngle);
        carryPose(cur, from, tmp, inOut(T / 0.16), dir === 'up' ? -0.034 : 0.026, 0.04, 0.09);
      } else {
        _load.onArc = true;
        const creepU = inOut(seg(T, 0.16, 0.9));
        const tremW = clamp((T - 0.5) / (1.1 - 0.5));
        const trem = tremW * (0.25 * DEG * Math.sin(2 * Math.PI * 9 * T) + 0.12 * DEG * Math.sin(2 * Math.PI * 14.3 * T));
        const angle = cut.from * (spec.share + spec.creep * creepU) + trem;
        _load.angle = angle;
        cutPose(cur, cut, angle);
      }
    }
    heat = 0.25 * a.charge;
    if (_load.glintAt < 0 && a.charge >= 1) _load.glintAt = T;
    if (_load.glintAt >= 0 && _load.glintStage < 4) {
      const since = T - _load.glintAt;
      if (_load.glintStage < 1) { bladeGlintRun(a, cur, 0.30); _load.glintStage = 1; }
      if (_load.glintStage < 2 && since >= 0.026) { bladeGlintRun(a, cur, 0.52); _load.glintStage = 2; }
      if (_load.glintStage < 3 && since >= 0.052) { bladeGlintRun(a, cur, 0.74); _load.glintStage = 3; }
      if (_load.glintStage < 4 && since >= 0.078) { bladeGlintRun(a, cur, 0.95); _load.glintStage = 4; }
    }
  } else if (move === 'windup') {
    guardClip(a, cur, from, REST);
  } else if (move === 'parryWhiff') {
    clipTime.t = clamp(p);
    whiffClip(a, cur, from, REST);
  } else if (move === 'stab' || move === 'stab1' || move === 'stab2' || move === 'stab3' || move === 'heavyThrust') {
    const isHeavy = move === 'heavyThrust';
    const charged = isHeavy && a.heavyCharge >= HEAVY_CHARGED_THRESHOLD;
    const S = move === 'stab' ? STAB_SPEC : charged ? CHARGED_THRUSTS.heavyThrust : THRUSTS[move];
    smearStyle = isHeavy ? (charged ? 'heavyCharged' : 'heavy') : 'stab';
    const c = clamp(p);
    const skip = !isHeavy && a.impact <= 0;
    // On the click (non-heavy): no draw back, the lunge starts on frame one. Otherwise the hit is moved to `a.impact`.
    // No bite here: the buried length is driven by the swing's progress (melee/stabSink.ts), and the hands stay in step with it.
    const t = skip ? S.load + c * (1 - S.load) : nominal(c, S.hit, a.impact);
    clipTime.t = t;
    if (!skip && t < S.cock) {
      if (isHeavy && _fromLoad.dir === 'thrust' && _fromLoad.onArc) {
        const u = inOut(t / S.cock);
        const along = _fromLoad.thrustS + (-S.back - _fromLoad.thrustS) * u;
        const tx = _fromLoad.tremorX * (1 - u);
        const ty = _fromLoad.tremorY * (1 - u);
        const L = S.line;
        const M = S.slide ?? L;
        const hx = S.hilt[0] + M[0] * along, hy = S.hilt[1] + M[1] * along, hz = S.hilt[2] + M[2] * along;
        thrustPose(cur, hx + tx, hy + ty, hz, hx + L[0] * 0.98, hy + L[1] * 0.98, hz + L[2] * 0.98);
      } else {
        stabPose(tmp, S, -S.back, 0, 0);
        carryPose(cur, from, tmp, inOut(t / S.cock), -0.022, 0, 0.075);
      }
    } else {
      const along = stabAlong(S, t, a.sink);
      const wrench = S.wrench && _stab.peak > 0 ? inOut(seg(t, S.wrench[0], S.wrench[1])) * clamp(a.sink / Math.max(_stab.peak, 0.3)) : 0;
      stabPose(cur, S, along, a.sink, wrench);
      if (skip && t < S.hit) carryPose(cur, from, cur, outQuad((t - S.load) / (S.hit - S.load)));
      if (S.next !== null && t > S.out) {
        carryPose(cur, cur, THRUST_NEXT[S.next], inOut((t - S.out) / (1 - S.out)), -0.048, -0.028, 0.08);
      }
    }
    // A crisp streak down the thrust, once the blade is on its line.
    if (p <= 1 && t >= S.load && t <= S.in) smear = isHeavy ? (charged ? 0.78 : 0.46) : 0.38;
    if (isHeavy) {
      if (charged) {
        if (t >= S.load && t <= S.in) heat = 1.0;
      } else if (t >= S.load && t <= S.hit) {
        heat = 0.48;
      }
    }
    if (charged && p <= 1 && t >= S.load && _heavyReleaseGlint < 2) {
      if (_heavyReleaseGlint < 1) {
        bladeGlintRun(a, cur, 0.55);
        _heavyReleaseGlint = 1;
      }
      if (_heavyReleaseGlint < 2 && t >= S.load + (S.hit - S.load) * 0.45) {
        bladeGlintRun(a, cur, 0.95);
        _heavyReleaseGlint = 2;
      }
    }
    // Stopped: a shudder that dies away, in a body or in the air.
    if (t >= S.in && t < S.hold && back <= 0) {
      const since = (t - S.in) * a.swingSeconds;
      const amp = Math.exp(-since * 24) * S.shudder * (1 - inOut(seg(t, S.in, S.hold)));
      cur[0] += Math.sin(since * 77) * amp;
      cur[1] -= Math.sin(since * 60) * amp * 0.8;
    }
    if (back > 0) carryPose(cur, cur, REST, inOut(back), -0.035, 0.04, 0.10);
  } else if (move === 'flurry') {
    smearStyle = 'special';
    // Six alternating stabs: stab 1 from wherever the sword is; stabs 2..6 thrust 30 ms, stick 14 ms, cross to next back.
    const F = FLURRY;
    const c = clamp(p);
    clipTime.t = c;
    const lines = FLURRY_LINES;
    let j = 0;
    while (j < lines.length - 1 && c >= lines[j + 1]!.out - F.thrust) j++;
    const L = lines[j]!;
    if (j === 0 && c < L.out) {
      carryPose(cur, from, L.outPose, inOut(c / L.out), -0.015, 0.02, 0.06);
      if (p <= 1) smear = 0.38;
    } else if (j === lines.length - 1) {
      if (c < L.out) {
        const u = clamp((c - (L.out - F.thrust)) / F.thrust);
        const s = -L.back * (1 - u * u);
        thrustPose(cur, L.hilt[0] + L.line[0] * s, L.hilt[1] + L.line[1] * s, L.hilt[2] + L.line[2] * s, L.aim[0], L.aim[1], L.aim[2]);
        if (p <= 1) smear = 0.38;
      } else {
        if (a.sink > _stab.peak) _stab.peak = a.sink;
        let s = F.drive * outCubic(clamp((c - L.out) / (F.driveTo - L.out)));
        if (_stab.peak > 0 && a.sink < _stab.peak) s -= _stab.peak - a.sink;
        thrustPose(cur, L.hilt[0] + L.line[0] * s, L.hilt[1] + L.line[1] * s, L.hilt[2] + L.line[2] * s, L.aim[0], L.aim[1], L.aim[2]);
        if (c >= F.driveTo && back < 0.55) {
          const since = (p - F.driveTo) * a.swingSeconds;
          const amp = Math.exp(-Math.max(0, since) * 24) * 0.006;
          cur[0] = cur[0]! + Math.sin(since * 78) * amp;
          cur[1] = cur[1]! + Math.sin(since * 58) * amp * 0.8;
        }
      }
    } else if (c <= L.out) {
      const u = clamp((c - (L.out - F.thrust)) / F.thrust);
      const s = -L.back * (1 - u * u);
      thrustPose(cur, L.hilt[0] + L.line[0] * s, L.hilt[1] + L.line[1] * s, L.hilt[2] + L.line[2] * s, L.aim[0], L.aim[1], L.aim[2]);
      if (p <= 1) smear = 0.38;
    } else if (c <= L.out + F.stick) {
      set(cur, L.outPose);
    } else {
      const next = lines[j + 1]!;
      const start = L.out + F.stick;
      const end = next.out - F.thrust;
      carryPose(cur, L.outPose, next.backPose, inOut(seg(c, start, end)), j % 2 ? -0.035 : -0.017, 0.035, 0.10);
    }
    if (back > 0) carryPose(cur, cur, REST, inOut(back), -0.035, 0.04, 0.10);
  } else if (move === 'spin') {
    smearStyle = 'special';
    const c = clamp(p);
    const skip = a.impact <= 0;
    const load = SPIN_TURN[2]![0] / SPIN_MS;
    const t = skip ? load + c * (1 - load) : nominal(c, SPIN_HIT, a.impact);
    clipTime.t = t;
    const ms = t * SPIN_MS;
    spinPose(cur, ms);
    // Into the wind-up from wherever the sword was (with no wind-up: onto the arc as the first pass runs).
    if (skip) {
      if (t < SPIN_HIT) carryPose(cur, from, cur, outQuad((t - load) / (SPIN_HIT - load)));
    } else if (t < load) carryPose(cur, from, cur, inOut(t / load), 0.024, 0.04, 0.09);
    // The smear on the three passes across the front, off behind the back, in the stand-up and the hold.
    if (p <= 1 && ((ms >= 34 && ms <= 96) || (ms >= 137 && ms <= 196) || (ms >= 237 && ms <= 308))) smear = 0.62;
    heat = 0.5 * (1 - seg(p, 0.5, 1));
    if (back > 0) carryPose(cur, cur, REST, inOut(back), -0.035, 0.04, 0.10);
  } else if (_restSince < 0.16 && differsFromRest(from)) {
    _restSince += a.dt;
    carryPose(cur, from, REST, inOut(clamp(_restSince / 0.16)), -0.035, 0.04, 0.10);
  } else {
    set(cur, REST);
  }

  // Hard contact: an impulse that starts and ends at zero and reads even at 30 Hz.
  if (a.contact >= 0 && a.contactKind === 'hard' && a.contact < 0.16) {
    const s = Math.exp(-a.contact * 23) * 0.017 * (1 - inOut(seg(a.contact, 0.09, 0.16)));
    cur[0] = cur[0]! + Math.sin(a.contact * 83) * s;
    cur[1] = cur[1]! + Math.sin(a.contact * 65) * s * 0.7;
    cur[3] = cur[3]! + Math.sin(a.contact * 72) * s * 1.5;
  }

  if (clipProbe.pose) {
    set(cur, clipProbe.pose);
    smear = 0;
  }
  const hitBlood = !a.mods?.has('swordEnergy') && a.contact >= 0 && (a.contactKind === 'flesh' || a.contactKind === 'kill') ? 1 : 0;
  setSteelSmearStyle(smearStyle, smear, hitBlood);
  blockOverlay(a, cur);

  a.bladeHeat = Math.max(heat, damp(a.bladeHeat, 0, 2.6, a.dt));

  if (a.draw < 1) {
    // Out of the scabbard: the blade rolls over into guard.
    const k = 1 - inOut(a.draw);
    cur[5] = cur[5]! - k * 1.6;
    cur[0] = cur[0]! + k * 0.09;
  }

  a.gunP.x += cur[0]! - REST[0];
  a.gunP.y += cur[1]! - REST[1];
  a.gunP.z += cur[2]! - REST[2];
  a.gunR.x += cur[3]! - REST[3];
  a.gunR.y += cur[4]! - REST[4];
  a.gunR.z += cur[5]! - REST[5];
}

/**
 * The sword's pose (position, Euler X, Y, Z) as the clip last left it, before the rig's sway: for the proof scripts and
 * the tests that measure a cut.
 */
export function clipPose(): Float64Array {
  return cur;
}

/** The move's own time (share, at its authored hit time) the clip last showed: which part of a cut a frame is. */
export const clipTime = { t: 0 };
