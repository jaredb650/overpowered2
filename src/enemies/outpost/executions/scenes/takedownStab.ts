/**
 * Execution `takedownStab` (Piece 2 — rear knife takedown A, "neck stab", 1.30 s):
 *   0.00–0.18  Player glides to 0.50 m behind him, slightly left (`side: -0.06`), eye slightly above his head looking
 *              down at his nape and right shoulder. Right hand draws the Shiv in reverse grip (`gripRrev`, blade down
 *              out of little-finger side, cutting edge forward) low at right hip; left hand rises open from low left.
 *   0.18–0.26  Left hand clamps over his mouth and jaw from behind, yanking his head back ~15 deg and 6 cm to player's
 *              left. His shoulders jerk up and both hands fly up toward the player's wrist (bent elbows, small `flare`).
 *   0.26–0.40  Wind-up: right fist rises ~25 cm above his right shoulder, elbow up and out, blade pointing straight
 *              down at the soft notch where neck meets right shoulder (above collarbone, top of trapezius).
 *   0.40–0.46  Plunge: right fist drives straight down ~0.20 m into the notch and down into his chest (`clipBlade`
 *              shortens the blade dynamically to the exact guard-to-skin gap so nothing ever pokes out the other side).
 *              Fatal kill confirmation at `killAt = 0.44` (reward + silence); knees dip 4 cm, hands freeze on wrist.
 *   0.46–0.70  Hold buried; at 0.58 s, one short ~85 deg quarter twist about the blade (inside `turns: [0.52..0.65]`,
 *              so `gunRoll` stays near 0 deg outside `turns`). He shudders and sags, knees bending ~0.10 m.
 *   0.70–0.95  Pull knife straight up and out in one motion with blood arc; left hand keeps his mouth and lowers him
 *              limp onto his knees, tipping gently forward.
 *   0.95–1.30  Ragdoll release at `ragdollAt = 0.95` (gentle face-down fall, no fling/throw). Both hands withdraw low
 *              out of shot before `drawAt = 1.15`; gun returns by 1.30 s as camera eases back to normal height/level.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inCubic, inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';
import { BLADE_LEN, GUARD_Z, TIP_Z, clipBlade, restoreBlade } from './knife';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Glide settles behind him (matches engine `GLIDE_TAKEDOWN`). */
export const GLIDE_END = 0.18;
/** Left hand clamps over his mouth and jaw from behind, yanking his head back and left. */
export const CLAMP = 0.26;
/** Right fist reaches wind-up apex (~25 cm above top of his right shoulder), blade aimed straight down at notch. */
export const WINDUP = 0.40;
/** Fatal kill confirmation (reward + silence) during the downward plunge while he stays animated until `RAGDOLL`. */
export const KILL = 0.44;
/** End of the ~0.20 m straight-down plunge: blade buried into collarbone/trapezius notch. */
export const PLUNGE = 0.46;
/** Quarter twist window (strictly inside `TURNS` [0.52..0.65] so `gunRoll` stays ~0 deg outside `turns`). */
export const TWIST_START = 0.54;
export const TWIST_MID = 0.58;
export const TWIST_END = 0.62;
/** End of buried hold; single-motion pull-out begins here. */
export const HOLD_END = 0.70;
/** Knife pulled cleanly up and out; left hand finishes lowering him onto his knees. */
export const PULL_END = 0.94;
/** Gentle ragdoll handoff (face down, no throw). */
export const RAGDOLL = 0.95;
/** Both hands low out of shot before here; player's weapon starts back up. */
export const DRAW = 1.15;
export const LENGTH = 1.30;

/** Deliberate quarter-twist window ignored by `gunRoll` (20 ms margin around [TWIST_START..TWIST_END]). */
export const TURNS: readonly { from: number; to: number }[] = [{ from: 0.52, to: 0.65 }];

// ---------------------------------------------------------------------------------------------
// Reverse grip (`gripRrev`) socket math (models/knife.ts; verified against real model in test)
// ---------------------------------------------------------------------------------------------

export const GRIP_REV = { contact: [-0.0135, -0.002, 0.004], side: [0, 0, -1], fingers: [0.32, -0.95, 0] } as const;

