/**
 * Execution `takedownBrute` — Brute-specific rear knife takedown ("Agincourt", 2.40 s, `back` body):
 *   Brutes carry a heavy rear armor slab extending ~0.52 m behind the chest bone (`data.ts`), so standard
 *   standing rear takedowns clip straight inside the backplate. Instead, this longer, more vicious takedown
 *   drops the Brute first and works the Shiv through the gaps around his dark blast collar:
 *
 *   0.00–0.18  Player glides 0.85 m behind his right side (`side: 0.06`, clear of the backplate), aiming at `nape`
 *              (`framingError < 1 deg` at `GLIDE_END`). Reverse-grip Shiv (`gripRrev`) draws low at the right hip.
 *   0.18–0.34  Eye drops low behind his right knee (`~0.76 m` off floor, underneath the upper backplate); right
 *              hand coils low-left behind his calves.
 *   0.34–0.46  Hamstring slash: hard backhand slice across the back of his right knee (`kneeR`, cutting edge
 *              leading right). Slash wound, blood burst, low-pitched Brute grunt; right knee buckles hard.
 *   0.46–0.76  Brute slams down onto both knees (`kneel: 1, drop: 0.27, bend: 0.30`), pitching his backplate
 *              forward below eye level. Player backs out slightly while rising past his backpack vent, then steps
 *              tight (`+0.60 m`) directly behind his collar (right hand reorients inside `TURNS[0]`).
 *   0.76–0.86  Left palm clamps firmly onto the dark upper-left rim of his neck armor (blast collar) to hold him.
 *   0.86–1.48  Three rapid, vicious Agincourt armor-gap stabs inside the blast collar (`clipBlade` keeps zero
 *              poke-through on every plunge):
 *                1. Right side of neck (`0.88–1.08`, plunge `0.99`)
 *                2. Left side of neck (`1.08–1.28`, plunge `1.19`)
 *                3. Back of neck / nape (`1.28–1.48`, plunge `1.39`)
 *   1.48–1.68  Stab 4 — Base of skull (occiput): higher wind-up (`1.60`), brutal angled plunge straight into the
 *              base of the helmet/skull (`killAt = 1.66`: `TAKEDOWN` reward, silenced, `exec_skull_puncture` + `bone_crack`).
 *   1.68–1.94  Forward head push: buried knife shoved forward and down, driving his helmet brutally down and
 *              forward (`head: +0.85, bend: +0.62`) while player leans in.
 *   1.94–2.14  Twist & wrench out: violent ~72 deg twist about the blade (`1.94–2.03`, inside `TURNS[1]`) then
 *              sharp upward rip free (`2.03–2.14`) with arterial spray; left hand releases collar.
 *   2.14–2.40  Heavy face-down ragdoll slump (`ragdollAt = 2.14`, no fling), hands withdraw low before `drawAt = 2.24`,
 *              player's weapon returns by `2.40 s`.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inCubic, inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { inView, sleeveEnd } from '../../../../weapons/viewmodels/execution';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { SHOULDER_L, SHOULDER_R } from '../../../../weapons/viewmodels/rig';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3, type VictimPoint } from '../scene';
import { BLADE_LEN, GUARD_Z, clipBlade, restoreBlade } from './knife';
import { BLADE_IN_WRIST, GRIP_REV, GUARD_IN_WRIST } from './takedownStab';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start — 2.40 s total, fits MAX_LENGTH_LONG)
// ---------------------------------------------------------------------------------------------

export const GLIDE_END = 0.18;

/** Phase A — hamstring slash behind right knee. */
export const HAM_WIND = 0.34;
export const HAM_HIT = 0.40;
export const HAM_END = 0.46;

/** Brute slams down onto both knees; player finishes rising & stepping in behind his collar. */
export const KNEE_DROP = 0.72;
/** Left hand clamps onto the dark upper-left rim of the Brute's neck armor collar. */
export const GRAB = 0.82;

/** Stab 1 — right side of neck (inside right edge of blast collar). */
export const S1_WIND = 0.93;
export const S1_IN = 0.99;
export const S1_HOLD = 1.01;
export const S1_OUT = 1.07;

/** Stab 2 — left side of neck (inside left edge of blast collar). */
export const S2_WIND = 1.13;
export const S2_IN = 1.19;
export const S2_HOLD = 1.21;
export const S2_OUT = 1.27;

/** Stab 3 — back of neck (nape center gap). */
export const S3_WIND = 1.33;
export const S3_IN = 1.39;
export const S3_HOLD = 1.41;
export const S3_OUT = 1.47;

/** Stab 4 — base of skull (fatal `KILL`, buried head shove, twist, wrench out). */
export const S4_WIND = 1.60;
export const KILL = 1.66;
export const S4_IN = 1.68;
/** End of the brutal forward/downward head-tilting shove with the knife buried in the skull base. */
export const PUSH_END = 1.94;
/** Quarter twist buried inside the base of the skull (`TURNS[1]`). */
export const TWIST_START = 1.94;
export const TWIST_MID = 1.985;
export const TWIST_END = 2.03;
/** Sharp rip straight out of the skull base. */
export const PULL_END = 2.13;

/** Heavy face-down ragdoll handoff (no throw). */
export const RAGDOLL = 2.14;
/** Both hands withdraw low out of shot before `DRAW`; weapon starts coming back up. */
export const DRAW = 2.24;
export const LENGTH = 2.40;

/**
 * Deliberate blade-axis turn windows excluded from `gunRoll`:
 *   - `[0.46, 0.88]`: reorienting the Shiv from low horizontal backhand hamstring slash to vertical downward neck stabs
 *   - `[1.91, 2.06]`: the violent ~72 deg buried twist at the base of the skull before ripping it free
 */
export const TURNS: readonly { from: number; to: number }[] = [
  { from: 0.46, to: 0.88 },
  { from: 1.91, to: 2.06 },
];

// ---------------------------------------------------------------------------------------------
// Reverse grip (`gripRrev`) orientation helpers (exact match to `takedownStab.ts`)
// ---------------------------------------------------------------------------------------------

