/**
 * A body that has lost its feet and not its life.
 *
 * A collapse follows the animation. This cannot: a thrown body has no animation worth following. So each frame this
 * works out what a person would do with their limbs from where they are in the air, and hands joints a pose in their
 * own terms, which the muscle layer then tries to reach. Nothing here touches a rigid body, so it cannot throw anything.
 *
 * Fall: arms go wide, then reach out and down as the floor comes up, knees draw in, chin tucks. Lying: a hand goes to the
 * wound, the rest curls round it. Struggle: face down or face up, it pushes itself up on its own muscles to a point part way
 * through its get-up, and a hurt body can give out and drop back. Gather: the limbs find the frame of the get-up the body
 * is handed back at, so that the handover has little left to blend. Rigs are read through joint roles, so a missing limb is
 * just a limb nobody moves.
 */
import type { Condition } from './between';
import * as THREE from 'three';
import { HoundBone, HumanoidBone as H, isLegRegion } from '../characters/rig';
import { placeRecovery } from '../characters/bodyCollision';
import { CG, type CharacterAnimation, type RayHit } from '../core/contracts';
import { Recovery } from '../core/recovery';
import { humanChain } from './selfContact';
import { balanceTraits } from './balanceTraits';
import { FallIntent, HandIntent, prepareRise } from './fallIntent';
import { chooseFall, FallTuning, Tumble, type FallStyle } from './falls';
import type { Throes } from './throes';
import { GroundLoad, stepWeight } from './supportLoad';
import { DevFlags } from '../core/devflags';
import { clamp, damp, lerp, smoothstep } from '../core/math';
import type { GetUpKind } from '../characters/animation/getUp';
import { GRAVITY } from '../physics/Physics';
import { KNOCK_PASS, STRENGTH_PASS, type MuscleState } from './muscles';
import type { Rag, RagPart } from './rag';
import { canSeizeRig, SeizeState, SeizeTuning, type KoPosture } from './seize';

export type ReflexPhase = 'fall' | 'lying' | 'struggle' | 'gather';

const struggleFlag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('struggle');
/**
 * `?struggle=0` puts back getting up from before a body fought its way up, for comparison in motion: it gathers to the first
 * frame of the clip and the animation does all of it, over the whole of its time; a rising body is put back down only by a
 * head hit, a blast or being run into. Read once, at load, by gore and by the damage model and its rules.
 */
export const STRUGGLE_PASS = struggleFlag !== '0';

/**
 * What a body fighting up off the floor asks of the lift under it, read each sub-step by `MuscleState`. Heights are in the
 * world, `force` in newtons is its cap right now, and 0 is no lift.
 */
export interface ReflexLift {
  hipsY: number;
  chestY: number;
  chest: RagPart | null;
  /** Where on the chest it lifts, in the chest's frame: between the shoulders, so it raises the chest and not only its base. */
  readonly chestAt: THREE.Vector3;
  /** Signed lateral shift in chest space when rising off one shoulder. */
  across: number;
  base?: GroundLoad['base'];
  force: number;
  band: number;
  damping: number;
}

/**
 * Chance that one attempt at getting up gives out, for a body this hurt, on a weaker leg this strong (`LimbStrength`). A body
 * that feels nothing (`painFrom`) does not care what its legs are like.
 */
export function giveOutChance(hurt: number, leg = 1): number {
  const t = ReflexTuning;
  return clamp(t.giveOut * (hurt - 1 / 3) + (hurt >= t.painFrom ? t.weakLegGive * (1 - leg) : 0));
}

/**
 * In between (`Reflex.shape`): how often an attempt gives out. A fresh man gets up; the worse he is, the more often an arm
 * folds under him, whatever put him down.
 */
export function shapeGiveOut({ hurt, woozy }: Condition, leg = 1): number {
  return clamp(0.6 * hurt + 0.4 * woozy + ReflexTuning.weakLegGive * (1 - leg) - 0.1, 0, 0.75);
}

export const ReflexTuning = {
  /**
   * In between, on his back and in a bad way (`turnFrom`, 0..1), he turns over onto his front before he pushes: at `turnSpin`
   * rad/s, for no longer than `turnSeconds`, then lies there `turnRest` s. A man in good shape sits straight up.
   */
  /**
   * In between, rounds do not keep him down for good: past `pinned` s since he was put down they no longer cost him his wait,
   * each time he has been knocked back it takes `stubborn` more to do it again, and he waits `shapeWait` s between tries.
   */
  pinned: 2.5,
  stubborn: 0.9,
  shapeWait: [0.25, 1] as readonly [number, number],
  /** And no two tries of his go alike: how far up each gets, and how fast it goes from under him, s. */
  shapeGiveAt: [0.3, 0.98] as readonly [number, number],
  shapeSlump: [0.14, 0.5] as readonly [number, number],
  turnFrom: 0.25,
  /** Seconds a man in his last ones tries to turn over for. */
  throeTurn: 1.5,
  turnSpin: 4.2,
  turnSeconds: 1.1,
  turnRest: [0.15, 0.5] as readonly [number, number],
  /** Seconds before muscles answer a hit. A body that reacts at once looks like it knew. */
  reaction: 0.07,
  /** Joint strength by role, 0..1, in each phase. Legs stay light: a strong leg on the floor props the body up. */
  fall: { arm: 0.75, leg: 0.32, spine: 0.34, head: 0.6 },
  lying: { arm: 0.55, leg: 0.3, spine: 0.14, head: 0.4 },
  gather: { arm: 0.8, leg: 0.6, spine: 0.4, head: 0.5 },
  /** How fast joint strength reaches what the phase wants, in 1/s. */
  driveRate: 14,
  /**
   * A body counts as down with its hips under this share of their standing height, moving slower than this, for this long.
   * Speeds here and in `stunThud` are at full gravity, and scale by `Rag.throwScale` under the tempo dial.
   */
  landHeight: 0.42,
  landSpeed: 2.4,
  landHold: 0.14,
  /** However it is going, a fall ends after this long. Something may be holding the body up. */
  maxFall: 3.2,
  /** Seconds to reach the first frame of the get-up. */
  gatherSeconds: 0.55,
  /** Slowest a body has to be before it can try, and how long past its time it waits for that. */
  gatherSpeed: 1.6,
  gatherPatience: 1.5,
  /** Metres per second a landing has to cost to knock the strength out of the arms, and how fast it comes back. */
  stunThud: 1.4,
  stunFade: 4.5,
  stunLoss: 0.75,
  /** Height of the chest over the floor at which the arms stop flailing and go for it. */
  braceHigh: 1.25,
  braceLow: 0.4,
  /** Seconds a body takes to go slack if it dies on the way down. */
  dieSeconds: 0.5,
  /** Seconds between looking for the floor. */
  groundEvery: 0.1,
  /** Flail rate in rad/s, and how far the arms wheel. */
  flailRate: 9,
  flailSize: 0.65,
  /** Elbow in radians as an arm wheels, and as it braces. */
  flailElbow: 0.85,
  braceElbow: 0.3,
  /**
   * A loaded hand or forearm bends to `yieldElbow` and softens, faster for a hard landing.
   * The height threshold is the fallback for rigs without a pressure sample. A light touch
   * only counts while the chest is coming down faster than `yieldFalling` (m/s, full gravity).
   */
  yieldReach: 0.08,
  yieldFalling: 0.3,
  yieldElbow: 1.3,
  yieldSeconds: 0.18,
  yieldGain: 2,
  /**
   * Share of the arms' and the head's gravity cut they keep while falling. At 1, as with `?knock=0`, a falling arm weighs what
   * its strength leaves (a quarter, at the fall's 0.75), as a working muscle does; at 0 it falls with all its weight. At 0.5 it
   * weighs five eighths, and still braces: at 0 the elbows fold flat under the body and some forward falls roll onto the back.
   */
  fallCarry: KNOCK_PASS ? 0.5 : 1,
  /**
   * Thrown by a blast, the hands go to the face and stay there while the hips are above `landHeight` of standing and falling
   * slower than `guardFalling` m/s (at full gravity), for at most `guardHold` seconds, then let go over `guardFade`. With
   * `?knock=0`, 0.2 s whatever the body is doing.
   */
  guardHold: KNOCK_PASS ? 0.6 : 0.2,
  guardFalling: 2,
  guardFade: 0.25,
  /**
   * Knocked cold by a head hit: the head hangs slack for `koHead` seconds and the arms are held to `koArm` for `koSeconds`, with
   * no brace and no guard, and legs and spine lock for `koPlank` seconds, not `plankSeconds`, so it goes over like a sack.
   */
  koHead: 0.25,
  koArm: 0.1,
  koSeconds: 0.6,
  koPlank: 0.14,
  /** rad/s the round snaps the head back on its neck with, on the frame it lands (`MuscleState.whip`). */
  koWhip: 24,
  /** Hip and knee in radians, in the air. */
  tuckHip: 0.55,
  tuckKnee: 0.9,
  /** Brief organic knee/spine stiffness at knockdown entry instead of a rigid 0.42s plank lock. */
  plankLeg: 0.42,
  plankSpine: 0.45,
  plankSeconds: 0.14,
  /** How much stronger than holding themselves up the arms are when they take a body's weight. */
  braceGain: 5,
  /** Spine and head in radians as a body goes down: curled going backward, chin up going forward. */
  fallCurl: 0.3,
  fallArch: -0.1,
  fallChin: 0.42,
  fallChinUp: -0.5,
  lyingCurl: 0.16,
  /**
   * Shot in the gut (`LimbStrength.trunk` under 1, or a wound on the belly): it curls round it this far, knees drawn up by
   * `gutDraw` of the writhe's reach, both hands on it, and the spine holds the curl at no less than `gutSpine`.
   */
  gutCurl: 0.45,
  gutDraw: 1.4,
  gutSpine: 0.3,
  /** An arm weaker than this does not reach for a wound: it hangs, and the other hand goes. */
  reachFrom: 0.5,
  /**
   * Strength of an arm whose hand is on the wound, lying. At the lying 0.55 it carried half its weight and a hand reaching up
   * onto the belly of a body on its back stopped 0.35 m short, on the floor beside it.
   */
  clutchArm: 0.96,
  /**
   * On fire, down: it rolls over, then back, every `rollEvery` seconds, pushing for the first `rollPush` of each at `rollSpin`
   * rad/s about its trunk (`MuscleState.roll`).
   */
  rollEvery: 0.6,
  rollSpin: 7,
  /** Seconds of each roll it pushes for; the rest it goes over on what it has. */
  rollPush: 0.3,
  /** How much of a leg draws up while lying, and how fast it stirs, in rad/s. */
  writheHip: 0.5,
  writheKnee: 0.8,
  writheRate: 1.5,
  /** Below this it does not bother clutching: zombie types do not know they are hurt. */
  painFrom: 0.2,
  /** Seconds lost off the wait to get up per unit of hit strength, so a body being shot stays down. */
  strikeWait: 0.7,
  /** A hit this strong puts a body that has started to rise back on the floor. */
  strikeBack: 0.3,

  /**
   * Fighting up. Face down or face up with both arms and both legs, a body pushes itself on its own muscles to `struggleU`
   * of the way through its clip: a push-up face down, arms straight and legs still out behind (the prone clip's second key;
   * the clip brings the knees under), sat up face up (the supine
   * one's). Joints are driven at these strengths to that frame's pose, and the clip plays only the rest. With `?struggle=0`
   * it gathers to the clip's first frame.
   */
  struggle: { arm: 0.9, leg: 0.7, spine: 0.55, head: 0.5 },
  struggleU: { prone: 0.24, supine: 0.3 } as Readonly<Record<'prone' | 'supine', number>>,
  /** Seconds its effort takes to build, and for a body that feels nothing (`painFrom`). */
  pushSeconds: 0.7,
  pushUnhurt: 0.35,
  /**
   * The lift: a capped cheat under the hips and chest, like Euphoria's helper on a fall to the knees, never more than this
   * share of the body's weight, times the effort (all of it from `assistFull` of the effort) and the weaker of arms and legs
   * as a share of their push. An explicit vertical impulse each sub-step, never a joint torque, so the gain limit holds.
   * Nothing within `assistSlack` metres under where the frame has the hips and the chest, all of it `assistBand` further
   * down, and damped at `assistDamping` 1/s.
   */
  assistMax: 0.55,
  assistFull: 0.5,
  assistSlack: 0.03,
  assistBand: 0.06,
  assistDamping: 4,
  /** How much stronger than holding themselves up arms and legs are while they push, as `braceGain` is for a brace. */
  pushGain: 4,
  /** It strains: the effort shakes by this share at this many rad/s, times how hurt it is. */
  wobble: 0.08,
  wobbleRate: 17,
  /**
   * Up: hips and shoulders within `upReach` metres of where the frame has them and the chest within `upTilt` rad of its lean,
   * for `upHold` s. At 0.3 rad a body that had sat up swung its chest 0.4 rad either side of upright for half a second, and
   * one face down hung its head 0.3 to 0.4 rad off the frame with hips and shoulders where they should be.
   */
  upReach: 0.08,
  upTilt: 0.5,
  upHold: 0.15,
  /** Seconds it gathers there before it is handed back. Its joints have been reaching for that frame all along. */
  upGather: 0.2,
  /** Seconds an attempt may take to get there. Past it the body gathers to the clip's first frame instead. */
  upPatience: 2,
  /**
   * How often a hurt body gives out, the owner's question 3. An attempt fails with chance `giveOut × (hurt - 1/3)`, so a
   * body under a third hurt never does, a Husk (`hurt` 0) included. At 0.6 it is the plan's `0.6 × hurt - 0.2`. At 0.45
   * about a quarter of the Troopers knocked down on the range give out at least once (`gore.md`, Measured).
   */
  giveOut: 0.45,
  /** What a weak leg adds to that: this, times what its wounds took off the weaker leg. */
  weakLegGive: 0.4,
  /**
   * How far up an attempt that is going to fail gets before it gives out, least and most, as a share of what its hips and
   * shoulders have to rise; or `giveLate` seconds after its effort is all there, if it never gets that far.
   */
  giveAt: [0.7, 0.9] as readonly [number, number],
  giveLate: 0.5,
  /** Giving out: the arms drop to `slumpArm` and the lift to nothing over `slumpSeconds`, and it lies `retryWait` s. */
  slumpArm: 0.15,
  slumpSeconds: 0.25,
  retryWait: [0.5, 1.2] as readonly [number, number],
  /** Attempts before one has to succeed. A body that is dying never does. */
  maxTries: 3,
  /**
   * Hit strength that knocks a body fighting up back down, added up and fading at `knockFade` 1/s. One SMG round is 0.47
   * and only rocks it; a second 0.1 s later, a shell's pellets together or a Judge round put it down.
   */
  struggleKnock: 0.6,
  knockFade: 7,

  /**
   * Seconds over which a body that lost its balance on its feet (`offFeet`) eases from the pose its stumble had each joint
   * reaching for into the fall's. Strength already eases at `driveRate`; with the targets switched in one frame the legs
   * tucked at once and the hips' speed jumped up to 1.5 m/s on that frame.
   */
  offBlend: 0.2,
};

