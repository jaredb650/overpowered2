/**
 * Rigid-body bone chains. A Rag is any set of bones driven by physics: a whole body, a severed arm, or the
 * top half of a bisected enemy all run through the same code.
 *
 * Every body's frame IS its bone's world frame (origin at the joint, identity at bind pose), so a joint
 * anchor on the child side is always the zero vector and limits read straight off relative rotation.
 *
 * Bones are driven by rotation only, down the hierarchy from the chain root. Whatever Rapier's joints do
 * under a rocket-sized impulse, the mesh cannot stretch, because bone lengths never change.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type PhysicsSystem } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Recovery } from '../core/recovery';
import { Gore6 } from '../core/gore6';
import { clamp, smoothstep } from '../core/math';
import { RestSupport } from './restSupport';
import { groups } from '../physics/Physics';
import { HumanoidBone as H, type BoneDef, type JointDef, type RigDef } from '../characters/rig';
import { CHIN_GROUPS, humanChain, protectedPair, RIB_GROUPS, shoulder, socketGroups } from './selfContact';
import { invInertia, JointMuscle, MASS_PASS, MuscleState, MuscleTuning, splitSwing, swingReach, swingTwist, WEIGHT_PASS } from './muscles';
import { MAX_BONES, rigInfo, type RigInfo } from './rigInfo';

export interface RagSource {
  readonly rig: RigDef;
  readonly root: THREE.Object3D;
  readonly bones: readonly THREE.Bone[];
  /** Joints snapped before this ragdoll existed. */
  isFractured?(bone: number): boolean;
  /** True when `bone` carries a rigid stand-in prop (e.g. a baked partial head) instead of skinned geometry. */
  hasStandIn?(bone: number): boolean;
}

/** Six floats per bone: linear then angular velocity, world space. */
export const SEED_STRIDE = 6;

export interface RagBuild {
  /** First bone of the chain. 0 for a whole body. */
  chainRoot: number;
  /** 1 for each bone in the chain. */
  mask: Uint8Array;
  /** Per-bone start velocity. Null starts at rest. */
  seeds: Float32Array | null;
  /** Membership for colliders. Bodies are CG.Ragdoll, loose limbs CG.Gib. */
  membership: number;
  collidesWith: number;
  restitution: number;
  friction: number;
  /** Total mass of this rig, of which the chain takes its share by volume. */
  massScale?: number;
  /** Runs the chain on the muscle layer. Without it, joints have hard limits and nothing else. */
  muscles?: boolean;
  /**
   * Killed in the air, so it falls at full gravity until it lands (`RagTuning.loftSpeed`). Left out, it is read from the
   * chain root's seed. A limb cut from a chain already falling takes that chain's, because its seed is that chain's speed.
   */
  lofted?: boolean;
  /**
   * Built at rest, with no bodies: a body put back from the far batch (mess.ts) lies as it lay until something wakes it.
   * `rest()` then gives it its fixed capsules.
   */
  asleep?: boolean;
}

/** What a chain at rest is to the bodies that land on it: the ragdolls' own group, and nothing else ever meets it. */
/**
 * A body at rest meets other bodies, limbs and halves (which are `Ragdoll` and `Gib`), and loose pieces (`Debris`:
 * chunks.ts gives them `Ragdoll` to meet in return), so meat, organs and ribs lie on a heap and not under it. Nothing
 * living, no bullet and no player: none of those has `Ragdoll` in what it meets.
 */
/**
 * A living body on its feet on its muscles (`Rag.living`, stage 4b) is in groups of its own. Its legs (`LIVING_LEG`) meet
 * the world alone. The rest of it (`LIVING_UPPER`) meets the world, the dead and loose limbs, whose filters name it, and
 * never another living body: the AI keeps them apart as it always has, and where they brush they pass, as animated bodies
 * do. The world's own colliders meet every group.
 */
const LIVING_LEG = 1 << 10;
const LIVING_UPPER = 1 << 11;
const LIVING_LEGS = groups(LIVING_LEG, CG.World);
const LIVING_UPPERS = groups(LIVING_UPPER, CG.World | CG.Ragdoll | CG.Gib);
const REST_GROUPS = groups(CG.Ragdoll, CG.Ragdoll | CG.Gib | CG.Debris | LIVING_UPPER);

const tempoFlag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('raggrav');
/** `?raggrav=0.75` sets the tempo dial at load, held to 0.5..1. Left out, or not a number, it is 1. */
const TEMPO = tempoFlag !== null && tempoFlag.trim() !== '' && Number.isFinite(Number(tempoFlag)) ? clamp(Number(tempoFlag), 0.5, 1) : 1;

/** Joint feel. All rates are 1/seconds, applied through exp() so they do not depend on the step length. */
/**
 * How far a hit's spin (`ragdollTorque`) lifts the top speed it may throw a body at, from `RagTuning.maxShoveSpeed` (0) to
 * `maxBlastSpeed` (1), reached at 2.2: the Hyper Mag's 2.4 is there. Past 2.4 (the Mattock's spin, weapons/mattock.ts: 3.8 up
 * close, more with the momentum it bled) it goes on, half a step a unit, to 2: 1.7 (13.5 m/s) for the Mattock point blank, up to
 * 15 m/s with a bled jump behind it.
 */
export function throwShare(torque: number): number {
  if (torque <= 2.4) return Math.min(Math.max(torque / 2.2, 0), 1);
  return Math.min(1 + (torque - 2.4) * 0.5, 2);
}

/**
 * A chain thrown at this speed or more (m/s) gets swept collision on every part, so a body flying at a flying knee's 60 m/s
 * (2026-12-06) meets the wall instead of passing through it in one physics step; off again once it slows under `CCD_OFF`.
 */
export const CCD_ON = 18;
export const CCD_OFF = 9;

export const RagTuning = {
  /**
   * The tempo of a fall: the share of world gravity a body falls under, 0.5..1. World gravity is 19, about twice the real
   * thing, so at 1 every fall plays 1.41 times faster than real, and at 0.5 a body falls at real gravity. Throws keep their
   * distance, because range is v²/g: what moves a body (a blast, a shove, a round, a limb's spin, a topple, a gib) is scaled
   * by the square root, `Rag.throwScale`, and so are the speeds that count as a landing. Friction is not touched: its grip
   * comes down with the weight, as it would, so a throw slides as far. Loose chunks stay at world gravity. 1 is the game as
   * it was. `?raggrav=` sets it at load.
   */
  gravityScale: TEMPO,
  /** A chain seeded moving up or down faster than this, in m/s, was killed in the air and falls at full gravity until it lands. */
  loftSpeed: 2,
  /**
   * Upward speed the whole chain gains in one frame, in m/s, that counts as that landing. Gravity only ever takes it away,
   * however long the frame, so only the floor gives it; a frame in which gore pushed the chain is not read.
   */
  landThud: 0.5,
  /** Base relative damping across a joint. High enough that nothing flutters. */
  jointDamping: 7,
  /** Radians past each limit a snapped hinge opens to, and how far a snapped ball joint swings. */
  brokenHinge: 1.5,
  brokenCone: Math.PI,
  /**
   * Extra damping just after death, fading over `toneFade` seconds, so a body sags instead of snapping. It
   * comes in over `toneRise` rather than at once, or it would eat the motion the animation handed over.
   */
  toneDamping: 16,
  toneFade: 0.35,
  toneRise: 0.06,
  /** Extra damping once a body is nearly still. Kills the last jitter so it can freeze. */
  restDamping: 24,
  /** Fraction of a limit violation removed per step, and the fastest it may be corrected in rad/s. */
  limitBeta: 0.3,
  limitMaxSpeed: 4,
  /** Limits take hold over this long. A running stride starts past them, and must not get yanked back at death. */
  limitRise: 0.25,
  /** Twist stops being meaningful as swing nears a half turn, so its limit fades out between these. */
  twistFadeStart: 1.2,
  twistFadeEnd: 2.2,
  /** Below this speed for `quietTime`, the whole body starts losing spin. Nothing dead whirls in place. */
  quietSpeed: 0.7,
  quietTime: 0.2,
  quietDamping: 18,
  /** After this long quiet, limits let go: an arm wedged past its limit by the floor should stay wedged. */
  limitsOffAfter: 0.5,
  linearDamping: 0.08,
  angularDamping: 0.75,
  /** Hit capsules are generous for gunplay. Colliders are slimmer so limbs rest on the mesh surface. */
  colliderScale: 0.88,
  /**
   * A body's own parts meet each other (a chest cannot turn down through its thighs, an arm lies on the trunk), but not
   * across a joint, and not two parts already this close (m) when the chain is built or a living body falls: those would
   * be thrown apart at once. See `Rag.ignoreTouching`.
   */
  selfMargin: 0.01,
  /**
   * Bones with a `collider` rest on that, not on their hit capsule: a foot on a ball at the heel, so a dead shin cannot
   * stand up by itself on its sole. Off with `?weight=0`.
   */
  heelFeet: WEIGHT_PASS,
  /**
   * Hard ceiling on any single body's speed change from one impulse. A forearm is a few kilos, so this is what keeps it on.
   * At 9 a 20 N·s round put 8.7 m/s on a 2.3 kg forearm and flipped it. 9 with `?mass=0`.
   */
  maxImpulseSpeed: MASS_PASS ? 6 : 9,
  /** Fastest a blast can throw a whole chain, in m/s, times `Rag.throwScale`. At this speed a body lands about 5 m out. */
  maxBlastSpeed: 10,
  /** A body already moving this fast takes no more from a shove, or six pellets in a row would add up to a rocket. Times `Rag.throwScale`. */
  maxShoveSpeed: 5,
  /** Metres added to a blast's height when aiming a throw, and the least a throw climbs per metre it goes out. Thrown flat, feet and friction stop a body inside a metre. */
  blastLift: 1.2,
  blastClimb: 0.75,
  maxSeedSpeed: 14,
  maxSeedSpin: 18,
};

/** Asymmetric swing limits for joints that do not reach equally in all directions. Radians. */
export interface SwingShape {
  forward: number;
  back: number;
  out: number;
  in: number;
  /** +1 on the character's left. Flips which sign of z is outward. */
  side: number;
}

function swingShape(def: BoneDef): SwingShape | null {
  const cone = def.joint?.cone ?? 0;
  const side = def.offset[0] >= 0 ? 1 : -1;
  if (def.name.startsWith('thigh')) return { forward: cone * 1.3, back: 0.4, out: 0.9, in: 0.3, side };
  if (def.name.startsWith('upperArm')) return { forward: cone, back: 0.9, out: cone, in: 0.6, side };
  return null;
}

export class RagPart {
  bone = -1;
  body!: RAPIER.RigidBody;
  parent: RagPart | null = null;
  joint: RAPIER.ImpulseJoint | null = null;
  hinge = false;
  /** Welded rigidly to its parent (a partial-head stand-in seated inside the neck collar). */
  fixed = false;
  cone = 0;
  twist = 0;
  shape: SwingShape | null = null;
  /** Where this joint sits on the parent, in the parent's frame. */
  refreshMass(): void {
    this.mass = this.body.mass();
    this.body.localCom(this.com);
    const inv = this.body.invPrincipalInertia();
    this.invI.set(inv.x, inv.y, inv.z);
    const frame = this.body.principalInertiaLocalFrame();
    this.frame.set(frame.x, frame.y, frame.z, frame.w);
  }

