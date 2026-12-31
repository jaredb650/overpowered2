/**
 * Executions: tap F at a broken or helpless Outpost soldier and kill him by hand in a short first-person scene.
 * docs/notes/executions.md; docs/proposals/executions-build.md (the plan and the scene contract); executions.md (the spec).
 *
 * Owned by `Outpost` beside `Prisoners`, updated right after it, before the men are animated. Each frame:
 *
 *   no scene   the focused man (every 0.1 s: who is in reach, in the state the spec names, with a place to stand) and the
 *              prompt; `meleeHold` answers the weapon system's tap of the key (`offer`, then `begin`)
 *   a scene    on `playerDt`: the player glides to the spot and turns to the framing (the parked body, `carry`, yaw, pitch,
 *              forward and a lowered eye written here), his root, posture and cues from the scene's tracks, the one kill;
 *              then, late (render `beforeDraw`), both cameras' field of view, the hands on him (viewmodels/execution.ts), the
 *              scene's frame hook and the arm solve, after he is posed in the same frame
 *
 * Single player only: no co-op world, no PvP match, and nothing sent. No slow motion and no hit-stop. Clocks: `ctx.time`.
 *
 * The katana's scenes (docs/proposals/katana-executions.md, piece E1): a weapon owns its scenes (`weapons`, pick.ts); the
 * player may be carried (`steps`) and the look let go (`CamKey.free`); a man lying where he fell is left there (`ground`);
 * a kill may be a slice (`KillSpec.slice`); a hand may hold the prop's other grip (`{ grip, socket }`); and the scene's
 * helpers reach the katana in the hands (piece E2) and the katana's gore (piece E3) through optional members, so this
 * builds and runs before either exists. The blade's own numbers (`bladeRoll`, `edgeLead`, ...) are measured each frame
 * into a history and worked out per cut in `readMetrics` (cutMetrics.ts).
 */
import { bladesOut } from '../../bladework';
import * as THREE from 'three';
import { FoursPlayback } from './fours/playback';
import { moveToPose } from '../../movement';
import { landingEye, landingPitch, landingPoint, lean } from './air';
import { CG, type AudioPlayHandle, type CharacterInstance, type CorpseHit, type DamageInfo, type HeadSplit, type PlayerMoveState, type RayHit, type SlashKind } from '../../../core/contracts';
import type { GoreRegion } from '../../../characters/rig';
import type { AirLanding, EnemyInstance, InstinctExec, InstinctHudMarker, InstinctHudState, KillEvent } from '../../../core/gameplay';
import { DevFlags } from '../../../core/devflags';
import { clamp, smoothstep, wrapAngle } from '../../../core/math';
import { HumanoidBone as HB } from '../../../characters/rig';
import { postureShape, type PostureShape } from '../../../characters/animation/postures';
import { palmPoint } from '../../../characters/animation/HumanoidAnimator';
import { MAX_BONES, rigInfo } from '../../../gore/rigInfo';
import { isCrawlingProne } from '../../../weapons/melee/Kick';
import { kickBodyRadius, kickLosMargin } from '../../../weapons/melee/kickData';
import { inView, palmOf, wristFrame, type ExecHands } from '../../../weapons/viewmodels/execution';
import { poseKatana } from '../../../weapons/viewmodels/katanaKit';
import type { Model } from '../../../weapons/viewmodels/kit/model';
import { lookup } from '../../../audio/catalog';
import type { AiWorld } from '../../aiWorld';
import { finishAttack } from '../../brain';
import type { Enemy } from '../../Enemy';
import { COWERS, soldierOf, type Soldier } from '../soldier';
import type { DroppedWeapons } from '../dropped';
import {
  INSTINCT_BYSTANDER_PUSH, INSTINCT_BYSTANDER_RADIUS, INSTINCT_HOMING_MAX_TIME,
  INSTINCT_HOMING_RANGE, INSTINCT_HOMING_SPEED, INSTINCT_HOMING_STOP, INSTINCT_RADIUS,
  instinctLungeSeconds, instinctSegmentDistXZ, pickInstinctTarget, selectInstinctScenes,
  shouldUseShortInstinctScene, type InstinctCandidate,
} from './instinct';
import { InstinctVisuals } from './instinctVisuals';
import { CREATURE_FIT, standIn, type ExecHost } from './creatures';
import { allowedScenes, bodyOffered, isGrounded, pickScene } from './pick';
import { StepMemo, carryPath, findHaulSpot, findRearSpot, findSpot, kickLane, legAt, pathHeight, playerBlocked, diveClear, roomBehind, roomClear, stepPoint, type Placement } from './place';
import { HIST_STRIDE, cutMetrics, fastRun, tipOf, writeRow } from './cutMetrics';
import { bearing, fromApproach, strokeYaw } from './approach';
import { scenesInPlay } from './registry';
import { reward } from './reward';
import { armsFovNow, armsRestFov } from '../../../weapons/adsZoom';
import { bodyTypeOf, isEliteId } from '../elite/plan';
import {
  GLIDE, GLIDE_AIR, GLIDE_TAKEDOWN, ROOT_STILL, SCENE_FOV, bodyDir, cameraAt, freeAt, inWindows, isTakedownId, levelAt, riseAt, segmentAt, smoothAt, smoothSegment, span, stepLegSmooth, stepsAt, topOf,
  victimPoint,
  type Body, type Cue, type ExecId, type ExecScene, type ExecState, type HandKey, type KatanaApi, type KatanaGrip, type KatanaTurn, type KillSpec,
  type PickFacts, type PropId, type SceneApi, type SlicePlane, type Span, type V3, type VictimKey, type VictimPoint,
} from './scene';
import { BODY_OF, TAKEDOWN_PREDICT, canTakedown, execState, inReach, inTakedownReach, isTakedownRear, playerMay, playerMayTakedown, type ManFacts, type PlayerFacts } from './targets';
import { cut, grabbedLine, plated, victimLine, witnessLine } from './voice';

const glideOf = (sc: Pick<ExecScene, 'takedown' | 'air'>): number => (sc.air ? GLIDE_AIR : sc.takedown ? GLIDE_TAKEDOWN : GLIDE);

/** The F part of a prompt, in the red-orange of the spec. */
export const PROMPT_COLOR = '#ff6a3a';
const NO_FIT = { ahead: 0, up: 0 };
/** Seconds between looks for the focused man. */
const LOOK_EVERY = 0.1;
/** The furthest any man's feet/hips are checked (covers Sparta kick reach + body radius + lying ragdoll head offset). */
const LOOK_RANGE = 4.5;
/** Seconds of untouchable after the scene, because the fight is standing round the player. */
const GRACE = 0.5;
/** The gun's holster takes this long: the arms' camera follows the world's from here (no arm of the gun is left on screen). */
const HOLSTERED = 0.18;
/** The same for a man reeled in on the hook, who is there almost at once. */
const HAUL_HANDS = 0.09;
/** How far in front of the player he ends up, metres (scenes/gaff.ts moves his body from there). */
const HAUL_DIST = 0.62;
/** What the player may be doing as he arrives. In the air only just off the floor (`findHaulSpot`). */
const HAUL_FROM: ReadonlySet<PlayerMoveState> = new Set<PlayerMoveState>(['ground', 'crouch', 'slide', 'dash', 'air', 'roll']);
/** The world camera eases back to its own field of view over this long from `drawAt`. */
const FOV_BACK = 0.2;
/**
 * Seconds after the kill the look stays where it was (the shot, his head): from then to the scene's end it eases level, so
 * the player is handed the game back looking ahead, not at the body at their feet.
 */
const LOOK_HOLD = 0.15;
/** How far from where the scene put the player counts as someone else moving them (a teleport): the scene gives way. */
const MOVED_AWAY = 0.25;
/** A lying man's head going away from the player (`keepReach`): how far before the player goes with it, and the most they go, metres. */
const FOLLOW_SLACK = 0.12;
const FOLLOW_MAX = 0.8;
/** Bones whose jumps the metrics watch: head, chest, hips, both hands, both feet. */
const WATCH: readonly number[] = [HB.head, HB.chest, HB.hips, HB.handL, HB.handR, HB.footL, HB.footR];
/** Seconds he blends out of the pose he was in when a scene takes him. */
const START_BLEND = 0.15;
/** The same for a man curled up on the floor, who has furthest to come: up by the time the first hand is on him, and no sooner. */
const COWER_BLEND = 0.24;
/** Metrics: frames watched after the kill for the worst bone speed. */
const AFTER_FRAMES = 5;
/** Metrics: seconds the look is watched after a scene ends (`lookAfter`). */
const LOOK_AFTER = 0.5;
/** Rows of the katana's history: 512 drawn frames, past any scene's 2.1 s at 240 fps. */
const HIST = 512;

export interface ExecMetrics {
  id: ExecId | null;
  body: Body | null;
  length: number;
  killAt: number;
  /** Metres from the stand spot at 0.2 s, and degrees between the look and the framing's aim. */
  standError: number;
  framingError: number;
  contactErrL: number;
  contactErrR: number;
  wristL: number;
  wristR: number;
  /** Least metres from the camera to any of his watched bones, from the start to the end. */
  camNearest: number;
  beginJump: number;
  handoffJump: number;
  speedAfter: number;
  landed: number;
  fovRatio: number;
  armEndSeen: boolean;
  playerDamage: number;
  gunRoll: number;
  muzzleGap: number;
  victimThroughWall: boolean;
  playerThroughWall: boolean;
  kills: number;
  /** Diagnostics: the bone that jumped most at the start, and whether he was on his physics body when it began. */
  beginJumpBone?: number;
  wasPhysical?: boolean;
  /** Seconds measured into the scene, and frames. */
  frames: number;
  // The katana's (katana plan section 9.2). NaN or null where the scene has no katana, no cut or no slice.
  /** Degrees the katana turned about its own length, added up, outside the scene's `turns`; and inside them. */
  bladeRoll: number;
  bladeTurn: number;
  /** Worst degrees between the edge (a flat face, for a `flat` cut) and the way the cutting part moved, in every cut. */
  edgeLead: number;
  /** Per cut: its own worst lead angle (the edge; the flat for `flat`; the point for `thrust`). */
  leads: number[];
  /** Per cut: metres the point travelled away from the cut's end before it, and seconds it stood still at the top. */
  windup: { dist: number; still: number }[];
  /** Per cut: seconds the arc took and metres the point travelled. */
  cutTip: { secs: number; metres: number }[];
  /** Per cut: seconds from its end to the point being still, and seconds it then stayed still. */
  stop: { secs: number; still: number }[];
  /** Worst cm between the left palm and the hilt's socket while the left hand holds it. */
  gripErrL: number;
  /** At a slice: degrees between its plane and the plane the blade moved in; cm from the plane to the cutting part. */
  planeErr: { deg: number; cm: number } | null;
  /** The blood shake: seconds the snap took, metres of line, metres from the player's feet to its start. */
  flick: { snap: number; length: number; fromFeet: number } | null;
  /** Worst cm between where the steps put the player and where the player is. */
  stepErr: number;
  /** Degrees the look turned in the 0.5 s after the scene ended (nobody at the mouse). */
  lookAfter: number;
  /**
   * Seconds of the longest stretch any bone of his trunk (head, chest, hips) stood still (under `STILL_SPEED`: 2 mm in a
   * 1/60 s frame) while he was alive in the scene. A living man held in a pose is never that still for long: over 0.15 s
   * reads as a frozen, glitched body.
   */
  victimStill: number;
  /**
   * While his palms are planted on the floor (posture `fours`, the animator's `plantAt`), alive: worst cm from either palm
   * to the floor under it, and worst cm a palm slid from where it landed. Null if they never were.
   */
  handsPlanted: { gap: number; slide: number } | null;
}

/** Linear and angular velocities for a body that has already landed in the scene. */
const LANDED_MOTION = new Float32Array(MAX_BONES * 6);
const THROW_MOTION = new Float32Array(MAX_BONES * 6);
/** Motionless, for `victimStill`: metres a second (2 mm in a 1/60 s frame, whatever the frame rate). */
export const STILL_SPEED = 0.12;

const blankMetrics = (): ExecMetrics => ({
  id: null, body: null, length: 0, killAt: 0, standError: NaN, framingError: NaN, contactErrL: 0, contactErrR: 0, wristL: 0, wristR: 0,
  camNearest: Infinity, beginJump: NaN, handoffJump: NaN, speedAfter: 0, landed: NaN, fovRatio: 1, armEndSeen: false, playerDamage: 0,
  gunRoll: 0, muzzleGap: NaN, victimThroughWall: false, playerThroughWall: false, kills: 0, frames: 0,
  bladeRoll: NaN, bladeTurn: NaN, edgeLead: NaN, leads: [], windup: [], cutTip: [], stop: [], gripErrL: NaN, planeErr: null, flick: null,
  stepErr: 0, lookAfter: 0, victimStill: 0, handsPlanted: null,
});

/** One scene under way. */
interface Run {
  timedSounds?: { cutAt: number; handle: AudioPlayHandle }[];
  landing?: AirLanding;
  bladeProp: 'katana' | 'claymore';
  fours?: FoursPlayback;
  scene: ExecScene;
  s: Soldier;
  e: Enemy;
  char: CharacterInstance;
  state: ExecState;
  body: Body;
  /** True when the victim is a live physics ragdoll (`goreDown` / `downed`): never snapped upright or overwritten. */
  ragdoll: boolean;
  /** Seconds since the start, on player time; and the frame before's. */
  t: number;
  prev: number;
  /** Player feet at the start and the spot; the look at the start. */
  readonly from: THREE.Vector3;
  readonly spot: THREE.Vector3;
  /** The spot as placed, and how far off a lying man's head may be before the player goes with it (`keepReach`). */
  readonly spot0: THREE.Vector3;
  reach: number;
  yaw0: number;
  pitch0: number;
  /** His feet at the start, where he is put (`victim`), and his yaw at the start. */
  readonly vFrom: THREE.Vector3;
  readonly vAt: THREE.Vector3;
  vYaw0: number;
  /** Facing the player from his spot. */
  vYaw: number;
  /** The furthest back from his spot a `roomBehind` scene may move him, metres (Infinity for any other scene). */
  backRoom: number;
  /** Where the scene last carried the player: anything else moving them ends the scene. */
  readonly carried: THREE.Vector3;
  /** The look at the framing's point on him, as it last was while he lived: after the kill the look no longer follows him. */
  aimYaw: number;
  aimPitch: number;
  /** Fatal blow reached (`killAt` when `ragdollAt > killAt`); reward and voice cut fire once here. */
  fatal: boolean;
  killed: boolean;
  drawn: boolean;
  freed: boolean;
  /** The posture key last laid on him. */
  postureKey: number;
  /** The grenade's kick direction, if there is one. */
  readonly lane: THREE.Vector3;
  hasLane: boolean;
  /** Field of view the world camera had and the arms' camera had at the start. */
  viewFov0: number;
  /** His last cut piece, for the arm. */
  limb: CorpseHit | null;
  holding: boolean;
  /** Health and armour given at the kill. */
  gaveHealth: number;
  gaveArmour: number;
  sinceKill: number;
  /** Ragdoll handoff (kill or live knockdown) already captured for handoffJump/speedAfter metrics. */
  handedOff: boolean;
  /** He was a prisoner when it started (the counts are the damage model's, through `Outpost.onKilled`). */
  wasPrisoner: boolean;
  /** This scene's own hook context: a tail's hooks never reach a newer scene's man. */
  api: Api;
  /** The reward was given (at the kill, or earlier by the scene: `api.reward`). */
  rewarded: boolean;
  /** Let go for good (its end hook run, its man his own again): once, whatever ends it. */
  retired: boolean;
  // The katana's.
  /** The player's yaw at the stand spot: the steps' forward and right. */
  spotYaw: number;
  /** The carried path's floor (place.ts `carryPath`), found at the start: the heights, and where each leg's start. */
  pathY: number[];
  pathLegs: number[];
  /** The last carried spot where the player's capsule was clear: an abort mid-carry lets the player go there. */
  readonly lastClear: THREE.Vector3;
  /** The energy blade was fitted when it started. */
  energy: boolean;
  /** The look as it was last put (aim at him, or let go of it): after the kill it holds here. */
  lookYaw: number;
  lookPitch: number;
  /** The look let go from (`CamKey.free`): the direction it had while `free` was last 0. */
  freeYaw: number;
  freePitch: number;
  /** The turn from there to him while `free` is between 0 and 1, followed frame to frame so it never flips side at the
   *  bearing straight behind (NaN: not in such a blend). */
  freeDelta: number;
  /** The point on him the look aims at, world, as it last was while he lived. */
  readonly aimPoint: THREE.Vector3;
}

const _h = new THREE.Vector3();
const _anchor = new THREE.Vector3();
const _aimPt = new THREE.Vector3();
const _flat = new THREE.Vector3();
const _contact = new THREE.Vector3();

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _palm = new THREE.Vector3();
const _fing = new THREE.Vector3();
const _pa = new THREE.Vector3();
const _pb = new THREE.Vector3();
const _span: Span = { a: -1, b: -1, u: 0 };
const vPull = (k: VictimKey): number => k.pull ?? 0;
const vLift = (k: VictimKey): number => k.lift ?? 0;
const vYaw = (k: VictimKey): number => k.yaw ?? 0;
/** The four keys' anchors a smooth hand is drawn through. */
const _sk = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _sp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _sf = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _span2: Span = { a: -1, b: -1, u: 0 };
const _leg = { leg: 0, frac: 0 };
const _st = new THREE.Vector3();
/** The one ray result the checks write into. */
const _ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
/** Fuses that may burn at once; past it the oldest goes off early. */
const MAX_TAILS = 4;
const _cam = new THREE.Vector3();
const _shape: PostureShape = { ...postureShape('stand') };
const _placement: Placement = { spot: new THREE.Vector3(), victim: new THREE.Vector3(), yaw: 0 };
const _down = new THREE.Vector3(0, -1, 0);
const _floorOrigin = new THREE.Vector3();

/** The lab's row (src/lab/panel.ts): the next executions forced to one kind when it is allowed; null picks as usual. */
export const EXEC_LAB: { force: ExecId | null } = { force: null };

/** The props of stage A, whose twist is `gunRoll` (the katana's is `bladeRoll`). */
const PROP_IDS_ALL = ['pistol', 'knife', 'grenade'] as const;
const _q2 = new THREE.Quaternion();

/** Is `id` a sound the catalog can play? Scenes are checked against it (A18, S16). */
export const isSound = (id: string): boolean => lookup(id) !== undefined;

export class Executions {
  /** Lab: the next execution is this kind when it is allowed. */
  force: ExecId | null = null;
  /** Lab: the registry the system picks from (tests swap in their own scenes); the katana's only with KATANA_EXECUTIONS on. */
  scenes: readonly ExecScene[] = scenesInPlay();
  private focus: Soldier | null = null;
  private focusState: ExecState | null = null;
  private readonly spot: Placement = { spot: new THREE.Vector3(), victim: new THREE.Vector3(), yaw: 0 };
  private readonly laneDir = new THREE.Vector3();
  private hasLane = false;
  private lookAt = 0;
  private lookedFrame = -1;
  private readonly aimRes = { ok: false, dist: 0, cos: 0, flat: 0, margin: 0 };
  private readonly takedownAimRes = { ok: false, dist: 0, cos: 0, flat: 0 };
  private run: Run | null = null;
  /**
   * Scenes in their tail after the player is free (the grenade's fuse): hooks still run. More than one at once when a new
   * execution starts while an earlier fuse burns; each is retired once (`retire`).
   */
  private readonly tails: Run[] = [];
  /** Enemy uids that were the actual target of an execution in this run (distinguishing victim from grenade splash deaths). */
  private readonly victimUids = new Set<number>();
  private readonly recent: ExecId[] = [];
  private unprompt: (() => void) | null = null;
  private prompted = '';
  readonly metrics: ExecMetrics = blankMetrics();
  /** Watched bone positions on the frame before (metrics). */
  private readonly lastBones = WATCH.map(() => new THREE.Vector3());
  private lastBonesOk = false;
  private lastBonesChar: CharacterInstance | null = null;
  private afterLeft = 0;
  /** Per prop: last frame's turn and the twist about its barrel added up since it was first shown (metrics `gunRoll`). */
  private readonly roll = PROP_IDS_ALL.map(() => ({ q: new THREE.Quaternion(), sum: 0, on: false }));
  private readonly allowedBuf: ExecScene[] = [];
  private readonly placeableBuf: ExecScene[] = [];
  private readonly friends: THREE.Vector3[] = [];
  private readonly unsub: (() => void)[] = [];
  /** The man an F hold is for, from its press to its end: the hold never moves to another. */
  private holdOn: Soldier | null = null;
  private holdState: ExecState | null = null;
  /** This frame's answer for the man in focus or held, so many asks in one frame cost one check. */
  private checkedFrame = -1;
  private checkedFor: Soldier | null = null;
  private checkedState: ExecState | null = null;
  private checkedFull = false;
  private checkedOk = false;
  /** The man the prompt marker is on now. */
  private promptedFor: Soldier | null = null;
  /** The last scene run, for `readMetrics`. */
  private last: Run | null = null;
  /** The katana this scene, one row a drawn frame while it is shown (cutMetrics.ts: time, point, cutting part, edge...). */
  private readonly hist = new Float64Array(HIST * HIST_STRIDE);
  private histN = 0;
  /** The katana's turn last frame, and whether it is being watched (shown). Twists add into `bladeOut` or, inside a
   *  scene's `turns`, `bladeIn`. */
  private readonly bladeQ = new THREE.Quaternion();
  private bladeOn = false;
  /** The scene contact's socket and point on him (world) on the last frame before its moment, and that frame's time. */
  private contactRun: Run | null = null;
  private contactT = 0;
  private readonly contactS = new THREE.Vector3();
  private readonly contactV = new THREE.Vector3();
  private bladeOut = 0;
  private bladeIn = 0;
  /** The slice this scene dealt, world, and when (NaN: none). */
  private readonly slicePoint = new THREE.Vector3();
  private readonly sliceNormal = new THREE.Vector3();
  private sliceAt = NaN;
  /** The steps' room checks for recent spots (place.ts): a draw that does not fit costs its test once, not every frame. */
  readonly stepMemo = new StepMemo();
  private memoAt = 0;
  /** After a scene: its last look, and the player seconds left to watch it hold (`lookAfter`). */
  private readonly lookEnd = new THREE.Vector3();
  private lookLeft = 0;

