import { Object3D, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, RayHit } from '../../core/contracts';
import { DRIVE_VEHICLES } from './data';
import { createPhysicsState } from './physics';
import { TireTransfer } from './tireTransfer';
import type { DriveVehicleId } from './types';

function run(id: DriveVehicleId = 'jackal') {
  const wheelsRear = [-1, 1].flatMap(x => [-1, -1.5].map(z => {
    const w = new Object3D();
    w.position.set(x, 0.4, z);
    return w;
  }));
  const tires = new TireTransfer(DRIVE_VEHICLES[id], { wheelsRear });
  const state = createPhysicsState(new Vector3(), 0);
  state.grounded = true;
  const tireMark = vi.fn(), disturbPool = vi.fn();
  const wetAt = vi.fn((x: number, _y: number, z: number) => x > 0 && z >= -1.5 && z < -1.05);
  const raycastInto = vi.fn((p: Vector3, _d: Vector3, _len: number, _mask: number, hit: RayHit) => {
    hit.point.set(p.x, 0, p.z);
    hit.normal.set(0, 1, 0);
    return true;
  });
  const ctx = {
    time: { elapsed: 0 }, gore: { wetAt }, physics: { raycastInto },
    render: { camera: { position: new Vector3() }, decals: { tireMark, disturbPool } },
  } as unknown as Ctx;
  const advance = (z: number) => {
    (ctx.time as { elapsed: number }).elapsed += 0.05;
    state.position.z = z;
    tires.update(ctx, state);
  };
  return { advance, tireMark, disturbPool, raycastInto, wetAt, state };
}

describe('road contact', () => {
  it('picks up at the rearmost wheel and fades with distance only on the side that got wet', () => {
    const { advance, tireMark, disturbPool, raycastInto } = run();
    for (let i = 0; i < 28; i++) advance(i * 0.25);
    expect(disturbPool).toHaveBeenCalledTimes(2);
    expect(disturbPool.mock.calls[0]![0]).toBe(1);
    const calls = tireMark.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(5);
    expect(calls.length).toBeLessThanOrEqual(6);
    expect(calls[0]![5]).toBe(0);
    expect(calls.at(-1)![5]).toBeGreaterThan(0.75);
    expect(raycastInto).toHaveBeenCalledTimes(calls.length + 2);
  });

  it('drops carry at a gap, jump, teleport and height change', () => {
    for (const interruption of ['gap', 'air', 'warp', 'step']) {
      const { advance, tireMark, raycastInto, state } = run();
      advance(0);
      advance(0.4);
      if (interruption === 'gap') raycastInto.mockReturnValueOnce(false);
      if (interruption === 'air') state.grounded = false;
      if (interruption === 'step') state.groundY = 0.36;
      advance(interruption === 'warp' ? 7 : 1.2);
      state.grounded = true;
      state.groundY = 0;
      advance(1.9);
      advance(2.6);
      expect(tireMark).not.toHaveBeenCalled();
    }
  });

  it('does no ray tests on dry ground and never samples aircraft or hover vehicles', () => {
    for (const id of ['jackal', 'aegis', 'viper', 'kestrel'] as const) {
      const { advance, wetAt, raycastInto } = run(id);
      wetAt.mockReturnValue(false);
      for (let i = 0; i < 20; i++) advance(i * 0.5);
      expect(raycastInto).not.toHaveBeenCalled();
      if (id === 'kestrel' || id === 'viper') expect(wetAt).not.toHaveBeenCalled();
      else expect(wetAt).toHaveBeenCalled();
    }
  });
});