const gripQ = (() => {
  const z = new THREE.Vector3(-GRIP_REV.fingers[0], -GRIP_REV.fingers[1], -GRIP_REV.fingers[2]).normalize();
  const x = new THREE.Vector3(GRIP_REV.side[0], GRIP_REV.side[1], GRIP_REV.side[2]);
  x.addScaledVector(z, -x.dot(z)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
})();
const palmG = new THREE.Vector3(0, -1, 0).applyQuaternion(gripQ);
const fingersG = new THREE.Vector3(0, 0, -1).applyQuaternion(gripQ);

const deg = (d: number): number => (d * Math.PI) / 180;
const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

export const TWIST_PRE = deg(-36);
export const TWIST_POST = deg(36);
export const TWIST_DELTA_DEG = ((TWIST_POST - TWIST_PRE) * 180) / Math.PI;

const _bx = new THREE.Vector3();
const _by = new THREE.Vector3();
const _bz = new THREE.Vector3();
const _bm = new THREE.Matrix4();
const _twQ = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);

/**
 * Builds a right-handed knife orientation quaternion in view space where:
 *   - knife `-Z` (blade axis, tip) points along `bladeDir`
 *   - knife `-Y` (cutting edge) points as close as possible to `edgeHint`
 *   - rotated by `twist` radians about knife `+Z` (handle axis).
 */
export function knifeBasis(
  bladeDir: THREE.Vector3,
  edgeHint: THREE.Vector3,
  twist: number,
  out: THREE.Quaternion,
): THREE.Quaternion {
  _bz.copy(bladeDir).normalize().negate();
  _by.copy(edgeHint).negate();
  _by.addScaledVector(_bz, -_by.dot(_bz));
  if (_by.lengthSq() < 1e-6) _by.set(0, 0, 1).addScaledVector(_bz, -_bz.z);
  _by.normalize();
  _bx.crossVectors(_by, _bz).normalize();
  out.setFromRotationMatrix(_bm.makeBasis(_bx, _by, _bz));
  if (twist !== 0) out.multiply(_twQ.setFromAxisAngle(_zAxis, twist));
  return out;
}

function revKey(
  t: number,
  at: V3,
  blade: V3,
  edge: V3,
  twist: number,
  ease: HandKey['ease'] = 'linear',
): HandKey {
  const q = knifeBasis(
    new THREE.Vector3(blade[0], blade[1], blade[2]),
    new THREE.Vector3(edge[0], edge[1], edge[2]),
    twist,
    new THREE.Quaternion(),
  );
  return {
    t,
    at: { view: at },
    palm: v3(palmG.clone().applyQuaternion(q)),
    fingers: v3(fingersG.clone().applyQuaternion(q)),
    pose: HANDS.hilt,
    ease,
  };
}

// ---------------------------------------------------------------------------------------------
// Entry targets in bone local axes (+X victim's left, +Y up, +Z victim's front)
// ---------------------------------------------------------------------------------------------

/** Back of the Brute's right knee (`kneeR` = `HB.shinR` with -0.06/H Z); extra -0.055 m clears his 1.5x bulk calf. */
export const KNEE_OFF: V3 = [0, 0.015, -0.055];

/** Stab 1 — right side of neck (inside right rim of dark blast collar, anchored on `nape`). */
export const STAB1_OFF: V3 = [-0.082, 0.022, 0.044];
/** Stab 2 — left side of neck (inside left rim of dark blast collar, clear of left hand on outer collar rim). */
export const STAB2_OFF: V3 = [0.068, 0.022, 0.044];
/** Stab 3 — back of neck (nape center gap between collar back rim and helmet base). */
export const STAB3_OFF: V3 = [0.0, 0.016, -0.008];
/** Stab 4 — base of skull / occiput (lower back of helmet, anchored on `head` so knife rides the head tilt). */
export const STAB4_OFF: V3 = [0.0, -0.068, -0.108];

/** Left hand grab spot: visible upper-left rim of the Brute's dark blast collar (on `core` = `HB.chest`). */
export const COLLAR_OFF: V3 = [0.145, 0.36, -0.025];

// ---------------------------------------------------------------------------------------------
// Right hand track (fallback/transition keys; `hooks.frame` bone-locks hamstring + all 4 stabs)
// ---------------------------------------------------------------------------------------------

const DOWN_B: V3 = [-0.08, -0.90, -0.42];
const FWD_E: V3 = [0, 0, -1];
// Natural reverse-grip backhand slice across the knee: blade out left-down, handle up-right, cutting edge forward/right.
const SLASH_B: V3 = [-0.80, -0.38, -0.46];
const SLASH_E: V3 = [0.36, -0.22, -0.90];
const SKULL_B: V3 = [-0.02, -0.68, -0.73];
const PUSH_B: V3 = [-0.02, -0.84, -0.54];

const LOW_R: V3 = [0.28, -0.56, -0.34];