  readonly anchor = new THREE.Vector3();
  /** Twist axis in bind space, which is both parent and child local space at rest. */
  readonly axis = new THREE.Vector3(0, 1, 0);
  /** Diagonal inverse inertia in the principal frame. */
  readonly invI = new THREE.Vector3();
  readonly frame = new THREE.Quaternion();
  mass = 1;
  /** Centre of mass in the body's frame. */
  readonly com = new THREE.Vector3();
  /** Null when the chain runs on hard limits. */
  muscle: JointMuscle | null = null;
  /** Speed at the last measure. */
  speed = 0;
  /** Previous frame's linear velocity for gravity-compensated vector Δv impact detection. */
  readonly prevV = new THREE.Vector3();
  hasPrevV = false;
  /** Gravity-compensated speed change |Δv| this frame, and its direction (pointing away from the obstacle). */
  dv = 0;
  readonly dvDir = new THREE.Vector3();
  /** World time this individual part may next emit a secondary impact sound. */
  nextImpactAt = 0;
  /** Spatial stutter tracking: suppresses repeated micro-contacts at the same wall/corner point. */
  readonly lastImpactPos = new THREE.Vector3();
  lastImpactAt = -10;
  stutterCount = 0;
  /** Scratch filled each step. */
  readonly q = new THREE.Quaternion();
  readonly p = new THREE.Vector3();
  readonly w = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  readonly tau = new THREE.Vector3();
  /** Linear impulse for this step. Zero unless a ligament is at work, so it rarely crosses into Rapier. */
  readonly push = new THREE.Vector3();
}

/**
 * Seating limits for a rigid stand-in prop (partial head) welded onto the neck: keeps the flat cut bottom tucked inside
 * the collar so it never rolls loosely or exposes its underside, while still preserving a slight natural head angle.
 */
const STAND_IN_SEAT_CONE = 0.22;
const STAND_IN_SEAT_TWIST = 0.24;
const STAND_IN_HARD_CONE = 0.30;
const STAND_IN_HARD_TWIST = 0.32;

const _pos: THREE.Vector3[] = Array.from({ length: MAX_BONES }, () => new THREE.Vector3());
const _rot: THREE.Quaternion[] = Array.from({ length: MAX_BONES }, () => new THREE.Quaternion());
const _lpos: THREE.Vector3[] = Array.from({ length: MAX_BONES }, () => new THREE.Vector3());
const _lrot: THREE.Quaternion[] = Array.from({ length: MAX_BONES }, () => new THREE.Quaternion());
const _wq: THREE.Quaternion[] = Array.from({ length: MAX_BONES }, () => new THREE.Quaternion());
const _scale = new THREE.Vector3();
const _rootPos = new THREE.Vector3();
const _rootRot = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _q4 = new THREE.Quaternion();
const _inv = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _vec = { x: 0, y: 0, z: 0 };
const _zero = { x: 0, y: 0, z: 0 };
const _yAxis = { x: 0, y: 1, z: 0 };
/** Scratch for `Rag.ignoreTouching` and `Rag.suppressAllContacts`: each collider of up to two chains as a segment and a radius. */
const MAX_SEGS = 128;
const _segA = Array.from({ length: MAX_SEGS }, () => new THREE.Vector3());
const _segB = Array.from({ length: MAX_SEGS }, () => new THREE.Vector3());
const _segR = new Float32Array(MAX_SEGS);
const _segFrom = new Int32Array(MAX_BONES * 2);
const _segTo = new Int32Array(MAX_BONES * 2);
const _partVol = new Float64Array(MAX_BONES);
const _partMassScale = new Float64Array(MAX_BONES);
const _sd1 = new THREE.Vector3();
const _sd2 = new THREE.Vector3();
const _sdr = new THREE.Vector3();

/** One number for a pair of bones, either way round. */
export function pairKey(a: number, b: number): number {
  return a < b ? a * 1024 + b : b * 1024 + a;
}

