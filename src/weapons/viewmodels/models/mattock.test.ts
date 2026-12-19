import * as THREE from 'three';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import { mattockDef } from './mattock';

let def: ViewDef;

beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) });
  const hard = new THREE.MeshStandardMaterial();
  def = mattockDef(new Kit({
    hard, glass: hard, decal: hard, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow: VmMaterials.prototype.glow,
  } as VmMaterials));
});
afterAll(() => vi.unstubAllGlobals());

function fit(...mods: ModId[]) {
  const a = new Anim();
  a.model = def.model;
  a.parts = def.model.parts;
  a.mods = new Set(mods);
  a.mag = a.magSize = 4;
  def.model.resetParts();
  def.animate(a);
  dressModel(def.model.root, def, a.mods);
  def.model.root.updateMatrixWorld(true);
  return def.model.parts;
}

// A bevel that folds over itself can triangulate across a window even with its outline intact.
function through(side: number, y: number, z: number) {
  const ray = new THREE.Raycaster(new THREE.Vector3(side, y, z), new THREE.Vector3(-side, 0, 0));
  const meshes: THREE.Object3D[] = [];
  def.model.root.traverseVisible(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
  return ray.intersectObjects(meshes, false)[0]?.object.parent?.name;
}

it('exposes the bolt and the selected brass through the stamped receiver', () => {
  fit();
  expect(through(1, 0.04, -0.09)).toBe('bolt');
  expect(through(-1, 0.046, -0.05)).toBe('window_buck');
  fit('mattockGrease', 'mattockFlash');
  expect(through(1, 0.04, -0.09)).toBe('greaseBolt');
  expect(through(-1, 0.046, -0.12)).toBe('window_flash');
  expect(through(1, 0.002, -0.11)).toBe('window_flash');
});

it('swaps the complete grip and sight assemblies', () => {
  const parts = fit('mattockWalnut', 'mattockDot');
  for (const part of ['heel', 'rodStock', 'pistolGrip', 'rearSight']) expect(parts[part]!.visible, part).toBe(false);
  for (const part of ['walnutStock', 'rmrBase', 'rmr']) expect(parts[part]!.visible, part).toBe(true);
  fit();
  for (const part of ['heel', 'rodStock', 'pistolGrip', 'rearSight']) expect(parts[part]!.visible, part).toBe(true);
  for (const part of ['walnutStock', 'rmrBase', 'rmr']) expect(parts[part]!.visible, part).toBe(false);
});

it.each(['mattockLong', 'mattockSawn'] as const)('keeps the rear notch on %s until an optic is fitted', barrel => {
  expect(fit(barrel).rearSight.visible).toBe(true);
  expect(fit(barrel, 'mattockDot').rearSight.visible).toBe(false);
});

it('frames the post with a narrow, symmetric gap at each barrel’s eye relief', () => {
  for (const barrel of [null, 'mattockSawn', 'mattockLong'] as const) {
    const p = barrel ? fit(barrel) : fit();
    const look = barrel ? def.mods![barrel]! : def;
    const eyeZ = look.sight![2] + look.relief!;
    const left = new THREE.Box3().setFromObject(p.notchL!);
    const right = new THREE.Box3().setFromObject(p.notchR!);
    expect(left.max.x).toBeCloseTo(-right.min.x, 6);
    // Project the 9 mm bead housing onto the front plane of the notch.
    const postWidth = 0.009 * (eyeZ - left.min.z) / look.relief!;
    const clearance = (right.min.x - left.max.x) / postWidth;
    expect(clearance).toBeGreaterThan(1.1);
    expect(clearance).toBeLessThan(1.45);
  }
});

it('keeps the extension behind each muzzle, including the shortened barrel', () => {
  for (const [barrel, muzzle] of [[null, 'muzzle'], ['mattockSawn', 'muzzleSawn'], ['mattockLong', 'muzzleLong']] as const) {
    const p = barrel ? fit('mattockTube', barrel) : fit('mattockTube');
    expect(p.tubeStd!.visible).toBe(false);
    expect(p.tubeExt!.visible).toBe(true);
    expect(p.tubeLink!.visible).toBe(barrel !== 'mattockSawn');
    const cap = new THREE.Box3().setFromObject(p.tubeCap!);
    expect(cap.min.z).toBeGreaterThan(def.model.sockets[muzzle]!.position.z);
    expect(through(1, 0, -0.61)).toBe('tubeExt');
    expect(through(1, 0, cap.min.z + 0.01)).toBe('tubeCap');
  }
});

it('fits each muzzle device at the end of all three barrels', () => {
  for (const mod of ['mattockBrake', 'mattockDuckbill', 'mattockPound'] as const) {
    const look = def.mods![mod]!;
    for (const barrel of [null, 'mattockLong', 'mattockSawn'] as const) {
      const p = barrel ? fit(mod, barrel) : fit(mod);
      const box = new THREE.Box3().setFromObject(p[look.part]!);
      const tip = def.model.sockets[look.muzzle!]!.getWorldPosition(new THREE.Vector3());
      const bare = def.model.sockets[barrel ? def.mods![barrel]!.muzzle! : 'muzzle']!;
      expect(box.max.z).toBeCloseTo(bare.position.z + 0.018, 4);
      expect(tip.z).toBeLessThan(box.min.z);
      expect(tip.z).toBeGreaterThan(box.min.z - 0.005);
      for (const crown of ['crown', 'sawnCrown', 'longChoke']) expect(p[crown]!.visible).toBe(false);
    }
  }
});

it.each([['mattockRibbed', 'forendRibbed'], ['mattockSlick', 'forendSlick']] as const)(
  'keeps %s on the moving pump and clear of the light and laser', (mod, part) => {
    const p = fit(mod, 'mattockGrease', 'mattockLight', 'mattockLam');
    expect(p.forendStd!.visible).toBe(false);
    expect(through(-1, 0, -0.41)).toBe(part);
    expect(p[part]!.parent).toBe(p.pump);
    const front = new THREE.Box3().setFromObject(p[part]!).min.z;
    for (const accessory of [p.light!, p.lam!]) {
      expect(front).toBeGreaterThan(new THREE.Box3().setFromObject(accessory).max.z);
    }
  },
);
