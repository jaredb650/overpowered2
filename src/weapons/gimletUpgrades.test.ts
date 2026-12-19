import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../core/gameplay';
import { WEAPONS } from './data';
import { ADS_ZOOM } from './adsZoom';
import { MODS, MOD_ORDER, moddedDef } from './mods';
import { REMOTE_MODS } from './watch';
import { MOD_WARES, modWares } from '../contracts/shop/data';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { Anim, ironsUp, movedSight, type ViewDef } from './viewmodels/def';
import { gimletDef } from './viewmodels/models/gimlet';
import { dressModel, restingModel } from './viewmodels/rest';

function vertexCount(obj: THREE.Object3D): number {
  let total = 0;
  obj.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) total += mesh.geometry.getAttribute('position')?.count ?? 0;
  });
  return total;
}

/** True iff `obj` and every ancestor up to `root` are visible. */
function isWorldVisible(root: THREE.Object3D, name: string): boolean {
  let cur: THREE.Object3D | null = root.getObjectByName(name) ?? null;
  if (!cur) return false;
  while (cur && cur !== root) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

let def: ViewDef;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  const kit = new Kit({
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
  } as unknown as VmMaterials);
  def = gimletDef(kit);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('Gimlet upgrades: Carry handle, Heat Shield, Polymer stock', () => {
  const NEW_MODS: readonly ModId[] = ['gimletCarry', 'gimletHeatShield', 'gimletStock'];

  it('registers all three mods in MODS, MOD_ORDER, REMOTE_MODS, and MOD_WARES with valid stats & lore', () => {
    const outpostWares = modWares('outpost');
    for (const id of NEW_MODS) {
      expect(MODS[id].weapon).toBe('gimlet');
      expect(MOD_ORDER).toContain(id);
      expect(REMOTE_MODS[id]).toBeDefined();

      const ware = MOD_WARES[id];
      expect(ware, `MOD_WARES.${id}`).toBeDefined();
      expect(ware.price).toBeGreaterThan(0);
      expect(ware.lore.length).toBeGreaterThan(40);
      expect(outpostWares[id].wave).toBe(1);
    }

    expect(MODS.gimletCarry.name).toBe('Carry handle');
    expect(MODS.gimletHeatShield.name).toBe('Heat Shield');
    expect(MODS.gimletStock.name).toBe('Polymer stock');
  });

  it('stacks all three upgrades with optics, barrels, launcher, suppressor, and each other without slot conflicts', () => {
    expect(MODS.gimletCarry.slot).toBeUndefined();
    expect(MODS.gimletHeatShield.slot).toBeUndefined();
    expect(MODS.gimletStock.slot).toBeUndefined();
    // Optics and barrels keep their own mutually exclusive slots untouched.
    expect(MODS.gimletAcog.slot).toBe('sight');
    expect(MODS.gimletShort.slot).toBe('barrel');
    expect(MODS.gimletLong.slot).toBe('barrel');
  });

  it('applies intended handling, recoil, ADS, draw, and breath stat changes', () => {
    const base = WEAPONS.gimlet;

    const carry = moddedDef('gimlet', new Set<ModId>(['gimletCarry']));
    expect(carry.drawTime).toBeCloseTo(base.drawTime * 0.75, 5);
    expect(carry.ads!.time).toBeCloseTo(base.ads!.time * 0.82, 5);
    expect(carry.ads!.zoom).toBe(base.ads!.zoom);

    // Carry handle also speeds ADS when stacked with an optic (e.g. ACOG).
    const acogOnly = moddedDef('gimlet', new Set<ModId>(['gimletAcog']));
    const acogCarry = moddedDef('gimlet', new Set<ModId>(['gimletAcog', 'gimletCarry']));
    expect(acogCarry.ads!.time).toBeCloseTo(acogOnly.ads!.time * 0.82, 5);
    expect(acogCarry.ads!.zoom).toBe(acogOnly.ads!.zoom);

    const hs = moddedDef('gimlet', new Set<ModId>(['gimletHeatShield']));
    expect(hs.kick).toBeCloseTo(base.kick * 0.65, 5);
    expect(hs.recoil).toBeCloseTo(base.recoil * 0.75, 5);
    expect(hs.shake).toBeCloseTo(base.shake * 0.75, 5);
    expect(hs.climb!.pitch).toBeCloseTo(base.climb!.pitch * 0.65, 5);
    expect(hs.climb!.yaw).toBeCloseTo(base.climb!.yaw * 0.65, 5);

    const stock = moddedDef('gimlet', new Set<ModId>(['gimletStock']));
    expect(stock.breath!.hold).toBeCloseTo(ADS_ZOOM.hold * 1.6, 5);
    expect(stock.breath!.cooldown).toBeCloseTo(ADS_ZOOM.cooldown * 0.7, 5);
    expect(stock.kick).toBeCloseTo(base.kick * 0.85, 5);
    expect(stock.recoil).toBeCloseTo(base.recoil * 0.88, 5);
    expect(stock.climb!.pitch).toBeCloseTo(base.climb!.pitch * 0.85, 5);
    expect(stock.climb!.yaw).toBeCloseTo(base.climb!.yaw * 0.85, 5);
  });

  it('builds real viewmodel geometry for Carry Handle, all 3 Heat Shield lengths, all 5 A2 FSPs, and Polymer Stock', () => {
    const requiredParts = [
      'carryHandle', 'carryMountAcog', 'carryMountDot', 'carryMountHolo',
      'hsShort', 'hsRegular', 'hsLong',
      'stdHandguard', 'longHandguard',
      'gasBlockStd', 'gasBlockLong', 'gasBlockHsReg', 'gasBlockHsShort', 'gasBlockHsLong',
      'fspStd', 'fspLong', 'fspHsReg', 'fspHsShort', 'fspHsLong',
      'stockStd', 'stockPoly',
    ];
    for (const name of requiredParts) {
      const part = def.model.parts[name];
      expect(part, `gimlet.parts.${name}`).toBeDefined();
      expect(vertexCount(part!), `${name} vertices`).toBeGreaterThan(40);
    }

    // Optics must precede gimletCarry so a fitted optic wins sight selection while bare Carry Handle uses its own peep+FSP.
    const keys = Object.keys(def.mods!);
    expect(keys.indexOf('gimletAcog')).toBeLessThan(keys.indexOf('gimletCarry'));
    expect(keys.indexOf('gimletDot')).toBeLessThan(keys.indexOf('gimletCarry'));
    expect(keys.indexOf('gimletHolo')).toBeLessThan(keys.indexOf('gimletCarry'));

    // Carry Handle iron sights are level (front FSP tip level with rear peep aperture).
    const carryLook = def.mods!.gimletCarry!;
    expect(carryLook.sight).toBeDefined();
    expect(carryLook.rear).toBeDefined();
    expect(carryLook.sight![1]).toBeCloseTo(carryLook.rear![1], 6);
  });

  it('folds one side leaf on the shield with a launcher, across barrel lengths and carry handles', () => {
    const { root } = restingModel('gimlet', def);
    expect(root.getObjectByName('glLeaf')!.rotation.x).toBeCloseTo(-Math.PI / 2);
    for (const barrel of [null, 'gimletShort', 'gimletLong'] as const) {
      const set = new Set<ModId>(['gimletCarry', 'gimletHeatShield']);
      if (barrel) set.add(barrel);
      dressModel(root, def, set);
      expect(isWorldVisible(root, 'glLeaf')).toBe(false);
      set.add('gimletGl');
      dressModel(root, def, set);
      expect(isWorldVisible(root, 'glLeaf')).toBe(true);
      for (const part of ['hsShortLeaf', 'hsRegularLeaf', 'hsLongLeaf', 'glRound', 'glSpent']) {
        expect(isWorldVisible(root, part)).toBe(false);
      }
      set.delete('gimletHeatShield');
      dressModel(root, def, set);
      expect(isWorldVisible(root, 'glLeaf')).toBe(false);
    }
    expect(def.model.sockets.glHold!.parent).toBe(def.model.parts.glTube);
    expect(def.model.sockets.glLoad!.parent).toBe(def.model.parts.glRound);
  });

  it('raises the leaf square to the eye, seats the round in the open tube and folds back on return', () => {
    const a = new Anim();
    a.model = def.model;
    a.parts = def.model.parts;
    a.mods = new Set(['gimletGl', 'gimletHeatShield', 'gimletAcog'] as const);
    a.dt = 1 / 60;
    a.alt = true;
    a.aim = 1;
    const pose = () => {
      def.model.resetParts();
      a.right.begin(def.right);
      a.left.begin(def.left);
      a.gunP.set(0, 0, 0);
      a.gunR.set(0, 0, 0);
      def.animate(a);
    };
    for (let i = 0; i < 16; i++) pose();
    expect(a.parts.glLeaf!.rotation.x).toBeCloseTo(0);
    expect(a.gunP.length() + a.gunR.length()).toBeCloseTo(0);
    const closed = a.parts.glTube!.position.z;
    a.reload = 0.6;
    pose();
    expect(a.parts.glTube!.position.z).toBeLessThan(closed);
    expect(a.parts.glRound!.visible).toBe(true);
    expect(a.parts.glRound!.position.z).toBeCloseTo(a.parts.glTube!.position.z);
    expect(a.parts.glSpent!.visible).toBe(false);
    a.reload = -1;
    a.alt = false;
    for (let i = 0; i < 16; i++) pose();
    expect(a.parts.glLeaf!.rotation.x).toBeCloseTo(-Math.PI / 2);
    expect(a.parts.glTube!.position.z).toBeCloseTo(closed);
    expect(a.parts.glRound!.visible).toBe(false);
  });

  it('switches handguards, gas blocks, and A2 front sight posts cleanly across all 12 Barrel × HeatShield × CarryHandle combos', () => {
    const { root } = restingModel('gimlet', def);

    const barrels: readonly [string, ModId | null][] = [
      ['regular', null],
      ['short', 'gimletShort'],
      ['long', 'gimletLong'],
    ];

    const allHandguards = ['stdHandguard', 'longHandguard', 'hsRegular', 'hsShort', 'hsLong'];
    const allLeaves = ['hsRegularLeaf', 'hsShortLeaf', 'hsLongLeaf'];
    const allGas = ['gasBlockStd', 'gasBlockLong', 'gasBlockHsReg', 'gasBlockHsShort', 'gasBlockHsLong'];
    const allFsp = ['fspStd', 'fspLong', 'fspHsReg', 'fspHsShort', 'fspHsLong'];

    for (const [label, barrelMod] of barrels) {
      for (const hsOn of [false, true]) {
        for (const carryOn of [false, true]) {
          const set = new Set<ModId>();
          if (barrelMod) set.add(barrelMod);
          if (hsOn) set.add('gimletHeatShield');
          if (carryOn) set.add('gimletCarry');

          dressModel(root, def, set);

          const expectedHandguard = hsOn
            ? (label === 'short' ? 'hsShort' : label === 'long' ? 'hsLong' : 'hsRegular')
            : (label === 'long' ? 'longHandguard' : 'stdHandguard');

          const suffix = expectedHandguard === 'stdHandguard' ? 'Std'
            : expectedHandguard === 'longHandguard' ? 'Long'
              : expectedHandguard === 'hsRegular' ? 'HsReg'
                : expectedHandguard === 'hsShort' ? 'HsShort' : 'HsLong';

          const visibleHg = allHandguards.filter(n => isWorldVisible(root, n));
          const visibleGas = allGas.filter(n => isWorldVisible(root, n));
          const visibleFsp = allFsp.filter(n => isWorldVisible(root, n));

          const tag = `${label}/hs=${hsOn}/carry=${carryOn}`;
          expect(visibleHg, tag).toEqual([expectedHandguard]);
          expect(allLeaves.filter(n => isWorldVisible(root, n)), tag).toEqual(hsOn && carryOn ? [`${expectedHandguard}Leaf`] : []);
          if (carryOn) {
            expect(visibleGas, tag).toEqual([]);
            expect(visibleFsp, tag).toEqual([`fsp${suffix}`]);
            expect(isWorldVisible(root, 'carryHandle'), tag).toBe(true);
            expect(isWorldVisible(root, 'irons'), tag).toBe(false);
          } else {
            expect(visibleGas, tag).toEqual([`gasBlock${suffix}`]);
            expect(visibleFsp, tag).toEqual([]);
            expect(isWorldVisible(root, 'carryHandle'), tag).toBe(false);
            expect(isWorldVisible(root, 'irons'), tag).toBe(true);
          }
        }
      }
    }
  });

  it('mounts ACOG, Red Dot, and Holo on top of the Carry Handle with matching movedSight offsets and adapter rails', () => {
    const { root } = restingModel('gimlet', def);
    const optics: readonly [ModId, string, string][] = [
      ['gimletAcog', 'acog', 'carryMountAcog'],
      ['gimletDot', 'reddot', 'carryMountDot'],
      ['gimletHolo', 'holo', 'carryMountHolo'],
    ];

    for (const [opticMod, partName, mountName] of optics) {
      const look = def.mods![opticMod]!;

      // Without Carry Handle: optic stays at flat-top rail height and carry mount stays hidden.
      const flat = new Set<ModId>([opticMod]);
      dressModel(root, def, flat);
      const flatY = root.getObjectByName(partName)!.position.y;
      const flatZ = root.getObjectByName(partName)!.position.z;
      expect(isWorldVisible(root, partName)).toBe(true);
      expect(isWorldVisible(root, mountName)).toBe(false);
      expect(movedSight(def, look, flat) ?? look.sight).toEqual(look.sight);

      // With Carry Handle: optic lifts onto carry-handle rail, its adapter rail shows, and movedSight matches the lift.
      const onCarry = new Set<ModId>([opticMod, 'gimletCarry']);
      dressModel(root, def, onCarry);
      const liftY = root.getObjectByName(partName)!.position.y - flatY;
      const liftZ = root.getObjectByName(partName)!.position.z - flatZ;
      expect(liftY).toBeCloseTo(0.048, 5);
      expect(liftZ).toBeCloseTo(-0.025, 5);
      expect(isWorldVisible(root, mountName)).toBe(true);
      expect(isWorldVisible(root, 'irons')).toBe(false);
      expect(ironsUp(def, onCarry)).toBe(false);

      const shifted = movedSight(def, look, onCarry)!;
      expect(shifted).toBeDefined();
      expect(shifted[0]).toBeCloseTo(look.sight![0], 6);
      expect(shifted[1]).toBeCloseTo(look.sight![1] + liftY, 6);
      expect(shifted[2]).toBeCloseTo(look.sight![2] + liftZ, 6);
    }

    // Bare Carry Handle hides all three optic rail adapters so the top U-channel stays open for iron sights.
    dressModel(root, def, new Set<ModId>(['gimletCarry']));
    expect(isWorldVisible(root, 'carryHandle')).toBe(true);
    expect(isWorldVisible(root, 'carryMountAcog')).toBe(false);
    expect(isWorldVisible(root, 'carryMountDot')).toBe(false);
    expect(isWorldVisible(root, 'carryMountHolo')).toBe(false);
    expect(ironsUp(def, new Set<ModId>(['gimletCarry']))).toBe(false);
  });

  it('swaps the collapsible stock for the fixed M16 Polymer stock cleanly', () => {
    const { root } = restingModel('gimlet', def);

    dressModel(root, def, new Set<ModId>());
    expect(isWorldVisible(root, 'stockStd')).toBe(true);
    expect(isWorldVisible(root, 'stockPoly')).toBe(false);

    dressModel(root, def, new Set<ModId>(['gimletStock']));
    expect(isWorldVisible(root, 'stockStd')).toBe(false);
    expect(isWorldVisible(root, 'stockPoly')).toBe(true);

    // Removing the mod restores the collapsible stock cleanly.
    dressModel(root, def, new Set<ModId>());
    expect(isWorldVisible(root, 'stockStd')).toBe(true);
    expect(isWorldVisible(root, 'stockPoly')).toBe(false);
  });
});
