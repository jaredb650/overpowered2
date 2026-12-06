/**
 * Execution `takedownBrute` — Brute-specific rear knife takedown ("Agincourt", 2.40 s, `back` body):
 *   Brutes carry a heavy rear armor slab extending ~0.52 m behind the chest bone (`data.ts`), so standard
 *   standing rear takedowns clip straight inside the backplate. Instead, this longer, more vicious takedown
 *   drops the Brute first and works the Shiv through the gaps around his dark blast collar:
 *
 *   0.00–0.18  Player glides 0.85 m behind his right side (`side: 0.06`, clear of the backplate), aiming at `nape`
 *              (`framingError < 1 deg` at `GLIDE_END`). Reverse-grip Shiv (`gripRrev`) draws low at the right hip.
 *   0.18–0.34  Eye drops low behind his right knee (`~0.76 m` off floor, underneath the upper backplate); right
 *              hand coils wide low-left (`31%` across, 40 ms loaded hold `0.30–0.34`).
 *   0.34–0.45  Hamstring slash: hard backhand slice across the back of his right knee (`kneeR` at `0.40`, whip out
 *              to `80%` across by `0.45`). Slash wound, blood burst, low-pitched Brute grunt; right knee buckles.
 *   0.45–0.70  Brute slams down onto both knees (`kneel: 1, drop: 0.27, bend: 0.30`), pitching his backplate
 *              forward below eye level. Player backs out slightly while rising past his backpack vent, then steps
 *              tight (`+0.60 m`) directly behind his collar (right hand reorients inside `TURNS[0] = [0.45, 0.84]`).
 *   0.70–0.78  Left palm clamps firmly onto the dark upper-left rim of his neck armor (blast collar) to hold him.
 *   0.78–1.44  Three rapid, high-overhead Agincourt armor-gap stabs inside the blast collar (each raises the full
 *              17.6 cm silver blade above the collar, holds 40 ms at apex, slams down in 55 ms with `plungeEase`):
 *                1. Right side of neck (apex `0.85–0.89`, plunge `0.945`)
 *                2. Left side of neck  (apex `1.06–1.10`, plunge `1.155`, diagonal down-left from high center-right)
 *                3. Back of neck / nape (apex `1.27–1.31`, plunge `1.365`)
 *   1.44–1.645 Stab 4 — Back of skull (occiput): high overhead cock-back (`1.525`), 60 ms tense hang (`1.525–1.585`),
 *              brutal forward-angled ram straight into the back of the helmet/skull (`killAt = 1.635`, `S4_IN = 1.645`:
 *              `TAKEDOWN` reward, silenced, `exec_skull_puncture` + `armour_crunch` + `skull_fragments`).
 *   1.645–1.915 Two-stage forward crowbar lever: 40 ms heavy bone-seat hit-stop, then violently crank the buried knife
 *              forward and down (~44 deg blade lever, strain tremor), breaking his head hard down into his chest
 *              (`head: -0.18 -> +1.38, bend: 0.24 -> 0.82`) with `exec_head_strain`, `exec_chop_break`, and `exec_neck_snap`.
 *   1.915–2.13 Violent double-wrench twist & rip-out: crank buried blade `-10 -> -85 -> +15 deg` (`TURNS[1]`)
 *              with torque shudder, metallic bone grind (`exec_knife_twist` + `katana_exec_stab_twist`), and
 *              `exec_elbow_snap`, then rip free (`2.035–2.13`) to high right apex with arterial gush; left hand releases.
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

/** Phase A — wide backhand hamstring slash behind right knee (40 ms loaded coil at left before whip). */
export const HAM_COIL = 0.30;
export const HAM_WIND = 0.34;
export const HAM_HIT = 0.40;
export const HAM_END = 0.45;

/** Brute slams down onto both knees; player finishes rising & stepping in behind his collar. */
export const KNEE_DROP = 0.70;
/** Left hand clamps onto the dark upper-left rim of the Brute's neck armor collar. */
export const GRAB = 0.78;

/** Stab 1 — right side of neck: lift high right (70 ms), 40 ms apex hold, 55 ms explosive slam, 25 ms stick. */
export const S1_APEX = 0.85;
export const S1_WIND = 0.89;
export const S1_IN = 0.945;
export const S1_HOLD = 0.97;
export const S1_OUT = 1.02;

/** Stab 2 — left side of neck: rip high left (90 ms), 40 ms apex hold, 55 ms explosive slam, 25 ms stick. */
export const S2_APEX = 1.06;
export const S2_WIND = 1.10;
export const S2_IN = 1.155;
export const S2_HOLD = 1.18;
export const S2_OUT = 1.23;

/** Stab 3 — back of neck (nape): rip higher center (90 ms), 40 ms apex hold, 55 ms explosive slam, 25 ms stick. */
export const S3_APEX = 1.27;
export const S3_WIND = 1.31;
export const S3_IN = 1.365;
export const S3_HOLD = 1.39;
export const S3_OUT = 1.44;

