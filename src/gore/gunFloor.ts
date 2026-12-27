/**
 * A gun in the hand of a man on his body, in the in-between, never points through the floor. Physics has his forearm and
 * not what is in his hand, so a man who folds or lies down pushes the barrel into the ground: his wrist gives instead.
 */
import * as THREE from 'three';
import { HumanoidBone as H } from '../characters/rig';
import { clamp } from '../core/math';

export const GunFloorTuning = {
  /** Metres the muzzle stays over the floor, and the furthest a wrist gives, radians. */
  clear: 0.035,
  most: 1.25,
};

/** What this wrote on a hand, over what: a hand on the floor is written by nobody else, so it goes back first. */
interface Held {
  own: THREE.Quaternion;
  wrote: THREE.Quaternion;
}
const held = new WeakMap<THREE.Object3D, Held>();

/** After the ragdoll has drawn him. `floor` is the height under him. Returns how far the wrist gave, radians. */
export function keepGunUp(bones: readonly THREE.Object3D[], muzzle: THREE.Object3D | null | undefined, floor: number): number {
  const hand = bones[H.handR];
  if (!hand || !muzzle || !hangsFrom(muzzle, hand)) return 0;
  let h = held.get(hand);
  if (h && Math.abs(h.wrote.dot(hand.quaternion)) > 0.9999995) hand.quaternion.copy(h.own);
  hand.updateWorldMatrix(true, false);
  _hand.setFromMatrixPosition(hand.matrixWorld);
  // Down the chain from the hand, without asking the whole body for its matrices.
  _tip.set(0, 0, 0);
  for (let o: THREE.Object3D = muzzle; o !== hand; o = o.parent!) {
    o.updateMatrix();
    _tip.applyMatrix4(o.matrix);
  }
  _tip.applyMatrix4(hand.matrixWorld);
  _d.subVectors(_tip, _hand);
  const long = _d.length();
  const short = floor + GunFloorTuning.clear - _tip.y;
  if (long < 0.05 || short <= 0) return 0;
  const flat = Math.hypot(_d.x, _d.z);
  // Straight up the plane it points in; pointing straight down, ahead of him.
  if (flat > 1e-3) _axis.set(-_d.z / flat, 0, _d.x / flat);
  else _axis.set(1, 0, 0);
  const now = Math.asin(clamp(_d.y / long, -1, 1));
  const to = Math.asin(clamp((floor + GunFloorTuning.clear - _hand.y) / long, -1, 1));
  const give = clamp(to - now, 0, GunFloorTuning.most);
  if (!h) held.set(hand, (h = { own: new THREE.Quaternion(), wrote: new THREE.Quaternion() }));
  h.own.copy(hand.quaternion);
  _q.setFromAxisAngle(_axis, give);
  hand.matrixWorld.decompose(_at, _turn, _size);
  hand.parent!.matrixWorld.decompose(_at, _up, _size);
  hand.quaternion.copy(_up.conjugate()).multiply(_q).multiply(_turn).normalize();
  h.wrote.copy(hand.quaternion);
  hand.updateMatrixWorld(true);
  return give;
}

function hangsFrom(o: THREE.Object3D, hand: THREE.Object3D): boolean {
  for (let p = o.parent; p; p = p.parent) if (p === hand) return true;
  return false;
}

const _hand = new THREE.Vector3();
const _tip = new THREE.Vector3();
const _d = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _at = new THREE.Vector3();
const _size = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _up = new THREE.Quaternion();
