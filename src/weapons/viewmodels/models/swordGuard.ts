/**
 * The katana's guard stance (right click held past the stab, `windup` in the rig) and anime-style bullet deflects
 * (`a.deflect` from `Rig.deflect`, with fallback for the legacy `a.parry` from `Rig.swing('block')`).
 *
 * Seven whole-arm guard positions (HOME, HIGH, HANGING, LOW, LEFT, RIGHT, CROSS) move both hands together on the hilt
 * across the screen on each deflected shot: one-frame snap to the guard covering the cut point, white fan across the
 * jump, 90 ms dead-still hold with a 40 Hz ring, quick 2-frame edge-leading swipe on every third block, and a smooth
 * slow-fast-slow return to HOME (~225 ms after the last shot). Parry sweeps a 150-degree golden arc starting from
 * whichever position the arms are currently in.
 *
 * Poses are the sword's position in view space (metres: +X right, +Y up, -Z ahead), then Euler XYZ radians,
 * matching swordClip.ts. Visual smears (deflect fans and glints) use SwordSmear strictly through its public API.
 */
import * as THREE from 'three';
import { clamp } from '../../../core/math';
import { inOut, outCubic } from '../curves';
import type { Anim } from '../def';
import type { Model } from '../kit/model';
import { CUT } from '../../melee/deflect';
import type { SmearLook, SwordSmear } from './swordSmear';

type Pose = readonly [number, number, number, number, number, number];

export type GuardId = 'home' | 'high' | 'hanging' | 'low' | 'left' | 'right' | 'cross';

const DEG2RAD = Math.PI / 180;

/**
 * 1. HOME (held stance when nothing hits it): guard ~(53, 78), tip ~(37, 15), blade leaning ~23 deg left of upright,
 * flat toward the eye so the temper line shows, edge away, passing ~4.5% left of the crosshair.
 */
export const COCK: Pose = [0.109, -0.476, -1.21, 1.69, 0.406, -1.02];

/** Reference parry end pose (hilt at (-0.34, -0.36, -0.98), tip aimed into crosshair, both shoulder caps off-screen). */
export const PARRY: Pose = [-0.34, -0.36, -0.98, 0.437, -0.381, 0.72];

/** Quick-tap parry check pose (parryWhiff): HOME guard angle, nearer and lower, flat to the eye covering crosshair's left. */
export const CHECK: Pose = [0.10, -0.42, -1.05, 1.66, 0.43, -1.02];

/**
 * The seven whole-arm guard positions. Both hands stay locked to `gripR`/`gripL` on the hilt; moving the hilt drives
 * the full arm IK into distinct high, hanging, low, left, right, cross, and home guards.
 */
export const GUARD_POSITIONS: Readonly<Record<GuardId, Pose>> = {
  /** 1. HOME: centred guard, hilt (53, 78), tip (37, 15). */
  home: COCK,
  /** 2. HIGH: hands raised overhead (55, 34), blade nearly level across top, edge up, tip (15, 22). */
  high: [0.157, 0.094, -0.65, 0.547, 1.018, 2.84],
  /** 3. HANGING: hands high-left (34, 44), blade hanging down across body, edge facing out, tip (66, 88). */
  hanging: [-0.26, 0.111, -0.619, -0.821, -0.641, 2.983],
  /** 4. LOW: hands dropped low-left (42, 93), blade angled down-right across bottom, tip (85, 78). */
  low: [-0.245, -0.468, -0.936, 0.42, -1.334, 0.109],
  /** 5. LEFT: hands pulled across to left (30, 70), blade upright on left, tip (24, 10). */
  left: [-0.296, -0.302, -0.875, 1.141, 0.274, 0.971],
  /** 6. RIGHT: hands out right (76, 72), blade upright leaning out, tip (84, 12). */
  right: [0.445, -0.355, -1.009, 1.273, -0.314, -0.927],
  /** 7. CROSS: hands left of centre (36, 60), blade rising diagonally to upper right, tip (82, 18). */
  cross: [-0.322, -0.159, -0.906, 1.506, -1.028, -1.187],
};

interface GuardMeta {
  readonly id: GuardId;
  /** Approximate guard (tsuba) screen position (across %, down %) at 1440x900 for hilt-travel scoring. */
  readonly hilt: readonly [number, number];
  /** -1 = left-side hilt, +1 = centre/right-side hilt (used to prefer swapping sides). */
  readonly side: -1 | 1;
  /** Edge-leading swipe rotation (radians around local +X, negative turns -Z toward -Y edge) and hilt drive (m). */
  readonly swipeRad: number;
  readonly swipeDrive: number;
}