  /** Katana Instinct mode (single-player only): 3D vitals, targeting, HUD markers, and homing execution lunge. */
  private readonly instinctVisuals = new InstinctVisuals();
  private instinctActive = false;
  private instinctCount = 0;
  private instinctTarget: Soldier | null = null;
  private instinctTargetState: ExecState | null = null;
  private instinctHomingTarget: Soldier | null = null;
  private instinctHomingState: ExecState | null = null;
  private instinctHomingShort = false;
  private instinctHomingTime = 0;
  private instinctHomingJustStarted = false;
  private instinctPrevX = 0;
  private instinctPrevZ = 0;
  private readonly instinctShoved = new Set<Soldier>();
  private readonly instinctEntries: {
    s: Soldier | null;
    state: ExecState;
    head: THREE.Vector3;
    chest: THREE.Vector3;
    skull: THREE.Vector3;
    dist: number;
    hasLos: boolean;
  }[] = Array.from({ length: 24 }, () => ({
    s: null,
    state: 'hurt' as ExecState,
    head: new THREE.Vector3(),
    chest: new THREE.Vector3(),
    skull: new THREE.Vector3(),
    dist: 0,
    hasLos: false,
  }));
  private readonly instinctCands: InstinctCandidate<Soldier>[] = [];
  private readonly instinctMarkersPool: { position: THREE.Vector3; targeted: boolean }[] = Array.from({ length: 24 }, () => ({
    position: new THREE.Vector3(),
    targeted: false,
  }));
  private readonly instinctHudState: { active: boolean; hasTarget: boolean; count: number; markers: readonly InstinctHudMarker[] } = {
    active: false,
    hasTarget: false,
    count: 0,
    markers: [],
  };

  /** For the hold on the melee key: set on `ctx.weapons.meleeHold` at init. */
  readonly hold = {
    offer: (): boolean => this.offer(),
    begin: (): boolean => this.begin(),
    press: (): void => this.press(),
    locked: (): boolean => this.locked(),
    slow: (): boolean => this.slow(),
  };

  /** For katana Instinct mode: set on `ctx.weapons.instinctExec` at init. */
  readonly instinct: InstinctExec;

  constructor(readonly w: AiWorld, readonly o: ExecHost) {
    const self = this;
    this.instinct = {
      get active(): boolean { return self.instinctActive; },
      get hasTarget(): boolean { return self.instinctTarget !== null && self.instinctHomingTarget === null; },
      get homing(): boolean { return self.instinctHomingTarget !== null; },
      trigger: (): boolean => self.triggerInstinct(),
    };
  }

  init(): void {
    const { ctx } = this.w;
    (ctx.weapons as { meleeHold?: unknown }).meleeHold = this.hold;
    // Soldiers only: the katana's Instinct and the dive's own scene. Creatures keep the plain dive and the plain head stomp.
    if (!this.o.scenesFor) {
      (ctx.weapons as { instinctExec?: InstinctExec | null }).instinctExec = this.instinct;
      (ctx.weapons as { execOwnsStomp?: boolean }).execOwnsStomp = true;
      ctx.player.airAssassinateExec = landing => this.beginAirAssassinate(landing);
    }
    ctx.render?.beforeDraw?.add(this.late);
    const on = ctx.events.on.bind(ctx.events);
    this.unsub.push(
      on('player:damaged', e => { if (this.run || this.tails.length > 0 || this.w.ctx.time.playerElapsed < this.graceUntil) this.metrics.playerDamage += e.amount; }),
      // A player dead (whatever got through) ends a scene at once: nothing of it may outlive him.
      on('player:died', () => this.abort('death')),
      on('execution:abort', e => this.abort(e.reason)),
      on('game:state', e => { if (e.to === 'gameover' || e.to === 'menu') this.abort('state'); }),
      // A shop or a loadout screen takes the player (a supply pod's E at a wave break, Outpost Defense's terminals).
      on('shop:open', () => this.abort('shop')),
      on('defense:open', () => this.abort('shop')),
      // His death by anything (a scene's own kill, a tail's blast): counted once, rewarded once.
      on('enemy:killed', k => this.onKilled(k.enemy)),
      on('run:start', () => this.reset()),
    );
  }

  /** The game allows executions here and now: single player, the dev switch on. */
  allowed(): boolean {
    const { ctx } = this.w;
    return DevFlags.executions && !ctx.coop?.world && !ctx.pvp?.active && !!ctx.viewmodel?.execHands;
  }

  get active(): boolean {
    return this.run !== null;
  }

  /** True when `enemy` is (or was in this run) the actual execution victim, not a splash casualty. */
  isVictim(enemy: EnemyInstance): boolean {
    if (this.run?.e === enemy) return true;
    for (let i = 0; i < this.tails.length; i++) if (this.tails[i]!.e === enemy) return true;
    return this.victimUids.has(enemy.uid);
  }

  /** True when a non-surrendered execution victim is still alive in the active scene or a burning tail. */
  hasPendingExecWitness(): boolean {
    if (this.run && !this.run.killed && !this.run.s.surrendered) return true;
    for (let i = 0; i < this.tails.length; i++) {
      const t = this.tails[i]!;
      if (!t.killed && !t.s.surrendered) return true;
    }
    return false;
  }

  /** The man a scene is playing on, if one is. */
  get victim(): Soldier | null {
    return this.run?.s ?? null;
  }

  /** Who would be executed now, for the prisoners' prompt (`Prisoners.prompt` joins its part on one line). */
  get focused(): Soldier | null {
    return this.run ? null : this.focus;
  }

  reset(): void {
    if (this.run) this.finish(this.run, true, false);
    // Every burning tail too, with no kill: a reset drops everything.
    for (let i = this.tails.length - 1; i >= 0; i--) this.retire(this.tails[i]!, true);
    this.clearInstinct();
    this.victimUids.clear();
    this.run = null;
    this.focus = null;
    this.focusState = null;
    this.holdOn = null;
    this.holdState = null;
    this.recent.length = 0;
    this.graceUntil = -1;
    this.lookAt = 0;
    this.memoAt = 0;
    this.lookedFrame = -1;
    this.checkedFrame = -1;
    this.clearPrompt();
  }

  // -------------------------------------------------------------------------------------------
  // Who is in focus
  // -------------------------------------------------------------------------------------------

  /** The scenes this body may be given: all of them for a man, a creature's own list (creatures.ts). */
  private scenesOf(s: Soldier): readonly ExecScene[] {
    // A swordsman is a man, whatever body he was spawned from.
    if ((s.e as Enemy).blade || this.run?.s === s) return this.scenes;
    return this.o.scenesFor?.(s.e.id, this.scenes) ?? this.scenes;
  }

  /** Where a creature on its feet carries its head, off a man's (creatures.ts): the stand spot and the eye go with it. */
  private fitOf(e: EnemyInstance, body: Body): { ahead: number; up: number } {
    return (this.o.scenesFor && (body === 'stand' || body === 'back') && CREATURE_FIT[e.id]) || NO_FIT;
  }

  /** Everyone who might be taken: the soldiers, and a swordsman on his knees (overtime/bosses/duel). */
  private candidates(): readonly Soldier[] {
    const own = this.o.soldiers;
    if (bladesOut.n === 0) return own;
    const all = this.withBlades;
    all.length = 0;
    for (const s of own) all.push(s);
    for (const e of this.w.enemies.alive) if (e.blade?.kneeling && e.alive) all.push(standIn(e));
    return all;
  }
  private readonly withBlades: Soldier[] = [];

  /** Safely reads the live head bone world position, or null on minimal test stubs without bones. */
  private headWorldOf(e: EnemyInstance, out: THREE.Vector3): THREE.Vector3 | null {
    if (!e.char?.bones?.[HB.head] || !e.char.rig) return null;
    return victimPoint(e.char, 'head', undefined, out);
  }

  /** Floor-projected live skull anchor for head stomps (falls back to `e.position`). */
  private headAnchor(e: EnemyInstance, out: THREE.Vector3): THREE.Vector3 {
    const head = this.headWorldOf(e, _h);
    if (head) return out.set(head.x, e.position.y, head.z);
    return out.copy(e.position);
  }

  /** True when `at` has solid world floor support within `maxDrop` metres directly below it. */
  private hasFloorSupport(at: THREE.Vector3, maxDrop = 1.3): boolean {
    const physics = this.w.ctx.physics;
    if (!physics?.raycastInto) return true;
    _floorOrigin.set(at.x, at.y + 0.15, at.z);
    if (!physics.raycastInto(_floorOrigin, _down, maxDrop + 0.15, CG.World, _ray)) return false;
    return at.y - _ray.point.y <= maxDrop;
  }

  /** Flat unit forward matching `Kick.computeFlatForward()` (falls back to yaw when looking straight up or down). */
  private flatForward(out: THREE.Vector3): THREE.Vector3 {
    const p = this.w.ctx.player;
    out.set(p.forward.x, 0, p.forward.z);
    if (out.lengthSq() < 1e-6) {
      out.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    } else {
      out.normalize();
    }
    return out;
  }

  /** Line-of-sight block check matching `Kick.blocked()` (`margin = kickLosMargin(radius)`). */
  private kickLosBlocked(eye: THREE.Vector3, target: THREE.Vector3, dist: number, margin: number): boolean {
    if (dist <= margin + 0.05) return false;
    return this.w.ctx.physics.raycastInto(eye, _b.subVectors(target, eye).divideScalar(dist), dist - margin, CG.World, _ray);
  }

  /**
   * Evaluates whether `s` sits inside the basic Sparta kick hitbox (horizontal reach `KICK.reach + radius`, horizontal
   * dot `KICK.minDot` or `KICK.pointBlankDot` inside `KICK.pointBlank + radius`, vertical `KICK.verticalReach`, and the
   * same `contact` point and LOS margin as `Kick.scanKick`). For `floor`/`downed` targets, also accepts the live skull
   * (`HB.head`) so lying bodies whose head is closer than their hips stay easy to stomp. Writes the chosen target point
   * to `outPt` and keeps 3D alignment in `cos` so target-priority scoring favours the enemy closest to the crosshair.
   */
  private aimCheck(s: Soldier, state: ExecState, outPt: THREE.Vector3): { ok: boolean; dist: number; cos: number; flat: number; margin: number } {
    const p = this.w.ctx.player;
    const e = s.e;
    const res = this.aimRes;
    const radius = kickBodyRadius((e as { def?: { radius?: number } }).def?.radius);
    const margin = kickLosMargin(radius);
    const flatFwd = this.flatForward(_flat);

    const extras = e as { downed?: boolean };
    if (extras.downed || isCrawlingProne(e)) {
      _contact.set(e.position.x, e.position.y + 0.45, e.position.z);
    } else {
      _contact.copy(e.center);
    }

    const cdx = _contact.x - p.eye.x;
    const cdy = _contact.y - p.eye.y;
    const cdz = _contact.z - p.eye.z;
    const cHoriz = Math.hypot(cdx, cdz);
    const cFlatDot = cHoriz > 1e-4 ? (cdx * flatFwd.x + cdz * flatFwd.z) / cHoriz : 1;
    const cDist = Math.hypot(cHoriz, cdy);
    let scoreCos = cDist > 1e-4 ? (cdx * p.forward.x + cdy * p.forward.y + cdz * p.forward.z) / cDist : 1;

    const contactOk = inReach(state, cdx, cdy, cdz, cFlatDot, radius);
    let ok = contactOk;
    let dist = cDist;
    let flat = cHoriz;
    outPt.copy(_contact);

    const head = this.headWorldOf(e, _h);
    if (head) {
      const hdx = head.x - p.eye.x;
      const hdy = head.y - p.eye.y;
      const hdz = head.z - p.eye.z;
      const hHoriz = Math.hypot(hdx, hdz);
      const hDist = Math.hypot(hHoriz, hdy);
      const hCos = hDist > 1e-4 ? (hdx * p.forward.x + hdy * p.forward.y + hdz * p.forward.z) / hDist : 1;
      if (hCos > scoreCos) scoreCos = hCos;
      if (state === 'floor' || state === 'downed' || state === 'fours') {
        if (hHoriz < flat) flat = hHoriz;
        if (!contactOk) {
          const hFlatDot = hHoriz > 1e-4 ? (hdx * flatFwd.x + hdz * flatFwd.z) / hHoriz : 1;
          if (inReach(state, hdx, hdy, hdz, hFlatDot, radius)) {
            ok = true;
            dist = hDist;
            outPt.copy(head);
          }
        }
      }
    }

    res.ok = ok;
    res.dist = dist;
    res.cos = scoreCos;
    res.flat = flat;
    res.margin = margin;
    return res;
  }

  /** True when the chosen aim point (or, for grounded targets, the fallback head point) has clear Sparta-kick LOS. */
  private hasKickLos(s: Soldier, state: ExecState, aimPt: THREE.Vector3, dist: number, margin: number): boolean {
    const p = this.w.ctx.player;
    if (!this.kickLosBlocked(p.eye, aimPt, dist, margin)) return true;
    if (state !== 'floor' && state !== 'downed' && state !== 'fours') return false;
    const head = this.headWorldOf(s.e, _h);
    if (!head || head.distanceToSquared(aimPt) < 1e-6) return false;
    const radius = kickBodyRadius((s.e as { def?: { radius?: number } }).def?.radius);
    const flatFwd = this.flatForward(_flat);
    const hdx = head.x - p.eye.x;
    const hdy = head.y - p.eye.y;
    const hdz = head.z - p.eye.z;
    const hHoriz = Math.hypot(hdx, hdz);
    const hFlatDot = hHoriz > 1e-4 ? (hdx * flatFwd.x + hdz * flatFwd.z) / hHoriz : 1;
    if (!inReach(state, hdx, hdy, hdz, hFlatDot, radius)) return false;
    return !this.kickLosBlocked(p.eye, head, Math.hypot(hHoriz, hdy), margin);
  }

  /** World position of the soldier's upper back (chest back offset on live rigs, fallback 1.35 m above feet). */
  private upperBackPoint(e: EnemyInstance, out: THREE.Vector3): THREE.Vector3 {
    if (e.char?.bones?.[HB.chest] && e.char.rig) return victimPoint(e.char, 'back', undefined, out);
    return out.set(e.position.x, e.position.y + 1.35, e.position.z);
  }

  /**
   * Evaluates rear takedown cone (>= 125 deg), height (<= 0.5 m), range (2.0 m standing/walking, 2.4 m running/fleeing
   * with 0.15 s horizontal velocity prediction), and 3D look-at cone toward the soldier's upper back.
   */
  private takedownAimCheck(s: Soldier, outPt: THREE.Vector3): { ok: boolean; dist: number; cos: number; flat: number } {
    const p = this.w.ctx.player;
    const e = s.e;
    this.upperBackPoint(e, outPt);
    _a.subVectors(outPt, p.eye);
    const dist = _a.length();
    const cos = dist > 1e-4 ? _a.dot(p.forward) / dist : 1;
    const dx = e.position.x - p.position.x;
    const dy = e.position.y - p.position.y;
    const dz = e.position.z - p.position.z;
    const vx = e.velocity?.x ?? 0;
    const vz = e.velocity?.z ?? 0;
    const pvel = (p as { velocity?: THREE.Vector3 }).velocity;
    const pvx = pvel?.x ?? 0;
    const pvz = pvel?.z ?? 0;
    _h.set(outPt.x + (vx - pvx) * TAKEDOWN_PREDICT, outPt.y, outPt.z + (vz - pvz) * TAKEDOWN_PREDICT);
    _b.subVectors(_h, p.eye);
    const predDist = _b.length();
    const predCos = predDist > 1e-4 ? _b.dot(p.forward) / predDist : 1;
    const res = this.takedownAimRes;
    res.ok = inTakedownReach(e.yaw, s.fate, dx, dy, dz, cos, vx, vz, pvx, pvz, predCos);
    res.dist = dist;
    res.cos = Math.max(cos, predCos);
    res.flat = Math.hypot(dx, dz);
    return res;
  }

  /** The facts about one man that decide whether he is a target (targets.ts). */
  manFacts(s: Soldier, out: ManFacts = {} as ManFacts): ManFacts {
    const e = s.e as Enemy;
    const gore = this.w.ctx.gore;
    out.alive = e.alive;
    out.id = e.id;
    // Out of composure he is a boss no longer, only a man on one knee.
    const beaten = e.blade?.kneeling === true;
    out.isBoss = e.isBoss && !beaten;
    out.machine = e.machine;
    out.scriptedNpc = e.scriptedNpc === true;
    out.pinned = e.pinned;
    out.carried = e.carried;
    out.burning = e.burning > 0;
    out.nonHostile = e.nonHostile;
    out.headOn = !e.char.severed.has('head');
    const down = gore.downed?.(e.char) ?? null;
    const head = this.headWorldOf(e, _h);
    const headPt = head ?? e.center;
    const isGoreDown = (down !== null && !down.led && !down.standing) || (e.downed === true && down?.standing !== true);
    // A body gore has on its feet on its muscles (`led`) is standing; a knockdown ragdoll must have actually landed
    // (not still falling/thrown off a ledge) and have floor support beneath its own body to qualify as `downed`.
    let groundedRagdoll = false;
    if (isGoreDown) {
      const landed = down !== null
        ? down.landed !== false && (down.groundY === undefined || headPt.y - down.groundY <= 1.25)
        : e.airborne !== true;
      groundedRagdoll = landed && this.hasFloorSupport(headPt, 1.3);
    }
    const isRising = ((e.rising ?? 0) > 0 || gore.rising?.(e.char) === true)
      && (down !== null ? down.landed !== false && (down.groundY === undefined || headPt.y - down.groundY <= 1.25) : e.airborne !== true)
      && this.hasFloorSupport(headPt, 1.35);
    out.goreDown = isGoreDown && groundedRagdoll;
    out.rising = isRising;
    out.recovery = !isGoreDown && !e.physical ? e.char.anim?.recoveryPose : null;
    // Outside a landed ragdoll, `e.airborne` always rejects the target (never allow airborne `hurt`/`floor`/etc.).
    out.airborne = isGoreDown ? !groundedRagdoll : e.airborne === true;
    out.healthFrac = e.maxHealth > 0 ? e.health / e.maxHealth : 1;
    const now = this.w.now;
    const concussed = typeof s.injuries.concussed === 'function'
      ? s.injuries.concussed(now)
      : (now < (s.injuries.concussedUntil ?? 0) || now < (s.injuries.ringingUntil ?? 0));
    const animDazed = ((e.char.anim as { dazed?: number } | undefined)?.dazed ?? 0) > 0;
    const directDazed = ((e as unknown as { dazed?: number }).dazed ?? 0) > 0;
    out.dazed = concussed || animDazed || directDazed;
    const risingSec = e.rising ?? 0;
    out.stagger = Math.max(0, (e.stagger ?? 0) - risingSec);
    out.injured = (s.injuries.condition !== undefined && s.injuries.condition !== 'healthy') || (s.injuries.count ?? 0) > 0;
    out.limbLost = (e.char.severed?.size ?? 0) > 0;
    out.surrendered = s.surrendered;
    out.fate = s.fate;
    out.released = s.released;
    out.cuffed = s.cuffed;
    out.collared = s.collared;
    // Down and covering his head he is cowering wherever he does it: behind his wall too, where his nerve has only gone for now.
    out.corner = beaten || COWERS.includes(s.posture) ? 'cower' : s.corner;
    out.fake = s.fake;
    out.mortal = s.injuries.condition === 'mortal';
    // Never let an airborne gore-owned ragdoll fall through to scripted `floor`.
    out.floored = !isGoreDown && s.injuries.floored;
    out.crawlingProne = !isGoreDown && isCrawlingProne(e);
    out.morale = s.state;
    out.attacking = e.attack !== null;
    out.executing = s.executing !== null;
    return out;
  }

