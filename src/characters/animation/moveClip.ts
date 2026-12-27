/**
 * Full-body keyed moves over the procedural animation (a flying kick, a dive, a vault): the Advisors' acrobatics.
 *
 * A clip is a list of keys on a 1.85 m body: hips, the pelvis's turn, trunk, head, both feet, both hands and the gun. Between
 * keys every number runs on a spline, so a body flows through its poses instead of stopping at each (a key marked `stop` is
 * the exception: a hard stop or a hold). A foot marked `plant` is pinned in the world while consecutive keys keep it planted,
 * so it never slides under a root that moves. `HumanoidAnimator.playMove` lays the result over its own pose, easing in and
 * out, and keeps the body above the floor.
 *
 * Body space: x to his left, y up from his root, z ahead. Rotations are radians; yaw + turns him left, roll - puts his head
 * toward his left. Times are seconds in the clip data.
 */
import * as THREE from 'three';
import { HumanoidBone as H } from '../rig';
import { clearTorso, type Limb, type SupportGrip } from './ik';
import { poseSword, type SwordHold } from './swordPose';

export type Space = 'root' | 'hips' | 'chest' | 'world';
type V3 = readonly [number, number, number];

export interface Spot {
  p: V3;
  /** Where `p` is measured from. `root` by default for feet, `chest` for hands. */
  s?: Space;
  /** Feet: pitch of the sole, and pinned in the world while consecutive keys are planted. */
  pitch?: number;
  plant?: boolean;
  /** `world`: which of the move's anchor points, plus `p` as an offset. */
  at?: string;
}

export interface MoveKey {
  /** Seconds from the start. */
  t: number;
  /** A hard stop or a hold: the spline arrives and leaves with no speed. */
  stop?: boolean;
  hips: V3;
  /** Pelvis pitch, yaw, roll. */
  rot: V3;
  /** Trunk bend, twist, roll. */
  spine: V3;
  /** Head pitch, yaw, roll on top of the chest. */
  head?: V3;
  /** 0..1 how far the legs are the clip's (0: the ordinary gait runs under it). Default 1. */
  legs?: number;
  /** 0..1 the same for the arms and gun. Default 1. */
  arms?: number;
  fl: Spot;
  fr: Spot;
  /** Free-hand targets (the left when off the foregrip; the right when he holds nothing). */
  hl?: Spot;
  hr?: Spot;
  /** The weapon's origin, from the chest in chest axes (or from the root with `gunRoot`). */
  gun?: V3;
  gunRoot?: boolean;
  /** Its pitch, yaw, roll from the chest when it is not on the target. */
  gunRot?: V3;
  /** 0..1 muzzle on the move's target. */
  aim?: number;
  /** 0..1 left hand on the foregrip. */
  off?: number;
  /**
   * A two-handed sword (`MoveOpts.sword`): the middle of the right hand's grip and the way the blade points, both in body
   * axes from his root. The right hand holds it there, the left closes on the grip by `off`, and the edge leads the cut by
   * itself while the blade is moving fast; `edge` is the way it faces when it is not.
   */
  hilt?: V3;
  tip?: V3;
  edge?: V3;
  /** Where along the sword the left hand holds, metres from the right (a half-sword grip is up the blade). */
  left?: number;
  /** 0..1 the head turns to the target. */
  look?: number;
  /** Share of the move's `lift` (a cover's height) added to the hips. */
  lift?: number;
  /** 0..1 how far the hips are the clip's (0: the gait's, for an upper-body move like the swagger). Default 1. */
  body?: number;
}

export interface MoveClip {
  readonly name: string;
  readonly keys: readonly MoveKey[];
  /** Seconds to ease in, and out after the last key (or after `stop`). */
  readonly fadeIn: number;
  readonly fadeOut: number;
  /** The clip repeats (the swagger). Its first and last keys must match. */
  readonly loop?: boolean;
  /** A loop that runs on the gait's phase, one clip length a stride, so shoulders roll with the steps. */
  readonly onGait?: boolean;
}

