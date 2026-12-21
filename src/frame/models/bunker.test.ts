import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { ModelMaterials } from '../../progression/modelkit';
import { Gun } from '../../vehicles/guns';
import { stakeStroke } from '../arms/motion';
import { gauntlet } from './armor';
import { BUNKER_ARM, BUNKER_SPIKE_LENGTH } from './bunker';
import { frameBuilder } from './shared';

it('holds the bore on the same entry and exit line through torso lean with either arm', () => {
  const ctx = { render: { materials: { patch: (m: THREE.Material) => m } } } as unknown as Ctx;
  const axis = new THREE.Vector3(0.23, -0.15, -1).normalize();
  const at = new THREE.Vector3(0, 3.8, -5);
  for (const mirror of [false, true]) {
    const gun = new Gun(new ModelMaterials(ctx), new THREE.Scene(), BUNKER_ARM, mirror);
    const pivot = at.clone().addScaledVector(axis, -4);
    gun.point(pivot, 0, 0, 0);
    gun.plant(at, 1, axis);
    gun.root.position.y -= 0.55;
    gun.alignStroke();
    expect(gun.bore(new THREE.Vector3()).distanceTo(axis)).toBeLessThan(1e-5);
    expect(gun.muzzle(new THREE.Vector3()).sub(at).cross(axis).length()).toBeLessThan(1e-5);
    gun.dispose();
  }
});

it('keeps the entire sliding stake clear of the wrist and both end stops outside the guides', () => {
  const fixed = frameBuilder(), moving = frameBuilder();
  BUNKER_ARM.build(fixed);
  gauntlet(fixed, -1, false); // Also fitted by ArmRack.
  BUNKER_ARM.moving(moving);
  const housing = new THREE.Mesh(fixed.solidGeometry()!, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const stake = moving.solidGeometry()!;
  housing.geometry.computeBoundingBox();
  stake.computeBoundingBox();
  const { min, max } = housing.geometry.boundingBox!;
  const [x, y, tip] = BUNKER_ARM.muzzle;
  expect(stake.boundingBox!.min.z).toBeCloseTo(tip);
  expect(stake.boundingBox!.max.z - tip).toBeCloseTo(BUNKER_SPIKE_LENGTH);
  const overhang = stake.boundingBox!.max.z - max.z;
  expect(stake.boundingBox!.max.z).toBeCloseTo(6.1);
  expect(overhang).toBeCloseTo(4.54);
  expect(overhang + stakeStroke.pile.depth).toBeGreaterThan(0.45); // Full rear collar stays outside.

  // Project the swept portion of the shank onto the eight bearing flats.
  // Only the section from front guide at full cock to rear guide at full drive can enter the bore.
  const p = stake.getAttribute('position');
  let radius = 0;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) < min.z - 0.51 || p.getZ(i) > max.z - stakeStroke.pile.depth) continue;
    const u = Math.abs(p.getX(i) - x), v = Math.abs(p.getY(i) - y);
    radius = Math.max(radius, u, v, (u + v) / Math.SQRT2);
  }
  expect(radius).toBeGreaterThan(0.23);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, tip), new THREE.Vector3(0, 0, 1));
  expect(ray.intersectObject(housing)).toHaveLength(0);
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const a = Math.cos(angle), b = Math.sin(angle);
    for (let j = -4; j <= 4; j++) {
      const r = radius + 0.005, t = j / 4 * r * Math.tan(Math.PI / 8);
      ray.ray.origin.set(x + a * r - b * t, y + b * r + a * t, tip);
      expect(ray.intersectObject(housing)).toHaveLength(0);
    }
  }
  stake.dispose();
  housing.material.dispose();
  housing.geometry.dispose();
});
