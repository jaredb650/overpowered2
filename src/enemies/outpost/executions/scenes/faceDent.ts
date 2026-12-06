/**
 * Execution `faceDent` ("face dent and knee"): bare hands. A punch caves his face in and drops him to his knees; both hands
 * take his head, lift his ruined face to the camera, and a knee from under the screen bursts it. The knee throws him up and
 * away onto his back, his feet toward the player.
 *
 * The camera (owner, 2026-12-06: "look straight at this guy's head ... centre of frame right when the knee lands"):
 *   - The look goes to the middle of his head for both bodies (`framing.aim: 'head'`), trailed by `follow` (a 60 ms
 *     low-pass), so his shaking and the jolt of each blow never shake the picture.
 *   - As he drops, the eye comes down with him (`CamKey.level`): from the grab on his head to the knee it is 11 cm above
 *     the middle of his head and about 0.65 m back, so the look is under 10 degrees down and his head is on the crosshair
 *     with his shoulders, the knee and the burst in the picture round it.
 *   - No trauma shake anywhere: one short kick (a spring, 0.3 s) at each of the two blows.
 *   - After the knee the look holds on where his head was (the burst, and the stump on a trunk still upright) until
 *     `REVEAL`, then goes down after him to the floor, holds on him lying on his back, and comes level as the gun comes up.
 *
 * Timeline (2.40 s, `smooth`, no slow-mo):
 *   0.00        Rest: both hands open and low.
 *   0.00..0.15  Grab: the left hand shuts on his collar; he is pulled 8 cm in.
 *   0.15..0.32  Wind-up: the right fist goes back beside the right cheek, the player's weight goes back 0.36 m, the look
 *               turns 4 degrees right. He rears back from it.
 *   0.32..0.36  The top of the wind-up: a moving hold (the fist still drifting back 1.2 cm).
 *   0.36..0.44  Punch: a straight line to the middle of his face, fastest at contact, no wrist roll. The arm goes out to
 *               nearly its full length (over 0.4 m of the fist's travel is the arm's own); the body drives 0.13 m behind it.
 *   0.44        Contact: the dented head is swapped in, the plates on his head burst, one eye hangs and one is out, blood.
 *               His head snaps back 25 degrees, his neck and back after it; his arms are thrown out, then hang dead.
 *   0.44..0.50  The fist stays in the dent, pressing 1.5 cm on.
 *   0.50..0.82  He is driven 0.18 m back and folds onto his knees (a kneeling man only rocks back); his back rounds and his
 *               shoulders drop, his head lolls. The left hand keeps his collar and lets him down; the right comes out of
 *               his face and opens. The eye comes down with him. His knees land at 0.80: a bounce through him.
 *   0.74..1.00  The left hand leaves his collar and both come up either side of his head and shut on it.
 *   1.00..1.12  The haul (the knee's wind-up): the hands lift his face to the camera; the player sinks 1.5 cm and rocks back 2.
 *   1.12..1.28  The knee: up from under the bottom of the screen, right of the middle, the thigh running away from the eye,
 *               fastest at contact; the player rises 4 cm and drives 7 cm in behind it. His head is held still for it.
 *   1.28        Contact (the kill's moment): his head bursts into the knee stump; skull, brain and both eyes go up and
 *               back. The hands are flung apart.
 *   1.28..1.38  The blow goes through him: his back whips over, and he is driven back and up off his knees, faster all
 *               the way. The stump is on him, in the middle of the picture. The knee goes on through where his head was
 *               and straight back down out of the picture.
 *   1.38        He leaves the knee (the ragdoll): thrown up and away at the speed he was going, his feet swept toward the
 *               player, so he turns onto his back in the air.
 *   1.28..1.48  The look stays on the burst and the stump.
 *   1.48..1.94  It goes down after him as he lands on his back, the player straightening up and stepping after him.
 *   2.06        The weapon starts back up. 2.40: the player is free.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { PostureShape } from '../../../../characters/animation/postures';
import { clamp } from '../../../../core/math';
import { DANGLING_EYE_REST } from '../../../../gore/stumps/faceDent';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, outCubic, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf, wristFrame, type ExecHands } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  ROOT_STILL, victimPoint, type CamKey, type ExecScene, type HandKey, type KillSpec, type SceneApi, type StepKey, type V3, type VictimKey,
} from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

export const REST = 0.0;
export const GRAB = 0.15;
export const WIND = 0.32;
export const HOLD_WIND = 0.36;
export const PUNCH = 0.44;
export const PUNCH_STAY = 0.50;
export const RETRACT = 0.64;
export const KNEES_HIT = 0.80;
export const DROP_END = 0.82;
/** The left hand lets go of his collar, and both hands start for his head. */
export const LET_GO = 0.74;
export const REACH = 0.78;
export const GRAB_HEAD = 1.00;
/** The knee leaves the floor: the haul on his head before it is its wind-up. */
export const KNEE_START = 1.12;
export const KNEE_HIT = 1.28;
export const KNEE_PEAK = 1.32;
/**
 * His body leaves the knee (the ragdoll handoff, `ExecScene.ragdollAt`). For the 0.1 s from the knee to here the blow is
 * going through him: his head is gone, his back whips over and he is driven back and up off his knees, faster all the way,
 * so the stump is seen on him before he flies and he leaves at the speed the throw then gives him.
 */
export const THROWN = 1.38;
/** The look holds on the burst and the stump from the knee until here. */
export const REVEAL = 1.48;
/** The leg is back under the picture: it is out of the way of the stump at once. */
export const KNEE_GONE = 1.5;
/** The hands are out of the picture. */
export const RELEASE = 1.6;
/** The look is on him lying on his back. */
export const SETTLED = 1.94;
export const DRAW = 2.06;
export const LENGTH = 2.40;

/** Metres ahead of the right palm centre where the closed-fist front knuckles sit along `fingers`. */
const KNUCKLE_LEAD = 0.044;
/** Metres his root is pulled toward the player by the collar, and where the punch leaves it (driven back). */
export const PULL_GRAB = 0.08;
export const PULL_BACK = -0.1;
/** The player's steps, metres forward of the stand spot: the weight back for the wind-up, the drive of the punch, back as he
 *  drops, a rock back for the haul, the drive of the knee, and the recoil from the burst. */
export const STEP_WIND = -0.36;
export const STEP_PUNCH = -0.24;
export const STEP_KNEEL = -0.17;
export const STEP_HAUL = -0.19;
export const STEP_KNEE = -0.12;
export const STEP_AFTER = -0.2;
/** Radians the look turns right with the wind-up, and the look's own tilt while he is on his feet (his head a little over
 *  the crosshair, room for the arms under it). */
export const CAM_YAW_WIND = -THREE.MathUtils.degToRad(4);
export const CAM_PITCH_STAND = -0.09;
/** Metres the eye is held over the middle of his head for the knee (a negative `drop` with `level` 1). */
export const EYE_OVER_HEAD = 0.11;
/** Seconds the look trails his head by (`ExecScene.follow`). */
export const FOLLOW = 0.06;
/** Head snap-back angle at punch contact (25 deg) and spring-forward duration (150 ms). */
export const HEAD_SNAP_RAD = THREE.MathUtils.degToRad(25);
export const HEAD_SPRING_SEC = 0.15;
/** Radians the hands lift his face toward the camera in the haul. */
export const HEAD_LIFT_RAD = 0.3;
/**
 * The throw at the knee, metres a second: `back` and `up` for the whole of him (away from the player), then `feet` for his
 * shins and feet toward the player (his thighs `thigh` of it) and `counter` for his chest and head the other way, which
 * turns him over onto his back in the air with his legs out toward the player. He is already going back at `back` and up
 * at `up` when the ragdoll takes him (the hook drives him up to it from the knee, `THROWN`). Measured over 16 runs (8
 * random seeds, a standing and a kneeling man): hips thrown 0.86 to 1.01 m from the handoff, chest up 0.91 to 0.97, head
 * 0.60 to 0.64 m beyond the hips, feet 0.74 to 0.86 m nearer the player than the hips (legs out straight), every run.
 */
export const THROW = { back: 3.1, up: 2.7, feet: 4.2, counter: 1.8, thigh: 0.6 };
/** The lowest the look may go from the grab on his head to the end of the reveal (degrees; negative is down). */
export const KNEE_PITCH_FLOOR = -22;

// ---------------------------------------------------------------------------------------------
// Screen-to-view calibration helpers (1440x900, crosshair at 50, 50)
// ---------------------------------------------------------------------------------------------

/** Nominal screen positions (across %, down %). */
export const SCREEN = {
  restL: [30, 88] as const,
  restR: [70, 88] as const,
  windR: [88, 60] as const,
} as const;

/** Static view-space approximation for `HandKey` data (FOV 76°, 16:10 = 1440x900). */
function approxView(xPct: number, yPct: number, zDepth: number): V3 {
  const halfH = Math.abs(zDepth) * Math.tan(THREE.MathUtils.degToRad(76 / 2));
  const halfW = halfH * (1440 / 900);
  const nx = xPct / 50 - 1;
  const ny = 1 - yPct / 50;
  return [+(nx * halfW).toFixed(4), +(ny * halfH).toFixed(4), -Math.abs(zDepth)];
}

/** Projects a live world point onto screen percentage `[across%, down%]` through the world camera. */
function worldToScreenPct(cam: THREE.PerspectiveCamera, world: THREE.Vector3, out: THREE.Vector2): THREE.Vector2 {
  _proj.copy(world).project(cam);
  return out.set((_proj.x + 1) * 50, (1 - _proj.y) * 50);
}