  private readonly facts = {} as ManFacts;

  /** The player may start one now (targets.ts `playerMay` / `playerMayTakedown`). */
  private playerFree(forTakedown = false): boolean {
    const p = this.w.ctx.player;
    const f = this.pfacts;
    f.alive = p.alive;
    f.state = p.state;
    f.parked = p.parked;
    // A grenade cooking in the hand: no execution is offered or started (the hand is not free).
    f.blocked = !this.allowed() || this.w.ctx.weapons.grenadeCooking === true;
    return forTakedown ? playerMayTakedown(f) : playerMay(f);
  }
  private readonly pfacts: PlayerFacts = { alive: true, state: 'ground', parked: false, blocked: false };

  /**
   * Is `s` a target for the player in the state `state` right now: the player free, he still in that state and offered, in
   * reach and in the 3D look-at cone, his body/head/upper-back in clear sight; and with `full` a place to stand found again too. One answer a frame.
   */
  check(s: Soldier, state: ExecState, full: boolean): boolean {
    const frame = this.w.ctx.time.frame;
    if (this.checkedFrame === frame && this.checkedFor === s && this.checkedState === state && (this.checkedFull || !full)) return this.checkedOk;
    const { ctx } = this.w;
    const facts = this.manFacts(s, this.facts);
    const isTakedown = state === 'takedown';
    const eligible = isTakedown ? canTakedown(facts) : execState(facts) === state;
    let ok = this.playerFree(isTakedown) && eligible && bodyOffered(this.scenesOf(s), BODY_OF[state], ctx.weapons.current);
    if (ok) {
      const p = ctx.player;
      if (isTakedown) {
        const aim = this.takedownAimCheck(s, _aimPt);
        ok = aim.ok && !(aim.dist > 1e-3 && ctx.physics.raycastInto(p.eye, _b.subVectors(_aimPt, p.eye).divideScalar(aim.dist), aim.dist - 0.05, CG.World, _ray));
      } else {
        const aim = this.aimCheck(s, state, _aimPt);
        ok = aim.ok && this.hasKickLos(s, state, _aimPt, aim.dist, aim.margin);
      }
      if (ok && full) ok = this.place(s, state, false);
    }
    this.rememberCheck(s, state, full, ok);
    return ok;
  }

  private rememberCheck(s: Soldier, state: ExecState, full: boolean, ok: boolean): void {
    this.checkedFrame = this.w.ctx.time.frame;
    this.checkedFor = s;
    this.checkedState = state;
    this.checkedFull = full;
    this.checkedOk = ok;
  }

  private look(): void {
    const { ctx } = this.w;
    const p = ctx.player;
    this.lookedFrame = ctx.time.frame;
    this.focus = null;
    this.focusState = null;
    const canNormal = this.playerFree(false);
    const canStealthTakedown = this.playerFree(true);
    if (!canNormal && !canStealthTakedown) return;
    let best: Soldier | null = null;
    let bestState: ExecState | null = null;
    let lastTried: Soldier | null = null;
    let bestScore = -Infinity;
    const takedownOffered = canStealthTakedown && bodyOffered(this.scenes, 'back', ctx.weapons.current);
    for (const s of this.candidates()) {
      const e = s.e;
      const dx = e.position.x - p.position.x;
      const dz = e.position.z - p.position.z;
      if (dx * dx + dz * dz > LOOK_RANGE * LOOK_RANGE) continue;
      const facts = this.manFacts(s, this.facts);
      let pickedState: ExecState | null = null;
      let pickedAim: { ok: boolean; dist: number; cos: number; flat: number } | null = null;
      // Priority: rear takedown beats normal standing execution when behind a standing target;
      // surrendered, cowering, floor, and downed targets are excluded from `canTakedown` so they keep normal executions.
      if (takedownOffered && canTakedown(facts)) {
        const tAim = this.takedownAimCheck(s, _aimPt);
        if (tAim.ok) {
          const tScore = tAim.cos * 4 - tAim.flat;
          if (tScore > bestScore) {
            const blockedLos = tAim.dist > 1e-3 && ctx.physics.raycastInto(p.eye, _b.subVectors(_aimPt, p.eye).divideScalar(tAim.dist), tAim.dist - 0.05, CG.World, _ray);
            if (!blockedLos) {
              lastTried = s;
              if (this.place(s, 'takedown')) {
                pickedState = 'takedown';
                pickedAim = tAim;
              }
            }
          }
        }
      }
      if (!pickedState && canNormal) {
        const state = execState(facts);
        if (!state) continue;
        if (!bodyOffered(this.scenesOf(s), BODY_OF[state], ctx.weapons.current)) continue;
        const aim = this.aimCheck(s, state, _aimPt);
        if (!aim.ok) continue;
        const score = aim.cos * 4 - aim.flat;
        if (score <= bestScore) continue;
        if (!this.hasKickLos(s, state, _aimPt, aim.dist, aim.margin)) continue;
        lastTried = s;
        if (!this.place(s, state)) continue;
        pickedState = state;
        pickedAim = aim;
      }
      if (!pickedState || !pickedAim) continue;
      const score = pickedAim.cos * 4 - pickedAim.flat;
      if (score <= bestScore) continue;
      best = s;
      bestState = pickedState;
      bestScore = score;
    }
    if (best && bestState) {
      // Only a later candidate can have overwritten the winning spot and lane.
      if (lastTried !== best) this.place(best, bestState);
      this.focus = best;
      this.focusState = bestState;
      // The scan already did the full check. Reuse it for this frame's prompt.
      this.rememberCheck(best, bestState, true, true);
      // His shaders as the scene's occluder pass draws them, compiled before F (Renderer.warmViewOccluder).
      this.w.ctx.render.warmViewOccluder?.(best.e.char.root);
    }
  }

  /** Placement for one specific scene on `s` in `state` (its exact framing distance and body-vs-head anchor). */
  private placeFor(s: Soldier, state: ExecState, sc: ExecScene, out: Placement): boolean {
    const body = BODY_OF[state];
    const f = sc.framing[body];
    if (!f) return false;
    const { ctx } = this.w;
    if (body === 'back' || sc.takedown || sc.behind) {
      // Behind a man lying down, the distance is to his feet end: his legs are as long as he is tall.
      const dist = (sc.behind ? f.dist * ((s.e.char?.rig?.height ?? 1.85) / 1.85) : f.dist) - this.fitOf(s.e, body).ahead;
      return findRearSpot(ctx.physics, s.e.position, s.e.yaw, ctx.player.position, dist, f.side ?? 0, out, sc.steps, this.stepMemo.test)
        && (!sc.room || roomClear(ctx.physics, out.spot, out.yaw, sc.room));
    }
    if (sc.ground || state === 'downed') {
      // A man lying where he fell (`ground`: the stomp at his head, the stab at his chest) and every physics ragdoll: the
      // player stands beside the scene's point on him, and he is never slid.
      return findSpot(ctx.physics, this.groundAnchor(s.e, sc.ground?.anchor ?? 'head', _anchor), ctx.player.position, f.dist, out, false, sc.steps, this.stepMemo.test, this.crownWay(s.e, sc.crown));
    }
    return findSpot(ctx.physics, s.e.position, ctx.player.position, f.dist + this.fitOf(s.e, body).ahead, out, true, sc.steps, this.stepMemo.test);
  }

  /** The bearing from his head to stand at, so that his crown already points about `crown` degrees right of the way the player looks. */
  private crownWay(e: EnemyInstance, crown: number | undefined): number | undefined {
    const bones = e.char?.bones;
    if (crown === undefined || !bones?.[HB.head] || !bones[HB.hips]) return undefined;
    _a.setFromMatrixPosition(bones[HB.head]!.matrixWorld).sub(_b.setFromMatrixPosition(bones[HB.hips]!.matrixWorld));
    if (_a.x * _a.x + _a.z * _a.z < 0.04) return undefined;
    return Math.atan2(_a.x, _a.z) + (crown * Math.PI) / 180 - Math.PI;
  }

  /** The floor projection of a point on a man lying down (the head's is the stomp's), falling back to his feet. */
  private groundAnchor(e: EnemyInstance, p: VictimPoint, out: THREE.Vector3): THREE.Vector3 {
    if (p === 'head') return this.headAnchor(e, out);
    if (!e.char?.bones?.[HB.chest] || !e.char.rig) return out.copy(e.position);
    victimPoint(e.char, p, undefined, out);
    out.y = e.position.y;
    return out;
  }

  /**
   * Verifies that at least one actually allowed scene passes its own real placement (`placeFor`), writing the first
   * fitting spot to `this.spot`, and computes the kick lane when `lane` is true.
   */
  private place(s: Soldier, state: ExecState, lane = true): boolean {
    const { ctx } = this.w;
    const savedLane = this.hasLane;
    // Optimistically allow lane-gated scenes (grenade) before measuring the real kick lane when `lane` is true.
    if (lane) this.hasLane = true;
    const facts = this.pickFacts(s, state);
    if (lane) this.hasLane = savedLane;
    const allowed = allowedScenes(this.scenesOf(s), facts, this.allowedBuf);
    const placeable = this.placeableBuf;
    placeable.length = 0;
    let first = true;
    for (const sc of allowed) {
      if (!this.placeFor(s, state, sc, _placement)) continue;
      if (first) {
        this.spot.spot.copy(_placement.spot);
        this.spot.victim.copy(_placement.victim);
        this.spot.yaw = _placement.yaw;
        first = false;
      }
      placeable.push(sc);
    }
    if (placeable.length === 0) return false;
    // The kick lane (a sweep) only where a scene is about to be picked: the look and the start, not every frame's check.
    if (!lane) return true;
    const friends = this.friends;
    friends.length = 0;
    for (const o of this.o.soldiers) if (o !== s && o.fighting && o.e.alive) friends.push(o.e.center);
    this.hasLane = kickLane(ctx.physics, this.spot.victim, this.spot.spot, s.e.def.chest, friends, this.laneDir);
    if (this.hasLane) return true;
    // Re-check against the real `hasLane` (e.g. if only `grenade` fit placement, a blocked lane leaves no playable scene).
    const realFacts = this.pickFacts(s, state);
    return placeable.some(sc => !sc.allowed || sc.allowed(realFacts));
  }

  /** A hold under way on the weapon system's side (from its press to its end). */
  private get holding(): boolean {
    return this.holdOn !== null && (this.w.ctx.weapons.meleeHeld ?? -1) >= 0;
  }

  private offer(): boolean {
    if (this.run || !this.allowed()) return false;
    // A hold is for the man it started on, checked whole every frame: reach, the cone, sight of him, a place to stand.
    if (this.holding) return this.check(this.holdOn!, this.holdState!, true);
    // Refresh once on the press frame so a quick turn, step, or fresh wound inside LOOK_EVERY never falls through to a kick.
    if (this.lookedFrame !== this.w.ctx.time.frame) {
      this.lookAt = this.w.now + LOOK_EVERY;
      this.look();
    }
    if (!this.focus || !this.focusState) return false;
    return this.check(this.focus, this.focusState, true);
  }

  /** The press that starts a hold: it is for the man in focus now. */
  private press(): void {
    this.holdOn = this.focus;
    this.holdState = this.focusState;
  }

  /** The man in focus is an Elite on the floor: the key is held for him, not tapped. */
  private slow(): boolean {
    const s = this.holdOn ?? this.focus;
    const state = this.holdOn ? this.holdState : this.focusState;
    return s !== null && state !== null && isEliteId(s.e.id) && isGrounded(BODY_OF[state]);
  }

  /** The weapon takes no input while a scene runs. Normal input comes back at release; the grace after is damage only. */
  private locked(): boolean {
    return this.run !== null;
  }

  /** The F part of a prompt, or null. Prisoners join it onto theirs. */
  promptPart(s: Soldier): string | null {
    if (this.run || this.focus !== s) return null;
    const key = this.w.ctx.input.labelFor?.('melee') ?? 'F';
    if (key !== this.promptKey) {
      this.promptKey = key;
      this.promptText = `[${key}] Execute`;
      this.takedownPromptText = `Tap [${key}] to take down`;
      this.holdPromptText = `Hold [${key}] to execute`;
    }
    if (this.slow()) return this.holdPromptText;
    return this.focusState === 'takedown' ? this.takedownPromptText : this.promptText;
  }
  private promptKey = '';
  private promptText = '';
  private takedownPromptText = '';
  private holdPromptText = '';

  private prompt(): void {
    const s = this.focus;
    // Suppress our standalone prompt only when Prisoners' own `E` prompt is on THIS exact surrendered soldier.
    if (!s || (s.surrendered && s.fate === 'surrender' && this.o.captives?.promptTarget?.() === s)) {
      this.clearPrompt();
      return;
    }
    const text = this.promptPart(s);
    if (!text) {
      this.clearPrompt();
      return;
    }
    if (text === this.prompted && this.promptedFor === s && this.unprompt) return;
    this.clearPrompt();
    this.prompted = text;
    this.promptedFor = s;
    this.unprompt = this.w.ctx.hud.follow(s.e.center, text, PROMPT_COLOR);
  }

  private clearPrompt(): void {
    this.unprompt?.();
    this.unprompt = null;
    this.prompted = '';
    this.promptedFor = null;
  }

  // -------------------------------------------------------------------------------------------
  // The frame
  // -------------------------------------------------------------------------------------------

  update(): void {
    const { ctx, now } = this.w;
    const dt = ctx.time.playerDt;
    // The steps' room checks are asked afresh every half second (a door opened, a crate blown away).
    if (now >= this.memoAt) {
      this.memoAt = now + 0.5;
      this.stepMemo.epoch++;
    }
    for (let i = this.tails.length - 1; i >= 0; i--) this.stepTail(this.tails[i]!, dt);
    if (this.lookLeft > 0 && !this.run) {
      // The look after a scene: it must not move on its own (a yaw wrapped wrong would spin it).
      this.lookLeft -= dt;
      const c = clamp(ctx.player.forward.dot(this.lookEnd), -1, 1);
      this.metrics.lookAfter = Math.max(this.metrics.lookAfter, THREE.MathUtils.radToDeg(Math.acos(c)));
    }
    const run = this.run;
    if (run) {
      if (this.instinctActive || this.instinctHomingTarget) this.clearInstinct();
      this.step(run, dt);
      return;
    }
    if (!this.allowed()) {
      this.clearInstinct();
      this.focus = null;
      this.holdOn = null;
      this.clearPrompt();
      return;
    }
    if (!this.o.scenesFor) this.updateInstinct(dt);
    if (this.run) return;
    if (this.holding) {
      // The hold's own man, checked whole each frame; gone, the hold ends with no kick (the weapon reads `offer`).
      this.focus = this.check(this.holdOn!, this.holdState!, true) ? this.holdOn : null;
      this.focusState = this.focus ? this.holdState : null;
    } else {
      this.holdOn = null;
      if (now >= this.lookAt) {
        this.lookAt = now + LOOK_EVERY;
        this.look();
      }
      // Between looks: turned away, out of reach, out of sight, no place to stand or a grenade cooking drops him at once,
      // prompt and all. Re-scan immediately so state flips (e.g. hurt/panic -> surrendered) keep focus with no flicker.
      if (this.focus && this.focusState && !this.check(this.focus, this.focusState, true)) {
        this.focus = null;
        this.focusState = null;
        this.lookAt = now + LOOK_EVERY;
        this.look();
      }
    }
    if (this.instinctActive) this.clearPrompt();
    else this.prompt();
  }

