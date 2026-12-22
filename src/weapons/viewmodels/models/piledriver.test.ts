/** The Piledriver's optics (weapons/mods.ts `piledriverDot`, `piledriverAcog`) and the flak clip on the autocannon. */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { MOD_WARES, modWares } from '../../../contracts/shop/data';
import { FINAL_WAVE } from '../../../enemies/commander/adaptations';
import { WEAPONS } from '../../data';
import { MODS, MOD_ORDER, moddedDef } from '../../mods';
import { makeRange, type Range } from '../../testkit';
import { Anim, ironsUp, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel, restingModel } from '../rest';
import { autocannonDef } from './autocannon';
import { piledriverDef } from './piledriver';
import { CHARGE_TRAVEL, LINK_NAMES, PATH, WINDOW } from './piledriverMotion';
import { PILEDRIVER_BRAKE, PILEDRIVER_RELOAD as R } from '../../piledriver';

let hmg: ViewDef;
let cannon: ViewDef;
beforeAll(() => {
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    screen: () => material,
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  const kit = new Kit(mats);
  hmg = piledriverDef(kit);
  // The autocannon's ammo readout draws to a canvas: a stand-in that takes every call, for this build only.
  const any: unknown = new Proxy(() => any, { get: () => any, apply: () => any });
  const g = globalThis as { document?: unknown };
  g.document = { createElement: () => ({ getContext: () => any }) };
  try {
    cannon = autocannonDef(kit);
  } finally {
    delete g.document;
  }
});

function pose(def: ViewDef, mods: ModId[], reload = -1): Anim {
  const anim = new Anim();
  anim.model = def.model;
  anim.parts = def.model.parts;
  anim.sinceFire = 99;
  anim.mag = anim.magSize = 3;
  anim.reload = reload;
  anim.mods = new Set(mods);
  def.model.resetParts();
  def.animate(anim);
  return anim;
}

describe('the Piledriver\'s red dot and ACOG', () => {
  it('narrow the view as the other guns\' do, and take one optic slot', () => {
    expect(moddedDef('piledriver', new Set(['piledriverDot'])).ads!.zoom).toBe(MODS.gimletDot.patch.ads!.zoom);
    expect(moddedDef('piledriver', new Set(['piledriverAcog'])).ads!.zoom).toBe(MODS.gimletAcog.patch.ads!.zoom);
    expect(moddedDef('piledriver', new Set()).ads).toEqual(WEAPONS.piledriver.ads);
    expect(MODS.piledriverDot.slot).toBe('sight');
    expect(MODS.piledriverAcog.slot).toBe('sight');
    for (const id of ['piledriverDot', 'piledriverAcog'] as const) {
      expect(MOD_ORDER).toContain(id);
      expect(MOD_WARES[id].price).toBeGreaterThan(0);
      expect(modWares('outpost')[id].wave).toBeLessThanOrEqual(FINAL_WAVE - 1);
    }
  });

  it('sit level on the rail behind the feed cover, the sight on the bore\'s line, and fold the ladder away', () => {
    const dot = hmg.mods!.piledriverDot!;
    const scope = hmg.mods!.piledriverAcog!;
    for (const look of [dot, scope]) {
      expect(look.rear).toBeNull();
      expect(look.sight![0]).toBe(0);
      // Above the ladder's notch, so nothing of the gun is in the picture, and behind the cover's hinge.
      expect(look.sight![1]).toBeGreaterThan(0.13);
      expect(look.sight![2]).toBeGreaterThan(-0.01);
    }
    expect(scope.eye!.socket).toBe('acogEye');
    expect(hmg.model.sockets.acogEye).toBeDefined();
    expect(hmg.irons).toBe('ladder');
    expect(ironsUp(hmg, new Set(['piledriverAcog']))).toBe(false);
    expect(ironsUp(hmg, new Set(['piledriverDot']))).toBe(false);
    expect(ironsUp(hmg, new Set())).toBe(true);
  });

  it('show on the shop\'s model only while fitted, one at a time', () => {
    const { root } = restingModel('piledriver', hmg);
    dressModel(root, hmg, new Set(['piledriverDot']));
    expect(root.getObjectByName('reddot')!.visible).toBe(true);
    expect(root.getObjectByName('acog')!.visible).toBe(false);
    expect(root.getObjectByName('ladder')!.visible).toBe(false);
    dressModel(root, hmg, new Set());
    expect(root.getObjectByName('reddot')!.visible).toBe(false);
    expect(root.getObjectByName('ladder')!.visible).toBe(true);
  });

  let r: Range;
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
  });

  it('exclude each other when fitted', () => {
    r.weapons.give('piledriver');
    r.weapons.grantMod('piledriverDot');
    r.weapons.grantMod('piledriverAcog');
    expect(r.weapons.fitMod('piledriverDot', true)).toBe(true);
    expect(r.weapons.fitMod('piledriverAcog', true)).toBe(true);
    expect(r.weapons.fitted.has('piledriverAcog')).toBe(true);
    expect(r.weapons.fitted.has('piledriverDot')).toBe(false);
  });
});

