/**
 * Execution `katanaBehead` v3: the kneeling beheading. Plays on surrendered prisoners (`surrendered`, weight 3),
 * cowering men (`cower`, weight 2), and standing men (weight 2, who drop to their knees as the player comes in) on
 * `bodies: ['kneel', 'stand']`.
 *
 * Timeline (2.10 s, the katana low in the right hand in a normal grip until the raise; no taps, no slow motion):
 *
 *   0.00–0.20  Step in beside him (kneeling, side-on, facing screen left). He looks up and round at the player, shaking.
 *   0.20–0.40  THE GRAB: the player's left hand clamps the back of his head. He flinches, hands up at the player's wrist.
 *   0.40–0.65  THE SHOVE: the hand drives his head down; he goes down onto his hands and knees (postures.ts `braced`
 *              numbers: the back bent with the shove, palms planted flat and pinned on the floor, arms bearing him,
 *              neck level, head hanging). Grunt, hands slapping the floor.
 *   0.65–0.85  THE PIN: held down a beat, shaking hard; then let go. He stays down, breathing hard and trembling: every part
 *              of his trunk keeps moving (the animator's `breath` and `quake`), never a frozen pose.
 *   0.74–1.10  The player steps back to a sword's reach from his neck; THE RAISE: the left hand joins the right on the hilt
 *              and both lift the sword slowly overhead, out of the top of the screen.
 *   1.10–1.20  THE HOLD, overhead.
 *   1.20–1.274 THE CHOP: one straight cut down in the plane square to his level neck. The arms swing it: the hands travel
 *              from above the player's head, past his neck, to belt height (`handTravelM`, >= 0.7 m), arms extending, the
 *              wrists firm with a snap at the end (`wristSharePct` < 30), the player's body dropping into it.
 *              Kill at 1.255: `api.sever('head')` at the neck joint; the head drops and rolls, the body collapses.
 *              The beheading sound (`katana_behead_full`: the owner's beheading over the wet chop, crunch, pop and blood).
 *   1.274–1.45 The blade stops low, settles with a small follow-through.
 *   1.45–2.10  THE SHAKE: the shared blood shake (`scenes/katanaShake.ts`), the weapon back at `drawAt: 1.95`.
 *
 * How the chop is made: everything is in one plane fixed in the world, square to his neck (read from his live neck bone up
 * to the hold), in plane coordinates (`a` metres forward of the eye, `b` metres up). The hands go round the player's own
 * shoulders (`SHOULDER`, under the eye, so they move with the player's body as it drops) on keys of arm angle `phi`, arm
 * length `reach` and the blade's angle to the arms `wrist`; the kill key is worked back from his neck so the cutting part
 * (socket `mono`) is on the neck joint at the kill. The guard path is driven, not the blade angle: the blade turns because
 * the arms swing it.
 *
 * Zero per-frame allocations in the hooks; `flare: 0` on every victim key.
 */
