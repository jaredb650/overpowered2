/**
 * The Claymore greatsword's first-person animations: weighty two-handed Highland stance, slow wide chopping cuts,
 * directional charged heavy stances with tremor & glint, lunging thrusts, whirlwind spin, cleave wave, overhead
 * executioner cleave, and broadside two-handed guard/parry/deflect.
 *
 * Completely isolated from swordClip.ts / swordGuard.ts so Katana and Claymore maintain independent state,
 * blade dimensions (1.14 m straight double-edged blade), and heavier timing/weight.
 */
import * as THREE from 'three';
import type { SwordLoad } from '../../../core/gameplay';
import { clamp, damp } from '../../../core/math';
import { CLAYMORE_FLIP } from '../../melee/claymoreFlip';
import { HANDS } from '../poses';
import { hold, inOut, outCubic, outQuad, seg } from '../curves';
import type { Anim } from '../def';
import type { Model } from '../kit/model';
import { ClaymoreMotion } from './claymoreMotion';
import { carryPose } from './swordMotion';
import { cutPose, cutThrough, thrustPose, type Cut, type Vec3 } from './swordCut';
import type { SmearLook, SwordSmear } from './swordSmear';

export type Pose = readonly [number, number, number, number, number, number];

/** Heavy two-handed Highland rest stance: wide blade and quatrefoil crossguard looming cleanly on the right. */
export const CLAYMORE_REST: Pose = [0.23, -0.255, -0.49, 0.94, 0.16, -0.68];

/** Blade geometry constants matching greatsword.ts for view-space smears, fans, and glints. */
export const CLAYMORE_GEO = {
  guardZ: -0.155,
  bladeRootZ: -0.165,
  bladeLen: 1.14,
  palmR: [0.0175, 0, -0.070],
} as const;

const DEG = Math.PI / 180;
const PIVOT = [-0.42, 0] as const;

// ---------------------------------------------------------------------------------------------
// Sweeping two-handed chopping arcs (wider, heavier follow-through than the katana)
// ---------------------------------------------------------------------------------------------

const CUT1 = cutThrough({
  side: 47, off: 0.16, aim: 1.36, pivot: PIVOT,
  hilt: [[0.56, 0.28], [0.72, -0.28], [0.68, -0.32]], blade: [76, 23, -40], whip: 1.05,
});
const CUT2 = cutThrough({
  side: 205, off: -0.22, aim: 1.39, pivot: PIVOT,
  hilt: [[0.59, 0.34], [0.70, -0.28], [0.66, -0.38]], blade: [78, 21, -49], whip: 1.05,
});
const CUT3 = cutThrough({
  side: 0, off: 0.26, aim: 1.38, pivot: PIVOT,
  hilt: [[0.52, 0.41], [0.74, -0.32], [0.66, -0.46]], blade: [78, 26, -57], whip: 1.05,
});
const WAVE_CUT = cutThrough({
  side: 0, off: 0.26, aim: 1.38, pivot: PIVOT,
  hilt: [[0.52, 0.26], [0.74, -0.38], [0.72, -0.44]], blade: [80, 30, -52], whip: 1.05,
});
const CLEAVE_CUT = cutThrough({
  side: 90, off: 0.56, aim: 1.35, pivot: [0, 0],
  hilt: [[0.54, 0.04], [0.62, -0.16], [0.62, -0.18]], blade: [104, -26, -32], whip: 1.05,
});
const HEAVY_RIGHT = cutThrough({
  side: 0, off: 0.26, aim: 1.45, pivot: PIVOT,
  hilt: [[0.40, 0.54], [0.76, -0.36], [0.64, -0.52]], blade: [76, 27, -56], whip: 1.05,
});
const HEAVY_LEFT = cutThrough({
  side: 180, off: -0.26, aim: 1.45, pivot: PIVOT,
  hilt: [[0.40, 0.54], [0.76, -0.36], [0.64, -0.52]], blade: [76, 27, -56], whip: 1.05,
});
const HEAVY_UP = cutThrough({
  side: 270, off: -0.40, aim: 1.28, pivot: [-0.32, 0.52],
  hilt: [[0.53, 0.34], [0.69, -0.11], [0.65, -0.19]], blade: [63, 9.6, -62], whip: 1.05,
});
const HEAVY_OVERHEAD = cutThrough({
  side: 90, off: 0, aim: 1.4, pivot: [0.22, -0.05],
  hilt: [[0.52, 0.15], [0.65, -0.20], [0.58, -0.30]], blade: [103, 16, -42], whip: 1.05,
});

const LOAD = {
  up: { share: 0.58, creep: 0.12 },
  overhead: { share: 0.92, creep: 0.08 },
  left: { share: 0.65, creep: 0.10 },
  right: { share: 0.65, creep: 0.10 },
  thrust: { share: 0, creep: 0.30 },
} as const;

const LOAD_CUTS = {
  up: HEAVY_UP,
  overhead: HEAVY_OVERHEAD,
  left: HEAVY_LEFT,
  right: HEAVY_RIGHT,
} as const;

function poseAt(cut: Cut, angle: number): Float64Array {
  const out = new Float64Array(6);
  cutPose(out, cut, angle);
  return out;
}

// Keep the impact on the cut plane. Outside it the hilt draws a smaller loop
// than the point. The last key only plays if no input takes over in recovery.
const LOW_LEFT: Pose = [-0.30, -0.075, -0.58, -1.10, 0.78, 1.33];
const HIGH_RIGHT: Pose = [0.30, 0.04, -0.61, 1.54, -0.43, 0.54];
const CROWN: Pose = [-0.21, -0.055, -0.54, 1.52, 0.65, -0.56];

function sweep(cut: Cut, hit: number, stop: number, loop: Pose, turn: Pose, exit: Pose) {
  const load = hit * 0.48;
  const motion = new ClaymoreMotion(
    [load, poseAt(cut, cut.from)],
    [hit * 0.78, poseAt(cut, cut.from * 0.62)],
    [hit, poseAt(cut, 0)],
    [hit + (stop - hit) * 0.46, poseAt(cut, cut.to * 0.56)],
    [stop, poseAt(cut, cut.to)],
    [0.66, loop], [0.84, turn], [1, exit], [1.32, CLAYMORE_REST],
  );
  return { load, hit, stop, motion };
}