export interface MoveOpts {
  /** Swaps left and right for the body (hands and gun are left as authored). */
  mirror?: boolean;
  /** What he aims and looks at, in the world. Read live. */
  target?: THREE.Vector3 | null;
  /** World points for `world` spots. Read live. */
  anchors?: Readonly<Record<string, THREE.Vector3>>;
  /** Metres added to the hips by keys with `lift` (the height of the thing he vaults). */
  lift?: number;
  /** Rotation of the left hand's socket when something is held in it, so it can point at the target. */
  leftSocket?: THREE.Quaternion | null;
  /** The sword in his hands, for clips with `hilt` keys. */
  sword?: SwordHold | null;
  /** Seconds to blend from the pose the last move left him in. */
  mix?: number;
  /** Extra sideways shift of the hips per unit of the gait's phase (the swagger's walk). */
  gaitSway?: number;
}

/** What the animator lends a move: its body. */
export interface MoveBody {
  readonly bones: readonly THREE.Bone[];
  readonly root: THREE.Object3D;
  readonly height: number;
  readonly feet: readonly { readonly side: 1 | -1; readonly limb: Limb | null; readonly hipOffset: THREE.Vector3 }[];
  readonly hands: readonly { readonly side: 1 | -1; readonly limb: Limb | null; readonly shoulderOffset: THREE.Vector3 }[];
  readonly support: SupportGrip;
  readonly grip: { readonly socketPos: THREE.Vector3; readonly socketRot: THREE.Quaternion; readonly foregrip: THREE.Vector3 | null } | null;
  /** The gait's phase, 0..1, and how much he is moving, 0..1. */
  readonly phase: number;
  readonly moving: number;
  hidden(bone: number): boolean;
  /** Floor height under a world point near his feet, or null. */
  floorAt(x: number, y: number, z: number): number | null;
}

// Channels of one key, flattened.
const HIPS = 0, ROT = 3, SPINE = 6, HEAD = 9, FL = 12, FR = 15, HL = 18, HR = 21, GUN = 24, GROT = 27;
const LEGS = 30, ARMS = 31, FLP = 32, FRP = 33, AIM = 34, OFF = 35, LOOK = 36, LIFT = 37, BODY = 38;
const HILT = 39, TIP = 42, EDGE = 45, LEFT = 48;
const N = 49;

interface Baked {
  readonly t: number[];
  readonly v: Float64Array[];
  readonly m: Float64Array[];
}

const baked = new WeakMap<MoveClip, Baked>();

/** Down and ahead: which way an edge faces with nothing to cut. */
const REST_EDGE: V3 = [0, -0.6, 0.8];

function flatten(k: MoveKey): Float64Array {
  const v = new Float64Array(N);
  const put = (i: number, a: V3 | undefined, d: V3 = [0, 0, 0]) => v.set(a ?? d, i);
  put(HIPS, k.hips);
  put(ROT, k.rot);
  put(SPINE, k.spine);
  put(HEAD, k.head);
  put(FL, k.fl.p);
  put(FR, k.fr.p);
  put(HL, k.hl?.p, [0.18, -0.4, 0.12]);
  put(HR, k.hr?.p, [-0.18, -0.4, 0.12]);
  put(GUN, k.gun, [-0.13, 0.15, 0.33]);
  put(GROT, k.gunRot);
  v[LEGS] = k.legs ?? 1;
  v[ARMS] = k.arms ?? 1;
  v[FLP] = k.fl.pitch ?? 0;
  v[FRP] = k.fr.pitch ?? 0;
  v[AIM] = k.aim ?? 0;
  v[OFF] = k.off ?? 1;
  v[LOOK] = k.look ?? 0;
  v[LIFT] = k.lift ?? 0;
  v[BODY] = k.body ?? 1;
  put(HILT, k.hilt, [-0.02, 1.02, 0.36]);
  put(TIP, k.tip, [0, 0.42, 0.9]);
  put(EDGE, k.edge, REST_EDGE);
  v[LEFT] = k.left ?? Number.NaN;
  return v;
}

