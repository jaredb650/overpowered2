/** Co-op: a SAM with the Delayed fuse lodged in a jet rides that jet on a watcher's screen too (`lodgeCosmeticFuse`). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { MissileTarget } from '../core/gameplay';
import type { Combat } from './Combat';
import type { Projectile } from './Projectiles';
import { QUIVER_MODS, WARHEAD } from './quiverMods';
import { COSMETIC_AIR_CATCH, createQuiverState, lodgeCosmeticFuse, QPHASE, stepLodgedFuse } from './quiverRounds';

function jet(x: number, y: number, z: number): MissileTarget & { center: THREE.Vector3; alive: boolean; airborne: boolean } {
  return { center: new THREE.Vector3(x, y, z), alive: true, airborne: true };
}

function rig(hulls: MissileTarget[]): Ctx {
  return {
    enemies: {
      alive: [],
      vehicles: { paintable(out: MissileTarget[]) { for (const h of hulls) out.push(h); return hulls.length; } },
    },
  } as unknown as Ctx;
}

function copy(sam: boolean): Projectile {
  const quiver = createQuiverState();
  quiver.active = true;
  quiver.round.warhead = WARHEAD.fuse;
  quiver.round.sam = sam;
  quiver.lastDir.set(0, 0, -1);
  return {
    cosmetic: true, tag: 7, quiver, target: null, resting: false, life: 5, trail: 'smoke',
    position: new THREE.Vector3(0, 40, -30), velocity: new THREE.Vector3(0, 0, -60), size: 1,
  } as unknown as Projectile;
}

const NO_COMBAT = {} as Combat;

describe('SAM Delayed fuse on a watcher', () => {
  it("rides the jet it lodged in on the shooter's screen instead of hanging where the message put it", () => {
    const a = jet(0, 40, -32);
    const ctx = rig([jet(200, 40, 0), a]);
    const p = copy(true);
    const at = new THREE.Vector3(1, 40.5, -30);
    expect(lodgeCosmeticFuse(ctx, p, at, new THREE.Vector3(0, 0, -1), 0, -1)).toBe(true);
    expect(p.quiver.phase).toBe(QPHASE.lodged);
    expect(p.quiver.lodgeTarget).toBe(a);
    expect(p.position.distanceTo(a.center)).toBeLessThanOrEqual(QUIVER_MODS.fuse.airLodgeDist + 1e-6);
    const offset = p.position.clone().sub(a.center);
    // The jet flies on 60 m: the burning copy goes with it.
    a.center.add(new THREE.Vector3(60, 2, -10));
    stepLodgedFuse(ctx, NO_COMBAT, p, 1 / 60);
    expect(p.position.clone().sub(a.center).distanceTo(offset)).toBeLessThan(1e-6);
  });

  it('a SAM with no aircraft near the point, and a non-SAM fuse beside one, stay at the world point', () => {
    const at = new THREE.Vector3(0, 40, -30);
    const far = copy(true);
    lodgeCosmeticFuse(rig([jet(0, 40, -30 - COSMETIC_AIR_CATCH - 5)]), far, at, new THREE.Vector3(0, 0, -1), 0, -1);
    expect(far.quiver.lodgeTarget).toBeNull();
    expect(far.position.equals(at)).toBe(true);
    const plain = copy(false);
    lodgeCosmeticFuse(rig([jet(0, 40, -31)]), plain, at, new THREE.Vector3(0, 0, -1), 0, -1);
    expect(plain.quiver.lodgeTarget).toBeNull();
    expect(plain.position.equals(at)).toBe(true);
  });

  it('a downed jet is not taken', () => {
    const dead = jet(0, 40, -31);
    dead.alive = false;
    const p = copy(true);
    lodgeCosmeticFuse(rig([dead]), p, new THREE.Vector3(0, 40, -30), new THREE.Vector3(0, 0, -1), 0, -1);
    expect(p.quiver.lodgeTarget).toBeNull();
  });
});