function plunge(cut: Cut, load: number, hit: number, stop: number) {
  const end = poseAt(cut, cut.to);
  const motion = new ClaymoreMotion(
    [load, poseAt(cut, cut.from)], [hit * 0.85, poseAt(cut, cut.from * 0.62)],
    [hit, poseAt(cut, 0)], [stop, poseAt(cut, cut.to + DEG)],
    [stop + 0.05, end], [0.66, end], [0.78, end],
    [0.91, [0.30, -0.32, -0.46, 0.14, -0.32, -0.35]], [1.32, CLAYMORE_REST],
  );
  return { load, hit, stop, motion };
}

const SWINGS = {
  // Two lobes of a figure eight, then a broad return over the top on 3 → 1.
  light1: sweep(CUT1, 0.28, 0.49, LOW_LEFT,
    [-0.21, -0.13, -0.54, -1.45, 1.09, 2.56], [-0.16, -0.245, -0.57, -1.18, 1.095, 2.93]),
  light2: sweep(CUT2, 0.27, 0.49, HIGH_RIGHT,
    [0.32, -0.05, -0.54, 1.04, -1.10, -0.16], [0.30, -0.19, -0.59, 0.42, -1.12, -1.12]),
  light3: sweep(CUT3, 0.30, 0.50, CROWN,
    [0.15, 0.08, -0.55, 1.85, -0.23, -0.54], [0.32, -0.03, -0.53, 1.21, -0.65, -0.48]),
  wave: sweep(WAVE_CUT, 0.40, 0.55, CROWN,
    [0.08, 0.08, -0.54, 1.65, -0.2, -0.56], [0.29, -0.12, -0.52, 1.12, -0.38, -0.58]),
  heavyRight: sweep(HEAVY_RIGHT, 0.34, 0.52, [-0.38, -0.02, -0.61, 1.13, 1.06, -0.72],
    CROWN, [0.20, -0.05, -0.54, 1.55, -0.27, -0.64]),
  heavyLeft: sweep(HEAVY_LEFT, 0.34, 0.52, [0.39, -0.04, -0.63, 1.04, -1.01, 0.88],
    HIGH_RIGHT, [0.24, -0.12, -0.53, 1.24, 0.07, -0.52]),
  heavyUp: sweep(HEAVY_UP, 0.32, 0.51, [0.01, 0.08, -0.56, 1.76, -0.1, 1.52],
    HIGH_RIGHT, [0.32, -0.18, -0.56, 0.97, -0.46, -0.48]),
  heavyOverhead: sweep(HEAVY_OVERHEAD, 0.36, 0.49, [0.19, -0.38, -0.56, -1.15, -0.69, -0.54],
    [0.39, -0.22, -0.53, -0.38, -1.08, -1.03], [0.34, -0.10, -0.48, 0.92, -0.71, -0.76]),
  cleave: plunge(CLEAVE_CUT, 0.23, 0.38, 0.42),
};

// Whirlwind passes the eye three times. The two returns orbit above and
// below the view instead of carrying the hilt through the camera.
const whirlwind = new ClaymoreMotion(
  [0.08, poseAt(CUT3, CUT3.from)], [0.16, poseAt(CUT3, 0)],
  [0.22, poseAt(CUT3, CUT3.to)], [0.27, CROWN],
  [0.33, [0.30, 0.04, -0.56, 1.31, -1.08, -0.45]],
  [0.40, poseAt(CUT3, 0)], [0.46, poseAt(CUT3, CUT3.to)],
  [0.52, [-0.12, -0.26, -0.54, -1.22, 0.28, -1.34]],
  [0.58, [0.30, -0.25, -0.62, -0.56, -1.10, -1.69]],
  [0.65, poseAt(CUT3, 0)], [0.74, poseAt(CUT3, CUT3.to)],
  [0.88, CROWN], [1, [0.16, -0.09, -0.54, 1.37, -0.18, -0.71]], [1.32, CLAYMORE_REST],
);

// ---------------------------------------------------------------------------------------------
// Heavy two-handed thrusts (stab1..3, heavyThrust, 4-hit impale rush flurry)
// ---------------------------------------------------------------------------------------------

interface Thrust {
  readonly hilt: Vec3;
  readonly aim: Vec3;
  readonly line: Vec3;
  readonly slide: Vec3 | null;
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
  readonly next: 'stab2' | 'stab3' | 'rest' | null;
}

function unitLine(hilt: Vec3, aim: Vec3): Vec3 {
  const x = aim[0] - hilt[0];
  const y = aim[1] - hilt[1];
  const z = aim[2] - hilt[2];
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l] as const;
}

function thrustSpec(
  ms: number,
  p: {
    hilt: Vec3; aim: Vec3; slide?: Vec3 | null; arrive?: number; back: number;
    cock: number; load: number; hit: number; in: number; hold: number; out: number;
    air: number; bury: number; full: number; rip: number; shudder: number;
    wrench?: readonly [number, number] | null; lever?: readonly [number, number];
    next: 'stab2' | 'stab3' | 'rest' | null;
  },
): Thrust {
  return {
    hilt: p.hilt, aim: p.aim, line: unitLine(p.hilt, p.aim), slide: p.slide ?? null, arrive: p.arrive ?? 0, back: p.back,
    cock: p.cock / ms, load: p.load / ms, hit: p.hit / ms, in: p.in / ms, hold: p.hold / ms, out: p.out / ms,
    air: p.air, bury: p.bury, full: p.full, rip: p.rip, shudder: p.shudder,
    wrench: p.wrench ? [p.wrench[0] / ms, p.wrench[1] / ms] as const : null,
    lever: p.lever ?? [0, 0] as const,
    next: p.next,
  };
}

