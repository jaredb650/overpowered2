/**
 * Chest-through hole gore (`chestHole.ts`): verifies 17 cm round see-through bore (~13.2 cm clear daylight) directly
 * through `HB.chest` (entry along axis, exit along reverse axis, `cleanBores(true)`, without touching `BreakGore.tunnel`),
 * rear `spurt` jets + gibs, per-end `bleed('back' | 'front')` tier-3 `surfaceBlood` emitters, and the live bore ray query.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { ChestHoleTuning, clearLobeRadius } from './chestHole';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';

const rig = humanoidRig('test');
const scene = new THREE.Scene();
let physics: Physics;
let ctx: Ctx;
let gore: Gore;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

type Bored = { bone: number; from: THREE.Vector3; dir: THREE.Vector3; radius: number; depth: number; ragged: number };
type Man = TestDummy & CharacterInstance & { bored: Bored[]; cleanFlag: boolean; helmet: THREE.Mesh };

function man(x: number): Man {
  const c = new TestDummy(rig) as unknown as Man;
  c.root.position.set(x, 0, 0);
  scene.add(c.root);
  c.bored = [];
  c.cleanFlag = false;
  c.cleanBores = on => { c.cleanFlag = on; };
  c.boreThrough = (bone, from, dir, radius, _char, depth, ragged) => {
    c.bored.push({ bone, from: from.clone(), dir: dir.clone(), radius, depth: depth ?? 1, ragged: ragged ?? 0.6 });
    return true;
  };
  c.helmet = new THREE.Mesh(new THREE.SphereGeometry(0.12), new THREE.MeshBasicMaterial());
  c.bones[B.head]!.add(c.helmet);
  (c as unknown as { shedHeadgear(out: THREE.Object3D[]): number }).shedHeadgear = out => {
    out.length = 0;
    if (c.helmet.visible) { c.helmet.visible = false; out.push(c.helmet); }
    return out.length;
  };
  c.root.updateMatrixWorld(true);
  return c;
}

function sternumOf(c: Man): { entry: THREE.Vector3; dir: THREE.Vector3 } {
  const chest = c.bones[B.chest]!;
  chest.updateWorldMatrix(true, false);
  const entry = v(0, 0.06, 0.14).applyMatrix4(chest.matrixWorld);
  const dir = v(0, 0, -1).transformDirection(chest.matrixWorld).normalize();
  return { entry, dir };
}

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  (ctx as unknown as { gore: Gore }).gore = gore;
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

describe('ChestHoleGore', () => {
  it('punches a 17 cm round bore (~13.2 cm daylight) directly on HB.chest with cleanBores(true) and without calling breaks.tunnel', () => {
    const c = man(0);
    const { entry, dir } = sternumOf(c);
    const tunnelsBefore = gore.breaks.made.tunnels;
    const spurtsBefore = gore.chestHole.made.spurts;
    const gibsBefore = gore.chestHole.made.gibs;

    const hole = gore.chestHole.punch(c, entry, dir);
    expect(hole).not.toBeNull();
    // Does not touch BreakGore.tunnel (head tunnel code stays untouched) and leaves headgear on.
    expect(gore.breaks.made.tunnels).toBe(tunnelsBefore);
    expect(c.helmet.visible).toBe(true);
    expect(c.cleanFlag).toBe(true);

    // Two direct bores on HB.chest: entry along axis, exit along reverse axis.
    expect(c.bored.length).toBe(2);
    const scale = rig.height / 1.85;
    for (const b of c.bored) {
      expect(b.bone).toBe(B.chest);
      expect(b.radius).toBeCloseTo(ChestHoleTuning.radius * scale, 5);
      expect(b.depth).toBeCloseTo(ChestHoleTuning.depth, 4);
      expect(b.ragged).toBeCloseTo(ChestHoleTuning.ragged, 4);
    }
    expect(c.bored[0]!.dir.dot(dir)).toBeGreaterThan(0.99);
    expect(c.bored[1]!.dir.dot(dir)).toBeLessThan(-0.99);

    // Tuning & clear daylight diameter: radius 0.085, twinOffset 0, depth 1.5, ragged 0.6 -> ~13.2 cm daylight (>= 13 cm).
    expect(ChestHoleTuning.radius).toBe(0.085);
    expect(ChestHoleTuning.twinOffset).toBe(0);
    expect(ChestHoleTuning.depth).toBe(1.5);
    expect(ChestHoleTuning.ragged).toBe(0.6);
    const clearDia = clearLobeRadius(ChestHoleTuning.radius, ChestHoleTuning.depth) * 2;
    expect(clearDia).toBeGreaterThanOrEqual(0.13);
    expect(clearDia).toBeCloseTo(0.13175, 4);
    expect(hole!.clearWidth).toBeCloseTo(hole!.clearHeight, 5);
    expect(hole!.clearWidth).toBeCloseTo(clearDia * scale, 4);

    // 2 rear blood spurts and 8 gibs (5 meat + 3 boneSliver) blown out of his back.
    expect(gore.chestHole.made.spurts - spurtsBefore).toBe(2);
    expect(gore.spurts.pumping).toBeGreaterThanOrEqual(1);
    expect(gore.chestHole.made.gibs - gibsBefore).toBe(8);
  });

  it('bleeds back at DEEP and front at CLEAR with tier-3 surfaceBlood emitters on each lower lip', () => {
    const c = man(3);
    const { entry, dir } = sternumOf(c);
    const hole = gore.chestHole.punch(c, entry, dir);
    expect(hole).not.toBeNull();
    expect(hole!.bleedingBack).toBe(false);
    expect(hole!.bleedingFront).toBe(false);
    expect(hole!.bleeding).toBe(false);

    const spy = vi.spyOn(gore.surfaceBlood, 'bleedWound');
    expect(gore.chestHole.bleed(c, 'back')).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    const backCall = spy.mock.calls[0]![1];
    expect(backCall.tier).toBe(3);
    expect(backCall.withSpurt).toBe(false);
    expect(backCall.duration).toBe(18);
    expect(backCall.soak).toBe(0.45);
    expect(backCall.soakMost).toBe(0.025);
    expect(backCall.normal!.clone().normalize().dot(dir)).toBeGreaterThan(0.9);
    expect(gore.chestHole.worldHole(c)!.bleedingBack).toBe(true);
    expect(gore.chestHole.worldHole(c)!.bleedingFront).toBe(false);
    expect(gore.chestHole.worldHole(c)!.bleeding).toBe(false);

    expect(gore.chestHole.bleed(c, 'front')).toBe(true);
    expect(spy).toHaveBeenCalledTimes(2);
    const frontCall = spy.mock.calls[1]![1];
    expect(frontCall.tier).toBe(3);
    expect(frontCall.withSpurt).toBe(false);
    expect(frontCall.duration).toBe(18);
    expect(frontCall.normal!.clone().normalize().dot(dir)).toBeLessThan(-0.9);
    const after = gore.chestHole.worldHole(c)!;
    expect(after.bleedingBack).toBe(true);
    expect(after.bleedingFront).toBe(true);
    expect(after.bleeding).toBe(true);
    spy.mockRestore();
  });

  it('bore query proves ray through hole centre hits nothing on him, while off-centre rays and intact chests hit', () => {
    const c = man(6);
    const { entry, dir } = sternumOf(c);
    const eye = entry.clone().addScaledVector(dir, -0.85);

    // Before punch: ray hits chest.
    const before = gore.chestHole.queryRay(c, eye, dir, 3);
    expect(before.hit).toBe(true);
    expect(before.throughHole).toBe(false);
    expect(before.hitBone).toBe(B.chest);

    // After punch: ray straight from camera through hole centre passes cleanly through with >= 3 cm margin.
    const hole = gore.chestHole.punch(c, entry, dir)!;
    const toHole = hole.center.clone().sub(eye).normalize();
    const through = gore.chestHole.queryRay(c, eye, toHole, 3);
    expect(through.hit).toBe(false);
    expect(through.throughHole).toBe(true);
    expect(through.hitBone).toBe(-1);
    expect(through.clearMargin).toBeGreaterThanOrEqual(0.03);

    // Ray aimed 9 cm above hole centre hits solid chest above the tunnel.
    const highAim = hole.center.clone().add(v(0, 0.09, 0)).sub(eye).normalize();
    const above = gore.chestHole.queryRay(c, eye, highAim, 3);
    expect(above.hit).toBe(true);
    expect(above.throughHole).toBe(false);

    // After rotating the chest bone (simulating sway or ragdoll collapse), the hole follows the bone and stays see-through.
    c.bones[B.hips]!.rotation.x = 0.85;
    c.bones[B.chest]!.rotation.z = 0.35;
    c.root.updateMatrixWorld(true);
    const moved = gore.chestHole.worldHole(c)!;
    const movedEye = moved.entry.clone().addScaledVector(moved.dir, -0.8);
    const movedRay = gore.chestHole.queryRay(c, movedEye, moved.dir, 3);
    expect(movedRay.hit).toBe(false);
    expect(movedRay.throughHole).toBe(true);
    expect(movedRay.clearMargin).toBeGreaterThanOrEqual(0.03);
  });

  it('returns null safely on a character that cannot be bored', () => {
    const c = new TestDummy(rig) as unknown as CharacterInstance;
    c.root.position.set(9, 0, 0);
    c.root.updateMatrixWorld(true);
    (c as { boreThrough?: unknown }).boreThrough = undefined;
    expect(gore.chestHole.punch(c, v(9, 1.35, 0.14), v(0, 0, -1))).toBeNull();
  });
});
