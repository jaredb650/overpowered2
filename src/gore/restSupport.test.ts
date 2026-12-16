import { Scene, Vector3, Quaternion } from 'three';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { humanoidRig } from '../characters/rig';
import { CG, type Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { groups, Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { MessTuning } from './mess';
import { recordPanel } from './panelMotion';
import type { Rag } from './rag';
import { TestDummy } from './testDummy';

const scene = new Scene(), rig = humanoidRig('support');
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const dt = 1 / 60;
let physics: Physics, ctx: Ctx, gore: Gore;
beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  Gore6.support = true;
  gore.clear();
  scene.clear();
});

function step(before?: () => void): void {
  ctx.time.tick(dt);
  before?.();
  physics.step(dt);
  gore.update();
}

function settle(): void {
  for (let i = 0; i < 540 && gore.stats().ragdolls; i++) step();
  expect(gore.stats().ragdolls).toBe(0);
}

function drop(at: Vector3): Rag {
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.position.copy(at);
  c.root.updateMatrixWorld(true);
  gore.ragdoll(c, { velocity: v(0, -1, 0.2) });
  return (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;
}

it('the base and then the pile fall when a table disappears, without waking the whole room', () => {
  const table = physics.addStaticBox(v(0, 0.95), v(2.5, 0.05, 2.5), null, 'concrete');
  const far = drop(v(8)), heap = [];
  for (let n = 0; n < 4; n++) {
    heap.push(drop(v(0, 1.5 + 0.3 * n)));
    settle();
  }
  expect(heap.every(r => r.resting && r.center.y > 1)).toBe(true);
  const old = heap.map(r => r.center.clone());
  for (let i = 0; i < 40; i++) step();
  expect(heap.every((r, i) => r.center.equals(old[i]!))).toBe(true);
  physics.world.removeCollider(table, true);
  step();
  expect(gore.stats().ragdolls).toBeGreaterThan(0);
  expect(gore.stats().ragdolls).toBeLessThanOrEqual(MessTuning.wakesPerFrame);
  for (let i = 0; i < 180; i++) step();
  settle();
  if (process.env.LOG) console.log('table', old.map(p => p.y), heap.map(r => r.center.y), gore.mess.stats());
  expect(heap.every(r => r.resting && r.center.y < 0.92)).toBe(true);
  expect(far.resting).toBe(true);
});

it('a supported sleeper wakes as a lift starts to move, follows it, and returns to rest', () => {
  const R = physics.R;
  const body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0.95, 0));
  physics.world.createCollider(R.ColliderDesc.cuboid(2, 0.05, 2).setCollisionGroups(groups(CG.World, 0xffff)), body);
  try {
    const r = drop(v(0, 1.3));
    settle();
    const start = r.center.y;
    expect(start).toBeGreaterThan(1);
    for (let i = 1; i <= 90; i++) step(() => body.setNextKinematicTranslation(v(0, 0.95 - i * 0.008)));
    settle();
    expect(r.center.y).toBeLessThan(start - 0.55);
    expect(r.resting).toBe(true);
    expect(gore.mess.stats().slipWakes).toBe(1);
  } finally {
    physics.world.removeRigidBody(body);
  }
});