const T1 = thrustSpec(360, {
  hilt: [0.14, -0.10, -0.54], aim: [0, 0, -1.78], back: 0.20,
  cock: 42, load: 64, hit: 102, in: 145, hold: 200, out: 270,
  air: 0.12, bury: 0.22, full: 0.42, rip: 0.26, shudder: 0.007, next: 'stab2',
});
const T2 = thrustSpec(400, {
  hilt: [-0.16, -0.05, -0.55], aim: [0, 0, -1.80], back: 0.21,
  cock: 48, load: 72, hit: 112, in: 158, hold: 224, out: 300,
  air: 0.12, bury: 0.22, full: 0.44, rip: 0.26, shudder: 0.007, next: 'stab3',
});
const T3 = thrustSpec(480, {
  hilt: [0.06, -0.18, -0.54], aim: [0, 0, -1.82], back: 0.22,
  cock: 58, load: 88, hit: 144, in: 200, hold: 300, out: 385,
  air: 0.16, bury: 0.30, full: 0.56, rip: 0.36, shudder: 0.011,
  wrench: [220, 275], lever: [0.018, -0.024], next: 'rest',
});
const TH = thrustSpec(840, {
  hilt: [0.18, -0.18, -0.62], aim: [0, 0, -1.68], slide: [0, 0, -1], arrive: 0.22, back: 0.31,
  cock: 95, load: 125, hit: 235, in: 315, hold: 540, out: 660,
  air: 0.14, bury: 0.26, full: 0.76, rip: 0.62, shudder: 0.016,
  wrench: [360, 460], lever: [0.04, -0.055], next: 'rest',
});

const THRUSTS = { stab: T3, stab1: T1, stab2: T2, stab3: T3, heavyThrust: TH } as const;

const _stab = { peak: 0 };

function stabAlong(S: Thrust, t: number, sink: number): number {
  if (t < S.load) return -S.back;
  if (t < S.hit) {
    const u = (t - S.load) / (S.hit - S.load);
    return -S.back + (S.arrive + S.back) * u * u;
  }
  const end = S.arrive + S.bury - S.rip;
  let s = S.arrive + S.air * (1 - (1 - clamp((t - S.hit) / (S.in - S.hit))) ** 2);
  if (t > S.hold) {
    const left = 1 - clamp((t - S.hold) / (S.out - S.hold));
    s = end + (s - end) * left * left * (3 - 2 * left);
  }
  if (sink > _stab.peak) _stab.peak = sink;
  const peak = _stab.peak;
  if (peak > 0) {
    s += (S.arrive + S.bury - s) * Math.min(1, peak / S.full);
    if (sink < peak) s = end + (s - end) * (sink / peak);
  }
  return s;
}

const TIP_REACH = Math.abs(CLAYMORE_GEO.bladeRootZ) + CLAYMORE_GEO.bladeLen;

function stabPose(out: Float64Array, S: Thrust, s: number, sink: number, wrench: number): void {
  const L = S.line;
  if (S.slide) {
    const M = S.slide;
    const x = S.hilt[0] + M[0] * s;
    const y = S.hilt[1] + M[1] * s;
    const z = S.hilt[2] + M[2] * s;
    if (wrench > 0) {
      const e = TIP_REACH - sink;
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
    const e = s + TIP_REACH - sink;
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

// The first few frames of a press can turn into a tap. Carry momentum
// through that preview too, especially when entering from a heavy recovery.
const LOAD_TIME = 0.22;
function loadMotion(dir: keyof typeof LOAD_CUTS): ClaymoreMotion {
  const cut = LOAD_CUTS[dir];
  return new ClaymoreMotion([LOAD_TIME, poseAt(cut, cut.from * LOAD[dir].share)]);
}
const LOAD_IN = {
  up: loadMotion('up'), overhead: loadMotion('overhead'),
  right: loadMotion('right'), left: loadMotion('left'),
  thrust: new ClaymoreMotion([LOAD_TIME, stabAt(TH, 0)]),
};

const THRUST_NEXT: Readonly<Record<'stab2' | 'stab3' | 'rest', ArrayLike<number>>> = {
  stab2: stabAt(T2, -T2.back),
  stab3: stabAt(T3, -T3.back),
  rest: CLAYMORE_REST,
};

// 4 heavy driving thrusts for Impale Rush (`flurry`)
const FLURRY_MS = 720;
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
  const line = unitLine(hilt, aim);
  const outPose = new Float64Array(6);
  thrustPose(outPose, hilt[0], hilt[1], hilt[2], aim[0], aim[1], aim[2]);
  const backPose = new Float64Array(6);
  thrustPose(backPose, hilt[0] - line[0] * back, hilt[1] - line[1] * back, hilt[2] - line[2] * back, aim[0], aim[1], aim[2]);
  return { out: ms / FLURRY_MS, hilt, aim, line, back, outPose, backPose };
}
const FLURRY_LINES: readonly FlurryLine[] = [
  flurryLine(60, [0.17, -0.13, -0.54], [0.05, -0.04, -1.78], 0),
  flurryLine(220, [-0.17, -0.12, -0.54], [-0.06, 0.04, -1.78], 0.26),
  flurryLine(400, [0.11, -0.18, -0.53], [0.06, 0.05, -1.78], 0.26),
  flurryLine(590, [0.12, -0.12, -0.52], [0, 0, -1.80], 0.30),
];
const FLURRY = { thrust: 55 / FLURRY_MS, stick: 28 / FLURRY_MS, driveTo: 650 / FLURRY_MS, drive: 0.18 } as const;

// ---------------------------------------------------------------------------------------------
// Two-handed broadside guard, quick parry check, and heavy deflect overlay
// ---------------------------------------------------------------------------------------------

const GUARD_HOME: Pose = [0.12, -0.52, -1.28, 1.66, 0.38, -0.96];
const GUARD_CHECK: Pose = [0.11, -0.46, -1.12, 1.64, 0.42, -0.96];
const GUARD_PARRY: Pose = [-0.36, -0.38, -1.04, 0.42, -0.36, 0.72];
const GUARD_ALT: readonly Pose[] = [
  [0.16, 0.08, -0.72, 0.56, 0.98, 2.80],
  [-0.28, 0.09, -0.68, -0.80, -0.60, 2.94],
  [-0.31, -0.32, -0.94, 1.12, 0.26, 0.94],
  [0.46, -0.38, -1.08, 1.25, -0.30, -0.90],
  [-0.34, -0.18, -0.96, 1.48, -0.98, -1.16],
];

const CLAYMORE_SMEAR_STYLES = {
  light: { color: [1.18, 1.24, 1.36] as const, life: 0.055, width: 0.40, minSpeed: 5.5 },
  stab: { color: [1.22, 1.30, 1.42] as const, life: 0.048, width: 0.28, minSpeed: 3.8 },
  heavy: { color: [1.62, 1.40, 1.10] as const, life: 0.092, width: 0.62, minSpeed: 3.6 },
  heavyCharged: { color: [2.15, 1.62, 0.92] as const, life: 0.125, width: 0.78, minSpeed: 2.8 },
  special: { color: [1.38, 1.54, 1.82] as const, life: 0.088, width: 0.62, minSpeed: 4.0 },
} as const;

type ClaymoreSmearStyle = keyof typeof CLAYMORE_SMEAR_STYLES;

const BLOCK_FAN: SmearLook = { color: [1.85, 1.85, 1.75], life: 0.11, width: 0.96, bright: 1.0 };
const PARRY_FAN: SmearLook = { color: [2.5, 2.25, 1.75], life: 0.16, width: 1.0, bright: 1.35 };

const ROOT_LOCAL = new THREE.Vector3(0, 0, CLAYMORE_GEO.bladeRootZ - 0.12);
const TIP_LOCAL = new THREE.Vector3(0, 0, CLAYMORE_GEO.bladeRootZ - CLAYMORE_GEO.bladeLen * 0.97);

const smears = new WeakMap<Model, { smear: SwordSmear; clock: { t: number } }>();

export function bindClaymoreSmear(model: Model, smear: SwordSmear, clock: { t: number }): void {
  smears.set(model, { smear, clock });
}

// ---------------------------------------------------------------------------------------------
// Isolated clip & guard state
// ---------------------------------------------------------------------------------------------

const cur = new Float64Array(6);
const from = new Float64Array(6);
const previous = new Float64Array(6);
let previousDt = 0;
const tmp = new Float64Array(6);
const _hold = { move: null as Anim['swing'], p: 0 };
const _load = { dir: null as SwordLoad | null, onArc: false, thrustS: 0, tremorX: 0, tremorY: 0, glintAt: -1, glintStage: 0 };
const _fromLoad = { dir: null as SwordLoad | null, onArc: false, thrustS: 0, tremorX: 0, tremorY: 0 };
const _bite = { held: 0, since: -1 };
const _guard = {
  holding: false,
  releaseT: 0.22,
  releaseFrom: new Float64Array(CLAYMORE_REST),
  rendered: new Float64Array(CLAYMORE_REST),
  hasRendered: false,
  lastDeflectN: 0,
  deflectSeq: 0,
  deflectActive: false,
  deflectParry: false,
  deflectT: 0,
  deflectPose: new Float64Array(GUARD_HOME),
  lastModel: null as Model | null,
  lastTime: -1,
};
let _restSince = 1;
let _releaseGlint = 0;

const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _eA = new THREE.Euler(0, 0, 0, 'XYZ');
const _eB = new THREE.Euler(0, 0, 0, 'XYZ');
const _vA = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const _rootA = new THREE.Vector3();
const _tipA = new THREE.Vector3();
const _rootB = new THREE.Vector3();
const _tipB = new THREE.Vector3();
const _glintPt = new THREE.Vector3();

const _trailLook: SmearLook = { ...CLAYMORE_SMEAR_STYLES.light, bright: 0 };

function set(out: Float64Array, a: ArrayLike<number>): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]!;
}

