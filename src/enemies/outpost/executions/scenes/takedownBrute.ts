/**
 * Brute rear takedown. A low sweep folds him down into the player's
 * advancing left hand. Three quick strikes lead into one longer
 * lift for the finishing blow. The camera follows the shoulder.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inCubic, inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { inView, sleeveEnd } from '../../../../weapons/viewmodels/execution';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { SHOULDER_L, SHOULDER_R } from '../../../../weapons/viewmodels/rig';
import { victimPoint, type Cue, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';
import { BLADE_LEN, GUARD_Z, clipBlade, restoreBlade } from './knife';
import { BLADE_IN_WRIST, GRIP_REV, GUARD_IN_WRIST } from './takedownStab';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start — 2.40 s total, fits MAX_LENGTH_LONG)
// ---------------------------------------------------------------------------------------------

export const GLIDE_END = 0.18;
export const HAM_COIL = 0.365, HAM_WIND = 0.414, HAM_HIT = 0.502, HAM_END = 0.598;
export const KNEE_DROP = 0.805, GRAB = 0.906;
export const FIRST_APEX = 0.931, FIRST_WIND = 0.970, FIRST_IN = 1.048;
const SECOND_IN = 1.217, THIRD_IN = 1.396;
export const FIRST_OUT = 1.456;
export const FINAL_APEX = 1.468, FINAL_WIND = 1.539, KILL = 1.635, FINAL_IN = 1.645;
export const PUSH_START = 1.685, PUSH_MID = 1.80, PUSH_END = 1.915;
export const TWIST_START = PUSH_END, TWIST_MID = 1.970, TWIST_END = 2.035;
export const PULL_END = 2.13, RAGDOLL = 2.16, DRAW = 2.25, LENGTH = 2.40;

export const TURNS: readonly { from: number; to: number }[] = [
  { from: HAM_END, to: FIRST_APEX },
  { from: 1.89, to: 2.07 },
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

export const TWIST_PRE = deg(-10);
export const TWIST_PEAK = deg(-38);
export const TWIST_POST = deg(52);
/** Peak-to-peak wrench snap (`-38 -> +52 deg` = `90 deg`; total double-wrench excursion `118 deg`). */
export const TWIST_DELTA_DEG = ((TWIST_POST - TWIST_PEAK) * 180) / Math.PI;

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
export const FIRST_OFF: V3 = [-0.091, 0.003, -0.061];
/** The higher strike rides the head as he sags. */
export const FINAL_OFF: V3 = [0.0, 0.035, -0.168];

// Each contact drives the hand, the opening in the mesh and the bleed source.
export const RAPID = [
  { hit: FIRST_IN, off: FIRST_OFF, pitch: 1.04 },
  { hit: SECOND_IN, off: [0.084, 0.009, -0.062], pitch: 1.13 },
  { hit: THIRD_IN, off: [-0.008, -0.015, -0.095], pitch: 0.94 },
] as const;

const wounds = [
  { at: 'kneeR', bone: HB.shinR, off: KNEE_OFF },
  ...RAPID.map(({ off }) => ({ at: 'nape' as const, bone: HB.neck, off })),
  { at: 'head', bone: HB.head, off: FINAL_OFF },
] as const;

function cue(api: SceneApi, name: string): void {
  const [event, index] = name.split(':');
  const wound = wounds[Number(index)];
  if (!wound) return;
  const { at, off, bone } = wound;
  const p = victimPoint(api.char, at, off, new THREE.Vector3());
  const normal = api.bodyDir([off[0] < 0 ? -0.68 : 0.68, at === 'kneeR' ? 0.15 : 0.62, -0.62], new THREE.Vector3()).normalize();
  const heavy = at === 'head';
  if (event === 'open') {
    // A surface opening keeps the dark collar readable under the blood.
    api.char.openPatch?.(bone, p, heavy ? 0.053 : 0.039);
    api.char.addWound?.(bone, p, heavy ? 0.092 : 0.062);
    api.ctx.gore.bleedWound?.(api.char, bone, p, 3, {
      normal, zone: 'brute:' + index, duration: heavy ? 9 : 6, spurtPower: heavy ? 1.9 : 1.35, soak: 0.92, soakMost: 0.085,
    });
    api.ctx.fx.bloodHit(p, normal, heavy ? 2.1 : 1.22);
  } else if (event === 'spray') {
    // Re-sample the moving body as the hand clears the opening.
    api.ctx.fx.bloodJet(p, normal, heavy ? 2.2 : 1.38);
  }
}

/** Left hand grab spot: visible upper-left rim of the Brute's dark blast collar (on `core` = `HB.chest`). */
export const COLLAR_OFF: V3 = [0.145, 0.36, -0.025];

// ---------------------------------------------------------------------------------------------
// Right hand track (fallback/transition keys; `hooks.frame` bone-locks hamstring + the flurry)
// ---------------------------------------------------------------------------------------------