const GUARD_META: Readonly<Record<GuardId, GuardMeta>> = {
  home: { id: 'home', hilt: [53, 78], side: 1, swipeRad: 50 * DEG2RAD, swipeDrive: 0.08 },
  high: { id: 'high', hilt: [55, 34], side: 1, swipeRad: 24 * DEG2RAD, swipeDrive: 0.015 },
  hanging: { id: 'hanging', hilt: [34, 44], side: -1, swipeRad: 38 * DEG2RAD, swipeDrive: 0.0 },
  low: { id: 'low', hilt: [42, 93], side: -1, swipeRad: 28 * DEG2RAD, swipeDrive: 0.04 },
  left: { id: 'left', hilt: [30, 70], side: -1, swipeRad: 48 * DEG2RAD, swipeDrive: 0.08 },
  right: { id: 'right', hilt: [76, 72], side: 1, swipeRad: 46 * DEG2RAD, swipeDrive: 0.08 },
  cross: { id: 'cross', hilt: [36, 60], side: -1, swipeRad: 34 * DEG2RAD, swipeDrive: 0.0 },
};

const ALL_GUARDS: readonly GuardId[] = ['home', 'high', 'hanging', 'low', 'left', 'right', 'cross'];

/** Raise timing: 0..100 ms into 3-degree overshoot, 100..140 ms settle into stance with glint; 160 ms release. */
const RAISE_OVER_S = 0.10;
const RAISE_TOTAL_S = 0.14;
const RELEASE_S = 0.16;
const OVERSHOOT_RAD = 3 * DEG2RAD;
const BREATH_PERIOD = 3.0;

/** Block timing: frame-0 snap, 90 ms dead-still hold + ring, 135 ms slow-fast-slow return (back at HOME by 225 ms). */
const BLOCK_HOLD_S = 0.090;
const BLOCK_RETURN_S = 0.135;
const BLOCK_TOTAL_S = BLOCK_HOLD_S + BLOCK_RETURN_S;

/** Every-3rd-block swipe timing: frame-0 snap, 32 ms (2 frames) edge-leading cut, 84 ms hold, 134 ms return. */
const SWIPE_DUR_S = 0.032;
const SWIPE_HOLD_S = 0.084;
const SWIPE_RETURN_S = 0.134;
const SWIPE_TOTAL_S = SWIPE_DUR_S + SWIPE_HOLD_S + SWIPE_RETURN_S;

/** Parry timing: instant frame-0 snap, 120 ms hold + ring, 160 ms return (back at HOME by 280 ms). */
const PARRY_HOLD_S = 0.12;
const PARRY_TOTAL_S = 0.28;

/** Quick-tap parry whiff timing (shares of 220 ms): 0..50 up to CHECK, 50..110 dead still (glint at 50 & 66), 110..220 return. */
const WHIFF_UP = 50 / 220;
const WHIFF_GLINT2 = 66 / 220;
const WHIFF_HOLD = 110 / 220;

/** 40 Hz blade ring at 1 degree amplitude, dying away during hold. */
const RING_OMEGA = 40 * Math.PI * 2;
const RING_AMP = 1.0 * DEG2RAD;

/** Deflect fan looks (exact spec colours and lifetimes). */
const BLOCK_FAN: SmearLook = { color: [1.8, 1.8, 1.7], life: 0.09, width: 0.96, bright: 1.0 };
const WHIFF_FAN: SmearLook = { color: [1.8, 1.8, 1.7], life: 0.09, width: 0.96, bright: 0.5 };
const SWIPE_FAN: SmearLook = { color: [2.0, 2.0, 1.9], life: 0.09, width: 1.0, bright: 1.15 };
const PARRY_FAN_TAIL: SmearLook = { color: [2.4, 2.2, 1.8], life: 0.14, width: 1.0, bright: 0.45 };
const PARRY_FAN_MID: SmearLook = { color: [2.4, 2.2, 1.8], life: 0.14, width: 1.0, bright: 0.85 };
const PARRY_FAN_EDGE: SmearLook = { color: [2.4, 2.2, 1.8], life: 0.14, width: 1.0, bright: 1.35 };

/** Steel & energy blade geometry constants matching sword.ts (for view-space fan/glint positions). */
const GUARD_Z = -0.112;
const BLADE_LEN = 0.86;
const sori = (s: number) => 0.03 * s * s;
const ROOT_LOCAL = new THREE.Vector3(0, sori(0.1), GUARD_Z - 0.008 - 0.1);
const TIP_LOCAL = new THREE.Vector3(0, sori(BLADE_LEN * 0.97), GUARD_Z - 0.008 - BLADE_LEN * 0.97);
const BLADE_REACH = TIP_LOCAL.length();

// Pre-allocated scratch math objects (zero hot-path allocations).
const _q = new THREE.Quaternion();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qStep = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'XYZ');
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const _xAxis = new THREE.Vector3(1, 0, 0);
const _pos = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _hilt = new THREE.Vector3();
const _prevHilt = new THREE.Vector3();
const _arcHilt = new THREE.Vector3();
const _cutP = new THREE.Vector3();
const _tipTarget = new THREE.Vector3();
const _rootA = new THREE.Vector3();
const _tipA = new THREE.Vector3();
const _rootM = new THREE.Vector3();
const _tipM = new THREE.Vector3();
const _rootB = new THREE.Vector3();
const _tipB = new THREE.Vector3();
const _dirA = new THREE.Vector3();
const _dirB = new THREE.Vector3();
const _glintPt = new THREE.Vector3();
const _overshoot = new Float64Array(6);
const _tempPose = new Float64Array(6);
const _midPose = new Float64Array(6);