/** Squared distance between segments p1-q1 and p2-q2 (Ericson, Real-Time Collision Detection 5.1.9). */
export function segmentDistSq(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3): number {
  const d1 = _sd1.copy(q1).sub(p1);
  const d2 = _sd2.copy(q2).sub(p2);
  const r = _sdr.copy(p1).sub(p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  let s = 0;
  let t = 0;
  if (a <= 1e-10 && e <= 1e-10) return r.dot(r);
  if (a <= 1e-10) {
    t = clamp(f / e);
  } else {
    const c = d1.dot(r);
    if (e <= 1e-10) {
      s = clamp(-c / a);
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      s = denom > 1e-10 ? clamp((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a);
      }
    }
  }
  const x = p1.x + d1.x * s - (p2.x + d2.x * t);
  const y = p1.y + d1.y * s - (p2.y + d2.y * t);
  const z = p1.z + d1.z * s - (p2.z + d2.z * t);
  return x * x + y * y + z * z;
}
const _id = { x: 0, y: 0, z: 0, w: 1 };

function readPose(src: RagSource, count: number, chainMask: Uint8Array | null): void {
  src.root.updateMatrixWorld(true);
  for (let i = 0; i < count; i++) {
    if (chainMask && chainMask[i] !== 1) continue;
    src.bones[i]!.matrixWorld.decompose(_pos[i]!, _rot[i]!, _scale);
  }
}

/**
 * Estimates each bone's velocity by stepping the animation a moment ahead and differencing, then restoring
 * the pose. It needs no per-frame tracking of living characters, so the cost is paid only at the moment of
 * death, and it captures whatever the animation is doing: stride, flinch, recoil.
 *
 * `velocity` is added to every bone, as if the whole pose slid along with it. With `walk` the root moves along it over the
 * step instead, and an animator that plants its feet in the world (`HumanoidAnimator`) leaves a planted foot where it is:
 * a living body losing its balance at 4 m/s started its planted feet sliding at 4 m/s, 0.06 m a frame.
 */
export function measureAnimVelocity(
  src: RagSource, anim: { update(dt: number, lod: number, probing?: boolean): void; catchUp?(): void }, velocity: THREE.Vector3 | null | undefined, out: Float32Array,
  walk = false,
): void {
  const n = src.rig.bones.length;
  const h = 1 / 90;
  // A far body's pose can be frames old, drawn under a root that has moved on since. Read from the present one.
  anim.catchUp?.();
  // Animators can move the root too, for foot planting. That belongs to this probe, not to the pose.
  _rootPos.copy(src.root.position);
  _rootRot.copy(src.root.quaternion);
  readPose(src, n, null);
  for (let i = 0; i < n; i++) {
    const b = src.bones[i]!;
    _lpos[i]!.copy(b.position);
    _lrot[i]!.copy(b.quaternion);
    _wq[i]!.copy(_rot[i]!);
    out[i * SEED_STRIDE] = _pos[i]!.x;
    out[i * SEED_STRIDE + 1] = _pos[i]!.y;
    out[i * SEED_STRIDE + 2] = _pos[i]!.z;
  }
  if (walk && velocity) src.root.position.addScaledVector(velocity, h);
  anim.update(h, 0, true);
  readPose(src, n, null);
  const vx = walk ? 0 : velocity?.x ?? 0;
  const vy = walk ? 0 : velocity?.y ?? 0;
  const vz = walk ? 0 : velocity?.z ?? 0;
  const maxV = RagTuning.maxSeedSpeed;
  const maxW = RagTuning.maxSeedSpin;
  for (let i = 0; i < n; i++) {
    const o = i * SEED_STRIDE;
    _a.set(_pos[i]!.x - out[o]!, _pos[i]!.y - out[o + 1]!, _pos[i]!.z - out[o + 2]!).divideScalar(h).clampLength(0, maxV);
    out[o] = _a.x + vx;
    out[o + 1] = _a.y + vy;
    out[o + 2] = _a.z + vz;
    _q.copy(_wq[i]!).conjugate().premultiply(_rot[i]!);
    if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
    _a.set(_q.x, _q.y, _q.z).multiplyScalar(2 / h).clampLength(0, maxW);
    out[o + 3] = _a.x;
    out[o + 4] = _a.y;
    out[o + 5] = _a.z;
    const b = src.bones[i]!;
    b.position.copy(_lpos[i]!);
    b.quaternion.copy(_lrot[i]!);
  }
  src.root.position.copy(_rootPos);
  src.root.quaternion.copy(_rootRot);
  src.root.updateMatrixWorld(true);
}

/** Linear motion only, for a limb cut from something that has no animation worth sampling. */
export function fillVelocity(count: number, velocity: THREE.Vector3 | null | undefined, out: Float32Array): void {
  out.fill(0, 0, count * SEED_STRIDE);
  if (!velocity) return;
  for (let i = 0; i < count; i++) {
    out[i * SEED_STRIDE] = velocity.x;
    out[i * SEED_STRIDE + 1] = velocity.y;
    out[i * SEED_STRIDE + 2] = velocity.z;
  }
}

/**
 * Every ragdoll part solves contacts with every other, its own body's included (`Rag.ignoreTouching` takes out the pairs
 * that must not). Until the owner's "abstract pile" report (2026-12-02) each body had a solver bit its own parts left out,
 * so a body's parts passed through each other and only its ligaments kept its shape.
 */
const SOLVER_GROUPS = groups(0xffff, 0xffff);

export class Rag {
  private static nextUid = 1;
  /** Stable numeric identifier across frames for continuous scrape loop tracking. */
  readonly uid = Rag.nextUid++;
  readonly parts: RagPart[] = [];
  readonly info: RigInfo;
  /** Bones in the chain, parents before children. */
  private order: number[] = [];
  /** The chain's bones, parents first (the order `drive` poses them in). */
  get boneOrder(): readonly number[] {
    return this.order;
  }
  /** Bone index to its RagPart, or null when it rides on another bone. */
  private partOf: (RagPart | null)[] = [];
  /** The chain root's frame when it has no body of its own: the transform from it to `rootPart`. */
  private readonly viaPos = new THREE.Vector3();
  private readonly viaRot = new THREE.Quaternion();
  private rootPart!: RagPart;
  /** Chain root's parent, relative to the source root. */
  private readonly parentPos = new THREE.Vector3();
  private readonly parentRotInv = new THREE.Quaternion();
  age = 0;
  /** All tone went at once: a lethal headshot. Only joints and ligaments are left, and nothing eases the drop. */
  slack = false;
  private braced = false;
  /** Seconds spent below the settle speed. */
  calm = 0;
  /** Seconds with almost no linear motion, however much anything is spinning. */
  quiet = 0;
  /** Highest body speed seen this frame. */
  speed = 0;
  /** Momentum the whole chain lost this frame. Joints and muscles are internal and cancel, so only contact shows. */
  thud = 0;
  /** Gravity-compensated vector momentum change |ΔP_ext| this frame (catches wall slams and deflections). */
  thudVector = 0;
  /** Direction of the external impulse on the chain (points away from the struck floor/wall). */
  readonly thudDir = new THREE.Vector3();
  /** The speed of the whole chain going into this frame. */
  thudSpeed = 0;
  /** The part that lost the most, which is where the chain hit something. Null if none did. */
  thudPart: RagPart | null = null;
  /** That part's speed going into this frame. */
  thudPartSpeed = 0;
  /** Second distinct part impact on the same frame (for close-range multi-limb slap/wall hits). */
  thudPart2: RagPart | null = null;
  thudPart2Dv = 0;
  thudPart2Speed = 0;
  readonly thudPart2Dir = new THREE.Vector3();
  /**
   * World time the chain may next be heard landing as a whole, and a part of it alone. They are kept apart so that a
   * hand touching down first cannot use up the cooldown of the body arriving behind it.
   */
  nextThud = 0;
  nextPartThud = 0;
  /** Cooldown timestamps for loose cloth/gear rustles and joint-limit snaps. */
  nextRustleAt = 0;
  nextJointCrackAt = 0;
  /** Cooldown and remaining budget for violent wall/floor impact blood splatter (`Gore.splatImpact`). */
  nextSlamSplatAt = -10;
  slamSplatsLeft = 4;
  /** Peak relative joint angular velocity this step (rad/s), driving cloth rustle and gear rattle foley. */
  flopSpin = 0;
  /** Part that hit a joint swing/twist limit hard this step, if any. */
  jointSnapPart: RagPart | null = null;
  jointSnapSpin = 0;
  /** Smoothed horizontal slide speed (m/s, full-gravity equivalent) while skidding near ground. */
  slideSpeed = 0;
  /** Total mass of the bodies in the chain. */
  mass = 1;
  /**
   * Share of world gravity this chain falls under, which every gravity write multiplies by: `RagTuning.gravityScale`, except
   * that a chain killed in the air keeps all of it until it first lands. A Leaper shot mid-leap falls at 28 m/s² while it
   * lives, and slowed to the dial it would hang.
   */
  gravity = 1;
  /** Gore pushed the chain since the last `measure`, so what its momentum did then says nothing about the floor. */
  pushed = false;
  private bearingUntil = -1;
  /** Swept collision is on for every part: a throw at `CCD_ON` m/s or more (a flying knee's 43) would pass through a wall. */
  private ccd = false;
  /** Falling at full gravity until it lands. */
  private lofted = false;
  /** Landed last frame, at full gravity: takes the dial on this one. */
  private landed = false;
  /** Armed by a spike, consumed by the first upward collision impulse or superseded by another throw. */
  rebound = 0;
  /** The chain's vertical momentum at the last `measure`. NaN with nothing to compare it to yet. */
  private lift = NaN;
  private momentum = 0;
  private readonly prevMomentum = new THREE.Vector3();
  private hasPrevMomentum = false;
  /** Lower-body height signal for smears: world position of the chain root. */
  readonly center = new THREE.Vector3();
  /** The travelling blast wave that last threw this chain (`RadialBand.id`), so no wave throws it twice. */
  waveId = 0;
  active = false;
  readonly mask: Uint8Array;
  readonly muscle: MuscleState | null;
  /**
   * The chain at rest: one fixed capsule where each of its capsules lay, so the next body lands on it and a heap is as
   * high as its bodies. Empty while it simulates, and for a chain frozen without them.
   */
  private readonly mergedCutColliders = new Map<number, RAPIER.Collider>();
  // Preserve the actual bone through a freeze. A palm and its forearm can
  // share a rigid body, and a fixed capsule has no parent to ask at all.
  private readonly boneShapes: (RAPIER.Collider | undefined)[] = [];
  private readonly restShapes: RAPIER.Collider[] = [];
  restSupport: RestSupport | null = null;
  /** Temporary cross-rag contact suppression joints removed automatically once `age >= until` or on `freeze()`. */
  private readonly suppressed: { joint: RAPIER.ImpulseJoint; until: number }[] = [];
  /** The box round those capsules, for whoever looks for what lies where (mess.ts). Meaningless unless `resting`. */
  readonly restMin = new THREE.Vector3();
  readonly restMax = new THREE.Vector3();
  /** The middle of each of those capsules, three floats each: where the chain lies, for whoever walks into it. */
  readonly restPoints: number[] = [];
  /** Told as the chain's fixed capsules are about to leave the world, by any road: woken, destroyed, or given up. */
  onUnrest: ((rag: Rag) => void) | null = null;
  /** True when `part.p`/`part.q` already match the current physics step (e.g. read by `DynamicBalancer`). */
  poseFresh = false;
  /** True when `part.v`/`part.w` already match the current physics step. */
  velFresh = false;
  /** True when the last `drive()` saw a non-busy sleeping chain so unchanged sleeping chains skip Rapier reads and bone updates. */
  private droveSleeping = false;

  constructor(
    readonly physics: PhysicsSystem,
    /** Whose bones these are. Another instance of the same rig, posed the same, may take its place while at rest (`adopt`). */
    public source: RagSource,
    readonly build: RagBuild,
  ) {
    this.info = rigInfo(source.rig);
    this.mask = build.mask.slice();
    this.partOf = new Array<RagPart | null>(this.info.count).fill(null);
    this.muscle = build.muscles ? new MuscleState(this) : null;
    if (build.asleep) {
      this.source.root.updateMatrixWorld(true);
      this.center.setFromMatrixPosition(this.source.bones[build.chainRoot]!.matrixWorld);
      this.muscle?.spend();
    } else this.create(build.seeds, build.lofted);
  }

  /** At rest with its fixed capsules in the world. */
  get resting(): boolean {
    return this.restShapes.length > 0;
  }

  /**
   * At rest, the chain is handed another character of the same rig lying in the same pose: the body was baked into the far
   * batch and has been stood up again on a fresh instance (gore/far.ts). The fixed capsules stay as they are.
   */
  adopt(source: RagSource): void {
    if (this.active) return;
    this.source = source;
  }

  /** How many fixed capsules it has in the world. */
  get restCount(): number {
    return this.restShapes.length;
  }

  restCollider(i: number): RAPIER.Collider {
    return this.restShapes[i]!;
  }

  /** Solver-only contact surfaces. Never baked into the sleeping body. */
  private ribs?: RAPIER.Collider;
  private chin?: RAPIER.Collider;

  contactBone(shape: RAPIER.Collider): number {
    if (shape === this.ribs) return H.chest;
    if (shape === this.chin) return H.head;
    return this.boneShapes.indexOf(shape);
  }

  contactShape(bone: number): RAPIER.Collider | undefined {
    return this.boneShapes[bone];
  }

  /** Killed in the air and not down yet, so still falling at full gravity. */
  get killedInAir(): boolean {
    return this.lofted;
  }

  /**
   * How fast the chain moves as a whole, its centre of mass, at the last `measure`. A limb still flopping barely shows in
   * it; a body in the air, falling, or sliding or rolling along the floor does.
   */
  get massSpeed(): number {
    return this.momentum / this.mass;
  }

  /**
   * What a speed that throws this chain is scaled by, so the throw lands where it would at full gravity: range is v²/g,
   * so this is the square root of `gravity`. Speeds that count as a landing scale by it too.
   */
  get throwScale(): number {
    return Math.sqrt(this.gravity);
  }

  private create(seeds: Float32Array | null, lofted?: boolean): void {
    const { physics, source, info, mask, build } = this;
    const { R, world } = physics;
    const rig = source.rig;
    const n = info.count;
    readPose(source, n, mask);
    const rise = seeds ? seeds[build.chainRoot * SEED_STRIDE + 1]! : 0;
    this.braced = false;
    this.lofted = RagTuning.gravityScale < 1 && (lofted ?? Math.abs(rise) > RagTuning.loftSpeed);
    this.gravity = this.lofted ? 1 : RagTuning.gravityScale;
    this.landed = false;
    this.rebound = 0;
    this.hasPrevMomentum = false;
    this.thudVector = 0;
    this.thudDir.set(0, 0, 0);
    this.thudPart2 = null;
    this.thudPart2Dv = 0;
    this.flopSpin = 0;
    this.jointSnapPart = null;
    this.jointSnapSpin = 0;
    this.slideSpeed = 0;
    this.nextSlamSplatAt = -10;
    this.slamSplatsLeft = 4;

    this.clearSuppressed();
    this.order.length = 0;
    this.partOf.fill(null);
    this.mergedCutColliders.clear();
    this.boneShapes.length = 0;
    this.parts.length = 0;
    for (let i = build.chainRoot; i < n; i++) if (mask[i] === 1) this.order.push(i);

    const defs = rig.bones;
    // Bones that get a body. A chain with none (a rig with only 'merge' here) still needs one.
    let any = false;
    for (const i of this.order) {
      if (defs[i]!.ragdoll !== 'body') continue;
      any = true;
      const part = new RagPart();
      part.bone = i;
      this.partOf[i] = part;
      this.parts.push(part);
    }
    if (!any) {
      const part = new RagPart();
      part.bone = build.chainRoot;
      this.partOf[build.chainRoot] = part;
      this.parts.push(part);
    }

    // Each bone's capsule goes on the nearest body above it, or below it for a merged chain root.
    const owner = new Array<RagPart | null>(n).fill(null);
    for (const i of this.order) {
      let p: number = i;
      while (p >= 0 && mask[p] === 1 && !this.partOf[p]) p = defs[p]!.parent;
      owner[i] = p >= 0 && mask[p] === 1 ? this.partOf[p] : null;
    }
    const first = this.parts[0]!;
    for (const i of this.order) owner[i] ??= first;

    let volume = 0;
    for (const i of this.order) volume += info.volume[i]!;
    const density = (info.mass * (build.massScale ?? 1)) / Math.max(wholeVolume(info), 1e-6);
    const totalMass = Math.max(volume * density, 0.5);

    // Clamp extreme per-part mass ratios (e.g. Bloater's 130:1 chest:forearm) into Rapier's stable range
    // while keeping totalMass unchanged and leaving standard humanoid mass distributions untouched.
    const partCount = this.parts.length;
    for (let p = 0; p < partCount; p++) {
      _partVol[p] = 0;
      _partMassScale[p] = 1;
    }
    if (partCount > 1 && volume > 1e-6) {
      let maxPartVol = 0;
      for (let p = 0; p < partCount; p++) {
        const part = this.parts[p]!;
        let pv = 0;
        for (const b of this.order) if (owner[b] === part && defs[b]!.hit) pv += info.volume[b]!;
        _partVol[p] = pv;
        if (pv > maxPartVol) maxPartVol = pv;
      }
      const minPartMass = ((maxPartVol / volume) * totalMass) / 35;
      let deficit = 0;
      let surplus = 0;
      for (let p = 0; p < partCount; p++) {
        const pv = _partVol[p]!;
        if (pv <= 0) continue;
        const pm = (pv / volume) * totalMass;
        if (pm < minPartMass) deficit += minPartMass - pm;
        else surplus += pm - minPartMass;
      }
      if (deficit > 0 && surplus > 1e-6) {
        const keep = Math.max(0, 1 - deficit / surplus);
        for (let p = 0; p < partCount; p++) {
          const pv = _partVol[p]!;
          if (pv <= 0) continue;
          const pm = (pv / volume) * totalMass;
          const target = pm < minPartMass ? minPartMass : minPartMass + (pm - minPartMass) * keep;
          _partMassScale[p] = target / pm;
        }
      }
    }

    // An upper section can start at the spine or chest. What matters is
    // whether the chest still has its own rigid body in this chain.
    const sockets = Recovery.sockets && !!this.partOf[H.chest] && humanChain(rig);
    const collisionGroups = groups(build.membership, build.collidesWith);

    let fastSeed = false;
    for (let pIdx = 0; pIdx < partCount; pIdx++) {
      const part = this.parts[pIdx]!;
      const partScale = _partMassScale[pIdx]!;
      const i = part.bone;
      const seed = seeds ? i * SEED_STRIDE : -1;
      const p = _pos[i]!;
      const q = _rot[i]!;
      const desc = R.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation(q)
        .setLinearDamping(RagTuning.linearDamping)
        .setAngularDamping(RagTuning.angularDamping)
        .setGravityScale(this.gravity);
      part.body = world.createRigidBody(desc);

      _inv.copy(q).invert();
      let attached = 0;
      for (const b of this.order) {
        if (owner[b] !== part) continue;
        const hit = defs[b]!.hit;
        if (!hit) continue;
        // What the body rests on. Its mass is still the share of the hit capsule's volume, so a foot keeps its weight.
        const palm = defs[b]!.name === 'handL' || defs[b]!.name === 'handR';
        const fitted = palm ? sockets : RagTuning.heelFeet;
        const shape = (fitted ? defs[b]!.collider : undefined) ?? hit;
        const stump = source.hasStandIn?.(b) === true;
        // Capsule ends in this body's frame, through the bone that owns them. A partial-head stand-in gets a compact
        // stump collider so the missing top of the skull does not lever against the floor.
        if (stump) {
          _a.set(shape.from[0] * 0.45, shape.from[1] * 0.45, shape.from[2] * 0.45);
          _b.set(
            shape.from[0] + (shape.to[0] - shape.from[0]) * 0.25,
            shape.from[1] + (shape.to[1] - shape.from[1]) * 0.25,
            shape.from[2] + (shape.to[2] - shape.from[2]) * 0.25,
          );
        } else {
          _a.set(shape.from[0], shape.from[1], shape.from[2]);
          _b.set(shape.to[0], shape.to[1], shape.to[2]);
        }
        _a.applyQuaternion(_rot[b]!).add(_pos[b]!).sub(p).applyQuaternion(_inv);
        _b.applyQuaternion(_rot[b]!).add(_pos[b]!).sub(p).applyQuaternion(_inv);
        _c.copy(_b).sub(_a);
        const len = _c.length();
        const radius = shape.radius * RagTuning.colliderScale * (stump ? 0.72 : 1);
        const mass = Math.max((info.volume[b]! / Math.max(volume, 1e-6)) * totalMass * partScale, 0.05);
        const col = R.ColliderDesc.capsule(Math.max(len * 0.5, 1e-3), radius)
          .setTranslation((_a.x + _b.x) * 0.5, (_a.y + _b.y) * 0.5, (_a.z + _b.z) * 0.5)
          .setRotation(_q.setFromUnitVectors(_up, len > 1e-5 ? _c.divideScalar(len) : _up))
          .setMass(mass)
          .setFriction(build.friction)
          .setRestitution(build.restitution)
          .setCollisionGroups(collisionGroups)
          .setSolverGroups(sockets ? socketGroups(b, this.uid) : SOLVER_GROUPS);
        const collider = world.createCollider(col, part.body);
        this.boneShapes[b] = collider;
        if (sockets && b === H.chest && !stump && (owner[H.upperArmL] || owner[H.upperArmR])) {
          // A rounded vest leaves a pocket under the shoulder pivot while keeping
          // the elbow out of the front and back corners on an oblique landing.
          const shoulder = defs[H.upperArmL]!.offset;
          const width = Math.min(radius * 1.2, shoulder[0] * 0.82);
          const height = Math.min(radius * 0.91, shoulder[1] * 0.54);
          const depth = Math.min(radius, shoulder[0] * 0.76);
          const corner = Math.min(height, depth, width) * 0.49;
          const ribs = R.ColliderDesc.roundCuboid(height - corner, width - corner, depth - corner, corner)
            .setRotation(_q)
            .setTranslation((_a.x + _b.x) / 2, shoulder[1] * 0.36, (_a.z + _b.z) / 2)
            .setMass(0).setFriction(0.32)
            .setFrictionCombineRule(R.CoefficientCombineRule.Min)
            .setActiveCollisionTypes(R.ActiveCollisionTypes.DYNAMIC_DYNAMIC)
            .setCollisionGroups(collisionGroups).setSolverGroups(RIB_GROUPS);
          this.ribs = world.createCollider(ribs, part.body);
        }
        if (b !== i && defs[b]!.severable) this.mergedCutColliders.set(b, collider);
        attached++;
      }
      if (attached === 0) {
        world.createCollider(
          R.ColliderDesc.ball(0.06).setMass(0.5).setCollisionGroups(collisionGroups).setSolverGroups(SOLVER_GROUPS),
          part.body,
        );
      }
      part.refreshMass();

      if (seeds) {
        // Seeds describe the bone origin. Rapier wants the centre of mass, which swings with the spin.
        const wx = seeds[seed + 3]!;
        const wy = seeds[seed + 4]!;
        const wz = seeds[seed + 5]!;
        const com = part.body.worldCom();
        _a.set(wx, wy, wz);
        _b.set(com.x - p.x, com.y - p.y, com.z - p.z);
        _c.crossVectors(_a, _b);
        _vec.x = seeds[seed]! + _c.x;
        _vec.y = seeds[seed + 1]! + _c.y;
        _vec.z = seeds[seed + 2]! + _c.z;
        if (_vec.x * _vec.x + _vec.y * _vec.y + _vec.z * _vec.z >= CCD_ON * CCD_ON) fastSeed = true;
        part.body.setLinvel(_vec, true);
        _vec.x = wx;
        _vec.y = wy;
        _vec.z = wz;
        part.body.setAngvel(_vec, true);
      }
    }
    if (fastSeed) this.sweep(true);

    // Joints between each body and the nearest body above it.
    for (const part of this.parts) {
      let p = defs[part.bone]!.parent;
      while (p >= 0 && mask[p] === 1 && !this.partOf[p]) p = defs[p]!.parent;
      const parent = p >= 0 && mask[p] === 1 ? this.partOf[p]! : null;
      if (!parent) continue;
      part.parent = parent;
      const def = defs[part.bone]!;
      const joint = def.joint;
      _inv.copy(_rot[parent.bone]!).invert();
      _a.copy(_pos[part.bone]!).sub(_pos[parent.bone]!).applyQuaternion(_inv);
      part.anchor.copy(_a);
      const axisIndex = part.bone * 3;
      part.axis.set(info.axis[axisIndex]!, info.axis[axisIndex + 1]!, info.axis[axisIndex + 2]!);
      if (source.hasStandIn?.(part.bone) === true) {
        // A partial-head stand-in is a rigid prop cut flat at the neck base over a collapsed skin funnel: weld it
        // securely into the neck collar at a clamped seated angle so it never rolls loosely or exposes its bottom.
        part.fixed = true;
        part.cone = STAND_IN_SEAT_CONE;
        part.twist = STAND_IN_SEAT_TWIST;
        part.shape = null;
        _q.copy(_rot[parent.bone]!).invert().multiply(_rot[part.bone]!);
        clampRelSwingTwist(_q, part.axis, STAND_IN_SEAT_CONE, STAND_IN_SEAT_TWIST, _q2);
        _q3.copy(_rot[parent.bone]!).multiply(_q2);
        part.body.setRotation(_q3, false);
        if (seeds) {
          parent.body.angvel(parent.w);
          _vec.x = parent.w.x;
          _vec.y = parent.w.y;
          _vec.z = parent.w.z;
          part.body.setAngvel(_vec, false);
        }
        const fixed = world.createImpulseJoint(R.JointData.fixed(_a, _q2, _zero, _id), parent.body, part.body, true);
        fixed.setContactsEnabled(false);
        part.joint = fixed;
      } else if (joint?.kind === 'hinge') {
        part.hinge = true;
        const ax = joint.axis ?? [1, 0, 0];
        // The animation may hold this joint slightly off its hinge axis. Using the child's own view of the
        // axis keeps that offset instead of snapping it straight on the first step.
        _b.set(ax[0], ax[1], ax[2]);
        _q.copy(_rot[part.bone]!).invert().multiply(_rot[parent.bone]!);
        _c.copy(_b).applyQuaternion(_q);
        const data = R.JointData.revoluteWithAxes(_a, _zero, _b, _c);
        const hinge = world.createImpulseJoint(data, parent.body, part.body, true) as RAPIER.RevoluteImpulseJoint;
        hinge.setContactsEnabled(false);
        const current = hingeAngle(_rot[parent.bone]!, _rot[part.bone]!, _b);
        setHingeStops(hinge, joint, current, !!build.muscles);
        part.joint = hinge;
      } else {
        part.cone = joint?.cone ?? 0.7;
        part.twist = joint?.twist ?? 0.6;
        part.shape = swingShape(def);
        const ball = world.createImpulseJoint(R.JointData.spherical(_a, _zero), parent.body, part.body, true);
        ball.setContactsEnabled(sockets && parent.bone === H.chest && (part.bone === H.head || shoulder(part.bone)));
        part.joint = ball;
      }
    }

    this.ignored.clear();
    this.ignoreTouching();
    this.muscle?.bind();
    for (const part of this.parts) if (part.parent && source.isFractured?.(part.bone)) this.breakJoint(part.bone);
    this.poseFresh = false;
    this.velFresh = false;
    this.droveSleeping = false;
    this.bindDrive();
    this.momentum = 0;
    this.lift = NaN;
    this.active = true;
    this.calm = 0;
    this.quiet = 0;
    this.age = 0;
    this.bearingUntil = -1;
  }

  /**
   * Welds a bone carrying a rigid stand-in prop (a partial head mounted on an already-active ragdoll) cleanly into its
   * parent collar, shrinking its collider to match the remaining stump so it cannot roll loosely or expose its underside.
   */
  lockStandIn(bone: number): void {
    const part = this.partOf[bone];
    if (!this.active || !part?.parent || part.fixed) return;
    const parent = part.parent;
    const { R, world } = this.physics;
    if (part.joint) {
      world.removeImpulseJoint(part.joint, true);
      part.joint = null;
    }
    const def = this.source.rig.bones[bone]!;
    const hit = def.hit;
    if (hit && part.body.numColliders() > 0) {
      const prev = part.body.collider(0);
      const mass = part.mass;
      const friction = prev.friction();
      const restitution = prev.restitution();
      const collisionGroups = prev.collisionGroups();
      const solverGroups = prev.solverGroups();
      while (part.body.numColliders() > 0) {
        const old = part.body.collider(0), b = this.contactBone(old);
        if (old === this.chin) this.chin = undefined;
        if (b >= 0) this.boneShapes[b] = undefined;
        world.removeCollider(old, false);
      }
      _a.set(hit.from[0] * 0.45, hit.from[1] * 0.45, hit.from[2] * 0.45);
      _b.set(
        hit.from[0] + (hit.to[0] - hit.from[0]) * 0.25,
        hit.from[1] + (hit.to[1] - hit.from[1]) * 0.25,
        hit.from[2] + (hit.to[2] - hit.from[2]) * 0.25,
      );
      _c.copy(_b).sub(_a);
      const len = _c.length();
      const radius = hit.radius * RagTuning.colliderScale * 0.72;
      const col = R.ColliderDesc.capsule(Math.max(len * 0.5, 1e-3), radius)
        .setTranslation((_a.x + _b.x) * 0.5, (_a.y + _b.y) * 0.5, (_a.z + _b.z) * 0.5)
        .setRotation(_q.setFromUnitVectors(_up, len > 1e-5 ? _c.divideScalar(len) : _up))
        .setMass(mass)
        .setFriction(friction)
        .setRestitution(restitution)
        .setCollisionGroups(collisionGroups)
        .setSolverGroups(solverGroups);
      this.boneShapes[bone] = world.createCollider(col, part.body);
      part.mass = part.body.mass();
      part.body.localCom(part.com);
      const inv = part.body.invPrincipalInertia();
      part.invI.set(inv.x, inv.y, inv.z);
      const frame = part.body.principalInertiaLocalFrame();
      part.frame.set(frame.x, frame.y, frame.z, frame.w);
    }
    parent.body.translation(parent.p);
    parent.body.rotation(parent.q);
    parent.body.angvel(parent.w);
    part.body.rotation(part.q);
    _q.copy(parent.q).conjugate().multiply(part.q);
    clampRelSwingTwist(_q, part.axis, STAND_IN_SEAT_CONE, STAND_IN_SEAT_TWIST, _q2);
    _q3.copy(parent.q).multiply(_q2);
    _a.copy(part.anchor).applyQuaternion(parent.q).add(parent.p);
    part.body.setTranslation(_a, true);
    part.body.setRotation(_q3, true);
    _vec.x = parent.w.x;
    _vec.y = parent.w.y;
    _vec.z = parent.w.z;
    part.body.setAngvel(_vec, true);
    const fixed = world.createImpulseJoint(R.JointData.fixed(part.anchor, _q2, _zero, _id), parent.body, part.body, true);
    fixed.setContactsEnabled(false);
    part.joint = fixed;
    part.fixed = true;
    part.hinge = false;
    part.cone = STAND_IN_SEAT_CONE;
    part.twist = STAND_IN_SEAT_TWIST;
    part.shape = null;
    this.poseFresh = false;
    this.velFresh = false;
    this.droveSleeping = false;
  }

  /** Only change the stops on entry and exit. Never force a joint out of its current pose. */
  private braceHinges(on: boolean): void {
    this.braced = on;
    for (const part of this.parts) {
      const m = part.muscle;
      if (!part.hinge || !part.parent || !m || m.broken) continue;
      const angle = hingeAngle(part.parent.q, part.q, m.hingeAxis);
      setHingeStops(part.joint as RAPIER.RevoluteImpulseJoint, this.source.rig.bones[part.bone]!.joint!, angle, !on);
    }
  }

  /** Opens a joint for good: it hangs by its own weight, past where it should stop. Nothing is left to hold it. */
  breakJoint(bone: number): void {
    const part = this.partOf[bone];
    if (!part?.parent || part.fixed) return;
    if (part.hinge) {
      const joint = this.source.rig.bones[bone]!.joint!;
      const open = RagTuning.brokenHinge;
      (part.joint as RAPIER.RevoluteImpulseJoint).setLimits(-(joint.max ?? 0) - open, -(joint.min ?? 0) + open);
    } else {
      part.cone = RagTuning.brokenCone;
      part.twist = RagTuning.brokenCone;
      part.shape = null;
    }
    if (part.muscle) part.muscle.broken = true;
    if (Recovery.sockets && bone === H.head && part.parent.bone === H.chest && !this.chin && humanChain(this.source.rig)) {
      this.guardFace(part);
    }
  }

  /** Works out how to pose the chain root from its body, and moves the source root onto it. */
  private bindDrive(): void {
    const { source, build } = this;
    const defs = source.rig.bones;
    const root = build.chainRoot;
    const part = this.partOf[root];
    if (part) {
      this.rootPart = part;
      this.viaPos.set(0, 0, 0);
      this.viaRot.identity();
    } else {
      // A merged chain root (spine, neck): find the first body under it and remember the path.
      const target = this.parts[0]!;
      this.rootPart = target;
      _q.identity();
      _a.set(0, 0, 0);
      const chain: number[] = [];
      for (let b = target.bone; b !== root; b = defs[b]!.parent) chain.push(b);
      for (let k = chain.length - 1; k >= 0; k--) {
        const bone = source.bones[chain[k]!]!;
        _b.copy(bone.position).applyQuaternion(_q);
        _a.add(_b);
        _q.multiply(bone.quaternion);
      }
      this.viaPos.copy(_a);
      this.viaRot.copy(_q);
    }

    // Reset the source root so "world" and "relative to the source root" differ only by a translation.
    const srcRoot = source.root;
    srcRoot.position.set(0, 0, 0);
    srcRoot.quaternion.identity();
    srcRoot.updateMatrixWorld(true);
    const parent = source.bones[root]!.parent ?? srcRoot;
    parent.matrixWorld.decompose(this.parentPos, this.parentRotInv, _scale);
    this.parentRotInv.invert();
    this.poseFresh = false;
    this.droveSleeping = false;
    this.drive();
  }

  /** Copies body poses onto the bones. Call once per frame, after the physics step. */
  drive(): void {
    const { parts, order, source, partOf } = this;
    const sleeping = parts.length > 0 && (!this.muscle || !this.muscle.busy) && parts[0]!.body.isSleeping();
    if (sleeping && this.droveSleeping) return;
    if (!this.poseFresh) {
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]!;
        part.body.translation(part.p);
        part.body.rotation(part.q);
      }
      this.poseFresh = true;
    }
    const defs = source.rig.bones;
    const bones = source.bones;
    const rootBone = this.build.chainRoot;
    const rp = this.rootPart;
    const wq = _wq[rootBone]!;
    wq.copy(this.viaRot).invert().premultiply(rp.q);
    _a.copy(this.viaPos).applyQuaternion(wq);
    this.center.copy(rp.p).sub(_a);

    source.root.position.copy(this.center);
    const chain = bones[rootBone]!;
    // Parent frame is fixed relative to the source root, which now sits on the chain root.
    chain.position.copy(this.parentPos).negate().applyQuaternion(this.parentRotInv);
    chain.quaternion.copy(this.parentRotInv).multiply(wq);

    for (let k = 1; k < order.length; k++) {
      const b = order[k]!;
      const part = partOf[b];
      const pq = _wq[defs[b]!.parent]!;
      if (part) {
        if (part.fixed && part.parent) {
          _q.copy(pq).conjugate().multiply(part.q);
          clampRelSwingTwist(_q, part.axis, STAND_IN_HARD_CONE, STAND_IN_HARD_TWIST, _q2);
          _wq[b]!.copy(pq).multiply(_q2);
          bones[b]!.quaternion.copy(_q2);
        } else {
          _wq[b]!.copy(part.q);
          bones[b]!.quaternion.copy(pq).invert().multiply(part.q);
        }
      } else {
        _wq[b]!.copy(pq).multiply(bones[b]!.quaternion);
      }
    }
    source.root.updateMatrixWorld(true);
    this.droveSleeping = sleeping;
  }

  /**
   * The normal neck has a forward stop. When the neck opens past that limit, the jaw
   * and visor can fold all the way back against the breastplate. Catch the front of
   * the face as well as the skull, with no extra shape on an intact neck.
   */
  private guardFace(head: RagPart): void {
    const skull = this.boneShapes[H.head];
    if (!skull) return;
    const { R, world } = this.physics;
    const r = skull.radius();
    const chin = R.ColliderDesc.capsule(r * 0.48, r * 0.84)
      .setRotation(_q.set(0, 0, Math.SQRT1_2, Math.SQRT1_2))
      .setTranslation(0, r * 0.49, r * 0.84)
      .setMass(0).setFriction(0.28)
      .setActiveCollisionTypes(R.ActiveCollisionTypes.DYNAMIC_DYNAMIC)
      .setCollisionGroups(skull.collisionGroups()).setSolverGroups(CHIN_GROUPS);
    this.chin = world.createCollider(chin, head.body);
  }

  /** Joint damping and soft limits. Runs before every physics sub-step. */
  preStep(dt: number): void {
    this.poseFresh = false;
    this.velFresh = false;
    const muscle = this.muscle;
    muscle?.syncGravity();
    const parts = this.parts;
    const n = parts.length;
    if (n < 2) return;
    // Rapier keeps a velocity given to a sleeping body and reports it for good, without ever moving it, and a body
    // that looks like it is moving never settles. A chain sleeps as one island, so one body answers for all of it.
    this.jointSnapPart = null;
    this.jointSnapSpin = 0;
    if ((!muscle || !muscle.busy) && parts[0]!.body.isSleeping()) {
      this.flopSpin = 0;
      return;
    }
    this.droveSleeping = false;
    for (let i = 0; i < n; i++) {
      const part = parts[i]!;
      part.body.rotation(part.q);
      part.body.angvel(part.w);
      part.tau.set(0, 0, 0);
      part.push.set(0, 0, 0);
    }
    const t = RagTuning;
    const balancing = muscle?.collapse?.balancer != null;
    const standing = muscle?.standing === true;
    const seizing = muscle?.seizing === true || muscle?.reflex?.seize?.active === true;
    // Death toneDamping (16 1/s) makes limp corpses settle; skip it while standing, balancing, or seizing.
    const tone = this.slack || balancing || standing || seizing ? 0 : t.toneDamping * Math.min(1, this.age / t.toneRise) * Math.exp(-this.age / t.toneFade);
    const rate = t.jointDamping * Math.min(1, this.age / t.toneRise) + tone + (!seizing && this.calm > 0 ? t.restDamping : 0);
    const damp = 1 - Math.exp(-rate * dt);
    // Brake relative limb motion without slowing the chain's flight. Only the undamped share
    // remains, and a joint still following animation keeps its own damping.
    const passiveTone = muscle?.passiveTone ?? 0;
    const passive = passiveTone > 0 ? (1 - damp) * (1 - Math.exp(-passiveTone * MuscleTuning.neutralDamping * dt)) : 0;
    const hush = !seizing && this.quiet > t.quietTime ? 1 - Math.exp(-t.quietDamping * dt) : 0;
    let maxRelSpin = 0;
    for (let i = 0; i < n; i++) {
      const c = parts[i]!;
      if (hush > 0) {
        const spin = c.w.length();
        if (spin > 1e-3) {
          _b.copy(c.w).divideScalar(spin);
          c.tau.addScaledVector(_b, (-hush * spin) / invInertia(c, _b));
        }
      }
      const p = c.parent;
      if (!p || c.fixed) continue;
      const rel = _a.copy(c.w).sub(p.w);
      const mag = rel.length();
      if (mag > maxRelSpin) maxRelSpin = mag;
      if (mag > 1e-4) {
        _b.copy(rel).divideScalar(mag);
        const mDrive = c.muscle?.drive ?? 0;
        const mFirm = c.muscle?.firm ?? 0;
        let jDamp = balancing && mDrive > 0 ? damp * (1 - 0.2 * clamp(mDrive, 0, 1)) : damp;
        if (passive > 0 && !c.muscle?.broken) {
          jDamp += passive * (1 - mDrive) * smoothstep(MuscleTuning.dampingFrom, MuscleTuning.dampingFull, mag);
        }
        if (mFirm > 0) jDamp *= 1 - clamp(mFirm, 0, 1);
        if (jDamp > 1e-6) {
          const lambda = (jDamp * mag) / (invInertia(p, _b) + invInertia(c, _b));
          c.tau.addScaledVector(_b, -lambda);
          p.tau.addScaledVector(_b, lambda);
        }
      }
      if (!muscle && !c.hinge && this.quiet < t.limitsOffAfter) this.limit(c, p, rel, mag, dt);
    }
    this.flopSpin = maxRelSpin;
    muscle?.step(dt);
    const wake = muscle?.driving === true;
    for (let i = 0; i < n; i++) {
      const part = parts[i]!;
      if (part.tau.lengthSq() > 1e-10) part.body.applyTorqueImpulse(part.tau, wake);
      if (part.push.lengthSq() > 1e-10) part.body.applyImpulse(part.push, wake);
    }
  }

  private limit(c: RagPart, p: RagPart, rel: THREE.Vector3, relMag: number, dt: number): void {
    const hold = Math.min(1, this.age / RagTuning.limitRise);
    if (hold <= 0) return;
    // Relative rotation in the parent's frame, which at rest is identity.
    const q = _q.copy(p.q).conjugate().multiply(c.q);
    splitSwing(q, c.axis);
    const { angle, twist, x, y, z, hasSwing } = swingTwist;
    let snapped = false;
    if (hasSwing) {
      const excess = (angle - swingReach(c, x, z)) * hold;
      if (excess > 0) {
        _c.set(x, y, z).applyQuaternion(p.q);
        correct(c, p, _c, rel, excess, dt);
        if (excess > 0.16) snapped = true;
      }
    }
    const k = RagTuning;
    const weight = 1 - Math.min(1, Math.max(0, (angle - k.twistFadeStart) / (k.twistFadeEnd - k.twistFadeStart)));
    const twistExcess = (Math.abs(twist) - c.twist) * weight * hold;
    if (twistExcess > 0) {
      // q = swing * twist, so twist acts about c.axis in the child's frame (world axis = c.q * c.axis).
      _c.copy(c.axis).applyQuaternion(c.q);
      if (twist < 0) _c.negate();
      correct(c, p, _c, rel, twistExcess, dt);
      if (twistExcess > 0.16) snapped = true;
    }
    if (snapped && relMag > this.jointSnapSpin && relMag > 7) {
      this.jointSnapPart = c;
      this.jointSnapSpin = relMag;
    }
  }

  /** Every muscle gone on this frame, whatever it was doing: down and alive, still on its feet, or twitching. */
  goLimp(): void {
    this.slack = true;
    this.muscle?.letGo();
    this.muscle?.giveUp();
  }

  applyImpulse(bone: number, point: THREE.Vector3, impulse: THREE.Vector3): void {
    // A frozen chain has handed its bodies back, and pushing one of those panics Rapier for the rest of the run.
    if (this.parts.length === 0) return;
    const part = this.partFor(bone);
    const force = DevFlags.force;
    const cap = RagTuning.maxImpulseSpeed * part.mass * Math.max(force, 1);
    const len = impulse.length() * force;
    // Rapier takes a NaN without complaint and the body then hangs frozen in mid-air for good.
    if (!Number.isFinite(len + point.x + point.y + point.z)) return;
    // Slower under less gravity, by the same share as a throw, so a round moves a body as far as it did: on the tempo dial
    // a round at full speed sat a body back on its heels and walked a dying one across the floor.
    _d.copy(impulse).multiplyScalar((len > cap ? (force * cap) / len : force) * this.throwScale);
    part.body.applyImpulseAtPoint(_d, point, true);
    this.pushed = true;
    this.velFresh = false;
    this.droveSleeping = false;
  }

  /** The pairs of parts (`pairKey` of their bones) that do not meet each other though not joined: `ignoreTouching`. */
  readonly ignored = new Set<number>();

  /** Collects capsule/ball collider segments for `parts` into scratch arrays starting at `startSeg`. */
  private collectSegments(parts: readonly RagPart[], startSeg: number, slotOffset: number): number {
    let segs = startSeg;
    const shapeType = this.physics.R.ShapeType;
    for (let i = 0; i < parts.length; i++) {
      const body = parts[i]!.body;
      _segFrom[slotOffset + i] = segs;
      const bt = body.translation();
      const br = body.rotation();
      _q.set(br.x, br.y, br.z, br.w);
      for (let c = 0, m = body.numColliders(); c < m && segs < MAX_SEGS; c++) {
        const col = body.collider(c);
        const type = col.shapeType();
        if (type !== shapeType.Capsule && type !== shapeType.Ball) continue;
        const lt = col.translationWrtParent();
        const lr = col.rotationWrtParent();
        if (!lt || !lr) continue;
        const half = type === shapeType.Capsule ? col.halfHeight() : 0;
        _q2.set(lr.x, lr.y, lr.z, lr.w).premultiply(_q);
        _a.set(lt.x, lt.y, lt.z).applyQuaternion(_q).add(_b.set(bt.x, bt.y, bt.z));
        _c.set(0, half, 0).applyQuaternion(_q2);
        _segA[segs]!.copy(_a).add(_c);
        _segB[segs]!.copy(_a).sub(_c);
        _segR[segs] = col.radius();
        segs++;
      }
      _segTo[slotOffset + i] = segs;
    }
    return segs;
  }

  /**
   * Keep the exemptions for shared pivots and closely overlapping seams, e.g. the inside
   * of the thighs. Folded arms and heads need to bear weight even when touching on the
   * last animated frame. Never give them a permanent pass through the body.
   */
  private ignoreTouching(): void {
    const parts = this.parts;
    const n = parts.length;
    if (n < 3) return;
    this.collectSegments(parts, 0, 0);
    const { R, world } = this.physics;
    const margin = RagTuning.selfMargin;
    const contact = Recovery.contact && humanChain(this.source.rig);
    for (let i = 0; i < n; i++) {
      const a = parts[i]!;
      for (let j = i + 1; j < n; j++) {
        const b = parts[j]!;
        if (a.parent === b || b.parent === a) continue;
        const key = pairKey(a.bone, b.bone);
        if (this.ignored.has(key)) continue;
        if (contact && protectedPair(a.bone, b.bone)) continue;
        let touching = this.passes(a, b);
        for (let s = _segFrom[i]!; s < _segTo[i]! && !touching; s++) {
          for (let t = _segFrom[j]!; t < _segTo[j]! && !touching; t++) {
            const reach = _segR[s]! + _segR[t]! + margin;
            if (segmentDistSq(_segA[s]!, _segB[s]!, _segA[t]!, _segB[t]!) < reach * reach) touching = true;
          }
        }
        if (!touching) continue;
        this.ignored.add(key);
        const free = world.createImpulseJoint(R.JointData.generic(_zero, _zero, _yAxis, 0 as RAPIER.JointAxesMask), a.body, b.body, false);
        free.setContactsEnabled(false);
      }
    }
  }

  private suppressParts(a: RagPart, b: RagPart, duration: number): void {
    const { R, world } = this.physics;
    const joint = world.createImpulseJoint(
      R.JointData.generic(_zero, _zero, _yAxis, 0 as RAPIER.JointAxesMask),
      a.body,
      b.body,
      false,
    );
    joint.setContactsEnabled(false);
    this.suppressed.push({ joint, until: this.age + duration });
  }

  /** Temporarily disables contacts between the part carrying `boneA` on this chain and `boneB` on `other`. */
  suppressContact(other: Rag, boneA: number, boneB: number, duration = 0.18): void {
    if (!this.active || !other.active || this.parts.length === 0 || other.parts.length === 0 || duration <= 0) return;
    const a = this.partFor(boneA);
    const b = other.partFor(boneB);
    if (a.body === b.body) return;
    this.suppressParts(a, b, duration);
  }

  /**
   * Temporarily disables contacts between overlapping/near part pairs (within 0.05 m, or all pairs if <= 4 pairs)
   * across `this` and `other`, preventing violent depenetration pops right after a sever or bisection.
   */
  suppressAllContacts(other: Rag, duration = 0.2): void {
    if (!this.active || !other.active || duration <= 0 || other === this) return;
    const partsA = this.parts;
    const partsB = other.parts;
    const nA = partsA.length;
    const nB = partsB.length;
    if (nA === 0 || nB === 0) return;
    if (nA * nB <= 4) {
      for (let i = 0; i < nA; i++) {
        for (let j = 0; j < nB; j++) this.suppressParts(partsA[i]!, partsB[j]!, duration);
      }
      return;
    }
    const mid = this.collectSegments(partsA, 0, 0);
    this.collectSegments(partsB, mid, nA);
    const margin = 0.05;
    for (let i = 0; i < nA; i++) {
      for (let j = 0; j < nB; j++) {
        let near = false;
        for (let s = _segFrom[i]!; s < _segTo[i]! && !near; s++) {
          for (let t = _segFrom[nA + j]!; t < _segTo[nA + j]! && !near; t++) {
            const reach = _segR[s]! + _segR[t]! + margin;
            if (segmentDistSq(_segA[s]!, _segB[s]!, _segA[t]!, _segB[t]!) < reach * reach) near = true;
          }
        }
        if (near) this.suppressParts(partsA[i]!, partsB[j]!, duration);
      }
    }
  }

  private pruneSuppressed(): void {
    const list = this.suppressed;
    if (list.length === 0) return;
    const world = this.physics.world;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i]!;
      if (this.age < entry.until && entry.joint.isValid()) continue;
      if (entry.joint.isValid()) world.removeImpulseJoint(entry.joint, false);
      list[i] = list[list.length - 1]!;
      list.pop();
    }
  }

  private clearSuppressed(): void {
    const list = this.suppressed;
    if (list.length === 0) return;
    const world = this.physics.world;
    for (let i = 0; i < list.length; i++) {
      const j = list[i]!.joint;
      if (j.isValid()) world.removeImpulseJoint(j, false);
    }
    list.length = 0;
  }

  /**
   * Two joints apart (e.g. the hips and a folded shin). For rigs without fitted
   * upper-body contacts, retain their original arm exemptions as well.
   */
  private passes(a: RagPart, b: RagPart): boolean {
    if (a.parent?.parent === b || b.parent?.parent === a) return true;
    const bones = this.source.rig.bones;
    const ra = bones[a.bone]!.joint?.role;
    const rb = bones[b.bone]!.joint?.role;
    const trunk = (r: string | undefined) => r === undefined || r === 'spine' || r === 'head';
    return (ra === 'arm' && trunk(rb)) || (rb === 'arm' && trunk(ra));
  }

  /** In the living groups (`living`). */
  livingLegs = false;

  /**
   * A living body on its feet on its muscles (stage 4b): it passes through other living bodies, and its legs through the
   * dead as well, so a crowd brushing past each other, or walking over the dead, does not trip itself (`LIVING_UPPER`).
   * Off when it falls or dies: from there it lies on and under the others. Out of `CG.Ragdoll` while it lasts, so a
   * query for loose bodies (`Physics.radialImpulse`) passes it by: gore throws a body with muscles itself.
   */
  living(on: boolean): void {
    if (this.livingLegs === on) return;
    this.livingLegs = on;
    const back = on ? 0 : groups(this.build.membership, this.build.collidesWith);
    for (const part of this.parts) {
      const set = on ? (part.muscle?.role === 'leg' ? LIVING_LEGS : LIVING_UPPERS) : back;
      const body = part.body;
      for (let i = 0, n = body.numColliders(); i < n; i++) body.collider(i).setCollisionGroups(set);
    }
    // Its parts meet each other again from here: any the animation brought into each other while it stood stay apart.
    if (!on && this.active) this.ignoreTouching();
  }

  /** Moves the whole chain as one mass, shared out by weight. Nothing here turns it, however hard the push. */
  shove(impulse: THREE.Vector3, maxSpeed = RagTuning.maxShoveSpeed): void {
    if (this.parts.length === 0 || !Number.isFinite(impulse.x + impulse.y + impulse.z)) return;
    const length = impulse.length();
    if (length < 1e-6) return;
    let mass = 0;
    for (const part of this.parts) mass += part.mass;
    const force = DevFlags.force;
    const first = this.parts[0]!;
    first.body.linvel(first.v);
    // Slower under less gravity, by the same share as a blast, so it lands as far.
    const throwScale = this.throwScale;
    const room = Math.max(0, maxSpeed * throwScale * Math.max(force, 1) - first.v.dot(impulse) / length);
    const speed = Math.min(((length * force) / mass) * throwScale, room);
    for (const part of this.parts) part.body.applyImpulse(_d.copy(impulse).multiplyScalar((speed * part.mass) / length), true);
    if (speed + first.v.dot(impulse) / length >= CCD_ON) this.sweep(true);
    this.pushed = true;
    this.velFresh = false;
    this.droveSleeping = false;
  }

  /** Swept collision (Rapier CCD) on every part, on or off: on for a fast throw, off by `measure` once it slows. */
  sweep(on: boolean): void {
    if (this.ccd === on) return;
    this.ccd = on;
    for (const part of this.parts) part.body.enableCcd(on);
  }

  /**
   * Localized rotational twist around the body's centre from a hit at `point` along `dir`.
   * Off-center impacts (e.g. a shoulder, arm, or hip) amplify yaw spin so the body whips violently around its axis;
   * high/low impacts (head, chest, legs) add pitch/tumble spin as the body is flung back.
   */
  applySpin(bone: number, point: THREE.Vector3, dir: THREE.Vector3, strength: number): void {
    if (this.parts.length === 0 || strength <= 0) return;
    if (!Number.isFinite(strength + point.x + point.y + point.z + dir.x + dir.y + dir.z)) return;
    const dLen = dir.length();
    if (dLen < 1e-5) return;
    const hitPart = this.partFor(bone);
    // Lever arm from ragdoll centre to hit point.
    _a.set(point.x - this.center.x, point.y - this.center.y, point.z - this.center.z);
    // Normalized shot direction.
    _b.copy(dir).divideScalar(dLen);
    // Torque direction tau = r x dir.
    _c.crossVectors(_a, _b);
    const lateral = Math.hypot(_a.x, _a.z);
    // Off-center hits (shoulders, flanks, limbs) get dramatic yaw whip; dead-center hits still pitch backward violently.
    if (lateral > 0.08) {
      _c.y *= 2.8;
    } else if (_c.lengthSq() < 0.01) {
      // Pure center hit: pitch backwards about the horizontal right axis (dir x up).
      _c.crossVectors(_b, _up);
    }
    const cLen = _c.length();
    if (cLen < 1e-4) return;
    const lever = clamp(Math.max(cLen, lateral * 1.35), 0.16, 0.95);
    _c.divideScalar(cLen);
    const force = Math.max(DevFlags.force, 0.5);
    const scale = strength * lever * this.throwScale * force;
    // Apply primary torque impulse to the struck part and transfer rotational whip into the trunk parts,
    // sized by true inertia about `_c` so thin limbs whip cleanly without 200-2000 rad/s explosions.
    for (const part of this.parts) {
      part.body.rotation(part.q);
      const share = part === hitPart ? 2.4 : part.bone <= 3 ? 1.55 : 0.45;
      const inertia = 1 / Math.max(invInertia(part, _c), 1e-4);
      const dw = Math.min(13.5 * share * scale, 32);
      _d.copy(_c).multiplyScalar(inertia * dw);
      part.body.applyTorqueImpulse(_d, true);
    }
    this.pushed = true;
    this.velFresh = false;
    this.droveSleeping = false;
  }

  /** Same falloff as Physics.radialImpulse, for bodies too new for it to find. */
  radialImpulse(center: THREE.Vector3, radius: number, blast: number, topScale = 1): void {
    const muscle = this.muscle;
    // Under less gravity the throw is slower and lasts longer, and lands as far.
    const throwScale = this.throwScale;
    const strength = blast * throwScale;
    const pull = strength < 0;
    // One direction for the whole chain: pushed along their own lines, the limbs shoot out sideways from the joints.
    if (muscle) {
      if (pull) {
        _b.set(this.center.x - center.x, this.center.y - center.y, this.center.z - center.z);
      } else {
        _b.set(this.center.x - center.x, this.center.y - center.y + RagTuning.blastLift, this.center.z - center.z);
        _b.y = Math.max(_b.y, Math.hypot(_b.x, _b.z) * RagTuning.blastClimb);
      }
      if (_b.lengthSq() > 1e-6) _b.normalize();
      else _b.set(0, pull ? -1 : 1, 0);
    }
    // `topScale`: a blast that throws harder than any other (a thermobaric wave, weapons/pressure.ts) lifts the ceiling.
    const top = RagTuning.maxBlastSpeed * throwScale * Math.max(DevFlags.force, 1) * topScale;
    const partLift = pull ? 0 : 0.5;
    // A chain shares one ceiling: capped part by part, the light ones would stop short and the body would tear along them.
    let total = 0;
    let mass = 0;
    for (const part of this.parts) {
      part.body.translation(part.p);
      _a.set(part.p.x - center.x, part.p.y - center.y + partLift, part.p.z - center.z);
      total += strength * Math.max(0, 1 - _a.length() / radius) * (muscle ? muscle.blastShare(part) : 1);
      mass += part.mass;
    }
    const limit = Math.abs(total) > top * mass ? (top * mass) / Math.abs(total) : 1;
    for (const part of this.parts) {
      _a.set(part.p.x - center.x, part.p.y - center.y + partLift, part.p.z - center.z);
      const d = _a.length();
      const push = strength * Math.max(0, 1 - d / radius) * limit;
      if (muscle) _a.copy(_b).multiplyScalar(push * muscle.blastShare(part));
      else _a.multiplyScalar(push / Math.max(d, 0.2));
      part.body.applyImpulse(_a, true);
    }
    this.pushed = true;
    this.velFresh = false;
    this.droveSleeping = false;
  }

  /** Marks cached body velocities stale after an external impulse or spin. */
  invalidateVelocity(): void {
    this.velFresh = false;
    this.droveSleeping = false;
  }

  /** The body that carries `bone`: its own, the nearest above it, or the first body if the bone is missing. */
  partFor(bone: number): RagPart {
    const defs = this.source.rig.bones;
    for (let b = bone; b >= 0; b = defs[b]!.parent) {
      if (!defs[b]) break;
      const part = this.partOf[b];
      if (part) return part;
    }
    return this.parts[0]!;
  }

  /** The hand shares a lower arm's rigid body, but has its own capsule. */
  handCollider(bone: number): RAPIER.Collider | null {
    return this.mergedCutColliders.get(bone) ?? null;
  }

  /** Largest distance between the two sides of any joint, in meters. A diagnostic: bones never show it. */
  jointGap(): number {
    let worst = 0;
    for (const part of this.parts) {
      const parent = part.parent;
      if (!parent) continue;
      parent.body.translation(parent.p);
      parent.body.rotation(parent.q);
      part.body.translation(part.p);
      _a.copy(part.anchor).applyQuaternion(parent.q).add(parent.p);
      worst = Math.max(worst, _a.distanceTo(part.p));
    }
    return worst;
  }

  /** A hard landing under another body or a moving door can spread
   * the joint anchors several centimetres apart. Ask just this connected
   * island for one extra contact pass. The window cannot stack. */
  carryFall(): void {
    const root = this.parts[0]?.body;
    if (!root || this.bearingUntil >= 0 || root.additionalPgsIterations() !== 0) return;
    this.bearingUntil = this.age + 0.62;
    root.setAdditionalPgsIterations(1);
  }

  /** Reads motion for settle detection. Call once per frame. */
  measure(dt: number, calmSpeed: number, calmSpin: number): void {
    if (this.bearingUntil >= 0 && this.age >= this.bearingUntil) {
      this.parts[0]?.body.setAdditionalPgsIterations(0);
      this.bearingUntil = -1;
    }
    // Killed in the air, it landed at full gravity last frame, and was heard that way. From here on it falls at the dial.
    if (this.landed) this.setGravity(RagTuning.gravityScale);
    const parts = this.parts;
    const busy = this.muscle?.busy === true;
    if (parts.length > 0 && !busy && !this.pushed && !this.lofted && !this.landed && this.droveSleeping && this.velFresh && this.speed === 0 && parts[0]!.body.isSleeping()) {
      this.thudPart = null;
      this.thudPart2 = null;
      this.thudPart2Dv = 0;
      this.thud = 0;
      this.thudVector = 0;
      this.thudDir.set(0, 0, 0);
      this.thudSpeed = 0;
      this.flopSpin = 0;
      this.jointSnapPart = null;
      this.jointSnapSpin = 0;
      this.slideSpeed = 0;
      this.age += dt;
      this.pruneSuppressed();
      this.muscle?.advance(dt, this.source.bones);
      if (!Boolean(this.muscle?.busy)) {
        this.quiet += dt;
        this.calm += dt;
      } else {
        this.quiet = 0;
        this.calm = 0;
      }
      return;
    }
    const phys = this.physics as { gravityY?: number; world?: { gravity?: { y: number } } };
    const gY = (phys.gravityY ?? phys.world?.gravity?.y ?? -19) * this.gravity;
    const trackVec = !this.pushed && dt > 1e-4;
    let v = 0;
    let w = 0;
    let px = 0;
    let py = 0;
    let pz = 0;
    let mass = 0;
    let worst = 0;
    let secondBest = 0;
    this.thudPart = null;
    this.thudPart2 = null;
    this.thudPart2Dv = 0;
    this.thudPart2Speed = 0;
    const readVel = !this.velFresh;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      if (readVel) {
        part.body.linvel(part.v);
        part.body.angvel(part.w);
      }
      const sq = part.v.lengthSq();
      v = Math.max(v, sq);
      w = Math.max(w, part.w.lengthSq());
      const speed = Math.sqrt(sq);
      const prevSpeed = part.speed;
      const lostScalar = (prevSpeed - speed) * part.mass;
      let dv = 0;
      if (trackVec && part.hasPrevV) {
        const dvx = part.v.x - part.prevV.x;
        const dvy = part.v.y - (part.prevV.y + gY * dt);
        const dvz = part.v.z - part.prevV.z;
        dv = Math.hypot(dvx, dvy, dvz);
        part.dv = dv;
        if (dv > 1e-4) part.dvDir.set(dvx / dv, dvy / dv, dvz / dv);
        else part.dvDir.set(0, 0, 0);
      } else {
        part.dv = 0;
        part.dvDir.set(0, 0, 0);
      }
      part.prevV.copy(part.v);
      part.hasPrevV = true;
      part.speed = speed;
      const impulse = Math.max(lostScalar, dv * part.mass);
      const inSpeed = Math.max(prevSpeed, speed);
      if (impulse > worst) {
        if (this.thudPart && worst > secondBest) {
          this.thudPart2 = this.thudPart;
          this.thudPart2Dv = this.thudPart.dv;
          this.thudPart2Speed = this.thudPartSpeed;
          this.thudPart2Dir.copy(this.thudPart.dvDir);
          secondBest = worst;
        }
        worst = impulse;
        this.thudPart = part;
        this.thudPartSpeed = inSpeed;
      } else if (impulse > secondBest && part.dv > 1.8) {
        secondBest = impulse;
        this.thudPart2 = part;
        this.thudPart2Dv = dv;
        this.thudPart2Speed = inSpeed;
        this.thudPart2Dir.copy(part.dvDir);
      }
      px += part.v.x * part.mass;
      py += part.v.y * part.mass;
      pz += part.v.z * part.mass;
      mass += part.mass;
    }
    this.velFresh = true;
    const momentum = Math.hypot(px, py, pz);
    // Gravity-compensated chain-wide external momentum change: internal joint impulses cancel by Newton's 3rd law,
    // so |ΔP_ext| isolates real world/wall/corpse contacts even on glancing wall deflections.
    if (trackVec && this.hasPrevMomentum && mass > 0) {
      const dpx = px - this.prevMomentum.x;
      const dpy = py - (this.prevMomentum.y + mass * gY * dt);
      const dpz = pz - this.prevMomentum.z;
      const dp = Math.hypot(dpx, dpy, dpz);
      this.thudVector = dp;
      if (dp > 1e-4) this.thudDir.set(dpx / dp, dpy / dp, dpz / dp);
      else this.thudDir.set(0, 0, 0);
    } else {
      this.thudVector = 0;
      this.thudDir.set(0, 0, 0);
    }
    this.prevMomentum.set(px, py, pz);
    this.hasPrevMomentum = true;
    // A landing is the floor taking a fall away. Read from the whole chain's loss of momentum, gravity alone slowing a rising
    // body in a long frame, or a round against its motion, counted as one and slowed it to the dial in mid-air.
    this.landed = this.lofted && !this.pushed && py - this.lift > RagTuning.landThud * mass;
    if (this.rebound > 0 && mass > 0) {
      // Wait through foot contacts until the trunk has slowed. A missed floor over a drop must not bounce in mid-air.
      if (this.lift < -3 * mass && py > -5 * mass && py - this.lift > 1.5 * mass) {
        const up = this.rebound * this.throwScale;
        for (const part of parts) {
          part.body.linvel(part.v);
          part.v.multiplyScalar(0.08).setY(up);
          part.body.setLinvel(part.v, true);
        }
        this.muscle?.reflex?.thrown();
        this.invalidateVelocity();
        this.rebound = 0;
      } else if (!this.pushed && py >= -mass) this.rebound = 0;
    }
    this.lift = py;
    this.pushed = false;
    this.thud = this.momentum - momentum;
    this.thudSpeed = mass > 0 ? Math.max(this.momentum, momentum) / mass : 0;
    this.momentum = momentum;
    this.mass = mass;
    this.speed = Math.sqrt(v);
    if (this.ccd && mass > 0 && momentum / mass < CCD_OFF) this.sweep(false);
    this.age += dt;
    this.pruneSuppressed();
    // Smoothed horizontal slide speed (full-gravity equivalent) when moving along a surface rather than airborne.
    const comVx = mass > 0 ? px / mass : 0;
    const comVy = mass > 0 ? py / mass : 0;
    const comVz = mass > 0 ? pz / mass : 0;
    const horiz = Math.hypot(comVx, comVz);
    const sliding = !this.lofted && !this.muscle?.standing && this.age > 0.08 && Math.abs(comVy) < 1.6 && horiz > 0.65;
    const targetSlide = sliding ? horiz / this.throwScale : 0;
    const slideRate = targetSlide > this.slideSpeed ? 12 : 18;
    this.slideSpeed += (targetSlide - this.slideSpeed) * (1 - Math.exp(-slideRate * dt));
    if (this.slideSpeed < 0.05) this.slideSpeed = 0;

    this.muscle?.advance(dt, this.source.bones);
    if (this.muscle) {
      // Engage on whole-body motion, then wait for the fastest limb to slow before relaxing.
      const brace = this.muscle.passiveTone > 0 && (this.braced
        ? this.speed > MuscleTuning.releaseSpeed : this.thudSpeed > MuscleTuning.braceSpeed);
      if (brace !== this.braced) this.braceHinges(brace);
    }
    // A body holding itself up, or twitching, is not a body at rest, however slowly it moves.
    const stillBusy = this.muscle?.busy === true;
    if (this.speed < RagTuning.quietSpeed && !stillBusy) this.quiet += dt;
    else this.quiet = 0;
    const still = w < calmSpin * calmSpin || this.quiet > RagTuning.limitsOffAfter;
    if (this.speed < calmSpeed && still && !stillBusy) this.calm += dt;
    else this.calm = 0;
  }

  /** Puts the chain on a new share of world gravity, keeping whatever share of its own weight each muscle carries. */
  private setGravity(gravity: number): void {
    const k = gravity / this.gravity;
    this.gravity = gravity;
    this.lofted = false;
    this.landed = false;
    for (const part of this.parts) part.body.setGravityScale(part.body.gravityScale() * k, false);
    this.muscle?.reweigh(k);
  }

  /** Writes current body velocities into `out`, indexed by bone (bone-origin velocity), for rebuilding part of this chain. */
  writeSeeds(out: Float32Array): void {
    out.fill(0);
    this.source.root.updateMatrixWorld(true);
    for (const b of this.order) {
      const part = this.partFor(b);
      part.body.linvel(part.v);
      part.body.angvel(part.w);
      // Rapier's linvel() is at the CoM, while Rag.create() expects bone-origin velocity and adds w x (com - p_bone).
      const com = part.body.worldCom();
      if (b === part.bone) part.body.translation(_a);
      else _a.setFromMatrixPosition(this.source.bones[b]!.matrixWorld);
      _b.set(_a.x - com.x, _a.y - com.y, _a.z - com.z);
      _c.crossVectors(part.w, _b);
      const o = b * SEED_STRIDE;
      out[o] = part.v.x + _c.x;
      out[o + 1] = part.v.y + _c.y;
      out[o + 2] = part.v.z + _c.z;
      out[o + 3] = part.w.x;
      out[o + 4] = part.w.y;
      out[o + 5] = part.w.z;
    }
  }

  /** Removes `subtree` from this chain: its bodies go away and the bones stop being driven. */
  cut(subtree: Uint8Array): void {
    const { physics, parts, info } = this;
    for (const [bone, collider] of this.mergedCutColliders) {
      if (subtree[bone] !== 1) continue;
      this.mergedCutColliders.delete(bone);
      const owner = this.partFor(bone);
      if (subtree[owner.bone] === 1) continue;
      physics.world.removeCollider(collider, true);
      owner.body.recomputeMassPropertiesFromColliders();
      owner.refreshMass();
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]!;
      if (subtree[part.bone] !== 1) continue;
      physics.world.removeRigidBody(part.body);
      this.partOf[part.bone] = null;
      parts.splice(i, 1);
    }
    for (let i = 0; i < info.count; i++) if (subtree[i] === 1) {
      this.mask[i] = 0;
      if (i === H.chest) this.ribs = undefined;
      if (i === H.head) this.chin = undefined;
      this.boneShapes[i] = undefined;
    }
    this.order = this.order.filter(b => subtree[b] !== 1);
    // What left with the limb was not lost to anything.
    this.momentum = 0;
    this.lift = NaN;
    this.poseFresh = false;
    this.velFresh = false;
    this.droveSleeping = false;
    if (this.active && parts.length > 0) this.muscle?.bind();
  }

  /**
   * Takes every body out of the world. The pose stays on the bones. With `rest`, a fixed capsule is left where each of
   * the chain's capsules lay, the same shapes in the same places, so what lands on it later rests on it, and waking it
   * puts back exactly what was there: nothing lying on it is pushed. They meet ragdolls, limbs and nothing else: not the
   * player, the living, bullets or the nav.
   */
  freeze(rest = false): void {
    if (!this.active) return;
    this.muscle?.stop();
    this.clearSuppressed();
    if (rest) {
      if (Gore6.support && (this.build.chainRoot === 0 || Gore6.aging)) this.restSupport = RestSupport.capture(this);
      this.leaveShapes();
    } else this.boneShapes.length = 0;
    this.ribs = this.chin = undefined;
    for (const part of this.parts) this.physics.world.removeRigidBody(part.body);
    this.parts.length = 0;
    this.active = false;
    this.poseFresh = false;
    this.velFresh = false;
    this.droveSleeping = false;
    this.hasPrevMomentum = false;
    this.slideSpeed = 0;
    this.flopSpin = 0;
    this.jointSnapPart = null;
    this.jointSnapSpin = 0;
  }

  private leaveShapes(): void {
    const { R, world } = this.physics;
    const lo = this.restMin.set(Infinity, Infinity, Infinity);
    const hi = this.restMax.set(-Infinity, -Infinity, -Infinity);
    this.restPoints.length = 0;
    for (const part of this.parts) {
      const body = part.body;
      for (let i = 0, n = body.numColliders(); i < n; i++) {
        const c = body.collider(i);
        if (c === this.ribs || c === this.chin) continue;
        const t = c.translation();
        const radius = c.radius();
        // A ball has no half height.
        const half = c.shapeType() === R.ShapeType.Capsule ? c.halfHeight() : 0;
        const desc = (half > 0 ? R.ColliderDesc.capsule(half, radius) : R.ColliderDesc.ball(radius))
          .setTranslation(t.x, t.y, t.z)
          .setRotation(c.rotation())
          .setFriction(this.build.friction)
          .setRestitution(this.build.restitution)
          .setCollisionGroups(REST_GROUPS);
        const fixed = world.createCollider(desc), bone = this.contactBone(c);
        this.restShapes.push(fixed);
        if (bone >= 0) this.boneShapes[bone] = fixed;
        if (Gore6.support) RestSupport.replaced(c);
        this.restPoints.push(t.x, t.y, t.z);
        // The box is tight: a capsule lying down is only its radius high, and what lies on what is read from it.
        const r = c.rotation();
        _a.set(0, half, 0).applyQuaternion(_q.set(r.x, r.y, r.z, r.w));
        const ex = Math.abs(_a.x) + radius, ey = Math.abs(_a.y) + radius, ez = Math.abs(_a.z) + radius;
        lo.set(Math.min(lo.x, t.x - ex), Math.min(lo.y, t.y - ey), Math.min(lo.z, t.z - ez));
        hi.set(Math.max(hi.x, t.x + ex), Math.max(hi.y, t.y + ey), Math.max(hi.z, t.z + ez));
      }
    }
  }

  /**
   * A chain frozen without its capsules (built asleep, or dropped over the budget for them) is given them where it
   * lies: it simulates for no time at all, only long enough to read where its capsules are.
   */
  rest(): void {
    if (this.active || this.resting) return;
    this.create(null);
    this.freeze(true);
  }

  /** Takes the fixed capsules away and leaves the chain as it was before there were any: something bodies fall through. */
  dropRest(): void {
    if (this.restShapes.length === 0) return;
    this.restSupport = null;
    this.onUnrest?.(this);
    const world = this.physics.world;
    for (const c of this.restShapes) world.removeCollider(c, false);
    this.restShapes.length = 0;
    this.boneShapes.length = 0;
  }

  /** Puts bodies back at the current pose, at rest. */
  wake(seeds: Float32Array | null = null): void {
    if (this.active) return;
    this.dropRest();
    this.create(seeds);
    this.muscle?.spend();
  }

  /** Removes everything. The source's own lifetime is the caller's business. */
  destroy(): void {
    this.freeze();
    this.dropRest();
  }
}