const DOWN_B: V3 = [-0.08, -0.90, -0.42];
const FWD_E: V3 = [0, 0, -1];
// Natural reverse-grip backhand slice across the knee: blade out left-down, handle up-right, cutting edge forward/right.
const SLASH_B: V3 = [-0.16, -0.88, -0.44];
const SLASH_E: V3 = [0.36, -0.12, -0.90];
// The final strike drives forward-and-down straight into the back of his skull, then levers ~44 deg steep down like a crowbar.
const SKULL_B: V3 = [-0.10, -0.46, -0.88];
const PUSH_B: V3 = [-0.05, -0.90, -0.43];

const LOW_R: V3 = [0.28, -0.56, -0.34];

const right: readonly HandKey[] = [
  // Draw already oriented in the reverse-grip slash plane so zero unwanted blade roll accumulates before HAM_WIND.
  revKey(0, LOW_R, SLASH_B, SLASH_E, 0),
  revKey(GLIDE_END, [0.18, -0.26, -0.34], SLASH_B, SLASH_E, 0, 'out'),
  revKey(HAM_COIL, [-0.17, -0.04, -0.38], SLASH_B, SLASH_E, 0, 'inOut'),
  revKey(HAM_WIND, [-0.18, -0.04, -0.38], SLASH_B, SLASH_E, 0),
  revKey(HAM_END, [0.27, -0.07, -0.37], SLASH_B, SLASH_E, 0, 'in'),
  // Lift & reorient high to overhead icepick reverse grip while player rises over lowered backplate (inside TURNS[0]).
  revKey(0.749, [0.306, -0.13, -0.325], DOWN_B, FWD_E, TWIST_PRE, 'inOut'),
  revKey(GRAB, [0.224, 0.034, -0.35], DOWN_B, FWD_E, TWIST_PRE, 'out'),
  // Approximate view keys across the flurry (overridden by live pose+bone lock in `hooks.frame`).
  revKey(FIRST_WIND, [0.18, 0.14, -0.35], [-0.20, -0.88, -0.43], FWD_E, TWIST_PRE, 'out'),
  revKey(FIRST_IN, [0.07, -0.04, -0.46], [-0.20, -0.88, -0.43], FWD_E, TWIST_PRE, 'in'),
  revKey(FINAL_WIND, [0.16, 0.20, -0.35], SKULL_B, FWD_E, TWIST_PRE, 'out'),
  revKey(FINAL_IN, [0.01, 0.05, -0.44], SKULL_B, FWD_E, TWIST_PRE, 'in'),
  revKey(PUSH_END, [0.01, -0.10, -0.50], PUSH_B, FWD_E, TWIST_PRE, 'inOut'),
  revKey(TWIST_MID, [0.01, -0.10, -0.50], PUSH_B, FWD_E, TWIST_PEAK, 'out'),
  revKey(TWIST_END, [0.01, -0.10, -0.50], PUSH_B, FWD_E, TWIST_POST, 'inOut'),
  revKey(PULL_END, [0.19, 0.13, -0.35], PUSH_B, FWD_E, TWIST_POST, 'out'),
  revKey(2.19, [0.26, -0.28, -0.32], DOWN_B, FWD_E, TWIST_POST, 'in'),
  revKey(DRAW - 0.02, LOW_R, DOWN_B, FWD_E, TWIST_POST, 'in'),
];

// ---------------------------------------------------------------------------------------------
// Left hand track: stays low during hamstring slash -> clamps upper-left rim of neck collar ->
// braces through the flurry + forward skull shove -> releases on ragdoll -> off screen by drawAt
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
  { t: KNEE_DROP - 0.012, at: { view: [-0.18, -0.14, -0.34] }, palm: [0.46, -0.48, -0.74], fingers: [0.18, 0.06, -0.98], pose: HANDS.open, ease: 'out' },
  // Clamps firmly onto the Brute's dark blast collar rim.
  { t: GRAB, at: COLLAR_ANCHOR, ...COLLAR_DIR, pose: COLLAR_GRIP, ease: 'out' },
  // Holds collar steadily through the flurry, skull push, and twist-out.
  { t: TWIST_MID, at: COLLAR_ANCHOR, ...COLLAR_DIR, pose: COLLAR_GRIP },
  // Releases cleanly into view space right at ragdoll handoff (never queries ragdoll bone).
  { t: RAGDOLL, at: { view: [-0.18, -0.22, -0.34] }, palm: [0.55, -0.25, -0.79], fingers: [0.22, 0.30, -0.93], pose: HANDS.open, ease: 'out' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.2, 0.15, -0.96], fingers: [0.3, 0.8, -0.52], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Frame hook: sweep, three quick contacts and the finishing blow
// ---------------------------------------------------------------------------------------------
// Every stab pulls the fist UP and BACK toward the player's face (`z ≈ -0.29..-0.31 m`) to a named apex pose,
// holds 40–65 ms to load force (with the full 17.6 cm silver blade gleaming above his collar and `sleeveEnd`
// well below the bottom frame edge), then slams down with `plungeEase` straight into the bone-locked wound.

const plungeEase = (u: number): number => 0.18 * inQuad(u) + 0.82 * inCubic(u);

export const GAP_WIND = 0.285;
export const GAP_WIND_FINAL = 0.340;
export const GAP_IN = 0.016;
export const GAP_IN_FINAL = 0.010;
export const GAP_OUT = 0.195;
export const GAP_PULL = 0.295;

