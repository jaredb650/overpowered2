/**
 * Disarm and cut's death on the real gore system and real physics (Rapier): the scene's own kill, as the damage model hands
 * it to gore (`DamageModel.ragdoll`: the impulse back at his collar, a limp ragdoll seizing `DEATH_SEIZE`), the core's fling
 * after it (`Executions.kill`), and the scene's three shoves on the artery's beats (`PUSH`, `disarm:push`). He must go over
 * backwards and land on his back, twitching on the way, on Trooper, Warden and Sniper.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { Ctx } from '../../../../core/contracts';
import type { EnemyId } from '../../../../core/gameplay';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { createGoreSystem, type Gore } from '../../../../gore/index';
import type { Rag } from '../../../../gore/rag';
import { rigInfo } from '../../../../gore/rigInfo';
import { TestDummy } from '../../../../gore/testDummy';
import { victimPoint } from '../scene';
import disarm, { ARTERY, BEAT, DEATH_SEIZE, KILL, KILL_FORCE, PUSH, THROAT } from './katanaDisarm';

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

/** A man standing at the origin facing +Z (toward the player, who stands at +Z): his body axes are the world's. */
function standing(type: EnemyId): TestDummy {
  const arch = archetypeById(type);
  const rig = rigFor(arch);
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  const anim = new HumanoidAnimator(c.bones, rig, arch, c.root, c.severed, b => (c as unknown as { hidden: Uint8Array }).hidden[b] === 1);
  (c as { anim: unknown }).anim = anim;
  for (let i = 0; i < 20; i++) {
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
/** His chest's front (the bone's +Z, his front at rest), world. */
const frontOf = (c: TestDummy) => v(0, 0, 1).transformDirection(c.bones[B.chest]!.matrixWorld).normalize();

describe('katanaDisarm: he dies on the throat cut\'s frame and goes over backwards onto his back', () => {
  it('the kill is the throat cut\'s frame, straight to a seizing ragdoll, thrown back', () => {
    expect(KILL).toBe(THROAT);
    expect(disarm.kill!.seize).toBe(DEATH_SEIZE);
    expect(disarm.kill!.dir[2]).toBeLessThan(0);
    expect(disarm.kill!.force).toBe(KILL_FORCE);
    expect(disarm.ragdollAt).toBeUndefined();
  });

  for (const type of ['trooper', 'warden', 'sniper'] as const) {
    it(`${type}: lands on his back (chest facing up within 35 degrees), seizing as he goes`, () => {
      const c = standing(type);
      const mass = rigInfo(c.rig).mass;
      const chest = c.rig.bones.findIndex(b => b.region === 'chest');
      // DamageModel.ragdoll: the kill's direction times its force at its point, a 0.15 share of it up.
      const collar = victimPoint(c, 'collar', undefined, new THREE.Vector3());
      const d = v(...(disarm.kill!.dir as [number, number, number])).normalize();
      const impulse = d.clone().multiplyScalar(KILL_FORCE);
      impulse.y += KILL_FORCE * 0.15;
      gore.ragdoll(c, {
        impulses: [{ bone: chest, point: collar, impulse }], velocity: v(0, 0, 0), limp: true, seize: { ...DEATH_SEIZE },
      } as Parameters<Gore['ragdoll']>[1]);
      // Executions.kill: the kill's fling after the damage model (its speed by his mass, level).
      const f = disarm.kill!.fling!;
      gore.fling!(c, v(f.dir[0], 0, f.dir[2]).normalize().multiplyScalar(f.speed * mass));
      const rag = ragOf(c);
      expect(rag.muscle?.seizing).toBe(true);
      // The shoves on the artery's beats, at their times after the kill.
      const shoves = PUSH.map((_, i) => ARTERY + i * BEAT - KILL);
      let t = 0;
      let next = 0;
      let seized = 0;
      for (let i = 0; i < 240; i++) {
        if (next < shoves.length && t >= shoves[next]! - 1e-9) {
          gore.fling!(c, v(0, 0, -1).multiplyScalar(PUSH[next]! * mass), 1);
          next++;
        }
        step();
        t += 1 / 60;
        if (rag.muscle?.seizing) seized++;
      }
      c.root.updateMatrixWorld(true);
      const front = frontOf(c);
      const upAngle = THREE.MathUtils.radToDeg(front.angleTo(v(0, 1, 0)));
      // He went back, away from the player (who is at +Z), not forward onto the camera.
      const hips = v(0, 0, 0).setFromMatrixPosition(c.bones[B.hips]!.matrixWorld);
      const head = v(0, 0, 0).setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
      expect(upAngle, `${type}: chest faces ${upAngle.toFixed(0)} degrees off straight up`).toBeLessThanOrEqual(35);
      expect(head.z, `${type}: head behind his hips`).toBeLessThan(hips.z);
      expect(head.y).toBeLessThan(0.5);
      // He seized (the spine seize: arch, arms locked, then shudders) for a good part of the fall.
      expect(seized / 60).toBeGreaterThan(0.5);
    });
  }
});
