/**
 * Execution `faceDent` ("face dent and knee"): bare hands. One shot, first person, 2.4 s, no cuts, no slow motion.
 *
 * Fifteen moments:
 *   1. 0.00–0.15  Grab: left fist shuts on his collar.
 *   2. 0.15–0.36  Haul and wind-up: he is yanked in by the collar (a kneeling man is dragged up onto his feet over
 *                 220 ms); right fist cocks beside the cheek.
 *   3. 0.36–0.44  Cross: collar is let go at 0.41; straight right into the middle of his face (0.44: dent, eyes,
 *                 plates and helmet off).
 *   4. 0.44–0.54  Jolt: his whole body locks rigid — hips up 8 cm on straight legs, back snapped back 32 deg, arms
 *                 thrown into the asymmetric fencing response (left straight out, right bent up), shaking hard.
 *   5. 0.54–0.78  Reel: the player stands still until 0.60 while he stumbles back on two stiff catch steps, leaning
 *                 back 27 deg; distance opens to 1 m.
 *   6. 0.60–0.88  Lunge and catch: player surges in; left palm stops the back of his skull at 0.82 (look let go at
 *                 16.5 deg down), right palm lays over it at 0.88.
 *   7. 0.88–0.96  The A, loaded: forearms in an A up both sides of his neck, palms stacked behind his head, him
 *                 hanging leaning back; player sinks 5 cm onto the back leg.
 *   8. 0.96–1.20  Drag-down: starts first — violent, accelerating yank (`u^1.5`) of his head forward over the top
 *                 and down 0.34 m while the player rips backward 0.57 m (planted by 1.15) and tilts down from 16.5
 *                 to 30.2 deg (1.09–1.18).
 *   9. 1.07–1.20  Knee rising: starts partway through the drag (110 ms in), rising from under the screen between
 *                 the opened forearms (0.35 m apart) for 3 frames before contact.
 *  10. 1.20       Collision (`killAt`): head coming down meets knee coming up in the lower quarter of the screen.
 *  11. 1.20–1.32  Burst and drive: head bursts up and away into the knee stump; knee drives 8 cm on and holds in
 *                 the world; hands drop straight down off screen by 1.30.
 *  12. 1.20–1.38  Pop-up: thrown off the floor, back whipped upright, handed to ragdoll at 1.30 (`ragdollAt`) with
 *                 uneven arms; stump passes centre at the top (1.36) while camera rises to level (never above).
 *  13. 1.38–1.74  Fall: fluid ragdoll fall onto his seat, then flat on his back, feet toward the player.
 *  14. 1.74–2.40  Seizure: once down, `fencing` seizure (forearms and one knee up rigid, then convulsions).
 *  15. 2.12–2.40  Gun: weapon draws back up beside him; player free at 2.40 while he keeps convulsing.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { PostureShape } from '../../../../characters/animation/postures';
import { clamp } from '../../../../core/math';
import { FaceBlood } from '../../../../gore/stumps/faceBlood';
import type { SeizeOptions } from '../../../../gore/seize';
import { DANGLING_EYE_REST } from '../../../../gore/stumps/faceDent';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, outCubic, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf, wristFrame, type ExecHands } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type CamKey, type ExecScene, type HandKey, type KillSpec, type SceneApi, type StepKey, type V3, type VictimKey,
} from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

export const REST = 0.0;
export const GRAB = 0.15;
export const WIND = 0.32;
export const HOLD_WIND = 0.36;
/** The left hand lets go of his collar: as the punch is driven in, before it lands. */
export const LET_GO = 0.41;
export const PUNCH = 0.44;
export const PUNCH_STAY = 0.50;
/** His back is snapped back 32 degrees and his arms are in the fencing posture. */
export const JOLT_END = 0.54;
/** The player has stood still since the punch; the lunge starts here. */
export const STEP_GO = 0.60;
/** Both hands open and low at the bottom corners. */
export const RETRACT = 0.62;
/** The left hand starts for the back of his head (the right 30 ms later). */
export const LUNGE = 0.70;
/** The left palm is on the back of his skull; his head stops going away; the look is let go. */
export const CATCH_L = 0.82;
/** The right palm is laid over the left; the load starts. */
export const CLINCH = 0.88;
/** The drag-down starts; the eye is at its lowest and the player rips backward. */
export const DRAG_GO = 0.96;
/** The knee leaves the floor, 110 ms into the drag. */
export const KNEE_START = 1.07;
/** The knee pad meets his face (`killAt`); his head bursts into the knee stump. */
export const KNEE_HIT = 1.20;
/** The knee has driven 8 cm on, up and forward, and stops in the world. */
export const KNEE_PEAK = 1.26;
/** His ragdoll takes him (`ExecScene.ragdollAt`), every part at its own speed. */
export const THROWN = 1.30;
/** The knee starts back down from its stopped peak. */
export const KNEE_STAY = 1.32;
/** The hands are under the screen. */
export const RELEASE = 1.50;
/** The leg is under the screen and hidden. */
export const KNEE_GONE = 1.54;
/** The look is on him on the floor, 27 degrees down. */
export const SETTLED = 1.80;
/** The weapon starts back up (`drawAt`). */
export const DRAW = 2.12;
export const LENGTH = 2.40;

/** Metres ahead of the right palm centre where the closed-fist front knuckles sit along `fingers`. */
const KNUCKLE_LEAD = 0.044;
/** Radians the look turns right with the wind-up, and the look's own tilt while he is on his feet before the punch. */
export const CAM_YAW_WIND = -THREE.MathUtils.degToRad(4);
export const CAM_PITCH_STAND = -0.09;
/** Seconds the look trails his head by (`ExecScene.follow`). */
export const FOLLOW = 0.06;

/**
 * His trunk's pitch through the scene, radians, forward positive (shared 45 % spine, 55 % chest): yanked forward by
 * his collar, snapped back by the punch, tipping on through the reel, held leaning back at -0.30 in the clinch,
 * dragged over the top and down to +1.00 at the knee, and whipped upright (0) by the hand-off.
 */
export const YANK_RAD = 0.08;
export const SNAP_RAD = 0.34;
export const TIP_RAD = 0.12;
export const HELD_RAD = -0.30;
export const KNEE_RAD = 1.00;
export const WHIP_RAD = 0;
/** His neck's and head's own pitch on top of his trunk (chin not tucked at the knee). */
const NECK = { jolt: -0.12, tip: -0.02, held: -0.08, knee: 0.12, whip: 0.05 };
const HEAD = { jolt: -0.20, tip: -0.02, held: -0.12, knee: 0.15, whip: 0.05 };
/**
 * The drag's curve (`u^1.5` for trunk, `u^1.2` for neck/head so they lead) and the knee's (`u^1.13`).
 */
export const HAUL_POWER = 1.5;
const HEAD_HAUL_POWER = 1.2;
export const KNEE_POWER = 1.13;
/**
 * The pop-up, from the knee to the handoff: his hips leave at `up` m/s and `back` m/s away from the player and fall
 * under the ragdolls' own gravity; `spin` is the slight backward pitch rate; `ease` is how much of the whip is spent.
 */
export const POP = { up: 2.9, back: 0.9, spin: 0.6, ease: 0.8 };
/**
 * The seizure, started once he is down on his back: `fencing` (forearms and one knee stand up rigid, then convulsions).
 */
export const SEIZE: SeizeOptions = { kind: 'headshot', pose: 'fencing', side: 1, tonic: 0.35, clonic: 3.0, fade: 0.6, intensity: 1.3 };
/** Metres a second squared a ragdoll falls at (physics/Physics.ts `GRAVITY`; the scene's test holds the two equal). */
export const FALL_G = 19;
/** He counts as down on his back: his chest up at least this much (1: flat), his hips this near the floor (m) and this slow (m/s). */
const DOWN = { chestUp: 0.6, hips: 0.36, speed: 1.6 };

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

/** The first-person shoulders, view space (viewmodels/rig.ts `SHOULDER_L`, `SHOULDER_R`; the scene's test holds them equal). */
export const ARM_FROM = { L: [-0.44, -0.62, -0.02] as V3, R: [0.42, -0.62, -0.02] as V3 };

/**
 * The back of his skull, in his head bone's own axes (x his left, y up, z his front; metres on a 1.85 m man): the point
 * the clinch cups, the way the skin faces there, and the radius his skull is measured as. The under palm (the left) lies
 * `PALM_UNDER` off the skin and the upper (the right) `PALM_OVER` further out, on it; each is `PALM_ASIDE` to its own side,
 * so the two hands cross.
 */
export const SKULL = { back: [0, 0.098, -0.092] as V3, out: [0, 0.07, -0.998] as V3, centre: [0, 0.09, 0.015] as V3, radius: 0.107 };
const PALM_UNDER = 0.012;
const PALM_OVER = 0.015;
const PALM_ASIDE = 0.012;

/**
 * Where a palm of the clinch goes on the back of his head, in the world: the palm's centre into `at`, and the way his
 * skull faces there into `out` (the palm faces the other way, onto it). `side` -1 is the player's left hand (the under
 * palm), 1 the right (laid over it).
 */
export function clinchPalmWorld(char: SceneApi['char'], side: -1 | 1, at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const head = char.bones[HB.head];
  if (!head) {
    out.set(0, 0, -1);
    return victimPoint(char, 'head', undefined, at);
  }
  head.updateWorldMatrix(true, false);
  const s = char.rig.height / 1.85;
  out.set(SKULL.out[0], SKULL.out[1], SKULL.out[2]).normalize();
  const off = PALM_UNDER + (side > 0 ? PALM_OVER : 0);
  // The player's left is his right (he faces the player): the left palm sits a little to his right, the right to his left.
  at.set(SKULL.back[0] + side * PALM_ASIDE, SKULL.back[1], SKULL.back[2]).addScaledVector(out, off).multiplyScalar(s).applyMatrix4(head.matrixWorld);
  head.getWorldQuaternion(_qh);
  out.applyQuaternion(_qh);
  return at;
}