/** Wide hamstring backhand wind-up & follow-through guard poses (`1440x900 @ fov 74`). */
export const HAM_COIL_GUARD: V3 = [-0.17, -0.04, -0.38]; // guard (31%, 57%), tip (22%, 65%) — coiled low-left
export const HAM_END_GUARD: V3 = [0.27, -0.07, -0.37];   // guard (80%, 63%), tip (62%, 70%) — whipped wide right

/**
 * High overhead view-space guard poses (`1440x900 @ fov 74`):
 *   - Every gloved fist stays cleanly inside the top edge (`wrist down 6–17%`, never cropped)
 *   - Full 17.6 cm silver blade gleams above the Brute's dark blast collar before every slam
 *   - Right mid-forearm stays at `z <= -0.24 m` (no near-plane bracer clip or lens-filling blob)
 *   - `sleeveEnd` stays far off-screen (`>= 158% across`, `>= 227% down`, zero `keepSleeveHidden` pull-back)
 */
export const FIRST_APEX_GUARD: V3 = [0.208, 0.128, -0.363];   // guard (71%, 24%), tip (64%, 53%), wrist (86%, 11%)
export const FINAL_APEX_GUARD: V3 = [0.104, 0.184, -0.362];   // guard (69%, 14%), tip (62%, 36%), wrist (82%, 10%) — high cock-back aimed at skull back
export const PULL_APEX_GUARD: V3 = [0.19, 0.130, -0.35]; // guard (73%, 25%), violent high bloody wrench-out, sleeve off bottom

/**
 * Two-stage forward crowbar curve: heavy crank into first crack (`u = 0..0.48`), brief bony resistance hitch
 * (`0.48..0.58`), then explosive snap all the way down as the neck breaks (`0.58..1.0`).
 */
const leverEase = (u: number): number => {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < 0.48) return 0.46 * outQuad(u / 0.48);
  if (u < 0.58) return 0.46 + 0.06 * ((u - 0.48) / 0.10);
  return 0.52 + 0.48 * plungeEase((u - 0.58) / 0.42);
};

function rapidPhase(t: number): number {
  return t < SECOND_IN ? seg(t, FIRST_IN, SECOND_IN) : seg(t, SECOND_IN, THIRD_IN);
}

/** Nominal travel, shared by the planted wrist and clearance checks. */
export function neckGuardGap(t: number): number {
  if (t < FIRST_IN) return GAP_WIND + (GAP_IN - GAP_WIND) * plungeEase(seg(t, FIRST_WIND, FIRST_IN));
  if (t < THIRD_IN) {
    const u = rapidPhase(t);
    const lift = u < 0.57 ? inOut(u / 0.57) : 1 - plungeEase((u - 0.57) / 0.43);
    return GAP_IN + (GAP_WIND - GAP_IN) * lift;
  }
  if (t < FIRST_OUT) return GAP_IN + (GAP_OUT - GAP_IN) * inOut(seg(t, THIRD_IN, FIRST_OUT));
  if (t < FINAL_WIND) return GAP_OUT + (GAP_WIND_FINAL - GAP_OUT) * inOut(seg(t, FIRST_OUT, FINAL_WIND));
  if (t < FINAL_IN) return GAP_WIND_FINAL + (GAP_IN_FINAL - GAP_WIND_FINAL) * plungeEase(seg(t, FINAL_WIND, FINAL_IN));
  const seat = GAP_IN_FINAL - 0.004 * leverEase(seg(t, PUSH_START, PUSH_END));
  return seat + (GAP_PULL - seat) * inOut(seg(t, TWIST_END, PULL_END));
}

export function bladeTwist(t: number): number {
  if (t <= TWIST_START) return TWIST_PRE;
  if (t >= TWIST_END) return TWIST_POST;
  if (t <= TWIST_MID) {
    return TWIST_PRE + (TWIST_PEAK - TWIST_PRE) * inOut(seg(t, TWIST_START, TWIST_MID));
  }
  // Heavy bite against skull bone, then violent 100 deg reverse snap.
  const u = seg(t, TWIST_MID, TWIST_END);
  const w = inOut(u);
  return TWIST_PEAK + (TWIST_POST - TWIST_PEAK) * w;
}

/** Hamstring slash hook weight (0..1). */
export const hamWeight = (t: number): number =>
  inOut(seg(t, GLIDE_END + 0.02, HAM_COIL - 0.04)) * (1 - inOut(seg(t, HAM_END, HAM_END + 0.07)));

/** Neck/skull 4-stab hook weight (0..1). */
export const neckWeight = (t: number): number =>
  inOut(seg(t, GRAB - 0.05, FIRST_APEX - 0.02)) * (1 - inOut(seg(t, PULL_END, PULL_END + 0.07)));

const _target = new THREE.Vector3();
const _prevTarget = new THREE.Vector3();
const _prevGuard = new THREE.Vector3();
const _inGuard = new THREE.Vector3();
const _apex = new THREE.Vector3();
const _desGuard = new THREE.Vector3();
const _world = new THREE.Vector3();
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

