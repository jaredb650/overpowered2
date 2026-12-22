import { Mesh, Object3D, PerspectiveCamera, Quaternion, Scene, Vector3, type BufferAttribute } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanoidBone as H } from '../characters/rig';
import { archetypeById, rigFor } from '../characters/archetypes';
import { TestDummy } from './testDummy';
import { CG, type Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Physics, groups } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { BloodField } from './blood';
import { RopeField, RopeTuning as T, type Rope } from './rope';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const worlds: Physics[] = [];
afterEach(() => {
  for (const p of worlds) p.world.free();
  worlds.length = 0;
  vi.restoreAllMocks();
});

async function stage(enabled = true) {
  const physics = await Physics.create();
  worlds.push(physics);
  const scene = new Scene(), camera = new PerspectiveCamera();
  const floor = physics.addStaticBox(v(0, -1, 0), v(6, 1, 6), null, 'concrete');
  const ctx = makeCtx({ physics, render: { scene, camera } as unknown as Ctx['render'] });
  const blood = { spray: vi.fn(), burst: vi.fn(), shed: vi.fn(), droplet: vi.fn(), bleedAt: vi.fn() };
  const prior = Gore6.organs;
  Gore6.organs = enabled;
  const field = new RopeField(ctx, blood as unknown as BloodField);
  Gore6.organs = prior;
  field.ensure();
  const pool = (field as unknown as { ropes: Rope[] }).ropes;
  const mesh = scene.getObjectByName('gore.guts') as Mesh;
  const verts = mesh.geometry.getAttribute('position') as BufferAttribute;
  const step = (frames = 1, hz = 60) => {
    for (let i = 0; i < frames; i++) {
      ctx.time.elapsed += 1 / hz;
      physics.step(1 / hz);
      field.update(1 / hz);
    }
  };
  const place = (at: (i: number) => Vector3) => {
    field.spill(at(5), v());
    const r = pool[field.live - 1]!;
    for (let i = 0; i < T.points; i++) at(i).toArray(r.x, i * 3);
    r.px.set(r.x);
    return r;
  };
  const hang = () => {
    const a = new Object3D(), b = new Object3D();
    scene.add(a, b);
    a.position.set(0, 2, 0);
    b.position.set(0.015, 2, 0);
    field.hang(a, v(), a, 0.7, undefined, {
      coiled: true, spillDir: v(0.1, -1, 0.4), inwardDir: v(0, 1),
      opposite: { mesh: b, side: { capCenter: v(), capNormal: v(0, 1) } },
    });
    return { a, b, r: pool[0]! };
  };
  const point = (r: Rope, i: number) => v().fromArray(r.x, i * 3);
  return { field, camera, scene, ctx, step, place, physics, floor, blood, verts, pool, hang, point };
}