const right: readonly HandKey[] = [
  // Draw already oriented in the reverse-grip slash plane so zero unwanted blade roll accumulates before HAM_WIND.
  revKey(0, LOW_R, SLASH_B, SLASH_E, 0),
  revKey(GLIDE_END, [0.22, -0.28, -0.34], SLASH_B, SLASH_E, 0, 'out'),
  revKey(HAM_WIND, [-0.04, -0.14, -0.42], SLASH_B, SLASH_E, 0, 'inOut'),
  revKey(HAM_END, [0.28, -0.14, -0.40], SLASH_B, SLASH_E, 0, 'in'),
  // Lift & reorient to downward icepick reverse grip while player rises over lowered backplate (inside TURNS[0]).
  revKey(0.64, [0.28, -0.06, -0.32], DOWN_B, FWD_E, TWIST_PRE, 'inOut'),
  revKey(GRAB, [0.20, 0.10, -0.34], DOWN_B, FWD_E, TWIST_PRE, 'out'),
  // Approximate view keys across the 4 neck stabs (overridden by live bone lock in `hooks.frame`).
  revKey(S1_IN, [0.12, -0.10, -0.40], [-0.18, -0.90, -0.40], FWD_E, TWIST_PRE, 'in'),
  revKey(S2_IN, [0.0, -0.10, -0.40], [0.14, -0.90, -0.41], FWD_E, TWIST_PRE, 'in'),
  revKey(S3_IN, [0.04, -0.08, -0.40], [-0.04, -0.86, -0.50], FWD_E, TWIST_PRE, 'in'),
  revKey(S4_WIND, [0.08, 0.10, -0.34], SKULL_B, FWD_E, TWIST_PRE, 'out'),
  revKey(S4_IN, [0.04, -0.06, -0.40], SKULL_B, FWD_E, TWIST_PRE, 'in'),
  revKey(PUSH_END, [0.04, -0.16, -0.44], PUSH_B, FWD_E, TWIST_PRE, 'inOut'),
  revKey(TWIST_END, [0.04, -0.16, -0.44], PUSH_B, FWD_E, TWIST_POST, 'inOut'),
  revKey(PULL_END, [0.16, 0.02, -0.34], PUSH_B, FWD_E, TWIST_POST, 'out'),
  revKey(2.18, [0.24, -0.34, -0.30], DOWN_B, FWD_E, TWIST_POST, 'in'),
  revKey(DRAW - 0.02, LOW_R, DOWN_B, FWD_E, TWIST_POST, 'in'),
];

// ---------------------------------------------------------------------------------------------
// Left hand track: stays low during hamstring slash -> clamps upper-left rim of neck collar ->
// braces through all 4 stabs + forward skull shove -> releases on ragdoll -> off screen by drawAt
// ---------------------------------------------------------------------------------------------

const COLLAR_GRIP = packPose({
  thumb: [0.62, 0.28, 0.22, 0.14],
  index: [0.46, 0.62, 0.44, 0.02],
  middle: [0.50, 0.66, 0.48, 0],
  ring: [0.54, 0.68, 0.50, -0.02],
  pinky: [0.56, 0.70, 0.52, -0.04],
});

const OUT_L: V3 = [-0.28, -0.76, -0.32];
const COLLAR_ANCHOR = { on: 'core' as const, off: COLLAR_OFF };
const COLLAR_DIR = {
  // Victim body axes (+X left, +Y up, +Z front): palm hooked down/inward over the visible top-left blast collar rim.
  palm: [-0.46, -0.78, -0.42],
  fingers: [-0.24, -0.26, 0.93],
} as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.2, 0.15, -0.96], fingers: [0.3, 0.8, -0.52], pose: HANDS.relaxed },
  { t: HAM_END, at: { view: [-0.28, -0.58, -0.32] }, palm: [0.35, 0.10, -0.93], fingers: [0.28, 0.62, -0.73], pose: HANDS.open, ease: 'linear' },
  { t: 0.70, at: { view: [-0.18, -0.14, -0.34] }, palm: [0.46, -0.48, -0.74], fingers: [0.18, 0.06, -0.98], pose: HANDS.open, ease: 'out' },
  // 0.82: clamps firmly onto the Brute's dark blast collar rim.
  { t: GRAB, at: COLLAR_ANCHOR, ...COLLAR_DIR, pose: COLLAR_GRIP, ease: 'out' },
  // Holds collar steadily through stabs 1–4, skull push, and twist-out.
  { t: PULL_END - 0.03, at: COLLAR_ANCHOR, ...COLLAR_DIR, pose: COLLAR_GRIP },
  // Releases cleanly into view space right at ragdoll handoff (never queries ragdoll bone).
  { t: RAGDOLL, at: { view: [-0.18, -0.22, -0.34] }, palm: [0.55, -0.25, -0.79], fingers: [0.22, 0.30, -0.93], pose: HANDS.open, ease: 'out' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.2, 0.15, -0.96], fingers: [0.3, 0.8, -0.52], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Frame hook: live bone-locked hamstring backhand slash + 4 neck/skull gap stabs + `clipBlade`
// ---------------------------------------------------------------------------------------------

const plungeEase = (u: number): number => 0.35 * inQuad(u) + 0.65 * inCubic(u);

export const GAP_WIND = 0.175;
export const GAP_WIND_FINAL = 0.225;
export const GAP_IN = 0.018;
export const GAP_IN_FINAL = 0.011;
export const GAP_OUT = 0.185;
export const GAP_PULL = 0.215;

interface StabSpec {
  point: VictimPoint;
  off: V3;
  blade: V3;
  start: number;
  wind: number;
  inAt: number;
  hold: number;
  outAt: number;
  gapWind: number;
  gapIn: number;
}

const STABS: readonly StabSpec[] = [
  { point: 'nape', off: STAB1_OFF, blade: [-0.18, -0.90, -0.40], start: GRAB, wind: S1_WIND, inAt: S1_IN, hold: S1_HOLD, outAt: S1_OUT, gapWind: GAP_WIND, gapIn: GAP_IN },
  { point: 'nape', off: STAB2_OFF, blade: [0.14, -0.90, -0.41], start: S1_OUT, wind: S2_WIND, inAt: S2_IN, hold: S2_HOLD, outAt: S2_OUT, gapWind: GAP_WIND, gapIn: GAP_IN },
  { point: 'nape', off: STAB3_OFF, blade: [-0.04, -0.86, -0.50], start: S2_OUT, wind: S3_WIND, inAt: S3_IN, hold: S3_HOLD, outAt: S3_OUT, gapWind: GAP_WIND, gapIn: 0.015 },
];

