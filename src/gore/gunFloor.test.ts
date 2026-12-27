import * as THREE from 'three';
import { expect, it } from 'vitest';
import { HumanoidBone as H } from '../characters/rig';
import { GunFloorTuning, keepGunUp } from './gunFloor';

/** A forearm at `y`, turned by `pitch`, with a hand and a gun half a metre long in it. */
function arm(y: number, pitch: number) {
  const bones: THREE.Object3D[] = [];
  const fore = new THREE.Object3D();
  const hand = (bones[H.handR] = new THREE.Object3D());
  const muzzle = new THREE.Object3D();
  fore.position.y = y;
  fore.rotation.set(pitch, 0.7, 0.2);
  muzzle.position.set(0, 0, 0.5);
  fore.add(hand);
  hand.add(muzzle);
  const tip = () => (fore.updateMatrixWorld(true), new THREE.Vector3().setFromMatrixPosition(muzzle.matrixWorld).y);
  return { bones, hand, fore, muzzle, tip };
}

it('lifts a muzzle out of the floor, and gives the hand back when the arm comes up', () => {
  const a = arm(0.2, 1.1);
  expect(a.tip()).toBeLessThan(-0.1);
  // Nobody else writes a hand on the floor: the same frame over and over must not wind it up.
  for (let i = 0; i < 20; i++) keepGunUp(a.bones, a.muzzle, 0);
  expect(a.tip()).toBeCloseTo(GunFloorTuning.clear, 3);
  a.fore.position.y = 1.2;
  keepGunUp(a.bones, a.muzzle, 0);
  expect(a.hand.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-3);
});

it('leaves a gun that is clear of the floor, laid down or not there', () => {
  const a = arm(1, 0.4);
  expect(keepGunUp(a.bones, a.muzzle, 0)).toBe(0);
  expect(keepGunUp(a.bones, null, 0)).toBe(0);
  a.hand.remove(a.muzzle);
  a.fore.position.y = 0;
  expect(keepGunUp(a.bones, a.muzzle, 0)).toBe(0);
});
