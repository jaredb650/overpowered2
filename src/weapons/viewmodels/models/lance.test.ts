/** The Lance's 9 weapon mod viewmodels, scope ADS alignment, gunstage dressing, and live state animation. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { LANCE_LOOK } from '../../lance';
import { Anim, ironsUp, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import { lanceDef } from './lance';

const ALL_LANCE_MODS: readonly ModId[] = [
  'lanceScope', 'lanceOvercharge', 'lanceQuickCap', 'lancePrism', 'lanceStorage',
  'lanceRapid', 'lanceSticky', 'lanceArc', 'lanceImplosion',
];

let def: ViewDef;

beforeAll(() => {
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material,
    glass: material,
    decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  const anyFn: unknown = new Proxy(() => anyFn, { get: () => anyFn, apply: () => anyFn });
  const g = globalThis as { document?: unknown };
  g.document = { createElement: () => ({ width: 192, height: 112, getContext: () => anyFn }) };
  try {
    def = lanceDef(new Kit(mats));
  } finally {
    delete g.document;
  }
});

describe('Lance viewmodel and 9 shop mods', () => {
  it('builds every Lance mod part, hides collimator on scope and capsStock on quick cap, and stays inside budget', () => {
    expect(def.irons).toBe('collimator');
    expect(def.model.parts.collimator).toBeDefined();
    expect(def.model.parts.capsStock).toBeDefined();
    expect(def.model.parts.implodeGyro).toBeDefined();
    for (const id of ALL_LANCE_MODS) {
      const look = def.mods?.[id];
      expect(look, id).toBeDefined();
      expect(def.model.parts[look!.part], `${id}:${look!.part}`).toBeDefined();
    }
    expect(def.mods!.lanceQuickCap).toMatchObject({ part: 'quickCap', hides: 'capsStock' });
    expect(def.model.triangles).toBeLessThan(70000);
  });

  it('aligns the Lance 4x scope level over the bore with an eyepiece socket and hides the stock collimator', () => {
    const scope = def.mods!.lanceScope!;
    expect(scope.rear).toBeNull();
    expect(scope.sight![0]).toBe(0);
    expect(scope.sight![1]).toBeGreaterThan(0.15);
    expect(scope.inner).toBe('lanceScopeFront');
    expect(scope.eye!.socket).toBe('lanceScopeEye');
    expect(def.model.sockets.lanceScopeEye).toBeDefined();
    expect(ironsUp(def, new Set())).toBe(true);
    expect(ironsUp(def, new Set(['lanceScope']))).toBe(false);
  });

  it('dresses the gunstage clone cleanly for each mod without leaving stock parts overlapping', () => {
    const clone = def.model.root.clone();
    dressModel(clone, def, new Set());
    expect(clone.getObjectByName('collimator')!.visible).toBe(true);
    expect(clone.getObjectByName('capsStock')!.visible).toBe(true);
    for (const id of ALL_LANCE_MODS) {
      expect(clone.getObjectByName(def.mods![id]!.part)!.visible, `stock hides ${id}`).toBe(false);
    }

    dressModel(clone, def, new Set(['lanceScope', 'lanceQuickCap', 'lancePrism', 'lanceStorage', 'lanceRapid', 'lanceArc']));
    expect(clone.getObjectByName('collimator')!.visible).toBe(false);
    expect(clone.getObjectByName('lanceScope')!.visible).toBe(true);
    expect(clone.getObjectByName('capsStock')!.visible).toBe(false);
    expect(clone.getObjectByName('quickCap')!.visible).toBe(true);
    expect(clone.getObjectByName('prism')!.visible).toBe(true);
    expect(clone.getObjectByName('storage')!.visible).toBe(true);
    expect(clone.getObjectByName('rapid')!.visible).toBe(true);
    expect(clone.getObjectByName('arc')!.visible).toBe(true);
    expect(clone.getObjectByName('overcharge')!.visible).toBe(false);
  });

  it('animates implodeGyro rotation and drives overcharge, stored, and vent states cleanly', () => {
    const a = new Anim();
    a.model = def.model;
    a.parts = def.model.parts;
    a.time = 1.5;
    a.dt = 0.016;
    a.charge = 1;
    a.sinceFire = 99;
    a.mag = a.magSize = 20;
    LANCE_LOOK.overcharge = 0.8;
    LANCE_LOOK.stored = 0;
    LANCE_LOOK.vent = 0;
    def.model.resetParts();
    def.animate(a);
    expect(def.model.parts.implodeGyro!.rotation.z).not.toBe(0);
    expect(def.model.parts.vent0!.rotation.x).toBeLessThan(-0.5);

    LANCE_LOOK.overcharge = 0;
    LANCE_LOOK.vent = 0.9;
    def.model.resetParts();
    def.animate(a);
    expect(def.model.parts.vent0!.rotation.x).toBeLessThan(-0.7);
    LANCE_LOOK.vent = 0;
  });
});