function differsFromRest(p: ArrayLike<number>): boolean {
  for (let i = 0; i < 6; i++) if (Math.abs(p[i]! - CLAYMORE_REST[i]!) > 1e-6) return true;
  return false;
}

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

function nominal(p: number, hit: number, impact: number): number {
  const at = impact > 0 ? clamp(impact, 0.04, 0.9) : hit;
  if (Math.abs(at - hit) < 1e-4) return p;
  return p <= at ? (p / at) * hit : hit + ((p - at) / Math.max(1e-4, 1 - at)) * (1 - hit);
}

function bite(a: Anim, hit: number): number {
  if (a.impact <= 0 || a.swingP >= 1) {
    _bite.since = -1;
    return 0;
  }
  const at = clamp(a.impact, 0.04, 0.9) || hit;
  const frame = a.dt / Math.max(0.01, a.swingSeconds);
  if (a.contact < 0) {
    _bite.since = -1;
    // Allow the first frame to continue moving before easing into the rig's
    // one-frame lead over the gameplay clock. Avoid a hitch on every link.
    return frame * inOut(seg(a.swingP, 0, at)) * (1 - clamp(((a.swingP - frame - at) * a.swingSeconds) / 0.06));
  }
  if (_bite.since < 0) {
    _bite.since = a.contact;
    const off = a.swingP - at;
    _bite.held = Math.abs(off) < frame * 3 + 0.02 ? off : 0;
  }
  return _bite.held * (1 - inOut(clamp((a.contact - _bite.since) / 0.14)));
}

function poseMatrix(p: ArrayLike<number>): THREE.Matrix4 {
  _vA.set(p[0]!, p[1]!, p[2]!);
  _eA.set(p[3]!, p[4]!, p[5]!, 'XYZ');
  _qA.setFromEuler(_eA);
  return _m.compose(_vA, _qA, _one);
}

function bladeEnds(p: ArrayLike<number>, outR: THREE.Vector3, outT: THREE.Vector3): void {
  const m = poseMatrix(p);
  outR.copy(ROOT_LOCAL).applyMatrix4(m);
  outT.copy(TIP_LOCAL).applyMatrix4(m);
}

function glintAt(a: Anim, pose: ArrayLike<number>, frac: number, size = 0.14, ms = 60): void {
  const bound = a.model ? smears.get(a.model) : undefined;
  if (!bound) return;
  if (!bound.smear.group.parent && a.model?.root.parent) a.model.root.parent.add(bound.smear.group);
  _glintPt.set(0, 0, CLAYMORE_GEO.bladeRootZ - clamp(frac) * CLAYMORE_GEO.bladeLen).applyMatrix4(poseMatrix(pose));
  bound.clock.t = a.time - 0.008;
  bound.smear.glint(_glintPt, size, ms);
  bound.clock.t = a.time;
}

