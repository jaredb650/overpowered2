/**
 * The katana's moves in first person: rest, the three cuts, the stab, the flurry, the tornado (`spin`), the flying slash
 * (`wave`), the cleave, and the draw. The guard and the block reaction live in swordGuard.ts; the smear in swordSmear.ts.
 *
 * Every cut is authored as a list of keyed poses with share-of-move timings and per-segment easing curves:
 *   load (fast cock, settling under 6 deg/frame) -> cut (accelerating into contact at `a.impact`, full-length blade across
 *   the crosshair) -> follow-through (hard brake, 6 to 8 deg overshoot, rebound) -> hold -> set for the next cut.
 * Orientations interpolate by quaternion slerp so the edge leads every cut with zero Euler wobble or axial twirl.
 * If `a.impact` is 0 (hits on the click), the slashes, stab and tornado skip the load and start cutting on frame one.
 */
import * as THREE from 'three';
import { clamp, damp } from '../../../core/math';
import { inCubic, inOut, inQuad, outCubic, outQuad, outQuart, seg } from '../curves';
import type { Anim } from '../def';
import { blockOverlay, COCK, guardClip } from './swordGuard';
import { setSteelSmear } from './swordSmear';

/** Pose of the sword in view space: position (metres), then Euler X, Y, Z (radians). */
export type Pose = readonly [number, number, number, number, number, number];

export const REST: Pose = [0.2, -0.205, -0.43, 0.88, 0.14, -0.72];

type Curve = (t: number) => number;
const linear: Curve = t => t;

interface Key {
  /** Nominal share of the move (0..1) at which this pose is reached. */
  readonly t: number;
  readonly pose: Pose;
  /** Easing curve from the previous key to this key. */
  readonly curve: Curve;
}

interface MoveTrack {
  /** Nominal contact time share (0..1). */
  readonly hit: number;
  /** Index of the key at the end of the load (cut begins right after this key). */
  readonly loadIdx: number;
  /** Index of the key at contact. */
  readonly hitIdx: number;
  /** True for moves that skip their wind-up when `a.impact === 0`. */
  readonly skipLoadAtZero: boolean;
  /** Nominal [start, end] share during which the steel smear may emit (still speed-gated > 6 m/s). */
  readonly smear: readonly [number, number];
  readonly keys: readonly Key[];
}

// ---------------------------------------------------------------------------------------------
// Keyed poses (solved for 58 deg viewCamera at 1440x900; blade lies along -Z, edge along -Y)
// ---------------------------------------------------------------------------------------------

// Swing 1 (light1, 250 ms, hit 70 ms = 0.28): shoulder cut down and to the left. Sweep (-0.3, -1).
const L1_COCK: Pose  = [0.1317, -0.0949, -0.4715,  2.0344, -0.5950, -0.1273];
const L1_LOAD: Pose  = [0.1333, -0.0902, -0.4726,  2.0564, -0.6190, -0.0670];
const L1_LAG: Pose   = [0.1292, -0.1509, -0.5281,  1.8417, -0.3585, -0.7345];
const L1_HIT: Pose   = [0.1875, -0.1395, -0.4737,  0.5026,  0.6795, -0.8223];
const L1_END: Pose   = [-0.0018, -0.1363, -0.5042, -0.9420,  0.9960,  1.2251];
const L1_OVER: Pose  = [-0.0622, -0.1504, -0.4840, -1.0517,  0.8671,  1.4023];
const L1_HOLD1: Pose = [-0.0448, -0.1574, -0.4843, -0.9527,  0.9893,  1.2366];
const L1_HOLD2: Pose = [-0.0444, -0.1496, -0.4842, -0.9420,  0.9960,  1.2270];
const L1_SET: Pose   = [-0.1107, -0.2029, -0.4750, -0.7854,  0.9669, -2.9385];