/** Stab 4 — back of skull (fatal `KILL`): big overhead cock-back, 60 ms tense hang, 60 ms forward ram into occiput. */
export const S4_APEX = 1.525;
export const S4_WIND = 1.585;
export const KILL = 1.635;
export const S4_IN = 1.645;
/** 40 ms heavy bone-seat hit-stop, then two-stage forward crowbar lever cracking his head hard down into his chest. */
export const PUSH_START = 1.685;
export const PUSH_MID = 1.80;
export const PUSH_END = 1.915;
/** Violent double-wrench twist (`-10 -> -85 -> +15 deg`) buried inside the back of the skull (`TURNS[1]`). */
export const TWIST_START = 1.915;
export const TWIST_MID = 1.970;
export const TWIST_END = 2.035;
/** Sharp high rip straight out of the skull. */
export const PULL_END = 2.13;

/** Heavy face-down ragdoll handoff (no throw). */
export const RAGDOLL = 2.14;
/** Both hands withdraw low out of shot before `DRAW`; weapon starts coming back up. */
export const DRAW = 2.24;
export const LENGTH = 2.40;

/**
 * Deliberate blade-axis turn windows excluded from `gunRoll`:
 *   - `[0.45, 0.84]`: reorienting the Shiv from low horizontal backhand hamstring slash to overhead icepick stabs
 *   - `[1.89, 2.07]`: the violent double-wrench buried twist (`-10 -> -85 -> +15 deg`) before ripping free
 */