/** Unprojects a screen percentage `[across%, down%]` at view depth `depth` (> 0) into view-camera local space. */
function screenPctToView(viewCam: THREE.PerspectiveCamera, xPct: number, yPct: number, depth: number, out: THREE.Vector3): THREE.Vector3 {
  const halfH = depth * Math.tan(THREE.MathUtils.degToRad(viewCam.fov / 2));
  const halfW = halfH * (viewCam.aspect || 1440 / 900);
  const nx = xPct / 50 - 1;
  const ny = 1 - yPct / 50;
  return out.set(nx * halfW, ny * halfH, -depth);
}

/** View-space point to the world point drawn on the same pixel (matches `executions/index.ts`). */
function viewToWorld(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = ctx.render;
  out.copy(p).applyMatrix4(viewCamera.matrixWorldInverse);
  const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
  out.x *= k;
  out.y *= k;
  return out.applyMatrix4(camera.matrixWorld);
}

/** Victim nose tip in world space (head-bone local `(0, 0.088, 0.104)` scaled by body height / 1.85). */
export function victimNoseWorld(char: SceneApi['char'], out: THREE.Vector3): THREE.Vector3 {
  const head = char.bones[HB.head];
  if (!head) return victimPoint(char, 'head', undefined, out);
  head.updateWorldMatrix(true, false);
  const s = char.rig.height / 1.85;
  return out.set(0, 0.088 * s, 0.104 * s).applyMatrix4(head.matrixWorld);
}

/** Victim face centre (slightly inside the dented bowl for knee contact) in world space. */
export function victimFaceWorld(char: SceneApi['char'], out: THREE.Vector3): THREE.Vector3 {
  const head = char.bones[HB.head];
  if (!head) return victimPoint(char, 'head', undefined, out);
  head.updateWorldMatrix(true, false);
  const s = char.rig.height / 1.85;
  return out.set(0, 0.084 * s, 0.072 * s).applyMatrix4(head.matrixWorld);
}

/** Left or right side/back head grip point in world space (side: -1 = player left / victim right, +1 = player right / victim left). */
function victimHeadGripWorld(char: SceneApi['char'], side: -1 | 1, out: THREE.Vector3): THREE.Vector3 {
  const head = char.bones[HB.head];
  if (!head) return victimPoint(char, 'head', undefined, out);
  head.updateWorldMatrix(true, false);
  const s = char.rig.height / 1.85;
  return out.set(side * 0.094 * s, 0.112 * s, -0.012 * s).applyMatrix4(head.matrixWorld);
}

// ---------------------------------------------------------------------------------------------
// Hand poses
// ---------------------------------------------------------------------------------------------

const GRAB_COLLAR = packPose({
  thumb: [0.85, 0.55, 0.45, 0.25],
  index: [0.65, 0.85, 0.72, 0.06],
  middle: [0.7, 0.88, 0.74, 0],
  ring: [0.74, 0.9, 0.76, -0.05],
  pinky: [0.78, 0.92, 0.78, -0.1],
});

const CLAMP_HEAD = packPose({
  thumb: [0.72, 0.45, 0.38, 0.28],
  index: [0.42, 0.58, 0.46, 0.12],
  middle: [0.46, 0.62, 0.48, 0.02],
  ring: [0.50, 0.64, 0.50, -0.06],
  pinky: [0.54, 0.66, 0.52, -0.14],
});

/** Tightly closed punching fist: knuckles forward, thumb wrapped across the curled middle phalanges. */
const FIST = packPose({
  thumb: [1.05, 0.85, 0.72, 0.55],
  index: [1.38, 1.58, 1.12, 0.02],
  middle: [1.42, 1.62, 1.15, 0],
  ring: [1.46, 1.64, 1.16, -0.02],
  pinky: [1.48, 1.64, 1.16, -0.04],
});

/** Thrown open by the burst: every finger straight and spread. */
const SPLAYED = packPose({
  thumb: [0.2, 0.1, 0.05, 0.5],
  index: [0.02, 0.04, 0.02, 0.22],
  middle: [0, 0.03, 0.02, 0.04],
  ring: [0.02, 0.05, 0.03, -0.14],
  pinky: [0.05, 0.08, 0.04, -0.3],
});

// ---------------------------------------------------------------------------------------------
// Live metrics (exposed on `globalThis.__faceDentMetrics` for tests and capture scripts)
// ---------------------------------------------------------------------------------------------

export const faceDentMetrics = {
  /** Punch: world-space fist travel (m), the arm's own share of it (view space, m), max straight-line angular deviation
   *  (deg), contact error at nose (cm). */
  punchTravelM: 0,
  punchArmTravelM: 0,
  punchLineDevDeg: 0,
  punchContactErrCm: Infinity,
  punchStartSpeed: 0,
  punchEndSpeed: 0,
  /** Ratio of wrist twist/roll to total hand orientation change during the punch (<= 0.30). */
  punchWristRollRatio: 0,
  /** Gore & eye state after the punch. */
  dentSwapped: false,
  eyeGibsAfterPunch: 0,
  danglingEyeAttachedAfterPunch: false,
  /** The furthest the hanging eye was thrown off the line it is being pulled along (degrees), from the punch to the knee. */
  eyeSwingDeg: 0,
  /** Standing victim hip Y drop (m) from start to 820 ms. */
  hipDropM: 0,
  /** Head grab window (`GRAB_HEAD`..`KNEE_HIT`): max hand-to-head error (cm) and sampled frame count. */
  handsOnHeadMaxErrCm: 0,
  handsOnHeadFrames: 0,
  /** Knee strike: world travel (m), the leg's own share (view space, m), kneecap-to-face error at contact (cm), speeds. */
  kneeTravelM: 0,
  kneeLegTravelM: 0,
  kneeContactErrCm: Infinity,
  kneeStartSpeed: 0,
  kneeEndSpeed: 0,
  /** Knee burst state & kill timing. */
  kneeStumpMounted: false,
  killedAt: -1,
  /** Surface blood active check from punch through end of scene. */
  surfaceBloodActiveFrames: 0,
  surfaceBloodTotalFrames: 0,
  /**
   * The knee beat's camera. Where the middle of his head was on the screen on the frame the knee landed (across %, down %),
   * how far that is from the crosshair (% of the screen), and how far the eye was from it (m). The worst his head was off
   * the crosshair from the grab on his head to the knee (%), and the lowest the look went from that grab to `REVEAL`
   * (degrees; negative is down).
   */
  headAtKnee: [NaN, NaN] as [number, number],
  headOffCentrePct: NaN,
  headDistM: NaN,
  kneeBeatWorstOffPct: 0,
  kneeBeatLowestPitchDeg: 0,
  /** Seconds from the knee the stump stayed inside the middle of the picture (within 34% of the crosshair), unbroken. */
  stumpHeldSec: 0,
  /** The biggest turn of the look in one 1/60 s (degrees), outside the frames of the two blows: a snap would show here. */
  camWorstStepDeg: 0,
  camWorstStepAt: NaN,
  /** Settled (read as the scene ends): how far up his chest faces (1: straight up), and metres his head is further from
   *  the player than his hips. */
  settledChestUp: NaN,
  settledHeadAwayM: NaN,
  /** Metres his hips were thrown from where they were at the knee, along the floor away from the player. */
  thrownM: NaN,
};

if (typeof globalThis !== 'undefined') {
  (globalThis as { __faceDentMetrics?: typeof faceDentMetrics }).__faceDentMetrics = faceDentMetrics;
}

function resetMetrics(): void {
  const m = faceDentMetrics;
  m.punchTravelM = 0;
  m.punchArmTravelM = 0;
  m.punchLineDevDeg = 0;
  m.punchContactErrCm = Infinity;
  m.punchStartSpeed = 0;
  m.punchEndSpeed = 0;
  m.punchWristRollRatio = 0;
  m.dentSwapped = false;
  m.eyeGibsAfterPunch = 0;
  m.danglingEyeAttachedAfterPunch = false;
  m.eyeSwingDeg = 0;
  m.hipDropM = 0;
  m.handsOnHeadMaxErrCm = 0;
  m.handsOnHeadFrames = 0;
  m.kneeTravelM = 0;
  m.kneeLegTravelM = 0;
  m.kneeContactErrCm = Infinity;
  m.kneeStartSpeed = 0;
  m.kneeEndSpeed = 0;
  m.kneeStumpMounted = false;
  m.killedAt = -1;
  m.surfaceBloodActiveFrames = 0;
  m.surfaceBloodTotalFrames = 0;
  m.headAtKnee = [NaN, NaN];
  m.headOffCentrePct = NaN;
  m.headDistM = NaN;
  m.kneeBeatWorstOffPct = 0;
  m.kneeBeatLowestPitchDeg = 0;
  m.stumpHeldSec = 0;
  m.camWorstStepDeg = 0;
  m.camWorstStepAt = NaN;
  m.settledChestUp = NaN;
  m.settledHeadAwayM = NaN;
  m.thrownM = NaN;
}

// ---------------------------------------------------------------------------------------------
// Per-run mutable state (zero per-frame allocations)
// ---------------------------------------------------------------------------------------------