/**
 * The sword's one SwordSmear (made in sword.ts, which also draws the blade's trail with it) and its clock, per model. The
 * guard's fans and glints go through it, so they share its scene hook: every buffer is written before three.js uploads
 * it, with no one-frame lag.
 */
const smears = new WeakMap<Model, { smear: SwordSmear; clock: { t: number } }>();
let smearModel: Model | null = null;
let guardSmear: SwordSmear | null = null;
let smearClock = { t: 0 };

/** Hands the guard the sword's own smear and its clock (sword.ts, once per model). */
export function bindGuardSmear(model: Model, smear: SwordSmear, clock: { t: number }): void {
  smears.set(model, { smear, clock });
}

/** Guard & deflect animation state (reset automatically on model swap or time rewind). */
let lastTime = -1;
let holding = false;
let lastRaiseP = 0;
let glintStage = 0;
let releaseT = RELEASE_S;
const releaseFrom = new Float64Array(6);
const renderedPose = new Float64Array(COCK);
let hasRendered = false;

let whiffP = -1;
let whiffFanDone = false;
let whiffGlint = 0;

let lastDeflectN = 0;
let lastParry = -1;
let deflectSeq = 0;
let currentGuard: GuardId = 'home';
const lastUsedSeq: Record<GuardId, number> = {
  home: 0, high: -10, hanging: -10, low: -10, left: -10, right: -10, cross: -10,
};

let deflectActive = false;
let deflectParry = false;
let deflectSwipe = false;
let swipeFanEmitted = false;
let deflectT = 0;
const deflectPose = new Float64Array(6);
const swipeEndPose = new Float64Array(6);
const swipeCutP = new THREE.Vector3();

/** Returns the active guard position id (useful for diagnostics and tests). */
export function getActiveGuardId(): GuardId {
  return currentGuard;
}

/** Returns whether the Instinct guard (`windup`) is currently holding (false during `parryWhiff`). */
export function isGuardHolding(): boolean {
  return holding;
}

function resetState(a: Anim): void {
  holding = false;
  lastRaiseP = 0;
  glintStage = 0;
  releaseT = RELEASE_S;
  hasRendered = false;
  whiffP = -1;
  whiffFanDone = false;
  whiffGlint = 0;
  lastDeflectN = a.deflect.n;
  lastParry = a.parry;
  deflectSeq = 0;
  currentGuard = 'home';
  for (const id of ALL_GUARDS) lastUsedSeq[id] = id === 'home' ? 0 : -10;
  deflectActive = false;
  deflectParry = false;
  deflectSwipe = false;
  swipeFanEmitted = false;
  deflectT = 0;
}

function syncModelAndClock(a: Anim): void {
  if (a.model !== smearModel || (lastTime >= 0 && a.time < lastTime - 1e-6)) {
    resetState(a);
    smearModel = a.model;
    guardSmear = null;
  }
  lastTime = a.time;
  smearClock.t = a.time;
}

function getSmear(a: Anim): SwordSmear | null {
  const model = a.model;
  if (!model) return null;
  if (!guardSmear) {
    const bound = smears.get(model);
    if (!bound) return null;
    guardSmear = bound.smear;
    smearClock = bound.clock;
  }
  if (!guardSmear.group.parent && model.root.parent) model.root.parent.add(guardSmear.group);
  smearClock.t = a.time;
  return guardSmear;
}

/**
 * Emits a glint with a slight birth-time lead so it already reads on frame 0 (SwordSmear's glint curve starts at 0
 * when age === 0 and ramps up over the first 20% of its life).
 */
function emitGlint(smear: SwordSmear, now: number, at: THREE.Vector3, size: number, ms: number, leadS = 0.012): void {
  smearClock.t = now - leadS;
  smear.glint(at, size, ms);
  smearClock.t = now;
}

/** Emits a crisp traveling glint along the blade at `stage` (0..1 fraction from guard to tip). Used by load and whiff. */
export function bladeGlintRun(a: Anim, pose: ArrayLike<number>, stage: number): void {
  syncModelAndClock(a);
  const smear = getSmear(a);
  if (!smear) return;
  const f = clamp(stage);
  const size = 0.11 + 0.02 * f;
  const ms = f >= 0.9 ? 55 : 48;
  emitGlint(smear, a.time, bladePointAt(pose, f, _glintPt), size, ms, 0.008);
}

function mixLinear(out: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, t: number): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]! + (b[i]! - a[i]!) * t;
}

/** Smoothly interpolates two 6-DOF poses via linear translation + shortest-arc quaternion slerp (zero Euler flips). */
function mixPose(out: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, t: number): void {
  out[0] = a[0]! + (b[0]! - a[0]!) * t;
  out[1] = a[1]! + (b[1]! - a[1]!) * t;
  out[2] = a[2]! + (b[2]! - a[2]!) * t;
  _e.set(a[3]!, a[4]!, a[5]!, 'XYZ');
  _qA.setFromEuler(_e);
  _e.set(b[3]!, b[4]!, b[5]!, 'XYZ');
  _qB.setFromEuler(_e);
  _qA.slerp(_qB, t);
  _e.setFromQuaternion(_qA, 'XYZ');
  out[3] = _e.x;
  out[4] = _e.y;
  out[5] = _e.z;
}