export const TURNS: readonly { from: number; to: number }[] = [
  { from: 0.45, to: 0.84 },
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
export const TWIST_PEAK = deg(-85);
export const TWIST_POST = deg(15);
/** Peak-to-peak wrench snap (`-85 -> +15 deg` = `100 deg`; total double-wrench excursion `175 deg`). */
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
export const STAB1_OFF: V3 = [-0.082, 0.022, 0.044];
/** Stab 2 — left side of neck (inside left rim of dark blast collar, clear of left hand on outer collar rim). */
export const STAB2_OFF: V3 = [0.068, 0.022, 0.044];
/** Stab 3 — back of neck (nape center gap between collar back rim and helmet base). */
export const STAB3_OFF: V3 = [0.0, 0.016, -0.008];
/** Stab 4 — center-back of skull / occiput (clearly higher than nape stab 3, anchored on `head` so knife levers the skull). */
export const STAB4_OFF: V3 = [0.0, 0.035, -0.125];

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
// Stab 4 drives forward-and-down straight into the back of his skull, then levers ~44 deg steep down like a crowbar.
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
  revKey(0.62, [0.26, -0.02, -0.34], DOWN_B, FWD_E, TWIST_PRE, 'inOut'),
  revKey(GRAB, [0.21, 0.11, -0.35], DOWN_B, FWD_E, TWIST_PRE, 'out'),
  // Approximate view keys across the 4 high-arc neck/skull stabs (overridden by live pose+bone lock in `hooks.frame`).
  revKey(S1_WIND, [0.18, 0.14, -0.35], [-0.20, -0.88, -0.43], FWD_E, TWIST_PRE, 'out'),
  revKey(S1_IN, [0.07, -0.04, -0.46], [-0.20, -0.88, -0.43], FWD_E, TWIST_PRE, 'in'),
  revKey(S2_WIND, [0.06, 0.14, -0.38], [-0.24, -0.86, -0.45], FWD_E, TWIST_PRE, 'out'),
  revKey(S2_IN, [-0.06, -0.04, -0.46], [-0.24, -0.86, -0.45], FWD_E, TWIST_PRE, 'in'),
  revKey(S3_WIND, [0.14, 0.17, -0.37], [-0.14, -0.84, -0.52], FWD_E, TWIST_PRE, 'out'),
  revKey(S3_IN, [0.01, -0.04, -0.46], [-0.14, -0.84, -0.52], FWD_E, TWIST_PRE, 'in'),
  revKey(S4_WIND, [0.16, 0.20, -0.35], SKULL_B, FWD_E, TWIST_PRE, 'out'),
  revKey(S4_IN, [0.01, 0.05, -0.44], SKULL_B, FWD_E, TWIST_PRE, 'in'),
  revKey(PUSH_END, [0.01, -0.10, -0.50], PUSH_B, FWD_E, TWIST_PRE, 'inOut'),
  revKey(TWIST_MID, [0.01, -0.10, -0.50], PUSH_B, FWD_E, TWIST_PEAK, 'out'),
  revKey(TWIST_END, [0.01, -0.10, -0.50], PUSH_B, FWD_E, TWIST_POST, 'inOut'),
  revKey(PULL_END, [0.19, 0.13, -0.35], PUSH_B, FWD_E, TWIST_POST, 'out'),
  revKey(2.19, [0.26, -0.28, -0.32], DOWN_B, FWD_E, TWIST_POST, 'in'),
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
// Frame hook: wide backhand hamstring slash + 4 high-overhead Agincourt armor-gap stabs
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
export const S1_APEX_GUARD: V3 = [0.18, 0.135, -0.35];   // guard (71%, 24%), tip (64%, 53%), wrist (86%, 11%)
export const S2_APEX_GUARD: V3 = [0.06, 0.130, -0.38];   // guard (57%, 27%), tip (52%, 53%), wrist (66%, 17%) — diagonal down-left
export const S3_APEX_GUARD: V3 = [0.14, 0.158, -0.37];   // guard (66%, 22%), tip (60%, 49%), wrist (78%,  9%)
export const S4_APEX_GUARD: V3 = [0.16, 0.190, -0.35];   // guard (69%, 14%), tip (62%, 36%), wrist (82%, 10%) — high cock-back aimed at skull back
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

interface StabSpec {
  point: VictimPoint;
  off: V3;
  blade: V3;
  apexGuard: V3;
  start: number;
  apexAt: number;
  wind: number;
  inAt: number;
  hold: number;
  outAt: number;
  gapWind: number;
  gapIn: number;
}

const STABS: readonly StabSpec[] = [
  { point: 'nape', off: STAB1_OFF, blade: [-0.20, -0.88, -0.43], apexGuard: S1_APEX_GUARD, start: GRAB, apexAt: S1_APEX, wind: S1_WIND, inAt: S1_IN, hold: S1_HOLD, outAt: S1_OUT, gapWind: GAP_WIND, gapIn: GAP_IN },
  { point: 'nape', off: STAB2_OFF, blade: [-0.24, -0.86, -0.45], apexGuard: S2_APEX_GUARD, start: S1_OUT, apexAt: S2_APEX, wind: S2_WIND, inAt: S2_IN, hold: S2_HOLD, outAt: S2_OUT, gapWind: GAP_WIND, gapIn: GAP_IN },
  { point: 'nape', off: STAB3_OFF, blade: [-0.14, -0.84, -0.52], apexGuard: S3_APEX_GUARD, start: S2_OUT, apexAt: S3_APEX, wind: S3_WIND, inAt: S3_IN, hold: S3_HOLD, outAt: S3_OUT, gapWind: GAP_WIND, gapIn: 0.014 },
];

/** Nominal guard-to-skin distance profile along blade across the 4 neck/skull stabs (metres). */
export function neckGuardGap(t: number): number {
  for (const s of STABS) {
    if (t <= s.outAt) {
      if (t <= s.apexAt) return GAP_OUT + (s.gapWind - GAP_OUT) * outQuad(seg(t, s.start, s.apexAt));
      if (t <= s.wind) return s.gapWind;
      if (t <= s.inAt) return s.gapWind + (s.gapIn - s.gapWind) * plungeEase(seg(t, s.wind, s.inAt));
      if (t <= s.hold) return s.gapIn;
      return s.gapIn + (GAP_OUT - s.gapIn) * outQuad(seg(t, s.hold, s.outAt));
    }
  }
  // Stab 4 — back of skull: big cock-back, 60 ms pause, forward ram, hit-stop + buried crowbar lever & twist, violent rip-out.
  if (t <= S4_APEX) return GAP_OUT + (GAP_WIND_FINAL - GAP_OUT) * outQuad(seg(t, S3_OUT, S4_APEX));
  if (t <= S4_WIND) return GAP_WIND_FINAL;
  if (t <= S4_IN) return GAP_WIND_FINAL + (GAP_IN_FINAL - GAP_WIND_FINAL) * plungeEase(seg(t, S4_WIND, S4_IN));
  if (t <= PUSH_END) return GAP_IN_FINAL - 0.004 * leverEase(seg(t, PUSH_START, PUSH_END));
  if (t <= TWIST_END) return GAP_IN_FINAL - 0.004;
  if (t <= PULL_END) return (GAP_IN_FINAL - 0.004) + (GAP_PULL - (GAP_IN_FINAL - 0.004)) * outQuad(seg(t, TWIST_END, PULL_END));
  return GAP_PULL;
}

/** Twist angle (radians) about the blade axis: double-wrench `-10 -> -85 -> +15 deg` inside [TWIST_START..TWIST_END]. */
export function bladeTwist(t: number): number {
  if (t <= TWIST_START) return TWIST_PRE;
  if (t >= TWIST_END) return TWIST_POST;
  if (t <= TWIST_MID) {
    return TWIST_PRE + (TWIST_PEAK - TWIST_PRE) * outQuad(seg(t, TWIST_START, TWIST_MID));
  }
  // Heavy bite against skull bone, then violent 100 deg reverse snap.
  const u = seg(t, TWIST_MID, TWIST_END);
  const w = u < 0.55 ? 0.65 * inQuad(u / 0.55) : 0.65 + 0.35 * outQuad((u - 0.55) / 0.45);
  return TWIST_PEAK + (TWIST_POST - TWIST_PEAK) * w;
}

/** Hamstring slash hook weight (0..1). */
export const hamWeight = (t: number): number =>
  inOut(seg(t, GLIDE_END + 0.02, HAM_COIL - 0.04)) * (1 - inOut(seg(t, HAM_END, HAM_END + 0.07)));

/** Neck/skull 4-stab hook weight (0..1). */
export const neckWeight = (t: number): number =>
  inOut(seg(t, GRAB - 0.05, S1_APEX - 0.02)) * (1 - inOut(seg(t, PULL_END, PULL_END + 0.07)));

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

/**
 * Computes live view-space target skin entry (`outTarget`), desired guard position (`outGuard`), and blade axis
 * (`outDir`) across all 4 overhead neck/skull stabs:
 *   - Straight-out extraction along the previous wound channel (`hold..outAt`) so the blade never drags sideways
 *   - High overhead raise back toward the player's face (`start..apexAt`) for dramatic silhouette & clear sleeve reach
 *   - Loaded anticipation hold (`apexAt..wind`, +8 mm micro-tension raise) before each explosive `plungeEase` slam
 *   - Exact bone-locked skin/skull contact on impact, forward shove, twist, and high bloody wrench-out
 */
function sampleNeckPose(
  api: SceneApi,
  t: number,
  outGuard: THREE.Vector3,
  outTarget: THREE.Vector3,
  outDir: THREE.Vector3,
): void {
  for (let i = 0; i < STABS.length; i++) {
    const s = STABS[i]!;
    if (t > s.outAt) continue;
    api.toView(victimPoint(api.char, s.point, s.off, _world), outTarget);
    outDir.set(s.blade[0], s.blade[1], s.blade[2]).normalize();
    _inGuard.copy(outTarget).addScaledVector(outDir, -s.gapIn);
    _apex.set(s.apexGuard[0], s.apexGuard[1], s.apexGuard[2]);

    if (t <= s.apexAt) {
      const u = outQuad(seg(t, s.start, s.apexAt));
      if (i === 0) {
        // Rise from post-grab ready guard right above his right shoulder up to S1_APEX_GUARD.
        _prevGuard.set(0.21, 0.06, -0.35);
      } else {
        const p = STABS[i - 1]!;
        api.toView(victimPoint(api.char, p.point, p.off, _world), _prevTarget);
        _prevBlade.set(p.blade[0], p.blade[1], p.blade[2]).normalize();
        _prevGuard.copy(_prevTarget).addScaledVector(_prevBlade, -GAP_OUT);
        outDir.lerpVectors(_prevBlade, outDir, inOut(seg(t, s.start, s.apexAt))).normalize();
      }
      outGuard.lerpVectors(_prevGuard, _apex, u);
      return;
    }
    if (t <= s.wind) {
      // Loaded anticipation pause at apex (+8 mm upward tension drift so the raise feels alive).
      const h = seg(t, s.apexAt, s.wind);
      outGuard.copy(_apex);
      outGuard.y += 0.008 * outQuad(h);
      return;
    }
    if (t <= s.inAt) {
      // Explosive downward slam from raised apex straight into the bone-locked neck gap.
      const u = plungeEase(seg(t, s.wind, s.inAt));
      _apex.y += 0.008;
      outGuard.lerpVectors(_apex, _inGuard, u);
      return;
    }
    if (t <= s.hold) {
      outGuard.copy(_inGuard);
      return;
    }
    // Straight extraction along the blade channel before arcing up to the next overhead apex.
    const u = outQuad(seg(t, s.hold, s.outAt));
    outGuard.copy(outTarget).addScaledVector(outDir, -(s.gapIn + (GAP_OUT - s.gapIn) * u));
    return;
  }

  // Stab 4 — back of skull: high cock-back, 60 ms tense hang, forward ram into occiput, 40 ms hit-stop,
  // two-stage 44 deg crowbar lever with strain tremor, double-wrench twist shudder, and brutal high rip-out.
  const prev = STABS[2]!;
  api.toView(victimPoint(api.char, 'head', STAB4_OFF, _world), outTarget);
  const pushU = leverEase(seg(t, PUSH_START, PUSH_END));
  outDir.set(
    SKULL_B[0] + (PUSH_B[0] - SKULL_B[0]) * pushU,
    SKULL_B[1] + (PUSH_B[1] - SKULL_B[1]) * pushU,
    SKULL_B[2] + (PUSH_B[2] - SKULL_B[2]) * pushU,
  ).normalize();
  _apex.set(S4_APEX_GUARD[0], S4_APEX_GUARD[1], S4_APEX_GUARD[2]);

  if (t <= S4_APEX) {
    const u = outQuad(seg(t, S3_OUT, S4_APEX));
    api.toView(victimPoint(api.char, prev.point, prev.off, _world), _prevTarget);
    _prevBlade.set(prev.blade[0], prev.blade[1], prev.blade[2]).normalize();
    _prevGuard.copy(_prevTarget).addScaledVector(_prevBlade, -GAP_OUT);
    outDir.lerpVectors(_prevBlade, outDir, inOut(seg(t, S3_OUT, S4_APEX))).normalize();
    outGuard.lerpVectors(_prevGuard, _apex, u);
    return;
  }
  if (t <= S4_WIND) {
    // Tense 60 ms overhead cock-back (+14 mm lift, +8 mm pull-back) before driving into the back of his skull.
    const h = outQuad(seg(t, S4_APEX, S4_WIND));
    outGuard.copy(_apex);
    outGuard.y += 0.014 * h;
    outGuard.z += 0.008 * h;
    return;
  }
  const buryGap = GAP_IN_FINAL - 0.004 * pushU;
  _inGuard.copy(outTarget).addScaledVector(outDir, -buryGap);
  if (t <= S4_IN) {
    const u = plungeEase(seg(t, S4_WIND, S4_IN));
    _apex.y += 0.014;
    _apex.z += 0.008;
    outGuard.lerpVectors(_apex, _inGuard, u);
    return;
  }
  if (t <= PUSH_START) {
    // 40 ms heavy bone-seat hit-stop with micro-impact crunch jitter.
    const j = 1 - seg(t, S4_IN, PUSH_START);
    outGuard.copy(_inGuard);
    outGuard.x += Math.sin(t * 145) * 0.0028 * j;
    outGuard.y += Math.cos(t * 170) * 0.0024 * j;
    return;
  }
  if (t <= PUSH_END) {
    // Brutal straining tremor while crowbar-levering his skull forward and cracking his neck.
    const env = Math.sin(seg(t, PUSH_START, PUSH_END) * Math.PI);
    outGuard.copy(_inGuard);
    outGuard.x += Math.sin(t * 120) * 0.0045 * env;
    outGuard.y += Math.cos(t * 155) * 0.0032 * env;
    return;
  }
  if (t <= TWIST_END) {
    // Violent lateral torque shudder as the buried blade double-wrenches (-10 -> -85 -> +15 deg) through skull bone.
    const env = Math.sin(seg(t, TWIST_START, TWIST_END) * Math.PI);
    outGuard.copy(_inGuard);
    outGuard.x += Math.sin(t * 135) * 0.0055 * env;
    outGuard.y += Math.cos(t * 110) * 0.0038 * env;
    return;
  }
  // Resistant initial pop straight back out of skull bone, then explosive rip high up-right.
  const pu = seg(t, TWIST_END, PULL_END);
  _apex.set(PULL_APEX_GUARD[0], PULL_APEX_GUARD[1], PULL_APEX_GUARD[2]);
  if (pu < 0.30) {
    const k = inQuad(pu / 0.30);
    outGuard.copy(outTarget).addScaledVector(outDir, -(buryGap + 0.085 * k));
  } else {
    _prevGuard.copy(outTarget).addScaledVector(outDir, -(buryGap + 0.085));
    outGuard.lerpVectors(_prevGuard, _apex, outQuad((pu - 0.30) / 0.70));
  }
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

  // Phase A: wide low backhand hamstring slash across `kneeR`:
  //   - Coil wide low-left (`HAM_COIL_GUARD` ~31% across, 40 ms loaded hold with -12 mm extra pull)
  //   - Accelerate (`inQuad`) straight through bone-locked `kneeR` right at `HAM_HIT` (0.40 s)
  //   - Whip wide right (`HAM_END_GUARD` ~80% across, `outQuad`) for ~49% guard / ~64% wrist horizontal sweep
  const hw = hamWeight(t);
  if (hw > 0 && alive) {
    _bladeDir.set(SLASH_B[0], SLASH_B[1], SLASH_B[2]).normalize();
    _edgeHint.set(SLASH_E[0], SLASH_E[1], SLASH_E[2]).normalize();
    knifeBasis(_bladeDir, _edgeHint, 0, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, hw);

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
      _palm.x -= 0.012 * outQuad(seg(t, HAM_COIL, HAM_WIND));
    } else if (t <= HAM_HIT) {
      _apex.x -= 0.012;
      _palm.lerpVectors(_apex, _inGuard, inQuad(seg(t, HAM_WIND, HAM_HIT)));
    } else {
      _desGuard.set(HAM_END_GUARD[0], HAM_END_GUARD[1], HAM_END_GUARD[2]);
      _palm.lerpVectors(_inGuard, _desGuard, outQuad(seg(t, HAM_HIT, HAM_END)));
    }

    _fix.copy(_palm).sub(_guard);
    r.position.addScaledVector(_fix, hw);
    clampViewReach(r.position, MAX_ARM_REACH_R);
    keepSleeveHidden(r.position, SHOULDER_R, viewCamera.position, tanV, aspect, 0.06);
    restoreBlade(prop);
    return;
  }

  // Phase B: four high-overhead Agincourt armor-gap stabs (R neck, L neck, nape, skull base) + push + twist-out.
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
    // Throw body weight hard forward over his shoulders as the knife crowbar-levers his skull down.
    { t: PUSH_MID, fwd: 0.72, right: -0.03, ease: 'out' },
    { t: PUSH_END, fwd: 0.78, right: -0.03, ease: 'inOut' },
    { t: TWIST_END, fwd: 0.76, right: -0.01, ease: 'inOut' },
    // Sharp pull back as the blade rips free from the back of his skull.
    { t: PULL_END, fwd: 0.54, right: -0.03, ease: 'out' },
    { t: LENGTH - 0.04, fwd: 0.28, right: -0.03, ease: 'inOut' },
  ],
  // Zero yaw/pitch at GLIDE_END (0.18 s) so framingError stays < 1 deg.
  // Framing adds `drop: 0.25 m`; camera `drop` adds on top:
  //   - During hamstring slash: +0.80 -> 1.05 m total drop (eye right behind right knee), pitch -1.18 lifts knee up to center.
  //   - During collar grab & 4 stabs: -0.44 -> -0.19 m total drop (towering over lowered backplate), pitch ~0..+0.05 centers collar & helmet.
  camera: [
    { t: GLIDE_END, yaw: 0, pitch: 0, drop: 0.05 },
    { t: HAM_COIL, yaw: 0.04, pitch: -1.16, drop: 0.79, ease: 'inOut' },
    { t: HAM_WIND, yaw: 0.045, pitch: -1.16, drop: 0.80 },
    { t: HAM_HIT, yaw: -0.06, pitch: -1.19, drop: 0.81, ease: 'in' },
    { t: HAM_END, yaw: -0.14, pitch: -1.12, drop: 0.76, ease: 'out' },
    // Rise straight up FIRST so eye clears the top of the red backplate before stepping in.
    { t: 0.56, yaw: 0, pitch: -0.12, drop: -0.36, ease: 'inOut' },
    { t: KNEE_DROP, yaw: 0, pitch: 0.06, drop: -0.45, ease: 'out' },
    { t: GRAB, yaw: 0.01, pitch: 0.07, drop: -0.46, ease: 'out' },
    // Stab 1 (R neck): raise/load high -> slam down hard.
    { t: S1_APEX, yaw: -0.02, pitch: 0.11, drop: -0.49, ease: 'out' },
    { t: S1_WIND, yaw: -0.025, pitch: 0.12, drop: -0.50 },
    { t: S1_IN, yaw: -0.055, pitch: -0.04, drop: -0.37, ease: 'in' },
    // Stab 2 (L neck): rip up & yaw slightly left -> slam down hard.
    { t: S2_APEX, yaw: 0.08, pitch: 0.11, drop: -0.49, ease: 'out' },
    { t: S2_WIND, yaw: 0.09, pitch: 0.12, drop: -0.50 },
    { t: S2_IN, yaw: 0.125, pitch: -0.04, drop: -0.37, ease: 'in' },
    // Stab 3 (back of neck / nape): rip higher center -> slam down hard.
    { t: S3_APEX, yaw: 0.01, pitch: 0.13, drop: -0.50, ease: 'out' },
    { t: S3_WIND, yaw: 0.01, pitch: 0.14, drop: -0.51 },
    { t: S3_IN, yaw: 0.01, pitch: -0.05, drop: -0.36, ease: 'in' },
    // Stab 4 (back of skull): big overhead cock-back + tense hang -> brutal forward ram.
    { t: S4_APEX, yaw: -0.02, pitch: 0.19, drop: -0.55, ease: 'out' },
    { t: S4_WIND, yaw: -0.025, pitch: 0.21, drop: -0.56 },
    { t: S4_IN, yaw: 0.01, pitch: 0.06, drop: -0.46, ease: 'in' },
    // Keep camera pitched cleanly above the backplate so his helmet visibly dives across mid-frame and right sleeve stays off-screen.
    { t: PUSH_MID, yaw: -0.01, pitch: 0.07, drop: -0.44, ease: 'out' },
    { t: PUSH_END, yaw: 0.015, pitch: 0.06, drop: -0.42, ease: 'in' },
    // Violent double-wrench buried twist jerk (CCW yank -> hard CW snap) & snappy high wrench-out.
    { t: TWIST_MID, yaw: -0.025, pitch: 0.06, drop: -0.42, ease: 'out' },
    { t: TWIST_END, yaw: 0.06, pitch: 0.05, drop: -0.41, ease: 'in' },
    { t: PULL_END, yaw: -0.035, pitch: 0.14, drop: -0.49, ease: 'out' },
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
    // 0.78: collar seized — jolted back slightly, hands come up weakly.
    { t: GRAB, shape: { ...HANDS_GRAB_COLLAR, drop: 0.27, kneel: 1, bend: 0.26, roll: -0.02, head: 0.06, tremble: 2.0 }, rate: 20, pull: 0, lift: 0, yaw: 0 },
    // Stab 1 (R neck) — head snaps left.
    { t: S1_IN, shape: { ...HANDS_GRAB_COLLAR, drop: 0.275, kneel: 1, bend: 0.30, roll: -0.09, head: 0.10, turn: 0.26, tremble: 2.4 }, rate: 26, pull: 0, lift: 0, yaw: 0 },
    // Stab 2 (L neck) — head snaps right.
    { t: S2_IN, shape: { ...HANDS_WEAK, drop: 0.28, kneel: 1, bend: 0.33, roll: 0.09, head: 0.14, turn: -0.26, tremble: 2.4 }, rate: 26, pull: 0, lift: 0, yaw: 0 },
    // Stab 3 (back of neck) — head & shoulders hunch forward, strength draining.
    { t: S3_IN, shape: { ...HANDS_WEAK, drop: 0.285, kneel: 1, bend: 0.38, roll: 0.0, head: 0.22, turn: 0, tremble: 2.1 }, rate: 24, pull: 0, lift: 0, yaw: 0 },
    // Yanked slightly upright during Stab 4 cock-back so the entire back of his skull faces the player squarely.
    { t: S4_WIND, shape: { ...HANDS_WEAK, drop: 0.275, kneel: 1, bend: 0.24, roll: 0.0, head: -0.18, turn: 0, tremble: 1.8 }, rate: 20, pull: 0, lift: 0, yaw: 0 },
    // Stab 4 (back of skull, lethal) — violent puncture jolt forward, hands go slack.
    { t: S4_IN, shape: { ...HANDS_LIMP, drop: 0.285, kneel: 1, bend: 0.32, roll: 0.0, head: 0.14, turn: 0, tremble: 2.8 }, rate: 34, pull: 0, lift: 0, yaw: 0 },
    // 40 ms heavy bone-seat hit-stop before the forward crowbar crank begins.
    { t: PUSH_START, shape: { ...HANDS_LIMP, drop: 0.288, kneel: 1, bend: 0.34, roll: 0.01, head: 0.18, turn: 0.02, tremble: 3.2 }, rate: 30, pull: 0, lift: 0, yaw: 0 },
    // Stage 1 of crowbar lever (first heavy bone crack).
    { t: PUSH_MID, shape: { ...HANDS_LIMP, drop: 0.295, kneel: 1, bend: 0.56, roll: 0.04, head: 0.72, turn: 0.06, tremble: 3.6 }, rate: 30, pull: 0, lift: 0, yaw: 0 },
    // Stage 2 of crowbar lever (deep cervical snap — chin crushed straight down into his chest).
    { t: PUSH_END, shape: { ...HANDS_LIMP, drop: 0.31, kneel: 1, bend: 0.82, roll: 0.05, head: 1.38, turn: 0.08, tremble: 3.0 }, rate: 32, pull: 0, lift: 0, yaw: 0 },
    // Violent double-wrench twist inside the cracked occiput — skull wrenches one way then snaps hard back across.
    { t: TWIST_MID, shape: { ...HANDS_LIMP, drop: 0.31, kneel: 1, bend: 0.81, roll: 0.10, head: 1.35, turn: 0.20, tremble: 4.2 }, rate: 34, pull: 0, lift: 0, yaw: 0 },
    { t: TWIST_END, shape: { ...HANDS_LIMP, drop: 0.31, kneel: 1, bend: 0.78, roll: -0.16, head: 1.30, turn: -0.30, tremble: 4.2 }, rate: 36, pull: 0, lift: 0, yaw: 0 },
    // Brutal wrench-out — skull jerks back up from the pull right before dead-weight ragdoll slump.
    { t: PULL_END, shape: { ...HANDS_LIMP, drop: 0.295, kneel: 1, bend: 0.56, roll: 0.04, head: 0.78, turn: 0.06, tremble: 0.4 }, rate: 28, pull: 0, lift: 0, yaw: 0 },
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
    { t: S1_WIND, sound: 'knife_swing', at: 'nape', volume: 0.60, pitch: 1.08 },
    { t: S1_IN, sound: 'exec_knife_stab', at: 'nape', volume: 0.95, pitch: 1.04 },
    { t: S1_IN, sound: 'blood_spray_short', at: 'nape', volume: 0.54 },
    { t: S1_IN, blood: 'nape', amount: 0.95, dir: [-0.82, 0.45, 0.35] },
    {
      t: S1_IN, mark: 'nape', severity: 0.8, type: 'slash',
      entry: { at: 'nape', off: STAB1_OFF },
      bone: HB.neck,
      dir: [0.45, -0.78, 0.42],
      stab: { blade: 'knife', through: false, edge: [0, 0, 1], snap: true },
    },
    { t: S1_IN, kick: [-0.044, 0.016] },
    { t: S1_IN, shake: 0.26 },
    { t: S1_IN + 0.01, sound: 'exec_stab_grunt', at: 'head', volume: 0.75, pitch: 0.72 },

    // Stab 2 — left side of neck.
    { t: S2_WIND, sound: 'knife_swing', at: 'nape', volume: 0.62, pitch: 1.02 },
    { t: S2_IN, sound: 'exec_takedown_stab', at: 'nape', volume: 0.95, pitch: 1.0 },
    { t: S2_IN, sound: 'blood_spray_short', at: 'nape', volume: 0.56 },
    { t: S2_IN, blood: 'nape', amount: 1.0, dir: [0.82, 0.45, 0.35] },
    {
      t: S2_IN, mark: 'nape', severity: 0.8, type: 'slash',
      entry: { at: 'nape', off: STAB2_OFF },
      bone: HB.neck,
      dir: [-0.45, -0.78, 0.42],
      stab: { blade: 'knife', through: false, edge: [0, 0, 1], snap: true },
    },
    { t: S2_IN, kick: [-0.044, -0.016] },
    { t: S2_IN, shake: 0.28 },

    // Stab 3 — back of neck (nape).
    { t: S3_WIND, sound: 'knife_swing', at: 'nape', volume: 0.66, pitch: 0.94 },
    { t: S3_IN, sound: 'exec_knife_stab', at: 'nape', volume: 1.0, pitch: 0.90 },
    { t: S3_IN, sound: 'blood_spray_short', at: 'nape', volume: 0.60 },
    { t: S3_IN, blood: 'nape', amount: 1.15, dir: [-0.35, 0.88, -0.32] },
    {
      t: S3_IN, mark: 'nape', severity: 0.9, type: 'slash',
      entry: { at: 'nape', off: STAB3_OFF },
      bone: HB.neck,
      dir: [0, -0.76, 0.65],
      stab: { blade: 'knife', through: false, edge: [1, 0, 0], snap: true },
    },
    { t: S3_IN, kick: [-0.050, 0.0] },
    { t: S3_IN, fov: [-2.2, 0.14] },
    { t: S3_IN, shake: 0.32 },
    { t: S3_IN + 0.01, sound: 'exec_stab_grunt', at: 'head', volume: 0.68, pitch: 0.68 },

    // Stab 4 — brutal forward ram straight into the back of his skull (fatal blow).
    { t: S4_WIND, sound: 'knife_swing', at: 'head', volume: 0.84, pitch: 0.80 },
    { t: KILL, sound: 'exec_skull_puncture', at: 'head', volume: 1.0, pitch: 0.90 },
    { t: KILL, sound: 'armour_crunch', at: 'head', volume: 0.56, pitch: 1.16 },
    { t: KILL, sound: 'exec_takedown_stab', at: 'head', volume: 0.90, pitch: 0.80 },
    { t: KILL, sound: 'blood_spray_short', at: 'head', volume: 0.72 },
    {
      t: KILL, mark: 'head', severity: 1.0, type: 'slash',
      entry: { at: 'head', off: STAB4_OFF },
      bone: HB.head,
      dir: [0, -0.25, 0.97],
      stab: { blade: 'knife', through: false, edge: [1, 0, 0], snap: true },
    },
    { t: KILL, kick: [-0.082, 0.018] },
    { t: KILL, fov: [-5.6, 0.22] },
    { t: KILL, shake: 0.56 },
    { t: S4_IN, blood: 'head', amount: 1.5, dir: [0.32, 0.72, -0.62] },
    { t: S4_IN + 0.008, sound: 'skull_fragments', at: 'head', volume: 0.88, pitch: 0.94 },
    { t: S4_IN + 0.01, blood: 'head', amount: 0.9, dir: [-0.52, 0.54, -0.66] },
    { t: KILL + 0.03, sound: 'exec_takedown_gurgle', at: 'head', volume: 0.88, pitch: 0.70 },

    // Two-stage forward crowbar head lever — visceral flesh strain + two distinct loud bone cracks!
    { t: PUSH_START + 0.01, sound: 'exec_head_strain', at: 'head', volume: 0.95, pitch: 0.88 },
    { t: 1.745, sound: 'exec_chop_break', at: 'head', volume: 0.95, pitch: 0.86 },
    { t: 1.75, blood: 'head', amount: 0.85, dir: [-0.48, 0.62, -0.62] },
    { t: 1.75, kick: [-0.036, 0.016] },
    { t: 1.75, shake: 0.30 },
    { t: 1.845, sound: 'exec_neck_snap', at: 'nape', volume: 1.0, pitch: 0.84 },
    { t: 1.855, blood: 'nape', amount: 1.05, dir: [0.42, 0.56, 0.71] },
    { t: 1.855, fov: [-3.2, 0.14] },
    { t: 1.855, kick: [-0.048, -0.020] },
    { t: 1.855, shake: 0.38 },
    { t: 1.862, sound: 'bone_crack', at: 'head', volume: 0.82, pitch: 0.78 },

    // Violent double-wrench buried twist (metallic grind + skull crack) & brutal rip out.
    { t: TWIST_START + 0.01, sound: 'exec_knife_twist', at: 'head', volume: 1.0, pitch: 0.85 },
    { t: TWIST_START + 0.015, sound: 'katana_exec_stab_twist', at: 'head', volume: 0.95, pitch: 0.86 },
    { t: TWIST_MID - 0.005, sound: 'exec_elbow_snap', at: 'head', volume: 0.92, pitch: 0.78 },
    { t: TWIST_MID, blood: 'head', amount: 1.15, dir: [0.64, 0.52, -0.56] },
    { t: TWIST_MID, kick: [0.024, 0.042] },
    { t: TWIST_MID, shake: 0.40 },
    { t: TWIST_MID + 0.01, sound: 'skull_fragments', at: 'head', volume: 0.78, pitch: 0.90 },
    { t: TWIST_END + 0.005, sound: 'exec_knife_rip', at: 'head', volume: 1.0, pitch: 0.86 },
    { t: TWIST_END + 0.012, sound: 'exec_takedown_pull', at: 'head', volume: 0.88, pitch: 0.82 },
    { t: TWIST_END + 0.012, kick: [0.068, -0.028] },
    { t: TWIST_END + 0.012, shake: 0.42 },
    { t: TWIST_END + 0.015, sound: 'exec_bleed_gush', at: 'nape', volume: 1.0 },
    { t: TWIST_END + 0.015, blood: 'head', amount: 1.45, dir: [-0.52, 0.74, -0.43] },
    { t: TWIST_END + 0.018, sound: 'blood_spray_short', at: 'head', volume: 0.75 },
    { t: TWIST_END + 0.032, blood: 'head', amount: 1.10, dir: [0.46, 0.68, -0.57] },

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