import * as THREE from 'three';
import type { PostureShape } from '../../../../characters/animation/postures';
import { postureShape } from '../../../../characters/animation/postures';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { clamp } from '../../../../core/math';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { KATANA } from '../../../../weapons/viewmodels/models/sword';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { ExecScene, HandKey, KatanaTurn, KillSpec, SceneApi, StepKey } from '../scene';
import {
  OUT_L, OUT_R, SHAKE, SHAKE_CALL, SHAKE_SOUNDS, SWING_PEAK,
  shakeCue, shakeCues, swingCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft, shakeLength, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

export { SHAKE, SHAKE_CALL, SHAKE_SOUNDS };

// ---------------------------------------------------------------------------------------------
// Times (seconds from tap)
// ---------------------------------------------------------------------------------------------

export const PROP_ON = 0.18;
export const GRAB_START = 0.20;
export const GRAB_CLAMP = 0.36;
export const SHOVE_START = 0.40;
export const SHOVE_LAND = 0.64;
export const PIN_END = 0.74;
export const STEP_DONE = 0.85;
export const JOIN_HILT = 0.88;
export const RAISE_END = 1.10;
export const DROP_START = 1.20;
export const KILL = 1.255;
/** The chop reaches its stop (inside `1.20..1.276`). */
export const DROP_SNAP = 1.274;
export const DROP_END = 1.276;
/** The follow-through's dip is over here; it settles until `SHAKE_START`. */
export const SETTLE_END = 1.300;
export const TRAIL_OFF = 1.32;
export const SHAKE_START = 1.45;
export const SHAKE_WIND = SHAKE_START + SHAKE.wind;   // 1.53
export const SHAKE_HOLD = SHAKE_START + SHAKE.snap;   // 1.55
export const SHAKE_FLICK = SHAKE_START + SHAKE.cast;  // 1.62
export const SHAKE_STILL = SHAKE_START + SHAKE.lower; // 1.72
export const PROP_OFF = SHAKE_START + SHAKE.hide;     // 1.87
export const DRAW = shakeDrawAt(SHAKE_START);         // 1.95
export const LENGTH = shakeLength(SHAKE_START);       // 2.10

/** Victim yaw (rad) over the glide: strictly side-on facing screen left (-X), neck pointing straight left. */
export const VICTIM_YAW = -Math.PI / 2;

/**
 * Seconds the overhead chop's downward whoosh peaks before `KILL` (1.255 s): ahead of `katana_behead_full` so the
 * heavy downward swoosh is heard cleanly as the blade drops onto his neck, not buried under the kill sound.
 */
export const SWING_LEAD = 0.05;
export const SWING_VOLUME = 1.6;
/** Bright heavy air rush over `katana_swing_heavy`, pitched slightly down for downward weight (peaks ~0.05 s in). */
export const SWING_AIR = { id: 'katana_cleave_air', peak: SWING_PEAK.katana_cleave, pitch: 0.85, volume: 2.6 } as const;
/** Deep air-displacement underlayer pitched down (raw peak ~0.06 s -> ~0.085 s at 0.72 pitch, aligned with `KILL - SWING_LEAD`). */
export const SWING_LOW = { id: 'katana_whoosh_low', peak: 0.085, pitch: 0.72, volume: 2.8 } as const;
/**
 * The kill's sound (audio/catalog.ts, owner 2026-12-06): the owner's own beheading (`katana_behead`) with the beheading's
 * built layers under it 5 dB down (`katana_behead_layers`), as one stack, heard over everything else at the kill.
 */
export const BEHEAD_SOUND = 'katana_behead_full';
/** Audio ids played through `hooks.cue` (checked against catalog in `katanaBehead.test.ts`). */
export const HOOK_SOUNDS: readonly string[] = [BEHEAD_SOUND, 'katana_energy_sear', ...SHAKE_SOUNDS];

// ---------------------------------------------------------------------------------------------
// The victim (postures.ts: `braced` gives the hands-and-knees numbers, `fours`, `breath`, `quake`, `turn`)
// ---------------------------------------------------------------------------------------------

const deg = (d: number): number => (d * Math.PI) / 180;
const SPARK_COLOR = 0x8fe6ff;
const BRACED = postureShape('braced');

/** 0.04–0.30: kneeling, hands low before his thighs, head up and turned to the player (on his left), shaking, panting. */
const POSE_KNEEL_LOOK: Partial<PostureShape> = {
  drop: 0.25, shift: 0.01, bend: 0.10, head: -0.22, kneel: 1, turn: 0.5,
  hands: 1, x: 0.08, y: -0.42, z: 0.18, flare: 0, tremble: 1.8, quake: 0.8, breath: 0.8,
};
/** 0.30–0.42: the hand clamps his head: he flinches and both hands shoot up at the player's wrist. */
const POSE_GRAB_REACT: Partial<PostureShape> = {
  drop: 0.26, shift: 0.01, bend: 0.22, head: 0.12, kneel: 1, turn: 0.2,
  hands: 1, x: 0.02, y: 0.54, z: 0.04, flare: 0, tremble: 2.6, quake: 1.3, breath: 1,
};
/** 0.42–0.74: shoved down onto his hands and knees and held there, shaking hard under the pin. */
const POSE_BRACED_PIN: Partial<PostureShape> = {
  ...BRACED, hands: 1, x: 0.04, y: -0.6, z: 0.4, flare: 0, quake: 1.7, breath: 1.1, tremble: 1, turn: 0,
};
/** 0.74–kill: let go, he stays down on his hands, gasping and trembling. */
const POSE_BRACED_BREATHE: Partial<PostureShape> = {
  ...BRACED, hands: 1, x: 0.04, y: -0.6, z: 0.4, flare: 0, quake: 1.2, breath: 1.5, tremble: 0.8, turn: 0,
};

/** Left hand clamping the back of his head: thumb opposed, fingers spread wide and curved over the helmet crown. */
const HAND_CLAMP = packPose({
  thumb: [0.65, 0.25, 0.20, 0.15],
  index: [0.36, 0.44, 0.28, 0.20],
  middle: [0.40, 0.48, 0.30, 0.04],
  ring: [0.42, 0.50, 0.32, -0.10],
  pinky: [0.46, 0.52, 0.34, -0.24],
});

// ---------------------------------------------------------------------------------------------
// The player's hands on the hilt
// ---------------------------------------------------------------------------------------------

/**
 * Locked hilt holds per move:
 * - `TURN_ONE_FWD`: normal forward grip (`gripR`), the right hand alone, low at the side.
 * - `TURN`: the raise, the hold and the top of the chop: the right the plain way (`gripR`), the left turned (`gripLturn`),
 *   as katanaRise holds it (the arm check: wrists 15 to 22 degrees overhead; the low way round bends them past 100 there).
 * - `TURN_LOW`: the bottom of the chop, the stop and the shake (`gripRturn` + `gripL`, matching `POST_CUT_HOLD`). Each hand
 *   slides round the hilt as it comes down, with the left leading the right.
 */
const TURN_ONE_FWD: KatanaTurn = { R: false };
const TURN: KatanaTurn = { R: false, L: true };
const sliding: KatanaTurn = { Rway: 1, L: false };
const TURN_LOW: KatanaTurn = { R: true, L: false };
const POST_CUT_HOLD: ShakeHold = { R: true, L: false };

/** Low-side one-handed hold (0.18..0.85, view space): low at the right hip, edge down, tip down and back. */
const LOW_GUARD = new THREE.Vector3(0.44, -0.46, -0.26);
const LOW_DIR = new THREE.Vector3(0.08, -0.90, 0.43).normalize();
const LOW_EDGE = new THREE.Vector3(-0.86, -0.25, -0.44).normalize();
LOW_EDGE.addScaledVector(LOW_DIR, -LOW_EDGE.dot(LOW_DIR)).normalize();

/** Where the left hand joins the right on the hilt (0.88), the blade sweeping forward and up. */
const JOIN_GUARD = new THREE.Vector3(0.16, -0.22, -0.42);
const JOIN_DIR = new THREE.Vector3(0.32, -0.40, -0.86).normalize();
const JOIN_EDGE = new THREE.Vector3(-0.74, 0.44, -0.50).normalize();
JOIN_EDGE.addScaledVector(JOIN_DIR, -JOIN_EDGE.dot(JOIN_DIR)).normalize();

/** Mid-raise (view space): the hands up past the face, the blade rising (picked by the arm check: worst raise wrist 31 to 41). */
const MID_GUARD = new THREE.Vector3(0.12, 0.10, -0.46);
const MID_DIR = new THREE.Vector3(0.30, 0.40, -0.86).normalize();
const MID_EDGE = new THREE.Vector3(-0.62, 0.70, 0.30).normalize();
MID_EDGE.addScaledVector(MID_DIR, -MID_EDGE.dot(MID_DIR)).normalize();

// ---------------------------------------------------------------------------------------------
// The chop, in the plane square to his neck
// ---------------------------------------------------------------------------------------------

/**
 * The player's shoulders in plane coordinates from the eye (metres forward, metres up): the centre the arms swing about.
 * The hands are placed from it, so they ride with the player's body (the camera's drop and dip) through the chop.
 */
export const SHOULDER = { a: -0.04, b: -0.26 } as const;

/** A key of the chop: the arm's angle up from level (rad), its length shoulder to hands (m), the blade's angle to it (rad). */
export interface ChopKey { phi: number; reach: number; wrist: number }

/**
 * The chop's keys. The top: the arms up and a little back over the head, hands out of sight, the blade cocked a
 * little behind the arms. The kill: worked back from his neck (`killKey`) with the arms out at `KILL_REACH`. The end: the
 * arms on down to belt height, a little longer, and the wrists' snap.
 */
export const CHOP = {
  // Up and a little back over the head: with the eye in the chop's plane, hands straight over it (82 deg) brought the
  // forearms up through the middle of the picture at the hold; at 100 both hands are behind the eye, out of sight.
  topPhi: deg(100),
  topReach: 0.46,
  topCock: deg(3),
  killReach: 0.6,
  minReach: 0.38,
  endDrop: deg(20),
  endReach: -0.06,
  endSnap: deg(14),
  /**
   * Where in the chop (its progress, 0..1) each hand changes from the raise's way round on the hilt to the low one: both
   * while the hands are still above the top of the screen (they come into view at about 0.55). The edge turns from facing
   * away to facing down through the chop, and no one way round holds both ends: the right hand plain is 24 degrees bent at
   * 0.45 and 73 at 0.65, turned 68 and 30 (the arm check); the left turned 27 at 0.34 and 60 at 0.45, plain 76 and 36.
   */
  switchL: 0.4,
  switchR: 0.5,
};

/** The cutting part (socket `mono`) from the guard: metres along the blade and toward the edge (read from the model). */
const DEFAULT_MONO_IN_GUARD = (() => {
  const sm = KATANA.bladeLen - 0.2;
  const dy = 0.03 * sm * sm;
  const dz = KATANA.rootZ - sm - KATANA.guardZ;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-KATANA.chordTilt, 0, 0));
  return new THREE.Vector3(0, dy, dz).applyQuaternion(q);
})();
const TIP_LEN = KATANA.bladeLen + Math.abs(KATANA.rootZ - KATANA.guardZ);

