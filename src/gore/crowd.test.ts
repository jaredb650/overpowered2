import { Scene, Vector3 } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { postureShape } from '../characters/animation/postures';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as H } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import type { Rag } from './rag';
import { Stand } from './stand';
import { TestDummy } from './testDummy';

const scene = new Scene();
let physics: Physics, ctx: Ctx, gore: Gore;
beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new Vector3(0, -0.5, 0), new Vector3(10, 0.5, 10), null, 'concrete');
  physics.flushQueries();
});

type Take = 'stumble' | 'off' | 'passing' | 'static' | 'script' | 'takeover' | 'guest' | 'interrupt' | 'fall' | 'miss';

function take(mode: Take, { speed = 3.2, height = 0, stop = -0.24, support = true, hz = 60, guest = false } = {}) {
  const dt = 1 / hz;
  const prior = Gore4.balance;
  const before = Gore6.support;
  Gore6.support = support;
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
    const at = c.root.position.set(0, i === 0 ? height : 0, z).clone();
    const anim = new HumanoidAnimator(c.bones, c.rig, def, c.root, c.severed, () => false);
    (c as { anim: unknown }).anim = anim;
    const input = { speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true };
    anim.setLocomotion(input);
    for (let n = 0; n < 30; n++) anim.update(dt, 0);
    c.root.updateMatrixWorld(true);
    if (mode === 'script' && i === 1) anim.scriptPosture(postureShape('bound'));
    if (i === 0 && mode !== 'passing' && mode !== 'static') anim.stumble(new Vector3(0, 0, 1), 0.6, H.chest);
    const velocity = new Vector3(0, 0, i === 0 && mode !== 'static' ? speed : 0);
    expect(gore.knockdown(c, mode === 'fall' && i === 0 ? { velocity, lie: 2 } : {
      velocity, stumble: { led: true, budget: 1, seconds: 2.5, keep: true, told: (mode === 'guest' || guest) && i === 1 },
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
  let crossing = Infinity, catchSpeed = 0;
  const curve: number[] = [];
  let lost = -1, first = -1, maxBent = 0, extra = 0;
  const buckle = mid.anim.buckleLeg.bind(mid.anim);
  mid.anim.buckleLeg = (side, amount) => { maxBent = Math.max(maxBent, amount); buckle(side, amount); };
  try {
    for (; frame < (actors.length === 3 ? 2 : 1.25) * hz; frame++) {
      ctx.time.tick(dt);
      for (const a of actors) {
        if (!gore.downed(a.c)?.led) continue;
        const moving = mode !== 'static' && a === actors[0] && a.at.z < (mode === 'miss' ? -0.62 : stop);
        a.input.speed = moving ? speed : 0;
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
      catchSpeed = Math.max(catchSpeed, mid.rag.muscle?.collapse?.stance?.speed ?? 0);
      if (calls[2]![0] === frame) crossing = distance();
      for (const a of actors) a.c.root.updateMatrixWorld(true);
      curve.push(mid.c.bones[H.chest]!.getWorldPosition(new Vector3()).z);
      gap = Math.max(gap, mid.rag.jointGap());
      if (mid.rag.active && mid.rag.parts[0]!.body.additionalPgsIterations()) extra += dt;
      low = Math.min(low, gore.downed(mid.c)?.strength ?? 1);
      if (lost < 0 && !gore.downed(mid.c)?.standing) lost = frame;
      if (first < 0 && calls[1]!.length) first = frame;
    }
    const standing = gore.downed(mid.c)?.standing;
    const strength = gore.downed(mid.c)?.strength;
    const same = owned.get(mid.c)?.rag === mid.rag;
    if (process.env.LOG) console.log(mode, { hz, height, speed, support, first, lost, maxBent, calls, standing, gap, low,
      strength, start, crossing, peak: Math.max(...curve) });
    return { calls, catchSpeed, standing, interrupted, gap, curve, same, low, strength, start, crossing, impulseZ, lost, first, maxBent, extra };
  } finally {
    Gore4.balance = prior;
    Gore6.support = before;
    gore.clear();
    scene.clear();
  }
}

it('transfers a stumble to a bracing neighbour, then into the next shoulder only on contact', () => {
  const old = take('off');
  const run = take('stumble');
  expect(old.calls).toEqual([[], [], []]);
  expect(old.catchSpeed).toBe(0);
  expect(run.catchSpeed).toBeGreaterThan(0.1);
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

it('continued pressure can take both bodies down without replaying the onset', () => {
  for (const hz of [30, 60, 120]) {
    const takeFall = (support: boolean) => take('fall', { hz, height: 0.6, speed: 6, support });
    const old = takeFall(false);
    const run = takeFall(true);
    expect(old.standing).toBe(true);
    expect(old.maxBent).toBe(0);
    expect(old.extra).toBe(0);
    expect(run.standing).toBe(false);
    expect(run.same).toBe(true);
    expect(run.calls[1]!.filter(f => f - run.first < 0.38 * hz)).toHaveLength(1);
    expect(run.maxBent).toBeGreaterThan(0.5);
    expect(run.extra).toBeGreaterThan(0.5);
    expect(run.extra).toBeLessThan(0.7);
    expect((run.lost - run.first) / hz).toBeGreaterThan(0.06);
    expect((run.lost - run.first) / hz).toBeLessThan(0.55);
    expect(run.gap).toBeLessThan(0.04);
  }
});

it('opposes a closing shoulder with a bent knee, without pinning the walkers together', () => {
  const run = take('stumble', { speed: 3.2, stop: -0.12 });
  expect(run.maxBent).toBeGreaterThan(0.1);
  expect(run.standing && run.same).toBe(true);
  expect(run.strength).toBeGreaterThan(0.94);
  expect(run.gap).toBeLessThan(0.035);
  expect(take('fall', { guest: true, speed: 6, height: 0.6 }).calls[1]).toHaveLength(0);
});

it('charges the same loss across multiple steps without restarting a hit or overwriting an intervening hit', () => {
  const whole = new Stand(1), split = new Stand(1);
  whole.hit(0.67, 0);
  split.hit(0.38, 0);
  split.since = 0.13;
  split.bear(0.38, 0.59);
  split.bear(0.59, 0.67);
  expect(split.budget).toBeCloseTo(whole.budget, 8);
  expect(split.since).toBe(0.13);
  split.hit(0.47, 0.1);
  const remaining = split.budget;
  split.bear(0.67, 0.71);
  expect(split.budget).toBeLessThan(remaining);
  expect(split.budget).toBeGreaterThan(0);
  split.bear(0.71, 1);
  split.bear(1, 1.2);
  expect(split.budget).toBe(0);
});

function rise(mode: 'on' | 'off' | 'guest' | 'miss') {
  const dt = 1 / 60;
  const prior = Gore6.support;
  Gore6.support = mode !== 'off';
  const owned = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned;
  const def = archetypeById('trooper');
  function spawn() {
    const c = new TestDummy(rigFor(def));
    scene.add(c.root);
    const anim = new HumanoidAnimator(c.bones, c.rig, def, c.root, c.severed, () => false);
    (c as { anim: unknown }).anim = anim;
    for (let i = 0; i < 20; i++) {
      anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
      anim.update(dt, 0);
    }
    c.root.updateMatrixWorld(true);
    return c;
  }
  try {
    const c = spawn();
    expect(gore.knockdown(c, { topple: new Vector3(0, 0, 2), lie: mode === 'guest' ? 20 : 0.3, hurt: 0.6 })).toBe(true);
    const rag = owned.get(c)!.rag;
    const reflex = rag.muscle!.reflex!;
    function step() {
      ctx.time.tick(dt);
      gore.prePhysics(dt);
      physics.step(dt);
      gore.update();
      c.root.updateMatrixWorld(true);
    }
    // A remote copy waits until its owner orders the recovery.
    if (mode === 'guest') {
      for (let i = 0; i < 180 && reflex.phase === 'fall'; i++) step();
      expect(reflex.phase).toBe('lying');
      gore.rouse(c);
    }
    for (let i = 0; i < 240 && !(reflex.phase === 'struggle' && reflex.progress > 0.45); i++) step();
    expect(reflex.phase).toBe('struggle');
    const incoming = spawn();
    const center = rag.partFor(H.chest).p.clone();
    incoming.root.rotation.x = Math.PI / 2;
    incoming.root.updateMatrixWorld(true);
    const chest = incoming.bones[H.chest]!.getWorldPosition(new Vector3());
    incoming.root.position.subVectors(center, chest);
    incoming.root.position.y += 0.68;
    if (mode === 'miss') incoming.root.position.x += 2;
    incoming.root.updateMatrixWorld(true);
    const loads: number[] = [];
    const struck = reflex.struck.bind(reflex);
    reflex.struck = strength => { loads.push(strength); struck(strength); };
    expect(gore.knockdown(incoming, { velocity: new Vector3(0, -4, 0), lie: 2 })).toBe(true);
    let low = center.y;
    for (let i = 0; i < 28; i++) {
      step();
      if (rag.active) low = Math.min(low, rag.partFor(H.chest).p.y);
    }
    if (process.env.LOG) console.log(mode, 'rise', { loads, low, y: center.y, knocks: reflex.knocks, phase: reflex.phase });
    return { loads, drop: center.y - low, knocks: reflex.knocks, phase: reflex.phase, same: owned.get(c)?.rag === rag };
  } finally {
    Gore6.support = prior;
    gore.clear();
    scene.clear();
  }
}

it('a falling neighbour can interrupt an actual push-up through contact', () => {
  for (const mode of ['off', 'guest', 'miss'] as const) expect(rise(mode).loads).toEqual([]);
  const run = rise('on');
  expect(run.loads.length).toBeGreaterThan(0);
  expect(run.drop).toBeGreaterThan(0.07);
  expect(run.knocks).toBe(1);
  expect(run.phase).toBe('lying');
  expect(run.same).toBe(true);
});