/** Metres a world point is off the skin of his skull (negative: inside it). */
function offSkull(char: SceneApi['char'], world: THREE.Vector3): number {
  const head = char.bones[HB.head];
  if (!head) return NaN;
  const s = char.rig.height / 1.85;
  _v.set(SKULL.centre[0], SKULL.centre[1], SKULL.centre[2]).multiplyScalar(s).applyMatrix4(head.matrixWorld);
  return _v.distanceTo(world) - SKULL.radius * s;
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

/** Cupped on the back of his skull: the fingers together and curved round it, the thumb laid along the first finger. */
const CUP_SKULL = packPose({
  thumb: [0.55, 0.3, 0.25, 0.1],
  index: [0.34, 0.5, 0.38, 0.04],
  middle: [0.38, 0.54, 0.4, 0],
  ring: [0.42, 0.56, 0.42, -0.03],
  pinky: [0.46, 0.58, 0.44, -0.07],
});

/** Tightly closed punching fist: knuckles forward, thumb wrapped across the curled middle phalanges. */
const FIST = packPose({
  thumb: [1.05, 0.85, 0.72, 0.55],
  index: [1.38, 1.58, 1.12, 0.02],
  middle: [1.42, 1.62, 1.15, 0],
  ring: [1.46, 1.64, 1.16, -0.02],
  pinky: [1.48, 1.64, 1.16, -0.04],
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
  /** The collar: the last moment the left hand was shut on it (s), and how far its palm was from it as the punch landed (cm). */
  collarHeldUntil: -1,
  collarGapAtPunchCm: NaN,
  /** Gore & eye state after the punch. */
  dentSwapped: false,
  eyeGibsAfterPunch: 0,
  danglingEyeAttachedAfterPunch: false,
  /** The furthest the hanging eye was thrown off the line it is being pulled along (degrees), from the punch to the knee. */
  eyeSwingDeg: 0,
  /**
   * The jolt: the most his chest was pitched back from where it was as the punch landed, within 100 ms of it (degrees),
   * and the most by the catch; how high his hips rose within 100 ms of the punch (m).
   */
  joltBackDeg: 0,
  tipBackDeg: 0,
  joltHipRiseM: 0,
  /** How high his hips were as the scene began and the lowest they went before the knee (m): he is on his feet. */
  hipStartY: NaN,
  hipLowestM: Infinity,
  /**
   * The clinch, from `CLINCH` to the knee: the furthest either palm was off the skin of the back of his skull (cm), the
   * frames sampled, the least the upper palm was further out than the under one (cm) and the most the two were apart
   * across his skull (cm): stacked. The least each forearm was to its own side of his neck (cm, his right for the left
   * arm), and the furthest a palm was from the eye (m, the arm's reach).
   */
  palmOffSkullMaxCm: 0,
  clinchFrames: 0,
  palmStackMinCm: Infinity,
  palmApartMaxCm: 0,
  forearmSideMinCm: Infinity,
  forearmFrames: 0,
  palmReachMaxM: 0,
  /** Where the middle of his head was on the screen (across %, down %) as the clinch went on, and as the knee landed. */
  headAtClinch: [NaN, NaN] as [number, number],
  headAtKnee: [NaN, NaN] as [number, number],
  /** Where the knee met his face on the screen (across %, down %), and how far the eye was from his head then (m). */
  contactAt: [NaN, NaN] as [number, number],
  headDistM: NaN,
  /** Knee strike: world travel (m), the leg's own share (view space, m), kneecap-to-face error at contact (cm), speeds,
   *  height at contact (m), highest ever (m), first frame posed (s). */
  kneeTravelM: 0,
  kneeLegTravelM: 0,
  kneeContactErrCm: Infinity,
  kneeStartSpeed: 0,
  kneeEndSpeed: 0,
  kneeContactHeightM: NaN,
  kneeMaxHeightM: -Infinity,
  kneeMaxUpDropMps: 0,
  kneeFirstFrameAt: NaN,
  /**
   * The collision, on the last frame before they met (m/s): his head's speed downward and toward the player, the knee's
   * upward and forward (away from the player), and how fast the two were closing.
   */
  headDownMps: NaN,
  headTowardMps: NaN,
  kneeUpMps: NaN,
  kneeForwardMps: NaN,
  closingMps: NaN,
  /** Knee burst state & kill timing. */
  kneeStumpMounted: false,
  killedAt: -1,
  /** The handoff took every part's own speed (`gore.handOver`). */
  handedOver: false,
  /**
   * The pop-up: metres his hips rose from where they were as the knee landed, when the stump was at its highest (s), where
   * it was on the screen then (across %, down %) and how far that is from the crosshair (% of the screen).
   */
  popRiseM: 0,
  popPeakAt: NaN,
  stumpAtPeak: [NaN, NaN] as [number, number],
  stumpOffCentrePct: NaN,
  /** Surface blood active check from punch through end of scene. */
  surfaceBloodActiveFrames: 0,
  surfaceBloodTotalFrames: 0,
  /** The lowest the look went from the catch to the handoff (degrees; negative is down). */
  kneeBeatLowestPitchDeg: 0,
  /** The biggest turn of the look in one 1/60 s (degrees), outside the frames of the two blows: a snap would show here. */
  camWorstStepDeg: 0,
  camWorstStepAt: NaN,
  /** The seizure: when it was started (s; -1: not in the scene), how far up his chest faced then, and the least since. */
  seizeAt: -1,
  seizeChestUp: NaN,
  seizeMinChestUp: Infinity,
  /** Settled (read as the scene ends): how far up his chest faces (1: straight up), and metres his head is further from
   *  the player than his hips. */
  settledChestUp: NaN,
  settledHeadAwayM: NaN,
  /** Metres his hips were thrown from where they were at the knee, along the floor away from the player. */
  thrownM: NaN,
};

type Metrics = typeof faceDentMetrics;
const BLANK: Metrics = { ...faceDentMetrics, headAtClinch: [NaN, NaN], headAtKnee: [NaN, NaN], contactAt: [NaN, NaN], stumpAtPeak: [NaN, NaN] };

if (typeof globalThis !== 'undefined') {
  (globalThis as { __faceDentMetrics?: Metrics }).__faceDentMetrics = faceDentMetrics;
}

function resetMetrics(): void {
  Object.assign(faceDentMetrics, BLANK);
  faceDentMetrics.headAtClinch = [NaN, NaN];
  faceDentMetrics.headAtKnee = [NaN, NaN];
  faceDentMetrics.contactAt = [NaN, NaN];
  faceDentMetrics.stumpAtPeak = [NaN, NaN];
}

// ---------------------------------------------------------------------------------------------
// Per-run mutable state (zero per-frame allocations)
// ---------------------------------------------------------------------------------------------

/**
 * One bone's pitch laid over its animation: the animator's own rotation and what the scene made of it, so on a frame the
 * animator did not rewrite the bone (a body it skipped, a second late call) it is not pitched twice.
 */
class Lay {
  private readonly pre = new THREE.Quaternion();
  private readonly post = new THREE.Quaternion();
  private on = false;

  reset(): void {
    this.on = false;
  }

  /** Pitches `bone` by `rad` about its parent's left-right axis (positive: forward). */
  pitch(bone: THREE.Object3D | undefined, rad: number): void {
    if (!bone) return;
    const q = bone.quaternion;
    if (this.on && Math.abs(q.dot(this.post)) > 1 - 1e-12) q.copy(this.pre);
    this.pre.copy(q);
    if (rad !== 0) q.premultiply(_qx.setFromAxisAngle(X_AXIS, rad));
    this.post.copy(q);
    this.on = true;
  }
}

const state = {
  blood: null as FaceBlood | null,
  floorY: 0,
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
  /** His chest pitch and hip height as the punch landed, for the jolt's checks. */
  chestAtPunch: NaN,
  hipAtPunchY: NaN,
  kneeStarted: false,
  /** Where his face will be at the knee, fixed from his feet on the knee's first frame (`C`), and the stopped drive peak. */
  kneeTargetWorld: new THREE.Vector3(),
  kneePeakWorld: new THREE.Vector3(),
  kneeStartWorld: new THREE.Vector3(),
  kneePrevWorld: new THREE.Vector3(),
  kneePrevT: -1,
  kneePrevUpMps: NaN,
  kneeActive: false,
  /** The knee's and his head's speed on the last frame before they met (world). */
  kneeVel: new THREE.Vector3(),
  headPrev: new THREE.Vector3(),
  headVel: new THREE.Vector3(),
  headSeen: false,
  /** Where his face, the middle of his head and his hips were as the knee landed (world), and the kneecap then (view space). */
  kneeHitWorld: new THREE.Vector3(),
  headHitWorld: new THREE.Vector3(),
  hipsHitWorld: new THREE.Vector3(),
  kneeHitView: new THREE.Vector3(),
  kneeHitSeen: false,
  /** Each wrist's offset and quaternion on the last clinch frame: eased out after the knee, so no hand jumps or turns. */
  offL: new THREE.Vector3(),
  offR: new THREE.Vector3(),
  qL: new THREE.Quaternion(),
  qR: new THREE.Quaternion(),
  /** Each forearm's line in the clinch, elbow to wrist (view space; its length is how far it is taken up). */
  foreL: new THREE.Vector3(),
  foreR: new THREE.Vector3(),
  /** What the scene laid over his hips' place a frame ago, so it is not laid twice on a frame they were not rewritten. */
  overlayApplied: false,
  postHips: new THREE.Vector3(),
  deltaHips: new THREE.Vector3(),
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
  /** The look a frame ago, for the camera's measures. */
  camPrevFwd: new THREE.Vector3(),
  camHasPrev: false,
  /** The stump's highest so far in the pop-up; his hips a frame ago (the fall's speed, for the landing). */
  stumpTop: -Infinity,
  hipsPrev: new THREE.Vector3(),
  hipsSeen: false,
  seized: false,
  settledRead: false,
};

const lays = { hips: new Lay(), spine: new Lay(), chest: new Lay(), neck: new Lay(), head: new Lay() };

/**
 * How every bone of his is moving, for the handoff: world velocity (m/s) then angular velocity (rad/s), 6 numbers a bone,
 * read off his drawn pose from one frame to the next through the pop-up (`gore.handOver` gives it to his ragdoll).
 */
const MAX_TRACKED = 64;
const motion = new Float32Array(MAX_TRACKED * 6);
const motionPos: readonly THREE.Vector3[] = Array.from({ length: MAX_TRACKED }, () => new THREE.Vector3());
const motionRot: readonly THREE.Quaternion[] = Array.from({ length: MAX_TRACKED }, () => new THREE.Quaternion());
let motionFrames = 0;

// Scratch vectors & quaternions (never allocated inside `frame`)
const X_AXIS = new THREE.Vector3(1, 0, 0);
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _k0 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _away = new THREE.Vector3();
const _across = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _fing = new THREE.Vector3();
const _tp = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _scr = new THREE.Vector2();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _qx = new THREE.Quaternion();
const _qh = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const _tq = new THREE.Quaternion();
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

/** Open and low, palm up and in: at rest, and on the way out. */
const LOW = (side: -1 | 1) => ({ palm: [-side * 0.4, 0.7, -0.58] as V3, fingers: [-side * 0.15, 0.4, -0.9] as V3 });
/** Open beside his neck, palm in toward it, fingers ahead and up: let go of his collar, or out of his face, and going in. */
const READY = (side: -1 | 1) => ({ palm: [-side * 0.86, 0.08, -0.5] as V3, fingers: [-side * 0.12, 0.5, -0.86] as V3 });
/** On the back of his head (the hook turns it to his skull every frame): palm back at the player, fingers across and up. */
const ON_SKULL = (side: -1 | 1) => ({ palm: [0, -0.2, 0.98] as V3, fingers: [-side * 0.8, 0.58, 0.12] as V3 });
/** Pulling down through where his head was: palm down and back toward the player, fingers ahead. */
const PULLED = (side: -1 | 1) => ({ palm: [-side * 0.3, -0.75, 0.59] as V3, fingers: [-side * 0.25, 0.2, -0.95] as V3 });

const COLLAR: Pick<HandKey, 'at' | 'palm' | 'fingers' | 'pose'> = {
  at: { on: 'collar', off: [-0.04, 0.02, 0.06] }, palm: [0.35, 0.1, -0.93], fingers: [0.6, 0.45, -0.65], pose: GRAB_COLLAR,
};

const left: HandKey[] = [
  { t: REST, at: { view: REST_L }, ...LOW(-1), pose: HANDS.open, hold: true },
  { t: GRAB, ...COLLAR, hold: true },
  { t: LET_GO, ...COLLAR },
  // Lets go as the punch is driven in: open, dropping low left while he reels.
  { t: PUNCH + 0.03, at: { view: [-0.21, -0.17, -0.40] }, ...READY(-1), pose: HANDS.open },
  { t: RETRACT, at: { view: [-0.24, -0.26, -0.36] }, ...READY(-1), pose: HANDS.open },
  { t: LUNGE, at: { view: [-0.22, -0.20, -0.42] }, ...READY(-1), pose: HANDS.open },
  // Past the side of his neck to the back of his skull (the hook lands it), and there until the knee.
  { t: CATCH_L, at: { view: [-0.03, -0.03, -0.62] }, ...ON_SKULL(-1), pose: CUP_SKULL, hold: true },
  { t: CLINCH, at: { view: [-0.03, -0.03, -0.62] }, ...ON_SKULL(-1), pose: CUP_SKULL, hold: true },
  // At the knee: carried straight down and in toward the player's own hip, off screen by 1.30.
  { t: KNEE_HIT, at: { view: [-0.06, 0.00, -0.54] }, ...PULLED(-1), pose: CUP_SKULL, hold: 'dead' },
  { t: 1.32, at: { view: [-0.20, -0.50, -0.34] }, ...PULLED(-1), pose: CUP_SKULL },
  { t: 1.46, at: { view: [-0.27, -0.80, -0.30] }, ...PULLED(-1), pose: HANDS.relaxed },
  { t: DRAW - 0.04, at: { view: [-0.24, -0.84, -0.34] }, ...LOW(-1), pose: HANDS.relaxed },
];

const right: HandKey[] = [
  { t: REST, at: { view: REST_R }, ...LOW(1), pose: HANDS.open, hold: true },
  { t: GRAB, at: { view: [0.22, -0.22, -0.28] }, palm: [-0.3, -0.65, -0.7], fingers: [-0.12, 0.15, -0.98], pose: FIST },
  { t: WIND, at: { view: WIND_R }, palm: [-0.28, -0.92, -0.25], fingers: [-0.22, 0.08, -0.97], pose: FIST, hold: true },
  { t: HOLD_WIND, at: { view: WIND_R }, palm: [-0.28, -0.92, -0.25], fingers: [-0.22, 0.08, -0.97], pose: FIST, hold: true },
  { t: PUNCH, at: { on: 'head', off: [0, -0.01, 0.10] }, palm: [-0.25, -0.94, -0.2], fingers: [-0.05, 0.05, -0.99], pose: FIST, hold: 'dead' },
  // Through him 3 cm as his head goes back off it, and there it stops: he is gone from the end of the arm.
  { t: PUNCH_STAY, at: { view: [0.015, -0.035, -0.6] }, palm: [-0.25, -0.94, -0.2], fingers: [-0.05, 0.05, -0.99], pose: FIST, hold: true },
  // Drawn back open to the bottom right corner, then round the other side of his neck to lie over the left palm.
  { t: RETRACT, at: { view: [0.24, -0.24, -0.36] }, ...READY(1), pose: HANDS.open },
  { t: LUNGE + 0.03, at: { view: [0.22, -0.20, -0.42] }, ...READY(1), pose: HANDS.open },
  { t: CLINCH, at: { view: [0.03, -0.03, -0.62] }, ...ON_SKULL(1), pose: CUP_SKULL, hold: true },
  // At the knee: leaves first, down and right past the knee, off screen by 1.28.
  { t: KNEE_HIT, at: { view: [-0.03, 0.01, -0.54] }, ...PULLED(1), pose: CUP_SKULL, hold: 'dead' },
  { t: 1.29, at: { view: [0.15, -0.56, -0.34] }, ...PULLED(1), pose: CUP_SKULL },
  { t: 1.40, at: { view: [0.22, -0.80, -0.30] }, ...PULLED(1), pose: HANDS.relaxed },
  { t: DRAW - 0.04, at: { view: [0.24, -0.84, -0.34] }, ...LOW(1), pose: HANDS.relaxed },
];

// ---------------------------------------------------------------------------------------------
// Victim posture timeline
// ---------------------------------------------------------------------------------------------

const UP: Partial<PostureShape> = { drop: 0, kneel: 0 };
const ARMS_DEFEND: Partial<PostureShape> = {
  hands: 1, x: -0.14, y: -0.08, z: 0.28, flare: 0.32, tremble: 0,
};
/** The fencing response: left arm thrown out straight, right snapped up bent, both held rigid. */
const ARMS_FENCE: Partial<PostureShape> = {
  hands: 1, x: 0.46, y: 0.25, z: 0.42, ax: 0.12, ay: 0.05, az: 0.32, flare: 0.9, tremble: 0,
};
/** Dropping down out of the fencing posture once caught. */
const ARMS_RIGID: Partial<PostureShape> = {
  hands: 1, x: 0.34, y: -0.86, z: -0.10, flare: 0, tremble: 0,
};
/** Hanging from a trunk caught leaning back, slightly uneven. */
const ARMS_HUNG: Partial<PostureShape> = {
  hands: 1, x: 0.20, y: -0.84, z: 0.34, ax: 0.04, ay: 0, az: 0.10, flare: 0, tremble: 0,
};
/** Hanging forward under a trunk dragged down, left further forward than right. */
const ARMS_DOWN: Partial<PostureShape> = {
  hands: 1, x: 0.15, y: -0.71, z: 0.48, ax: -0.05, ay: 0.09, az: 0.18, flare: 0, tremble: 0,
};
/** Left behind as his chest is thrown up by the knee: uneven so the ragdoll never falls like a plank. */
const ARMS_LEFT_BEHIND: Partial<PostureShape> = {
  hands: 1, x: 0.35, y: -0.15, z: 0.525, ax: -0.10, ay: -0.10, az: 0.125, flare: 0.4, tremble: 0,
};

const DRAG_SHAPE: Partial<PostureShape> = {
  ...UP, drop: 0.06, shift: -0.06, bend: 0.03, head: 0, breath: 1.2, quake: 0, ...ARMS_DOWN,
};

const victim: VictimKey[] = [
  { t: REST, shape: { bend: 0.04, head: 0, breath: 1.6, quake: 0, ...ARMS_DEFEND }, rate: 18, pull: 0, yaw: 0 },
  // The collar: rate 8 drags a kneeling man up over 220 ms instead of popping him upright.
  { t: GRAB, shape: { ...UP, shift: 0.01, bend: 0.03, head: -0.05, breath: 2.0, quake: 0, ...ARMS_DEFEND }, rate: 8, pull: 0, yaw: 0 },
  { t: WIND, shape: { ...UP, shift: 0.01, bend: 0, head: -0.12, roll: 0.05, breath: 2.2, quake: 0, ...ARMS_DEFEND }, rate: 16, pull: 0.03, yaw: 0, hold: true },
  // The jolt: hips up 8 cm on locked legs, head turned toward the straight left arm, fencing response.
  { t: PUNCH, shape: { ...UP, drop: -0.038, shift: 0.03, bend: -0.03, head: -0.04, roll: -0.05, turn: 0.25, breath: 0, quake: 0, ...ARMS_FENCE }, rate: 40, pull: 0.03, yaw: 0, hold: true },
  { t: JOLT_END, shape: { ...UP, drop: -0.024, shift: 0.02, bend: -0.03, head: -0.04, roll: -0.04, turn: 0.25, breath: 0, quake: 0, ...ARMS_FENCE }, rate: 12, pull: -0.02, yaw: 0.06 },
  { t: 0.68, shape: { ...UP, drop: 0, shift: -0.02, bend: -0.03, head: -0.04, roll: 0.05, turn: 0.25, breath: 0, quake: 0, ...ARMS_FENCE }, rate: 11, pull: -0.14, yaw: -0.05 },
  // Caught leaning back: arms start down.
  { t: CATCH_L, shape: { ...UP, drop: 0.01, shift: -0.035, bend: -0.02, head: 0, roll: -0.03, turn: 0.1, breath: 0, quake: 0, ...ARMS_RIGID }, rate: 14, pull: -0.26, yaw: 0 },
  { t: CLINCH, shape: { ...UP, drop: 0.02, shift: -0.05, bend: 0, head: 0, roll: 0, breath: 0.6, quake: 0, ...ARMS_HUNG }, rate: 11, pull: -0.28, yaw: 0, hold: true },
  // Drag-down starts: hips back and down, arms forward; root dragged 3 cm by 1.06 then held still.
  { t: DRAG_GO, shape: DRAG_SHAPE, rate: 12, pull: -0.28, yaw: 0, hold: true },
  { t: 1.06, shape: DRAG_SHAPE, rate: 12, pull: -0.25, yaw: 0, hold: true },
  // The knee: trunk rolls left, arms left behind unevenly for the ragdoll hand-off.
  { t: KNEE_HIT, shape: { ...UP, drop: 0.08, shift: -0.06, bend: 0, head: 0, breath: 0, quake: 0, roll: -0.12, sway: 0.02, ...ARMS_LEFT_BEHIND }, rate: 40, pull: -0.25, yaw: 0, hold: true },
];

// ---------------------------------------------------------------------------------------------
// The kill (dealt by the `throw` cue at the handoff)
// ---------------------------------------------------------------------------------------------

/**
 * Blunt (`melee`) to the head, up and away along the knee's line, dealt by the `throw` cue at `THROWN` (the knee itself
 * is the scene's `killAt`: the reward, his voice cut, his head burst). No throw of its own: his ragdoll takes every part
 * at the speed the scene had it going (`gore.handOver`), which is the throw.
 */
export const KILL_SPEC: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'head',
  dir: [0, 0.6, -0.8],
  force: 30,
  over: 100,
  headBurst: true,
};
/** The same with a throw of its own, for a gore that cannot take the handoff (a stand-in): the speed his hips had. */
const KILL_FLUNG: KillSpec = { ...KILL_SPEC, fling: { speed: POP.back, dir: [0, 0, -1], up: 0 } };

// ---------------------------------------------------------------------------------------------
// His body under the keys
// ---------------------------------------------------------------------------------------------

/** The drag's progress 0..1 from `DRAG_GO` to `KNEE_HIT`: moving at once and only getting faster (`u^1.5`). */
const haul = (t: number): number => Math.pow(seg(t, DRAG_GO, KNEE_HIT), HAUL_POWER);
/** The whip's progress 0..1 from the knee to the handoff: fastest on the first frame, mostly spent by the handoff. */
function whip(t: number): number {
  const u = seg(t, KNEE_HIT, THROWN);
  return u * (1 + POP.ease) - POP.ease * u * u;
}

/** One of his joints through the scene: yanked in, snapped back in the jolt, tipping on in the reel, held leaning back
 *  in the clinch, dragged over the top and down into the knee, then whipped upright by the hand-off. */
function joint(
  t: number, lag: number, pre: number, jolt: number, tip: number, held: number, knee: number, after: number, dragPow: number,
): number {
  const yank = pre * inOut(seg(t, GRAB, HOLD_WIND + 0.02));
  if (t < PUNCH + lag) return yank;
  if (t < JOLT_END) return yank + (jolt - yank) * outCubic(seg(t, PUNCH + lag, JOLT_END));
  if (t < CATCH_L) return jolt + tip * Math.pow(seg(t, JOLT_END, CATCH_L), 1.6);
  if (t < DRAG_GO) return jolt + tip + (held - (jolt + tip)) * outCubic(seg(t, CATCH_L, DRAG_GO));
  if (t < KNEE_HIT) return held + (knee - held) * Math.pow(seg(t, DRAG_GO, KNEE_HIT), dragPow);
  return knee + (after - knee) * whip(t);
}

/** Radians his trunk is pitched forward at `t` (negative: back). His neck and head each add their own. */
export const trunkPitch = (t: number): number => joint(t, 0.008, YANK_RAD, -SNAP_RAD, -TIP_RAD, HELD_RAD, KNEE_RAD, WHIP_RAD, HAUL_POWER);
export const neckPitch = (t: number): number => joint(t, 0.02, 0, NECK.jolt, NECK.tip, NECK.held, NECK.knee, NECK.whip, HEAD_HAUL_POWER);
export const headPitch = (t: number): number => joint(t, 0.03, 0, HEAD.jolt, HEAD.tip, HEAD.held, HEAD.knee, HEAD.whip, HEAD_HAUL_POWER);

function begin(api: SceneApi): void {
  resetMetrics();
  state.danglingEye = null;
  state.blood = null;
  state.punchStarted = false;
  state.punchPrevT = -1;
  state.punchHasPrevQ = false;
  state.punchHandTurnSum = 0;
  state.punchWristRollSum = 0;
  punchTraceCount = 0;
  state.chestAtPunch = NaN;
  state.hipAtPunchY = NaN;
  state.kneeStarted = false;
  state.kneeTargetWorld.set(0, 0, 0);
  state.kneePeakWorld.set(0, 0, 0);
  state.kneePrevT = -1;
  state.kneePrevUpMps = NaN;
  state.kneeActive = false;
  state.headSeen = false;
  state.kneeVel.set(0, 0, 0);
  state.headVel.set(0, 0, 0);
  state.kneeHitSeen = false;
  state.offL.set(0, 0, 0);
  state.offR.set(0, 0, 0);
  state.qL.identity();
  state.qR.identity();
  state.overlayApplied = false;
  state.deltaHips.set(0, 0, 0);
  lays.hips.reset();
  lays.spine.reset();
  lays.chest.reset();
  lays.neck.reset();
  lays.head.reset();
  state.headDentActive = false;
  state.kneeExploded = false;
  state.thrown = false;
  state.eyeFrames = 0;
  state.camHasPrev = false;
  state.stumpTop = -Infinity;
  state.hipsSeen = false;
  state.seized = false;
  state.settledRead = false;
  motionFrames = 0;
  motion.fill(0);

  (api.char.anim as { setToeRoll?(enabled: boolean): void })?.setToeRoll?.(false);
  api.char.root.updateMatrixWorld(true);
  state.floorY = api.char.root.position.y;
  const hips = api.char.bones[HB.hips];
  faceDentMetrics.hipStartY = hips ? _v.setFromMatrixPosition(hips.matrixWorld).y - state.floorY : NaN;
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
    _plates.length = 0;
    const plates = (api.enemy as unknown as { plates?: readonly { mesh: THREE.Object3D; spec: { regions: readonly string[] } }[] }).plates;
    if (plates) for (const pl of plates) if (pl.spec.regions.includes('head')) _plates.push(pl.mesh);
    const res = ctx.gore.dentFace?.(char, _w2, _plates);
    _plates.length = 0;
    if (res?.head) {
      state.blood = new FaceBlood();
      state.blood.mount(res.head);
    }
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

  if (name === 'reel') {
    api.bodyDir([0, 0, -1], _v).normalize();
    char.anim.stumble?.(_v, 0.45, HB.head, 'scripted');
    return;
  }

  if (name === 'step') {
    ctx.audio.play('player_footstep', { volume: 0.8 });
    return;
  }

  if (name === 'knee') {
    // Where his face, the middle of his head and his hips are as the knee lands: the contact, the camera and the throw
    // are measured against these.
    char.root.updateMatrixWorld(true);
    victimFaceWorld(char, state.kneeHitWorld);
    victimPoint(char, 'head', undefined, state.headHitWorld);
    victimPoint(char, 'hips', undefined, state.hipsHitWorld);

    // Thrown up and away over his back so skull and brain clear the lens.
    api.bodyDir([0, 0.55, -0.83], _w2).normalize();
    const ok = ctx.gore.kneeBurstHead?.(char, _w2, state.danglingEye) ?? false;
    state.danglingEye = null;
    state.kneeExploded = true;
    faceDentMetrics.kneeStumpMounted = ok;
    return;
  }

  if (name === 'throw') {
    // The kill: the damage model hands him to a ragdoll, and every part of it takes the speed and the spin its bone had
    // in the pop-up, so nothing of him changes speed at the switch.
    const can = !!ctx.gore.handOver && motionFrames > 1;
    api.killNow(can ? KILL_SPEC : KILL_FLUNG);
    faceDentMetrics.killedAt = THROWN;
    faceDentMetrics.handedOver = can && (ctx.gore.handOver?.(char, motion) ?? false);
    state.thrown = true;
  }
}

/** A bump that swings out and back and dies away: one overshoot and a settle, from `d` seconds after it starts. */
function settle(d: number, rate: number, freq: number): number {
  return d < 0 ? 0 : Math.exp(-d * rate) * Math.sin(d * freq);
}

/**
 * What the keys cannot give his body, laid over his animation each frame before the hands are put on him: the clean
 * snap of the jolt (his back, neck and head pitched back); his head settling once into the catch; his head and back
 * hauled down into the knee; and the pop-up, his back whipped upright and over and his hips thrown up and back off the
 * floor, turning. Hips are only translated after the knee pop-up so planted feet stay solid under leg IK.
 */
function poseVictimOverlay(api: SceneApi, t: number): void {
  if (state.thrown || !api.enemy.alive) return;
  const char = api.char;
  const bones = char.bones;
  const hips = bones[HB.hips];

  // Undo our own previous overlay if the animator did not rewrite his hips this frame.
  if (state.overlayApplied && hips && hips.position.distanceToSquared(state.postHips) < 1e-10) hips.position.sub(state.deltaHips);

  let dx = 0;
  let dy = 0;
  let dz = 0;

  let trunk = trunkPitch(t);
  let neck = neckPitch(t);
  let head = headPitch(t);
  let pelvis = 0;

  // The catch: his head stops in the hand and the stop runs down him, once.
  if (t >= CATCH_L) {
    const d = t - CATCH_L;
    head += 0.07 * settle(d, 14, 30);
    trunk += 0.03 * settle(d - 0.02, 12, 26);
  }

  // The pop-up: thrown up and back off the floor (from rest, at the knee's own speed, falling as his ragdoll will), the
  // whole of him turning over backward about his hips, faster all the way to the handoff.
  if (state.kneeExploded) {
    const d = Math.max(0, t - KNEE_HIT);
    const k = 1 / (char.root.scale.y || 1);
    dy += (POP.up * d - 0.5 * FALL_G * d * d) * k;
    dz -= POP.back * d * k;
    const u = clamp(d / (THROWN - KNEE_HIT));
    pelvis = -0.5 * POP.spin * (THROWN - KNEE_HIT) * u * u;
  }

  if (hips) {
    hips.position.x += dx;
    hips.position.y += dy;
    hips.position.z += dz;
    state.postHips.copy(hips.position);
    state.deltaHips.set(dx, dy, dz);
  }
  lays.hips.pitch(hips, pelvis);
  lays.spine.pitch(bones[HB.spine], trunk * 0.45);
  lays.chest.pitch(bones[HB.chest], trunk * 0.55);
  lays.neck.pitch(bones[HB.neck], neck);
  lays.head.pitch(bones[HB.head], head);
  state.overlayApplied = true;
  char.root.updateMatrixWorld(true);
}

/** How every bone of his is moving this frame (world), from where it was drawn a frame ago: for the handoff. */
function trackMotion(char: SceneApi['char'], dt: number): void {
  const n = Math.min(char.bones.length, MAX_TRACKED);
  for (let i = 0; i < n; i++) {
    const b = char.bones[i];
    if (!b) continue;
    b.matrixWorld.decompose(_w, _q2, _scl);
    if (motionFrames > 0 && dt > 1e-5) {
      const o = i * 6;
      const p = motionPos[i]!;
      motion[o] = (_w.x - p.x) / dt;
      motion[o + 1] = (_w.y - p.y) / dt;
      motion[o + 2] = (_w.z - p.z) / dt;
      // The turn from last frame to this, as an axis times an angle, over the frame.
      _q3.copy(motionRot[i]!).conjugate().premultiply(_q2);
      const sign = _q3.w < 0 ? -1 : 1;
      const sn = Math.hypot(_q3.x, _q3.y, _q3.z);
      const k = sn > 1e-9 ? (2 * Math.atan2(sn, Math.abs(_q3.w)) * sign) / (sn * dt) : 0;
      motion[o + 3] = _q3.x * k;
      motion[o + 4] = _q3.y * k;
      motion[o + 5] = _q3.z * k;
    }
    motionPos[i]!.copy(_w);
    motionRot[i]!.copy(_q2);
  }
  motionFrames++;
}

/**
 * The hanging eye, as a weight on its stalk: it hangs the way gravity pulls it whichever way his head is tipped, and every
 * movement of his head (the snap of the punch, the catch, the haul down) throws it and it swings back and settles. A
 * pendulum in its parent's frame, driven by how its socket is being moved; it cannot swing back into his face.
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

/** How far back his chest is pitched from upright (radians), in the plane through him and the player. */
function chestBack(api: SceneApi): number {
  const chest = api.char.bones[HB.chest];
  if (!chest) return 0;
  chest.getWorldQuaternion(_q2);
  _v.set(0, 1, 0).applyQuaternion(_q2);
  api.bodyDir([0, 0, -1], _v2);
  return Math.atan2(_v.dot(_v2), _v.y);
}

/**
 * One hand of the clinch, from the moment it starts in (`from`) to the knee: its palm on the back of his skull as it is
 * this frame (the left under, the right laid over it), the palm facing onto it, the fingers across the back of his head
 * and away from the player, so the two hands cross. While his head is up the hand is hooked round it from the side; as it
 * is hauled down and the back of his skull comes uppermost the same rule lays the hand flat on top of it, fingers toward
 * his nape. It comes in round the side of his neck, never through his head.
 */
function clinchHand(api: SceneApi, hands: ExecHands, side: -1 | 1, t: number, from: number, on: number): void {
  const { ctx, char } = api;
  const m = faceDentMetrics;
  const name = side < 0 ? 'L' : 'R';
  const h = side < 0 ? hands.L : hands.R;
  const off = side < 0 ? state.offL : state.offR;
  const a = t >= on ? 1 : inOut(seg(t, from, on));
  // The keyed wrist, before it is put on him: what the hand goes back to when his head is gone.
  _v5.copy(h.position);
  _q3.copy(h.quaternion);

  clinchPalmWorld(char, side, _w, _n);
  ctx.viewmodel.toView!(_w, _v4);
  // World directions to the view's own axes.
  ctx.render.camera.getWorldQuaternion(_qc).invert();
  _n.applyQuaternion(_qc);
  _palm.copy(_n).negate();
  // The fingers go on the way the arm comes, laid in the plane of his skull where the palm is: the hand is the end of
  // an arm that comes up from the corner of the picture past the side of his neck. While his head is up that turns each
  // hand in behind it and up across the back of his skull (the left's fingers to the right, the right's to the left: they
  // cross); as his head is hauled down and the back of his skull comes uppermost, the same rule lays the hands flat on
  // top of it, pointing away over his nape.
  const sh = side < 0 ? ARM_FROM.L : ARM_FROM.R;
  _fing.set(_v4.x - sh[0], _v4.y - sh[1], _v4.z - sh[2]).normalize();
  _fing.addScaledVector(_n, -_fing.dot(_n));
  if (_fing.lengthSq() < 1e-6) _fing.set(-side, 0.3, 0);
  _fing.normalize();
  wristFrame(_v4, _palm, _fing, _tp, _tq);
  if (a < 1) {
    // Round the side of his neck, over his shoulder: out to its own side and up in the middle of the way in.
    _tp.x += side * 0.07 * Math.sin(Math.PI * a) * (1 - a);
    _tp.y += 0.03 * Math.sin(Math.PI * a) * (1 - a);
    _tp.lerpVectors(_v5, _tp, a);
    _tq.slerpQuaternions(_q3, _tq, a);
  }
  // Hooked behind his head with the wrist bent, the elbow down on the front of his collarbone: the forearm runs up the
  // side of his neck (the scene lays it; no wrist relief). As his head is dragged down the elbows open to 0.35 m so his
  // head and the rising knee are seen between the forearms.
  h.relief = 1 - a;
  const squeeze = haul(t);
  const fore = side < 0 ? state.foreL : state.foreR;
  fore.set(-side * (0.30 + 0.20 * squeeze), 0.62 + 0.10 * squeeze, -0.72 + 0.16 * squeeze).normalize().multiplyScalar(a);
  h.forearm = fore;
  h.position.copy(_tp);
  h.quaternion.copy(_tq);
  h.pose.set(a > 0.7 ? CUP_SKULL : HANDS.open);
  h.shown = true;
  off.subVectors(h.position, _v5);
  (side < 0 ? state.qL : state.qR).copy(h.quaternion);

  if (t < CLINCH) return;
  api.bodyDir([-side, 0, 0], _across);
  // The clinch's measures. The palm from the skin of his skull, and from the eye.
  palmOf(h.position, h.quaternion, _v2);
  viewToWorld(ctx, _v2, _v);
  m.palmReachMaxM = Math.max(m.palmReachMaxM, _v2.length());
  _v3.copy(_v);
  m.palmOffSkullMaxCm = Math.max(m.palmOffSkullMaxCm, Math.abs(offSkull(char, _v3)) * 100);
  // The forearm (from the elbow the arm was last solved with to this wrist): to its own side of his neck, where it passes it.
  const arm = (hands as Partial<ExecHands>).arm?.(name);
  const elbow = arm?.bones[1];
  const neck = char.bones[HB.neck];
  if (elbow && neck && elbow.position.lengthSq() > 1e-8) {
    viewToWorld(ctx, _v2.copy(elbow.position), _v);
    viewToWorld(ctx, _v2.copy(h.position), _w2);
    neck.getWorldPosition(_v3);
    // The point of the forearm nearest his neck, and which side of it that is (his body's left-right axis).
    _v2.subVectors(_w2, _v);
    const len2 = _v2.lengthSq();
    const k = len2 > 1e-8 ? clamp(_v4.subVectors(_v3, _v).dot(_v2) / len2) : 0;
    _v.addScaledVector(_v2, k).sub(_v3);
    m.forearmSideMinCm = Math.min(m.forearmSideMinCm, _v.dot(_across) * -100);
    if (side > 0) m.forearmFrames++;
  }
}

/** The camera's measures for this drawn frame: how fast the look turns, how far down it is through the knee beat, where
 *  his head is in the picture as the clinch goes on and as the knee lands, and where the stump is at the top of the pop-up. */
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
  if (t >= CATCH_L && t <= THROWN) m.kneeBeatLowestPitchDeg = Math.min(m.kneeBeatLowestPitchDeg, pitchDeg);
  if (t >= CLINCH && Number.isNaN(m.headAtClinch[0])) {
    victimPoint(char, 'head', undefined, _w);
    worldToScreenPct(cam, _w, _scr);
    m.headAtClinch = [_scr.x, _scr.y];
  }
  if (state.kneeExploded && !state.kneeHitSeen) {
    // The frame the knee landed: where the middle of his head and the contact were in the picture, and how far from the eye.
    worldToScreenPct(cam, state.headHitWorld, _scr);
    m.headAtKnee = [_scr.x, _scr.y];
    worldToScreenPct(cam, state.kneeHitWorld, _scr);
    m.contactAt = [_scr.x, _scr.y];
    m.headDistM = cam.getWorldPosition(_v).distanceTo(state.headHitWorld);
  }
  // The pop-up: the stump (the top of his neck) at its highest, and where that is in the picture.
  if (state.kneeExploded && t <= KNEE_HIT + 0.45) {
    const head = char.bones[HB.head];
    const hips = char.bones[HB.hips];
    if (head && hips) {
      head.getWorldPosition(_w);
      if (_w.y > state.stumpTop) {
        state.stumpTop = _w.y;
        m.popPeakAt = t;
        worldToScreenPct(cam, _w, _scr);
        m.stumpAtPeak = [_scr.x, _scr.y];
        m.stumpOffCentrePct = Math.hypot(_scr.x - 50, _scr.y - 50);
      }
      m.popRiseM = Math.max(m.popRiseM, hips.getWorldPosition(_v).y - state.hipsHitWorld.y);
    }
  }
}