/** Diagnostic measurements of the last run (read by tests and the sandbox; zero allocations). */
export const katanaBeheadMetrics = {
  /** Angle (deg) between the blade's swing plane and his neck axis (neck->head); must be 90° ± 5°. */
  cutNeckAngleDeg: NaN,
  /** Angle (deg) between the cut plane normal and horizontal (0 = perfectly upright). */
  cutUprightErrDeg: NaN,
  /** Angle (deg) between the cut plane normal and his neck axis (0 = square across the neck). */
  cutSquareErrDeg: NaN,
  /** Least distance (cm) from the blade line (guard..tip) to the neck joint (`HB.neck`) at `KILL`; must be <= 3 cm. */
  neckDistCm: NaN,
  /** Distance (cm) from the cutting point (`mono`) to the neck joint at `KILL`. */
  monoNeckDistCm: NaN,
  /** Pitch (deg) of his neck axis from level at the hold (0 = level). */
  neckLevelErrDeg: NaN,
  /** Metres from the eye to his neck along the floor in the plane, and down, at the hold (the player's reach to him). */
  neckAhead: NaN,
  neckBelow: NaN,
  /** The chop: metres the hands (the guard) travel from the hold to the stop, straight and along their path (world). */
  handTravelM: NaN,
  handPathM: NaN,
  /** Degrees the blade turns in the chop, the arms' share of it, and the share (%) the wrists add on top of the arms. */
  bladeTurnDeg: NaN,
  armTurnDeg: NaN,
  wristSharePct: NaN,
  /** The arm angle, arm length and blade-to-arm angle at the kill (deg, m, deg): what the neck's place made of it. */
  killPhiDeg: NaN,
  killReach: NaN,
  killWristDeg: NaN,
  /** Speed (m/s) the severed head left at on the kill frame. */
  headLeaveSpeed: NaN,
  /** Horizontal metres the severed head rests from his knees at the end of the scene. */
  headRestDist: NaN,
  /** Whether the headless torso ended pitched onto its front (chest forward/down). */
  bodyOnFront: false,
  /** How many times the kill's beheading sound was played this run. */
  beheadSounds: 0,
  /**
   * On the screen (the world camera): the cutting part at the kill, as a share of the screen's width from its centre
   * (negative left), and degrees the chop's path on the screen leans off straight down (from where the cutting part first
   * shows to the stop, in square screen units).
   */
  killScreenX: NaN,
  swingTiltDeg: NaN,
  /** The same for the hands (the guard): their share of the width from the centre at the kill, and their path's lean. */
  killHandsX: NaN,
  handsTiltDeg: NaN,
};
if (typeof globalThis !== 'undefined') {
  (globalThis as { __katanaBeheadMetrics?: typeof katanaBeheadMetrics }).__katanaBeheadMetrics = katanaBeheadMetrics;
}

// ---------------------------------------------------------------------------------------------
// Runtime state & zero-allocation scratch
// ---------------------------------------------------------------------------------------------

const state = {
  /** The cutting part's offset from the guard: metres along the blade (`monoRho`) at `monoTurn` radians toward the edge. */
  monoInGuard: DEFAULT_MONO_IN_GUARD.clone(),
  monoRho: 0.668,
  monoTurn: 0.02,
  /** His neck joint and neck axis (world), read live until the plane is locked at the hold. */
  neckW: new THREE.Vector3(0, 0.58, 0),
  neckAxisW: new THREE.Vector3(-1, 0, 0),
  /** The chop's plane in the world: its normal (level, square to the neck), and `fwd` (level, in it, away from the eye). */
  normalW: new THREE.Vector3(1, 0, 0),
  fwdW: new THREE.Vector3(0, 0, -1),
  locked: false,
  /** The kill key, worked back from the neck. */
  kill: { phi: 0, reach: CHOP.killReach, wrist: 0 } as ChopKey,
  top: { phi: CHOP.topPhi, reach: CHOP.topReach, wrist: 0 } as ChopKey,
  end: { phi: 0, reach: CHOP.killReach, wrist: 0 } as ChopKey,
  /** The neck in plane coordinates at the lock (from the eye's foot on the plane). */
  neckA: 0.9,
  neckB: -0.75,
  /** The chop's travel, measured from the live frames. */
  travelFrom: new THREE.Vector3(),
  travelLast: new THREE.Vector3(),
  travelOn: false,
  travelDone: false,
  /** The stop, held in the hands (view space, despite the names): the pose the chop ended in, the point and axis it dips about. */
  stopAxisV: new THREE.Vector3(1, 0, 0),
  stopPivotW: new THREE.Vector3(),
  stopGuardW: new THREE.Vector3(),
  stopDirW: new THREE.Vector3(),
  stopEdgeW: new THREE.Vector3(),
  hasStopWorld: false,
  /** The post-cut view-space blade pose handed into `shakeFrame` at `SHAKE_START`. */
  postCut: bladePose(),
  hasPostCut: false,
  /** His knees (world) at the kill, for the head's roll distance. */
  kneesW: new THREE.Vector3(),
  hasKnees: false,
  trailActive: false,
  /** The chop's path on the screen: where the cutting part first showed (x in heights, y), and whether it has. */
  pathFrom: new THREE.Vector2(),
  pathOn: false,
  handsFrom: new THREE.Vector2(),
  handsOn: false,
};

const _bp = bladePose();
const _bw = bladePose();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _O = new THREE.Vector3();
const _guard = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _at = new THREE.Vector3();
const _crownW = new THREE.Vector3();
const _crownV = new THREE.Vector3();
const _palmV = new THREE.Vector3();
const _fingV = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _m0 = new THREE.Matrix4();
const _m1 = new THREE.Matrix4();
const _UP = new THREE.Vector3(0, 1, 0);
const _leftPos = new THREE.Vector3();
const _leftQuat = new THREE.Quaternion();
const _gripPos = new THREE.Vector3();
const _gripQuat = new THREE.Quaternion();
const _key: ChopKey = { phi: 0, reach: 0, wrist: 0 };

// ---------------------------------------------------------------------------------------------
// Helpers (zero allocation)
// ---------------------------------------------------------------------------------------------

function viewPointToWorld(api: SceneApi, v: THREE.Vector3, out: THREE.Vector3): boolean {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return false;
  out.copy(v).applyMatrix4(viewCamera.matrixWorldInverse).applyMatrix4(camera.matrixWorld);
  return true;
}

function worldDirToView(api: SceneApi, d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return out.copy(d);
  return out.copy(d).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld).normalize();
}

/** The eye (the world camera), world. */
function eyeOf(api: SceneApi, out: THREE.Vector3): THREE.Vector3 {
  const cam = api.ctx.render.camera;
  if (!cam) return out.set(0, 1.6, 0);
  return out.setFromMatrixPosition(cam.matrixWorld);
}

/** Reads the live neck joint (`HB.neck`) and neck axis (`HB.neck -> HB.head`), world. */
function readNeck(api: SceneApi): void {
  const neck = api.char.bones?.[HB.neck];
  const head = api.char.bones?.[HB.head];
  if (neck && head) {
    neck.updateWorldMatrix(true, false);
    head.updateWorldMatrix(true, false);
    state.neckW.setFromMatrixPosition(neck.matrixWorld);
    _v0.setFromMatrixPosition(head.matrixWorld).sub(state.neckW);
    if (_v0.lengthSq() > 1e-8) {
      state.neckAxisW.copy(_v0).normalize();
      return;
    }
  }
  api.point('nape', state.neckW);
  api.bodyDir([0, 0, 1], state.neckAxisW).normalize();
}

/**
 * The plane square to his neck, from the neck as last read: level normal along the neck, `fwd` level in it and away from
 * the eye. Then the neck in plane coordinates, and the chop's keys worked back from it.
 */
function placePlane(api: SceneApi): void {
  state.normalW.set(state.neckAxisW.x, 0, state.neckAxisW.z);
  if (state.normalW.lengthSq() < 1e-6) state.normalW.set(1, 0, 0);
  state.normalW.normalize();
  state.fwdW.crossVectors(_UP, state.normalW).normalize();
  eyeOf(api, _eye);
  if (_v0.subVectors(state.neckW, _eye).dot(state.fwdW) < 0) state.fwdW.negate();
  neckInPlane(api);
}

/**
 * The neck in plane coordinates from this frame's eye, and the chop's keys worked back from it. Called every frame of the
 * chop: the player's body drops into it (the camera's keys), and the hands go with the shoulders, so the kill key is
 * re-solved from where the shoulders are now and the cutting part still meets the neck joint at the kill.
 */