/** Guard-to-skin distance along blade across the 4 neck/skull stabs (metres). */
export function neckGuardGap(t: number): number {
  for (const s of STABS) {
    if (t <= s.outAt) {
      if (t <= s.wind) return GAP_OUT + (s.gapWind - GAP_OUT) * inOut(seg(t, s.start, s.wind));
      if (t <= s.inAt) return s.gapWind + (s.gapIn - s.gapWind) * plungeEase(seg(t, s.wind, s.inAt));
      if (t <= s.hold) return s.gapIn;
      return s.gapIn + (GAP_OUT - s.gapIn) * outQuad(seg(t, s.hold, s.outAt));
    }
  }
  // Stab 4 — base of skull: bigger wind-up, deep plunge, buried push & twist, crisp rip-out.
  if (t <= S4_WIND) return GAP_OUT + (GAP_WIND_FINAL - GAP_OUT) * inOut(seg(t, S3_OUT, S4_WIND));
  if (t <= S4_IN) return GAP_WIND_FINAL + (GAP_IN_FINAL - GAP_WIND_FINAL) * plungeEase(seg(t, S4_WIND, S4_IN));
  if (t <= PUSH_END) return GAP_IN_FINAL - 0.002 * inOut(seg(t, S4_IN, PUSH_END));
  if (t <= TWIST_END) return GAP_IN_FINAL - 0.002;
  if (t <= PULL_END) return (GAP_IN_FINAL - 0.002) + (GAP_PULL - (GAP_IN_FINAL - 0.002)) * outQuad(seg(t, TWIST_END, PULL_END));
  return GAP_PULL;
}

/** Twist angle (radians) about the blade axis during the neck sequence: constant outside [TWIST_START..TWIST_END]. */
export function bladeTwist(t: number): number {
  if (t <= TWIST_START) return TWIST_PRE;
  if (t >= TWIST_END) return TWIST_POST;
  return TWIST_PRE + (TWIST_POST - TWIST_PRE) * inOut(seg(t, TWIST_START, TWIST_END));
}

/** Hamstring slash hook weight (0..1). */
export const hamWeight = (t: number): number =>
  inOut(seg(t, GLIDE_END + 0.02, HAM_WIND - 0.06)) * (1 - inOut(seg(t, HAM_END, HAM_END + 0.07)));

/** Neck/skull 4-stab hook weight (0..1). */
export const neckWeight = (t: number): number =>
  inOut(seg(t, GRAB - 0.04, S1_WIND - 0.04)) * (1 - inOut(seg(t, PULL_END, PULL_END + 0.07)));

const _target = new THREE.Vector3();
const _prevTarget = new THREE.Vector3();
const _world = new THREE.Vector3();
const _bodyX = new THREE.Vector3();
const _bodyZ = new THREE.Vector3();
const _bladeDir = new THREE.Vector3();
const _prevBlade = new THREE.Vector3();
const _edgeHint = new THREE.Vector3();
const _guard = new THREE.Vector3();
const _blade = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _aim = new THREE.Quaternion();
const _fix = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _end = new THREE.Vector3();
const _probe = new THREE.Vector3();

// Keep wrist inside both absolute eye-distance sanity bound and frustum sleeve-end bound (`armEndSeen = false`).
const MAX_ARM_REACH_R = 0.62;
const MAX_ARM_REACH_L = 0.64;

const modelOf = (api: SceneApi): Model | undefined => api.prop('knife') as Model | undefined;

function begin(api: SceneApi): void {
  restoreBlade(modelOf(api));
  _fix.set(0, 0, 0);
}

function end(api: SceneApi): void {
  restoreBlade(modelOf(api));
}

function clampViewReach(pos: THREE.Vector3, maxLen: number): void {
  const len = pos.length();
  if (len > maxLen) pos.multiplyScalar(maxLen / len);
}

/**
 * Slides `pos` minimally back toward `shoulder` if `Arm.solve`'s stretched shoulder cut-end (`sleeveEnd`) would
 * enter `viewCamera`'s frustum — guarantees `armEndSeen = false` even on cross-body stabs or wide aspects.
 */
function keepSleeveHidden(
  pos: THREE.Vector3,
  shoulder: THREE.Vector3,
  camPos: THREE.Vector3,
  tanV: number,
  aspect: number,
  margin: number,
): void {
  sleeveEnd(pos, shoulder, _end).sub(camPos);
  if (!inView(_end, tanV, aspect, margin)) return;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 10; i++) {
    const mid = 0.5 * (lo + hi);
    _probe.lerpVectors(shoulder, pos, mid);
    sleeveEnd(_probe, shoulder, _end).sub(camPos);
    if (inView(_end, tanV, aspect, margin)) hi = mid;
    else lo = mid;
  }
  pos.lerpVectors(shoulder, pos, lo);
}

/** Samples active target point (view space) and blade direction (view space) across all 4 stabs. */
function sampleNeckTarget(api: SceneApi, t: number, outPt: THREE.Vector3, outDir: THREE.Vector3): void {
  if (t <= S1_OUT) {
    api.toView(victimPoint(api.char, 'nape', STAB1_OFF, _world), outPt);
    outDir.set(STABS[0]!.blade[0], STABS[0]!.blade[1], STABS[0]!.blade[2]).normalize();
    return;
  }
  if (t <= S2_OUT) {
    const b = inOut(seg(t, S1_OUT, S2_WIND));
    api.toView(victimPoint(api.char, 'nape', STAB1_OFF, _world), _prevTarget);
    api.toView(victimPoint(api.char, 'nape', STAB2_OFF, _world), outPt);
    outPt.lerpVectors(_prevTarget, outPt, b);
    _prevBlade.set(STABS[0]!.blade[0], STABS[0]!.blade[1], STABS[0]!.blade[2]);
    outDir.set(STABS[1]!.blade[0], STABS[1]!.blade[1], STABS[1]!.blade[2]);
    outDir.lerpVectors(_prevBlade, outDir, b).normalize();
    return;
  }
  if (t <= S3_OUT) {
    const b = inOut(seg(t, S2_OUT, S3_WIND));
    api.toView(victimPoint(api.char, 'nape', STAB2_OFF, _world), _prevTarget);
    api.toView(victimPoint(api.char, 'nape', STAB3_OFF, _world), outPt);
    outPt.lerpVectors(_prevTarget, outPt, b);
    _prevBlade.set(STABS[1]!.blade[0], STABS[1]!.blade[1], STABS[1]!.blade[2]);
    outDir.set(STABS[2]!.blade[0], STABS[2]!.blade[1], STABS[2]!.blade[2]);
    outDir.lerpVectors(_prevBlade, outDir, b).normalize();
    return;
  }
  // Stab 4 — base of skull + brutal forward/down head push.
  const b = inOut(seg(t, S3_OUT, S4_WIND));
  api.toView(victimPoint(api.char, 'nape', STAB3_OFF, _world), _prevTarget);
  api.toView(victimPoint(api.char, 'head', STAB4_OFF, _world), outPt);
  outPt.lerpVectors(_prevTarget, outPt, b);
  _prevBlade.set(STABS[2]!.blade[0], STABS[2]!.blade[1], STABS[2]!.blade[2]);
  const pushU = inOut(seg(t, S4_IN, PUSH_END));
  outDir.set(
    SKULL_B[0] + (PUSH_B[0] - SKULL_B[0]) * pushU,
    SKULL_B[1] + (PUSH_B[1] - SKULL_B[1]) * pushU,
    SKULL_B[2] + (PUSH_B[2] - SKULL_B[2]) * pushU,
  );
  outDir.lerpVectors(_prevBlade, outDir, b).normalize();
}

