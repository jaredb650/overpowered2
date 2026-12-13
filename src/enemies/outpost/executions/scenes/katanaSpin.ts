/**
 * Execution `katanaSpin`: the spin cut (docs/proposals/katana-executions.md section 7.8).
 *
 * A full left turn (6.58 rad in 0.36 s) with the blade coiled level at the right hip and trailing behind the body; as he
 * comes back into view from the left, both hands whip the blade horizontally through his waist on the level slice plane
 * with a short catch. The hips carry on as the upper half slides left. The shared one-handed blood shake
 * (`katanaShake.ts`, section 7.0) finishes the turn.
 *
 * Bodies: `stand`, `kneel`. Weapon: `sword` (`blade: true`). Damage source: `execute_katanaSpin`.
 */
import * as THREE from 'three';
import { clamp } from '../../../../core/math';
import { inOut, outQuad } from '../../../../weapons/viewmodels/curves';
import { bladeArc, bladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  smoothAt, victimPoint,
  type CamKey, type Cue, type ExecScene, type HandKey, type KatanaTurn, type SceneApi, type SlicePlane, type V3,
} from '../scene';
import {
  OUT_L, OUT_R, SHAKE, SHAKE_CALL, SHAKE_SOUNDS, shakeCue, shakeCues, swingCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft,
  shakeLength, shakeRightOut, shakeTurn, type ShakeHold,
} from './katanaShake';

export { SHAKE, SHAKE_CALL, SHAKE_SOUNDS };

// ---------------------------------------------------------------------------------------------
// Timings & constants (section 7.8 + 7.0)
// ---------------------------------------------------------------------------------------------

export const SHAKE_START = 1.00;
export const LENGTH = shakeLength(SHAKE_START); // 1.65
export const DRAW = shakeDrawAt(SHAKE_START);   // 1.50
export const KILL = 0.70;
export const COIL_START = 0.20;
export const COIL_END = 0.32;
export const TURN_START = 0.36;
export const CUT_START = 0.62;
export const CRESCENT_AT = 0.68;
export const CUT_END = 0.74;
/**
 * He stops trembling once the spin has turned the look off him (he leaves the screen about 0.455), so he is still for the
 * precut: gore reuses it only if nothing of him has moved 2 cm since.
 */
export const FREEZE = 0.46;
/** How much he trembles once frozen: a shiver, never a dummy (gore's 2 cm allows it). */
export const FROZEN_TREMBLE = 0.2;
/**
 * Gore works his cut out ahead (`api.precut`), with him still and behind the player (the look turned about 180 degrees), over the
 * frames before the kill, so the kill frame only lets the halves go. It used to be called at `COIL_END` and never taken:
 * he trembled 5 cm off that pose by the kill.
 */
export const PRECUT_AT = 0.55;
/** Follow through in world space until the look begins easing level (`killAt + 0.15`), then ride with the look. */
export const HELD = KILL + 0.15; // 0.85
export const TRAIL_END = 0.86;
export const PROP_SHOW = 0.18;
export const PROP_HIDE = SHAKE_START + SHAKE.hide; // 1.42
/** Left hand stays low at the right hip during the coil/spin, then meets `gripL` under the screen as the cut whips across. */
const LEFT_FROM = 0.60;
const LEFT_ON = 0.67;
/** Spin extension window: blade stays tucked back-right until he exits (~0.45 s), then extends level out to the right. */
export const EXTEND_START = 0.44;
export const EXTEND_END = 0.60;

/** Full spin yaw schedule (rad): winds right -0.30, then spins left 6.583 rad to +2π over 0.38 s. */
export const YAW_COIL = -0.30;
export const YAW_END = Math.PI * 2; // 6.2831853...
export const TURN_RAD = YAW_END - YAW_COIL; // 6.583 rad
export const TURN_SECS = CUT_END - TURN_START; // 0.38 s

/** Horizontal slice plane at his waist (his body axes: x his left, y up, z his front). */
export const SLICE_PLANE: SlicePlane = { at: 'belly', off: [0, -0.03, -0.12], normal: [0, 1, 0] };
export const HOLD_SECS = 0.075;

