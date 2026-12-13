import { Scene, Vector3 } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { postureShape } from '../characters/animation/postures';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as H } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import type { Rag } from './rag';
import { TestDummy } from './testDummy';

const scene = new Scene();
let physics: Physics, ctx: Ctx, gore: Gore;
const dt = 1 / 60;
beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new Vector3(0, -0.5, 0), new Vector3(10, 0.5, 10), null, 'concrete');
  physics.flushQueries();
});

type Take = 'stumble' | 'off' | 'passing' | 'static' | 'script' | 'takeover' | 'guest' | 'interrupt' | 'fall' | 'miss';

function take(mode: Take) {
  const prior = Gore4.balance;
  Gore4.balance = mode !== 'off';
  const owned = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned;
  const calls: number[][] = [[], [], []];
  const impulseZ: number[] = [];
  let frame = 0;
  const def = archetypeById('trooper');
  const positions = mode === 'static' ? [-0.26, 0]
    : mode === 'stumble' || mode === 'off' || mode === 'takeover' ? [-0.81, 0, 0.31] : [-0.81, 0];
  const actors = positions.map((z, i) => {
    const c = new TestDummy(rigFor(def));
    scene.add(c.root);
    const at = c.root.position.set(0, 0, z).clone();
    const anim = new HumanoidAnimator(c.bones, c.rig, def, c.root, c.severed, () => false);
    (c as { anim: unknown }).anim = anim;
    const input = { speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true };
    anim.setLocomotion(input);
    for (let n = 0; n < 30; n++) anim.update(dt, 0);
    c.root.updateMatrixWorld(true);
    if (mode === 'script' && i === 1) anim.scriptPosture(postureShape('bound'));
    if (i === 0 && mode !== 'passing' && mode !== 'static') anim.stumble(new Vector3(0, 0, 1), 0.6, H.chest);
    const velocity = new Vector3(0, 0, i === 0 && mode !== 'static' ? 3.2 : 0);
    expect(gore.knockdown(c, mode === 'fall' && i === 0 ? { velocity, lie: 2 } : {
      velocity, stumble: { led: true, budget: 1, seconds: 2.5, keep: true, told: mode === 'guest' && i === 1 },
    })).toBe(true);
    const brace = anim.braceImpact.bind(anim);
    anim.braceImpact = (...args) => {
      calls[i]!.push(frame);
      impulseZ.push(args[1].z);
      brace(...args);
    };
    return { c, anim, input, at, rag: owned.get(c)!.rag };
  });
  const mid = actors[1]!;
  let interrupted = false, gap = 0, low = 1;
  const chest = (i: number) => actors[i]!.rag.partFor(H.chest).body.collider(0);
  const distance = () => chest(1).contactCollider(chest(2), 1)?.distance ?? Infinity;
  const start = actors[2] ? distance() : Infinity;
  let crossing = Infinity;
  const curve: number[] = [];
  try {
    for (; frame < (actors.length === 3 ? 120 : 75); frame++) {
      ctx.time.tick(dt);
      for (const a of actors) {
        if (!gore.downed(a.c)?.led) continue;
        const moving = mode !== 'static' && a === actors[0] && a.at.z < (mode === 'miss' ? -0.62 : -0.24);
        a.input.speed = moving ? 3.2 : 0;
        a.at.z += a.input.speed * dt;
        a.anim.setLocomotion(a.input);
        gore.steer(a.c, a.at, 0, a === actors[0] && mode !== 'passing' && frame < 26);
      }
      if (mode === 'takeover' && frame === calls[1]![0]! + 1) mid.anim.scriptPosture(postureShape('bound'));
      if (mode === 'interrupt' && frame === calls[1]![0]! + 3) {
        const point = mid.c.bones[H.chest]!.getWorldPosition(new Vector3());
        gore.knockdown(mid.c, { impulses: [{ bone: H.chest, point, impulse: new Vector3(-110, 0, 0) }], cost: 0.95 });
        interrupted = true;
      }
      gore.prePhysics(dt);
      physics.step(dt);
      gore.update();
      if (calls[2]![0] === frame) crossing = distance();
      for (const a of actors) a.c.root.updateMatrixWorld(true);
      curve.push(mid.c.bones[H.chest]!.getWorldPosition(new Vector3()).z);
      gap = Math.max(gap, mid.rag.jointGap());
      low = Math.min(low, gore.downed(mid.c)?.strength ?? 1);
    }
    const standing = gore.downed(mid.c)?.standing;
    const strength = gore.downed(mid.c)?.strength;
    const same = owned.get(mid.c)?.rag === mid.rag;
    if (process.env.LOG) console.log(mode, { calls, standing, gap, low, strength, start, crossing, peak: Math.max(...curve) });
    return { calls, standing, interrupted, gap, curve, same, low, strength, start, crossing, impulseZ };
  } finally {
    Gore4.balance = prior;
    gore.clear();
    scene.clear();
  }
}

it('transfers a stumble to a bracing neighbour, then into the next shoulder only on contact', () => {
  const old = take('off');
  const run = take('stumble');
  expect(old.calls).toEqual([[], [], []]);
  expect(run.calls[0]).toHaveLength(1);
  expect(run.calls[1]).toEqual([...run.calls[0]!, ...run.calls[2]!]);
  expect(run.calls[2]).toHaveLength(1);
  expect(run.calls[2]![0]).toBeGreaterThan(run.calls[1]![0]!);
  expect(run.start).toBeGreaterThan(0);
  expect(run.crossing).toBeLessThanOrEqual(0);
  expect(run.impulseZ.map(Math.sign)).toEqual([-1, 1, -1, 1]);
  expect(Math.max(...run.curve.map((z, i) => z - old.curve[i]!))).toBeGreaterThan(0.015);
  expect(run.standing && run.same).toBe(true);
  expect(run.low).toBeLessThan(0.85);
  expect(run.strength).toBeGreaterThan(0.97);
  expect(run.gap).toBeLessThan(0.035);
});

it('a second impact interrupts recovery on the same body and a physical fall can also start a brace', () => {
  const run = take('interrupt');
  expect(run.interrupted && run.same).toBe(true);
  expect(run.standing).toBe(false);
  expect(take('fall').calls[1]).toHaveLength(1);
});

it('lets ordinary traffic through and respects a miss, guest ownership and a scripted neighbour', () => {
  for (const mode of ['passing', 'static', 'miss', 'guest', 'script'] as const) {
    expect(take(mode).calls, mode).toEqual([[], [], []]);
  }
  const { calls } = take('takeover');
  expect(calls[1]).toHaveLength(1);
  expect(calls[2]).toEqual([]);
});