const state = {
  hipStartY: 0,
  danglingEye: null as THREE.Object3D | null,
  punchStarted: false,
  punchStartWorld: new THREE.Vector3(),
  punchStartView: new THREE.Vector3(),
  punchEndWorld: new THREE.Vector3(),
  punchPrevWorld: new THREE.Vector3(),
  punchPrevT: -1,
  punchPrevQ: new THREE.Quaternion(),
  punchHasPrevQ: false,
  punchHandTurnSum: 0,
  punchWristRollSum: 0,
  kneeStarted: false,
  kneeStartWorld: new THREE.Vector3(),
  kneePrevWorld: new THREE.Vector3(),
  kneePrevT: -1,
  kneeActive: false,
  /** Where his face and the middle of his head were as the knee landed (world), and the kneecap then (view space). */
  kneeHitWorld: new THREE.Vector3(),
  headHitWorld: new THREE.Vector3(),
  hipsHitWorld: new THREE.Vector3(),
  kneeHitView: new THREE.Vector3(),
  kneeHitSeen: false,
  /** Each wrist's offset from its keyed track on the frame of the knee (view space): eased out after, so no hand jumps. */
  offL: new THREE.Vector3(),
  offR: new THREE.Vector3(),
  /** Saved per-frame bone overlay deltas so `poseVictimOverlay` is idempotent even when bones are not re-written. */
  overlayApplied: false,
  postHips: new THREE.Vector3(),
  deltaHips: new THREE.Vector3(),
  postHeadX: 0,
  deltaHeadX: 0,
  postNeckX: 0,
  deltaNeckX: 0,
  postSpineX: 0,
  deltaSpineX: 0,
  postChestX: 0,
  deltaChestX: 0,
  headDentActive: false,
  /** The knee has landed (his head is burst), and he has left it (the ragdoll has him). */
  kneeExploded: false,
  thrown: false,
  /** The hanging eye: the way it hangs (a unit vector in its parent's frame) and how fast that is turning; where its
   *  socket was a frame ago and how fast it was going (world), for the pull of his own movement on it. */
  eyeDir: new THREE.Vector3(),
  eyeVel: new THREE.Vector3(),
  eyePrev: new THREE.Vector3(),
  eyePrevV: new THREE.Vector3(),
  eyeFrames: 0,
  /** The look a frame ago, for the camera's measures; the stump's unbroken run in the picture. */
  camPrevFwd: new THREE.Vector3(),
  camHasPrev: false,
  stumpRun: true,
  settledRead: false,
};

// Scratch vectors & quaternions (never allocated inside `frame`)
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _fing = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _scr = new THREE.Vector2();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _g = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _rest = new THREE.Vector3(DANGLING_EYE_REST[0], DANGLING_EYE_REST[1], DANGLING_EYE_REST[2]).normalize();

/** The armour plates fitted on his head, gathered for the punch (emptied again at once). */
const _plates: THREE.Object3D[] = [];

/** Pre-allocated ring of scratch vectors for measuring straight-line punch deviation without GC. */
const PUNCH_TRACE: readonly THREE.Vector3[] = Array.from({ length: 32 }, () => new THREE.Vector3());
let punchTraceCount = 0;

// ---------------------------------------------------------------------------------------------
// Keyframes (the screen tracks; `hooks.frame` lands each hand on him as he is that frame)
// ---------------------------------------------------------------------------------------------

const REST_L = approxView(SCREEN.restL[0], SCREEN.restL[1], 0.34);
const REST_R = approxView(SCREEN.restR[0], SCREEN.restR[1], 0.34);
const WIND_R = approxView(SCREEN.windR[0], SCREEN.windR[1], 0.15);
/** Either side of his head at the knee beat's distance, and where the burst throws each hand. */
const HEAD_X = 0.1;
const HEAD_Z = -0.56;
const BURST_X = 0.3;

/** Open and low, palm up and in: at rest, and on the way out. */
const LOW = (side: -1 | 1) => ({ palm: [-side * 0.4, 0.7, -0.58] as V3, fingers: [-side * 0.15, 0.4, -0.9] as V3 });
/** Coming up beside his head: palm in toward it, fingers up and away. */
const REACH_IN = (side: -1 | 1) => ({ palm: [-side * 0.8, 0.1, -0.59] as V3, fingers: [-side * 0.1, 0.62, -0.78] as V3 });
/** Shut on the side and back of his head. */
const ON_HEAD = (side: -1 | 1) => ({ palm: [-side * 0.94, -0.14, -0.3] as V3, fingers: [-side * 0.12, 0.38, -0.92] as V3 });
/** Flung apart by the burst: palm turned out toward it, fingers up. */
const FLUNG = (side: -1 | 1) => ({ palm: [-side * 0.62, 0.12, -0.78] as V3, fingers: [side * 0.18, 0.86, -0.48] as V3 });

/** The second half of a hand's track, the same either side: up beside his head, shut on it, flung off it, down and out. */
function headKeys(side: -1 | 1): HandKey[] {
  return [
    { t: REACH, at: { view: [side * 0.26, -0.2, -0.42] }, ...REACH_IN(side), pose: HANDS.open },
    { t: GRAB_HEAD, at: { view: [side * HEAD_X, 0.01, HEAD_Z] }, ...ON_HEAD(side), pose: CLAMP_HEAD, hold: true },
    { t: KNEE_HIT, at: { view: [side * HEAD_X, -0.01, HEAD_Z + 0.04] }, ...ON_HEAD(side), pose: CLAMP_HEAD, hold: 'dead' },
    // Thrown apart and back by the burst, fingers wide; a moment there (still drifting out and down), then they fall away.
    { t: KNEE_HIT + 0.07, at: { view: [side * BURST_X, 0.04, -0.45] }, ...FLUNG(side), pose: SPLAYED },
    { t: THROWN + 0.04, at: { view: [side * (BURST_X + 0.03), -0.03, -0.43] }, ...FLUNG(side), pose: HANDS.open },
    { t: RELEASE, at: { view: [side * 0.29, -0.52, -0.36] }, ...LOW(side), pose: HANDS.relaxed },
    { t: DRAW - 0.04, at: { view: [side * 0.24, -0.8, -0.34] }, ...LOW(side), pose: HANDS.relaxed },
  ];
}

const left: HandKey[] = [
  { t: REST, at: { view: REST_L }, ...LOW(-1), pose: HANDS.open, hold: true },
  { t: GRAB, at: { on: 'collar', off: [-0.04, 0.02, 0.06] }, palm: [0.35, 0.1, -0.93], fingers: [0.6, 0.45, -0.65], pose: GRAB_COLLAR, hold: true },
  { t: PUNCH_STAY, at: { on: 'collar', off: [-0.04, 0.02, 0.06] }, palm: [0.35, 0.1, -0.93], fingers: [0.6, 0.45, -0.65], pose: GRAB_COLLAR, hold: true },
  // Keeps hold of his collar as he folds (it is this hand that lets him down), and goes from it straight to his head.
  { t: LET_GO, at: { on: 'collar', off: [-0.04, 0.02, 0.06] }, palm: [0.35, 0.1, -0.93], fingers: [0.6, 0.45, -0.65], pose: GRAB_COLLAR },
  ...headKeys(-1).slice(1),
];

const right: HandKey[] = [
  { t: REST, at: { view: REST_R }, ...LOW(1), pose: HANDS.open, hold: true },
  { t: GRAB, at: { view: [0.22, -0.22, -0.28] }, palm: [-0.3, -0.65, -0.7], fingers: [-0.12, 0.15, -0.98], pose: FIST },
  { t: WIND, at: { view: WIND_R }, palm: [-0.28, -0.92, -0.25], fingers: [-0.22, 0.08, -0.97], pose: FIST, hold: true },
  { t: HOLD_WIND, at: { view: WIND_R }, palm: [-0.28, -0.92, -0.25], fingers: [-0.22, 0.08, -0.97], pose: FIST, hold: true },
  { t: PUNCH, at: { on: 'head', off: [0, -0.01, 0.10] }, palm: [-0.25, -0.94, -0.2], fingers: [-0.05, 0.05, -0.99], pose: FIST, hold: 'dead' },
  { t: PUNCH_STAY, at: { on: 'head', off: [0, -0.01, 0.07] }, palm: [-0.25, -0.94, -0.2], fingers: [-0.05, 0.05, -0.99], pose: FIST, hold: true },
  // Drawn back out of his face, opening as it goes, low to the right; then round and up to his head.
  { t: RETRACT, at: { view: [0.31, -0.3, -0.34] }, ...LOW(1), pose: HANDS.open },
  ...headKeys(1),
];

// ---------------------------------------------------------------------------------------------
// Victim posture timeline
// ---------------------------------------------------------------------------------------------
// - Keys BEFORE 0.50 omit `drop` and `kneel` so a standing man stays standing and a kneeling man stays kneeling.
// - At 0.50 (`PUNCH_STAY`), `drop: 0.255, kneel: 1` folds a standing man onto his knees (~0.47 m hip drop on 1.85 m)
//   while leaving an already-kneeling man (`drop: 0.25, kneel: 1`) where he is.
// - `breath` + `quake` + the hook's sway keep every trunk bone moving (`victimStill` under 0.15 s).
// - His root is where the drop left it from `GRAB_HEAD` on, and the last key is at `THROWN - ROOT_STILL` (the knee): the
//   ragdoll starts from a root that is still.

const ARMS_DEFEND: Partial<PostureShape> = {
  hands: 1, x: -0.14, y: -0.08, z: 0.28, flare: 0.32, tremble: 1.8,
};
/** Thrown out and up by the blow, for the first moments after it. */
const ARMS_FLUNG: Partial<PostureShape> = {
  hands: 1, x: 0.36, y: 0.16, z: 0.3, flare: 0.9, tremble: 1.2,
};
/** Left behind as his chest is thrown back by the knee: low, out in front of him, loose. */
const ARMS_TRAIL: Partial<PostureShape> = {
  hands: 1, x: 0.2, y: -0.42, z: 0.5, flare: 0.25, tremble: 0,
};
const ARMS_HANG: Partial<PostureShape> = {
  hands: 1, x: 0.08, y: -0.78, z: 0.10, flare: 0.05, tremble: 1.5,
};