// One-handed flourish. The grip tosses up and away from the palm. The right
// wrist follows the catch path underneath it, never the blade's full turn.
const flip = new ClaymoreMotion(
  [0.13, [0.29, -0.31, -0.52, 0.89, 0.31, -0.86]],
  [CLAYMORE_FLIP.release, [0.24, -0.22, -0.60, 1.23, 0.11, -1.05]],
  [0.35, [0.22, -0.17, -0.62, 1.30, -0.06, -1.24]],
  [0.54, [0.17, -0.22, -0.58, 1.32, -0.15, -1.21]],
  [CLAYMORE_FLIP.catch, [0.23, -0.16, -0.63, 1.24, 0.08, -1.03]],
  [0.80, [0.27, -0.28, -0.55, 0.84, 0.23, -0.87]],
  [0.90, [0.24, -0.23, -0.49, 1.04, 0.12, -0.64]],
  [1, CLAYMORE_REST],
);
const flipAxis = new THREE.Vector3(0.12, 0.08, 1).normalize();
const palm = new THREE.Vector3(...CLAYMORE_GEO.palmR);
const wrist = new THREE.Vector3();
const wristQ = new THREE.Quaternion();
const spinQ = new THREE.Quaternion();
let offGrip = 0;
let returnWeight = 0;
let openRight = 0;

function flipPose(a: Anim, p: number): number {
  const f = CLAYMORE_FLIP;
  flip.sample(cur, p);
  offGrip = hold(p, 0.015, 0.18, 0.77, 0.97);
  const u = seg(p, f.release, f.catch);
  if (u <= 0 || u >= 1) return 0;

  const arc = 4 * u * (1 - u);
  const turn = 0.72 * u + 0.28 * inOut(u);
  _qA.setFromEuler(_eA.set(cur[3]!, cur[4]!, cur[5]!));
  _vA.fromArray(cur);
  const grip = a.model?.sockets.gripR;
  if (grip) {
    wrist.copy(grip.position).applyQuaternion(_qA).add(_vA);
    wristQ.multiplyQuaternions(_qA, grip.quaternion);
  }
  _vA.add(_tipA.copy(palm).applyQuaternion(_qA));
  _qA.premultiply(spinQ.setFromAxisAngle(flipAxis, -Math.PI * 2 * turn));
  _vA.sub(_tipA.copy(palm).applyQuaternion(_qA));
  cur[0] = _vA.x + 0.065 * arc;
  cur[1] = _vA.y + 0.23 * arc;
  cur[2] = _vA.z - 0.16 * arc;
  _eA.setFromQuaternion(_qA);
  cur[3] = _eA.x;
  cur[4] = _eA.y;
  cur[5] = _eA.z;
  return arc;
}

function flipHands(a: Anim, airborne: number): void {
  const flipping = a.swing === 'claymoreFlip';
  if (flipping) {
    openRight = Math.min(1, airborne * 2.6);
    returnWeight = offGrip > 0 ? 1 : 0;
  } else {
    const available = a.impact > 0 ? a.impact * a.swingSeconds : 0.1;
    returnWeight = Math.max(0, returnWeight - a.dt / Math.min(0.075, available * 0.8));
  }
  const release = offGrip * inOut(returnWeight);
  if (release > 0) {
    a.left.to('chestL', release).shape(HANDS.relaxed, release);
    a.left.nudge.set(-0.045, 0.015, -0.13).multiplyScalar(release);
  }
  const socket = a.model?.sockets.flipR;
  if (socket && openRight > 0 && returnWeight > 0) {
    _qA.setFromEuler(_eA.set(cur[3]!, cur[4]!, cur[5]!)).invert();
    socket.position.copy(wrist).sub(_vA.fromArray(cur)).applyQuaternion(_qA);
    socket.quaternion.multiplyQuaternions(_qA, wristQ);
    a.right.to('flipR', inOut(returnWeight)).shape(HANDS.open, 0.9 * openRight * inOut(returnWeight));
    a.right.fingerRate = 46;
  }
}

export function resetClaymoreClip(): void {
  set(cur, CLAYMORE_REST);
  set(from, CLAYMORE_REST);
  previousDt = 0;
  offGrip = returnWeight = openRight = 0;
  _bite.since = -1;
  _hold.move = null;
  _hold.p = 0;
  _stab.peak = 0;
  _load.dir = null;
  _load.onArc = false;
  _load.glintAt = -1;
  _load.glintStage = 0;
  _fromLoad.dir = null;
  _fromLoad.onArc = false;
  _restSince = 1;
  _releaseGlint = 0;
  _guard.holding = false;
  _guard.releaseT = 0.22;
  _guard.hasRendered = false;
  _guard.deflectActive = false;
  _guard.deflectSeq = 0;
}