const gripQ = (() => {
  const z = new THREE.Vector3(-GRIP_REV.fingers[0], -GRIP_REV.fingers[1], -GRIP_REV.fingers[2]).normalize();
  const x = new THREE.Vector3(GRIP_REV.side[0], GRIP_REV.side[1], GRIP_REV.side[2]);
  x.addScaledVector(z, -x.dot(z)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
})();
/** Palm centre in hand space (kit/model.ts `hand`). */
const PALM_IN_HAND = new THREE.Vector3(0, -0.027, -0.062);
const wristG = new THREE.Vector3(GRIP_REV.contact[0], GRIP_REV.contact[1], GRIP_REV.contact[2]).sub(
  PALM_IN_HAND.clone().applyQuaternion(gripQ),
);
const palmG = new THREE.Vector3(0, -1, 0).applyQuaternion(gripQ);
const fingersG = new THREE.Vector3(0, 0, -1).applyQuaternion(gripQ);
const gripInv = gripQ.clone().invert();

/** Guard front, blade tip, and blade axis (-Z_knife) in right wrist space under `gripRrev`. */
export const GUARD_IN_WRIST = new THREE.Vector3(0, 0, GUARD_Z).sub(wristG).applyQuaternion(gripInv);
export const TIP_IN_WRIST = new THREE.Vector3(0, 0, TIP_Z).sub(wristG).applyQuaternion(gripInv);
export const BLADE_IN_WRIST = new THREE.Vector3(0, 0, -1).applyQuaternion(gripInv);

const deg = (d: number): number => (d * Math.PI) / 180;

/**
 * Base orientation in view space for reverse-grip downward stab:
 *   - knife -Z (blade) points down (-Y_view), slightly angled inward (-X_view) toward his upper chest
 *   - knife -Y (cutting edge) points forward (-Z_view) before the quarter twist
 * Varying `pitch` about knife local X changes elevation in one fixed plane with 0.000 deg twist about the blade;
 * varying `twist` about knife local Z turns the fist/blade purely about the blade axis during `TURNS`.
 */
const Q_DOWN = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 1, 0),
  ),
);
const INWARD_CANT = deg(-8);
const _base = new THREE.Quaternion()
  .setFromAxisAngle(new THREE.Vector3(0, 0, 1), INWARD_CANT)
  .multiply(Q_DOWN);

/** Twist about the blade axis (+Z_knife = up): turns 76 deg cleanly across the quarter-twist window while keeping the forearm out to the right, elbow naturally angled back, and wrist bend < 35 deg. */
export const TWIST_PRE = deg(-13);
export const TWIST_POST = deg(63);
export const TWIST_DELTA_DEG = ((TWIST_POST - TWIST_PRE) * 180) / Math.PI;

const _zAxis = new THREE.Vector3(0, 0, 1);
const _e = new THREE.Euler();
const _r = new THREE.Quaternion();
const _tw = new THREE.Quaternion();