function composePoseMatrix(p: ArrayLike<number>): THREE.Matrix4 {
  _pos.set(p[0]!, p[1]!, p[2]!);
  _e.set(p[3]!, p[4]!, p[5]!, 'XYZ');
  _q.setFromEuler(_e);
  return _m.compose(_pos, _q, _one);
}

/** Transforms the steel blade's root and tip to view space for a given pose. */
function poseToBlade(p: ArrayLike<number>, outRoot: THREE.Vector3, outTip: THREE.Vector3): void {
  const m = composePoseMatrix(p);
  outRoot.copy(ROOT_LOCAL).applyMatrix4(m);
  outTip.copy(TIP_LOCAL).applyMatrix4(m);
}

/** View-space point at fraction `frac` (0 = guard, 1 = tip) along the blade for pose `p`. */
function bladePointAt(p: ArrayLike<number>, frac: number, out: THREE.Vector3): THREE.Vector3 {
  const s = clamp(frac) * BLADE_LEN;
  out.set(0, sori(s), GUARD_Z - 0.008 - s).applyMatrix4(composePoseMatrix(p));
  return out;
}

/** Exact screen-space direction angle (radians, clockwise from straight up +Y) from view-space point `a` to `b`. */
function screenAngle(a: THREE.Vector3, b: THREE.Vector3): number {
  const za = Math.max(0.05, -a.z);
  const zb = Math.max(0.05, -b.z);
  return Math.atan2(b.x / zb - a.x / za, b.y / zb - a.y / za);
}

/** Solves a 6-DOF sword pose whose hilt sits at `hilt` and whose blade points along screen angle `ang`. */
function solveBladePose(
  out: Float64Array,
  hilt: THREE.Vector3,
  ang: number,
  tipZ: number,
  rz: number,
): void {
  const zh = Math.max(0.1, -hilt.z);
  const uH = hilt.x / zh;
  const vH = hilt.y / zh;
  const s = Math.max(0.15, -tipZ);
  const sinA = Math.sin(ang);
  const cosA = Math.cos(ang);
  const d0x = uH * s - hilt.x;
  const d0y = vH * s - hilt.y;
  const d0z = tipZ - hilt.z;
  const qa = s * s;
  const qb = 2 * s * (d0x * sinA + d0y * cosA);
  const qc = d0x * d0x + d0y * d0y + d0z * d0z - BLADE_REACH * BLADE_REACH;
  const disc = Math.max(0, qb * qb - 4 * qa * qc);
  const R = (-qb + Math.sqrt(disc)) / (2 * qa);
  _tipTarget.set(s * (uH + R * sinA), s * (vH + R * cosA), tipZ);
  _dir.subVectors(_tipTarget, hilt).normalize();
  const ry = Math.asin(clamp(-_dir.x, -0.995, 0.995));
  const rx = Math.atan2(_dir.y, -_dir.z);
  out[0] = hilt.x;
  out[1] = hilt.y;
  out[2] = hilt.z;
  out[3] = rx;
  out[4] = ry;
  out[5] = rz;
}

/**
 * Computes an edge-leading follow-through swipe pose from `basePose`: rotates strictly around the sword's local +X
 * axis by `-meta.swipeRad` (turning blade `-Z` directly toward edge `-Y` with zero axial spin) and drives the hilt
 * forward along the cutting edge direction.
 */
function buildSwipeEndPose(out: Float64Array, basePose: ArrayLike<number>, meta: GuardMeta): void {
  _e.set(basePose[3]!, basePose[4]!, basePose[5]!, 'XYZ');
  _qA.setFromEuler(_e);
  _edge.set(0, -1, 0).applyQuaternion(_qA).normalize();
  _qStep.setFromAxisAngle(_xAxis, -meta.swipeRad);
  _qB.copy(_qA).multiply(_qStep);
  _e.setFromQuaternion(_qB, 'XYZ');
  out[0] = basePose[0]! + _edge.x * meta.swipeDrive;
  out[1] = basePose[1]! + _edge.y * meta.swipeDrive;
  out[2] = basePose[2]! + _edge.z * meta.swipeDrive * 0.5;
  out[3] = _e.x;
  out[4] = _e.y;
  out[5] = _e.z;
}

