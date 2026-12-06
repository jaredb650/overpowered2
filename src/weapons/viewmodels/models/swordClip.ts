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
import { clamp, damp } from '../../../core/math';
import { inOut, outCubic, outQuad, seg } from '../curves';
import type { Anim } from '../def';
import { blockOverlay, COCK, guardClip } from './swordGuard';
import { cutPose, cutReach, cutThrough, leverPose, thrustPose, type Cut, type Vec3 } from './swordCut';
import { setSteelSmear } from './swordSmear';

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
const CUT1 = cutThrough({ side: 28, off: 0.244, aim: 1.25, pivot: PIVOT, hilt: [[0.56, 0.38], [0.68, -0.34], [0.66, -0.41]], blade: [69, 55, -30], whip: 1 });
/** Swing 2: rising, up and to the right from the left hip, the blade low and reaching out, edge up into the target. */
const CUT2 = cutThrough({ side: 218, off: -0.22, aim: 1.3, pivot: PIVOT, hilt: [[0.66, 0.37], [0.66, -0.12], [0.64, -0.25]], blade: [76, 62, -50], whip: 1 });
/**
 * Swing 3: the big flat cut, right to left. The plane is level from side to side and the blade lies in it the whole way,
 * seen a little from above; the hands cross the bottom third of the screen from edge to edge.
 */
const CUT3 = cutThrough({ side: 0, off: 0.24, aim: 1.65, pivot: PIVOT, hilt: [[0.56, 0.4], [0.7, -0.35], [0.64, -0.46]], blade: [70, 56, -40], whip: 1 });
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

/** A cut through time. Times are shares of the move at its own hit time; `a.impact` moves the hit and the rest with it. */
interface Swing {
  readonly cut: Cut;
  /** The sword has reached the wind-up; the wind-up ends and the strike starts; the blow lands. */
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
  /** Where the set carries the sword: the next cut's wind-up. Null: it stays where the cut ended. */
  readonly next: Float64Array | null;
  /** True for a move that drops its wind-up when `a.impact` is 0. */
  readonly skip: boolean;
  /** True when the wind-up reaches `cut.from` at `cock` and creeps `creep` further back past `cut.from` to `load`. */
  readonly creepBack: boolean;
  /** The follow-through's braking curve, worked out so the blade's speed has no jolt at contact. */
  brake?: number;
}

/** The pose of `cut` with its lever at `angle`, as a new array: for the named positions. */
function poseAt(cut: Cut, angle: number): Float64Array {
  const out = new Float64Array(6);
  cutPose(out, cut, angle);
  return out;
}

function swing(cut: Cut, ms: number, t: { cock: number; load: number; hit: number; stop: number; settle: number; set: number }, o: { next?: Cut | null; skip?: boolean; ease?: number; creep?: number; over?: number; creepBack?: boolean } = {}): Swing {
  const creep = o.creep ?? 1.6 * DEG;
  return {
    cut, cock: t.cock / ms, load: t.load / ms, hit: t.hit / ms, stop: t.stop / ms, settle: t.settle / ms, set: t.set / ms,
    creep, over: o.over ?? 2 * DEG, ease: o.ease ?? 2, skip: o.skip ?? true, creepBack: o.creepBack ?? false,
    next: o.next ? poseAt(o.next, o.next.from + creep) : null,
  };
}

const SWINGS = {
  // 250 ms, the blow at 70.
  light1: swing(CUT1, 250, { cock: 10, load: 32, hit: 70, stop: 112, settle: 140, set: 196 }, { next: CUT2 }),
  // 300 ms, the blow at 70.
  light2: swing(CUT2, 300, { cock: 10, load: 32, hit: 70, stop: 116, settle: 146, set: 236 }, { next: CUT3 }),
  // 350 ms, the blow at 100. The set is the long one: up and over the head to the right shoulder, so held fire loops.
  light3: swing(CUT3, 350, { cock: 28, load: 52, hit: 100, stop: 152, settle: 186, set: 262 }, { next: CUT1 }),
  // The flying slash: laid back to the right, held glowing, stopping under the crosshair (420 ms, the blow at 168).
  wave: swing(WAVE_CUT, 420, { cock: 40, load: 120, hit: 168, stop: 200, settle: 230, set: 420 }, { skip: false, creep: 2 * DEG, over: 1 * DEG, creepBack: true }),
  // The cleave (500 ms, the blade in the floor at 180): no follow-through to speak of, it stops in the floor.
  cleave: swing(CLEAVE_CUT, 500, { cock: 80, load: 128, hit: 180, stop: 190, settle: 205, set: 500 }, { skip: false, ease: 2.4, creep: 2 * DEG, over: 0.5 * DEG, creepBack: true }),
} as const;