function neckInPlane(api: SceneApi): void {
  foot(eyeOf(api, _eye), _O);
  _v0.subVectors(state.neckW, _O);
  state.neckA = _v0.dot(state.fwdW);
  state.neckB = _v0.y;
  chopKeys();
}

/** The foot of the eye on the plane: where plane coordinates are counted from. */
function foot(eye: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _v3.subVectors(eye, state.neckW);
  return out.copy(eye).addScaledVector(state.normalW, -_v3.dot(state.normalW));
}

/**
 * The kill key: the arms out (`CHOP.killReach`, less for a nearer neck), the blade at whatever angle puts the cutting part on the neck joint (two
 * circles: the hands' about the shoulder, the cutting part's about the hands), the hands on the far, upper meeting point.
 * The top and the end follow from it.
 */
function chopKeys(): void {
  const dx = state.neckA - SHOULDER.a, dy = state.neckB - SHOULDER.b;
  const D = Math.max(1e-3, Math.hypot(dx, dy));
  const rho = state.monoRho;
  // The arms as long as puts the blade straight on from them into his neck (a neck nearer than usual, on a step up, has
  // the arms bend in rather than the wrists), between `minReach` and `killReach`.
  const R = clamp(D - rho, CHOP.minReach, CHOP.killReach);
  const ux = dx / D, uy = dy / D;
  let hx: number, hy: number;
  if (D >= R + rho) {
    // Out of reach: arms and blade in one line toward him (the blade still meets him, a little short).
    hx = ux * R;
    hy = uy * R;
  } else {
    const along = (R * R - rho * rho + D * D) / (2 * D);
    const off = Math.sqrt(Math.max(0, R * R - along * along));
    // The meeting point on the far-and-up side (the arms out in front, not folded under).
    hx = ux * along - uy * off;
    hy = uy * along + ux * off;
  }
  const phi = Math.atan2(hy, hx);
  const theta = Math.atan2(dy - hy, dx - hx) + state.monoTurn;
  state.kill.phi = phi;
  state.kill.reach = Math.hypot(hx, hy);
  state.kill.wrist = theta - phi;
  state.top.phi = CHOP.topPhi;
  state.top.reach = CHOP.topReach;
  state.top.wrist = state.kill.wrist + CHOP.topCock;
  state.end.phi = phi - CHOP.endDrop;
  state.end.reach = state.kill.reach + CHOP.endReach;
  state.end.wrist = state.kill.wrist - CHOP.endSnap;
}

/** The chop's progress 0..1 at `t` (0 at the hold, 1 at the stop), and the share of it at the kill. */
const dropU = (t: number): number => seg(t, DROP_START, DROP_SNAP);
const U_KILL = (KILL - DROP_START) / (DROP_SNAP - DROP_START);

/**
 * One value through three keys at u = 0, `U_KILL` and 1: from rest at the top, fastest through the kill, still moving at the
 * stop (the stop is dead). Never overshoots a key (as katanaRise's `through`).
 */
export function through3(u: number, v0: number, v1: number, v2: number): number {
  if (u <= 0) return v0;
  if (u >= 1) return v2;
  const h1 = U_KILL, h2 = 1 - U_KILL;
  const d0 = (v1 - v0) / h1, d1 = (v2 - v1) / h2;
  const m1 = d0 * d1 > 0 ? (2 * d0 * d1) / (d0 + d1) : 0;
  if (u < U_KILL) {
    // From rest, eased in: the first part on a warped clock so the blade leaves the hold gently.
    const w = (u / h1) ** 1.6;
    return hermite(w, h1, v0, v1, 0, m1 / 1.6);
  }
  return hermite((u - U_KILL) / h2, h2, v1, v2, m1, d1);
}
function hermite(u: number, h: number, p0: number, p1: number, m0: number, m1: number): number {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1;
}

/** The chop's key at `u` into `out`. */
export function chopKey(u: number, out: ChopKey): ChopKey {
  const { top, kill, end } = state;
  out.phi = through3(u, top.phi, kill.phi, end.phi);
  out.reach = through3(u, top.reach, kill.reach, end.reach);
  out.wrist = through3(u, top.wrist, kill.wrist, end.wrist);
  return out;
}

/**
 * The blade for a chop key, in the world, from this frame's eye (the shoulder hangs under it): the guard at the hands, the
 * blade at `phi + wrist` in the plane, the edge on the side it cuts down with.
 */
function chopWorld(api: SceneApi, k: ChopKey, out: BladePose): BladePose {
  foot(eyeOf(api, _eye), _O);
  const ha = SHOULDER.a + k.reach * Math.cos(k.phi);
  const hb = SHOULDER.b + k.reach * Math.sin(k.phi);
  out.guard.copy(_O).addScaledVector(state.fwdW, ha).addScaledVector(_UP, hb);
  const th = k.phi + k.wrist;
  const c = Math.cos(th), s = Math.sin(th);
  out.dir.copy(state.fwdW).multiplyScalar(c).addScaledVector(_UP, s);
  out.edge.copy(state.fwdW).multiplyScalar(s).addScaledVector(_UP, -c);
  return out;
}

/** The same, in view space (what `api.katana.pose` takes). */
function chopView(api: SceneApi, k: ChopKey, out: BladePose): BladePose {
  chopWorld(api, k, _bw);
  api.toView(_bw.guard, out.guard);
  worldDirToView(api, _bw.dir, out.dir);
  worldDirToView(api, _bw.edge, out.edge);
  return out;
}

/**
 * The arms' and the wrists' shares of the blade's turn through the chop, worked from the keys: the blade turns by the arm
 * angle plus the wrist angle, so the wrists' share is what the wrist angle changes over what the blade turns.
 */
function chopShares(): void {
  const N = 120;
  let blade = 0, arm = 0, wrist = 0;
  chopKey(0, _key);
  let pPhi = _key.phi, pWrist = _key.wrist;
  for (let i = 1; i <= N; i++) {
    chopKey(i / N, _key);
    arm += Math.abs(_key.phi - pPhi);
    wrist += Math.abs(_key.wrist - pWrist);
    blade += Math.abs(_key.phi + _key.wrist - pPhi - pWrist);
    pPhi = _key.phi;
    pWrist = _key.wrist;
  }
  katanaBeheadMetrics.bladeTurnDeg = THREE.MathUtils.radToDeg(blade);
  katanaBeheadMetrics.armTurnDeg = THREE.MathUtils.radToDeg(arm);
  katanaBeheadMetrics.wristSharePct = blade > 1e-6 ? (wrist / blade) * 100 : 0;
  katanaBeheadMetrics.killPhiDeg = THREE.MathUtils.radToDeg(state.kill.phi);
  katanaBeheadMetrics.killReach = state.kill.reach;
  katanaBeheadMetrics.killWristDeg = THREE.MathUtils.radToDeg(state.kill.wrist);
}