export function claymoreClip(a: Anim, smear: SwordSmear, clock: { t: number }): void {
  if (a.model !== _guard.lastModel || (_guard.lastTime >= 0 && a.time < _guard.lastTime - 1e-6)) {
    resetClaymoreClip();
    _guard.lastModel = a.model;
    _guard.lastDeflectN = a.deflect.n;
  }
  _guard.lastTime = a.time;
  clock.t = a.time;

  const move = a.swing;
  const loadSwitched = move === 'load' && a.load !== _load.dir;
  if (move !== _hold.move || a.swingP < _hold.p || loadSwitched) {
    if (_hold.move === 'load' && move !== 'load') {
      _fromLoad.dir = _load.dir;
      _fromLoad.onArc = _load.onArc;
      _fromLoad.thrustS = _load.thrustS;
      _fromLoad.tremorX = _load.tremorX;
      _fromLoad.tremorY = _load.tremorY;
    } else if (move !== 'load') {
      _fromLoad.dir = null;
      _fromLoad.onArc = false;
    }
    from.set(cur);
    _bite.since = -1;
    if (move === 'spin') whirlwind.begin(from, previous, previousDt, a.swingSeconds);
    if (move === 'claymoreFlip') flip.begin(from, previous, previousDt, a.swingSeconds);
    if (move === 'load' && a.load) LOAD_IN[a.load].begin(from, previous, previousDt, 1);
    if (move && move in SWINGS) {
      SWINGS[move as keyof typeof SWINGS].motion.begin(from, previous, previousDt, a.swingSeconds);
    }
    _hold.move = move;
    _stab.peak = 0;
    _releaseGlint = 0;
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
      if (move === null) _restSince = _fromLoad.dir !== null ? 0 : 1;
    }
  }
  if (a.dt > 0) {
    previous.set(cur);
    previousDt = a.dt;
  }
  _hold.p = a.swingP;
  const p = a.swingP;
  const back = move && move !== 'windup' && move !== 'load' && p > 1 ? clamp((p - 1) / Math.max(0.01, a.recover / Math.max(0.01, a.swingSeconds))) : 0;
  let heat = 0;
  let airborne = 0;
  let smearBright = 0;
  let smearStyle: ClaymoreSmearStyle = 'light';

  if (
    move === 'light1' || move === 'light2' || move === 'light3' || move === 'wave' || move === 'cleave'
    || move === 'heavyUp' || move === 'heavyOverhead' || move === 'heavyLeft' || move === 'heavyRight'
  ) {
    const sw = SWINGS[move];
    const isHeavy = move === 'heavyUp' || move === 'heavyOverhead' || move === 'heavyLeft' || move === 'heavyRight';
    const isLight = move === 'light1' || move === 'light2' || move === 'light3';
    const charged = isHeavy && a.heavyCharge >= 0.85;
    smearStyle = isHeavy ? (charged ? 'heavyCharged' : 'heavy') : isLight ? 'light' : 'special';
    const t = nominal(clamp(p - bite(a, sw.hit)), sw.hit, a.impact);
    sw.motion.sample(cur, t + 0.32 * back);
    if (isHeavy && a.heavyCharge > 0 && t > sw.hit) {
      // A charged release carries farther around the same plane after contact.
      const drive = a.heavyCharge * hold(t, sw.hit, sw.stop, sw.stop + 0.025, 0.76);
      cur[0] = cur[0]! + 0.055 * drive * (move === 'heavyLeft' ? 1 : move === 'heavyRight' ? -1 : 0);
      cur[1] = cur[1]! + 0.06 * drive * (move === 'heavyUp' ? 1 : move === 'heavyOverhead' ? -1 : 0);
      _qA.setFromEuler(_eA.set(cur[3]!, cur[4]!, cur[5]!));
      _eA.setFromQuaternion(_qA.multiply(_qB.setFromAxisAngle(_vA.set(1, 0, 0), -0.30 * drive)));
      cur[3] = _eA.x;
      cur[4] = _eA.y;
      cur[5] = _eA.z;
    }
    // Let the short ribbon trace the turn as it accelerates, fading on the slower arc.
    if (t > sw.stop && t < 1 && move !== 'cleave') {
      smearStyle = 'light';
      smearBright = 0.24 * (1 - seg(t, 0.68, 0.94));
    }
    if (p <= 1 && t >= sw.load && t <= sw.stop) {
      smearBright = isHeavy ? (charged ? 1.0 : 0.8) : isLight ? 0.65 : 0.78;
    }
    if (isLight) {
      if (p <= 1 && t >= sw.load && t <= sw.stop) heat = 0.14;
    } else if (isHeavy) {
      if (t >= sw.load && t <= sw.hit) heat = charged ? 1.0 : 0.55;
      if (charged && p <= 1 && t >= sw.load && _releaseGlint < 2) {
        if (_releaseGlint < 1) {
          glintAt(a, cur, 0.55, 0.16, 65);
          _releaseGlint = 1;
        }
        if (_releaseGlint < 2 && t >= sw.load + (sw.hit - sw.load) * 0.45) {
          glintAt(a, cur, 0.94, 0.18, 70);
          _releaseGlint = 2;
        }
      }
      if (move === 'heavyOverhead' && t > sw.stop && t < 0.55 && back <= 0) {
        const since = (t - sw.stop) * a.swingSeconds;
        const shudder = Math.exp(-since * 15) * (1 - seg(t, 0.48, 0.55)) * 0.022;
        cur[1] = cur[1]! + Math.sin(since * 120) * shudder;
        cur[3] = cur[3]! + Math.sin(since * 105) * shudder * 1.5;
      }
    } else if (move === 'cleave') {
      if (t > sw.stop && t < 0.72 && back <= 0) {
        const since = (t - sw.stop) * a.swingSeconds;
        const shudder = Math.exp(-since * 14) * (1 - seg(t, 0.58, 0.68)) * 0.024;
        cur[1] = cur[1]! + Math.sin(since * 115) * shudder;
        cur[3] = cur[3]! + Math.sin(since * 98) * shudder * 1.6;
      }
    } else if (move === 'wave') {
      heat = t < sw.load ? t / sw.load : t < sw.hit ? 1 : 1 - seg(t, sw.hit, 0.85);
    }
  } else if (move === 'claymoreFlip') {
    airborne = flipPose(a, p);
    smearBright = 0.42 * airborne;
    if (p >= CLAYMORE_FLIP.catch && _releaseGlint === 0) {
      glintAt(a, cur, 0.22, 0.14, 85);
      _releaseGlint = 1;
    }
  } else if (move === 'load' && a.load) {
    const T = p * a.swingSeconds;
    const dir = a.load;
    _load.onArc = T >= LOAD_TIME;
    if (!_load.onArc) {
      LOAD_IN[dir].sample(cur, T);
      const arc = Math.sin(Math.PI * T / LOAD_TIME) ** 2;
      cur[1] = cur[1]! + 0.045 * arc;
      cur[2] = cur[2]! - 0.04 * arc;
    } else {
      const creepU = outQuad(seg(T, LOAD_TIME, 1));
      const tremW = seg(T, 0.45, 1.1);
      if (dir === 'thrust') {
        const s = -LOAD.thrust.creep * creepU;
        _load.thrustS = s;
        const tx = tremW * 0.0024 * Math.sin(2 * Math.PI * 7.5 * T);
        const ty = tremW * 0.0020 * Math.cos(2 * Math.PI * 9.5 * T);
        _load.tremorX = tx;
        _load.tremorY = ty;
        const L = TH.line;
        const M = TH.slide ?? L;
        const hx = TH.hilt[0] + M[0] * s;
        const hy = TH.hilt[1] + M[1] * s;
        const hz = TH.hilt[2] + M[2] * s;
        thrustPose(cur, hx + tx, hy + ty, hz, hx + L[0] * TIP_REACH, hy + L[1] * TIP_REACH, hz + L[2] * TIP_REACH);
      } else {
        const cut = LOAD_CUTS[dir];
        const spec = LOAD[dir];
        const trem = tremW * (0.35 * DEG * Math.sin(2 * Math.PI * 7.5 * T) + 0.16 * DEG * Math.sin(2 * Math.PI * 12.2 * T));
        cutPose(cur, cut, cut.from * (spec.share + spec.creep * creepU) + trem);
      }
    }
    heat = 0.30 * a.charge;
    if (_load.glintAt < 0 && a.charge >= 1) _load.glintAt = T;
    if (_load.glintAt >= 0 && _load.glintStage < 4) {
      const since = T - _load.glintAt;
      if (_load.glintStage < 1) { glintAt(a, cur, 0.30); _load.glintStage = 1; }
      if (_load.glintStage < 2 && since >= 0.030) { glintAt(a, cur, 0.52); _load.glintStage = 2; }
      if (_load.glintStage < 3 && since >= 0.060) { glintAt(a, cur, 0.74); _load.glintStage = 3; }
      if (_load.glintStage < 4 && since >= 0.090) { glintAt(a, cur, 0.95, 0.16, 70); _load.glintStage = 4; }
    }
  } else if (move === 'windup') {
    if (a.charge > 0) {
      _guard.holding = true;
      const tRaise = a.swingP * a.swingSeconds;
      if (tRaise < 0.20) {
        slerpPose(cur, from, GUARD_HOME, outCubic(clamp(tRaise / 0.20)));
      } else {
        set(cur, GUARD_HOME);
        const phase = ((tRaise - 0.20) / 3.4) * Math.PI * 2;
        cur[1] = cur[1]! + Math.sin(phase) * 0.0024;
        cur[3] = cur[3]! + Math.sin(phase) * 0.0032;
      }
    } else {
      if (_guard.holding) {
        _guard.holding = false;
        _guard.releaseT = 0;
        _guard.releaseFrom.set(_guard.hasRendered ? _guard.rendered : cur);
        _guard.deflectActive = false;
      }
      _guard.releaseT += a.dt;
      slerpPose(cur, _guard.releaseFrom, CLAYMORE_REST, inOut(clamp(_guard.releaseT / 0.22)));
    }
  } else if (move === 'parryWhiff') {
    const c = clamp(p);
    if (c < 0.26) slerpPose(cur, from, GUARD_CHECK, outCubic(c / 0.26));
    else if (c < 0.52) set(cur, GUARD_CHECK);
    else slerpPose(cur, GUARD_CHECK, CLAYMORE_REST, inOut((c - 0.52) / 0.48));
  } else if (move === 'stab' || move === 'stab1' || move === 'stab2' || move === 'stab3' || move === 'heavyThrust') {
    const S = THRUSTS[move];
    const isHeavy = move === 'heavyThrust';
    const charged = isHeavy && a.heavyCharge >= 0.85;
    smearStyle = isHeavy ? (charged ? 'heavyCharged' : 'heavy') : 'stab';
    const c = clamp(p);
    const t = nominal(c, S.hit, a.impact);
    if (t < S.cock) {
      if (isHeavy && _fromLoad.dir === 'thrust' && _fromLoad.onArc) {
        const u = inOut(t / S.cock);
        const along = _fromLoad.thrustS + (-S.back - _fromLoad.thrustS) * u;
        const L = S.line;
        const M = S.slide ?? L;
        const hx = S.hilt[0] + M[0] * along;
        const hy = S.hilt[1] + M[1] * along;
        const hz = S.hilt[2] + M[2] * along;
        thrustPose(cur, hx + _fromLoad.tremorX * (1 - u), hy + _fromLoad.tremorY * (1 - u), hz, hx + L[0] * TIP_REACH, hy + L[1] * TIP_REACH, hz + L[2] * TIP_REACH);
      } else {
        stabPose(tmp, S, -S.back, 0, 0);
        slerpPose(cur, from, tmp, outCubic(t / S.cock));
      }
    } else {
      const along = stabAlong(S, t, a.sink);
      const wrench = S.wrench && _stab.peak > 0 ? inOut(seg(t, S.wrench[0], S.wrench[1])) * clamp(a.sink / Math.max(_stab.peak, 0.35)) : 0;
      stabPose(cur, S, along, a.sink, wrench);
      if (S.next !== null && t > S.out) carryPose(cur, cur, THRUST_NEXT[S.next], inOut((t - S.out) / (1 - S.out)), -0.07, 0.04, 0.08);
    }
    if (p <= 1 && t >= S.load && t <= S.in) smearBright = isHeavy ? (charged ? 0.72 : 0.52) : 0.42;
    if (isHeavy && t >= S.load && t <= S.hit) heat = charged ? 0.95 : 0.52;
    if (t >= S.in && t < S.hold && back <= 0) {
      const since = (t - S.in) * a.swingSeconds;
      const amp = Math.exp(-since * 22) * S.shudder;
      cur[0] = cur[0]! + Math.sin(since * 140) * amp;
      cur[1] = cur[1]! + Math.cos(since * 118) * amp * 0.8;
    }
    if (back > 0) slerpPose(cur, cur, CLAYMORE_REST, inOut(back));
  } else if (move === 'flurry') {
    smearStyle = 'special';
    const F = FLURRY;
    const c = clamp(p);
    const lines = FLURRY_LINES;
    let j = 0;
    while (j < lines.length - 1 && c >= lines[j + 1]!.out - F.thrust) j++;
    const L = lines[j]!;
    if (j === 0 && c < L.out) {
      slerpPose(cur, from, L.outPose, outCubic(c / L.out));
      if (p <= 1) smearBright = 0.45;
    } else if (j === lines.length - 1) {
      if (c < L.out) {
        const u = clamp((c - (L.out - F.thrust)) / F.thrust);
        const s = -L.back * (1 - u * u);
        thrustPose(cur, L.hilt[0] + L.line[0] * s, L.hilt[1] + L.line[1] * s, L.hilt[2] + L.line[2] * s, L.aim[0], L.aim[1], L.aim[2]);
        if (p <= 1) smearBright = 0.48;
      } else {
        if (a.sink > _stab.peak) _stab.peak = a.sink;
        let s = F.drive * outCubic(clamp((c - L.out) / (F.driveTo - L.out)));
        if (_stab.peak > 0 && a.sink < _stab.peak) s -= _stab.peak - a.sink;
        thrustPose(cur, L.hilt[0] + L.line[0] * s, L.hilt[1] + L.line[1] * s, L.hilt[2] + L.line[2] * s, L.aim[0], L.aim[1], L.aim[2]);
      }
    } else if (c <= L.out) {
      const u = clamp((c - (L.out - F.thrust)) / F.thrust);
      const s = -L.back * (1 - u * u);
      thrustPose(cur, L.hilt[0] + L.line[0] * s, L.hilt[1] + L.line[1] * s, L.hilt[2] + L.line[2] * s, L.aim[0], L.aim[1], L.aim[2]);
      if (p <= 1) smearBright = 0.45;
    } else if (c <= L.out + F.stick) {
      set(cur, L.outPose);
    } else {
      const next = lines[j + 1]!;
      const start = L.out + F.stick;
      const end = next.out - F.thrust;
      carryPose(cur, L.outPose, next.backPose, inOut(clamp((c - start) / (end - start))), -0.05, 0.03, 0.08);
    }
    if (back > 0.55) slerpPose(cur, cur, CLAYMORE_REST, inOut((back - 0.55) / 0.45));
  } else if (move === 'spin') {
    smearStyle = 'special';
    const t = nominal(clamp(p - bite(a, 0.16)), 0.16, a.impact);
    whirlwind.sample(cur, t + 0.32 * back);
    smearBright = 0.78 * hold(t, 0.04, 0.10, 0.74, 0.90);
    heat = 0.55 * (1 - seg(p, 0.55, 1));
  } else if (_restSince < 0.22 && differsFromRest(from)) {
    _restSince += a.dt;
    slerpPose(cur, from, CLAYMORE_REST, inOut(clamp(_restSince / 0.22)));
  } else {
    set(cur, CLAYMORE_REST);
  }

  // Heavy shudder on armor/wall/machine impact.
  if (a.contact >= 0 && a.contactKind === 'hard' && a.contact < 0.22) {
    const s = Math.exp(-a.contact * 18) * 0.028;
    cur[0] = cur[0]! + Math.sin(a.contact * 140) * s;
    cur[1] = cur[1]! + Math.cos(a.contact * 120) * s * 0.75;
    cur[3] = cur[3]! + Math.sin(a.contact * 130) * s * 1.6;
  }

  // Heavy deflect / parry snap overlay.
  if (a.deflect.n !== _guard.lastDeflectN) {
    _guard.lastDeflectN = a.deflect.n;
    _guard.deflectSeq++;
    _guard.deflectActive = true;
    _guard.deflectParry = a.deflect.parry;
    _guard.deflectT = 0;
    const prevPose = _guard.hasRendered ? _guard.rendered : GUARD_HOME;
    const target = a.deflect.parry ? GUARD_PARRY : GUARD_ALT[_guard.deflectSeq % GUARD_ALT.length]!;
    set(_guard.deflectPose, target);
    bladeEnds(prevPose, _rootA, _tipA);
    bladeEnds(target, _rootB, _tipB);
    smear.fan(_rootA, _tipA, _rootB, _tipB, a.deflect.parry ? PARRY_FAN : BLOCK_FAN);
    if (a.deflect.parry) {
      _glintPt.set(a.deflect.x, a.deflect.y, Math.min(-0.28, a.deflect.z));
      clock.t = a.time - 0.014;
      smear.glint(_glintPt, 0.34, 150);
      clock.t = a.time;
    }
  } else if (_guard.deflectActive) {
    _guard.deflectT += a.dt;
  }
  if (move !== null && move !== 'windup' && move !== 'parryWhiff') _guard.deflectActive = false;
  if (_guard.deflectActive) {
    const holdS = _guard.deflectParry ? 0.14 : 0.11;
    const totalS = _guard.deflectParry ? 0.34 : 0.28;
    if (_guard.deflectT <= holdS) {
      set(cur, _guard.deflectPose);
      const decay = 1 - clamp(_guard.deflectT / holdS);
      const ring = Math.sin(_guard.deflectT * 30 * Math.PI * 2) * (1.3 * DEG) * decay;
      cur[3] = cur[3]! + ring;
      cur[4] = cur[4]! + ring * 0.7;
    } else if (_guard.deflectT < totalS) {
      slerpPose(cur, _guard.deflectPose, cur, inOut(clamp((_guard.deflectT - holdS) / (totalS - holdS))));
    } else {
      _guard.deflectActive = false;
    }
  }
  if (move === 'claymoreFlip' || returnWeight > 0) flipHands(a, airborne);
  _guard.rendered.set(cur);
  _guard.hasRendered = true;

  // Update Claymore's own smear look.
  const preset = CLAYMORE_SMEAR_STYLES[smearStyle];
  _trailLook.color = preset.color;
  _trailLook.life = preset.life;
  _trailLook.width = preset.width;
  _trailLook.minSpeed = preset.minSpeed;
  _trailLook.bright = smearBright;
  const wetContact = a.contact >= 0 && (a.contactKind === 'flesh' || a.contactKind === 'kill');
  _trailLook.blood = move === 'claymoreFlip' ? a.flipBlood : wetContact ? 1 : 0;
  smear.follow(_trailLook);

  a.bladeHeat = Math.max(heat, damp(a.bladeHeat, 0, 2.2, a.dt));

  // Heavy two-handed draw heave from right shoulder into guard.
  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    cur[0] = cur[0]! + k * 0.14;
    cur[1] = cur[1]! - k * 0.16;
    cur[3] = cur[3]! - k * 0.65;
    cur[5] = cur[5]! - k * 1.45;
  }

  a.gunP.x += cur[0]! - CLAYMORE_REST[0];
  a.gunP.y += cur[1]! - CLAYMORE_REST[1];
  a.gunP.z += cur[2]! - CLAYMORE_REST[2];
  a.gunR.x += cur[3]! - CLAYMORE_REST[3];
  a.gunR.y += cur[4]! - CLAYMORE_REST[4];
  a.gunR.z += cur[5]! - CLAYMORE_REST[5];
}

/** The Claymore's pose (position, Euler X, Y, Z) as the clip last left it, before the rig's sway. */
export function claymorePose(): Float64Array {
  return cur;
}