// Swing 2 (light2, 300 ms, hit 70 ms = 0.233): rising cut up and to the right. Sweep (0.8, 0.6).
const L2_COCK: Pose  = [-0.1194, -0.1921, -0.4561, -0.8676,  0.9188, -2.9335];
const L2_LOAD: Pose  = [-0.1233, -0.1904, -0.4502, -0.8761,  0.8954, -2.9750];
const L2_MID: Pose   = [-0.0374, -0.2537, -0.4984,  0.7432,  1.0420,  2.1160];
const L2_HIT: Pose   = [-0.0998, -0.2569, -0.5080,  0.8182, -0.3468,  1.2075];
const L2_END: Pose   = [0.0411, -0.1722, -0.5397,  0.4182, -1.1662,  0.2585];
const L2_OVER: Pose  = [0.0473, -0.1625, -0.5296,  0.1107, -1.1994, -0.0443];
const L2_HOLD1: Pose = [0.0409, -0.1711, -0.5396,  0.3948, -1.1698,  0.2330];
const L2_HOLD2: Pose = [0.0408, -0.1732, -0.5396,  0.3709, -1.1733,  0.2109];
const L2_SET: Pose   = [0.1927, -0.0959, -0.5619,  3.0172, -0.8671,  0.8291];

// Swing 3 (light3, 350 ms, hit 100 ms = 0.286): wide flat cut right to left. Sweep (-1, 0.06).
const L3_COCK: Pose  = [0.2111, -0.0974, -0.5534,  3.0419, -0.7900,  0.2697];
const L3_LOAD: Pose  = [0.2133, -0.0990, -0.5496,  3.0433, -0.7759,  0.0486];
const L3_MID: Pose   = [0.0685, -0.1766, -0.4996,  0.8380, -1.0010, -1.9668];
const L3_HIT: Pose   = [0.0044, -0.2372, -0.4776,  0.7435,  0.0394, -1.5030];
const L3_END: Pose   = [-0.1481, -0.1594, -0.4940,  0.3290,  1.1222, -0.2387];
const L3_OVER: Pose  = [-0.1639, -0.1344, -0.4661, -0.4636,  1.0023,  0.6432];
const L3_HOLD1: Pose = [-0.1546, -0.1415, -0.4793, -0.2187,  1.0883,  0.3756];
const L3_HOLD2: Pose = [-0.1545, -0.1455, -0.4792, -0.1974,  1.0901,  0.3566];
const L3_SET: Pose   = [0.0253, -0.1828, -0.5072,  2.0074,  0.0804, -0.8306];

// Stab (260 ms, hit 80 ms = 0.308): draw back to right hip, thrust to crosshair, hold with shudder, rip straight back 16 cm.
const STAB_LOAD: Pose = [0.1578, -0.1079, -0.1699, 0.0775, 0.1676, -0.1321];
const STAB_HIT: Pose  = [0.1007, -0.1084, -0.3890, 0.0773, 0.1076, -0.1086];
const STAB_EXT: Pose  = [0.0726, -0.1084, -0.4887, 0.0770, 0.0777, -0.0866];
const STAB_OUT1: Pose = [0.1690, -0.1325, -0.3104, 0.1036, 0.1795, -0.1376];
const STAB_OUT2: Pose = [0.1594, -0.1335, -0.3302, 0.1044, 0.1695, -0.1369];
const FLURRY_IN: Pose = [0.1593, -0.1219, -0.2501, 0.0922, 0.1686, -0.1150];

// Cleave (500 ms, hit 180 ms = 0.36): overhead load, full-length upright chop through crosshair, driven into floor, pull out.
const CLEAVE_TOP: Pose  = [0.0270, -0.0010, -0.4413,  2.1500,  0.0000,  0.0000];
const CLEAVE_MID: Pose  = [0.0004, -0.2297, -0.4972,  0.7386,  0.0037, -0.0936];
const CLEAVE_END: Pose  = [0.0191, -0.1535, -0.3281, -0.0235,  0.0311, -0.3342];
const CLEAVE_OVER: Pose = [0.0195, -0.1686, -0.3382, -0.0539,  0.0315, -0.3321];
const CLEAVE_PULL: Pose = [0.0406, -0.1181, -0.2827,  0.2864,  0.0533, -0.3362];

// Tornado (spin, 500 ms, hit 60 ms = 0.12): 60 ms right load, two flat full-length passes with <= 55 ms behind the player.
const SPIN_BEHIND_L: Pose = [-0.1800, -0.2200, -0.4400, 0.0500,  1.3800, -0.1500];
const SPIN_BEHIND_R: Pose = [ 0.1750, -0.1700, -0.4400, 0.2000, -1.3800,  0.1500];