  /** Starts the scene on the focused man (instant tap-F finisher). */
  begin(force: ExecId | null = this.force ?? EXEC_LAB.force): boolean {
    const s = this.holdOn ?? this.focus;
    const state = this.holdOn ? this.holdState : this.focusState;
    this.holdOn = null;
    this.holdState = null;
    if (!s || !state || this.run || !this.check(s, state, true)) return false;
    // The spot again, with the grenade's kick lane, for the pick.
    if (!this.place(s, state, true)) return false;
    const facts = this.pickFacts(s, state);
    const allowed = allowedScenes(this.scenesOf(s), facts, this.allowedBuf);
    const placeable = this.placeableBuf;
    placeable.length = 0;
    for (const sc of allowed) {
      if (this.placeFor(s, state, sc, _placement)) placeable.push(sc);
    }
    // If a specific scene was forced and is allowed on this body, do not silently fall back when its placement is blocked.
    if (force && allowed.some(sc => sc.id === force) && !placeable.some(sc => sc.id === force)) return false;
    const scene = pickScene(placeable, facts, this.recent, force);
    if (!scene || !this.placeFor(s, state, scene, _placement)) return false;
    this.start(s, state, scene, _placement);
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Katana Instinct (single-player only)
  // -------------------------------------------------------------------------------------------

  private clearInstinct(): void {
    const wasOn = this.instinctActive || this.instinctHomingTarget !== null;
    this.instinctActive = false;
    this.instinctCount = 0;
    this.instinctTarget = null;
    this.instinctTargetState = null;
    this.instinctHomingTarget = null;
    this.instinctHomingState = null;
    this.instinctHomingShort = false;
    this.instinctHomingTime = 0;
    this.instinctHomingJustStarted = false;
    this.instinctShoved.clear();
    this.instinctVisuals.hide();
    if (wasOn) this.w.ctx.hud.setInstinct?.(null);
  }

  private hasInstinctLos(eye: THREE.Vector3, target: THREE.Vector3): boolean {
    const physics = this.w.ctx.physics;
    if (!physics?.raycastInto) return true;
    const dist = _b.subVectors(target, eye).length();
    if (dist <= 0.35) return true;
    return !physics.raycastInto(eye, _b.divideScalar(dist), dist - 0.25, CG.World, _ray);
  }

  private updateInstinct(dt: number): void {
    const { ctx } = this.w;
    const p = ctx.player;
    const w = ctx.weapons;

    if (this.instinctHomingTarget) {
      this.stepInstinctHoming(dt);
      if (this.run) return;
    }

    const active = !this.run
      && p.alive
      && !p.parked
      && w.grenadeCooking !== true
      && w.current === 'sword'
      && w.katanaDrawn === true
      && (w.guarding === true || this.instinctHomingTarget !== null);

    if (!active) {
      this.clearInstinct();
      return;
    }

    this.instinctActive = true;
    const radiusSq = INSTINCT_RADIUS * INSTINCT_RADIUS;
    let count = 0;
    this.instinctCands.length = 0;

    for (const s of this.candidates()) {
      const e = s.e;
      if (!e.alive) continue;
      const dx = e.position.x - p.position.x;
      const dz = e.position.z - p.position.z;
      const dy = e.position.y - p.position.y;
      if (dx * dx + dz * dz > radiusSq || Math.abs(dy) > 8) continue;

      const facts = this.manFacts(s, this.facts);
      const state = execState(facts);
      if (!state) continue;
      if (!bodyOffered(this.scenes, BODY_OF[state], 'sword')) continue;
      if (count >= this.instinctEntries.length) break;

      const entry = this.instinctEntries[count++]!;
      entry.s = s;
      entry.state = state;

      const head = this.headWorldOf(e, entry.head);
      if (!head) entry.head.set(e.position.x, e.position.y + 1.62, e.position.z);
      if (e.char?.bones?.[HB.chest] && e.char.rig) {
        victimPoint(e.char, 'sternum', undefined, entry.chest);
      } else {
        entry.chest.copy(e.center);
      }
      entry.skull.set(entry.head.x, entry.head.y + 0.34, entry.head.z);
      entry.dist = p.eye.distanceTo(entry.chest);
      entry.hasLos = this.hasInstinctLos(p.eye, entry.chest) || this.hasInstinctLos(p.eye, entry.head);

      this.instinctCands.push({
        item: s,
        point: entry.chest,
        dist: entry.dist,
        hasLos: entry.hasLos,
      });
    }

    const target = this.instinctHomingTarget
      ?? pickInstinctTarget(p.eye, p.forward, this.instinctCands, INSTINCT_HOMING_RANGE);
    let targetState: ExecState | null = null;

    this.instinctVisuals.attach(ctx.render?.scene);
    this.instinctVisuals.begin();
    const t = this.w.now;

    for (let i = 0; i < count; i++) {
      const entry = this.instinctEntries[i]!;
      const s = entry.s!;
      const isTarget = s === target;
      if (isTarget) targetState = entry.state;
      this.instinctVisuals.place(entry.head, entry.chest, s.e.yaw, isTarget, t, (s.e.uid * 0.37) % 1);

      const m = this.instinctMarkersPool[i]!;
      m.position.copy(entry.skull);
      m.targeted = isTarget;
    }
    this.instinctVisuals.end();

    this.instinctCount = count;
    this.instinctTarget = target;
    this.instinctTargetState = targetState;
    this.instinctHudState.active = true;
    this.instinctHudState.hasTarget = target !== null && this.instinctHomingTarget === null;
    this.instinctHudState.count = count;
    this.instinctHudState.markers = this.instinctMarkersPool;
    ctx.hud.setInstinct?.(this.instinctHudState);
  }

  private triggerInstinct(): boolean {
    const target = this.instinctTarget;
    const state = this.instinctTargetState;
    const { ctx } = this.w;
    if (!target || !state || this.run || this.instinctHomingTarget || !this.allowed()) return false;
    if (!ctx.player.alive || ctx.player.parked || !target.e.alive) return false;

    const p = ctx.player;
    const dx = target.e.position.x - p.position.x;
    const dz = target.e.position.z - p.position.z;
    const horiz = Math.hypot(dx, dz);
    const shortOnly = shouldUseShortInstinctScene(this.instinctCount);

    ctx.audio.play('judge_fan_lock', { pitch: 1.08, volume: 0.9 });

    // Already within execution arrival range: launch immediately without redundant lunge frames.
    if (horiz <= INSTINCT_HOMING_STOP) {
      return this.beginInstinct(target, state, shortOnly);
    }

    ctx.audio.play('katana_dash', { pitch: 1.05, volume: 0.85 });
    this.instinctHomingTarget = target;
    this.instinctHomingState = state;
    this.instinctHomingShort = shortOnly;
    this.instinctHomingTime = 0;
    this.instinctHomingJustStarted = true;
    this.instinctPrevX = p.position.x;
    this.instinctPrevZ = p.position.z;
    this.instinctShoved.clear();
    // Exact duration + zero exit velocity keeps the 48 m/s lunge from overshooting past the target on slow frames.
    p.kickLunge?.(dx, dz, INSTINCT_HOMING_SPEED, instinctLungeSeconds(horiz, INSTINCT_HOMING_MAX_TIME), 0);
    return true;
  }

  private stepInstinctHoming(dt: number): void {
    const target = this.instinctHomingTarget;
    const fallbackState = this.instinctHomingState;
    const { ctx } = this.w;
    const p = ctx.player;
    if (!target || !fallbackState || !target.e.alive || !p.alive || p.parked || ctx.weapons.current !== 'sword') {
      this.instinctHomingTarget = null;
      this.instinctHomingState = null;
      this.instinctHomingJustStarted = false;
      return;
    }

    // `triggerInstinct` runs inside Weapons before Enemies on the trigger frame, after Player already stepped.
    // Let the first physics step move before counting elapsed time or testing arrival.
    if (this.instinctHomingJustStarted) {
      this.instinctHomingJustStarted = false;
      return;
    }

    this.instinctHomingTime += dt;
    const prevX = this.instinctPrevX;
    const prevZ = this.instinctPrevZ;
    const px = p.position.x;
    const pz = p.position.z;
    this.instinctPrevX = px;
    this.instinctPrevZ = pz;

    const tx = target.e.position.x;
    const tz = target.e.position.z;
    const dx = tx - px;
    const dz = tz - pz;
    const horiz = Math.hypot(dx, dz);

    const stepX = px - prevX;
    const stepZ = pz - prevZ;
    const stepLen = Math.hypot(stepX, stepZ);
    const fx = stepLen > 1e-4 ? stepX / stepLen : horiz > 1e-4 ? dx / horiz : 1;
    const fz = stepLen > 1e-4 ? stepZ / stepLen : horiz > 1e-4 ? dz / horiz : 0;

    // Push aside any bystanders along the swept homing segment laterally (no damage, no cuts).
    if (stepLen > 1e-4 || horiz > 1e-4) {
      for (const o of this.o.soldiers) {
        if (o === target || !o.e.alive) continue;
        const bDist = instinctSegmentDistXZ(o.e.position.x, o.e.position.z, prevX, prevZ, px, pz);
        if (bDist >= INSTINCT_BYSTANDER_RADIUS) continue;
        // Cross product relative to the lunge line determines which side the bystander stands on.
        const bx = o.e.position.x - prevX;
        const bz = o.e.position.z - prevZ;
        const sideSign = fx * bz - fz * bx >= 0 ? 1 : -1;
        const sx = -fz * sideSign;
        const sz = fx * sideSign;
        const oe = o.e as Enemy;
        oe.push.x += sx * INSTINCT_BYSTANDER_PUSH;
        oe.push.z += sz * INSTINCT_BYSTANDER_PUSH;
        if (!this.instinctShoved.has(o)) {
          this.instinctShoved.add(o);
          oe.stagger = Math.max(oe.stagger ?? 0, 0.35);
          ctx.audio.play('gear_rustle', { position: oe.center, volume: 0.5 });
        }
      }
    }

    const segDist = instinctSegmentDistXZ(tx, tz, prevX, prevZ, px, pz);
    if (horiz <= INSTINCT_HOMING_STOP || segDist <= INSTINCT_HOMING_STOP || this.instinctHomingTime >= INSTINCT_HOMING_MAX_TIME) {
      const shortOnly = this.instinctHomingShort;
      this.instinctHomingTarget = null;
      this.instinctHomingState = null;
      this.instinctHomingJustStarted = false;
      this.instinctShoved.clear();
      p.kickLunge?.(fx, fz, 0, 0, 0);
      if (horiz <= INSTINCT_HOMING_STOP + 1.0 || segDist <= INSTINCT_HOMING_STOP) {
        this.beginInstinct(target, fallbackState, shortOnly);
      }
      return;
    }

    p.kickLunge?.(dx, dz, INSTINCT_HOMING_SPEED, instinctLungeSeconds(horiz, INSTINCT_HOMING_MAX_TIME - this.instinctHomingTime), 0);
  }

  /**
   * Starts a katana execution triggered via Instinct (works even mid-air or out of a dash/lunge,
   * applying the short-vs-long katana scene selection rule).
   */
  beginInstinct(s: Soldier, fallbackState: ExecState, shortOnly: boolean): boolean {
    const { ctx } = this.w;
    if (!this.allowed() || this.run || !ctx.player.alive || ctx.player.parked || ctx.weapons.grenadeCooking === true) return false;
    if (!s.e.alive) return false;
    const liveState = execState(this.manFacts(s, this.facts));
    // A braced target can finish the get-up or fall back into physics during the lunge.
    if (!liveState && fallbackState === 'fours') return false;
    const state = liveState ?? fallbackState;
    if (!bodyOffered(this.scenes, BODY_OF[state], 'sword')) return false;

    const facts: PickFacts = { ...this.pickFacts(s, state), weapon: 'sword' };
    const allowed = allowedScenes(this.scenesOf(s), facts, this.allowedBuf);
    const placeable = this.placeableBuf;
    placeable.length = 0;
    for (const sc of allowed) {
      if (this.placeFor(s, state, sc, _placement)) placeable.push(sc);
    }
    if (placeable.length === 0) return false;

    const chosenPool = selectInstinctScenes(placeable, shortOnly);
    const force = this.force ?? EXEC_LAB.force;
    const scene = pickScene(chosenPool, facts, this.recent, force);
    if (!scene || !this.placeFor(s, state, scene, _placement)) return false;
    this.start(s, state, scene, _placement);
    return true;
  }

  private pickFacts(s: Soldier, state: ExecState): PickFacts {
    const sev = s.e.char.severed;
    const p = this.w.ctx.player.position, v = s.e.position;
    return {
      approachAngle: BODY_OF[state] === 'stand' ? bearing(p.x - v.x, p.z - v.z, s.e.yaw) : undefined,
      body: BODY_OF[state], state, headWhole: !sev.has('head'),
      // His left arm is at the player's right hand.
      armR: !sev.has('armL') && !sev.has('forearmL'), armL: !sev.has('armR') && !sev.has('forearmR'),
      // An Elite is the shape of the man he is built on (outpost/elite): the scenes that care are about shape.
      lane: this.hasLane, weapon: this.w.ctx.weapons.current, type: bodyTypeOf(s.e.id), elite: isEliteId(s.e.id),
      energy: this.energyOn(), armed: s.weapon === 'primary',
      bayonet: this.w.ctx.weapons.current === 'furrow' && this.w.ctx.weapons.fitted?.has('furrowBayonet'),
      // Face down on the floor, and the player in the cone behind him (the same cone a rear takedown is taken in).
      behind: state === 'floor' && isTakedownRear(s.e.yaw, p.x - s.e.position.x, p.z - s.e.position.z),
      legs: !(sev.has('abdomen') || sev.has('legL') || sev.has('legR') || sev.has('shinL') || sev.has('shinR') || sev.has('footL') || sev.has('footR')),
      tackerStock: this.w.ctx.weapons.fitted?.has('tackerStock'),
    };
  }

  /** The katana's energy blade is fitted (the `swordEnergy` mod), with the katana in hand. */
  private energyOn(): boolean {
    const w = this.w.ctx.weapons;
    return w.current === 'sword' && (w.fitted?.has('swordEnergy') ?? false);
  }

  /** Paired animation owns the bones until handoff. An interrupted floor get-up also
   * stays in the pose the player saw instead of finishing its rise through the scene. */
  ownsPose(e: Enemy): boolean {
    const run = this.run;
    return run?.e === e && !run.killed && (!!run.fours || (run.ragdoll && !e.downed && !!e.char.anim.recoveryPose));
  }

  /** Continue along the incoming heading. Do not walk either participant to a face-to-face spot. */
  beginAirAssassinate(landing: AirLanding): boolean {
    const { enemy } = landing;
    const { player, physics } = this.w.ctx;
    if (this.run || !this.allowed() || !player.alive || player.parked || !enemy.alive || enemy.isBoss || enemy.machine) return false;
    const s = soldierOf(enemy);
    if (!s) return false;
    const e = s.e as Enemy;
    if (e.scriptedNpc || e.carried || e.pinned || e.downed || e.airborne || e.char.severed.has('head')) return false;
    const scene = this.scenes.find(sc => sc.air);
    if (!scene || !diveClear(physics, player.position, e.position)) return false;
    _placement.spot.copy(e.position);
    _placement.victim.copy(e.position);
    _placement.yaw = player.yaw;
    this.start(s, 'hurt', scene, _placement, landing);
    return true;
  }

  /** The record a scene reads for this body: the soldier, or a creature's stand-in. Null for anything that has none. */
  standing(e: Enemy): Soldier | null {
    return soldierOf(e) ?? (this.o.scenesFor ? standIn(e) : null);
  }

  /** The Gaff's hook may reel this man in to a scene of its own (enemies/hook.ts asks as it bites). */
  mayHaul(e: Enemy): boolean {
    const s = this.standing(e);
    return !!s && s.executing === null && s.fake !== 'pinned' && !e.char.severed.has('head') && this.scenesOf(s).some(sc => sc.haul);
  }

  /**
   * He arrives on the hook: a scene takes him from here, at the speed he has. False while the player cannot (in the air, on a
   * wall, in a scene) or there is no room: he is held on the line and asked for again.
   */
  beginHaul(e: Enemy, hookInTrunk: boolean): boolean {
    const { player, physics, weapons } = this.w.ctx;
    const s = this.standing(e);
    if (!s || this.run || !this.allowed() || !player.alive || player.parked || weapons.grenadeCooking === true || !HAUL_FROM.has(player.state)) return false;
    if (!findHaulSpot(physics, e.position, player.position, HAUL_DIST, _placement)) return false;
    const facts: PickFacts = { ...this.pickFacts(s, 'hurt'), approachAngle: 0, hauled: true, hookInTrunk };
    const scene = pickScene(allowedScenes(this.scenesOf(s), facts, this.allowedBuf), facts, this.recent, this.force ?? EXEC_LAB.force);
    if (!scene) return false;
    this.start(s, 'hurt', scene, _placement);
    return true;
  }

  private start(s: Soldier, state: ExecState, scene: ExecScene, at: Placement, landing?: AirLanding): void {
    const { ctx } = this.w;
    const e = s.e as Enemy;
    const p = ctx.player;
    scene = scene.selectTake?.(ctx, at.spot) ?? scene;
    const body = landing ? 'air' : BODY_OF[state];
    const down = ctx.gore.downed?.(e.char) ?? null;
    // A downed physics ragdoll (`goreDown` / `e.downed` / `body === 'downed'`) stays lying naturally on the floor where
    // he fell — NEVER call `giveBack()`, NEVER snap upright or overwrite ragdoll pose/root.
    if (scene.grip) this.lay(e, down !== null && !down.led);
    const ragdoll = scene.grip === true || body === 'downed' || (down !== null && !down.led) || e.downed === true;
    this.clearInstinct();
    this.clearPrompt();
    this.focus = null;
    this.recent.push(scene.id);
    if (this.recent.length > 2) this.recent.shift();
    // His bones as last drawn (he is not animated yet this frame, nor handed back): what the start's jump is measured from.
    this.trackBones(e.char);
    // Off his physics body first for standing/scripted executions; keep downed ragdolls untouched.
    this.startPhysical = e.physical;
    if (!ragdoll && down?.led && ctx.gore.giveBack?.(e.char)) {
      // Handed back where his body stood, not where his AI had him: the scene starts from what was drawn.
      e.position.copy(e.char.root.position);
      e.physical = false;
    }
    if (e.attack) finishAttack(e, this.w, true);
    // Scenes with a timed disarm keep his grip until contact and release it with api.dropGun.
    if (s.weapon !== 'none' && !scene.keepsGun) this.o.dropWeapon(s, false);
    e.scriptedNpc = e.carried = e.pinned = true;
    e.mode = 'hold';
    e.velocity.set(0, 0, 0);
    e.push.set(0, 0, 0);
    e.reel.set(0, 0, 0);
    e.stagger = 0;
    if ((ragdoll || scene.fours) && e.rising > 0) e.rising = 0;
    e.damageFilter = d => d.source.startsWith('execute_');
    e.blade?.taken();
    this.victimUids.add(e.uid);
    s.executing = scene.id;
    // Fumbling for a pin, he is taken before it is out: that ends his plot.
    if (s.fake === 'fumbling' || s.fake === 'waiting') s.fake = null;
    if (!ragdoll && (body === 'stand' || body === 'floor')) {
      const angle = bearing(at.spot.x - at.victim.x, at.spot.z - at.victim.z, e.yaw);
      scene = fromApproach(scene, angle);
    }
    const keepBodyInPlace = !!landing || ragdoll || scene.ground !== undefined || scene.takedown === true || scene.behind === true;
    const run: Run = {
      scene, s, e, char: e.char, state, body, ragdoll, t: 0, prev: -1,
      from: p.position.clone(), spot: at.spot.clone(), spot0: at.spot.clone(), reach: NaN, yaw0: p.yaw, pitch0: p.pitch,
      vFrom: e.position.clone(), vAt: keepBodyInPlace ? e.position.clone() : at.victim.clone(), vYaw0: e.yaw,
      vYaw: keepBodyInPlace || scene.approach ? e.yaw : Math.atan2(at.spot.x - at.victim.x, at.spot.z - at.victim.z),
      carried: p.position.clone(), aimYaw: p.yaw, aimPitch: p.pitch, fatal: false, killed: false, drawn: false, freed: false, postureKey: -2,
      lane: this.laneDir.clone(), hasLane: this.hasLane, backRoom: Infinity,
      viewFov0: armsRestFov(ctx.render.viewCamera), limb: null, holding: false, gaveHealth: 0, gaveArmour: 0, sinceKill: -1, handedOff: false,
      wasPrisoner: s.surrendered, api: null as unknown as Api, rewarded: false, retired: false,
      landing,
      bladeProp: scene.weapons?.includes('greatsword') ? 'claymore' : 'katana',
      spotYaw: at.yaw, pathY: [], pathLegs: [], lastClear: at.spot.clone(), energy: scene.takedown || scene.air ? false : this.energyOn(), lookYaw: p.yaw, lookPitch: p.pitch,
      freeYaw: p.yaw, freePitch: p.pitch, freeDelta: NaN, aimPoint: new THREE.Vector3(),
    };
    // How far back there is to send him: from his spot, straight away from the player's.
    if (scene.roomBehind) {
      let want = 0;
      for (const k of scene.victim) want = Math.max(want, -(k.pull ?? 0));
      run.backRoom = roomBehind(ctx.physics, run.vAt, _a.set(-Math.sin(run.vYaw), 0, -Math.cos(run.vYaw)), want);
    }
    // The carried path's floor, once: the same heights placement tested the capsule at (place.ts `carryPath`).
    if (scene.steps && scene.steps.length > 0) carryPath(ctx.physics, run.spot, run.spotYaw, scene.steps, run.pathY, run.pathLegs);
    run.api = new Api(this, run);
    ctx.render.warmViewOccluder?.(run.char.root);
    this.run = run;
    this.last = run;
    // The metrics of this scene.
    Object.assign(this.metrics, blankMetrics(), { id: scene.id, body, length: scene.length, killAt: scene.killAt });
    this.afterLeft = 0;
    for (const r of this.roll) r.on = false;
    this.histN = 0;
    this.bladeOn = false;
    this.bladeOut = this.bladeIn = 0;
    this.sliceAt = NaN;
    this.lookLeft = 0;

    // The player: parked (untouchable), the gun down, both arms to the scene.
    p.park(p.position);
    ctx.weapons.setHolstered(true);
    // Aerial hands take over on frame zero. The usual lowering animation would leave
    // the equipped model hanging in view after both hands have left it.
    if (scene.air) ctx.viewmodel.holster(0);
    // A man on the hook is there in a fifth of a second: the hands are out to meet him.
    if (scene.haul) ctx.viewmodel.holster(HAUL_HANDS);
    ctx.viewmodel.execHands?.own(true);
    // After `own`, which resets the katana to steel: choose active sword prop and apply energy blade when fitted.
    const mh = ctx.viewmodel.execHands as MaybeHands | undefined;
    mh?.setBladeProp?.(run.bladeProp);
    mh?.setKatana?.({ energy: run.energy });
    ctx.events.emit('execution:start', { enemy: e, kind: scene.id });
    // He lies where he fell, and nobody else's blast takes him from under the boot (`release` lets him go).
    if (ragdoll) ctx.gore.holdDown?.(e.char, true);
    if (scene.fours) {
      run.fours = new FoursPlayback(run.api, scene.fours, at.yaw, run.energy);
      run.vYaw = run.fours.yaw;
    } else if (!ragdoll) {
      if (e.char.anim.recoveryPose) {
        e.char.anim.cancelGetUp?.();
        e.rising = 0;
      }
      this.setPosture(run, -1);
      // Whatever his animation was doing (a gun up, a stride, a stumble, a pose gore handed back), he blends out of the pose
      // on his bones over START_BLEND rather than snapping to the scene's (S10).
      e.char.anim.blendFrom?.(scene.air ? GLIDE_AIR : state === 'cower' ? COWER_BLEND : START_BLEND);
    }
    scene.hooks?.begin?.(run.api);
    // Aerial props are in hand from the first frame. step() only crosses times strictly after zero.
    if (scene.air) this.fireCues(run);
  }

  /** A `grip` scene's man is on his physics body from its first frame: one crawling, or half way up, goes limp where he is. */
  private lay(e: Enemy, already: boolean): void {
    const { gore } = this.w.ctx;
    if (already) return;
    e.char.anim.cancelGetUp?.();
    e.rising = 0;
    if (gore.downed?.(e.char)?.led) gore.giveBack?.(e.char);
    if (gore.knockdown?.(e.char, { velocity: _a.set(0, 0, 0), impact: { dir: _b.set(0, -1, 0), strength: 0.1 }, lie: 99 })) e.downed = true;
  }

  /** One frame of a scene, before the men are animated. */
  private step(run: Run, dt: number): void {
    const { ctx } = this.w;
    const p = ctx.player;
    const sc = run.scene;
    // Someone else moved the player (a teleport, a script): the scene gives way, the kill still counted.
    if (p.position.distanceTo(run.carried) > MOVED_AWAY || !p.parked) {
      this.abort('moved');
      return;
    }
    run.prev = run.t;
    run.t += sc.waitAt !== undefined && run.t < sc.waitAt && run.t + dt >= sc.waitAt && sc.hooks?.wait?.(run.api)
      ? Math.max(0, sc.waitAt - 1e-4 - run.t) : dt;
    const t = run.t;
    const glide = glideOf(sc);
    const k = smoothstep(0, glide, t);
    const splitRagdoll = sc.ragdollAt !== undefined && sc.ragdollAt > sc.killAt;
    const stillAt = splitRagdoll ? sc.ragdollAt! : sc.killAt;

    // His root: slid to his spot and turned to face the player over the glide (or held in place for takedowns),
    // then the scene's pull, lift and turn, held still for the last ROOT_STILL before the ragdoll handoff.
    // Physics downed ragdolls stay untouched where they fell.
    if (!run.killed && run.e.alive) {
      const e = run.e;
      if (run.ragdoll) {
        e.velocity.set(0, 0, 0);
        e.mode = 'hold';
        if (e.rising > 0) e.rising = 0;
      } else {
        const tv = stillAt - ROOT_STILL <= t && t <= stillAt ? stillAt - ROOT_STILL : t;
        span(sc.victim, tv, _span);
        let pull = 0, lift = 0, yaw = 0;
        if (_span.a >= 0) {
          const a = sc.victim[_span.a]!, b = sc.victim[_span.b]!;
          const before = tv < sc.victim[0]!.t;
          const u = _span.u;
          if (sc.smooth && !before) {
            // One smooth curve through all of his keys (scene.ts `smoothAt`).
            pull = smoothAt(sc.victim, tv, vPull);
            lift = smoothAt(sc.victim, tv, vLift);
            yaw = smoothAt(sc.victim, tv, vYaw);
          } else {
            pull = before ? 0 : (a.pull ?? 0) + ((b.pull ?? 0) - (a.pull ?? 0)) * u;
            lift = before ? 0 : (a.lift ?? 0) + ((b.lift ?? 0) - (a.lift ?? 0)) * u;
            yaw = before ? 0 : (a.yaw ?? 0) + ((b.yaw ?? 0) - (a.yaw ?? 0)) * u;
          }
          if (before) {
            // Eased in from nothing to the first key.
            const f = sc.victim[0]!;
            const w0 = smoothstep(0, f.t, tv);
            pull = (f.pull ?? 0) * w0;
            lift = (f.lift ?? 0) * w0;
            yaw = (f.yaw ?? 0) * w0;
          }
        }
        // On the hook he comes in at the reel's speed and is stopped by the player, not eased off from rest.
        _b.lerpVectors(run.vFrom, run.vAt, sc.haul ? 1 - (1 - clamp(t / glide)) ** 1.6 : k);
        const pullYaw = run.vYaw + (sc.approach?.angle ?? 0);
        _a.set(Math.sin(pullYaw), 0, Math.cos(pullYaw));
        _b.addScaledVector(_a, Math.max(pull, -run.backRoom));
        _b.y += lift;
        moveToPose(e, this.w, _b);
        e.yaw = run.vYaw0 + wrapAngle(run.vYaw - run.vYaw0) * k + yaw;
        e.velocity.set(0, 0, 0);
        e.mode = 'hold';
        if (!run.fours) this.setPosture(run, t);
      }
    }

    // The player: along the glide, the eye lowered by the framing and the camera keys, turned to aim at the point on him.
    if (run.ragdoll && !sc.grip && !run.killed && run.e.alive) this.keepReach(run);
    this.carryPoint(run, t, _a);
    p.carry(_a);
    run.carried.copy(_a);
    // The last carried spot the player's capsule fits (an abort lets the player go there, never inside a wall).
    if (sc.steps && sc.steps.length > 0 && !playerBlocked(ctx.physics, p.position)) run.lastClear.copy(p.position);
    if (run.fours) {
      run.fours.step(t, k, run.yaw0, run.pitch0, !run.killed && run.e.alive);
      if (t >= glide && Number.isNaN(this.metrics.standError)) this.metrics.standError = p.position.distanceTo(run.spot);
    } else {
      this.framePlayer(run, dt, k, glide, splitRagdoll);
    }

    // On a live physics ragdoll (e.g. stomp), a blast can throw the body out from under the boot before impact.
    // Revalidate ground contact, distance from the boot spot, and line of sight before firing impact cues or the kill:
    // if moved out of reach, cancel cleanly without killing or rewarding the victim.
    if (!run.killed && run.ragdoll && !sc.grip && run.e.alive && !this.groundContactValid(run)) {
      this.victimUids.delete(run.e.uid);
      this.finish(run, true, false);
      return;
    }

    // Props and cues of this frame; the kill (or split fatal beat at killAt + ragdoll handoff at ragdollAt).
    this.fireCues(run);
    if (splitRagdoll) {
      if (!run.fatal && run.prev < sc.killAt && t >= sc.killAt) {
        if (run.fours && sc.kill) {
          const hit = sc.kill;
          bodyDir(strokeYaw(run.scene, run.e.yaw), hit.dir, _d).normalize();
          run.fours.impact(this.damage(run, hit.type, hit.region, _c, _d, 0, 0));
        }
        this.fatal(run);
      }
      run.fours?.withdraw(run.prev, t);
      if (!run.killed && run.prev < sc.ragdollAt! && t >= sc.ragdollAt! && sc.kill) this.kill(run, sc.kill);
    } else if (!run.killed && run.prev < sc.killAt && t >= sc.killAt && sc.kill) {
      this.kill(run, sc.kill);
    }

    if (sc.air && run.killed && ctx.input.pressed?.('dash')) {
      p.carry(run.spot);
      this.finish(run, false, true);
      p.bufferDash?.();
      return;
    }
    // The gun back up, then the player free.
    if (!run.drawn && t >= sc.drawAt) {
      run.drawn = true;
      // The aerial recovery continues after the weapon comes up. Return its hands
      // on the same frame so the first visible draw already has a grip.
      if (sc.air) ctx.viewmodel.execHands?.own(false);
      ctx.weapons.setHolstered(false);
    }
    if (t >= sc.length) {
      if (!run.killed && run.e.alive) {
        if (!sc.kill) {
          // A hook-driven kill due at the very end gets its frame: the late callback would not run once the scene is over.
          sc.hooks?.frame?.(run.api, t, dt);
        }
        // Still alive with no fuse to die in: the scene never dealt its kill. The system deals one, so no execution ever
        // leaves a live man behind (the contract check refuses such scenes; this is the floor under it).
        if (!run.killed && run.e.alive && !(sc.tail && sc.tail > 0)) this.kill(run, sc.kill ?? DEFAULT_KILL);
      }
      this.finish(run, false, true);
    }
  }

  private framePlayer(run: Run, dt: number, k: number, glide: number, splitRagdoll: boolean): void {
    const { scene: sc, t } = run;
    const p = this.w.ctx.player;
    const fr = sc.framing[run.body]!;
    cameraAt(sc, t, _cam);
    const eye = p.eye as THREE.Vector3;
    // The point on him the look goes to, found before the eye is placed. A scene's `follow` trails it after him (a low-pass:
    // his shaking and the jolt of a blow do not shake the camera); a key's `level` puts the eye at its height.
    const watching = !run.killed || (sc.aimAfter === true && t < (sc.levelOutAt ?? sc.length));
    if (watching) {
      victimPoint(run.char, fr.aim, undefined, _b);
      if (sc.follow && run.prev > 0) run.aimPoint.lerp(_b, 1 - Math.exp(-dt / sc.follow));
      else run.aimPoint.copy(_b);
    }
    const lvl = levelAt(sc, t, _span);
    // A key's `rise` gives the framing's drop back (a kneeling man stood on his feet: the player straightens up).
    const drop = fr.drop * (1 - riseAt(sc, t, _span)) - this.fitOf(run.e, run.body).up;
    if (lvl > 0) {
      const own = eye.y - drop * k;
      eye.y = own + (run.aimPoint.y - own) * lvl * k - _cam.z * k;
    } else eye.y -= (drop + _cam.z) * k;
    if (sc.air) {
      const back = fr.dist * lean(t);
      eye.x += Math.sin(run.yaw0) * back;
      eye.z += Math.cos(run.yaw0) * back;
      eye.y = run.spot.y + landingEye(run.from.y - run.spot.y + 1.62, run.char.rig, t) - _cam.z;
    }
    let aimYaw: number, aimPitch: number;
    if (watching) {
      _b.subVectors(run.aimPoint, eye);
      run.aimYaw = Math.atan2(-_b.x, -_b.z);
      run.aimPitch = Math.atan2(_b.y, Math.hypot(_b.x, _b.z));
    } else if (sc.steps && sc.steps.length > 0) {
      // He is a body now, and a body falls: the look does not follow it to the floor. A player carried after the kill aims
      // at where he was (from where the player now is); a player who stays put keeps the angles of the kill, as always.
      _b.subVectors(run.aimPoint, eye);
      run.aimYaw = Math.atan2(-_b.x, -_b.z);
      run.aimPitch = Math.atan2(_b.y, Math.hypot(_b.x, _b.z));
    }
    // The look let go (`free`), alive or dead: it keeps the direction it had while `free` was last 0. Coming back, the turn
    // is followed frame to frame from where the blend starts, so it never flips side when he crosses the bearing behind.
    const f = freeAt(sc, t, _span);
    if (sc.freeLevel) {
      // Let go to level, straight ahead from the spot: the camera keys say where to look from there.
      run.freeYaw = run.spotYaw;
      run.freePitch = 0;
      run.freeDelta = NaN;
    } else if (f <= 0) {
      run.freeYaw = run.aimYaw;
      run.freePitch = run.aimPitch;
      run.freeDelta = NaN;
    } else if (f >= 1) run.freeDelta = NaN;
    else {
      const raw = wrapAngle(run.aimYaw - run.freeYaw);
      run.freeDelta = Number.isNaN(run.freeDelta) ? raw : run.freeDelta + wrapAngle(raw - run.freeDelta);
    }
    const delta = Number.isNaN(run.freeDelta) ? wrapAngle(run.aimYaw - run.freeYaw) : run.freeDelta;
    aimYaw = run.lookYaw = run.freeYaw + delta * (1 - f);
    aimPitch = run.lookPitch = run.freePitch + (run.aimPitch - run.freePitch) * (1 - f);
    if (run.killed) {
      // With a delayed ragdoll handoff (`ragdollAt > killAt`), ease pitch level from `ragdollAt` to `length`;
      // otherwise hold for `LOOK_HOLD` after `killAt` then ease level by release.
      // A handoff due only after the release (`ragdollAt` in the tail) that a kill came before (the disarm's energy blade)
      // holds the look as a plain kill does.
      const from = splitRagdoll && sc.ragdollAt! <= sc.length
        ? Math.min(sc.ragdollAt!, sc.length - 1e-3)
        : Math.min(sc.levelOutAt ?? sc.killAt + LOOK_HOLD, sc.length - 1e-3);
      aimPitch *= 1 - smoothstep(from, sc.length, t);
    }
    p.yaw = run.yaw0 + wrapAngle(aimYaw - run.yaw0) * k + _cam.x;
    p.pitch = run.pitch0 + (aimPitch - run.pitch0) * k + _cam.y;
    if (sc.air) {
      p.yaw = run.yaw0 + _cam.x;
      p.pitch = landingPitch(run.pitch0, _cam.y, t);
    }
    const cp = Math.cos(p.pitch);
    (p.forward as THREE.Vector3).set(-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp);
    if (this.metrics.standError !== this.metrics.standError && t >= glide) {
      this.metrics.standError = p.position.distanceTo(run.spot);
      _d.set(-Math.sin(aimYaw) * Math.cos(aimPitch), Math.sin(aimPitch), -Math.cos(aimYaw) * Math.cos(aimPitch));
      this.metrics.framingError = THREE.MathUtils.radToDeg(Math.acos(clamp(_d.dot(p.forward), -1, 1)));
    }
  }

  /** Where the player is carried at `t`: along the glide to the spot, then along the scene's steps (and the floor under them). */
  private carryPoint(run: Run, t: number, out: THREE.Vector3): THREE.Vector3 {
    if (run.scene.air) return landingPoint(run.from, run.spot, t, out);
    out.lerpVectors(run.from, run.spot, smoothstep(0, glideOf(run.scene), t));
    const { hop, killAt } = run.scene;
    if (hop && t > hop.takeoff && t < killAt) {
      const u = (t - hop.takeoff) / (killAt - hop.takeoff);
      out.y += 4 * hop.height * u * (1 - u);
    }
    const keys = run.scene.steps;
    if (!keys || keys.length === 0) return out;
    stepsAt(run.scene, t, _st, undefined, run.spot.y, _span2);
    stepPoint(out, run.spotYaw, _st.x, _st.z, out);
    // On the heights placement tested the capsule at.
    if (run.scene.smooth && t > keys[0]!.t) stepLegSmooth(keys, t, _leg);
    else legAt(keys, t, _leg, _span2);
    const y = pathHeight(run.pathY, run.pathLegs, _leg.leg, _leg.frac);
    if (Number.isFinite(y)) out.y += y - run.spot.y;
    return out;
  }

  /**
   * Revalidates that a live ragdoll victim of a `ground` scene (the stomp, the stab) is still grounded, within reach of the
   * player's spot at the scene's point on him, and in clear line of sight (prevents blast-launched ragdolls from being killed
   * mid-air or across the yard).
   */
  private groundContactValid(run: Run): boolean {
    const { ctx } = this.w;
    const head = this.groundPoint(run);
    const down = ctx.gore.downed?.(run.char) ?? null;
    if (down) {
      if (down.landed === false) return false;
      if (down.groundY !== undefined && head.y - down.groundY > 1.25) return false;
    }
    if (!this.hasFloorSupport(head, 1.35)) return false;
    const flat = Math.hypot(head.x - run.spot.x, head.z - run.spot.z);
    if (flat > 1.15 || Math.abs(head.y - run.spot.y) > 1.25) return false;
    _b.subVectors(head, ctx.player.eye);
    const dist = _b.length();
    if (dist > 0.12 && ctx.physics.raycastInto(ctx.player.eye, _b.divideScalar(dist), dist - 0.08, CG.World, _ray)) return false;
    return true;
  }

  /** The scene's point on a man lying down, live. */
  private groundPoint(run: Run): THREE.Vector3 {
    const anchor = run.scene.ground?.anchor ?? 'head';
    return anchor === 'head' ? (this.headWorldOf(run.e, _h) ?? run.e.center) : victimPoint(run.char, anchor, undefined, _h);
  }

  /**
   * Caught propped on its arms, a body topples and its head comes down up to half a metre further off: the player's spot goes
   * with it, `FOLLOW_MAX` at most, and never into a wall or over an edge. A body lying still moves nothing.
   */
  private keepReach(run: Run): void {
    const head = this.groundPoint(run);
    const flat = Math.hypot(head.x - run.spot.x, head.z - run.spot.z);
    if (Number.isNaN(run.reach)) run.reach = flat + FOLLOW_SLACK;
    if (flat <= run.reach) return;
    const k = 1 - run.reach / flat;
    _b.set(run.spot.x + (head.x - run.spot.x) * k, run.spot.y, run.spot.z + (head.z - run.spot.z) * k);
    if (Math.hypot(_b.x - run.spot0.x, _b.z - run.spot0.z) > FOLLOW_MAX) return;
    if (this.hasFloorSupport(_b, 0.35) && !playerBlocked(this.w.ctx.physics, _b)) run.spot.copy(_b);
  }

  /**
   * The fatal blow of a split ragdoll (`ragdollAt > killAt`): the reward and his voice cut now, his death later. He is
   * `doomed` from here (a wave does not wait on him); he is still the scene's, so nothing else can touch or take him.
   */
  private fatal(run: Run): void {
    run.fatal = true;
    cut(this.o, run.s);
    if (!run.rewarded) this.give(run);
    if (run.e.alive) (run.e as Enemy).doomed = true;
  }

  /**
   * The tail after the player is free: only the scene's hooks, cues and his posture keys run. The grenade's fuse (his root
   * his own, a ragdoll); or a split ragdoll whose handoff comes after the release (`ragdollAt` in the tail: the katana
   * disarm's man left on his knees), his root held where the scene left it until the kill.
   */
  private stepTail(run: Run, dt: number): void {
    run.prev = run.t;
    run.t += dt;
    const sc = run.scene;
    if (!run.killed && run.e.alive && !run.ragdoll) this.setPosture(run, run.t);
    this.fireCues(run);
    sc.hooks?.frame?.(run.api, run.t, dt);
    if (sc.ragdollAt !== undefined && sc.ragdollAt > sc.killAt) {
      if (!run.fatal && run.prev < sc.killAt && run.t >= sc.killAt) this.fatal(run);
      if (!run.killed && run.prev < sc.ragdollAt && run.t >= sc.ragdollAt && sc.kill) this.kill(run, sc.kill);
    } else if (!run.killed && run.prev < sc.killAt && run.t >= sc.killAt && sc.kill) this.kill(run, sc.kill);
    if (run.t >= run.scene.length + (run.scene.tail ?? 0)) {
      // Never left alive: the tail ends with the one kill if the scene's own has not happened.
      if (!run.killed && run.e.alive) this.kill(run, run.scene.kill ?? DEFAULT_KILL);
      this.retire(run, false);
    }
  }

  /** His posture at `t`: his body's base shape with the key in force laid over it. */
  private setPosture(run: Run, t: number): void {
    const keys = run.scene.victim;
    let i = -1;
    for (let j = 0; j < keys.length; j++) if (keys[j]!.t <= t) i = j;
    if (i === run.postureKey) return;
    run.postureKey = i;
    Object.assign(_shape, postureShape(run.body === 'kneel' ? 'kneel' : run.body === 'floor' ? 'downed' : 'stand'));
    if (run.state === 'cower') {
      // A cowering man is pulled up straight on his knees: the kneel row, not his crouch.
      Object.assign(_shape, postureShape('kneel'));
    }
    let rate: number | undefined;
    if (i >= 0) {
      Object.assign(_shape, keys[i]!.shape);
      rate = keys[i]!.rate;
    }
    (run.char.anim as unknown as { scriptPosture?(s: PostureShape, r?: number, prone?: boolean): void }).scriptPosture?.(_shape, rate, run.body === 'floor');
  }

  private cutSounds(run: Run, through: number): void {
    const sounds = run.timedSounds;
    if (!sounds) return;
    for (let i = sounds.length - 1; i >= 0; i--) {
      const sound = sounds[i]!;
      if (sound.cutAt > through) continue;
      sound.handle.stop(0);
      sounds.splice(i, 1);
    }
  }

  private fireCues(run: Run): void {
    const { ctx } = this.w;
    const sc = run.scene;
    const t = run.t;
    const lo = run.prev;
    this.cutSounds(run, t);
    const hands = ctx.viewmodel.execHands as MaybeHands | undefined;
    // A prop the hand layer does not have (the katana and the sheath before piece E2) is left out, not a crash.
    // The energy blade has no sheath: a scene's sheath is never shown with it (its hand still goes where the sheath's would).
    if (hands) {
      for (const k of sc.props) {
        if (!(k.t > lo && k.t <= t) || !hasProp(hands, k.prop)) continue;
        hands.setProp(k.prop, k.hand, k.show && !(run.energy && k.prop === 'sheath'), k.socket);
      }
    }
    for (const c of sc.cues) {
      if (c.t > lo && c.t <= t) this.cue(run, c);
      if ('mark' in c && c.stab?.withdrawAt !== undefined && c.stab.withdrawAt > lo && c.stab.withdrawAt <= t) {
        this.mark(run, c, true);
      }
    }
  }

  private cue(run: Run, c: Cue): void {
    const { ctx } = this.w;
    if ('sound' in c) {
      if (c.on && ((c.on.plate && !plated(run.char, c.on.plate)) || (c.on.bare && plated(run.char, c.on.bare)))) return;
      // Player foley stays in the foreground as the camera moves past the victim.
      const position = c.at === 'player' ? undefined : victimPoint(run.char, c.at ?? 'sternum', undefined, _c);
      const opts = { position, volume: c.volume, pitch: c.pitch };
      if (c.cutAt === undefined) ctx.audio.play(c.sound, opts);
      else if (run.t < c.cutAt) {
        // A long frame can cross the start and the cut together. Never start an expired layer.
        if (ctx.audio.playTracked) {
          const handle = ctx.audio.playTracked(c.sound, { ...opts, dry: true });
          if (handle) (run.timedSounds ??= []).push({ cutAt: c.cutAt, handle });
        } else ctx.audio.play(c.sound, { ...opts, dry: true, duration: (c.cutAt - run.t) * (c.pitch ?? 1) });
      }
    } else if ('shake' in c) ctx.camera.addTrauma(c.shake);
    else if ('kick' in c) ctx.camera.kick(c.kick[0], c.kick[1]);
    else if ('fov' in c) ctx.camera.fovPunch(c.fov[0], c.fov[1]);
    else if ('blood' in c) {
      victimPoint(run.char, c.blood, undefined, _c);
      if (c.dir) bodyDir(strokeYaw(run.scene, run.e.yaw), c.dir, _d);
      else _d.subVectors(_c, ctx.player.eye).normalize();
      ctx.fx.bloodHit(_c, _d, c.amount);
    } else if ('mark' in c) {
      this.mark(run, c, false);
    } else if ('say' in c) {
      if (c.say === 'victim') { if (run.e.alive) victimLine(this.o, run.s, run.state); }
      else if (c.say === 'grabbed') grabbedLine(this.o, run.s);
      else witnessLine(this.o, run.s, run.scene.id);
    } else run.scene.hooks?.cue?.(run.api, c.call);
  }

  private mark(run: Run, c: Extract<Cue, { mark: VictimPoint }>, withdraw: boolean): void {
    const { ctx } = this.w;
    if (!run.e.alive && !c.stab) return;
    if (c.entry) victimPoint(run.char, c.entry.at, c.entry.off, _c);
    else victimPoint(run.char, c.mark, undefined, _c);
    if (c.dir) bodyDir(strokeYaw(run.scene, run.e.yaw), c.dir, _d).normalize();
    else _d.subVectors(_c, ctx.player.eye).normalize();
    if (c.stab && !run.energy) {
      const out = c.stab.spurt ? bodyDir(run.e.yaw, c.stab.spurt, _a) : undefined;
      ctx.fx.bloodStab?.(_c, _d, out);
    }
    if (withdraw) return;
    const d = this.damage(run, c.type, regionOf(c.mark), _c, _d, 0, 0);
    if (c.bone !== undefined) d.bone = c.bone;
    if (c.stab) {
      // The mark and the armour contact share a line. A short entry cannot reach a second plate behind the body.
      if (run.e.alive) {
        if (c.stab.through) run.api.burstStabPlates?.(d.point, d.dir);
        else run.api.burstPlatesAlong?.(_a.copy(d.point).addScaledVector(d.dir, -0.08), _b.copy(d.point).addScaledVector(d.dir, 0.15), d.dir);
      }
      d.stab = {
        blade: c.stab.blade,
        through: c.stab.through,
        snap: c.stab.snap,
        edge: c.stab.edge ? bodyDir(run.e.yaw, c.stab.edge, new THREE.Vector3()).normalize() : undefined,
      };
    }
    ctx.gore.wound(run.char, d, c.severity);
  }

  private readonly dmg: DamageInfo = { amount: 0, type: 'melee', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: 'execute_' };

  /** A damage record of this scene (its source `execute_<id>`); for the kill, the marks and the Api's tear. */
  damage(run: Run, type: DamageInfo['type'], region: GoreRegion, at: THREE.Vector3, dir: THREE.Vector3, amount: number, force: number): DamageInfo {
    // A fresh object each time: gore and the event listeners may keep it.
    const d: DamageInfo = { ...this.dmg, point: at.clone(), dir: dir.clone(), type, region, amount, force, source: `execute_${run.scene.id}` };
    const bone = run.char.rig.bones.findIndex(b => b.region === region);
    if (bone >= 0) d.bone = bone;
    return d;
  }

  /** A slice plane on him to the world: its point (the bone's point plus `off`) and its normal (his body axes). */
  planeOf(run: Run, pl: SlicePlane, point: THREE.Vector3, normal: THREE.Vector3): void {
    victimPoint(run.char, pl.at, pl.off, point);
    bodyDir(strokeYaw(run.scene, run.e.yaw), pl.normal, normal).normalize();
  }

  /** The one kill, through the damage model, no hit-stop: score, morale, Dread, chatter and stats all see an ordinary death. */
  kill(run: Run, spec: KillSpec): void {
    if (run.killed || !run.e.alive) return;
    const { ctx } = this.w;
    const e = run.e;
    victimPoint(run.char, spec.at, undefined, _c);
    bodyDir(strokeYaw(run.scene, e.yaw), spec.dir, _d).normalize();
    const d = this.damage(run, spec.type, spec.region, _c, _d, e.health + e.armor + spec.over, spec.force);
    run.fours?.locate(d);
    if (spec.gib) d.gib = true;
    if (spec.seize) d.deathSeize = spec.seize;
    if (spec.headBurst) d.headBurst = true;
    if (spec.slice) {
      // A slice: the plane through its point on him, in his body axes, as the damage model's sword cut takes it. More planes,
      // the hold and the speeds go to gore (piece E3) in `sliceOpts`.
      this.planeOf(run, spec.slice, d.point, _n);
      d.slicePlaneNormal = _n.clone();
      this.slicePoint.copy(d.point);
      this.sliceNormal.copy(_n);
      this.sliceAt = run.t;
      if (run.bladeProp === 'claymore' || spec.more || spec.hold !== undefined || spec.part !== undefined || spec.slide !== undefined || spec.hinge || spec.reveal || spec.spray || spec.cleave) {
        const opts: SliceOpts = {};
        // Instant chops only cut one plane. Compound cuts need the prepared geometry and joints.
        if (run.bladeProp === 'claymore' && !spec.hinge && !spec.more) opts.instant = true;
        if (spec.more) opts.more = spec.more.map(pl => {
          const point = new THREE.Vector3();
          const normal = new THREE.Vector3();
          this.planeOf(run, pl, point, normal);
          return { point, normal };
        });
        if (spec.hold !== undefined) opts.hold = spec.hold;
        if (spec.part !== undefined) opts.part = spec.part;
        if (spec.slide !== undefined) opts.slide = spec.slide;
        if (spec.hinge) {
          const h = spec.hinge === true ? {} : spec.hinge;
          opts.hinge = { angle: h.angle, spin: h.spin, at: h.at ? victimPoint(run.char, h.at, undefined, new THREE.Vector3()) : undefined };
        }
        if (spec.reveal) opts.reveal = true;
        if (spec.cleave) opts.cleave = true;
        if (spec.spray) {
          opts.spray = {
            lead: spec.spray.lead, step: spec.spray.step,
            lines: spec.spray.lines?.map(pl => {
              const point = new THREE.Vector3();
              const normal = new THREE.Vector3();
              this.planeOf(run, pl, point, normal);
              return { point, normal };
            }),
          };
        }
        (d as DamageWithSlice).sliceOpts = opts;
      }
    }
    // The energy blade burns every katana kill away (the weapon's own rule): halves, ragdoll and all.
    if (run.energy && run.scene.weapons?.includes('sword')) d.vaporize = true;
    // The reward before the damage model's listeners, so the kill feed's line is the right one. The death itself is
    // counted by `settle`, from `enemy:killed`, as any other death of his is.
    if (!run.rewarded) this.give(run);
    // Whatever the kill sets off in the same breath (a perk it grants, a blast's freeze-frame) brings no hit-stop and no slow
    // motion: the clock is held only while it is dealt (`held`), so nothing else in the game loses its own.
    this.held(() => this.o.killOutright(e, d));
    // The paired fall has already spent its momentum. The animator still has the interrupted
    // get-up, so its velocity probe would turn the entire pose difference into a launch.
    if (run.fours) ctx.gore.handOver?.(run.char, LANDED_MOTION);
    if (spec.fling && ctx.gore.fling && run.char && this.flingOn) {
      const spin = spec.fling.spin;
      // Seed the spin before the normal fling so its speed limit, mass and collision handling still apply.
      const turning = spin && ctx.gore.handOver && this.spinThrow(run, spin);
      const mass = rigInfo(run.char.rig).mass;
      bodyDir(e.yaw, spec.fling.dir, _a).setY(0);
      if (_a.lengthSq() > 1e-6) _a.normalize();
      _a.multiplyScalar(spec.fling.speed);
      _a.y += spec.fling.up;
      ctx.gore.fling(run.char, _a.multiplyScalar(mass), turning ? 1 : 0);
    }
  }

  /** All joints start with one angular velocity. The linear part is omega cross the offset from the hips. */
  private spinThrow(run: Run, spin: V3): boolean {
    const bones = run.char.bones;
    bodyDir(run.e.yaw, spin, _d);
    bones[HB.hips]!.getWorldPosition(_b);
    for (let i = 0; i < bones.length && i < MAX_BONES; i++) {
      const offset = i * 6;
      _c.setFromMatrixPosition(bones[i]!.matrixWorld).sub(_b);
      _a.crossVectors(_d, _c).toArray(THROW_MOTION, offset);
      _d.toArray(THROW_MOTION, offset + 3);
    }
    return this.w.ctx.gore.handOver!(run.char, THROW_MOTION);
  }

  /**
   * Runs `deal` with the clock held (time.ts `scaleLock`): no freeze-frame and no new time scale is taken from anything it
   * sets off. Scoped to the call, so an unrelated request (the death beat, another fight's hit-stop) is never lost.
   */
  held(deal: () => void): void {
    const time = this.w.ctx.time;
    const was = time.scaleLock;
    time.scaleLock = true;
    try {
      deal();
    } finally {
      time.scaleLock = was;
    }
  }

  /** A death of a man a scene (or a tail) holds, by whatever killed him: counted, rewarded and announced once. */
  private onKilled(enemy: EnemyInstance): void {
    let run = this.run?.e === enemy ? this.run : null;
    if (!run) for (const t of this.tails) if (t.e === enemy) run = t;
    if (run && !run.killed) this.settle(run);
  }

  private settle(run: Run): void {
    run.fatal = true;
    run.killed = true;
    run.sinceKill = 0;
    this.metrics.kills++;
    cut(this.o, run.s);
    if (!run.rewarded) this.give(run);
    if (run.landing) {
      const { kind, fall, onKill } = run.landing;
      run.landing = undefined;
      onKill();
      this.w.ctx.events.emit('player:dropkill', { kind, position: run.spot.clone(), fall, targetUid: run.e.uid });
    }
    run.scene.hooks?.killed?.(run.api);
    this.w.ctx.events.emit('execution:kill', {
      enemy: run.e,
      kind: run.scene.id,
      health: run.gaveHealth,
      armour: run.gaveArmour,
      takedown: run.scene.takedown === true || isTakedownId(run.scene.id),
    });
  }

  /** World time the untouchable grace after the last scene ends: hurt until then still counts against it (metrics). */
  private graceUntil = -1;

  /**
   * The sandbox's and the proofs' way in: on this man, exactly as a completed hold does, without the key. False if he is no
   * target from where the player stands (no state, out of reach or no place to stand).
   */
  startOn(s: Soldier, kind: ExecId | null = null): boolean {
    if (this.run || !this.playerFree()) return false;
    const requested = kind ?? this.force ?? EXEC_LAB.force;
    const facts = this.manFacts(s, this.facts);
    let state: ExecState | null = null;
    if (requested && isTakedownId(requested)) {
      if (canTakedown(facts) && this.check(s, 'takedown', true)) state = 'takedown';
    } else if (requested) {
      const normal = execState(facts);
      if (normal && this.check(s, normal, true)) state = normal;
    } else {
      if (canTakedown(facts) && this.check(s, 'takedown', true)) {
        state = 'takedown';
      } else {
        const normal = execState(facts);
        if (normal && this.check(s, normal, true)) state = normal;
      }
    }
    if (!state) return false;
    this.focus = s;
    this.focusState = state;
    this.holdOn = null;
    return this.begin(requested);
  }

  /** Lab and sandbox (`fling=0`): the kill's throw left out, to see the handoff alone. */
  flingOn = true;

  /** The reward, once a scene (at the kill, or when the scene says: `api.reward`, the grenade's kick). */
  give(run: Run): void {
    if (run.rewarded) return;
    run.rewarded = true;
    const p = this.w.ctx.player;
    const r = reward(p.health, p.maxHealth, p.armor);
    if (r.health > 0) p.heal(r.health);
    p.addArmor(r.armour);
    run.gaveHealth = r.health;
    run.gaveArmour = r.armour;
    const label = run.scene.takedown || isTakedownId(run.scene.id) ? 'TAKEDOWN' : 'EXECUTED';
    this.w.ctx.hud.feed(`${label}  +${r.health} HEALTH  +${r.armour} ARMOUR`, PROMPT_COLOR);
  }

  /** The player is free: hands out, the gun up, the camera its own, untouchable for `GRACE` more (none when aborted). */
  private finish(run: Run, aborted: boolean, grace: boolean): void {
    const { ctx } = this.w;
    if (run.freed) return;
    run.freed = true;
    run.fours?.end();
    if (!run.scene.air || !run.drawn) ctx.viewmodel.execHands?.own(false);
    ctx.render.setViewOccluder?.(null);
    if (!run.drawn) {
      run.drawn = true;
      ctx.weapons.setHolstered(false);
    }
    this.restoreFov(run);
    // A scene may turn the player past a full turn (the spin cut): the yaw goes back to within half a turn of where it
    // started. The same direction, so nothing on screen moves (the arms' sway reads the turn through `wrapAngle`).
    const p = ctx.player;
    p.yaw = run.yaw0 + wrapAngle(p.yaw - run.yaw0);
    // Let go mid-carry inside something (an abort on a frame the capsule grazes a corner): back to the last clear spot.
    if (run.scene.steps && run.scene.steps.length > 0 && p.parked && playerBlocked(ctx.physics, p.position)) p.carry(run.lastClear);
    // An interrupted hop returns to its clear takeoff spot unless another system has moved the player.
    if (aborted && run.scene.hop && run.t > run.scene.hop.takeoff && run.t < run.scene.killAt
      && p.parked && p.position.equals(run.carried)) p.carry(run.spot);
    this.lookEnd.copy(p.forward);
    this.lookLeft = LOOK_AFTER;
    this.metrics.lookAfter = 0;
    if (ctx.player.parked) ctx.player.unpark(grace ? GRACE : 0);
    this.graceUntil = ctx.time.playerElapsed + (grace ? GRACE : 0);
    if (this.run === run) this.run = null;
    if (!aborted && run.scene.tail && run.scene.tail > 0 && !run.killed) {
      // A full list of fuses: the oldest goes off now (its kill, then retired), so none is ever dropped with a man in it.
      if (this.tails.length >= MAX_TAILS) {
        const old = this.tails[0]!;
        if (!old.killed && old.e.alive) this.kill(old, old.scene.kill ?? DEFAULT_KILL);
        this.retire(old, true);
      }
      this.tails.push(run);
    } else {
      this.retire(run, aborted);
    }
    ctx.events.emit('execution:end', { enemy: run.e, kind: run.scene.id, aborted });
  }

  /** A run is over for good: off the tail list, its end hook run, its man his own again. Once, whatever calls it. */
  private retire(run: Run, aborted: boolean): void {
    if (run.retired) return;
    run.retired = true;
    this.cutSounds(run, Infinity);
    const i = this.tails.indexOf(run);
    if (i >= 0) this.tails.splice(i, 1);
    run.scene.hooks?.end?.(run.api, aborted);
    this.release(run);
  }

  /** He is no longer the scene's: alive (the tail's man, or a reset), his own body again. */
  private release(run: Run): void {
    const e = run.e;
    if (run.holding && run.limb) this.w.ctx.gore.holdPart?.(run.limb, null);
    run.holding = false;
    run.s.executing = null;
    if (run.ragdoll) this.w.ctx.gore.holdDown?.(run.char, false);
    // Killed, and alive again: the pool has given the body to someone new.
    if (!e.alive || run.killed) return;
    e.scriptedNpc = e.carried = e.pinned = false;
    e.damageFilter = null;
    e.mode = 'flow';
  }

  /**
   * A level script, a teleport or the game state takes over mid-scene: the kill happens now if it has not (so the counts stay
   * right), and the player is free with no grace. The camera is left where the script wants it.
   */
  abort(_reason: string): void {
    this.clearInstinct();
    // The scene, and every fuse still burning: each man killed now if he is not dead, each run retired once.
    const run = this.run;
    if (run) {
      run.scene.hooks?.abort?.(run.api);
      if (!run.killed && run.e.alive) this.kill(run, run.scene.kill ?? DEFAULT_KILL);
      this.finish(run, true, false);
    }
    for (let i = this.tails.length - 1; i >= 0; i--) {
      const t = this.tails[i]!;
      t.scene.hooks?.abort?.(t.api);
      if (!t.killed && t.e.alive) this.kill(t, t.scene.kill ?? DEFAULT_KILL);
      this.retire(t, true);
    }
  }

  private restoreFov(run: Run): void {
    const { render } = this.w.ctx;
    if (render.viewCamera.fov !== run.viewFov0) {
      render.viewCamera.fov = run.viewFov0;
      render.viewCamera.updateProjectionMatrix();
    }
  }

  // -------------------------------------------------------------------------------------------
  // Late: as the frame is drawn
  // -------------------------------------------------------------------------------------------

  private readonly late = (): void => {
    const run = this.run;
    const hands = this.w.ctx.viewmodel?.execHands;
    if (!run || !hands) {
      this.w.ctx.render.setViewOccluder?.(null);
      this.trackBones(this.focus?.e.char ?? null);
      return;
    }
    const { render } = this.w.ctx;
    const sc = run.scene;
    const t = run.t;
    const cam = render.camera;
    const view = render.viewCamera;
    // One field of view for both cameras: the world eased to the scene's over the glide and back from drawAt, the arms'
    // the same once the gun is down.
    const target = sc.fov ?? SCENE_FOV;
    const wIn = smoothstep(0, glideOf(sc), t);
    // Back by the end of the scene, exactly: at release the camera's own takes over with nothing left to snap (a sudden
    // change of view there smeared one frame black through the renderer's history).
    const wOut = 1 - smoothstep(sc.drawAt, Math.min(sc.drawAt + FOV_BACK, sc.length), t);
    const wf = Math.min(wIn, wOut);
    const fov = cam.fov + (target - cam.fov) * wf;
    if (Math.abs(fov - cam.fov) > 1e-4) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    // A `sheathed` scene has the sword in the hands from the tap: its arms' camera goes over with the glide.
    const handsActive = (sc.air || sc.sheathed === true || t >= (sc.haul ? HAUL_HANDS : HOLSTERED)) && t < sc.drawAt;
    const armsFov = !handsActive ? armsFovNow(view, run.viewFov0) : sc.sheathed ? run.viewFov0 + (cam.fov - run.viewFov0) * wIn : cam.fov;
    if (Math.abs(view.fov - armsFov) > 1e-4) {
      view.fov = armsFov;
      view.updateProjectionMatrix();
    }
    render.setViewOccluder?.(handsActive ? run.char.root : null);
    if (sc.air && run.drawn) return;
    if (run.fours) {
      run.fours.beforeDraw(t);
      return;
    }
    // Inside a `turns` window a palm on the pommel slides round it (`ExecHands.slideOnEnds`); everywhere else it is rigid.
    (hands as unknown as MaybeHands).slideOnEnds?.(inWindows(sc.turns, t));
    sc.hooks?.pose?.(run.api, t);
    this.handTargets(run, hands);
    sc.hooks?.frame?.(run.api, t, this.w.ctx.time.playerDt);
    // A hand on the prop's other grip goes there now: the prop's own hand is placed (its keys, then the hook).
    this.gripHands(run, hands as unknown as MaybeHands);
    // The player's clock for the hand layer's own ageing (piece E2's afterimage ribbon); the stage A layer ignores it.
    (hands as unknown as { solve(now?: number): void }).solve(this.w.ctx.time.playerElapsed);
    this.measure(run, hands);
  };

  /** Each hand keyed `{ grip, socket }` put on that socket of the prop (piece E2's `gripTarget`), blended with its other key. */
  private gripHands(run: Run, hands: MaybeHands): void {
    for (const side of SIDES) {
      const keys = side === 'R' ? run.scene.right : run.scene.left;
      if (keys.length === 0 || run.t > run.scene.length) continue;
      span(keys, run.t, _span);
      const a = keys[_span.a]!, b = keys[_span.b]!;
      const ga = 'grip' in a.at, gb = 'grip' in b.at;
      if (!ga && !gb) continue;
      const h = side === 'R' ? hands.R : hands.L;
      if (!this.wristFor(run, hands, a, _gpa, _gqa) || !this.wristFor(run, hands, b, _gpb, _gqb)) continue;
      h.position.lerpVectors(_gpa, _gpb, _span.u);
      h.quaternion.slerpQuaternions(_gqa, _gqb, _span.u);
    }
  }

  /** The wrist frame a key asks for (view space): the prop's socket for a grip key (false without E2), else its anchor. */
  private wristFor(run: Run, hands: MaybeHands, k: HandKey, p: THREE.Vector3, q: THREE.Quaternion): boolean {
    if ('grip' in k.at) {
      if (!hands.gripTarget || !hasProp(hands, k.at.grip) || !hands.propShown(k.at.grip)) return false;
      return hands.gripTarget(k.at.grip, k.at.socket, p, q) !== false;
    }
    this.anchor(run, k, _pa, _palm, _fing);
    wristFrame(_pa, _palm, _fing, p, q);
    return true;
  }

  /** Each hand's target from its keys: a spot on the screen, or a point on him found again now. */
  private handTargets(run: Run, hands: ExecHands): void {
    this.handSide(run, run.scene.right, hands, 'R');
    this.handSide(run, run.scene.left, hands, 'L');
  }

  private handSide(run: Run, keys: readonly HandKey[], hands: ExecHands, side: 'L' | 'R'): void {
    const h = side === 'R' ? hands.R : hands.L;
    if (keys.length === 0 || run.t > run.scene.length) {
      h.shown = false;
      return;
    }
    span(keys, run.t, _span);
    const a = keys[_span.a]!, b = keys[_span.b]!;
    const u = _span.u;
    if (run.scene.smooth && _span.a !== _span.b) this.smoothHand(run, keys, run.t);
    else {
      this.anchor(run, a, _pa, _palm, _fing);
      _c.copy(_palm);
      _d.copy(_fing);
      this.anchor(run, b, _pb, _palm, _fing);
      _pa.lerp(_pb, u);
      _c.lerp(_palm, u).normalize();
      _d.lerp(_fing, u).normalize();
    }
    hands.setHand(side, _pa, _c, _d);
    const pose = h.pose;
    for (let i = 0; i < pose.length; i++) pose[i] = a.pose[i]! + (b.pose[i]! - a.pose[i]!) * u;
    h.trigger = (a.trigger ?? 0) + ((b.trigger ?? 0) - (a.trigger ?? 0)) * u;
    h.shown = true;
  }

  /**
   * A smooth scene's hand (`ExecScene.smooth`): its palm centre and palm and finger directions on one smooth curve through
   * the keys either side of `t` and their neighbours (scene.ts `smoothSegment`, each number on its own), into `_pa`, `_c`,
   * `_d`. Read from the four keys' anchors as they stand now.
   */
  private smoothHand(run: Run, keys: readonly HandKey[], t: number): void {
    const a = segmentAt(keys, t);
    const n = keys.length;
    for (let j = 0; j < 4; j++) {
      const i = a - 1 + j;
      if (i < 0 || i >= n) {
        _sk[j]!.set(NaN, NaN, NaN);
        _sp[j]!.set(NaN, NaN, NaN);
        _sf[j]!.set(NaN, NaN, NaN);
        continue;
      }
      this.anchor(run, keys[i]!, _sk[j]!, _sp[j]!, _sf[j]!);
    }
    for (let c = 0; c < 3; c++) {
      _pa.setComponent(c, smoothSegment(keys, a, t, _sk[0]!.getComponent(c), _sk[1]!.getComponent(c), _sk[2]!.getComponent(c), _sk[3]!.getComponent(c)));
      _c.setComponent(c, smoothSegment(keys, a, t, _sp[0]!.getComponent(c), _sp[1]!.getComponent(c), _sp[2]!.getComponent(c), _sp[3]!.getComponent(c)));
      _d.setComponent(c, smoothSegment(keys, a, t, _sf[0]!.getComponent(c), _sf[1]!.getComponent(c), _sf[2]!.getComponent(c), _sf[3]!.getComponent(c)));
    }
    _c.normalize();
    _d.normalize();
  }

  /** A key's palm centre (view space) and its palm and finger directions (view space) into the three outs. */
  private anchor(run: Run, k: HandKey, at: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3): void {
    const rig = this.w.ctx.viewmodel;
    if ('grip' in k.at) {
      // Placed for real after the frame hook (`gripHands`); until then, at the right hand's palm, where the prop hangs.
      const holder = this.w.ctx.viewmodel.execHands!.R;
      palmOf(holder.position, holder.quaternion, at);
      palm.set(k.palm[0], k.palm[1], k.palm[2]);
      fingers.set(k.fingers[0], k.fingers[1], k.fingers[2]);
      return;
    }
    if ('view' in k.at) {
      at.set(k.at.view[0], k.at.view[1], k.at.view[2]);
      palm.set(k.palm[0], k.palm[1], k.palm[2]);
      fingers.set(k.fingers[0], k.fingers[1], k.fingers[2]);
      return;
    }
    victimPoint(run.char, k.at.on, k.at.off, _a);
    rig.toView?.(_a, at);
    this.dirToView(bodyDir(run.e.yaw, k.palm, palm), palm);
    this.dirToView(bodyDir(run.e.yaw, k.fingers, fingers), fingers);
  }

  /** A world direction to view space: into the world camera's frame, then out of the arms' camera's. */
  private dirToView(d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const { camera, viewCamera } = this.w.ctx.render;
    out.copy(d).transformDirection(camera.matrixWorldInverse);
    return out.transformDirection(viewCamera.matrixWorld);
  }

  // -------------------------------------------------------------------------------------------
  // Metrics (build plan section 5): measured every drawn frame of a scene
  // -------------------------------------------------------------------------------------------

  private trackBones(char: CharacterInstance | null): void {
    if (!char) {
      this.lastBonesOk = false;
      this.lastBonesChar = null;
      return;
    }
    for (let i = 0; i < WATCH.length; i++) this.lastBones[i]!.setFromMatrixPosition(char.bones[WATCH[i]!]!.matrixWorld);
    this.lastBonesOk = true;
    this.lastBonesChar = char;
  }

  /** Worst metres any watched bone moved since the frame before (`jumpBone`: which). */
  private boneJump(char: CharacterInstance): number {
    let worst = 0;
    for (let i = 0; i < WATCH.length; i++) {
      // A part cut off (a head taken on the kill frame) leaves with the cut, not with a jump of his pose: left out.
      if (char.severed.size > 0 && char.severed.has(char.rig.bones[WATCH[i]!]!.region)) continue;
      _a.setFromMatrixPosition(char.bones[WATCH[i]!]!.matrixWorld);
      const d = _a.distanceTo(this.lastBones[i]!);
      if (d > worst) {
        worst = d;
        this.jumpBone = WATCH[i]!;
      }
    }
    return worst;
  }
  private jumpBone = -1;
  private startPhysical = false;
  /** `victimStill`: each trunk bone's place last frame and its run of still seconds; `handsPlanted`'s landing spots. */
  private readonly stillAt = TRUNK.map(() => new THREE.Vector3());
  private readonly stillRun = TRUNK.map(() => 0);
  private stillRunOf: Run | null = null;
  private readonly plantFrom = [new THREE.Vector3(), new THREE.Vector3()];
  private plantOn = false;

  /** `victimStill` and `handsPlanted` for this drawn frame (him alive). */
  private measureAlive(run: Run): void {
    const m = this.metrics;
    const { ctx } = this.w;
    const char = run.char;
    const fresh = this.stillRunOf !== run;
    if (fresh) {
      this.stillRunOf = run;
      this.plantOn = false;
      for (let i = 0; i < TRUNK.length; i++) this.stillRun[i] = 0;
    }
    if (!run.e.alive || run.killed) return;
    const dt = Math.max(1e-4, ctx.time.dt);
    for (let i = 0; i < TRUNK.length; i++) {
      _a.setFromMatrixPosition(char.bones[TRUNK[i]!]!.matrixWorld);
      if (!fresh) {
        this.stillRun[i] = _a.distanceTo(this.stillAt[i]!) < STILL_SPEED * dt ? this.stillRun[i]! + dt : 0;
        m.victimStill = Math.max(m.victimStill, this.stillRun[i]!);
      }
      this.stillAt[i]!.copy(_a);
    }
    const anim = char.anim as unknown as { plantAt?(side: 1 | -1, out: THREE.Vector3): boolean };
    if (!anim.plantAt || !anim.plantAt(1, _b) || !anim.plantAt(-1, _b)) {
      this.plantOn = false;
      return;
    }
    const first = !this.plantOn;
    this.plantOn = true;
    const hp = m.handsPlanted ?? (m.handsPlanted = { gap: 0, slide: 0 });
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      palmPoint(char.bones[side > 0 ? HB.handL : HB.handR]!, side, char.rig.height, _c);
      // The floor under the palm, from the world; where the animator pinned it if the world has none there.
      _floorOrigin.copy(_c);
      _floorOrigin.y += 0.3;
      const floorY = ctx.physics.raycastInto(_floorOrigin, _down, 0.8, CG.World, _ray) ? _ray.point.y : (anim.plantAt(side, _b), _b.y);
      hp.gap = Math.max(hp.gap, Math.abs(_c.y - floorY) * 100);
      if (first) this.plantFrom[k]!.copy(_c);
      else hp.slide = Math.max(hp.slide, Math.hypot(_c.x - this.plantFrom[k]!.x, _c.z - this.plantFrom[k]!.z) * 100);
    }
  }

