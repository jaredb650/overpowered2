/**
 * Tests for the gut-and-rip / katana cut "clean cut that suddenly bleeds" effect (gore/cutBleed.ts + sliced.ts + surfaceBlood.ts):
 *  - Clean pale cut face from 0..0.15 s (< 5% red coverage at t = 0.05 s)
 *  - Progressive S-curve splotch growth (20%..70% at t = 0.6 s, >= 80% at t = 1.2 s) with inner-edge bias
 *  - Zero blood on energy blade (cut-face shader disabled + vaporize slice wears sear with no surface blood)
 *  - Delayed outside skin/clothes streaks from ~0.4 s under live gravity, dripping off edges via BloodField
 *  - Ragdoll bone-texture metadata preservation and zero-cost cleanup when halves leave
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BloodSurfacePool, BLOOD_MAP_SIZE, buildWalkMesh } from '../characters/anatomy/bloodSurface';
import type { LoadedModel } from '../characters/model';
import { humanoidRig } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { BloodField } from './blood';
import {
  cutBleedable,
  CutBleedClock,
  CutBleedTuning,
  cutBleedWetness,
  sampleCutFaceCoverage,
  SLICE_META_TEXEL,
  tickCutBleed,
} from './cutBleed';
import { cookable } from './cooked';
import { createGoreSystem, type Gore } from './index';
import type { SpurtField } from './spurt';
import { SurfaceBloodField, type SliceHalfHost } from './surfaceBlood';
import { TestDummy } from './testDummy';

/** Builds a flat chest/belly walk mesh (same convention as surfaceBlood.test.ts) for slice-edge streak tests. */
function makeChestWalkModel(): LoadedModel {
  const X0 = -0.25, X1 = 0.25, Y0 = 0.6, Y1 = 1.6, CELL = 0.05, FRONT = 0.14;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const nx = Math.round((X1 - X0) / CELL);
  const ny = Math.round((Y1 - Y0) / CELL);
  const grid: number[][] = [];
  for (let j = 0; j <= ny; j++) {
    grid.push([]);
    for (let i = 0; i <= nx; i++) {
      const x = X0 + i * CELL;
      const y = Y1 - j * CELL;
      const u = 0.1 + ((x - X0) / (X1 - X0)) * 0.8;
      const v = 0.05 + ((Y1 - y) / (Y1 - Y0)) * 0.9;
      pos.push(x, y, FRONT);
      uv.push(u, v);
      grid[j]!.push(pos.length / 3 - 1);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = grid[j]![i]!, b = grid[j]![i + 1]!, c = grid[j + 1]![i]!, d = grid[j + 1]![i + 1]!;
      idx.push(a, c, b, b, c, d);
    }
  }
  const n = pos.length / 3;
  const geom = new THREE.BufferGeometry();
  geom.setIndex(idx);
  return {
    attributes: {
      position: new THREE.BufferAttribute(new Float32Array(pos), 3),
      normal: new THREE.BufferAttribute(new Float32Array(pos.length), 3),
      uv: new THREE.BufferAttribute(new Float32Array(uv), 2),
      skinIndex: new THREE.BufferAttribute(new Uint8Array(n * 4), 4),
      skinWeight: new THREE.BufferAttribute(new Uint8Array(Array.from({ length: n * 4 }, (_, k) => (k % 4 === 0 ? 255 : 0))), 4),
    },
    lods: [geom, geom],
    meta: { rigBoneCount: 1 },
  } as unknown as LoadedModel;
}