const victim: VictimKey[] = [
  { t: REST, shape: { bend: 0.04, head: 0.0, breath: 1.6, quake: 1.8, ...ARMS_DEFEND }, rate: 18, pull: 0, yaw: 0 },
  { t: GRAB, shape: { bend: -0.03, head: -0.05, breath: 2.0, quake: 2.4, ...ARMS_DEFEND }, rate: 22, pull: PULL_GRAB, yaw: 0 },
  // He sees it coming and rears back from it.
  { t: WIND, shape: { bend: -0.05, head: -0.1, roll: 0.05, breath: 2.2, quake: 2.6, ...ARMS_DEFEND }, rate: 16, pull: PULL_GRAB, yaw: 0, hold: true },
  // The blow: his head and back go with it, his arms are thrown out.
  { t: PUNCH, shape: { bend: -0.16, head: -0.44, roll: -0.08, breath: 2.4, quake: 3.0, ...ARMS_FLUNG }, rate: 30, pull: PULL_GRAB, yaw: 0, hold: true },
  // Driven back and folding onto his knees, his legs going from under him over a quarter of a second (not a snap down):
  // his arms fall dead and swing, his back rounds, his shoulders drop.
  { t: PUNCH_STAY, shape: { drop: 0.255, kneel: 1, bend: 0.1, head: 0.1, sway: 0.02, breath: 2.2, quake: 2.8, ...ARMS_HANG }, rate: 8.5, pull: 0.05, yaw: 0 },
  { t: DROP_END, shape: { drop: 0.255, kneel: 1, bend: 0.27, head: 0.32, sway: -0.02, breath: 2.4, quake: 2.8, ...ARMS_HANG }, rate: 11, pull: PULL_BACK, yaw: 0, hold: true },
  // The hands have his head: he is drawn up by it, his face lifted (the hook lifts it the rest of the way).
  { t: GRAB_HEAD, shape: { drop: 0.255, kneel: 1, bend: 0.15, head: 0.04, sway: 0.01, breath: 2.4, quake: 2.6, ...ARMS_HANG }, rate: 16, pull: PULL_BACK, yaw: 0, hold: true },
  { t: KNEE_HIT - ROOT_STILL, shape: { drop: 0.255, kneel: 1, bend: 0.13, head: 0.02, sway: 0, breath: 2.4, quake: 2.6, ...ARMS_HANG }, rate: 18, pull: PULL_BACK, yaw: 0, hold: true },
  // The knee: what is left of his head goes back and his back whips over after it; his arms are left behind by it, low
  // and out in front of him (they were up like a man surrendering when they were thrown up with his chest).
  // His root stays where it is (the last `ROOT_STILL` before the handoff); the hook drives his hips off his knees.
  { t: THROWN - ROOT_STILL, shape: { drop: 0.255, kneel: 1, bend: -0.5, head: -0.5, sway: 0, breath: 0, quake: 0, ...ARMS_TRAIL }, rate: 24, pull: PULL_BACK, yaw: 0, hold: true },
];

// ---------------------------------------------------------------------------------------------
// The kill (dealt by the `knee` cue, so the knee stump goes onto his ragdoll)
// ---------------------------------------------------------------------------------------------

/**
 * Blunt (`melee`) to the head, up and away along the knee's line, dealt by the `throw` cue at `THROWN` (the knee itself
 * is the scene's `killAt`: the reward, his voice cut, his head burst). The whole of him is thrown away from the player and
 * up (`fling`); the cue then sweeps his shins and feet toward the player (`gore.sweepFeet`), his chest and head the other
 * way, so he turns over backward in the air and lands flat on his back, his feet toward the player.
 */
export const KILL_SPEC: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'head',
  dir: [0, 0.45, -0.893],
  force: 30,
  over: 100,
  // The knee bursts his head (the cue mounts the stump): no head-injury seizure for the body. Without this the damage
  // model rolled one for a blunt blow to the head, and on six runs in ten he thrashed, turned face down and crawled.
  headBurst: true,
  fling: { speed: THROW.back, dir: [0, 0, -1], up: THROW.up },
};

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

function begin(api: SceneApi): void {
  resetMetrics();
  state.danglingEye = null;
  state.punchStarted = false;
  state.punchPrevT = -1;
  state.punchHasPrevQ = false;
  state.punchHandTurnSum = 0;
  state.punchWristRollSum = 0;
  punchTraceCount = 0;
  state.kneeStarted = false;
  state.kneePrevT = -1;
  state.kneeActive = false;
  state.kneeHitSeen = false;
  state.offL.set(0, 0, 0);
  state.offR.set(0, 0, 0);
  state.overlayApplied = false;
  state.deltaHips.set(0, 0, 0);
  state.deltaHeadX = 0;
  state.deltaNeckX = 0;
  state.deltaSpineX = 0;
  state.deltaChestX = 0;
  state.headDentActive = false;
  state.kneeExploded = false;
  state.thrown = false;
  state.eyeFrames = 0;
  state.camHasPrev = false;
  state.stumpRun = true;
  state.settledRead = false;

  api.char.root.updateMatrixWorld(true);
  const hips = api.char.bones[HB.hips];
  state.hipStartY = hips ? _v.setFromMatrixPosition(hips.matrixWorld).y : 0;
}

function cue(api: SceneApi, name: string): void {
  const { ctx, char } = api;
  if (name === 'punch') {
    char.root.updateMatrixWorld(true);
    // Direction from camera straight through his face into the back of his head.
    victimNoseWorld(char, _w);
    _w2.subVectors(_w, ctx.player.eye);
    if (_w2.lengthSq() < 1e-6) api.bodyDir([0, 0, -1], _w2);
    _w2.normalize();

    // Burst any armour helmets / face plates / visors along the punch line through his head.
    _v.copy(_w).addScaledVector(_w2, -0.22);
    _v2.copy(_w).addScaledVector(_w2, 0.26);
    api.burstPlatesAlong?.(_v, _v2, _w2);

    // Swap in the prebuilt face-dent head, knock off non-plate headgear/visors, pop left eye gib, start continuous bleeding.
    // Any armour plate fitted on his head that the punch's line did not cross goes with his helmet, as in the bone spear:
    // a Trooper's boxed face guard was left on, a grey box over the dent for the rest of the scene.
    _plates.length = 0;
    const plates = (api.enemy as unknown as { plates?: readonly { mesh: THREE.Object3D; spec: { regions: readonly string[] } }[] }).plates;
    if (plates) for (const pl of plates) if (pl.spec.regions.includes('head')) _plates.push(pl.mesh);
    const res = ctx.gore.dentFace?.(char, _w2, _plates);
    _plates.length = 0;
    state.danglingEye = res?.danglingEye ?? null;
    state.headDentActive = true;
    // The eye comes out of its socket with the blow: it starts thrown forward and across, and swings from there.
    state.eyeDir.set(-0.35, -0.2, 0.92).normalize();
    state.eyeVel.set(-3, 5, -2);
    state.eyeFrames = 0;
    faceDentMetrics.dentSwapped = !!res;
    faceDentMetrics.eyeGibsAfterPunch = res?.eyeGibs ?? 0;
    faceDentMetrics.danglingEyeAttachedAfterPunch = !!(state.danglingEye && state.danglingEye.parent);
    return;
  }

  if (name === 'knee') {
    // Where his face, the middle of his head and his hips are as the knee lands: the contact, the camera and the throw
    // are measured against these.
    char.root.updateMatrixWorld(true);
    victimFaceWorld(char, state.kneeHitWorld);
    victimPoint(char, 'head', undefined, state.headHitWorld);
    victimPoint(char, 'hips', undefined, state.hipsHitWorld);

    // The head stand-in swapped for the knee stump, skull, brain and both eyes launched up and back, blood. He is still
    // the scene's for `THROWN - KNEE_HIT` more: the blow going through him (his posture key and the hook's drive).
    // Up, and only a little away: he goes back out from under it, so the burst is not between the eye and the stump.
    api.bodyDir([0, 0.9, -0.44], _w2).normalize();
    const ok = ctx.gore.kneeBurstHead?.(char, _w2, state.danglingEye) ?? false;
    state.danglingEye = null;
    state.kneeExploded = true;
    faceDentMetrics.kneeStumpMounted = ok;
    return;
  }

  if (name === 'throw') {
    // The kill: the damage model hands him to a ragdoll, thrown up and away at the speed the hook had him going; then his
    // feet toward the player and his chest and head the other way, which turns him onto his back in the air.
    api.killNow(KILL_SPEC);
    faceDentMetrics.killedAt = THROWN;
    api.bodyDir([0, 0, 1], _w2);
    ctx.gore.sweepFeet?.(char, _w2, THROW.feet, THROW.counter, THROW.thigh);
    state.thrown = true;
  }
}

/** A bump that swings out and back and dies away: one overshoot and a settle, from `d` seconds after it starts. */
function settle(d: number, rate: number, freq: number): number {
  return d < 0 ? 0 : Math.exp(-d * rate) * Math.sin(d * freq);
}

/**
 * What the keys cannot give his body, laid over his animation each frame before the hands are put on him: the sway of a
 * man alive, the snap of his head from the punch with his neck and back after it, his back rounding and his shoulders
 * dropping as he folds, the bounce through him as his knees land, and his face lifted to the camera by the hands.
 */
