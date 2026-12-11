import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { humanoidRig, HumanoidBone as H } from '../rig';
import { basisQuat, Limb } from './ik';

describe('hand IK', () => {
  it('keeps bone lengths when a wrist folds onto the shoulder or lines up with the elbow pole', () => {
    const a = new THREE.Bone(), b = new THREE.Bone(), c = new THREE.Bone();
    a.add(b); b.add(c);
    a.position.set(0.1, 1.4, 0.2);
    b.position.y = -0.32;
    c.position.y = -0.28;
    const pole = new THREE.Vector3(0, 0, 1);
    const limb = new Limb(a, b, c, pole);
    for (const distance of [0, 1e-8, 0.3, -0.3, 0.9]) {
      limb.solve(a.position, new THREE.Quaternion(), a.position.clone().addScaledVector(pole, distance), pole);
      expect(limb.joint.distanceTo(a.position)).toBeCloseTo(limb.l1, 9);
      expect(limb.end.distanceTo(limb.joint)).toBeCloseTo(limb.l2, 9);
      expect(b.getWorldPosition(new THREE.Vector3()).distanceTo(limb.joint)).toBeLessThan(1e-8);
      expect(c.getWorldPosition(new THREE.Vector3()).distanceTo(limb.end)).toBeLessThan(1e-8);
      for (const q of [a.quaternion, b.quaternion, limb.lowerQ]) expect(q.length()).toBeCloseTo(1, 9);
    }
  });

  it('builds a unit rotation when the axis and hint coincide or vanish', () => {
    for (const axis of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3()]) {
      const q = basisQuat(new THREE.Quaternion(), axis, axis);
      expect(q.length()).toBeCloseTo(1, 9);
      if (axis.lengthSq()) expect(new THREE.Vector3(0, 1, 0).applyQuaternion(q).distanceTo(axis)).toBeLessThan(1e-8);
    }
  });

  it.each([1, -1])('puts roll in the forearm without moving the %s hand or its grip', side => {
    const rig = humanoidRig('hands');
    const root = new THREE.Group();
    const bones = rig.bones.map(def => {
      const bone = new THREE.Bone();
      bone.position.set(...def.offset);
      return bone;
    });
    rig.bones.forEach((def, index) => (def.parent < 0 ? root : bones[def.parent]!).add(bones[index]!));
    root.rotation.set(0.1, 0.4, -0.2);
    const upper = bones[side > 0 ? H.upperArmL : H.upperArmR]!;
    const fore = bones[side > 0 ? H.foreArmL : H.foreArmR]!;
    const hand = bones[side > 0 ? H.handL : H.handR]!;
    const limb = new Limb(upper, fore, hand, new THREE.Vector3(side * 0.3, 0, -1));
    const shoulder = new THREE.Vector3(side * 0.2, 1.5, 0);
    const target = new THREE.Vector3(side * 0.25, 1.25, 0.35);
    const pole = new THREE.Vector3(side * 0.4, -0.4, -1);
    const axis = hand.position.clone().normalize();
    const parentQ = new THREE.Quaternion();
    for (const angle of [-2.8, -1.5, 0, 1.5, 2.8]) {
      limb.solve(shoulder, parentQ, target, pole);
      const wanted = limb.lowerQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
      wanted.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.3));
      root.updateMatrixWorld(true);
      const before = hand.getWorldPosition(new THREE.Vector3());
      const elbow = fore.getWorldPosition(new THREE.Vector3());
      limb.setHand(wanted);
      root.updateMatrixWorld(true);
      expect(hand.getWorldPosition(new THREE.Vector3()).distanceTo(before)).toBeLessThan(1e-10);
      expect(fore.getWorldPosition(new THREE.Vector3()).distanceTo(elbow)).toBeLessThan(1e-10);
      const expected = root.quaternion.clone().multiply(wanted);
      expect(hand.getWorldQuaternion(new THREE.Quaternion()).angleTo(expected)).toBeLessThan(1e-7);
      expect(Math.abs(new THREE.Vector3(hand.quaternion.x, hand.quaternion.y, hand.quaternion.z).dot(axis))).toBeLessThan(1e-10);
      limb.setHand(wanted);
      expect(hand.quaternion.length()).toBeCloseTo(1, 10);
    }
  });
});
