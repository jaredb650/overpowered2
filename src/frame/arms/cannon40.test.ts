import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { FRAME } from '../data';
import { Cannon40ArmGun } from './cannon40';
import type { ArmUpdateContext } from './types';

function run(fps: number, heldSeconds: number): { fired: number; spent: number } {
  let fired = 0;
  const noop = () => {};
  const ctx = { audio: { play: noop }, camera: { addTrauma: noop, kick: noop }, fx: { muzzleFlash: noop, shellCasing: noop, smoke: noop } } as unknown as Ctx;
  const gun = new Cannon40ArmGun(ctx);
  const u = {
    ctx,
    arm: { muzzle: (v: THREE.Vector3) => v.set(0, 2, 0), bore: (v: THREE.Vector3) => v.set(0, 0, -1), recoil: noop },
    sight: { range: 50, point: new THREE.Vector3(0, 2, -50) },
    rounds: { fire: () => { fired++; } },
    recoilMult: 1, reloadPressed: false, cyclePressed: false,
  } as unknown as ArmUpdateContext;
  for (let i = 0; i < Math.round(2 * fps); i++) {
    Object.assign(u, { pressed: i === 0, held: i / fps < heldSeconds });
    gun.update(1 / fps, u);
  }
  return { fired, spent: FRAME.cannon.magazine - gun.clock.mag.ammo };
}

describe('40 mm autocannon trigger', () => {
  it.each([30, 60, 144])('fires one shell for one click at %i fps', fps => {
    expect(run(fps, 0.1)).toEqual({ fired: 1, spent: 1 });
  });

  it('keeps firing while held', () => {
    expect(run(60, 1).fired).toBe(4);
  });
});