function poseVictimOverlay(api: SceneApi, t: number): void {
  if (state.thrown || !api.enemy.alive) return;
  const char = api.char;
  const head = char.bones[HB.head];
  const neck = char.bones[HB.neck];
  const chest = char.bones[HB.chest];
  const spine = char.bones[HB.spine];
  const hips = char.bones[HB.hips];

  // Undo our own previous overlay if the animator did not rewrite a bone this frame.
  if (state.overlayApplied) {
    if (hips && hips.position.distanceToSquared(state.postHips) < 1e-10) hips.position.sub(state.deltaHips);
    if (head && Math.abs(head.rotation.x - state.postHeadX) < 1e-6) head.rotation.x -= state.deltaHeadX;
    if (neck && Math.abs(neck.rotation.x - state.postNeckX) < 1e-6) neck.rotation.x -= state.deltaNeckX;
    if (spine && Math.abs(spine.rotation.x - state.postSpineX) < 1e-6) spine.rotation.x -= state.deltaSpineX;
    if (chest && Math.abs(chest.rotation.x - state.postChestX) < 1e-6) chest.rotation.x -= state.deltaChestX;
  }

  let dHipsX = 0;
  let dHipsY = 0;
  let dHipsZ = 0;
  let dHeadX = 0;
  let dNeckX = 0;
  let dSpineX = 0;
  let dChestX = 0;

  // A living sway and tremble in the hips and trunk (2 to 3 cm once he is on his knees), so no bone is ever still. With
  // his head in the player's hands it is held to under half of that: the body shakes under a head that is held.
  if (hips) {
    const afterPunch = t >= PUNCH_STAY;
    const held = inOut(seg(t, GRAB_HEAD - 0.08, GRAB_HEAD + 0.04));
    const amp = (afterPunch ? 0.026 : 0.011) * (1 - 0.55 * held);
    const freq = afterPunch ? 8.2 : 12.0;
    dHipsX = Math.sin(t * freq) * amp + Math.sin(t * 23.0) * (afterPunch ? 0.005 : 0.003) + Math.sin(t * 41.0) * 0.002;
    dHipsZ = Math.cos(t * freq * 0.72) * amp * 0.55;
  }

  // The punch. His head snaps back 25 degrees in 35 ms and springs forward again over 150 ms; his neck goes after it
  // 20 ms later and his back 40 ms later, each less (the whip of it travels down him).
  const snapStart = PUNCH + 0.016;
  if (t >= snapStart && t < snapStart + HEAD_SPRING_SEC + 0.14) {
    const snapAt = (d: number): number => (d < 0 ? 0 : d < 0.035
      ? outQuad(d / 0.035)
      : Math.max(-0.22, Math.cos(((d - 0.035) / 0.115) * Math.PI) * Math.exp(-((d - 0.035) / 0.115) * 1.4)));
    const d = t - snapStart;
    // Local +X on the humanoid head pitches the chin down; -X throws the head back.
    dHeadX -= HEAD_SNAP_RAD * snapAt(d);
    dNeckX -= HEAD_SNAP_RAD * 0.32 * snapAt(d - 0.02);
    dChestX -= HEAD_SNAP_RAD * 0.2 * snapAt(d - 0.04);
  }

  // Folding onto his knees: his back rounds and his shoulders come forward and down as the fight goes out of him. The
  // hands undo most of it when they haul him up by the head.
  if (t > PUNCH_STAY) {
    const slump = inOut(seg(t, PUNCH_STAY + 0.06, DROP_END)) * (1 - 0.7 * inOut(seg(t, GRAB_HEAD - 0.04, KNEE_START)));
    dChestX += 0.2 * slump;
    dNeckX += 0.1 * slump;
  }

  // His knees land: a bounce goes up through him, his hips first, then his chest, then his head nodding after them.
  if (t >= KNEES_HIT) {
    const d = t - KNEES_HIT;
    dHipsY -= 0.022 * settle(d, 16, 34);
    dChestX += 0.06 * settle(d - 0.02, 13, 28);
    dHeadX += 0.2 * settle(d - 0.04, 11, 24);
  }

  // The haul: the hands lift his face to the camera (his head back in them, his neck with it), quick at first and coming
  // to rest as the knee starts; through the knee they hold it there and bear down on it a little.
  if (t >= GRAB_HEAD - 0.03) {
    const lift = outCubic(seg(t, GRAB_HEAD - 0.03, KNEE_START + 0.02));
    const bear = outQuad(seg(t, KNEE_START, KNEE_HIT - 0.04));
    dHeadX -= HEAD_LIFT_RAD * lift;
    dNeckX -= 0.1 * lift;
    dSpineX += 0.05 * bear - 0.05 * lift;
    dHipsY += 0.014 * lift - 0.012 * bear;
    // He strains in the grip: a quick small shake, so his head is held but never dead still.
    if (!state.kneeExploded) dHeadX += Math.sin(t * 46) * 0.014 * lift;
  }

  // The knee going through him: driven back and up off his knees, faster all the way (from rest to the throw's own speed
  // at `THROWN`, so the ragdoll takes him over without a jump in how fast he is going).
  if (state.kneeExploded) {
    const T = THROWN - KNEE_HIT;
    const u = clamp((t - KNEE_HIT) / T);
    dHipsZ -= 0.5 * THROW.back * T * u * u;
    dHipsY += 0.5 * THROW.up * T * u * u;
    dHipsX *= 1 - u;
  }

  if (hips) {
    hips.position.x += dHipsX;
    hips.position.y += dHipsY;
    hips.position.z += dHipsZ;
    state.postHips.copy(hips.position);
    state.deltaHips.set(dHipsX, dHipsY, dHipsZ);
  }
  if (head) {
    head.rotation.x += dHeadX;
    state.postHeadX = head.rotation.x;
    state.deltaHeadX = dHeadX;
  }
  if (neck) {
    neck.rotation.x += dNeckX;
    state.postNeckX = neck.rotation.x;
    state.deltaNeckX = dNeckX;
  }
  if (spine) {
    spine.rotation.x += dSpineX;
    state.postSpineX = spine.rotation.x;
    state.deltaSpineX = dSpineX;
  }
  if (chest) {
    chest.rotation.x += dChestX;
    state.postChestX = chest.rotation.x;
    state.deltaChestX = dChestX;
  }
  state.overlayApplied = true;
  char.root.updateMatrixWorld(true);
}

/**
 * The hanging eye, as a weight on its stalk: it hangs the way gravity pulls it whichever way his head is tipped, and every
 * movement of his head (the snap of the punch, the fall to his knees, their landing, the hands taking his head) throws it
 * and it swings back and settles. A pendulum in its parent's frame, driven by how its socket is being moved; it cannot
 * swing back into his face.
 */
function swingEye(t: number, dt: number): void {
  const eye = state.danglingEye;
  const parent = eye?.parent;
  if (!eye || !parent || dt <= 0) return;
  parent.updateWorldMatrix(true, false);
  _v.copy(eye.position).applyMatrix4(parent.matrixWorld);
  // How its socket is being moved: speed and from it acceleration, by differences (none on the first two frames).
  _acc.set(0, 0, 0);
  if (state.eyeFrames > 0) {
    _vel.subVectors(_v, state.eyePrev).divideScalar(dt);
    if (state.eyeFrames > 1) _acc.subVectors(_vel, state.eyePrevV).divideScalar(dt).clampLength(0, 90);
    state.eyePrevV.copy(_vel);
  }
  state.eyePrev.copy(_v);
  state.eyeFrames++;
  // What pulls on it: gravity, less the acceleration of what it hangs from. Into its parent's frame.
  _g.set(0, -9.81, 0).sub(_acc);
  parent.getWorldQuaternion(_q3).invert();
  _g.applyQuaternion(_q3);
  // A weight on a 5 cm stalk swings at about 2.2 Hz; it is damped as a wet thing is.
  const steps = Math.max(1, Math.ceil(dt / 0.006));
  const h = dt / steps;
  const d = state.eyeDir, w = state.eyeVel;
  for (let i = 0; i < steps; i++) {
    // The part of the pull across the stalk turns it.
    _v2.copy(_g).addScaledVector(d, -_g.dot(d)).multiplyScalar(1 / 0.05);
    w.addScaledVector(_v2, h).multiplyScalar(Math.exp(-3.4 * h));
    d.addScaledVector(w, h).normalize();
    w.addScaledVector(d, -w.dot(d));
    // His face is behind it: it stops there.
    if (d.z < 0.12) {
      d.z = 0.12;
      d.normalize();
      if (w.z < 0) w.z *= -0.3;
    }
  }
  eye.quaternion.setFromUnitVectors(_rest, d);
  if (t > PUNCH + 0.02) {
    const off = THREE.MathUtils.radToDeg(Math.acos(clamp(d.dot(_v2.copy(_g).normalize()), -1, 1)));
    if (off > faceDentMetrics.eyeSwingDeg) faceDentMetrics.eyeSwingDeg = off;
  }
}

/** Places a hand in view space from palm target, palm normal, and finger direction. */
function placeHand(
  hands: ExecHands, side: 'L' | 'R', palmView: THREE.Vector3, palmDir: THREE.Vector3, fingerDir: THREE.Vector3, pose: Float32Array,
): void {
  const h = side === 'L' ? hands.L : hands.R;
  wristFrame(palmView, palmDir, fingerDir, h.position, h.quaternion);
  h.pose.set(pose);
  h.shown = true;
}

