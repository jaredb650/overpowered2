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