/**
 * Locked grips for the whole cut and shake: both hands the plain way round (`gripR` / `gripL`), so neither hand ever
 * flips on the hilt mid-swing and the right hand stays plain into the blood shake.
 */
export const TURN: KatanaTurn = { R: false, L: false };
export const HOLD: ShakeHold = { R: false, L: false };
const TURN_RIGHT: KatanaTurn = { R: false };

/** Blade arc angles relative to unshaken camera forward (+ = left/CCW about world +Y). */
export const COIL_ALPHA = -1.95;  // -112 deg: pointing back and right at the right hip, tip behind player (off screen)
export const TRAIL_ALPHA = -0.82; // -47 deg: extended sideways out to the right during the spin, level at waist height
export const KILL_ALPHA = 0.15;   // +8.6 deg left of screen center (= dead through his middle at yaw ~6.14 rad)
export const END_ALPHA = 0.74;    // +42.4 deg: pointing left and forward before the overshoot

/** Cutting part (`mono`) distance from guard along the blade (m), and guard swing radius (m). */
const MONO_DIST = 0.66;
const ARC_RADIUS = 0.22;
/** Slight hip-tuck pitch-down and roll during the coil, leveled out during the spin (0.44..0.60) before the cut. */
const COIL_PITCH_Y = -0.08;
const COIL_ROLL = THREE.MathUtils.degToRad(-8);

/** Victim posture: fists up beside his head, elbows back and down (`flare` 0: never the scarecrow arms). */
const HANDS_UP = { hands: 1, x: 0.14, y: 0.44, z: 0.06, flare: 0 } as const;

const WAIT_L = { palm: [0.3, 0.2, -0.9] as V3, fingers: [0.2, 0.9, -0.3] as V3 };
const WAIT_R = { palm: [-0.3, 0.2, -0.9] as V3, fingers: [-0.2, 0.9, -0.3] as V3 };
/** Low right-hip off-screen pose for the left hand while the blade is coiled behind the right hip. */
const HIP_L: V3 = [0.06, -0.52, -0.34];

/** Energy blade spark color. */
const SPARK = 0x8fe6ff;

// ---------------------------------------------------------------------------------------------
// Spin cut math & per-run state (zero per-frame allocation)
// ---------------------------------------------------------------------------------------------

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const ARC_EX = new THREE.Vector3(1, 0, 0);
const ARC_EY = new THREE.Vector3(0, 0, -1);

const _slicePt = new THREE.Vector3();
const _fwdW = new THREE.Vector3();
const _rightW = new THREE.Vector3();
const _pivotW = new THREE.Vector3();
const _bp = bladePose();
const _guardV = new THREE.Vector3();
const _dirV = new THREE.Vector3();
const _edgeV = new THREE.Vector3();
const _drawGuardV = new THREE.Vector3(0.36, -0.62, -0.22);
const _curGuardV = new THREE.Vector3();
const _fxPos = new THREE.Vector3();
const _fxDir = new THREE.Vector3();

const state = {
  sliceY: 1.05,
  sliceDist: 1.05,
  eyeX: 0,
  eyeZ: 0,
  baseYaw: 0,
  hasAnchor: false,
  hasBeat: false,
  beat: {
    guard: new THREE.Vector3(-0.24, -0.22, -0.44),
    dir: new THREE.Vector3(-0.81, 0, -0.58).normalize(),
    edge: new THREE.Vector3(-0.58, 0, 0.81).normalize(),
  },
};

const recovered = { guard: _curGuardV, dir: state.beat.dir, edge: state.beat.edge };

/**
 * The look's yaw at `KILL`: where the spin's old eased schedule had it (the out-eased last turn, 2/3 of the way through the
 * cut), so the blade at `KILL_ALPHA` still goes dead through his middle now the scene is `smooth`.
 */
export const YAW_KILL = 5.00 + (YAW_END - 5.00) * outQuad((KILL - CUT_START) / (CUT_END - CUT_START));

