import { Bone, MeshStandardMaterial, PerspectiveCamera, Quaternion, Vector3, type Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Physics, groups } from '../physics/Physics';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { BloodField } from './blood';
import { recordPanel } from './panelMotion';
import type { SurfaceBloodField } from './surfaceBlood';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const up = v(0, 1), axis = v(1);
const person = () => ({ bones: Array.from({ length: 17 }, () => new Bone()) } as unknown as CharacterInstance);
async function stage(ground = true) {
  const physics = await Physics.create();
  const { R, world } = physics;
  const floor = ground ? physics.addStaticBox(v(0, -0.1), v(6, 0.1, 4), null, 'concrete') : null;
  floor?.setFriction(0);
  const time = { elapsed: 0 };
  const decals = new Decals({ apply: (m: MeshStandardMaterial) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const paint = vi.spyOn(decals, 'rub');
  const ctx = { time, render: { decals, camera: new PerspectiveCamera() }, physics, player: { position: v() } } as unknown as Ctx;
  const blood = new BloodField(ctx);
  const wet = blood.contacts!;
  function advance() {
    time.elapsed += 1 / 60;
    physics.step(1 / 60);
    wet.update();
    decals.update(time.elapsed, null as unknown as Texture, ctx.render.camera);
  }
  function slider(x = 0, width = 0.17) {
    const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, 0.098, 0).lockRotations());
    const c = world.createCollider(R.ColliderDesc.cuboid(width, 0.1, 0.17).setFriction(0)
      .setCollisionGroups(groups(CG.Debris, CG.World | CG.Debris)), b);
    return { b, c };
  }
  return { physics, time, world, R, decals, paint, advance, ctx, floor, wet, blood, slider };
}

