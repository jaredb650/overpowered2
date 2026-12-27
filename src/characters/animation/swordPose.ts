/**
 * Two hands on a sword, for keyed moves (moveClip.ts `hilt` and `tip`). The clip says where the grip is and where the point is;
 * this puts the right hand there, turns the edge into the cut, closes the left hand on the pommel end (or up the blade), and
 * leans each fist along the hilt as far as a wrist goes, so a blade held out straight does not break the wrist to do it.
 *
 * The sword then follows the right hand exactly: an arm that cannot reach a key brings the sword with it, never lets go of it.
 */
import * as THREE from 'three';
import { HumanoidBone as H } from '../rig';
import type { Limb } from './ik';
import type { MoveBody } from './moveClip';

export interface SwordHold {
  /** The sword, a child of the right hand's bone. Its own +Y runs to the point, +Z is its edge, its origin the right hand's grip. */
  readonly object: THREE.Object3D;
  /** The left hand's grip from the right's, along +Y, metres at human scale. */
  readonly left: number;
}

const _tip = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _hilt = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _fore = new THREE.Vector3();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _handQ = new THREE.Quaternion();
const _swordQ = new THREE.Quaternion();
const _rest = new THREE.Quaternion();

/** The middle of a closed fist from the wrist: across the palm and along the knuckles (baker's `handSocket`). */
const PALM = 0.022, KNUCKLES = 0.088;
/** Radians the hilt may lie across the palm, from square to nearly along the forearm. */
const LEAN = [-0.4, 1.02] as const;
/** The blade's own turn, radians a second, at which the edge begins to lead it and at which it is all the cut's. */
const LEADS = [3.5, 9] as const;

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

const basis = (out: THREE.Quaternion, y: THREE.Vector3, z: THREE.Vector3): THREE.Quaternion =>
  out.setFromRotationMatrix(_m.makeBasis(_x.crossVectors(y, z), y, z));

export function poseSword(
  body: MoveBody, hold: SwordHold, pose: Float64Array, hiltAt: number, tipAt: number, edgeAt: number, swing: THREE.Vector3,
  leftAt: number, onHilt: number, freeHand: THREE.Vector3, chestPos: THREE.Vector3, chestQ: THREE.Quaternion, _pelvis: THREE.Quaternion, s: number, m: number,
): void {
  _hilt.set(pose[hiltAt]! * m, pose[hiltAt + 1]!, pose[hiltAt + 2]!).multiplyScalar(s);
  _tip.set(pose[tipAt]! * m, pose[tipAt + 1]!, pose[tipAt + 2]!);
  const len = _tip.length() || 1;
  _tip.divideScalar(len);
  // The edge: its rest way, and the way the blade is going once it is going.
  _edge.set(pose[edgeAt]! * m, pose[edgeAt + 1]!, pose[edgeAt + 2]!);
  _edge.addScaledVector(_tip, -_edge.dot(_tip));
  if (_edge.lengthSq() < 1e-4) _edge.set(0, -_tip.z, _tip.y);
  _edge.normalize();
  _v.set(swing.x * m, swing.y, swing.z).divideScalar(len);
  _v.addScaledVector(_tip, -_v.dot(_tip));
  const speed = _v.length();
  const lead = smooth((speed - LEADS[0]) / (LEADS[1] - LEADS[0]));
  if (lead > 0 && speed > 1e-3) {
    _v.divideScalar(speed);
    // Round the hilt by the short way, never through nothing.
    const at = Math.atan2(_z.crossVectors(_edge, _v).dot(_tip), _edge.dot(_v)) * lead;
    _edge.applyAxisAngle(_tip, at);
  }
  basis(_swordQ, _tip, _edge);

  const bones = body.bones;
  for (let pass = 0; pass < 2; pass++) {
    const right = pass === 0;
    const h = body.hands.find(x => (x.side < 0) === right)!;
    const limb = h.limb;
    if (!limb || body.hidden(right ? H.upperArmR : H.upperArmL) || body.hidden(right ? H.foreArmR : H.foreArmL)) continue;
    limb.a.position.copy(h.shoulderOffset);
    _shoulder.copy(h.shoulderOffset).applyQuaternion(chestQ).add(chestPos);
    if (right) _grip.copy(_hilt);
    else {
      let along = Number.isNaN(leftAt) ? hold.left : leftAt;
      // A hand that cannot get to the pommel takes the grip higher up, short of the other hand.
      const reach = (limb.l1 + limb.l2) * 0.985 + KNUCKLES * s * 0.7;
      for (let k = 0; k < 4 && _grip.copy(_hilt).addScaledVector(_tip, along * s).distanceTo(_shoulder) > reach; k++) {
        along = along < 0 ? Math.min(-0.1, along + 0.045) : along - 0.08;
      }
      _grip.copy(_hilt).addScaledVector(_tip, along * s);
    }
    fist(limb, right, h.side, _grip, _shoulder, chestQ, s, right ? 1 : onHilt, freeHand);
    if (right) {
      // The sword is where the hand got to.
      _v.copy(limb.end);
      palmTo(_wrist, right, s).applyQuaternion(_handQ).add(_v);
      _hilt.copy(_wrist);
      _q.copy(_handQ).invert();
      const hand = bones[H.handR]!;
      hold.object.quaternion.copy(_q).multiply(_swordQ);
      hold.object.position.copy(_hilt).sub(_v).applyQuaternion(_q);
      void hand;
    }
  }
}

