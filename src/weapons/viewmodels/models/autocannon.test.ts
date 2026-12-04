/** The autocannon's look (2026-12-03): its long recoil, the flat brake, and the sight off the left flank. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { WEAPONS } from '../../data';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { autocannonDef, cannonHit, cannonShudder, cannonSlam } from './autocannon';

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
  // The ammo readout draws to a canvas: a stand-in that takes every call, for this build only.
  const any: unknown = new Proxy(() => any, { get: () => any, apply: () => any });
  const g = globalThis as { document?: unknown };
  g.document = { createElement: () => ({ getContext: () => any }) };
  try {
    cannon = autocannonDef(new Kit(mats));
  } finally {
    delete g.document;
  }
});

function pose(sinceFire: number): Anim {
  const anim = new Anim();
  anim.model = cannon.model;
  anim.parts = cannon.model.parts;
  anim.sinceFire = sinceFire;
  anim.mag = anim.magSize = 3;
  anim.reload = -1;
  cannon.model.resetParts();
  cannon.animate(anim);
  return anim;
}

function size(part: THREE.Object3D): THREE.Vector3 {
  cannon.model.resetParts();
  cannon.model.root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(part).getSize(new THREE.Vector3());
}

describe('the autocannon\'s long recoil', () => {
  it('is right back within a frame, hangs on the buffer, and is home again before the next shot', () => {
    expect(cannonSlam(0)).toBe(0);
    expect(cannonSlam(0.014)).toBeCloseTo(1, 5);
    for (let t = 0.014; t <= 0.1; t += 0.005) expect(cannonSlam(t)).toBeGreaterThan(0.9);
    let last = cannonSlam(0.1);
    for (let t = 0.11; t <= 0.27; t += 0.01) {
      const now = cannonSlam(t);
      expect(now).toBeLessThan(last);
      last = now;
    }
    // Into battery with a small overshoot forward, and still by the time the gun can fire again.
    expect(Math.min(...[0.28, 0.29, 0.3].map(cannonSlam))).toBeLessThan(0);
    expect(Math.min(...[0.28, 0.29, 0.3].map(cannonSlam))).toBeGreaterThan(-0.07);
    expect(cannonSlam(0.36)).toBe(0);
    expect(cannonSlam(WEAPONS.autocannon.interval)).toBe(0);
  });

  it('runs the barrel 23 cm back and squashes the spring into the gap that is left', () => {
    const parts = cannon.model.parts;
    pose(99);
    const rest = parts.barrel!.position.z;
    expect(parts.spring!.scale.z).toBeCloseTo(1, 5);
    pose(0.014);
    expect(parts.barrel!.position.z - rest).toBeCloseTo(0.23, 4);
    expect(parts.spring!.scale.z).toBeGreaterThan(0.08);
    expect(parts.spring!.scale.z).toBeLessThan(0.2);
    // Both barrels ride it.
    expect(parts.longBarrel!.parent).toBe(parts.barrel);
    expect(parts.stdBrake!.parent).toBe(parts.barrel);
  });
});

describe('the autocannon\'s blow', () => {
  it('shoves and judders the whole gun on the shot, and has it all back before the next one', () => {
    expect(cannonHit(0.012)).toBeCloseTo(1, 5);
    expect(cannonHit(0.1)).toBeGreaterThan(0.2);
    expect(Math.max(...[0.01, 0.02, 0.03, 0.04].map(t => Math.abs(cannonShudder(t))))).toBeGreaterThan(0.4);
    for (let t = 0.4; t <= WEAPONS.autocannon.interval; t += 0.01) {
      expect(cannonHit(t)).toBe(0);
      expect(cannonShudder(t)).toBe(0);
    }
    // No roll or twist from the model's own motion: only the rig's small random spring may tip it.
    for (let t = 0; t <= 0.45; t += 0.005) {
      const a = pose(t);
      expect(Math.abs(a.gunR.y)).toBeLessThan(1e-9);
      expect(Math.abs(a.gunR.z)).toBeLessThan(1e-9);
    }
    const rest = pose(WEAPONS.autocannon.interval);
    expect(rest.gunP.length()).toBeLessThan(1e-6);
    expect(Math.abs(rest.gunR.x)).toBeLessThan(1e-6);
  });

  it('fires 2.2 shells a second', () => {
    expect(WEAPONS.autocannon.interval).toBe(0.45);
  });
});

describe('the autocannon\'s look', () => {
  it('has a flat box of a brake, wider than tall, on both barrels', () => {
    const std = size(cannon.model.parts.stdBrake!);
    expect(std.x).toBeGreaterThan(0.17);
    expect(std.x).toBeGreaterThan(std.y * 1.8);
    expect(std.z).toBeGreaterThan(std.x);
    // The long barrel's part is taller by its locking collar at the joint, so the margin is smaller.
    const long = size(cannon.model.parts.longBarrel!);
    expect(long.x).toBeGreaterThan(long.y * 1.5);
  });

  it('carries a barrel at least 7 cm across', () => {
    const barrel = cannon.model.parts.barrel!;
    const own = new THREE.Box3();
    cannon.model.resetParts();
    cannon.model.root.updateMatrixWorld(true);
    // The barrel's own meshes, without the brake or the long barrel that hang off it.
    for (const child of barrel.children) {
      if (child.name === 'stdBrake' || child.name === 'longBarrel') continue;
      own.expandByObject(child);
    }
    expect(own.getSize(new THREE.Vector3()).x).toBeGreaterThan(0.07);
  });

  it('puts the scope\'s eye off the left flank, clear of the clip in the top', () => {
    const eye = cannon.scopeEye!;
    expect(eye[0]).toBeLessThan(-0.1);
    const clip = new THREE.Box3().setFromObject(cannon.model.parts.clip!);
    expect(eye[0]).toBeLessThan(clip.min.x - 0.05);
  });
});
