/**
 * Disarm and cut's death on the real gore system and real physics (Rapier): the scene's own kill, as the damage model hands
 * it to gore (`DamageModel.ragdoll`: the impulse back at his collar, a limp ragdoll seizing `DEATH_SEIZE`), the core's fling
 * after it (`Executions.kill`: the throw, `THROW`), and the scene's shoves on the artery's later beats (`PUSH`,
 * `disarm:push`). He must be thrown straight back off his feet and land on his back, in the picture (not at the player's
 * feet, not far off and small, not off to a side), twitching on the way, on Trooper, Warden and Sniper.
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
import disarm, { ARTERY, BEAT, DEATH_SEIZE, KILL, KILL_FORCE, PUSH, THROAT, THROW } from './katanaDisarm';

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

describe('katanaDisarm: the artery throws him straight back onto his back', () => {
  it('the kill is the artery\'s frame, a tenth of a second after the cut, straight to a seizing ragdoll, thrown straight back', () => {
    expect(KILL).toBe(ARTERY);
    expect(KILL - THROAT).toBeGreaterThanOrEqual(0.06);
    expect(KILL - THROAT).toBeLessThanOrEqual(0.15);
    expect(disarm.kill!.seize).toBe(DEATH_SEIZE);
    // Straight back in his body axes: nothing to a side, in the kill's push or in the throw.
    expect(disarm.kill!.dir).toEqual([0, 0, -1]);
    expect(disarm.kill!.fling!.dir).toEqual([0, 0, -1]);
    expect(disarm.kill!.force).toBe(KILL_FORCE);
    expect(disarm.kill!.fling!.speed).toBe(THROW.speed);
    expect(disarm.kill!.fling!.up).toBe(THROW.up);
    expect(disarm.ragdollAt).toBeUndefined();
  });

  for (const type of ['trooper', 'warden', 'sniper'] as const) {
    it(`${type}: off his feet, 1 to 2.2 m straight back, on his back within 1 s, seizing as he goes`, () => {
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
      // Executions.kill: the kill's fling after the damage model (its speed by his mass along the floor, plus `up`).
      const f = disarm.kill!.fling!;
      const throwV = v(f.dir[0], 0, f.dir[2]).normalize().multiplyScalar(f.speed);
      throwV.y += f.up;
      gore.fling!(c, throwV.multiplyScalar(mass));
      const rag = ragOf(c);
      expect(rag.muscle?.seizing).toBe(true);
      const hips0 = v(0, 0, 0).setFromMatrixPosition(c.bones[B.hips]!.matrixWorld);
      // The shoves on the artery's later beats, at their times after the kill.
      const shoves = PUSH.map((_, i) => ARTERY + (i + 1) * BEAT - KILL);
      let t = 0;
      let next = 0;
      let seized = 0;
      let top = 0;
      let downAt = -1;
      // Where he is as he lands (0.1 s after he is first down on his back): how far back, how far to a side, and the line
      // of his body (hips to head) against straight back from the player. The seize goes on moving him after that.
      let back = NaN, side = NaN, lie = NaN;
      const hips = v(0, 0, 0);
      const head = v(0, 0, 0);
      for (let i = 0; i < 240; i++) {
        if (next < shoves.length && t >= shoves[next]! - 1e-9) {
          gore.fling!(c, v(0, 0, -1).multiplyScalar(PUSH[next]! * mass), 1);
          next++;
        }
        step();
        t += 1 / 60;
        if (rag.muscle?.seizing) seized++;
        c.root.updateMatrixWorld(true);
        hips.setFromMatrixPosition(c.bones[B.hips]!.matrixWorld);
        head.setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
        top = Math.max(top, hips.y - hips0.y);
        if (downAt < 0 && hips.y < 0.3 && frontOf(c).y > 0.8) downAt = t;
        if (downAt > 0 && Number.isNaN(back) && t >= downAt + 0.1) {
          back = hips0.z - hips.z;
          side = Math.abs(hips.x - hips0.x);
          lie = THREE.MathUtils.radToDeg(Math.atan2(Math.abs(head.x - hips.x), hips.z - head.z));
        }
      }
      c.root.updateMatrixWorld(true);
      const front = frontOf(c);
      const upAngle = THREE.MathUtils.radToDeg(front.angleTo(v(0, 1, 0)));
      hips.setFromMatrixPosition(c.bones[B.hips]!.matrixWorld);
      head.setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
      const endBack = hips0.z - hips.z;
      expect(upAngle, `${type}: chest faces ${upAngle.toFixed(0)} degrees off straight up`).toBeLessThanOrEqual(35);
      expect(head.z, `${type}: head behind his hips`).toBeLessThan(hips.z);
      expect(head.y).toBeLessThan(0.5);
      // Down on his back while the player is still watching (the shake starts 0.42 s after the kill and takes 0.65 s).
      expect(downAt, `${type}: on his back at ${downAt.toFixed(2)} s`).toBeGreaterThan(0);
      expect(downAt).toBeLessThanOrEqual(1.0);
      // Thrown, not dropped: well clear of where he stood, but near enough to stay big in the picture.
      expect(back, `${type}: ${back.toFixed(2)} m back`).toBeGreaterThanOrEqual(1.0);
      expect(endBack, `${type}: ${endBack.toFixed(2)} m back`).toBeLessThanOrEqual(2.2);
      // Straight back: not swept off to a side, and lying along the line from the player.
      expect(side, `${type}: ${side.toFixed(2)} m to a side`).toBeLessThanOrEqual(0.2);
      expect(lie, `${type}: lies ${lie.toFixed(0)} degrees off straight back`).toBeLessThanOrEqual(20);
      // He seized (the spine seize: arch, arms locked, then shudders) for a good part of the fall.
      expect(seized / 60).toBeGreaterThan(0.5);
    });
  }
});
