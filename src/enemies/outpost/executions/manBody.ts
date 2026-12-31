/**
 * A man laid out bone by bone from a handful of numbers: the Gaff's reel-in (enemies/hook.ts) and its four executions
 * (scenes/gaff.ts). His own animation is written over in the late hook, after it has run, so nothing else decides the shape.
 *
 * He is given as his hips' place and how the whole of him is turned (`yaw` from facing the player, `pitch` over forward,
 * `roll` to his left), then his back (`curl`), his head, and which way each limb points **in his own axes**: x his left, y up
 * his body, z his front. So a man flung upside down keeps the limbs of a man, and a flip is one number running to half a turn.
 */
import * as THREE from 'three';
import { HumanoidBone as B, type RigDef } from '../../../characters/rig';
import type { CharacterInstance } from '../../../core/contracts';
import { smoothAt, type Hold, type V3 } from './scene';
import { CaughtPose, clearFloor } from './scenes/whipSnapBody';

export { CaughtPose };

export const LIMBS = ['armL', 'foreL', 'armR', 'foreR', 'legL', 'shinL', 'legR', 'shinR'] as const;
export type Limb = (typeof LIMBS)[number];
export const TURNS = ['pitch', 'yaw', 'roll', 'curl', 'head', 'turn', 'tilt', 'jolt'] as const;
export type Turn = (typeof TURNS)[number];

/** Radians, but `jolt`: 0..1 how hard his limbs and head thrash about the pose. Limbs: which way each runs, his own axes. */
export type ManPose = Record<Turn, number> & Record<Limb, V3>;
/** `at`: his hips in the player's frame at the stand spot: right, up (metres of a 1.85 m man, grown with him), ahead. */
export type ManKey = ManPose & { t: number; at: V3; hold?: Hold };

/** Standing at rest: what every other pose is a change to. */
export const STAND: ManPose = {
  pitch: 0, yaw: 0, roll: 0, curl: 0, head: 0, turn: 0, tilt: 0, jolt: 0,
  armL: [0.32, -0.94, 0.05], foreL: [0.2, -0.95, 0.25], armR: [-0.32, -0.94, 0.05], foreR: [-0.2, -0.95, 0.25],
  legL: [0.08, -1, 0], shinL: [0.02, -1, -0.04], legR: [-0.08, -1, 0], shinR: [-0.02, -1, -0.04],
};
export const pose = (change: Partial<ManPose>, from: ManPose = STAND): ManPose => ({ ...from, ...change });
export const manKey = (t: number, at: V3, p: ManPose, change: Partial<ManPose> = {}, hold?: Hold): ManKey => ({ ...p, ...change, t, at, hold });

type Writable = { -readonly [K in keyof ManPose]: K extends Limb ? THREE.Vector3 : number };
/** A pose as it is read off the keys: the limbs in vectors of its own, so nothing is made per frame. */
export class LivePose implements Writable {
  pitch = 0; yaw = 0; roll = 0; curl = 0; head = 0; turn = 0; tilt = 0; jolt = 0;
  readonly armL = new THREE.Vector3(); readonly foreL = new THREE.Vector3();
  readonly armR = new THREE.Vector3(); readonly foreR = new THREE.Vector3();
  readonly legL = new THREE.Vector3(); readonly shinL = new THREE.Vector3();
  readonly legR = new THREE.Vector3(); readonly shinR = new THREE.Vector3();

  /** `a` toward `b` by `w`. */
  mix(a: ManPose, b: ManPose, w: number): this {
    for (const k of TURNS) this[k] = a[k] + (b[k] - a[k]) * w;
    for (const k of LIMBS) {
      const u = a[k], v = b[k];
      this[k].set(u[0] + (v[0] - u[0]) * w, u[1] + (v[1] - u[1]) * w, u[2] + (v[2] - u[2]) * w).normalize();
    }
    return this;
  }

  /** Off the keys at `t`, one smooth curve through each number (scene.ts `smoothAt`); his hips' place into `at`. */
  read(keys: readonly ManKey[], t: number, at: THREE.Vector3): this {
    for (const k of TURNS) this[k] = smoothAt(keys, t, GET[k]!);
    for (const k of LIMBS) this[k].set(smoothAt(keys, t, GET[`${k}0`]!), smoothAt(keys, t, GET[`${k}1`]!), smoothAt(keys, t, GET[`${k}2`]!)).normalize();
    at.set(smoothAt(keys, t, GET.at0!), smoothAt(keys, t, GET.at1!), smoothAt(keys, t, GET.at2!));
    return this;
  }
}
const GET: Record<string, (k: ManKey) => number> = {};
for (const k of TURNS) GET[k] = m => m[k];
for (const i of [0, 1, 2] as const) {
  GET[`at${i}`] = m => m.at[i];
  for (const k of LIMBS) GET[`${k}${i}`] = m => m[k][i];
}

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _body = new THREE.Quaternion();
const _a = new THREE.Vector3(), _d = new THREE.Vector3(), _rest = new THREE.Vector3(), _mid = new THREE.Vector3(), _p = new THREE.Vector3();
const len = (v: readonly [number, number, number]): number => Math.hypot(v[0], v[1], v[2]);
const turnX = (q: THREE.Quaternion, a: number): THREE.Quaternion => q.multiply(_r.setFromAxisAngle(X, a));