const CLEAVE_HIT = 0.36;
const WAVE_HIT = 0.12;

const TRACKS: Record<'light1' | 'light2' | 'light3' | 'stab' | 'cleave' | 'wave', MoveTrack> = {
  light1: {
    hit: 70 / 250,
    loadIdx: 1,
    hitIdx: 3,
    skipLoadAtZero: true,
    smear: [46 / 250, 120 / 250],
    keys: [
      { t: 28 / 250,  pose: L1_COCK,  curve: outCubic },
      { t: 45 / 250,  pose: L1_LOAD,  curve: outQuad },
      { t: 55 / 250,  pose: L1_LAG,   curve: inQuad },
      { t: 70 / 250,  pose: L1_HIT,   curve: inQuad },
      { t: 105 / 250, pose: L1_END,   curve: linear },
      { t: 126 / 250, pose: L1_OVER,  curve: outCubic },
      { t: 150 / 250, pose: L1_HOLD1, curve: inOut },
      { t: 215 / 250, pose: L1_HOLD2, curve: inOut },
      { t: 1.0,       pose: L1_SET,   curve: inOut },
    ],
  },
  light2: {
    hit: 70 / 300,
    loadIdx: 1,
    hitIdx: 3,
    skipLoadAtZero: true,
    smear: [46 / 300, 130 / 300],
    keys: [
      { t: 26 / 300,  pose: L2_COCK,  curve: outCubic },
      { t: 45 / 300,  pose: L2_LOAD,  curve: outQuad },
      { t: 56 / 300,  pose: L2_MID,   curve: inQuad },
      { t: 70 / 300,  pose: L2_HIT,   curve: inQuad },
      { t: 115 / 300, pose: L2_END,   curve: linear },
      { t: 136 / 300, pose: L2_OVER,  curve: outCubic },
      { t: 160 / 300, pose: L2_HOLD1, curve: inOut },
      { t: 255 / 300, pose: L2_HOLD2, curve: inOut },
      { t: 1.0,       pose: L2_SET,   curve: inOut },
    ],
  },
  light3: {
    hit: 100 / 350,
    loadIdx: 1,
    hitIdx: 3,
    skipLoadAtZero: true,
    smear: [72 / 350, 170 / 350],
    keys: [
      { t: 48 / 350,  pose: L3_COCK,  curve: outCubic },
      { t: 70 / 350,  pose: L3_LOAD,  curve: outQuad },
      { t: 82 / 350,  pose: L3_MID,   curve: inQuad },
      { t: 100 / 350, pose: L3_HIT,   curve: inQuad },
      { t: 150 / 350, pose: L3_END,   curve: linear },
      { t: 178 / 350, pose: L3_OVER,  curve: outCubic },
      { t: 210 / 350, pose: L3_HOLD1, curve: inOut },
      { t: 300 / 350, pose: L3_HOLD2, curve: inOut },
      { t: 1.0,       pose: L3_SET,   curve: inOut },
    ],
  },
  stab: {
    hit: 80 / 260,
    loadIdx: 0,
    hitIdx: 1,
    skipLoadAtZero: true,
    smear: [62 / 260, 110 / 260],
    keys: [
      { t: 55 / 260,  pose: STAB_LOAD, curve: outCubic },
      { t: 80 / 260,  pose: STAB_HIT,  curve: inQuad },
      { t: 110 / 260, pose: STAB_EXT,  curve: outCubic },
      { t: 190 / 260, pose: STAB_EXT,  curve: linear },
      { t: 232 / 260, pose: STAB_OUT1, curve: outCubic },
      { t: 1.0,       pose: STAB_OUT2, curve: inOut },
    ],
  },
  cleave: {
    hit: CLEAVE_HIT,
    loadIdx: 0,
    hitIdx: 2,
    skipLoadAtZero: false,
    smear: [115 / 500, 195 / 500],
    keys: [
      { t: 115 / 500, pose: CLEAVE_TOP,  curve: outCubic },
      { t: 154 / 500, pose: CLEAVE_MID,  curve: inQuad },
      { t: 180 / 500, pose: CLEAVE_END,  curve: inQuad },
      { t: 200 / 500, pose: CLEAVE_OVER, curve: outQuad },
      { t: 235 / 500, pose: CLEAVE_END,  curve: inOut },
      { t: 340 / 500, pose: CLEAVE_END,  curve: linear },
      { t: 1.0,       pose: CLEAVE_PULL, curve: inOut },
    ],
  },
  wave: {
    hit: WAVE_HIT,
    loadIdx: 0,
    hitIdx: 2,
    skipLoadAtZero: false,
    smear: [50 / 420, 165 / 420],
    keys: [
      { t: 50 / 420,  pose: L3_LOAD,  curve: outCubic },
      { t: 70 / 420,  pose: L3_MID,   curve: inQuad },
      { t: 92 / 420,  pose: L3_HIT,   curve: inQuad },
      { t: 140 / 420, pose: L3_END,   curve: linear },
      { t: 175 / 420, pose: L3_OVER,  curve: outCubic },
      { t: 215 / 420, pose: L3_HOLD1, curve: inOut },
      { t: 340 / 420, pose: L3_HOLD2, curve: inOut },
      { t: 1.0,       pose: L3_SET,   curve: inOut },
    ],
  },
};