/** Tangents for the spline: the slope between a key's neighbours, none at a stop, and never past a turning point. */
function bake(clip: MoveClip): Baked {
  let b = baked.get(clip);
  if (b) return b;
  const keys = clip.keys;
  const t = keys.map(k => k.t);
  const v = keys.map(flatten);
  const m = keys.map(() => new Float64Array(N));
  const last = keys.length - 1;
  for (let i = 0; i <= last; i++) {
    if (keys[i]!.stop) continue;
    const a = clip.loop && i === 0 ? last - 1 : i - 1;
    const c = clip.loop && i === last ? 1 : i + 1;
    if (a < 0 || c > last) continue;
    const dtA = clip.loop && i === 0 ? t[last]! - t[last - 1]! : t[i]! - t[a]!;
    const dtC = clip.loop && i === last ? t[1]! - t[0]! : t[c]! - t[i]!;
    for (let j = 0; j < N; j++) {
      const s0 = (v[i]![j]! - v[a]![j]!) / Math.max(dtA, 1e-3);
      const s1 = (v[c]![j]! - v[i]![j]!) / Math.max(dtC, 1e-3);
      // A value that turns round here stops for the turn, or the spline overshoots through floors and walls.
      m[i]![j] = s0 * s1 <= 0 ? 0 : (s0 * dtC + s1 * dtA) / Math.max(dtA + dtC, 1e-3);
    }
  }
  baked.set(clip, b = { t, v, m });
  return b;
}

export const clipLength = (clip: MoveClip): number => clip.keys[clip.keys.length - 1]!.t;

/** The key before `t`, and how far into the span to the next, 0..1. */
function span(b: Baked, t: number): { i: number; u: number } {
  const keys = b.t;
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1]!) i++;
  const d = keys[i + 1]! - keys[i]!;
  _span.i = i;
  _span.u = d > 0 ? Math.min(1, Math.max(0, (t - keys[i]!) / d)) : 1;
  return _span;
}
const _span = { i: 0, u: 0 };

/** How fast the blade's direction is changing at the last sample, a second. */
const _swing = new THREE.Vector3();

/** Every channel at `t` seconds, into `out` (a spline through the keys). */
export function sampleClip(clip: MoveClip, t: number, out: Float64Array): { i: number; u: number } {
  const b = bake(clip);
  if (clip.keys.length < 2) {
    out.set(b.v[0]!);
    return { i: 0, u: 0 };
  }
  const at = clip.loop ? t % clipLength(clip) : t;
  const { i, u } = span(b, at);
  const d = b.t[i + 1]! - b.t[i]!;
  const u2 = u * u, u3 = u2 * u;
  const h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = -2 * u3 + 3 * u2, h3 = u3 - u2;
  const a = b.v[i]!, c = b.v[i + 1]!, ma = b.m[i]!, mc = b.m[i + 1]!;
  for (let j = 0; j < N; j++) out[j] = h0 * a[j]! + h1 * d * ma[j]! + h2 * c[j]! + h3 * d * mc[j]!;
  const g0 = (6 * u2 - 6 * u) / d, g1 = 3 * u2 - 4 * u + 1, g3 = 3 * u2 - 2 * u;
  for (let k = 0; k < 3; k++) _swing.setComponent(k, d > 0 ? g0 * (a[TIP + k]! - c[TIP + k]!) + g1 * ma[TIP + k]! + g3 * mc[TIP + k]! : 0);
  return { i, u };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t: number) => t * t * (3 - 2 * t);

const qEuler = (out: THREE.Quaternion, x: number, y: number, z: number) => out.setFromEuler(_euler.set(x, y, z, 'YXZ'));
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _pose = new Float64Array(N);
const _pelvisPos = new THREE.Vector3();
const _pelvisQ = new THREE.Quaternion();
const _chestPos = new THREE.Vector3();
const _chestQ = new THREE.Quaternion();
const _weaponPos = new THREE.Vector3();
const _weaponQ = new THREE.Quaternion();
const _target = new THREE.Vector3();
const _aimQ = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _u = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _a = new THREE.Vector3();
const _c = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _grip = new THREE.Vector3();

const SWORD_BONES = [H.upperArmL, H.foreArmL, H.handL, H.upperArmR, H.foreArmR, H.handR] as const;