/** Measures wrist twist (roll around the forearm axis) vs total hand quaternion turn between frames. */
function samplePunchWristRoll(qNow: THREE.Quaternion): void {
  if (!state.punchHasPrevQ) {
    state.punchPrevQ.copy(qNow);
    state.punchHasPrevQ = true;
    return;
  }
  const totalTurn = 2 * Math.acos(clamp(Math.abs(state.punchPrevQ.dot(qNow)), 0, 1));
  // Relative rotation in hand local space: twist around hand -Z (forearm axis).
  _q2.copy(state.punchPrevQ).invert().multiply(qNow);
  const twist = 2 * Math.atan2(_q2.z, _q2.w);
  state.punchHandTurnSum += totalTurn;
  state.punchWristRollSum += Math.abs(twist);
  state.punchPrevQ.copy(qNow);
  faceDentMetrics.punchWristRollRatio = state.punchHandTurnSum > 1e-4
    ? state.punchWristRollSum / state.punchHandTurnSum
    : 0;
}

/** The straight-line check of the punch: the widest angle any traced point makes with the line from start to `end`. */
function punchLineDev(end: THREE.Vector3, upTo: number): void {
  _v2.subVectors(end, state.punchStartWorld);
  const totalLen = _v2.length();
  if (totalLen <= 0.05) return;
  _v2.divideScalar(totalLen);
  let maxDev = 0;
  for (let i = 1; i < upTo; i++) {
    _v3.subVectors(PUNCH_TRACE[i]!, state.punchStartWorld);
    const l = _v3.length();
    if (l < 0.03) continue;
    maxDev = Math.max(maxDev, THREE.MathUtils.radToDeg(Math.acos(clamp(_v3.dot(_v2) / l, -1, 1))));
  }
  faceDentMetrics.punchLineDevDeg = maxDev;
}

/** The camera's measures for this drawn frame: how fast the look turns, where his head is in the picture through the knee
 *  beat and how far down the look is, and how long the stump stays in the picture after the knee. */
function measureCamera(api: SceneApi, t: number, dt: number): void {
  const { ctx, char } = api;
  const cam = ctx.render.camera;
  const m = faceDentMetrics;
  cam.getWorldDirection(_fwd);
  // A snap would show as one big turn in a frame. The frames of the two blows are left out: their kicks are meant.
  if (state.camHasPrev && dt > 1e-4 && t > 0.22 && t < LENGTH - 0.02) {
    const nearBlow = (t >= PUNCH - 0.005 && t <= PUNCH + 0.07) || (t >= KNEE_HIT - 0.005 && t <= KNEE_HIT + 0.07);
    if (!nearBlow) {
      const step = THREE.MathUtils.radToDeg(Math.acos(clamp(_fwd.dot(state.camPrevFwd), -1, 1))) * ((1 / 60) / dt);
      if (step > m.camWorstStepDeg) {
        m.camWorstStepDeg = step;
        m.camWorstStepAt = t;
      }
    }
  }
  state.camPrevFwd.copy(_fwd);
  state.camHasPrev = true;

  const pitchDeg = THREE.MathUtils.radToDeg(Math.asin(clamp(_fwd.y, -1, 1)));
  if (t >= GRAB_HEAD && t <= REVEAL) m.kneeBeatLowestPitchDeg = Math.min(m.kneeBeatLowestPitchDeg, pitchDeg);
  if (t >= GRAB_HEAD && !state.kneeExploded) {
    victimPoint(char, 'head', undefined, _w);
    worldToScreenPct(cam, _w, _scr);
    m.kneeBeatWorstOffPct = Math.max(m.kneeBeatWorstOffPct, Math.hypot(_scr.x - 50, _scr.y - 50));
  }
  if (state.kneeExploded) {
    if (!state.kneeHitSeen) {
      // The frame the knee landed: where the middle of his head was in the picture, and how far from the eye.
      worldToScreenPct(cam, state.headHitWorld, _scr);
      m.headAtKnee = [_scr.x, _scr.y];
      m.headOffCentrePct = Math.hypot(_scr.x - 50, _scr.y - 50);
      m.headDistM = cam.getWorldPosition(_v).distanceTo(state.headHitWorld);
    }
    // The stump (the head bone of his body, wherever the throw has it) in the middle of the picture, unbroken.
    if (state.stumpRun) {
      victimPoint(char, 'head', undefined, _w);
      worldToScreenPct(cam, _w, _scr);
      const ahead = _v.subVectors(_w, cam.getWorldPosition(_v2)).dot(_fwd) > 0.1;
      if (ahead && Math.hypot(_scr.x - 50, _scr.y - 50) <= 34) m.stumpHeldSec = Math.max(m.stumpHeldSec, t - KNEE_HIT);
      else state.stumpRun = false;
    }
  }
}

/** How he lies, read once as the scene ends: his chest up, his head further from the player than his hips. */
function readSettled(api: SceneApi): void {
  const { char } = api;
  const chest = char.bones[HB.chest], hips = char.bones[HB.hips], head = char.bones[HB.head];
  if (!chest || !hips || !head) return;
  chest.updateWorldMatrix(true, false);
  hips.updateWorldMatrix(true, false);
  head.updateWorldMatrix(true, false);
  chest.getWorldQuaternion(_q2);
  faceDentMetrics.settledChestUp = _v.set(0, 0, 1).applyQuaternion(_q2).y;
  // Away from the player: from where his hips were at the knee back along the line from the player to him then.
  _fwd.subVectors(state.hipsHitWorld, api.ctx.player.position).setY(0);
  if (_fwd.lengthSq() < 1e-6) return;
  _fwd.normalize();
  _v.setFromMatrixPosition(hips.matrixWorld);
  _v2.setFromMatrixPosition(head.matrixWorld);
  faceDentMetrics.settledHeadAwayM = _v2.sub(_v).dot(_fwd);
  faceDentMetrics.thrownM = _v.sub(state.hipsHitWorld).dot(_fwd);
}