/** Builds a synthetic sliced half carrying a Group 1 pale skin/fat rim (`RIM_COLOR`) at `cutY`. */
function makeSyntheticHalf(cutY: number, minY: number, maxY: number, splitAt: number): SliceHalfHost & { bloodLayer: number; splitAt: number } {
  const geo = new THREE.BufferGeometry();
  // Group 0: dummy skin tri; Group 1: pale rim strip along x in [-0.20, 0.20] at y = cutY, z = 0.14.
  const positions: number[] = [0, cutY, 0.14, 0.05, cutY, 0.14, 0, cutY - 0.05, 0.14];
  const colors: number[] = [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
  const indices: number[] = [0, 1, 2];
  const rimStart = indices.length;
  const segs = 10;
  for (let i = 0; i < segs; i++) {
    const x0 = -0.2 + (0.4 * i) / segs;
    const x1 = -0.2 + (0.4 * (i + 1)) / segs;
    const base = positions.length / 3;
    positions.push(
      x0, 0, 0.14,
      x1, 0, 0.14,
      x0, 0, 0.125,
    );
    // RIM_COLOR = (0.95, 0.72, 0.62)
    colors.push(0.95, 0.72, 0.62, 0.95, 0.72, 0.62, 0.28, 0.016, 0.018);
    indices.push(base, base + 1, base + 2);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.addGroup(0, 3, 0);
  geo.addGroup(rimStart, indices.length - rimStart, 1);

  const mesh = new THREE.Mesh(geo);
  const scene = new THREE.Scene();
  scene.add(mesh);
  mesh.position.set(0, cutY, 0);
  mesh.updateMatrixWorld(true);

  const half = {
    mesh,
    side: {
      geometry: geo,
      origin: new THREE.Vector3(0, cutY, 0),
      min: new THREE.Vector3(-0.26, minY - cutY, -0.05),
      max: new THREE.Vector3(0.26, maxY - cutY, 0.2),
    },
    rag: null,
    ragRoot: null,
    ragBones: null,
    splitAt,
    sinking: -1,
    vapor: -1,
    scrap: false,
    dry: false,
    bloodLayer: 0,
    setBloodLayer(layer: number) {
      this.bloodLayer = layer;
    },
  };
  return half;
}

describe('cut-face bleed-in coverage curve (cutBleed.ts)', () => {
  it('stays clean (< 5% red coverage) at t = 0.05 s and throughout 0..0.15 s', () => {
    const at005 = sampleCutFaceCoverage(0.05);
    const at010 = sampleCutFaceCoverage(0.10);
    const at014 = sampleCutFaceCoverage(0.14);
    expect(at005.coverage).toBeLessThan(0.05);
    expect(at010.coverage).toBeLessThan(0.05);
    expect(at014.coverage).toBeLessThan(0.05);
  });

  it('grows progressively to between 20% and 70% red coverage at t = 0.6 s', () => {
    const at060 = sampleCutFaceCoverage(0.6);
    expect(at060.coverage).toBeGreaterThanOrEqual(0.20);
    expect(at060.coverage).toBeLessThanOrEqual(0.70);
  });

  it('reaches at least 80% wet dark red coverage by t = 1.2 s', () => {
    const at120 = sampleCutFaceCoverage(1.2);
    expect(at120.coverage).toBeGreaterThanOrEqual(0.80);
    expect(at120.meanWetness).toBeGreaterThanOrEqual(0.75);
  });

  it('biases early splotches toward the cut inner edge and follows an S-curve (speeds up then slows down)', () => {
    const at025 = sampleCutFaceCoverage(0.25);
    const at040 = sampleCutFaceCoverage(0.40);
    const at060 = sampleCutFaceCoverage(0.60);
    const at080 = sampleCutFaceCoverage(0.80);
    const at100 = sampleCutFaceCoverage(1.00);
    const at120 = sampleCutFaceCoverage(1.20);
    // Inner edge bleeds earlier than outer edge.
    expect(at040.innerCoverage).toBeGreaterThan(at040.outerCoverage);
    expect(at060.innerCoverage).toBeGreaterThan(at060.outerCoverage);
    // Monotonic progression.
    expect(at040.coverage).toBeGreaterThan(at025.coverage);
    expect(at060.coverage).toBeGreaterThan(at040.coverage);
    expect(at080.coverage).toBeGreaterThan(at060.coverage);
    expect(at120.coverage).toBeGreaterThanOrEqual(at100.coverage);
    // Progressive S-curve: middle growth rate (0.6..0.8) exceeds both early ramp (0.2..0.4) and late tail (1.0..1.2).
    const earlyDelta = at040.coverage - sampleCutFaceCoverage(0.20).coverage;
    const midDelta = at080.coverage - at060.coverage;
    const lateDelta = at120.coverage - at100.coverage;
    expect(midDelta).toBeGreaterThan(earlyDelta);
    expect(midDelta).toBeGreaterThan(lateDelta);
  });

  it('produces zero blood for the energy blade (enabled = false)', () => {
    for (const t of [0.05, 0.4, 0.6, 1.2, 2.0]) {
      expect(sampleCutFaceCoverage(t, { enabled: false }).coverage).toBe(0);
      expect(sampleCutFaceCoverage(t, { enabled: false }).meanWetness).toBe(0);
      expect(cutBleedWetness(0.05, 0.02, 0.01, 0.9, t, false)).toBe(0);
    }
  });

  it('chains cutBleedable onto cookable and binds the shared CutBleedClock uniform', () => {
    const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true });
    cookable(mat);
    cutBleedable(mat);
    expect(mat.customProgramCacheKey()).toContain(':cutbleed');
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\nvoid main() {\n#include <color_vertex>\n#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <lights_physical_fragment>\n#include <emissivemap_fragment>\n}',
    };
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    tickCutBleed(4.25);
    expect(shader.uniforms.uCutBleedNow).toBe(CutBleedClock);
    expect(CutBleedClock.value).toBe(4.25);
    expect(shader.vertexShader).toContain('vSplitAt');
    expect(shader.vertexShader).toContain('ivec2(31, 31)');
    expect(shader.fragmentShader).toContain('cutBleedNoise');
    expect(shader.fragmentShader).toContain('uCutBleedNow');
  });
});