function frame(api: SceneApi, t: number): void {
  const r = api.hand('R');
  const l = api.hand('L');
  const prop = modelOf(api);
  const alive = api.enemy.alive;
  const { viewCamera } = api.ctx.render;
  const fov = viewCamera.fov > 0 ? viewCamera.fov : 74;
  const aspect = viewCamera.aspect > 0 ? viewCamera.aspect : 1.6;
  const tanV = Math.tan((fov * Math.PI) / 360);

  // Keep left collar hand safely inside sleeve reach on steep stairs or extreme head shove (exact margin preserves contact).
  if (t >= GRAB - 0.06 && t <= RAGDOLL) {
    clampViewReach(l.position, MAX_ARM_REACH_L);
    keepSleeveHidden(l.position, SHOULDER_L, viewCamera.position, tanV, aspect, 0);
  }

  // Phase A: low backhand hamstring slash right across the back of `kneeR`.
  const hw = hamWeight(t);
  if (hw > 0 && alive) {
    const u = plungeEase(seg(t, HAM_WIND, HAM_END));
    // Sweep in victim body axes from inside calf (+X = victim's left) outward past right knee (-X = victim's right).
    const across = 0.14 - 0.34 * u;
    const depth = -0.075 + 0.072 * Math.sin(u * Math.PI);
    const lift = 0.025 - 0.03 * u;
    victimPoint(api.char, 'kneeR', KNEE_OFF, _world);
    api.bodyDir([1, 0, 0], _bodyX);
    api.bodyDir([0, 0, 1], _bodyZ);
    _world.addScaledVector(_bodyX, across).addScaledVector(_bodyZ, depth);
    _world.y += lift;
    api.toView(_world, _target);

    // Fixed reverse-grip backhand slice plane: comfortable wrist angle and near-zero blade roll.
    _bladeDir.set(SLASH_B[0], SLASH_B[1], SLASH_B[2]).normalize();
    _edgeHint.set(SLASH_E[0], SLASH_E[1], SLASH_E[2]).normalize();
    knifeBasis(_bladeDir, _edgeHint, 0, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, hw);

    // Place the mid-blade right across the back of the knee (0.105 m ahead of guard along blade).
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _palm.copy(_target).addScaledVector(_blade, -0.105);
    _fix.copy(_palm).sub(_guard);
    r.position.addScaledVector(_fix, hw);
    clampViewReach(r.position, MAX_ARM_REACH_R);
    keepSleeveHidden(r.position, SHOULDER_R, viewCamera.position, tanV, aspect, 0.06);
    restoreBlade(prop);
    return;
  }

  // Phase B: four Agincourt armor-gap stabs (R neck, L neck, nape, skull base) + forward push + twist-out.
  const nw = neckWeight(t);
  if (nw > 0) {
    if (alive) sampleNeckTarget(api, t, _target, _bladeDir);
    _edgeHint.set(0, 0, -1);
    const twist = bladeTwist(t);
    knifeBasis(_bladeDir, _edgeHint, twist, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, nw);

    if (alive) {
      const gap = neckGuardGap(t);
      _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
      _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
      _fix.copy(_target).addScaledVector(_blade, -gap).sub(_guard);
      r.position.addScaledVector(_fix, nw);
    } else {
      r.position.addScaledVector(_fix, nw);
    }
    clampViewReach(r.position, MAX_ARM_REACH_R);
    keepSleeveHidden(r.position, SHOULDER_R, viewCamera.position, tanV, aspect, 0.06);
  } else {
    keepSleeveHidden(r.position, SHOULDER_R, viewCamera.position, tanV, aspect, 0.06);
  }

  // Dynamic blade shortening across all 4 plunges so the Shiv buries cleanly with zero poke-through.
  const clipping = alive && (
    (t >= S1_WIND && t <= S1_OUT) ||
    (t >= S2_WIND && t <= S2_OUT) ||
    (t >= S3_WIND && t <= S3_OUT) ||
    (t >= S4_WIND && t <= PULL_END + 0.02)
  );
  if (clipping) {
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _fwd.subVectors(_target, _guard);
    const dist = _fwd.dot(_blade);
    clipBlade(prop, GUARD_Z - Math.max(0.004, Math.min(BLADE_LEN, dist)));
  } else {
    restoreBlade(prop);
  }
}

// ---------------------------------------------------------------------------------------------
// Victim postures (elbows tucked naturally, zero pull/lift/yaw; right knee buckles first then slams to both knees)
// ---------------------------------------------------------------------------------------------