function frame(api: SceneApi, t: number, dt: number): void {
  const { ctx, char } = api;
  const hands = ctx.viewmodel.execHands;
  const { viewCamera } = ctx.render;
  const m = faceDentMetrics;

  // 1. His body under the keys (the snap, the fold, the bounce, the lift of his face), then the eye that hangs off it.
  poseVictimOverlay(api, t);
  if (!state.kneeExploded) swingEye(t, dt);

  // Measure standing hip drop by 820 ms.
  if (t <= DROP_END + 0.03) {
    const hips = char.bones[HB.hips];
    if (hips) {
      const y = _v.setFromMatrixPosition(hips.matrixWorld).y;
      m.hipDropM = Math.max(m.hipDropM, state.hipStartY - y);
    }
  }

  // Track continuous surfaceBlood emitter activity from punch through end.
  if (t >= PUNCH + 0.01) {
    m.surfaceBloodTotalFrames++;
    const sb = (ctx.gore as unknown as { surfaceBlood?: { activeEmitters?: number } }).surfaceBlood;
    if ((sb?.activeEmitters ?? 0) > 0) m.surfaceBloodActiveFrames++;
  }

  // Verify eye state right after punch and before knee burst.
  if (state.headDentActive && !state.kneeExploded && t > PUNCH + 0.02 && t < KNEE_HIT - 0.02) {
    m.danglingEyeAttachedAfterPunch = !!(state.danglingEye && state.danglingEye.parent);
  }

  if (hands && ctx.viewmodel.toView) {
    // 2. Left hand on his collar, found again every frame, from the grab until it lets go to take his head: it is what
    //    lets him down onto his knees.
    if (t >= GRAB && t <= LET_GO) {
      victimPoint(char, 'collar', undefined, _w);
      api.bodyDir([-0.035, 0.02, 0.06], _v2);
      _w.add(_v2);
      ctx.viewmodel.toView(_w, _v);
      placeHand(hands, 'L', _v, _palm.set(0.35, 0.1, -0.93).normalize(), _fing.set(0.58, 0.45, -0.68).normalize(), GRAB_COLLAR);
    }

    // 3. Right hand: the top of the wind-up, the straight punch (0.36..0.44 s), and the fist left in the dent (to 0.50 s).
    if (t >= WIND && t <= PUNCH_STAY) {
      // The fist cocked beside the right cheek, on the screen; through the hold it is still going back (1.5 cm) and up.
      const coil = inOut(seg(t, WIND, HOLD_WIND));
      screenPctToView(viewCamera, SCREEN.windR[0] + 1.5 * coil, SCREEN.windR[1] - 1.5 * coil, 0.15 - 0.012 * coil, _v3);
      // Knuckles at his face the whole way, the fist never turning: no wrist roll.
      victimNoseWorld(char, _w);
      ctx.viewmodel.toView(_w, _v4);
      _fing.subVectors(_v4, _v3);
      if (_fing.lengthSq() < 1e-6) _fing.set(0, 0, -1);
      _fing.normalize();
      // Palm down and a little in, the elbow out to the right.
      _palm.set(-0.24, -0.96, 0).addScaledVector(_fing, -_fing.y * -0.96).normalize();

      if (t < HOLD_WIND) {
        placeHand(hands, 'R', _v3, _palm, _fing, FIST);
        viewToWorld(ctx, _v3, state.punchStartWorld);
        // The knuckles' own starting spot, in the world and on the screen.
        _w2.subVectors(_w, state.punchStartWorld).normalize();
        state.punchStartWorld.addScaledVector(_w2, KNUCKLE_LEAD);
        state.punchStartView.copy(_v3).addScaledVector(_fing, KNUCKLE_LEAD);
        state.punchEndWorld.copy(_w);
        state.punchStarted = true;
        state.punchPrevWorld.copy(state.punchStartWorld);
        state.punchPrevT = t;
        punchTraceCount = 0;
        PUNCH_TRACE[punchTraceCount++]!.copy(state.punchStartWorld);
      } else if (t <= PUNCH + 0.012 && !state.headDentActive) {
        // The punch, 80 ms: faster all the way (`u^2.3`), fastest as it lands.
        if (!state.punchStarted) {
          viewToWorld(ctx, _v3, state.punchStartWorld);
          state.punchStartView.copy(_v3).addScaledVector(_fing, KNUCKLE_LEAD);
          state.punchEndWorld.copy(_w);
          state.punchStarted = true;
          state.punchPrevWorld.copy(state.punchStartWorld);
          state.punchPrevT = HOLD_WIND;
          punchTraceCount = 0;
          PUNCH_TRACE[punchTraceCount++]!.copy(state.punchStartWorld);
        }
        const u = clamp((t - HOLD_WIND) / (PUNCH - HOLD_WIND));
        const s = Math.pow(u, 2.3);
        // A dead straight line to his nose (going over to where his nose is now as it arrives, so it lands on it).
        _w2.lerpVectors(state.punchEndWorld, _w, s * s);
        _w2.lerpVectors(state.punchStartWorld, _w2, s);
        if (punchTraceCount < PUNCH_TRACE.length) PUNCH_TRACE[punchTraceCount++]!.copy(_w2);

        // The palm behind the knuckles, so it is the knuckles that land on his nose.
        ctx.viewmodel.toView(_w2, _v5);
        _v5.addScaledVector(_fing, -KNUCKLE_LEAD);
        placeHand(hands, 'R', _v5, _palm, _fing, FIST);
        samplePunchWristRoll(hands.R.quaternion);

        const pdt = t - state.punchPrevT;
        if (pdt > 0.004) {
          const spd = _w2.distanceTo(state.punchPrevWorld) / pdt;
          if (u < 0.35 && m.punchStartSpeed === 0) m.punchStartSpeed = spd;
          if (u >= 0.72) m.punchEndSpeed = Math.max(m.punchEndSpeed, spd);
        }
        state.punchPrevWorld.copy(_w2);
        state.punchPrevT = t;

        // Where the knuckles really are, from the placed hand.
        palmOf(hands.R.position, hands.R.quaternion, _v2);
        _v2.addScaledVector(_fing, KNUCKLE_LEAD);
        m.punchArmTravelM = Math.max(m.punchArmTravelM, _v2.distanceTo(state.punchStartView));
        viewToWorld(ctx, _v2, _v);
        m.punchTravelM = Math.max(m.punchTravelM, _v.distanceTo(state.punchStartWorld));
        if (u >= 0.90 || Math.abs(t - PUNCH) < 0.018) {
          m.punchContactErrCm = Math.min(m.punchContactErrCm, _v.distanceTo(_w) * 100);
          state.punchEndWorld.copy(_v);
          punchLineDev(state.punchEndWorld, punchTraceCount - 1);
        }
      } else if (t <= PUNCH + 0.018) {
        // The frame it lands: the knuckles dead on his nose.
        victimNoseWorld(char, _w);
        ctx.viewmodel.toView(_w, _v5);
        _v5.addScaledVector(_fing, -KNUCKLE_LEAD);
        placeHand(hands, 'R', _v5, _palm, _fing, FIST);
        samplePunchWristRoll(hands.R.quaternion);
        palmOf(hands.R.position, hands.R.quaternion, _v2);
        _v2.addScaledVector(_fing, KNUCKLE_LEAD);
        m.punchArmTravelM = Math.max(m.punchArmTravelM, _v2.distanceTo(state.punchStartView));
        viewToWorld(ctx, _v2, _v);
        m.punchTravelM = Math.max(m.punchTravelM, _v.distanceTo(state.punchStartWorld));
        m.punchContactErrCm = Math.min(m.punchContactErrCm, _v.distanceTo(_w) * 100);
        const pdt = t - state.punchPrevT;
        if (pdt > 0.004) m.punchEndSpeed = Math.max(m.punchEndSpeed, _v.distanceTo(state.punchPrevWorld) / pdt);
        state.punchPrevWorld.copy(_v);
        state.punchPrevT = t;
        punchLineDev(_v, punchTraceCount);
      } else {
        // In the dent, and still pressing: it goes 1.5 cm on into his face as his head goes back from it.
        const press = outQuad(seg(t, PUNCH, PUNCH_STAY));
        victimFaceWorld(char, _w);
        ctx.viewmodel.toView(_w, _v5);
        _v5.addScaledVector(_fing, -KNUCKLE_LEAD * (0.65 - 0.35 * press));
        placeHand(hands, 'R', _v5, _palm, _fing, FIST);
      }
    }

    // 4. Both hands onto his head: they come in from where the keys have them (0.82..1.00) and are on the sides and back
    //    of it, exactly, from the grab to the knee.
    if (t >= REACH && !state.kneeExploded) {
      const approach = t < GRAB_HEAD ? inOut(seg(t, REACH + 0.04, GRAB_HEAD)) : 1;
      for (const side of [-1, 1] as const) {
        const handSide = side < 0 ? 'L' : 'R';
        const h = handSide === 'L' ? hands.L : hands.R;
        // The keyed wrist, before it is put on him: what the hand goes back to when his head is gone.
        _v5.copy(h.position);
        victimHeadGripWorld(char, side, _w);
        ctx.viewmodel.toView(_w, _v4);
        // Palms in on the sides and back of his head, fingers round the back of it, clear of his face. Open and turned
        // in toward it as they come, shutting as they arrive.
        _palm.set(-side * 0.94, -0.14, -0.30).normalize();
        _fing.set(-side * 0.12, 0.38, -0.92).normalize();
        if (approach < 1) {
          palmOf(h.position, h.quaternion, _v3);
          _v4.lerpVectors(_v3, _v4, approach);
          const r = REACH_IN(side);
          _palm.lerp(_v3.set(r.palm[0], r.palm[1], r.palm[2]), 1 - approach).normalize();
          _fing.lerp(_v3.set(r.fingers[0], r.fingers[1], r.fingers[2]), 1 - approach).normalize();
        }
        placeHand(hands, handSide, _v4, _palm, _fing, approach > 0.72 ? CLAMP_HEAD : HANDS.open);
        (handSide === 'L' ? state.offL : state.offR).subVectors(h.position, _v5);

        if (t >= GRAB_HEAD) {
          palmOf(h.position, h.quaternion, _v2);
          viewToWorld(ctx, _v2, _v);
          m.handsOnHeadMaxErrCm = Math.max(m.handsOnHeadMaxErrCm, _v.distanceTo(_w) * 100);
        }
      }
      if (t >= GRAB_HEAD) m.handsOnHeadFrames++;
    } else if (state.kneeExploded && t < KNEE_HIT + 0.14) {
      // His head is gone from between them: each hand leaves from exactly where it was and joins its keyed track.
      const k = 1 - outCubic(seg(t, KNEE_HIT, KNEE_HIT + 0.12));
      hands.L.position.addScaledVector(state.offL, k);
      hands.R.position.addScaledVector(state.offR, k);
    }
  }

  // 5. The right knee: up from under the bottom of the screen to his face, on through where his head was, a moment hung
  //    there, then down and out.
  if (t >= KNEE_START && t < KNEE_GONE) {
    state.kneeActive = true;
    // From under the screen's bottom edge, right of the middle (view space).
    _v3.set(0.22, -0.5, -0.34);
    if (!state.kneeExploded) {
      const u = clamp((t - KNEE_START) / (KNEE_HIT - KNEE_START));
      // Faster all the way: fastest as it lands.
      const s = Math.pow(u, 1.8);
      victimFaceWorld(char, _w);
      if (ctx.viewmodel.toView) ctx.viewmodel.toView(_w, _v4);
      else _v4.set(0, -0.04, -0.58);
      _v5.lerpVectors(_v3, _v4, s);
      // It comes up before it goes in: a rise in the middle of the path, gone at both ends.
      _v5.y += 0.05 * Math.sin(Math.PI * s) * (1 - s);
      _v2.set(0, 0, 0);
      ctx.viewmodel.poseExecKnee?.(_v5, _v2, s);
      if (_v2.lengthSq() < 1e-6) _v2.copy(_v5);
      viewToWorld(ctx, _v2, _v);
      if (!state.kneeStarted) {
        state.kneeStarted = true;
        state.kneeStartWorld.copy(_v);
        state.kneePrevWorld.copy(_v);
        state.kneePrevT = t;
      }
      const kdt = t - state.kneePrevT;
      if (kdt > 0.004) {
        const spd = _v.distanceTo(state.kneePrevWorld) / kdt;
        if (u > 0.05 && u < 0.45 && m.kneeStartSpeed === 0) m.kneeStartSpeed = spd;
        if (u >= 0.72) m.kneeEndSpeed = Math.max(m.kneeEndSpeed, spd);
        state.kneePrevWorld.copy(_v);
        state.kneePrevT = t;
      }
      m.kneeTravelM = Math.max(m.kneeTravelM, _v.distanceTo(state.kneeStartWorld));
      m.kneeLegTravelM = Math.max(m.kneeLegTravelM, _v2.distanceTo(_v3));
    } else if (!state.kneeHitSeen) {
      // The frame it lands: the kneecap on where his face was as the kill was dealt.
      if (ctx.viewmodel.toView) ctx.viewmodel.toView(state.kneeHitWorld, state.kneeHitView);
      else state.kneeHitView.set(0, -0.04, -0.58);
      _v2.set(0, 0, 0);
      ctx.viewmodel.poseExecKnee?.(state.kneeHitView, _v2, 1);
      if (_v2.lengthSq() < 1e-6) _v2.copy(state.kneeHitView);
      viewToWorld(ctx, _v2, _v);
      m.kneeContactErrCm = _v.distanceTo(state.kneeHitWorld) * 100;
      const kdt = t - state.kneePrevT;
      if (kdt > 0.004) m.kneeEndSpeed = Math.max(m.kneeEndSpeed, _v.distanceTo(state.kneePrevWorld) / kdt);
      m.kneeTravelM = Math.max(m.kneeTravelM, _v.distanceTo(state.kneeStartWorld));
      m.kneeLegTravelM = Math.max(m.kneeLegTravelM, _v2.distanceTo(_v3));
    } else {
      // On through where his head was (6 cm up and in, coming to rest), then straight down and out the way it came, the
      // knee opening as it goes: it does not hang in front of the stump.
      const through = outCubic(seg(t, KNEE_HIT, KNEE_PEAK));
      const down = inOut(seg(t, KNEE_PEAK, KNEE_GONE));
      _v5.copy(state.kneeHitView);
      _v5.y += 0.05 * through;
      _v5.z -= 0.035 * through;
      _v2.set(_v3.x + 0.06, _v3.y - 0.16, _v3.z + 0.06);
      _v5.lerp(_v2, down);
      ctx.viewmodel.poseExecKnee?.(_v5, undefined, 1 - down);
    }
  } else if (state.kneeActive) {
    state.kneeActive = false;
    ctx.viewmodel.clearExecLeg?.();
  }

  // 6. The camera's measures (after everything of this frame is placed), and how he lies as the scene ends.
  measureCamera(api, t, dt);
  if (state.kneeExploded) state.kneeHitSeen = true;
  if (!state.settledRead && t >= LENGTH - 0.03) {
    state.settledRead = true;
    readSettled(api);
  }
}

