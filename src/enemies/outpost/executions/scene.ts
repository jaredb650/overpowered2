/**
 * Executions: what a scene is. The contract between the core (stage A: index.ts, the two-hand layer in
 * weapons/viewmodels/execution.ts) and the scene files (scenes/*.ts), which are pure data plus hooks.
 * docs/proposals/executions-build.md section 4.2; docs/notes/executions.md.
 *
 * Also here, because both sides need them and they are pure: the eases, the key sampling, the table of points on the
 * victim, the framing ranges and the reach limit the scenes are checked against.
 */
import * as THREE from 'three';
import type { CharacterInstance, CorpseHit, Ctx, DamageType } from '../../../core/contracts';
import type { GoreRegion } from '../../../characters/rig';
import type { EnemyId, EnemyInstance, WeaponId } from '../../../core/gameplay';
import type { PostureShape } from '../../../characters/animation/postures';
import { HumanoidBone as HB } from '../../../characters/rig';
import { clamp } from '../../../core/math';
import { inOut, inQuad, outBack, outQuad } from '../../../weapons/viewmodels/curves';
import type { Model } from '../../../weapons/viewmodels/kit/model';

export type ExecId = 'pistol' | 'knife' | 'grenade' | 'headRip' | 'floorPistol' | 'floorKnife' | 'stomp';
export type Body = 'stand' | 'kneel' | 'floor' | 'downed';   // kneel: surrendered/cowering; floor: scripted prone; downed: physics ragdoll/rising
export type V3 = readonly [number, number, number];
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'outBack' | 'snap';   // viewmodels/curves.ts

/** Every execution id, in the registry's order. */
export const EXEC_IDS: readonly ExecId[] = ['pistol', 'knife', 'grenade', 'headRip', 'floorPistol', 'floorKnife', 'stomp'];

/** A named point on the victim. The table below maps each to a bone and an offset in shares of body height, so one scene fits
 *  every soldier size. */
export type VictimPoint = 'crown' | 'head' | 'chin' | 'collar' | 'sternum' | 'belly' | 'hips' | 'back'
  | 'shoulderL' | 'shoulderR' | 'forearmL' | 'forearmR' | 'wristL' | 'wristR';

/** `view`: metres in view space (x right, y up, -z ahead), fixed to the screen.
 *  `on`: a point on him plus an offset in his body axes (x his left, y up, z his front), found again every frame. */
export type Anchor = { view: V3 } | { on: VictimPoint; off?: V3 };

export interface HandKey {
  t: number;              // seconds from the scene's start
  at: Anchor;             // where the middle of the palm goes
  palm: V3;               // the way the palm faces, and
  fingers: V3;            // the way the fingers point (kit/model.ts `grasp`): view axes for `view`, his body axes for `on`
  pose: Float32Array;     // finger curls: poses.ts HANDS.x, or the scene's own from arms.ts `packPose`
  trigger?: number;       // 0..1 index finger pull
  ease?: Ease;            // how the hand gets here from the key before (default 'inOut')
}
export type PropId = 'pistol' | 'knife' | 'grenade';       // Ultramag, Shiv, frag: second copies built by A at load
export interface PropKey { t: number; prop: PropId; hand: 'L' | 'R'; show: boolean }  // rigid in that hand at its grip socket

export interface Framing { dist: number; aim: VictimPoint; drop: number }  // feet-to-feet metres; the camera looks at `aim`;
                                                                           // `drop`: metres the eye is lowered (a lean, a knee)
export interface CamKey { t: number; yaw?: number; pitch?: number; drop?: number; ease?: Ease }  // offsets from the framing

export interface VictimKey {
  t: number;
  shape: Partial<PostureShape>;   // the numbers of postures.ts `Shape`, laid over his body's base shape
                                  // (stand: flat; kneel: the `kneel` row; floor: `downed`)
  rate?: number;                  // ease rate (9 as everywhere; 22 for a jolt)
  pull?: number; lift?: number;   // metres his root is moved toward the player / up
  yaw?: number;                   // radians his root is turned from facing the player
}