  private measure(run: Run, hands: ExecHands): void {
    const m = this.metrics;
    const { ctx } = this.w;
    const t = run.t;
    const char = run.char;
    m.frames++;
    // Every watched bone: it is redrawn from here anyway (the scene's own matrices).
    char.root.updateMatrixWorld(true);
    const down = ctx.gore.downed?.(char);
    const liveRagdoll = run.e.downed || (down != null && !down.led);
    const handedOffNow = !run.handedOff && ((run.killed && run.sinceKill === 0) || (!run.ragdoll && liveRagdoll));
    if (this.lastBonesOk && this.lastBonesChar === char) {
      const jump = this.boneJump(char);
      if (m.frames === 1) {
        m.beginJump = jump * 100;
        m.beginJumpBone = this.jumpBone;
        m.wasPhysical = this.startPhysical;
      }
      if (handedOffNow) {
        m.handoffJump = jump * 100;
        this.afterLeft = AFTER_FRAMES;
      } else if (this.afterLeft > 0) {
        const dt = Math.max(1e-4, ctx.time.playerDt);
        m.speedAfter = Math.max(m.speedAfter, jump / dt);
        this.afterLeft--;
      }
    }
    if (handedOffNow) run.handedOff = true;
    if (run.killed) run.sinceKill++;
    this.trackBones(char);
    this.measureAlive(run);
    // The camera and him.
    const camPos = ctx.render.camera.position;
    for (let i = 0; i < WATCH.length; i++) m.camNearest = Math.min(m.camNearest, this.lastBones[i]!.distanceTo(camPos));
    _a.setFromMatrixPosition(char.bones[HB.neck]!.matrixWorld);
    m.camNearest = Math.min(m.camNearest, _a.distanceTo(camPos));
    // The two cameras.
    const cam = ctx.render.camera;
    const view = ctx.render.viewCamera;
    const tanW = Math.tan((cam.fov * Math.PI) / 360);
    const tanV = Math.tan((view.fov * Math.PI) / 360);
    const glide = glideOf(run.scene);
    if (t >= glide && t < run.scene.drawAt) {
      const r = tanW / tanV;
      if (Math.abs(r - 1) > Math.abs(m.fovRatio - 1)) m.fovRatio = r;
    }
    // The hands: on their anchors, the wrist bends, and the sleeve's cut end out of shot.
    for (const side of SIDES) {
      const h = side === 'L' ? hands.L : hands.R;
      if (!h.shown) continue;
      const end = side === 'L' ? hands.endL : hands.endR;
      _b.copy(end).sub(view.position);
      if (inView(_b, tanV, view.aspect)) m.armEndSeen = true;
      const keys = side === 'L' ? run.scene.left : run.scene.right;
      span(keys, t, _span);
      // Procedurally posed hands can be visible without any anchor keys.
      const a = keys[_span.a], b = keys[_span.b];
      if (t >= glide && a && b && 'on' in a.at && 'on' in b.at && (_span.a === _span.b || (a.at.on === b.at.on))) {
        // Where the palm is now (from the solved hand) against where the anchor says it should be.
        palmOf(h.position, h.quaternion, _c);
        this.anchor(run, b, _pb, _palm, _fing);
        if (_span.a !== _span.b) {
          this.anchor(run, a, _pa, _palm, _fing);
          _pb.lerp(_pa, 1 - _span.u);
        }
        const err = _c.distanceTo(_pb) * 100;
        if (side === 'L') m.contactErrL = Math.max(m.contactErrL, err);
        else m.contactErrR = Math.max(m.contactErrR, err);
      }
      const bend = wristBend(hands, side);
      if (side === 'L') m.wristL = Math.max(m.wristL, bend);
      else m.wristR = Math.max(m.wristR, bend);
    }
    // A held gun or knife about its barrel (its -Z): each frame's turn split into a swing and a twist about the barrel, and
    // the twists added up from the frame it was first shown (excluding deliberate `turns` windows).
    const insideTurns = overlapShare(run.scene.turns, run.prev, t);
    for (let i = 0; i < PROP_IDS.length; i++) {
      const id = PROP_IDS[i]!;
      const roll = this.roll[i]!;
      if (!hands.propShown(id)) {
        roll.on = false;
        continue;
      }
      const model = hands.prop(id);
      if (!model) {
        roll.on = false;
        continue;
      }
      model.root.updateMatrixWorld(true);
      _m.copy(model.root.matrixWorld).decompose(_p, _q, _s);
      if (roll.on) {
        _q2.copy(roll.q).invert().premultiply(_q);
        _a.set(0, 0, -1).applyQuaternion(_q);
        const twist = 2 * Math.atan2(_q2.x * _a.x + _q2.y * _a.y + _q2.z * _a.z, _q2.w);
        roll.sum += wrapAngle(twist) * (1 - insideTurns);
        m.gunRoll = Math.max(m.gunRoll, Math.abs(THREE.MathUtils.radToDeg(roll.sum)));
      } else {
        roll.on = true;
        roll.sum = 0;
      }
      roll.q.copy(_q);
    }
    this.measureKatana(run, hands as unknown as MaybeHands);
    // The steps: the player where the carry puts them, as the frame is drawn.
    if (run.scene.steps && run.scene.steps.length > 0) {
      this.carryPoint(run, Math.min(t, run.scene.length), _a);
      m.stepErr = Math.max(m.stepErr, _a.distanceTo(ctx.player.position) * 100);
    }
    // The contact the scene names (`contact`): how far its prop's socket is from the point on him, at that moment. Frames
    // rarely fall on it, so the socket and the point are each read on the frames either side and both carried to the
    // moment itself: the first frame after it alone is up to a frame late (20 cm at 18 m/s for a contact exact in time).
    const ct = run.scene.contact;
    // Before the moment each frame is kept; the first frame at or after it measures.
    if (ct && (t < ct.t || run.prev < ct.t)) {
      const mh = hands as unknown as MaybeHands;
      const model = ct.prop && hasProp(mh, ct.prop) && mh.propShown(ct.prop) ? mh.prop(ct.prop) : null;
      const socket = model?.sockets[ct.socket ?? 'muzzle'];
      if (socket) {
        socket.updateWorldMatrix(true, false);
        viewToWorld(ctx, _b.setFromMatrixPosition(socket.matrixWorld), _c);
        victimPoint(char, ct.at, ct.off, _d);
        if (t >= ct.t) {
          const prevOk = this.contactRun === run && this.contactT < ct.t && t > this.contactT;
          const u = prevOk ? (ct.t - this.contactT) / (t - this.contactT) : 1;
          if (prevOk) {
            _c.lerpVectors(this.contactS, _c, u);
            _d.lerpVectors(this.contactV, _d, u);
          }
          m.muzzleGap = _c.distanceTo(_d) * 100;
          this.contactRun = null;
        } else {
          this.contactRun = run;
          this.contactT = t;
          this.contactS.copy(_c);
          this.contactV.copy(_d);
        }
      } else if (t < ct.t) this.contactRun = null;
    }
    // Walls: the player's capsule at the spot; his trunk's bones inside the world.
    if (ctx.physics.overlapCapsule(_a.set(ctx.player.position.x, ctx.player.position.y + 0.9, ctx.player.position.z), 0.3, 0.45, CG.World)) m.playerThroughWall = true;
    for (const bone of TRUNK) {
      _a.setFromMatrixPosition(char.bones[bone]!.matrixWorld);
      if (ctx.physics.overlapCapsule(_a, 0.08, 0, CG.World)) m.victimThroughWall = true;
    }
  }

