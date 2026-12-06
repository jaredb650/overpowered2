/**
 * Execution `katanaSpin`: the spin cut (docs/proposals/katana-executions.md section 7.8).
 *
 * A full left turn (6.58 rad in 0.36 s) with the blade coiled level at the right hip and trailing behind the body; as he
 * comes back into view from the left, both hands whip the blade horizontally through his waist on the level slice plane
 * (`hold: 0.30`), stopping dead to the left while the two halves hang still for 0.30 s before the top slides off to screen
 * left, then ends in the one-handed blood shake (section 7.0).
 *
 * Bodies: `stand`, `kneel`. Weapon: `sword` (`blade: true`). Damage source: `execute_katanaSpin`.
 */
import * as THREE from 'three';
import { clamp } from '../../../../core/math';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladeArc, bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint,
  type Cue, type ExecScene, type HandKey, type SceneApi, type SlicePlane, type V3,
} from '../scene';

// ---------------------------------------------------------------------------------------------
// Blood shake (matches `katana/rise:src/enemies/outpost/executions/scenes/katanaShake.ts` 951618692
// verbatim; drop-in import swap once `katana/rise` merges)
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;

export const SHAKE = {
  wind: 0.08,
  snap: 0.10,
  snapSecs: 4 / 60,
  whoosh: 0.15,
  cast: 0.17,
  drip: 0.22,
  lower: 0.27,
  hide: 0.42,
  draw: 0.50,
  length: 0.65,
  leftOut: 0.10,
  line: 1.2,
} as const;

export interface ShakeHold {
  R?: boolean;
  L?: boolean;
}

const OUT_R: V3 = [0.24, -0.5, -0.3];
const OUT_L: V3 = [-0.24, -0.5, -0.3];
const WAIT_L = { palm: [0.3, 0.2, -0.9] as V3, fingers: [0.2, 0.9, -0.3] as V3 };
const WAIT_R = { palm: [-0.3, 0.2, -0.9] as V3, fingers: [-0.2, 0.9, -0.3] as V3 };

const WIND_GUARD = new THREE.Vector3(-0.06, 0.02, -0.4);
const WIND_DIR = new THREE.Vector3(
  -Math.cos(rad(65)) * Math.cos(rad(40)),
  Math.sin(rad(65)),
  -Math.cos(rad(65)) * Math.sin(rad(40)),
);
const END_GUARD = new THREE.Vector3(0.24, -0.2, -0.4);
const END_DIR = new THREE.Vector3(
  -Math.cos(rad(22)) * Math.sin(rad(15)),
  -Math.sin(rad(22)),
  -Math.cos(rad(22)) * Math.cos(rad(15)),
);
const LOW_GUARD = new THREE.Vector3(OUT_R[0], OUT_R[1] - 0.14, OUT_R[2]);
const ROLL = rad(90);

const SNAP_NORMAL = new THREE.Vector3().crossVectors(WIND_DIR, END_DIR).normalize();
const [SNAP_A0, SNAP_A1] = (() => {
  const e1 = new THREE.Vector3(0, 1, 0).cross(SNAP_NORMAL).normalize();
  const e2 = new THREE.Vector3().crossVectors(SNAP_NORMAL, e1);
  const a0 = Math.atan2(WIND_DIR.dot(e2), WIND_DIR.dot(e1));
  let a1 = Math.atan2(END_DIR.dot(e2), END_DIR.dot(e1));
  if (a1 < a0) a1 += Math.PI * 2;
  return [a0, a1] as const;
})();

const _spivot = new THREE.Vector3();
const _sqa = new THREE.Quaternion();
const _sqb = new THREE.Quaternion();

function snapPose(out: BladePose, u: number, turned: boolean): BladePose {
  bladeArc(out, _spivot.lerpVectors(WIND_GUARD, END_GUARD, u), SNAP_NORMAL, 0, SNAP_A0, SNAP_A1, u);
  out.edge.applyAxisAngle(out.dir, turned ? -ROLL : ROLL);
  return out;
}

const WIND_EDGE = snapPose(bladePose(), 0, false).edge.clone();
const WIND_EDGE_TURNED = snapPose(bladePose(), 0, true).edge.clone();