/** Knife orientation in view space at `pitch` (in fixed thrust plane) and `twist` (about blade axis). */
export function pose(pitch: number, twist: number, out: THREE.Quaternion): THREE.Quaternion {
  return out
    .copy(_base)
    .multiply(_r.setFromEuler(_e.set(pitch, 0, 0)))
    .multiply(_tw.setFromAxisAngle(_zAxis, twist));
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/** Right-hand key holding the Shiv in reverse grip at `pitch` and `twist`, palm at `at` (view space, metres). */
export function knifeKey(
  t: number,
  at: V3,
  pitch: number,
  twist: number,
  ease: HandKey['ease'] = 'linear',
): HandKey {
  const q = pose(pitch, twist, new THREE.Quaternion());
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
// Right hand: low reverse-grip draw -> rise above right shoulder -> straight-down plunge ->
// buried hold + 0.58 s quarter twist -> single-motion pull-out -> clean stow before drawAt
// ---------------------------------------------------------------------------------------------

const PITCH_LOW = deg(-18);
const PITCH_WIND = deg(-22);
const PITCH_PLUNGE = deg(-26);
const PITCH_PULL = deg(-20);

const LOW_R: V3 = [0.28, -0.56, -0.36];
const HIP_R: V3 = [0.28, -0.28, -0.36];
const RISE_R: V3 = [0.24, -0.04, -0.33];
const WIND_R: V3 = [0.16, 0.08, -0.38];
const PLUNGE_R: V3 = [0.14, -0.10, -0.42];
const PULL_R: V3 = [0.20, 0.05, -0.36];

const right: readonly HandKey[] = [
  knifeKey(0, LOW_R, PITCH_LOW, TWIST_PRE),
  // 0.00–0.18: draws knife in reverse grip low at right hip.
  knifeKey(GLIDE_END, HIP_R, PITCH_LOW, TWIST_PRE, 'out'),
  // 0.18–0.26: starts lifting from hip as left hand clamps his mouth.
  knifeKey(CLAMP, [0.26, -0.20, -0.31], deg(-20), TWIST_PRE, 'inOut'),
  // 0.26–0.40: rises up high above his right shoulder (hook takes full ownership across 0.26..0.37).
  knifeKey(0.34, RISE_R, PITCH_WIND, TWIST_PRE, 'inOut'),
  knifeKey(WINDUP, WIND_R, PITCH_WIND, TWIST_PRE, 'out'),
  // 0.40–0.46: hard straight-down plunge into right shoulder/neck notch.
  knifeKey(PLUNGE, PLUNGE_R, PITCH_PLUNGE, TWIST_PRE, 'in'),
  knifeKey(TWIST_START, PLUNGE_R, PITCH_PLUNGE, TWIST_PRE),
  // 0.54–0.62: short quarter twist about the blade (inside TURNS).
  knifeKey(TWIST_END, PLUNGE_R, PITCH_PLUNGE, TWIST_POST, 'inOut'),
  knifeKey(HOLD_END, PLUNGE_R, PITCH_PLUNGE, TWIST_POST),
  // 0.70–0.94: straight pull up and out in one motion.
  knifeKey(PULL_END, PULL_R, PITCH_PULL, TWIST_POST, 'out'),
  // 0.94–1.13: knife put away low out of frame before drawAt (1.15).
  knifeKey(1.04, [0.26, -0.34, -0.30], deg(-18), TWIST_POST, 'in'),
  knifeKey(DRAW - 0.02, LOW_R, PITCH_LOW, TWIST_POST, 'in'),
];

// ---------------------------------------------------------------------------------------------
// Left hand: rises open from low left -> clamps tightly over mouth/jaw from behind -> lowers him
// limp onto knees -> lets go cleanly at ragdoll release -> off screen before drawAt
// ---------------------------------------------------------------------------------------------

/** Cupped clamping hand: fingers curved snugly across his mouth/jaw, thumb wrapped under jaw/cheek. */
const MOUTH_CLAMP = packPose({
  thumb: [0.55, 0.25, 0.2, 0.15],
  index: [0.32, 0.48, 0.3, 0.04],
  middle: [0.36, 0.54, 0.34, 0],
  ring: [0.4, 0.58, 0.36, -0.02],
  pinky: [0.45, 0.62, 0.38, -0.05],
});

const OUT_L: V3 = [-0.28, -0.76, -0.32];
const RISE_L: V3 = [-0.22, -0.22, -0.36];
/**
 * Anchored directly on his left jaw/mouth corner (`chin` in head bone axes: +X his left, +Y up, +Z his front):
 * palm wraps tightly around the left side of his jaw/mouth with fingers curling across his mouth, keeping the left
 * forearm hugging the left side of his head (never cutting across the back of his helmet or pulling the sleeve end into view).
 */
export const MOUTH_OFF: V3 = [0.056, 0.022, 0.002];
const MOUTH_ANCHOR = { on: 'chin', off: MOUTH_OFF } as const;
/**
 * In victim body axes (+X his left, +Y up, +Z his front):
 *   - fingers run forward (+Z) and across (-X) over his mouth, slightly up (+Y) so the forearm
 *     extends cleanly back toward the player's left shoulder (`armEndSeen: false`, `wristL < 25 deg`)
 *   - palm faces inward (-X) and back (-Z) pressing tightly over his jaw and mouth.
 */
const CLAMP_DIR = { palm: [-0.72, -0.14, -0.68], fingers: [-0.62, 0.26, 0.74] } as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.2, 0.15, -0.96], fingers: [0.3, 0.8, -0.52], pose: HANDS.relaxed },
  // 0.00–0.18: rises open from low left as player glides behind him.
  { t: GLIDE_END, at: { view: RISE_L }, palm: [0.55, 0.05, -0.83], fingers: [0.38, 0.45, -0.81], pose: HANDS.open, ease: 'out' },
  // 0.18–0.26: snaps around his left cheek and clamps over his mouth/jaw from behind.
  { t: CLAMP, at: MOUTH_ANCHOR, ...CLAMP_DIR, pose: MOUTH_CLAMP, ease: 'out' },
  // 0.26–0.92: keeps his mouth clamped through wind-up, plunge, twist, and lowering him onto his knees.
  { t: PULL_END - 0.02, at: MOUTH_ANCHOR, ...CLAMP_DIR, pose: MOUTH_CLAMP },
  // 0.92–0.95: lifts off his jaw into view space just as ragdoll takes over (never queries ragdoll head bone or flips palm).
  { t: RAGDOLL, at: { view: [-0.14, -0.22, -0.38] }, palm: [0.68, -0.05, 0.22], fingers: [0.52, 0.34, -0.78], pose: HANDS.open, ease: 'out' },
  // 0.95–1.13: pulls cleanly back/down out of frame before drawAt.
  { t: 1.04, at: { view: [-0.22, -0.36, -0.34] }, palm: [0.50, 0.08, -0.64], fingers: [0.38, 0.56, -0.74], pose: HANDS.open, ease: 'inOut' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.2, 0.15, -0.96], fingers: [0.3, 0.8, -0.52], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Frame hook: exact right-collarbone/trapezius notch lock, ~20 cm downward plunge,