/**
 * Deterministic guard selection for a cut point `(px, py, pz)` in view space. The game's cut points (melee/deflect.ts
 * `cutPoint`) lie round a spot `CUT.ahead` in front of the eye and `CUT.below` under it, kept inside a box of the middle of
 * the screen, so the point is judged against that spot and box:
 * - high (above the spot by over 40 % of the box) -> HIGH or HANGING
 * - left / right (over 40 % of the box across) -> LEFT or CROSS / RIGHT
 * - anything else -> any of the 7 guards. That includes every shot at the body: aimed at the chest it crosses under the
 *   spot and is held at the box's floor, the same point for a shot at the chest or the legs, so a low cut point says
 *   nothing about where the shot was going (on the range all six shots were cut there and the guard only ever went
 *   LOW and back).
 * Never picks the same guard twice in a row; prefers swapping sides, large hilt travel (>= 18% of screen), and
 * spreading usage across all guards without `Math.random`.
 */
function pickGuardPosition(px: number, py: number, pz: number, seq: number, prev: GuardId): GuardId {
  const ahead = Math.max(0.05, -pz);
  const nx = px / (CUT.across * ahead);
  const ny = (py + CUT.below) / (CUT.up * ahead + CUT.below);

  let primary: readonly GuardId[];
  let secondary: readonly GuardId[] = ALL_GUARDS;

  if (ny > 0.4 && ny >= Math.abs(nx) * 0.72) {
    primary = ['high', 'hanging'];
    secondary = ['cross', 'right', 'left'];
  } else if (nx < -0.4) {
    primary = ['left', 'cross'];
    secondary = ['home', 'low', 'high'];
  } else if (nx > 0.4) {
    primary = ['right'];
    secondary = ['hanging', 'cross', 'high', 'home'];
  } else {
    primary = ALL_GUARDS;
    secondary = ALL_GUARDS;
  }

  const prevMeta = GUARD_META[prev];
  const isSwipeBeat = seq % 3 === 0;
  const scorePool = (pool: readonly GuardId[]): GuardId | null => {
    let best: GuardId | null = null;
    let bestScore = -1e9;
    for (let i = 0; i < pool.length; i++) {
      const id = pool[i]!;
      if (id === prev) continue;
      const m = GUARD_META[id];
      const hiltDist = Math.hypot(m.hilt[0] - prevMeta.hilt[0], m.hilt[1] - prevMeta.hilt[1]);
      let score = 0;
      // Strong reward for whole-arm travel >= 18% of screen (comfortably above 15% target).
      if (hiltDist >= 18) score += 45;
      score += hiltDist * 0.55;
      // Prefer swapping sides.
      if (m.side !== prevMeta.side) score += 26;
      // Prefer less-recently-used guards so a stream showcases all 7 positions.
      const since = Math.min(8, seq - lastUsedSeq[id]);
      score += since * 7.5;
      // On a middle-region swipe beat, slight preference for HOME so "high -> low -> home + swipe" reads naturally.
      if (pool === ALL_GUARDS && isSwipeBeat && id === 'home') score += 14;
      // Deterministic tie-breaker (no Math.random).
      score += ((seq * 7 + i * 3) % 5) * 0.01;
      if (score > bestScore) {
        bestScore = score;
        best = id;
      }
    }
    return best;
  };

  return scorePool(primary) ?? scorePool(secondary) ?? (prev === 'home' ? 'high' : 'home');
}

/**
 * The `windup` move: raises in 140 ms (0..100 ms to a 3-degree overshoot, 100..140 ms settle into HOME with a glint
 * running from mid-blade to tip), holds with a 0.5 cm / 3 s breath, and returns to `rest` in 160 ms on release.
 */
export function guardClip(a: Anim, cur: Float64Array, from: Float64Array, rest: Pose): void {
  syncModelAndClock(a);
  if (a.charge > 0) {
    if (!holding || a.swingP < lastRaiseP - 1e-6) {
      holding = true;
      glintStage = 0;
      currentGuard = 'home';
    }
    lastRaiseP = a.swingP;
    const tRaise = a.swingP * a.swingSeconds;

    // 3-degree overshoot past COCK in the left-lean direction.
    _overshoot[0] = COCK[0] - 0.008;
    _overshoot[1] = COCK[1] + 0.005;
    _overshoot[2] = COCK[2] - 0.006;
    _overshoot[3] = COCK[3] + 0.022;
    _overshoot[4] = COCK[4] + OVERSHOOT_RAD;
    _overshoot[5] = COCK[5] - 0.025;

    if (tRaise <= RAISE_OVER_S) {
      mixLinear(cur, from, _overshoot, outCubic(clamp(tRaise / RAISE_OVER_S)));
    } else if (tRaise < RAISE_TOTAL_S) {
      const k = inOut(clamp((tRaise - RAISE_OVER_S) / (RAISE_TOTAL_S - RAISE_OVER_S)));
      mixLinear(cur, _overshoot, COCK, k);
      // Crisp traveling glint running from the middle of the blade to the tip as it settles.
      const smear = getSmear(a);
      if (smear) {
        if (glintStage < 1) {
          emitGlint(smear, a.time, bladePointAt(cur, 0.50, _glintPt), 0.11, 48, 0.008);
          glintStage = 1;
        }
        if (glintStage < 2 && tRaise >= 0.116) {
          emitGlint(smear, a.time, bladePointAt(cur, 0.73, _glintPt), 0.12, 48, 0.008);
          glintStage = 2;
        }
        if (glintStage < 3 && tRaise >= 0.132) {
          emitGlint(smear, a.time, bladePointAt(cur, 0.95, _glintPt), 0.13, 55, 0.008);
          glintStage = 3;
        }
      }
    } else {
      // Held HOME stance with slow 3 s breath (~0.5 cm tip drift).
      for (let i = 0; i < 6; i++) cur[i] = COCK[i]!;
      if (glintStage < 3 && tRaise < 0.18) {
        const smear = getSmear(a);
        if (smear) emitGlint(smear, a.time, bladePointAt(cur, 0.95, _glintPt), 0.13, 55, 0.008);
        glintStage = 3;
      }
      const phase = ((tRaise - RAISE_TOTAL_S) / BREATH_PERIOD) * Math.PI * 2;
      const breath = Math.sin(phase);
      cur[1] = cur[1]! + breath * 0.0018;
      cur[3] = cur[3]! + breath * 0.0028;
      cur[4] = cur[4]! + Math.cos(phase) * 0.0012;
    }
  } else {
    if (holding) {
      holding = false;
      releaseT = 0;
      releaseFrom.set(hasRendered ? renderedPose : cur);
      deflectActive = false;
      currentGuard = 'home';
    }
    releaseT += a.dt;
    mixPose(cur, releaseFrom, rest, inOut(clamp(releaseT / RELEASE_S)));
  }
}