// Sanity reach bounds (keepSleeveHidden also guarantees armEndSeen = false against SHOULDER_R / SHOULDER_L).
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

// Keep the blade direction continuous when the target changes bones. The
// hand withdraws along the contact axis before travelling over the shoulder.
function sampleNeckPose(api: SceneApi, t: number, outGuard: THREE.Vector3, outTarget: THREE.Vector3, outDir: THREE.Vector3): void {
  const high = t > FIRST_OUT;
  const apex = high ? FINAL_APEX : FIRST_APEX;
  const wind = high ? FINAL_WIND : FIRST_WIND;
  const hit = high ? FINAL_IN : FIRST_IN;
  const start = high ? FIRST_OUT : GRAB - 0.04;
  const lift = seg(t, start, wind);
  const push = leverEase(seg(t, PUSH_START, PUSH_END));
  const liftArc = Math.sin(Math.PI * lift);
  const index = t < SECOND_IN ? 0 : t < THIRD_IN ? 1 : 2;
  api.toView(victimPoint(api.char, high ? 'head' : 'nape', high ? FINAL_OFF : RAPID[index].off, _world), outTarget);
  // Move across the collar only while clear. The endpoint follows the animated bone.
  if (t >= FIRST_IN && t < THIRD_IN) {
    api.toView(victimPoint(api.char, 'nape', RAPID[index + 1]!.off, _world), _prevTarget);
    outTarget.lerp(_prevTarget, inOut(seg(rapidPhase(t), 0.29, 0.81)));
  }
  _prevBlade.set(-0.24, -0.81, -0.54).normalize();
  if (high) {
    outDir.set(...SKULL_B).lerp(_edgeHint.set(...PUSH_B), push).normalize();
    outDir.lerp(_prevBlade, 1 - inOut(lift)).normalize();
    api.toView(victimPoint(api.char, 'nape', RAPID[2].off, _world), _prevTarget);
    _prevGuard.copy(_prevTarget).addScaledVector(_prevBlade, -GAP_OUT);
  } else {
    outDir.copy(_prevBlade);
    _prevGuard.set(0.258, -0.03, -0.34);
  }
  _apex.set(...(high ? FINAL_APEX_GUARD : FIRST_APEX_GUARD));
  if (t < wind) {
    // Rounded turnaround. The elbow goes wide, the wrist rolls in last.
    const u = seg(t, start, apex);
    const close = seg(t, apex, wind);
    outGuard.lerpVectors(_prevGuard, _apex, 1 - (1 - u) ** 2);
    outGuard.x += (high ? 0.062 : 0.033) * liftArc;
    outGuard.y += 0.027 * Math.sin(Math.PI * lift / 2) - 0.008 * close * close;
    outGuard.z += 0.028 * liftArc;
    outDir.x -= 0.12 * liftArc;
    outDir.normalize();
    return;
  }
  if (t < hit) {
    const u = seg(t, wind, hit);
    _apex.y += 0.019;
    _inGuard.copy(outTarget).addScaledVector(outDir, high ? -GAP_IN_FINAL : -GAP_IN);
    outGuard.lerpVectors(_apex, _inGuard, 0.32 * u + 0.68 * u * u);
    outGuard.z -= 0.026 * Math.sin(u * Math.PI);
    return;
  }
  outGuard.copy(outTarget).addScaledVector(outDir, -neckGuardGap(t));
  if (t < THIRD_IN) {
    const arc = Math.sin(Math.PI * rapidPhase(t)) ** 2;
    outGuard.x += (t < SECOND_IN ? 0.053 : 0.029) * arc;
    outGuard.z += 0.024 * arc;
  }
  if (t > TWIST_END) {
    const u = seg(t, TWIST_END, PULL_END);
    outGuard.lerp(_apex.set(...PULL_APEX_GUARD), inOut(seg(u, 0.38, 1)));
    outGuard.x += 0.03 * Math.sin(Math.PI * u);
  }
}