const SPIN_TRACK: MoveTrack = {
  hit: 60 / 500,
  loadIdx: 0,
  hitIdx: 2,
  skipLoadAtZero: true,
  smear: [60 / 500, 395 / 500],
  keys: [
    { t: 60 / 500,  pose: L3_LOAD,       curve: outCubic },
    { t: 84 / 500,  pose: L3_MID,        curve: inQuad },
    { t: 110 / 500, pose: L3_HIT,        curve: linear },
    { t: 185 / 500, pose: L3_END,        curve: linear },
    { t: 212 / 500, pose: SPIN_BEHIND_L, curve: inQuad },
    { t: 242 / 500, pose: SPIN_BEHIND_R, curve: linear },
    { t: 272 / 500, pose: L3_MID,        curve: outQuad },
    { t: 304 / 500, pose: L3_HIT,        curve: inQuad },
    { t: 370 / 500, pose: L3_END,        curve: linear },
    { t: 405 / 500, pose: L3_OVER,       curve: outCubic },
    { t: 445 / 500, pose: L3_HOLD1,      curve: inOut },
    { t: 1.0,       pose: L3_HOLD2,      curve: inOut },
  ],
};

/** Deterministic jab offsets (view-space metres X, Y) for the six flurry stabs: each tip lands at a distinct point within 6 % of the crosshair. */
const FLURRY_OFFSETS: readonly (readonly [number, number])[] = [
  [ 0.048, -0.028],
  [-0.052,  0.026],
  [ 0.036,  0.040],
  [-0.046, -0.028],
  [ 0.050,  0.008],
  [ 0.000,  0.000],
];

/** A cut's named positions: wound up, where the blow lands, where it ends. */
export interface CutPoses {
  readonly load: Pose;
  readonly contact: Pose;
  readonly end: Pose;
}

/**
 * The katana's named positions, for the guard clip and for the execution scenes to start from or return to. Scenes use
 * these; they do not copy the numbers.
 */
export const KATANA_POSES = {
  rest: REST,
  guard: COCK,
  light1: { load: L1_LOAD, contact: L1_HIT, end: L1_HOLD1 } as CutPoses,
  light2: { load: L2_LOAD, contact: L2_HIT, end: L2_HOLD1 } as CutPoses,
  light3: { load: L3_LOAD, contact: L3_HIT, end: L3_HOLD1 } as CutPoses,
  stab: { load: STAB_LOAD, contact: STAB_HIT, end: STAB_EXT } as CutPoses,
  spin: { load: L3_LOAD, contact: L3_HIT, end: L3_HOLD1 } as CutPoses,
  wave: { load: L3_LOAD, contact: L3_HIT, end: L3_HOLD1 } as CutPoses,
  cleave: { load: CLEAVE_TOP, contact: CLEAVE_MID, end: CLEAVE_END } as CutPoses,
} as const;

/** The sword's pose this frame, and the pose the current move started from. */
const cur = new Float64Array(6);
const from = new Float64Array(6);
const _hold = { move: null as Anim['swing'], p: 0 };

