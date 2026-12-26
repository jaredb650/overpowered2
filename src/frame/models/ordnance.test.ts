import { Mesh, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { GunSpec } from '../../vehicles/guns';
import { CANNON_ARM } from './cannon40';
import { CLUSTER_ARM } from './cluster';
import { GRENADE_ARM } from './grenade';
import { HOWITZER_ARM } from './howitzer105';
import { ROTARY_ARM } from './rotary';
import { createFrameBuilder } from './shared';
import { SHOULDER_MODELS } from './shoulders';
import { SHOTGUN_ARM } from './shotgun';
import { VULCAN30_ARM } from './vulcan30';

// Check the assembled barrel, since a solid clamp or jacket can cap an otherwise hollow muzzle.
function checkBore(mesh: Mesh, x: number, y: number, radius: number, lipRadius: number): void {
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, 1));
  const surface = (dx: number, dy: number) => {
    ray.ray.origin.set(x + dx, y + dy, -6);
    const hit = ray.intersectObject(mesh)[0];
    expect(hit).toBeDefined();
    return hit.point.z;
  };
  const lip = surface(lipRadius, 0);
  // Aim just off the center vertex of the back plate to avoid a triangle seam.
  const back = surface(0.01 * radius, 0.01 * radius);
  expect(back - lip).toBeGreaterThan(0.04);
  expect(back - lip).toBeLessThan(0.55);
  // Brake plates can clip just one edge of the opening.
  for (const [dx, dy] of [[0.96, 0], [-0.96, 0], [0, 0.96], [0, -0.96]]) {
    expect(surface(dx * radius, dy * radius)).toBeCloseTo(back, 3);
  }
}

function checkBarrels(spec: GunSpec, radius: number, lipRadius: number, count = 1, pitch = 0, start = 0): void {
  const b = createFrameBuilder();
  spec.build(b);
  spec.moving(b);
  const mesh = new Mesh(b.solidGeometry()!);
  for (let i = 0; i < count; i++) {
    const a = start + 2 * Math.PI * i / count;
    checkBore(mesh, spec.muzzle[0] + Math.cos(a) * pitch, spec.muzzle[1] + Math.sin(a) * pitch, radius, lipRadius);
  }
}

describe('Frame ballistic arm models', () => {
  it('keeps all six rotary bores open', () => checkBarrels(ROTARY_ARM, 0.036, 0.05, 6, 0.165));
  it('keeps all three 30 mm bores open', () => checkBarrels(VULCAN30_ARM, 0.058, 0.08, 3, 0.168, -Math.PI / 2));
  it('recesses the autocannon bore', () => checkBarrels(CANNON_ARM, 0.077, 0.10));
  it('recesses the howitzer bore', () => checkBarrels(HOWITZER_ARM, 0.142, 0.17));
  it('recesses the bomblet cannon bore', () => checkBarrels(CLUSTER_ARM, 0.25, 0.28));
  it('recesses the shotgun bore', () => checkBarrels(SHOTGUN_ARM, 0.125, 0.15));
  it('recesses the grenade launcher bore', () => checkBarrels(GRENADE_ARM, 0.125, 0.16));
});

describe('Frame shoulder barrels', () => {
  it('keeps all sixteen Metal Storm cells open', () => {
    const b = createFrameBuilder();
    SHOULDER_MODELS.storm(b);
    const mesh = new Mesh(b.solidGeometry()!);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        checkBore(mesh, (col - 1.5) * 0.235, (row - 1.5) * 0.165 + 0.03, 0.042, 0.055);
      }
    }
  });

  it('keeps all four Gatling bores open', () => {
    const b = createFrameBuilder();
    SHOULDER_MODELS.shoulderGatling(b);
    const mesh = new Mesh(b.solidGeometry()!);
    const offset = 0.115 / Math.SQRT2;
    for (const x of [-offset, offset]) {
      for (const y of [-offset, offset]) checkBore(mesh, x, 0.18 + y, 0.028, 0.04);
    }
  });
});