function wholeVolume(info: RigInfo): number {
  let v = 0;
  for (let i = 0; i < info.count; i++) v += info.volume[i]!;
  return v;
}

function clampRelSwingTwist(
  rel: THREE.Quaternion,
  axis: THREE.Vector3,
  maxSwing: number,
  maxTwist: number,
  out: THREE.Quaternion,
): THREE.Quaternion {
  splitSwing(rel, axis);
  const { angle, twist, x, y, z, hasSwing } = swingTwist;
  const clampedTwist = clamp(twist, -maxTwist, maxTwist);
  const clampedSwing = Math.min(angle, maxSwing);
  if (Math.abs(clampedTwist) > 1e-6) _q4.setFromAxisAngle(axis, clampedTwist);
  else _q4.identity();
  if (hasSwing && clampedSwing > 1e-6) {
    _d.set(x, y, z);
    out.setFromAxisAngle(_d, clampedSwing).multiply(_q4);
  } else {
    out.copy(_q4);
  }
  return out;
}

/** Rapier measures parent to child, the opposite of the rig. Always leave room for the pose already on the joint. */
function setHingeStops(hinge: RAPIER.RevoluteImpulseJoint, joint: JointDef, angle: number, soft: boolean): void {
  let lo = -(joint.max ?? 0);
  let hi = -(joint.min ?? 0);
  if (soft) {
    const t = MuscleTuning;
    const folded = joint.role === 'leg' ? t.kneeMarginFolded : t.hardMarginFolded;
    lo -= lo === 0 ? t.hardMarginStraight : folded;
    hi += hi === 0 ? t.hardMarginStraight : folded;
  }
  hinge.setLimits(Math.min(lo, angle - 0.02), Math.max(hi, angle + 0.02));
}

function hingeAngle(parent: THREE.Quaternion, child: THREE.Quaternion, axis: THREE.Vector3): number {
  const q = _q2.copy(parent).conjugate().multiply(child);
  const dot = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  let a = 2 * Math.atan2(dot, q.w);
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Velocity-level soft constraint: stable at any stiffness, because it can only remove closing speed. */
function correct(c: RagPart, p: RagPart, axis: THREE.Vector3, rel: THREE.Vector3, excess: number, dt: number): void {
  const t = RagTuning;
  const target = -Math.min((excess * t.limitBeta) / dt, t.limitMaxSpeed);
  const current = rel.dot(axis);
  if (current <= target) return;
  const lambda = (target - current) / (invInertia(p, axis) + invInertia(c, axis));
  c.tau.addScaledVector(axis, lambda);
  p.tau.addScaledVector(axis, -lambda);
}

/** Collision filters for the chain kinds. */
export const BodyFilter = {
  membership: CG.Ragdoll,
  collidesWith: CG.World | CG.Ragdoll | CG.Gib | LIVING_UPPER,
};
export const LimbFilter = {
  membership: CG.Gib,
  collidesWith: CG.World | CG.Ragdoll | CG.Gib | LIVING_UPPER,
};
