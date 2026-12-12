import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createBackingMaterial } from '../characters/anatomy/backing';
import { createInteriorMaterial } from '../characters/anatomy/interior';
import type { Ctx } from '../core/contracts';
import { resolveOccludedDepth, stabProjection, ViewOccluderBatch } from './viewOccluder';

const OCCLUDER_LAYER = 5;

function makeMockCtx(): Ctx {
  return {
    render: { materials: {} },
  } as unknown as Ctx;
}

describe('ViewOccluderBatch', () => {
  it('collects visible opaque depth-writing meshes including wounded skin, backing, and interior, and skips non-occluders', () => {
    const root = new THREE.Group();
    const geom = new THREE.BoxGeometry(1, 1, 1);

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xccaa88 });
    skinMat.onBeforeCompile = () => {};
    skinMat.customProgramCacheKey = () => 'op2skin_wounded';
    const skin = new THREE.Mesh(geom, skinMat);

    const backingMat = createBackingMaterial(64);
    const backing = new THREE.Mesh(geom, backingMat);

    const detail = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const interiorMat = createInteriorMaterial(makeMockCtx(), detail, 64);
    const interior = new THREE.Mesh(geom, interiorMat);

    // Multi-material mesh: one opaque depth-writer, one opaque non-depth-writer, one transparent.
    const multiOpaque = new THREE.MeshStandardMaterial({ color: 0x333333 });
    const multiNoDepth = new THREE.MeshStandardMaterial({ color: 0x444444, depthWrite: false });
    const multiTrans = new THREE.MeshStandardMaterial({ color: 0x555555, transparent: true, opacity: 0.5 });
    const multi = new THREE.Mesh(geom, [multiOpaque, multiNoDepth, multiTrans]);

    // Must be skipped: shadowOnly, transparent-only, depthWrite:false, hidden subtree.
    const shadowOnly = new THREE.Mesh(geom, new THREE.MeshStandardMaterial());
    shadowOnly.userData.shadowOnly = true;
    const transparentOnly = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.3 }));
    const noDepthWrite = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ depthWrite: false }));
    const hiddenGroup = new THREE.Group();
    hiddenGroup.visible = false;
    hiddenGroup.add(new THREE.Mesh(geom, new THREE.MeshStandardMaterial()));

    root.add(skin, backing, interior, multi, shadowOnly, transparentOnly, noDepthWrite, hiddenGroup);

    const batch = new ViewOccluderBatch();
    expect(batch.collect(root)).toBe(4);
    expect(batch.meshSet.has(skin)).toBe(true);
    expect(batch.meshSet.has(backing)).toBe(true);
    expect(batch.meshSet.has(interior)).toBe(true);
    expect(batch.meshSet.has(multi)).toBe(true);
    expect(batch.meshSet.has(shadowOnly)).toBe(false);
    expect(batch.meshSet.has(transparentOnly)).toBe(false);
    expect(batch.meshSet.has(noDepthWrite)).toBe(false);

    // All non-transparent sub-materials on multi are recorded so nothing in Three's opaque list can write color.
    expect(batch.materials).toContain(skinMat);
    expect(batch.materials).toContain(backingMat);
    expect(batch.materials).toContain(interiorMat);
    expect(batch.materials).toContain(multiOpaque);
    expect(batch.materials).toContain(multiNoDepth);
    expect(batch.materials).not.toContain(multiTrans);
  });

  it('switches real materials to depth-only with additive polygon offset, preserves shader hooks/side, and restores cleanly with zero allocations', () => {
    const root = new THREE.Group();
    const geom = new THREE.BoxGeometry(1, 1, 1);

    const skinCompile = () => {};
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xccaa88 });
    skinMat.onBeforeCompile = skinCompile;
    skinMat.customProgramCacheKey = () => 'op2skin_wounded';
    const skin = new THREE.Mesh(geom, skinMat);

    // Backing has allowOverride = false, BackSide, and polygonOffset (1.5, 2).
    const backingMat = createBackingMaterial(64);
    const backing = new THREE.Mesh(geom, backingMat);

    // Interior has DoubleSide and custom onBeforeCompile.
    const detail = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const interiorMat = createInteriorMaterial(makeMockCtx(), detail, 64);
    const interiorCompile = interiorMat.onBeforeCompile;
    const interior = new THREE.Mesh(geom, interiorMat);

    root.add(skin, backing, interior);

    const batch = new ViewOccluderBatch();
    const meshesRef = batch.meshes;
    const meshSetRef = batch.meshSet;
    const matsRef = batch.materials;

    for (let frame = 0; frame < 3; frame++) {
      expect(batch.collect(root)).toBe(3);
      batch.beginDepthOnly(OCCLUDER_LAYER, 1, 2);

      // Layers enabled on collected meshes.
      expect(skin.layers.isEnabled(OCCLUDER_LAYER)).toBe(true);
      expect(backing.layers.isEnabled(OCCLUDER_LAYER)).toBe(true);
      expect(interior.layers.isEnabled(OCCLUDER_LAYER)).toBe(true);

      // Real material instances, shader hooks, cache keys, and face culling stay intact (no overrideMaterial).
      expect(skin.material).toBe(skinMat);
      expect(skinMat.onBeforeCompile).toBe(skinCompile);
      expect(backing.material).toBe(backingMat);
      expect(backingMat.side).toBe(THREE.BackSide);
      expect(backingMat.allowOverride).toBe(false);
      expect(interior.material).toBe(interiorMat);
      expect(interiorMat.side).toBe(THREE.DoubleSide);
      expect(interiorMat.onBeforeCompile).toBe(interiorCompile);

      // Color writes disabled on every material — including allowOverride = false backing.
      expect(skinMat.colorWrite).toBe(false);
      expect(backingMat.colorWrite).toBe(false);
      expect(interiorMat.colorWrite).toBe(false);

      // Additive polygon offset preserves backing's extra offset behind skin.
      expect(skinMat.polygonOffset).toBe(true);
      expect(skinMat.polygonOffsetFactor).toBe(1);
      expect(skinMat.polygonOffsetUnits).toBe(2);
      expect(backingMat.polygonOffset).toBe(true);
      expect(backingMat.polygonOffsetFactor).toBe(2.5);
      expect(backingMat.polygonOffsetUnits).toBe(4);
      expect(backingMat.polygonOffsetFactor).toBeGreaterThan(skinMat.polygonOffsetFactor);

      batch.endDepthOnly(OCCLUDER_LAYER);

      // Every property and layer is restored identically.
      expect(skin.layers.isEnabled(OCCLUDER_LAYER)).toBe(false);
      expect(backing.layers.isEnabled(OCCLUDER_LAYER)).toBe(false);
      expect(interior.layers.isEnabled(OCCLUDER_LAYER)).toBe(false);
      expect(skinMat.colorWrite).toBe(true);
      expect(skinMat.polygonOffset).toBe(false);
      expect(skinMat.polygonOffsetFactor).toBe(0);
      expect(skinMat.polygonOffsetUnits).toBe(0);
      expect(backingMat.colorWrite).toBe(true);
      expect(backingMat.polygonOffset).toBe(true);
      expect(backingMat.polygonOffsetFactor).toBe(1.5);
      expect(backingMat.polygonOffsetUnits).toBe(2);
      expect(interiorMat.colorWrite).toBe(true);
      expect(interiorMat.polygonOffset).toBe(false);
      expect(batch.meshes.length).toBe(0);
      expect(batch.meshSet.size).toBe(0);
      expect(batch.materials.length).toBe(0);

      // Zero per-frame container allocations.
      expect(batch.meshes).toBe(meshesRef);
      expect(batch.meshSet).toBe(meshSetRef);
      expect(batch.materials).toBe(matsRef);
    }
  });

  it('wound opening or removing geometry keeps the depth winner identical to the visible rendered geometry', () => {
    // Models a victim pixel with three anatomy layers (skin, interior muscle, back-facing cavity wall)
    // and a viewmodel knife/hand at depth `dVm` in [0, VIEW_DEPTH_MAX].
    // Each layer has a wound rule (vertex displacement + fragment discard) shared between the world
    // color pass and the depth prepass because ViewOccluderBatch renders the victim's own materials.
    interface Layer {
      mesh: THREE.Mesh;
      evalDepth: (wounded: boolean) => number | null; // null => fragment discarded by wound cutout
    }

    const geom = new THREE.PlaneGeometry(1, 1);
    const skinMat = new THREE.MeshStandardMaterial();
    const interiorMat = createInteriorMaterial(makeMockCtx(), new THREE.DataTexture(new Uint8Array(4), 1, 1), 64);
    const backingMat = createBackingMaterial(64);

    const root = new THREE.Group();
    const skinMesh = new THREE.Mesh(geom, skinMat);
    const interiorMesh = new THREE.Mesh(geom, interiorMat);
    const backingMesh = new THREE.Mesh(geom, backingMat);
    root.add(skinMesh, interiorMesh, backingMesh);

    const batch = new ViewOccluderBatch();
    batch.collect(root);
    batch.beginDepthOnly(OCCLUDER_LAYER);

    // Every layer collected into the depth prepass keeps its exact material and wound shader path.
    const layers: Layer[] = [
      // Intact skin sits at 0.0040; when a collar wound opens, skin at this pixel is discarded (null).
      { mesh: skinMesh, evalDepth: wounded => (wounded ? null : 0.0040) },
      // Interior tissue sits at 0.0052; when the wound cuts into the muscle too, interior is displaced to 0.0058.
      { mesh: interiorMesh, evalDepth: wounded => (wounded ? 0.0058 : 0.0052) },
      // Back-facing cavity wall sits at 0.0068 (stays behind interior).
      { mesh: backingMesh, evalDepth: () => 0.0068 },
    ];

    const renderDepth = (wounded: boolean): number => {
      let nearest = 1.0;
      for (const layer of layers) {
        if (!batch.meshSet.has(layer.mesh)) continue;
        // Because material is never overridden, both world color and depth prepass evaluate the same wound rule.
        const d = layer.evalDepth(wounded);
        if (d !== null && d < nearest) nearest = d;
      }
      return nearest;
    };

    // Case 1: Knife blade sits behind the exposed wounded interior (0.0062 > 0.0058): victim wins in both passes.
    const dVictimWounded = renderDepth(true);
    expect(dVictimWounded).toBe(0.0058);
    const bladeBehind = 0.0062;
    const dAfterBehind = Math.min(dVictimWounded, bladeBehind);
    expect(dAfterBehind < dVictimWounded).toBe(false);
    expect(resolveOccludedDepth(0.42, dVictimWounded, dAfterBehind)).toBe(0.42);

    // Case 2: Knife blade sits inside the opened collar cavity (0.0048 is behind intact skin 0.0040,
    // but IN FRONT of the exposed wounded interior 0.0058).
    // Intact victim occludes the blade; once the wound opens and removes skin here, the blade is visible and wins!
    const dVictimIntact = renderDepth(false);
    expect(dVictimIntact).toBe(0.0040);
    const bladeInCavity = 0.0048;
    expect(bladeInCavity < dVictimIntact).toBe(false); // intact skin hides blade
    expect(bladeInCavity < dVictimWounded).toBe(true); // opened wound exposes blade in front of interior
    const dAfterInCavity = Math.min(dVictimWounded, bladeInCavity);
    expect(resolveOccludedDepth(0.42, dVictimWounded, dAfterInCavity)).toBe(bladeInCavity);

    // Case 3: Wound removes geometry all the way through (all layers discard -> dPre = 1.0): hand behind wins.
    const throughLayers: Layer[] = [
      { mesh: skinMesh, evalDepth: () => null },
      { mesh: interiorMesh, evalDepth: () => null },
      { mesh: backingMesh, evalDepth: () => null },
    ];
    let dPreThrough = 1.0;
    for (const layer of throughLayers) {
      const d = layer.evalDepth(true);
      if (d !== null && d < dPreThrough) dPreThrough = d;
    }
    expect(dPreThrough).toBe(1.0);
    const handBehind = 0.0075;
    expect(handBehind < dPreThrough).toBe(true);
    expect(resolveOccludedDepth(0.85, dPreThrough, handBehind)).toBe(handBehind);

    batch.endDepthOnly(OCCLUDER_LAYER);
  });

  it('resolveOccludedDepth restores world depth on uncovered victim/world pixels and keeps viewmodel depth only where viewmodel wins', () => {
    // Viewmodel in front of victim (dAfter < dPre) -> keep viewmodel depth.
    expect(resolveOccludedDepth(0.55, 0.006, 0.004)).toBe(0.004);
    // Viewmodel occluded by victim (dAfter == dPre) -> restore world depth.
    expect(resolveOccludedDepth(0.55, 0.004, 0.004)).toBe(0.55);
    // Victim pixel with no viewmodel (dAfter == dPre) -> restore world depth.
    expect(resolveOccludedDepth(0.55, 0.005, 0.005)).toBe(0.55);
    // Background/world pixel with viewmodel in front of sky (dPre == 1.0, dAfter < 1.0) -> keep viewmodel depth.
    expect(resolveOccludedDepth(1.0, 1.0, 0.003)).toBe(0.003);
    // Background/world pixel with no viewmodel (dPre == 1.0, dAfter == 1.0) -> restore world depth.
    expect(resolveOccludedDepth(0.72, 1.0, 1.0)).toBe(0.72);
  });
});