/** The lever's angle `t` (nominal share, at or past `load`) into a swing. */
function swingAngle(sw: Swing, t: number): number {
  const cut = sw.cut;
  const start = sw.creepBack ? cut.from - sw.creep : cut.from;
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

/**
 * How hard the wrists let go as the blow lands: the first slope of the blade's whip through the follow-through (a smooth
 * step from its angle at contact to its angle at the end, over hit to stop). 1.5: fastest at once and a moment after.
 */
const LET_GO = 1.5;

/** The share (0..1) of the whip done `u` (0..1) through the follow-through. */
function whip(u: number): number {
  const u2 = u * u;
  return LET_GO * (u2 * u - 2 * u2 + u) + 3 * u2 - 2 * u2 * u;
}

/**
 * The sword's pose `t` (nominal share, at or past `load`) into a swing. Up to the blow the lever's angle gives the whole
 * pose. From the blow on the hands brake along the arc and the blade, let go, whips through on the clock: the wrists do
 * not wait on how far the hands have still to go.
 */
function swingPose(out: Float64Array, sw: Swing, t: number): void {
  const cut = sw.cut;
  const angle = swingAngle(sw, t);
  if (t <= sw.hit) cutPose(out, cut, angle);
  else leverPose(out, cut, angle, cutReach(cut, angle), cut.wrist[1] + (cut.wrist[2] - cut.wrist[1]) * whip(clamp((t - sw.hit) / (sw.stop - sw.hit))));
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
  leverPose(out, CUT3, a, cutReach(CUT3, Math.min(a, CUT3.to)), CUT3.wrist[2]);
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
    slerpPose(out, SPIN_RAISED, SPIN_RAISED_OVER, k);
    return;
  }
  if (ms > SPIN_LAST_STOP) {
    slerpPose(out, SPIN_END, SPIN_RAISED, outCubic((ms - SPIN_LAST_STOP) / (SPIN_STAND - SPIN_LAST_STOP)));
    return;
  }
  const cut = CUT3;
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
    const reach = rem < 180 ? cutReach(cut, Math.min(remRad, cut.to)) : cutReach(cut, Math.max(remRad - turn, cut.from));
    leverPose(out, cut, remRad, reach + (cut.reach[0] - reach) * Math.sin(k * Math.PI) * 0.5, cut.wrist[1]);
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

/** The deepest the blade has been in a body this stab (metres hidden): what the rip-out is measured against. */
const _stab = { peak: 0 };

/**
 * Metres the hilt is along the stab's line from where the tip arrives (negative: drawn back), `t` (share) into the move
 * with `sink` metres of blade in a body.
 */
function stabAlong(t: number, sink: number): number {
  const S = STAB;
  if (t < S.load) return -S.back;
  if (t < S.hit) return -S.back * (1 - ((t - S.load) / (S.hit - S.load)) ** 2);
  const end = S.bury - S.rip;
  // At the air: a short drive on, held, then drawn back (slow, yanked, settling).
  let s = S.air * (1 - (1 - clamp((t - S.hit) / (S.in - S.hit))) ** 2);
  if (t > S.hold) {
    const left = 1 - clamp((t - S.hold) / (S.out - S.hold));
    s = end + (s - end) * left * left * (3 - 2 * left);
  }
  if (sink > _stab.peak) _stab.peak = sink;
  const peak = _stab.peak;
  if (peak > 0) {
    // In a body: in with the steel, and out with it.
    s += (S.bury - s) * Math.min(1, peak / S.full);
    if (sink < peak) s = end + (s - end) * (sink / peak);
  }
  // Free: the hands give 3 cm.
  return t > S.out ? s + 0.03 * inOut((t - S.out) / (1 - S.out)) * (peak > 0 ? 1 - sink / peak : 1) : s;
}

/** The stab's pose with the hilt `s` metres along its line; `sink` metres of blade are in a body and `wrench` (0..1) levers it. */
function stabPose(out: Float64Array, s: number, sink: number, wrench: number): void {
  const L = STAB_LINE;
  const x = STAB_HILT[0] + L[0] * s;
  const y = STAB_HILT[1] + L[1] * s;
  const z = STAB_HILT[2] + L[2] * s;
  if (wrench > 0) {
    // The wrench: the hilt levered about the wound (where the steel that shows ends), which stays where it is, so the
    // blade turns in him and never about its own length.
    const e = s + 0.98 - sink;
    thrustPose(out, x + STAB.lever[0] * wrench, y + STAB.lever[1] * wrench, z, STAB_HILT[0] + L[0] * e, STAB_HILT[1] + L[1] * e, STAB_HILT[2] + L[2] * e);
    return;
  }
  thrustPose(out, x, y, z, STAB_AIM[0], STAB_AIM[1], STAB_AIM[2]);
}

function stabAt(s: number): Float64Array {
  const out = new Float64Array(6);
  stabPose(out, s, 0, 0);
  return out;
}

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
  stab: { load: stabAt(-STAB.back), contact: stabAt(0), end: stabAt(STAB.bury) } as CutPoses,
  spin: { ...cutPoses(CUT3), raised: SPIN_RAISED },
  wave: cutPoses(WAVE_CUT),
  cleave: cutPoses(CLEAVE_CUT),
} as const;

