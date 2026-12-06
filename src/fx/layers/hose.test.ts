import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { heartbeat } from '../../gore/spurt';
import {
  BLOOD_HOSE,
  BLOOD_STRIDE,
  bloodEndTaper,
  bloodHoseWidth,
  HoseLayer,
  hoseWidth,
  WOUND_TAPER_LEN,
  WOUND_TAPER_MIN,
} from './hose';
import type { FxUniforms } from './shared';

function fxUniforms(): FxUniforms {
  return {
    uTime: { value: 0 },
    uFogColor: { value: new THREE.Color(0x111111) },
    uFogDensity: { value: 0.01 },
    uFogAmount: { value: 0 },
  } as unknown as FxUniforms;
}

describe('BLOOD_HOSE style & pulse width', () => {
  it('uses bright arterial scarlet albedo targets without touching palette.ts', () => {
    const thin = BLOOD_HOSE.uniforms.uThin!.value as THREE.Vector3;
    const core = BLOOD_HOSE.uniforms.uCore!.value as THREE.Vector3;
    expect(thin.x).toBeCloseTo(0.42, 2);
    expect(thin.y).toBeCloseTo(0.012, 3);
    expect(thin.z).toBeCloseTo(0.012, 3);
    expect(core.x).toBeCloseTo(0.14, 2);
    expect(core.y).toBeCloseTo(0.003, 3);
    expect(core.z).toBeCloseTo(0.004, 3);
    expect(BLOOD_HOSE.lit).toBe(true);
    expect(BLOOD_HOSE.stride).toBe(BLOOD_STRIDE);
  });

  it('scales linearly in push with neck slug <= 5 cm at wound (<= 6.5 cm spread), ~3.5 cm limb, ~2 cm neck, and slug/neck >= 1.8', () => {
    const peakPush = heartbeat(0);
    const neckPush = heartbeat(0.92);
    const neckSlugWound = bloodHoseWidth(0, 1.35);
    const neckSlugSpread = bloodHoseWidth(0.6, 1.35);
    const limbSlugWound = bloodHoseWidth(0, 1.0);
    const neckThin = bloodHoseWidth(0, 1.35 * 0.44);

    expect(neckSlugWound).toBeLessThanOrEqual(0.05);
    expect(neckSlugWound).toBeGreaterThan(0.038);
    expect(neckSlugSpread).toBeLessThanOrEqual(0.065);
    expect(limbSlugWound).toBeGreaterThan(0.03);
    expect(limbSlugWound).toBeLessThan(0.04);
    expect(neckThin).toBeGreaterThan(0.015);
    expect(neckThin).toBeLessThan(0.025);
    expect(neckSlugWound / neckThin).toBeGreaterThanOrEqual(1.8);

    // Linear in push (no squaring): equal steps in push produce equal steps in width.
    const d1 = bloodHoseWidth(0, 0.85) - bloodHoseWidth(0, 0.45);
    const d2 = bloodHoseWidth(0, 1.25) - bloodHoseWidth(0, 0.85);
    expect(d2 / d1).toBeCloseTo(1.0, 3);

    // Direct heartbeat peak/trough ratio still maintains >= 1.8x slug-to-neck ratio.
    const slugW = bloodHoseWidth(0.12, peakPush);
    const neckW = bloodHoseWidth(0.12, neckPush);
    expect(slugW / neckW).toBeGreaterThanOrEqual(1.8);
    expect(bloodHoseWidth(0.2, peakPush * 1.2) / bloodHoseWidth(0.2, neckPush * 1.2)).toBeGreaterThanOrEqual(1.8);
  });

  it('tapers the wound end to ~40% over the first ~3 cm and rounds the far tip', () => {
    expect(bloodEndTaper(0, 1.0, true)).toBeCloseTo(WOUND_TAPER_MIN, 4);
    expect(bloodEndTaper(WOUND_TAPER_LEN * 0.5, 1.0, true)).toBeGreaterThan(WOUND_TAPER_MIN);
    expect(bloodEndTaper(WOUND_TAPER_LEN * 0.5, 1.0, true)).toBeLessThan(1);
    expect(bloodEndTaper(WOUND_TAPER_LEN + 0.001, 1.0, true)).toBeCloseTo(1, 4);
    expect(bloodEndTaper(0.5, 0, true)).toBeLessThan(0.5);
  });
});