describe('the autocannon\'s flak clip', () => {
  it('swaps the clip\'s rounds for flak while fitted, and strips them a shot at a time as the plain ones', () => {
    const { root } = restingModel('autocannon', cannon);
    dressModel(root, cannon, new Set(['autocannonFlak']));
    expect(root.getObjectByName('flakRounds')!.visible).toBe(true);
    expect(root.getObjectByName('heRounds')!.visible).toBe(false);
    const a = pose(cannon, ['autocannonFlak']);
    a.mag = 1;
    cannon.model.resetParts();
    cannon.animate(a);
    expect(cannon.model.parts.f0!.visible).toBe(true);
    expect(cannon.model.parts.f2!.visible).toBe(false);
  });
});

describe('Piledriver feed and action', () => {
  function sample(mag: number, reload = -1, sinceFire = 99, reserve = 50) {
    const a = new Anim();
    a.model = hmg.model;
    a.parts = hmg.model.parts;
    a.mag = mag;
    a.magSize = 100;
    a.reserve = reserve;
    a.mods = new Set(['piledriverBox']);
    a.sinceFire = sinceFire;
    a.reload = reload;
    a.left.begin(hmg.left);
    a.right.begin(hmg.right);
    hmg.model.resetParts();
    hmg.animate(a);
    return a;
  }

  it('keeps the slim leaf clear through the peep and folds both irons for optics', () => {
    const { model, rear, sight } = hmg;
    sample(50);
    const leaf = model.parts.ladder!;
    model.root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(leaf).getSize(new THREE.Vector3());
    expect(bounds.x).toBeLessThan(bounds.y * 0.5);
    expect(rear![1]).toBe(sight![1]);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, rear![1], 0.35), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(leaf)).toHaveLength(0);
    ray.ray.origin.x = 0.0057;
    expect(ray.intersectObject(leaf).length).toBeGreaterThan(0);
    for (const id of ['piledriverDot', 'piledriverHolo', 'piledriverAcog'] as const) {
      dressModel(model.root, hmg, new Set([id]));
      expect(leaf.visible).toBe(false);
      expect(model.parts.post!.visible).toBe(false);
    }
  });

  it('cuts the flash ports through the compact brake with steel between them', () => {
    const { model } = hmg;
    const { parts } = sample(50);
    model.root.updateMatrixWorld(true);
    const crown = model.sockets.muzzle!.getWorldPosition(new THREE.Vector3());
    expect(crown.z).toBeCloseTo(-0.98);
    const ray = new THREE.Raycaster(crown.clone(), new THREE.Vector3(-1, 0, 0));
    ray.ray.origin.x = 0.06;
    for (const z of PILEDRIVER_BRAKE.back) {
      ray.ray.origin.z = crown.z + z;
      expect(ray.intersectObject(parts.barrel!)).toHaveLength(0);
      ray.ray.origin.z -= 0.01;
      expect(ray.intersectObject(parts.barrel!)[0]!.point.x).toBeCloseTo(PILEDRIVER_BRAKE.half, 4);
    }
  });

  it('carries the weight through the swap and follows the lid down without twisting', () => {
    const off = sample(12, 0.291);
    const lift = sample(12, 0.43);
    expect(off.gunP.y - lift.gunP.y).toBeGreaterThan(0.03);
    expect(off.gunR.x - lift.gunR.x).toBeGreaterThan(0.1);
    const contact = sample(12, R.slam);
    const follow = sample(12, R.slam + 0.016);
    expect(follow.gunP.y).toBeLessThan(contact.gunP.y);
    expect(follow.gunR.x).toBeLessThan(contact.gunR.x);
    for (const mag of [0, 12]) {
      let last = sample(mag, 0);
      for (let frame = 1; frame <= 180; frame++) {
        const a = sample(mag, frame / 180);
        expect(a.gunP.distanceTo(last.gunP)).toBeLessThan(0.025);
        expect(a.gunR.distanceTo(last.gunR)).toBeLessThan(0.055);
        expect(a.gunR.y).toBe(0);
        expect(a.gunR.z).toBe(0);
        last = a;
      }
      expect(last.gunP.length()).toBeLessThan(1e-6);
      expect(last.gunR.length()).toBe(0);
      expect(last.left.nudge.length()).toBeLessThan(1e-6);
    }
  });

  it('carries the crown on the short recoil stroke while the bolt keeps moving', () => {
    const { sockets, parts, triangles } = hmg.model;
    expect(triangles).toBeLessThan(60000);
    const crown = () => sockets.muzzle!.getWorldPosition(new THREE.Vector3()).z;
    sample(50);
    const rest = crown();
    const bolt = parts.bolt!.position.z;
    sample(49, -1, 0.027);
    expect(crown() - rest).toBeCloseTo(0.022, 5);
    sample(49, -1, 0.081);
    expect(crown()).toBeCloseTo(rest, 5);
    expect(parts.bolt!.position.z).toBeGreaterThan(bolt);
  });

  it('steps the same case around the lip, including across skipped frames, and empties the window first', () => {
    const { parts } = sample(12);
    const count = (names: readonly string[]) => names.filter(name => parts[name]!.visible).length;
    expect(count(WINDOW)).toBe(3);
    const link = parts[LINK_NAMES.find(name => parts[name]!.position.y === PATH[6][1])!]!;
    const start = link.position.clone();
    sample(11, -1, 0);
    expect(link.position.distanceTo(start)).toBeLessThan(1e-6);
    sample(11);
    expect(link.position.x).toBeCloseTo(PATH[5][0], 5);
    sample(9);
    expect(count(WINDOW)).toBe(0);
    expect(count(LINK_NAMES)).toBe(9);
    sample(2);
    expect(count(LINK_NAMES)).toBe(2);
    sample(0);
    expect(parts.belt!.visible).toBe(false);
    expect(count(LINK_NAMES)).toBe(0);
  });

  it('gathers only a live belt, carries it with the box and lays only the available rounds', () => {
    const empty = sample(0, 0.13);
    expect(empty.left.names.slice(0, empty.left.steps)).not.toContain('beltHold');
    const partial = sample(2, 0.13);
    const { parts } = partial;
    expect(partial.left.names.slice(0, partial.left.steps)).toContain('beltHold');
    expect(parts.belt!.parent).toBe(parts.box);
    expect(sample(2, 0.25).left.names).toContain('boxHoldExt');
    sample(2, 0.327);
    expect(parts.box!.visible).toBe(false);
    sample(2, 0.578, 99, 1);
    expect(parts.leader!.position.y).toBeGreaterThan(0.14);
    sample(2, 0.62, 99, 1);
    expect(LINK_NAMES.filter(name => parts[name]!.visible)).toHaveLength(3);
    expect(parts.leader!.position.y).toBeCloseTo(PATH[0][1]);
    sample(2, R.rear);
    const rear = parts.charge!.position.z;
    sample(2, R.home);
    expect(rear - parts.charge!.position.z).toBeCloseTo(CHARGE_TRAVEL);
    sample(2);
    expect(parts.cover!.rotation.x).toBeCloseTo(0, 6);
    expect(parts.box!.visible).toBe(true);
    expect(LINK_NAMES.filter(name => parts[name]!.visible)).toHaveLength(2);
  });
});