/** How far up his chest faces (1: he is flat on his back). */
function chestUp(char: SceneApi['char']): number {
  const chest = char.bones[HB.chest];
  if (!chest) return NaN;
  chest.updateWorldMatrix(true, false);
  return _v.set(0, 0, 1).applyQuaternion(chest.getWorldQuaternion(_q2)).y;
}

/**
 * Once his ragdoll has him: when he is down on his back and has stopped, the seizure is started (and if the scene ends
 * with him still falling, it is started to wait for the floor itself). Then how he lies is watched to the scene's end.
 */
function watchFall(api: SceneApi, t: number, dt: number): void {
  const { ctx, char } = api;
  const m = faceDentMetrics;
  const hips = char.bones[HB.hips];
  if (!hips) return;
  hips.updateWorldMatrix(true, false);
  hips.getWorldPosition(_w);
  const speed = state.hipsSeen && dt > 1e-5 ? _w.distanceTo(state.hipsPrev) / dt : Infinity;
  state.hipsPrev.copy(_w);
  state.hipsSeen = true;
  const up = chestUp(char);
  if (!state.seized) {
    const down = up >= DOWN.chestUp && _w.y - state.floorY <= DOWN.hips && speed <= DOWN.speed;
    const last = t >= LENGTH - 0.05;
    if ((down && t >= THROWN + 0.15) || last) {
      state.seized = true;
      // Still in the air as the scene ends (a ledge, a stair): limp until the floor, then the convulsions alone.
      const started = ctx.gore.seizeBody?.(char, down ? SEIZE : { ...SEIZE, skipTonic: true }) ?? false;
      if (started && down) {
        m.seizeAt = t;
        m.seizeChestUp = up;
      }
    }
  } else if (m.seizeAt >= 0) m.seizeMinChestUp = Math.min(m.seizeMinChestUp, up);
}