/** The middle of the fist from the wrist, in the hand bone's own axes. */
function palmTo(out: THREE.Vector3, right: boolean, s: number): THREE.Vector3 {
  out.copy(right ? REST_R.x : REST_L.x).multiplyScalar(PALM * s);
  return out.addScaledVector(right ? REST_R.y : REST_L.y, KNUCKLES * s);
}

/** How a hand hangs in the bind pose: fingers, thumb and palm, as the baker's `handFrame` lays them. */
const restHand = (side: 1 | -1) => {
  const y = new THREE.Vector3(side * 0.08, -0.25, 0.02).normalize();
  const z = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z).normalize();
  const x = new THREE.Vector3().crossVectors(y, z).multiplyScalar(side);
  return { x, y, z };
};
const REST_L = restHand(1), REST_R = restHand(-1);

function fist(
  limb: Limb, right: boolean, side: 1 | -1, grip: THREE.Vector3, shoulder: THREE.Vector3, chestQ: THREE.Quaternion, s: number,
  held: number, free: THREE.Vector3,
): void {
  const rest = right ? REST_R : REST_L;
  basis(_rest, rest.y, rest.z).invert();
  // Elbows hang when the hands are low and spread when they are over the shoulders.
  const high = smooth((grip.y - shoulder.y + 0.12 * s) / (0.3 * s));
  _pole.set(side * (0.62 + 0.45 * high), -0.72 + 0.42 * high, -0.32 + 0.62 * high).applyQuaternion(chestQ);
  let lean = 0.5;
  for (let k = 0; k < 2; k++) {
    // Thumb toward the point, knuckles toward the edge, both leaned along the hilt.
    const c = Math.cos(lean), n = Math.sin(lean);
    _y.copy(_edge).multiplyScalar(c).addScaledVector(_tip, n);
    _z.copy(_tip).multiplyScalar(c).addScaledVector(_edge, -n);
    basis(_handQ, _y, _z).multiply(_rest);
    palmTo(_wrist, right, s).applyQuaternion(_handQ).negate().add(grip);
    if (held < 0.999) _wrist.lerp(free, 1 - held);
    limb.solve(shoulder, chestQ, _wrist, _pole);
    _fore.subVectors(limb.end, limb.joint).normalize();
    lean = Math.min(LEAN[1], Math.max(LEAN[0], Math.atan2(_fore.dot(_tip), _fore.dot(_edge))));
  }
  if (held < 0.999) {
    // A hand off the hilt goes back to the end of its own arm.
    _handQ.slerp(_q.copy(limb.lowerQ), 1 - held);
  }
  limb.setHand(_handQ);
}
