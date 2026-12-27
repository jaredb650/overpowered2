/**
 * Procedural humanoid animation.
 *
 * Feet are planted in world space and swing between predicted landing spots; the pelvis, spine, arms and head
 * are then driven from the gait phase and the measured velocity, so a character cannot foot-slide no matter how
 * the AI moves it. Hands are IK targets too, which is what lets weapons, swings and crawling share one path.
 * Actions layer on top, flinches ride on springs, and everything reads the severed set to pick a body plan.
 */
import * as THREE from 'three';
import type { AnimAction, BalancePlant, CharacterAnimation, LocomotionInput } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore4 } from '../../core/gore4';
import { Gore9 } from '../../core/gore9';
import { Recovery } from '../../core/recovery';
import { Gore6 } from '../../core/gore6';
import { balanceTraits } from '../../gore/balanceTraits';
import { HumanoidBone as H, isArmRegion, isLegRegion, type GoreRegion, type RigDef } from '../rig';
import type { ArchetypeDef } from '../archetypes';
import { GetUpPose, recoveryPose, sampleGetUp, type GetUpKind } from './getUp';
import { clearTorso, Limb, SupportGrip } from './ik';
import { ContactWave, ImpactRecovery, rootYaw, type ContactProfile } from './impact';
import { ImpactChain } from './propagation';
import { Counterstep, soleHeight } from './counterstep';
import { Footing, type Correction, type SwingOffset } from './footing';
import type { FallPose } from './fall';
import { MovePlayer, type MoveBody, type MoveClip, type MoveOpts } from './moveClip';
import { swingUp } from './poseCollision';
import { BREATH_BEND, Postures, type PostureName, type PostureShape } from './postures';
import { newSelfPose, selfPose, type SelfPose } from './selfShot';
import { HitSpring, Spring3 } from './springs';
import { Sway, type SwayPart } from './sway';
import { STYLES, type MoveStyle } from './styles';

const TAU = Math.PI * 2;
const LAND_LEAD = 0.36;
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));
const wrap = (a: number) => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;

const qA = new THREE.Quaternion();
const qB = new THREE.Quaternion();
const qC = new THREE.Quaternion();
const qD = new THREE.Quaternion();
const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const vC = new THREE.Vector3();
const _reach: Correction = { x: 0, z: 0, lift: 0 };
const _catchAim = new THREE.Vector2();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');

const qEuler = (out: THREE.Quaternion, x: number, y: number, z: number) => out.setFromEuler(euler.set(x, y, z, 'YXZ'));
/** The `selfShot` timeline's pose this frame (selfShot.ts). */
const _self = newSelfPose();
const _selfHead = new THREE.Vector3();
const _selfAt = new THREE.Vector3();
const _selfPole = new THREE.Vector3();

/** The most a bone's turn off the animation, and the hips' place off it, may be changing at when a body is handed back on its feet (`resume`), rad/s and m/s. */
const RESUME_SPIN = 12;
const RESUME_SPEED = 3;

/** A unit quaternion as a rotation vector (axis times angle, the short way round), written into `out`. */
function turnOf(q: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  const sign = q.w < 0 ? -1 : 1;
  const s = Math.hypot(q.x, q.y, q.z);
  const k = s > 1e-6 ? (2 * Math.atan2(s, Math.abs(q.w)) * sign) / s : 2 * sign;
  return out.set(q.x * k, q.y * k, q.z * k);
}
const clipPose = new GetUpPose();

/**
 * Stiffness and damping of the springs a flinch rides on, read when an animator is made. Damped at 0.8 of critical (0.6 for
 * the head), a hit lands, leans and comes back without rocking past where it started; at the old values, about half, the
 * chest rang past rest by a seventh of its lean. The peak barely moves with them: how far a flinch goes is set by its size.
 * The chest's also carries an enemy's own recoil (`play('shoot')`). `?mass=0` puts back the old ones, the same flag gore's
 * weight of hits reads (`MASS_PASS` in `gore/muscles.ts`), which characters do not import.
 */
export const FlinchSprings = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('mass') === '0'
  ? { spine: [170, 13], chest: [210, 15], head: [240, 13], pelvis: [180, 15] }
  : { spine: [110, 17], chest: [130, 19], head: [160, 15], pelvis: [120, 18] };

/**
 * How a hit shows on a body that stays on its feet (the gore update's R1, `?flinch=0` for the nod it replaces). Every figure is
 * the peak a flinch of size 1 reaches from rest, in radians unless it says otherwise; `flinch` sizes it by the weapon and the
 * body's build. What reads from behind the gun is sideways and down, so the trunk twists with the struck shoulder and drops
 * it, a struck arm is thrown back and out with the elbow folding after it, and a struck leg gives at the knee. It all rides on
 * `HitSpring`, which peaks in four frames and comes back overdamped: no part crosses rest on the way home.
 */
export const HitShape = {
  /** The trunk: leaning away along the shot, turning the struck shoulder with the round, and dropping that shoulder. */
  lean: 0.16,
  twist: 0.5,
  drop: 0.36,
  /** A round that lands nearer the spine than this share of the shoulder's width goes to one side or the other by turns. */
  centre: 0.6,
  /** Furthest fire can hold the trunk, on any axis. */
  trunkMax: 0.7,
  /** A round in the belly folds the body over it, whichever way it came. */
  fold: 0.22,
  /** The hips: pushed back along the shot and off to the side away from the struck shoulder, and sinking, in body heights. */
  hipBack: 0.035,
  hipSide: 0.03,
  hipSink: 0.04,
  hipsMax: 0.09,
  /** How much of the trunk's twist and roll the pelvis takes over planted feet. */
  hipsTurn: 0.25,
  /** The head, on a hit to it: snapped along the shot, turned and tipped by the side it was struck on. */
  headSnap: 0.4,
  headTurn: 0.34,
  headTilt: 0.26,
  headMax: 0.7,
  /** And on a hit to the trunk: how much of the shoulder's drop the head goes with, where it would otherwise stay level. */
  headFollow: 0.8,
  /** A struck arm: the upper arm thrown back along the shot and out from the body, and the elbow folding after it. */
  armSwing: 0.55,
  armOut: 0.45,
  elbow: 0.55,
  wrist: 0.4,
  armMax: 0.95,
  /** The arm on the struck side of a chest hit goes with the shoulder by this share, and the other arm by this one. */
  armFollow: 0.45,
  armOther: 0.12,
  /** A hand with a gun in it is thrown this much of that; the hand on its foregrip goes this much of the way with it. */
  gunArm: 0.75,
  gunFollow: 0.55,
  /** A struck leg: how far its knee gives per unit of size (1 is a buckle), and the most a flinch asks. */
  knee: 0.5,
  kneeMax: 0.8,
  /** And the body over it: bent forward, leaning to that side, the hips shifted toward it in body heights. */
  legFold: 0.1,
  legLean: 0.12,
  legShift: 0.024,
  /** On the floor: how far a struck leg jerks up along it (1 is the knee drawn right up), and how much more the trunk gives. */
  floorLeg: 0.9,
  floorTrunk: 0.8,
  /**
   * A hit to the trunk this big (its size for this build) on a body standing still takes a catch step along the
   * impact this far, in body heights, and the idle walks it home. Not again for `stepGap` seconds, or held
   * fire would have it dancing.
   */
  stepFrom: 1.2,
  step: 0.14,
  stepGap: 0.6,
};

/**
 * How a hurt body carries itself (the gore update's R2, `setHurt`): bent over and lower by how badly it is hurt, going back
 * to its last wound with a free hand, and limping on a leg its wounds have weakened.
 */
export const HurtShape = {
  /** At full hurt: radians the spine bends and the head hangs, and body heights the hips sink. */
  bend: 0.36,
  head: 0.16,
  drop: 0.045,
  /** Rate it eases in and out at, 1/s. */
  rate: 2.5,
  /** Hurt this much or more, a hand goes back to the last wound every `guardEvery` seconds (give or take 40%), for `guardFor`. */
  guardFrom: 0.4,
  guardEvery: 3.2,
  guardFor: 1.5,
  /**
   * A limp at full weakness: body heights the hips dip while the weak leg carries the body, radians the trunk lurches over
   * it, and, standing, body heights the hips rest toward the good leg.
   */
  limpDip: 0.04,
  limpRoll: 0.14,
  limpRest: 0.025,
  /** What a posture's `limp` (a wounded soldier's) adds to those three, the share it hurries the step on the bad leg by, and how low that foot swings. */
  heavyDip: 0.03,
  heavyRoll: 0.1,
  heavyRest: 0.03,
  hurry: 0.65,
  drag: 0.6,
};

/** How a body takes a hit that upsets its balance. */
const REEL = {
  /** Seconds of quick steps at full strength. */
  seconds: 1.15,
  /** Step rate while reeling, as a multiple of the walk at that speed. A catch step is fast or it is a fall. */
  cadence: 2,
  /** Lean per metre per second of reel, and the most of it. */
  lean: 0.09,
  leanMax: 0.5,
  /** How fast flailing arms and a buckled knee recover, in 1/s. */
  flailFade: 1.9,
  buckleFade: 2.6,
  /** How fast they get there, in 1/s. */
  takeUp: 16,
  /** Fraction of body height a buckled knee drops the hips, and the roll toward it. */
  buckleDrop: 0.075,
  buckleRoll: 0.34,
  /** How much of a flail takes a hand holding a gun with it. */
  gunHand: 0.55,
};

/** Clip length that is the cross-fade back into ordinary standing. */
const GETUP_RELEASE = 0.16;
/** Seconds to blend from a ragdoll's pose into the first frame of a clip. */
const POSE_MATCH = 0.42;
/** Shorter into a later frame, which a body that pushed itself part of the way up is already close to. */
const POSE_MATCH_PART = 0.25;
/** Longer for a body with no clip, whose whole change of pose is this blend. */
const POSE_MATCH_CRAWL = 0.7;
/** From on his feet or knees to lying, where gore had no room for a ragdoll. Hips from standing height reach 1.9 m/s, a real fall 3.7. */
const POSE_MATCH_FALL = 0.6;
/** Seconds a wound hold takes to arrive and to let go. */
const CLUTCH_RATE = 9;
/** The joints that reach the floor first, and how far above it their bones ride, which is about a limb's radius. */
const LOW_BONES = [H.foreArmL, H.handL, H.foreArmR, H.handR, H.shinL, H.footL, H.shinR, H.footR];
const FLOOR_CLEARANCE = 0.04;
/** Body heights a posture lets the hips down from which a man is off his feet: kneeling, squatting, cowering, not stooping. */
const LOW = 0.15;
/** Seconds a scripted man takes to settle to his pose's own height after a blend held him over the floor. */
const LIFT_FADE = 0.25;
/** Radians a body folds and leans to get a hand down a leg. */
const CLUTCH_BEND = 0.7;
const CLUTCH_ROLL = 0.2;
const GUARD_RATE = 12;
/**
 * How an armed soldier carries his gun (`LocomotionInput.aiming`). Angles in radians, places in unit-body metres.
 * The gun is mounted by its butt: that stays in the shoulder pocket and the muzzle comes up to the aim or hangs from it.
 */
const Carry = {
  /** Rates, 1/s, the gun comes up at (faster than any windup) and is let down or slung across at. */
  up: 15,
  down: 7,
  /** Where the butt sits: shares of the shoulder's width in, and up and ahead of the joint. */
  pocketX: 0.66,
  pocketY: 0.045,
  pocketZ: 0.085,
  /** Muzzle down at the low ready, and strolling with nobody about. */
  low: 0.62,
  rest: 0.86,
  /** The cheek goes to the stock: how far the head tips over and down to it. */
  tilt: 0.2,
  nod: 0.1,
  /** Forward lean behind an aimed gun. */
  lean: 0.07,
  /** Share of a hit's turn and fold of his trunk that takes the muzzle off its line. */
  jolt: 0.9,
  /** Speed from which a man running ahead carries it across his chest. */
  portFrom: 3.7,
};
/** Radians of sway at full daze, and how fast it goes. */
const DAZE_SWAY = 0.2;
/**
 * On all fours (posture `fours`), in body heights: the wrist over the palm when the palm is flat (0.027 m on a 1.83 m man),
 * the hands this far in front of and outside the shoulders, the share of `fours` at which a hand lands and is pinned, and
 * how far the shoulder may move from over a pinned hand before the hand steps again. Breathing lifts the hips this much.
 */
export const PALM_DROP = 0.015;
const PLANT_FWD = 0.022;
const PLANT_OUT = 0.008;
const PLANT_LAND = 0.97;
const PLANT_SLIP = 0.07;
/** A floor this far (body heights) above or below his own still counts as his for a hand: a lip, a crack, a rug. */
const STEP_OK = 0.04;
const BREATH_LIFT = 0.003;
/** Radians the pelvis tips forward on all fours. */
const FOURS_PELVIS = 0.92;
/**
 * On all fours every body fits itself to the floor, so one posture serves a Trooper, a Warden and a long-armed Stalker:
 * the back bends until the shoulders sit `PLANT_REACH` of an arm's length from the planted palms (elbows about 30 degrees:
 * straight enough to bear him, bent enough to shake), and the hips settle until the knees are `KNEE_FLOOR` body heights over
 * the floor. Both follow slowly (rates a second), under the breath, so the breathing still moves him.
 */
const PLANT_REACH = 0.95;
const KNEE_FLOOR = 0.024;
const FIT_RATE = 9;
const SINK_RATE = 8;
/** Fingers of a planted hand turned in toward the middle, radians. */
const PLANT_TURN_IN = 0.22;

/** Body heights from the wrist down the fingers to the middle of the palm. */
const PALM_ALONG = 0.028;
/** Which way a planted hand's fingers point, in body space (forward, turned in toward the middle). */
function plantFingers(side: 1 | -1, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-side * Math.sin(PLANT_TURN_IN), 0, Math.cos(PLANT_TURN_IN));
}
const _palmN = new THREE.Vector3();
const _palmF = new THREE.Vector3();
const _palmQ = new THREE.Quaternion();
const _fx = new THREE.Vector3();
const _fm = new THREE.Matrix4();
/** The rotation whose X, Y and Z land on `a`, `b` and a x b (`a` and `b` square to each other, of length 1). */
function frameQuat(out: THREE.Quaternion, a: THREE.Vector3, b: THREE.Vector3): THREE.Quaternion {
  _fx.crossVectors(a, b);
  return out.setFromRotationMatrix(_fm.makeBasis(a, b, _fx));
}
/**
 * A hand's frame from its bone's offset (which points down its fingers) and its side: the rotation taking the bone's axes
 * onto (fingers, palm normal, their cross). The baked hand's palm faces -side X at rest (tools/bake/parts/body.ts).
 */
function palmFrame(out: THREE.Quaternion, offset: THREE.Vector3, side: 1 | -1): THREE.Quaternion {
  _palmF.copy(offset);
  if (_palmF.lengthSq() < 1e-10) _palmF.set(0, -1, 0);
  _palmF.normalize();
  _palmN.set(-side, 0, 0).addScaledVector(_palmF, side * _palmF.x).normalize();
  return frameQuat(out, _palmF, _palmN);
}
/**
 * The middle of a hand's palm, on its skin, in the world: from the wrist (the hand bone) half a palm down the fingers (the
 * bone's own offset from the forearm points down them) and `PALM_DROP` body heights out of the palm (toward -side X, the
 * baked hand's palm). What "palm on the floor" is measured with (executions' `handsPlanted`, braced.test.ts).
 */
export function palmPoint(hand: THREE.Object3D, side: 1 | -1, height: number, out: THREE.Vector3): THREE.Vector3 {
  hand.updateWorldMatrix(true, false);
  hand.matrixWorld.decompose(out, _palmQ, _palmF);
  _palmF.copy(hand.position);
  if (_palmF.lengthSq() < 1e-10) _palmF.set(0, -1, 0);
  _palmF.normalize();
  _palmN.set(-side, 0, 0).addScaledVector(_palmF, side * _palmF.x).normalize();
  _palmF.applyQuaternion(_palmQ);
  _palmN.applyQuaternion(_palmQ);
  return out.addScaledVector(_palmF, PALM_ALONG * height).addScaledVector(_palmN, PALM_DROP * height);
}

/** What reloading a weapon looks like (`CarryPose.reload`). Points are in the weapon's own space, in its prop units. */
export interface ReloadPose {
  /**
   * 'mag' swaps a magazine at `at` for one off the belt and works the action at `charge`; 'belt' lifts the cover at
   * `charge`, changes the box at `at` and slaps it shut; 'rocket' takes a round from his back to the mouth at `at`;
   * 'vent' slaps the motor at `at` and pulls the handle at `charge`; 'pistol' brings the gun in and seats a magazine
   * one-handed (the other hand has a shield in it).
   */
  kind: 'mag' | 'belt' | 'rocket' | 'vent' | 'pistol';
  at: readonly [number, number, number];
  charge?: readonly [number, number, number];
}

/** The part of a reload in which the free hand has something in it: out of the gun or off his back, and into the gun. */
const IN_HAND: Partial<Record<ReloadPose['kind'], readonly [number, number]>> = { mag: [0.17, 0.6], belt: [0.3, 0.66], rocket: [0.22, 0.68] };

/** How one body carries its kit, where that differs from its stance (the Elite Troops, characters/elite). */
export interface CarryPose {
  /** The weapon's origin from the chest, in unit-body metres: x to his left, y up, z ahead. */
  weapon?: readonly [number, number, number];
  /** Share of the aim's pitch the weapon takes: a heavy gun held at the hip takes less. */
  pitchShare?: number;
  /** At a run the weapon drops this far and its muzzle dips this much. */
  runDrop?: number;
  runPitch?: number;
  /** Extra forward bend of the trunk: negative leans back against a weight. */
  bend?: number;
  /** Chest turn in radians to bring the support shoulder forward, overriding the stance. */
  turn?: number;
  /** Share of the gait's twist and roll the trunk keeps: under a shield or a heavy gun it swings less. */
  steady?: number;
  /** Where the elbows go (right, left), in body axes. */
  poleR?: readonly [number, number, number];
  poleL?: readonly [number, number, number];
  /**
   * A big shield in the left hand, held to the body's own frame (metres over the feet, to his left, ahead), so it stands
   * where the game's hit surface is: it comes down with him no lower than `minY`, following the chest by `over` above it.
   */
  shield?: { left: number; y: number; ahead: number; over: number; minY: number };
  reload?: ReloadPose;
}

export interface WeaponGrip {
  /** Prop-to-hand rotation from the hand socket, and its position on the hand. */
  socketPos: THREE.Vector3;
  socketRot: THREE.Quaternion;
  /** Where the off hand holds, in prop space. Null for one-handed weapons. */
  foregrip: THREE.Vector3 | null;
  /** From the grip back to the butt and on to the muzzle, metres; the mesh itself, which a cowering man lays on the floor. */
  stock?: number;
  reach?: number;
  prop?: THREE.Object3D;
}

interface Foot {
  /** Non-negative when a missed plant left this foot on an alternate foothold. */
  returnDelay: number;
  planted: boolean;
  /** Ankle position in the movement frame. */
  pos: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  yaw: number;
  fromYaw: number;
  t: number;
  dur: number;
  pitch: number;
  side: 1 | -1;
  limb: Limb | null;
  hipOffset: THREE.Vector3;
  phaseOffset: number;
  lastPsi: number;
  ground: number;
  /** Pitch at lift-off, for a continuous transition from toe roll to swing. */
  liftPitch: number;
  /** Non-zero while the toe is rolling off, in radians. */
  roll: number;
}

interface Hand {
  limb: Limb | null;
  shoulderOffset: THREE.Vector3;
  side: 1 | -1;
  target: THREE.Vector3;
  pole: THREE.Vector3;
  /** Crawling: hand planted in the movement frame. */
  planted: THREE.Vector3;
  /**
   * On all fours (posture `fours`): where the wrist is pinned, in body space, over the palm flat on the floor; held from the
   * moment the hand lands (`floorOn`) so breathing and shaking move the arm over a still hand, never the hand on the floor.
   */
  floor: THREE.Vector3;
  floorOn: boolean;
  /** How far the pinned spot was moved in from under the shoulder to find floor at his own level (body space, x and z). */
  floorShift: THREE.Vector3;
  /** The hand's own frame at rest (down its fingers, out of its palm), inverted: what `palmDown` lays flat. */
  palmRest: THREE.Quaternion;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  swinging: boolean;
}

type Plan = 'biped' | 'hop' | 'crawl' | 'writhe';

/**
 * Compiled snapshot plan for `probing = true` (`update(dt, lod, true)`): discovers every primitive, Vector2, Vector3, and
 * Quaternion on the animator and its owned sub-records once, then saves and restores them into
 * pre-allocated flat buffers with zero per-probe allocations, zero `Object.keys()`, and zero `.clone()` calls.
 */
class ProbePlan {
  private readonly primObj: Record<string, unknown>[] = [];
  private readonly primKey: string[] = [];
  private readonly primVal: unknown[] = [];
  private readonly vec2: THREE.Vector2[] = [];
  private readonly vec3: THREE.Vector3[] = [];
  private readonly quat: THREE.Quaternion[] = [];
  private readonly floats: Float64Array;

  constructor(root: Record<string, unknown>) {
    const seen = new Set<object>();
    const walk = (on: Record<string, unknown>, depth: number): void => {
      if (seen.has(on)) return;
      seen.add(on);
      for (const key of Object.keys(on)) {
        if (key === 'mover' || key === 'moveView' || key === 'probePlan') continue;
        const value = on[key];
        if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string' || value === null) {
          this.primObj.push(on);
          this.primKey.push(key);
        } else if (value instanceof THREE.Vector3) {
          this.vec3.push(value);
        } else if (value instanceof THREE.Quaternion) {
          this.quat.push(value);
        } else if (value instanceof THREE.Vector2) {
          this.vec2.push(value);
        } else if (
          depth > 0 && typeof value === 'object'
          && !(value instanceof THREE.Object3D) && !(value instanceof Limb) && !(value instanceof Sway)
          && !ArrayBuffer.isView(value) && !(value instanceof Map) && !(value instanceof Set)
        ) {
          // ImpactChain owns one extra level of springs under each side.
          walk(value as Record<string, unknown>, value instanceof ImpactChain ? depth : depth - 1);
        }
      }
    };
    walk(root, 2);
    this.primVal = new Array(this.primObj.length);
    this.floats = new Float64Array(this.vec2.length * 2 + this.vec3.length * 3 + this.quat.length * 4);
  }

  save(): void {
    const { primObj, primKey, primVal, vec2, vec3, quat, floats } = this;
    for (let i = 0; i < primObj.length; i++) primVal[i] = primObj[i]![primKey[i]!];
    let o = 0;
    for (let i = 0; i < vec2.length; i++) {
      const v = vec2[i]!;
      floats[o++] = v.x;
      floats[o++] = v.y;
    }
    for (let i = 0; i < vec3.length; i++) {
      const v = vec3[i]!;
      floats[o++] = v.x;
      floats[o++] = v.y;
      floats[o++] = v.z;
    }
    for (let i = 0; i < quat.length; i++) {
      const q = quat[i]!;
      floats[o++] = q.x;
      floats[o++] = q.y;
      floats[o++] = q.z;
      floats[o++] = q.w;
    }
  }

  restore(): void {
    const { primObj, primKey, primVal, vec2, vec3, quat, floats } = this;
    for (let i = 0; i < primObj.length; i++) primObj[i]![primKey[i]!] = primVal[i];
    let o = 0;
    for (let i = 0; i < vec2.length; i++) vec2[i]!.set(floats[o++]!, floats[o++]!);
    for (let i = 0; i < vec3.length; i++) vec3[i]!.set(floats[o++]!, floats[o++]!, floats[o++]!);
    for (let i = 0; i < quat.length; i++) quat[i]!.set(floats[o++]!, floats[o++]!, floats[o++]!, floats[o++]!);
  }
}

type Curve = readonly (readonly [number, number])[];

/** Keyed curve lookup on [time, value] pairs with eased segments. */
function key(t: number, k: Curve): number {
  if (t <= k[0]![0]) return k[0]![1];
  for (let i = 1; i < k.length; i++) {
    const b = k[i]!;
    if (t < b[0]) {
      const a = k[i - 1]!;
      return lerp(a[1], b[1], smooth((t - a[0]) / (b[0] - a[0])));
    }
  }
  return k[k.length - 1]![1];
}

/** Keyed curves, hoisted so that an active action allocates nothing per frame. Time runs 0..1 over the action. */
const C = {
  attackMelee1: [[0, 0], [0.3, 0.04], [0.52, 0.1], [1, 0]],
  attackMelee2: [[0, 0], [0.3, -0.05], [0.52, 0.13], [1, 0]],
  attackMelee3: [[0, 0], [0.32, -0.25], [0.52, 0.35], [1, 0]],
  attackHeavy1: [[0, 0], [0.42, -0.015], [0.58, 0.2], [0.76, 0.17], [1, 0]],
  attackHeavy2: [[0, 0], [0.42, -0.08], [0.6, 0.15], [1, 0]],
  throw1: [[0, 0], [0.4, 0.05], [0.6, 0.02], [1, 0]],
  throw2: [[0, 0], [0.4, -0.08], [0.62, 0.12], [1, 0]],
  throw3: [[0, 0], [0.4, -0.3], [0.6, 0.3], [1, 0]],
  leap1: [[0, 0], [0.26, 0.2], [0.4, -0.03], [1, 0.05]],
  leap2: [[0, 0], [0.26, -0.03], [0.42, 0.1], [1, 0]],
  land1: [[0, 0.22], [0.25, 0.26], [1, 0]],
  roar1: [[0, 0], [0.18, 0.08], [0.34, 0.015], [0.8, 0.03], [1, 0]],
  roar2: [[0, 0], [0.18, -0.04], [0.34, 0.03], [1, 0]],
  stagger1: [[0, 0], [0.25, 0.09], [0.7, 0.05], [1, 0]],
  stagger2: [[0, 0], [0.25, -0.1], [0.7, -0.04], [1, 0]],
  stagger3: [[0, 0], [0.3, 0.05], [0.7, -0.03], [1, 0]],
  block1: [[0, 0], [0.25, 0.05], [1, 0.05]],
  deathStumble1: [[0, 0], [0.5, 0.08], [1, 0.26]],
  attackMelee4: [[0, 0], [0.32, -0.6], [0.52, 0.8], [1, 0]],
  attackMelee5: [[0, 0], [0.3, -0.12], [0.5, 0.38], [1, 0]],
  attackHeavy3: [[0, 0], [0.42, -0.5], [0.58, 0.85], [0.75, 0.75], [1, 0]],
  attackHeavy4: [[0, 0], [0.42, -0.3], [0.58, 0.2], [1, 0]],
  throw4: [[0, 0], [0.4, -0.7], [0.58, 0.7], [1, 0]],
  throw5: [[0, 0], [0.4, -0.25], [0.6, 0.35], [1, 0]],
  leap3: [[0, 0], [0.25, 0.65], [0.4, -0.25], [1, 0.1]],
  land2: [[0, 0.5], [0.3, 0.7], [1, 0]],
  roar3: [[0, 0], [0.18, 0.3], [0.32, -0.42], [0.8, -0.38], [1, 0]],
  roar4: [[0, 0], [0.18, 0.2], [0.32, -0.6], [0.8, -0.5], [1, 0]],
  stagger4: [[0, 0], [0.2, -0.5], [0.6, 0.25], [1, 0]],
  stagger5: [[0, 0], [0.25, 0.3], [0.6, -0.2], [1, 0]],
  deathStumble2: [[0, 0], [0.5, 0.3], [1, 0.8]],
  attackMelee6: [[0, 0], [0.16, 1], [0.8, 1], [1, 0]],
  attackMelee7: [[0, 0.1], [0.32, 0.24], [0.52, -0.2], [0.8, -0.3], [1, 0.1]],
  attackMelee8: [[0, -0.2], [0.32, 0.26], [0.52, -0.06], [0.8, -0.23], [1, -0.4]],
  attackMelee9: [[0, 0.24], [0.15, 0.1], [0.32, -0.05], [0.52, 0.56], [0.8, 0.38], [1, 0.1]],
  attackHeavy5: [[0, 0], [0.2, 1], [0.85, 1], [1, 0]],
  attackHeavy6: [[0, 0], [0.42, 0.62], [0.58, -0.08], [0.75, -0.3], [1, -0.3]],
  attackHeavy7: [[0, 0.26], [0.2, 0.29], [0.42, 0.11], [0.58, 0.48], [0.75, 0.42], [1, 0.1]],
  throw6: [[0, 0], [0.3, 1], [0.8, 1], [1, 0]],
  throw7: [[0, 0], [0.2, 1], [0.8, 1], [1, 0]],
  throw8: [[0, 0], [0.4, 0.42], [0.6, 0.2], [1, -0.3]],
  throw9: [[0, 0.2], [0.18, 0.15], [0.4, -0.26], [0.6, 0.6], [1, 0.2]],
  leap4: [[0, -0.4], [0.25, -0.4], [0.42, 0.34], [1, 0.05]],
  leap5: [[0, 0], [0.21, -0.26], [0.32, 0.2], [0.42, 0.42], [1, 0.34]],
  leap6: [[0, 0], [0.15, 1], [0.8, 1], [1, 0]],
  land3: [[0, -0.28], [0.4, -0.38], [1, -0.46]],
  land4: [[0, 1], [0.6, 1], [1, 0]],
  roar5: [[0, 0.16], [0.32, 0.3], [1, 0.16]],
  roar6: [[0, -0.42], [0.32, -0.26], [0.8, -0.3], [1, -0.42]],
  roar7: [[0, 0.1], [0.18, 0.2], [0.32, -0.16], [0.8, -0.12], [1, 0.1]],
  roar8: [[0, 0], [0.2, 1], [0.8, 1], [1, 0]],
  stagger6: [[0, -0.3], [0.2, -0.12], [1, -0.36]],
  stagger7: [[0, 0.1], [0.3, 0.24], [1, 0.1]],
  stagger8: [[0, 0], [0.15, 1], [0.7, 1], [1, 0]],
  block2: [[0, 0], [0.2, 1], [1, 1]],
  deathStumble3: [[0, 0], [0.2, 1], [0.8, 0.8], [1, 0.2]],
} as const satisfies Record<string, Curve>;

