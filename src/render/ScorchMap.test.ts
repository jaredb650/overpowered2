import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Decals, RING_CAPACITY } from './Decals';
import { Flag } from './decalSheet';
import { SCORCH_TILES, SCORCH_TILE_SPAN, scorchTileKey } from './ScorchMap';
import type { MaterialPatcher } from './materials/patch';
import type { BakedSet } from './materials/TextureBaker';

const patcher = { apply: (m: THREE.MeshStandardMaterial) => m } as unknown as MaterialPatcher;
const atlas = { albedo: null, surface: null } as unknown as BakedSet;

function fakeRenderer() {
  const r = {
    draws: 0,
    clears: 0,
    setRenderTarget() {},
    getRenderTarget: () => null,
    getClearColor: (c: THREE.Color) => c,
    getClearAlpha: () => 0,
    setClearColor() {},
    clear() { r.clears++; },
    render() { r.draws++; },
  };
  return r as unknown as THREE.WebGLRenderer & { draws: number; clears: number };
}

function makeDecals(t = 0) {
  const d = new Decals(patcher, atlas);
  const tick = (to: number) => d.update(to, null as unknown as THREE.Texture, new THREE.PerspectiveCamera());
  tick(t);
  return { d, tick };
}

describe('ScorchMap persistent floor charring tiles', () => {
  it('partitions floor space into 16 level-separated tiles matching ring capacity', () => {
    expect(SCORCH_TILES).toBe(16);
    expect(RING_CAPACITY.scorchFloor).toBe(SCORCH_TILES);
    expect(SCORCH_TILE_SPAN).toBeGreaterThan(15);
    expect(scorchTileKey(1, 0, 1)).toEqual(scorchTileKey(SCORCH_TILE_SPAN - 1, 0.005, 2));
    expect(scorchTileKey(1, 0, 1)).not.toEqual(scorchTileKey(SCORCH_TILE_SPAN + 1, 0, 1));
    expect(scorchTileKey(1, 0, 1)).not.toEqual(scorchTileKey(1, 3.2, 1));
  });

  it('stamps floor scorches and shows ScorchFloor quads on flush', () => {
    const { d, tick } = makeDecals(1);
    const r = fakeRenderer();

    d.stampScorchFloor(6, 0, 6, 2.0, 0.9, false);
    expect(d.scorchFloor.pending).toBe(1);
    d.scorchFloor.flush(r);
    expect(d.scorchFloor.pending).toBe(0);
    expect(d.scorchFloor.stampedCount).toBe(1);
    expect(d.scorchFloor.liveTiles).toBe(1);
    expect(r.draws).toBe(1);

    const tileIdx = [...Array(SCORCH_TILES).keys()].find(i => d.scorchFloor.tileAt(i) !== null)!;
    const slot = d.base('scorchFloor') + tileIdx;
    const flag = Math.floor((d.mesh.geometry.getAttribute('aDecal').array as Float32Array)[slot * 4 + 2]!) % 8;
    expect(flag).toBe(Flag.ScorchFloor);

    // A stamp crossing a tile border draws into multiple adjacent tiles.
    d.stampScorchFloor(SCORCH_TILE_SPAN - 0.1, 0, 6, 1.5, 0.85, true);
    tick(2);
    d.scorchFloor.flush(r);
    expect(d.scorchFloor.liveTiles).toBe(2);
    expect(r.draws).toBe(3);
  });

  it('lays a tile on the floor that was stamped, not at its level\'s rounded height (the Test Range floor is at 1 cm)', () => {
    const { d } = makeDecals(1);
    const r = fakeRenderer();
    // 0.01 is half way between the 0 and 0.02 levels: rounded, the quad sat a centimetre over the floor and the decals'
    // depth test threw it away at any shallow angle (gore overhaul 2, stage 3a).
    d.stampScorchFloor(6, 0.01, 6, 1.5, 0.9, false);
    d.scorchFloor.flush(r);
    const tileIdx = [...Array(SCORCH_TILES).keys()].find(i => d.scorchFloor.tileAt(i) !== null)!;
    const slot = d.base('scorchFloor') + tileIdx;
    const m = d.mesh.instanceMatrix.array as Float32Array;
    expect(m[slot * 16 + 13]).toBeCloseTo(0.01 + 0.0005, 6);
  });

  it('evicts the least-recently-used tile past the tile limit and resets cleanly on clear()', () => {
    const { d, tick } = makeDecals(0);
    const r = fakeRenderer();
    d.scorchFloor.tileLimit = 4;

    for (let i = 0; i < 6; i++) {
      tick(i + 1);
      d.stampScorchFloor(i * SCORCH_TILE_SPAN + 6, 0, 6, 1.5, 0.9, false);
      d.scorchFloor.flush(r);
    }
    expect(d.scorchFloor.liveTiles).toBe(4);
    expect(d.scorchFloor.evicted).toBe(2);

    d.clear();
    expect(d.scorchFloor.liveTiles).toBe(0);
    expect(d.scorchFloor.stampedCount).toBe(0);
    expect(d.scorchFloor.evicted).toBe(0);
  });
});