describe('HoseLayer meshing', () => {
  it('meshes blood rope with wound taper, pulse slug variation, and rounded end caps while keeping Kiln 6-float path intact', () => {
    const bloodLayer = new HoseLayer(new THREE.Scene(), fxUniforms(), BLOOD_HOSE);
    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    cam.position.set(0, 1.2, 3);
    cam.lookAt(0, 1.2, 0);

    // Straight horizontal rope starting at wound (age 0), pulsing high -> low -> high.
    const pts = [
      { x: 0.0, y: 1.2, z: 0, age: 0.0, serial: 10, brk: 1, push: heartbeat(0) },
      { x: 0.12, y: 1.2, z: 0, age: 0.04, serial: 9.65, brk: 0, push: heartbeat(0) },
      { x: 0.24, y: 1.2, z: 0, age: 0.08, serial: 9.3, brk: 0, push: heartbeat(0.92) },
      { x: 0.36, y: 1.2, z: 0, age: 0.12, serial: 8.95, brk: 0, push: heartbeat(0) },
    ];
    const chain = new Float32Array(pts.length * BLOOD_STRIDE);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const o = i * BLOOD_STRIDE;
      chain[o] = p.x;
      chain[o + 1] = p.y;
      chain[o + 2] = p.z;
      chain[o + 3] = p.age;
      chain[o + 4] = p.serial;
      chain[o + 5] = p.brk;
      chain[o + 6] = p.push;
    }

    bloodLayer.draw(chain, pts.length, cam.position);
    expect(bloodLayer.mesh.visible).toBe(true);
    expect(bloodLayer.mesh.material).toBeInstanceOf(THREE.MeshStandardMaterial);

    const geom = bloodLayer.mesh.geometry;
    const strip = geom.getAttribute('aS') as THREE.BufferAttribute;
    const endAttr = geom.getAttribute('aEnd') as THREE.BufferAttribute;
    const sideAttr = geom.getAttribute('aSide') as THREE.BufferAttribute;
    expect(endAttr).toBeDefined();
    expect(sideAttr).toBeDefined();

    // Sample half-widths (aS.w) at start (wound), first slug, neck, and second slug.
    // 4 points -> 3 segments * SUB(3) + 1 = 10 cross-sections (2 verts each).
    const halfWidthAt = (sec: number) => strip.getW(sec * 2);
    const woundHw = halfWidthAt(0);
    const slug1Hw = halfWidthAt(3); // x = 0.12, push = peak
    const neckHw = halfWidthAt(6);  // x = 0.24, push = trough
    expect(woundHw / slug1Hw).toBeCloseTo(WOUND_TAPER_MIN, 1);
    expect(slug1Hw / neckHw).toBeGreaterThanOrEqual(1.8);

    // Rounded caps: start has aEnd.x = 0, interior has >= 1 (clamped to 1 in frag), far tip has aEnd.y = 0.
    expect(endAttr.getX(0)).toBe(0);
    expect(endAttr.getX(6)).toBeGreaterThanOrEqual(1);
    expect(endAttr.getY(6)).toBeGreaterThanOrEqual(1);
    expect(endAttr.getY(18)).toBe(0);

    // Kiln default HoseLayer still uses 6-float stride and ShaderMaterial untouched.
    const kilnLayer = new HoseLayer(new THREE.Scene(), fxUniforms());
    const kilnChain = new Float32Array(2 * 6);
    kilnChain.set([0, 1, 0, 0, 1, 1, 0.5, 1, 0, 0.2, 0.65, 0]);
    kilnLayer.draw(kilnChain, 2, cam.position);
    expect(kilnLayer.mesh.visible).toBe(true);
    expect(kilnLayer.mesh.material).toBeInstanceOf(THREE.ShaderMaterial);
    expect(hoseWidth(0.2, 0)).toBeGreaterThan(0.1);
  });
});