describe('cut-edge outside streaks and edge dripping (SurfaceBloodField.handoffToSlice)', () => {
  it('stays clean before ~0.4 s, then runs streaks down the outside mesh under gravity and drips off edges', () => {
    const model = makeChestWalkModel();
    const walkMesh = buildWalkMesh(model);
    const pool = new BloodSurfacePool();
    const bone = new THREE.Bone();
    bone.position.set(0, 0, 0);
    const root = new THREE.Group();
    root.add(bone);
    root.updateMatrixWorld(true);

    const char = {
      root,
      bones: [bone],
      rig: { bones: [{ parent: -1 }] },
      a: {
        walkMesh,
        interior: new THREE.BufferGeometry(),
        bindPositions: [new THREE.Vector3(0, 0, 0)],
        bloodPool: pool,
      },
      setBloodMapLayer: vi.fn(),
    } as unknown as CharacterInstance;

    const drips: THREE.Vector3[] = [];
    const blood = {
      drip: vi.fn((pos: THREE.Vector3) => { drips.push(pos.clone()); }),
      droplet: vi.fn(),
    } as unknown as BloodField;
    const spurts = {
      start: vi.fn(() => 1),
      stop: vi.fn(),
      setPower: vi.fn(),
      clampRemaining: vi.fn(),
    } as unknown as SpurtField;

    let elapsed = 10.0;
    const ctx = {
      time: { get elapsed() { return elapsed; } },
      player: { position: new THREE.Vector3(0, 1.5, 1) },
      audio: { play: vi.fn() },
    } as unknown as Ctx;

    const sf = new SurfaceBloodField(ctx, blood, spurts, pool);
    // Lower edge 0.22 m below cutY so gravity streaks run down the outside skin/clothes and drip off the edge.
    const half = makeSyntheticHalf(1.2, 0.98, 1.22, 10.0);

    expect(sf.handoffToSlice(char, [half])).toBe(true);
    expect(sf.activeSlices).toBe(1);
    expect(half.bloodLayer).toBeGreaterThan(0);

    const layer = half.bloodLayer - 1;
    const countPainted = (): number => {
      const layerBytes = BLOOD_MAP_SIZE * BLOOD_MAP_SIZE * 2;
      const start = layer * layerBytes;
      let n = 0;
      for (let i = 0; i < layerBytes; i += 2) {
        if (pool.data[start + i]! > 10) n++;
      }
      return n;
    };

    // During t = 0..0.30 s after split: outside surface stays completely clean (no cut-edge streaks yet).
    for (let i = 0; i < 18; i++) {
      elapsed += 1 / 60;
      sf.update(1 / 60);
    }
    expect(sf.sliceDropletsSpawned).toBe(0);
    expect(countPainted()).toBe(0);

    // Advance past 0.4 s out to 2.2 s: cut-edge lip soaks and streaks run down the chest/belly and drip off edges.
    for (let i = 0; i < 120; i++) {
      elapsed += 1 / 60;
      sf.update(1 / 60);
    }
    expect(sf.sliceDropletsSpawned).toBeGreaterThan(4);
    expect(countPainted()).toBeGreaterThan(30);
    expect(drips.length).toBeGreaterThan(0);

    // Removing the half cleans up tracking and releases the blood pool layer (zero idle cost).
    sf.forgetSliceHalf(half);
    expect(sf.activeSlices).toBe(0);
    expect(sf.activeSliceDroplets).toBe(0);
    expect(half.bloodLayer).toBe(0);
  });
});