/** The look (the scene's `camera`; a `smooth` scene, so one curve through these keys: scene.ts `smoothAt`). */
export const CAMERA: readonly CamKey[] = [
  // Hold zero offset through the 0.20 s glide (K2), then wind right (-0.30 rad, ~17 deg).
  { t: COIL_START, yaw: 0, pitch: 0, drop: 0, ease: 'linear' },
  { t: COIL_END, yaw: YAW_COIL * 0.92, pitch: 0, drop: 0.055, ease: 'inOut' },
  { t: TURN_START, yaw: YAW_COIL, pitch: 0, drop: 0.074, ease: 'linear' },
  // Full 6.58 rad left turn in 0.38 s (0.36 -> 0.74), sinking 0.06 m into the waist cut during the spin.
  { t: 0.48, yaw: 1.30, pitch: 0, drop: 0.014, ease: 'in' },
  { t: CUT_START, yaw: 5.00, pitch: 0, drop: 0.06, ease: 'linear' },
  { t: KILL, yaw: YAW_KILL, pitch: 0, drop: 0.06, ease: 'out' },
  { t: CUT_END, yaw: YAW_END, pitch: 0, drop: 0.06, ease: 'out' },
  // Let the torso finish turning after contact, then unwind into the flick.
  { t: 0.804, yaw: YAW_END + 0.072, drop: 0.101 },
  { t: 0.91, yaw: YAW_END + 0.022, drop: 0.078 },
  { t: SHAKE_START, yaw: YAW_END, pitch: 0, drop: 0.06, ease: 'linear' },
  { t: PROP_HIDE, yaw: YAW_END, pitch: 0, drop: 0, ease: 'inOut' },
  { t: LENGTH, yaw: YAW_END, pitch: 0, drop: 0, ease: 'linear' },
];
const camYaw = (k: CamKey): number => k.yaw ?? 0;

/**
 * The look's yaw offset at `t`, exactly as the core plays `CAMERA` in this smooth scene, without the camera's shake: the
 * blade is placed in the world from it, so it sits where the look puts it on the screen.
 */
export function camYawOffset(t: number): number {
  return smoothAt(CAMERA, t, camYaw);
}

/** Blade swing angle relative to camera forward (+ = left/CCW about world +Y) at time `t`. */
export function bladeAlpha(t: number): number {
  // Hold coiled back-right until he has left the right edge (~0.45 s), then extend sideways out to the right.
  if (t <= EXTEND_START) {
    // The elbow winds a little farther back while the torso changes direction.
    const u = clamp((t - COIL_END) / (EXTEND_START - COIL_END));
    return COIL_ALPHA - 0.12 * Math.sin(Math.PI * u) ** 2;
  }
  if (t < EXTEND_END) {
    return COIL_ALPHA + (TRAIL_ALPHA - COIL_ALPHA) * inOut(clamp((t - EXTEND_START) / (EXTEND_END - EXTEND_START)));
  }
  if (t < CUT_START) return TRAIL_ALPHA;
  if (t < KILL) {
    const u = clamp((t - CUT_START) / (KILL - CUT_START));
    // Keep the point behind the turn, then match the speed of the outgoing arc exactly at contact.
    const rate = 2 * (END_ALPHA - KILL_ALPHA) / (CUT_END - KILL);
    const power = rate * (KILL - CUT_START) / (KILL_ALPHA - TRAIL_ALPHA);
    return TRAIL_ALPHA + (KILL_ALPHA - TRAIL_ALPHA) * u ** power;
  }
  if (t < CUT_END) {
    const u = clamp((t - KILL) / (CUT_END - KILL));
    return KILL_ALPHA + (END_ALPHA - KILL_ALPHA) * outQuad(u);
  }
  // Residual travel, then the arms take the weight back under control.
  const age = t - CUT_END;
  return END_ALPHA + 0.112 * Math.sin(24 * age) * Math.exp(-age * 11);
}

/** Transforms a world-space direction to view space using the current world and arms cameras. */
function worldDirToView(api: SceneApi, d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = api.ctx.render;
  out.copy(d).transformDirection(camera.matrixWorldInverse);
  return out.transformDirection(viewCamera.matrixWorld).normalize();
}