export type Cue =
  | { t: number; sound: string; at?: VictimPoint; volume?: number; pitch?: number }   // catalog id, played at him
  | { t: number; shake: number } | { t: number; kick: readonly [number, number] } | { t: number; fov: readonly [number, number] }
  | { t: number; blood: VictimPoint; amount: number; dir?: V3 }                       // fx only
  | { t: number; mark: VictimPoint; severity: number; type: DamageType }              // gore.wound: a mark, never a hit
  | { t: number; say: 'victim' | 'witness' }                                          // executions/voice.ts
  | { t: number; call: string };                                                      // hooks.cue(api, name)

export interface KillSpec {
  type: DamageType; region: GoreRegion; at: VictimPoint;
  dir: V3;                // his body axes
  force: number;          // newton-seconds, as every DamageInfo
  over: number;           // damage = his health + over
  gib?: boolean;
  fling?: { speed: number; dir: V3; up: number };   // metres a second; A turns it into gore.fling's newton-seconds by his mass
}

/** What decides which scenes a man allows and how likely each is (pick.ts). */
export type ExecState = 'surrendered' | 'cower' | 'mortal' | 'hurt' | 'panic' | 'floor' | 'downed';
export interface PickFacts {
  readonly body: Body;
  readonly state: ExecState;
  /** His head is on and whole: a pistol under the chin needs one. */
  readonly headWhole: boolean;
  /** Arms still on: `armR` is the arm at the player's right hand (his left), `armL` the other. */
  readonly armR: boolean;
  readonly armL: boolean;
  /** place.ts found a clear kick lane for him (the grenade). */
  readonly lane: boolean;
  /** What the player has in hand. */
  readonly weapon: WeaponId;
  readonly type: EnemyId;
}

export interface ExecScene {
  id: ExecId;
  placeholder?: boolean;
  bodies: readonly Body[];
  length: number;         // seconds the player is held, at most 1.6
  fov?: number;           // degrees, both cameras, for the scene (default 70; 60 to 80)
  killAt: number;         // one kill, at this time
  drawAt: number;         // the gun starts back up (length - 0.15)
  framing: Partial<Record<Body, Framing>>;
  allowed?(f: PickFacts): boolean;     // head whole, the arm still on, a clear kick lane
  weight?(f: PickFacts): number;       // spec section 4
  camera: readonly CamKey[]; left: readonly HandKey[]; right: readonly HandKey[];
  props: readonly PropKey[]; victim: readonly VictimKey[]; cues: readonly Cue[];
  kill: KillSpec | null;               // null: the scene kills in a hook (the grenade's blast)
  /** Optional (stage A addition): the moment and place the scene's prop meets him, for `metrics().muzzleGap` (cm from the
   *  prop's `socket`, default 'muzzle', to the point on him at `t`). The pistol's muzzle under his jaw, the knife's tip. */
  contact?: { t: number; at: VictimPoint; off?: V3; prop?: PropId; socket?: string };
  tail?: number;                       // seconds `hooks.frame` keeps running after the player is free (the grenade's fuse)
  hooks?: {
    begin?(api: SceneApi): void;
    frame?(api: SceneApi, t: number, dt: number): void;   // after the tracks are sampled, before the arms are solved
    cue?(api: SceneApi, name: string): void;
    killed?(api: SceneApi): void;
    /** Runs inside `Executions.abort()` BEFORE the fallback kill & ragdoll handoff (e.g. restore bone twists before corpse creation). */
    abort?(api: SceneApi): void;
    end?(api: SceneApi, aborted: boolean): void;
  };
}