/** Radius a bone keeps off the floor, for a 1.85 m body. */
const CLEAR: readonly (readonly [number, number])[] = [
  [H.head, 0.12], [H.chest, 0.15], [H.hips, 0.14], [H.handL, 0.045], [H.handR, 0.045], [H.foreArmL, 0.055], [H.foreArmR, 0.055],
  [H.shinL, 0.075], [H.shinR, 0.075], [H.footL, 0.05], [H.footR, 0.05],
];

/** One move being played on one body. Reused: `start` it again for the next. */
export class MovePlayer {
  clip: MoveClip | null = null;
  opts: MoveOpts = {};
  /** Seconds into the clip. */
  t = 0;
  /** 0..1 how much of the body is the move's. */
  weight = 0;
  private stopping = false;
  private fadeOut = 0.15;
  /** Where each foot was pinned, in the world, and whether it is pinned now. */
  private readonly pinL = new THREE.Vector3();
  private readonly pinR = new THREE.Vector3();
  private heldL = false;
  private heldR = false;
  private readonly saved: THREE.Quaternion[] = [];
  private readonly savedHips = new THREE.Vector3();
  /** The pose the last move ended in, blended out over `mixFor` seconds. */
  private readonly from: THREE.Quaternion[] = [];
  private readonly fromHips = new THREE.Vector3();
  private readonly last: THREE.Quaternion[] = [];
  private readonly lastHips = new THREE.Vector3();
  private mixFor = 0;
  private mixLeft = 0;
  /** Metres the body was raised last frame to stay above the floor. */
  lifted = 0;

  get playing(): boolean {
    return this.clip !== null;
  }

  start(clip: MoveClip, opts: MoveOpts = {}): void {
    // Taking over from another move keeps its weight, so the body does not drop back to standing for a frame.
    this.weight = this.clip ? this.weight : 0;
    this.mixLeft = this.mixFor = this.clip && this.last.length ? opts.mix ?? 0 : 0;
    if (this.mixLeft > 0) {
      for (let i = 0; i < this.last.length; i++) (this.from[i] ??= new THREE.Quaternion()).copy(this.last[i]!);
      this.fromHips.copy(this.lastHips);
    }
    this.clip = clip;
    this.opts = opts;
    this.t = 0;
    this.stopping = false;
    this.fadeOut = clip.fadeOut;
    this.heldL = this.heldR = false;
  }

  /** Eases out over `seconds` (the clip's own if left out), wherever it is. */
  stop(seconds?: number): void {
    if (!this.clip) return;
    this.stopping = true;
    this.fadeOut = Math.max(0.001, seconds ?? this.clip.fadeOut);
  }

  clear(): void {
    this.clip = null;
    this.opts = {};
    this.t = this.weight = this.mixLeft = 0;
    this.last.length = 0;
    this.stopping = false;
    this.heldL = this.heldR = false;
  }

  /** Everything `apply` moves on the player itself, to put back after a probe (gore reading a body's speed). */
  hold(): () => void {
    const { clip, opts, t, weight, stopping, fadeOut, heldL, heldR, lifted } = this;
    const l = this.pinL.clone(), r = this.pinR.clone();
    return () => {
      this.clip = clip;
      this.opts = opts;
      this.t = t;
      this.weight = weight;
      this.stopping = stopping;
      this.fadeOut = fadeOut;
      this.heldL = heldL;
      this.heldR = heldR;
      this.lifted = lifted;
      this.pinL.copy(l);
      this.pinR.copy(r);
    };
  }

  /** Advances by `dt` and writes the move over the pose already on the bones. */
  apply(body: MoveBody, dt: number): void {
    const clip = this.clip;
    if (!clip) return;
    this.t += dt;
    const length = clipLength(clip);
    if (!clip.loop && this.t >= length) this.stopping = true;
    if (this.stopping) {
      this.weight -= dt / this.fadeOut;
      if (this.weight <= 0) {
        this.clear();
        return;
      }
    } else this.weight = Math.min(1, this.weight + (clip.fadeIn > 0 ? dt / clip.fadeIn : 1));
    const w = smooth(clamp01(this.weight));
    const bones = body.bones;
    if (this.saved.length !== bones.length) for (let i = this.saved.length; i < bones.length; i++) this.saved.push(new THREE.Quaternion());
    for (let i = 0; i < bones.length; i++) this.saved[i]!.copy(bones[i]!.quaternion);
    this.savedHips.copy(bones[H.hips]!.position);
    this.write(body, clip, w);
    if (this.mixLeft > 0) {
      this.mixLeft = Math.max(0, this.mixLeft - dt);
      const keep = smooth(this.mixLeft / this.mixFor);
      for (let i = 0; i < bones.length && i < this.from.length; i++) bones[i]!.quaternion.slerp(this.from[i]!, keep);
      bones[H.hips]!.position.lerp(this.fromHips, keep);
    }
    if (this.opts.sword) {
      for (let i = 0; i < bones.length; i++) (this.last[i] ??= new THREE.Quaternion()).copy(bones[i]!.quaternion);
      this.lastHips.copy(bones[H.hips]!.position);
    }
  }