/** The cuts' arcs and their times (shares of each move), for the proof scripts and the tests that measure them. */
export const KATANA_CUTS = { light1: CUT1, light2: CUT2, light3: CUT3, wave: WAVE_CUT, cleave: CLEAVE_CUT } as const;
export const KATANA_BEATS: Readonly<Record<keyof typeof SWINGS, Pick<Swing, 'cock' | 'load' | 'hit' | 'stop' | 'settle' | 'set'>>> = SWINGS;

/** The sword's pose this frame, and the pose the current move started from. */
const cur = new Float64Array(6);
const from = new Float64Array(6);
const tmp = new Float64Array(6);
const _hold = { move: null as Anim['swing'], p: 0 };

// Scratch math objects for zero-allocation slerp and pull-out maths.
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _eA = new THREE.Euler(0, 0, 0, 'XYZ');
const _eB = new THREE.Euler(0, 0, 0, 'XYZ');
const _vA = new THREE.Vector3();

function set(out: Float64Array, a: ArrayLike<number>): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]!;
}

/** Linear position lerp + shortest-arc quaternion slerp, written back as XYZ Euler into `out`. */
function slerpPose(out: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, t: number): void {
  out[0] = a[0]! + (b[0]! - a[0]!) * t;
  out[1] = a[1]! + (b[1]! - a[1]!) * t;
  out[2] = a[2]! + (b[2]! - a[2]!) * t;
  _eA.set(a[3]!, a[4]!, a[5]!, 'XYZ');
  _eB.set(b[3]!, b[4]!, b[5]!, 'XYZ');
  _qA.setFromEuler(_eA);
  _qB.setFromEuler(_eB);
  _qA.slerp(_qB, t);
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
 */
function sampleSwing(out: Float64Array, sw: Swing, start: Float64Array, p: number, impact: number): number {
  const cut = sw.cut;
  const c = clamp(p);
  let t: number;
  if (sw.skip && impact <= 0) {
    t = sw.load + c * (1 - sw.load);
    if (t < sw.hit) {
      // No wind-up to start from: the sword is carried onto the arc as the strike runs.
      cutPose(tmp, cut, swingAngle(sw, t));
      slerpPose(out, start, tmp, outQuad((t - sw.load) / (sw.hit - sw.load)));
      return t;
    }
  } else {
    t = nominal(c, sw.hit, impact);
    if (t < sw.cock) {
      cutPose(tmp, cut, sw.creepBack ? cut.from : cut.from + sw.creep);
      slerpPose(out, start, tmp, outCubic(t / sw.cock));
      return t;
    }
    if (t < sw.load) {
      // The moment before: the last of the wind-up, drawn back a few degrees more, all but still.
      const u = (t - sw.cock) / (sw.load - sw.cock);
      cutPose(out, cut, sw.creepBack ? cut.from - sw.creep * u : cut.from + sw.creep * (1 - inOut(u)));
      return t;
    }
  }
  if (t < sw.set || !sw.next) {
    swingPose(out, sw, Math.min(t, sw.set));
    return t;
  }
  cutPose(tmp, cut, cut.to);
  slerpPose(out, tmp, sw.next, inOut((t - sw.set) / (1 - sw.set)));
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
    return frame * (1 - clamp(((a.swingP - frame - at) * a.swingSeconds) / 0.05));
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

/** Puts the sword at rest: when the model is built. */
export function resetClip(): void {
  set(cur, REST);
  setSteelSmear(0);
}

/** The whole katana clip for one frame: the move, the block reaction over it, the blade's heat, the draw. */
export function clip(a: Anim): void {
  const move = a.swing;
  // A new move starts from wherever the blade is, so a chain flows instead of popping back to guard.
  if (move !== _hold.move || a.swingP < _hold.p) {
    from.set(cur);
    _hold.move = move;
    _stab.peak = 0;
  }
  _hold.p = a.swingP;
  const p = a.swingP;
  // Past 1 the move is recovering, over the rig's recover time.
  const back = move && move !== 'windup' && p > 1 ? clamp((p - 1) / (a.recover / a.swingSeconds)) : 0;
  let heat = 0;
  let smear = 0;

  if (move === 'light1' || move === 'light2' || move === 'light3' || move === 'wave' || move === 'cleave') {
    const sw = SWINGS[move];
    const t = sampleSwing(cur, sw, from, p - bite(a, sw.hit), a.impact);
    clipTime.t = t;
    // The steel smear: from the strike's start to the far end of the follow-through.
    if (p <= 1 && t >= sw.load && t <= sw.stop) smear = 0.62;
    if (move === 'wave') {
      if (t > sw.stop && t < 280 / 420 && back <= 0) {
        const since = (t - sw.stop) * a.swingSeconds;
        const shudder = Math.exp(-since * 38) * (1 - seg(t, 250 / 420, 280 / 420)) * 0.01;
        cur[1] = cur[1]! + Math.sin(since * 145) * shudder;
        cur[3] = cur[3]! + Math.sin(since * 125) * shudder * 1.4;
      }
      heat = t < sw.load ? t / sw.load : t < sw.hit ? 1 : t < 250 / 420 ? 1 - 0.8 * seg(t, sw.hit, 250 / 420) : 0.2 * (1 - seg(t, 250 / 420, 1));
    } else if (move === 'cleave') {
      // Into the floor: a shudder that dies away while it stands there.
      if (t > sw.stop && t < 0.7 && back <= 0) {
        const since = (t - sw.stop) * a.swingSeconds;
        const shudder = Math.exp(-since * 18) * (1 - seg(t, 0.56, 0.64)) * 0.014;
        cur[1] = cur[1]! + Math.sin(since * 145) * shudder;
        cur[3] = cur[3]! + Math.sin(since * 125) * shudder * 1.4;
      }
      if (t > 0.8) {
        // Pull-out: drawn straight back 0.12 m along the blade's own line at a steady rate, with no turn.
        const pull = 0.12 * seg(t, 0.8, 1);
        _eA.set(cur[3]!, cur[4]!, cur[5]!, 'XYZ');
        _vA.set(0, 0, -1).applyEuler(_eA);
        cur[0] = cur[0]! - _vA.x * pull;
        cur[1] = cur[1]! - _vA.y * pull;
        cur[2] = cur[2]! - _vA.z * pull;
      }
      heat = seg(t, 0.05, sw.hit);
    }
    if (back > 0) slerpPose(cur, cur, REST, inOut(back));
  } else if (move === 'windup') {
    guardClip(a, cur, from, REST);
  } else if (move === 'stab') {
    const c = clamp(p);
    const skip = a.impact <= 0;
    // On the click: no draw back, the lunge starts on frame one. Otherwise the hit is moved to `a.impact`.
    // No bite here: the buried length is driven by the swing's progress (melee/stabSink.ts), and the hands stay in step with it.
    const t = skip ? STAB.load + c * (1 - STAB.load) : nominal(c, STAB.hit, a.impact);
    clipTime.t = t;
    if (!skip && t < STAB.cock) {
      stabPose(tmp, -STAB.back, 0, 0);
      slerpPose(cur, from, tmp, outCubic(t / STAB.cock));
    } else {
      const along = stabAlong(t, a.sink);
      const wrench = _stab.peak > 0 ? inOut(seg(t, STAB.wrench[0], STAB.wrench[1])) * clamp(a.sink / Math.max(_stab.peak, 0.3)) : 0;
      stabPose(cur, along, a.sink, wrench);
      if (skip && t < STAB.hit) slerpPose(cur, from, cur, outQuad((t - STAB.load) / (STAB.hit - STAB.load)));
    }
    // A faint streak down the thrust, once the blade is on its line.
    if (p <= 1 && t >= STAB.load && t <= STAB.in) smear = 0.35;
    // Stopped: a shudder of a centimetre that dies away, in a body or in the air.
    if (t >= STAB.in && t < STAB.hold && back <= 0) {
      const since = (t - STAB.in) * a.swingSeconds;
      const amp = Math.exp(-since * 28) * 0.008;
      cur[0] = cur[0]! + Math.sin(since * 165) * amp;
      cur[1] = cur[1]! + Math.cos(since * 138) * amp * 0.8;
    }
    if (back > 0) slerpPose(cur, cur, REST, inOut(back));
  } else if (move === 'flurry') {
    // Six alternating stabs: stab 1 from wherever the sword is; stabs 2..6 thrust 30 ms, stick 14 ms, cross to next back.
    const F = FLURRY;
    const c = clamp(p);
    clipTime.t = c;
    const lines = FLURRY_LINES;
    let j = 0;
    while (j < lines.length - 1 && c >= lines[j + 1]!.out - F.thrust) j++;
    const L = lines[j]!;
    if (j === 0 && c < L.out) {
      slerpPose(cur, from, L.outPose, outCubic(c / L.out));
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
          cur[0] = cur[0]! + Math.sin(since * 160) * amp;
          cur[1] = cur[1]! + Math.cos(since * 135) * amp * 0.8;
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
      slerpPose(cur, L.outPose, next.backPose, inOut(clamp((c - start) / (end - start))));
    }
    if (back > 0.55) slerpPose(cur, cur, REST, inOut((back - 0.55) / 0.45));
  } else if (move === 'spin') {
    const c = clamp(p);
    const skip = a.impact <= 0;
    const load = SPIN_TURN[2]![0] / SPIN_MS;
    const t = skip ? load + c * (1 - load) : nominal(c, SPIN_HIT, a.impact);
    clipTime.t = t;
    const ms = t * SPIN_MS;
    spinPose(cur, ms);
    // Into the wind-up from wherever the sword was (with no wind-up: onto the arc as the first pass runs).
    if (skip) {
      if (t < SPIN_HIT) slerpPose(cur, from, cur, outQuad((t - load) / (SPIN_HIT - load)));
    } else if (ms < SPIN_TURN[1]![0]) slerpPose(cur, from, cur, outCubic(ms / SPIN_TURN[1]![0]));
    // The smear on the three passes across the front, off behind the back, in the stand-up and the hold.
    if (p <= 1 && ((ms >= 34 && ms <= 96) || (ms >= 137 && ms <= 196) || (ms >= 237 && ms <= 308))) smear = 0.62;
    heat = 0.5 * (1 - seg(p, 0.5, 1));
    if (back > 0) slerpPose(cur, cur, REST, inOut(back));
  } else {
    set(cur, REST);
  }

  // Hard contact (plate, machine, wall): 2 cm decaying shudder on top of the rig's drag.
  if (a.contact >= 0 && a.contactKind === 'hard' && a.contact < 0.16) {
    const s = Math.exp(-a.contact * 22) * 0.02;
    cur[0] = cur[0]! + Math.sin(a.contact * 175) * s;
    cur[1] = cur[1]! + Math.cos(a.contact * 148) * s * 0.7;
    cur[3] = cur[3]! + Math.sin(a.contact * 155) * s * 1.5;
  }

  if (clipProbe.pose) {
    set(cur, clipProbe.pose);
    smear = 0;
  }
  setSteelSmear(smear);
  blockOverlay(a, cur);

  a.bladeHeat = Math.max(heat, damp(a.bladeHeat, 0, 2.6, a.dt));

  if (a.draw < 1) {
    // Out of the scabbard: the blade rolls over into guard.
    const k = 1 - outCubic(a.draw);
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
