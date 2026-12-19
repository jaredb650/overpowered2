import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { MODS } from '../../mods';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { HANDS } from '../poses';
import { dressModel, restingModel } from '../rest';
import { flailDef } from './flail';
import { BORE } from './flailDesign';
import { BELT_PATH, LINK_NAMES, WINDOW_LINKS } from './flailMotion';
import { HOLO_DOT_RADIUS, RED_DOT_RADIUS } from './optics';

let def: ViewDef;
beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
  });
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  def = flailDef(new Kit(mats));
});
afterAll(() => vi.unstubAllGlobals());

function reloadAt(p: number, { mag = 0, reserve = 100, mods = [] as ModId[], sinceFire = 99 } = {}): Anim {
  const a = new Anim();
  a.model = def.model;
  a.parts = def.model.parts;
  a.reload = p;
  a.mag = mag;
  a.reserve = reserve;
  a.mods = new Set(mods);
  a.magSize = a.mods.has('flailBox') ? 200 : 100;
  a.sinceFire = sinceFire;
  a.left.begin(def.left);
  a.right.begin(def.right);
  def.model.resetParts();
  def.animate(a);
  return a;
}

const steps = (a: Anim) => a.left.names.slice(0, a.left.steps);
const links = () => LINK_NAMES.map(name => def.model.parts[name]!).filter(link => link.visible);

