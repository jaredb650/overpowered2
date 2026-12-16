import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { Ctx } from '../../../../core/contracts';
import { createGoreSystem, type Gore } from '../../../../gore/index';
import { TestDummy } from '../../../../gore/testDummy';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import type { SceneApi } from '../scene';
import takedown from './airTakedown';

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(10, 0.5, 10), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  gore.clear();
  scene.clear();
});

describe('airTakedown physics handoff', () => {
  it.each([
    [0, 0], [Math.PI, 0], [-1.5, 0],
    [0, 1], [Math.PI, 1], [-1.5, 2],
  ])('yaw %f, LOD %i keeps the body under the player after impact', (yaw, lod) => {
    const arch = archetypeById('trooper');
    const char = new TestDummy(rigFor(arch));
    scene.add(char.root);
    char.root.rotation.y = yaw;
    // The standing animator is still running underneath the scripted fall. Its
    // velocity probe would launch the torso back up through the camera.
    const anim = new HumanoidAnimator(char.bones, char.rig, arch, char.root, char.severed, () => false);
    (char as { anim: unknown }).anim = anim;
    anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    // As when physics gives the soldier back, the first tick always runs. At
    // lower detail the next tick waits until the ragdoll asks for his velocity.
    anim.blendFrom(0.01);
    anim.update(1 / 60, 0);
    const api = {
      char, enemy: { alive: true, yaw }, prop: () => undefined,
      ctx: { gore, player: { yaw: 0, pitch: -1.1 }, fx: { bloodHit() {} } },
    } as unknown as SceneApi;
    takedown.hooks!.begin!(api);
    anim.update(1 / 60, lod);
    takedown.hooks!.cue!(api, 'land');
    const chest = char.bones[B.chest]!;
    const start = chest.getWorldPosition(new THREE.Vector3());
    const head = char.bones[B.head]!;
    const landed = head.getWorldPosition(new THREE.Vector3());
    expect(landed.y).toBeLessThan(0.28);
    gore.ragdoll(char, {
      impulses: [{ bone: B.chest, point: start.clone(), impulse: new THREE.Vector3(0, -takedown.kill!.force * 0.85, 0) }],
    });
    takedown.hooks!.killed!(api);
    const point = new THREE.Vector3();
    expect(head.getWorldPosition(point).distanceTo(landed)).toBeLessThan(0.001);
    for (let i = 0; i < 60; i++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
      chest.getWorldPosition(point);
      expect(point.y).toBeLessThan(0.28);
      expect(point.y).toBeGreaterThan(0.09);
      expect(point.distanceTo(start)).toBeLessThan(0.2);
    }
    takedown.hooks!.end!(api, false);
  });
});
