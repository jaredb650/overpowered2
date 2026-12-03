import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { HANDS } from '../poses';
import { flailDef } from './flail';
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

function reloadAt(p: number): Anim {
  const a = new Anim();
  a.model = def.model;
  a.parts = def.model.parts;
  a.reload = p;
  a.mag = 0;
  a.magSize = 100;
  def.model.resetParts();
  def.animate(a);
  return a;
}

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
    // Every look is built in, hidden until fitted: base + optics/boxes (~29.5k) plus flailLong and flailDouble (~55k total).
    expect(def.model.triangles).toBeLessThan(60000);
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
    const steps = (a: Anim) => a.left.names.slice(0, a.left.steps);
    const a = new Anim();
    a.model = def.model;
    a.parts = def.model.parts;
    a.reload = 0.14;
    a.mag = 0;
    a.magSize = 100;
    a.mods = new Set(['flailBox']);
    def.model.resetParts();
    def.animate(a);
    expect(steps(a)).toContain('boxHoldExt');
    expect(steps(reloadAt(0.14))).toContain('boxHold');
    expect(steps(reloadAt(0.14))).not.toContain('boxHoldExt');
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
    const steps = (a: Anim) => a.left.names.slice(0, a.left.steps);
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
    expect(def.model.parts.charge!.position.z).toBeGreaterThan(-0.168 + 0.02);
    expect(steps(a)).toContain('chargeHold');
    reloadAt(-1);
  });
});