// dynamic `clipBlade` shortening, and controlled 0.58 s quarter twist
// ---------------------------------------------------------------------------------------------

/**
 * Entry point: soft notch where neck meets right shoulder (above collarbone, top of trapezius),
 * in `core` (HB.chest) bone axes (+X his left, +Y up, +Z his front).
 * Chest bone sits at y ~ 1.25 m; top of right trapezius sits ~0.265 m above, 9.5 cm right (-X), 1.5 cm forward (+Z).
 */
export const STAB_OFF: V3 = [-0.095, 0.265, 0.015];

/** World forward tilt of the downward blade from straight down (radians): angled into his upper chest cavity. */
export const TILT_FWD = deg(14);
const PITCH_MIN = deg(-44);
const PITCH_MAX = deg(-6);

/**
 * Guard-to-skin distance along the blade (metres):
 *   - GAP_WIND   = 0.210 m (~25 cm fist above right shoulder; full 17.6 cm blade hangs visibly straight down above notch)
 *   - GAP_PLUNGE = 0.015 m (guard almost kissing collarbone; 16.1 cm buried -> 19.5 cm straight-down plunge travel!)
 *   - GAP_TWIST  = 0.012 m (settles 3 mm deeper during the quarter twist)
 *   - GAP_OUT    = 0.220 m (clean extraction completely clear of the shoulder)
 */
export const GAP_READY = 0.17;
export const GAP_WIND = 0.21;
export const GAP_PLUNGE = 0.015;
export const GAP_TWIST = 0.012;
export const GAP_OUT = 0.22;
const CLEAR = HOLD_END + (PULL_END - HOLD_END) * (1 - Math.sqrt((GAP_OUT - BLADE_LEN) / (GAP_OUT - GAP_TWIST)));

/** Hard accelerating downward plunge curve. */
const plungeEase = (u: number): number => 0.35 * inQuad(u) + 0.65 * inCubic(u);

export function guardGap(t: number): number {
  if (t <= CLAMP) return GAP_READY;
  if (t <= WINDUP) return GAP_READY + (GAP_WIND - GAP_READY) * inOut(seg(t, CLAMP, WINDUP));
  // Hard straight-down plunge ~0.195 m in 0.06 s.
  if (t <= PLUNGE) return GAP_WIND + (GAP_PLUNGE - GAP_WIND) * plungeEase(seg(t, WINDUP, PLUNGE));
  if (t <= TWIST_START) return GAP_PLUNGE;
  if (t <= TWIST_END) return GAP_PLUNGE + (GAP_TWIST - GAP_PLUNGE) * inOut(seg(t, TWIST_START, TWIST_END));
  if (t <= HOLD_END) return GAP_TWIST;
  // Pull straight up and out in one clean motion (0.70..0.94).
  if (t <= PULL_END) return GAP_TWIST + (GAP_OUT - GAP_TWIST) * outQuad(seg(t, HOLD_END, PULL_END));
  return GAP_OUT;
}