describe('moving wet surfaces', () => {
  it('lifts from the interior of a real loaded contact polygon, stays still with it, then slides a finite distance', async () => {
    const { wet, world, advance, slider, paint, decals } = await stage();
    const { b, c } = slider(0, 0.33);
    const stats = wet.motion!.stats;
    wet.source(0.05, 0, 0.04, 0.092);
    const rng = vi.spyOn(Math, 'random');
    try {
      for (let i = 0; i < 10; i++) advance();
      expect(stats.lifts).toBe(1);
      expect(stats.presses).toBe(0);
      expect(paint.mock.calls[0]![6]).toMatchObject({ collider: c });
      const slot = decals.base('mark') * 16;
      const arr = decals.mesh.instanceMatrix.array;
      const initial = arr[slot + 12]!;
      b.setLinvel(v(1.75), true);
      for (let i = 0; i < 65; i++) advance();
      expect(stats.lifts).toBe(1);
      expect(stats.presses).toBeGreaterThan(1);
      expect(stats.presses).toBeLessThan(10);
      expect(stats.slides).toBeGreaterThan(0);
      expect(arr[slot + 12]! - initial).toBeCloseTo(b.translation().x, 3);
      expect(b.linvel().x).toBeCloseTo(1.75);
      expect(stats.carried).toBeLessThan(stats.spent);
      expect(rng).not.toHaveBeenCalled();
      world.removeRigidBody(b);
      advance();
      expect(arr[slot + 15]).toBe(0);
    } finally { rng.mockRestore(); world.free(); }
  });

  it('passes a finite dose between moving faces and onto a glove without recharging on co-motion', async () => {
    const { wet, world, advance, slider } = await stage(false);
    world.gravity = v();
    const left = slider(-0.165), right = slider(0.165);
    const dose = { remaining: 0.48 };
    wet.sheet(57, v(0.005, 0.098), axis, 0.125, 0.48, left.c, dose);
    for (let i = 0; i < 6; i++) {
      left.b.setTranslation(v(-0.165, 0.098, i * 0.09), true);
      right.b.setTranslation(v(0.165, 0.098, i * 0.09), true);
      left.b.setLinvel(v(1), true);
      right.b.setLinvel(v(-1), true);
      advance();
    }
    expect(wet.motion!.stats.lifts).toBe(1);
    expect(dose.remaining).toBe(0);
    const painter = { paintContact: vi.fn() } as unknown as SurfaceBloodField;
    const pos = v().copy(right.c.translation()).add(v(-0.17));
    wet.touch(person(), H.handL, pos, axis, right.c, painter);
    expect(wet.pickups).toBe(0);
    wet.touch(person(), H.handL, pos, v(-1), right.c, painter);
    wet.touch(person(), H.handR, pos, v(-1), right.c, painter);
    expect(wet.pickups).toBe(1);
    expect(painter.paintContact).toHaveBeenCalledTimes(1);
    world.free();
  });

  it('binds the picture to the rendered pose through sleep and wake and releases the reused slot', async () => {
    const { wet, world, advance, slider, decals } = await stage();
    const { b, c } = slider();
    const shown = v(-0.24, 0.1);
    wet.bind(c, shown, new Quaternion());
    wet.source(0, 0, 0, 0.38);
    for (let i = 0; i < 5; i++) advance();
    const base = decals.base('mark') * 16;
    const arr = decals.mesh.instanceMatrix.array;
    expect(arr[base + 12]).toBeCloseTo(shown.x, 2);
    const piece = {};
    wet.park(piece, c);
    world.removeRigidBody(b);
    advance();
    expect(arr[base + 15]).toBe(1);
    const next = slider(1);
    wet.release(piece, next.c);
    advance();
    expect(arr[base + 12]).toBeCloseTo(1, 2);
    wet.park(piece, next.c);
    world.removeRigidBody(next.b);
    wet.release(piece);
    advance();
    expect(arr[base + 15]).toBe(0);
    world.free();
  });

  it('shares primary pickup with boots and cannot refill from a spent spot', async () => {
    const { world, wet, floor } = await stage();
    wet.source(0, 0, 0, 0.15);
    const first = wet.sole({}, 0, 0, 0, 0);
    expect(first).toBeGreaterThan(0.3);
    expect(wet.sole({}, 0, 0, 0, 0)).toBe(0);
    const painter = { paintContact: vi.fn() } as unknown as SurfaceBloodField;
    wet.touch(person(), H.handL, v(), up, floor, painter);
    expect(wet.pickups).toBe(0);
    world.free();
  });

  it('ignores sensors, unloaded crossings, distant contacts and a disabled comparison', async () => {
    const { wet, world, advance, slider, paint, ctx } = await stage();
    const { c } = slider();
    c.setSensor(true);
    slider(5);
    wet.source(0, 0, 0, 0.32);
    for (let i = 0; i < 5; i++) advance();
    expect(paint).not.toHaveBeenCalled();
    c.setSensor(false);
    ctx.player.position.x = 22;
    for (let i = 0; i < 5; i++) advance();
    expect(paint).not.toHaveBeenCalled();
    const before = Gore6.transfer;
    try {
      Gore6.transfer = false;
      const disabled = new BloodField(ctx).contacts!;
      expect(disabled.motion).toBeNull();
      const dose = { remaining: 0.21 };
      disabled.sheet(1, v(), up, 0.12, 0.21, null, dose);
      expect(disabled.boot({}, 0, 0, 0)).toBe(2);
      expect(dose.remaining).toBe(0);
      disabled.sheet(1, v(), up, 0.12, 0.21, null, dose);
      expect(disabled.boot({}, 0, 0, 0)).toBe(0);
      disabled.source(0, 0, 0, 0.5);
      disabled.update();
      expect(paint).not.toHaveBeenCalled();
    } finally { Gore6.transfer = before; world.free(); }
  });

  it('a moving, growing sheet shares its exact inventory with hands and boots and cannot be claimed twice', async () => {
    const { wet, physics, world, advance } = await stage();
    const panel = physics.addStaticBox(v(0, 1, -0.05), v(1, 1, 0.05), null, 'metal');
    const dose = { remaining: 0.26 };
    const painter = { paintContact: vi.fn() } as unknown as SurfaceBloodField;
    wet.sheet(1, v(0, 1), v(0, 0, 1), 0.15, 0.26, panel, dose);
    panel.setTranslation(v(1, 1, 0));
    panel.setRotation(new Quaternion().setFromAxisAngle(up, Math.PI / 2));
    advance();
    wet.touch(person(), H.handL, v(0, 1), v(0, 0, 1), panel, painter);
    expect(wet.pickups).toBe(0);
    wet.touch(person(), H.handL, v(1.05, 1), axis, panel, painter);
    expect(wet.pickups).toBe(1);
    expect(dose.remaining).toBe(0);
    for (let i = 0; i < 4; i++) wet.sheet(1, v(1.05, 1), axis, 0.2, 0.26, panel, dose);
    wet.touch(person(), H.handL, v(1.05, 1), axis, panel, painter);
    expect(wet.pickups).toBe(1);
    dose.remaining = 0.19;
    wet.sheet(1, v(1.05, 1.3), axis, 0.21, 0.19, panel, dose);
    panel.setRotation(new Quaternion().setFromAxisAngle(axis, -Math.PI / 2));
    advance();
    expect(wet.boot({}, 1, 1.05, -0.3)).toBe(2);
    expect(wet.boot({}, 1, 1.05, -0.3)).toBe(0);
    expect(dose.remaining).toBe(0);
    world.free();
  });

  it('sweeps the bottom edge through a spot, deposits along an arc and tests wood and floor at every contact', async () => {
    for (const mode of ['touch', 'hole', 'raised', 'void']) {
      const { wet, physics, world, ctx, time, decals } = await stage(mode !== 'void');
      const p = v(0, mode === 'raised' ? 0.14 : 0);
      const panel = physics.addStaticBox(v(0.6, 1), v(0.6, 1, 0.04), null, 'metal');
      wet.source(0.98, 0, -0.15, 0.16);
      const open = (angle: number) => {
        time.elapsed += 1 / 60;
        const r = new Quaternion().setFromAxisAngle(up, angle);
        panel.setRotation(r);
        panel.setTranslation(v(0.6, 1).applyQuaternion(r).add(p));
        recordPanel(ctx, panel, p, angle - 0.075, angle, 1.2, 2, 0.08, () => mode !== 'hole');
        physics.step(1 / 60);
        wet.update();
      };
      for (let i = 1; i < 21; i++) open(i * 0.075);
      const stats = wet.motion!.stats;
      const stamps = stats.panels;
      for (let i = 0; i < 5; i++) {
        time.elapsed += 1 / 60;
        wet.update();
      }
      expect(stats.panels).toBe(stamps);
      if (mode === 'touch') {
        expect(stats.lifts).toBe(1);
        expect(stats.presses).toBeGreaterThan(1);
        expect(stats.panels).toBe(stats.lifts + stats.presses);
        expect(decals.live('mark')).toBe(1);
        expect(decals.live('blood')).toBeGreaterThan(1);
      } else expect(stats.panels).toBe(0);
      world.free();
    }
  });
});
