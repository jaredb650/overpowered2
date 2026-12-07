/**
 * Disarm and cut's death on the real gore system and real physics (Rapier): the man on his knees (the scene's own kneel
 * keys, on the real animator) given the scene's kill as the damage model hands it to gore (`DamageModel.ragdoll`: a nudge
 * at his collar along the kill's direction, a limp ragdoll seizing `FALL_SEIZE`). He must go down where he knelt (not
 * thrown), forward or to a side, and twitch once he is down, on Trooper, Warden and Sniper.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { postureShape } from '../../../../characters/animation/postures';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { Ctx } from '../../../../core/contracts';
import type { EnemyId } from '../../../../core/gameplay';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { createGoreSystem, type Gore } from '../../../../gore/index';
import type { Rag } from '../../../../gore/rag';
import { TestDummy } from '../../../../gore/testDummy';
import { victimPoint } from '../scene';
import disarm, { FALL_SEIZE, KILL_FORCE, LENGTH, RAGDOLL } from './katanaDisarm';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(120, 0.5, 120), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  gore.clear();
  for (let i = scene.children.length - 1; i >= 0; i--) scene.remove(scene.children[i]!);
});

/** A man at the origin facing +Z (toward the player, who stands at +Z), on his knees as the scene has him as he falls. */
function kneeling(type: EnemyId): TestDummy {
  const arch = archetypeById(type);
  const rig = rigFor(arch);
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  const anim = new HumanoidAnimator(c.bones, rig, arch, c.root, c.severed, b => (c as unknown as { hidden: Uint8Array }).hidden[b] === 1);
  (c as { anim: unknown }).anim = anim;
  // His last key before the fall, laid over the stand row (the scene's body), eased in as the game eases it.
  const last = [...disarm.victim].reverse().find(k => k.t < RAGDOLL)!;
  anim.scriptPosture({ ...postureShape('stand'), ...last.shape }, last.rate);
  for (let i = 0; i < 180; i++) {
    anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    anim.update(1 / 60, 0);
  }
  c.root.updateMatrixWorld(true);
  return c;
}

const step = (dt = 1 / 60) => {
  ctx.time.tick(dt);
  physics.step(ctx.time.dt);
  gore.update();
};
const ragOf = (c: TestDummy): Rag => (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;

describe('katanaDisarm: from his knees, he falls limp and twitches', () => {
  it('the fall is the core\'s kill a second after the release: limp, a nudge, no throw, a twitch once down', () => {
    expect(disarm.ragdollAt).toBe(RAGDOLL);
    expect(RAGDOLL - LENGTH).toBeCloseTo(1, 9);
    expect(disarm.kill!.seize).toBe(FALL_SEIZE);
    expect(disarm.kill!.fling).toBeUndefined();
    expect(disarm.kill!.force).toBe(KILL_FORCE);
  });

  for (const type of ['trooper', 'warden', 'sniper'] as const) {
    it(`${type}: on his knees, then down within 1.2 s where he knelt, forward or to a side, twitching`, () => {
      const c = kneeling(type);
      const hips0 = v(0, 0, 0).setFromMatrixPosition(c.bones[B.hips]!.matrixWorld);
      const head0 = v(0, 0, 0).setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
      // Kneeling: his hips low, his head still high.
      expect(hips0.y, `${type}: hips ${hips0.y.toFixed(2)} m up on his knees`).toBeLessThan(0.75);
      expect(head0.y, `${type}: head ${head0.y.toFixed(2)} m up on his knees`).toBeGreaterThan(0.9);
      const chest = c.rig.bones.findIndex(b => b.region === 'chest');
      // DamageModel.ragdoll: the kill's direction times its force at its point, a 0.15 share of it up.
      const collar = victimPoint(c, 'collar', undefined, new THREE.Vector3());
      const impulse = v(...(disarm.kill!.dir as [number, number, number])).normalize().multiplyScalar(KILL_FORCE);
      impulse.y += KILL_FORCE * 0.15;
      gore.ragdoll(c, {
        impulses: [{ bone: chest, point: collar, impulse }], velocity: v(0, 0, 0), limp: true, seize: { ...FALL_SEIZE },
      } as Parameters<Gore['ragdoll']>[1]);
      const rag = ragOf(c);
      const head = v(0, 0, 0);
      const hips = v(0, 0, 0);
      let downAt = -1;
      let twitched = 0;
      let t = 0;
      for (let i = 0; i < 150; i++) {
        step();
        t += 1 / 60;
        c.root.updateMatrixWorld(true);
        head.setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
        if (downAt < 0 && head.y < 0.4) downAt = t;
        if (downAt > 0 && rag.muscle?.seizing) twitched++;
      }
      hips.setFromMatrixPosition(c.bones[B.hips]!.matrixWorld);
      expect(downAt, `${type}: head down at ${downAt.toFixed(2)} s`).toBeGreaterThan(0);
      expect(downAt).toBeLessThanOrEqual(1.2);
      // Not thrown: his hips within 0.9 m of where he knelt.
      expect(hips.distanceTo(hips0), `${type}: ${hips.distanceTo(hips0).toFixed(2)} m from his knees`).toBeLessThanOrEqual(0.9);
      // Forward or to a side, not back onto his heels: his head ends ahead of where it was, or off to a side.
      expect(head.z - head0.z > -0.15 || Math.abs(head.x - head0.x) > 0.3, `${type}: head ${head.z.toFixed(2)} vs ${head0.z.toFixed(2)}`).toBe(true);
      // He twitched once down (the seize's shudders, no tonic lock).
      expect(twitched, `${type}: twitched ${twitched} frames`).toBeGreaterThan(10);
    });
  }
});