  /**
   * The katana while it is shown: its twist about its length (`bladeRoll`, or `bladeTurn` inside the scene's `turns`), the
   * left palm on its other grip (`gripErrL`), and one history row (world) for the per-cut numbers of `readMetrics`.
   */
  private measureKatana(run: Run, hands: MaybeHands): void {
    const m = this.metrics;
    const propId = run.scene.weapons?.includes('furrow') ? 'furrow' : run.bladeProp;
    const model = hasProp(hands, propId) && hands.propShown(propId) ? hands.prop(propId) : null;
    if (!model) {
      this.bladeOn = false;
      return;
    }
    const ctx = this.w.ctx;
    const t = run.t;
    model.root.updateMatrixWorld(true);
    _m.copy(model.root.matrixWorld).decompose(_p, _q, _s);
    if (this.bladeOn) {
      _q2.copy(this.bladeQ).invert().premultiply(_q);
      _a.set(0, 0, -1).applyQuaternion(_q);
      const twist = wrapAngle(2 * Math.atan2(_q2.x * _a.x + _q2.y * _a.y + _q2.z * _a.z, _q2.w));
      // Split by how much of this frame lies inside the scene's turns, so a turn's edge frames are not lost to either side.
      const inside = overlapShare(run.scene.turns, run.prev, t);
      this.bladeIn += twist * inside;
      this.bladeOut += twist * (1 - inside);
    } else {
      this.bladeOn = true;
      if (Number.isNaN(m.bladeRoll)) m.bladeRoll = m.bladeTurn = 0;
    }
    this.bladeQ.copy(_q);
    m.bladeRoll = Math.max(m.bladeRoll, Math.abs(THREE.MathUtils.radToDeg(this.bladeOut)));
    m.bladeTurn = Math.abs(THREE.MathUtils.radToDeg(this.bladeIn));
    // The left palm on its socket of the hilt, while its keys hold it there.
    const keys = run.scene.left;
    if (keys.length > 0 && hands.L.shown && t >= glideOf(run.scene)) {
      span(keys, t, _span);
      const a = keys[_span.a]!, b = keys[_span.b]!;
      if ('grip' in a.at && 'grip' in b.at && a.at.grip === 'katana' && b.at.grip === 'katana') {
        const sock = model.sockets[_span.u < 0.5 ? a.at.socket : b.at.socket];
        if (sock) {
          sock.updateWorldMatrix(true, false);
          hands.root.updateMatrixWorld(true);
          _m.copy(hands.root.matrixWorld).invert().multiply(sock.matrixWorld);
          // A grip socket is a wrist frame (`ExecHands.gripTarget`): its palm, not its origin, is where the palm belongs.
          // Turned sockets (`gripLturn`) carry their turn in the frame, so palm against palm holds for every one.
          _m.decompose(_a, _kq, _s);
          palmOf(_a, _kq, _b);
          palmOf(hands.L.position, hands.L.quaternion, _c);
          const err = _c.distanceTo(_b) * 100;
          m.gripErrL = Number.isNaN(m.gripErrL) ? err : Math.max(m.gripErrL, err);
        }
      }
    }
    // One row of the history: the point and the cutting part, the edge, a flat face and the blade's line, in the world, and
    // the point in the player's frame.
    const tip = model.sockets.tip, mono = model.sockets.mono;
    if (!tip || !mono || this.histN >= HIST) return;
    tip.updateWorldMatrix(true, false);
    mono.updateWorldMatrix(true, false);
    viewToWorld(ctx, _b.setFromMatrixPosition(tip.matrixWorld), _kt);
    // The point in the player's own frame (the arms' camera's: the eye), so a body turn is not blade motion (cutMetrics.ts).
    _kb.copy(_b).applyMatrix4(ctx.render.viewCamera.matrixWorldInverse);
    viewToWorld(ctx, _b.setFromMatrixPosition(mono.matrixWorld), _km);
    // The Tachi's blade runs along its model's -Z with the edge on -Y (models/sword.ts); its flats face +-X.
    this.dirToWorld(_ke.set(0, -1, 0).applyQuaternion(_q), _ke);
    this.dirToWorld(_kf.set(1, 0, 0).applyQuaternion(_q), _kf);
    this.dirToWorld(_kd.set(0, 0, -1).applyQuaternion(_q), _kd);
    writeRow(this.hist, this.histN++, t, _kt, _km, _ke, _kf, _kd, _kb);
  }