describe('loaded folds and near-camera contact', () => {
  it('keeps both seats through independent handoffs and lets go only after sustained tension', async () => {
    const { field, scene, step, hang, point, blood } = await stage();
    const { a, b, r } = hang();
    step(22);
    const left = new Object3D(), right = new Object3D();
    scene.add(left, right);
    const first = point(r, 0), last = point(r, 10);
    expect(point(r, 9).y - last.y).toBeGreaterThan(0.016);
    right.rotation.z = 0.7;
    field.reanchor(a, left, left);
    field.reanchor(b, right, right);
    a.removeFromParent();
    b.removeFromParent();
    step();
    expect(point(r, 0)).toEqual(first);
    expect(point(r, 10)).toEqual(last);
    expect(r.otherExit.clone().applyQuaternion(right.quaternion).distanceTo(v(0, 1))).toBeLessThan(1e-6);
    for (let i = 0; i < 20; i++) { right.position.x += 0.034; step(); }
    expect(r.pull).toBeGreaterThan(0);
    expect(r.other).toBe(right);
    const load = r.pull;
    for (let i = 0; i < 15; i++) { right.position.x -= 0.025; step(); }
    expect(r.pull).toBeLessThan(load);
    expect(r.other).toBe(right);
    for (let i = 0; i < 15; i++) { right.position.x += 0.025; step(); }
    step(21);
    expect(r.other).toBeNull();
    expect(r.owner).toBe(left);
    expect(point(r, 0)).toEqual(first);
    expect(point(r, 10).distanceTo(last)).toBeLessThan(0.62);
    expect(blood.spray).not.toHaveBeenCalled();
    expect(r.releasedAt).toBeGreaterThan(0);
    expect(field.drop(left)).toBe(1);
    step(180);
    expect(field.loose).toBe(1);
    expect(point(r, 5).y).toBeLessThan(0.14);
  });

  it('interrupts only a loaded fold at an actual contact, then forgets the other owner on reuse', async () => {
    const { field, step, hang, point, blood } = await stage();
    const { b, r } = hang();
    step(24);
    const touch = () => { const p = point(r, 5); return field.disturb(p.x, p.y, p.z); };
    expect(touch()).toBe(1);
    step();
    expect(r.other).toBe(b);
    for (let i = 0; i < 20; i++) { b.position.x += 0.033; step(); }
    expect(field.disturb(-2, 1, 4)).toBe(0);
    expect(r.other).toBe(b);
    expect(touch()).toBe(1);
    step();
    expect(r.other).toBeNull();
    expect(blood.spray).not.toHaveBeenCalled();
    for (let i = 0; i < T.max; i++) field.spill(v(3, 2, i * 0.7), v());
    expect(r.pull).toBe(0);
    expect(r.releasedAt).toBe(-1);
    expect(r.contact?.seats.some(s => s.source || s.supported)).toBe(false);
    expect(r.owner || r.otherOwner || r.other || r.target).toBeNull();
    expect(r.exit.lengthSq() + r.otherExit.lengthSq()).toBe(0);
  });

  it('matches release and moving pins at 30/60/120 Hz without new game random draws', async () => {
    const poses: number[][] = [];
    for (const hz of [30, 60, 120]) {
      const { step, hang, blood, verts } = await stage();
      const { r, a, b } = hang();
      const random = vi.spyOn(Math, 'random');
      for (let i = 1; i <= hz; i++) {
        a.position.x = -0.3 * Math.min(1, 2 * i / hz);
        b.position.x = 0.015 + 0.43 * Math.min(1, 2 * i / hz);
        step(1, hz);
      }
      expect(random).not.toHaveBeenCalled();
      random.mockRestore();
      expect(r.alive).toBe(true);
      expect(r.releasedAt).toBeGreaterThan(0.5);
      expect(blood.shed).toHaveBeenCalled();
      poses.push([r.releasedAt, ...r.x, ...verts.array.slice(0, verts.count / T.max * 3)]);
    }
    for (const pose of poses.slice(1)) {
      const max = Math.max(...pose.map((p, i) => Math.abs(p - poses[0]![i]!)));
      expect(max).toBeLessThan(0.0004);
    }
  });

  it('separates crossed links before impact, even at the middle between points', async () => {
    const { step, place, point } = await stage();
    const path = [[-1.5, 0], [-0.5, 0], [0.5, 0], [1.5, 0], [1.5, 1], [0.6, 1.5], [0, 0.5], [0, -0.5], [0, -1.5], [0, -2.5], [0, -3.5]];
    const r = place(i => v(path[i]![0]! * T.segment, 3, path[i]![1]! * T.segment));
    const gap = () => point(r, 1).lerp(point(r, 2), 0.5).distanceTo(point(r, 6).lerp(point(r, 7), 0.5));
    expect(gap()).toBe(0);
    step(3);
    expect(gap()).toBeGreaterThan(T.radius * 1.85);
    expect(point(r, 5).y).toBeGreaterThan(2.5);
  });

  it('separates the closest strand even when neither strand has landed', async () => {
    const { step, place, point } = await stage();
    const a = place(i => v((i - 5) * T.segment, 1.62));
    const b = place(i => v(0, 1.62, (i - 5) * T.segment));
    step(5);
    expect(point(a, 5).distanceTo(point(b, 5))).toBeGreaterThan(1.65 * T.radius);
    expect(point(a, 5).y).toBeGreaterThan(1.42);
  });

  it('yields to a moving body while its two attached ends remain in their seats', async () => {
    const { scene, field, step, pool, physics, point } = await stage();
    const a = new Object3D();
    scene.add(a);
    a.position.set(0, 1.6, 0);
    field.hang(a, v(), a, 0.84, v(0, 0, 0.22));
    const r = pool[0]!;
    step(56);
    const { R, world } = physics;
    const b = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(-0.38, 1.15, 0.1));
    world.createCollider(R.ColliderDesc.capsule(0.42, 0.12).setCollisionGroups(groups(CG.Ragdoll, CG.World))
      .setRotation(new Quaternion().setFromAxisAngle(v(1), Math.PI / 2)), b);
    for (let i = 1; i <= 22; i++) {
      b.setNextKinematicTranslation(v(-0.38 + 0.02 * i, 1.15, 0.1));
      step();
    }
    expect(r.alive).toBe(true);
    expect(point(r, 0).distanceTo(a.position)).toBeLessThan(1e-6);
    expect(point(r, 10).distanceTo(a.position.clone().add(v(0, 0, 0.22)))).toBeLessThan(1e-6);
    expect(point(r, 5).x).toBeGreaterThan(0.16);
  });

  it('keeps the actual triangles on a tilted seat, follows its motion, and falls after removal', async () => {
    const { step, place, physics, point, verts } = await stage();
    const at = v(0, 1), turn = new Quaternion().setFromAxisAngle(v(0, 0, 1), 0.21);
    const normal = v(0, 1).applyQuaternion(turn);
    const slab = physics.addStaticBox(at, v(2, 0.05, 2), turn, 'metal');
    const r = place(i => v(0, 0.14, (i - 5) * T.segment).applyQuaternion(turn).add(at));
    step(130);
    expect(r.restAt).toBeGreaterThan(0);
    const heights = Array.from({ length: verts.count / T.max }, (_, i) => v().fromBufferAttribute(verts, i).sub(at).dot(normal) - 0.05);
    expect(Math.min(...heights)).toBeGreaterThan(-0.001);
    expect(Math.min(...heights)).toBeLessThan(0.002);
    const old = point(r, 5);
    for (let i = 0; i < 30; i++) {
      at.x += 0.01;
      slab.setTranslation(at);
      step();
    }
    expect(point(r, 5).x - old.x).toBeGreaterThan(0.27);
    physics.world.removeCollider(slab, false);
    step(90);
    expect(point(r, 5).y).toBeLessThan(0.055);
  });

  it('wakes and pushes a fallen strand from the side with a moving body capsule', async () => {
    const { step, place, physics, point } = await stage();
    const r = place(i => v(0, 0.06, (i - 5) * T.segment));
    step(100);
    expect(r.restAt).toBeGreaterThan(0);
    const { R, world } = physics;
    const b = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(-0.41, 0.1, 0));
    world.createCollider(R.ColliderDesc.capsule(0.36, 0.11).setCollisionGroups(groups(CG.Ragdoll, CG.World))
      .setRotation(new Quaternion().setFromAxisAngle(v(1), Math.PI / 2)), b);
    for (let i = 1; i <= 32; i++) {
      b.setNextKinematicTranslation(v(-0.41 + i * 0.02, 0.1, 0));
      step();
    }
    expect(point(r, 5).x).toBeGreaterThan(0.34);
    expect(point(r, 5).y).toBeGreaterThan(0.045);
    world.removeRigidBody(b);
    step(110);
    expect(r.restAt).toBeGreaterThan(0);
  });

  it('does not tunnel through a thin side moving across a settled fold within one step', async () => {
    const { step, place, physics, point } = await stage();
    const r = place(i => v(0, 0.06, (i - 5) * T.segment));
    const panel = physics.addStaticBox(v(-0.092, 0.12, 0), v(0.006, 0.17, 0.8), null, 'metal');
    step(120);
    expect(r.restAt).toBeGreaterThan(0);
    panel.setTranslation(v(0.063, 0.12, 0));
    step(1, 120);
    expect(r.restAt).toBe(-1);
    expect(point(r, 5).x).toBeGreaterThan(0.063 + T.radius);
    expect(r.alive).toBe(true);
  });

  it('moves a sleeping fold away from the loaded side of a boot and settles again', async () => {
    const { step, place, field, point } = await stage();
    const r = place(i => v(0, 0.06, (i - 5) * T.segment));
    step(100);
    expect(field.press(0.025, 0.25, 0)).toBe(0);
    expect(r.restAt).toBeGreaterThan(0);
    expect(field.press(0.025, 0, 0)).toBe(1);
    expect(r.restAt).toBe(-1);
    step(3);
    expect(point(r, 5).x).toBeLessThan(-0.018);
    step(115);
    expect(r.restAt).toBeGreaterThan(0);
  });

  it('spends a finite dose across repeated hard landings, even after a camera round trip', async () => {
    const { ctx, step, place, camera, blood, field } = await stage();
    const wet = { motion: {}, id: () => 7, impression: vi.fn(), anchor: vi.fn() };
    const rub = vi.fn();
    Object.assign(blood, { contacts: wet });
    Object.assign(ctx.render, { decals: { rub } });
    const r = place(i => v(0, 0.58, (i - 5) * T.segment));
    for (let j = 0; j < 5; j++) {
      if (j === 3) {
        camera.position.set(31, 0, 0);
        step();
        expect(r.contact?.active).toBe(false);
        camera.position.setScalar(0);
      }
      r.restAt = -1;
      r.still = 0;
      for (let i = 0; i < T.points; i++) r.x[3 * i + 1] = 0.58;
      r.px.set(r.x);
      step(32);
    }
    expect(wet.impression).toHaveBeenCalledTimes(3);
    expect(rub).toHaveBeenCalledTimes(3);
    expect(wet.impression.mock.calls.every(call => call[6] === 0.15)).toBe(true);
    field.clear();
    place(i => v(0, 0.58, (i - 5) * T.segment));
    step(32);
    expect(wet.impression).toHaveBeenCalledTimes(4);
  });

  it('uses the saved response with the individual switch off', async () => {
    const { step, hang } = await stage(false);
    const { r } = hang();
    step(4);
    expect(r.other).toBeNull();
    expect(r.contact).toBeUndefined();
    expect(r.looped).toBe(false);
  });
});

