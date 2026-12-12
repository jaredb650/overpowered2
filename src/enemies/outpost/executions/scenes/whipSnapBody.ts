/**
 * The whip snap's body (scenes/whipSnap.ts): a man held by one ankle, laid out bone by bone from the hand outward. His own
 * animation is written over every frame of the scene, in the late hook, so the shape of the whip is the table's and nothing
 * else's.
 *
 * Each part's way is given from the held ankle outward (ankle to knee, knee to hip, hips to chest, chest to head, and from
 * his other hip and his shoulders outward), as a bearing and a climb in the player's frame at the stand spot: bearing 0 ahead,
 * 90 to the player's right; climb up. `belly` is the way his front faces. The held leg is his right (the player's right, from
 * behind him).
 */
import * as THREE from 'three';
import { HumanoidBone as B, type RigDef } from '../../../../characters/rig';
import type { CharacterInstance } from '../../../../core/contracts';
import type { Hold, V3 } from '../scene';

/** A bearing (degrees, 0 ahead, 90 right) and a climb (degrees, up). */
export type Way = readonly [number, number];
export const WAYS = ['shin', 'thigh', 'trunk', 'upper', 'freeThigh', 'freeShin', 'armL', 'armR'] as const;
export type WayName = (typeof WAYS)[number];

export interface BodyKey extends Record<WayName, Way> {
  t: number;
  /** The grip on his shin just above the ankle, player frame at the stand spot: x right, y up from its floor, z ahead. */
  grip: V3;
  /** The way the gripping hand's fingers run, view axes (x right, y up, -z ahead), before it is turned square to the leg. */
  fingers: V3;
  /** Once only the leg is left: the way the bare pelvis's front faces on its joint. */
  front: Way;
  hold?: Hold;
}

/** The held leg's bones (his right). */
export const HELD = { thigh: B.thighR, shin: B.shinR, foot: B.footR } as const;
export const FREE = { thigh: B.thighL, shin: B.shinL, foot: B.footL } as const;
/** Which way his front faces through the whip: down, and a little back toward the player's side. */
const BELLY: V3 = [0.05, -1, -0.28];
/**
 * The held foot: toes on ahead, away from the player, and cocked well back toward the knee, so the boot lies back along the
 * shin and never turns its sole up into the lens from the fist. His other foot just hangs.
 */
const TOES_AHEAD = 0.95;
const FOOT_COCKED = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.95);
const FOOT_RELAX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.4);
const HEAD_HANG = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.2);

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _r = new THREE.Vector3();
const _f = new THREE.Vector3();
const _t = new THREE.Vector3();
const _s = new THREE.Vector3();

/** The stand spot's frame. */
export interface Frame { readonly spot: THREE.Vector3; yaw: number }

/** A point of the player's frame (right, up, ahead) in the world. */
export function framePoint(f: Frame, right: number, up: number, ahead: number, out: THREE.Vector3): THREE.Vector3 {
  const s = Math.sin(f.yaw), c = Math.cos(f.yaw);
  return out.set(f.spot.x + right * c - ahead * s, f.spot.y + up, f.spot.z - right * s - ahead * c);
}

/** The unit way of a bearing and climb, world. */
export function wayDir(f: Frame, bearing: number, climb: number, out: THREE.Vector3): THREE.Vector3 {
  const a = THREE.MathUtils.degToRad(bearing), e = THREE.MathUtils.degToRad(climb);
  const s = Math.sin(f.yaw), c = Math.cos(f.yaw);
  const right = Math.sin(a) * Math.cos(e), ahead = Math.cos(a) * Math.cos(e);
  return out.set(right * c - ahead * s, Math.sin(e), -right * s - ahead * c);
}