/** Emits a white fan from blade A to blade B, inserting a curved mid-blade when the jump exceeds 125 deg to avoid pinching. */
function emitJumpFan(
  smear: SwordSmear,
  prevPose: ArrayLike<number>,
  nextPose: ArrayLike<number>,
  rootA: THREE.Vector3,
  tipA: THREE.Vector3,
  rootB: THREE.Vector3,
  tipB: THREE.Vector3,
  look: SmearLook,
): void {
  _dirA.subVectors(tipA, rootA).normalize();
  _dirB.subVectors(tipB, rootB).normalize();
  if (_dirA.dot(_dirB) < -0.55) {
    mixPose(_midPose, prevPose, nextPose, 0.5);
    poseToBlade(_midPose, _rootM, _tipM);
    smear.fan(rootA, tipA, _rootM, _tipM, look);
    smear.fan(_rootM, _tipM, rootB, tipB, look);
  } else {
    smear.fan(rootA, tipA, rootB, tipB, look);
  }
}

/**
 * Quick-tap RMB parry whiff (`parryWhiff`, 220 ms): 0..50 ms `from` -> `CHECK` (out-cubic, one dim white fan on frame 0),
 * 50..110 ms dead still at `CHECK` (glint at 50 ms & 66 ms), 110..220 ms `CHECK` -> `rest` (inOut). Never sets `a.charge`
 * or `holding` so it cannot be mistaken for the Instinct guard.
 */
export function whiffClip(a: Anim, cur: Float64Array, from: Float64Array, rest: Pose): void {
  syncModelAndClock(a);
  if (whiffP < 0 || a.swingP < whiffP - 1e-6) {
    whiffFanDone = false;
    whiffGlint = 0;
  }
  whiffP = a.swingP;
  const p = clamp(a.swingP);

  if (!whiffFanDone) {
    whiffFanDone = true;
    const smear = getSmear(a);
    if (smear) {
      poseToBlade(from, _rootA, _tipA);
      poseToBlade(CHECK, _rootB, _tipB);
      emitJumpFan(smear, from, CHECK, _rootA, _tipA, _rootB, _tipB, WHIFF_FAN);
    }
  }

  if (p < WHIFF_UP) {
    mixPose(cur, from, CHECK, outCubic(p / WHIFF_UP));
  } else if (p < WHIFF_HOLD) {
    for (let i = 0; i < 6; i++) cur[i] = CHECK[i]!;
    if (!deflectActive) {
      if (whiffGlint < 1) {
        bladeGlintRun(a, cur, 0.50);
        whiffGlint = 1;
      }
      if (whiffGlint < 2 && p >= WHIFF_GLINT2) {
        bladeGlintRun(a, cur, 0.95);
        whiffGlint = 2;
      }
    }
  } else {
    mixPose(cur, CHECK, rest, inOut((p - WHIFF_HOLD) / (1 - WHIFF_HOLD)));
  }
}