function shakePose(out: BladePose, s: number, from: BladePose, turned: boolean): BladePose {
  if (s <= 0) {
    out.guard.copy(from.guard);
    out.dir.copy(from.dir);
    out.edge.copy(from.edge);
    return out;
  }
  if (s < SHAKE.wind) {
    const u = inOut(s / SHAKE.wind);
    out.guard.lerpVectors(from.guard, WIND_GUARD, u);
    guardFrame(from.dir, from.edge, _sqa);
    guardFrame(WIND_DIR, turned ? WIND_EDGE_TURNED : WIND_EDGE, _sqb);
    _sqa.slerp(_sqb, u);
    out.dir.set(0, 0, -1).applyQuaternion(_sqa);
    out.edge.set(0, -1, 0).applyQuaternion(_sqa);
    return out;
  }
  if (s < SHAKE.snap) return snapPose(out, 0, turned);
  if (s < SHAKE.snap + SHAKE.snapSecs) return snapPose(out, inQuad((s - SHAKE.snap) / SHAKE.snapSecs), turned);
  snapPose(out, 1, turned);
  if (s > SHAKE.lower) out.guard.lerp(LOW_GUARD, inQuad(seg(s, SHAKE.lower, SHAKE.hide)));
  return out;
}

export const SHAKE_CALL = { whoosh: 'shake:whoosh', cast: 'shake:cast', drip: 'shake:drip', off: 'shake:off' } as const;
export const SHAKE_SOUNDS: readonly string[] = ['gear_rustle', 'katana_flick', 'sword_swing', 'lance_plasma', 'blood_drip', 'katana_energy_off'];

function shakeCues(S: number): Cue[] {
  return [
    { t: S, sound: 'gear_rustle', volume: 0.3 },
    { t: S + SHAKE.whoosh, call: SHAKE_CALL.whoosh },
    { t: S + SHAKE.cast, kick: [0.008, 0.006] },
    { t: S + SHAKE.cast, shake: 0.04 },
    { t: S + SHAKE.cast, call: SHAKE_CALL.cast },
    { t: S + SHAKE.drip, call: SHAKE_CALL.drip },
    { t: S + SHAKE.lower, call: SHAKE_CALL.off },
  ];
}

const shakeTurn = (S: number): { from: number; to: number } => ({ from: S, to: S + SHAKE.wind + 0.005 });

const _spose = bladePose();
const _stip = new THREE.Vector3();
const _sdown = new THREE.Vector3(0, -1, 0);
const SPARK = 0x8fe6ff;

/**
 * Per-frame step for the blood shake (matches `katanaShake.ts` `shakeFrame` verbatim, plus smooth left-hand release from
 * the snapshot hilt pose `leftFromP/Q` while `katana/grips` is not yet merged on `katana/base`).
 */
export function stepBloodShake(
  api: SceneApi,
  t: number,
  S: number,
  from: BladePose,
  hold: ShakeHold = { R: false, L: false },
  leftFromP?: THREE.Vector3,
  leftFromQ?: THREE.Quaternion,
): boolean {
  if (t < S) return false;
  if (t >= S + SHAKE.hide) return true;
  const s = t - S;
  const turned = hold.R === true;
  const on = hold.L === undefined ? 0 : 1 - inOut(seg(s, 0, SHAKE.leftOut));
  shakePose(_spose, s, from, turned);
  api.katana.pose(_spose.guard, _spose.dir, _spose.edge, 'one');
  if (on > 0 && leftFromP && leftFromQ) {
    const l = api.hand('L');
    l.position.lerp(leftFromP, on);
    l.quaternion.slerp(leftFromQ, on);
  }
  return true;
}