/** Updates the live waist slice height and unshaken stand-spot anchor while he is alive before the cut. */
function trackSlice(api: SceneApi, lockAnchor: boolean): void {
  victimPoint(api.char, SLICE_PLANE.at, SLICE_PLANE.off, _slicePt);
  const cam = api.ctx.render.camera;
  state.sliceY = _slicePt.y;
  if (!state.hasAnchor || lockAnchor) {
    state.eyeX = cam.position.x;
    state.eyeZ = cam.position.z;
    const dx = _slicePt.x - state.eyeX;
    const dz = _slicePt.z - state.eyeZ;
    state.sliceDist = Math.hypot(dx, dz);
    if (state.sliceDist > 1e-5) state.baseYaw = Math.atan2(-dx, -dz);
    state.hasAnchor = true;
  }
}

/** Computes the unshaken world-space blade pose at time `t` and angle `alpha` (level on `y = state.sliceY` from `EXTEND_END`). */
function horizontalPose(t: number, alpha: number): void {
  const yaw = state.baseYaw + camYawOffset(t);
  _fwdW.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  _rightW.set(Math.cos(yaw), 0, -Math.sin(yaw));

  // Blend pivot from right-hip coil placement into the centered waist-cut circle as the blade extends during the spin.
  const dGuardCut = clamp(state.sliceDist - MONO_DIST, ARC_RADIUS, 0.38);
  const dPivotCut = Math.max(0, dGuardCut - ARC_RADIUS);
  const extendU = inOut(clamp((t - EXTEND_START) / (EXTEND_END - EXTEND_START)));
  const dPivot = 0.30 + (dPivotCut - 0.30) * extendU;
  const sideBias = 0.16 + (-0.07 - 0.16) * extendU;
  const hipDrop = -0.02 * (1 - extendU);
  _pivotW.set(
    state.eyeX + _fwdW.x * dPivot + _rightW.x * sideBias,
    state.sliceY + hipDrop,
    state.eyeZ + _fwdW.z * dPivot + _rightW.z * sideBias,
  );

  // `bladeArc` with normal = WORLD_UP uses e1 = (+1, 0, 0), e2 = (0, 0, -1); increasing angle sweeps CCW (+edge).
  const baseA = Math.atan2(_fwdW.dot(ARC_EY), _fwdW.dot(ARC_EX));
  const a = baseA + alpha;
  bladeArc(_bp, _pivotW, WORLD_UP, ARC_RADIUS, a - 0.1, a, 1);

  // Slight hip-tuck pitch-down and roll in the coil (0.18..0.44), leveled cleanly to 0 before the cut (by 0.60).
  const tuck = 1 - extendU;
  if (tuck > 1e-5) {
    _bp.dir.y = COIL_PITCH_Y * tuck;
    _bp.dir.normalize();
    _bp.edge.crossVectors(WORLD_UP, _bp.dir).normalize();
    _bp.edge.applyAxisAngle(_bp.dir, COIL_ROLL * tuck).normalize();
  }
}

// ---------------------------------------------------------------------------------------------
// Hand keys (section 6.6, 7.0, 7.8)
// ---------------------------------------------------------------------------------------------

const RIGHT_KEYS: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_START),
];

const LEFT_KEYS: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.relaxed },
  { t: COIL_START, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  { t: COIL_END, at: { view: HIP_L }, ...WAIT_L, pose: HANDS.hilt, ease: 'inOut' },
  { t: LEFT_FROM, at: { view: HIP_L }, ...WAIT_L, pose: HANDS.hilt, ease: 'linear' },
  { t: LEFT_ON, at: { grip: 'katana', socket: 'gripL' }, ...WAIT_L, pose: HANDS.hilt, ease: 'inOut' },
  ...shakeLeft(SHAKE_START, false),
];

/**
 * The kill's sound (owner, 2026-12-06: "a big dismemberment type sound, kind of like the beheading"): the owner's beheading
 * with the slice-in-two inside it (`katana_split_full`, audio/catalog.ts), the loudest thing as the cut lands.
 */