/** Twist angle (radians) about the blade axis: constant outside [TWIST_START..TWIST_END] (strictly inside `TURNS`). */
export function bladeTwist(t: number): number {
  if (t <= TWIST_START) return TWIST_PRE;
  if (t >= TWIST_END) return TWIST_POST;
  return TWIST_PRE + (TWIST_POST - TWIST_PRE) * inOut(seg(t, TWIST_START, TWIST_END));
}

/** Small fixed-plane pitch accent (zero twist about blade): tilts slightly steeper into plunge and eases on pull-out. */
export function pitchOffset(t: number): number {
  if (t <= CLAMP) return 0;
  if (t <= WINDUP) return deg(3) * inOut(seg(t, CLAMP, WINDUP));
  if (t <= PLUNGE) return deg(3) - deg(5) * plungeEase(seg(t, WINDUP, PLUNGE));
  if (t <= HOLD_END) return -deg(2);
  if (t <= PULL_END) return -deg(2) + deg(5) * outQuad(seg(t, HOLD_END, PULL_END));
  return deg(3);
}

/** Hook ownership of the right hand: eases in across wind-up, full lock through plunge/twist/pull-out, hands off to exit. */
export const held = (t: number): number =>
  inOut(seg(t, CLAMP + 0.01, WINDUP - 0.03)) * (1 - inOut(seg(t, PULL_END, PULL_END + 0.09)));

const _target = new THREE.Vector3();
const _guard = new THREE.Vector3();
const _blade = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _aim = new THREE.Quaternion();
const _fix = new THREE.Vector3();

const modelOf = (api: SceneApi): Model | undefined => api.prop('knife') as Model | undefined;

function begin(api: SceneApi): void {
  restoreBlade(modelOf(api));
  _fix.set(0, 0, 0);
}

function end(api: SceneApi): void {
  restoreBlade(modelOf(api));
}