  private write(body: MoveBody, clip: MoveClip, w: number): void {
    const at = clip.onGait ? body.phase * clipLength(clip) : clip.loop ? this.t : Math.min(this.t, clipLength(clip));
    const { i, u } = sampleClip(clip, at, _pose);
    const keyA = clip.keys[i]!;
    const keyB = clip.keys[Math.min(i + 1, clip.keys.length - 1)]!;
    const o = this.opts;
    const m = o.mirror ? -1 : 1;
    const s = body.height / 1.85;
    const bones = body.bones;
    const root = body.root;
    const yaw = root.rotation.y;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);

    // The target, in body space.
    const hasTarget = !!o.target;
    if (hasTarget) toBody(o.target!, root, cos, sin, _target);

    const sway = (o.gaitSway ?? 0) * Math.sin(body.phase * Math.PI * 2) * body.moving;
    _pelvisPos.set((_pose[HIPS]! * m + sway) * s, _pose[HIPS + 1]! * s + _pose[LIFT]! * (o.lift ?? 0), _pose[HIPS + 2]! * s);
    qEuler(_pelvisQ, _pose[ROT]!, _pose[ROT + 1]! * m, _pose[ROT + 2]! * m);
    const legs = clamp01(_pose[LEGS]!) * w;
    const arms = clamp01(_pose[ARMS]!) * w;

    // The hips belong to the move unless a key leaves them to the gait; the trunk always does, by the move's weight.
    const hips = bones[H.hips]!;
    const hw = clamp01(_pose[BODY]!) * w;
    hips.position.lerpVectors(this.savedHips, _pelvisPos, hw);
    _q.copy(this.saved[H.hips]!).slerp(_pelvisQ, hw);
    hips.quaternion.copy(_q);
    _pelvisPos.copy(hips.position);
    _pelvisQ.copy(hips.quaternion);

    const bend = _pose[SPINE]!, twist = _pose[SPINE + 1]! * m, roll = _pose[SPINE + 2]! * m;
    const spine = bones[H.spine]!, chest = bones[H.chest]!;
    qEuler(_q, bend * 0.45, twist * 0.45, roll * 0.5);
    spine.quaternion.copy(this.saved[H.spine]!).slerp(_q, w);
    qEuler(_q, bend * 0.55, twist * 0.55, roll * 0.5);
    chest.quaternion.copy(this.saved[H.chest]!).slerp(_q, w);
    _chestQ.copy(_pelvisQ).multiply(spine.quaternion).multiply(chest.quaternion);
    _chestPos.copy(spine.position).applyQuaternion(_pelvisQ).add(_pelvisPos);
    _qb.copy(_pelvisQ).multiply(spine.quaternion);
    _chestPos.add(_v.copy(chest.position).applyQuaternion(_qb));