describe('Flail viewmodel', () => {
  it('has a hinged cover carrying the optics, a box with both its looks, a belt and a handle, under a triangle cap', () => {
    for (const name of ['cover', 'box', 'boxStd', 'boxExt', 'belt', 'charge', 'boltLight', 'irons', 'reddot', 'holo', 'acog', 'countStd', 'countExt']) {
      expect(def.model.parts[name], name).toBeDefined();
    }
    // The optics ride up with the cover; the skeletonized bolt rides with the charging handle.
    expect(def.model.parts.reddot!.parent).toBe(def.model.parts.cover);
    expect(def.model.parts.holo!.parent).toBe(def.model.parts.cover);
    expect(def.model.parts.acog!.parent).toBe(def.model.parts.cover);
    expect(def.model.parts.boltLight!.parent).toBe(def.model.parts.charge);
    expect(def.mods!.flailBox).toMatchObject({ part: 'boxExt', hides: 'boxStd' });
    expect(def.mods!.flailHolo).toMatchObject({ part: 'holo' });
    expect(def.mods!.flailBolt).toMatchObject({ part: 'boltLight' });
    // EOTech holo center dot is strictly finer than the standard red dot for precision aiming.
    expect(HOLO_DOT_RADIUS).toBeLessThan(RED_DOT_RADIUS);
    // Includes both fronts, stocks and boxes, all three optics and every moving link.
    expect(def.model.triangles).toBeLessThan(60000);
  });

  it('shows each shop attachment and restores the base silhouette when it comes off', () => {
    const { root } = restingModel('flail', def);
    const visible = (name: string) => root.getObjectByName(name)!.visible;
    for (const mod of Object.values(MODS).filter(m => m.weapon === 'flail')) {
      const look = def.mods![mod.id]!;
      expect(look, mod.id).toBeDefined();
      dressModel(root, def, new Set([mod.id]));
      expect(visible(look.part), mod.id).toBe(true);
      if (typeof look.also === 'string') expect(visible(look.also)).toBe(true);
      if (typeof look.hides === 'string') expect(visible(look.hides)).toBe(false);
      expect(visible('irons')).toBe(!look.sight);
      dressModel(root, def, new Set());
      expect(visible(look.part)).toBe(false);
      if (typeof look.also === 'string') expect(visible(look.also)).toBe(false);
      if (typeof look.hides === 'string') expect(visible(look.hides)).toBe(true);
      expect(visible('irons')).toBe(true);
    }
  });

  it('keeps the flash just beyond the visible tip on both fronts', () => {
    const heavy = def.mods!.flailHeavy!;
    def.model.resetParts();
    def.model.root.updateMatrixWorld(true);
    for (const [front, socket] of [['frontStd', 'muzzle'], [heavy.part, heavy.muzzle!]] as const) {
      const tip = new THREE.Box3().setFromObject(def.model.parts[front]!).min.z;
      const flash = def.model.sockets[socket]!.position;
      expect(flash.x).toBe(0);
      expect(flash.y).toBe(BORE);
      expect(tip - flash.z).toBeGreaterThan(0);
      expect(tip - flash.z).toBeLessThan(0.01);
    }
  });

  it('moves the same link one place per shot, including at the fastest cadence', () => {
    const mods: ModId[] = ['flailHeavy', 'flailBolt'];
    reloadAt(-1, { mag: 100, mods });
    const start = BELT_PATH[7][1], end = BELT_PATH[6][1];
    const link = links().find(o => o.position.y === start)!;
    reloadAt(-1, { mag: 99, mods, sinceFire: 0 });
    expect(link.position.y).toBeCloseTo(start);
    reloadAt(-1, { mag: 99, mods, sinceFire: 0.025 });
    expect(link.position.y).toBeGreaterThan(start);
    expect(link.position.y).toBeLessThan(end);
    reloadAt(-1, { mag: 99, mods, sinceFire: 0.05 });
    expect(link.position.y).toBeCloseTo(end);
    reloadAt(-1, { mag: 98, mods });
    expect(link.position.y).toBeCloseTo(BELT_PATH[5][1]);
  });

  it('runs out of visible links and refills only as far as the reserve allows', () => {
    for (let left = 4; left >= 0; left--) {
      const { parts } = reloadAt(-1, { mag: BELT_PATH.length + left, mods: ['flailBox'] });
      expect(WINDOW_LINKS.filter(name => parts[name]!.visible)).toHaveLength(left);
      expect(parts.windowBelt!.visible).toBe(left > 0);
    }
    const { parts } = reloadAt(-1, { mag: 5, mods: ['flailBox'] });
    expect(links()).toHaveLength(5);
    expect(parts.windowBelt!.visible).toBe(false);
    reloadAt(-1);
    expect(parts.belt!.visible).toBe(false);
    expect(links()).toHaveLength(0);
    reloadAt(0.49, { reserve: 6 });
    expect(links()).toHaveLength(3);
    reloadAt(0.56, { reserve: 6 });
    expect(parts.leader!.position.y).toBeGreaterThan(BELT_PATH[0][1] + 0.025);
    expect(links().some(link => link.position.equals(parts.leader!.position))).toBe(true);
    reloadAt(0.61, { reserve: 6 });
    expect(links()).toHaveLength(6);
    expect(parts.leader!.position.y).toBeCloseTo(BELT_PATH[0][1]);
    expect(parts.countStd!.scale.y).toBeCloseTo(0.06);
  });

  it('gathers a partial belt, skips that reach when empty and resets on interruption', () => {
    expect(steps(reloadAt(0.13))).not.toContain('beltHold');
    expect(steps(reloadAt(0.13, { mag: 7 }))).toContain('beltHold');
    reloadAt(0.32, { mag: 7 });
    expect(def.model.parts.belt!.visible).toBe(false);
    const rest = reloadAt(-1, { mag: 7 });
    expect(steps(rest)).toHaveLength(0);
    expect(rest.parts.cover!.rotation.x).toBeCloseTo(0);
    expect(rest.parts.belt!.visible).toBe(true);
    expect(links()).toHaveLength(7);
  });

  it('grows the 200 box out sideways, not down: wider than the 100 pouch, about as deep under the gun', () => {
    def.model.resetParts();
    def.model.root.updateMatrixWorld(true);
    const size = (name: string) => new THREE.Box3().setFromObject(def.model.parts[name]!).getSize(new THREE.Vector3());
    const std = size('boxStd');
    const ext = size('boxExt');
    // It was 7 cm wide and 15.6 cm deep under the gun: it only got taller (owner, 2026-12-03).
    expect(ext.x).toBeGreaterThan(std.x * 1.5);
    expect(ext.y).toBeLessThan(std.y + 0.01);
    expect(ext.x * ext.y * ext.z).toBeGreaterThan(std.x * std.y * std.z * 1.8);
  });

  it('takes the wider box by its own outer face on the reload', () => {
    const a = reloadAt(0.14, { mods: ['flailBox'] });
    expect(steps(a)).toContain('boxHoldExt');
    expect(steps(reloadAt(0.14))).toContain('boxHold');
    expect(steps(reloadAt(0.14))).not.toContain('boxHoldExt');
  });

  it('keeps the right glove and handle on the opposite side from the moving belt', () => {
    const fits: ModId[][] = [[], ['flailBox', 'flailBolt', 'flailHeavy']];
    for (const mods of fits) {
      for (const p of [0.8, 0.82, 0.84, 0.855, 0.885]) {
        const a = reloadAt(p, { mag: 24, mods });
        def.model.root.updateMatrixWorld(true);
        const handle = new THREE.Box3().setFromObject(a.parts.charge!);
        const belt = new THREE.Box3().setFromObject(a.parts.belt!);
        expect(handle.min.x).toBeGreaterThan(belt.max.x);
        expect(def.model.sockets.chargeHold!.getWorldPosition(new THREE.Vector3()).x).toBeGreaterThan(0);
        expect(steps(a)).not.toContain('chargeHold');
        expect(steps(a).at(-1)).toBe('gripL');
        expect(a.left.weights[a.left.steps - 1]).toBe(1);
        expect(a.right.names.slice(0, a.right.steps)).toContain(p <= 0.84 ? 'chargeHold' : 'chargeRelease');
      }
      expect(reloadAt(0.98, { mods }).right.steps).toBe(0);
    }
  });

  it('holds the gun steady as the right hand pulls, releases and lets the handle slam home', () => {
    const start = reloadAt(0.78);
    const home = start.parts.charge!.position.z;
    const rear = reloadAt(0.845);
    const travel = rear.parts.charge!.position.z - home;
    expect(travel).toBeGreaterThan(0.09);
    const { chargeHold, chargeRelease } = def.model.sockets;
    const separation = () => chargeHold!.getWorldPosition(new THREE.Vector3())
      .distanceTo(chargeRelease!.getWorldPosition(new THREE.Vector3()));
    expect(separation()).toBeLessThan(0.001);
    expect(reloadAt(0.878).parts.charge!.position.z).toBeCloseTo(home + travel);
    expect(reloadAt(0.888).parts.charge!.position.z).toBeGreaterThan(home + travel / 2);
    const shut = reloadAt(0.898);
    expect(shut.parts.charge!.position.z).toBeCloseTo(home, 5);
    expect(separation()).toBeCloseTo(travel, 5);
    expect(shut.right.names[0]).toBe('chargeRelease');
    expect(shut.right.nudge.x).toBeGreaterThan(0.04);
    for (const pose of [rear, shut]) {
      expect(pose.gunP.x).toBeCloseTo(start.gunP.x, 5);
      expect(pose.gunP.y).toBeCloseTo(start.gunP.y, 5);
    }
  });

  it('puts each optic\'s sight point on the cover where the cover puts it, centred over the bore', () => {
    def.model.resetParts();
    def.model.root.updateMatrixWorld(true);
    for (const id of ['flailDot', 'flailHolo', 'flailAcog'] as const) {
      const look = def.mods![id]!;
      expect(look.sight![0]).toBe(0);
      expect(look.rear).toBeNull();
      // Above the irons' line, so the post sits under the picture.
      expect(look.sight![1]).toBeGreaterThan(def.sight![1]);
    }
    expect(def.mods!.flailAcog!.eye!.socket).toBe('acogEye');
  });

  it('holds the handguard with the shared support frame', () => {
    expect(def.left!.pose).toBe(HANDS.support);
    const socket = def.model.sockets[def.left!.socket]!;
    expect(new THREE.Vector3(0, -1, 0).applyQuaternion(socket.quaternion).y).toBeGreaterThan(0.7);
  });

  it('reloads as a belt-fed gun: cover up, the box away, the belt laid, cover down, the handle racked', () => {
    const restZ = reloadAt(-1).parts.charge!.position.z;
    let a = reloadAt(0.1);
    expect(def.model.parts.cover!.rotation.x).toBeLessThan(-0.5);
    expect(steps(a)).toContain('coverHold');
    a = reloadAt(0.32);
    expect(def.model.parts.box!.visible).toBe(false);
    expect(def.model.parts.belt!.visible).toBe(false);
    a = reloadAt(0.55);
    expect(def.model.parts.box!.visible).toBe(true);
    expect(def.model.parts.box!.position.y).toBeGreaterThan(-0.02);
    expect(steps(a)).toContain('beltHold');
    a = reloadAt(0.75);
    expect(def.model.parts.cover!.rotation.x).toBeCloseTo(0, 6);
    a = reloadAt(0.845);
    expect(def.model.parts.charge!.position.z).toBeGreaterThan(restZ + 0.02);
    expect(a.right.names.slice(0, a.right.steps)).toContain('chargeRelease');
    reloadAt(-1);
  });
});