const _sweepArm = new THREE.Vector3();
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
  if (t >= KNEE_DROP - 0.012 && t <= RAGDOLL) {
    clampViewReach(l.position, MAX_ARM_REACH_L);
    keepSleeveHidden(l.position, SHOULDER_L, viewCamera.position, tanV, aspect, 0);
  }

  // Phase A: wide low backhand hamstring slash across `kneeR`:
  //   - Coil wide low-left (`HAM_COIL_GUARD` ~31% across, 40 ms loaded hold with -12 mm extra pull)
  //   - Accelerate (`inQuad`) straight through bone-locked `kneeR` right at `HAM_HIT`
  //   - Whip wide right (`HAM_END_GUARD` ~80% across, `outQuad`) for ~49% guard / ~64% wrist horizontal sweep
  const hw = hamWeight(t);
  if (hw > 0 && alive) {
    _bladeDir.set(SLASH_B[0], SLASH_B[1], SLASH_B[2]).normalize();
    _edgeHint.set(SLASH_E[0], SLASH_E[1], SLASH_E[2]).normalize();
    knifeBasis(_bladeDir, _edgeHint, 0, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, hw);
    // Let the elbow follow the hand across the body during the low coil.
    const coil = inOut(seg(t, GLIDE_END, HAM_COIL - 0.04)) * (1 - inOut(seg(t, HAM_WIND, HAM_HIT)));
    r.forearm = _sweepArm.set(0, 0, -0.16 * coil).applyQuaternion(r.quaternion);

    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);

    // Live guard spot whose blade midpoint crosses the back of his right knee (`kneeR`).
    api.toView(victimPoint(api.char, 'kneeR', KNEE_OFF, _world), _target);
    _inGuard.copy(_target).addScaledVector(_blade, -0.105);
    _apex.set(HAM_COIL_GUARD[0], HAM_COIL_GUARD[1], HAM_COIL_GUARD[2]);

    if (t <= HAM_COIL) {
      _palm.copy(_apex);
    } else if (t <= HAM_WIND) {
      _palm.copy(_apex);
      const wind = seg(t, HAM_COIL, HAM_WIND);
      _palm.x -= 0.044 * outQuad(wind);
      _palm.y += 0.027 * wind;
      _palm.z += 0.022 * wind;
    } else if (t <= HAM_HIT) {
      _apex.x -= 0.044;
      _apex.y += 0.027;
      _apex.z += 0.022;
      const strike = seg(t, HAM_WIND, HAM_HIT);
      _palm.lerpVectors(_apex, _inGuard, 0.26 * strike + 0.74 * strike ** 2);
      _palm.y -= 0.042 * Math.sin(Math.PI * strike);
    } else {
      _desGuard.set(HAM_END_GUARD[0], HAM_END_GUARD[1], HAM_END_GUARD[2]);
      const follow = seg(t, HAM_HIT, HAM_END);
      _palm.lerpVectors(_inGuard, _desGuard, outQuad(follow));
      _palm.y += 0.05 * Math.sin(Math.PI * follow);
    }

    _fix.copy(_palm).sub(_guard);
    r.position.addScaledVector(_fix, hw);
    clampViewReach(r.position, MAX_ARM_REACH_R);
    keepSleeveHidden(r.position, SHOULDER_R, viewCamera.position, tanV, aspect, 0.06);
    restoreBlade(prop);
    return;
  }

  // The last short withdrawal flows into the high windup.
  const nw = neckWeight(t);
  if (nw > 0) {
    if (alive) sampleNeckPose(api, t, _desGuard, _target, _bladeDir);
    _edgeHint.set(0, 0, -1);
    const twist = bladeTwist(t);
    knifeBasis(_bladeDir, _edgeHint, twist, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, nw);

    if (alive) {
      _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
      _fix.copy(_desGuard).sub(_guard);
      r.position.addScaledVector(_fix, nw);
    } else {
      r.position.addScaledVector(_fix, nw);
    }
    clampViewReach(r.position, MAX_ARM_REACH_R);
    keepSleeveHidden(r.position, SHOULDER_R, viewCamera.position, tanV, aspect, 0.06);
  } else {
    keepSleeveHidden(r.position, SHOULDER_R, viewCamera.position, tanV, aspect, 0.06);
  }

  // Show the full gleaming 17.6 cm blade at every overhead apex; shorten dynamically only once the tip reaches skin.
  const clipping = alive && (
    (t >= FIRST_WIND && t <= FIRST_OUT) ||
    (t >= FINAL_WIND && t <= PULL_END + 0.02)
  );
  if (clipping) {
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _fwd.subVectors(_target, _guard);
    const dist = _fwd.dot(_blade);
    if (dist < BLADE_LEN) {
      clipBlade(prop, GUARD_Z - Math.max(0.004, dist));
    } else {
      restoreBlade(prop);
    }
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
  smooth: true,
  takedown: true,
  long: true,
  bodies: ['back'],
  length: LENGTH,
  fov: 74,
  follow: 0.045,
  killAt: KILL,
  ragdollAt: RAGDOLL,
  drawAt: DRAW,
  turns: TURNS,
  // 0.90 m behind him (well clear of the Brute's -0.515 m rear slab plate), slightly right toward `kneeR`.
  framing: {
    back: { dist: 0.90, side: 0.06, aim: 'nape', drop: 0.25 },
  },
  // Brute-only rear takedown (`takedownStab` / `takedownSlit` remain gated to `type !== 'brute'`).
  allowed: f => f.type === 'brute',
  // Stay outside the pack while he buckles. One advancing step carries
  // the shoulder grab. The only retreat is the release.
  steps: [
    { t: GLIDE_END, fwd: 0, right: 0 },
    { t: HAM_WIND, fwd: 0.094, right: 0.065 },
    { t: HAM_END, fwd: 0.124, right: 0.092 },
    { t: KNEE_DROP, fwd: 0.137, right: 0.075 },
    { t: GRAB, fwd: 0.34, right: 0.043 },
    { t: FIRST_APEX, fwd: 0.395, right: 0.028 },
    { t: FIRST_IN, fwd: 0.554, right: 0.012 },
    { t: SECOND_IN, fwd: 0.604, right: 0.002 },
    { t: FINAL_WIND, fwd: 0.628, right: -0.012 },
    { t: FINAL_IN, fwd: 0.665, right: -0.016 },
    { t: PUSH_END, fwd: 0.744, right: -0.034 },
    { t: TWIST_END, fwd: 0.712, right: -0.014 },
    { t: PULL_END, fwd: 0.555, right: 0.014 },
    { t: LENGTH - 0.04, fwd: 0.27, right: 0.018 },
  ],
  camera: [
    { t: GLIDE_END, yaw: 0, pitch: 0, drop: 0.06 },
    { t: 0.275, yaw: 0.016, pitch: -0.54, drop: 0.345 },
    { t: HAM_COIL, yaw: 0.042, pitch: -1.04, drop: 0.67 },
    { t: HAM_WIND, yaw: 0.033, pitch: -1.118, drop: 0.735 },
    { t: HAM_HIT, yaw: -0.041, pitch: -1.16, drop: 0.767 },
    { t: HAM_END, yaw: -0.102, pitch: -1.022, drop: 0.695 },
    { t: 0.701, yaw: -0.084, pitch: -0.569, drop: 0.254 },
    { t: KNEE_DROP, yaw: -0.037, pitch: -0.143, drop: -0.173 },
    { t: GRAB, yaw: -0.009, pitch: 0.021, drop: -0.365 },
    { t: FIRST_WIND, yaw: -0.036, pitch: 0.062, drop: -0.411 },
    { t: SECOND_IN, yaw: 0.004, pitch: 0.008, drop: -0.389 },
    { t: THIRD_IN, yaw: 0.017, pitch: 0.014, drop: -0.394 },
    { t: FINAL_WIND, yaw: -0.038, pitch: 0.146, drop: -0.522 },
    { t: FINAL_IN + 0.024, yaw: 0.013, pitch: 0.041, drop: -0.448 },
    { t: PUSH_MID, yaw: -0.004, pitch: 0.047, drop: -0.398 },
    { t: PUSH_END, yaw: 0.012, pitch: 0.023, drop: -0.351 },
    { t: TWIST_MID, yaw: -0.014, pitch: 0.048, drop: -0.367 },
    { t: TWIST_END, yaw: 0.047, pitch: 0.036, drop: -0.365 },
    { t: PULL_END, yaw: -0.026, pitch: 0.083, drop: -0.413 },
    { t: LENGTH - 0.02, yaw: 0, pitch: 0, drop: -0.25 },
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
    // The right leg gives first (`brace: 1`, tilts slightly right, drops 14%).
    { t: HAM_END + 0.05, shape: { ...HANDS_BRACE, drop: 0.14, brace: 1, roll: 0.12, bend: 0.18, head: -0.14, turn: -0.18, tremble: 0.58 }, rate: 24, pull: 0, lift: 0, yaw: 0 },
    // He drops onto both knees, backplate pitching forward below player eye height.
    { t: KNEE_DROP, shape: { ...HANDS_BRACE, drop: 0.27, kneel: 1, bend: 0.30, roll: 0.04, head: 0.12, turn: 0, tremble: 0.45 }, rate: 20, pull: 0, lift: 0, yaw: 0 },
    // His hands come up as the collar is seized.
    { t: GRAB, shape: { ...HANDS_GRAB_COLLAR, drop: 0.27, kneel: 1, bend: 0.26, roll: -0.02, head: 0.06, tremble: 0.64 }, rate: 20, pull: 0, lift: 0, yaw: 0 },
    // His shoulders give under alternating hits, then sag into the long lift.
    { t: FIRST_IN + 0.044, shape: { ...HANDS_GRAB_COLLAR, drop: 0.275, kneel: 1, bend: 0.31, roll: -0.09, head: 0.14, turn: 0.22 }, rate: 25 },
    { t: SECOND_IN + 0.045, shape: { ...HANDS_GRAB_COLLAR, drop: 0.28, kneel: 1, bend: 0.285, roll: 0.054, head: 0.04, turn: -0.16 }, rate: 23 },
    { t: FIRST_OUT, shape: { ...HANDS_WEAK, drop: 0.283, kneel: 1, bend: 0.34, roll: -0.056, head: 0.19, turn: 0.113 }, rate: 14 },
    { t: FINAL_WIND, shape: { ...HANDS_WEAK, drop: 0.275, kneel: 1, bend: 0.24, roll: 0.0, head: -0.18, turn: 0, tremble: 0.58 }, rate: 20, pull: 0, lift: 0, yaw: 0 },
    // Stab 2 (back of skull, lethal) — violent puncture jolt forward, hands go slack.
    { t: FINAL_IN, shape: { ...HANDS_LIMP, drop: 0.285, kneel: 1, bend: 0.32, roll: 0.0, head: 0.14, turn: 0, tremble: 0.90 }, rate: 34, pull: 0, lift: 0, yaw: 0 },
    // 40 ms heavy bone-seat hit-stop before the forward crowbar crank begins.
    { t: PUSH_START, shape: { ...HANDS_LIMP, drop: 0.288, kneel: 1, bend: 0.34, roll: 0.01, head: 0.18, turn: 0.02, tremble: 1.02 }, rate: 30, pull: 0, lift: 0, yaw: 0 },
    // Stage 1 of crowbar lever (first heavy bone crack).
    { t: PUSH_MID, shape: { ...HANDS_LIMP, drop: 0.295, kneel: 1, bend: 0.56, roll: 0.04, head: 0.72, turn: 0.06, tremble: 1.15 }, rate: 30, pull: 0, lift: 0, yaw: 0 },
    // Stage 2 of crowbar lever (deep cervical snap — chin crushed straight down into his chest).
    { t: PUSH_END, shape: { ...HANDS_LIMP, drop: 0.305, kneel: 1, bend: 0.69, roll: 0.05, head: 1.38, turn: 0.08, tremble: 0.96 }, rate: 32, pull: 0, lift: 0, yaw: 0 },
    // Violent double-wrench twist inside the cracked occiput — skull wrenches one way then snaps hard back across.
    { t: TWIST_MID, shape: { ...HANDS_LIMP, drop: 0.308, kneel: 1, bend: 0.716, roll: 0.10, head: 1.35, turn: 0.20, tremble: 1.34 }, rate: 34, pull: 0, lift: 0, yaw: 0 },
    { t: TWIST_END, shape: { ...HANDS_LIMP, drop: 0.31, kneel: 1, bend: 0.734, roll: -0.16, head: 1.30, turn: -0.30, tremble: 1.34 }, rate: 36, pull: 0, lift: 0, yaw: 0 },
    // Brutal wrench-out — skull jerks back up from the pull right before dead-weight ragdoll slump.
    { t: PULL_END, shape: { ...HANDS_LIMP, drop: 0.295, kneel: 1, bend: 0.56, roll: 0.04, head: 0.78, turn: 0.06, tremble: 0.4 }, rate: 28, pull: 0, lift: 0, yaw: 0 },
  ],
  cues: ([
    // Approach & crouch.
    { t: 0.04, sound: 'ragdoll_rustle', at: 'back', volume: 0.55 },
    { t: HAM_WIND - 0.02, sound: 'knife_swing', at: 'kneeR', volume: 0.72, pitch: 0.92 },

    // Hamstring slash.
    { t: HAM_HIT, sound: 'exec_takedown_slit', at: 'kneeR', volume: 0.95, pitch: 0.88 },
    { t: HAM_HIT, sound: 'blood_spray_short', at: 'kneeR', volume: 0.60 },
    { t: HAM_HIT, call: 'open:0' },
    { t: HAM_HIT + 0.04, call: 'spray:0' },
    {
      t: HAM_HIT, mark: 'kneeR', severity: 0.85, type: 'slash',
      entry: { at: 'kneeR', off: KNEE_OFF },
      bone: HB.shinR,
      dir: [0, 0, 1],
    },
    { t: HAM_HIT, kick: [0.028, -0.024] },
    { t: HAM_HIT, shake: 0.13 },
    { t: HAM_HIT + 0.02, sound: 'exec_takedown_grunt', at: 'head', volume: 0.95, pitch: 0.72 },

    // Heavy armored knee drop.
    { t: KNEE_DROP - 0.02, sound: 'ragdoll_armor_thud', at: 'hips', volume: 1.0, pitch: 0.82 },
    { t: KNEE_DROP, sound: 'ragdoll_impact_hard', at: 'kneeR', volume: 0.92, pitch: 0.78 },
    { t: KNEE_DROP, sound: 'gear_rustle', at: 'back', volume: 0.70 },
    { t: KNEE_DROP, shake: 0.16 },

    // Neck armor collar grab.
    { t: GRAB, sound: 'gear_rustle', at: 'nape', volume: 0.75 },
    { t: GRAB, sound: 'ragdoll_armor_thud', at: 'nape', volume: 0.45, pitch: 1.18 },
    { t: GRAB, fov: [-1.8, 0.12] },
    { t: GRAB, shake: 0.06 },

    // Accents come from the contacts and his changing posture. Keep the eye steady.
    ...RAPID.flatMap(({ hit, off, pitch }, i): Cue[] => [
      { t: hit - 0.065, sound: 'knife_swing', at: 'nape', volume: 0.53, pitch: pitch + 0.10 },
      { t: hit, sound: 'exec_knife_stab', at: 'nape', volume: 0.94, pitch },
      { t: hit, sound: 'blood_spray_short', at: 'nape', volume: 0.48, pitch },
      {
        t: hit, mark: 'nape', severity: 0.8, type: 'slash',
        entry: { at: 'nape', off }, bone: HB.neck, dir: [0.24, -0.81, 0.54],
        stab: { blade: 'knife', through: false, edge: [0, 0, 1], snap: true, withdrawAt: hit + 0.052 },
      },
      { t: hit, call: 'open:' + (i + 1) },
      { t: hit + 0.052, call: 'spray:' + (i + 1) },
    ]),
    { t: FIRST_IN + 0.01, sound: 'exec_stab_grunt', at: 'head', volume: 0.75, pitch: 0.72 },
    { t: THIRD_IN + 0.032, sound: 'exec_takedown_pull', at: 'nape', volume: 0.74, pitch: 0.92 },

    { t: FINAL_WIND, sound: 'knife_swing', at: 'head', volume: 0.84, pitch: 0.80 },
    { t: KILL, sound: 'exec_skull_puncture', at: 'head', volume: 1.0, pitch: 0.90 },
    { t: KILL, sound: 'armour_crunch', at: 'head', volume: 0.56, pitch: 1.16 },
    { t: KILL, sound: 'exec_takedown_stab', at: 'head', volume: 0.90, pitch: 0.80 },
    { t: KILL, sound: 'blood_spray_short', at: 'head', volume: 0.72 },
    {
      t: KILL, mark: 'head', severity: 1.0, type: 'slash',
      entry: { at: 'head', off: FINAL_OFF },
      bone: HB.head,
      dir: [0, -0.25, 0.97],
      stab: { blade: 'knife', through: false, edge: [1, 0, 0], snap: true, withdrawAt: TWIST_END + 0.052 },
    },
    { t: KILL, kick: [-0.082, 0.018] },
    { t: KILL, fov: [-2.4, 0.18] },
    { t: KILL, shake: 0.31 },
    { t: FINAL_IN, call: 'open:4' },
    { t: FINAL_IN + 0.008, sound: 'skull_fragments', at: 'head', volume: 0.88, pitch: 0.94 },
    { t: FINAL_IN + 0.02, call: 'spray:4' },
    { t: KILL + 0.03, sound: 'exec_takedown_gurgle', at: 'head', volume: 0.88, pitch: 0.70 },

    // Two-stage forward crowbar head lever — visceral flesh strain + two distinct loud bone cracks!
    { t: PUSH_START + 0.01, sound: 'exec_head_strain', at: 'head', volume: 0.95, pitch: 0.88 },
    { t: 1.745, sound: 'exec_chop_break', at: 'head', volume: 0.95, pitch: 0.86 },
    { t: 1.75, blood: 'head', amount: 0.85, dir: [-0.48, 0.62, -0.62] },
    { t: 1.75, kick: [-0.036, 0.016] },
    { t: 1.75, shake: 0.17 },
    { t: 1.845, sound: 'exec_neck_snap', at: 'nape', volume: 1.0, pitch: 0.84 },
    { t: 1.855, blood: 'nape', amount: 1.05, dir: [0.42, 0.56, 0.71] },
    { t: 1.855, fov: [-1.2, 0.14] },
    { t: 1.855, kick: [-0.048, -0.020] },
    { t: 1.855, shake: 0.21 },
    { t: 1.862, sound: 'bone_crack', at: 'head', volume: 0.82, pitch: 0.78 },

    // Violent double-wrench buried twist (metallic grind + skull crack) & brutal rip out.
    { t: TWIST_START + 0.01, sound: 'exec_knife_twist', at: 'head', volume: 1.0, pitch: 0.85 },
    { t: TWIST_START + 0.015, sound: 'katana_exec_stab_twist', at: 'head', volume: 0.95, pitch: 0.86 },
    { t: TWIST_MID - 0.005, sound: 'exec_elbow_snap', at: 'head', volume: 0.92, pitch: 0.78 },
    { t: TWIST_MID, blood: 'head', amount: 1.15, dir: [0.64, 0.52, -0.56] },
    { t: TWIST_MID, kick: [0.024, 0.042] },
    { t: TWIST_MID, shake: 0.22 },
    { t: TWIST_MID + 0.01, sound: 'skull_fragments', at: 'head', volume: 0.78, pitch: 0.90 },
    { t: TWIST_END + 0.005, sound: 'exec_knife_rip', at: 'head', volume: 1.0, pitch: 0.86 },
    { t: TWIST_END + 0.012, sound: 'exec_takedown_pull', at: 'head', volume: 0.88, pitch: 0.82 },
    { t: TWIST_END + 0.012, kick: [0.068, -0.028] },
    { t: TWIST_END + 0.012, shake: 0.24 },
    { t: TWIST_END + 0.015, sound: 'exec_bleed_gush', at: 'nape', volume: 1.0 },
    { t: TWIST_END + 0.015, blood: 'head', amount: 1.45, dir: [-0.52, 0.74, -0.43] },
    { t: TWIST_END + 0.018, sound: 'blood_spray_short', at: 'head', volume: 0.75 },
    { t: TWIST_END + 0.032, blood: 'head', amount: 1.10, dir: [0.46, 0.68, -0.57] },

    // Heavy armored face-down collapse.
    { t: 2.25, sound: 'ragdoll_armor_thud', at: 'sternum', volume: 1.0, pitch: 0.78 },
    { t: 2.27, sound: 'ragdoll_impact_hard', at: 'sternum', volume: 0.88, pitch: 0.76 },
  ] as Cue[]).sort((a, b) => a.t - b.t),
  // Heavy dead-weight slump forward (region 'chest' keeps Brute's armored head intact instead of bursting it).
  kill: {
    type: 'slash',
    region: 'chest',
    at: 'nape',
    dir: [0, -0.35, 0.94],
    force: 8,
    over: 80,
  },
  contact: { t: FINAL_IN + 0.016, at: 'head', off: FINAL_OFF, prop: 'knife', socket: 'muzzle' },
  hooks: { begin, frame, cue, end },
};

export default scene;
