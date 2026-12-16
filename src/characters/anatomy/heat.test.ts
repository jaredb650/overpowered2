import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore5 } from '../../core/gore5';
import { createCharacterMaterial, type SurfaceOptions } from '../material';
import { heatPull } from './heat';
import { createInteriorMaterial } from './interior';
import type { LooseEdge } from './looseMaterial';
import { ROWS } from './garment';

const edge: LooseEdge = {
  centre: new THREE.Vector3(), normal: new THREE.Vector3(0, 0, 1),
  bone: 0, slot: 0, hits: 2, start: 0, end: 6,
};
const ctx = { render: {} } as unknown as Ctx;
const detail = new THREE.Texture();
const surface = (options: Partial<SurfaceOptions> = {}) => createCharacterMaterial(ctx, {
  detail, atlasA: null, atlasB: null, extraBase: 0, wounds: true, woundDiscard: true, ...options,
});
const inside = () => createInteriorMaterial(ctx, detail, 0);
const heated = (m: THREE.MeshStandardMaterial) => m.defines?.OP2_TEAR_HEAT === 1;

describe('heat in fitted layers', () => {
  it('pulls each rail of a fold toward its own anchor, leaving the preceding wall intact', () => {
    const p = [
      1, 1, 1, 0, 0, 0, 0.008, 0, 0.004, 0.0162, 0, 0.0121,
      0, 0.01, 0, 0.004, 0.01, -0.002, 0.013, 0.009, -0.008,
    ];
    const pull = heatPull(p, [{ ...edge, start: 1, end: 7, spans: [{ first: 1, key: 'fold', rows: 3, width: 2 }] }]);
    expect(pull.byteLength).toBe(p.length);
    expect([...pull]).toEqual([
      0, 0, 0, 0, 0, 0, -8, 0, -4, -16, 0, -12,
      0, 0, 0, -4, 0, 2, -13, 1, 8,
    ]);
  });

  it('tightens an intact bridge across its chord and retracts a broken end back to its own root', () => {
    const span = { first: 0, key: 'bridge', rows: 3, width: 2 };
    const p = [0, 0, 0, 0, 0.01, 0, 0.02, -0.002, 0.006, 0.02, 0.012, 0.008, 0.04, 0, 0.004, 0.04, 0.01, 0.004];
    const band = (side: number) => heatPull(p, [{ ...edge, spans: [{ ...span, side }] }]);
    expect([...band(0)]).toEqual([0, 0, 0, 0, 0, 0, 0, 2, -4, 0, -2, -6, 0, 0, 0, 0, 0, 0]);
    for (const half of [-1, 1]) expect([...band(half)]).toEqual([
      0, 0, 0, 0, 0, 0, -20, 2, -6, -20, -2, -8, -40, 0, -4, -40, 0, -4,
    ]);
  });

  it('keeps all three cloth roots fixed and saturates a long fold without wrapping', () => {
    const p = Array.from({ length: ROWS * 3 }, (_, i) => [i % ROWS * 0.05, 1 - i % ROWS * 0.05, i]).flat();
    const pull = heatPull(p, [{ ...edge, end: ROWS * 3, hems: [{ start: 0, azimuth: 0 }] }]);
    for (let i = 0; i < 3; i++) {
      const root = i * ROWS * 3, end = root + ROWS * 3;
      expect([...pull.subarray(root, root + 3)]).toEqual([0, 0, 0]);
      expect([...pull.subarray(end - 3, end)]).toEqual([-127, 127, -127]);
    }
  });

  it('limits both shader variants to open skin and its interior', () => {
    expect(heated(inside()) && heated(surface())).toBe(true);
    expect(heated(surface({ far: true }))).toBe(false);
    expect(heated(surface({ wounds: false, woundDiscard: false }))).toBe(false);
    expect(heated(surface({ woundDiscard: false }))).toBe(false);
    const old = Gore5.heat;
    try {
      Gore5.heat = false;
      expect(heated(inside()) || heated(surface())).toBe(false);
    } finally { Gore5.heat = old; }
  });

  it.each(['underSkin', 'fire', 'burnAway', 'burnLook', 'layeredWounds', 'tornSurfaces'] as const)(
    'respects the existing %s switch', flag => {
      const old = DevFlags[flag];
      try {
        DevFlags[flag] = false;
        expect(heated(inside()) || heated(surface())).toBe(false);
      } finally { DevFlags[flag] = old; }
    });
});