const PITCH_STILL: Curve = [[0, 0], [0.55, 0.25], [0.9, 0], [1, -0.05]];
const PITCH_STRIDE: Curve = [[0, 0.75], [0.55, 0.25], [0.9, -0.28], [1, -0.05]];

interface ActionState {
  kind: AnimAction;
  fall?: FallPose;
  t: number;
  duration: number;
  flip: number;
}

const DURATION: Record<AnimAction, number> = {
  attackMelee: 0.55, attackHeavy: 1.15, shoot: 0.16, throw: 0.8, leap: 0.7, land: 0.5, roar: 1.5, stagger: 0.8, block: 0.5, deathStumble: 1.2,
};

/** Scratch points for `reloadHand`. */
const _reload = Array.from({ length: 7 }, () => new THREE.Vector3());

export class HumanoidAnimator implements CharacterAnimation {
  /** Called on every foot plant, with its strength: 0.2 for a walk, 1 for a sprint or a heavy body. */
  onFootstep: ((x: number, y: number, z: number, strength: number) => void) | null = null;
  /** Feet advance from the input speed instead of the root's motion. For stationary previews. */
  treadmill = false;
  /** Ground height sampler. NaN or null means use the root's height. */
  groundAt: ((x: number, y: number, z: number) => number) | null = null;

  private readonly style: MoveStyle;
  private readonly L: number;
  private readonly legLength: number;
  private readonly hipY: number;
  private readonly ankleY: number;
  private readonly weight: number;
  private readonly machine: boolean;
  stepSupport?: import('./recoveryStep').SupportHeight;
  balancePlant: BalancePlant | null = null;
  needsSupport = false;

  private readonly feet: Foot[];
  private readonly hands: Hand[];
  private readonly limbL: Limb | null;
  private readonly limbR: Limb | null;

  private speedIn = 0;
  private moveX = 0;
  private moveZ = 1;
  private aimYaw = 0;
  private aimPitch = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookTilt = 0;
  private duck = 0;
  private airborne = false;
  /** An armed soldier's carriage (`Carry`): whether he has one, and how far the gun is up, slung across, let hang, tucked in. */
  private armedMan = false;
  private aiming = false;
  private tacW = 0;
  private upW = 0;
  private portW = 0;
  private restW = 0;
  /** How much of his step is the combat glide: hips low and level, short quick steps, the trunk held still over them. */
  private glideW = 0;
  /** 0..1 the gun is on the floor beside him (posture `lay`). */
  private layW = 0;
  /** How much of `keepAboveFloor` he gets this frame. */
  private liftW = 0;
  private laid = false;
  /** It has come to rest, and where, in the world. */
  private laidDown = false;
  private readonly laidAt = new THREE.Vector3();
  private readonly laidQ = new THREE.Quaternion();
  /** Blind panic (posture `panic`): the clock of its looks back and stumbles, and how far into a look he is. */
  private panicAt = 0;
  private glance = 0;
  /** This frame's movement of a cowering or dying man (`stepDread`): how much of each he is, and what it adds where. */
  private readonly dread = { on: 1, plead: 0, huddle: 0, dying: 0, bend: 0, head: 0, turn: 0, y: 0, z: 0, edge: 0, sob: 0, off: 0, slip: 0, draw: 0, bang: false, since: 9, hand: new THREE.Vector3() };
  private near = 0;
  /**
   * This frame's movement of a man holding a fighting pose (`stepLife`): how much of it he has, what it adds where, how long
   * since he fired, and what his feet were doing a moment ago.
   */
  private readonly life = { on: 0, shift: 0, sink: 0, footL: 0, footR: 0, bend: 0, twist: 0, look: 0, trail: 0, pitch: 0, yaw: 0, quiet: 9, fwd: 0, side: 0, drop: 0 };
  /** The weight of his trunk, in radians: x to his left, y bent over, z ahead. Soft, so it trails his feet, runs past and comes back. */
  private readonly lag = new Spring3(60, 8);

  private readonly frame = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly lastRoot = new THREE.Vector3();
  private needsHome = true;
  private lastYaw = 0;
  private yawRate = 0;
  private speed = 0;
  private phase = 0;
  private stride = 0;
  private runBlend = 0;
  private moveBlend = 0;
  private fwdAccel = 0;
  private lastFwd = 0;
  private leanFwd = 0;
  private leanSide = 0;
  private time = Math.random() * 100;
  private readonly seed = Math.random() * 100;
  private acc = 0;
  private tickCount = Math.floor(Math.random() * 4);
  /** Level of detail of the last real update, which a probe poses at. */
  private lastLod = 0;

  private action: ActionState | null = null;
  private readonly actionSlot: ActionState = { kind: 'attackMelee', t: 0, duration: 1, flip: 1 };
  private meleeFlip = 1;
  private blockHold = 0;
  private stepAside = 0;
  /** Local offset for a catch step. This must not change which arm makes the next melee swing. */
  private readonly catchStep = new THREE.Vector2();
  private catchSide = 0;
  /** Leave both soles down through contact, then keep the catching foot loaded before walking it home. */
  private catchDelay = 0;
  private catchHold = 0;
  private hitPriority = 0;
  private impactLead = 0;
  private armLead = 0;

  private get yaw(): number {
    return rootYaw(this.root);
  }
  private plan: Plan = 'biped';
  private planBlend = 0;
  /**
   * How far into a hop the body has got. All at once the hips jump 9 cm the moment a leg goes, and in the one frame gore
   * samples an animation to seed a ragdoll that reads as 8 m/s sideways: limb and body thrown in opposite directions.
   */
  private hopBlend = 0;
  private severedCount = -1;
  private headGone = false;
  private armGoneL = false;
  private armGoneR = false;
  private crawlPhase = 0;
  private hopHeight = 0;

  /** Seconds of catch steps left. */
  private reel = 0;
  /**
   * What a hit asks of the arms and the knee, and how far they have got. A stumble must never move a joint in one frame:
   * it pops, and if the same burst kills, gore reads the jump as speed and the body leaves at 14 m/s.
   */
  private flail = 0;
  private flailW = 0;
  private buckle = 0;
  private buckleW = 0;
  private buckleSide = 1;
  private guardFor = 0;
  private guardW = 0;
  private dazeFor = 0;
  private dazeW = 0;
  private clutchBone = -1;
  private clutchFor = 0;
  private clutchW = 0;
  private clutchHand: 1 | -1 = 1;
  /** Seconds before a hold that was asked for with a delay begins: the flinch first, then the hand. */
  private clutchIn = 0;
  /** How hurt the body carries itself, 0..1, where that is heading, and the same for a limp, signed: + is the left leg. */
  private hurt = 0;
  private hurtW = 0;
  private limp = 0;
  private limpW = 0;
  /** Seconds until a hurt body's hand next goes back to its wound. */
  private guardWait = 0;
  /** A wound below the reach of a hand on a straight back, so the body has to bend to it. */
  private clutchLow = false;
  private readonly clutchAt = new THREE.Vector3();
  private clipKind: GetUpKind | null = null;
  private clipU = 0;
  private clipSeconds = 1;
  private clipHurt = 0;
  /** Which side leads. Mirrored at random, so a crowd does not all get up the same way. */
  private clipFlip = 1;
  /** The pose a body came back from physics in, and how much of it is left to blend out. */
  private readonly snapQ: THREE.Quaternion[];
  private readonly snapHips = new THREE.Vector3();
  private snapLeft = 0;
  // Hidden frames advance recovery immediately. Only skipped visible frames still owe the clip time.
  private recoveryPending = 0;
  /** The snapshot is a difference from the animation (`resume`), not a pose to blend out of (`matchPose`). */
  private snapOffset = false;
  /** That difference: each bone's turn as a rotation vector and how fast it was changing, the hips' place after them, and the spring's rate. */
  private offX: Float32Array | null = null;
  private offV: Float32Array | null = null;
  private offRate = 0;
  private snapSeconds = 1;
  private readonly restQ: THREE.Quaternion[];
  private readonly restHips = new THREE.Vector3();

  private grip: WeaponGrip | null = null;
  private shieldRot: THREE.Quaternion | null = null;
  /** Kit-specific carry and reload envelopes. */
  private carry: CarryPose | null = null;
  /** Seconds into the reload and how long it takes; 0 when not reloading. */
  private reloadT = 0;
  private reloadFor = 0;
  /** What the free hand carries during a reload (a magazine, a rocket): hung on that hand's bone, shown only then. */
  reloadProp: THREE.Object3D | null = null;
  private reloadSeated = false;
  /** A shield turned edge-on (radians about Y), and where it is heading: through a tight door. */
  private cant = 0;
  private cantTo = 0;
  /** A keyed full-body move over the pose (moveClip.ts): made the first time one is played. */
  private mover: MovePlayer | null = null;
  private moveView: MoveBody | null = null;
  /** Called once a real update with its dt: an Elite's body watches its soldier here (enemies/outpost/elite/dress.ts). */
  onTick: ((dt: number) => void) | null = null;
  /** Seconds the riot shield is kicked wide open, and its smoothed 0..1 pose weight. */
  private shieldBreakFor = 0;
  private shieldBreakW = 0;
  private readonly posture: Postures;
  /** Opt-in toggle for late-stance planted-foot toe roll (disabled only by scenes that need flat planted feet). */
  private toeRoll = true;
  /** What `disarm` took out of his hands, for the next body the pool makes of him. */
  private droppedGrip: WeaponGrip | null = null;
  private droppedShield: THREE.Quaternion | null = null;
  private readonly spine = new Spring3(FlinchSprings.spine[0]!, FlinchSprings.spine[1]!);
  private readonly chest = new Spring3(FlinchSprings.chest[0]!, FlinchSprings.chest[1]!);
  private readonly head = new Spring3(FlinchSprings.head[0]!, FlinchSprings.head[1]!);
  private readonly pelvis = new Spring3(FlinchSprings.pelvis[0]!, FlinchSprings.pelvis[1]!);
  private readonly armLS = new Spring3(150, 11);
  private readonly armRS = new Spring3(150, 11);
  private readonly recoil = new Spring3(420, 26);
  private readonly landing = new Spring3(120, 13);
  /**
   * What a hit rides on (`HitShape`): the trunk's pitch, twist and roll; the head's; the hips' shift in body heights; and for
   * each arm (left, right) the upper arm's swing, and behind it on a slower spring the fold of the elbow and wrist.
   */
  private readonly hitTrunk = new HitSpring(17, 8.5, 0.65);
  private readonly hitHead = new HitSpring(20, 10, 0.6);
  private readonly hitHips = new HitSpring(14, 7, 0.7);
  /** A slower protective movement under an active ragdoll. The real body supplies the initial snap. */
  private readonly brace = new HitSpring(12, 7, 0.65);
  private readonly follow = new ImpactRecovery();
  private wave?: ContactWave;
  private chain?: ImpactChain;
  private footing?: Footing;
  private counterstep?: Counterstep;
  private chainPending = 0;
  private readonly hitArm = [new HitSpring(15, 7, 0.55), new HitSpring(15, 7, 0.55)];
  /** A struck leg of a man on the floor (`trailLeg`). On his feet his knee gives instead (`buckleLeg`). */
  private readonly hitLeg = [new HitSpring(15, 7, 0.55), new HitSpring(15, 7, 0.55)];
  private readonly hitFore = [new HitSpring(10, 5.5, 0.6), new HitSpring(10, 5.5, 0.6)];
  /** The parts of the body a hit has put on physics (`sway.ts`), made the first time one is asked for. */
  private swayRig: Sway | null = null;
  /** Which side the last round down the middle went to. */
  private hitSide = 1;
  private hitSideAt = -1;
  /** Seconds until a hit may ask for another catch step. */
  private hitStep = 0;
  private readonly shoulderX: number;
  /** All fours' own fit (see `PLANT_REACH`): radians of extra bend, and body heights the hips have sunk. */
  private fourFit = 0;
  private fourSink = 0;
  /** The neck's own pitch, radians, that carries it level when the chest is upright: what all fours lays it down by. */
  private readonly neckLevel: number;

  private readonly pelvisPos = new THREE.Vector3();
  private readonly pelvisQ = new THREE.Quaternion();
  private readonly chestQ = new THREE.Quaternion();
  private readonly chestPos = new THREE.Vector3();
  private readonly weaponPos = new THREE.Vector3();
  private readonly weaponQ = new THREE.Quaternion();
  private readonly support = new SupportGrip();
  private carryReach = 0;

  private get carryTurn(): number {
    const turn = this.stance === 'heavy' ? 0.68 : this.stance === 'shoulder' ? 0.58 : 0.42;
    return this.carryReach * (this.carry?.turn ?? turn);
  }