it.each(['open', 'reverse', 'fast', 'off', 'hole', 'miss', 'disabled'] as const)('door sweep, %s', mode => {
  const r = drop(v());
  settle();
  const start = r.center.clone();
  const sign = mode === 'reverse' ? -1 : 1;
  const width = mode === 'fast' ? 1.35 : 2.6, depth = 0.074;
  const pivot = v(start.x - width / 2, 0, (sign > 0 ? r.restMin.z - 0.18 : r.restMax.z + 0.18) - (mode === 'miss' ? 5 : 0));
  const panel = physics.addStaticBox(pivot.clone().add(v(width / 2, 1)), v(width / 2, 1, depth / 2), null, 'concrete');
  if (mode === 'disabled') panel.setEnabled(false);
  const solid = () => mode !== 'hole';
  if (mode === 'hole') panel.setShape(new physics.R.Cuboid(width / 2, 0.02, depth / 2));
  Gore6.support = mode !== 'off';
  let before = 0, wake = -1, peak = 0;
  try {
    const frames = mode === 'fast' ? 15 : 45;
    for (let i = 1; i <= frames; i++) {
      const yaw = -sign * (mode === 'fast' ? Math.PI / 2 : 1.25) * i / frames;
      const q = new Quaternion().setFromAxisAngle(v(0, 1), yaw);
      step(() => {
        panel.setRotation(q);
        panel.setTranslation(v(width / 2, 1).applyQuaternion(q).add(pivot));
        recordPanel(ctx, panel, pivot, before, yaw, width, 2, depth, solid);
      });
      if (r.active && wake < 0) wake = i;
      if (r.active) peak = Math.max(peak, r.massSpeed);
      before = yaw;
    }
    settle();
    if (process.env.LOG) console.log(mode, { wake, peak, move: r.center.z - start.z, stats: gore.mess.stats() });
    if (mode === 'open' || mode === 'reverse' || mode === 'fast') {
      expect(wake).toBeGreaterThan(1);
      expect(wake).toBeLessThan(30);
      expect((r.center.z - start.z) * sign).toBeGreaterThan(0.15);
      expect(peak).toBeLessThan(6);
      expect(gore.mess.stats().pushWakes).toBe(1);
    } else {
      expect(wake).toBe(-1);
      expect(r.center.equals(start)).toBe(true);
    }
  } finally {
    physics.world.removeCollider(panel, true);
  }
});

it.each([30, 60, 120])('both Office leaves open on a single sleeper at %i Hz', hz => {
  const width = 1.105, depth = 0.074;
  const up = v(0, 1);
  const fixtures = [-1, 1].map(sign => {
    const pivot = v(sign * width);
    const base = sign > 0 ? Math.PI : 0;
    const collider = physics.addStaticBox(v(sign * width / 2, 1.25), v(width / 2, 1.25, depth / 2),
      new Quaternion().setFromAxisAngle(up, base), 'grate');
    return { pivot, sign, base, collider, before: base };
  });
  try {
    const c = new TestDummy(rigFor(archetypeById('trooper')));
    scene.add(c.root);
    c.root.position.set(-0.84, 0.28, 0.52);
    c.root.rotation.set(-Math.PI / 2, -Math.PI / 2, 0, 'YXZ');
    c.root.updateMatrixWorld(true);
    gore.ragdoll(c, { limp: true, velocity: v(0, -0.6) });
    const r = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;
    settle();
    expect(r.resting).toBe(true);
    const rest = r.center.clone();
    let gap = 0, peak = 0;
    for (let i = 1; i <= hz; i++) {
      const dt = 1 / hz;
      ctx.time.tick(dt);
      for (const leaf of fixtures) {
        const yaw = leaf.base + leaf.sign * Math.PI / 2 * Math.min(1, 4 * i / hz);
        const q = new Quaternion().setFromAxisAngle(up, yaw);
        leaf.collider.setRotation(q);
        leaf.collider.setTranslation(v(width / 2, 1.25).applyQuaternion(q).add(leaf.pivot));
        recordPanel(ctx, leaf.collider, leaf.pivot, leaf.before, yaw, width, 2.5, depth, () => true);
        leaf.before = yaw;
      }
      physics.step(dt);
      gore.update();
      if (r.active) {
        peak = Math.max(peak, r.massSpeed);
        gap = Math.max(gap, r.jointGap());
      }
    }
    settle();
    if (process.env.LOG) console.log('pair', { hz, peak, gap, moved: r.center.z - rest.z });
    expect(r.resting).toBe(true);
    expect(r.center.z - rest.z).toBeGreaterThan(0.35);
    expect(gore.mess.stats().pushWakes).toBe(1);
    expect(peak).toBeLessThan(6);
    expect(gap).toBeLessThan(0.05);
  } finally {
    for (const leaf of fixtures) physics.world.removeCollider(leaf.collider, true);
  }
});