/** What a hook may use. Nothing else in the game is reached from a scene file. */
export interface SceneApi {
  readonly ctx: Ctx; readonly enemy: EnemyInstance; readonly char: CharacterInstance; readonly body: Body;
  point(p: VictimPoint, out: THREE.Vector3): THREE.Vector3;             // world
  toView(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;      // world to view space (the inverse of rig.toWorld)
  hand(side: 'L' | 'R'): { position: THREE.Vector3; quaternion: THREE.Quaternion };  // this frame's target, view space: writable
  prop(id: PropId): Model;                                              // its parts and sockets (slide, muzzle, blade)
  killNow(spec?: KillSpec): void;                                       // the one kill, through the damage model
  explode(at: THREE.Vector3, radius: number, damage: number): void;     // source execute_<id>, never hurts the player
  readonly lane: THREE.Vector3 | null;                                  // the clear kick direction, if place.ts found one
  readonly limb: CorpseHit | null;                                      // the piece the scene's last `sever` made (headRip)
  sever(region: GoreRegion): void; holdLimb(viewPoint: THREE.Vector3 | null, velocity?: THREE.Vector3): void;
  /** Optional (stage A addition): give the reward now rather than at the kill (the grenade's, at the kick). Once a scene. */
  reward?(): void;
  /** Optional: cut whatever the victim is saying right now (e.g. neck snap before decapitation). */
  silence?(): void;
}

// ---------------------------------------------------------------------------------------------
// Limits every scene is checked against (build plan section 6)
// ---------------------------------------------------------------------------------------------

/** The longest a player is held. */
export const MAX_LENGTH = 1.6;
/** Default field of view of a scene, and the range a scene may pick in. */
export const SCENE_FOV = 70;
export const FOV_RANGE: readonly [number, number] = [60, 80];
/** Framing ranges by body: feet-to-feet distance and eye drop, metres. */
export const FRAMING_RANGE: Record<Body, { dist: readonly [number, number]; drop: readonly [number, number] }> = {
  stand: { dist: [0.5, 0.62], drop: [0, 0.1] },
  kneel: { dist: [0.45, 0.55], drop: [0, 0.4] },
  floor: { dist: [0.45, 0.65], drop: [0, 0.9] },
  downed: { dist: [0.45, 0.65], drop: [0, 0.25] },
};
/**
 * The furthest a palm may be keyed from the eye (metres) while its hand is in the lower half of the screen, before the
 * sleeve's cut upper end slides onto the screen (`Arm.solve` slides the shoulder toward a far target). Measured over the
 * whole lower half of the screen at the widest scene field of view, 80 degrees (weapons/viewmodels/execution.test.ts: 0.76 m to
 * the palm less the 6.7 cm from palm to wrist; at 70 degrees it is 0.77, at 60 0.85); docs/notes/executions.md "Reach". The
 * scene contract test holds every keyed spot on the screen to it, and `metrics().armEndSeen` checks every frame live.
 */
export const REACH = 0.69;
/** The glide into place, and the hold on his root before the kill so the ragdoll starts from a still body. */
export const GLIDE = 0.2;
export const ROOT_STILL = 0.1;

// ---------------------------------------------------------------------------------------------
// Eases and keys
// ---------------------------------------------------------------------------------------------

export function ease(kind: Ease | undefined, t: number): number {
  const u = clamp(t);
  switch (kind ?? 'inOut') {
    case 'linear': return u;
    case 'in': return inQuad(u);
    case 'out': return outQuad(u);
    case 'outBack': return outBack(u);
    case 'snap': return u < 1 ? 0 : 1;
    default: return inOut(u);
  }
}

/** The span of keys `t` falls in, and how far through it (eased by the later key): written into `out`. */
export interface Span { a: number; b: number; u: number }
export function span(keys: readonly { t: number; ease?: Ease }[], t: number, out: Span): Span {
  const n = keys.length;
  if (n === 0) { out.a = out.b = -1; out.u = 0; return out; }
  if (t <= keys[0]!.t) { out.a = out.b = 0; out.u = 0; return out; }
  for (let i = 1; i < n; i++) {
    const k = keys[i]!;
    if (t < k.t) {
      const p = keys[i - 1]!;
      out.a = i - 1;
      out.b = i;
      out.u = ease(k.ease, (t - p.t) / Math.max(1e-6, k.t - p.t));
      return out;
    }
  }
  out.a = out.b = n - 1;
  out.u = 0;
  return out;
}

/** The camera's offsets from the framing at `t`: yaw, pitch, drop (radians, radians, metres). */
export function sampleCamera(keys: readonly CamKey[], t: number, out: THREE.Vector3, s: Span = _span): THREE.Vector3 {
  span(keys, t, s);
  if (s.a < 0) return out.set(0, 0, 0);
  const a = keys[s.a]!, b = keys[s.b]!;
  const u = s.u;
  return out.set(
    (a.yaw ?? 0) + ((b.yaw ?? 0) - (a.yaw ?? 0)) * u,
    (a.pitch ?? 0) + ((b.pitch ?? 0) - (a.pitch ?? 0)) * u,
    (a.drop ?? 0) + ((b.drop ?? 0) - (a.drop ?? 0)) * u,
  );
}
const _span: Span = { a: -1, b: -1, u: 0 };

// ---------------------------------------------------------------------------------------------
// Points on him
// ---------------------------------------------------------------------------------------------

/** A point: a bone (or the middle of two), plus an offset in shares of his height, in that bone's axes (x his left, y up, z his front). */
interface PointDef { bone: number; to?: number; off: V3 }
const H = 1.85;
/**
 * Measured on the humanoid rig (characters/rig.ts, 1.85 m at scale 1): head bone at 1.62 m with the skull's centre 9 cm
 * over it, chest bone at 1.25 m with its front 0.14 m ahead, neck at 1.53 m.
 */
export const VICTIM_POINTS: Readonly<Record<VictimPoint, PointDef>> = {
  crown: { bone: HB.head, off: [0, 0.2 / H, 0.015 / H] },
  head: { bone: HB.head, off: [0, 0.09 / H, 0.015 / H] },
  chin: { bone: HB.head, off: [0, 0.005 / H, 0.09 / H] },
  collar: { bone: HB.chest, off: [0, 0.24 / H, 0.12 / H] },
  sternum: { bone: HB.chest, off: [0, 0.13 / H, 0.14 / H] },
  belly: { bone: HB.spine, off: [0, 0.06 / H, 0.13 / H] },
  hips: { bone: HB.hips, off: [0, 0, 0] },
  back: { bone: HB.chest, off: [0, 0.13 / H, -0.14 / H] },
  shoulderL: { bone: HB.upperArmL, off: [0, 0, 0] },
  shoulderR: { bone: HB.upperArmR, off: [0, 0, 0] },
  forearmL: { bone: HB.foreArmL, to: HB.handL, off: [0, 0, 0] },
  forearmR: { bone: HB.foreArmR, to: HB.handR, off: [0, 0, 0] },
  wristL: { bone: HB.handL, off: [0, 0, 0] },
  wristR: { bone: HB.handR, off: [0, 0, 0] },
};

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _o = new THREE.Vector3();

/**
 * World position of a point on him, plus `off` (his body axes, metres), written to `out`. The offsets ride the bone, so a
 * collar stays on the collar as he bends. Reads the bones' world matrices as they stand (call after his pose is applied).
 */
export function victimPoint(char: CharacterInstance, p: VictimPoint, off: V3 | undefined, out: THREE.Vector3): THREE.Vector3 {
  const def = VICTIM_POINTS[p];
  const bones = char.bones;
  const bone = bones[def.bone];
  if (!bone) return out.copy(char.root.position);
  bone.updateWorldMatrix(true, false);
  _m.copy(bone.matrixWorld).decompose(_p, _q, _s);
  out.copy(_p);
  if (def.to !== undefined) {
    const b = bones[def.to];
    if (b) out.lerp(_o.setFromMatrixPosition(b.matrixWorld), 0.5);
  }
  const h = char.rig.height;
  _o.set(def.off[0] * h, def.off[1] * h, def.off[2] * h);
  if (off) _o.x += off[0], _o.y += off[1], _o.z += off[2];
  return out.add(_o.applyQuaternion(_q));
}

/** A direction in his body axes (from his root's yaw only) turned into the world, written to `out`. */
export function bodyDir(yaw: number, d: V3, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // Root rotation about +Y by `yaw`: local +Z (his front) goes to (sin, 0, cos), local +X (his left) to (cos, 0, -sin).
  return out.set(d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c);
}

// ---------------------------------------------------------------------------------------------
// The contract check (A18), for the registry test and the dev panel
// ---------------------------------------------------------------------------------------------

/** Problems with a scene against the contract, in plain words; empty when it is fine. `sounds` is the catalog's id set. */
export function checkScene(s: ExecScene, sounds: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const ordered = (name: string, keys: readonly { t: number }[]) => {
    for (let i = 1; i < keys.length; i++) if (keys[i]!.t < keys[i - 1]!.t) out.push(`${s.id}: ${name} keys out of time order at ${i}`);
    for (const k of keys) if (k.t < 0 || k.t > s.length + (s.tail ?? 0) + 1e-6) out.push(`${s.id}: ${name} key at ${k.t} outside the scene`);
  };
  ordered('camera', s.camera);
  ordered('left', s.left);
  ordered('right', s.right);
  ordered('props', s.props);
  ordered('victim', s.victim);
  ordered('cues', s.cues);
  if (!(s.length > 0 && s.length <= MAX_LENGTH + 1e-6)) out.push(`${s.id}: length ${s.length} not in (0, ${MAX_LENGTH}]`);
  if (!(s.drawAt < s.length)) out.push(`${s.id}: drawAt ${s.drawAt} not before length ${s.length}`);
  if (!(s.killAt >= 0 && s.killAt <= s.length + (s.tail ?? 0))) out.push(`${s.id}: killAt ${s.killAt} outside the scene`);
  // One kill the scene can reach: its own `kill` at `killAt`, or, with `kill: null`, a hook that can deal it (`frame` or
  // `cue`, through `api.killNow` or `api.explode`) and a time in the scene or its tail to deal it in. `killed` runs after a
  // kill and deals none.
  if (!s.kill) {
    const end = s.length + (s.tail ?? 0);
    if (!s.hooks?.frame && !s.hooks?.cue) out.push(`${s.id}: kill is null and no frame or cue hook can deal it`);
    if (!(s.killAt <= end)) out.push(`${s.id}: kill is null and killAt ${s.killAt} is past the scene and its tail (${end})`);
    if (s.hooks?.cue && !s.hooks.frame && !s.cues.some(c => 'call' in c)) out.push(`${s.id}: kill is null, only a cue hook, and no call cue to run it`);
  } else if (s.killAt > s.length) out.push(`${s.id}: killAt ${s.killAt} after the player is free (length ${s.length}) with its own kill`);
  // The pistol is the right hand's, always (owner).
  for (const k of s.props) if (k.prop === 'pistol' && k.hand !== 'R') out.push(`${s.id}: the pistol in the left hand at ${k.t}`);
  const fov = s.fov ?? SCENE_FOV;
  if (fov < FOV_RANGE[0] || fov > FOV_RANGE[1]) out.push(`${s.id}: fov ${fov} outside ${FOV_RANGE.join('..')}`);
  for (const b of s.bodies) {
    const f = s.framing[b];
    if (!f) { out.push(`${s.id}: body ${b} has no framing`); continue; }
    const r = FRAMING_RANGE[b];
    if (f.dist < r.dist[0] - 1e-6 || f.dist > r.dist[1] + 1e-6) out.push(`${s.id}: ${b} dist ${f.dist} outside ${r.dist.join('..')}`);
    if (f.drop < r.drop[0] - 1e-6 || f.drop > r.drop[1] + 1e-6) out.push(`${s.id}: ${b} drop ${f.drop} outside ${r.drop.join('..')}`);
  }
  for (const c of s.cues) if ('sound' in c && !sounds.has(c.sound)) out.push(`${s.id}: sound ${c.sound} is not a catalog id`);
  // Both hands gone by the draw: their last key at or before drawAt is low out of view.
  for (const [name, keys] of [['left', s.left], ['right', s.right]] as const) {
    if (keys.length === 0) continue;
    const last = keys[keys.length - 1]!;
    if (last.t > s.drawAt + 1e-6 || !('view' in last.at) || last.at.view[1] > -0.4) out.push(`${s.id}: ${name} hand not off the screen by drawAt`);
  }
  for (const [name, keys] of [['left', s.left], ['right', s.right]] as const) {
    for (const k of keys) {
      if (!('view' in k.at)) continue;
      const [x, y, z] = k.at.view;
      // A keyed view spot further than REACH is only allowed off the bottom of the screen (on the way out).
      if (Math.hypot(x, y, z) > REACH + 1e-6 && y > -0.4) out.push(`${s.id}: ${name} key at ${k.t} is ${Math.hypot(x, y, z).toFixed(2)} m out, past REACH`);
    }
  }
  return out;
}