  constructor(
    private readonly bones: readonly THREE.Bone[],
    private readonly rig: RigDef,
    def: ArchetypeDef,
    private readonly root: THREE.Object3D,
    private readonly severed: ReadonlySet<GoreRegion>,
    private readonly hidden: (bone: number) => boolean,
  ) {
    this.style = STYLES[def.id] ?? STYLES.trooper!;
    this.stance = def.stance;
    this.L = rig.height;
    this.weight = def.weight;
    this.machine = def.stumps === 'machine';
    this.hipY = bones[H.hips]!.position.y;
    this.ankleY = bindAnkle(bones);
    this.legLength = bones[H.shinL]!.position.length() + bones[H.footL]!.position.length();
    this.shoulderX = Math.max(Math.abs(bones[H.upperArmL]!.position.x), 0.05);
    this.neckLevel = Math.PI / 2 - Math.atan2(bones[H.head]!.position.z, Math.max(1e-4, bones[H.head]!.position.y));
    const leg = (side: 1 | -1, t: number, s: number, f: number, phaseOffset: number): Foot => ({
      planted: true, pos: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), yaw: 0, fromYaw: 0, t: 1, dur: 0.3, pitch: 0,
      side, limb: new Limb(bones[t]!, bones[s]!, bones[f]!, new THREE.Vector3(0, 0, 1)), hipOffset: bones[t]!.position.clone(), phaseOffset, lastPsi: phaseOffset, returnDelay: -1, ground: 0, liftPitch: 0, roll: 0,
    });
    this.feet = [leg(1, H.thighL, H.shinL, H.footL, 0), leg(-1, H.thighR, H.shinR, H.footR, 0.5)];
    const arm = (side: 1 | -1, u: number, f: number, h: number): Hand => ({
      limb: new Limb(bones[u]!, bones[f]!, bones[h]!, new THREE.Vector3(side * 0.3, 0, -1)), shoulderOffset: bones[u]!.position.clone(), side,
      target: new THREE.Vector3(), pole: new THREE.Vector3(), planted: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1, swinging: false,
      floor: new THREE.Vector3(), floorOn: false, floorShift: new THREE.Vector3(), palmRest: palmFrame(new THREE.Quaternion(), bones[h]!.position, side).invert(),
    });
    this.hands = [arm(1, H.upperArmL, H.foreArmL, H.handL), arm(-1, H.upperArmR, H.foreArmR, H.handR)];
    this.limbL = this.feet[0]!.limb;
    const kneeHeight = this.limbL!.l1 - this.feet[0]!.hipOffset.y + this.L * 0.025;
    this.posture = new Postures((this.hipY * this.style.crouch - kneeHeight) / this.L, this.seed);
    this.limbR = this.feet[1]!.limb;
    this.snapQ = bones.map(() => new THREE.Quaternion());
    this.restQ = bones.map(() => new THREE.Quaternion());
  }

  private stance: ArchetypeDef['stance'];

  /** How the weapon is held, for a body that carries different kit per wearer (`CharacterLibrary.arm`). */
  setStance(stance: ArchetypeDef['stance']): void {
    this.stance = stance;
  }

  /** How the weapon in hand is held, or null with empty hands. */
  get held(): WeaponGrip | null {
    return this.grip;
  }

  setGrip(grip: WeaponGrip | null): void {
    this.grip = grip;
    if (grip?.foregrip) this.support.bind(grip.socketPos, grip.socketRot);
  }

  /** Socket rotation of a shield held in the left hand. */
  setShield(rot: THREE.Quaternion | null): void {
    if (rot === null && this.shieldRot !== null) this.droppedShield ??= this.shieldRot;
    else if (rot !== null) this.droppedShield = null;
    this.shieldRot = rot;
  }

  /** How this body's kit is carried and reloaded, over its stance (see `CarryPose`). */
  setCarry(carry: CarryPose | null): void {
    this.carry = carry;
    this.reloadFor = this.reloadT = 0;
  }

  /** Plays the weapon's reload over `seconds`. False if the hands are empty or the kit has no reload of its own. */
  reload(seconds: number): boolean {
    if (!this.grip || !this.carry?.reload || this.armGoneR || seconds <= 0) return false;
    this.reloadT = 0;
    this.reloadFor = seconds;
    this.reloadSeated = false;
    return true;
  }

  get reloading(): boolean {
    return this.reloadFor > 0;
  }

  cancelReload(): void {
    this.reloadFor = this.reloadT = 0;
  }

  /** Turns a carried shield edge-on by `radians` about the upright, eased. 0 squares it up again. */
  setShieldCant(radians: number): void {
    this.cantTo = radians;
  }

  /** Plays a keyed full-body move over everything else (moveClip.ts), easing in from the pose he is in. */
  playMove(clip: MoveClip, opts?: MoveOpts): void {
    this.footing?.clear();
    (this.mover ??= new MovePlayer()).start(clip, opts);
  }

  /** Eases the move out, over the clip's own time unless told. */
  endMove(seconds?: number): void {
    this.mover?.stop(seconds);
  }

  /** Sets how far into the move he is: the AI's clock is the truth. */
  syncMove(t: number): void {
    if (this.mover?.clip) this.mover.t = t;
  }

  get move(): MovePlayer | null {
    return this.mover?.clip ? this.mover : null;
  }

  /** Live joints for a procedural move layered on the finished gait. Reuses the keyed move solver's limbs. */
  moveBody(): MoveBody {
    if (!this.moveView) {
      const self = this;
      this.moveView = {
        bones: this.bones, root: this.root, height: this.L, feet: this.feet, hands: this.hands,
        support: this.support,
        get grip() { return self.grip; },
        get phase() { return self.phase; },
        get moving() { return self.moveBlend; },
        hidden: this.hidden,
        floorAt: (x, y, z) => self.groundHeight(x, y, z),
      };
    }
    return this.moveView;
  }

  private applyMove(dt: number): void {
    this.mover!.apply(this.moveBody(), dt);
    // A hit still shows on a body that is flying: the trunk and head take the same springs over the move's pose.
    const ht = this.hitTrunk, hh = this.hitHead;
    this.bones[H.chest]!.quaternion.multiply(qEuler(qA, ht.x * 0.8, ht.y * 0.8, ht.z * 0.8));
    this.bones[H.head]!.quaternion.multiply(qEuler(qA, hh.x * 0.6, hh.y * 0.6, hh.z * 0.6));
  }

  /** See postures.ts. */
  setPosture(name: PostureName): void {
    const prone = this.posture.prone;
    this.posture.set(name);
    // On the floor he is a crawler with his legs along for the ride, however many he has.
    if (prone !== this.posture.prone) this.severedCount = -1;
    // Put on the floor with no ragdoll to take him there: down from the pose he is in, over the time a fall takes.
    if (!prone && this.posture.prone && this.planBlend < 0.5) {
      this.planBlend = 1;
      this.matchPose(POSE_MATCH_FALL);
    }
  }

  /** A scene's own shape (postures.ts `Postures.script`): an execution's victim. Any `setPosture` afterwards ends it. */
  scriptPosture(shape: Readonly<PostureShape>, rate?: number, prone = false): void {
    this.follow.clear();
    this.wave?.clear();
    this.chain?.clear();
    this.footing?.clear();
    if (this.action) this.action.fall = undefined;
    this.cancelBalanceStep();
    const was = this.posture.prone;
    this.posture.script(shape, rate, prone);
    if (was !== this.posture.prone) this.severedCount = -1;
  }

  /** Opt-in: disable late-stance heel/toe roll on planted feet during a scripted execution to prevent ankle lift snaps. */
  setToeRoll(enabled: boolean): void {
    this.toeRoll = enabled;
    if (!enabled) {
      this.footing?.clear();
      this.counterstep?.clear();
    }
    if (!enabled) for (const f of this.feet) f.roll = 0;
  }

  /** Staying on the floor. Gore reads this to know that what it hands back is not getting up. */
  /** 0..1 how far down on his hands and knees he is (posture `fours`): his palms are planted on the floor at 1. */
  get fours(): number {
    return this.posture.fours;
  }

  /**
   * Where a hand's palm is pinned on the floor (posture `fours`), in the world, into `out`; false while that hand has not
   * landed. `side` 1 is his left hand.
   */
  plantAt(side: 1 | -1, out: THREE.Vector3): boolean {
    const h = this.hands[side > 0 ? 0 : 1]!;
    if (!h.floorOn) return false;
    // The middle of the palm: half a palm on from the pinned wrist along the fingers, on the floor.
    out.copy(h.floor).addScaledVector(plantFingers(side, vB), PALM_ALONG * this.L);
    out.y -= PALM_DROP * this.L;
    this.root.updateMatrixWorld();
    out.applyMatrix4(this.root.matrixWorld);
    return true;
  }

  get crawling(): boolean {
    return this.plan === 'crawl' && this.planBlend >= 0.92;
  }

  get prone(): boolean {
    return this.posture.prone;
  }

  /** Empty hands: the weapon is on the floor. They stay empty until he picks it back up or the pool resets him. */
  disarm(): void {
    this.regrip();
    this.droppedGrip ??= this.grip;
    this.droppedShield ??= this.shieldRot;
    this.grip = null;
    this.shieldRot = null;
  }

  rearm(): void {
    this.grip = this.droppedGrip ?? this.grip;
    this.droppedGrip = null;
  }

  setLocomotion(input: LocomotionInput): void {
    this.speedIn = input.speed;
    this.moveX = input.moveX;
    this.moveZ = input.moveZ;
    this.aimYaw = input.aimYaw;
    this.aimPitch = input.aimPitch;
    this.lookYaw = input.attention?.yaw ?? 0;
    this.lookPitch = input.attention?.pitch ?? 0;
    this.lookTilt = input.attention?.tilt ?? 0;
    this.duck = input.attention?.brace ?? 0;
    this.near = input.attention?.near ?? 0;
    this.airborne = input.grounded === false;
    this.armedMan = input.aiming !== undefined;
    this.aiming = input.aiming === true;
  }

  play(action: AnimAction, speed = 1): number {
    if (action === 'shoot') {
      this.recoil.kick(0, 0, -2.4 / Math.max(0.6, this.weight * 1.6 + 0.6));
      this.chest.kick(-1.1, 0, 0);
      this.shotKick();
      return DURATION.shoot / speed;
    }
    if (action === 'land') this.landing.kick(0, -2.6 - this.weight * 2, 0);
    if (action === 'block') this.blockHold = 1;
    const duration = DURATION[action] / speed;
    if (action === 'attackMelee') this.meleeFlip = -this.meleeFlip;
    const slot = this.actionSlot;
    slot.fall = undefined;
    slot.kind = action;
    slot.t = 0;
    slot.duration = duration;
    slot.flip = this.meleeFlip;
    this.action = slot;
    // Standing strikes commit a foot. The idle logic walks it home afterwards.
    if (action === 'attackMelee' || action === 'attackHeavy' || action === 'throw') this.stepAside = 0.3;
    else if (action === 'stagger') this.stepAside = -0.26;
    return duration;
  }

  /** A soldier's own shot goes into his shoulder, turns it back, and runs on into his head, his hips and his balance. */
  private shotKick(): void {
    this.life.quiet = 0;
    const k = (this.life.on * (1 + 0.3 * noise1(this.time * 9 + this.seed))) / (1 + this.weight);
    if (k < 0.01) return;
    // Held fire leans him into a limit, not over.
    const room = clamp(1 + this.chest.y / 0.42);
    this.recoil.kick(0, 0, -7 * k);
    this.chest.kick(-1.2 * k * room, -8 * k * room, 0);
    this.spine.kick(-1.2 * k * room, -4 * k * room, 0);
    this.head.kick(-1.6 * k * room, 1.2 * k * room, 1 * k * room);
    this.pelvis.kick(0, -3 * k, -5 * k);
    this.lag.kick(0.15 * k, 0, -0.55 * k * room);
  }

  beginFall(pose: FallPose): boolean {
    if (this.action?.kind !== 'deathStumble' || this.posture.scriptedPose || this.posture.prone ||
        this.posture.selfClock >= 0 || this.clipKind || this.mover?.clip || this.plan !== 'biped') return false;
    this.action.fall = pose;
    return true;
  }

  get freeHand(): boolean {
    return !this.machine && !this.shieldRot && !this.armGoneL && !this.reloading && (!this.action || this.action.kind === 'stagger');
  }

  /** A stagger can let go with the support hand. Leave authored motion, occupied hands and primary grips alone. */
  canPlantHand(side: 1 | -1): boolean {
    if (this.machine || this.airborne || this.plan !== 'biped' || this.planBlend > 0.01 ||
        this.posture.scriptedPose || this.posture.prone || this.posture.fours > 0.01 || this.posture.selfClock >= 0 ||
        this.mover?.clip || this.clipKind || (this.action && this.action.kind !== 'stagger') ||
        this.stance === 'blades' || this.reloading || this.guardW > 0.1 || this.dazeW > 0.1 ||
        (!this.needsSupport && this.clutchHand === side && this.clutchW > 0.1)) return false;
    if (side > 0 ? this.shieldRot || this.armGoneL : this.grip || this.armGoneR) return false;
    return !this.hidden(side > 0 ? H.handL : H.handR);
  }

  flinch(bone: number, worldDir: THREE.Vector3, magnitude: number, worldPoint?: THREE.Vector3): void {
    // Keep the onset and peak visible even when distance would skip three out of four frames.
    this.hitPriority = 0.12;
    // Into character space: the root only ever rotates about Y.
    const yaw = this.yaw;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const dx = worldDir.x * c - worldDir.z * s;
    const dz = worldDir.x * s + worldDir.z * c;
    const dy = worldDir.y;
    const m = magnitude * (1.4 - this.weight * 0.9);
    const name = this.rig.bones[bone]?.region ?? 'chest';
    if (DevFlags.flinch) {
      // Where across the body it landed, in shoulder widths: his left is +X.
      const across = worldPoint ? ((worldPoint.x - this.root.position.x) * c - (worldPoint.z - this.root.position.z) * s) / this.shoulderX : 0;
      const depth = worldPoint ? ((worldPoint.x - this.root.position.x) * s + (worldPoint.z - this.root.position.z) * c) / this.shoulderX : 0;
      if (DevFlags.impactTiming) {
        this.impactLead = isLegRegion(name) ? 0 : 0.036;
        this.armLead = isArmRegion(name) ? (name.endsWith('L') ? 1 : -1) : 0;
      }
      this.takeHit(name, dx, dy, dz, m, across, depth);
      return;
    }
    // Lean away from the hit: a push along +Z pitches forward, along +X rolls toward -Z axis.
    const px = dz * 5, pz = -dx * 5;
    let wSpine = 0.6, wChest = 1, wHead = 0.6, wPelvis = 0.4;
    if (name === 'head') { wSpine = 0.1; wChest = 0.3; wHead = 2.6; wPelvis = 0.05; }
    else if (name === 'abdomen') { wSpine = 1.4; wChest = 0.5; wPelvis = 1; }
    else if (isLegRegion(name)) { wSpine = 0.3; wChest = 0.2; wHead = 0.2; wPelvis = 1.3; this.landing.kick(0, -1.5 * m, 0); }
    else if (isArmRegion(name)) { wSpine = 0.1; wChest = 0.4; wHead = 0.1; wPelvis = 0.05; }
    this.spine.kick(px * m * wSpine, -dx * m * wSpine, pz * m * wSpine);
    this.chest.kick(px * m * wChest, -dx * m * wChest * 1.2, pz * m * wChest);
    this.head.kick(px * m * wHead, -dx * m * wHead * 1.5, pz * m * wHead);
    this.pelvis.kick(dx * m * wPelvis * 0.5, dy * m * wPelvis * 0.3, dz * m * wPelvis * 0.5);
    if (name.endsWith('L') && isArmRegion(name)) this.armLS.kick(dx * m * 4, 0, dz * m * 4);
    if (name.endsWith('R') && isArmRegion(name)) this.armRS.kick(dx * m * 4, 0, dz * m * 4);
  }

  /**
   * One hit, on the springs (`HitShape`). `dx`, `dz` are the round's direction in the body's own axes (his left is +X, his
   * front +Z), `m` its size for this build, `across` where it landed across him in shoulder widths. Nothing here moves a bone
   * on this frame: every part is a kick to a spring, or the knee's ease, because gore reads a jump as speed if the same burst
   * kills (gore.md, "Nothing a hit does to the animation may land in one frame").
   */
  private takeHit(name: GoreRegion, dx: number, dy: number, dz: number, m: number, across: number, depth: number): void {
    const S = HitShape;
    const arm = isArmRegion(name);
    const leg = isLegRegion(name);
    let side = arm || leg ? (name.endsWith('L') ? 1 : -1) : clamp(across, -1, 1);
    // Down the middle there is no shoulder to turn, so it goes to one side and then the other: held fire rocks a body. The
    // pellets of one shell land on one frame and go the same way, or they would cancel.
    if (Math.abs(side) < S.centre) {
      if (this.time !== this.hitSideAt) this.hitSide = -this.hitSide;
      this.hitSideAt = this.time;
      side = this.hitSide * S.centre;
    }
    // The lever about the spine changes sign between a hit across the front ribs and one across the back.
    // Fade the shoulder drop on side hits so it never overpowers the lean away from the blow.
    const turn = clamp(dx * clamp(depth, -1, 1) - dz * side, -1, 1);
    const drop = side * (1 - Math.abs(dx));
    let lean = dz * S.lean - dy * 0.1, twist = turn * S.twist, roll = -drop * S.drop - dx * S.lean;
    let back = dz * S.hipBack, shift = -drop * S.hipSide + dx * S.hipBack, sink = S.hipSink * (1 - dy * 0.75);
    if (name === 'head') {
      lean *= 0.3; twist *= 0.3; roll *= 0.3; back *= 0.3; shift *= 0.3; sink *= 0.3;
      this.hitHead.hit((dz - dy * 0.65) * S.headSnap * m, turn * S.headTurn * m, (-drop * S.headTilt - dx * S.headSnap) * m, S.headMax);
    } else {
      if (name === 'abdomen') { lean = S.fold; twist *= 0.5; roll *= 0.6; back *= 1.8; sink *= 2; }
      else if (arm) { lean *= 0.35; twist *= 0.8; roll *= 0.6; back *= 0.4; shift *= 0.5; sink *= 0.4; }
      else if (leg) { lean = S.legFold; twist *= 0.3; roll = -side * S.legLean; back *= 0.6; shift = side * S.legShift; sink = 0; }
      // The head would hold level over a dropped shoulder (`poseUpperBody` counters the trunk): it goes part of the way with it.
      this.hitHead.hit(0, 0, roll * S.headFollow * m, S.headMax);
    }
    // Keep the local strike. Divert some of the simultaneous trunk and hip
    // response into the linked joints, especially on a distant limb hit.
    const travels = this.transmit(name, m, side, dx, dz);
    // A wounded soldier on the floor has nothing to brace with: his back jerks further.
    const { limp, prop, curl } = this.posture.live;
    const floored = this.planBlend * Math.max(Math.abs(limp), prop, curl);
    const trunk = m * (1 + S.floorTrunk * floored) * (travels ? arm ? 0.64 : leg ? 0.74 : 0.83 : 1);
    const hips = m * (travels && !leg ? 0.72 : 1);
    // The push also goes into a fighting man's weight, which carries him past where he stood and brings him back.
    const sway = Math.min(m, 1.6) * this.life.on;
    this.lag.kick(dx * sway, 0, dz * sway);
    this.hitTrunk.hit(lean * trunk, twist * trunk, roll * trunk, S.trunkMax);
    this.hitHips.hit(shift * hips, -sink * hips, back * hips, S.hipsMax);

    if (leg) {
      if (this.plan === 'biped') this.buckleLeg(side, Math.min(S.knee * m, S.kneeMax));
      else if (floored > 0.5) this.hitLeg[side > 0 ? 0 : 1]!.hit(S.floorLeg * m, 0, 0, 1);
      return;
    }
    // Hit in the belly down there, he doubles up round it.
    if (name === 'abdomen' && floored > 0.5) for (const l of this.hitLeg) l.hit(0.6 * S.floorLeg * m, 0, 0, 1);
    // Step along the horizontal impulse. A sideways catch uses the outside foot so the legs never cross.
    if (!arm && name !== 'head' && m >= S.stepFrom && this.hitStep <= 0 && this.plan === 'biped' && !this.airborne
        && this.moveBlend < 0.3 && this.stepAside === 0 && !this.action && this.reel <= 0 && dx * dx + dz * dz > 0.16) {
      this.hitStep = S.stepGap;
      this.catchSide = Math.abs(dx) > 0.3 ? Math.sign(dx) : Math.sign(side);
      this.catchStep.set(dx, dz).normalize().multiplyScalar(S.step);
    }
    // Arms: the struck one thrown back along the shot and out, the elbow folding behind it; on a chest hit the arm on that
    // side goes with its shoulder. A hand on a gun is thrown less, and the hand on its foregrip goes with it.
    const armed = this.grip !== null && !this.armGoneR;
    for (let i = 0; i < 2; i++) {
      const own = i === 0 ? 1 : -1;
      // A post-IK swing would break a two-hand grip or pull the palm off
      // its support. Their elbow and shared target already take this hit.
      if (travels && (this.balancePlant?.side === own || (armed && this.grip?.foregrip && !this.armGoneL))) continue;
      let share = arm ? (own === side ? 1 : 0) : name === 'head' ? 0 : own * side > 0 ? S.armFollow * Math.abs(side) : S.armOther;
      if (armed && i === 1) share *= S.gunArm;
      if (arm && armed && i === 0 && side < 0 && this.grip!.foregrip) share = S.gunArm * S.gunFollow;
      if (travels && arm) share *= 0.74;
      if (share <= 0) continue;
      const swing = -dz * S.armSwing * share * m, out = (own * S.armOut - dx * S.armSwing) * share * m;
      this.hitArm[i]!.hit(swing, 0, out, S.armMax);
      this.hitFore[i]!.hit(Math.hypot(swing, out), 0, 0, S.armMax);
    }
  }

  private canTransmit(): boolean {
    return !this.machine && this.plan === 'biped' && this.planBlend < 0.01 && !this.posture.scriptedPose &&
      !this.posture.prone && this.posture.fours < 0.01 && this.posture.selfClock < 0 && !this.clipKind &&
      !this.mover?.clip && !this.reloading && !this.shieldRot && this.stance !== 'blades' &&
      (!this.action || this.action.kind === 'stagger');
  }

  /** A shoulder can take weight with both hands occupied. Authored poses still own the whole body. */
  canBraceCollision(): boolean {
    return !this.airborne && this.canTransmit();
  }

  private transmit(region: GoreRegion, size: number, side: number, dx: number, dz: number, kind?: ContactProfile['kind']): boolean {
    if (!Gore4.propagation || size <= 0 || !this.canTransmit()) return false;
    if (!this.chain) {
      this.chain = new ImpactChain(Gore6.bilateral);
      // An earlier velocity probe may have compiled the plan before a hit.
      this.probePlan = null;
    }
    // Spend skipped animation frames on the earlier pressure only.
    this.chain.step(this.chainPending);
    this.chainPending = 0;
    this.chain.push(region, size, side, dx, dz, kind);
    return true;
  }

  braceImpact(bone: number, dir: THREE.Vector3, magnitude: number, point: THREE.Vector3, profile?: ContactProfile, impactSpeed?: number): void {
    if (!DevFlags.flinch || magnitude <= 0 || this.hidden(bone) || this.plan !== 'biped') return;
    const region = this.rig.bones[bone]?.region ?? 'chest';
    const size = magnitude * (1.4 - this.weight * 0.9);
    const yaw = this.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
    const dx = dir.x * c - dir.z * s, dz = dir.x * s + dir.z * c;
    const leg = isLegRegion(region), arm = isArmRegion(region);
    const side = leg || arm ? (region.endsWith('L') ? 1 : -1)
      : clamp(((point.x - this.root.position.x) * c - (point.z - this.root.position.z) * s) / this.shoulderX, -1, 1);
    // Pinned feet need a new knee target. Loosening the joint would just let the foot skid.
    if (leg) this.buckleLeg(side, Math.min(0.68, size * 0.43));
    // Protect the belly, draw a struck shoulder in, or duck under a head impact. Do not throw the limb a second time.
    const fold = region === 'abdomen' ? 0.27 : region === 'head' ? 0.14 : leg ? 0.09 : 0.07;
    const turn = -side * dz * (leg ? 0.04 : 0.16);
    const dip = -side * (arm ? 0.14 : 0.08) * (1 - Math.abs(dx)) - dx * 0.12;
    this.brace.hit(fold * size, turn * size, dip * size, 0.32);
    const kind = profile?.kind;
    if ((DevFlags.contactWave || DevFlags.catchBalance || Gore4.propagation) && !this.posture.scriptedPose && !this.posture.prone &&
        !this.clipKind && !this.mover?.clip && this.posture.selfClock < 0 && kind !== 'fire' && kind !== 'shock' && kind !== 'true') {
      // Centreline hits still break the stance. The side alternates only between
      // distinct simulation steps, so the contacts in a single spread agree.
      let leadSide = !leg && !arm && profile?.lateral !== undefined ? clamp(profile.lateral / this.shoulderX, -1, 1) : side;
      if (!leg && !arm && Math.abs(leadSide) < 0.22) {
        if (this.time !== this.hitSideAt) this.hitSide = -this.hitSide;
        this.hitSideAt = this.time;
        leadSide = this.hitSide * 0.46;
      }
      const travels = this.transmit(region, size, leadSide, dx, dz, kind);
      if (DevFlags.contactWave) {
        const depth = ((point.z - this.root.position.z) * c + (point.x - this.root.position.x) * s) / this.shoulderX;
        if (!this.wave) {
          this.wave = new ContactWave();
          this.probePlan = null;
        }
        this.wave.push(kind, region, travels ? size * 0.46 : size, leadSide, dx, dz, clamp(depth, -1, 1));
      }
      if (DevFlags.contactWave || travels) this.hitPriority = Math.max(this.hitPriority, 0.16);
      // The ordinary flinch already has a larger catch. Here the body is on
      // physics. Move just one foot, only when locomotion is not taking over.
      // A low hit folds the torso forward over both knees. Sending a foot
      // backwards at the same time pulls the support out from under it.
      if (Gore9.step && this.counterstep?.lead && DevFlags.catchBalance && kind !== 'plate' &&
          this.canBraceCollision() && this.lastLod === 0 && !this.carry && !this.action) {
        this.counterstep.hit(dx,dz,size * (arm ? 0.7 : 1));
      }
      if (DevFlags.catchBalance && region === 'chest' && kind !== 'plate' && size >= 0.84 &&
          this.hitStep <= 0 && !this.airborne && this.moveBlend < 0.2 && this.stepAside === 0 && !this.action &&
          !this.carry && this.reel <= 0 && this.feet[0]!.planted && this.feet[1]!.planted && dx * dx + dz * dz > 0.22) {
        this.catchSide = Math.abs(dx) > 0.22 ? Math.sign(dx) : Math.sign(leadSide);
        // First estimate before the solver has seen this impulse. The next
        // support sample can shorten or redirect it until mid-swing.
        const reach = impactSpeed === undefined ? clamp(size * 0.099, 0.084, 0.123)
          : clamp(0.069 + impactSpeed * 0.125, 0.084, 0.17);
        this.catchStep.set(dx + 0.22 * this.catchSide, dz).normalize().multiplyScalar(reach);
        if (Gore9.step && this.lastLod === 0 && this.canBraceCollision() && this.toeRoll && !DevFlags.balancer) {
          if (!this.counterstep) {
            this.counterstep = new Counterstep();
            this.probePlan = null;
          }
          this.counterstep.begin(this.catchSide);
        }
        this.catchDelay = 0.056;
        this.hitStep = 0.85;
        this.hitPriority = Math.max(this.hitPriority, 0.24);
      }
    }
    if (DevFlags.followThrough && !this.posture.scriptedPose && !this.posture.prone) {
      // On a physics-led body the joints already take the blow. Change only
      // what the muscles try to recover to, without a second hit on the limb.
      const strength = size * (leg ? 0.54 : arm ? 0.85 : 1);
      const lead = leg || region === 'abdomen' ? 0 : dz;
      this.follow.hit(strength, clamp(side - dx * 0.55, -1, 1), lead, arm ? 0.45 : leg ? 0.60 : 1);
      this.hitPriority = Math.max(this.hitPriority, 0.12);
    }
  }

  sway(part: SwayPart, worldDir: THREE.Vector3, magnitude: number, bone: number): void {
    this.swayRig ??= new Sway(this.bones, this.root, this.hidden);
    // By build, as a flinch is.
    this.swayRig.hit(part, worldDir, magnitude * (1.4 - this.weight * 0.9), bone, this.grip !== null && !this.armGoneR);
  }

  get swaying(): boolean {
    return this.swayRig?.live === true;
  }

  /** How much of the body is on physics, 0..1. */
  get swayWeight(): number {
    return this.swayRig?.live ? this.swayRig.weight : 0;
  }

  easeSway(seconds: number): void {
    this.swayRig?.ease(seconds);
  }

  stumble(worldDir: THREE.Vector3, strength: number, bone: number, arms: 'free' | 'scripted' = 'free'): void {
    const s = clamp(strength);
    this.reel = Math.max(this.reel, REEL.seconds * (0.45 + s * 0.55));
    if (arms === 'free') this.flail = Math.max(this.flail, s);
    this.stepAside = this.catchSide = 0;
    this.catchDelay = this.catchHold = 0;
    this.counterstep?.clear();
    const region = this.rig.bones[bone]?.region ?? 'chest';
    if (isLegRegion(region)) {
      this.buckleLeg(region.endsWith('L') ? 1 : -1, 0.35 + s * 0.65);
    }
    // Already walking, its feet are on their way. Jumping the gait would jump every limb that follows it.
    if (this.plan !== 'biped' || this.moveBlend > 0.3) return;
    // The foot that lets the body fall past it is the one that has to move, so it goes first and at once.
    const yaw = this.yaw;
    const side = worldDir.x * Math.cos(yaw) - worldDir.z * Math.sin(yaw);
    const catcher = this.buckle > 0.05 ? (this.buckleSide > 0 ? 1 : 0) : side >= 0 ? 0 : 1;
    const f = this.feet[catcher]!;
    const duty = lerp(0.62, 0.27, this.runBlend);
    this.phase = (duty - 0.01 - f.phaseOffset + 2) % 1;
    for (const g of this.feet) g.lastPsi = (this.phase + g.phaseOffset) % 1;
  }

  buckleLeg(side: number, amount: number): void {
    const to = side > 0 ? 1 : -1;
    // The other knee is still giving: it has to come back first, or the hips would roll across in one frame.
    if (to !== this.buckleSide && this.buckleW > 0.05) return;
    this.buckleSide = to;
    this.buckle = Math.max(this.buckle, clamp(amount));
  }

  get woundHand(): number {
    if (this.clutchW < 0.61 || this.clutchFor <= 0 || this.posture.scriptedPose || this.posture.selfClock >= 0) return -1;
    const hand = this.clutchHand > 0 ? H.handL : H.handR;
    return this.hidden(hand) ? -1 : hand;
  }

  get leavingWound(): number {
    if (this.clutchFor > 0 || this.clutchW < 0.015 || this.posture.scriptedPose || this.posture.selfClock >= 0) return -1;
    const hand = this.clutchHand > 0 ? H.handL : H.handR;
    return this.hidden(hand) ? -1 : hand;
  }

  holdWound(bone: number, worldPoint: THREE.Vector3, seconds: number, delay = 0): void {
    if (this.hidden(bone)) return;
    // A hand already on a wound goes straight to the new one. Otherwise it waits out the flinch.
    this.clutchIn = this.clutchFor > 0 ? 0 : delay;
    const b = this.bones[bone]!;
    b.updateWorldMatrix(true, false);
    this.clutchAt.copy(worldPoint);
    b.worldToLocal(this.clutchAt);
    this.clutchBone = bone;
    this.clutchFor = seconds;
    const region = this.rig.bones[bone]?.region ?? 'chest';
    this.clutchLow = isLegRegion(region);
    // Never the hand on the arm that was hit, and with a gun in the right hand the left is the one that is free.
    let hand: 1 | -1 = this.clutchAt.x >= 0 ? 1 : -1;
    if (region.endsWith('L') && isArmRegion(region)) hand = -1;
    else if (region.endsWith('R') && isArmRegion(region)) hand = 1;
    else if (this.grip) hand = 1;
    if (hand > 0 ? this.armGoneL : this.armGoneR) hand = hand > 0 ? -1 : 1;
    this.clutchHand = hand;
  }

  guard(seconds: number): void {
    this.guardFor = Math.max(this.guardFor, seconds);
  }

  setHurt(hurt: number, limp: number): void {
    this.hurt = clamp(hurt);
    this.limp = clamp(limp, -1, 1);
  }

  /** Down on a knee, squatting or cowering: too low to take a step. */
  get low(): boolean { return this.posture.drop > LOW; }
  get adjustingFooting(): boolean { return !!this.footing?.active; }

  weightOnLeft(share: number, x = 0, z = 0, measured?: number, confidence?: number): void {
    this.footing?.weight(share, x, z, measured, confidence);
  }

  get catchingStep(): number { return this.counterstep?.lead ?? 0; }

  predictBalance(dx: number, dz: number, vx: number, vz: number, loadLeft: number, dt: number): void {
    const recovery = this.counterstep;
    if (dt <= 0 || !Number.isFinite(dx + dz + vx + vz + loadLeft + dt)) return;
    // A full stagger has its own gait. Feed its existing swing planner as
    // soon as the legs start moving, without starting a standing counterstep.
    if (this.reel > 0 && this.moveBlend > 0.25 && Gore9.step && this.toeRoll &&
        this.canBraceCollision() && !this.footing?.active && this.lastLod === 0) {
      const demand = clamp((Math.hypot(dx, dz) / this.L - 0.045) * 8);
      if (demand > 0.1) {
        if (!this.footing) {
          this.footing = new Footing();
          this.probePlan = null;
        }
        this.footing.hit(0, 0, demand);
        this.footing.weight(loadLeft, dx / this.L, dz / this.L);
      }
    }
    if (!recovery?.lead || recovery.used) return;
    recovery.predict(dx, dz, vx, vz, clamp(loadLeft), dt, this.L, balanceTraits(this.root).latency);
  }

  stepLoaded(supported: boolean, rear: boolean): void {
    if (this.counterstep) this.counterstep.supported = supported ? 1 : rear ? -1 : -2;
  }

  /** Only an already moving humanoid can redirect an ordinary stride.
   * The stationary catch and the physical hand plant retain priority. */
  loadLegs(left: number, right: number, hurt: number): boolean {
    if (!Gore6.support || !Gore4.propagation || !DevFlags.flinch || DevFlags.balancer ||
        !this.chain?.active || !this.canBraceCollision() || this.balancePlant || this.lastLod !== 0 ||
        this.moveBlend < 0.4 || this.speed < 0.45 || this.posture.carryWeight < 0.98 || !this.toeRoll) return false;
    if (!this.footing) {
      this.footing = new Footing();
      this.probePlan = null;
    }
    this.footing.hit(left, right, hurt);
    return true;
  }

  daze(seconds: number): void {
    this.dazeFor = Math.max(this.dazeFor, seconds);
  }

  /** How dazed it is now, 0..1 (eased in and out): a body on its muscles rests the weaker for it (gore overhaul 2, stage 4b). */
  get dazed(): number {
    return this.dazeW;
  }

  breakShield(seconds: number): void {
    this.shieldBreakFor = Math.max(this.shieldBreakFor, seconds);
  }

  /** The ragdoll's pose, kept so it can be blended out. Bones hold it right now. */
  private matchPose(seconds: number): void {
    const bones = this.bones;
    for (let i = 0; i < bones.length; i++) this.snapQ[i]!.copy(bones[i]!.quaternion);
    this.snapHips.copy(bones[H.hips]!.position);
    this.snapLeft = this.snapSeconds = seconds;
    this.snapOffset = false;
    this.recoveryPending = 0;
    this.tickCount = -1;
  }

  private clearHitState(): void {
    this.impactLead = this.armLead = 0;
    this.hitTrunk.clear();
    this.hitHead.clear();
    this.hitHips.clear();
    this.brace.clear();
    this.follow.clear();
    this.wave?.clear();
    this.chain?.clear();
    this.footing?.clear();
    this.catchDelay = this.catchHold = 0;
    this.counterstep?.clear();
    this.hitStep = this.hitPriority = this.catchSide = 0;
    this.hitSideAt = -1;
    this.hitSide = 1;
    this.swayRig?.stop();
    for (let i = 0; i < 2; i++) {
      this.hitArm[i]!.clear();
      this.hitFore[i]!.clear();
      this.hitLeg[i]!.clear();
    }
  }

  blendFrom(seconds: number): void {
    this.reel = this.flail = this.flailW = this.buckle = this.buckleW = 0;
    this.shieldBreakFor = this.shieldBreakW = 0;
    this.action = null;
    this.stepAside = 0;
    this.needsHome = true;
    this.moveBlend = this.runBlend = this.carryReach = 0;
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.clearHitState();
    this.matchPose(seconds);
  }

  /**
   * Takes over from the pose on the bones, as `blendFrom`, for a body whose animation never stopped under it (gore's led
   * bodies): nothing is reset, so its stride, aim, action and reel carry on, and the pose blends out over `seconds`.
   */
  resume(seconds: number, local: readonly THREE.Quaternion[], hips: THREE.Vector3, was?: readonly THREE.Quaternion[] | null, wasHips?: THREE.Vector3, dt = 0): void {
    this.swayRig?.stop();
    // Told to lie down meanwhile: there is no standing pose to be off by, and he goes down from where he is.
    if (this.posture.prone) return this.matchPose(POSE_MATCH_FALL);
    const bones = this.bones;
    const n = bones.length;
    const x = (this.offX ??= new Float32Array(n * 3 + 3));
    const u = (this.offV ??= new Float32Array(n * 3 + 3));
    const rate = was && dt > 1e-4 ? 1 / dt : 0;
    // How far each bone is off the pose last written, as a turn in its parent's frame, and how fast that is changing.
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      turnOf(qA.copy(local[i]!).invert().premultiply(bones[i]!.quaternion), vA);
      x[o] = vA.x; x[o + 1] = vA.y; x[o + 2] = vA.z;
      if (rate > 0) {
        turnOf(was![i]!, vB);
        u[o] = clamp((vA.x - vB.x) * rate, -RESUME_SPIN, RESUME_SPIN);
        u[o + 1] = clamp((vA.y - vB.y) * rate, -RESUME_SPIN, RESUME_SPIN);
        u[o + 2] = clamp((vA.z - vB.z) * rate, -RESUME_SPIN, RESUME_SPIN);
      } else u[o] = u[o + 1] = u[o + 2] = 0;
    }
    // The hips' place, after the bones.
    const o = n * 3;
    vA.copy(bones[H.hips]!.position).sub(hips);
    if (vA.lengthSq() > 1.5 * 1.5) vA.setLength(1.5);
    x[o] = vA.x; x[o + 1] = vA.y; x[o + 2] = vA.z;
    if (rate > 0 && wasHips) {
      u[o] = clamp((vA.x - wasHips.x) * rate, -RESUME_SPEED, RESUME_SPEED);
      u[o + 1] = clamp((vA.y - wasHips.y) * rate, -RESUME_SPEED, RESUME_SPEED);
      u[o + 2] = clamp((vA.z - wasHips.z) * rate, -RESUME_SPEED, RESUME_SPEED);
    } else u[o] = u[o + 1] = u[o + 2] = 0;
    // A critically damped spring is within a twentieth of rest after 4.7 of its time constants.
    this.offRate = 4.7 / seconds;
    this.snapSeconds = seconds * 1.6;
    this.snapLeft = this.snapSeconds;
    this.snapOffset = true;
    this.recoveryPending = 0;
    // Ensure the hand-back frame runs immediately instead of being skipped at LOD 1/2.
    this.tickCount = -1;
  }

  get recoveryPose() { return recoveryPose(this.clipKind, this.clipU); }

  cancelGetUp(): void {
    this.clipKind = null;
    this.snapLeft = this.recoveryPending = 0;
  }

  getUp(kind: GetUpKind, seconds: number, hurt: number, startU = 0): number {
    this.refreshPlan();
    this.reel = this.flail = this.flailW = this.buckle = this.buckleW = 0;
    this.shieldBreakFor = this.shieldBreakW = 0;
    this.action = null;
    this.stepAside = 0;
    this.needsHome = true;
    this.moveBlend = this.runBlend = this.carryReach = 0;
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.clearHitState();
    if (this.plan === 'crawl' || this.plan === 'writhe' || kind === 'crawl') {
      this.planBlend = 1;
      this.clipKind = null;
      this.matchPose(POSE_MATCH_CRAWL);
      return 0;
    }
    this.planBlend = 0;
    this.clipKind = kind;
    // Pushed part of the way up already (gore's struggle), it plays the rest over `seconds`, from a pose it is already close to.
    this.clipU = clamp(startU, 0, 0.9);
    const rest = 1 - this.clipU;
    this.clipSeconds = Math.max(seconds, 0.4 * rest) / rest;
    this.clipHurt = clamp(hurt);
    this.matchPose(this.clipU > 0 ? POSE_MATCH_PART : POSE_MATCH);
    return this.clipSeconds * rest;
  }

  poseGetUpStart(kind: GetUpKind, hips: THREE.Vector3): void {
    this.poseGetUpAt(kind, 0, hips);
  }

  get rightHandBusy(): boolean {
    return this.grip !== null && !this.armGoneR;
  }

  poseGetUpAt(kind: GetUpKind, u: number, hips: THREE.Vector3, flip?: number): void {
    this.refreshPlan();
    this.clipFlip = flip ?? (Math.random() < 0.5 ? 1 : -1);
    this.poseClip(kind, clamp(u), this.clipFlip, 0);
    hips.copy(this.pelvisPos);
  }

  /** Forget planted feet. Happens by itself on a large jump in root position. */
  resetFeet(): void {
    this.needsHome = true;
  }

  private rehome(): void {
    this.needsHome = false;
    this.footing?.clear();
    this.counterstep?.clear();
    this.frame.copy(this.root.position);
    const yaw = this.yaw;
    for (const f of this.feet) {
      this.homeFoot(f, vA);
      f.pos.copy(vA);
      f.yaw = yaw;
      f.planted = true;
      f.t = 1;
      f.roll = 0;
      f.returnDelay = -1;
      f.ground = this.root.position.y;
    }
    this.lastRoot.copy(this.root.position);
    this.lastYaw = yaw;
    this.vel.set(0, 0, 0);
  }

  /** Back to a whole body, for reuse from the pool. */
  reset(): void {
    this.balancePlant = null;
    this.lookYaw = this.lookPitch = this.lookTilt = this.duck = 0;
    this.regrip();
    this.armedMan = this.aiming = false;
    this.tacW = this.upW = this.portW = this.restW = this.glideW = this.layW = this.liftW = this.panicAt = this.glance = 0;
    this.feet[0]!.limb = this.limbL;
    this.feet[1]!.limb = this.limbR;
    this.plan = 'biped';
    this.planBlend = this.hopBlend = 0;
    this.severedCount = -1;
    this.headGone = this.armGoneL = this.armGoneR = false;
    this.action = null;
    this.blockHold = 0;
    this.stepAside = 0;
    this.moveBlend = this.runBlend = this.carryReach = 0;
    this.leanFwd = this.leanSide = 0;
    this.fwdAccel = this.lastFwd = this.life.on = this.life.fwd = this.life.side = 0;
    this.speed = 0;
    this.stride = 0;
    this.spine.clear(); this.chest.clear(); this.head.clear(); this.pelvis.clear();
    this.armLS.clear(); this.armRS.clear(); this.recoil.clear(); this.landing.clear(); this.lag.clear();
    this.clearHitState();
    for (const h of this.hands) h.limb?.a.position.copy(h.shoulderOffset);
    this.hands[0]!.planted.set(0, 0, 0);
    this.hands[1]!.planted.set(0, 0, 0);
    this.reel = this.flail = this.flailW = this.buckle = this.buckleW = 0;
    this.guardFor = this.guardW = this.dazeFor = this.dazeW = 0;
    this.shieldBreakFor = this.shieldBreakW = 0;
    this.reloadFor = this.reloadT = 0;
    if (this.reloadProp) this.reloadProp.visible = false;
    this.cant = this.cantTo = 0;
    this.onTick = null;
    this.mover?.clear();
    this.clutchBone = -1;
    this.clutchFor = this.clutchW = this.clutchIn = 0;
    this.hurt = this.hurtW = this.limp = this.limpW = this.guardWait = 0;
    this.clipKind = null;
    this.snapLeft = this.recoveryPending = 0;
    this.posture.reset();
    this.toeRoll = true;
    this.grip = this.droppedGrip ?? this.grip;
    this.shieldRot = this.droppedShield ?? this.shieldRot;
    this.droppedGrip = this.droppedShield = null;
    this.acc = 0;
    this.lastLod = 0;
    this.needsHome = true;
  }

  private homeFoot(f: Foot, out: THREE.Vector3): void {
    const yaw = this.yaw;
    const w = f.hipOffset.x * (1 + (this.style.stance - 1) * 0.6) * 1.15 * (1 + 0.34 * this.glideW);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // A shooter's stance, taken by stepping into it. Sideways his feet pass one before the other instead of through it.
    const z = this.tacW > 0 ? f.side * this.L * (this.posture.live.stagger * (1 - this.moveBlend) + 0.03 * this.glideW * Math.abs(this.moveX) * this.moveBlend)
      + this.L * (f.side > 0 ? this.life.footL : this.life.footR) : 0;
    out.set(this.frame.x + w * c + z * s, this.frame.y + this.ankleY, this.frame.z - w * s + z * c);
  }

  private groundHeight(x: number, y: number, z: number): number {
    const g = this.groundAt?.(x, y + 1, z);
    return g === undefined || g === null || Number.isNaN(g) ? y : g;
  }

  private refreshPlan(): void {
    if (this.severed.size === this.severedCount) return;
    this.severedCount = this.severed.size;
    const legL = this.hidden(H.thighL) || this.hidden(H.shinL) || this.hidden(H.footL);
    const legR = this.hidden(H.thighR) || this.hidden(H.shinR) || this.hidden(H.footR);
    if (legL || legR || this.posture.prone) this.cancelBalanceStep();
    this.armGoneL = this.hidden(H.upperArmL) || this.hidden(H.foreArmL) || this.hidden(H.handL);
    this.armGoneR = this.hidden(H.upperArmR) || this.hidden(H.foreArmR) || this.hidden(H.handR);
    this.headGone = this.hidden(H.neck) || this.hidden(H.head);
    const armless = this.armGoneL && this.armGoneR;
    this.plan = (legL && legR) || this.posture.prone ? (armless ? 'writhe' : 'crawl') : legL || legR ? 'hop' : 'biped';
    this.feet[0]!.limb = legL ? null : this.feet[0]!.limb;
    this.feet[1]!.limb = legR ? null : this.feet[1]!.limb;
    if (this.hidden(H.spine)) this.plan = 'biped';
  }

  /**
   * `probing` is gore stepping ahead to read how fast the body is moving. A limb gone a moment ago is not movement, so the plan
   * waits for the next real frame: read across a change of plan, a few centimetres over 1/90 s seed a ragdoll at 12 m/s.
   * A probe steps exactly its own `dt`, at the level of detail the pose it is compared with was drawn at, and gore calls
   * `catchUp` first. Stepping a far body's saved frames inside the probe, posing its feet and arms in full, and reading the
   * stale pose of a body whose root had moved on, it seeded bodies at LOD 1 and 2 up to 1.7 times too fast.
   */
  private probePlan: ProbePlan | null = null;

  update(dt: number, lod: number, probing = false): void {
    if (probing) {
      const lx = this.lastRoot.x, ly = this.lastRoot.y, lz = this.lastRoot.z;
      const fx = this.frame.x, fy = this.frame.y, fz = this.frame.z;
      const vx = this.vel.x, vy = this.vel.y, vz = this.vel.z;
      const lyaw = this.lastYaw, yrate = this.yawRate, lfwd = this.lastFwd, facc = this.fwdAccel;
      const lnf = this.leanFwd, lns = this.leanSide, spd = this.speed, tm = this.time;
      const savedAction = this.action;
      const onFoot = this.onFootstep;
      this.onFootstep = null;
      const plan = this.probePlan ?? (this.probePlan = new ProbePlan(this as unknown as Record<string, unknown>));
      plan.save();
      const move = this.mover?.hold();
      const swayHold = this.swayRig?.live ? this.swayRig.hold() : null;
      try {
        this.advance(dt, this.lastLod >= 3 ? 2 : this.lastLod, true);
      } finally {
        swayHold?.();
        move?.();
        plan.restore();
        this.action = savedAction;
        this.onFootstep = onFoot;
        this.lastRoot.set(lx, ly, lz);
        this.frame.set(fx, fy, fz);
        this.vel.set(vx, vy, vz);
        this.lastYaw = lyaw;
        this.yawRate = yrate;
        this.lastFwd = lfwd;
        this.fwdAccel = facc;
        this.leanFwd = lnf;
        this.leanSide = lns;
        this.speed = spd;
        this.time = tm;
      }
      return;
    }
    this.onTick?.(dt);
    if (this.chain?.active) this.chainPending += dt;
    if (lod >= 3) {
      this.footing?.clear();
      this.counterstep?.clear();
      this.hitPriority = Math.max(0, this.hitPriority - dt);
      this.lastLod = lod;
      if (dt > 0) {
        const elapsed = dt + this.recoveryPending;
        this.recoveryPending = 0;
        const hadClip = this.clipKind !== null || this.snapLeft > 0;
        if (this.clipKind) {
          this.clipU = Math.min(1, this.clipU + elapsed / this.clipSeconds);
          if (this.clipU >= 1) this.clipKind = null;
        }
        if (this.snapLeft > 0) this.snapLeft = Math.max(0, this.snapLeft - elapsed);
        if (hadClip && this.clipKind === null && this.snapLeft <= 0) {
          this.acc = 0;
          this.needsHome = true;
          this.advance(Math.min(dt, 0.05), 2, false);
          return;
        }
      }
      this.acc = Math.min(this.acc + dt, 1.0);
      return;
    }
    const woke = this.lastLod >= 3;
    this.lastLod = lod;
    this.acc += dt;
    if (this.clipKind || this.snapLeft > 0) this.recoveryPending += dt;
    const every = lod <= 0 ? 1 : lod === 1 ? 2 : 4;
    const reacting = this.hitPriority > 0;
    if (!woke && ++this.tickCount % every !== 0 && !reacting) return;
    this.hitPriority = Math.max(0, this.hitPriority - dt);
    const step = this.acc;
    this.acc = 0;
    if (woke && step > 0.25) this.needsHome = true;
    // Skipped frames belong to the walk. A new impact did not happen until this frame.
    this.advance(woke ? Math.min(step, 0.25) : step, lod, false, reacting ? dt : undefined);
  }

  /**
   * Spends the frames a far body has saved up, so that its pose is the present one: a planted foot drawn under a root that
   * has since moved on reads as a foot moving at metres a second. Nothing to do at LOD 0.
   */
  catchUp(): void {
    // Gore is about to take the body: a gun he had only half put down goes with it, in his hand. One on the floor stays there (`settleGun`).
    if (!this.laidDown) this.regrip();
    if (this.acc <= 0) return;
    const step = this.acc;
    this.acc = 0;
    if (step > 0.25) this.needsHome = true;
    this.advance(Math.min(step, 0.25), this.lastLod >= 3 ? 2 : this.lastLod, false, this.hitPriority > 0 ? 0 : undefined);
  }

  private advance(step: number, lod: number, probing: boolean, hitDt = step): void {
    if (step <= 0) return;
    if (!probing) this.refreshPlan();
    this.time += step;
    this.integrateRoot(step);
    this.stepSprings(step, hitDt);
    this.stepAction(step, probing, hitDt);
    this.posture.step(step);
    this.stepCarriage(step);
    this.stepDread(step);
    this.stepLife(step);
    if (this.chain?.active) {
      if (this.canTransmit()) this.chain.step(probing ? step : this.chainPending);
      else this.chain.clear();
      this.chainPending = 0;
    }

    this.planBlend = damp(this.planBlend, this.plan === 'crawl' || this.plan === 'writhe' || this.posture.prone ? 1 : 0, 6, step);
    this.hopBlend = damp(this.hopBlend, this.plan === 'hop' ? 1 : 0, 7, step);

    if (this.footing) {
      // Scripts and plan changes own their feet outright. During an attack,
      // reload or standing death, let the last transfer settle into the move.
      if (this.airborne || this.plan !== 'biped' || this.posture.scriptedPose || this.mover?.clip || this.clipKind) {
        this.footing.clear();
      } else if (this.footing.active) {
        const walking = lod === 0 && this.canTransmit() && !this.balancePlant && this.posture.carryWeight >= 0.98;
        this.footing.step(hitDt, this.chain, this.feet[0]!.planted, this.feet[1]!.planted, walking ? this.moveBlend : 0, this.yaw);
      }
    }

    if (this.plan === 'biped') this.stepGait(step, lod, hitDt);
    else if (this.plan === 'hop') this.stepHop(step);
    else this.stepCrawl(step);

    this.poseBody();
    this.poseUpperBody(step, lod);
    this.poseLegs(lod);
    this.sinkToKnees(step);
    if (this.mover?.clip) {
      if (this.plan === 'biped') this.applyMove(step);
      // A leg or both arms gone in the middle of it: there is no move left to play.
      else this.mover.clear();
    }
    // Not a body handed back on its feet with its animation still running (`resume`): it was never near the floor.
    const rising = this.clipKind !== null || (this.snapLeft > 0 && !this.snapOffset);
    const recoveryDt = probing ? step : this.recoveryPending;
    if (!probing) this.recoveryPending = 0;
    if (this.clipKind) this.stepClip(recoveryDt);
    if (this.snapLeft > 0) this.blendSnapshot(recoveryDt);
    // A scene's kneel rests lower than this holds a joint: let go over a moment, or he drops 8 cm in the frame the blend ends.
    // One already lying there needs none of it.
    const scene = this.posture.scriptedPose && this.clipKind === null;
    this.liftW = rising ? (scene && this.posture.prone ? 0 : 1) : scene ? Math.max(0, this.liftW - recoveryDt / LIFT_FADE) : 0;
    // Along the floor each limb is kept out of it by itself: riding up over his own arms threw him half a metre up.
    // The clearance goes with the blend, since a man lying there has joints lower than that.
    const lying = !scene && this.clipKind === null && this.posture.prone && (this.snapLeft <= 0 || this.snapHips.y < 0.12 * this.L);
    const clear = FLOOR_CLEARANCE * (this.L / 1.85) * (lying ? Math.min(1, this.snapLeft / LIFT_FADE) : 1);
    if (lying) this.limbsAboveFloor(clear);
    if (this.liftW > 0) this.keepAboveFloor(smooth(this.liftW), clear);
    // A struck part on physics, over the pose just made. Only at full detail, and never over a get-up, which is keyed.
    const sway = this.swayRig;
    if (sway?.live) {
      if (lod === 0 && this.clipKind === null) sway.step(step);
      else if (!probing) sway.stop();
    }
    if (this.laid && !probing) this.settleGun();
  }

  private integrateRoot(dt: number): void {
    const r = this.root.position;
    const yaw = this.yaw;
    if (this.needsHome) this.rehome();
    const c = Math.cos(yaw), s = Math.sin(yaw);
    if (this.treadmill) {
      const wx = this.moveX * c + this.moveZ * s, wz = -this.moveX * s + this.moveZ * c;
      this.vel.set(wx * this.speedIn, 0, wz * this.speedIn);
      this.frame.addScaledVector(this.vel, dt);
    } else {
      vA.subVectors(r, this.lastRoot);
      if (vA.lengthSq() > 16) {
        this.rehome();
        return;
      }
      this.vel.x = damp(this.vel.x, vA.x / dt, 18, dt);
      this.vel.z = damp(this.vel.z, vA.z / dt, 18, dt);
      this.frame.copy(r);
    }
    this.lastRoot.copy(r);
    this.yawRate = damp(this.yawRate, wrap(yaw - this.lastYaw) / dt, 12, dt);
    this.lastYaw = yaw;
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    const fwd = this.vel.x * s + this.vel.z * c;
    const side = this.vel.x * c - this.vel.z * s;
    this.fwdAccel = damp(this.fwdAccel, (fwd - this.lastFwd) / dt, 10, dt);
    this.lastFwd = fwd;
    // Reeling, the body runs ahead of its feet in whatever direction it was sent, so it leans that way hard.
    const reeling = clamp(this.reel * 3);
    const leanTarget = clamp(0.015 * fwd + this.fwdAccel * 0.02, -0.25, 0.55) * (1 - this.weight * 0.35)
      + clamp(fwd * REEL.lean, -REEL.leanMax, REEL.leanMax) * reeling;
    this.leanFwd = damp(this.leanFwd, leanTarget, 8, dt);
    const turn = clamp(-this.yawRate * this.speed * 0.022 + side * 0.012, -0.32, 0.32)
      + clamp(-side * REEL.lean, -REEL.leanMax, REEL.leanMax) * reeling;
    this.leanSide = damp(this.leanSide, turn, 8, dt);
  }

  private stepSprings(dt: number, hitDt: number): void {
    this.spine.step(dt); this.chest.step(dt); this.head.step(dt); this.pelvis.step(dt);
    this.armLS.step(dt); this.armRS.step(dt); this.recoil.step(dt); this.landing.step(dt);
    // The struck shoulder leads the hips and hands. Integrate the extra time
    // only in the first 36ms, including when a slow frame spans that boundary.
    // Never change the gameplay clock or jump a bone at ragdoll handoff.
    const lead = Math.min(hitDt, this.impactLead);
    this.impactLead -= lead;
    this.hitTrunk.step(hitDt + lead * (this.armLead ? 0.12 : 0.42));
    this.hitHead.step(hitDt); this.hitHips.step(hitDt);
    this.brace.step(hitDt);
    this.follow.step(hitDt);
    this.wave?.step(hitDt);
    for (let i = 0; i < 2; i++) {
      this.hitArm[i]!.step(hitDt + (this.armLead === (i === 0 ? 1 : -1) ? lead * 0.5 : 0));
      this.hitFore[i]!.step(hitDt);
      this.hitLeg[i]!.step(hitDt);
    }
  }

  private stepAction(dt: number, probing: boolean, hitDt: number): void {
    const a = this.action;
    if (a) {
      a.t += dt / a.duration;
      if (a.t >= 1) this.action = null;
    }
    this.blockHold = Math.max(0, this.blockHold - dt * 1.5);
    this.hitStep = Math.max(0, this.hitStep - hitDt);
    this.reel = Math.max(0, this.reel - hitDt);
    this.flail *= Math.exp(-REEL.flailFade * hitDt);
    this.buckle *= Math.exp(-REEL.buckleFade * hitDt);
    this.flailW = damp(this.flailW, this.flail, REEL.takeUp, hitDt);
    this.buckleW = damp(this.buckleW, this.buckle, REEL.takeUp, hitDt);
    this.guardFor = Math.max(0, this.guardFor - hitDt);
    this.guardW = damp(this.guardW, this.guardFor > 0 ? 1 : 0, GUARD_RATE, hitDt);
    this.dazeFor = Math.max(0, this.dazeFor - dt);
    this.dazeW = damp(this.dazeW, this.dazeFor > 0 ? 1 : this.posture.live.woozy, 4, dt);
    if (this.reloadFor > 0) {
      this.reloadT += dt;
      if (!this.reloadSeated && this.reloadT >= this.reloadFor * 0.6) {
        // The new magazine seated (or the round pushed home): a small jolt through the arms.
        this.reloadSeated = true;
        this.recoil.kick(0, 0, 1.1);
        this.chest.kick(0.35, 0, 0);
      }
      if (this.reloadT >= this.reloadFor || this.armGoneR || !this.grip) this.reloadFor = this.reloadT = 0;
    }
    if (!probing && this.reloadProp) {
      const span = this.reloadFor > 0 && this.carry?.reload ? IN_HAND[this.carry.reload.kind] : undefined;
      const u = span ? this.reloadT / this.reloadFor : 0;
      this.reloadProp.visible = !!span && u >= span[0] && u <= span[1] && !this.armGoneL;
    }
    this.cant = damp(this.cant, this.cantTo, 7, dt);
    this.shieldBreakFor = Math.max(0, this.shieldBreakFor - dt);
    this.shieldBreakW = damp(this.shieldBreakW, this.shieldBreakFor > 0 ? 1 : 0, this.shieldBreakFor > 0 ? 18 : 5.5, dt);
    const supporting = this.balancePlant?.side === this.clutchHand;
    if (this.clutchIn > 0) this.clutchIn -= hitDt;
    else if (!supporting) this.clutchFor = Math.max(0, this.clutchFor - hitDt);
    this.clutchW = damp(this.clutchW, !supporting && this.clutchFor > 0 && this.clutchIn <= 0 ? 1 : 0, CLUTCH_RATE, hitDt);
    this.hurtW = damp(this.hurtW, this.hurt, HurtShape.rate, dt);
    this.limpW = damp(this.limpW, this.posture.live.limp || this.limp, HurtShape.rate * (this.posture.live.limp ? 2.5 : 1), dt);
    // Badly hurt, a hand keeps going back to the last wound.
    if (this.hurtW >= HurtShape.guardFrom && this.clutchBone >= 0 && this.clutchFor <= 0) {
      this.guardWait -= dt;
      if (this.guardWait <= 0) {
        this.clutchFor = HurtShape.guardFor;
        this.guardWait = HurtShape.guardFor + HurtShape.guardEvery * (0.6 + 0.8 * Math.abs(noise1(this.time * 0.37 + this.seed)));
      }
    }
  }

  /** What his hands and feet make of the situation he is in: gun up, low, slung across at a run, or on the floor. */
  private stepCarriage(dt: number): void {
    const p = this.posture.live;
    const tac = this.armedMan && this.plan === 'biped';
    this.tacW = damp(this.tacW, tac ? 1 : 0, 9, dt);
    if (this.tacW < 0.001 && !tac) {
      this.tacW = this.upW = this.portW = this.restW = this.glideW = 0;
    } else {
      const slung = !this.aiming && this.speed > Carry.portFrom && this.moveZ > 0.4 ? 1 : 0;
      const idle = !this.aiming && !slung && this.posture.called === 'stand' ? 1 : 0;
      const up = this.aiming ? 1 - p.tuck : 0;
      this.upW = damp(this.upW, up, up > this.upW ? Carry.up : Carry.down, dt);
      this.portW = damp(this.portW, slung, slung ? 6 : Carry.up, dt);
      this.restW = damp(this.restW, idle, Carry.down, dt);
      this.glideW = damp(this.glideW, tac && !slung && !idle && p.panic < 0.5 ? 1 : 0, 7, dt);
    }
    const lay = this.grip?.prop && !this.armGoneR ? p.lay : 0;
    this.layW = damp(this.layW, lay, 11, dt);
    if (lay < 0.5 && this.layW < 0.004) this.layW = 0;
    if (p.panic > 0.05) {
      this.panicAt += dt;
      // A look back every few seconds, on his own clock.
      const u = (this.panicAt + this.seed) % 3.1;
      this.glance = damp(this.glance, u < 0.62 ? 1 : 0, 9, dt);
      if (this.moveBlend > 0.7 && this.reel <= 0 && (this.panicAt + this.seed * 1.7) % 4.3 < dt) {
        this.buckle = Math.max(this.buckle, 0.75);
        this.buckleSide = -this.buckleSide;
        this.reel = Math.max(this.reel, 0.34);
      }
    } else this.glance = damp(this.glance, 0, 9, dt);
  }

  /**
   * What keeps a cowering or a dying man from being a photograph. All of it is read off the posture he is in (`palm`, both
   * hands on the helmet, `curl`) and off his own clock, so no two men match, and a scripted scene fades it out.
   */
  private stepDread(dt: number): void {
    const p = this.posture.live, d = this.dread;
    d.on = damp(d.on, this.posture.scriptedPose ? 0 : 1, 12, dt);
    const still = d.on * (1 - this.moveBlend);
    d.plead = p.palm * still;
    d.huddle = Math.min(p.helmL, p.helmR) * (1 - p.panic) * still * (1 - this.planBlend);
    d.dying = p.curl * d.on;
    d.bend = d.head = d.turn = d.y = d.z = d.edge = d.off = d.slip = d.draw = 0;
    d.hand.set(0, 0, 0);
    // A bang near him: his hands fly off the helmet and grab it again.
    if (this.duck > 0.5 && !d.bang) d.since = 0;
    d.bang = this.duck > (d.bang ? 0.3 : 0.5);
    d.since += dt;
    if (d.plead + d.huddle + d.dying < 0.01) return;
    const t = this.time * (0.86 + 0.28 * ((this.seed * 7.3) % 1)) + this.seed * 3;
    // Heavy breaths, no two alike: two to three seconds each, some deep, some caught short.
    const air = t * 2.6 + 0.9 * Math.sin(t * 0.7);
    const breath = (Math.sin(air) + 0.25 * Math.sin(2 * air + 0.9)) * (0.75 + 0.25 * Math.sin(t * 0.43)) * (d.plead + d.huddle * p.kneel + d.dying);
    d.bend = -0.09 * breath;
    d.head = 0.05 * breath;
    d.y = 0.007 * Math.max(0, breath);
    if (d.plead > 0.01) {
      // Pushes him off with the open hand, twice, draws it in, sneaks a look past it, and turns away again.
      const u = t % 5.2;
      const shrink = Math.max(this.duck, this.near * 0.8);
      const wave = swell(u, 0.05, 0.4, 2.2, 0.4) * (1 - this.duck);
      const back = Math.max(swell(u, 2.4, 0.35, 3.7, 0.8), this.duck);
      const peek = swell(u, 2.95, 0.35, 4.2, 0.3) * (1 - this.duck);
      const push = Math.sin(u * 5.4) * wave;
      d.hand.set(-0.12 * push, 0.1 * wave + 0.1 * back + 0.16 * shrink, 0.1 * wave + 0.17 * push - 0.5 * back).multiplyScalar(d.plead);
      d.turn = (0.95 * peek - 0.2 * back * (1 - peek)) * d.plead;
      d.head += (0.22 * shrink - 0.3 * peek) * d.plead;
      d.bend += (0.42 * shrink + 0.22 * back - 0.1 * wave) * d.plead;
      d.edge = -0.05 * shrink * d.plead;
    }
    if (d.huddle > 0.01) {
      // Rocks on his heels and sobs: a run of catches in the shoulders, then one long breath in.
      const u = t % 3.9, w = d.huddle * (1 - 0.35 * p.kneel);
      const rock = Math.sin(t * 4.1) * (0.8 + 0.2 * Math.sin(t * 0.9)) * (1 - p.kneel);
      const sob = (1 - p.kneel) * swell(u, 0.2, 0.3, 2.3, 0.3) * Math.max(0, Math.sin(u * 17));
      const gasp = swell(u, 2.7, 0.3, 3.2, 0.5);
      d.bend += (0.19 * rock + 0.13 * sob - 0.24 * gasp + 0.12 * this.duck) * w;
      d.head += (0.06 * rock + 0.2 * sob - 0.16 * gasp) * w;
      d.y += (0.01 * sob + 0.014 * gasp) * w;
      d.z += 0.026 * rock * w;
      d.sob = sob * w;
      d.off = Math.max(swell(d.since, 0, 0.09, 0.17, 0.13), 0.7 * swell(u, 3.35, 0.12, 3.5, 0.14)) * d.huddle;
    } else d.sob = 0;
    if (d.dying > 0.01) {
      // One knee drawn slowly up and let go; the hand slides off the wound, lies there, and gropes its way back.
      d.draw = swell(t % 6.7, 0.3, 2.2, 3.1, 1.7);
      d.slip = swell((t + 2.9) % 5.9, 0.4, 0.5, 2.1, 1.5) * d.dying;
      d.bend += (0.3 * d.draw - 0.3 * d.slip) * d.dying;
      d.head += (0.35 * d.slip - 0.6 * swell(t % 8.3, 4.4, 1.1, 5.8, 1.2)) * d.dying;
    }
  }

  /**
   * What keeps a fighting man from being a statue with a gun. His weight goes from foot to foot, he breathes, the gun wanders
   * and is brought back, his head goes looking and the gun comes after it, and his trunk trails his feet when they start, stop,
   * turn, kneel or rise. All on his own clock; fear has its own (`stepDread`), and a scripted scene fades it out.
   */
  private stepLife(dt: number): void {
    const p = this.posture.live, l = this.life, lag = this.lag;
    const afraid = Math.max(p.panic, p.palm, p.curl, Math.min(p.helmL, p.helmR));
    l.on = damp(l.on, this.armedMan && this.grip && !this.posture.scriptedPose ? 1 - clamp(afraid) : 0, 8, dt);
    l.quiet += dt;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const fwd = this.vel.x * s + this.vel.z * c, side = this.vel.x * c - this.vel.z * s;
    if (l.on < 0.01) {
      l.on = l.shift = l.sink = l.footL = l.footR = l.bend = l.twist = l.look = l.trail = l.pitch = l.yaw = 0;
      if (lag.active) lag.clear();
    } else {
      const kneel = clamp(this.posture.drop * 5), hold = l.on * (1 - this.moveBlend);
      lag.kick(-1.2 * clamp(side - l.side, -0.6, 0.6) * l.on, 9 * Math.min(0.05, Math.abs(this.posture.drop - l.drop)) * l.on, -1.2 * clamp(fwd - l.fwd, -0.6, 0.6) * l.on);
      lag.step(dt);
      const t = this.time * (0.86 + 0.28 * ((this.seed * 7.3) % 1)) + this.seed * 3;
      // Braced behind a burst; loose again once it is out.
      const loose = clamp((l.quiet - 0.15) / 0.8);
      l.shift = Math.tanh(2.4 * (Math.sin(t * 1.15) + 0.5 * Math.sin(t * 2.7 + 1.3))) * (0.45 + 0.55 * loose) * (1 - 0.5 * kneel) * hold;
      // On one knee, his weight going over would press that knee through the floor.
      l.sink = (0.014 + 0.016 * noise1(t * 0.9 + 20)) * (1 - kneel) * hold - 0.013 * kneel * Math.abs(l.shift);
      // Standing his ground he does not stand on one spot: first one foot is set again, then the other.
      if (loose > 0.4) {
        const free = hold > 0.9 && kneel < 0.2 ? 0.045 : 0;
        l.footL = Math.sin(t * 0.8) > 0 ? free : -free;
        l.footR = Math.sin(t * 0.8 + 1.9) > 0 ? free : -free;
      }
      const breath = Math.sin(t * (2.1 + 0.9 * this.hurtW)) * (1 - 0.7 * clamp(p.breath)) * l.on;
      const u = t % 5.9;
      const look = (0.75 * swell(u, 0.8, 0.22, 1.7, 0.3) - 0.65 * swell(u, 2.9, 0.22, 3.6, 0.3)) * clamp((l.quiet - 0.7) / 0.5) * (1 - 0.35 * this.upW) * l.on;
      l.look = damp(l.look, look, 14, dt);
      l.trail = damp(l.trail, look, 3.5, dt);
      const wander = loose * (1 + 0.9 * (1 - this.upW)) * l.on;
      l.pitch = 0.045 * noise1(t * 1.1) * wander + 0.024 * breath - 0.25 * lag.z;
      l.yaw = 0.06 * noise1(t * 0.8 + 40) * wander + 0.3 * l.trail;
      l.bend = -0.055 * breath + lag.y + lag.z;
      l.twist = 0.22 * l.trail - clamp(this.yawRate * 0.075, -0.3, 0.3) * l.on;
    }
    l.fwd = fwd;
    l.side = side;
    l.drop = this.posture.drop;
  }

  private cycleTime(): number {
    // Longer legs swing slower, as a pendulum does.
    const scale = Math.sqrt(0.9 / this.legLength);
    let f = (0.82 + 0.17 * Math.min(this.speed, 12)) * scale * this.style.cadence;
    // Gun up he takes short quick steps, shorter still going sideways or back; in blind panic he keeps no time at all.
    f *= 1 + this.glideW * (0.42 + 0.3 * Math.abs(this.moveX) + (this.moveZ < 0 ? 0.12 : 0));
    const panic = this.posture.live.panic;
    f *= 1 - 0.22 * Math.abs(this.posture.live.limp);
    if (panic > 0.01) f *= 1 + panic * (0.12 + 0.2 * noise1(this.time * 1.9 + this.seed));
    return 1 / (f * lerp(1, REEL.cadence, clamp(this.reel * 4)));
  }

  private cancelBalanceStep(): void {
    if (this.catchDelay > 0) this.catchSide = this.hitStep = 0;
    this.catchDelay = this.catchHold = 0;
    this.counterstep?.clear();
  }

  /** Resolve in the animator's frame. Retain the original impulse as the
   * fallback if physical tracking stops or the displacement is small. */
  private catchTarget(f: Foot, recovery?: Counterstep): void {
    if (recovery) recovery.target(_catchAim, this.catchStep.x, this.catchStep.y, balanceTraits(this.root).skill);
    else if (this.catchSide) _catchAim.copy(this.catchStep);
    else _catchAim.set(0, this.stepAside);
    const yaw = this.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
    this.homeFoot(f, vA);
    vA.x += (c * _catchAim.x + s * _catchAim.y) * this.L;
    vA.z += (c * _catchAim.y - s * _catchAim.x) * this.L;
  }

  /** One early correction, bounded by the remaining swing time. Rebase
   * the start of the smoothstep so the boot stays at its current point. */
  private steerCatch(recovery: Counterstep): void {
    const f = this.feet[recovery.lead > 0 ? 0 : 1]!;
    if (f.planted || f.t < 0.15 || f.t > 0.56 || recovery.redirected || recovery.used || recovery.urgency < 0.18) return;
    this.catchTarget(f, recovery);
    const distance = Math.hypot(vA.x - f.to.x, vA.z - f.to.z);
    if (distance < 0.026 * this.L) return;
    recovery.redirected = true;
    vA.lerpVectors(f.to, vA, Math.min(1, (1 - f.t) * f.dur * 0.88 / distance));
    const y = this.stepSupport && Recovery.feet
      ? soleHeight(vA.x, vA.z, this.L, this.yaw, this.frame.y, f.side, this.stepSupport)
      : this.groundAt?.(vA.x, this.frame.y + 1, vA.z) ?? this.frame.y;
    if (!(Math.abs(y - f.ground) < this.L * 0.025)) return;
    vA.y = y + this.ankleY;
    const u = smooth(f.t);
    f.from.addScaledVector(vB.subVectors(vA, f.to), -u / (1 - u));
    f.to.copy(vA);
    f.ground = y;
  }

  private stepGait(dt: number, lod: number, hitDt: number): void {
    const recovery = this.counterstep;
    // A shove can carry the owner's position through the walk threshold
    // while the AI is still standing. A commanded stride takes over as usual.
    const carried = recovery?.lead && (recovery.tracking || recovery.age === 0) &&
      this.speedIn < 0.2 && this.speed <= 1.05 && !this.treadmill;
    // Nor does a hit that pushes a soldier who kneels, squats or cowers walk him off: he slides, sets his feet again and stays down.
    const pushed = this.armedMan && this.posture.drop > LOW && !this.posture.scriptedPose && this.speedIn < 0.2 && !this.treadmill;
    const moving = !carried && !pushed && this.speed > 0.25 * Math.sqrt(this.L / 1.85);
    const norm = this.speed / Math.sqrt(9.8 * this.legLength);
    const run = clamp((norm - 0.65) / 0.5) * (1 - this.weight * 0.6) * (1 - 0.8 * this.glideW);
    this.runBlend = damp(this.runBlend, run, 6, dt);
    this.moveBlend = damp(this.moveBlend, moving ? 1 : 0, 7, dt);
    const T = this.cycleTime();
    const duty = lerp(0.62, 0.27, this.runBlend);
    this.stride = this.speed * T;
    // Off the bad leg as fast as he can be, and slow over the good one: the whole of a limp is in that.
    const lame = this.posture.live.limp;
    let pace = dt;
    if (moving && lame) {
      const psi = (this.phase + this.feet[lame > 0 ? 0 : 1]!.phaseOffset) % 1;
      pace *= 1 + Math.abs(lame) * (psi < duty * 0.85 ? HurtShape.hurry : -HurtShape.hurry * 0.4);
    }
    if (moving) this.phase = (this.phase + pace / T) % 1;

    if (moving || this.airborne || this.action) {
      this.cancelBalanceStep();
      this.catchSide = 0;
    } else if (this.catchDelay > 0 && (this.posture.scriptedPose || this.mover?.clip)) {
      this.cancelBalanceStep();
    }
    if (this.airborne) {
      this.stepAirborne(dt);
      return;
    }
    let catching: Foot | null = null;
    const balanced = this.catchDelay > 0;
    let duration = 0.16;
    let predictive = false;
    if (recovery?.lead && !lod && hitDt > 0 && !this.balancePlant && this.canBraceCollision()) {
      recovery.aim(this.yaw);
      if (balanced && recovery.urgency > 0) {
        const traits = balanceTraits(this.root);
        predictive = true;
        const delay = (0.056 - 0.024 * recovery.urgency) * traits.latency;
        this.catchDelay = Math.max(0, delay - recovery.age);
        if (this.catchDelay <= hitDt) this.catchSide = recovery.selectLead(traits.side);
        duration = (0.16 - 0.023 * recovery.urgency) / traits.skill;
      } else if (!balanced && this.catchHold > 0) this.steerCatch(recovery);
    }
    if (balanced) this.catchDelay = Math.max(0, this.catchDelay - hitDt);
    if (this.catchHold > 0) this.catchHold = Math.max(0, this.catchHold - hitDt);
    if ((this.stepAside !== 0 || (this.catchSide !== 0 && hitDt > 0 && this.catchDelay === 0)) && !moving) {
      const lead = this.feet[(this.catchSide || -this.meleeFlip) > 0 ? 0 : 1]!;
      if (lead.planted) {
        if (this.catchSide) catching = lead;
        const yaw = this.yaw;
        this.catchTarget(lead, predictive ? recovery : undefined);
        // A corrective step is optional. Decline a missing floor, an obstacle
        // or a large drop instead of pinning the ankle at an unreachable height.
        // The navigation mesh can outlive a broken tread or miss a moving one.
        // Use the same current support query as the trailing step where available.
        let floor: number | undefined;
        if (balanced && lod <= 1) {
          if (Recovery.feet && this.stepSupport && lod === 0) {
            floor = predictive ? soleHeight(vA.x, vA.z, this.L, yaw, this.frame.y, lead.side, this.stepSupport)
              : this.stepSupport(vA.x, this.frame.y, vA.z);
          } else floor = this.groundAt?.(vA.x, this.frame.y + 1, vA.z);
        }
        if (floor === undefined || (Number.isFinite(floor) && Math.abs(floor - this.frame.y) < 0.10 * this.L)) {
          this.liftTo(lead, vA, (balanced ? duration : 0.2) * Math.sqrt(this.L / 1.85), lod, floor);
          if (balanced) this.catchHold = lead.dur + 0.16;
        }
      }
      if (balanced && !this.catchHold) this.counterstep?.clear();
      this.stepAside = this.catchSide = 0;
    }
    if (recovery?.lead) {
      if (lod || !this.toeRoll || this.reel > 0 || this.balancePlant || !this.canBraceCollision()) recovery.clear();
      else if (hitDt > 0) {
        recovery.step(hitDt, this.feet[0]!.planted && this.feet[1]!.planted);
        if (recovery.retry && !moving && this.stepSupport) {
          const front = this.feet[recovery.lead > 0 ? 0 : 1]!;
          const rear = this.feet[recovery.lead > 0 ? 1 : 0]!;
          this.homeFoot(front, vA);
          const y = recovery.replant(vA, rear.pos, this.L, this.yaw, this.frame.y, this.stepSupport);
          if (Number.isFinite(y)) {
            this.liftTo(front, vA, 0.19 * Math.sqrt(this.L / 1.85), lod, y);
            front.returnDelay = 0;
            this.catchHold = front.dur + 0.14;
            catching = front;
          }
        } else if (recovery.ready) {
          const rear = this.feet[recovery.lead > 0 ? 1 : 0]!;
          this.homeFoot(rear, vA);
          const y = recovery.choose(vA, this.L, this.yaw, this.frame.y, this.stepSupport);
          if (Number.isFinite(y)) {
            this.liftTo(rear, vA, 0.182*Math.sqrt(this.L/1.85), lod, y);
            this.catchHold = rear.dur + 0.12;
            catching = rear;
          }
        }
      }
    }
    for (const f of this.feet) {
      const psi = (this.phase + f.phaseOffset) % 1;
      if (moving) {
        // Crossing the stance fraction lifts the foot, however the phase got there.
        const crossed = f.lastPsi < duty && psi >= duty;
        if (f.planted && (crossed || (psi >= duty && psi - duty < 0.3 && this.footStretch(f) > 0.9))) {
          this.lift(f, (1 - duty) * T, duty, T, lod);
        }
      } else if (f.planted) {
        this.homeFoot(f, vA);
        const off = Math.hypot(vA.x - f.pos.x, vA.z - f.pos.z);
        const other = this.feet[f.side > 0 ? 1 : 0]!;
        const yawErr = Math.abs(wrap(this.yaw - f.yaw));
        const busy = this.catchHold > 0 || (this.action !== null && this.action.t < 0.8);
        if (!busy && other.planted && (off > this.L * 0.075 || yawErr > 0.5) && off >= this.homeOffset(other)) {
          let y: number | undefined;
          if (f.returnDelay >= 0 && this.stepSupport && lod === 0) {
            // Avoid stepping straight back over the same edge. Recheck only while idle.
            f.returnDelay = Math.max(0, f.returnDelay - dt);
            if (f.returnDelay > 0) continue;
            y = soleHeight(vA.x, vA.z, this.L, this.yaw, this.frame.y, f.side, this.stepSupport);
            if (!Number.isFinite(y)) {
              f.returnDelay = 0.23;
              continue;
            }
          }
          this.liftTo(f, vA, 0.3 * Math.sqrt(this.L / 1.85) * (1 + this.weight * 0.6), lod, y);
        }
      }
      f.lastPsi = psi;
      this.stepFoot(f, f === catching ? hitDt : pace, T, duty);
    }
  }

  /** Feet leave the ground plan entirely: tucked under the body, one leading, ready to catch the landing. */
  private stepAirborne(dt: number): void {
    const yaw = this.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const f of this.feet) {
      this.homeFoot(f, vA);
      const lead = f.side * 0.1 * this.L;
      vA.x += fx * lead;
      vA.z += fz * lead;
      vA.y += (0.2 + f.side * 0.05) * this.L;
      f.pos.x = damp(f.pos.x, vA.x, 14, dt);
      f.pos.y = damp(f.pos.y, vA.y, 14, dt);
      f.pos.z = damp(f.pos.z, vA.z, 14, dt);
      f.yaw = yaw;
      f.pitch = 0.45;
      f.roll = 0;
      f.planted = false;
      f.t = 1;
      f.dur = 0.1;
      // Touchdown just below, resolved by stepFoot once the character reports it has landed.
      f.to.set(f.pos.x, this.frame.y + this.ankleY, f.pos.z);
      f.from.copy(f.pos);
    }
  }

  private homeOffset(f: Foot): number {
    this.homeFoot(f, vB);
    return Math.hypot(vB.x - f.pos.x, vB.z - f.pos.z);
  }

  private footStretch(f: Foot): number {
    const d = Math.hypot(f.pos.x - this.frame.x, f.pos.z - this.frame.z);
    return d / (this.legLength * 0.95);
  }

  private lift(f: Foot, swing: number, duty: number, T: number, lod: number): void {
    // Landing spot: where the body will be at touchdown, plus part of a stance ahead of it. Under half,
    // because feet land close under the hips and spend the longer part of a stance pushing behind them.
    const lead = swing + duty * T * LAND_LEAD;
    this.homeFoot(f, vA);
    vA.addScaledVector(this.vel, lead);
    this.liftTo(f, vA, swing, lod);
  }

  private liftTo(f: Foot, to: THREE.Vector3, dur: number, lod: number, floor?: number): void {
    f.planted = false;
    f.returnDelay = -1;
    this.footing?.swing(f.side).begin();
    f.from.copy(f.pos);
    f.to.copy(to);
    f.fromYaw = f.yaw;
    f.liftPitch = f.roll;
    f.t = 0;
    f.dur = Math.max(0.05, dur);
    f.ground = floor ?? (lod <= 1 ? this.groundHeight(to.x, this.frame.y, to.z) : this.frame.y);
    f.to.y = f.ground + this.ankleY;
  }

  /** Redirect an available foot without restarting its arc or advancing
   * gait phase. Reject an unsupported landing before spending the swing. */
  private redirect(f: Foot, offset: SwingOffset, aim: THREE.Vector3): void {
    const yaw = this.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
    const vx = this.vel.x / this.speed, vz = this.vel.z / this.speed;
    const foot = this.footing!;
    const support = Gore9.step && this.stepSupport;
    if (support && !offset.due(f.t, f.dur, foot.serial, aim.x, aim.z, yaw, this.L)) return;
    const loaded = foot.reach(f.side, vx * c - vz * s, vx * s + vz * c, _reach);
    if (!loaded && !offset.tried) return;
    if (!loaded) _reach.x = _reach.z = _reach.lift = 0;
    offset.tried = true;
    const scale = smooth(clamp(((1 - f.t) * f.dur - 0.04) / 0.1));
    if (scale === 0) return;
    const x = (c * _reach.x + s * _reach.z) * this.L * scale;
    const z = (c * _reach.z - s * _reach.x) * this.L * scale;
    if (support) {
      offset.plan(support, f.t, f.dur, foot.serial, this.L, aim.x, f.ground, aim.z, yaw, x, z, _reach.lift * scale);
      return;
    }
    const floor = this.groundAt?.(aim.x + x, this.frame.y + 1, aim.z + z);
    if (floor !== undefined && (!Number.isFinite(floor) || Math.abs(floor - f.ground) > 0.035)) return;
    offset.redirect(f.t, x, z, _reach.lift * scale);
  }

  private stepFoot(f: Foot, dt: number, T: number, duty: number): void {
    if (f.planted) {
      // Toe roll in late stance: the heel comes up as the body passes over.
      if (this.moveBlend > 0.3 && this.toeRoll) {
        const psi = (this.phase + f.phaseOffset) % 1;
        const u = clamp((psi / duty - 0.55) / 0.45);
        f.roll = damp(f.roll, u * u * lerp(0.55, 0.9, this.runBlend) * (1 - 0.45 * this.glideW), 30, dt);
      } else f.roll = damp(f.roll, 0, 12, dt);
      return;
    }
    f.t = Math.min(1, f.t + dt / f.dur);
    const s = f.t;
    const offset = this.footing?.swing(f.side);
    // Re-aim mid-swing so a turn or a sudden stop still lands in the right place.
    if (this.moveBlend > 0.5) {
      this.homeFoot(f, vA);
      vA.addScaledVector(this.vel, (1 - s) * f.dur + duty * T * LAND_LEAD);
      if (offset && this.footing?.active && this.lastLod === 0 && this.speed >= 0.45 &&
          ((!offset.tried && s < 0.67) || (offset.checks && s < 0.84))) {
        this.redirect(f, offset, vA);
      }
      f.to.x = damp(f.to.x, vA.x, 14, dt);
      f.to.z = damp(f.to.z, vA.z, 14, dt);
    }
    const e = smooth(s);
    const h = this.L * (lerp(0.045, 0.2, this.runBlend) + 0.012 * Math.min(this.stride, 2)) * (1 - this.weight * 0.3) * (1 - HurtShape.drag * Math.max(0, f.side * this.posture.live.limp));
    // Runners kick the heel up early in the swing; walkers just clear the ground.
    const arc = Math.pow(Math.sin(Math.PI * Math.pow(s, lerp(1, 0.7, this.runBlend))), 1.3);
    f.pos.lerpVectors(f.from, f.to, e);
    offset?.sample(s);
    f.pos.y += arc * h * (1 + (offset?.lift ?? 0));
    f.yaw = f.fromYaw + wrap(this.yaw - f.fromYaw) * e;
    // Carry the raised heel into the swing instead of dropping it to the
    // ground and snapping the ankle to the first swing key in one frame.
    const release = smooth(clamp(s / 0.24));
    // Going backwards the ball of the foot lands first, and there is no heel to strike with.
    const stride = this.glideW > 0.01 ? lerp(1, clamp(0.35 + 0.45 * this.moveZ, 0.1, 0.8), this.glideW) : 1;
    f.pitch = lerp(f.liftPitch, lerp(key(s, PITCH_STILL), key(s, PITCH_STRIDE) * stride, this.moveBlend), release);
    f.roll = f.liftPitch * (1 - release);
    if (s >= 1) {
      f.planted = true;
      f.pitch = 0;
      f.pos.copy(f.to);
      const strength = clamp(this.speed / 9 + this.weight * 0.7, 0.15, 1);
      this.landing.kick(0, -(0.1 + this.weight * 0.9 + this.runBlend * 0.3), 0);
      this.onFootstep?.(f.pos.x + (offset?.x ?? 0), f.pos.y + (offset?.y ?? 0) - this.ankleY, f.pos.z + (offset?.z ?? 0), strength);
    }
  }

  private stepHop(dt: number): void {
    const good = this.feet[0]!.limb ? this.feet[0]! : this.feet[1]!;
    const moving = this.speed > 0.2;
    this.moveBlend = damp(this.moveBlend, moving ? 1 : 0, 6, dt);
    const T = 0.62 * Math.sqrt(this.L / 1.85);
    if (moving) this.phase = (this.phase + dt / T) % 1;
    const yaw = this.yaw;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // Lunges: the surviving foot plants, the body pole-vaults past it, the foot catches up in the air.
    const flight = this.phase > 0.55;
    if (flight && good.planted) {
      good.planted = false;
      good.from.copy(good.pos);
      good.t = 0;
      good.dur = 0.45 * T;
      vA.copy(this.frame).addScaledVector(this.vel, T * 0.55);
      good.to.set(vA.x + good.hipOffset.x * 0.2 * c, this.frame.y + this.ankleY, vA.z - good.hipOffset.x * 0.2 * s);
    }
    if (!good.planted) {
      good.t = Math.min(1, good.t + dt / good.dur);
      good.pos.lerpVectors(good.from, good.to, smooth(good.t));
      good.pos.y += Math.sin(Math.PI * good.t) * this.L * 0.05;
      good.yaw = yaw;
      if (good.t >= 1) {
        good.planted = true;
        this.landing.kick(0, -1.1, 0);
        this.onFootstep?.(good.pos.x, good.pos.y - this.ankleY, good.pos.z, 0.5);
      }
    } else if (!moving) {
      this.homeFoot(good, vA);
      vA.x = lerp(vA.x, this.frame.x, 0.8);
      vA.z = lerp(vA.z, this.frame.z, 0.8);
      good.pos.x = damp(good.pos.x, vA.x, 5, dt);
      good.pos.z = damp(good.pos.z, vA.z, 5, dt);
    }
    this.hopHeight = Math.sin(Math.PI * clamp((this.phase - 0.5) / 0.5)) * this.L * 0.07 * this.moveBlend;
  }

  private stepCrawl(dt: number): void {
    this.moveBlend = damp(this.moveBlend, this.speed > 0.1 ? 1 : 0, 6, dt);
    const reach = this.L * 0.34;
    const T = clamp(reach / Math.max(this.speed, 0.35), 0.4, 1.5);
    if (this.speed > 0.1) this.crawlPhase = (this.crawlPhase + dt / T) % 1;
    for (const f of this.feet) f.planted = true;
  }

  private poseBody(): void {
    const st = this.style;
    const ph = this.phase * TAU;
    const mv = this.moveBlend;
    const run = this.runBlend;
    const L = this.L;
    const glide = this.glideW;
    const bounce = st.bounce * (1 + this.weight * 0.6) * (1 - 0.5 * glide);

    // Height drop grows with stride because the legs must reach further.
    const strideDrop = Math.min(0.14, (this.stride / L) * 0.022) * L * mv * (this.plan === 'biped' ? 1 : 0);
    const heavyDrop = this.weight * 0.018 * L * mv;
    const breathe = Math.sin(this.time * 1.7 + this.seed) * 0.0035 * L;
    let y = this.hipY * st.crouch - strideDrop - heavyDrop + breathe * (1 - mv);
    // Knees bent and the hips kept there.
    y -= glide * mv * 0.03 * L;
    const twoPhase = Math.cos(ph * 2);
    // Walks peak mid-stance, runs dip there. The phase shift swaps which.
    y += lerp(-1, 1, run) * twoPhase * L * lerp(0.012, 0.02, run) * bounce * mv;
    y += this.landing.y * 0.05 * (L / 1.85);
    y -= this.buckleW * REEL.buckleDrop * L;
    y -= this.brace.x * 0.085 * L;
    // Hurt, it stands lower. On a weak leg the hips dip while that leg carries the body, and the trunk lurches over it.
    y -= this.hurtW * HurtShape.drop * L;
    const limp = Math.abs(this.limpW);
    const heavy = Math.abs(this.posture.live.limp);
    let lurch = 0;
    if (limp > 0.01 && this.plan === 'biped') {
      const weak = this.feet[this.limpW > 0 ? 0 : 1]!;
      const duty = lerp(0.62, 0.27, run);
      const psi = (this.phase + weak.phaseOffset) % 1;
      lurch = limp * (psi < duty ? Math.sin(Math.PI * (psi / duty)) : 0) * mv;
      y -= lurch * (HurtShape.limpDip + HurtShape.heavyDip * heavy) * L;
    }

    let swayX = 0, x = 0, z = 0;
    if (this.plan === 'biped') swayX = Math.sin(ph) * L * lerp(0.018, 0.008, run) * bounce * mv;
    x += swayX;
    // Standing, the weight rests on the good leg.
    if (limp > 0.01 && this.plan === 'biped') x -= Math.sign(this.limpW) * limp * (HurtShape.limpRest + HurtShape.heavyRest * heavy) * L * (1 - mv);
    z += this.leanFwd * L * 0.08;
    if (this.plan === 'hop') {
      const good = this.feet[0]!.limb ? 1 : -1;
      x += good * L * 0.05 * this.hopBlend;
      y = lerp(y, this.hipY * st.crouch * 0.96 + this.hopHeight, this.hopBlend);
    }
    if (this.plan === 'crawl' || this.plan === 'writhe') {
      // Hauling a dead leg he comes on in pulls.
      const surge = Math.sin(this.crawlPhase * TAU) * (0.018 + 0.03 * heavy) * L * this.moveBlend;
      y = lerp(y, L * 0.105, this.planBlend);
      z = lerp(z, -L * 0.2 + surge, this.planBlend);
    }
    const act = this.action;
    let actYaw = 0;
    if (act && this.plan === 'biped') {
      // The legs sell an action: the hips load before a strike, drive through it, and sink into a landing.
      const t = act.t;
      switch (act.kind) {
        case 'attackMelee':
          y -= key(t, C.attackMelee1) * L;
          z += key(t, C.attackMelee2) * L;
          actYaw = act.flip * key(t, C.attackMelee3);
          break;
        case 'attackHeavy':
          // Long-armed creatures start in a deep crouch. Leave the trailing
          // knee room as the pelvis lunges past the planted foot.
          y -= key(t, C.attackHeavy1) * L * clamp((st.crouch - 0.53) / 0.37);
          z += key(t, C.attackHeavy2) * L;
          break;
        case 'throw':
          y -= key(t, C.throw1) * L;
          z += key(t, C.throw2) * L;
          actYaw = key(t, C.throw3);
          break;
        case 'leap':
          y -= key(t, C.leap1) * L;
          z += key(t, C.leap2) * L;
          break;
        case 'land':
          y -= key(t, C.land1) * L * Math.min(1, st.crouch / 0.84);
          break;
        case 'roar':
          y -= key(t, C.roar1) * L;
          z += key(t, C.roar2) * L;
          break;
        case 'stagger':
          y -= key(t, C.stagger1) * L;
          z += key(t, C.stagger2) * L;
          x += key(t, C.stagger3) * L;
          break;
        case 'block':
          y -= key(t, C.block1) * L;
          break;
        case 'deathStumble':
          y -= key(t, C.deathStumble1) * L * Math.min(1, st.crouch / 0.9);
          if (act.fall) {
            const load = smooth(clamp(t / 0.34)) * L;
            x += act.fall.side * load * 0.058;
            y -= act.fall.sink * load;
            z += act.fall.forward * load * 0.036;
            actYaw += act.fall.turn * 0.35 * smooth(clamp(t / 0.43));
          } else z += Math.sin(this.time * 5) * 0.03 * L;
          break;
        default:
          break;
      }
    }
    const dazed = this.dazeW * DAZE_SWAY;
    const sway = Math.sin(this.time * 1.9 + this.seed);
    x += this.posture.sway * L + sway * dazed * 0.25 * L;
    // Nobody walks on his knees: ordered to move out of a kneel, he comes up into a crouch as his feet start to go.
    y -= this.posture.drop * (this.tacW > 0 ? 1 - 0.62 * this.tacW * mv * this.posture.live.brace : 1) * L;
    z += this.posture.shift * L;
    // Hard breathing and shaking (postures `breath`, `quake`) reach the hips too: a man down on his knees, heaving and
    // shaking, has no part of his trunk that holds still.
    y += this.posture.heave * BREATH_LIFT * L + this.posture.shiver(1) * 0.1 * L - this.fourSink * L * this.posture.fours + 0.02 * this.posture.live.curl * L;
    x += this.posture.shiver(0) * 0.12 * L;
    y += (this.dread.y - this.life.sink) * L;
    x += (0.04 * this.life.shift + 0.1 * this.lag.x) * L * (1 - this.planBlend);
    z += 0.1 * this.lag.z * L * (1 - this.planBlend);
    z += (this.dread.z + this.dread.edge) * L;
    z += this.posture.shiver(6) * 0.1 * L;
    // A hit shifts the hips over planted feet. On the floor there is nothing under them to sink into.
    const load = this.wave?.load;
    if (load?.active) {
      const share = (1 - this.planBlend) * L * (1 - 0.55 * mv);
      x += load.x * share;
      y += load.y * share;
      z += load.z * share;
    }
    const chain = this.chain;
    if (chain?.active) {
      // A low contact compresses over the loaded leg first. A higher one
      // arrives from above and puts the weight over the opposite foot.
      const { hips, down } = chain;
      const share = L * (1 - 0.55 * mv);
      x += (0.009 * hips.side - 0.014 * down.side) * share;
      y -= Math.min(0.023, 0.019 * hips.pressure + 0.022 * down.pressure) * share;
      z += (0.009 * hips.forward + 0.017 * down.forward) * share;
    }
    const plant = this.balancePlant;
    if (plant?.wall) {
      const { towardX, towardZ, push } = plant.wall;
      const lean = (0.014 * plant.load - 0.035 * push) * L;
      x += towardX * lean;
      z += towardZ * lean;
      y -= 0.031 * plant.load * L;
    } else if (plant) {
      x += plant.side * plant.load * L * 0.013;
      y -= plant.load * L * 0.034;
    }
    const recovery = this.counterstep;
    if (recovery?.lead) {
      x += recovery.shift * L;
      y -= recovery.sink * L;
    }
    const hh = this.hitHips;
    const footing = this.footing;
    if (footing?.active) {
      x += (footing.shift + 0.13*footing.lean) * L;
      z += 0.12*footing.pitch*L;
      y -= footing.drop * L;
    }
    this.pelvisPos.set(x + this.pelvis.x * 0.08 * L + hh.x * L, y + this.pelvis.y * 0.05 * L + hh.y * L * (1 - this.planBlend) * (1 - 0.8 * this.life.on * clamp(this.posture.drop * 5)), z + this.pelvis.z * 0.08 * L + hh.z * L);

    const yawP = Math.sin(ph) * lerp(0.1, 0.2, run) * mv * bounce * 0.8;
    const rollP = Math.cos(ph) * lerp(0.05, 0.03, run) * mv * bounce;
    // On all fours the pelvis tips forward with the back (the hips flex over vertical thighs), not the spine alone.
    const pitchP = 0.035 * mv + run * 0.08 + this.leanFwd * 0.5 + this.posture.fours * FOURS_PELVIS
      + this.posture.live.sit * this.posture.live.kneel * 0.55;
    const ht = this.hitTrunk;
    qEuler(this.pelvisQ, pitchP, yawP + actYaw + ht.y * HitShape.hipsTurn + (footing?.turn ?? 0), rollP + (footing?.roll ?? 0) + this.leanSide * 0.5 - this.buckleSide * this.buckleW * REEL.buckleRoll + sway * dazed * 0.5 + ht.z * HitShape.hipsTurn + 0.09 * this.life.shift * (1 - 0.7 * clamp(this.posture.drop * 5))
      - Math.sign(this.limpW) * lurch * (HurtShape.limpRoll + HurtShape.heavyRoll * heavy));
    if (this.planBlend > 0.001) {
      // Prone: the spine lies along the direction of travel.
      qEuler(qA, 1.42, Math.sin(this.crawlPhase * TAU) * 0.16 * this.moveBlend, Math.sin(this.crawlPhase * TAU) * 0.1 * this.moveBlend);
      // Over on his side, or on the hip under the elbow he is propped on.
      const over = (1.45 + 0.1 * Math.sin(this.time * 1.3 + this.seed) - 0.3 * this.dread.slip) * this.posture.live.curl - 0.4 * this.posture.live.prop * (this.grip && !this.armGoneR ? 1 : -1);
      if (Math.abs(over) > 0.001) qA.multiply(qEuler(qB, 0, over, 0));
      this.pelvisQ.slerp(qA, this.planBlend);
    }
    if (this.plan === 'hop') {
      const good = this.feet[0]!.limb ? 1 : -1;
      qEuler(qA, (0.16 + this.hopHeight * 0.5) * this.hopBlend, 0, -good * 0.14 * this.hopBlend);
      this.pelvisQ.multiply(qA);
    }
    const hips = this.bones[H.hips]!;
    hips.position.copy(this.pelvisPos);
    hips.quaternion.copy(this.pelvisQ);
  }

  private poseUpperBody(dt: number, lod: number): void {
    const st = this.style;
    const ph = this.phase * TAU;
    const mv = this.moveBlend;
    const run = this.runBlend;
    const a = this.action;
    const at = a?.t ?? 0;

    let twist = -Math.sin(ph) * lerp(0.14, 0.34, run) * mv;
    let bend = st.hunch + this.leanFwd * 0.9 + run * 0.1 * mv;
    let roll = this.leanSide * 0.6 + Math.cos(ph) * 0.03 * mv;
    let headPitch = this.posture.head;
    let headYaw = 0;
    let headRoll = 0;
    const selfT = this.posture.selfClock;
    // Behind an aimed gun the trunk is a platform: the legs work under it and it stays on the target.
    const still = 1 - 0.55 * this.glideW;
    if (this.glideW > 0) {
      twist *= still;
      roll -= Math.cos(ph) * 0.03 * mv * (1 - still);
    }
    const panic = this.posture.live.panic;
    if (panic > 0.01) {
      // Ahead of his own feet, thrown about by them, and looking back.
      bend += 0.12 * panic * mv;
      twist += (Math.sin(ph) * -0.12 + this.glance * 0.42) * panic;
      roll += noise1(this.time * 2.6 + this.seed) * 0.12 * panic * mv;
      headYaw += this.glance * 0.95 * panic;
      headPitch += noise1(this.time * 3.1 + this.seed * 2) * 0.08 * panic;
    }
    if (selfT >= 0) {
      // A cornered man's end (selfShot.ts): eyes on the gun, then the head turned and tilted away from it, shaking.
      const p = selfPose(selfT, _self);
      const shiver = Math.sin(this.time * 19.3 + this.seed) * 0.02 * p.shake;
      headPitch += p.nod * p.w + shiver;
      headYaw += p.turn * p.w;
      headRoll += p.tilt * p.w + shiver * 0.5;
    }
    bend += this.posture.bend + this.hurtW * HurtShape.bend + this.brace.x;
    roll += this.posture.roll + this.brace.z;
    twist += this.brace.y + (this.counterstep?.twist ?? 0);
    // Counter-steer the shoulder girdle before solving gaze and both grips.
    if (this.footing?.active) {
      roll -= this.footing.roll * 0.83 - this.footing.lean;
      bend -= this.footing.pitch;
      twist -= this.footing.turn * 0.82;
    }
    const support = this.balancePlant;
    if (support?.wall) {
      // Shoulder takes the load first. As the elbow opens, turn away over the planted feet.
      const { towardX, towardZ, push } = support.wall;
      const lean = 0.065 * support.blend + 0.135 * support.load - 0.16 * push;
      roll -= towardX * lean;
      bend += towardZ * lean * 0.65;
      twist -= support.side * (0.16 * support.blend + 0.07 * support.load - 0.24 * push);
      headPitch += 0.12 * support.load;
      headRoll += towardX * 0.1 * support.load;
    } else if (support) {
      bend += 0.13 * support.blend + 0.12 * support.load;
      roll -= support.side * (0.14 * support.blend + 0.12 * support.load);
      twist -= support.side * 0.13 * support.blend;
    }
    headPitch += this.brace.x * 0.6;
    const wave = this.wave?.shoulder;
    if (wave?.active) {
      const up = 1 - this.planBlend;
      bend += wave.x * up;
      twist += wave.y * up;
      roll += wave.z * up;
      // The eyes lag the turn, but the protective curl below still brings the chin in.
      headYaw -= wave.y * 0.74 * up;
      headRoll -= wave.z * 0.34 * up;
    }
    const { snap, settle } = this.follow;
    if (snap.active || settle.active) {
      const upright = 1 - this.planBlend;
      const tuck = Math.max(0, settle.x - 0.62 * snap.x);
      bend += (snap.z * 0.18 + settle.z * 0.126) * upright;
      twist += (snap.y * 0.106 - settle.y * 0.048) * upright;
      roll -= (snap.y * 0.081 - settle.y * 0.036) * upright;
      headPitch += (0.18 * tuck - 0.078 * snap.z) * upright;
      headYaw -= (0.155 * snap.y - 0.057 * settle.y) * upright;
    }
    // Breathing in lifts the back (on all fours, the shoulders rise over the planted hands); the shake runs up the trunk.
    const heave = this.posture.heave;
    bend += -heave * BREATH_BEND + this.posture.shiver(2) * 0.5 + this.fourFit * this.posture.fours;
    roll += this.posture.shiver(3);
    twist += this.posture.shiver(4) * 0.6;
    headPitch += this.posture.shiver(5) * 1.4 + heave * 0.05;
    bend += this.dread.bend + this.life.bend;
    twist += this.life.twist;
    roll -= 0.135 * this.life.shift + 0.7 * this.lag.x;
    headYaw += this.life.look - this.life.twist * 0.6;
    headPitch += this.dread.head;
    headYaw += this.posture.turn + this.dread.turn;
    twist += this.posture.live.twist;
    headYaw -= this.posture.live.twist * 0.5;
    headPitch += this.hurtW * HurtShape.head;
    if (this.dazeW > 0.01) {
      // Head down and rolling, with the body a beat behind it; stay upright while shield stance is kicked wide open.
      const open = 1 - this.shieldBreakW;
      bend += 0.22 * this.dazeW * open;
      roll += Math.sin(this.time * 1.9 + this.seed + 0.7) * DAZE_SWAY * this.dazeW;
      headPitch += (0.28 * open + 0.14 * Math.sin(this.time * 2.7)) * this.dazeW;
      headYaw += Math.sin(this.time * 1.3 + this.seed) * 0.3 * this.dazeW;
      // Every couple of seconds he tries to shake it off.
      const u = (this.time + this.seed) % 2.3;
      if (u < 0.55) headYaw += Math.sin(u * 23) * Math.sin((u / 0.55) * Math.PI) * 0.38 * this.posture.live.woozy;
    }
    if (this.shieldBreakW > 0.01) {
      const sb = this.shieldBreakW;
      // Kicked wide open: left shield shoulder twisted back, torso staggered upright/back, chest & head exposed.
      twist += 0.56 * sb;
      bend -= 0.24 * sb;
      roll -= 0.12 * sb;
      headPitch -= 0.22 * sb;
    }
    if (this.clutchLow) {
      bend += CLUTCH_BEND * this.clutchW;
      roll += this.clutchHand * CLUTCH_ROLL * this.clutchW;
      headPitch -= CLUTCH_BEND * 0.4 * this.clutchW;
    }

    const aimW = this.grip !== null && !this.armGoneR ? 1 : 0;
    // A man down on his hands does not turn his trunk or lift his head to where he aims: on all fours it fades out (his
    // aim still swung his shoulders 30 cm sideways in the game, off his planted palms).
    const aimOn = 1 - this.posture.fours;
    // Lead with the support shoulder so a two-handed reach runs forward of the ribs.
    // Ease back to square when letting go. The head and the prop keep their heading.
    const twoHands = this.grip?.foregrip && !this.armGoneL && !this.armGoneR;
    const lead = twoHands ? this.posture.carryWeight * (1 - this.planBlend) : 0;
    this.carryReach = damp(this.carryReach, lead, 14, dt);
    twist -= this.carryTurn;
    headYaw += this.carryTurn * 0.5;
    twist += this.aimYaw * 0.6 * aimOn;
    bend += -this.aimPitch * 0.3 * aimW * aimOn;
    headYaw += this.aimYaw * 0.4 * aimOn;
    headPitch += -this.aimPitch * 0.6 * aimOn;
    // The neck leads. Let the chest follow a little, leaving hand placement to the usual IK.
    if (selfT < 0) {
      headYaw += this.lookYaw * 0.85 * aimOn;
      twist += this.lookYaw * 0.15 * aimOn;
      headRoll += this.lookTilt * aimOn;
      headPitch += (this.lookPitch + this.duck * 0.18) * aimOn;
      bend += this.duck * 0.22 * aimOn - this.posture.recoil * 0.45;
      // Cowering, every shot near him goes right through him.
      roll += this.duck * 0.16 * this.posture.live.lay * (this.seed % 2 < 1 ? 1 : -1);
    }

    if (this.upW > 0.001 && this.grip) {
      const cheek = this.upW * this.tacW * (1 - this.posture.live.blind) * (1 - this.posture.live.low) * this.posture.carryWeight * Math.max(0, 1 - 1.4 * Math.abs(this.life.look));
      bend += Carry.lean * cheek;
      if (this.shouldered) {
        headRoll += Carry.tilt * cheek;
        headPitch += Carry.nod * cheek;
      }
    }

    if (st.twitch > 0) {
      const tw = noise1(this.time * 7 + this.seed) * noise1(this.time * 1.3 + this.seed * 3);
      headYaw += tw * 0.5 * st.twitch;
      headPitch += noise1(this.time * 9 + this.seed * 2) * noise1(this.time * 0.9) * 0.3 * st.twitch;
    }

    if (a) {
      const f = a.flip;
      switch (a.kind) {
        case 'attackMelee':
          twist += f * key(at, C.attackMelee4);
          bend += key(at, C.attackMelee5);
          break;
        case 'attackHeavy':
          bend += key(at, C.attackHeavy3);
          twist += key(at, C.attackHeavy4);
          break;
        case 'throw':
          twist += key(at, C.throw4);
          bend += key(at, C.throw5);
          break;
        case 'leap':
          bend += key(at, C.leap3);
          break;
        case 'land':
          bend += key(at, C.land2);
          break;
        case 'roar':
          bend += key(at, C.roar3);
          headPitch += key(at, C.roar4);
          break;
        case 'stagger':
          bend += key(at, C.stagger4);
          roll += key(at, C.stagger5);
          break;
        case 'deathStumble':
          bend += key(at, C.deathStumble2);
          if (a.fall) {
            const tip = smooth(clamp(at / 0.23));
            bend += a.fall.pitch * tip;
            roll -= a.fall.side * 0.39 * tip;
            twist += a.fall.turn * tip;
            headPitch += 0.21 * smooth(clamp((at - 0.08) / 0.33));
          } else roll += Math.sin(this.time * 6) * 0.25 * at;
          break;
        default:
          break;
      }
    }
    const carry = this.carry;
    if (carry) {
      const steady = carry.steady ?? 1;
      if (steady < 1) {
        twist += Math.sin(ph) * lerp(0.14, 0.34, run) * mv * (1 - steady);
        roll -= Math.cos(ph) * 0.03 * mv * (1 - steady);
      }
      bend += (carry.bend ?? 0) * (1 - this.posture.fours);
    }
    if (this.armGoneL !== this.armGoneR) roll += this.armGoneL ? 0.07 : -0.07;
    if (this.armGoneL && this.armGoneR && this.plan === 'biped') bend += 0.4;
    if (this.planBlend > 0.01) {
      // Crawling: arch the back so the head stays up off the floor.
      const { prop, curl, limp } = this.posture.live;
      bend = lerp(bend, -0.62 - 0.12 * prop + 1.2 * curl - heave * 0.05 * curl + this.dread.bend + this.life.bend, this.planBlend);
      headPitch = lerp(headPitch, -0.6 + 0.9 * curl + this.dread.head + this.hurtW * 0.6 * Math.abs(limp), this.planBlend);
    }

    const sp = this.spine, ch = this.chest, hd = this.head;
    // A hit's lean, twist and roll, shared between the two joints of the trunk; the pelvis has taken `hipsTurn` of the turn.
    const ht = this.hitTrunk, hh = this.hitHead;
    const turn = 1 - HitShape.hipsTurn;
    const spineQ = this.bones[H.spine]!.quaternion;
    const chestQ = this.bones[H.chest]!.quaternion;
    qEuler(spineQ, bend * 0.45 + sp.x * 0.5 + ht.x * 0.45, twist * 0.42 + sp.y * 0.5 + ht.y * 0.45 * turn, roll * 0.5 + sp.z * 0.5 + ht.z * 0.45 * turn);
    qEuler(chestQ, bend * 0.55 + ch.x * 0.6 + ht.x * 0.55, twist * 0.58 + ch.y * 0.6 + ht.y * 0.55 * turn, roll * 0.5 + ch.z * 0.6 + ht.z * 0.55 * turn);
    const chain = this.chain;
    if (chain?.active) {
      const { ribs, belly, up, down, chin, elbow } = chain;
      // Local rotation of the upper ribs precedes the lower back. A hit
      // from below reverses that order. No rotation is put on the root.
      spineQ.multiply(qEuler(qB, 0.105 * belly.pressure + 0.035 * down.forward,
        0.057 * down.side, -0.054 * down.side));
      chestQ.multiply(qEuler(qB, 0.052 * ribs.forward + 0.08 * up.pressure,
        chain.ribTurn + 0.078 * up.side, -0.105 * ribs.side - 0.074 * up.side));
      headPitch += 0.155 * chin.forward + 0.22 * elbow.pressure;
      headYaw += 0.15 * chin.side - 0.11 * ribs.side + 0.13 * down.side;
      headRoll -= 0.105 * chin.side;
    }

    this.chestQ.copy(this.pelvisQ).multiply(spineQ).multiply(chestQ);
    this.chestPos.copy(this.bones[H.spine]!.position).applyQuaternion(this.pelvisQ).add(this.pelvisPos);
    qA.copy(this.pelvisQ).multiply(spineQ);
    this.chestPos.add(vA.copy(this.bones[H.chest]!.position).applyQuaternion(qA));

    if (!this.headGone) {
      // Counter the torso so the eyes hold their line, then add where the character is looking.
      euler.setFromQuaternion(this.chestQ, 'YXZ');
      const gaze = st.gazeLift;
      // On all fours the neck does not lift to keep the eyes up: it carries on from the back, laid level with the floor, and
      // the head hangs from it by the posture's `head`. The chest's pitch is read off its own up (Euler angles flip as the
      // chest passes level, and turned the head half round for a frame).
      const level = this.posture.fours;
      // Hiding his face under his arms, the head goes with the back and looks at nothing.
      const up = 1 - Math.min(this.posture.live.helmL, this.posture.live.helmR);
      const keepUp = (1 - level) * up;
      const counterX = -euler.x * gaze * up, counterY = -euler.y * 0.5 * keepUp, counterZ = -euler.z * 0.6 * keepUp;
      let neckX = counterX * 0.45;
      if (level > 0.001) {
        vB.set(0, 1, 0).applyQuaternion(this.chestQ);
        neckX = lerp(neckX, this.neckLevel - Math.atan2(vB.z, vB.y), level);
      }
      const headX = counterX * 0.55 * (1 - level);
      qEuler(this.bones[H.neck]!.quaternion, neckX + hd.x * 0.4 + hh.x * 0.4, counterY * 0.4 + headYaw * 0.4 + hd.y * 0.4 + hh.y * 0.4, counterZ * 0.5 + headRoll * 0.4 + hd.z * 0.4 + hh.z * 0.4);
      qEuler(this.bones[H.head]!.quaternion, headX + headPitch + hd.x * 0.7 + hh.x * 0.6, counterY * 0.6 + headYaw * 0.6 + hd.y * 0.7 + hh.y * 0.6, counterZ * 0.5 + headRoll * 0.6 + hd.z * 0.7 + hh.z * 0.6);
    }
    this.poseArms(dt, lod);
  }

  private poseArms(dt: number, lod: number): void {
    const armed = this.grip !== null && !this.armGoneR;
    // A teammate's blade prop is mounted on the right. Generic melee alternates
    // fists, which would leave the blade behind on every other cut.
    const katana = this.stance === 'blades' && this.root.userData.weapon === 'sword'
      && !armed && !this.armGoneR && this.planBlend <= 0.5
      && (!this.action || this.action.kind === 'attackMelee' || this.action.kind === 'attackHeavy' || this.action.kind === 'block');
    if (armed) this.computeWeapon();
    else if (katana) this.computeKatana();
    // The rig has no collarbones. Let the shoulders come forward around the
    // vest with the carry, with more room for thicker sleeves and plates.
    const s = this.L / 1.85;
    const broad = clamp((this.shoulderX / s - 0.19) / 0.11);
    const shoulderRoom = s * this.carryReach;
    const chain = this.chain?.active ? this.chain : null;
    let fitErr = 0, fitN = 0;
    for (const h of this.hands) {
      if (!h.limb) continue;
      if (this.hidden(h.side > 0 ? H.upperArmL : H.upperArmR)) continue;
      const pivot = h.limb.a.position.copy(h.shoulderOffset);
      pivot.x += h.side * (0.025 + 0.035 * broad) * shoulderRoom;
      pivot.z += (h.side > 0 ? 0.06 + 0.02 * clamp(2 * broad) : 0.025 + 0.035 * clamp(2 * broad)) * shoulderRoom;
      // A hand bearing on the world retains the whole of its plant.
      const free = chain && h.side !== this.balancePlant?.side && !(h.side > 0 ? this.armGoneL : this.armGoneR);
      const give = free ? this.posture.carryWeight * (1 - this.guardW) * (1 - this.dazeW)
        * (this.clutchHand === h.side ? 1 - this.clutchW : 1) : 0;
      vA.copy(pivot).applyQuaternion(this.chestQ).add(this.chestPos);
      const shoulder = vA;
      if (katana) {
        // Blade prop +Y runs up the grip. Offset the wrists from the shared
        // hilt by the baked palm anchors (tools/bake/parts/sockets.ts).
        h.target.set(h.side * 0.022, h.side > 0 ? -0.105 : 0, -0.09)
          .applyQuaternion(this.weaponQ).add(this.weaponPos);
        h.pole.set(h.side * 0.8, -0.65, -0.42);
      } else this.armTarget(h, dt, armed, shoulder);
      // A siege shield stays where it is held while the body goes down behind it: no posture takes that hand away.
      if (!(h.side > 0 && this.shieldRot && this.carry?.shield)) this.posture.hand(h.side, h.limb.l1 + h.limb.l2, this.chestQ, shoulder, h.target, h.pole);
      if (h.side < 0) this.selfHand(h, armed);
      this.afraid(h, shoulder);
      if (this.planBlend <= 0.5) this.protect(h, armed, shoulder, katana);
      else {
        this.clutch(h);
        // Off the wound and onto the floor in front of him.
        if (this.dread.slip > 0.001 && h.side === (this.clutchW > 0.1 ? this.clutchHand : -1)) {
          vB.set(-h.side * 0.05, -0.12, 0.42).multiplyScalar(this.L / 1.85).applyQuaternion(this.chestQ).add(this.chestPos);
          vB.y = 0.045 * (this.L / 1.85);
          h.target.lerp(vB, this.dread.slip);
        }
      }
      const reaching = this.posture.carryWeight < 0.999 || (!armed && (this.action || this.posture.roll !== 0))
        || (h.side > 0 && this.reloading);
      if (reaching && !katana && this.planBlend < 0.01 && !this.posture.scriptedPose && this.posture.fours < 0.01
        && !this.shieldRot && this.clutchW < 0.01 && this.posture.selfClock < 0) {
        clearTorso(h.target, h.pole, h.shoulderOffset, this.chestPos, this.chestQ, this.L / 1.85);
      }
      const spring = h.side > 0 ? this.armLS : this.armRS;
      h.target.x += spring.x * 0.05 * this.L;
      h.target.z += spring.z * 0.05 * this.L;
      const fours = this.posture.fours;
      if (fours > 0.001) {
        this.plant(h, shoulder, fours, lod <= 1);
        // Fitted only to a hand that has landed: on the way down the shoulders are nowhere near it yet.
        if (h.floorOn) {
          fitErr += shoulder.distanceTo(h.floor) / (h.limb.l1 + h.limb.l2) - PLANT_REACH;
          fitN++;
        }
      } else h.floorOn = false;
      const pole = this.carry ? (h.side > 0 ? this.carry.poleL : this.carry.poleR) : undefined;
      if (pole && this.planBlend <= 0.5 && this.grip && !this.clipKind) h.pole.set(...pole).applyQuaternion(this.chestQ);
      const supporting = armed && h.side > 0 && this.grip!.foregrip && !this.armGoneL && this.planBlend <= 0.5;
      const holding = armed && (h.side < 0 || supporting);
      const path = h.side > 0 ? chain?.left : chain?.right;
      if (path && give) {
        // Tuck the contacted elbow down and back. As the shoulder unloads,
        // sweep it out to brace. Only free hands can leave their targets.
        const { collar, forearm, elbow, wrist } = path;
        const fold = Math.min(1.35, collar.pressure + 0.67 * forearm.pressure) * give;
        const open = elbow.pressure * give;
        h.pole.x += h.side * (0.17 * fold + 0.84 * open);
        h.pole.y += 0.5 * open - 0.64 * fold;
        h.pole.z += 0.22 * collar.forward * give;
        if (!holding) {
          const trail = wrist.pressure * give;
          h.target.x += h.side * (0.15 * trail + 0.027 * fold) * s;
          h.target.y += (0.046 * open + 0.079 * trail) * s;
          h.target.z += ((0.069 * collar.forward + 0.086 * forearm.forward) * give + 0.19 * trail) * s;
        }
      } else if (chain && give) {
        const { collar, forearm, elbow, wrist } = chain;
        const take = Math.max(0, collar.pressure + h.side * collar.side) * 0.5 * give;
        const local = Math.max(0, forearm.pressure + h.side * forearm.side) * 0.5;
        const open = clamp(0.66 * local + elbow.pressure + 0.55 * h.side * elbow.side, 0, 1.45) * give;
        // Opening the elbow around its reach axis lets both palms stay put
        // on a shared prop. An empty hand can swing through a wider arc.
        h.pole.x += h.side * (0.28 * take + 0.56 * open);
        h.pole.y += 0.28 * open - 0.24 * take;
        if (!holding) {
          const trail = clamp(wrist.pressure + 0.66 * h.side * wrist.side, 0, 1.15) * give;
          h.target.x += h.side * (trail * 0.15 + 0.027 * take) * s;
          h.target.y += (0.046 * open + 0.079 * trail) * s;
          h.target.z += (0.04 * take * collar.forward + 0.077 * local * give * forearm.forward + 0.19 * trail) * s;
        }
      }
      const press = this.chestPress(h);
      const plant = this.balancePlant?.side === h.side ? this.balancePlant : null;
      const reach = plant?.blend ?? 0;
      if (plant) {
        const yaw = this.yaw, c = Math.cos(yaw), sn = Math.sin(yaw);
        const target = plant.wall?.wrist ?? plant.point;
        const dx = target.x - this.root.position.x, dz = target.z - this.root.position.z;
        vB.set(dx * c - dz * sn, target.y - this.root.position.y, dx * sn + dz * c);
        if (!plant.wall) {
          vB.y += PALM_DROP * this.L + plant.lift;
          vB.addScaledVector(plantFingers(h.side, vC), -PALM_ALONG * this.L);
        }
        h.target.lerp(vB, reach);
        h.pole.lerp(plant.wall ? vC.set(h.side * 0.8, -0.85, -0.75) : vC.set(h.side * 0.6, -0.05, -1), reach);
      }
      const extension = supporting ? this.support.length * this.posture.carryWeight * (1 - press) * (1 - reach) : 0;
      h.limb.solve(shoulder, this.chestQ, h.target, h.pole, extension);
      if (katana) {
        // Fingers down the prop's +Z, palms facing in from opposite sides.
        frameQuat(qB, vB.set(0, 0, 1), vC.set(-h.side, 0, 0)).multiply(h.palmRest).premultiply(this.weaponQ);
        h.limb.setHand(qB);
      } else if (armed && h.side < 0) {
        // Hand orientation: the socket on the hand must line up with the weapon.
        qB.copy(this.weaponQ).multiply(qC.copy(this.grip!.socketRot).invert());
        if (this.layW > 0.001) qB.slerp(h.limb.lowerQ, smooth(clamp(this.layW * 1.4)));
        h.limb.setHand(qB);
      } else if (extension > 0) {
        this.support.orient(h.limb, this.weaponQ, this.posture.carryWeight);
      } else if (h.side > 0 && this.shieldRot) {
        const sb = this.shieldBreakW;
        qEuler(qB, 0.18 * sb, (this.aimYaw * 0.7 + this.cant) * (1 - sb) + 1.35 * sb, -0.22 * sb).multiply(qC.copy(this.shieldRot).invert());
        h.limb.setHand(qB);
      } else if (lod <= 1 || this.chain) {
        // A near pose may have left this wrist bent before a change in LOD.
        h.limb.relaxEnd();
        if (lod <= 1 && chain && give) {
          const palm = path?.palm ?? chain.prop;
          qEuler(h.limb.c.quaternion, Math.min(0.48, 0.56 * palm.pressure) * give, 0, -0.25 * palm.side * give);
        }
      }
      if (h.side < 0 && (this.laid || this.layW > 0.3)) this.layGun();
      if (h.side > 0 && this.posture.live.palm > 0.01 && !this.shieldRot) {
        // Fingers up, palm to whoever is in front of him.
        frameQuat(qB, vB.set(-0.12, 0.98, 0.16).normalize(), vC.set(0, -0.161, 0.987).normalize()).multiply(h.palmRest);
        qC.copy(h.limb.lowerQ).multiply(h.limb.c.quaternion).slerp(qB, this.posture.live.palm);
        h.limb.setHand(qC);
      }
      if (press > 0) {
        // Rotate the palm onto the vest instead of retaining its grip pose.
        frameQuat(qB, this.pressFingers(h.side), vC.set(0, 0, -1)).multiply(h.palmRest).premultiply(this.chestQ);
        qC.copy(h.limb.lowerQ).multiply(h.limb.c.quaternion).slerp(qB, press);
        h.limb.setHand(qC);
      }
      if (fours > 0.001 && !armed && !(h.side > 0 && this.shieldRot)) this.palmDown(h, Math.min(1, fours / PLANT_LAND));
      if (plant) {
        if (!plant.wall) this.palmDown(h, reach);
        h.limb.c.quaternion.slerp(plant.grip, reach);
      }
      // Spend some of the swing in the elbow solve while it is loaded.
      // Leave the underlying spring untouched for an interrupting gesture.
      const swing = path && give ? 1 - 0.32 * give * clamp(path.elbow.pressure + path.collar.pressure) : 1;
      this.swingArm(h, chain ? (1 - reach) * swing : 1);
    }
    const fours = this.posture.fours;
    // Faster while a pinned hand is out of reach (it would hang off the floor), slow otherwise (under the breath).
    const err = fitN > 0 ? fitErr / fitN : 0;
    if (fitN > 0) this.fourFit = clamp(this.fourFit + clamp(err, -0.1, 0.1) * (err > 0.03 ? FIT_RATE * 4 : FIT_RATE) * dt, -0.6, 0.6);
    else if (fours < 0.001) this.fourFit = 0;
  }

  /** All fours: the hips settle until the knees rest on the floor (`KNEE_FLOOR`). Called after the legs are posed. */
  private sinkToKnees(dt: number): void {
    const fours = this.posture.fours;
    if (fours < 0.001) {
      this.fourSink = 0;
      return;
    }
    let knee = Infinity;
    for (const f of this.feet) if (f.limb) knee = Math.min(knee, f.limb.joint.y);
    if (knee === Infinity) return;
    this.fourSink = clamp(this.fourSink + (knee / this.L - KNEE_FLOOR) * SINK_RATE * dt * fours, -0.08, 0.08);
  }

  /**
   * On all fours: the wrist's target goes to the floor under the shoulder (a little wide, a little forward), a palm's
   * thickness up, and stays pinned there from the moment it lands, so breathing and shaking bend and shake the arm over a
   * hand that does not move. Elbows back toward the knees. `ground`: ask the world for the floor under the hand.
   */
  private plant(h: Hand, shoulder: THREE.Vector3, f: number, ground: boolean): void {
    const L = this.L;
    vB.set(shoulder.x + h.side * PLANT_OUT * L, 0, shoulder.z + PLANT_FWD * L);
    // A pinned hand steps again only when the posture lets go, or the shoulder has gone from over it or out of its reach.
    if (h.floorOn && (f < 0.5 || Math.hypot(vB.x + h.floorShift.x - h.floor.x, vB.z + h.floorShift.z - h.floor.z) > PLANT_SLIP * L
      || shoulder.distanceTo(h.floor) > (h.limb!.l1 + h.limb!.l2) * 1.01)) h.floorOn = false;
    if (!h.floorOn) {
      h.floorShift.set(0, 0, 0);
      let y = 0;
      if (ground) {
        // The floor under the hand at his own level: at a step's edge (a drop or a rise beside him), in toward his hips
        // until there is (a hand reaching down a step is out of reach, and floats).
        const hipsX = this.pelvisPos.x, hipsZ = this.pelvisPos.z;
        for (let i = 0; i <= 4; i++) {
          const k = i * 0.2;
          vC.set(vB.x + (hipsX - vB.x) * k, 0, vB.z + (hipsZ - vB.z) * k);
          const g = this.floorUnder(vC);
          if (Math.abs(g) <= STEP_OK * L) {
            y = g;
            h.floorShift.set(vC.x - vB.x, 0, vC.z - vB.z);
            break;
          }
          // Nowhere near at his level (or a world whose floor map does not know the step he is on): under the shoulder,
          // at his own level.
          if (i === 4) h.floorShift.set(0, 0, 0);
        }
      }
      h.floor.set(vB.x + h.floorShift.x, y + PALM_DROP * L, vB.z + h.floorShift.z);
      if (f >= PLANT_LAND) h.floorOn = true;
    }
    // Fully on the floor from the moment it lands, so the last of the posture's easing cannot drag a pinned hand.
    const w = Math.min(1, f / PLANT_LAND);
    h.target.lerp(h.floor, w);
    h.pole.lerp(vC.set(h.side * 0.35, -0.1, -1), w);
  }

  /** Height of the floor under a body-space point, in body space (0, his feet's floor, without a world to ask). */
  private floorUnder(p: THREE.Vector3): number {
    const r = this.root;
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    const wx = r.position.x + p.x * c + p.z * sn, wz = r.position.z - p.x * sn + p.z * c;
    const g = this.groundHeight(wx, r.position.y, wz) - r.position.y;
    // A step up or down under a hand is fine; a table or a drop is not a floor to lean on.
    return Math.abs(g) < 0.35 ? g : 0;
  }

  /** The hand turned palm down, flat, fingers forward and turned in a little, by `f` (call after the arm's solve). */
  private palmDown(h: Hand, f: number): void {
    // Fingers forward and in, the palm's normal straight down: the frame the hand's own rest frame is turned onto.
    frameQuat(qB, plantFingers(h.side, vB), vC.set(0, -1, 0)).multiply(h.palmRest);
    qC.copy(h.limb!.lowerQ).multiply(h.limb!.c.quaternion).slerp(qB, f);
    h.limb!.setHand(qC);
  }

  /**
   * A hit's swing on an arm the pose has just been solved for: the upper arm turned about the shoulder in the chest's axes,
   * then the elbow folded and the wrist let back behind it. Laid over the solved arm, so a hand leaves what it was holding
   * for as long as the swing lasts, and the gun in it goes with it.
   */
  private swingArm(h: Hand, weight: number): void {
    const i = h.side > 0 ? 0 : 1;
    const a = this.hitArm[i]!, f = this.hitFore[i]!;
    if (!a.active && !f.active) return;
    const limb = h.limb!;
    limb.a.quaternion.premultiply(qEuler(qB, a.x * weight, 0, a.z * weight));
    // The elbow only folds one way (the rig's hinge: about its own X, toward the front).
    limb.b.quaternion.multiply(qEuler(qB, -Math.abs(f.x) * HitShape.elbow * weight, 0, 0));
    limb.c.quaternion.multiply(qEuler(qB, Math.abs(f.x) * HitShape.wrist * weight, 0, 0));
  }

  /** What fear does with a hand (postures `helmL`, `helmR`, `knees`, `panic`), and a hand on its way to or from a gun on the floor. */
  private afraid(h: Hand, shoulder: THREE.Vector3): void {
    const p = this.posture.live;
    const s = this.L / 1.85;
    const side = h.side;
    if (side > 0 && this.shieldRot) return;
    const armLen = h.limb!.l1 + h.limb!.l2;
    if (p.panic > 0.01 && !(side < 0 && this.grip && this.layW < 0.5)) {
      // Thrown up and about, neither arm in time with the other or with his feet.
      const n = this.time * 5.4 + side * 2.7 + this.seed;
      const up = 0.5 + 0.5 * noise1(n);
      vB.set(side * (0.42 + 0.22 * noise1(n * 0.7 + 3)), lerp(-0.3, 0.62, up), lerp(0.5, 0.18, up)).multiplyScalar(armLen).applyQuaternion(this.chestQ).add(shoulder);
      const w = Math.max(p.panic, p.dangle);
      h.target.lerp(vB, w * clamp(0.35 + this.moveBlend));
      h.pole.lerp(vC.set(side, -0.5, -0.35), w);
    }
    // Off his head for the look back, when he runs with a gun in the other one.
    const helm = (side > 0 ? p.helmL : p.helmR) * (1 - p.dangle * this.glance);
    if (helm > 0.001 && !this.headGone) {
      const neck = this.bones[H.neck]!, head = this.bones[H.head]!;
      qB.copy(this.chestQ).multiply(neck.quaternion);
      vB.copy(neck.position).applyQuaternion(this.chestQ).add(this.chestPos).add(vC.copy(head.position).applyQuaternion(qB));
      qB.multiply(head.quaternion);
      const shake = Math.sin(this.time * 21 + side) * 0.012 * p.tremble;
      const off = this.dread.off;
      vC.set(side * (0.145 + shake + 0.1 * off), 0.13 + shake + 0.05 * off, 0.01 + 0.04 * side + 0.05 * off).multiplyScalar(s).applyQuaternion(qB);
      h.target.lerp(vB.add(vC), helm);
      // Elbows forward and in, so the forearms close over the face.
      h.pole.lerp(vC.set(side * (0.55 + 0.9 * this.dread.sob), -0.5, 0.75).applyQuaternion(this.chestQ), helm);
    }
    if (side > 0 && this.dread.plead > 0.01) h.target.add(vB.copy(this.dread.hand).multiplyScalar(armLen).applyQuaternion(this.chestQ));
    if (p.knees > 0.001) {
      const limb = this.feet[side > 0 ? 0 : 1]!.limb;
      if (limb) h.target.lerp(vB.copy(limb.joint).add(vC.set(side * 0.02 * s, 0.1 * s, 0.05 * s)), p.knees);
      h.pole.lerp(vC.set(side, 0.1, -0.35), p.knees);
    }
    // Between his hands and the floor the hand goes with the gun: down to leave it, down again to take it back.
    if (side < 0 && this.layW > 0.001 && this.grip) {
      this.gripToHand(vB);
      h.target.lerp(vB, 4 * this.layW * (1 - this.layW));
    }
  }

  /**
   * The gun left on the floor (`lay`): its mesh hangs on the hand's bone, so it is put where the floor is from there, by
   * how far he has let go of it (`settleGun`). Once down it keeps its place in the world. `regrip` puts it back in the hand.
   */
  private layGun(): void {
    if (!this.grip?.prop) return;
    if (this.layW <= 0.35) {
      this.regrip();
      return;
    }
    this.laid = true;
    const root = this.root.position;
    qEuler(qC, 0, this.yaw, 0);
    vB.copy(this.weaponPos).applyQuaternion(qC).add(root);
    // Down, it stays; unless he has gone off without it. The floor under him may be moving, so its height is always his.
    if (!this.laidDown || Math.hypot(this.laidAt.x - vB.x, this.laidAt.z - vB.z) > 3) {
      this.laidAt.copy(vB);
      this.laidQ.copy(qC).multiply(this.weaponQ);
      this.laidDown = this.layW > 0.95;
    }
    this.laidAt.y = vB.y;
  }

  /**
   * Holds the laid gun where it is on the floor, whatever has just moved the hand it hangs from: this animation, a get-up blending
   * out of the pose he lay in, or gore, which calls it after it has written the bones of a body it has.
   */
  settleGun(): void {
    const prop = this.grip?.prop, hand = this.bones[H.handR]!;
    if (!this.laid || prop?.parent !== hand || this.hidden(H.handR)) return;
    hand.updateWorldMatrix(true, false);
    hand.matrixWorld.decompose(vB, qB, vC);
    const w = smooth(clamp((this.layW - 0.35) / 0.5));
    qB.invert();
    vB.subVectors(this.laidAt, vB).applyQuaternion(qB);
    prop.position.copy(this.grip!.socketPos).lerp(vB, w);
    prop.quaternion.copy(this.grip!.socketRot).slerp(qB.multiply(this.laidQ), w);
  }

  private regrip(): void {
    if (!this.laid) return;
    this.laid = this.laidDown = false;
    this.grip!.prop!.position.copy(this.grip!.socketPos);
    this.grip!.prop!.quaternion.copy(this.grip!.socketRot);
  }

  /** What a hand does for the body's sake, over whatever it was doing: out for balance, to a wound, up to the face. */
  private protect(h: Hand, armed: boolean, shoulder: THREE.Vector3, katana = false): void {
    const s = this.L / 1.85;
    const side = h.side;
    // While the shield has been kicked wide open, keep flail/guard/daze from pulling the shield hand back across the face.
    if (this.shieldBreakW > 0.05 && side > 0 && this.shieldRot) {
      this.clutch(h);
      return;
    }
    const reach = (h.limb!.l1 + h.limb!.l2) / 0.56;
    const gun = armed && side < 0;
    if (this.flailW > 0.02) {
      const n = this.time * 11 + side * 2.1 + this.seed;
      const a = noise1(n);
      const b = noise1(n * 0.7 + 4);
      // Out and up from the shoulder, in the chest's axes: an arm thrown wide is what catches a body.
      this.reachTo(h, shoulder, reach, side * (0.62 + 0.2 * a), -0.18 + 0.42 * b, 0.22 + 0.3 * a * b, smooth(clamp(this.flailW * 1.5)) * (gun ? REEL.gunHand : 1));
      h.pole.set(side * 0.8, -0.5, -0.5);
    }
    if (!katana && this.guardW > 0.01) {
      vB.set(side * 0.09 * s, 0.5 * s, 0.24 * s).applyQuaternion(this.chestQ).add(this.chestPos);
      h.target.lerp(vB, this.guardW * (gun ? REEL.gunHand : 1));
      h.pole.set(side * 0.9, -0.7, -0.3);
    }
    if (this.dazeW > 0.01 && side === (this.grip ? 1 : -1)) {
      vB.set(side * 0.1 * s, 0.56 * s, 0.13 * s).applyQuaternion(this.chestQ).add(this.chestPos);
      // A soldier's comes and goes, and stays on the gun while he is using it.
      const woozy = this.posture.live.woozy;
      const w = this.dazeW * lerp(1, clamp(0.4 + 1.6 * Math.sin(this.time * 1.5 + this.seed)) * (1 - this.upW), woozy);
      h.target.lerp(vB, w);
      h.pole.lerp(vC.set(side * 0.9, -0.5, -0.2), woozy > 0.01 ? w : 1);
    }
    this.clutch(h);
  }

  private chestPress(h: Hand): number {
    if (!DevFlags.handTransfer || this.clutchW <= 0.01 || h.side !== this.clutchHand ||
        this.clutchBone < 0 || this.clutchAt.z < 0.03 || this.hidden(this.clutchBone) ||
        this.posture.scriptedPose || this.posture.selfClock >= 0 || this.plan !== 'biped' ||
        this.shieldRot || (h.side < 0 && this.grip) || this.stance === 'blades') return 0;
    const region = this.rig.bones[this.clutchBone]?.region;
    return region === 'chest' || region === 'abdomen' ? smooth(this.clutchW) : 0;
  }

  private pressFingers(side: 1 | -1): THREE.Vector3 {
    return _palmF.set(-side * 0.73, 0.68, 0).normalize();
  }

  /** A hand on a wound. Crawling keeps this and nothing else from `protect`: the other hand does the hauling. */
  private clutch(h: Hand): void {
    const side = h.side;
    if (this.clutchW <= 0.01 || side !== this.clutchHand || this.clutchBone < 0 || this.hidden(this.clutchBone)) return;
    // Last frame's world pose: legs are posed after arms, and a hand a frame behind a wound still reads as holding it.
    vB.copy(this.clutchAt).applyMatrix4(this.bones[this.clutchBone]!.matrixWorld);
    const yaw = this.yaw;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const dx = vB.x - this.root.position.x, dz = vB.z - this.root.position.z;
    vB.set(dx * c - dz * sn, vB.y - this.root.position.y, dx * sn + dz * c);
    // Propped on that elbow, or with a gun at the end of that arm, it has something better to do.
    h.target.lerp(vB, this.clutchW * (1 - this.posture.live.prop));
    const press = this.chestPress(h);
    if (press > 0) {
      // The target is the visible palm. Solve the wrist behind it.
      const offset = this.pressFingers(side).multiplyScalar(-PALM_ALONG);
      offset.z += PALM_DROP;
      h.target.addScaledVector(offset.applyQuaternion(this.chestQ), this.L * press);
    }
    // Reach around the vest, approaching the contact from below. The arc
    // vanishes at both ends so it changes neither the hold nor its timing.
    if (DevFlags.followThrough && this.plan === 'biped' && !this.posture.scriptedPose &&
        !this.clutchLow && this.follow.settle.active) {
      const sweep = this.clutchW * (1 - this.clutchW) * this.follow.settle.x * this.L;
      h.target.x += side * sweep * 0.15;
      h.target.y -= sweep * 0.26;
      h.target.z += sweep * 0.15;
    }
    h.pole.lerp(vC.set(side * 0.8, -0.3, -0.7), 1 - this.posture.live.prop);
  }

  /** Co-op sends light and heavy gestures. The hips lead the cut, the hands
   * follow on a bowed path, then the point finishes the turn past the hands. */
  private computeKatana(): void {
    const a = this.action;
    const t = a?.t ?? 0;
    const run = this.moveBlend * this.runBlend;
    const guard = Math.max(this.guardW, a?.kind === 'block' ? Math.sin(Math.PI * t) : 0);
    let x = lerp(-0.09, -0.045, guard);
    let y = lerp(0.075 - run * 0.055, 0.26, guard);
    let z = lerp(0.39, 0.44, guard);
    let pitch = lerp(0.68 + run * 0.22, 0.18, guard) - clamp(this.aimPitch, -0.7, 0.7) * 0.35;
    let roll = lerp(-0.16, -0.64, guard);
    if (a?.kind === 'attackMelee' || a?.kind === 'attackHeavy') {
      const heavy = a.kind === 'attackHeavy';
      const load = heavy ? 0.42 : 0.30;
      const wind = smooth(clamp(t / load));
      const cut = smooth(clamp((t - load) / (heavy ? 0.23 : 0.31)));
      const turn = smooth(clamp((t - load - 0.04) / (heavy ? 0.24 : 0.32)));
      const w = wind * (1 - smooth(clamp((t - (heavy ? 0.72 : 0.64)) / (heavy ? 0.28 : 0.36))));
      const across = a.flip * (2 * cut - 1);
      x = lerp(x, heavy ? 0 : across * 0.17, w);
      y = lerp(y, heavy ? 0.46 - 0.35 * cut : 0.28 - 0.22 * cut, w);
      z = lerp(z, (heavy ? 0.33 : 0.30) + 0.62 * cut * (1 - cut), w);
      pitch = lerp(pitch, heavy ? -0.35 + 1.65 * turn : 0.75 + 0.68 * turn, w);
      roll = lerp(roll, heavy ? -0.08 : a.flip * (0.74 - 1.42 * turn), w);
    }
    this.weaponPos.set(x, y, z).multiplyScalar(this.L / 1.85).applyQuaternion(this.chestQ).add(this.chestPos);
    qEuler(this.weaponQ, pitch, 0, roll).premultiply(this.chestQ);
  }

  /** Weapon pose in character space, for the current stance. */
  private computeWeapon(): void {
    const L = this.L;
    const s = L / 1.85;
    const R = this.recoil;
    const st = this.stance;
    let pitch = -this.aimPitch;
    // Local weapon position relative to chest, in character axes.
    let wx = -0.13, wy = 0.14, wz = 0.3;
    if (st === 'heavy') { wx = -0.26; wy = -0.1; wz = 0.3; pitch *= 0.7; }
    if (st === 'shoulder') { wx = -0.3; wy = 0.14; wz = 0.1; }
    if (st === 'pistol' || st === 'shield') { wx = -0.1; wy = 0.15; wz = 0.44; }
    if (st === 'staff') { wx = -0.3; wy = 0.0; wz = 0.14; }
    const run = this.runBlend * this.moveBlend;
    const carry = this.carry;
    if (carry?.weapon) {
      [wx, wy, wz] = carry.weapon;
      pitch = -this.aimPitch * (carry.pitchShare ?? 1);
      wy -= run * (carry.runDrop ?? 0.07);
      wz -= run * 0.03;
      pitch += run * (carry.runPitch ?? 0.24);
    } else if (st === 'rifle') { wy -= run * 0.09; wz -= run * 0.04; pitch += run * 0.32; }
    const live = this.posture.live;
    const tac = this.tacW * (1 - this.shieldBreakW);
    // How far his muzzle hangs when it is not on anyone: a little with it slung on the shoulder or hip, most with a rifle.
    if (tac > 0) {
      const light = this.shouldered ? 1 : st === 'shoulder' ? 0.3 : 0.55;
      const hang = lerp(Carry.low, Carry.rest, this.restW) * light;
      pitch += tac * (1 - this.upW) * (1 - this.portW) * (1 - live.tuck) * (1 - clamp(live.droop)) * hang;
      if (!this.shouldered && live.tuck > 0) pitch -= tac * live.tuck * (st === 'heavy' ? 0.1 : st === 'shoulder' ? 0 : 0.35);
    }
    // Leave room for the rear wrist in front of the vest, even on a broad build.
    if (this.grip!.foregrip) {
      const heavy = st === 'heavy';
      wx = Math.max(wx, st === 'shoulder' ? -0.16 : heavy ? -0.07 : -0.09);
      wz = Math.max(wz, 0.308 + 0.34 * this.shoulderX / s);
      if (heavy) wy = Math.max(wy, -0.025);
    }
    // Sprinting drops the muzzle, so a charging soldier looks like one (above). Reloading brings the gun in.
    const re = this.reloadEnvelope();
    if (re > 0) {
      switch (carry!.reload!.kind) {
        case 'mag': wx += 0.04 * re; wy += 0.03 * re; wz -= 0.05 * re; pitch -= 0.42 * re; break;
        case 'belt': wy -= 0.03 * re; wz -= 0.02 * re; pitch -= 0.14 * re; break;
        case 'rocket': wy -= 0.12 * re; wz += 0.02 * re; pitch += 0.4 * re; break;
        case 'vent': wy -= 0.04 * re; pitch += 0.26 * re; break;
        case 'pistol': wx += 0.18 * re; wy -= 0.1 * re; wz -= 0.1 * re; pitch -= 0.75 * re; break;
      }
    }
    // A posture that has stopped aiming it (on fire): the muzzle hangs.
    // An attack can start before he next picks a stance: the gun is up for it whatever he was doing.
    pitch += this.posture.droop * (1 - tac * this.upW);
    let weaponYawOff = this.life.yaw;
    pitch += this.life.pitch;
    if (tac > 0.001 && !this.posture.scriptedPose) {
      // Shot, he loses his line: the muzzle goes with his shoulders, and drops when the arm behind it is the one struck.
      const ht = this.hitTrunk, arm = this.hitArm[1]!;
      weaponYawOff += tac * (Carry.jolt * ht.y + 0.5 * arm.z);
      pitch += tac * (Carry.jolt * ht.x + 0.6 * Math.abs(arm.x));
    }
    // Shift the shared two-hand target before IK, keeping both wrists on
    // their grips. Scripted poses, reloads and shields keep their own path.
    const wasX = wx, wasY = wy, wasZ = wz;
    const { snap, settle } = this.follow;
    if ((snap.active || settle.active) && !this.shieldRot && !this.action &&
        !this.posture.scriptedPose && this.posture.selfClock < 0 && this.planBlend < 0.01) {
      wy -= 0.057 * snap.x + 0.106 * settle.x;
      wx -= 0.042 * settle.x;
      pitch += 0.17 * snap.x + 0.20 * settle.x;
      weaponYawOff -= 0.13 * snap.y;
    }
    if (this.chain?.active) {
      // The wrists carry the rigid prop down. Its far end keeps travelling
      // as they brake. Solve both palms against this one target, before IK.
      const { wrist, prop, left, right } = this.chain;
      const grip = this.posture.carryWeight * (1 - this.guardW) * (1 - this.dazeW);
      if (left && right && this.grip!.foregrip && !this.armGoneL && !this.balancePlant) {
        // Rock around the resisting hand. Equal bends leave the shared
        // dip below in charge. One wrist can brake while the other folds.
        const free = grip * (1 - this.clutchW);
        const front = left.wrist.pressure - 0.22 * left.palm.pressure;
        const rear = right.wrist.pressure - 0.22 * right.palm.pressure;
        const span = clamp(this.grip!.foregrip.z / s, 0.115, 0.28);
        const rock = clamp(0.28 * (front - rear), -0.25, 0.25) * free;
        wy += span * Math.min(0, rock);
        pitch += rock;
      }
      wx += (0.105 * wrist.side - 0.085 * prop.side) * grip;
      wy -= 0.115 * wrist.pressure * grip;
      wz -= 0.043 * wrist.pressure * grip;
      pitch += clamp(0.54 * prop.pressure - 0.24 * wrist.pressure, -0.18, 0.32) * grip;
    }
    // What the hit did to the hands, for a gun mounted at the shoulder.
    const hitX = wx - wasX, hitY = wy - wasY, hitZ = wz - wasZ;
    if (live.woozy > 0.01) {
      // It is in his hands and nowhere else.
      const loose = live.woozy * (1 - 0.6 * this.upW) * Math.min(1, 0.5 / (this.grip!.reach || 0.5));
      pitch += loose * (0.16 + 0.22 * Math.sin(this.time * 1.7 + this.seed));
      weaponYawOff += loose * 0.34 * Math.sin(this.time * 1.15 + this.seed * 2);
    }
    if (!this.shouldered) wy -= 0.07 * live.low * this.upW;
    if (this.shieldBreakW > 0.01 && (st === 'shield' || this.shieldRot !== null)) {
      const sb = this.shieldBreakW;
      // Staggered off-balance: right-hand sidearm drops and swings wide off-aim.
      wx -= 0.18 * sb;
      wy -= 0.22 * sb;
      wz -= 0.18 * sb;
      pitch += 0.45 * sb;
      weaponYawOff = -0.35 * sb;
    }
    this.weaponPos.set(wx * s, wy * s, wz * s).applyQuaternion(this.chestQ).add(this.chestPos);
    this.weaponPos.addScaledVector(vB.set(0, 0, 1).applyQuaternion(this.chestQ), R.z * 0.07 * s);
    // The muzzle follows the aim, with a little of the torso's stride sway left in so the gun feels held.
    qEuler(this.weaponQ, pitch + R.z * 0.4, this.aimYaw + (this.chestYaw() + this.carryTurn - this.aimYaw * 0.6) * 0.3 + weaponYawOff, 0);
    if (st === 'staff') qEuler(this.weaponQ, 0.05, this.chestYaw(), -0.05);
    if (tac > 0.001 && this.shouldered) this.mountGun(tac, pitch + R.z * 0.4, weaponYawOff, re, hitX, hitY, hitZ);
    if (live.blind > 0.001) {
      // Round the corner or over the top at arm's length, on the aim, with nobody looking along it.
      vB.set(live.bx, live.by, 0.42).multiplyScalar(s).add(this.chestPos);
      vB.z += R.z * 0.07 * s;
      this.weaponPos.lerp(vB, live.blind);
    }
    if (live.dangle > 0.001) {
      // At the end of a slack arm, swinging with his stride, the muzzle at the floor and never through it.
      const swing = Math.sin(this.phase * TAU) * 0.1 * this.moveBlend;
      vB.copy(this.hands[1]!.shoulderOffset).applyQuaternion(this.chestQ).add(this.chestPos).add(vC.set(-0.07 * s, -0.43 * s, (0.1 + swing) * s));
      this.weaponPos.lerp(vB, live.dangle);
      const low = Math.asin(clamp((vB.y - 0.06 * s) / (this.grip!.reach || 0.5), 0.3, 0.9));
      this.weaponQ.slerp(qEuler(qD, low - swing, this.chestYaw() - 0.3, 0), live.dangle);
    }
    if (this.layW > 0.001) {
      // Beside his right knee, flat, muzzle ahead of him.
      vB.set(-0.44 * s, 0.05 * s, 0.24 * s);
      if (this.lastLod <= 1) vB.y += this.floorUnder(vB);
      const w = smooth(clamp(this.layW));
      this.weaponPos.lerp(vB, w);
      this.weaponQ.slerp(qEuler(qD, 0.06, 0.3, 1.45), w);
    }
    if (live.twist > 0.001 && !this.grip!.foregrip) {
      // Side on behind a pistol: at the end of the arm that shoulder is out in front for.
      vB.copy(this.hands[1]!.shoulderOffset).applyQuaternion(this.chestQ).add(this.chestPos);
      vC.set(0.04 * s, 0.02 * s, (0.56 + R.z * 0.07) * s).applyQuaternion(qEuler(qD, -this.aimPitch, this.aimYaw, 0));
      this.weaponPos.lerp(vB.add(vC), clamp(live.twist * 2) * this.upW);
    }
    if (live.prop > 0.001) {
      // Off the floor and out in front of his face, whatever his chest is doing.
      vB.set(-0.12, 0.1, 0.5).multiplyScalar(s).add(this.chestPos);
      vB.z += R.z * 0.07 * s;
      this.weaponPos.lerp(vB, live.prop * this.planBlend);
    }
    const selfT = this.posture.selfClock;
    if (selfT >= 0) {
      const p = selfPose(selfT, _self);
      this.weaponPos.lerp(this.selfPoint(p, _selfAt), p.w);
      // A shaking hand moves the gun and tips its nose; it never rolls it.
      const j = p.shake * this.L / 1.85;
      const tt = this.time;
      this.weaponPos.x += (Math.sin(tt * 21.3) * 0.6 + Math.sin(tt * 13.1 + 1) * 0.4) * 0.005 * j;
      this.weaponPos.y += (Math.sin(tt * 17.9 + 2) * 0.6 + Math.sin(tt * 11.3 + 4) * 0.4) * 0.005 * j;
      this.weaponPos.z += Math.sin(tt * 15.1 + 3) * 0.003 * j;
      qEuler(qD, p.pitch + Math.sin(tt * 17.7) * 0.025 * p.shake, p.yaw + Math.sin(tt * 12.9 + 5) * 0.015 * p.shake, 0);
      this.weaponQ.slerp(qD, p.w);
    }
  }

  /** A long gun with a stock that goes to the shoulder, and arms to put it there. */
  private get shouldered(): boolean {
    return this.stance === 'rifle' && !!this.grip?.stock && !!this.grip.foregrip && (this.carry?.pitchShare ?? 1) === 1;
  }

  /**
   * A soldier's long gun: the butt in the shoulder pocket, the muzzle on the aim or hanging from the shoulder; across the
   * chest at a run; close in and upright behind a wall. `re`: how far a reload has taken it off all that.
   */
  private mountGun(w: number, pitch: number, yawOff: number, re: number, hitX: number, hitY: number, hitZ: number): void {
    const s = this.L / 1.85;
    const live = this.posture.live;
    const x = this.shoulderX;
    const thick = 0.32 * Math.max(0, x / s - 0.2);
    qEuler(qB, pitch, this.aimYaw + yawOff, 0);
    vB.set(-x * Carry.pocketX, this.hands[1]!.shoulderOffset.y + (Carry.pocketY - 0.13 * live.low * this.upW) * s, (Carry.pocketZ + thick) * s).applyQuaternion(this.chestQ).add(this.chestPos);
    vC.set(0, -0.02 * s, this.grip!.stock! + this.recoil.z * (0.05 + 0.15 * this.life.on) * s).applyQuaternion(qB);
    vB.add(vC).add(vC.set(hitX, hitY, hitZ).multiplyScalar(s).applyQuaternion(this.chestQ));
    // Across the chest, muzzle low and to his left, riding on the trunk's own swing.
    const port = this.portW * (1 - this.upW);
    if (port > 0.001) {
      const bob = Math.sin(this.phase * TAU * 2) * 0.012 * this.moveBlend;
      vC.set(-0.15 * s, (0.035 + bob) * s, (0.27 + thick) * s).applyQuaternion(this.chestQ).add(this.chestPos);
      vB.lerp(vC, port);
      qB.slerp(qEuler(qD, 0.42, 0.98, 0).premultiply(this.chestQ), port);
    }
    const tuck = live.tuck * (1 - this.upW);
    if (tuck > 0.001) {
      vC.set(-0.1 * s, -0.03 * s, (0.25 + thick) * s).applyQuaternion(this.chestQ).add(this.chestPos);
      vB.lerp(vC, tuck);
      // Muzzle up in front of him, but not over the wall he is behind: a long barrel is held flatter.
      qB.slerp(qEuler(qD, -Math.asin(Math.min(0.79, 0.4 * s / (this.grip!.reach || 0.5))), 0.3, 0), tuck);
    }
    w *= 1 - 0.6 * re;
    // Bent down with a hand to his leg, he has the gun in the other one and off his shoulder, unless he is firing it.
    if (this.clutchLow) w *= 1 - 0.8 * this.clutchW * clamp(this.life.quiet * 4 - 0.5);
    this.weaponPos.lerp(vB, w);
    this.weaponQ.slerp(qB, w);
  }

  /**
   * Where the `selfShot` timeline puts the pistol's origin, in body space: from the chest, blended (`head`) to a point off his head
   * bone where it was last frame, so the muzzle stays on his temple as the head moves.
   */
  private selfPoint(p: SelfPose, out: THREE.Vector3): THREE.Vector3 {
    const s = this.L / 1.85;
    out.set(p.cx * s, p.cy * s, p.cz * s).applyQuaternion(this.chestQ).add(this.chestPos);
    const head = this.bones[H.head];
    if (p.head <= 0.001 || !head || this.headGone) return out;
    const at = _selfHead.setFromMatrixPosition(head.matrixWorld);
    const yaw = this.yaw;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const dx = at.x - this.root.position.x, dz = at.z - this.root.position.z;
    at.set(dx * c - dz * sn + p.hx * s, at.y - this.root.position.y + p.hy * s, dx * sn + dz * c + p.hz * s);
    return out.lerp(at, p.head);
  }

  /** The right hand in the `selfShot` timeline: with the pistol it follows the gun; without one (a co-op guest's copy) it goes there itself. */
  private selfHand(h: Hand, armed: boolean): void {
    const selfT = this.posture.selfClock;
    if (selfT < 0) return;
    const p = selfPose(selfT, _self);
    if (!armed) h.target.lerp(this.selfPoint(p, _selfAt), p.w);
    // Elbow down and back at the holster, out to his side and up with the gun at his head.
    _selfPole.set(-0.6, -0.7, -0.4).lerp(_selfAt.set(-1, 0.15, -0.05), p.head);
    h.pole.lerp(_selfPole, p.w);
  }

  private chestYaw(): number {
    euler.setFromQuaternion(this.chestQ, 'YXZ');
    return euler.y;
  }

  private armTarget(h: Hand, dt: number, armed: boolean, shoulder: THREE.Vector3): void {
    const L = this.L;
    const s = L / 1.85;
    const side = h.side;
    const ph = this.phase * TAU;
    const mv = this.moveBlend;
    const run = this.runBlend;
    const st = this.style;
    const a = this.action;
    const at = a?.t ?? 0;
    h.pole.set(side * 0.5, -0.25, -1);

    if (this.planBlend > 0.5) {
      this.crawlHand(h, dt);
      this.lyingHand(h, armed, shoulder);
      return;
    }

    if (armed && side < 0) {
      // Grip hand sits so that its socket reaches the weapon's origin.
      this.gripToHand(vB);
      h.target.copy(vB);
      if (!this.grip!.foregrip) h.pole.set(-1, -0.58, -0.25);
      else if (this.stance === 'heavy') h.pole.set(-1, -0.22, 0.25);
      else h.pole.set(-1, -0.62, -0.08);
      h.pole.applyQuaternion(this.chestQ);
      return;
    }
    if (armed && side > 0 && this.grip!.foregrip && !this.armGoneL) {
      this.support.contact(vB, h.limb!, shoulder, this.grip!.foregrip, this.weaponPos, this.weaponQ, s);
      if (this.reloadFor > 0 && this.carry?.reload && this.carry.reload.kind !== 'pistol') this.reloadHand(this.carry.reload, vB);
      h.target.copy(vB);
      h.pole.set(1, this.stance === 'heavy' ? -0.22 : -0.5, 0.32).applyQuaternion(this.chestQ);
      return;
    }

    if (side > 0 && this.shieldRot && this.carry?.shield && this.shieldBreakW <= 0.01) {
      // A siege shield is held square to where he faces, not swung by the chest's stride, and its foot never sinks.
      const k = this.carry.shield;
      h.target.set(k.left, 0, k.ahead).applyQuaternion(qEuler(qB, 0, this.aimYaw * 0.7 + this.cant, 0));
      h.target.y = clamp(Math.min(k.y, this.chestPos.y + k.over), k.minY, k.y);
      h.pole.set(0.9, -0.5, -0.3);
      return;
    }

    if (side > 0 && (this.shieldRot || (this.droppedShield && this.shieldBreakW > 0.01))) {
      const sb = this.shieldBreakW;
      vB.set(
        lerp(0.17, 0.56, sb) * s,
        lerp(0.1, -0.06, sb) * s,
        lerp(0.34, -0.1, sb) * s,
      ).applyQuaternion(this.chestQ).add(this.chestPos);
      h.target.copy(vB);
      h.pole.set(lerp(1, 0.85, sb), lerp(-0.4, -0.35, sb), lerp(0.36, -0.85, sb));
      return;
    }

    // Free arm: relaxed hang with swing. Runners pump with bent elbows; walkers just let it go.
    const swing = -Math.sin(ph) * side;
    const bendFwd = lerp(0.05, 0.2, run) * mv;
    const sw = lerp(0.1, 0.27, run) * mv;
    const elbowLift = lerp(0.03, 0.2, run) * mv * s;
    const spread = (0.075 + st.armsOut * 0.22 + (armed && this.stance === 'staff' ? 0.03 : 0)) * s;
    const armLen = (h.limb!.l1 + h.limb!.l2);
    const armScale = armLen / 0.56;
    // The low shoulder in a lean still needs room for the arm under it.
    const lean = Math.max(0, -side * this.posture.roll) * armLen * 0.8;
    h.target.set(
      shoulder.x + side * (spread + lean) - side * run * mv * 0.045 * s,
      shoulder.y - armLen * (lerp(0.94, 0.62, run * mv) - st.armLift) + elbowLift * (0.5 + 0.5 * swing),
      shoulder.z + (swing * sw + bendFwd) * armScale + 0.03 * s,
    );
    if (st.twitch > 0) {
      h.target.x += noise1(this.time * 5 + side * 9 + this.seed) * 0.02 * s * st.twitch;
      h.target.z += noise1(this.time * 4 + side * 5 + this.seed) * 0.03 * s * st.twitch;
    }
    if (this.plan === 'hop') {
      h.target.x += side * 0.14 * s;
      h.target.y += 0.12 * s;
    }
    if (side > 0 ? this.armGoneR : this.armGoneL) {
      // The surviving arm overcompensates for the missing counterweight.
      h.target.z += swing * sw * 0.7;
      h.target.x += side * 0.06 * s;
    }
    if (this.blockHold > 0.01 && !a) {
      vB.set(side * -0.06 * s, 0.14 * s, 0.26 * s).applyQuaternion(this.chestQ).add(this.chestPos);
      h.target.lerp(vB, clamp(this.blockHold * 2));
    }
    if (a) this.actionHand(h, a, at, shoulder);
    // Outward stays relative to the ribs through a twist. A fixed rearward
    // elbow pole flips when an overhead wind-up passes through it.
    if (a || this.blockHold > 0.01) {
      const windup = a?.kind === 'throw' || a?.kind === 'leap';
      h.pole.set(side, windup ? -0.85 : -0.45, windup ? -1.1 : -0.32).applyQuaternion(this.chestQ);
    }
  }

  /** 0..1 how far the gun has been brought in for the reload: up over the first sixth, back down over the last. */
  private reloadEnvelope(): number {
    if (this.reloadFor <= 0 || !this.carry?.reload) return 0;
    const u = this.reloadT / this.reloadFor;
    return smooth(clamp(u / 0.16)) * smooth(clamp((1 - u) / 0.14));
  }

  /**
   * Where the off hand is through a reload, into `hand` (which holds the fore grip's place on the way in): the places it
   * goes (the well, the belt pouch, the action, over the shoulder) and the beats between them.
   */
  private reloadHand(r: ReloadPose, hand: THREE.Vector3): void {
    const s = this.L / 1.85;
    const u = this.reloadT / this.reloadFor;
    const onGun = (p: readonly [number, number, number], out: THREE.Vector3, dz = 0) => out.set(p[0] * s, p[1] * s, (p[2] + dz) * s).applyQuaternion(this.weaponQ).add(this.weaponPos);
    const fore = _reload[0]!.copy(hand);
    const at = onGun(r.at, _reload[1]!);
    const charge = onGun(r.charge ?? r.at, _reload[2]!);
    const pulled = onGun(r.charge ?? r.at, _reload[3]!, -0.07);
    const pouch = _reload[4]!.set(0.2 * s, 0.0, 0.17 * s).applyQuaternion(this.pelvisQ).add(this.pelvisPos);
    const back = _reload[5]!.set(0.36 * s, 0.5 * s, -0.16 * s).applyQuaternion(this.chestQ).add(this.chestPos);
    const pushed = onGun(r.at, _reload[6]!, -0.17);
    const go = (from: THREE.Vector3, to: THREE.Vector3, a: number, b: number): boolean => {
      if (u >= b) return false;
      const t = smooth(clamp((u - a) / (b - a)));
      hand.lerpVectors(from, to, t);
      // Sweep over the shoulder on the way to the pack and back.
      if (to === back || from === back) hand.addScaledVector(_palmF.set(0.08, 0.26, 0).applyQuaternion(this.chestQ), 4 * t * (1 - t) * s);
      return true;
    };
    switch (r.kind) {
      case 'mag':
        void (go(fore, at, 0, 0.17) || go(at, pouch, 0.17, 0.36) || go(pouch, at, 0.36, 0.56) || go(at, at, 0.56, 0.66)
          || go(at, charge, 0.66, 0.79) || go(charge, pulled, 0.79, 0.88) || go(pulled, fore, 0.88, 1.001));
        break;
      case 'belt':
        void (go(fore, charge, 0, 0.12) || go(charge, charge, 0.12, 0.2) || go(charge, at, 0.2, 0.3) || go(at, pouch, 0.3, 0.46)
          || go(pouch, at, 0.46, 0.64) || go(at, charge, 0.64, 0.76) || go(charge, at, 0.76, 0.84) || go(at, fore, 0.84, 1.001));
        break;
      case 'rocket':
        void (go(fore, back, 0, 0.22) || go(back, back, 0.22, 0.3) || go(back, at, 0.3, 0.55) || go(at, pushed, 0.55, 0.68)
          || go(pushed, pushed, 0.68, 0.74) || go(pushed, fore, 0.74, 1.001));
        break;
      case 'vent':
        void (go(fore, at, 0, 0.18) || go(at, charge, 0.18, 0.3) || go(charge, at, 0.3, 0.42) || go(at, charge, 0.42, 0.6)
          || go(charge, pulled, 0.6, 0.76) || go(pulled, fore, 0.76, 1.001));
        break;
      default:
        break;
    }
  }

  /** Target for the wrist that puts the grip socket at the weapon origin. */
  private gripToHand(out: THREE.Vector3): void {
    qB.copy(this.weaponQ).multiply(qC.copy(this.grip!.socketRot).invert());
    vC.copy(this.grip!.socketPos).applyQuaternion(qB);
    out.copy(this.weaponPos).sub(vC);
  }

  private actionHand(h: Hand, a: ActionState, t: number, shoulder: THREE.Vector3): void {
    const side = h.side;
    // The limb is already scaled to this character.
    const reach = (h.limb!.l1 + h.limb!.l2) / 0.56;
    const striker = side === a.flip;
    switch (a.kind) {
      case 'attackMelee': {
        const w = key(t, C.attackMelee6);
        if (striker) {
          const x = side * key(t, C.attackMelee7);
          const y = key(t, C.attackMelee8);
          const z = key(t, C.attackMelee9);
          this.reachTo(h, shoulder, reach, x, y, z, w);
        } else this.reachTo(h, shoulder, reach, side * 0.12, -0.18, 0.24, w * 0.7);
        break;
      }
      case 'attackHeavy': {
        const w = key(t, C.attackHeavy5);
        const y = key(t, C.attackHeavy6);
        const z = key(t, C.attackHeavy7);
        this.reachTo(h, shoulder, reach, -side * 0.1, y, z, w);
        break;
      }
      case 'throw': {
        if (!striker) { this.reachTo(h, shoulder, reach, side * 0.1, 0.05, 0.4, key(t, C.throw6)); break; }
        const w = key(t, C.throw7);
        this.reachTo(h, shoulder, reach, side * 0.18, key(t, C.throw8), key(t, C.throw9), w);
        break;
      }
      case 'leap':
        // Arms load behind the body in the crouch, then drive up and forward with the jump.
        this.reachTo(h, shoulder, reach, side * 0.2, key(t, C.leap4), key(t, C.leap5), key(t, C.leap6));
        break;
      case 'land':
        this.reachTo(h, shoulder, reach, side * 0.24, key(t, C.land3), 0.14, key(t, C.land4));
        break;
      case 'roar':
        // Claws low and wide, thrown back as the chest opens.
        this.reachTo(h, shoulder, reach, side * key(t, C.roar5), key(t, C.roar6), key(t, C.roar7), key(t, C.roar8));
        break;
      case 'stagger':
        this.reachTo(h, shoulder, reach, side * 0.24, key(t, C.stagger6), key(t, C.stagger7), key(t, C.stagger8));
        break;
      case 'block':
        this.reachTo(h, shoulder, reach, -side * 0.18, 0.12, 0.28, key(t, C.block2));
        break;
      case 'deathStumble':
        if (a.fall) {
          const brace = side * a.fall.side > 0;
          // Reach with the falling side while the far arm counterbalances.
          // Clutching a wound can still take over this target.
          const arc = smooth(clamp(t / 0.36));
          const across = brace ? 0.36 + arc * 0.13 : 0.60 - arc * 0.36;
          const down = brace ? -0.57 - 0.21 * arc : -0.02 - 0.44 * arc;
          this.reachTo(h, shoulder, reach, side * across, down, 0.23 + a.fall.forward * 0.37, key(t, C.deathStumble3));
        } else {
          this.reachTo(h, shoulder, reach, side * (0.2 + Math.sin(this.time * 9 + side) * 0.08), -0.34 + Math.sin(this.time * 7) * 0.1, 0.16, key(t, C.deathStumble3));
        }
        break;
      default:
        break;
    }
  }

  /** Moves a hand target toward a point given in chest axes from the shoulder, in units of arm length. */
  private reachTo(h: Hand, shoulder: THREE.Vector3, reach: number, x: number, y: number, z: number, w: number): void {
    vB.set(x * reach, y * reach, z * reach).applyQuaternion(this.chestQ).add(shoulder);
    h.target.lerp(vB, w);
  }

  /** On the floor but not going anywhere: propped on an elbow behind a pistol, or curled up over the wound. */
  private lyingHand(h: Hand, armed: boolean, shoulder: THREE.Vector3): void {
    const { prop, curl } = this.posture.live;
    const s = this.L / 1.85;
    const side = h.side;
    if (prop > 0.001) {
      if (side < 0 && armed) {
        this.gripToHand(vB);
        vC.set(-0.6, -0.8, 0);
      } else if (side > 0 && !armed) {
        // The gun is in the left hand: it points where that arm does.
        vB.set(Math.sin(this.aimYaw) * Math.cos(this.aimPitch), Math.sin(this.aimPitch), Math.cos(this.aimYaw) * Math.cos(this.aimPitch)).multiplyScalar((h.limb!.l1 + h.limb!.l2) * 0.93).add(shoulder);
        vC.set(0.6, -0.8, 0);
      } else {
        vB.set(shoulder.x - side * 0.04 * s, 0.04 * s, shoulder.z + 0.24 * s);
        vC.set(side * 0.35, -1, -0.1);
      }
      h.target.lerp(vB, prop);
      h.pole.lerp(vC, prop);
    }
    if (curl > 0.001) {
      // Both hands in at his belly; `clutch` puts one on the wound itself. The fingers work at it, weaker and weaker.
      vB.set(-side * 0.02, -0.2 + 0.015 * Math.sin(this.time * 2.1 + side), 0.27).multiplyScalar(s).applyQuaternion(this.chestQ).add(this.chestPos);
      vB.y = Math.max(vB.y, 0.05 * s);
      h.target.lerp(vB, curl);
      h.pole.lerp(vC.set(side * 0.5, -0.3, -0.8).applyQuaternion(this.chestQ), curl);
    }
  }

  private crawlHand(h: Hand, dt: number): void {
    const s = this.L / 1.85;
    const yaw = this.yaw;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const phase = (this.crawlPhase + (h.side > 0 ? 0 : 0.5)) % 1;
    const reach = (h.limb!.l1 + h.limb!.l2) * 0.86;
    const moving = this.moveBlend > 0.3;
    const off = this.armGoneL || this.armGoneR ? 0 : h.side * 0.17 * s;
    const fwd = reach * 1.05 - 0.05 * s;
    if (moving && phase > 0.55 && !h.swinging) {
      h.swinging = true;
      h.t = 0;
      h.from.copy(h.planted);
    }
    // Reach ahead of the chest, in the movement frame.
    const tx = this.frame.x + off * c + fwd * sn, tz = this.frame.z - off * sn + fwd * c;
    if (h.swinging) {
      h.t = Math.min(1, h.t + dt / 0.28);
      h.planted.lerpVectors(h.from, vB.set(tx, this.frame.y + 0.03 * s, tz), smooth(h.t));
      h.planted.y += Math.sin(Math.PI * h.t) * 0.16 * s;
      if (h.t >= 1) {
        h.swinging = false;
        this.onFootstep?.(h.planted.x, h.planted.y, h.planted.z, 0.25);
      }
    } else if (h.planted.lengthSq() < 1e-6 || h.planted.distanceTo(vB.set(tx, this.frame.y, tz)) > reach * 1.8) {
      h.planted.set(tx, this.frame.y + 0.03 * s, tz);
    }
    // World frame to character frame.
    const dx = h.planted.x - this.frame.x, dz = h.planted.z - this.frame.z;
    h.target.set(dx * c - dz * sn, h.planted.y - this.frame.y, dx * sn + dz * c);
    h.pole.set(h.side * 1, 0.5, -0.4);
  }

  private poseLegs(lod: number): void {
    const yaw = this.yaw;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const f of this.feet) {
      const limb = f.limb;
      if (!limb) continue;
      if (this.planBlend > 0.5) {
        this.trailLeg(f);
        continue;
      }
      vA.copy(f.hipOffset).applyQuaternion(this.pelvisQ).add(this.pelvisPos);
      const correction = this.footing?.swing(f.side);
      const dx = f.pos.x - this.frame.x + (correction?.x ?? 0), dz = f.pos.z - this.frame.z + (correction?.z ?? 0);
      vB.set(dx * c - dz * s, f.pos.y + (correction?.y ?? 0) - this.frame.y, dx * s + dz * c);
      this.posture.foot(f.side, this.L, this.moveBlend, vB);
      vB.z += this.dread.edge * this.L;
      if (lod === 0 && f.roll > 0.01) {
        // Pivot the ankle around the ball of the foot.
        const toe = this.L * 0.075;
        const sinR = Math.sin(f.roll), cosR = Math.cos(f.roll);
        const fy = wrap(f.yaw - yaw);
        const fx = Math.sin(fy), fz = Math.cos(fy);
        vB.x += fx * toe * (1 - cosR);
        vB.z += fz * toe * (1 - cosR);
        vB.y += toe * sinR;
      }
      const footYaw = wrap(f.yaw - yaw) * 0.7;
      // Knees point where the foot points, splayed outward a touch.
      vC.set(Math.sin(footYaw) + f.side * 0.14, 0.16, Math.cos(footYaw));
      if (this.footing?.active) {
        const compression = f.side > 0 ? this.footing.bendL : this.footing.bendR;
        vC.x += f.side * 0.45 * compression;
      }
      if (this.chain?.active) {
        const { down } = this.chain;
        const local = Math.max(0, this.chain.kneeLoad(f.side));
        vC.x += f.side * (0.39 * local + 0.17 * down.pressure) * (1 - 0.5 * this.moveBlend);
      }
      limb.solve(vA, this.pelvisQ, vB, vC);
      const pitch = (f.planted ? f.roll : f.pitch) + this.posture.toe(f.side, this.moveBlend);
      qEuler(qD, pitch, footYaw, 0);
      limb.setEnd(qD);
    }
    const stump = this.plan === 'hop' ? (this.feet[0]!.limb ? this.feet[1]! : this.feet[0]!) : null;
    if (stump) {
      // Whatever is left of the missing leg dangles and swings with the hops.
      const thigh = stump.side > 0 ? H.thighL : H.thighR;
      if (!this.hidden(thigh)) qEuler(this.bones[thigh]!.quaternion, -0.35 + Math.sin(this.phase * TAU) * 0.3, 0, stump.side * 0.08);
    }
  }

  private stepClip(dt: number): void {
    const kind = this.clipKind!;
    this.clipU = Math.min(1, this.clipU + dt / this.clipSeconds);
    const u = this.clipU;
    // Standing has already been posed. The last stretch of a clip fades into it, feet and all.
    const out = smooth(clamp((u - (1 - GETUP_RELEASE)) / GETUP_RELEASE));
    const bones = this.bones;
    if (out > 0) {
      for (let i = 0; i < bones.length; i++) this.restQ[i]!.copy(bones[i]!.quaternion);
      this.restHips.copy(bones[H.hips]!.position);
    }
    this.poseClip(kind, u, this.clipFlip, this.clipHurt);
    if (out > 0) {
      for (let i = 0; i < bones.length; i++) bones[i]!.quaternion.slerp(this.restQ[i]!, out);
      bones[H.hips]!.position.lerp(this.restHips, out);
    }
    if (u >= 1) this.clipKind = null;
  }

  /** Writes one frame of a get-up onto the bones. Works in the same character space as the rest of the animator. */
  private poseClip(kind: GetUpKind, u: number, flip: number, hurt: number): void {
    const p = clipPose;
    sampleGetUp(kind, u, p);
    const s = this.L / 1.85;
    // Effort shows as a body that shakes and sags under its own weight, most of all halfway up.
    const strain = hurt * Math.sin(Math.PI * u);
    const shake = Math.sin(this.time * 17 + this.seed) * Math.sin(this.time * 5.3) * strain;
    this.pelvisPos.set((p.hips.x + shake * 0.012) * flip * s, (p.hips.y - strain * 0.03) * s, p.hips.z * s);
    qEuler(this.pelvisQ, p.pitch, 0, (p.roll + shake * 0.05) * flip);
    const hips = this.bones[H.hips]!;
    hips.position.copy(this.pelvisPos);
    hips.quaternion.copy(this.pelvisQ);

    const ch = this.chest, hd = this.head;
    const bend = p.bend + strain * 0.1;
    const spineQ = this.bones[H.spine]!.quaternion;
    const chestQ = this.bones[H.chest]!.quaternion;
    const ht = this.hitTrunk;
    qEuler(spineQ, bend * 0.45 + ht.x * 0.45, ht.y * 0.45, ht.z * 0.45);
    qEuler(chestQ, bend * 0.55 + ch.x * 0.6 + ht.x * 0.55, ch.y * 0.6 + ht.y * 0.55, ch.z * 0.6 + ht.z * 0.55);
    this.chestQ.copy(this.pelvisQ).multiply(spineQ).multiply(chestQ);
    this.chestPos.copy(this.bones[H.spine]!.position).applyQuaternion(this.pelvisQ).add(this.pelvisPos);
    qA.copy(this.pelvisQ).multiply(spineQ);
    this.chestPos.add(vA.copy(this.bones[H.chest]!.position).applyQuaternion(qA));
    if (!this.headGone) {
      qEuler(this.bones[H.neck]!.quaternion, p.head * 0.45 + hd.x * 0.4, hd.y * 0.4, hd.z * 0.4);
      qEuler(this.bones[H.head]!.quaternion, p.head * 0.55 + hd.x * 0.7, hd.y * 0.7, hd.z * 0.7);
    }

    const armed = this.rightHandBusy;
    for (const h of this.hands) {
      if (!h.limb || this.hidden(h.side > 0 ? H.upperArmL : H.upperArmR)) continue;
      const leading = h.side === flip;
      vA.copy(h.limb.a.position).applyQuaternion(this.chestQ).add(this.chestPos);
      const armLen = h.limb.l1 + h.limb.l2;
      // A hand with a gun in it cannot push on anything, so it hugs the weapon in and the other arm does the work.
      if (armed && h.side < 0) h.target.set(-0.1 * s, 0.1 * s, 0.26 * s).applyQuaternion(this.chestQ).add(this.chestPos);
      else h.target.set(vA.x + h.side * 0.1 * s, vA.y - armLen * 0.92, vA.z + 0.05 * s);
      if (!(armed && h.side < 0)) {
        const key = leading ? p.leadHand : p.trailHand;
        vB.set(key.x * flip * s, key.y * s, key.z * s);
        h.target.lerp(vB, leading ? p.leadGrip : p.trailGrip);
      }
      h.pole.set(h.side * 0.7, 0.55, -0.4);
      if (this.clutchW > 0.01 && h.side === this.clutchHand) this.protect(h, armed, vA);
      h.limb.solve(vA, this.chestQ, h.target, h.pole);
      h.limb.relaxEnd();
    }

    for (const f of this.feet) {
      const limb = f.limb;
      if (!limb) continue;
      const leading = f.side === flip;
      const key = leading ? p.lead : p.trail;
      vA.copy(f.hipOffset).applyQuaternion(this.pelvisQ).add(this.pelvisPos);
      vB.set(key.x * flip * s, key.y * s, key.z * s);
      vC.set(f.side * 0.14, 0.16, 1).applyQuaternion(this.pelvisQ);
      limb.solve(vA, this.pelvisQ, vB, vC);
      qEuler(qD, leading ? p.leadToe : p.trailToe, 0, 0);
      limb.setEnd(qD);
    }
  }

  private blendSnapshot(dt: number): void {
    this.snapLeft = Math.max(0, this.snapLeft - dt);
    const keep = smooth(this.snapLeft / this.snapSeconds);
    const bones = this.bones;
    if (this.snapOffset) {
      // A difference from the animation (`resume`), fading as a critically damped spring let go at the speed it had:
      // (x + (v + w x) t) e^(-w t). The pose written this frame is turned by what is left of it.
      const x = this.offX!, u = this.offV!;
      const w = this.offRate;
      const t = this.snapSeconds - this.snapLeft;
      const e = Math.exp(-w * t) * smooth(Math.min(1, this.snapLeft / (this.snapSeconds * 0.25)));
      const n = bones.length;
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        vA.set((x[o]! + (u[o]! + w * x[o]!) * t) * e, (x[o + 1]! + (u[o + 1]! + w * x[o + 1]!) * t) * e, (x[o + 2]! + (u[o + 2]! + w * x[o + 2]!) * t) * e);
        const angle = vA.length();
        if (angle < 1e-5) continue;
        bones[i]!.quaternion.premultiply(qA.setFromAxisAngle(vA.divideScalar(angle), angle));
      }
      const o = n * 3;
      const hips = bones[H.hips]!.position;
      hips.x += (x[o]! + (u[o]! + w * x[o]!) * t) * e;
      hips.y += (x[o + 1]! + (u[o + 1]! + w * x[o + 1]!) * t) * e;
      hips.z += (x[o + 2]! + (u[o + 2]! + w * x[o + 2]!) * t) * e;
      return;
    }
    for (let i = 0; i < bones.length; i++) bones[i]!.quaternion.slerp(this.snapQ[i]!, keep);
    bones[H.hips]!.position.lerp(this.snapHips, keep);
  }

  /**
   * A blend moves joint angles and knows nothing about the floor, so an arm swinging from where it lay to where it goes
   * can pass through it, and on a shorter or bulkier body than the keys were made on, so can a knee. The hips ride up
   * by however much that would be.
   */
  private keepAboveFloor(share: number, clear: number): void {
    const { bones, root } = this;
    root.updateMatrixWorld(true);
    let low = Infinity;
    for (let i = 0; i < LOW_BONES.length; i++) {
      const b = LOW_BONES[i]!;
      if (!this.hidden(b)) low = Math.min(low, bones[b]!.matrixWorld.elements[13]!);
    }
    const under = root.position.y + clear - low;
    if (under > 0) bones[H.hips]!.position.y += under * share;
  }

  /** Every knee, foot, elbow and hand under the floor is swung up to it about the joint above. */
  private limbsAboveFloor(clear: number): void {
    const { bones, root } = this;
    root.updateMatrixWorld(true);
    for (let i = 0; i < LOW_BONES.length; i++) {
      const end = bones[LOW_BONES[i]!]!;
      if (!this.hidden(LOW_BONES[i]!)) swingUp(end.parent as THREE.Bone, end, root.position.y + clear);
    }
  }

  private trailLeg(f: Foot): void {
    const limb = f.limb!;
    const w = Math.sin(this.crawlPhase * TAU + f.side) * 0.12;
    qEuler(limb.a.quaternion, 0.15 + w, 0, f.side * 0.14);
    qEuler(limb.b.quaternion, 0.2, 0, 0);
    limb.relaxEnd();
    const { limp, prop, curl } = this.posture.live;
    const still = Math.max(prop, curl);
    const w2 = Math.max(Math.abs(limp), still);
    if (w2 < 0.001) return;
    // A wounded man's legs lie along the floor on their laces. The bad one is only cargo; the good one draws up and shoves.
    const good = still > 0.5 ? (f.side === (prop > 0.5 && this.grip && !this.armGoneR ? -1 : 1) ? prop * 0.75 + curl * (0.3 + 0.95 * this.dread.draw) : curl * (0.75 + 0.1 * Math.sin(this.time * 0.8 + this.seed)))
      : f.side * limp > 0 ? 0 : 0.5 + 0.5 * Math.sin(this.crawlPhase * TAU) * this.moveBlend;
    // Shot in it, it jerks: on his side the whole leg, on his front the shin, since a thigh drawn up from there goes into the floor.
    const jerk = this.hitLeg[f.side > 0 ? 0 : 1]!.x * (curl > 0.5 && good > 0.55 ? -1 : 1);
    const hip = good + jerk * curl;
    // Drawn up along the floor, knee out to the side; on his side, up in front of him, the under one kept out of the floor.
    limb.a.quaternion.slerp(qEuler(qB, 0.03 - (0.85 + 0.15 * curl) * hip, f.side * 1.35 * hip * (1 - curl), f.side * 0.1 + (f.side < 0 ? 0.35 * curl : 0)), w2);
    limb.b.quaternion.slerp(qEuler(qB, 0.02 + (0.9 + 0.4 * curl) * good + (1.5 - 0.2 * curl) * jerk, 0, 0), w2);
    limb.c.quaternion.slerp(qEuler(qB, 1.05 * (1 - 0.5 * good), 0, 0), w2);
  }
}

/** Ankle height at bind: the foot bone's position above the floor. */
function bindAnkle(bones: readonly THREE.Bone[]): number {
  return bones[H.hips]!.position.y + bones[H.thighL]!.position.y + bones[H.shinL]!.position.y + bones[H.footL]!.position.y;
}

/** 0..1: up from `from` over `rise` seconds, down from `to` over `fall`. */
function swell(u: number, from: number, rise: number, to: number, fall: number): number {
  return smooth(clamp((u - from) / rise)) * (1 - smooth(clamp((u - to) / fall)));
}

/** Smooth 1D noise, about -1..1. */
function noise1(x: number): number {
  return Math.sin(x) * 0.6 + Math.sin(x * 2.3 + 1.3) * 0.3 + Math.sin(x * 4.1 + 2.1) * 0.1;
}