function frame(api: SceneApi, t: number): void {
  const r = api.hand('R');
  const w = held(t);
  const prop = modelOf(api);
  const alive = api.enemy.alive;
  if (alive) api.toView(victimPoint(api.char, 'core', STAB_OFF, _target), _target);

  if (w > 0) {
    const { camera, viewCamera } = api.ctx.render;
    const lookY = _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).y;
    const camPitch = Math.asin(Math.max(-1, Math.min(1, lookY)));
    const pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, camPitch - TILT_FWD)) + pitchOffset(t);
    const twist = bladeTwist(t);
    pose(pitch, twist, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, w);
    if (alive) {
      const gap = guardGap(t);
      _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
      _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
      _fix.copy(_target).addScaledVector(_blade, -gap).sub(_guard);
      r.position.addScaledVector(_fix, w);
    } else {
      r.position.addScaledVector(_fix, w);
    }
  }

  // Dynamic blade shortening: clip to exact guard-to-skin distance during plunge, buried hold/twist, and pull-out
  // so the blade reads as sinking cleanly into his collarbone/chest and NEVER pokes out the other side.
  if (alive && t >= WINDUP && t <= PULL_END + 0.02) {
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
// Victim postures (small `flare` and chest-level `y` so elbows stay bent naturally beside his
// chest — NEVER sticking up like wings or straight out like a scarecrow; zero pull/lift/yaw)
// ---------------------------------------------------------------------------------------------

/** Both hands fly up in front of his chin/mouth grabbing at player's left wrist; elbows tucked low beside chest. */
const HANDS_GRAB_FACE = { hands: 1, x: -0.14, y: 0.10, z: 0.34, flare: 0.16 } as const;
/** Hands loosening on the wrist as he sags and loses strength. */
const HANDS_WEAK = { hands: 1, x: -0.10, y: -0.06, z: 0.30, flare: 0.15 } as const;
/** Completely limp arms hanging slack as he is lowered onto his knees and tips forward. */
const HANDS_LIMP = { hands: 1, x: 0.04, y: -0.58, z: 0.16, flare: 0.05 } as const;

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'takedownStab',
  smooth: true,
  takedown: true,
  bodies: ['back'],
  length: LENGTH,
  fov: 70,
  killAt: KILL,
  ragdollAt: RAGDOLL,
  drawAt: DRAW,
  turns: TURNS,
  framing: {
    // 0.50 m behind him, slightly to his left (`side: -0.06`), aiming at back of his neck (`nape`).
    back: { dist: 0.50, side: -0.06, aim: 'nape', drop: 0 },
  },
  // Backplate clips the camera on Brutes (owner 2026-12-06; also gated in targets.ts `NEVER_TAKEDOWN`).
  allowed: f => f.type !== 'brute',
  // Zero yaw/pitch offset at GLIDE_END (0.18 s) so framingError stays < 1 deg.
  // Eye sits slightly above his head (-0.06 drop) looking down at his nape and right shoulder, nudges slightly on
  // clamp, jolts down on plunge, follows down ~5 cm on twist/sag and ~22 cm total as he is lowered to his knees.
  camera: [
    { t: GLIDE_END, yaw: 0, pitch: 0, drop: -0.06 },
    { t: CLAMP, yaw: -0.02, pitch: -0.015, drop: -0.04, ease: 'out' },
    { t: WINDUP, yaw: -0.054, pitch: 0.043, drop: -0.077, ease: 'inOut' },
    { t: PLUNGE, yaw: -0.03, pitch: -0.045, drop: -0.01, ease: 'in' },
    { t: TWIST_MID, yaw: 0.015, pitch: -0.069, drop: 0.061, ease: 'inOut' },
    { t: HOLD_END, yaw: -0.028, pitch: -0.045, drop: 0.083, ease: 'inOut' },
    { t: PULL_END, yaw: 0, pitch: -0.03, drop: 0.22, ease: 'inOut' },
    { t: LENGTH - 0.02, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [
    { t: 0.01, prop: 'knife', hand: 'R', show: true, socket: 'gripRrev' },
    { t: DRAW - 0.01, prop: 'knife', hand: 'R', show: false },
  ],
  victim: [
    // 0.00–0.18: unaware, stopped cleanly in place on frame 1 (zero pull/lift/yaw).
    { t: 0.02, shape: { drop: 0, bend: 0.03, head: 0, hands: 0 }, rate: 12, pull: 0, lift: 0, yaw: 0 },
    // 0.18–0.26: mouth clamped — head yanked back ~15 deg (-0.28 rad) and ~6 cm left (sway 0.032), hands fly to wrist.
    {
      t: CLAMP,
      shape: { ...HANDS_GRAB_FACE, drop: 0, shift: -0.05, sway: 0.034, bend: -0.08, roll: -0.07, head: -0.28, tremble: 1.5 },
      rate: 22,
      pull: 0,
      lift: 0,
      yaw: 0,
    },
    // 0.26–0.40: struggling, leaning back into player.
    {
      t: WINDUP,
      shape: { ...HANDS_GRAB_FACE, drop: 0.005, shift: -0.06, sway: 0.036, bend: -0.10, roll: -0.08, head: -0.30, tremble: 2.0 },
      rate: 16,
      pull: 0,
      lift: 0,
      yaw: 0,
    },
    // 0.40–0.46: plunge jolt — knees dip ~4 cm (drop 0.024 * 1.85 m), hands freeze on player's wrist.
    {
      t: PLUNGE,
      shape: { ...HANDS_GRAB_FACE, drop: 0.024, shift: -0.045, sway: 0.028, bend: 0.02, roll: -0.05, head: -0.20, tremble: 0.45 },
      rate: 24,
      pull: 0,
      lift: 0,
      yaw: 0,
    },
    // 0.46–0.70: quarter twist shudder & sag — knees bend ~0.10 m (drop 0.06 * 1.85 m).
    {
      t: TWIST_MID,
      shape: { ...HANDS_WEAK, drop: 0.06, shift: -0.035, sway: 0.02, bend: 0.10, roll: -0.03, head: -0.06, brace: 0.25, tremble: 2.3 },
      rate: 15,
      pull: 0,
      lift: 0,
      yaw: 0,
    },
    // 0.70–0.95: goes limp; lowered onto knees right in front of player, tipping gently forward into ragdoll at 0.95.
    {
      t: 0.78,
      shape: { ...HANDS_LIMP, drop: 0.18, shift: -0.015, sway: 0.008, bend: 0.20, roll: 0.02, head: 0.14, kneel: 0.72, tremble: 0.15 },
      rate: 11,
      pull: 0,
      lift: 0,
      yaw: 0,
    },
    {
      t: 0.89,
      shape: { ...HANDS_LIMP, drop: 0.24, shift: 0.005, sway: 0, bend: 0.34, roll: 0.03, head: 0.26, kneel: 0.92, tremble: 0 },
      rate: 12,
      pull: 0,
      lift: 0,
      yaw: 0,
    },
  ],
  cues: [
    // 0.00–0.18: soft cloth rustle during stealth approach.
    { t: 0.04, sound: 'ragdoll_rustle', at: 'back', volume: 0.55 },
    // 0.18–0.26: mouth clamp + muffled grunt behind hand + subtle 2 cm forward-push feel.
    { t: 0.24, sound: 'gear_rustle', at: 'nape', volume: 0.6 },
    { t: 0.25, sound: 'exec_takedown_grunt', at: 'head', volume: 0.95 },
    { t: 0.25, fov: [-2.0, 0.12] },
    { t: 0.25, shake: 0.1 },
    // 0.40–0.46: downward plunge — heavy shoulder stab + bone crunch + muffled choke + notch wound & upward blood spurt.
    { t: WINDUP, sound: 'knife_swing', at: 'shoulderR', volume: 0.55, pitch: 1.1 },
    { t: KILL, sound: 'exec_takedown_stab', at: 'collar', volume: 1.0 },
    { t: KILL, sound: 'bone_crack', at: 'collar', volume: 0.48, pitch: 1.08 },
    { t: KILL, sound: 'blood_spray_short', at: 'collar', volume: 0.55 },
    {
      t: KILL, mark: 'collar', severity: 0.9, type: 'slash',
      entry: { at: 'core', off: STAB_OFF },
      bone: HB.neck,
      dir: [0, -0.97, 0.24],
      stab: { blade: 'knife', through: false, edge: [1, 0, 0], snap: true, spurt: [-0.85, 0.68, -0.44], withdrawAt: CLEAR },
    },
    { t: KILL, blood: 'shoulderR', amount: 1.25, dir: [-0.45, 0.82, 0.35] },
    { t: KILL, kick: [-0.045, 0.012] },
    { t: KILL, fov: [-3.2, 0.15] },
    { t: KILL, shake: 0.3 },
    { t: KILL + 0.01, sound: 'exec_stab_grunt', at: 'head', volume: 0.55, pitch: 0.88 },
    { t: PLUNGE, blood: 'collar', amount: 0.95, dir: [-0.62, 0.68, 0.35] },
    // 0.58: quarter twist — wet twist + bleed gush + choking gurgle.
    { t: TWIST_MID - 0.01, sound: 'exec_knife_twist', at: 'collar', volume: 0.95 },
    { t: TWIST_MID, blood: 'shoulderR', amount: 0.85, dir: [-0.55, 0.62, 0.55] },
    { t: TWIST_MID, shake: 0.14 },
    { t: TWIST_MID + 0.01, sound: 'exec_bleed_gush', at: 'collar', volume: 0.78 },
    { t: TWIST_MID + 0.02, sound: 'exec_takedown_gurgle', at: 'head', volume: 0.92 },
    // 0.70–0.94: knife pulled straight up and out — wet pull + blood arc.
    { t: HOLD_END + 0.02, sound: 'exec_takedown_pull', at: 'collar', volume: 1.0 },
    { t: HOLD_END + 0.04, sound: 'blood_spray_short', at: 'collar', volume: 0.58 },
    { t: HOLD_END + 0.04, kick: [0.025, -0.01] },
    { t: HOLD_END + 0.04, shake: 0.14 },
    { t: HOLD_END + 0.05, blood: 'shoulderR', amount: 1.15, dir: [-0.48, 0.72, 0.50] },
    // 0.95–1.30: gentle face-down body thud after ragdoll release.
    { t: 1.06, sound: 'ragdoll_impact_soft', at: 'sternum', volume: 0.82 },
  ],
  // Gentle face-down ragdoll release at RAGDOLL (0.95): small forward/downward tip, NO fling/throw!
  kill: {
    type: 'slash',
    region: 'chest',
    at: 'collar',
    dir: [0, -0.32, 0.95],
    force: 6,
    over: 50,
  },
  contact: { t: PLUNGE + 0.016, at: 'core', off: STAB_OFF, prop: 'knife', socket: 'muzzle' },
  hooks: { begin, frame, end },
};

export default scene;