  /** A view-space direction to the world: the inverse of `dirToView`. */
  private dirToWorld(d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const { camera, viewCamera } = this.w.ctx.render;
    out.copy(d).transformDirection(viewCamera.matrixWorldInverse);
    return out.transformDirection(camera.matrixWorld);
  }

  /**
   * The blood shake's line (`api.flick`): from the katana's point dropped to the floor, along the way the point moved on the
   * last frame (flat), `length` metres; gore lays it (piece E3: blood, or a scorch with the energy blade). The metrics keep
   * the snap, the length and how far from the player's feet it starts.
   */
  flick(run: Run, length: number): void {
    const ctx = this.w.ctx;
    const p = ctx.player;
    const n = this.histN;
    if (n >= 2) {
      tipOf(this.hist, n - 1, _kt);
      tipOf(this.hist, n - 2, _km);
      _kd.subVectors(_kt, _km).setY(0);
    } else {
      // No katana drawn (piece E2 missing): ahead and to the right of the player, along their right.
      _kt.copy(p.position).addScaledVector(p.forward, 0.9);
      _kd.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    }
    if (_kd.lengthSq() < 1e-8) _kd.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    _kd.normalize();
    _ke.set(_kt.x, _kt.y + 0.05, _kt.z);
    _kt.y = ctx.physics.raycastInto(_ke, _down, 3, CG.World, _ray) ? _ray.point.y : p.position.y;
    (ctx.gore as MaybeGore).flickLine?.(_kt.clone(), _kd.clone(), length, run.energy ? 'scorch' : 'blood');
    this.metrics.flick = { snap: fastRun(this.hist, n), length, fromFeet: Math.hypot(_kt.x - p.position.x, _kt.z - p.position.z) };
  }

