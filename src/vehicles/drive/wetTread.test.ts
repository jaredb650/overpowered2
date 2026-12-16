import { MeshStandardMaterial, Object3D, PerspectiveCamera, Scene, Vector3, type Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { BloodField } from '../../gore/blood';
import { Physics } from '../../physics/Physics';
import { Decals } from '../../render/Decals';
import type { MaterialPatcher } from '../../render/materials/patch';
import type { BakedSet } from '../../render/materials/TextureBaker';
import { DRIVE_VEHICLES } from './data';
import { createPhysicsState } from './physics';
import { TireTransfer } from './tireTransfer';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
async function setup() {
  const physics = await Physics.create();
  physics.addStaticBox(v(0, -0.2), v(4, 0.2, 14), null, 'concrete');
  physics.flushQueries();
  const camera = new PerspectiveCamera(), scene = new Scene();
  const decals = new Decals({ apply: (m: MeshStandardMaterial) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const rub = decals.rub.bind(decals);
  const prints: Vector3[] = [];
  const mark = vi.spyOn(decals, 'rub').mockImplementation((p, n, along, length, width, ink, support, broken) => {
    if (!support) prints.push(p.clone());
    rub(p, n, along, length, width, ink, support, broken);
  });
  const time = { elapsed: 0 };
  const ctx = { time, physics, render: { decals, camera } } as unknown as Ctx;
  const blood = new BloodField(ctx);
  const wet = blood.contacts!;
  const stats = wet.motion!.stats;
  Object.assign(ctx, { gore: { wetAt: blood.wetAt.bind(blood) } });
  const a = new Object3D(), b = new Object3D();
  scene.add(a, b);
  const roller = (object: Object3D, x: number) => {
    object.position.set(x, 0.58, 0);
    return object;
  };
  const tires = new TireTransfer(DRIVE_VEHICLES.jackal, { wheelsRear: [roller(a, 1), roller(b, -1)] });
  const state = createPhysicsState(v(), 0);
  state.grounded = true;
  function advance(z: number, angle = z / 0.58) {
    time.elapsed += 1 / 30;
    state.position.z = z;
    state.wheelSpin = angle;
    a.rotation.x = angle;
    a.position.z = z;
    scene.updateMatrixWorld();
    tires.update(ctx, state);
    decals.update(time.elapsed, null as unknown as Texture, camera);
  }
  return { physics, blood, wet, stats, mark, a, state, advance, decals, prints };
}

describe('finite tire sectors', () => {
  it('coats one rotating wheel from a sheet and prints again on its next turn, leaving a transferable tread', async () => {
    const { physics, wet, stats, mark, a, advance, decals, prints } = await setup();
    const dose = { remaining: 0.6 };
    wet.sheet(44, v(1), v(0, 1), 0.23, 0.6, null, dose);
    const rng = vi.spyOn(Math, 'random');
    try {
      for (let i = -5; i <= 3; i++) advance(i * 0.16);
      expect(dose.remaining).toBeLessThan(0.2);
      expect(mark.mock.calls[0]![6]).toBe(a);
      const h = decals.base('mark') * 16 + 13;
      const y = decals.mesh.instanceMatrix.array[h]!;
      const first = stats.tracks;
      for (let i = 4; i <= 14; i++) advance(i * 0.16);
      expect(decals.mesh.instanceMatrix.array[h]!).toBeGreaterThan(y + 0.4);
      expect(stats.tracks).toEqual(first);
      for (let i = 15; i < 30; i++) advance(i * 0.16);
      expect(stats.tracks).toBeGreaterThan(first);
      expect(stats.carried).toBeLessThan(stats.spent);
      expect(prints.every(p => p.x > 0.8)).toBe(true);
      const boot = prints.find(p => p.z > 3)!;
      expect(wet.boot({}, boot.x, 0, boot.z)).toBeGreaterThan(0);
      expect(rng).not.toHaveBeenCalled();
    } finally { rng.mockRestore(); physics.world.free(); }
  });

  it('prints while locked, stops on jumps or reset, and never mints another dose from the same empty patch', async () => {
    for (const mode of ['locked', 'jump', 'clear', 'warp']) {
      const { physics, stats, wet, mark, advance, state } = await setup();
      const dose = { remaining: 0.28 };
      wet.sheet(44, v(1), v(0, 1), 0.18, 0.28, null, dose);
      advance(-0.32, 0);
      advance(0, 0);
      expect(dose.remaining).toBe(0);
      if (mode === 'jump') state.grounded = false;
      if (mode === 'clear') wet.clear();
      advance(mode === 'warp' ? 6 : 0.4, 0);
      state.grounded = true;
      for (let i = 1; i < 25; i++) advance(0.4 + i * 0.16, 0);
      expect(stats.tracks > 0).toBe(mode === 'locked');
      if (mode === 'locked') {
        expect(stats.tracks).toBeLessThan(10);
        expect(mark.mock.calls.at(-1)![7]).toBe(true);
      }
      physics.world.free();
    }
  });
});
