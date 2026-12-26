import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { createHeadlessGame } from '../player/testkit/headless';
import { Debris, DebrisTuning } from './debris';

describe('resting debris', () => {
  it('all comes down once its floor has gone, however much of it there is', async () => {
    const { ctx } = await createHeadlessGame(() => {});
    const world = { lostFloors: 0 };
    const debris = new Debris({ ...ctx, physics: ctx.physics, world } as unknown as Ctx, () => new THREE.MeshBasicMaterial());
    const all = DebrisTuning.maxBodies + 30;
    for (let i = 0; i < all; i++) {
      debris.hang('concrete', new THREE.Vector3((i % 12) * 2, 6, Math.floor(i / 12) * 2), new THREE.Quaternion(), new THREE.Vector3(0.3, 0.02, 0.3));
    }
    expect(debris.pieces).toBe(all);
    world.lostFloors = 1;
    for (let i = 0; i < 60 * 8; i++) { debris.update(1 / 60); ctx.physics.step(1 / 60); }
    const high = (debris as unknown as { all: { alive: boolean; p: THREE.Vector3 }[] }).all.filter(c => c.alive && c.p.y > 5);
    expect(high).toEqual([]);
    debris.dispose();
  });
});
