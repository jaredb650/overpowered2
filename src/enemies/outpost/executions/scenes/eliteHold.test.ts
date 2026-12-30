/** A grounded Elite turned over on to his face (`Hold.turnOver`), and let go of, on real Rapier. */
import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import { humanoidRig, HumanoidBone as B } from '../../../../characters/rig';
import type { Ctx } from '../../../../core/contracts';
import { createGoreSystem, type Gore } from '../../../../gore/index';
import { TestDummy } from '../../../../gore/testDummy';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import type { SceneApi } from '../scene';
import { Hold } from './elite';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const scene = new THREE.Scene();
let physics: Physics, ctx: Ctx, gore: Gore;
const step = (): void => {
  ctx.time.tick(1 / 60);
  physics.step(ctx.time.dt);
  gore.update();
};
beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5, 0), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
});

it('once he is over nothing holds him to the floor: lifted by hips and chest, his head comes up with them', () => {
  const char = new TestDummy(humanoidRig('human'));
  scene.add(char.root);
  char.root.rotation.set(-1.5, 0.4, 0);
  char.root.position.set(0, 0.4, 0);
  char.root.updateMatrixWorld(true);
  gore.ragdoll(char, { limp: true });
  for (let i = 0; i < 60; i++) step();
  const at = (b: number) => v(0, 0, 0).setFromMatrixPosition(char.bones[b]!.matrixWorld);
  const api = { char, stand: { spot: at(B.hips).setY(0), yaw: 0 }, ctx: { gore, audio: { play() {} } } } as unknown as SceneApi;
  const h = new Hold(api);
  let frames = 0;
  while (h.turnOver(1 / 60, 0, h.world(0.66, 0, 0.14, v(0, 0, 0))) && frames++ < 90) h.drive(1 / 60), step();
  expect(h.turning).toBe(false);
  for (const g of h.goals) expect([g.bone, g.hold, g.put]).toEqual([g.bone, 0, 0]);
  // Stood up by the hips and the chest alone, as the body slam does it.
  for (let i = 0; i < 80; i++) {
    const k = Math.min(1, i / 60), hips = h.world(0, 0, 0.14 + 1.1 * k, v(0, 0, 0));
    h.set(B.hips, hips, 88 * k, 0, 0.95);
    h.set(B.chest, h.axis(88 * k, v(0, 0, 0)).multiplyScalar(0.34).add(hips), 88 * k, 0, 0.76);
    h.drive(1 / 60);
    step();
  }
  expect(at(B.chest).y).toBeGreaterThan(at(B.hips).y + 0.15);
  expect(at(B.head).y).toBeGreaterThan(at(B.hips).y + 0.3);
});