/** Triggers a one-frame whole-arm guard snap (or parry / 3rd-block swipe) and emits its fan (and parry glint). */
function triggerDeflect(a: Anim, px: number, py: number, pz: number, parry: boolean): void {
  const smear = getSmear(a);
  // A second shot parried while the first parry reaction is still playing: the hilt is already at PARRY, so take
  // the whole-arm guard block path with gold PARRY_FAN_EDGE and star glint (Section 4.5).
  const chainedParry = parry && deflectActive && deflectParry;
  deflectSeq++;
  deflectActive = true;
  deflectParry = parry && !chainedParry;
  deflectSwipe = false;
  swipeFanEmitted = false;
  deflectT = 0;

  _cutP.set(px, py, Math.min(-0.25, pz));

  // Previous frame's pose and blade root/tip in view space (whatever guard position the arms are currently in).
  const prevPose = hasRendered ? renderedPose : COCK;
  let havePrev = smear ? smear.where(_rootA, _tipA) : false;
  if (!havePrev) {
    poseToBlade(prevPose, _rootA, _tipA);
    havePrev = true;
  }

  if (deflectParry) {
    // Parry: 150-degree golden-white arc starting from whatever position the arms are currently in,
    // ending with the hilt punched forward-left (both shoulder caps off-screen) and the blade aimed into the crosshair.
    _prevHilt.set(prevPose[0]!, prevPose[1]!, prevPose[2]!);
    _hilt.set(-0.34, -0.36, -0.98);
    _tipTarget.set(0, 0, _hilt.z - 0.77);
    _dir.subVectors(_tipTarget, _hilt).normalize();
    deflectPose[0] = _hilt.x;
    deflectPose[1] = _hilt.y;
    deflectPose[2] = _hilt.z;
    deflectPose[3] = Math.atan2(_dir.y, -_dir.z);
    deflectPose[4] = Math.asin(clamp(-_dir.x, -0.995, 0.995));
    deflectPose[5] = 0.72;

    poseToBlade(deflectPose, _rootB, _tipB);
    const endAng = screenAngle(_rootB, _tipB);

    if (smear) {
      // Full, unpinched 150-degree golden-white crescent sweeping monotonically from the current arm hilt `_prevHilt`
      // across the cut point and crosshair into `(_rootB, _tipB)` (3 overlapping segments, rising brightness).
      const sweep = 150 * DEG2RAD;
      const startAng = endAng - sweep;
      const sampleArc = (frac: number, rz: number, outR: THREE.Vector3, outT: THREE.Vector3) => {
        _arcHilt.lerpVectors(_prevHilt, _hilt, frac);
        const z = _arcHilt.z - 0.26 - frac * 0.20;
        solveBladePose(_tempPose, _arcHilt, startAng + sweep * frac, z, rz);
        poseToBlade(_tempPose, outR, outT);
      };
      // Segment 1 (tail): 0% -> 39% starting from the current arm position `_prevHilt`.
      sampleArc(0.0, -0.95, _rootA, _tipA);
      sampleArc(0.39, -0.45, _rootM, _tipM);
      smear.fan(_rootA, _tipA, _rootM, _tipM, PARRY_FAN_TAIL);
      // Segment 2 (mid): 31% -> 70% overlapping mid arc.
      sampleArc(0.31, -0.55, _rootA, _tipA);
      sampleArc(0.70, 0.15, _rootM, _tipM);
      smear.fan(_rootA, _tipA, _rootM, _tipM, PARRY_FAN_MID);
      // Segment 3 (leading edge): 61% -> exact parry end blade `(_rootB, _tipB)`.
      sampleArc(0.61, 0.0, _rootM, _tipM);
      smear.fan(_rootM, _tipM, _rootB, _tipB, PARRY_FAN_EDGE);
      // Large bright star glint right at the cut point P, visible from frame 0.
      emitGlint(smear, a.time, _cutP, 0.30, 135, 0.016);
    }
    currentGuard = 'home';
    return;
  }

  // Whole-arm guard block: pick the guard position that best covers the cut point, never repeating twice in a row.
  const nextGuard = pickGuardPosition(_cutP.x, _cutP.y, _cutP.z, deflectSeq, currentGuard);
  currentGuard = nextGuard;
  lastUsedSeq[nextGuard] = deflectSeq;

  const basePose = GUARD_POSITIONS[nextGuard];
  for (let i = 0; i < 6; i++) deflectPose[i] = basePose[i]!;

  poseToBlade(deflectPose, _rootB, _tipB);

  if (smear) {
    emitJumpFan(smear, prevPose, deflectPose, _rootA, _tipA, _rootB, _tipB, chainedParry ? PARRY_FAN_EDGE : BLOCK_FAN);
    if (chainedParry) emitGlint(smear, a.time, _cutP, 0.30, 135, 0.016);
  }

  // Every third block adds a fast 1-2 frame edge-leading swipe from the new guard position through the cut point.
  if (!chainedParry && deflectSeq % 3 === 0) {
    deflectSwipe = true;
    swipeCutP.copy(_cutP);
    buildSwipeEndPose(swipeEndPose, deflectPose, GUARD_META[nextGuard]);
  }
}

/**
 * Deflect overlay: runs after the move clip each frame. Detects new `a.deflect` hits (and legacy `a.parry` block calls),
 * snaps instantly on frame 0 to the new whole-arm guard position, optionally swipes in 1-2 frames on every 3rd block,
 * holds dead still for 84-90 ms with a tiny 40 Hz ring, and eases back to HOME via quaternion slerp.
 */