/** How he lies, read once as the scene ends: his chest up, his head further from the player than his hips. */
function readSettled(api: SceneApi): void {
  const { char } = api;
  const chest = char.bones[HB.chest], hips = char.bones[HB.hips], head = char.bones[HB.head];
  if (!chest || !hips || !head) return;
  hips.updateWorldMatrix(true, false);
  head.updateWorldMatrix(true, false);
  faceDentMetrics.settledChestUp = chestUp(char);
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

  // 1. His body under the keys (the jolt, the catch, the haul, the pop-up), then the eye that hangs off it, and how every
  //    bone of him is moving through the pop-up (for his ragdoll).
  poseVictimOverlay(api, t);
  if (!state.kneeExploded) swingEye(t, dt);
  if (t >= PUNCH && t < KNEE_HIT) state.blood?.advance(ctx.fx, t - PUNCH, t - PUNCH);
  if (t >= KNEE_HIT - 0.06 && !state.thrown && api.enemy.alive) trackMotion(char, dt);

  // The jolt: how far back his chest has gone and how high his hips have risen within 100 ms of the punch.
  if (!state.thrown && api.enemy.alive) {
    const hips = char.bones[HB.hips];
    if (t < PUNCH) {
      state.chestAtPunch = chestBack(api);
      state.hipAtPunchY = hips ? hips.getWorldPosition(_v).y - state.floorY : NaN;
    } else if (Number.isNaN(state.chestAtPunch)) {
      state.chestAtPunch = chestBack(api);
      state.hipAtPunchY = hips ? hips.getWorldPosition(_v).y - state.floorY : NaN;
    }
    if (t >= PUNCH && !Number.isNaN(state.chestAtPunch) && t <= CATCH_L) {
      const back = THREE.MathUtils.radToDeg(chestBack(api) - state.chestAtPunch);
      if (t <= PUNCH + 0.1 + 1e-6) {
        m.joltBackDeg = Math.max(m.joltBackDeg, back);
        if (hips && !Number.isNaN(state.hipAtPunchY)) {
          m.joltHipRiseM = Math.max(m.joltHipRiseM, hips.getWorldPosition(_v).y - state.floorY - state.hipAtPunchY);
        }
      }
      m.tipBackDeg = Math.max(m.tipBackDeg, back);
    }
    // He stays on his feet until the knee.
    if (!state.kneeExploded && t >= WIND && hips) {
      m.hipLowestM = Math.min(m.hipLowestM, hips.getWorldPosition(_v).y - state.floorY);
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
    // 2. Left hand on his collar, found again every frame, from the grab until it lets go as the punch is driven in.
    victimPoint(char, 'collar', undefined, _w);
    api.bodyDir([-0.035, 0.02, 0.06], _v2);
    _w.add(_v2);
    if (t >= GRAB && t <= LET_GO) {
      ctx.viewmodel.toView(_w, _v);
      placeHand(hands, 'L', _v, _palm.set(0.35, 0.1, -0.93).normalize(), _fing.set(0.58, 0.45, -0.68).normalize(), GRAB_COLLAR);
      m.collarHeldUntil = t;
    } else if (t >= PUNCH && Number.isNaN(m.collarGapAtPunchCm)) {
      // As the punch lands: how far the hand that held his collar is from it now.
      palmOf(hands.L.position, hands.L.quaternion, _v2);
      viewToWorld(ctx, _v2, _v);
      m.collarGapAtPunchCm = _v.distanceTo(_w) * 100;
    }

    // 3. Right hand: the top of the wind-up, the straight punch (0.36..0.44 s), and the frame it lands.
    if (t >= WIND && t <= PUNCH + 0.018) {
      // The fist cocked beside the right cheek, on the screen; through the hold it is still going back (1.5 cm) and up.
      const coil = inOut(seg(t, WIND, HOLD_WIND));
      screenPctToView(viewCamera, SCREEN.windR[0] + 2.4 * coil, SCREEN.windR[1] - 2.4 * coil, 0.15 - 0.018 * coil, _v3);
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
      } else {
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
      }
    }

    // 4. The clinch: the left palm to the back of his skull (700-820 ms, on at `CATCH_L`), the right laid over it
    //    (730-880 ms, on at `CLINCH`), and both there, exactly, to the knee.
    if (!state.kneeExploded) {
      if (t >= LUNGE) clinchHand(api, hands, -1, t, LUNGE, CATCH_L);
      if (t >= LUNGE + 0.03) clinchHand(api, hands, 1, t, LUNGE + 0.03, CLINCH);
      if (t >= CLINCH) {
        m.clinchFrames++;
        // Stacked: the right palm further out from his skull than the left, and over it.
        palmOf(hands.L.position, hands.L.quaternion, _v2);
        viewToWorld(ctx, _v2, _v);
        palmOf(hands.R.position, hands.R.quaternion, _v2);
        viewToWorld(ctx, _v2, _w2);
        const under = offSkull(char, _v3.copy(_v));
        const over = offSkull(char, _v3.copy(_w2));
        m.palmStackMinCm = Math.min(m.palmStackMinCm, (over - under) * 100);
        clinchPalmWorld(char, 1, _v3, _n);
        _w2.sub(_v);
        _w2.addScaledVector(_n, -_w2.dot(_n));
        m.palmApartMaxCm = Math.max(m.palmApartMaxCm, _w2.length() * 100);
      }
    } else if (t < KNEE_HIT + 0.14) {
      // His head is gone from under them: each hand leaves from exactly where it was, in place and in turn, and joins
      // its keyed track down and in toward the player's own hips.
      const k = 1 - outCubic(seg(t, KNEE_HIT, KNEE_HIT + 0.09));
      hands.L.position.addScaledVector(state.offL, k);
      hands.R.position.addScaledVector(state.offR, k);
      hands.L.quaternion.slerp(state.qL, k);
      hands.R.quaternion.slerp(state.qR, k);
      hands.L.relief = hands.R.relief = 1 - k;
      state.foreL.setLength(k);
      state.foreR.setLength(k);
    } else {
      hands.L.relief = hands.R.relief = undefined;
      hands.L.forearm = hands.R.forearm = null;
    }
  }

  // His head's speed (the last frame before the knee lands is the one kept).
  if (!state.kneeExploded && t >= KNEE_START) {
    victimPoint(char, 'head', undefined, _w);
    if (state.headSeen && dt > 1e-5) state.headVel.subVectors(_w, state.headPrev).divideScalar(dt);
    state.headPrev.copy(_w);
    state.headSeen = true;
  }

  // 5. The right knee: start (`K0`) rides with the player's body; end (`C`) is fixed from his feet on the knee's first
  //    frame and blends to his live face over the last 32 ms. Drives through 8 cm, stops in the world to 1320, then down.
  if (t >= KNEE_START && t < KNEE_GONE) {
    state.kneeActive = true;
    // Start point K0: eye + 0.20 m flat forward + 0.09 m right - 0.90 m down.
    if (ctx.player?.eye instanceof THREE.Vector3) _k0.copy(ctx.player.eye);
    else ctx.render.camera.getWorldPosition(_k0);
    const yaw = typeof ctx.player?.yaw === 'number'
      ? ctx.player.yaw
      : (ctx.render.camera.getWorldDirection(_fwd), Math.atan2(-_fwd.x, -_fwd.z));
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    _k0.x += -sy * 0.20 + cy * 0.09;
    _k0.y -= 0.90;
    _k0.z += -cy * 0.20 - sy * 0.09;
    if (ctx.viewmodel.toView) ctx.viewmodel.toView(_k0, _v3);
    else _v3.set(0.09, -0.90, -0.20);

    if (!state.kneeExploded) {
      if (!state.kneeStarted) {
        const hs = char.rig.height / 1.85;
        api.bodyDir([-0.019 * hs, 1.194 * hs, 0.42 * hs], state.kneeTargetWorld);
        state.kneeTargetWorld.add(char.root.position);
        m.kneeFirstFrameAt = t;
      }
      const u = clamp((t - KNEE_START) / (KNEE_HIT - KNEE_START));
      // Faster all the way: fastest as it lands.
      const s = Math.pow(u, KNEE_POWER);
      victimFaceWorld(char, _w);
      _w2.lerpVectors(state.kneeTargetWorld, _w, inOut(seg(t, KNEE_HIT - 0.032, KNEE_HIT)));
      _w.lerpVectors(_k0, _w2, s);
      if (ctx.viewmodel.toView) ctx.viewmodel.toView(_w, _v5);
      else _v5.set(0, -0.25, -0.6);
      _v2.set(0, 0, 0);
      ctx.viewmodel.poseExecKnee?.(_v5, _v2, s, true);
      if (_v2.lengthSq() < 1e-6) _v2.copy(_v5);
      viewToWorld(ctx, _v2, _v);
      m.kneeMaxHeightM = Math.max(m.kneeMaxHeightM, _v.y - state.floorY);
      if (!state.kneeStarted) {
        state.kneeStarted = true;
        state.kneeStartWorld.copy(_v);
        state.kneePrevWorld.copy(_v);
        state.kneePrevT = t;
      }
      const kdt = t - state.kneePrevT;
      if (kdt > 0.004) {
        state.kneeVel.subVectors(_v, state.kneePrevWorld).divideScalar(kdt);
        if (!Number.isNaN(state.kneePrevUpMps)) {
          m.kneeMaxUpDropMps = Math.max(m.kneeMaxUpDropMps, state.kneePrevUpMps - state.kneeVel.y);
        }
        state.kneePrevUpMps = state.kneeVel.y;
        const spd = state.kneeVel.length();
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
      else state.kneeHitView.set(0, -0.25, -0.6);
      // Stopped drive peak: 0.05 m up and 0.06 m ahead (view axes on the contact frame), taken to the world.
      _v4.set(state.kneeHitView.x, state.kneeHitView.y + 0.05, state.kneeHitView.z - 0.06);
      viewToWorld(ctx, _v4, state.kneePeakWorld);
      _v2.set(0, 0, 0);
      ctx.viewmodel.poseExecKnee?.(state.kneeHitView, _v2, 1, true);
      if (_v2.lengthSq() < 1e-6) _v2.copy(state.kneeHitView);
      viewToWorld(ctx, _v2, _v);
      m.kneeContactErrCm = _v.distanceTo(state.kneeHitWorld) * 100;
      m.kneeContactHeightM = _v.y - state.floorY;
      m.kneeMaxHeightM = Math.max(m.kneeMaxHeightM, m.kneeContactHeightM);
      const kdt = t - state.kneePrevT;
      if (kdt > 0.004) m.kneeEndSpeed = Math.max(m.kneeEndSpeed, _v.distanceTo(state.kneePrevWorld) / kdt);
      m.kneeTravelM = Math.max(m.kneeTravelM, _v.distanceTo(state.kneeStartWorld));
      m.kneeLegTravelM = Math.max(m.kneeLegTravelM, _v2.distanceTo(_v3));
      // The collision, from the frame before: his head coming down and in, the knee going up and forward, the two closing.
      api.bodyDir([0, 0, -1], _away);
      m.headDownMps = -state.headVel.y;
      m.headTowardMps = -state.headVel.dot(_away);
      m.kneeUpMps = state.kneeVel.y;
      m.kneeForwardMps = state.kneeVel.dot(_away);
      _w.subVectors(state.kneeVel, state.headVel);
      const along = state.kneeVel.lengthSq() > 1e-8 ? _w.dot(_v4.copy(state.kneeVel).normalize()) : 0;
      m.closingMps = along;
    } else if (t < KNEE_PEAK) {
      // Drives through 0.05 m up and 0.06 m ahead (view axes of the contact frame), taken to the world.
      const through = outCubic(seg(t, KNEE_HIT, KNEE_PEAK));
      _w.lerpVectors(state.kneeHitWorld, state.kneePeakWorld, through);
      if (ctx.viewmodel.toView) ctx.viewmodel.toView(_w, _v5);
      else _v5.copy(state.kneeHitView);
      _v2.set(0, 0, 0);
      ctx.viewmodel.poseExecKnee?.(_v5, _v2, 1, true);
      if (_v2.lengthSq() < 1e-6) _v2.copy(_v5);
      viewToWorld(ctx, _v2, _v);
      m.kneeMaxHeightM = Math.max(m.kneeMaxHeightM, _v.y - state.floorY);
    } else if (t < KNEE_STAY) {
      // Still in the world until 1320 ms.
      if (ctx.viewmodel.toView) ctx.viewmodel.toView(state.kneePeakWorld, _v5);
      else _v5.copy(state.kneeHitView);
      _v2.set(0, 0, 0);
      ctx.viewmodel.poseExecKnee?.(_v5, _v2, 1, true);
      if (_v2.lengthSq() < 1e-6) _v2.copy(_v5);
      viewToWorld(ctx, _v2, _v);
      m.kneeMaxHeightM = Math.max(m.kneeMaxHeightM, _v.y - state.floorY);
    } else {
      // Straight back down to 0.14 m under and 0.05 m behind K0, drive 1 -> 0.3.
      const down = inOut(seg(t, KNEE_STAY, KNEE_GONE));
      _w2.set(_k0.x + sy * 0.05, _k0.y - 0.14, _k0.z + cy * 0.05);
      _w.lerpVectors(state.kneePeakWorld, _w2, down);
      if (ctx.viewmodel.toView) ctx.viewmodel.toView(_w, _v5);
      else _v5.copy(state.kneeHitView);
      ctx.viewmodel.poseExecKnee?.(_v5, undefined, 1 - 0.7 * down, true);
    }
  } else if (state.kneeActive) {
    state.kneeActive = false;
    ctx.viewmodel.clearExecLeg?.();
  }

  // 6. The camera's measures (after everything of this frame is placed); then, once his ragdoll has him, the fall, the
  //    seizure when he is down, and how he lies as the scene ends.
  measureCamera(api, t, dt);
  if (state.kneeExploded) state.kneeHitSeen = true;
  if (state.thrown) watchFall(api, t, dt);
  if (!state.settledRead && t >= LENGTH - 0.03) {
    state.settledRead = true;
    readSettled(api);
  }
}

function cleanup(api: SceneApi): void {
  (api.char.anim as { setToeRoll?(enabled: boolean): void })?.setToeRoll?.(true);
  const hands = api.ctx.viewmodel.execHands;
  if (hands) {
    hands.L.relief = hands.R.relief = undefined;
    hands.L.forearm = hands.R.forearm = null;
  }
  if (state.kneeActive) {
    state.kneeActive = false;
    api.ctx.viewmodel.clearExecLeg?.();
  }
  state.danglingEye = null;
  state.blood = null;
}

// ---------------------------------------------------------------------------------------------
// The player's steps and the camera
// ---------------------------------------------------------------------------------------------

const steps: StepKey[] = [
  { t: REST, fwd: 0, right: 0, hold: true },
  { t: GRAB, fwd: -0.04, right: 0 },
  // The weight goes back as the shoulder turns to coil the punch; still going back through the hold.
  { t: WIND, fwd: -0.36, right: 0, hold: true },
  { t: HOLD_WIND, fwd: -0.375, right: 0, hold: true },
  // The body drives the punch and stops dead on it; stays still while he jolts and reels.
  { t: PUNCH, fwd: -0.32, right: 0, hold: 'dead' },
  { t: STEP_GO, fwd: -0.30, right: 0, hold: true },
  // The lunge in after him, and still through the load (880-960).
  { t: CATCH_L, fwd: 0.48, right: 0 },
  { t: CLINCH, fwd: 0.55, right: 0, hold: true },
  { t: DRAG_GO, fwd: 0.55, right: 0, hold: true },
  // The drag-down: the player rips backward, fastest at ~1090, planted at 1150, settles 2 cm on the knee.
  { t: 1.06, fwd: 0.33, right: 0 },
  { t: 1.10, fwd: 0.16, right: 0 },
  { t: 1.15, fwd: 0.00, right: 0, hold: true },
  { t: KNEE_HIT, fwd: -0.02, right: 0, hold: 'dead' },
  // The knee's own foot comes down a step on, after him.
  { t: KNEE_GONE, fwd: 0.42, right: 0, hold: true },
  { t: LENGTH, fwd: 0.42, right: 0, hold: true },
];

/**
 * `pitch` is added to the look; `drop` lowers the eye (negative: raises it); `rise` gives back the lean down to a
 * kneeling man once he is on his feet; `free` lets go of "look at the middle of his head" by that much.
 *
 * To 820 ms the look follows his head, sitting lower on him through the reel so he is seen whole. At 820 ms `free`
 * becomes 1 and stays 1 to the end: the camera holds 16.5 degrees down through the catch, load and first half of the
 * drag (800-1088) so his head slides down the picture; then tilts to 30.2 degrees down (1090-1180) while the eye rises
 * 8 cm onto the ball of the standing foot, showing the knee coming up into his face. After contact it rises to level
 * with the stump (1380), then follows him to the floor (1800) and holds on him as he seizes.
 */
const camera: CamKey[] = [
  { t: REST, yaw: 0, pitch: CAM_PITCH_STAND, drop: 0, rise: 0, free: 0, hold: true },
  { t: GRAB, yaw: 0, pitch: CAM_PITCH_STAND, drop: 0, rise: 0, free: 0 },
  // Turns right with the shoulder and lifts a touch; still for the hold. A kneeling man is on his feet by here.
  { t: WIND, yaw: CAM_YAW_WIND, pitch: CAM_PITCH_STAND + 0.015, drop: -0.012, rise: 1, free: 0, hold: true },
  { t: HOLD_WIND, yaw: CAM_YAW_WIND - 0.017, pitch: CAM_PITCH_STAND + 0.028, drop: -0.023, rise: 1, free: 0, hold: true },
  // Back through the middle with the punch, a hair past it, and down with the weight of it.
  { t: PUNCH, yaw: 0.008, pitch: CAM_PITCH_STAND - 0.015, drop: 0.02, rise: 1, free: 0, hold: 'dead' },
  { t: PUNCH_STAY, yaw: 0, pitch: CAM_PITCH_STAND - 0.005, drop: 0.012, rise: 1, free: 0, hold: true },
  // Reel: the look sits lower on him so he is seen whole; let go at 820 ms (free = 1 to the end).
  { t: 0.68, yaw: 0, pitch: -0.22, drop: 0.01, rise: 1, free: 0 },
  { t: CATCH_L, yaw: 0, pitch: -0.34, drop: 0, rise: 1, free: 1, hold: true },
  { t: CLINCH, yaw: 0, pitch: -0.34, drop: 0.01, rise: 1, free: 1, hold: true },
  // The load: eye sinks to its lowest at 960; look stays still until 1090.
  { t: DRAG_GO, yaw: -0.035, pitch: -0.34, drop: 0.05, rise: 1, free: 1, hold: true },
  { t: 1.09, yaw: -0.035, pitch: -0.34, drop: 0.05, rise: 1, free: 1, hold: true },
  // The tilt: one eased move to 30 degrees down at 1180 while the eye rises onto the ball of the foot.
  { t: 1.18, yaw: 0, pitch: -0.58, drop: -0.01, rise: 1, free: 1, hold: true },
  { t: KNEE_HIT, yaw: 0, pitch: -0.58, drop: -0.03, rise: 1, free: 1, hold: 'dead' },
  // Up with the stump to level (never above), then down onto him on the floor.
  { t: 1.38, yaw: 0, pitch: -0.065, drop: -0.03, rise: 1, free: 1 },
  { t: SETTLED, yaw: 0, pitch: -0.50, drop: 0, rise: 1, free: 1, hold: true },
  { t: DRAW, yaw: 0, pitch: -0.50, drop: 0, rise: 1, free: 1, hold: true },
  { t: LENGTH - 0.04, yaw: 0, pitch: -0.48, drop: 0, rise: 1, free: 1, hold: true },
];

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/**
 * Reused owner bone-spear recordings (`exec_spear_*`, audio/catalog.ts) that anchor the brutal beats of `faceDent`,
 * pitch-shifted and layered so the scene carries the same physical weight without sounding like a copy of `boneSpear`.
 */
export const OWN = {
  grab: 'exec_spear_grab',
  pull: 'exec_spear_pull',
  punch_woosh: 'exec_spear_chop1_woosh',
  punch_impact: 'exec_spear_chop1_impact',
  punch_break: 'exec_spear_upper_break',
  drag_woosh: 'exec_spear_face_woosh',
  knee_woosh: 'exec_spear_chop2_woosh',
  ram_impact: 'exec_spear_ram_impact',
  face_burst: 'exec_spear_face_burst',
  gurgle: 'exec_spear_gurgle',
} as const;

/**
 * Seconds from the start of each trimmed owner file (at its playback pitch in `cues`) to its target moment:
 *   - `grab` (0.054 s at pitch 0.92) / `clinch_grab` (0.045 s at pitch 1.12): snap lands on collar/skull contact.
 *   - `punch_woosh` (0.08 s at pitch 0.88): spent dead on `PUNCH` (0.44 s).
 *   - `pull` (0.24 s at pitch 1.08): hardest yank lands at peak drag-down (1.14 s).
 *   - `drag_woosh` (0.24 s at pitch 1.04) / `knee_woosh` (0.13 s at pitch 0.86): build through drag/knee rise and end dead on `KNEE_HIT` (1.20 s).
 */
export const OWN_LEAD = {
  grab: 0.054,
  clinch_grab: 0.045,
  punch_woosh: 0.08,
  pull: 0.24,
  drag_woosh: 0.24,
  knee_woosh: 0.13,
} as const;

/** When his back slams flat onto the floor at the end of the fall (before the fencing seizure begins). */
export const BODY_LAND = 1.74;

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
    // 1. Collar grab: heavy owner grab timed by OWN_LEAD so its snap lands on GRAB, plus kit rattle, cloth, and fist clamp.
    { t: GRAB - OWN_LEAD.grab, sound: OWN.grab, at: 'collar', volume: 0.92, pitch: 0.92 },
    { t: GRAB, sound: 'ragdoll_gear_rattle', at: 'collar', volume: 0.72, pitch: 0.95 },
    { t: GRAB, sound: 'gear_rustle', at: 'collar', volume: 0.65, pitch: 0.92 },
    { t: GRAB, sound: 'hit_punch', at: 'collar', volume: 0.34, pitch: 0.95 },
    { t: 0.22, sound: 'gear_rustle', at: 'collar', volume: 0.48, pitch: 0.88 },
    // 2. Wind-up and right cross: woosh timed to end dead on PUNCH, then massive face-caving layered impact (second loudest peak).
    { t: PUNCH - OWN_LEAD.punch_woosh, sound: OWN.punch_woosh, at: 'head', volume: 0.95, pitch: 0.88 },
    { t: PUNCH, call: 'punch' },
    { t: PUNCH, sound: OWN.punch_impact, at: 'head', volume: 0.90, pitch: 0.86 },
    { t: PUNCH, sound: OWN.punch_break, at: 'head', volume: 0.74, pitch: 0.90 },
    { t: PUNCH, sound: 'kick_impact', at: 'head', volume: 0.50, pitch: 0.84 },
    { t: PUNCH, sound: 'exec_chop_break', at: 'head', volume: 0.34, pitch: 0.92 },
    { t: PUNCH, sound: 'bone_crack', at: 'head', volume: 0.34, pitch: 0.94 },
    { t: PUNCH, sound: 'wet_squelch', at: 'head', volume: 0.70, pitch: 0.90 },
    { t: PUNCH, kick: [-0.045, 0.012] },
    // 3. Eye bulging/popping and victim reaction: small wet socket pop, choked gasp/grunt, wet slosh, kit rattle, and reel wheeze.
    { t: PUNCH + 0.02, sound: 'exec_head_pop', at: 'head', volume: 0.38, pitch: 1.55 },
    { t: PUNCH + 0.03, sound: 'exec_takedown_gasp', at: 'head', volume: 0.58, pitch: 0.96 },
    { t: PUNCH + 0.04, sound: 'exec_stab_grunt', at: 'head', volume: 0.36, pitch: 1.06 },
    { t: PUNCH + 0.05, sound: 'flesh_slosh', at: 'head', volume: 0.48, pitch: 0.94 },
    { t: PUNCH + 0.05, sound: 'gear_rustle', at: 'sternum', volume: 0.52, pitch: 1.20 },
    { t: PUNCH_STAY, call: 'reel' },
    { t: 0.62, sound: 'exec_takedown_gurgle', at: 'head', volume: 0.34, pitch: 1.15 },
    { t: 0.66, call: 'step' },
    // 4. Clinch grab: owner grab snap + hard palm slaps onto the back of his skull and gear lock.
    { t: CATCH_L - OWN_LEAD.clinch_grab, sound: OWN.grab, at: 'head', volume: 0.56, pitch: 1.12 },
    { t: 0.80, call: 'step' },
    { t: CATCH_L, sound: 'wet_slap', at: 'head', volume: 0.54, pitch: 1.16 },
    { t: CATCH_L, sound: 'hit_punch', at: 'head', volume: 0.30, pitch: 1.24 },
    { t: CLINCH, sound: 'wet_slap', at: 'head', volume: 0.60, pitch: 1.00 },
    { t: CLINCH, sound: 'hit_punch', at: 'head', volume: 0.34, pitch: 1.10 },
    { t: CLINCH, sound: 'gear_rustle', at: 'head', volume: 0.50, pitch: 1.05 },
    // 5. Drag-down and knee rise: violent owner pull timed to peak drag, rising drag woosh, cloth/gear tear, and knee whip ending on KNEE_HIT.
    { t: 1.14 - OWN_LEAD.pull, sound: OWN.pull, at: 'sternum', volume: 0.88, pitch: 1.08 },
    { t: KNEE_HIT - OWN_LEAD.drag_woosh, sound: OWN.drag_woosh, at: 'head', volume: 0.64, pitch: 1.04 },
    { t: DRAG_GO, sound: 'ragdoll_rustle', at: 'sternum', volume: 0.78, pitch: 1.15 },
    { t: DRAG_GO, sound: 'ragdoll_gear_rattle', at: 'sternum', volume: 0.76, pitch: 0.92 },
    { t: DRAG_GO, sound: 'gear_rustle', at: 'sternum', volume: 0.60, pitch: 0.86 },
    { t: 1.00, call: 'step' },
    { t: KNEE_HIT - OWN_LEAD.knee_woosh, sound: OWN.knee_woosh, at: 'head', volume: 0.92, pitch: 0.86 },
    { t: 1.15, call: 'step' },
    // 6. Knee collision and head burst (peak of the scene): skull-crushing impact, explosive burst, sub weight, crunch, gore splatter & gush.
    { t: KNEE_HIT, call: 'knee' },
    { t: KNEE_HIT, sound: OWN.ram_impact, at: 'head', volume: 1.18, pitch: 1.04 },
    { t: KNEE_HIT, sound: OWN.face_burst, at: 'head', volume: 1.20, pitch: 0.92 },
    { t: KNEE_HIT, sound: 'stomp_sub', at: 'head', volume: 1.18, pitch: 0.90 },
    { t: KNEE_HIT, sound: 'stomp_crunch', at: 'head', volume: 1.16, pitch: 0.90 },
    { t: KNEE_HIT, sound: 'exec_skull_through', at: 'head', volume: 0.88, pitch: 0.94 },
    { t: KNEE_HIT, sound: 'head_burst', at: 'head', volume: 0.48, pitch: 1.02 },
    { t: KNEE_HIT, sound: 'skull_fragments', at: 'head', volume: 0.78, pitch: 0.95 },
    { t: KNEE_HIT, kick: [0.05, -0.008] },
    { t: KNEE_HIT + 0.02, sound: 'blood_spray_short', at: 'head', volume: 0.68, pitch: 0.95 },
    { t: KNEE_HIT + 0.02, sound: 'blood_splatter', at: 'head', volume: 0.76, pitch: 0.92 },
    { t: KNEE_HIT + 0.05, sound: 'exec_bleed_gush', at: 'head', volume: 0.72, pitch: 0.96 },
    // 7. Hand-off and player landing step.
    { t: THROWN, call: 'throw' },
    { t: 1.44, call: 'step' },
    // 8. Body hitting the ground with a heavy thud.
    { t: BODY_LAND, sound: 'ragdoll_slam_heavy', at: 'hips', volume: 0.42, pitch: 0.92 },
    { t: BODY_LAND, sound: 'body_fall_concrete', at: 'hips', volume: 0.36, pitch: 0.88 },
    { t: BODY_LAND, sound: 'ragdoll_gear_rattle', at: 'sternum', volume: 0.42, pitch: 0.90 },
    // 9. Seizure: wet dying gurgle from the open stump and convulsion twitch foley.
    { t: 1.84, sound: OWN.gurgle, at: 'head', volume: 0.56, pitch: 0.92 },
    { t: 1.92, sound: 'ragdoll_rustle', at: 'hips', volume: 0.46, pitch: 1.15 },
    { t: 1.92, sound: 'ragdoll_joint_crack', at: 'hips', volume: 0.42, pitch: 1.05 },
    { t: 2.08, sound: 'ragdoll_bump', at: 'hips', volume: 0.42, pitch: 1.10 },
    { t: 2.08, sound: 'blood_dribble', at: 'head', volume: 0.50, pitch: 1.00 },
    { t: 2.22, sound: 'ragdoll_rustle', at: 'hips', volume: 0.40, pitch: 1.22 },
    { t: 2.22, sound: 'ragdoll_joint_crack', at: 'hips', volume: 0.38, pitch: 0.95 },
  ],
  kill: null,
  hooks: { begin, cue, frame, abort: cleanup, end: cleanup },
};

export default scene;