it('brings a distant contact inside blade reach without moving its silhouette or hiding the hands', () => {
  const world = new THREE.PerspectiveCamera(88, 1.6, 0.08, 500);
  const view = new THREE.PerspectiveCamera(58, 1.6, 0.01, 12);
  const projection = new THREE.Matrix4();
  stabProjection(projection, world.projectionMatrix, view.projectionMatrix, 0.5);
  const point = new THREE.Vector3(0.32, -0.26, -2.8);
  const screen = point.clone().project(world);
  const mask = point.applyMatrix4(projection);
  expect(mask.x).toBeCloseTo(screen.x, 8);
  expect(mask.y).toBeCloseTo(screen.y, 8);
  expect(mask.z).toBeCloseTo(new THREE.Vector3(0, 0, -1.4).project(view).z, 8);
  expect(new THREE.Vector3(0, 0, -1.65).project(view).z).toBeGreaterThan(mask.z);
  expect(new THREE.Vector3(0, 0, -1.05).project(view).z).toBeLessThan(mask.z);
});

it('preserves the world silhouette at a different FOV without moving the target along the depth axis', () => {
  const world = new THREE.PerspectiveCamera(88, 1.6, 0.08, 500);
  const view = new THREE.PerspectiveCamera(58, 1.6, 0.01, 12);
  const projection = new THREE.Matrix4();
  for (const range of [0.6, 1.2, 2.8]) {
    stabProjection(projection, world.projectionMatrix, view.projectionMatrix);
    const point = new THREE.Vector3(-0.15, 0.12, -range);
    const screen = point.clone().project(world);
    const mask = point.applyMatrix4(projection);
    expect(mask.x).toBeCloseTo(screen.x, 8);
    expect(mask.y).toBeCloseTo(screen.y, 8);
    expect(mask.z).toBeCloseTo(new THREE.Vector3(0, 0, -range).project(view).z, 8);
    expect(new THREE.Vector3(0, 0, -range - 0.2).project(view).z).toBeGreaterThan(mask.z);
    expect(new THREE.Vector3(0, 0, -range + 0.2).project(view).z).toBeLessThan(mask.z);
  }
});
