/**
 * Chest-through hole gore (`chestHole.ts`): verifies twin-bore see-through tunnel through `HB.chest` via
 * `BreakGore.tunnel`, rear `spurt` jets + gibs, front & back `surfaceBlood` emitters, and the live bore ray query
 * (both standing and rotated/ragdolled).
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
type Man = TestDummy & CharacterInstance & { bored: Bored[]; helmet: THREE.Mesh };

function man(x: number): Man {
  const c = new TestDummy(rig) as unknown as Man;
  c.root.position.set(x, 0, 0);
  scene.add(c.root);
  c.bored = [];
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
  it('punches a ~7 cm wide x 5 cm tall hand-shaped twin bore through HB.chest via BreakGore.tunnel', () => {
    const c = man(0);
    const { entry, dir } = sternumOf(c);
    const tunnelsBefore = gore.breaks.made.tunnels;
    const spurtsBefore = gore.chestHole.made.spurts;
    const gibsBefore = gore.chestHole.made.gibs;

    const hole = gore.chestHole.punch(c, entry, dir);
    expect(hole).not.toBeNull();
    // Reused breaks.tunnel on HB.chest without disturbing headgear.
    expect(gore.breaks.made.tunnels).toBe(tunnelsBefore + 1);
    expect(c.helmet.visible).toBe(true);
    // Twin side-by-side bores on HB.chest.
    expect(c.bored.length).toBe(2);
    for (const b of c.bored) {
      expect(b.bone).toBe(B.chest);
      expect(b.depth).toBeCloseTo(ChestHoleTuning.depth, 4);
      expect(b.ragged).toBeCloseTo(ChestHoleTuning.ragged, 4);
    }
    const sep = c.bored[0]!.from.distanceTo(c.bored[1]!.from);
    expect(sep).toBeCloseTo(ChestHoleTuning.twinOffset * 2 * (rig.height / 1.85), 4);
    // Clear daylight opening: ~7 cm wide (6-8.5 cm) x ~5 cm tall (4-6 cm).
    expect(hole!.clearWidth).toBeGreaterThanOrEqual(0.06);
    expect(hole!.clearWidth).toBeLessThanOrEqual(0.085);
    expect(hole!.clearHeight).toBeGreaterThanOrEqual(0.04);
    expect(hole!.clearHeight).toBeLessThanOrEqual(0.06);
    expect(hole!.clearWidth).toBeGreaterThan(hole!.clearHeight);
    expect(clearLobeRadius(ChestHoleTuning.radius, ChestHoleTuning.depth)).toBeGreaterThan(0.02);

    // 1-2 rear blood spurts and small gibs blown out of his back.
    expect(gore.chestHole.made.spurts - spurtsBefore).toBeGreaterThanOrEqual(1);
    expect(gore.chestHole.made.spurts - spurtsBefore).toBeLessThanOrEqual(2);
    expect(gore.spurts.pumping).toBeGreaterThanOrEqual(1);
    expect(gore.chestHole.made.gibs - gibsBefore).toBeGreaterThanOrEqual(4);
  });

  it('starts Overgrowth-style surfaceBlood emitters on both front and back openings on bleed()', () => {
    const c = man(3);
    const { entry, dir } = sternumOf(c);
    const hole = gore.chestHole.punch(c, entry, dir);
    expect(hole).not.toBeNull();
    expect(hole!.bleeding).toBe(false);

    const spy = vi.spyOn(gore.surfaceBlood, 'bleedWound');
    expect(gore.chestHole.bleed(c)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(2);
    // One front-facing (opposite dir), one back-facing (along dir).
    const n0 = spy.mock.calls[0]![1].normal!.clone().normalize();
    const n1 = spy.mock.calls[1]![1].normal!.clone().normalize();
    expect(n0.dot(dir)).toBeLessThan(-0.9);
    expect(n1.dot(dir)).toBeGreaterThan(0.9);
    expect(gore.chestHole.worldHole(c)!.bleeding).toBe(true);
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

    // After punch: ray straight from camera through hole centre passes cleanly through!
    const hole = gore.chestHole.punch(c, entry, dir)!;
    const toHole = hole.center.clone().sub(eye).normalize();
    const through = gore.chestHole.queryRay(c, eye, toHole, 3);
    expect(through.hit).toBe(false);
    expect(through.throughHole).toBe(true);
    expect(through.hitBone).toBe(-1);
    expect(through.clearMargin).toBeGreaterThan(0.01);

    // Ray aimed 6 cm above hole centre hits solid chest above the tunnel.
    const highAim = hole.center.clone().add(v(0, 0.06, 0)).sub(eye).normalize();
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
    expect(movedRay.clearMargin).toBeGreaterThan(0.01);
  });

  it('returns null safely on a character that cannot be bored', () => {
    const c = new TestDummy(rig) as unknown as CharacterInstance;
    c.root.position.set(9, 0, 0);
    c.root.updateMatrixWorld(true);
    (c as { boreThrough?: unknown }).boreThrough = undefined;
    expect(gore.chestHole.punch(c, v(9, 1.35, 0.14), v(0, 0, -1))).toBeNull();
  });
});