/** The alignment numbers at the kill: the plane against his neck, and the blade's line and cutting part against its joint. */
function recordCutAlignment(api: SceneApi): void {
  const dot = clamp(Math.abs(state.normalW.dot(state.neckAxisW)), 0, 1);
  katanaBeheadMetrics.cutNeckAngleDeg = THREE.MathUtils.radToDeg(Math.asin(dot));
  katanaBeheadMetrics.cutSquareErrDeg = Math.abs(90 - katanaBeheadMetrics.cutNeckAngleDeg);
  katanaBeheadMetrics.cutUprightErrDeg = THREE.MathUtils.radToDeg(Math.abs(Math.asin(clamp(state.normalW.y, -1, 1))));
  katanaBeheadMetrics.neckLevelErrDeg = THREE.MathUtils.radToDeg(Math.abs(Math.asin(clamp(state.neckAxisW.y, -1, 1))));
  chopWorld(api, chopKey(U_KILL, _key), _bw);
  guardFrame(_bw.dir, _bw.edge, _q0);
  _v0.copy(state.monoInGuard).applyQuaternion(_q0).add(_bw.guard);
  katanaBeheadMetrics.monoNeckDistCm = _v0.distanceTo(state.neckW) * 100;
  _v0.subVectors(state.neckW, _bw.guard);
  const s = clamp(_v0.dot(_bw.dir), 0, TIP_LEN);
  _v1.copy(_bw.guard).addScaledVector(_bw.dir, s);
  katanaBeheadMetrics.neckDistCm = _v1.distanceTo(state.neckW) * 100;
  const cam = api.ctx.render.camera as THREE.PerspectiveCamera | undefined;
  if (onScreen(api, monoOf(_bw, _v0), _scr) && cam) katanaBeheadMetrics.killScreenX = _scr.x / (cam.aspect ?? 16 / 9);
  if (onScreen(api, _bw.guard, _scr) && cam) katanaBeheadMetrics.killHandsX = _scr.x / (cam.aspect ?? 16 / 9);
}

const _scr = new THREE.Vector2();
/**
 * A world point on the screen of the world camera, in square units (screen heights from the centre: x right, y up), into
 * `out`; false behind the eye or well off the screen.
 */
function onScreen(api: SceneApi, p: THREE.Vector3, out: THREE.Vector2): boolean {
  const cam = api.ctx.render.camera as THREE.PerspectiveCamera | undefined;
  if (!cam || !cam.matrixWorldInverse) return false;
  _v3.copy(p).applyMatrix4(cam.matrixWorldInverse);
  if (_v3.z > -0.05) return false;
  const tan = Math.tan(THREE.MathUtils.degToRad((cam.fov ?? 70) / 2));
  out.set(_v3.x / -_v3.z / tan / 2, _v3.y / -_v3.z / tan / 2);
  const half = (cam.aspect ?? 16 / 9) / 2;
  return Math.abs(out.x) <= half * 1.2 && Math.abs(out.y) <= 0.6;
}

/** The cutting part (socket `mono`) of a world blade pose, into `out`. */
function monoOf(pose: BladePose, out: THREE.Vector3): THREE.Vector3 {
  guardFrame(pose.dir, pose.edge, _q3);
  return out.copy(state.monoInGuard).applyQuaternion(_q3).add(pose.guard);
}

/** The chop's path on the screen: from where the cutting part first shows; `last` closes it and reads the lean. */
function trackScreen(api: SceneApi, pose: BladePose, last: boolean): void {
  if (onScreen(api, pose.guard, _scr)) {
    if (!state.handsOn) {
      state.handsFrom.copy(_scr);
      state.handsOn = true;
    } else if (last) {
      const dx = _scr.x - state.handsFrom.x, dy = _scr.y - state.handsFrom.y;
      if (Math.hypot(dx, dy) > 0.05) katanaBeheadMetrics.handsTiltDeg = THREE.MathUtils.radToDeg(Math.atan2(Math.abs(dx), Math.abs(dy)));
    }
  }
  if (!onScreen(api, monoOf(pose, _v2), _scr)) return;
  if (!state.pathOn) {
    state.pathFrom.copy(_scr);
    state.pathOn = true;
    return;
  }
  if (!last) return;
  const dx = _scr.x - state.pathFrom.x, dy = _scr.y - state.pathFrom.y;
  if (Math.hypot(dx, dy) > 0.05) katanaBeheadMetrics.swingTiltDeg = THREE.MathUtils.radToDeg(Math.atan2(Math.abs(dx), Math.abs(dy)));
}

/** The hands' travel through the chop, from the live frames (world), so the player's own drop counts. */
function trackTravel(t: number, guardW: THREE.Vector3): void {
  if (state.travelDone) return;
  if (t < DROP_START) {
    state.travelFrom.copy(guardW);
    state.travelLast.copy(guardW);
    state.travelOn = true;
    katanaBeheadMetrics.handPathM = 0;
    return;
  }
  if (!state.travelOn) return;
  katanaBeheadMetrics.handPathM += guardW.distanceTo(state.travelLast);
  state.travelLast.copy(guardW);
  if (t >= DROP_SNAP) {
    katanaBeheadMetrics.handTravelM = guardW.distanceTo(state.travelFrom);
    state.travelDone = true;
  }
}

/**
 * The player's left hand on the back of his head through the grab (0.20..0.40), shove (0.40..0.64) and pin
 * (0.64..0.74), then off toward the katana hilt (0.74..0.88).
 */
function poseLeftGrab(api: SceneApi, t: number): void {
  const L = api.hand('L');
  const head = api.char.bones?.[HB.head];
  if (head) {
    head.updateWorldMatrix(true, false);
    _v0.set(0.02, 0.14, -0.07);
    _crownW.copy(_v0).applyMatrix4(head.matrixWorld);
  } else {
    api.point('crown', _crownW);
  }
  api.toView(_crownW, _crownV);
  // Inside comfortable reach, so a sleeve's cut end never shows even on a tall Warden or the arm check's stand-in.
  if (_crownV.x > 0.02) _crownV.x = 0.02;
  if (_crownV.y > 0.14) _crownV.y = 0.14;
  const dist = _crownV.length();
  const maxReach = 0.63;
  if (dist > maxReach) _crownV.multiplyScalar(maxReach / dist);

  const shoveU = inOut(seg(t, SHOVE_START, SHOVE_LAND));
  _palmV.set(-0.22 - 0.08 * shoveU, -0.92 + 0.08 * shoveU, -0.32 + 0.14 * shoveU).normalize();
  _fingV.set(-0.28 - 0.10 * shoveU, 0.24 - 0.20 * shoveU, -0.93).normalize();
  _fingV.addScaledVector(_palmV, -_fingV.dot(_palmV)).normalize();
  wristFrame(_crownV, _palmV, _fingV, _leftPos, _leftQuat);

  if (t < GRAB_CLAMP) {
    const u = inOut(seg(t, PROP_ON, GRAB_CLAMP));
    const arcY = Math.sin(u * Math.PI) * 0.10;
    _v1.set(OUT_L[0], OUT_L[1], OUT_L[2]);
    _v2.set(0.3, 0.2, -0.9).normalize();
    _v3.set(0.2, 0.9, -0.3).normalize();
    wristFrame(_v1, _v2, _v3, _gripPos, _gripQuat);
    L.position.lerpVectors(_gripPos, _leftPos, u);
    L.position.y += arcY;
    L.quaternion.slerpQuaternions(_gripQuat, _leftQuat, u - 0.28 * u * (1 - u));
  } else if (t <= PIN_END) {
    // Clamped on the back of his head through the flinch, the shove and the pin; it shakes with him while he is pinned.
    const pinned = seg(t, SHOVE_LAND, PIN_END);
    const trem = 0.004 * Math.sin((t - SHOVE_LAND) * 37) * Math.sin(Math.PI * pinned);
    L.position.copy(_leftPos);
    L.position.x += trem;
    L.position.y += trem * 0.7;
    L.quaternion.copy(_leftQuat);
  } else {
    // Off the helmet, back and down toward the player (the sleeve's end off the screen), onto `gripLturn` at `JOIN_HILT`.
    const u = inOut(seg(t, PIN_END, JOIN_HILT));
    const pullBackZ = Math.sin(u * Math.PI) * 0.12;
    const dropY = -Math.sin(u * Math.PI) * 0.08;
    const model = api.prop('katana') as ReturnType<SceneApi['prop']> | undefined;
    const gGuard = model?.sockets?.guard;
    const gL = model?.sockets?.gripLturn;
    if (gGuard && gL) {
      gGuard.updateMatrix();
      gL.updateMatrix();
      guardFrame(JOIN_DIR, JOIN_EDGE, _q0);
      _m0.compose(JOIN_GUARD, _q0, _v1.set(1, 1, 1))
        .multiply(_m1.copy(gGuard.matrix).invert())
        .multiply(gL.matrix);
      _m0.decompose(_gripPos, _gripQuat, _v1);
    } else {
      _gripPos.set(JOIN_GUARD.x - 0.04, JOIN_GUARD.y - 0.14, JOIN_GUARD.z + 0.06);
      _gripQuat.copy(_leftQuat);
    }
    L.position.lerpVectors(_leftPos, _gripPos, u);
    L.position.y += dropY;
    L.position.z += pullBackZ;
    L.quaternion.slerpQuaternions(_leftQuat, _gripQuat, u - 0.36 * u * (1 - u));
  }
}