interface Arm {
  shoulder: RagPart;
  elbow: RagPart | null;
  side: 1 | -1;
  /** Which way the upper arm points at rest, in the chest's frame. */
  rest: THREE.Vector3;
  upper: number;
  fore: number;
  phase: number;
  /** The fingertips from the elbow, in the forearm's frame. Zero with no hand to put down. */
  readonly tip: THREE.Vector3;
  readonly wrist: THREE.Vector3;
  readonly goal: THREE.Vector3;
  reachWeight: number;
  readonly intent: HandIntent;
  available: number;
  /** Start of compression in this fall and the load which set its rate. */
  yieldAt: number;
  yieldRate: number;
  readonly wall: THREE.Vector3;
  wallAt: number;
  readonly ledge: THREE.Vector3;
  ledgeAt: number;
  /** Its hand is on the wound, lying. */
  clutch: boolean;
}

interface Leg {
  hip: RagPart;
  knee: RagPart | null;
  side: 1 | -1;
  phase: number;
}

const _front = new THREE.Vector3();
const _up = new THREE.Vector3();
const _left = new THREE.Vector3();
const _fall = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _inv = new THREE.Quaternion();
const _qKeepA = new THREE.Quaternion();
const _qKeepB = new THREE.Quaternion();
const _origin = new THREE.Vector3();
const _d = new THREE.Vector3();
const _euler = new THREE.Euler();
const _path = new Int32Array(8);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

const _ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

export class Reflex {
  phase: ReflexPhase = 'fall';
  private kept = false;
  /** Seconds in this phase. */
  time = 0;
  /** Seconds since the hit. */
  age = 0;
  /** Set once the limbs have gathered, and the body can be handed back. */
  ready = false;
  /** Seconds on the floor before it tries to get up. */
  lie: number;
  /** 0 feels nothing, 1 is badly hurt. */
  hurt: number;
  groundY: number;
  /** Tipped over its feet rather than thrown off them. */
  readonly plank: boolean;
  /** Knocked cold by a head hit. See `ReflexTuning.koSeconds`. */
  readonly knockout: boolean;
  /** Active neurological posture (fencing, decorticate, decerebrate, spine, shock), or null. */
  seize: SeizeState | null = null;
  kind: GetUpKind = 'prone';
  /** Where the hips sit at the frame of the get-up it is handed back at, relative to where it will stand, and their turn. */
  readonly startHips = new THREE.Vector3();
  readonly startHipsTurn = new THREE.Quaternion();
  /** That frame, 0..1 of the clip: where its struggle got it to, or 0 when the clip does all of it. */
  startU = 0;
  /** Seconds left to go slack, or below zero while still alive. */
  dying = -1;
  private stage?: GroundLoad;
  /** In between: what shape he is in, which has him turn over, give out and rest the way a man that hurt does. Null is today. */
  shape: Condition | null = null;
  /** In between: the way he goes over (`falls.ts`), from the frame he loses his feet to the floor. Null is a plain fall. */
  tumble: Tumble | null = null;
  /** He falls in ways of his own (`goOver`). */
  ways = false;
  /** He has lost his feet and not yet been given a way to fall: that waits for his owner to say what shape he is in. */
  private toFall = false;
  /** Dead, and what his body still does (`throes.ts`). It lies here instead of getting up, and goes limp when they are over. */
  throes: Throes | null = null;
  /** Seconds he has spent turning over since he landed. */
  private turnedFor = 0;
  /** How far his hands are his own again after it, 0..1. */
  private freed = 1;
  /** The same of a man still alive whom his wounds keep on the floor, for as long as he lies. */
  agony: Throes | null = null;
  /** The last round he took: which way it went, and his age in frames of the ragdoll when it did. */
  private readonly shotDir = new THREE.Vector3();
  private shotAt = -Infinity;
  /** Seconds left of turning over, which way, and that he has tried it since he last lay down. */
  private turnLeft = 0;
  private turnWay = 1;
  private turned = false;
  /** Signed lead of the current get-up clip. Its trailing arm stays down longer. */
  private lead = 0;
  private post = 0;
  private wrongWay = 0;
  private rolled = false;
  private roomAt = 0;
  private ceiling: RayHit['collider'] = null;
  /** Attempts at getting up so far, how many gave out by themselves, and how many were knocked back down. */
  tries = 0;
  fails = 0;
  knocks = 0;
  /** What it asks of the lift under it. See `ReflexLift`. */
  readonly lift: ReflexLift = { hipsY: 0, chestY: 0, chest: null, chestAt: new THREE.Vector3(), across: 0, force: 0, band: 0, damping: 0 };
  /** 0..1 of the way into the effort of this attempt, and of the way up to its frame. */
  effort = 0;
  progress = 0;
  private arms: Arm[] = [];
  private readonly fall = new FallIntent();
  private legs: Leg[] = [];
  private spine: RagPart | null = null;
  private head: RagPart | null = null;
  private stun = 0;
  private landed = 0;
  private groundIn = 0;
  private woundPart: RagPart | null = null;
  private readonly woundAt = new THREE.Vector3();
  private readonly fallDir = new THREE.Vector3();
  private readonly seed: number;
  private readonly standHips: number;
  /** Height of his hips over the floor, standing, m. */
  get stood(): number {
    return this.standHips;
  }
  private readonly keep: THREE.Quaternion[];
  /** A leg's pose where an attempt began and in the frame it pushes for, by bone. The legs come with the body, not before it. */
  private readonly legFrom: THREE.Quaternion[];
  private readonly legTo: THREE.Quaternion[];
  /** Age at which the hands left the face, or -1 while they guard it. */
  private guardEnd = -1;
  /** How far up this attempt gives out (`progress`), or Infinity if it will not. */
  private giveAt = Infinity;
  /** In between, how far up the last one got; and how long this one takes to go from under him. */
  private gaveAt = -1;
  private slumpFor = ReflexTuning.slumpSeconds;
  /** Seconds since it gave out, or -1 while it is still trying. */
  private slump = -1;
  /** Knocked back down by a hit, so the slump is all there at once. */
  private knocked = false;
  /** Pushed itself to its frame, and is gathering there to be handed back at it. */
  private pushed = false;
  /** Seconds it has held its frame. */
  private held = 0;
  /** Hit strength taken while fighting up, fading. */
  private blow = 0;
  /** Heights over the floor of the hips and chest where the attempt began, and in the frame it pushes for, and its lean. */
  private fromHips = 0;
  private fromChest = 0;
  private keyHips = 0;
  private keyChest = 0;
  private keyTilt = 0;
  /** The pose each joint was reaching for when the body lost its feet, by bone, and seconds left easing out of it. */
  private offFrom: THREE.Quaternion[] | null = null;
  private offLeft = 0;
  /** Locked standing poses for legs and spine when `plank` is true, so fall tuck eases smoothly out of them. */
  private plankPose: THREE.Quaternion[] | null = null;
  /** Last supine/prone choice for hysteresis when `_front.y` is near 0. */
  private lastGetUp: 'supine' | 'prone' | null = null;
  /** The wound's region, which says whether both hands go to it and whether the body curls round it. */
  private woundRegion = '';
  /** On fire: seconds of rolling left, seconds to the next, and which way it goes. */
  private rollLeft = 0;
  private rollIn = 0;
  private rollWay = 1;

  constructor(
    private readonly rag: Rag,
    private readonly muscle: MuscleState,
    private readonly anim: CharacterAnimation,
    options: { lie: number; hurt: number; groundY: number; dir: THREE.Vector3 | null; plank: boolean; knockout?: boolean; posture?: KoPosture },
  ) {
    this.plank = options.plank;
    this.knockout = KNOCK_PASS && options.knockout === true;
    this.lie = options.lie;
    this.hurt = options.hurt;
    this.groundY = options.groundY;
    this.seed = muscle.random() * 100;
    this.keep = rag.source.bones.map(() => new THREE.Quaternion());
    this.legFrom = rag.source.bones.map(() => new THREE.Quaternion());
    this.legTo = rag.source.bones.map(() => new THREE.Quaternion());
    const bind = rag.info.bind;
    this.standHips = bind[1]!;
    if (options.dir) this.fallDir.set(options.dir.x, 0, options.dir.z);
    this.bind();
    if (this.plank) this.lockTrunk();
    if (options.posture) this.applyPosture(options.posture);
    this.mayTumble = !this.knockout && !options.posture;
    this.toFall = this.plank && this.mayTumble;
  }
  private readonly mayTumble: boolean;

  /** Knocked off his feet with no push of its own to tip him over (a wound, a run of rounds): he goes over his own way as well. */
  loseFeet(velocity: THREE.Vector3 | undefined): void {
    if (this.mayTumble && (!velocity || (velocity.y < 1 && Math.hypot(velocity.x, velocity.z) < 5))) this.toFall = true;
  }

  /** Locks this downed living body into a neurological posture (fencing, decorticate, decerebrate, spine, shock). */
  applyPosture(posture: KoPosture): void {
    if (!DevFlags.seize || this.dying >= 0 || !canSeizeRig(this.rag.info)) return;
    if (this.phase === 'struggle' || this.phase === 'gather' || this.pushed) this.abortStruggle();
    this.ready = false;
    this.seize = new SeizeState(
      { kind: posture.kind, side: posture.side, tonic: posture.hold, intensity: posture.intensity },
      true,
      () => this.muscle.random(),
    );
  }