  /** The numbers of the last scene, with where he lies now (`landed`), and the katana's per-cut numbers. */
  readMetrics(): ExecMetrics {
    const m = this.metrics;
    const run = this.lastRun;
    if (run) {
      _a.setFromMatrixPosition(run.char.bones[HB.hips]!.matrixWorld);
      m.landed = Math.hypot(_a.x - run.vAt.x, _a.z - run.vAt.z);
      if (this.histN > 0 || (run.scene.cuts?.length ?? 0) > 0) {
        const slice = Number.isFinite(this.sliceAt)
          ? { at: this.sliceAt, point: this.slicePoint.toArray() as [number, number, number], normal: this.sliceNormal.toArray() as [number, number, number] }
          : null;
        const c = cutMetrics(this.hist, this.histN, run.scene.cuts ?? [], slice);
        m.edgeLead = c.edgeLead;
        m.leads = c.leads;
        m.windup = c.windup;
        m.cutTip = c.cutTip;
        m.stop = c.stop;
        m.planeErr = c.planeErr;
      }
    }
    return { ...m };
  }

  /** The last scene run (for `readMetrics`). */
  get lastRun(): Run | null {
    return this.run ?? this.tails[this.tails.length - 1] ?? this.last;
  }

  // For the Api.
  limbOf(run: Run): CorpseHit | null {
    return run.limb;
  }
}

const PROP_IDS = PROP_IDS_ALL;
const SIDES: readonly ('L' | 'R')[] = ['L', 'R'];
const _n = new THREE.Vector3();
const _gpa = new THREE.Vector3();
const _gpb = new THREE.Vector3();
const _gqa = new THREE.Quaternion();
const _gqb = new THREE.Quaternion();
const _kt = new THREE.Vector3();
const _km = new THREE.Vector3();
const _ke = new THREE.Vector3();
const _kf = new THREE.Vector3();
const _kd = new THREE.Vector3();
const _kq = new THREE.Quaternion();
const _kb = new THREE.Vector3();

/** The share of the frame from `a` to `b` that lies inside these windows (0..1). */
function overlapShare(w: readonly { from: number; to: number }[] | undefined, a: number, b: number): number {
  if (!w || w.length === 0) return 0;
  if (b - a <= 1e-9) {
    for (const x of w) if (b >= x.from && b <= x.to) return 1;
    return 0;
  }
  let inside = 0;
  for (const x of w) inside += Math.max(0, Math.min(b, x.to) - Math.max(a, x.from));
  return Math.min(1, inside / (b - a));
}

/**
 * The hand layer as the katana's scenes use it: piece E2 adds the katana and the sheath as props, a socket to hang a prop
 * from, the other hand on a grip, and the blade's clip, ribbon, blood and beam. Optional here, so this piece builds and
 * runs before E2 lands; with E2 merged these are its own members.
 */
type MaybeHands = Omit<ExecHands, 'prop' | 'propShown' | 'setProp' | 'gripTarget' | 'slideOnEnds'> & {
  slideOnEnds?(on: boolean): void;
  prop(id: PropId): Model;
  propShown(id: PropId): boolean;
  setProp(id: PropId, hand: 'L' | 'R', show: boolean, socket?: string): void;
  setKatana?(o: { energy: boolean }): void;
  setBladeProp?(id: 'katana' | 'claymore'): void;
  gripTarget?(id: PropId, socket: string, outPosition: THREE.Vector3, outQuaternion: THREE.Quaternion): boolean | void;
  clipBlade?(metres: number | null): void;
  trail?(on: boolean, life?: number): void;
  bladeBlood?(amount: number): void;
  beam?(amount: number): void;
};

/** Props each hand layer has, found once (the three of stage A; katana, claymore, and sheath once E2 is in). */
const PROPS_OF = new WeakMap<object, Set<PropId>>();
const ALL_PROPS: readonly PropId[] = ['pistol', 'knife', 'grenade', 'katana', 'claymore', 'sheath'];
function hasProp(hands: MaybeHands, id: PropId): boolean {
  // The Furrow is lazy. Probing the ordinary set must not build it.
  if (id === 'furrow') return 'fitFurrow' in hands;
  let set = PROPS_OF.get(hands);
  if (!set) {
    // Stage A's three are in every layer; the katana's are probed (a layer without them throws or returns nothing).
    set = new Set<PropId>(PROP_IDS_ALL);
    for (const p of ALL_PROPS) {
      if (set.has(p)) continue;
      try {
        if (hands.prop(p)) set.add(p);
      } catch {
        // Not a prop of this layer.
      }
    }
    PROPS_OF.set(hands, set);
  }
  return set.has(id);
}

/** Gore as the katana's scenes use it (piece E3, optional until it lands). */
type MaybeGore = {
  precut?(char: CharacterInstance, planes: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[], opts?: SliceOpts, vaporize?: boolean): void;
  cutLine?(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, glow?: boolean, plates?: readonly THREE.Mesh[]): void;
  tearOpen?(char: CharacterInstance, from: THREE.Vector3, to: THREE.Vector3, damage: DamageInfo): void;
  throatSpray?(char: CharacterInstance, dir: THREE.Vector3, opts?: { beats?: number; reach?: number; vaporize?: boolean; pulse?: boolean }): void;
  flickLine?(from: THREE.Vector3, dir: THREE.Vector3, length: number, kind?: 'blood' | 'scorch'): void;
};

/** `DamageInfo.sliceOpts` (piece E3): more planes, the hold, the speeds apart and along the cut. */
type SliceOpts = NonNullable<DamageInfo['sliceOpts']>;
type DamageWithSlice = DamageInfo & { sliceOpts?: SliceOpts };

const TRUNK: readonly number[] = [HB.head, HB.chest, HB.hips];

/** The kill when a scene has none of its own and must still end with one (an abort, a tail that ran out). */
const DEFAULT_KILL: KillSpec = { type: 'melee', region: 'chest', at: 'sternum', dir: [0, 0, -1], force: 40, over: 20 };

/** Where `api.sever` strikes for each region it is asked for (the hit's point: the cut piece's push, its stump's blood). */
const SEVER_AT: Partial<Record<GoreRegion, VictimPoint>> = {
  head: 'head', armR: 'shoulderR', armL: 'shoulderL', forearmR: 'forearmR', forearmL: 'forearmL', handR: 'wristR', handL: 'wristL',
};

/** The damage region a point on him is in. */
function regionOf(p: VictimPoint): GoreRegion {
  switch (p) {
    case 'crown': case 'head': case 'chin': return 'head';
    case 'belly': case 'hips': return 'abdomen';
    case 'shoulderL': return 'armL';
    case 'shoulderR': return 'armR';
    case 'forearmL': case 'wristL': return 'forearmL';
    case 'forearmR': case 'wristR': return 'forearmR';
    case 'kneeL': case 'ankleL': return 'shinL';
    case 'kneeR': case 'ankleR': return 'shinR';
    default: return 'chest';
  }
}

const _fw = new THREE.Vector3();
/**
 * The wrist's bend, degrees: the angle between the forearm's line and the hand's own line (its -Z), as
 * tools/scripts/hands-grips.mjs measures it. Read from the arm's bones after the solve.
 */
function wristBend(hands: ExecHands, side: 'L' | 'R'): number {
  const arm = hands.arm(side);
  const fore = arm.bones[1]!;
  const hand = arm.bones[3]!;
  // The forearm's line seen in the hand's frame: extension (back of the hand toward the forearm) and deviation, the worse.
  _fw.subVectors(hand.position, fore.position).normalize().applyQuaternion(_hq.copy(hand.quaternion).invert());
  const ext = Math.atan2(-_fw.y, -_fw.z);
  const dev = Math.atan2(-_fw.x, -_fw.z);
  return THREE.MathUtils.radToDeg(Math.max(Math.abs(ext), Math.abs(dev)));
}
const _hq = new THREE.Quaternion();

/** What a scene's hooks reach: one object, rebound to each run, so nothing is made per frame. */
class Api implements SceneApi {
  /** The katana in the hands (piece E2), through this scene's run. */
  readonly katana: KatanaApi;
  /** Each scene its own: a grenade's tail runs its hooks on its own man, whatever scene is running now. */
  constructor(private readonly x: Executions, private readonly run: Run) {
    this.katana = new KatanaHands(x, run);
  }
  private get r(): Run {
    return this.run;
  }
  get ctx() { return this.x.w.ctx; }
  get enemy(): EnemyInstance { return this.r.e; }
  get char(): CharacterInstance { return this.r.char; }
  get body(): Body { return this.r.body; }
  get stand(): { readonly spot: THREE.Vector3; readonly yaw: number } { return { spot: this.r.spot, yaw: this.r.spotYaw }; }
  get approach() { return this.r.scene.approach; }
  get lane(): THREE.Vector3 | null { return this.r.hasLane ? this.r.lane : null; }
  get limb(): CorpseHit | null { return this.r.limb; }
  point(p: VictimPoint, out: THREE.Vector3): THREE.Vector3 {
    return victimPoint(this.r.char, p, undefined, out);
  }
  toView(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return this.x.w.ctx.viewmodel.toView?.(world, out) ?? out.copy(world);
  }
  hand(side: 'L' | 'R'): { position: THREE.Vector3; quaternion: THREE.Quaternion } {
    const h = this.x.w.ctx.viewmodel.execHands!;
    return side === 'L' ? h.L : h.R;
  }
  prop(id: PropId): Model {
    return (this.x.w.ctx.viewmodel.execHands as unknown as MaybeHands).prop(id);
  }
  killNow(spec?: KillSpec): void {
    const run = this.r;
    this.x.kill(run, spec ?? run.scene.kill ?? DEFAULT_KILL);
  }
  reward(): void {
    this.x.give(this.r);
  }
  explode(at: THREE.Vector3, radius: number, damage: number): void {
    const run = this.r;
    // His death in it, if it kills him, is counted, rewarded and announced as any (`Executions.settle`, from `enemy:killed`).
    if (!run.rewarded && run.e.alive) this.x.give(run);
    // Its freeze-frame and anything its kills set off are the execution's: held off the clock.
    this.x.held(() => this.x.w.ctx.combat.explode(at, {
      radius, damage, kind: 'grenade', source: `execute_${run.scene.id}`, team: 'player', selfDamage: 0, playerPush: 0,
    }));
  }
  sever(region: GoreRegion): void {
    const run = this.r;
    const ctx = this.x.w.ctx;
    victimPoint(run.char, SEVER_AT[region] ?? 'sternum', undefined, _a);
    _b.subVectors(_a, ctx.player.eye).normalize();
    // The energy blade cauterizes what it cuts off: no blood from the stump or the piece (gore's `sever`, `vaporize`).
    const d: DamageInfo = { amount: 0, type: 'melee', point: _a.clone(), dir: _b.clone(), force: 30, source: `execute_${run.scene.id}`, region, vaporize: run.energy || undefined };
    const res = ctx.gore.sever(run.char, region, d);
    run.limb = res?.limb ?? null;
  }
  silence(): void {
    cut(this.x.o, this.r.s);
  }
  headSplit(): HeadSplit | null {
    const run = this.r;
    return this.x.w.ctx.gore.prepareHeadSplit?.(run.char, { seared: run.energy }) ?? null;
  }
  halfSever(intact: V3): void {
    const run = this.r;
    const gore = this.x.w.ctx.gore;
    victimPoint(run.char, 'throat', undefined, _a);
    const keep = bodyDir(run.e.yaw, intact, new THREE.Vector3()).normalize();
    // Light, and over toward the side that still holds it: the blade has just wrenched the head that way.
    _b.copy(keep);
    const d: DamageInfo = { amount: 0, type: 'melee', point: _a.clone(), dir: _b.clone(), force: 6, source: `execute_${run.scene.id}`, region: 'head', vaporize: run.energy || undefined };
    const res = gore.severHanging ? gore.severHanging(run.char, d, keep) : gore.sever(run.char, 'head', d);
    run.limb = res?.limb ?? null;
  }

  // The katana's helpers: his body axes into the world, then E2's hands or E3's gore, each a no-op without them.
  get energy(): boolean { return this.r.energy; }
  topOf(p: VictimPoint, out: THREE.Vector3): THREE.Vector3 {
    return topOf(this.r.char, p, out);
  }
  bodyDir(d: V3, out: THREE.Vector3): THREE.Vector3 {
    return bodyDir(strokeYaw(this.r.scene, this.r.e.yaw), d, out);
  }
  crescent(plane: SlicePlane, start: V3, arc: number, radius: number, kind: SlashKind): void {
    const run = this.r;
    this.x.planeOf(run, plane, _ap, _an);
    bodyDir(strokeYaw(run.scene, run.e.yaw), start, _as).normalize();
    this.x.w.ctx.fx.slash(_ap, _an, _as, arc, radius, kind, run.energy ? 2 : 0.45);
  }
  cutLine(plane: SlicePlane): void {
    const run = this.r;
    const gore = this.x.w.ctx.gore as MaybeGore;
    if (!gore.cutLine || !run.e.alive) return;
    this.x.planeOf(run, plane, _ap, _an);
    const plates = run.e.plates?.filter(p => p.hp > 0 && p.mesh.visible).map(p => p.mesh);
    gore.cutLine(run.char, _ap.clone(), _an.clone(), run.energy, plates);
  }
  precut(planes: readonly SlicePlane[], peel?: { hinge?: KillSpec['hinge']; reveal?: boolean; spray?: boolean; cleave?: boolean }): void {
    const run = this.r;
    const gore = this.x.w.ctx.gore as MaybeGore;
    if (!gore.precut) return;
    // A peel (`KillSpec.hinge`): the kill's plane first, the hinge and the reveal as the kill will ask for them.
    let opts: SliceOpts | undefined;
    if (peel?.hinge) {
      const h = peel.hinge === true ? {} : peel.hinge;
      opts = { hinge: { angle: h.angle, spin: h.spin, at: h.at ? victimPoint(run.char, h.at, undefined, new THREE.Vector3()) : undefined }, reveal: peel.reveal };
    } else if (peel?.spray) {
      // A held many-plane cut (`KillSpec.spray`): worked out with his insides, as the kill will ask for it.
      opts = { spray: {} };
    } else if (peel?.cleave) opts = { cleave: true };
    // Once a scene: gore keeps the list while it works the cut out over the next frames.
    const world = planes.map(pl => {
      const point = new THREE.Vector3();
      const normal = new THREE.Vector3();
      this.x.planeOf(run, pl, point, normal);
      return { point, normal };
    });
    gore.precut(run.char, world, opts, run.energy && run.scene.weapons?.includes('sword'));
  }
  tear(from: VictimPoint, to: VictimPoint): void {
    const run = this.r;
    const gore = this.x.w.ctx.gore as MaybeGore;
    if (!gore.tearOpen) return;
    const a = victimPoint(run.char, from, undefined, new THREE.Vector3());
    const b = victimPoint(run.char, to, undefined, new THREE.Vector3());
    _as.subVectors(b, a).normalize();
    const d = this.x.damage(run, 'slash', regionOf(from), a, _as, 0, 20);
    if (run.energy) d.vaporize = true;
    gore.tearOpen(run.char, a, b, d);
  }
  throatSpray(dir: V3, opts?: { pulse?: boolean }): void {
    const run = this.r;
    const gore = this.x.w.ctx.gore as MaybeGore;
    gore.throatSpray?.(run.char, bodyDir(run.e.yaw, dir, new THREE.Vector3()).normalize(), opts?.pulse ? { vaporize: run.energy, pulse: true } : { vaporize: run.energy });
  }
  flick(length: number): void {
    this.x.flick(this.r, length);
  }
  dropGun(dir: V3, speed: number): void {
    const run = this.r;
    const s = run.s;
    if (s.weapon === 'none') return;
    this.x.o.dropWeapon(s, false);
    const at = s.droppedAt;
    if (!at) return;
    bodyDir(run.e.yaw, dir, _as).normalize().multiplyScalar(speed);
    // Outpost keeps its floor guns private; the thrown one is the drop that `dropWeapon` just made.
    (this.x.o as unknown as { dropped: DroppedWeapons }).dropped.fling(at, _as);
  }
  burstStabPlates(point: THREE.Vector3, dir: THREE.Vector3): number {
    const run = this.r;
    const d = this.x.damage(run, 'slash', 'chest', point, dir, 0, 30);
    if (run.energy && run.scene.weapons?.includes('sword')) d.vaporize = true;
    return this.x.o.burstStabPlates?.(run.e, point, dir, d) ?? 0;
  }
  holdLimb(viewPoint: THREE.Vector3 | null, velocity?: THREE.Vector3): void {
    const run = this.r;
    const ctx = this.x.w.ctx;
    if (!run.limb) return;
    if (viewPoint) {
      viewToWorld(ctx, viewPoint, _c);
      run.holding = ctx.gore.holdPart?.(run.limb, _c) ?? false;
    } else {
      ctx.gore.holdPart?.(run.limb, null, velocity);
      run.holding = false;
    }
  }
  burstPlatesAlong(from: THREE.Vector3, to: THREE.Vector3, dir?: THREE.Vector3): number {
    const run = this.r;
    return this.x.o.burstPlatesAlong(run.e, from, to, dir, run.energy);
  }
}

const _ap = new THREE.Vector3();
const _an = new THREE.Vector3();
const _as = new THREE.Vector3();
const _kg = new THREE.Vector3();
const _kdir = new THREE.Vector3();
const _kedge = new THREE.Vector3();

/** `api.katana`: the katana (or claymore) in the scene's hands, through piece E2 (each call a no-op without it). */
class KatanaHands implements KatanaApi {
  constructor(private readonly x: Executions, private readonly run: Run) {}
  private get hands(): MaybeHands | undefined {
    return this.x.w.ctx.viewmodel.execHands as MaybeHands | undefined;
  }
  pose(guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn): void {
    const h = this.hands;
    if (h) poseKatana(h as unknown as ExecHands, guard, dir, edge, grip, turn, this.run.bladeProp);
  }
  poseOn(at: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn): void {
    const ctx = this.x.w.ctx;
    ctx.viewmodel.toView?.(at, _kg);
    const { camera, viewCamera } = ctx.render;
    _kdir.copy(dir).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
    _kedge.copy(edge).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
    this.pose(_kg, _kdir, _kedge, grip, turn);
  }
  flightGrip(socket: string, position: THREE.Vector3, rotation: THREE.Quaternion): void {
    this.hands?.propSocketWorld?.(this.run.bladeProp, socket, position, rotation);
  }
  flight(guard: THREE.Vector3 | null, rotation?: THREE.Quaternion): void {
    if (guard && rotation) this.hands?.placePropDirect?.(this.run.bladeProp, 'guard', guard, rotation);
    else this.hands?.clearDirect?.(this.run.bladeProp);
  }
  clip(metres: number | null): void {
    this.hands?.clipBlade?.(metres);
  }
  trail(on: boolean, life?: number): void {
    // The ribbon's life: 0.18 s for steel, 0.24 s for the energy blade (katana plan section 3), unless the scene gives its own.
    this.hands?.trail?.(on, life ?? (this.run.energy ? 0.24 : 0.18));
  }
  blood(amount: number): void {
    // The energy blade never carries blood (owner, 2026-12-05).
    if (this.run.energy && amount > 0) return;
    this.hands?.bladeBlood?.(amount);
  }
  beam(amount: number): void {
    this.hands?.beam?.(amount);
  }
  tip(out: THREE.Vector3): THREE.Vector3 {
    const h = this.hands;
    const ctx = this.x.w.ctx;
    const id = this.run.bladeProp;
    const sock = h && hasProp(h, id) && h.propShown(id) ? h.prop(id).sockets.tip : undefined;
    if (sock) {
      sock.updateWorldMatrix(true, false);
      return viewToWorld(ctx, _kg.setFromMatrixPosition(sock.matrixWorld), out);
    }
    // No sword drawn: the right palm.
    if (h) return viewToWorld(ctx, palmOf(h.R.position, h.R.quaternion, _kg), out);
    return out.copy(ctx.player.eye);
  }
}

/** A view-space point to the world point drawn on the same pixel (the rig's `toWorld`, from the cameras as they stand). */
function viewToWorld(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = ctx.render;
  out.copy(p).applyMatrix4(viewCamera.matrixWorldInverse);
  const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
  out.x *= k;
  out.y *= k;
  return out.applyMatrix4(camera.matrixWorld);
}

/** For tests: a kill event's man, if he was executed. */
export const executedBy = (k: KillEvent): ExecId | null => {
  const m = /^execute_(\w+)$/.exec(k.damage.source);
  return m ? (m[1] as ExecId) : null;
};

export { soldierOf };
export type { V3 };