// ---------------------------------------------------------------------------------------------
// Hand keys (off-screen bounds & finger curls for `checkScene` + `shakeLeft`;
// `hooks.frame` places the katana via `api.katana.pose` and the left grab via `poseLeftGrab`).
// ---------------------------------------------------------------------------------------------

const WAIT_L = { palm: [0.3, 0.2, -0.9] as const, fingers: [0.2, 0.9, -0.3] as const };
const WAIT_R = { palm: [-0.3, 0.2, -0.9] as const, fingers: [-0.2, 0.9, -0.3] as const };

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: PROP_ON, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: GRAB_CLAMP - 0.04, at: { view: [-0.10, -0.04, -0.52] }, ...WAIT_L, pose: HANDS.open, ease: 'inOut' },
  { t: GRAB_CLAMP, at: { view: [-0.10, -0.04, -0.52] }, ...WAIT_L, pose: HAND_CLAMP, ease: 'inOut' },
  { t: PIN_END, at: { view: [-0.10, -0.18, -0.52] }, ...WAIT_L, pose: HAND_CLAMP },
  { t: PIN_END + 0.04, at: { view: [-0.12, -0.14, -0.48] }, ...WAIT_L, pose: HANDS.open, ease: 'out' },
  { t: JOIN_HILT, at: { view: [0.10, -0.36, -0.40] }, ...WAIT_L, pose: HANDS.hilt, ease: 'inOut' },
  ...shakeLeft(SHAKE_START, POST_CUT_HOLD.L).slice(1),
  { t: DRAW - 0.02, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  { t: PROP_ON, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_START),
  { t: DRAW - 0.02, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.relaxed },
];

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

function begin(api: SceneApi): void {
  state.locked = false;
  state.hasStopWorld = false;
  state.hasPostCut = false;
  state.hasKnees = false;
  state.trailActive = false;
  state.travelOn = false;
  state.travelDone = false;

  // The cutting part's place on the live katana, when there is one.
  state.monoInGuard.copy(DEFAULT_MONO_IN_GUARD);
  try {
    const model = api.prop('katana');
    const g = model?.sockets?.guard;
    const m = model?.sockets?.mono;
    if (g && m) {
      model.root.updateMatrixWorld(true);
      _m0.copy(g.matrixWorld).invert().multiply(m.matrixWorld);
      state.monoInGuard.setFromMatrixPosition(_m0);
    }
  } catch {
    // A minimal test mock: the default.
  }
  // In the guard's frame the blade runs down -Z and the edge faces -Y (`guardFrame`).
  const along = -state.monoInGuard.z, toEdge = -state.monoInGuard.y;
  state.monoRho = Math.hypot(along, toEdge);
  state.monoTurn = Math.atan2(toEdge, along);

  const m = katanaBeheadMetrics;
  m.cutNeckAngleDeg = NaN;
  m.cutUprightErrDeg = NaN;
  m.cutSquareErrDeg = NaN;
  m.neckDistCm = NaN;
  m.monoNeckDistCm = NaN;
  m.neckLevelErrDeg = NaN;
  m.neckAhead = NaN;
  m.neckBelow = NaN;
  m.handTravelM = NaN;
  m.handPathM = NaN;
  m.bladeTurnDeg = NaN;
  m.armTurnDeg = NaN;
  m.wristSharePct = NaN;
  m.killPhiDeg = NaN;
  m.killReach = NaN;
  m.killWristDeg = NaN;
  m.headLeaveSpeed = NaN;
  m.headRestDist = NaN;
  m.bodyOnFront = false;
  m.beheadSounds = 0;
  m.killScreenX = NaN;
  m.swingTiltDeg = NaN;
  m.killHandsX = NaN;
  m.handsTiltDeg = NaN;
  state.pathOn = false;
  state.handsOn = false;
}