export function blockOverlay(a: Anim, cur: Float64Array): void {
  syncModelAndClock(a);
  if (a.swing !== 'parryWhiff') whiffP = -1;

  const d = a.deflect;
  const newDeflect = d.n !== lastDeflectN;
  const legacyBlock = !newDeflect && a.parry >= 0 && (lastParry < 0 || a.parry < lastParry - 1e-6);

  if (newDeflect) {
    lastDeflectN = d.n;
    lastParry = a.parry;
    triggerDeflect(a, d.x, d.y, d.z, d.parry);
  } else if (legacyBlock) {
    lastParry = a.parry;
    // Legacy block call before K2 lands: cut point straight ahead, 0.6 m out and slightly below crosshair.
    triggerDeflect(a, 0, -0.05, -0.6, false);
  } else {
    lastParry = a.parry;
    if (deflectActive) deflectT += a.dt;
  }

  // An attack playing cancels any lingering deflect return; rest (`null`), Instinct guard (`windup`), and `parryWhiff` keep it.
  if (a.swing !== null && a.swing !== 'windup' && a.swing !== 'parryWhiff' && !newDeflect && !legacyBlock) {
    deflectActive = false;
    currentGuard = 'home';
  }

  if (deflectActive) {
    if (deflectParry) {
      if (deflectT <= PARRY_HOLD_S) {
        for (let i = 0; i < 6; i++) cur[i] = deflectPose[i]!;
        const decay = 1 - clamp(deflectT / PARRY_HOLD_S);
        const ring = Math.sin(deflectT * RING_OMEGA) * RING_AMP * decay;
        cur[3] = cur[3]! + ring;
        cur[4] = cur[4]! + ring * 0.7;
      } else if (deflectT < PARRY_TOTAL_S) {
        const k = inOut(clamp((deflectT - PARRY_HOLD_S) / (PARRY_TOTAL_S - PARRY_HOLD_S)));
        mixPose(cur, deflectPose, cur, k);
      } else {
        deflectActive = false;
        currentGuard = 'home';
      }
    } else if (deflectSwipe) {
      const holdEnd = SWIPE_DUR_S + SWIPE_HOLD_S;
      if (deflectT <= 1e-6) {
        // Frame 0: crisp arrival at the new guard position before the 1-2 frame swipe slices through.
        for (let i = 0; i < 6; i++) cur[i] = deflectPose[i]!;
      } else if (deflectT < SWIPE_DUR_S) {
        // Frame 1: mid-swipe cutting edge-first through the cut point.
        if (!swipeFanEmitted) {
          swipeFanEmitted = true;
          const smear = getSmear(a);
          if (smear) {
            poseToBlade(deflectPose, _rootA, _tipA);
            poseToBlade(swipeEndPose, _rootB, _tipB);
            smear.fan(_rootA, _tipA, _rootB, _tipB, SWIPE_FAN);
            emitGlint(smear, a.time, swipeCutP, 0.14, 55, 0.008);
          }
        }
        mixPose(cur, deflectPose, swipeEndPose, clamp(deflectT / SWIPE_DUR_S));
      } else if (deflectT <= holdEnd) {
        // Frame 2+: swipe finished past cut point; emit fan if a large dt skipped frame 1, then hold dead still + ring.
        if (!swipeFanEmitted) {
          swipeFanEmitted = true;
          const smear = getSmear(a);
          if (smear) {
            poseToBlade(deflectPose, _rootA, _tipA);
            poseToBlade(swipeEndPose, _rootB, _tipB);
            smear.fan(_rootA, _tipA, _rootB, _tipB, SWIPE_FAN);
            emitGlint(smear, a.time, swipeCutP, 0.14, 55, 0.008);
          }
        }
        for (let i = 0; i < 6; i++) cur[i] = swipeEndPose[i]!;
        const holdElapsed = deflectT - SWIPE_DUR_S;
        const decay = 1 - clamp(holdElapsed / SWIPE_HOLD_S);
        const ring = Math.sin(holdElapsed * RING_OMEGA) * RING_AMP * decay;
        cur[3] = cur[3]! + ring;
        cur[4] = cur[4]! + ring * 0.7;
      } else if (deflectT < SWIPE_TOTAL_S) {
        const k = inOut(clamp((deflectT - holdEnd) / SWIPE_RETURN_S));
        mixPose(cur, swipeEndPose, cur, k);
      } else {
        deflectActive = false;
        currentGuard = 'home';
      }
    } else {
      if (deflectT <= BLOCK_HOLD_S) {
        for (let i = 0; i < 6; i++) cur[i] = deflectPose[i]!;
        const decay = 1 - clamp(deflectT / BLOCK_HOLD_S);
        const ring = Math.sin(deflectT * RING_OMEGA) * RING_AMP * decay;
        cur[3] = cur[3]! + ring;
        cur[4] = cur[4]! + ring * 0.7;
      } else if (deflectT < BLOCK_TOTAL_S) {
        const k = inOut(clamp((deflectT - BLOCK_HOLD_S) / BLOCK_RETURN_S));
        mixPose(cur, deflectPose, cur, k);
      } else {
        deflectActive = false;
        currentGuard = 'home';
      }
    }
  }

  renderedPose.set(cur);
  hasRendered = true;
}
