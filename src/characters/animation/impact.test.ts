import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HoundAnimator } from '../../campaign/sump/enemies/houndAnimator';
import { droneRig, houndRig, skitterRig } from '../rig';
import { DroneAnimator } from './DroneAnimator';
import { SkitterAnimator } from './SkitterAnimator';

const DT = 1 / 60;
beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0.3); });
afterEach(() => { vi.restoreAllMocks(); });

for (const [name, rig, Animator] of [
  ['drone', droneRig('drone'), DroneAnimator],
  ['skitter', skitterRig('skitter'), SkitterAnimator],
  ['hound', houndRig('hound'), HoundAnimator],
] as const) {
  function spawn() {
    const root = new THREE.Group();
    root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    const bones = rig.bones.map(b => {
      const bone = new THREE.Bone();
      bone.position.set(...b.offset);
      return bone;
    });
    rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
    const anim = new Animator(bones, root, () => false);
    for (let i = 0; i < 12; i++) anim.update(DT, 0);
    return { anim, body: bones[0]! };
  }

  describe(name, () => {
    it('reacts on the next visible frame and banks away from the impact even when facing backward', () => {
      const { anim, body } = spawn();
      const rest = body.quaternion.clone();
      anim.flinch(0, new THREE.Vector3(0, 0, 1), 1);
      anim.update(DT, 2);
      const up = new THREE.Vector3(0, 1, 0);
      expect(up.clone().applyQuaternion(body.quaternion).z - up.applyQuaternion(rest).z).toBeLessThan(-0.01);
    });

    it('limits simultaneous impacts, absorbs vertical blows and settles back into motion', () => {
      const a = spawn(), b = spawn();
      const dir = new THREE.Vector3(1, -1, 0).normalize();
      for (let i = 0; i < 24; i++) a.anim.flinch(0, dir, 1);
      let peak = 0, dip = 0;
      for (let i = 0; i < 120; i++) {
        a.anim.update(DT, 0);
        b.anim.update(DT, 0);
        peak = Math.max(peak, a.body.quaternion.angleTo(b.body.quaternion));
        dip = Math.max(dip, b.body.position.y - a.body.position.y);
      }
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThan(0.4);
      expect(dip).toBeGreaterThan(0.025);
      expect(dip).toBeLessThan(0.2);
      expect(a.body.quaternion.angleTo(b.body.quaternion)).toBeLessThan(0.002);
    });
  });
}