export const SPLIT_SOUND = 'katana_split_full';
/** Every sound this file's call cues can play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = [SPLIT_SOUND, 'blood_drip', 'blood_spill', 'blood_spray_jet', 'katana_energy_sear'];

// ---------------------------------------------------------------------------------------------
// Scene definition
// ---------------------------------------------------------------------------------------------

const katanaSpin: ExecScene = {
  id: 'katanaSpin',
  bodies: ['stand', 'kneel'],
  blade: true,
  weapons: ['sword'],
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 1.05, aim: 'belly', drop: 0 },
    kneel: { dist: 1.00, aim: 'belly', drop: 0.40 },
  },
  cuts: [{ from: CUT_START, to: CUT_END }],
  // Leveling out of the hip coil during the spin (0.43..0.61), then recovery into the blood shake (Law 8).
  turns: [{ from: EXTEND_START - 0.01, to: EXTEND_END + 0.01 }, shakeTurn(SHAKE_START)],
  camera: CAMERA,
  left: LEFT_KEYS,
  right: RIGHT_KEYS,
  props: [
    { t: PROP_SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
    shakeHide(SHAKE_START),
  ],
  victim: [
    { t: 0.06, shape: { ...HANDS_UP, bend: -0.04, head: -0.10, tremble: 1.8 }, rate: 14 },
    { t: COIL_START, shape: { ...HANDS_UP, bend: -0.04, head: -0.14, tremble: 1.8 }, rate: 16 },
    { t: TURN_START, shape: { ...HANDS_UP, bend: -0.04, head: -0.25, tremble: 2.2 }, rate: 12 },
    // Frozen with fear while the look is off him, still enough for the precut (a shiver only) through the kill.
    { t: FREEZE, shape: { ...HANDS_UP, bend: -0.04, head: -0.25, tremble: FROZEN_TREMBLE }, rate: 24 },
    { t: KILL - 0.10, shape: { ...HANDS_UP, bend: -0.04, head: -0.25, tremble: FROZEN_TREMBLE }, rate: 24 },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: 0.22, sound: 'gear_rustle', volume: 0.7 },
    { t: TURN_START, call: 'trailOn' },
    { t: 0.40, sound: 'katana_tornado' },
    { t: 0.40, call: SHAKE_CALL.energySwing },
    { t: 0.40, fov: [4, 0.30] },
    { t: PRECUT_AT, call: 'precut' },
    // The waist cut's swing, peaking as the blade goes through him at KILL.
    ...swingCues(KILL, 'katana_swing_heavy'),
    { t: CRESCENT_AT, call: 'crescent' },
    { t: KILL, shake: 0.35 },
    { t: KILL, kick: [0, 0.04] },
    { t: KILL, call: 'killFx' },
    { t: KILL + HOLD_SECS, call: 'splitRelease' },
    { t: 0.85, call: 'beatDrip' },
    { t: TRAIL_END, call: 'trailOff' },
    ...shakeCues(SHAKE_START),
  ],
  // The keyed tracks pass through their keys (scene.ts `smoothAt`).
  smooth: true,
  kill: {
    type: 'slash',
    region: 'abdomen',
    at: 'belly',
    dir: [-1, 0, -0.2],
    force: 50,
    over: 100,
    slice: SLICE_PLANE,
    hold: HOLD_SECS,
  },
  hooks: {
    begin(api) {
      state.hasAnchor = false;
      state.hasBeat = false;
      trackSlice(api, true);
      api.katana.clip(null);
      api.katana.blood(0);
      api.katana.trail(false);
    },
    frame(api, t) {
      if (t < PROP_SHOW || t > PROP_HIDE) return;
      // Lock the unshaken stand-spot anchor as soon as the 0.20 s glide finishes; track waist height until KILL.
      if (t < KILL && api.enemy.alive) trackSlice(api, t <= COIL_START + 0.02);

      // Shared blood shake (1.00..1.42), one-handed (scenes/katanaShake.ts).
      if (t >= SHAKE_START) {
        if (!state.hasBeat) {
          horizontalPose(CUT_END, END_ALPHA);
          api.toView(_bp.guard, state.beat.guard);
          worldDirToView(api, _bp.dir, state.beat.dir);
          worldDirToView(api, _bp.edge, state.beat.edge);
          state.hasBeat = true;
        }
        _curGuardV.copy(state.beat.guard);
        _curGuardV.y -= 0.054;
        _curGuardV.z += 0.036;
        shakeFrame(api, t, SHAKE_START, recovered, HOLD);
        return;
      }

      if (t < COIL_END) {
        // Rise smoothly from off-screen low-right into the back-right hip coil (blade never points at him).
        horizontalPose(t, COIL_ALPHA);
        api.toView(_bp.guard, _guardV);
        worldDirToView(api, _bp.dir, _dirV);
        worldDirToView(api, _bp.edge, _edgeV);
        const u = inOut(clamp((t - PROP_SHOW) / (COIL_END - PROP_SHOW)));
        _curGuardV.lerpVectors(_drawGuardV, _guardV, u);
        _curGuardV.x += 0.14 * u * (1 - u);
        _curGuardV.z -= 0.12 * u * (1 - u);
        api.katana.pose(_curGuardV, _dirV, _edgeV, 'one', TURN_RIGHT);
        return;
      }

      // After `HELD` (`killAt + 0.15`), the look starts easing level: lower the hands in view space so leveling
      // does not counter-roll the view-space blade (same rule as `katanaRise.ts`).
      if (t > HELD && state.hasBeat) {
        const lower = inOut(clamp((t - HELD) / (SHAKE_START - HELD)));
        _curGuardV.copy(state.beat.guard);
        _curGuardV.y -= 0.054 * lower;
        _curGuardV.z += 0.036 * lower;
        api.katana.pose(_curGuardV, state.beat.dir, state.beat.edge, 'two', TURN);
        return;
      }

      // Coil beat (0.32..0.36), spin-out (0.36..0.62), level waist cut (0.62..0.74), follow-through (0.74..0.85).
      horizontalPose(t, bladeAlpha(t));
      if (t < LEFT_ON) api.katana.poseOn(_bp.guard, _bp.dir, _bp.edge, 'one', TURN_RIGHT);
      else api.katana.poseOn(_bp.guard, _bp.dir, _bp.edge, 'two', TURN);
      // Snapshot the beat's exact view-space pose up through `HELD` so the late beat and shake take over seamlessly.
      if (t >= CUT_END) {
        api.toView(_bp.guard, state.beat.guard);
        worldDirToView(api, _bp.dir, state.beat.dir);
        worldDirToView(api, _bp.edge, state.beat.edge);
        state.hasBeat = true;
      }
    },
    cue(api, name) {
      if (shakeCue(api, name)) return;
      if (name === 'precut') {
        api.precut([SLICE_PLANE]);
      } else if (name === 'trailOn') {
        api.katana.trail(true);
      } else if (name === 'trailOff') {
        api.katana.trail(false);
      } else if (name === 'crescent') {
        // Negative arc about +Y sweeps across his front (+Z) from his left (viewer right) to his right (viewer left).
        api.crescent(SLICE_PLANE, [1, 0, 0.3], -2.6, 1.2, api.energy ? 'wave' : 'sweep');
      } else if (name === 'killFx') {
        api.point('belly', _fxPos);
        api.bodyDir([-1, 0, 0], _fxDir).normalize();
        if (api.energy) {
          api.ctx.fx.sparks(_fxPos, _fxDir, 18, SPARK);
          api.ctx.audio.play('katana_energy_sear', { position: _fxPos });
        } else {
          api.ctx.fx.bloodHit(_fxPos, _fxDir, 1.0);
          // Cut in two at the waist: the big split (the beheading's weight over the katana's slice-in-two, one stack).
          api.ctx.audio.play(SPLIT_SOUND, { position: _fxPos });
          api.katana.blood(1);
        }
      } else if (name === 'beatDrip') {
        if (!api.energy) {
          api.point('belly', _fxPos);
          api.ctx.audio.play('blood_drip', { position: _fxPos });
        }
      } else if (name === 'splitRelease') {
        if (!api.energy) {
          api.point('belly', _fxPos);
          api.ctx.audio.play('blood_spill', { position: _fxPos });
          api.ctx.audio.play('blood_spray_jet', { position: _fxPos });
        }
      }
    },
    end(api) {
      api.katana.trail(false);
      api.katana.clip(null);
    },
  },
};

export default katanaSpin;