function frame(api: SceneApi, t: number): void {
  // His neck, live, until the plane is locked at the top of the raise.
  if (!state.locked && api.enemy.alive) readNeck(api);

  // Afterimage ribbon during the chop.
  const wantTrail = t >= DROP_START && t <= TRAIL_OFF;
  if (wantTrail !== state.trailActive) {
    api.katana.trail(wantTrail);
    state.trailActive = wantTrail;
  }

  if (t < PROP_ON || t > PROP_OFF + 1e-6) {
    updateEndDiagnostics(api, t);
    return;
  }

  if (t < JOIN_HILT) {
    // The right hand alone, low at the right side, normal grip; it shifts with the player's weight in the shove.
    const shoveW = inOut(seg(t, SHOVE_START, SHOVE_LAND)) * (1 - inOut(seg(t, PIN_END, STEP_DONE)));
    const bringIn = inOut(seg(t, PIN_END + 0.04, JOIN_HILT));
    const entryU = outQuad(seg(t, PROP_ON, PROP_ON + 0.10));
    _guard.set(
      LOW_GUARD.x + 0.02 * shoveW,
      LOW_GUARD.y - 0.02 * shoveW - 0.08 * (1 - entryU),
      LOW_GUARD.z + 0.02 * shoveW,
    );
    _guard.lerp(JOIN_GUARD, bringIn);
    if (bringIn > 1e-4) {
      guardFrame(LOW_DIR, LOW_EDGE, _q0);
      guardFrame(JOIN_DIR, JOIN_EDGE, _q1);
      _q0.slerp(_q1, bringIn);
      _dir.set(0, 0, -1).applyQuaternion(_q0).normalize();
      _edge.set(0, -1, 0).applyQuaternion(_q0).normalize();
    } else {
      _dir.copy(LOW_DIR);
      _edge.copy(LOW_EDGE);
    }
    api.katana.pose(_guard, _dir, _edge, 'one', TURN_ONE_FWD);
    poseLeftGrab(api, t);
  } else if (t < RAISE_END) {
    // The slow two-handed raise, overhead: a curve from the join, up past the face, to the chop's top key.
    placePlane(api);
    chopView(api, chopKey(0, _key), _bp);
    const u = inOut(seg(t, JOIN_HILT, RAISE_END));
    const om = 1 - u;
    const cx = 2 * MID_GUARD.x - 0.5 * (JOIN_GUARD.x + _bp.guard.x);
    const cy = 2 * MID_GUARD.y - 0.5 * (JOIN_GUARD.y + _bp.guard.y);
    const cz = 2 * MID_GUARD.z - 0.5 * (JOIN_GUARD.z + _bp.guard.z);
    _guard.set(
      om * om * JOIN_GUARD.x + 2 * om * u * cx + u * u * _bp.guard.x,
      om * om * JOIN_GUARD.y + 2 * om * u * cy + u * u * _bp.guard.y,
      om * om * JOIN_GUARD.z + 2 * om * u * cz + u * u * _bp.guard.z,
    );
    guardFrame(JOIN_DIR, JOIN_EDGE, _q0);
    guardFrame(MID_DIR, MID_EDGE, _q1);
    guardFrame(_bp.dir, _bp.edge, _q2);
    _q3.slerpQuaternions(_q0, _q1, u);
    _q1.slerp(_q2, u);
    _q3.slerp(_q1, u);
    _dir.set(0, 0, -1).applyQuaternion(_q3).normalize();
    _edge.set(0, -1, 0).applyQuaternion(_q3).normalize();
    api.katana.pose(_guard, _dir, _edge, 'two', TURN);
  } else if (t < DROP_SNAP) {
    // The hold, then the chop: the plane is locked from his neck at the top of the raise.
    if (!state.locked) {
      placePlane(api);
      state.locked = true;
      katanaBeheadMetrics.neckAhead = state.neckA;
      katanaBeheadMetrics.neckBelow = -state.neckB;
      chopShares();
    }
    neckInPlane(api);
    const u = dropU(t);
    chopKey(u, _key);
    chopView(api, _key, _bp);
    // The support sockets are a half turn apart about the hilt. Rotate
    // the wrist on that same circle so the palm never leaves the grip.
    const left = inOut(seg(u, CHOP.switchL - 0.18, CHOP.switchL + 0.18));
    sliding.R = inOut(seg(u, CHOP.switchR - 0.18, CHOP.switchR + 0.18));
    api.katana.pose(_bp.guard, _bp.dir, _bp.edge, 'two', sliding);
    if (left < 1) {
      const h = api.hand('L');
      _q0.setFromAxisAngle(_bp.dir, Math.PI * (1 - left));
      h.position.sub(_bp.guard).applyQuaternion(_q0).add(_bp.guard);
      h.quaternion.premultiply(_q0);
    }
    trackTravel(t, _bw.guard);
    if (t >= DROP_START) trackScreen(api, _bw, false);
    if (t >= KILL - 0.008 && Number.isNaN(katanaBeheadMetrics.cutNeckAngleDeg)) recordCutAlignment(api);
  } else if (t < SHAKE_START) {
    // The stop: held in the hands (view space: the kill's kick and shake move the player and the blade together, and the
    // core times the stop in the player's own frame), with a small follow-through dip and a settle back.
    if (!state.hasStopWorld) {
      if (!state.locked) {
        placePlane(api);
        state.locked = true;
        chopShares();
      }
      if (Number.isNaN(katanaBeheadMetrics.cutNeckAngleDeg)) recordCutAlignment(api);
      neckInPlane(api);
      chopWorld(api, chopKey(1, _key), _bw);
      trackTravel(DROP_SNAP, _bw.guard);
      trackScreen(api, _bw, true);
      foot(eyeOf(api, _eye), _O);
      // The dip turns about a point on the blade's own line an arm's length behind the hands: every point of the blade
      // moves square to it, edge first, and the hands follow through with it.
      _v0.copy(_bw.guard).addScaledVector(_bw.dir, -_key.reach);
      api.toView(_v0, state.stopPivotW);
      api.toView(_bw.guard, state.stopGuardW);
      worldDirToView(api, _bw.dir, state.stopDirW);
      worldDirToView(api, _bw.edge, state.stopEdgeW);
      // The plane's own axis (forward x up), in view space: a positive turn about it lifts the blade.
      _v3.crossVectors(state.fwdW, _UP).normalize();
      worldDirToView(api, _v3, state.stopAxisV);
      state.hasStopWorld = true;
    }
    const brakeU = outQuad(seg(t, DROP_SNAP, SETTLE_END));
    const settleU = inOut(seg(t, SETTLE_END, SHAKE_START - 0.02));
    // On down the way it cut, then a little of it back.
    const dipAng = -deg(3.8) * brakeU + deg(0.35) * settleU;
    _q0.setFromAxisAngle(state.stopAxisV, dipAng);
    const pc = state.postCut;
    pc.guard.subVectors(state.stopGuardW, state.stopPivotW).applyQuaternion(_q0).add(state.stopPivotW);
    pc.dir.copy(state.stopDirW).applyQuaternion(_q0).normalize();
    pc.edge.copy(state.stopEdgeW).applyQuaternion(_q0).normalize();
    api.katana.pose(pc.guard, pc.dir, pc.edge, 'two', TURN_LOW);
    state.hasPostCut = true;
  } else {
    // The shared blood shake (`scenes/katanaShake.ts`).
    if (!state.hasPostCut) {
      chopView(api, chopKey(1, _key), state.postCut);
      state.hasPostCut = true;
    }
    shakeFrame(api, t, SHAKE_START, state.postCut, POST_CUT_HOLD);
  }

  updateEndDiagnostics(api, t);
}

/** The middle of his knees, world (his hips in a minimal mock). */
function recordKnees(api: SceneApi, out: THREE.Vector3): void {
  const shinL = api.char.bones[HB.shinL];
  const shinR = api.char.bones[HB.shinR];
  if (shinL && shinR) {
    shinL.updateWorldMatrix(true, false);
    shinR.updateWorldMatrix(true, false);
    _v0.setFromMatrixPosition(shinL.matrixWorld);
    _v1.setFromMatrixPosition(shinR.matrixWorld);
    out.addVectors(_v0, _v1).multiplyScalar(0.5);
    return;
  }
  api.point('hips', out);
}

/** The severed head's resting distance from his knees, and whether the body ended on its front. */
function updateEndDiagnostics(api: SceneApi, t: number): void {
  if (t < KILL + 0.1 || !state.hasKnees) return;
  const loose = api.limb?.handle as { piece?: { bones?: readonly THREE.Bone[] } } | undefined;
  const headBone = loose?.piece?.bones?.[HB.head];
  if (headBone) {
    headBone.updateWorldMatrix(true, false);
    _v0.setFromMatrixPosition(headBone.matrixWorld);
    katanaBeheadMetrics.headRestDist = Math.hypot(_v0.x - state.kneesW.x, _v0.z - state.kneesW.z);
  }
  const chest = api.char.bones[HB.chest];
  if (chest) {
    chest.updateWorldMatrix(true, false);
    _m1.extractRotation(chest.matrixWorld);
    _v1.set(0, 0, 1).applyMatrix4(_m1);
    katanaBeheadMetrics.bodyOnFront = _v1.y < -0.25;
  }
}

/** The kill: the head off at the neck joint and on its way, the sound, the blood (or the energy blade's sparks); the shake. */
function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx } = api;
  if (name !== 'sever') return;
  recordKnees(api, state.kneesW);
  state.hasKnees = true;

  api.sever('head');
  // The head drops forward and down off the end of his level neck and rolls.
  api.bodyDir([0.14, 0, 0.99], _vel).setY(0);
  if (_vel.lengthSq() > 1e-8) _vel.normalize();
  _vel.multiplyScalar(0.42);
  _vel.y = -0.82;
  katanaBeheadMetrics.headLeaveSpeed = _vel.length();
  api.holdLimb(null, _vel);

  api.point('nape', _at);
  api.bodyDir([0, 0.55, 0.84], _v0).normalize();
  if (api.energy) {
    ctx.fx.sparks(_at, _v0, 20, SPARK_COLOR);
    ctx.audio.play('katana_energy_sear', { position: _at });
  } else {
    ctx.fx.bloodHit(_at, _v0, 2.0);
    // The beheading: the owner's recording over the wet chop, neck crunch, head-off pop and the blood (one stack).
    ctx.audio.play(BEHEAD_SOUND, { position: _at });
    katanaBeheadMetrics.beheadSounds++;
    api.katana.blood(1);
  }
}