const HANDS_IDLE = { hands: 0 } as const;
const HANDS_BRACE = { hands: 1, x: 0.22, y: -0.26, z: 0.30, flare: 0.22 } as const;
const HANDS_GRAB_COLLAR = { hands: 1, x: -0.06, y: 0.08, z: 0.26, flare: 0.14 } as const;
const HANDS_WEAK = { hands: 1, x: 0.04, y: -0.22, z: 0.24, flare: 0.12 } as const;
const HANDS_LIMP = { hands: 1, x: 0.10, y: -0.58, z: 0.14, flare: 0.05 } as const;

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'takedownBrute',
  takedown: true,
  long: true,
  bodies: ['back'],
  length: LENGTH,
  fov: 74,
  killAt: KILL,
  ragdollAt: RAGDOLL,
  drawAt: DRAW,
  turns: TURNS,
  // 0.85 m behind him (well clear of the Brute's -0.515 m rear slab plate), slightly right toward `kneeR`.
  framing: {
    back: { dist: 0.85, side: 0.06, aim: 'nape', drop: 0.25 },
  },
  // Brute-only rear takedown (`takedownStab` / `takedownSlit` remain gated to `type !== 'brute'`).
  allowed: f => f.type === 'brute',
  // Hold back behind the dropping backplate while rising vertically past his backpack vent (~0.56–0.66 s), then
  // step tight over his lowered shoulders (`fwd: 0.60–0.68 m`) so collar grab & all 4 neck stabs read up close.
  steps: [
    { t: GLIDE_END, fwd: 0, right: 0 },
    { t: HAM_WIND, fwd: 0.16, right: 0.04, ease: 'out' },
    { t: HAM_END, fwd: 0.16, right: 0.04 },
    // Back slightly out while rising straight up past the dropping dark backpack vent (zero near-plane brush).
    { t: 0.56, fwd: -0.14, right: 0.0, ease: 'out' },
    { t: 0.66, fwd: -0.06, right: -0.02, ease: 'inOut' },
    // Now towering above his kneeling backplate: step right in behind his dark neck collar.
    { t: GRAB, fwd: 0.60, right: -0.03, ease: 'inOut' },
    { t: S4_IN, fwd: 0.62, right: -0.03 },
    // Lean body weight forward over his shoulders into the skull-base head shove.
    { t: PUSH_END, fwd: 0.68, right: -0.03, ease: 'inOut' },
    { t: PULL_END, fwd: 0.58, right: -0.03, ease: 'out' },
    { t: LENGTH - 0.04, fwd: 0.28, right: -0.03, ease: 'inOut' },
  ],
  // Zero yaw/pitch at GLIDE_END (0.18 s) so framingError stays < 1 deg.
  // Framing adds `drop: 0.25 m`; camera `drop` adds on top:
  //   - During hamstring slash: +0.80 -> 1.05 m total drop (eye right behind right knee), pitch -1.18 lifts knee up to center.
  //   - During collar grab & 4 stabs: -0.44 -> -0.19 m total drop (towering over lowered backplate), pitch ~0..+0.05 centers collar & helmet.
  camera: [
    { t: GLIDE_END, yaw: 0, pitch: 0, drop: 0.05 },
    { t: HAM_WIND, yaw: -0.04, pitch: -1.14, drop: 0.78, ease: 'inOut' },
    { t: HAM_HIT, yaw: -0.07, pitch: -1.18, drop: 0.80, ease: 'in' },
    { t: HAM_END, yaw: -0.11, pitch: -1.12, drop: 0.76, ease: 'out' },
    // Rise straight up FIRST so eye clears the top of the red backplate before stepping in.
    { t: 0.56, yaw: 0, pitch: -0.12, drop: -0.36, ease: 'inOut' },
    { t: KNEE_DROP, yaw: 0, pitch: 0.04, drop: -0.44, ease: 'out' },
    { t: GRAB, yaw: 0.02, pitch: 0.04, drop: -0.44, ease: 'out' },
    // Stab 1 (R neck)
    { t: S1_IN, yaw: -0.04, pitch: -0.01, drop: -0.40, ease: 'in' },
    { t: S1_OUT, yaw: 0.02, pitch: 0.04, drop: -0.44, ease: 'out' },
    // Stab 2 (L neck — slight left yaw brings left collar side naturally inside right arm reach)
    { t: S2_IN, yaw: 0.11, pitch: -0.01, drop: -0.40, ease: 'in' },
    { t: S2_OUT, yaw: 0.02, pitch: 0.04, drop: -0.44, ease: 'out' },
    // Stab 3 (back of neck / nape)
    { t: S3_IN, yaw: 0.01, pitch: -0.02, drop: -0.39, ease: 'in' },
    { t: S3_OUT, yaw: 0, pitch: 0.05, drop: -0.45, ease: 'out' },
    // Stab 4 (base of skull — bigger wind-up lift, hard downward slam)
    { t: S4_WIND, yaw: -0.01, pitch: 0.08, drop: -0.48, ease: 'inOut' },
    { t: S4_IN, yaw: 0.01, pitch: -0.02, drop: -0.42, ease: 'in' },
    // Brutal forward/downward head shove — stay HIGH above backplate while looking squarely at his driven helmet.
    { t: PUSH_END, yaw: 0.01, pitch: -0.12, drop: -0.34, ease: 'inOut' },
    // Twist & wrench out.
    { t: TWIST_END, yaw: 0.025, pitch: -0.13, drop: -0.33, ease: 'inOut' },
    { t: PULL_END, yaw: -0.02, pitch: -0.02, drop: -0.40, ease: 'out' },
    { t: LENGTH - 0.02, yaw: 0, pitch: 0, drop: -0.25, ease: 'inOut' },
  ],
  left,
  right,
  props: [
    { t: 0.01, prop: 'knife', hand: 'R', show: true, socket: 'gripRrev' },
    { t: DRAW - 0.01, prop: 'knife', hand: 'R', show: false },
  ],
  victim: [
    // Standing unaware; minigun drops automatically on start.
    { t: 0.02, shape: { ...HANDS_IDLE, drop: 0, bend: 0.04, head: 0 }, rate: 12, pull: 0, lift: 0, yaw: 0 },
    { t: HAM_WIND, shape: { ...HANDS_IDLE, drop: 0, bend: 0.04, head: 0 }, rate: 10, pull: 0, lift: 0, yaw: 0 },
    // 0.40–0.51: right hamstring sliced — right leg gives first (`brace: 1`, tilts slightly right, drops 14%).
    { t: HAM_END + 0.05, shape: { ...HANDS_BRACE, drop: 0.14, brace: 1, roll: 0.12, bend: 0.18, head: -0.14, turn: -0.18, tremble: 1.8 }, rate: 24, pull: 0, lift: 0, yaw: 0 },
    // 0.51–0.72: slams hard onto both knees, backplate pitching forward below player eye height.
    { t: KNEE_DROP, shape: { ...HANDS_BRACE, drop: 0.27, kneel: 1, bend: 0.30, roll: 0.04, head: 0.12, turn: 0, tremble: 1.4 }, rate: 20, pull: 0, lift: 0, yaw: 0 },
    // 0.82: collar seized — jolted back slightly, hands come up weakly.
    { t: GRAB, shape: { ...HANDS_GRAB_COLLAR, drop: 0.27, kneel: 1, bend: 0.26, roll: -0.02, head: 0.06, tremble: 2.0 }, rate: 20, pull: 0, lift: 0, yaw: 0 },
    // Stab 1 (R neck) — head snaps left.
    { t: S1_IN, shape: { ...HANDS_GRAB_COLLAR, drop: 0.275, kneel: 1, bend: 0.30, roll: -0.09, head: 0.10, turn: 0.26, tremble: 2.4 }, rate: 26, pull: 0, lift: 0, yaw: 0 },
    // Stab 2 (L neck) — head snaps right.
    { t: S2_IN, shape: { ...HANDS_WEAK, drop: 0.28, kneel: 1, bend: 0.33, roll: 0.09, head: 0.14, turn: -0.26, tremble: 2.4 }, rate: 26, pull: 0, lift: 0, yaw: 0 },
    // Stab 3 (back of neck) — head & shoulders hunch forward, strength draining.
    { t: S3_IN, shape: { ...HANDS_WEAK, drop: 0.285, kneel: 1, bend: 0.38, roll: 0.0, head: 0.22, turn: 0, tremble: 2.1 }, rate: 24, pull: 0, lift: 0, yaw: 0 },
    // Slight rise during Stab 4 wind-up.
    { t: S4_WIND, shape: { ...HANDS_WEAK, drop: 0.28, kneel: 1, bend: 0.32, roll: 0.0, head: 0.08, turn: 0, tremble: 1.5 }, rate: 16, pull: 0, lift: 0, yaw: 0 },
    // Stab 4 (base of skull, lethal) — body stiffens, hands go slack.
    { t: S4_IN, shape: { ...HANDS_LIMP, drop: 0.29, kneel: 1, bend: 0.40, roll: 0.0, head: 0.28, turn: 0, tremble: 0.9 }, rate: 28, pull: 0, lift: 0, yaw: 0 },
    // Brutal forward push: helmet & upper spine forced hard down and forward toward his knees.
    { t: PUSH_END, shape: { ...HANDS_LIMP, drop: 0.30, kneel: 1, bend: 0.62, roll: 0.02, head: 0.85, turn: 0.04, tremble: 0.5 }, rate: 22, pull: 0, lift: 0, yaw: 0 },
    // Buried twist shudder.
    { t: TWIST_END, shape: { ...HANDS_LIMP, drop: 0.30, kneel: 1, bend: 0.60, roll: -0.04, head: 0.80, turn: -0.08, tremble: 2.0 }, rate: 24, pull: 0, lift: 0, yaw: 0 },
    // Wrench out — head jerks back slightly right before dead-weight ragdoll slump.
    { t: PULL_END, shape: { ...HANDS_LIMP, drop: 0.29, kneel: 1, bend: 0.50, roll: 0.0, head: 0.52, turn: 0, tremble: 0.1 }, rate: 22, pull: 0, lift: 0, yaw: 0 },
  ],
  cues: [
    // Approach & crouch.
    { t: 0.04, sound: 'ragdoll_rustle', at: 'back', volume: 0.55 },
    { t: HAM_WIND - 0.02, sound: 'knife_swing', at: 'kneeR', volume: 0.72, pitch: 0.92 },

    // Hamstring slash.
    { t: HAM_HIT, sound: 'exec_takedown_slit', at: 'kneeR', volume: 0.95, pitch: 0.88 },
    { t: HAM_HIT, sound: 'blood_spray_short', at: 'kneeR', volume: 0.60 },
    { t: HAM_HIT, blood: 'kneeR', amount: 1.15, dir: [-0.72, 0.22, -0.66] },
    {
      t: HAM_HIT, mark: 'kneeR', severity: 0.85, type: 'slash',
      entry: { at: 'kneeR', off: KNEE_OFF },
      bone: HB.shinR,
      dir: [0, 0, 1],
    },
    { t: HAM_HIT, kick: [0.028, -0.024] },
    { t: HAM_HIT, shake: 0.24 },
    { t: HAM_HIT + 0.02, sound: 'exec_takedown_grunt', at: 'head', volume: 0.95, pitch: 0.72 },

    // Heavy armored knee drop.
    { t: KNEE_DROP - 0.02, sound: 'ragdoll_armor_thud', at: 'hips', volume: 1.0, pitch: 0.82 },
    { t: KNEE_DROP, sound: 'ragdoll_impact_hard', at: 'kneeR', volume: 0.92, pitch: 0.78 },
    { t: KNEE_DROP, sound: 'gear_rustle', at: 'back', volume: 0.70 },
    { t: KNEE_DROP, shake: 0.28 },

    // Neck armor collar grab.
    { t: GRAB, sound: 'gear_rustle', at: 'nape', volume: 0.75 },
    { t: GRAB, sound: 'ragdoll_armor_thud', at: 'nape', volume: 0.45, pitch: 1.18 },
    { t: GRAB, fov: [-1.8, 0.12] },
    { t: GRAB, shake: 0.10 },

    // Stab 1 — right side of neck.
    { t: S1_WIND, sound: 'knife_swing', at: 'nape', volume: 0.48, pitch: 1.12 },
    { t: S1_IN, sound: 'exec_knife_stab', at: 'nape', volume: 0.95, pitch: 1.04 },
    { t: S1_IN, sound: 'blood_spray_short', at: 'nape', volume: 0.52 },
    { t: S1_IN, blood: 'nape', amount: 0.95, dir: [-0.82, 0.45, 0.35] },
    {
      t: S1_IN, mark: 'nape', severity: 0.8, type: 'slash',
      entry: { at: 'nape', off: STAB1_OFF },
      bone: HB.neck,
      dir: [0.45, -0.78, 0.42],
      stab: { blade: 'knife', through: false, edge: [0, 0, 1], snap: true },
    },
    { t: S1_IN, kick: [-0.032, 0.014] },
    { t: S1_IN, shake: 0.22 },
    { t: S1_IN + 0.01, sound: 'exec_stab_grunt', at: 'head', volume: 0.75, pitch: 0.72 },

    // Stab 2 — left side of neck.
    { t: S2_WIND, sound: 'knife_swing', at: 'nape', volume: 0.48, pitch: 1.06 },
    { t: S2_IN, sound: 'exec_takedown_stab', at: 'nape', volume: 0.95, pitch: 1.0 },
    { t: S2_IN, sound: 'blood_spray_short', at: 'nape', volume: 0.55 },
    { t: S2_IN, blood: 'nape', amount: 1.0, dir: [0.82, 0.45, 0.35] },
    {
      t: S2_IN, mark: 'nape', severity: 0.8, type: 'slash',
      entry: { at: 'nape', off: STAB2_OFF },
      bone: HB.neck,
      dir: [-0.45, -0.78, 0.42],
      stab: { blade: 'knife', through: false, edge: [0, 0, 1], snap: true },
    },
    { t: S2_IN, kick: [-0.032, -0.014] },
    { t: S2_IN, shake: 0.24 },

    // Stab 3 — back of neck (nape).
    { t: S3_WIND, sound: 'knife_swing', at: 'nape', volume: 0.52, pitch: 0.98 },
    { t: S3_IN, sound: 'exec_knife_stab', at: 'nape', volume: 1.0, pitch: 0.90 },
    { t: S3_IN, sound: 'blood_spray_short', at: 'nape', volume: 0.58 },
    { t: S3_IN, blood: 'nape', amount: 1.15, dir: [-0.35, 0.88, -0.32] },
    {
      t: S3_IN, mark: 'nape', severity: 0.9, type: 'slash',
      entry: { at: 'nape', off: STAB3_OFF },
      bone: HB.neck,
      dir: [0, -0.76, 0.65],
      stab: { blade: 'knife', through: false, edge: [1, 0, 0], snap: true },
    },
    { t: S3_IN, kick: [-0.038, 0.0] },
    { t: S3_IN, fov: [-2.0, 0.14] },
    { t: S3_IN, shake: 0.28 },
    { t: S3_IN + 0.01, sound: 'exec_stab_grunt', at: 'head', volume: 0.65, pitch: 0.68 },

    // Stab 4 — base of skull (fatal blow).
    { t: S4_WIND, sound: 'knife_swing', at: 'head', volume: 0.65, pitch: 0.88 },
    { t: KILL, sound: 'exec_skull_puncture', at: 'head', volume: 1.0, pitch: 0.92 },
    { t: KILL, sound: 'bone_crack', at: 'head', volume: 0.72, pitch: 0.86 },
    { t: KILL, sound: 'exec_takedown_stab', at: 'head', volume: 0.90, pitch: 0.82 },
    { t: KILL, sound: 'blood_spray_short', at: 'head', volume: 0.68 },
    {
      t: KILL, mark: 'head', severity: 0.95, type: 'slash',
      entry: { at: 'head', off: STAB4_OFF },
      bone: HB.head,
      dir: [0, -0.52, 0.85],
      stab: { blade: 'knife', through: false, edge: [1, 0, 0], snap: true },
    },
    { t: KILL, kick: [-0.062, 0.012] },
    { t: KILL, fov: [-4.5, 0.20] },
    { t: KILL, shake: 0.42 },
    { t: S4_IN, blood: 'head', amount: 1.4, dir: [0.32, 0.78, -0.54] },
    { t: KILL + 0.03, sound: 'exec_takedown_gurgle', at: 'head', volume: 0.95, pitch: 0.72 },

    // Forward head push — subtle crunch & wet pressure.
    { t: 1.79, sound: 'bone_crack', at: 'head', volume: 0.38, pitch: 0.76 },
    { t: 1.81, blood: 'nape', amount: 0.75, dir: [-0.45, 0.55, 0.70] },
    { t: 1.82, shake: 0.14 },

    // Buried twist & brutal rip out.
    { t: TWIST_MID - 0.01, sound: 'exec_knife_twist', at: 'head', volume: 1.0, pitch: 0.88 },
    { t: TWIST_MID, blood: 'head', amount: 0.90, dir: [0.58, 0.56, -0.59] },
    { t: TWIST_MID, shake: 0.18 },
    { t: TWIST_END + 0.01, sound: 'exec_knife_rip', at: 'head', volume: 1.0, pitch: 0.90 },
    { t: TWIST_END + 0.02, sound: 'exec_bleed_gush', at: 'nape', volume: 0.92 },
    { t: TWIST_END + 0.02, sound: 'blood_spray_short', at: 'head', volume: 0.65 },
    { t: TWIST_END + 0.02, kick: [0.048, -0.016] },
    { t: TWIST_END + 0.02, shake: 0.24 },
    { t: TWIST_END + 0.03, blood: 'head', amount: 1.35, dir: [-0.48, 0.72, -0.50] },

    // Heavy armored face-down collapse.
    { t: 2.25, sound: 'ragdoll_armor_thud', at: 'sternum', volume: 1.0, pitch: 0.78 },
    { t: 2.27, sound: 'ragdoll_impact_hard', at: 'sternum', volume: 0.88, pitch: 0.76 },
  ],
  // Heavy dead-weight slump forward (region 'chest' keeps Brute's armored head intact instead of bursting it).
  kill: {
    type: 'slash',
    region: 'chest',
    at: 'nape',
    dir: [0, -0.35, 0.94],
    force: 8,
    over: 80,
  },
  contact: { t: S4_IN + 0.016, at: 'head', off: STAB4_OFF, prop: 'knife', socket: 'muzzle' },
  hooks: { begin, frame, end },
};

export default scene;