// Scratch math objects for zero-allocation slerp interpolation.
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _eA = new THREE.Euler(0, 0, 0, 'XYZ');
const _eB = new THREE.Euler(0, 0, 0, 'XYZ');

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
 * Evaluates a keyed move track at progress `p` (0..1), scaling pre-contact times so the contact pose lands at `impact`
 * (or skipping the load entirely when `impact === 0` and `track.skipLoadAtZero`). Returns the nominal track time `pNom`
 * so smear windows stay aligned with the active cut.
 */
function sampleTrack(out: Float64Array, track: MoveTrack, start: Float64Array, p: number, impact: number): number {
  const clamped = clamp(p);
  const skipLoad = track.skipLoadAtZero && impact <= 0;
  const keys = track.keys;

  if (skipLoad) {
    // No wind-up: start cutting on frame one from `start`, hit contact quickly, and keep the rest of the move's shape.
    const loadEnd = keys[track.loadIdx]!.t;
    const hitNom = keys[track.hitIdx]!.t;
    const postSpan = Math.max(1e-4, 1 - loadEnd);
    const firstKey = track.loadIdx + 1;
    let prevT = 0;
    let prevPose: ArrayLike<number> = start;
    for (let i = firstKey; i < keys.length; i++) {
      const k = keys[i]!;
      const kt = (k.t - loadEnd) / postSpan;
      if (clamped <= kt || i === keys.length - 1) {
        const u = clamp((clamped - prevT) / Math.max(1e-5, kt - prevT));
        // On frame one without load, the first segment rushes smoothly into contact.
        const curve = i === firstKey ? outQuad : k.curve;
        slerpPose(out, prevPose, k.pose, curve(u));
        const pNom = loadEnd + clamped * postSpan;
        return pNom >= hitNom ? pNom : loadEnd + clamped * postSpan;
      }
      prevT = kt;
      prevPose = k.pose;
    }
    set(out, keys[keys.length - 1]!.pose);
    return 1;
  }

  const targetHit = impact > 0 ? clamp(impact, 0.04, 0.9) : track.hit;
  const nomHit = keys[track.hitIdx]!.t;
  const mapTime = (tNom: number): number => {
    if (Math.abs(targetHit - nomHit) < 1e-4) return tNom;
    if (tNom <= nomHit) return (tNom / nomHit) * targetHit;
    return targetHit + ((tNom - nomHit) / Math.max(1e-4, 1 - nomHit)) * (1 - targetHit);
  };

  let prevT = 0;
  let prevNom = 0;
  let prevPose: ArrayLike<number> = start;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!;
    const kt = mapTime(k.t);
    if (clamped <= kt || i === keys.length - 1) {
      const u = clamp((clamped - prevT) / Math.max(1e-5, kt - prevT));
      slerpPose(out, prevPose, k.pose, k.curve(u));
      return prevNom + u * (k.t - prevNom);
    }
    prevT = kt;
    prevNom = k.t;
    prevPose = k.pose;
  }
  set(out, keys[keys.length - 1]!.pose);
  return 1;
}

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
  }
  _hold.p = a.swingP;
  const p = a.swingP;
  // Past 1 the move is recovering, over the rig's recover time.
  const back = move && move !== 'windup' && p > 1 ? clamp((p - 1) / (a.recover / a.swingSeconds)) : 0;
  let heat = 0;
  let smear = 0;

  if (move === 'light1' || move === 'light2' || move === 'light3') {
    const track = TRACKS[move];
    const pNom = sampleTrack(cur, track, from, p, a.impact);
    if (p <= 1 && pNom >= track.smear[0] && pNom <= track.smear[1]) smear = 0.62;
    if (back > 0) slerpPose(cur, cur, REST, inOut(back));
  } else if (move === 'windup') {
    guardClip(a, cur, from, REST);
  } else if (move === 'stab') {
    const track = TRACKS.stab;
    const pNom = sampleTrack(cur, track, from, p, a.impact);
    // Only emit subtle thrust smear once aligned on the thrust axis (avoids sideways streak when dropping in from rest).
    if (p <= 1 && a.impact > 0 && pNom >= track.smear[0] && pNom <= track.smear[1]) smear = 0.35;
    // Held out (110 to 190 ms): a ~1 cm shudder that dies away.
    const holdStart = 110 / 260;
    const holdEnd = 190 / 260;
    if (pNom >= holdStart && pNom <= holdEnd && back <= 0) {
      const tHold = (pNom - holdStart) * a.swingSeconds;
      const amp = Math.exp(-tHold * 28) * 0.009;
      cur[0] = cur[0]! + Math.sin(tHold * 165) * amp;
      cur[1] = cur[1]! + Math.cos(tHold * 138) * amp * 0.8;
    }
    if (back > 0) slerpPose(cur, cur, REST, inOut(back));
  } else if (move === 'flurry') {
    // Six stabs: each goes out to the crosshair in 30 ms and back 12+ cm in 60 ms; the last stays out ~150 ms.
    const n = 6;
    const pClamped = clamp(p);
    const j = Math.min(n - 1, Math.floor(pClamped * n));
    const f = pClamped * n - j;
    const outShare = 0.33; // 30 ms of each 91.7 ms beat
    let k: number;
    if (j === n - 1) {
      k = outQuad(clamp(f / outShare));
    } else if (f < outShare) {
      k = outQuad(f / outShare);
    } else {
      k = 1 - inOut((f - outShare) / (1 - outShare));
    }
    slerpPose(cur, FLURRY_IN, STAB_EXT, k);
    const off = FLURRY_OFFSETS[j]!;
    cur[0] = cur[0]! + off[0] * k;
    cur[1] = cur[1]! + off[1] * k;
    // Slight angular aim toward each jab target so tips spread cleanly across the 6 % circle around the crosshair.
    cur[4] = cur[4]! - off[0] * 0.7 * k;
    cur[3] = cur[3]! + off[1] * 0.7 * k;
    if (p < 0.05) slerpPose(cur, from, cur, outQuad(p / 0.05));
    if (j === n - 1 && f >= outShare && back < 0.55) {
      // Final stab stays out ~150 ms (62 ms inside swing + 88 ms into recover) with subtle shudder.
      const tHold = (p - (5 / 6 + outShare / 6)) * a.swingSeconds;
      const amp = Math.exp(-Math.max(0, tHold) * 24) * 0.006;
      cur[0] = cur[0]! + Math.sin(tHold * 160) * amp;
      cur[1] = cur[1]! + Math.cos(tHold * 135) * amp * 0.8;
    }
    if (p >= 0.08 && p <= 1 && f < outShare) smear = 0.38;
    if (back > 0.55) slerpPose(cur, cur, REST, inOut((back - 0.55) / 0.45));
  } else if (move === 'spin') {
    const pNom = sampleTrack(cur, SPIN_TRACK, from, p, a.impact);
    // Smear during the two forward passes, off while carrying behind the back (200..255 ms).
    if (p <= 1 && ((pNom >= 65 / 500 && pNom <= 195 / 500) || (pNom >= 260 / 500 && pNom <= 385 / 500))) smear = 0.62;
    heat = 0.5 * (1 - seg(p, 0.5, 1));
    if (back > 0) slerpPose(cur, cur, REST, inOut(back));
  } else if (move === 'wave') {
    const track = TRACKS.wave;
    const pNom = sampleTrack(cur, track, from, p, a.impact);
    if (p <= 1 && pNom >= track.smear[0] && pNom <= track.smear[1]) smear = 0.62;
    heat = pNom < WAVE_HIT ? pNom / WAVE_HIT : 1 - seg(pNom, WAVE_HIT, 0.7);
    if (back > 0) slerpPose(cur, cur, REST, inOut(back));
  } else if (move === 'cleave') {
    const track = TRACKS.cleave;
    const pNom = sampleTrack(cur, track, from, p, a.impact);
    if (p <= 1 && pNom >= track.smear[0] && pNom <= track.smear[1]) smear = 0.62;
    // Floor impact shudder dying away during the hold.
    if (pNom > CLEAVE_HIT && pNom < 340 / 500 && back <= 0) {
      const tHit = (pNom - CLEAVE_HIT) * a.swingSeconds;
      const shudder = Math.exp(-tHit * 18) * 0.014;
      cur[1] = cur[1]! + Math.sin(tHit * 145) * shudder;
      cur[3] = cur[3]! + Math.sin(tHit * 125) * shudder * 1.4;
    }
    heat = seg(pNom, 0.05, CLEAVE_HIT);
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