function end(api: SceneApi): void {
  if (state.trailActive) {
    api.katana.trail(false);
    state.trailActive = false;
  }
  api.katana.blood(0);
  api.katana.clip(null);
}

// ---------------------------------------------------------------------------------------------
// Kill spec
// ---------------------------------------------------------------------------------------------

export const KILL_SPEC: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'nape',
  dir: [0, -1, 0.25],
  force: 10,
  over: 100,
  fling: { speed: 0.22, dir: [0, 0, 1], up: 0 },
};

// ---------------------------------------------------------------------------------------------
// Player steps: weight into the shove, then back and aside to a sword's reach, square to his neck
// ---------------------------------------------------------------------------------------------

/**
 * Where the player stands for the chop (metres forward and right of the stand spot): a sword's reach from his neck, and
 * square in the plane of the chop (the eye in it), so the look at his neck puts that plane down the middle of the screen
 * and the blade and the hands come straight down the centre (the arm check: hands 1 to 3 % of the width off it at the kill
 * on a Trooper, a Warden, a Brute and a 0.3 m step, their path within 3 degrees of straight down; at -0.36 they were 5 to
 * 9 % off to the left).
 */
export const CHOP_SPOT = { fwd: -0.30, right: -0.56 } as const;

const steps: readonly StepKey[] = [
  { t: 0.20, fwd: 0, right: 0 },
  { t: GRAB_CLAMP, fwd: 0.10, right: -0.04, ease: 'inOut' },
  { t: SHOVE_LAND, fwd: 0.14, right: -0.18, ease: 'inOut' },
  { t: PIN_END, fwd: 0.14, right: -0.18 },
  { t: RAISE_END - 0.04, fwd: CHOP_SPOT.fwd, right: CHOP_SPOT.right, ease: 'inOut' },
  { t: DROP_START + 0.02, fwd: CHOP_SPOT.fwd, right: CHOP_SPOT.right },
  { t: DROP_END, fwd: CHOP_SPOT.fwd + 0.05, right: CHOP_SPOT.right, ease: 'inOut' },
  { t: SHAKE_START, fwd: CHOP_SPOT.fwd + 0.05, right: CHOP_SPOT.right },
];

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'katanaBehead',
  bodies: ['kneel', 'stand'],
  blade: true,
  weapons: ['sword'],
  length: LENGTH,
  fov: 78,
  // Track the shove, filtering out the faster tremble in the grabbed neck.
  follow: 0.085,
  smooth: true,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    kneel: { dist: 0.80, aim: 'nape', drop: 0.14 },
    stand: { dist: 0.80, aim: 'nape', drop: 0.10 },
  },
  steps,
  allowed: f => f.headWhole,
  weight: f => (f.state === 'surrendered' ? 3 : 2),
  cuts: [{ from: DROP_START, to: DROP_END }],
  // The blade turns about its length on the way up (both hands come above the screen) and on the shake's wind-up.
  turns: [
    { from: PIN_END + 0.03, to: RAISE_END + 0.01 },
    { from: shakeTurn(SHAKE_START).from - 0.016, to: SHAKE_HOLD },
  ],
  // The body: a dip into the shove, up straight for the raise and the hold, then down into the chop.
  camera: [
    { t: 0.20, yaw: 0, pitch: 0, drop: 0 },
    { t: GRAB_CLAMP, yaw: 0, pitch: 0.02, drop: 0.06, ease: 'inOut' },
    { t: SHOVE_LAND, yaw: 0, pitch: -0.08, drop: 0.36, ease: 'inOut' },
    { t: PIN_END, yaw: 0, pitch: -0.065, drop: 0.335 },
    { t: JOIN_HILT, yaw: 0, pitch: 0.02, drop: 0.10, ease: 'inOut' },
    { t: RAISE_END, yaw: 0, pitch: 0.06, drop: -0.08, ease: 'inOut' },
    // The body follows the arms down a beat after they start (the blade leads its own first frames), and lands with the stop.
    { t: DROP_START + 0.02, yaw: 0, pitch: 0.06, drop: -0.08 },
    // Down into the chop and held there to the shake: the stop is still in the player's own frame (the core times it there).
    { t: DROP_END, yaw: 0, pitch: -0.10, drop: 0.16, ease: 'inOut' },
    { t: SHAKE_START, yaw: 0, pitch: -0.10, drop: 0.16 },
    { t: PROP_OFF, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [
    { t: PROP_ON, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
    shakeHide(SHAKE_START),
  ],
  victim: [
    { t: 0.04, shape: POSE_KNEEL_LOOK, rate: 14, yaw: VICTIM_YAW * 0.15 },
    { t: 0.20, shape: POSE_KNEEL_LOOK, rate: 14, yaw: VICTIM_YAW },
    { t: 0.30, shape: POSE_GRAB_REACT, rate: 22, yaw: VICTIM_YAW },
    { t: 0.42, shape: POSE_BRACED_PIN, rate: 16, yaw: VICTIM_YAW },
    { t: PIN_END, shape: POSE_BRACED_BREATHE, rate: 10, yaw: VICTIM_YAW },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: 0.24, sound: 'gear_rustle', at: 'head', volume: 0.65 },
    { t: 0.34, sound: 'gear_rustle', at: 'head', pitch: 1.15, volume: 0.55 },
    { t: 0.44, sound: 'vox_hit_human', at: 'head', volume: 0.85 },
    { t: 0.62, sound: 'impact_concrete', at: 'sternum', pitch: 1.25, volume: 0.55 },
    { t: 0.62, sound: 'ragdoll_bump', at: 'sternum', pitch: 1.15, volume: 0.75 },
    { t: 0.85, sound: 'gear_rustle', at: 'nape', volume: 0.5 },
    { t: 0.88, sound: 'katana_guard_raise', at: 'nape' },
    // The overhead chop's heavy downward whoosh, peaking `SWING_LEAD` (0.05 s) before the chop lands at `KILL`,
    // so the big swoosh as the blade drops is heard cleanly ahead of `katana_behead_full`.
    ...swingCues(KILL - SWING_LEAD, 'katana_swing_heavy', { volume: SWING_VOLUME }),
    { t: +(KILL - SWING_LEAD - SWING_LOW.peak).toFixed(3), sound: SWING_LOW.id, pitch: SWING_LOW.pitch, volume: SWING_LOW.volume },
    { t: +(KILL - SWING_LEAD - SWING_AIR.peak).toFixed(3), sound: SWING_AIR.id, pitch: SWING_AIR.pitch, volume: SWING_AIR.volume },
    // `sever` runs before `kill` on the kill frame: the head off, the beheading sound, the blood (energy: sparks).
    { t: KILL, call: 'sever' },
    { t: KILL, kick: [-0.05, 0] },
    { t: KILL, shake: 0.30 },
    ...shakeCues(SHAKE_START),
  ],
  kill: KILL_SPEC,
  // The cutting part (`mono`) through his neck at `KILL`.
  contact: { t: KILL, at: 'nape', prop: 'katana', socket: 'mono' },
  // The keyed tracks pass through their keys (scene.ts `smoothAt`): the grab flows into the shove, the join into the raise.
  hooks: { begin, frame, cue, end },
};

export default scene;