/** The whole body worked out: every bone's turn in the world. */
export class ManBody {
  readonly q: THREE.Quaternion[] = Array.from({ length: 17 }, () => new THREE.Quaternion());
  readonly hips = new THREE.Vector3();

  /**
   * His hips at `hips` (world), turned from `facing` (the root yaw of a man looking at the player). `clock` runs the
   * thrashing. No boot goes below `floor` (NaN: none to keep to).
   */
  solve(rig: RigDef, hips: THREE.Vector3, facing: number, p: Readonly<LivePose>, clock: number, floor = NaN): void {
    const q = this.q, bones = rig.bones;
    this.hips.copy(hips);
    const j = p.jolt;
    _body.setFromAxisAngle(Y, facing + p.yaw).multiply(_r.setFromAxisAngle(X, p.pitch)).multiply(_r.setFromAxisAngle(Z, p.roll));
    q[B.hips]!.copy(_body);
    turnX(q[B.spine]!.copy(_body), p.curl * 0.5);
    turnX(q[B.chest]!.copy(_body), p.curl + j * 0.05 * Math.sin(clock * 23));
    const nod = p.head + j * 0.16 * Math.sin(clock * 19), look = p.turn + j * 0.22 * Math.sin(clock * 14 + 1);
    turnX(q[B.neck]!.copy(q[B.chest]!), nod * 0.45).multiply(_r.setFromAxisAngle(Y, look * 0.45)).multiply(_r.setFromAxisAngle(Z, p.tilt * 0.45));
    turnX(q[B.head]!.copy(q[B.chest]!), nod).multiply(_r.setFromAxisAngle(Y, look)).multiply(_r.setFromAxisAngle(Z, p.tilt));

    this.limb(rig, B.upperArmL, q[B.chest]!, p.armL, p.foreL, j, clock, 0, NaN);
    this.limb(rig, B.upperArmR, q[B.chest]!, p.armR, p.foreR, j, clock, 2, NaN);
    const scale = rig.height / 1.85;
    for (const [bone, a, b, seed] of [[B.thighL, p.legL, p.shinL, 4], [B.thighR, p.legR, p.shinR, 6]] as const) {
      this.limb(rig, bone, q[B.hips]!, a, b, j, clock, seed, floor + 0.1 * scale);
      // A hanging boot points its toes a little; one on the floor lies along it.
      q[bone + 2]!.copy(q[bone + 1]!);
      turnX(q[bone + 2]!, Number.isNaN(floor) ? 0.45 : 0.1);
    }
    void bones;
  }

  private limb(rig: RigDef, upper: number, frame: THREE.Quaternion, a: THREE.Vector3, b: THREE.Vector3, j: number, clock: number, seed: number, least: number): void {
    const q = this.q, bones = rig.bones;
    const shake = (v: THREE.Vector3, k: number, by: number): THREE.Vector3 => _d.copy(v)
      .add(_a.set(Math.sin(clock * 17 + k), Math.sin(clock * 21 + k * 2.1), Math.sin(clock * 15 + k * 1.3)).multiplyScalar(by * j)).normalize();
    const lift = !Number.isNaN(least);
    // Where the joint is, for the floor.
    if (lift) _p.set(...(bones[upper]!.offset as [number, number, number])).applyQuaternion(q[B.hips]!).add(this.hips);
    for (let i = 0; i < 2; i++) {
      const bone = upper + i, next = bones[bone + 1]!.offset;
      const way = shake(i ? b : a, seed + i, i ? 0.32 : 0.2);
      if (lift) {
        way.applyQuaternion(frame);
        clearFloor(way, _p, len(next), least);
        _p.addScaledVector(way, len(next));
        way.applyQuaternion(_qi.copy(frame).invert());
      }
      _rest.set(next[0], next[1], next[2]).normalize();
      // The least turn from where it hangs; past level it goes round by his front, as an arm does, never by an arbitrary side.
      if (way.y > 0.15) {
        _mid.set(way.x * 0.6, 0, i || upper < B.thighL ? 1 : 0.9).normalize();
        _q.setFromUnitVectors(_mid, way).multiply(_r.setFromUnitVectors(_rest, _mid));
      } else _q.setFromUnitVectors(_rest, way);
      q[bone]!.copy(frame).multiply(_q);
    }
    q[upper + 2]!.copy(q[upper + 1]!);
  }

  /** Written on to him. `weight` under 1 leaves that much of `from`, the pose he was caught in. */
  apply(char: CharacterInstance, weight = 1, from: CaughtPose | null = null): void {
    const root = char.root;
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(_qi).invert();
    const bones = char.bones, rig = char.rig.bones;
    for (let i = 0; i < 17; i++) {
      const bone = bones[i]!;
      const parent = rig[i]!.parent;
      if (parent < 0) {
        bone.quaternion.copy(_qi).multiply(this.q[i]!);
        bone.position.copy(this.hips);
        root.worldToLocal(bone.position);
      } else {
        bone.quaternion.copy(_q.copy(this.q[parent]!).invert()).multiply(this.q[i]!);
        bone.position.set(...(rig[i]!.offset as [number, number, number]));
      }
      if (weight < 1 && from) {
        bone.quaternion.slerp(from.q[i]!, 1 - weight);
        if (parent < 0) bone.position.lerp(from.hips, 1 - weight);
      }
    }
    root.updateMatrixWorld(true);
  }
}