  /** Legs and spine hold the shape they were hit in, from the first step, so the body goes over in one piece. */
  private lockTrunk(): void {
    const t = ReflexTuning;
    const parts = this.rag.parts;
    const locked = (this.plankPose ??= this.rag.source.bones.map(() => new THREE.Quaternion()));
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const m = part.muscle!;
      if (!part.parent || (m.role !== 'leg' && m.role !== 'spine')) continue;
      m.pose.copy(part.parent.q).conjugate().multiply(part.q);
      locked[part.bone]!.copy(m.pose);
      m.drive = (m.role === 'leg' ? t.plankLeg : t.plankSpine) * m.strength;
    }
  }

  /** Finds the limbs. Call when the chain changes. */
  bind(): void {
    this.stage = undefined;
    const { rag } = this;
    const bind = rag.info.bind;
    const parts = rag.parts;
    this.arms = [];
    this.legs = [];
    this.spine = this.head = null;
    for (const part of parts) {
      const m = part.muscle;
      if (!m || !part.parent) continue;
      if (m.role === 'spine') this.spine = part;
      else if (m.role === 'head') this.head = part;
      else if (!part.hinge && (m.role === 'arm' || m.role === 'leg')) {
        const side: 1 | -1 = bind[part.bone * 3]! >= 0 ? 1 : -1;
        const below = parts.find(k => k.parent === part && k.hinge) ?? null;
        if (m.role === 'leg') {
          this.legs.push({ hip: part, knee: below, side, phase: this.muscle.random() * Math.PI * 2 });
          continue;
        }
        const o = part.bone * 3;
        let upper = 0.3;
        let fore = 0.26;
        const rest = new THREE.Vector3(side * 0.3, -1, 0);
        const tip = new THREE.Vector3();
        const wrist = new THREE.Vector3();
        if (below) {
          const e = below.bone * 3;
          rest.set(bind[e]! - bind[o]!, bind[e + 1]! - bind[o + 1]!, bind[e + 2]! - bind[o + 2]!);
          upper = rest.length();
          const hand = rag.info.children[below.bone]![0];
          if (hand !== undefined && (!Recovery.contact || rag.mask[hand])) {
            const h = hand * 3;
            wrist.set(bind[h]! - bind[e]!, bind[h + 1]! - bind[e + 1]!, bind[h + 2]! - bind[e + 2]!);
            fore = wrist.length();
            // Bind frames line up with the world, as `rest` assumes, so the far end of the hand's capsule is plain offsets.
            const to = rag.source.rig.bones[hand]!.hit?.to ?? [0, 0, 0];
            tip.fromArray(to).add(wrist);
          }
        }
        this.arms.push({
          shoulder: part, elbow: below, side, rest: rest.normalize(), upper, fore, phase: this.muscle.random() * Math.PI * 2,
          tip, wrist, intent: new HandIntent(), available: 0, goal: new THREE.Vector3(), reachWeight: 0, yieldAt: -1, yieldRate: 1,
          wall: new THREE.Vector3(), wallAt: -1, ledge: new THREE.Vector3(), ledgeAt: -1, clutch: false,
        });
      }
    }
    if (this.woundPart && !parts.includes(this.woundPart)) this.woundPart = null;
    // Between the shoulders, from the chest's joint, in its frame: bind frames line up with the world.
    const at = this.lift.chestAt.set(0, 0, 0);
    const spine = this.spine;
    if (spine) {
      for (const arm of this.arms) {
        const o = arm.shoulder.bone * 3;
        const c = spine.bone * 3;
        at.x += (bind[o]! - bind[c]!) / this.arms.length;
        at.y += (bind[o + 1]! - bind[c + 1]!) / this.arms.length;
        at.z += (bind[o + 2]! - bind[c + 2]!) / this.arms.length;
      }
    }
    this.fall.reset();
    this.seize?.rebind();
    if ((this.phase === 'struggle' || this.pushed) && !this.canPush()) {
      this.abortStruggle();
    }
  }

  /** Aborts an active push-up/get-up struggle (e.g. an arm or leg was severed or broken mid-struggle). */
  /** Somebody has hold of it on the floor (`Gore.holdDown`): it stops getting up, and does not start again until it is let go. */
  keepDown(on: boolean): void {
    this.kept = on;
    if (on && this.dying < 0 && (this.phase === 'struggle' || this.phase === 'gather')) this.abortStruggle();
  }

  private abortStruggle(): void {
    this.lift.force = 0;
    this.startU = 0;
    this.ready = false;
    this.blow = 0;
    const g = this.rag.gravity;
    for (const part of this.rag.parts) {
      const m = part.muscle;
      if (!m) continue;
      if (m.role === 'arm' || m.role === 'leg') m.gain = 1;
      if (m.role === 'leg') part.body.setGravityScale(g, false);
    }
    this.enter('lying');
  }

  /** Remembers a wound for a hand to find. */
  wound(bone: number, point: THREE.Vector3, dir?: THREE.Vector3): void {
    if (dir && dir.lengthSq() > 1e-6) {
      this.shotDir.copy(dir);
      this.shotAt = this.rag.age;
    }
    const part = this.rag.partFor(bone);
    part.body.translation(part.p);
    part.body.rotation(part.q);
    this.woundPart = part;
    this.woundRegion = this.rag.source.rig.bones[bone]?.region ?? '';
    this.woundAt.copy(point).sub(part.p).applyQuaternion(_q.copy(part.q).conjugate());
  }

  /** On fire: once it is down it rolls over and back for `seconds`, and does not get up before it is done. */
  roll(seconds: number): void {
    this.rollLeft = Math.max(this.rollLeft, seconds);
    this.rollIn = 0;
    this.rollWay = this.muscle.random() < 0.5 ? 1 : -1;
  }

  /** A further hit. The way down carries on from where it had got to, and a body that was rising goes back. */
  struck(strength: number): void {
    if (this.dying >= 0) return;
    this.ready = false;
    this.tumble?.hit(strength);
    if (this.seize && this.seize.kind !== 'shock' && strength >= 0.45) this.seize.cancel(0.18);
    // Fighting up, what it takes adds up, and `sample` puts it back down past `struggleKnock`.
    if (this.phase === 'struggle' || this.pushed) {
      this.blow += strength;
      return;
    }
    if (this.phase === 'gather' && strength >= ReflexTuning.strikeBack) this.enter('lying');
    if (this.phase === 'lying' && !(this.shape && this.age > ReflexTuning.pinned)) this.time = Math.max(0, this.time - strength * ReflexTuning.strikeWait);
  }

  /** A blast has it in the air again. */
  thrown(): void {
    this.toFall = false;
    this.tumble?.cut();
    if (this.dying >= 0) return;
    this.ready = false;
    this.lift.force = 0;
    this.guardEnd = -1;
    this.blow = 0;
    if (this.seize) {
      this.seize.abort(this.rag);
      this.seize = null;
    }
    const g = this.rag.gravity;
    for (const part of this.rag.parts) {
      const m = part.muscle;
      if (!m) continue;
      m.gain = 1;
      if (m.role === 'leg') part.body.setGravityScale(g, false);
    }
    this.enter('fall');
    this.landed = 0;
    for (const arm of this.arms) arm.yieldAt = arm.ledgeAt = -1;
  }

  /**
   * A stumble it could not catch has ended (`KnockdownOptions.stumble`, `MuscleState.fallOver`): until now the body followed
   * its animation and this waited. It falls from here, the way its weight was going, with every muscle easing from what the
   * stumble left it to the fall's. It has known about the hit since the stumble began, so nothing waits to wake, and it lost
   * its feet, it was not thrown: its hands go for the floor, not its face, unless a blast is what ended the stumble.
   */
  offFeet(dir: THREE.Vector3, thrown: boolean): void {
    const t = ReflexTuning;
    this.enter('fall');
    this.landed = 0;
    this.fallDir.set(dir.x, 0, dir.z);
    this.tumble = null;
    this.toFall = !thrown;
    this.age = Math.max(this.age, t.reaction * 3, t.guardFade);
    if (!thrown && this.guardEnd < 0) this.guardEnd = 0;
    for (const arm of this.arms) arm.yieldAt = arm.ledgeAt = -1;
    // What the stumble had each joint reaching for, which the fall's pose takes over from over `offBlend`.
    const from = (this.offFrom ??= this.rag.source.bones.map(() => new THREE.Quaternion()));
    for (const part of this.rag.parts) if (part.parent) from[part.bone]!.copy(part.muscle!.pose);
    this.offLeft = t.offBlend;
  }

  /** Eases each joint's target from the stumble's pose into the one just written, for a body that has just lost its feet. */
  private easeOff(dt: number): void {
    const from = this.offFrom;
    if (!from || this.offLeft <= 0) return;
    this.offLeft = Math.max(0, this.offLeft - dt);
    const k = smoothstep(0, 1, 1 - this.offLeft / ReflexTuning.offBlend);
    for (const part of this.rag.parts) {
      if (!part.parent) continue;
      const pose = part.muscle!.pose;
      _q.copy(pose);
      pose.slerpQuaternions(from[part.bone]!, _q, k);
    }
  }

  /**
   * Died on the way down: whatever it was doing fades out, it does not stop. Fighting up, the lift under it goes on the spot
   * and the push with it: what is left is muscle fading, and the body drops under its own weight.
   */
  die(): void {
    this.toFall = false;
    // Time to come to rest in, however long that took.
    if (this.throes) this.rag.age = Math.min(this.rag.age, 4);
    this.throes = null;
    if (this.dying < 0) {
      this.dying = ReflexTuning.dieSeconds;
      if (Recovery.contact && (this.phase === 'struggle' || this.pushed)) {
        // An extended elbow can still hold the chest up after the lift stops. Let
        // the arms yield immediately instead of driving into the next get-up key.
        // The old push gain and gravity compensation would otherwise last
        // through the next physics step, even after the lift is gone.
        for (const part of this.rag.parts) {
          const m = part.muscle!;
          if (m.role !== 'arm' && m.role !== 'leg') continue;
          m.gain = 1;
          if (m.role === 'arm') m.drive = Math.min(m.drive, ReflexTuning.slumpArm);
          part.body.setGravityScale(this.rag.gravity, false);
        }
        this.slump = 0;
        this.knocked = true;
        this.pushed = false;
      }
    }
    this.seize?.cancel(0.25);
    this.lift.force = 0;
    this.ready = false;
  }

  private enter(phase: ReflexPhase): void {
    this.phase = phase;
    this.time = 0;
    if (phase !== 'gather') this.pushed = false;
    if (phase !== 'lying') this.turnLeft = this.turnedFor = 0;
    if (phase === 'fall') {
      this.turned = false;
      this.stage = undefined;
      this.roomAt = 0;
      this.ceiling = null;
      this.groundIn = 0;
      this.fall.reset();
    }
    if (phase === 'fall' || phase === 'lying') this.lead = this.post = 0;
    if (phase !== 'struggle') this.slump = -1;
    if (phase === 'struggle') this.startStruggle();
    else if (phase === 'gather') {
      if (this.pushed) {
        // Complete leg pose targets to `legTo` so legs aren't left frozen mid-slerp after struggle reaches `upReach`.
        for (let i = 0; i < this.legs.length; i++) {
          const leg = this.legs[i]!;
          leg.hip.muscle!.pose.copy(this.legTo[leg.hip.bone]!);
          if (leg.knee) leg.knee.muscle!.pose.copy(this.legTo[leg.knee.bone]!);
        }
      } else {
        this.startGather();
      }
    }
  }

  /** A blocked handoff used to leave a body straining in the air indefinitely.
   * Settle under the obstruction and look again without holding the push. */
  blocked(): void {
    if (!Recovery.rise || this.dying >= 0 || this.kind === 'crawl' || !humanChain(this.rag.source.rig)) return;
    this.abortStruggle();
    this.lie = 0;
    this.roomAt = this.age + 0.4;
  }

  private hasRoom(): boolean {
    const { physics, parts, source } = this.rag;
    const hips = parts[0]!.p;
    const height = source.rig.height;
    // A single ray clears the ordinary case. When there is a low ceiling
    // check the same nearby alternatives as the final standing handoff.
    this.ceiling = physics.raycastInto(hips, UP, height, CG.World, _ray) ? _ray.collider : null;
    if (this.roomAt === 0 && !this.ceiling) return true;
    _origin.copy(hips);
    if (placeRecovery(physics, hips, height, _origin)) {
      this.roomAt = 0;
      this.ceiling = null;
      return true;
    }
    this.roomAt = this.age + 0.4;
    return false;
  }

  /** Time to get up: it fights its way up if it can, or gathers for the clip to do it all. */
  private rise(): void {
    // Destroyed cover is gone immediately. A stationary obstruction gets
    // the slower retry cadence so a whole pile never searches every frame.
    const lid = this.ceiling;
    if (this.age < this.roomAt && (!lid || (lid.isValid() && lid.isEnabled() && !lid.isSensor()))) return;
    this.kind = this.pickGetUp();
    if (Recovery.rise && this.kind !== 'crawl' && humanChain(this.rag.source.rig) && !this.hasRoom()) return;
    if (this.shape && this.kind === 'supine' && !this.turned && Math.max(this.shape.hurt, this.shape.woozy) > ReflexTuning.turnFrom && this.canPush()) {
      // Over the side of the arm with the gun, or his own better one: the other reaches across.
      this.turned = true;
      this.turnLeft = ReflexTuning.turnSeconds;
      this.turnWay = this.anim.rightHandBusy ? -1 : balanceTraits(this.rag.source.root).side;
      return;
    }
    this.enter(STRUGGLE_PASS && this.kind !== 'crawl' && this.anim.poseGetUpAt && this.canPush() ? 'struggle' : 'gather');
  }

  /**
   * Both arms and both legs, whole, to push with. On one shin a body face down never got its hips past 0.21 m and gathered
   * for the clip 2 s later; the clip does it all, as before.
   */
  private canPush(): boolean {
    if (this.arms.length < 2 || this.legs.length < 2) return false;
    for (const arm of this.arms) if (!arm.elbow || arm.shoulder.muscle!.broken || arm.elbow.muscle!.broken) return false;
    for (const leg of this.legs) if (!leg.knee || leg.hip.muscle!.broken || leg.knee.muscle!.broken) return false;
    return true;
  }

  private limbStrength(a: number, b: number, tip: number): number {
    const rag = this.rag;
    if (!rag.mask[a] || !rag.mask[b]) return 0;
    const upper = rag.partFor(a).muscle!, lower = rag.partFor(b).muscle!;
    if (upper.broken || lower.broken) return 0;
    return Math.min(upper.strength, lower.strength) * (rag.mask[tip] ? 1 : 0.46);
  }

  private leadSide(fallback: number): number {
    if (!Recovery.rise || !this.stage || !this.anim.poseGetUpAt || this.kind === 'crawl') return fallback;
    return this.stage.lead(this.limbStrength(H.upperArmL, H.foreArmL, H.handL),
      this.anim.rightHandBusy ? 0 : this.limbStrength(H.upperArmR, H.foreArmR, H.handR),
      this.limbStrength(H.thighL, H.shinL, H.footL), this.limbStrength(H.thighR, H.shinR, H.footR), fallback);
  }

  private startStruggle(): void {
    const t = ReflexTuning;
    const rng = this.muscle;
    this.tries++;
    this.rolled = false;
    this.targetPush(rng.random() < 0.5 ? 1 : -1);
    // The last try gets there unless something stops it.
    const failing = this.tries < t.maxTries && rng.random() < (this.shape ? shapeGiveOut(this.shape, this.muscle.weakestLeg().strength) : giveOutChance(this.hurt, this.muscle.weakestLeg().strength));
    const at = this.shape ? t.shapeGiveAt : t.giveAt;
    this.giveAt = failing ? lerp(at[0], at[1], rng.random()) : Infinity;
    // One after another they are well apart, whatever the dice say.
    if (this.shape && failing) {
      if (Math.abs(this.giveAt - this.gaveAt) < 0.25) this.giveAt = this.gaveAt > 0.64 ? this.gaveAt - 0.35 : this.gaveAt + 0.35;
      this.gaveAt = this.giveAt;
    }
    this.slumpFor = this.shape ? lerp(t.shapeSlump[0], t.shapeSlump[1], rng.random()) : t.slumpSeconds;
  }

  private targetPush(fallback: number): void {
    const kind = this.kind === 'supine' ? 'supine' : 'prone';
    this.startU = ReflexTuning.struggleU[kind];
    this.lead = this.leadSide(fallback);
    this.readFrame(kind, this.startU, this.lead);
    for (const part of this.rag.parts) {
      if (part.muscle!.role !== 'leg' || !part.parent) continue;
      this.legTo[part.bone]!.copy(part.muscle!.pose);
      this.legFrom[part.bone]!.copy(part.parent.q).conjugate().multiply(part.q);
    }
    this.effort = this.progress = 0;
    this.post = this.wrongWay = this.held = 0;
    this.knocked = false;
    const hips = this.rag.parts[0]!;
    this.fromHips = hips.p.y - this.groundY;
    const chest = this.spine ?? hips;
    this.fromChest = chest.p.y + _d.copy(this.lift.chestAt).applyQuaternion(chest.q).y - this.groundY;
  }

  /** Gives out, by itself or knocked back down: the arms drop and the lift goes, and it lies a moment before trying again. */
  private giveIn(knocked: boolean): void {
    if (knocked) this.knocks++;
    else this.fails++;
    this.phase = 'struggle';
    this.pushed = false;
    this.slump = 0;
    this.knocked = knocked;
    this.blow = 0;
  }

  /** One frame of an attempt at getting up. */
  private push(dt: number): void {
    const t = ReflexTuning;
    if (this.slump >= 0) {
      this.slump += dt;
      if (this.slump >= this.slumpFor) {
        const wait = this.shape ? t.shapeWait : t.retryWait;
        this.lie = lerp(wait[0], wait[1], this.muscle.random());
        this.enter('lying');
      }
      return;
    }
    const push = lerp(t.pushUnhurt, t.pushSeconds, this.hurt);
    this.effort = Math.min(1, this.effort + dt / push);
    const hips = this.rag.parts[0]!;
    const chest = this.spine ?? hips;
    // How far up it has got: what the hips and the shoulders have gained of what they have to, together, to count as up.
    const hipsUp = hips.p.y - this.groundY;
    const shoulders = chest.p.y + _d.copy(this.lift.chestAt).applyQuaternion(chest.q).y - this.groundY;
    if (Recovery.rise && this.stage && !this.rolled && this.time > 0.15) {
      // On a flank the first shoulder can carry the body over onto the
      // opposite face. Read the new key from the current pose, keeping the
      // same injury, attempt and rigid-body velocities. One change per try.
      const y = _front.set(0, 0, 1).applyQuaternion(chest.q).y;
      const reversed = this.kind === 'prone' ? y > 0.45 : y < -0.5;
      this.wrongWay = reversed && shoulders < this.keyChest - t.upReach ? this.wrongWay + dt : 0;
      if (this.wrongWay >= 0.09) {
        this.kind = this.pickGetUp();
        this.rolled = true;
        this.time = 0;
        this.targetPush(this.lead);
        return;
      }
    }
    const hipsTo = Math.max(0, this.keyHips - t.upReach - this.fromHips);
    const chestTo = Math.max(0, this.keyChest - t.upReach - this.fromChest);
    const gained = clamp(hipsUp - this.fromHips, 0, hipsTo) + clamp(shoulders - this.fromChest, 0, chestTo);
    this.progress = hipsTo + chestTo > 0.05 ? gained / (hipsTo + chestTo) : this.effort;
    // A body that is going to give out does it most of the way up, or when it has pushed as hard as it can for a moment.
    if (this.progress >= this.giveAt || (this.giveAt < Infinity && this.time > push + t.giveLate)) {
      this.giveIn(false);
      return;
    }
    if (this.giveAt === Infinity) {
      _up.set(0, 1, 0).applyQuaternion(chest.q);
      const tilted = Math.abs(Math.acos(clamp(_up.y, -1, 1)) - this.keyTilt) >= t.upTilt;
      const there = Math.abs(hipsUp - this.keyHips) < t.upReach && Math.abs(shoulders - this.keyChest) < t.upReach && !tilted;
      this.held = there ? this.held + dt : 0;
      if (this.held >= t.upHold) {
        this.pushed = true;
        this.enter('gather');
        return;
      }
    }
    // It has not got there. The clip does it all, as it did before.
    if (this.time > lerp(1.4, t.upPatience, this.hurt)) {
      this.startU = 0;
      this.enter('gather');
    }
  }

  /** Once a frame, after Rag.measure. */
  sample(dt: number): void {
    if (dt <= 0) return;
    const rag = this.rag;
    this.time += dt;
    this.age += dt;
    if (this.dying >= 0) this.dying = Math.max(0, this.dying - dt);
    const hips = rag.parts[0]!;
    const chest = this.spine ?? hips;
    for (const arm of this.arms) arm.reachWeight = 0;
    this.look(chest, dt);
    this.stun = Math.max(0, this.stun - ReflexTuning.stunFade * dt);
    // Under less gravity a body lands slower from the same height, by the same share as it is thrown.
    if (rag.thud / rag.mass > ReflexTuning.stunThud * rag.throwScale) this.stun = 1;
    if (this.phase === 'fall' && (this.ways || this.shape) && !this.seize) this.goOver(hips, chest, dt);
    if (this.blow >= ReflexTuning.struggleKnock * (this.shape ? 1 + ReflexTuning.stubborn * this.knocks : 1) && (this.phase === 'struggle' || this.pushed) && this.slump < 0) this.giveIn(true);
    this.blow *= Math.exp(-ReflexTuning.knockFade * dt);
    this.support(hips, dt);
    this.advance(hips, dt);

    _front.set(0, 0, 1).applyQuaternion(chest.q);
    _up.set(0, 1, 0).applyQuaternion(chest.q);
    _left.set(1, 0, 0).applyQuaternion(chest.q);
    const seize = this.seize;
    if (seize && seize.active) {
      if (seize.phase !== 'fade') {
        seize.sample(rag, dt);
        this.lift.force = 0;
        if (!seize.active) this.seize = null;
        return;
      }
      // Fade phase: snapshot current posture targets, run normal Reflex underneath, then slerp cleanly out.
      for (const part of rag.parts) if (part.parent) this.keep[part.bone]!.copy(part.muscle!.pose);
      seize.sample(rag, dt);
      const w = seize.weight;
      if (this.phase === 'fall') this.poseFall(hips, chest, dt);
      else if (this.phase === 'lying') {
        this.poseLying(chest);
        if (this.rollLeft > 0 && this.dying < 0) this.rolling(dt);
      } else if (this.phase === 'struggle') {
        if (this.slump < 0) this.poseStruggle();
        else this.poseSlump();
      }
      this.easeOff(dt);
      this.setStrengths(dt);
      if (w > 0) {
        for (const part of rag.parts) {
          if (!part.parent || (seize.legsParalysed && part.muscle!.role === 'leg')) continue;
          const pose = part.muscle!.pose;
          _q.copy(pose);
          pose.slerpQuaternions(_q, this.keep[part.bone]!, w);
        }
      }
      if (!seize.active) this.seize = null;
      return;
    }
    if (this.phase === 'fall') {
      this.poseFall(hips, chest, dt);
      if (this.tumble) this.poseTumble(this.tumble, chest);
    } else if (this.phase === 'lying' && this.lastly) {
      this.poseThroes(this.lastly, chest, dt);
    } else if (this.phase === 'lying') {
      this.poseLying(chest);
      if (this.rollLeft > 0 && this.dying < 0) this.rolling(dt);
      else if (this.turnLeft > 0 && this.dying < 0) this.turning(chest, dt);
    }
    else if (this.phase === 'struggle') {
      if (this.slump < 0) this.poseStruggle();
      else this.poseSlump();
    }
    this.easeOff(dt);
    // One hand on the strings: a lying man's own strengths under these would keep his arms half braced.
    const lastly = this.phase === 'lying' ? this.lastly : null;
    if (lastly) this.driveThroes(lastly, dt);
    else this.setStrengths(dt);
    if (this.tumble && this.phase === 'fall') this.driveTumble(this.tumble);
  }

  /** What moves him where he lies, dead or not, or null for a man who only lies there. */
  private get lastly(): Throes | null {
    if (this.dying >= 0) return null;
    return this.throes ?? (this.agony?.done || this.rollLeft > 0 ? null : this.agony);
  }

  /** Picks his way of falling the first frame he can be asked, and plays it on. */
  private goOver(hips: RagPart, chest: RagPart, dt: number): void {
    if (this.toFall) {
      this.toFall = false;
      const low = (hips.p.y - this.groundY) / this.standHips;
      _up.set(0, 1, 0).applyQuaternion(chest.q);
      // On the floor already, or as good as, or with a leg gone: there is no way left to go over.
      if (this.legs.length === 2 && this.spine && humanChain(this.rag.source.rig) && low > 0.32 && low < 1.25 && _up.y > 0.1) this.tumble = this.pickTumble(hips, chest, low, Math.acos(clamp(_up.y)));
    }
    const t = this.tumble;
    if (!t || t.done || dt <= 0) return;
    t.advance(dt);
    let feet = Infinity;
    for (const leg of this.legs) {
      const shin = leg.knee ?? leg.hip;
      _a.copy(shin.com).multiplyScalar(2).applyQuaternion(shin.q).add(shin.p);
      feet = Math.min(feet, _a.y);
    }
    // Over an edge, or thrown up off it, nothing carries him.
    this.footing = 1 - smoothstep(FallTuning.air * 0.6, FallTuning.air, Math.min(feet, hips.p.y - 0.1) - this.groundY);
  }

  /** How much there is under him to hold him up on the way down, 0..1. */
  footing = 1;

  private pickTumble(hips: RagPart, chest: RagPart, low: number, lean: number): Tumble {
    const rng = () => this.muscle.random();
    _front.set(0, 0, 1).applyQuaternion(chest.q).setY(0);
    if (_front.lengthSq() < 1e-4) _front.set(0, 0, 1).applyQuaternion(hips.q).setY(0);
    _front.normalize();
    _left.set(_front.z, 0, -_front.x);
    const shot = this.rag.age - this.shotAt < 0.7;
    // The way he is already going, and the round that put him there as well.
    _fall.set(hips.v.x + chest.v.x, 0, hips.v.z + chest.v.z).multiplyScalar(0.5);
    const speed = _fall.length();
    if (this.fallDir.lengthSq() > 1e-6) _fall.addScaledVector(_dir.copy(this.fallDir).normalize(), speed < 1 ? 0.6 : 0.2);
    if (shot) _fall.addScaledVector(_dir.copy(this.shotDir).setY(0), 0.9);
    if (_fall.lengthSq() < 0.04) _fall.copy(_front).multiplyScalar(rng() < 0.5 ? 1 : -1).addScaledVector(_left, rng() * 2 - 1);
    _fall.normalize();
    const x = _fall.dot(_left), z = _fall.dot(_front);
    let across = 0;
    if (shot && this.woundPart) {
      _b.copy(this.woundAt).applyQuaternion(this.woundPart.q).add(this.woundPart.p).sub(chest.p);
      across = clamp(_b.dot(_left) / 0.2, -1, 1);
    }
    const region = shot ? this.woundRegion : '';
    const hurt = this.shape?.hurt ?? 0;
    const style = this.nextFall ?? chooseFall({ region, x, z, speed, across, hurt, dead: this.throes !== null }, rng);
    const legL = this.legs.find(l => l.side > 0)?.hip.muscle!.strengthTo ?? 1, legR = this.legs.find(l => l.side < 0)?.hip.muscle!.strengthTo ?? 1;
    // His side: the one struck, or the weaker leg's, or the one he is going to, or either.
    const side = region.endsWith('L') ? 1 : region.endsWith('R') ? -1 : Math.abs(across) > 0.35 ? Math.sign(across)
      : Math.abs(legL - legR) > 0.15 ? (legL < legR ? 1 : -1) : Math.abs(x) > 0.3 ? Math.sign(x) : rng() < 0.5 ? 1 : -1;
    // Faster the faster he goes: the shapes have to keep up with him.
    const pace = lerp(1, 0.8, smoothstep(1.5, 4, speed)) * (1 + 0.12 * hurt);
    this.falling = style;
    return new Tumble(style, side as 1 | -1, Math.atan2(_front.x, _front.z), _fall, this.throes ? 1 : 0.35 * hurt, low, lean, rng, pace);
  }

  /** For tests and films: the way he must go, and the way he went. */
  nextFall: FallStyle | null = null;
  falling: FallStyle | null = null;

  /** The fall's shapes over the plain fall's: the hands of a man who is awake still go for the floor as it comes up. */
  private poseTumble(t: Tumble, chest: RagPart): void {
    // The shape stays with him to the floor: the plain fall's drawn-up knees must not come through as the rest lets go.
    const w = t.taken;
    if (w <= 0) return;
    const near = 1 - smoothstep(0.35, 0.8, chest.p.y - this.groundY);
    const arms = w * (1 - near * (this.throes ? 0 : 0.9));
    const put = (part: RagPart | null, name: 'spine' | 'head' | 'arm' | 'leg', side: number, weight: number, below: RagPart | null = null, sign = 1) => {
      if (!part) return;
      const bend = t.shape(name, side, _q);
      part.muscle!.pose.slerp(_q, weight);
      const e = below?.muscle;
      if (e) e.pose.slerp(_q.setFromAxisAngle(e.hingeAxis, clamp(sign * bend, e.lo, e.hi)), weight);
    };
    put(this.spine, 'spine', 0, w);
    put(this.head, 'head', 0, w);
    for (const arm of this.arms) {
      const own = arm.yieldAt >= 0 ? arms * 0.3 : arms;
      put(arm.shoulder, 'arm', arm.side, own, arm.elbow, -1);
      // Nor is the hand taken to his face or his wound meanwhile.
      arm.reachWeight *= 1 - own;
      // A hand to where it hurts, if it is one he can still lift and reach it with.
      const wound = this.woundPart;
      if (wound && arm.elbow && wound !== arm.shoulder && wound !== arm.elbow && arm.shoulder.muscle!.strengthTo >= ReflexTuning.reachFrom) {
        const hold = t.clutch(arm.side) * own;
        if (hold > 0.01) {
          _b.copy(this.woundAt).applyQuaternion(wound.q).add(wound.p).addScaledVector(_left, arm.side * 0.04);
          this.blendReach(arm, _b, hold);
        }
      }
    }
    for (const leg of this.legs) put(leg.hip, 'leg', leg.side, w, leg.knee);
  }

  private driveTumble(t: Tumble): void {
    const w = t.weight;
    // Dead, what the plain fall has him do goes out with him as well.
    const left = this.throes ? lerp(1, FallTuning.spent, smoothstep(0.2, 0.9, t.time / t.seconds)) : 1;
    for (const part of this.rag.parts) {
      const m = part.muscle!;
      if (!part.parent || m.role === null) continue;
      const drive = t.firm * m.strength * (m.role === 'arm' ? 0.8 : 1);
      m.drive = lerp(m.drive * left, m.role === 'leg' && m.strength < 0.5 ? drive * 0.6 : drive, w);
      m.gain = lerp(m.gain, m.role === 'arm' ? FallTuning.gainArm : FallTuning.gain, w);
    }
  }

  /** Dead on the floor, not finished: hands to the wound, a breath, a heel that pushes, less of each. */
  private poseThroes(t: Throes, chest: RagPart, dt: number): void {
    const settled = this.time > 0.12;
    t.advance(dt, settled);
    if (t.done) {
      if (t === this.throes) this.die();
      return;
    }
    const n = t.now;
    const wound = this.woundPart;
    const onBack = _front.y;
    const side = wound && this.woundRegion.endsWith('R') ? -1 : wound && this.woundRegion.endsWith('L') ? 1 : Math.sin(this.seed) > 0 ? 1 : -1;
    const flat = this.flat(chest);
    // Turning over he has no hand to spare: an elbow under him would lever him up onto it instead.
    const over = n.turns && onBack < (t.kind === 'gut' || t.kind === 'leg' ? -0.15 : 0.45);
    const turning = settled && this.turnedFor < ReflexTuning.throeTurn && t.level > 0.35 && (over || (n.curls && onBack > 0.55));
    this.freed = turning ? 0 : Math.min(1, this.freed + dt / 0.4);
    const reach = smoothstep(0, 0.45, this.time) * this.freed * flat;
    let used = 0;
    for (const arm of this.arms) {
      const able = arm.shoulder.muscle!.strengthTo >= ReflexTuning.reachFrom && arm.elbow !== null && wound !== arm.shoulder && wound !== arm.elbow;
      arm.clutch = able && used < n.hands && !(turning && over);
      if (arm.clutch) {
        used++;
        if (t.kind === 'neck' && this.head) _b.set(arm.side * 0.045, -0.03, 0.1).applyQuaternion(this.head.q).add(this.head.p);
        else if (wound) _b.copy(this.woundAt).applyQuaternion(wound.q).add(wound.p).addScaledVector(_left, arm.side * 0.045);
        else _b.copy(chest.p).addScaledVector(_up, t.kind === 'gut' ? -0.12 : 0.12).addScaledVector(_front, 0.17).addScaledVector(_left, arm.side * 0.05);
        this.guide(arm, _b, reach * n.arm);
        this.reach(arm, _b);
      } else {
        // Where it fell, or nearly: it drags in a little when it pulls.
        if (turning && over) _dir.copy(_up).multiplyScalar(arm.side === side ? 1 : -1).addScaledVector(_left, arm.side * 0.5);
        else _dir.copy(DOWN).addScaledVector(_left, arm.side * (t.kind === 'chest' ? 1.3 : 0.9)).addScaledVector(_up, -0.4);
        this.aim(arm, _dir.normalize(), 0.5 + 0.5 * n.fist);
      }
    }
    // With his legs drawn up he would go over them, not over his shoulder.
    const tuck = this.turnedFor > 0 && this.turnedFor < ReflexTuning.throeTurn && onBack < 0.3 ? 0.45 : 1;
    // Drawing his knees up over heavy legs is what sits a man up.
    const draw = tuck * lerp(0.1, 1, flat);
    // On his face a bent knee is a boot in the air.
    const face = lerp(0.4, 1, smoothstep(-0.7, -0.1, onBack));
    for (const leg of this.legs) {
      const lead = leg.side === side;
      this.pose(leg, (lead ? n.hipA : n.hipB) * draw, (lead ? n.kneeA : n.kneeB) * tuck * face);
    }
    this.spine?.muscle!.pose.setFromAxisAngle(X_AXIS, n.spine);
    // Face down the head lies on its cheek.
    this.head?.muscle!.pose.setFromEuler(_euler.set(onBack > 0 ? n.chin : -0.1, n.look * side + (onBack < -0.3 ? 0.6 * side : 0), 0));
    if (settled) {
      // Off his face first, if there is much left in him: nothing he does would show, and nobody chooses to lie on it. One shot
      // in the belly or the leg goes from his back onto his side, round it. Then he rocks.
      if (turning) {
        this.turnedFor += dt;
        this.muscle.roll(side * (over ? 1 : -1) * 2.4 * (1 - smoothstep(0.3, 0.42, chest.p.y - this.groundY)), this.groundY, 0.25);
      } else if (n.roll !== 0) this.muscle.roll(n.roll * side * flat, this.groundY, 0.25);
    }
    this.fingers(n.fist, n.toe, dt);
  }

  /** How flat he lies, 1 with chest and head on the floor to 0 with either well off it. */
  private flat(chest: RagPart): number {
    return 1 - smoothstep(0.19, 0.31, Math.max(chest.p.y, (this.head?.p.y ?? 0) - 0.07) - this.groundY);
  }

  private driveThroes(t: Throes, dt: number): void {
    const n = t.now;
    const g = this.rag.gravity;
    this.lift.force = 0;
    // An elbow under him must not prop him up: he does not sit, he does not raise his head to look at anybody.
    const low = this.flat(this.spine ?? this.rag.parts[0]!);
    for (const part of this.rag.parts) {
      const m = part.muscle!;
      if (!part.parent || m.role === null) continue;
      const want = m.role === 'leg' ? n.leg : m.role === 'spine' ? n.trunk : m.role === 'head' ? n.neck : this.clutches(part) ? n.arm : Math.min(n.arm, 0.3);
      m.drive = damp(m.drive, clamp(want) * m.strength * (m.role === 'leg' ? lerp(0.25, 1, low) : lerp(m.role === 'spine' ? 0 : 0.12, 1, low)), 9, dt);
      m.gain = m.role === 'leg' ? 2.4 : m.role === 'spine' ? 1.8 : 1.2;
      part.body.setGravityScale(g * (1 - (m.role === 'spine' ? 0 : m.role === 'leg' && this.turnedFor > 0 && _front.y < 0.3 ? 0.4 : m.role === 'arm' && !this.clutches(part) ? 0.3 : 0.9) * m.drive), false);
    }
  }

  /** Hands and boots are bones no physics turns: a fist that closes and opens, toes that pull. */
  private fingers(fist: number, toe: number, dt: number): void {
    const { rig, bones } = this.rag.source;
    const k = 1 - Math.exp(-10 * dt);
    for (let i = 0; i < rig.bones.length; i++) {
      const name = rig.bones[i]!.name;
      const hand = name.startsWith('hand');
      if (!hand && !name.startsWith('foot')) continue;
      _q.setFromAxisAngle(X_AXIS, hand ? -0.7 * fist : toe);
      bones[i]?.quaternion.slerp(_q, k);
    }
  }

  private rolling(dt: number): void {
    const t = ReflexTuning;
    // It lies until it has done.
    this.lie = Math.max(this.lie, this.time + this.rollLeft);
    this.rollLeft -= dt;
    this.rollIn -= dt;
    if (this.rollIn <= 0) {
      this.rollIn = t.rollEvery;
      this.rollWay = -this.rollWay;
    }
    if (this.rollIn > t.rollEvery - t.rollPush) this.muscle.roll(this.rollWay * t.rollSpin * this.rag.throwScale, this.groundY);
  }

  /** Turning over onto his front, on his own muscles' say: the far arm goes across, the hips and chest follow it. */
  private turning(chest: RagPart, dt: number): void {
    const t = ReflexTuning;
    const over = _front.y < -0.55;
    this.turnLeft -= dt;
    if (over || this.turnLeft <= 0) {
      this.turnLeft = 0;
      this.lie = this.time + lerp(t.turnRest[0], t.turnRest[1], this.shape ? Math.max(this.shape.hurt, this.shape.woozy) : 0);
      return;
    }
    const gone = t.turnSeconds - this.turnLeft;
    const go = smoothstep(0.1, 0.4, gone) * smoothstep(-0.7, -0.2, _front.y);
    if (go > 0.05) this.muscle.roll(this.turnWay * t.turnSpin * go * this.rag.throwScale, this.groundY);
    for (const arm of this.arms) {
      // Rolling to his left the right arm goes over, and the left one lies out of the way over his head.
      const across = arm.side === -this.turnWay;
      _b.copy(chest.p).addScaledVector(_left, -arm.side * 0.42).addScaledVector(_front, 0.3);
      if (across) this.blendReach(arm, _b, smoothstep(0, 0.3, gone));
    }
    const far = this.legs.find(l => l.side === -this.turnWay);
    // The far knee comes up and over with it.
    if (far) this.pose(far, 0.9 * smoothstep(0, 0.3, gone), 1.1 * smoothstep(0, 0.3, gone));
  }

  private look(chest: RagPart, dt: number): void {
    this.groundIn -= dt;
    if (this.groundIn > 0) return;
    this.groundIn = ReflexTuning.groundEvery;
    // Only probe early in a living fall, on the same cadence as the floor.
    // A shoulder-height wall on one side must not pull the other hand to it.
    if (DevFlags.wallBrace && this.phase === 'fall' && this.age < 0.65 && this.dying < 0
      && !this.knockout && !this.seize && chest.p.y > this.groundY + 0.65) {
      _d.set(chest.v.x, 0, chest.v.z);
      if (_d.lengthSq() > 0.64) {
        _d.normalize();
        _front.set(0, 0, 1).applyQuaternion(chest.q);
        _left.set(1, 0, 0).applyQuaternion(chest.q);
        for (const arm of this.arms) {
          if (!arm.elbow || !arm.tip.lengthSq() || _front.dot(_d) < -0.2 || arm.side * _left.dot(_d) < -0.28) continue;
          const reach = arm.upper + arm.tip.length();
          if (this.rag.physics.raycastInto(arm.shoulder.p, _d, reach, CG.World, _ray)
            && _ray.distance > 0.08 && Math.abs(_ray.normal.y) < 0.4 && _ray.normal.dot(_d) < -0.45) {
            arm.wall.copy(_ray.point).addScaledVector(_ray.normal, 0.07);
            arm.wallAt = this.age;
          }
        }
      }
    }
    _origin.copy(chest.p);
    _origin.y += 0.2;
    if (this.rag.physics.raycastInto(_origin, DOWN, 40, CG.World, _ray) && _ray.distance > 0 && _ray.normal.y > 0.45) {
      this.groundY = _ray.point.y;
    }
    // A rail or stair may be under just one hand. Sample a short distance
    // ahead of each shoulder, never ahead of the entire actor. The ray can
    // invite a reach. Only the solver can say the hand actually took weight.
    if (!Recovery.brace || !KNOCK_PASS || this.phase !== 'fall' || this.age > 0.85 ||
        this.dying >= 0 || this.knockout || this.seize || chest.v.y >= -0.2 ||
        chest.p.y - this.groundY < 0.32 || !humanChain(this.rag.source.rig)) return;
    _d.set(chest.v.x, 0, chest.v.z);
    if (_d.lengthSq() < 0.35) return;
    _d.normalize();
    _left.set(1, 0, 0).applyQuaternion(chest.q);
    _front.set(0, 0, 1).applyQuaternion(chest.q);
    if (_front.dot(_d) < -0.32) return;
    for (const arm of this.arms) {
      if (!arm.elbow || !arm.tip.lengthSq() || arm.yieldAt >= 0 || arm.elbow.muscle!.broken ||
          arm.shoulder.muscle!.broken || arm.shoulder.muscle!.strength < ReflexTuning.reachFrom) continue;
      const length = arm.upper + arm.fore;
      _origin.copy(arm.shoulder.p).addScaledVector(_d, 0.56 * length).addScaledVector(_left, arm.side * 0.21 * length);
      _origin.y = arm.shoulder.p.y + 0.07;
      if (!this.rag.physics.raycastInto(_origin, DOWN, length + 0.25, CG.World, _ray) ||
          _ray.distance <= 0.1 || _ray.normal.y < 0.78 || _ray.point.y < this.groundY + 0.12 ||
          _ray.collider?.isSensor()) continue;
      arm.ledge.copy(_ray.point).addScaledVector(_ray.normal, 0.095);
      arm.ledgeAt = this.age;
    }
  }

  /** Sample at the end of the rest, then through the push and the handoff.
   * No assistance on the first unsupported frame. Let a tiny bounce settle,
   * then return to the actual fall if the entire support has gone. */
  private support(hips: RagPart, dt: number): void {
    if (!Recovery.rise || this.phase === 'fall' || this.dying >= 0 || this.kept || this.seize?.active ||
        !humanChain(this.rag.source.rig)) return;
    // Even early in a long rest a collapsing floor can put the body back in flight.
    if (this.phase === 'lying' && this.time + 0.16 < this.lie && hips.v.y >= -1.6 * this.rag.throwScale) return;
    const stage = this.stage ??= new GroundLoad();
    stage.sample(this.rag, dt);
    if (!stage.base) {
      this.ready = false;
      this.held = 0;
      if (stage.unloaded >= 0.095 && (this.phase !== 'lying' || hips.v.y < -0.6 * this.rag.throwScale)) {
        this.lift.force = this.blow = this.startU = this.effort = this.progress = 0;
        this.lie = Math.min(this.lie, 0.38);
        this.offFeet(hips.v, false);
      }
      return;
    }
    if (this.phase === 'struggle' || this.pushed) {
      // Follow the arm currently under load, then center over the knees.
      // Avoid a one-frame switch of arm when a palm bounces.
      const l = this.limbStrength(H.upperArmL, H.foreArmL, H.handL);
      const r = this.anim.rightHandBusy ? 0 : this.limbStrength(H.upperArmR, H.foreArmR, H.handR);
      const planted = stage.L.armShare * l - stage.R.armShare * r;
      const bias = clamp(0.78 * planted - 0.34 * this.lead, -r, l);
      this.post = damp(this.post, bias * (1 - smoothstep(0.42, 1, this.progress)), 15, dt);
    }
  }

  private advance(hips: RagPart, dt: number): void {
    const t = ReflexTuning;
    if (this.phase === 'fall' && this.tumble && !this.tumble.done) {
      // Kneeling, sitting: on his way down still, however slow.
      this.landed = 0;
    } else if (this.phase === 'fall') {
      const low = hips.p.y - this.groundY < this.standHips * t.landHeight && hips.v.length() < t.landSpeed * this.rag.throwScale;
      this.landed = low ? this.landed + dt : 0;
      if (this.landed > t.landHold || this.time > t.maxFall) this.enter('lying');
    } else if (Recovery.rise && this.stage && !this.stage.base && this.dying < 0 && !this.seize?.active) {
      return;
    } else if (this.phase === 'lying') {
      const calm = hips.v.length() < t.gatherSpeed || this.time > this.lie + t.gatherPatience;
      if (this.dying < 0 && !this.kept && !this.seize?.active && this.time > this.lie && calm && this.turnLeft <= 0) this.rise();
    } else if (this.phase === 'struggle') {
      // Dead, it gets no further up and is not handed back.
      if (this.dying < 0) {
        if (!this.canPush()) this.abortStruggle();
        else this.push(dt);
      }
    } else if (this.dying < 0 && !this.seize?.active && this.time > (this.pushed ? t.upGather : lerp(0.22, t.gatherSeconds, this.hurt))) {
      this.ready = true;
    }
  }

  /** Face up or face down, read off the chest (with hysteresis near side-lying). Also where a legless body stops. */
  private pickGetUp(): GetUpKind {
    if (this.legs.length === 0 || this.anim.prone) return 'crawl';
    // On four legs the head is always forward of the hips: there is no getting up the other way round.
    if (this.rag.source.rig.bones[HoundBone.jaw]?.name === 'jaw') return 'prone';
    const chest = this.spine ?? this.rag.parts[0]!;
    _front.set(0, 0, 1).applyQuaternion(chest.q);
    if (Math.abs(_front.y) < 0.08 && this.lastGetUp !== null) return this.lastGetUp;
    const choice: 'supine' | 'prone' = _front.y > 0 ? 'supine' : 'prone';
    this.lastGetUp = choice;
    return choice;
  }

  private startGather(): void {
    this.kind = this.pickGetUp();
    this.startU = 0;
    this.lead = this.leadSide(0);
    this.readFrame(this.kind, 0, this.lead);
  }

  /**
   * Has the animator pose the get-up at `u` and reads each joint's target out of it. With `flip` 0 the animator picks the
   * lead side, as it always has for the first frame. Notes where that frame has the hips and the chest, over the floor.
   */
  private readFrame(kind: GetUpKind, u: number, flip: number): void {
    const { rag, anim } = this;
    const bones = rag.source.bones;
    const defs = rag.source.rig.bones;
    const keep = this.keep;
    for (let i = 0; i < bones.length; i++) keep[i]!.copy(bones[i]!.quaternion);
    _a.copy(bones[0]!.position);
    if (flip === 0 || !anim.poseGetUpAt) anim.poseGetUpStart!(kind, this.startHips);
    else anim.poseGetUpAt(kind, u, this.startHips, flip);
    for (const part of rag.parts) {
      const parent = part.parent;
      if (!parent) continue;
      const pose = part.muscle!.pose;
      pose.identity();
      for (let b = part.bone; b !== parent.bone; b = defs[b]!.parent) pose.premultiply(bones[b]!.quaternion);
    }
    this.startHipsTurn.copy(bones[0]!.quaternion);
    this.keyHips = this.keyChest = this.startHips.y;
    this.keyTilt = 0;
    const chest = this.spine;
    if (chest) {
      // The chest's place in the frame, down the chain from the hips, which sit on the root.
      let n = 0;
      for (let b = chest.bone; b >= 0 && n < _path.length; b = defs[b]!.parent) _path[n++] = b;
      _b.set(0, 0, 0);
      _q.identity();
      for (let i = n - 1; i >= 0; i--) {
        const bone = bones[_path[i]!]!;
        _b.add(_d.copy(bone.position).applyQuaternion(_q));
        _q.multiply(bone.quaternion);
      }
      this.keyChest = _b.y + _d.copy(this.lift.chestAt).applyQuaternion(_q).y;
      this.keyTilt = Math.acos(clamp(_d.set(0, 1, 0).applyQuaternion(_q).y, -1, 1));
    }
    // These bones are the ragdoll's, and the merged ones are not rewritten by anything until the handover.
    for (let i = 0; i < bones.length; i++) bones[i]!.quaternion.copy(keep[i]!);
    bones[0]!.position.copy(_a);
  }

  /** Recheck both joints and the actual hand after damage or a grip change. */
  private availableArms(): number {
    let count = 0;
    for (const arm of this.arms) {
      const upper = arm.shoulder.muscle!, lower = arm.elbow?.muscle;
      arm.available = !lower || lower.broken || upper.broken || !arm.wrist.lengthSq() || (arm.side < 0 && this.anim.rightHandBusy)
        ? 0 : Math.min(upper.strengthTo, lower.strengthTo);
      if (arm.available >= ReflexTuning.reachFrom) count++;
    }
    return count;
  }

  private poseFall(hips: RagPart, chest: RagPart, dt: number): void {
    const t = ReflexTuning;
    _fall.set(hips.v.x, 0, hips.v.z);
    if (_fall.lengthSq() < 0.25) {
      // Barely moving: it goes the way it has tipped.
      _fall.set(chest.p.x - hips.p.x, 0, chest.p.z - hips.p.z);
      if (_fall.lengthSq() < 0.01) _fall.copy(this.fallDir);
    }
    if (_fall.lengthSq() > 1e-6) _fall.normalize();
    const facing = _front.dot(_fall);
    const height = chest.p.y - this.groundY;
    const tipped = 1 - clamp(_up.y);
    const heightBrace = clamp(Math.max(1 - smoothstep(t.braceLow, t.braceHigh, height), tipped * 0.8));
    const w = this.age * t.flailRate + this.seed;
    const forward = clamp(facing * 0.5 + 0.5);
    // Thrown, the first thing anybody does is cover their face. Knocked cold, nothing does anything.
    const blast = this.plank || this.knockout ? 0 : this.guarding(hips);
    const falling = chest.v.y < -t.yieldFalling * this.rag.throwScale;
    const slack = this.knockout && this.age < t.koSeconds;
    const active = Recovery.brace && KNOCK_PASS && !slack && !this.seize && this.dying < 0 && humanChain(this.rag.source.rig);
    const traits = balanceTraits(this.rag.source.root);
    const alone = active && this.availableArms() < 2;
    const wound = this.woundPart;
    const pain = smoothstep(t.painFrom, 0.85, this.hurt);
    if (active) {
      this.fall.sample(this.rag, chest, this.head, this.age, dt, traits);
      this.stage ??= new GroundLoad();
      this.stage.readArms(this.rag, stepWeight(this.rag));
    }
    // For a topple the feet still resist gravity. Keep the reach low until
    // the trunk tips, except on a fast descent or toward a wall.
    const free = Math.max(smoothstep(4, 7, -chest.v.y), 1 - this.fall.normal.y);
    const tippedBrace = heightBrace * smoothstep(0, 0.1, this.fall.urgency);
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i]!;
      const intent = arm.intent;
      const ledgeTime = this.age - arm.ledgeAt;
      const ledge = arm.ledgeAt >= 0 && ledgeTime < 0.16;
      if (active) {
        const protect = wound && wound !== arm.shoulder && wound !== arm.elbow && arm.available >= t.reachFrom;
        intent.select(this.fall, traits, arm.side, arm.available, alone,
          protect ? pain * (alone || traits.side !== arm.side || this.woundRegion === 'abdomen' ? 0.85 : 0.22) : 0, blast);
      }
      // A loaded hand completes its compression, even when the torso has already stopped.
      const usable = !active || arm.available >= t.reachFrom;
      const committed = active && usable && (arm.yieldAt >= 0 || ledge);
      const guard = !usable ? 0 : committed || !active ? blast : intent.cover;
      const catchWeight = committed ? 1 : lerp(tippedBrace * arm.available, intent.brace, clamp(0.35 + free));
      const brace = !active ? heightBrace : lerp(catchWeight, heightBrace * arm.available, smoothstep(0, 0.15, blast));
      const a = Math.sin(w + arm.phase);
      const b = Math.cos(w * 0.7 + arm.phase);
      // Wide and wheeling, in the chest's axes.
      _dir.copy(_left).multiplyScalar(arm.side * 0.85);
      _dir.addScaledVector(_up, a * t.flailSize + 0.1).addScaledVector(_front, 0.35 + b * t.flailSize);
      _dir.normalize();
      // Out toward the floor it is falling at. Backward there is little reach behind a shoulder, so it goes out to the side.
      _a.copy(_fall).multiplyScalar(lerp(0.5, 0.95, forward));
      _a.addScaledVector(active ? this.fall.normal : UP, -0.7).addScaledVector(_left, arm.side * lerp(0.6, 0.22, forward));
      _a.normalize();
      _dir.lerp(_a, brace).normalize();
      const give = this.give(arm, brace, falling);
      this.aim(arm, _dir, lerp(t.flailElbow + a * 0.3, lerp(t.braceElbow, t.yieldElbow, give), brace));
      // Ease out as the elbow folds, the body turns away, or the floor takes
      // precedence. Use the existing muscle targets, never pin a rigid body.
      const since = this.age - arm.wallAt;
      if (usable && arm.elbow && ledge && guard <= 1e-3 && this.dying < 0 && !this.seize) {
        // Transfer from targeting the tread to bending against it. Nothing
        // attaches the wrist to the scenery if the support disappears.
        const strength = (1 - smoothstep(0.09, 0.16, ledgeTime)) * (1 - give);
        this.guide(arm, arm.ledge, 0.8 * strength);
        this.blendReach(arm, arm.ledge, strength);
      } else if (usable && arm.wallAt >= 0 && since >= 0 && since < 0.16 && guard <= 1e-3 && this.dying < 0 && !this.seize) {
        _a.copy(arm.wall).sub(arm.shoulder.p);
        const weight = (1 - smoothstep(0.085, 0.16, since)) * smoothstep(0.06, 0.22, _a.length())
          * smoothstep(0.48, 0.96, height) * smoothstep(-0.1, 0.1, _a.dot(_front));
        if (weight > 0) this.blendReach(arm, arm.wall, weight);
      } else if (active && usable && wound && wound !== arm.shoulder && wound !== arm.elbow) {
        // Begin drawing the hands back as the hips settle. A bounce can
        // still reverse the motion before we transition to lying.
        const settled = smoothstep(0, t.landHold, this.landed) * pain;
        const hold = Math.max(committed ? 0 : intent.wound, settled);
        if (hold > 1e-3) {
          _b.copy(this.woundAt).applyQuaternion(wound.q).add(wound.p);
          if (Recovery.contact && Recovery.reach && this.woundRegion === 'abdomen') {
            _b.addScaledVector(_left, arm.side * 0.05);
            this.guide(arm, _b, hold);
          }
          this.blendReach(arm, _b, hold);
        }
      }
      if (guard > 1e-3 && this.head) {
        _qKeepA.copy(arm.shoulder.muscle!.pose);
        const elbowMuscle = arm.elbow?.muscle ?? null;
        if (elbowMuscle) _qKeepB.copy(elbowMuscle.pose);
        _b.copy(_front).multiplyScalar(0.14).addScaledVector(_left, arm.side * 0.07).add(this.head.p);
        if (Recovery.contact && Recovery.reach) {
          _b.addScaledVector(_front, 0.02).addScaledVector(_left, 0.035 * arm.side);
          this.guide(arm, _b, guard);
        }
        this.reach(arm, _b);
        if (guard < 0.999) {
          arm.shoulder.muscle!.pose.slerp(_qKeepA, 1 - guard);
          if (elbowMuscle) elbowMuscle.pose.slerp(_qKeepB, 1 - guard);
        }
      }
      const gain = slack ? 1 : lerp(1, lerp(t.braceGain, t.yieldGain, give), brace);
      arm.shoulder.muscle!.gain = gain;
      if (arm.elbow) arm.elbow.muscle!.gain = gain;
    }
    const chin = lerp(lerp(t.fallChin, t.fallChinUp, forward), t.fallChin, active ? this.fall.danger : 0);
    const plank = this.plankLeft;
    if (plank >= 0.999) {
      this.head?.muscle!.pose.setFromAxisAngle(X_AXIS, chin);
      return;
    }
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i]!;
      const pedal = Math.sin(w * 0.55 + leg.phase) * (1 - heightBrace);
      // In between one knee goes and the other follows, never the pair of them like hinges.
      const first = !this.shape ? 1 : (leg.side > 0) === (Math.sin(this.seed) > 0) ? 1.35 : 0.45 + 0.35 * smoothstep(0.25, 0.7, this.age);
      this.pose(leg, t.tuckHip * (0.7 + pedal * 0.5) * first, t.tuckKnee * (0.75 - pedal * 0.4) * first);
      if (plank > 1e-3 && this.plankPose) {
        leg.hip.muscle!.pose.slerp(this.plankPose[leg.hip.bone]!, plank);
        if (leg.knee) leg.knee.muscle!.pose.slerp(this.plankPose[leg.knee.bone]!, plank);
      }
    }
    this.curl(lerp(t.fallCurl, t.fallArch, forward), chin);
    if (plank > 1e-3 && this.plankPose && this.spine) {
      this.spine.muscle!.pose.slerp(this.plankPose[this.spine.bone]!, plank);
    }
  }

  /** 1 while legs are locked for a body tipping over its feet, fading to nothing. */
  private get plankLeft(): number {
    const stiff = this.seize?.active && !this.seize.legsParalysed;
    const seconds = stiff ? SeizeTuning.livingPlankSeconds : this.knockout ? ReflexTuning.koPlank : ReflexTuning.plankSeconds;
    return this.plank ? 1 - smoothstep(seconds * 0.6, seconds, this.age) : 0;
  }

  /**
   * 1 while a thrown body's hands cover its face. They stay there while it is going up or hanging at the top, and let go as it
   * comes down at `guardFalling` or gets low, so they are free to meet the floor.
   */
  private guarding(hips: RagPart): number {
    const t = ReflexTuning;
    if (this.guardEnd < 0) {
      const up = !KNOCK_PASS || (hips.p.y - this.groundY > this.standHips * t.landHeight && hips.v.y > -t.guardFalling * this.rag.throwScale);
      if (!up || this.age >= t.guardHold) this.guardEnd = Math.min(this.age, t.guardHold);
    }
    return this.guardEnd < 0 ? 1 : 1 - smoothstep(this.guardEnd, this.guardEnd + t.guardFade, this.age);
  }

  /**
   * How far a bracing hand has given, 0 to 1. Once it is on the floor with the chest still coming down, the elbow bends and
   * the arm goes softer, so the weight comes through it instead of stopping on a straight arm. It does not take it back.
   */
  private give(arm: Arm, brace: number, falling: boolean): number {
    const t = ReflexTuning;
    if (!KNOCK_PASS || !arm.elbow) return 0;
    if (arm.yieldAt < 0) {
      if (Recovery.brace && (this.dying >= 0 || this.seize || (this.knockout && this.age < t.koSeconds))) return 0;
      if (this.stage) {
        // Contact may already have arrested the descent. Read the impulse at this arm.
        const load = this.stage.at(arm.side).arm;
        if (load < 0.008 || (!falling && load < 0.12) || brace < 0.23 ||
            arm.shoulder.muscle!.broken || arm.elbow.muscle!.broken) return 0;
        arm.yieldRate = lerp(1.02, 1.55, smoothstep(0.04, 0.72, load));
      } else {
        if (!falling || brace < 0.5) return 0;
        _b.copy(arm.tip).applyQuaternion(arm.elbow.q).add(arm.elbow.p);
        if (_b.y - this.groundY >= t.yieldReach) return 0;
        arm.yieldRate = 1;
      }
      arm.yieldAt = this.age;
    }
    return smoothstep(0, t.yieldSeconds, (this.age - arm.yieldAt) * arm.yieldRate);
  }

  /**
   * The legs draw up as the body comes up, not ahead of it: driven to the frame's pose at once, a body face up lying flat
   * swung its legs into the air before it sat up.
   */
  private poseStruggle(): void {
    const amount = smoothstep(0, 1, this.progress);
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i]!;
      // A loaded trailing leg props the pelvis while the lead knee comes in first.
      const lead = this.lead * leg.side;
      const k = Recovery.rise && this.stage ? amount + lead * 0.52 * amount * (1 - amount) : amount;
      leg.hip.muscle!.pose.slerpQuaternions(this.legFrom[leg.hip.bone]!, this.legTo[leg.hip.bone]!, k);
      if (leg.knee) leg.knee.muscle!.pose.slerpQuaternions(this.legFrom[leg.knee.bone]!, this.legTo[leg.knee.bone]!, k);
    }
  }

  /** Giving out, the elbows give as a brace does, or straight arms under the shoulders hold the body up on their stops. */
  private poseSlump(): void {
    const bend = ReflexTuning.yieldElbow;
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i]!;
      const e = arm.elbow?.muscle;
      if (Recovery.rise && this.stage && this.kind === 'prone') {
        // Release the locked shoulder. The elbow slips outward as it gives,
        // leaving space for the torso to come down onto the forearm.
        _dir.copy(_left).multiplyScalar(arm.side * 0.88).addScaledVector(_up, -0.42).addScaledVector(_front, 0.2);
        // On the low side of a roll, reaching outward in chest space can
        // drive a straight arm into the ground. Slide that elbow along it.
        _dir.y = clamp(_dir.y, -0.16, 0.04);
        this.aim(arm, _dir.normalize(), bend + 0.36);
      } else if (Recovery.rise && this.stage && this.kind === 'supine') {
        // A palm posted behind the hip can still hold the shoulders up.
        // Let the upper arm open sideways and let the forearm fold free.
        _dir.copy(_left).multiplyScalar(arm.side * 0.86).addScaledVector(_up, -0.52).addScaledVector(_front, 0.06);
        _dir.y = Math.max(_dir.y, -0.19);
        this.aim(arm, _dir.normalize(), bend + 0.2);
      } else if (e) e.pose.setFromAxisAngle(e.hingeAxis, clamp(-bend, e.lo, e.hi));
    }
  }

  private poseLying(chest: RagPart): void {
    const t = ReflexTuning;
    const felt = this.hurt >= t.painFrom;
    const stir = Math.sin(this.age * t.writheRate + this.seed);
    const wound = this.woundPart;
    const region = this.woundRegion;
    // A leg or the belly gets both hands clamped on it; anything else one, and a curl round the belly with the other.
    const both = STRENGTH_PASS && (region === 'abdomen' || isLegRegion(region));
    const gut = STRENGTH_PASS && felt && (region === 'abdomen' || (this.spine?.muscle!.strengthTo ?? 1) < 1);
    const active = Recovery.brace && KNOCK_PASS && !this.knockout && !this.seize && this.dying < 0 &&
      this.rollLeft <= 0 && humanChain(this.rag.source.rig);
    const traits = balanceTraits(this.rag.source.root);
    const alone = active && this.availableArms() < 2;
    const rise = active && Recovery.rise && this.stage?.base && !this.anim.prone && this.canPush()
      ? prepareRise(this.lie - this.time, chest.v.length(), chest.w.length(), this.hurt, traits) : 0;
    // Keep the post opposite the leading leg, as in the push that follows.
    // Prefer the loaded side before falling back to handedness.
    const postingSide = rise > 0 ? -this.leadSide(-traits.side) : traits.side;
    let clutching = false;
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i]!;
      const able = (active ? arm.available : arm.shoulder.muscle!.strengthTo) >= t.reachFrom;
      arm.clutch = felt && able && (both || !clutching) && wound !== null && wound !== arm.shoulder && wound !== arm.elbow;
      const post = able ? rise * (alone || arm.side === postingSide ? 0.7 : 0.35) : 0;
      if (arm.clutch) {
        clutching = true;
        _b.copy(this.woundAt).applyQuaternion(wound!.q).add(wound!.p);
        if (both) {
          // On a twisted trunk, stack the distant hand slightly higher so it can
          // reach across the nearer forearm without the two wrists competing.
          if (Recovery.contact && Recovery.reach && region === 'abdomen') {
            const offset = _d.subVectors(_b, chest.p).dot(_left);
            const crossing = smoothstep(0.035, 0.1, Math.abs(offset));
            // Approach over the ribs before closing the gap between the palms.
            if (active) _b.addScaledVector(_front, 0.12 * (1 - smoothstep(0.05, 0.32, this.time)));
            _b.addScaledVector(_left, arm.side * lerp(active ? 0.025 : 0.05, 0.012, crossing));
            _b.addScaledVector(_up, -Math.sign(offset) * arm.side * 0.044 * crossing);
          } else _b.addScaledVector(_left, arm.side * 0.05);
        }
        if (Recovery.contact && Recovery.reach && (region === 'abdomen' || region === 'chest')) {
          this.guide(arm, _b, (1 - post) * smoothstep(0, 0.25, this.time + (active && gut ? 0.12 : 0)));
        }
        this.reach(arm, _b);
      } else if (felt) {
        // Nothing to hold, so it curls in on the belly, the way a body guards what it has left.
        _b.copy(chest.p).addScaledVector(_up, -0.1).addScaledVector(_front, 0.2).addScaledVector(_left, arm.side * 0.1);
        this.reach(arm, _b);
      } else {
        _dir.copy(DOWN).addScaledVector(_left, arm.side * 0.8);
        this.aim(arm, _dir.normalize(), 0.6);
      }
      if (post > 0) {
        // Face down, draw the palm under the shoulder. On the back post beside the hip.
        _b.copy(arm.shoulder.p).addScaledVector(_left, arm.side * 0.13)
          .addScaledVector(_up, -arm.fore * lerp(0.3, 1.35, smoothstep(-0.6, 0.6, _front.y)));
        _b.y = this.groundY + 0.075;
        this.blendReach(arm, _b, post);
      }
    }
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i]!;
      // The shot leg is drawn up and kept still, held, while the other kicks; a gut wound draws both knees up.
      const held = STRENGTH_PASS && wound !== null && (wound === leg.hip || wound === leg.knee);
      const draw = !felt ? 0.3 : gut ? t.gutDraw : held ? 1 : 0.5 + 0.5 * Math.sin(this.age * t.writheRate * 0.7 + leg.phase) * (0.6 + stir * 0.4);
      this.pose(leg, t.writheHip * draw, t.writheKnee * draw);
    }
    this.curl(gut ? t.gutCurl : t.lyingCurl * (felt ? 1 : 0.3), _front.y > 0 ? 0.4 : -0.35);
  }

  private curl(spine: number, head: number): void {
    this.spine?.muscle!.pose.setFromAxisAngle(X_AXIS, spine);
    this.head?.muscle!.pose.setFromAxisAngle(X_AXIS, head);
  }

  private pose(leg: Leg, hip: number, knee: number): void {
    leg.hip.muscle!.pose.setFromAxisAngle(X_AXIS, -hip);
    const k = leg.knee?.muscle;
    if (k) k.pose.setFromAxisAngle(k.hingeAxis, clamp(knee, k.lo, k.hi));
  }

  private guide(arm: Arm, target: THREE.Vector3, weight: number): void {
    const base = arm.shoulder.parent!;
    arm.goal.subVectors(target, base.p).applyQuaternion(_inv.copy(base.q).conjugate());
    arm.reachWeight = weight;
  }

  /** Move the wrist toward a target carried by the moving chest. Equal
   * opposite impulses at the same point cannot steer the whole body.
   * Rapier owns the final contact and can block an unreachable target. */
  guideHands(dt: number): void {
    if (this.dying >= 0 || this.seize || this.knockout) return;
    for (const arm of this.arms) {
      const fore = arm.elbow;
      if (!fore || !arm.reachWeight || !arm.wrist.lengthSq() || fore.muscle!.broken || arm.shoulder.muscle!.broken) continue;
      const strength = arm.reachWeight * Math.min(fore.muscle!.drive, arm.shoulder.muscle!.drive);
      if (strength < 0.02) continue;
      const chest = arm.shoulder.parent!;
      // The arm crossing the midline has a longer lever and more resistance
      // from the ribs than the hand on the near side.
      const cross = smoothstep(0, 0.08, -arm.side * arm.goal.x);
      const rate = 33 + 14 * cross;
      const damping = 1.6 * rate;
      fore.body.translation(_origin);
      _origin.add(_a.copy(arm.wrist).applyQuaternion(fore.q));
      chest.body.translation(_a);
      _dir.copy(arm.goal).applyQuaternion(chest.q).add(_a).sub(_origin);
      fore.body.velocityAtPoint(_origin, _a);
      chest.body.velocityAtPoint(_origin, _b);
      _dir.multiplyScalar(rate * rate).addScaledVector(_a.sub(_b), -damping);
      // Implicit damping avoids overshoot at 30 Hz. Cap acceleration when the
      // target is behind armor so the hand can rest against the contact.
      const step = dt * fore.mass * 0.6 * strength / (1 + damping * dt + rate * rate * dt * dt);
      _dir.clampLength(0, 265 + 120 * cross).multiplyScalar(step);
      fore.push.add(_dir);
      chest.push.sub(_dir);
      fore.body.worldCom(_a);
      chest.body.worldCom(_b);
      fore.tau.add(_a.subVectors(_origin, _a).cross(_dir));
      chest.tau.sub(_b.subVectors(_origin, _b).cross(_dir));
    }
  }

  /** Points an upper arm along a world direction, with this much bend at the elbow. */
  private aim(arm: Arm, dir: THREE.Vector3, bend: number): void {
    const chest = arm.shoulder.parent!;
    _a.copy(dir).applyQuaternion(_inv.copy(chest.q).conjugate());
    if (_a.lengthSq() < 1e-8) _a.copy(arm.rest);
    else _a.normalize();
    // A shoulder reaches behind the body much less than in front of it.
    if (_a.z < -0.5) {
      const xyLen = Math.hypot(_a.x, _a.y);
      const xyTarget = Math.sqrt(0.75);
      _a.z = -0.5;
      if (xyLen > 1e-5) {
        const s = xyTarget / xyLen;
        _a.x *= s;
        _a.y *= s;
      } else {
        _a.x = arm.side * xyTarget * 0.6;
        _a.y = -xyTarget * 0.8;
      }
    }
    if (arm.rest.dot(_a) < -0.999) {
      _d.set(0, 0, 1).cross(arm.rest);
      if (_d.lengthSq() < 1e-6) _d.set(arm.side, 0, 0).cross(arm.rest);
      _d.normalize();
      arm.shoulder.muscle!.pose.setFromAxisAngle(_d, Math.PI);
    } else {
      arm.shoulder.muscle!.pose.setFromUnitVectors(arm.rest, _a);
    }
    const e = arm.elbow?.muscle;
    if (e) e.pose.setFromAxisAngle(e.hingeAxis, clamp(-bend, e.lo, e.hi));
  }

  private blendReach(arm: Arm, target: THREE.Vector3, weight: number): void {
    const shoulder = arm.shoulder.muscle!, elbow = arm.elbow!.muscle!;
    _qKeepA.copy(shoulder.pose);
    _qKeepB.copy(elbow.pose);
    this.reach(arm, target);
    shoulder.pose.slerp(_qKeepA, 1 - weight);
    elbow.pose.slerp(_qKeepB, 1 - weight);
  }

  /** Two-bone reach for a world point. The elbow goes out and back. */
  private reach(arm: Arm, target: THREE.Vector3): void {
    const { upper, fore } = arm;
    if (upper <= 1e-5 || fore <= 1e-5) return;
    _dir.copy(target).sub(arm.shoulder.p);
    const rawLen = _dir.length();
    const d = Math.max(clamp(rawLen, Math.abs(upper - fore) + 0.02, upper + fore - 0.01), 1e-4);
    if (rawLen > 1e-5) _dir.multiplyScalar(1 / rawLen);
    else _dir.copy(_front);
    const bend = Math.PI - Math.acos(clamp((upper * upper + fore * fore - d * d) / (2 * upper * fore), -1, 1));
    const lean = Math.acos(clamp((upper * upper + d * d - fore * fore) / (2 * upper * d), -1, 1));
    _b.copy(_left).multiplyScalar(arm.side * 0.7).addScaledVector(_front, -0.6).addScaledVector(_up, -0.3);
    _b.addScaledVector(_dir, -_b.dot(_dir));
    if (_b.lengthSq() > 1e-6) {
      _b.normalize();
    } else {
      _b.crossVectors(_dir, _up);
      if (_b.lengthSq() < 1e-6) _b.crossVectors(_dir, _left);
      if (_b.lengthSq() > 1e-6) _b.normalize();
      else _b.set(0, -1, 0);
    }
    _a.copy(_dir).multiplyScalar(Math.cos(lean)).addScaledVector(_b, Math.sin(lean));
    this.aim(arm, _a, bend);
  }

  private clutches(part: RagPart): boolean {
    for (const arm of this.arms) if (arm.clutch && (arm.shoulder === part || arm.elbow === part)) return true;
    return false;
  }

  private setStrengths(dt: number): void {
    const t = ReflexTuning;
    // A body that has died is not pushing: no push gain, no lift, and what it was holding fades as a gather's would.
    const fighting = (this.phase === 'struggle' || this.pushed) && this.dying < 0;
    const table = this.phase === 'fall' ? t.fall : this.phase === 'lying' ? t.lying : fighting ? t.struggle : t.gather;
    // A landing knocks the strength out of everything for a moment. It is why a hand on the floor gives instead of propping.
    const stunned = 1 - t.stunLoss * this.stun;
    const fading = this.dying >= 0 ? this.dying / t.dieSeconds : 1;
    const awake = smoothstep(0, t.reaction * 2, this.age - t.reaction);
    const scale = stunned * fading * (this.plank ? 1 : awake);
    // Giving out: the arms go first and the rest goes back to lying. Knocked down, all at once.
    const sag = this.slump < 0 ? 0 : this.knocked ? 1 : smoothstep(0, this.slumpFor, this.slump);
    const parts = this.rag.parts;
    const g = this.rag.gravity;
    const seizeActive = this.seize?.active === true;
    let arms = 0;
    let armDrive = 0;
    let legs = 0;
    let legDrive = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const m = part.muscle!;
      if (!part.parent || m.role === null) continue;
      let want = table[m.role] * scale;
      if (STRENGTH_PASS && m.role === 'spine' && this.phase === 'lying' && this.hurt >= t.painFrom && (this.woundRegion === 'abdomen' || m.strengthTo < 1)) want = Math.max(want, t.gutSpine * scale);
      if (this.phase === 'fall') {
        if (m.role === 'leg') want = lerp(want, t.plankLeg, this.plankLeft);
        else if (m.role === 'spine') want = lerp(want, t.plankSpine, this.plankLeft);
      }
      if (sag > 0) want = lerp(want, (m.role === 'arm' ? t.slumpArm : t.lying[m.role]) * scale, sag);
      if (STRENGTH_PASS && m.role === 'arm' && this.phase === 'lying' && this.clutches(part)) want = Math.max(want, t.clutchArm * scale);
      // What its wounds leave the limb: a paralysed leg is driven at nothing, and lies dead on its ligaments.
      want *= m.strength;
      m.drive = damp(m.drive, want, t.driveRate, dt);
      if (m.role === 'arm') {
        arms++;
        armDrive += m.drive;
      } else if (m.role === 'leg') {
        legs++;
        legDrive += m.drive;
      }
      // Knocked cold: the neck lets go on the spot, and the arms have nothing in them.
      if (this.knockout) {
        if (m.role === 'head' && this.age < t.koHead) m.drive = 0;
        else if (m.role === 'arm' && this.age < t.koSeconds) m.drive = Math.min(m.drive, t.koArm);
      }
      if (this.phase !== 'fall') {
        const clutch = STRENGTH_PASS && m.role === 'arm' && this.phase === 'lying' && this.clutches(part);
        m.gain = fighting && (m.role === 'arm' || m.role === 'leg') ? t.pushGain : clutch ? 1.25 : 1;
        if (Recovery.rise && this.stage?.base && this.kind === 'supine' && fighting && this.slump < 0 && m.role === 'spine') {
          // Against a loaded hip the spine can brake the last part of a sit-up.
          // Keep the full fall and slip response if the support vanishes.
          m.gain += 0.66 * smoothstep(0.6, 0.95, this.progress) * this.stage.drive;
        }
        if (fighting && this.slump >= 0 && Recovery.rise && this.stage && m.role === 'arm') {
          m.gain = lerp(t.pushGain, 1, smoothstep(0, 0.12, this.slump));
        } else if (fighting && this.post !== 0 && m.role === 'arm') {
          const side = this.rag.info.bind[part.bone * 3]! > 0 ? 1 : -1;
          m.gain *= 1 + side * this.post * 0.22;
        }
      } else if (!seizeActive && m.role !== 'arm') {
        m.gain = 1;
      }
      // A working muscle carries its own weight, as in a collapse, or an arm on the floor cannot lift itself off it.
      // Falling, the legs keep theirs: feet need it on the floor to tip over. The arms and head keep `fallCarry` of it.
      const carry = this.phase === 'fall' ? t.fallCarry : this.dying >= 0 && this.knocked ? 0 : 1;
      if (m.role === 'arm' || m.role === 'head' || (m.role === 'leg' && this.phase !== 'fall')) {
        part.body.setGravityScale(g * (1 - carry * m.drive), false);
      } else if (m.role === 'leg' && this.phase === 'fall' && !seizeActive) {
        part.body.setGravityScale(g, false);
      }
    }
    const lift = this.lift;
    lift.force = lift.across = 0;
    lift.base = undefined;
    if (!fighting) return;
    // The lift rises with the effort toward the frame's heights, and is never more than its share of the body's weight times
    // the effort and the weaker of arms and legs: what they cannot push, it does not lift.
    const effort = this.pushed ? 1 : this.effort;
    const e = effort * effort * (3 - 2 * effort);
    const rag = this.rag;
    lift.hipsY = this.groundY + lerp(this.fromHips, this.keyHips, e) - t.assistSlack;
    lift.chestY = this.groundY + lerp(this.fromChest, this.keyChest, e) - t.assistSlack;
    lift.chest = this.spine;
    lift.band = t.assistBand;
    lift.damping = t.assistDamping;
    // As a share of the strength they push with, so the lift is all there with arms and legs at it.
    const limbs = Math.min(arms > 0 ? armDrive / arms / t.struggle.arm : 0, legs > 0 ? legDrive / legs / t.struggle.leg : 0);
    const shake = 1 + t.wobble * this.hurt * Math.sin(this.age * t.wobbleRate + this.seed) * Math.sin(this.age * t.wobbleRate * 0.31);
    // The post slips first. The body can still fold through the longer
    // slump, but it has lost its leverage as soon as the elbow opens.
    const release = Recovery.rise && this.stage && this.slump >= 0 ? Math.max(sag, smoothstep(0, 0.09, this.slump)) : sag;
    lift.force = t.assistMax * rag.mass * -GRAVITY * g * clamp(Math.min(1, effort / t.assistFull) * limbs * shake * (1 - release));
    if (Recovery.rise && this.stage) {
      lift.base = this.stage.base;
      lift.force *= this.stage.drive;
      lift.across = this.post * 0.028 * rag.source.rig.height;
    }
  }
}
