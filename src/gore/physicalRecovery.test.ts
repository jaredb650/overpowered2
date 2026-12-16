import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scene, Vector3 } from 'three';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem } from './index';
import type { Rag } from './rag';
import { TestDummy } from './testDummy';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const def = archetypeById('trooper'),
  rig = rigFor(def);
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.restoreAllMocks();
});

async function stage(hz = 60) {
  let seed = 1351;
  vi.spyOn(Math, 'random').mockImplementation(() => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
  const physics = await Physics.create();
  const scene = new Scene();
  const ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  const gore = createGoreSystem(ctx);
  gore.init();
  const floor = physics.addStaticBox(v(0, -0.5, 0), v(12, 0.5, 12), null, 'concrete');
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  (c as { anim: unknown }).anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, () => false);
  dispose = () => {
    gore.clear();
    physics.world.free();
  };
  function walk() {
    c.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    c.anim.update(1 / 60, 0);
  }
  for (let i = 0; i < 30; i++) walk();
  c.root.updateMatrixWorld(true);
  function drop(heading = 1) {
    physics.flushQueries();
    expect(gore.knockdown(c, { topple: v(0, 0, 2 * heading), lie: 0.35, rise: 1.6, hurt: 0.6 })).toBe(true);
    const rag = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;
    return { rag, reflex: rag.muscle!.reflex! };
  }
  function frame() {
    ctx.time.tick(1 / hz);
    if (!gore.downed(c)) walk();
    physics.step(ctx.time.dt);
    gore.update();
    c.root.updateMatrixWorld(true);
  }
  return { physics, gore, c, floor, drop, frame };
}

function reaction(rag: Rag, bone: number) {
  const world = rag.physics.world;
  const col = rag.contactShape(bone)!;
  let impulse = 0;
  world.contactPairsWith(col, c => {
    if (((c.collisionGroups() >>> 16) & CG.World) === 0 || c.isSensor()) return;
    world.contactPair(col, c, (m, flipped) => {
      const up = m.normal().y * (flipped ? 1 : -1);
      if (up < 0.5) return;
      for (let i = 0; i < m.numContacts(); i++) impulse += up * m.contactImpulse(i);
    });
  });
  return impulse;
}

describe('asymmetric landing', () => {
  it.each([30, 60, 120])('yields separately on a block and the lower floor at %i Hz', async hz => {
    const { physics, drop, frame } = await stage(hz);
    physics.addStaticBox(v(0.43, 0.2, 1), v(0.24, 0.2, 0.29), null, 'concrete');
    const { rag, reflex } = drop();
    const arms = (reflex as unknown as { arms: { side: number; yieldAt: number; ledgeAt: number }[] }).arms;
    const left = arms.find(a => a.side === 1)!,
      right = arms.find(a => a.side === -1)!;
    for (let i = 0; i < hz && reflex.phase === 'fall'; i++) {
      const a = left.yieldAt,
        b = right.yieldAt;
      frame();
      if (a < 0 && left.yieldAt >= 0) expect(reaction(rag, H.handL) + reaction(rag, H.foreArmL)).toBeGreaterThan(0);
      if (b < 0 && right.yieldAt >= 0) expect(reaction(rag, H.handR) + reaction(rag, H.foreArmR)).toBeGreaterThan(0);
    }
    expect(left.ledgeAt).toBeGreaterThanOrEqual(0);
    expect(right.ledgeAt).toBeLessThan(0);
    expect(left.yieldAt).toBeGreaterThanOrEqual(left.ledgeAt);
    expect(right.yieldAt - left.yieldAt).toBeGreaterThan(0.03);
  });
});