/** Largest turn in one direction on the floor. A long S can have lots of
 * small bends without ever turning back around to form an eye. */
function sweep(r: Rope): number {
  let last = 0,
    turn = 0,
    lo = 0,
    hi = 0;
  for (let i = 3; i < r.x.length; i += 3) {
    const a = Math.atan2(r.x[i + 2]! - r.x[i - 1]!, r.x[i]! - r.x[i - 3]!);
    if (i > 3) turn += Math.atan2(Math.sin(a - last), Math.cos(a - last));
    last = a;
    lo = Math.min(lo, turn);
    hi = Math.max(hi, turn);
  }
  return ((hi - lo) * 180) / Math.PI;
}

describe('slack and tension in a strand', () => {
  it.each([30, 60, 120])('forms distinct curves and goes to sleep after a loose or paid-out landing at %i Hz', async hz => {
    const { field, pool, point, step } = await stage();
    for (let j = 0; j < 9; j++) {
      field.spill(
        v(j - 4, 0.56 + 0.07 * (j % 3), -0.3),
        v(0, 0.28, 1.6),
        0.84,
        j + 1,
        j % 2 ? { coilRadius: 0.035, payOut: 0.22 } : undefined,
      );
    }
    step(hz * 3, hz);
    const alive = pool.filter(r => r.alive);
    const turns = alive.map(sweep);
    const extent = alive.map(r => point(r, 0).distanceTo(point(r, T.points - 1)) / (r.segment * (T.points - 1)));
    if (process.env.LOG)
      console.log(
        'CURVE',
        hz,
        turns.map(Math.round).join(','),
        extent.map(t => Math.round(100 * t)).join(','),
        alive.filter(r => r.restAt > 0).length,
      );
    expect(alive.length).toBe(9);
    expect(turns.filter(a => a > 270).length).toBeGreaterThanOrEqual(7);
    expect(Math.max(...extent) - Math.min(...extent)).toBeGreaterThan(0.09);
    for (const r of alive) {
      expect(r.restAt).toBeGreaterThanOrEqual(0);
      for (let j = 0; j < T.points; j++) {
        const center = point(r, j);
        expect(center.y).toBeGreaterThan(0);
        // Leave room between the inner and outer turns.
        for (let k = 0; k < j - 2; k++) expect(center.distanceTo(point(r, k))).toBeGreaterThan(T.radius * r.thick * 1.72);
      }
    }
    const settled = alive.map(r => r.x.slice());
    step(hz, hz);
    for (let j = 0; j < alive.length; j++) expect(alive[j]!.x).toEqual(settled[j]);
  });

  it('pays out of a moving torso, wraps around the thighs and releases both seats when dropped', async () => {
    const { field, scene, pool, step, point } = await stage();
    const c = new TestDummy(rigFor(archetypeById('trooper')));
    scene.add(c.root);
    c.root.updateMatrixWorld(true);
    const spine = c.bones[H.spine]!;
    const left = spine.worldToLocal(v(-0.052, 1.075, 0.1));
    const right = spine.worldToLocal(v(0.056, 1.063, 0.1));
    const attach = () => field.hang(spine, left, c.root, 1, right, { character: c });
    attach();
    const r = pool[0]!;
    expect(r.segment).toBeLessThan(0.5 * r.targetSegment);
    for (let i = 0; i < 72; i++) {
      const previous = r.segment;
      c.root.position.x += 0.006;
      c.root.rotation.y += 0.008;
      c.root.updateMatrixWorld(true);
      step();
      expect(r.segment).toBeGreaterThanOrEqual(previous);
      if (i > 15) expect(r.segment).toBeCloseTo(r.targetSegment, 6);
      expect(point(r, 0).distanceTo(spine.localToWorld(left.clone()))).toBeLessThan(1e-4);
      expect(point(r, T.points - 1).distanceTo(spine.localToWorld(right.clone()))).toBeLessThan(1e-4);
      if (i > 18)
        for (const b of [H.thighL, H.thighR]) {
          const hit = c.rig.bones[b]!.hit!;
          const from = v().fromArray(hit.from).applyMatrix4(c.bones[b]!.matrixWorld);
          const leg = v().fromArray(hit.to).applyMatrix4(c.bones[b]!.matrixWorld).sub(from);
          for (let j = 2; j < T.points - 2; j++) {
            const delta = point(r, j).sub(from);
            delta.addScaledVector(leg, -Math.max(0, Math.min(1, delta.dot(leg) / leg.lengthSq())));
            expect(delta.length()).toBeGreaterThan(hit.radius + T.radius * 0.74);
          }
        }
    }
    expect(field.drop(c.root)).toBe(1);
    expect(r.character).toBeUndefined();
    expect(r.looped).toBe(false);
    expect(r.target).toBeNull();
    step(120);
    expect(point(r, 0).y).toBeLessThan(0.17);
    field.clear();
    attach();
    expect(r.character).toBe(c);
    field.clear();
    expect(r.character).toBeUndefined();
    field.spill(v(0, 0.57, 0), v());
    expect(r.looped).toBe(false);
    expect(r.segment).toBe(T.segment);
    expect(r.character).toBeUndefined();
  });

  it('lets the hanging tip unfurl under gravity without a launch on the first solve', async () => {
    const { field, scene, step, pool, point } = await stage();
    const anchor = new Object3D();
    scene.add(anchor);
    anchor.position.set(0, 1.5, 0);
    field.hang(anchor, v(), anchor, 0.94);
    const r = pool[0]!;
    const tip = point(r, T.points - 1);
    const initial = tip.y;
    let fastest = 0;
    for (let f = 0; f < 60; f++) {
      step();
      const next = point(r, T.points - 1);
      fastest = Math.max(fastest, tip.distanceTo(next) * 60);
      tip.copy(next);
      expect(point(r, 0).distanceTo(anchor.position)).toBeLessThan(1e-5);
    }
    expect(fastest).toBeLessThan(3);
    expect(tip.y).toBeLessThan(initial - 0.1);
  });
});