function cueBloodShake(api: SceneApi, name: string): boolean {
  const { ctx, katana, energy } = api;
  switch (name) {
    case SHAKE_CALL.whoosh:
      katana.tip(_stip);
      if (energy) {
        ctx.audio.play('sword_swing', { position: _stip, pitch: 1.8, volume: 0.7 });
        ctx.audio.play('lance_plasma', { position: _stip, pitch: 1.6, volume: 0.25 });
      } else {
        ctx.audio.play('katana_flick', { position: _stip });
      }
      return true;
    case SHAKE_CALL.cast:
      api.flick(SHAKE.line);
      if (energy) ctx.fx.sparks(katana.tip(_stip), _sdown, 10, SPARK);
      katana.blood(0);
      return true;
    case SHAKE_CALL.drip:
      if (!energy) {
        katana.tip(_stip);
        ctx.fx.bloodHit(_stip, _sdown, 0.2);
        ctx.audio.play('blood_drip', { position: _stip, volume: 0.5 });
      }
      return true;
    case SHAKE_CALL.off:
      if (energy) {
        katana.beam(0);
        ctx.audio.play('katana_energy_off', { position: katana.tip(_stip) });
      }
      return true;
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Timings & constants (section 7.8 + 7.0)
// ---------------------------------------------------------------------------------------------

export const SHAKE_START = 1.00;
export const LENGTH = SHAKE_START + SHAKE.length; // 1.65
export const DRAW = SHAKE_START + SHAKE.draw;     // 1.50
export const KILL = 0.70;
export const COIL_START = 0.20;
export const COIL_END = 0.34;
export const TURN_START = 0.38;
export const CUT_START = 0.64;
export const CRESCENT_AT = 0.69;
export const CUT_END = 0.74;
export const TRAIL_END = 0.86;
export const PROP_SHOW = 0.18;
export const PROP_HIDE = SHAKE_START + SHAKE.hide; // 1.42

/** Full spin yaw schedule (rad): winds right -0.30, then spins left 6.583 rad to +2π over 0.36 s. */
export const YAW_COIL = -0.30;
export const YAW_END = Math.PI * 2; // 6.2831853...
export const TURN_RAD = YAW_END - YAW_COIL; // 6.583 rad
export const TURN_SECS = CUT_END - TURN_START; // 0.36 s

/** Horizontal slice plane at his waist (his body axes: x his left, y up, z his front). */
export const SLICE_PLANE: SlicePlane = { at: 'belly', off: [0, -0.03, -0.12], normal: [0, 1, 0] };
export const HOLD_SECS = 0.30;

/** Blade arc angles relative to unshaken camera forward (+ = left/CCW about world +Y). */
export const COIL_ALPHA = -0.47; // -26.9 deg: coiled at right hip, visibly trailing on right edge, wristL < 50 deg
export const KILL_ALPHA = 0.32;  // +18.4 deg left of screen center (= dead straight at him at yaw 5.96 rad)
export const END_ALPHA = 0.77;   // +44.1 deg: pointing left and forward, stopped dead, wristR < 45 deg

/** Cutting part (`mono`) distance from guard along the blade (m), and guard swing radius (m). */
const MONO_DIST = 0.66;
const ARC_RADIUS = 0.24;

/** Victim posture: fists up beside his head, elbows back and down (`flare` 0: never the scarecrow arms). */
const HANDS_UP = { hands: 1, x: 0.14, y: 0.44, z: 0.06, flare: 0 } as const;

// ---------------------------------------------------------------------------------------------
// Spin cut math & per-run state (zero per-frame allocation)
// ---------------------------------------------------------------------------------------------

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const ARC_EX = new THREE.Vector3(1, 0, 0);
const ARC_EY = new THREE.Vector3(0, 0, -1);

const _slicePt = new THREE.Vector3();
const _fwdW = new THREE.Vector3();
const _pivotW = new THREE.Vector3();
const _bp = bladePose();
const _guardV = new THREE.Vector3();
const _dirV = new THREE.Vector3();
const _edgeV = new THREE.Vector3();
const _drawGuardV = new THREE.Vector3(OUT_R[0], OUT_R[1], OUT_R[2]);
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
  hasCoilView: false,
  coilDirV: new THREE.Vector3(1, 0, 0),
  coilEdgeV: new THREE.Vector3(0, 0, -1),
  hasBeat: false,
  beat: {
    guard: new THREE.Vector3(-0.24, -0.22, -0.44),
    dir: new THREE.Vector3(-0.81, 0, -0.58).normalize(),
    edge: new THREE.Vector3(-0.58, 0, 0.81).normalize(),
  },
  beatLP: new THREE.Vector3(-0.24, -0.22, -0.35),
  beatLQ: new THREE.Quaternion(),
};

/** Deterministic camera yaw offset matching `katanaSpin.camera`, immune to camera shake jitter. */
export function camYawOffset(t: number): number {
  if (t <= COIL_START) return 0;
  if (t < COIL_END) return YAW_COIL * inOut(clamp((t - COIL_START) / (COIL_END - COIL_START)));
  if (t <= TURN_START) return YAW_COIL;
  if (t < 0.50) return YAW_COIL + (1.20 - YAW_COIL) * inQuad(clamp((t - TURN_START) / (0.50 - TURN_START)));
  if (t < 0.66) return 1.20 + (5.00 - 1.20) * clamp((t - 0.50) / (0.66 - 0.50));
  if (t < CUT_END) return 5.00 + (YAW_END - 5.00) * outQuad(clamp((t - 0.66) / (CUT_END - 0.66)));
  return YAW_END;
}

/** Blade swing angle relative to camera forward (+ = left/CCW about world +Y) at time `t`. */
export function bladeAlpha(t: number): number {
  if (t <= CUT_START) return COIL_ALPHA;
  if (t < KILL) {
    const u = clamp((t - CUT_START) / (KILL - CUT_START));
    // Smooth acceleration into the target (`u^1.5` matches exit slope cleanly while entering his waist by 0.69).
    return COIL_ALPHA + (KILL_ALPHA - COIL_ALPHA) * (u * Math.sqrt(u));
  }
  if (t < CUT_END) {
    const u = clamp((t - KILL) / (CUT_END - KILL));
    return KILL_ALPHA + (END_ALPHA - KILL_ALPHA) * outQuad(u);
  }
  return END_ALPHA;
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

/** Computes the unshaken world-space horizontal blade pose at time `t` and angle `alpha` on `y = state.sliceY`. */
function horizontalPose(t: number, alpha: number): void {
  const yaw = state.baseYaw + camYawOffset(t);
  _fwdW.set(-Math.sin(yaw), 0, -Math.cos(yaw));

  // Place the guard circle so `mono` (0.66 m past the guard) passes right through his waist center.
  const dGuard = clamp(state.sliceDist - MONO_DIST, ARC_RADIUS, 0.40);
  const dPivot = Math.max(0, dGuard - ARC_RADIUS);
  _pivotW.set(state.eyeX + _fwdW.x * dPivot, state.sliceY, state.eyeZ + _fwdW.z * dPivot);

  // `bladeArc` with normal = WORLD_UP uses e1 = (+1, 0, 0), e2 = (0, 0, -1); increasing angle sweeps CCW (+edge).
  const baseA = Math.atan2(_fwdW.dot(ARC_EY), _fwdW.dot(ARC_EX));
  const a = baseA + alpha;
  bladeArc(_bp, _pivotW, WORLD_UP, ARC_RADIUS, a - 0.1, a, 1);
}

// ---------------------------------------------------------------------------------------------
// Hand keys (section 6.6, 7.0, 7.8)
// ---------------------------------------------------------------------------------------------

const RIGHT_KEYS: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  { t: PROP_HIDE, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
];

/**
 * Left hand keys wait under the screen so `Executions.gripHands` (which runs after `hooks.frame` on `katana/base`) does
 * not overwrite `hooks.frame`'s `gripLturn` placement with raw `gripL`. Once `katana/grips` + `katana/rise` merge, replace
 * with `...shakeLeft(SHAKE_START, USE_LEFT_TURN)`.
 */
const LEFT_KEYS: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.relaxed },
  { t: PROP_SHOW, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  { t: SHAKE_START, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt, ease: 'snap' },
  { t: SHAKE_START + 0.05, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: SHAKE_START + SHAKE.leftOut, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
];

/** Every sound this file's call cues can play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = ['flesh_slice', 'blood_drip', 'blood_spill', 'blood_spray_jet', 'lance_plasma'];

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
    kneel: { dist: 0.90, aim: 'belly', drop: 0.30 },
  },
  cuts: [{ from: CUT_START, to: CUT_END }],
  // Recovery wrist turn between the horizontal cut follow-through and the diagonal blood-shake wind-up (Law 8).
  turns: [shakeTurn(SHAKE_START)],
  camera: [
    // Hold zero offset through the 0.20 s glide (K2), then coil right (-0.30) and sink 0.06 m.
    { t: COIL_START, yaw: 0, pitch: 0, drop: 0, ease: 'linear' },
    { t: COIL_END, yaw: YAW_COIL, pitch: 0, drop: 0.06, ease: 'inOut' },
    { t: TURN_START, yaw: YAW_COIL, pitch: 0, drop: 0.06, ease: 'linear' },
    // Full 6.58 rad left turn in 0.36 s (0.38 -> 0.74), pitch held steady.
    { t: 0.50, yaw: 1.20, pitch: 0, drop: 0.06, ease: 'in' },
    { t: 0.66, yaw: 5.00, pitch: 0, drop: 0.06, ease: 'linear' },
    { t: CUT_END, yaw: YAW_END, pitch: 0, drop: 0.06, ease: 'out' },
    // Hold through the beat, then return drop to 0 during the blood shake; core wraps yaw at LENGTH.
    { t: SHAKE_START, yaw: YAW_END, pitch: 0, drop: 0.06, ease: 'linear' },
    { t: PROP_HIDE, yaw: YAW_END, pitch: 0, drop: 0, ease: 'inOut' },
    { t: LENGTH, yaw: YAW_END, pitch: 0, drop: 0, ease: 'linear' },
  ],
  left: LEFT_KEYS,
  right: RIGHT_KEYS,
  props: [
    { t: PROP_SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
    { t: PROP_HIDE, prop: 'katana', hand: 'R', show: false },
  ],
  victim: [
    { t: 0.06, shape: { ...HANDS_UP, bend: -0.04, head: -0.10, tremble: 1.8 }, rate: 14 },
    { t: COIL_START, shape: { ...HANDS_UP, bend: -0.04, head: -0.14, tremble: 1.8 }, rate: 16 },
    { t: TURN_START, shape: { ...HANDS_UP, bend: -0.04, head: -0.25, tremble: 2.2 }, rate: 12 },
    { t: KILL - 0.10, shape: { ...HANDS_UP, bend: -0.04, head: -0.25, tremble: 1.0 }, rate: 9 },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: 0.22, sound: 'gear_rustle', volume: 0.7 },
    { t: TURN_START, call: 'trailOn' },
    { t: 0.40, sound: 'katana_tornado' },
    { t: 0.40, fov: [4, 0.30] },
    { t: CUT_START, sound: 'sword_swing', pitch: 0.75 },
    { t: CRESCENT_AT, call: 'crescent' },
    { t: KILL, shake: 0.35 },
    { t: KILL, kick: [0, 0.04] },
    { t: KILL, call: 'killFx' },
    { t: 0.85, call: 'beatDrip' },
    { t: TRAIL_END, call: 'trailOff' },
    { t: SHAKE_START, call: 'splitRelease' },
    ...shakeCues(SHAKE_START),
  ],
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
      state.hasCoilView = false;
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

      if (t < COIL_END) {
        // Rise smoothly from off-screen low-right into the horizontal right-hip coil without rolling the blade.
        horizontalPose(t, COIL_ALPHA);
        api.toView(_bp.guard, _guardV);
        if (!state.hasCoilView || t >= COIL_START) {
          worldDirToView(api, _bp.dir, state.coilDirV);
          worldDirToView(api, _bp.edge, state.coilEdgeV);
          state.hasCoilView = true;
        }
        const u = outQuad(clamp((t - PROP_SHOW) / (COIL_END - PROP_SHOW)));
        _curGuardV.lerpVectors(_drawGuardV, _guardV, u);
        api.katana.pose(_curGuardV, state.coilDirV, state.coilEdgeV, 'two');
        return;
      }

      if (t < SHAKE_START) {
        // Coil hold (0.34..0.38), spin trail (0.38..0.64), horizontal cut (0.64..0.74), dead-stop beat (0.74..1.00).
        horizontalPose(t, bladeAlpha(t));
        api.katana.poseOn(_bp.guard, _bp.dir, _bp.edge, 'two');
        api.toView(_bp.guard, _guardV);
        worldDirToView(api, _bp.dir, _dirV);
        worldDirToView(api, _bp.edge, _edgeV);
        // Snapshot the beat's exact view-space pose & left wrist so the blood shake takes over seamlessly at SHAKE_START.
        if (t >= CUT_END) {
          state.beat.guard.copy(_guardV);
          state.beat.dir.copy(_dirV);
          state.beat.edge.copy(_edgeV);
          const L = api.hand('L');
          state.beatLP.copy(L.position);
          state.beatLQ.copy(L.quaternion);
          state.hasBeat = true;
        }
        return;
      }

      // Blood shake (1.00..1.42), one-handed (matches `katanaShake.ts`).
      if (!state.hasBeat) {
        horizontalPose(CUT_END, END_ALPHA);
        api.toView(_bp.guard, state.beat.guard);
        worldDirToView(api, _bp.dir, state.beat.dir);
        worldDirToView(api, _bp.edge, state.beat.edge);
        api.katana.pose(state.beat.guard, state.beat.dir, state.beat.edge, 'two');
        const L = api.hand('L');
        state.beatLP.copy(L.position);
        state.beatLQ.copy(L.quaternion);
        state.hasBeat = true;
      }
      stepBloodShake(api, t, SHAKE_START, state.beat, { R: false, L: false }, state.beatLP, state.beatLQ);
    },
    cue(api, name) {
      if (cueBloodShake(api, name)) return;
      if (name === 'trailOn') {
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
          api.ctx.audio.play('lance_plasma', { position: _fxPos, pitch: 1.3, volume: 0.4 });
        } else {
          api.ctx.fx.bloodHit(_fxPos, _fxDir, 1.0);
          api.ctx.audio.play('flesh_slice', { position: _fxPos });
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