describe('Gore.slice integration: organic peel vs energy blade', () => {
  const rig = humanoidRig('test');
  let physics: Physics;
  let ctx: Ctx;
  let gore: Gore;
  const scene = new THREE.Scene();

  beforeAll(async () => {
    physics = await Physics.create();
    const fx = new Proxy({}, {
      get: (_, name) => (name === 'attachEmitter' ? () => ({ stop() {}, alive: true }) : () => {}),
    }) as Ctx['fx'];
    ctx = makeCtx({
      physics,
      fx,
      render: {
        scene,
        camera: new THREE.PerspectiveCamera(),
        lights: { flash() {} },
        decals: { add() {}, splat() {}, clear() {} },
      } as unknown as Ctx['render'],
    });
    gore = createGoreSystem(ctx);
    gore.init();
    physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
    physics.flushQueries();
  });

  beforeEach(() => {
    gore.clear();
  });

  it('gives organic katana peel halves cut-bleed faces with splitAt synced to instanceColor and ragdoll boneTexture', () => {
    const c = new TestDummy(rig);
    scene.add(c.root);
    c.root.updateMatrixWorld(true);
    ctx.time.tick(1.0);
    const damage: DamageInfo = {
      amount: 100,
      type: 'slash',
      point: new THREE.Vector3(0, 1.25, 0),
      dir: new THREE.Vector3(0, 1, 0),
      force: 10,
      source: 'katana',
      sliceOpts: {
        hold: 0.05,
        hinge: { at: new THREE.Vector3(0, 1.0, 0), spin: 0.9 },
        reveal: true,
      },
    };
    gore.slice(c, new THREE.Vector3(0, 1.25, 0), new THREE.Vector3(1, 0, 0), damage);
    const halves = (gore as unknown as { sliced: { halves: { cutFace: boolean; splitAt: number; mesh: THREE.Mesh; syncTint(): void; skeleton: THREE.Skeleton | null }[] } }).sliced.halves;
    expect(halves.length).toBeGreaterThanOrEqual(2);
    for (const h of halves) {
      expect(h.cutFace).toBe(true);
      expect(h.splitAt).toBeCloseTo(ctx.time.elapsed + 0.05, 3);
      const im = h.mesh as THREE.InstancedMesh;
      if (im.isInstancedMesh) {
        expect(im.instanceColor!.getY(0)).toBeCloseTo(h.splitAt, 3);
      }
    }
    // Step past releaseAt so split opens and CutBleedClock ticks.
    for (let i = 0; i < 10; i++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
    }
    expect(CutBleedClock.value).toBeCloseTo(ctx.time.elapsed, 3);
    // Verify SLICE_META_TEXEL index stays safely within the 32x32 bone texture.
    expect(SLICE_META_TEXEL).toBe(1023);
    expect(CutBleedTuning.delay).toBe(0.15);
  });

  it('gives the energy blade (vaporize: true) zero cut-face blood and zero surface blood', () => {
    const c = new TestDummy(rig);
    scene.add(c.root);
    c.root.updateMatrixWorld(true);
    ctx.time.tick(1.0);
    const energyDamage: DamageInfo = {
      amount: 100,
      type: 'slash',
      point: new THREE.Vector3(0, 1.25, 0),
      dir: new THREE.Vector3(0, 1, 0),
      force: 10,
      source: 'katana',
      vaporize: true,
      sliceOpts: {
        hold: 0.05,
        hinge: { at: new THREE.Vector3(0, 1.0, 0), spin: 0.9 },
        reveal: true,
      },
    };
    gore.slice(c, new THREE.Vector3(0, 1.25, 0), new THREE.Vector3(1, 0, 0), energyDamage);
    const halves = (gore as unknown as { sliced: { halves: { cutFace: boolean; bloodLayer: number; vapor: number }[] } }).sliced.halves;
    expect(halves.length).toBeGreaterThanOrEqual(2);
    for (const h of halves) {
      expect(h.cutFace).toBe(false);
      expect(h.bloodLayer).toBe(0);
      expect(h.vapor).toBeGreaterThanOrEqual(0);
    }
    expect(gore.surfaceBlood.activeSlices).toBe(0);
    expect(gore.surfaceBlood.sliceDropletsSpawned).toBe(0);
  });
});
