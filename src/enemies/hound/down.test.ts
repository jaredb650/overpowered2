/** A living hound knocked flat on real Rapier ragdolls, and back on its feet by itself: what the floor executions need. */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { HoundAnimator } from '../../campaign/sump/enemies/houndAnimator';
import { HoundBone as B, houndRig } from '../../characters/rig';
import type { Ctx } from '../../core/contracts';
import { createGoreSystem } from '../../gore/index';
import { TestDummy } from '../../gore/testDummy';
import { Physics } from '../../physics/Physics';
import { makeCtx } from '../../sandbox/harness';

it('goes down alive, lands, and gets up from where it lies without a jump', async () => {
  const physics = await Physics.create();
  const scene = new THREE.Scene();
  const ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  const gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(50, 0.5, 50), null, 'concrete');
  physics.flushQueries();
  const dog = new TestDummy(houndRig('hound'));
  const anim = new HoundAnimator(dog.bones, dog.root);
  (dog as { anim: unknown }).anim = anim;
  scene.add(dog.root);
  anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
  anim.update(1 / 60);
  dog.root.updateMatrixWorld(true);

  // Losing its balance on two feet is not for a dog: only straight over.
  expect(gore.knockdown(dog, { stumble: { seconds: 1 }, lie: 0.6, rise: 0.8, hurt: 0.3 })).toBe(false);
  expect(gore.knockdown(dog, { velocity: new THREE.Vector3(1.5, 2.5, 0), topple: new THREE.Vector3(2, 0, 0), lie: 0.6, rise: 0.8, hurt: 0.3 })).toBe(true);

  const at = () => [B.pelvis, B.chest, B.head].map(b => dog.bones[b]!.getWorldPosition(new THREE.Vector3()));
  let landed = false, up = -1, jump = 0, last = at();
  for (let f = 0; f < 600 && (up < 0 || f < up + 80); f++) {
    ctx.time.tick(1 / 60);
    if (up >= 0) anim.update(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
    dog.root.updateMatrixWorld(true);
    const down = gore.downed(dog);
    landed ||= down?.landed === true;
    if (!down && up < 0) up = f;
    const now = at();
    if (up >= 0) now.forEach((p, i) => { jump = Math.max(jump, p.distanceTo(last[i]!)); });
    last = now;
  }
  expect(landed).toBe(true);
  expect(up).toBeGreaterThan(0);
  expect(gore.handedBack(dog)).toBe('clip');
  // Standing: hips and chest at their height, back upward.
  expect(last[0]!.y).toBeGreaterThan(0.55);
  expect(last[1]!.y).toBeGreaterThan(0.55);
  expect(new THREE.Vector3(0, 1, 0).applyQuaternion(dog.bones[B.chest]!.getWorldQuaternion(new THREE.Quaternion())).y).toBeGreaterThan(0.9);
  // 0.08 m a frame is under 5 m/s.
  expect(jump).toBeLessThan(0.08);
});