    // Head: its own pose, then turned toward the target by `look`.
    const neck = bones[H.neck]!, head = bones[H.head]!;
    const hp = _pose[HEAD]!, hy = _pose[HEAD + 1]! * m, hr = _pose[HEAD + 2]! * m;
    qEuler(_q, hp * 0.4, hy * 0.4, hr * 0.4);
    neck.quaternion.copy(this.saved[H.neck]!).slerp(_q, w);
    qEuler(_q, hp * 0.6, hy * 0.6, hr * 0.6);
    head.quaternion.copy(this.saved[H.head]!).slerp(_q, w);
    const look = clamp01(_pose[LOOK]!) * w;
    if (look > 0.001 && hasTarget) {
      _v.copy(_target).sub(_chestPos);
      _v.y -= 0.3 * s;
      // In the chest's own axes, and no further than a neck turns.
      _v.applyQuaternion(_qc.copy(_chestQ).invert());
      const ly = Math.max(-1.35, Math.min(1.35, Math.atan2(_v.x, _v.z)));
      const lp = Math.max(-0.7, Math.min(0.7, -Math.atan2(_v.y, Math.hypot(_v.x, _v.z))));
      qEuler(_q, lp * 0.4, ly * 0.4, 0);
      neck.quaternion.slerp(_q, look);
      qEuler(_q, lp * 0.6, ly * 0.6, 0);
      head.quaternion.slerp(_q, look);
    }