/** The turn that takes a bone's +y to `up` and its front (+z) as near `front` as it can. */
export function basis(up: THREE.Vector3, front: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _y.copy(up).normalize();
  _z.copy(front).addScaledVector(_y, -front.dot(_y));
  if (_z.lengthSq() < 1e-5) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _z.normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

const len = (v: readonly [number, number, number]): number => Math.hypot(v[0], v[1], v[2]);

/**
 * `way` (unit) turned up, keeping its bearing, until `length` along it from `from` is no lower than `least`: nothing of him
 * goes through the floor he is hauled off.
 */
export function clearFloor(way: THREE.Vector3, from: THREE.Vector3, length: number, least: number): THREE.Vector3 {
  const need = Math.min(1, (least - from.y) / length);
  if (way.y >= need) return way;
  const flat = Math.hypot(way.x, way.z);
  const keep = Math.sqrt(Math.max(0, 1 - need * need)) / (flat > 1e-6 ? flat : 1);
  return way.set(way.x * keep, need, way.z * keep);
}

/** The whole body worked out: every bone's turn in the world, and the places the scene needs. */
export class WhipBody {
  readonly q: THREE.Quaternion[] = Array.from({ length: 17 }, () => new THREE.Quaternion());
  readonly hips = new THREE.Vector3();
  readonly ankle = new THREE.Vector3();
  readonly knee = new THREE.Vector3();
  readonly hip = new THREE.Vector3();
  readonly chest = new THREE.Vector3();
  readonly neck = new THREE.Vector3();
  readonly head = new THREE.Vector3();
  /** The ways in the world, as laid. */
  readonly way: Record<WayName, THREE.Vector3> = Object.fromEntries(WAYS.map(n => [n, new THREE.Vector3()])) as Record<WayName, THREE.Vector3>;
  readonly belly = new THREE.Vector3();

  /** From the held ankle (world) and the ways (world, already in `way`). */
  solve(rig: RigDef, frame: Frame, ankle: THREE.Vector3): void {
    const bones = rig.bones;
    const w = this.way;
    const belly = _f.set(0, 0, 0);
    {
      const s = Math.sin(frame.yaw), c = Math.cos(frame.yaw);
      belly.set(BELLY[0] * c - BELLY[2] * s, BELLY[1], -BELLY[0] * s - BELLY[2] * c).normalize();
      this.belly.copy(belly);
    }
    this.ankle.copy(ankle);
    this.knee.copy(ankle).addScaledVector(w.shin, len(bones[HELD.foot]!.offset));
    this.hip.copy(this.knee).addScaledVector(w.thigh, len(bones[HELD.shin]!.offset));
    const q = this.q;
    basis(w.trunk, belly, q[B.hips]!);
    _a.set(...(bones[HELD.thigh]!.offset as [number, number, number])).applyQuaternion(q[B.hips]!);
    this.hips.copy(this.hip).sub(_a);
    basis(w.thigh, belly, q[HELD.thigh]!);
    basis(w.shin, belly, q[HELD.shin]!);
    const toes = _t.copy(belly).add(_r.set(-Math.sin(frame.yaw), 0, -Math.cos(frame.yaw)).multiplyScalar(TOES_AHEAD)).normalize();
    basis(w.shin, toes, q[HELD.foot]!).multiply(FOOT_COCKED);

    basis(w.trunk, belly, q[B.spine]!);
    basis(_b.copy(w.trunk).add(w.upper), belly, q[B.chest]!);
    basis(w.upper, belly, q[B.neck]!);
    q[B.head]!.copy(q[B.neck]!).multiply(HEAD_HANG);

    // The trunk's own points, down the chain.
    _a.set(...(bones[B.spine]!.offset as [number, number, number])).applyQuaternion(q[B.hips]!).add(this.hips);
    this.chest.set(...(bones[B.chest]!.offset as [number, number, number])).applyQuaternion(q[B.spine]!).add(_a);
    this.neck.set(...(bones[B.neck]!.offset as [number, number, number])).applyQuaternion(q[B.chest]!).add(this.chest);
    this.head.set(...(bones[B.head]!.offset as [number, number, number])).applyQuaternion(q[B.neck]!).add(this.neck).addScaledVector(w.upper, 0.1);

    // His other leg: a thigh's and shin's own length points down, so their +y is against the way they run.
    const scale = rig.height / 1.85;
    const floor = frame.spot.y;
    _a.set(...(bones[FREE.thigh]!.offset as [number, number, number])).applyQuaternion(q[B.hips]!).add(this.hips);
    const thighLength = len(bones[FREE.shin]!.offset);
    clearFloor(w.freeThigh, _a, thighLength, floor + 0.1 * scale);
    _a.addScaledVector(w.freeThigh, thighLength);
    clearFloor(w.freeShin, _a, len(bones[FREE.foot]!.offset), floor + 0.16 * scale);
    basis(_b.copy(w.freeThigh).negate(), belly, q[FREE.thigh]!);
    basis(_b.copy(w.freeShin).negate(), belly, q[FREE.shin]!);
    q[FREE.foot]!.copy(q[FREE.shin]!).multiply(FOOT_RELAX);

    // The arms: the least turn from where the chest holds them onto the way, the elbow a little bent toward his front.
    this.arm(rig, B.upperArmL, w.armL, belly, floor);
    this.arm(rig, B.upperArmR, w.armR, belly, floor);
  }

  private arm(rig: RigDef, upper: number, way: THREE.Vector3, belly: THREE.Vector3, floor: number): void {
    const fore = upper + 1, hand = upper + 2;
    const q = this.q;
    const chest = q[B.chest]!;
    const scale = rig.height / 1.85;
    const upperLength = len(rig.bones[fore]!.offset);
    // The shoulder, then the elbow, then the knuckles, each kept off the floor.
    _s.set(...(rig.bones[upper]!.offset as [number, number, number])).applyQuaternion(chest).add(this.chest);
    clearFloor(way, _s, upperLength, floor + 0.08 * scale);
    _s.addScaledVector(way, upperLength);
    _a.set(...(rig.bones[fore]!.offset as [number, number, number])).normalize().applyQuaternion(chest);
    q[upper]!.setFromUnitVectors(_a, _r.copy(way).normalize()).multiply(chest);
    _a.set(...(rig.bones[hand]!.offset as [number, number, number])).normalize().applyQuaternion(q[upper]!);
    _b.copy(way).addScaledVector(belly, 0.4).normalize();
    clearFloor(_b, _s, len(rig.bones[hand]!.offset) + 0.11 * scale, floor + 0.05 * scale);
    q[fore]!.setFromUnitVectors(_a, _b).multiply(q[upper]!);
    q[hand]!.copy(q[fore]!);
  }

  /**
   * Written on to him: every bone's own turn from its parent's, and his hips where they are. `weight` under 1 leaves that much
   * of `from` (the pose he was caught in).
   */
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

/** The pose his own animation has him in this frame: each bone's own turn, and his hips (local to the root). */
export class CaughtPose {
  readonly q: THREE.Quaternion[] = Array.from({ length: 17 }, () => new THREE.Quaternion());
  readonly hips = new THREE.Vector3();

  take(char: CharacterInstance): void {
    for (let i = 0; i < 17; i++) this.q[i]!.copy(char.bones[i]!.quaternion);
    this.hips.copy(char.bones[B.hips]!.position);
  }
}