function cleanup(api: SceneApi): void {
  if (state.kneeActive) {
    state.kneeActive = false;
    api.ctx.viewmodel.clearExecLeg?.();
  }
  state.danglingEye = null;
}

// ---------------------------------------------------------------------------------------------
// The player's steps and the camera
// ---------------------------------------------------------------------------------------------

const steps: StepKey[] = [
  { t: REST, fwd: 0, right: 0, hold: true },
  { t: GRAB, fwd: -0.04, right: 0 },
  // The weight goes back as the shoulder turns to coil the punch; still going back through the hold.
  { t: WIND, fwd: STEP_WIND, right: 0, hold: true },
  { t: HOLD_WIND, fwd: STEP_WIND - 0.015, right: 0, hold: true },
  // The body drives the punch and stops dead on it.
  { t: PUNCH, fwd: STEP_PUNCH, right: 0, hold: 'dead' },
  { t: PUNCH_STAY, fwd: STEP_PUNCH + 0.015, right: 0, hold: true },
  // Gives ground as he folds, so his head and shoulders stay in the picture with room round them.
  { t: DROP_END, fwd: STEP_KNEEL, right: 0 },
  { t: GRAB_HEAD, fwd: STEP_KNEEL - 0.005, right: 0, hold: true },
  // Rocks back with the haul, drives in behind the knee and stops dead on it, and is thrown back off the burst.
  { t: KNEE_START, fwd: STEP_HAUL, right: 0, hold: true },
  { t: KNEE_HIT, fwd: STEP_KNEE, right: 0, hold: 'dead' },
  { t: REVEAL, fwd: STEP_AFTER, right: 0, hold: true },
  // A step after him as he lands, the gun coming up.
  { t: SETTLED + 0.1, fwd: 0, right: 0, hold: true },
  { t: LENGTH, fwd: 0, right: 0, hold: true },
];

/**
 * `pitch` is added to the look at the middle of his head; `level` 1 puts the eye at his head's height, less `drop`
 * (negative: above it). On his feet the look is tilted down a little, so his head is over the crosshair with room for the
 * arms under it; from his knees to the knee it is dead on his head.
 */
const camera: CamKey[] = [
  { t: REST, yaw: 0, pitch: CAM_PITCH_STAND, drop: 0, level: 0, hold: true },
  { t: GRAB, yaw: 0, pitch: CAM_PITCH_STAND, drop: 0, level: 0 },
  // Turns right with the shoulder and lifts a touch; still for the hold.
  { t: WIND, yaw: CAM_YAW_WIND, pitch: CAM_PITCH_STAND + 0.015, drop: -0.012, level: 0, hold: true },
  { t: HOLD_WIND, yaw: CAM_YAW_WIND, pitch: CAM_PITCH_STAND + 0.015, drop: -0.012, level: 0, hold: true },
  // Back through the middle with the punch, a hair past it, and down with the weight of it.
  { t: PUNCH, yaw: 0.008, pitch: CAM_PITCH_STAND - 0.015, drop: 0.02, level: 0, hold: 'dead' },
  { t: PUNCH_STAY, yaw: 0, pitch: CAM_PITCH_STAND - 0.005, drop: 0.012, level: 0, hold: true },
  // Down with him as he folds: by the time his knees land the eye is at his head's height and the look is straight at it.
  { t: DROP_END, yaw: 0, pitch: -0.012, drop: -EYE_OVER_HEAD * 0.9, level: 1 },
  { t: GRAB_HEAD, yaw: 0, pitch: 0, drop: -EYE_OVER_HEAD, level: 1, hold: true },
  // Sinks with the haul (the coil), rises with the knee and stops dead on it.
  { t: KNEE_START, yaw: 0, pitch: 0, drop: -EYE_OVER_HEAD + 0.015, level: 1, hold: true },
  { t: KNEE_HIT, yaw: 0, pitch: 0, drop: -EYE_OVER_HEAD - 0.025, level: 1, hold: 'dead' },
  // Holds on the burst and the stump (the look still on what is left of his head until he is thrown), settling.
  { t: REVEAL, yaw: 0, pitch: -0.03, drop: -EYE_OVER_HEAD - 0.01, level: 1, hold: true },
  // Down after him to the floor as the player straightens up, and a moment on him lying there.
  { t: SETTLED, yaw: 0, pitch: -0.34, drop: 0, level: 0, hold: true },
  { t: DRAW, yaw: 0, pitch: -0.36, drop: 0, level: 0, hold: true },
  { t: LENGTH - 0.04, yaw: 0, pitch: 0, drop: 0, level: 0, hold: true },
];

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'faceDent',
  bodies: ['stand', 'kneel'],
  long: true,
  smooth: true,
  follow: FOLLOW,
  length: LENGTH,
  fov: 76,
  killAt: KNEE_HIT,
  ragdollAt: THROWN,
  drawAt: DRAW,
  // Both at his head, and as near the same distance as the two ranges allow: one set of keys frames both bodies.
  framing: {
    stand: { dist: 0.56, aim: 'head', drop: 0.02 },
    kneel: { dist: 0.55, aim: 'head', drop: 0.24 },
  },
  // Any flesh humanoid with an intact head, any weapon except the katana (same base weight = 1 as boneSpear).
  allowed: f => f.headWhole,
  steps,
  camera,
  left,
  right,
  props: [],
  victim,
  cues: [
    { t: 0.04, say: 'victim' },
    // The grab.
    { t: GRAB, sound: 'hit_punch', at: 'collar', volume: 0.35, pitch: 1.05 },
    { t: GRAB, sound: 'gear_rustle', at: 'collar', volume: 0.55 },
    // The punch: its swing, then on contact the gore swap, four layered sounds, one kick (no shake).
    { t: HOLD_WIND + 0.01, sound: 'knife_swing', at: 'head', volume: 0.5, pitch: 0.62 },
    { t: PUNCH, call: 'punch' },
    { t: PUNCH, sound: 'corpse_punch', at: 'head', volume: 0.95 },
    { t: PUNCH, sound: 'bone_crack', at: 'head', volume: 0.92 },
    { t: PUNCH, sound: 'skull_fragments', at: 'head', volume: 0.85 },
    { t: PUNCH, sound: 'wet_squelch', at: 'head', volume: 0.88 },
    { t: PUNCH, kick: [-0.045, 0.012] },
    // His knees land.
    { t: KNEES_HIT, sound: 'gore_splat', at: 'hips', volume: 0.36, pitch: 0.9 },
    { t: KNEES_HIT, sound: 'gear_rustle', at: 'hips', volume: 0.5, pitch: 0.85 },
    // The hands shut on his head.
    { t: GRAB_HEAD - 0.02, sound: 'gear_rustle', at: 'head', volume: 0.6, pitch: 1.1 },
    // The knee: its swing, then the kill, the stump, the burst, five layered sounds, one kick up with it (no shake).
    // (No `fov` cue: the core holds both cameras at the scene's field of view, so a punch of it does nothing.)
    { t: KNEE_START + 0.04, sound: 'kick_swing', at: 'head', volume: 0.6, pitch: 0.9 },
    { t: KNEE_HIT, call: 'knee' },
    { t: KNEE_HIT, sound: 'skull_fragments', at: 'head', volume: 1.0 },
    { t: KNEE_HIT, sound: 'exec_chop_break', at: 'head', volume: 0.95 },
    { t: KNEE_HIT, sound: 'gib_squelch', at: 'head', volume: 0.95 },
    { t: KNEE_HIT, sound: 'blood_splatter', at: 'head', volume: 0.92 },
    { t: KNEE_HIT, sound: 'stomp_crunch', at: 'head', volume: 1.0 },
    { t: KNEE_HIT, kick: [0.05, -0.008] },
    { t: THROWN, call: 'throw' },
  ],
  kill: null,
  hooks: { begin, cue, frame, abort: cleanup, end: cleanup },
};

export default scene;