    this.poseArms(body, keyA, keyB, u, s, m, arms, cos, sin, hasTarget);
    this.poseLegs(body, keyA, keyB, u, s, m, legs, cos, sin);
    // An upper-body move leaves the walk's own footing alone.
    if (hw > 0.001 || legs > 0.001) this.clearFloor(body, s, w);
  }

  private poseArms(body: MoveBody, a: MoveKey, b: MoveKey, u: number, s: number, m: number, arms: number, cos: number, sin: number, hasTarget: boolean): void {
    if (arms <= 0.001) {
      // The gait's arms stay, but on a trunk that has moved: they are already local to it, so nothing to do.
      return;
    }
    const bones = body.bones;
    const sword = this.opts.sword;
    if (sword && !body.hidden(H.upperArmR) && !body.hidden(H.foreArmR)) {
      const free = clamp01(_pose[OFF]!);
      if (free < 0.999) this.resolve(body, a.hl, b.hl, u, HL, 'chest', s, m, cos, sin, _hand);
      poseSword(body, sword, _pose, HILT, TIP, EDGE, _swing, _pose[LEFT]!, free, _hand, _chestPos, _chestQ, _pelvisQ, s, m);
      if (arms < 0.999) {
        for (const i of SWORD_BONES) bones[i]!.quaternion.slerp(this.saved[i]!, 1 - arms);
      }
      return;
    }
    const grip = body.grip && !body.hidden(H.upperArmR) && !body.hidden(H.foreArmR) ? body.grip : null;
    const aim = clamp01(_pose[AIM]!);
    if (grip) {
      const root = a.gunRoot || b.gunRoot;
      _weaponPos.set(_pose[GUN]! * s, _pose[GUN + 1]! * s, _pose[GUN + 2]! * s);
      if (!root) _weaponPos.applyQuaternion(_chestQ).add(_chestPos);
      qEuler(_weaponQ, _pose[GROT]!, _pose[GROT + 1]!, _pose[GROT + 2]!);
      _weaponQ.premultiply(_chestQ);
      if (aim > 0.001 && hasTarget) {
        _v.copy(_target).sub(_weaponPos);
        qEuler(_aimQ, -Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), Math.atan2(_v.x, _v.z), 0);
        _weaponQ.slerp(_aimQ, aim);
      }
    }
    for (const h of body.hands) {
      const limb = h.limb;
      const upper = h.side > 0 ? H.upperArmL : H.upperArmR;
      const lower = h.side > 0 ? H.foreArmL : H.foreArmR;
      const hand = h.side > 0 ? H.handL : H.handR;
      if (!limb || body.hidden(upper)) continue;
      // Keyed contacts use the authored shoulder position, including during a vault.
      limb.a.position.lerp(h.shoulderOffset, arms);
      _shoulder.copy(limb.a.position).applyQuaternion(_chestQ).add(_chestPos);
      const left = h.side > 0;
      const free = left ? HL : HR;
      this.resolve(body, left ? a.hl : a.hr, left ? b.hl : b.hr, u, free, 'chest', s, 1, cos, sin, _hand);
      _pole.set(h.side * 0.75, -0.55, -0.55).applyQuaternion(_chestQ);
      const support = left && grip?.foregrip ? clamp01(_pose[OFF]!) : 0;
      if (grip && !left) {
        // The right hand sits so its socket reaches the weapon's origin.
        _qb.copy(_weaponQ).multiply(_qc.copy(grip.socketRot).invert());
        _hand.copy(_weaponPos).sub(_grip.copy(grip.socketPos).applyQuaternion(_qb));
        _pole.set(-0.7, -0.65, -0.35).applyQuaternion(_chestQ);
      } else if (support > 0 && grip?.foregrip) {
        body.support.contact(_grip, limb, _shoulder, grip.foregrip, _weaponPos, _weaponQ, s);
        _hand.lerp(_grip, support);
        _pole.lerp(_v.set(0.85, -0.85, 0.6).applyQuaternion(_chestQ), support);
      }
      if (left || !grip) {
        const pinned = support > 0 || (left ? a.hl : a.hr)?.s === 'world' || (left ? b.hl : b.hr)?.s === 'world';
        clearTorso(_hand, _pole, h.shoulderOffset, _chestPos, _chestQ, s, pinned);
      }
      limb.solve(_shoulder, _chestQ, _hand, _pole, body.support.length * support);
      if (grip && !left) {
        limb.setHand(_qb);
      } else if (support > 0) {
        // Turn the palm onto the grip late, once the arm has swung up from
        // the floor and the thumb has an unambiguous up direction.
        body.support.orient(limb, _weaponQ, smooth(clamp01(2 * support - 1)));
      } else if (left && this.opts.leftSocket && hasTarget && aim > 0.5) {
        // Something held in the off hand points where he is looking.
        _v.copy(_target).sub(_hand);
        qEuler(_aimQ, -Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), Math.atan2(_v.x, _v.z), 0);
        _qb.copy(_aimQ).multiply(_qc.copy(this.opts.leftSocket).invert());
        limb.setHand(_qb);
      } else limb.relaxEnd();
      if (arms < 0.999) {
        bones[upper]!.quaternion.slerp(this.saved[upper]!, 1 - arms);
        bones[lower]!.quaternion.slerp(this.saved[lower]!, 1 - arms);
        bones[hand]!.quaternion.slerp(this.saved[hand]!, 1 - arms);
      }
    }
  }

  private poseLegs(body: MoveBody, a: MoveKey, b: MoveKey, u: number, s: number, m: number, legs: number, cos: number, sin: number): void {
    if (legs <= 0.001) {
      this.heldL = this.heldR = false;
      return;
    }
    const bones = body.bones;
    for (const f of body.feet) {
      const limb = f.limb;
      if (!limb) continue;
      // A mirrored move swaps which of his feet does what.
      const left = f.side > 0 !== (m < 0);
      const thigh = f.side > 0 ? H.thighL : H.thighR;
      const shin = f.side > 0 ? H.shinL : H.shinR;
      const foot = f.side > 0 ? H.footL : H.footR;
      const sa = left ? a.fl : a.fr;
      const sb = left ? b.fl : b.fr;
      const channel = left ? FL : FR;
      this.resolve(body, sa, sb, u, channel, 'root', s, m, cos, sin, _hand);
      const planted = !!sa.plant && !!sb.plant;
      const pin = f.side > 0 ? this.pinL : this.pinR;
      let held = f.side > 0 ? this.heldL : this.heldR;
      if (planted) {
        if (!held) {
          toWorld(_hand, body.root, cos, sin, pin);
          const floor = body.floorAt(pin.x, body.root.position.y, pin.z);
          if (floor !== null && Math.abs(floor - body.root.position.y) < 0.5) pin.y = floor + (_hand.y > 0 ? _hand.y : 0.06 * s);
          held = true;
        }
        toBody(pin, body.root, cos, sin, _hand);
      } else held = false;
      if (f.side > 0) this.heldL = held;
      else this.heldR = held;
      _hip.copy(f.hipOffset).applyQuaternion(_pelvisQ).add(_pelvisPos);
      // Knees go where the toes point, out a touch; carried round with the pelvis.
      _pole.set(f.side * 0.16, 0.1, 1).applyQuaternion(_pelvisQ);
      limb.solve(_hip, _pelvisQ, _hand, _pole);
      const pitch = _pose[left ? FLP : FRP]!;
      // A planted or floor-bound sole stays flat to the floor; one in the air turns with the pelvis.
      const from = (sa.s ?? 'root') === 'root' ? 0 : 1;
      const to = (sb.s ?? 'root') === 'root' ? 0 : 1;
      const follow = from + (to - from) * smooth(u);
      qEuler(_q, pitch, 0, 0);
      if (follow > 0) _q.premultiply(_qb.identity().slerp(_pelvisQ, follow));
      limb.setEnd(_q);
      if (legs < 0.999) {
        bones[thigh]!.quaternion.slerp(this.saved[thigh]!, 1 - legs);
        bones[shin]!.quaternion.slerp(this.saved[shin]!, 1 - legs);
        bones[foot]!.quaternion.slerp(this.saved[foot]!, 1 - legs);
      }
    }
  }

  /** Where a hand or foot goes this frame, in body space, from the two keys round it. */
  private resolve(
    body: MoveBody, a: Spot | undefined, b: Spot | undefined, u: number, channel: number, fallback: Space,
    s: number, m: number, cos: number, sin: number, out: THREE.Vector3,
  ): void {
    const spaceA = a?.s ?? fallback;
    const spaceB = b?.s ?? fallback;
    if (spaceA === spaceB && a?.at === b?.at) {
      this.place(body, spaceA, a?.at, _pose[channel]!, _pose[channel + 1]!, _pose[channel + 2]!, s, m, cos, sin, out);
      return;
    }
    const pa = a?.p ?? [0, 0, 0];
    const pb = b?.p ?? [0, 0, 0];
    this.place(body, spaceA, a?.at, pa[0], pa[1], pa[2], s, m, cos, sin, _a);
    this.place(body, spaceB, b?.at, pb[0], pb[1], pb[2], s, m, cos, sin, _c);
    out.lerpVectors(_a, _c, smooth(u));
  }

  private place(
    body: MoveBody, space: Space, at: string | undefined, x: number, y: number, z: number,
    s: number, m: number, cos: number, sin: number, out: THREE.Vector3,
  ): void {
    out.set(x * m * s, y * s, z * s);
    if (space === 'hips') out.applyQuaternion(_pelvisQ).add(_pelvisPos);
    else if (space === 'chest') out.applyQuaternion(_chestQ).add(_chestPos);
    else if (space === 'world') {
      const anchor = at ? this.opts.anchors?.[at] : undefined;
      if (anchor) {
        toBody(anchor, body.root, cos, sin, _u);
        out.add(_u);
      }
    }
  }

  /** Whatever the pose, nothing of him goes under the floor: the hips ride up by however much it would. */
  private clearFloor(body: MoveBody, s: number, w: number): void {
    const root = body.root;
    root.updateMatrixWorld(true);
    let under = 0;
    for (let i = 0; i < CLEAR.length; i++) {
      const [bone, radius] = CLEAR[i]!;
      if (body.hidden(bone)) continue;
      const low = root.position.y + radius * s - body.bones[bone]!.matrixWorld.elements[13]!;
      if (low > under) under = low;
    }
    this.lifted = under * w;
    if (under > 0) body.bones[H.hips]!.position.y += under * w;
  }
}

/** A world point in the body space of `root` (its position and yaw). */
export function toBody(p: THREE.Vector3, root: THREE.Object3D, cos: number, sin: number, out: THREE.Vector3): THREE.Vector3 {
  const dx = p.x - root.position.x, dz = p.z - root.position.z;
  return out.set(dx * cos - dz * sin, p.y - root.position.y, dx * sin + dz * cos);
}

export function toWorld(p: THREE.Vector3, root: THREE.Object3D, cos: number, sin: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(
    root.position.x + p.x * cos + p.z * sin,
    root.position.y + p.y,
    root.position.z - p.x * sin + p.z * cos,
  );
}

declare module '../../core/contracts' {
  interface CharacterAnimation {
    /** Plays a keyed full-body move over everything else (moveClip.ts). Humanoids only. */
    playMove?(clip: MoveClip, opts?: MoveOpts): void;
    /** Eases the current move out. */
    endMove?(seconds?: number): void;
    /** Sets how far into its move the body is, seconds: the AI's clock is the truth. */
    syncMove?(t: number): void;
    /** The move playing now, or null. */
    readonly move?: MovePlayer | null;
  }
}
