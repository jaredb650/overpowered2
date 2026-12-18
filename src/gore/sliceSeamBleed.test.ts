/**
 * Dynamic, progressive Overgrowth-style cut-seam bleeding tests on real Range Trooper (`arch=trooper`):
 * 1. Clean at t = 0.0 s (unwounded victim starts with 0 stained texels, shared living skinMaterial untouched)
 * 2. Pre-existing wound blood in victim's BloodSurfacePool layer preserved verbatim at t = 0.0 s
 * 3. Immediate emergent drips at t = 0.20 s (during pre-separation kinematic hold)
 * 4. Monotonic progressive growth across 0.0 < 0.25 < 1.0 < 3.0 < 8.0 s (coverage + downhill reach >> uphill rim)
 * 5. Dynamic world-space gravity on rotated/flipped rigid piece AND after multi-bone Rag handoff
 * 6. Overhanging droplets / downward-facing cut lips emit real falling world drops (BloodField.drip / droplet)
 * 7. Multi-slash stacked cuts inherit the shared layer, preserve existing stains, and add new cut plane emitters
 * 8. Exclusions: machine, vaporize, and cold burnt corpse (burn >= FireTuning.sootFrom) allocate 0 layer / 0 stains / 0 drips
 * 9. Pool lifecycle & LRU eviction: clearing/removing releases layers cleanly, >16 victims recycle oldest and restore baseSkin
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { buildInterior, measureBody } from '../characters/anatomy/build';
import { BloodSurfacePool, buildWalkMesh } from '../characters/anatomy/bloodSurface';
import { Character, type ArchetypeData } from '../characters/Character';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { noop } from '../core/stubs';
import type { Ctx, DamageInfo } from '../core/contracts';
import { createGoreSystem, type Gore } from './index';
import { FireTuning } from './fire';
import { cutMesh } from './cut';
import { SLICE_BLOOD_LAYERS } from './sliceSeamBleed';

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let bloodPool: BloodSurfacePool;
let trooperData: ArchetypeData;
let sharedSkinMat: THREE.MeshStandardMaterial;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);

function buildTrooperArchetype(time: { elapsed: number }, pool: BloodSurfacePool): ArchetypeData {
  const def = archetypeById('trooper');
  const rig = rigFor(def);
  const binPath = resolve(process.cwd(), 'public/assets/characters/trooper.bin');
  const raw = readFileSync(binPath);
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const model = parseModel(ab);
  const skel = model.meta.skeleton;
  const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = skel.map(() => []);
  for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
  const measure = measureBody(model, rig, bindPositions);
  const interior = buildInterior(model, rig, bindPositions, 29, 1, measure);
  const interiorFar = buildInterior(model, rig, bindPositions, 29, 0.5, measure);
  sharedSkinMat = new THREE.MeshStandardMaterial({ color: 0x243248, roughness: 0.78, metalness: 0.05 });
  return {
    id: 'trooper',
    def,
    rig,
    model,
    material: sharedSkinMat,
    woundMaterial: sharedSkinMat,
    woundDiscardMaterial: sharedSkinMat,
    farMaterial: sharedSkinMat,
    interior,
    interiorFar,
    flesh: measure.flesh,
    bloodPool: pool,
    walkMesh: buildWalkMesh(model),
    interiorMaterial: null,
    backingMaterial: null,
    time,
    boneCount: skel.length,
    bindInverses,
    bindPositions,
    children,
    acquireLimb() {
      throw new Error('acquireLimb unused in sliceSeamBleed tests');
    },
  };
}

function spawnTrooper(x = 0, z = 0): Character {
  const c = new Character(trooperData);
  c.reset();
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

function makeDamage(point: THREE.Vector3, dir = new THREE.Vector3(1, 0, 0), extra: Partial<DamageInfo> = {}): DamageInfo {
  return {
    amount: 200,
    type: 'slash',
    point: point.clone(),
    dir: dir.clone().normalize(),
    force: 0,
    source: 'sword',
    ...extra,
  };
}

function stepSim(seconds: number, dt = 1 / 60): void {
  const steps = Math.max(1, Math.round(seconds / dt));
  for (let i = 0; i < steps; i++) {
    ctx.time.dt = dt;
    ctx.time.elapsed += dt;
    ctx.time.frame = (ctx.time.frame ?? 0) + 1;
    physics.step(dt);
    gore.update();
  }
}

beforeAll(async () => {
  physics = await Physics.create();
  // Ground plane so released halves and ragdolls settle normally.
  physics.world.createCollider(physics.R.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0));
  camera.position.set(0, 1.4, 3.0);
  camera.lookAt(0, 1.0, 0);
  camera.updateMatrixWorld(true);

  bloodPool = new BloodSurfacePool();
  const time = { elapsed: 0, dt: 1 / 60, frame: 0 };
  ctx = makeCtx({
    time: time as unknown as Ctx['time'],
    physics,
    render: {
      scene,
      camera,
      lights: { flash: noop } as unknown as Ctx['render']['lights'],
      decals: { add: noop, splat: noop, big: noop, pool: noop, clear: noop, update: noop },
    } as unknown as Ctx['render'],
    characters: { bloodPool } as unknown as Ctx['characters'],
  });
  trooperData = buildTrooperArchetype(time, bloodPool);
  gore = createGoreSystem(ctx);
});

afterEach(() => {
  gore.clear();
  bloodPool.clear();
  for (const child of [...scene.children]) {
    if (child.name === 'character') scene.remove(child);
  }
});

describe('SliceSeamBleed — dynamic progressive cut-seam bleeding', () => {
  it('prepares both wet skin programs and welds without spawning a hit or consuming a blood layer', async () => {
    const c = spawnTrooper();
    const field = gore.sliced;
    const geometry = c.bakePose(true);
    const cut = cutMesh(geometry, new THREE.Vector3(0, 1.08, 0), new THREE.Vector3(0, 1, 0));
    const before = [...scene.children];
    field.warmCut(c, true);
    const bake = vi.spyOn(c, 'bakePose');
    field.warmCut(c, true);
    expect(bake).not.toHaveBeenCalled();
    expect(field.count).toBe(0);
    field.warm(cut.above[0]!, c.skinMaterial);
    const added = scene.children.filter(o => !before.includes(o)) as THREE.Mesh[];
    const skin = field.seamBleed.warmSkin(c.skinMaterial);
    const wet = added.filter(o => Array.isArray(o.material) && o.material.includes(skin));
    expect(wet.some(o => o instanceof THREE.InstancedMesh)).toBe(true);
    const rag = wet.find(o => o instanceof THREE.SkinnedMesh) as THREE.SkinnedMesh;
    expect(rag.geometry.groups).toHaveLength(6);
    const dispose = vi.spyOn(rag.skeleton, 'dispose');
    expect(field.seamBleed.activeLayers).toBe(0);
    expect(field.seamBleed.activePieces).toBe(0);
    for (const o of added) (o.onAfterRender as () => void)();
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledOnce();
    expect(scene.children).toEqual(before);
    geometry.dispose();
    for (const piece of [...cut.above, ...cut.below]) piece.geometry.dispose();
    c.root.removeFromParent();
  });

  it('1. starts completely clean at t = 0.0 s on an unwounded trooper without mutating shared skinMaterial', () => {
    const origHook = sharedSkinMat.onBeforeCompile;
    const origKey = sharedSkinMat.customProgramCacheKey;
    const c = spawnTrooper();
    const cutPt = new THREE.Vector3(0, 1.08, 0);
    const cutN = new THREE.Vector3(0, 1, 0);
    const halves = gore.sliced.cut(c, cutPt, cutN, makeDamage(cutPt));
    expect(halves.length).toBeGreaterThanOrEqual(2);

    const sb = gore.sliced.seamBleed;
    expect(sb.activeLayers).toBe(1);
    const layer = sb.layerOf(halves[0]!);
    expect(layer).toBeGreaterThanOrEqual(0);
    // All pieces from the same victim share ONE pooled layer.
    for (const h of halves) expect(sb.layerOf(h)).toBe(layer);
    // Zero pre-painted blood at exact slice instant t = 0.0 s.
    expect(sb.countStainedTexels(layer, 1)).toBe(0);
    expect(sb.sumCoverage(layer)).toBe(0);
    expect(sb.dropletsSpawned).toBe(0);
    // Shared living skin material is never mutated.
    expect(sharedSkinMat.onBeforeCompile).toBe(origHook);
    expect(sharedSkinMat.customProgramCacheKey).toBe(origKey);
    const mats = halves[0]!.mesh.material as THREE.Material[];
    expect(mats[0]).not.toBe(sharedSkinMat);
  });

  it('2. preserves pre-existing wound blood from the victim BloodSurfacePool layer at t = 0.0 s', () => {
    const c = spawnTrooper();
    const srcLayer = bloodPool.acquire(c, 1, 0);
    expect(srcLayer).toBeGreaterThanOrEqual(0);
    // Paint a distinctive wound patch onto the victim's living layer before slicing.
    bloodPool.paintStreak(srcLayer, 0.35, 0.42, 0.35, 0.48, 3.0, 0.9, 0.85);
    const [preR, preG] = bloodPool.sampleUv(srcLayer, 0.35, 0.45);
    expect(preR).toBeGreaterThan(0.5);
    expect(preG).toBeGreaterThan(0.4);

    const cutPt = new THREE.Vector3(0, 1.08, 0);
    const halves = gore.sliced.cut(c, cutPt, new THREE.Vector3(0, 1, 0), makeDamage(cutPt));
    const sb = gore.sliced.seamBleed;
    const dstLayer = sb.layerOf(halves[0]!);
    expect(dstLayer).toBeGreaterThanOrEqual(0);

    const [postR, postG] = sb.sampleUv(dstLayer, 0.35, 0.45);
    expect(postR).toBeCloseTo(preR, 3);
    expect(postG).toBeCloseTo(preG, 3);
    // Unstained UV elsewhere must remain clean at t = 0.0 s.
    const [cleanR] = sb.sampleUv(dstLayer, 0.02, 0.02);
    expect(cleanR).toBe(0);
  });

  it('starts at the live blade hit, then carries the cloth and plate stains onto the held pieces', () => {
    const c = spawnTrooper();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.05), new THREE.MeshStandardMaterial());
    const plain = plate.material;
    plate.userData.bloodGear = { w: 0.34, h: 0.3, depth: 0.05 };
    c.bones[0]!.add(plate);
    plate.position.copy(c.bones[0]!.worldToLocal(new THREE.Vector3(0, 1.24, 0.24)));
    const point = new THREE.Vector3(0, 1.33, 0);
    const normal = new THREE.Vector3(0, 1, 0);
    gore.cutLine(c, point, normal, true, [plate]);
    expect(plate.material).toBe(plain);
    expect(bloodPool.layerOf(c)).toBe(-1);
    gore.cutLine(c, point, normal, false, [plate]);
    const gear = gore.surfaceBlood.gear;
    const slot = gear.slots.find(s => s.owner === plate)!;
    stepSim(0.15);
    const early = gear.covered(slot);
    expect(early).toBeGreaterThan(0);
    const halves = gore.sliced.cut(c, point, normal, makeDamage(point));
    const sb = gore.sliced.seamBleed;
    expect(sb.sumCoverage(sb.layerOf(halves[0]!))).toBeGreaterThan(0);
    const copy = plate.clone();
    halves[0]!.mesh.add(copy);
    expect(gore.surfaceBlood.handoffToSlice(c, halves)).toBe(true);
    expect(plate.material).toBe(plain);
    expect(slot.owner).toBe(copy);
    expect(gear.covered(slot)).toBe(early);
    stepSim(0.22);
    expect(gear.covered(slot)).toBeGreaterThan(early);
    copy.removeFromParent();
    stepSim(1 / 60);
    expect(slot.owner).toBeNull();
    expect(slot.runs).toHaveLength(0);
  });

  it('3. spawns immediate emergent drips by t = 0.20 s (during pre-separation kinematic hold)', () => {
    const c = spawnTrooper();
    const cutPt = new THREE.Vector3(0, 1.08, 0);
    const halves = gore.sliced.cut(c, cutPt, new THREE.Vector3(0, 1, 0), makeDamage(cutPt));
    const sb = gore.sliced.seamBleed;
    const layer = sb.layerOf(halves[0]!);

    stepSim(0.20, 1 / 60);

    expect(sb.dropletsSpawned).toBeGreaterThanOrEqual(16);
    expect(sb.countStainedTexels(layer, 12)).toBeGreaterThan(40);
    expect(sb.sumCoverage(layer)).toBeGreaterThan(15);

    // Lower half should already show emergent downhill drips under the seam while still held upright.
    const lower = halves.reduce((a, b) => (a.side.origin.y < b.side.origin.y ? a : b));
    const reach = sb.measureSeamReach(lower);
    expect(reach.maxDownhill).toBeGreaterThan(0.015);
  });

  it('4. grows monotonically across 0.0 < 0.25 < 1.0 < 3.0 < 8.0 s with downhill reach >> uphill rim', () => {
    const c = spawnTrooper();
    const cutPt = new THREE.Vector3(0, 1.08, 0);
    const halves = gore.sliced.cut(c, cutPt, new THREE.Vector3(0, 1, 0), makeDamage(cutPt));
    const sb = gore.sliced.seamBleed;
    const layer = sb.layerOf(halves[0]!);

    // Step seamBleed directly while keeping both halves rigidly upright for exact downhill-vs-uphill reach measurement.
    const lower = halves.reduce((a, b) => (a.side.origin.y < b.side.origin.y ? a : b));
    const upper = halves.reduce((a, b) => (a.side.origin.y > b.side.origin.y ? a : b));

    const times = [0.0, 0.25, 1.0, 3.0, 8.0];
    const covs: number[] = [sb.sumCoverage(layer)];
    const texels: number[] = [sb.countStainedTexels(layer, 12)];
    let prev = 0;
    for (let i = 1; i < times.length; i++) {
      const steps = Math.round((times[i]! - prev) / (1 / 50));
      for (let s = 0; s < steps; s++) sb.update(1 / 50);
      prev = times[i]!;
      covs.push(sb.sumCoverage(layer));
      texels.push(sb.countStainedTexels(layer, 12));
    }

    expect(covs[0]).toBe(0);
    for (let i = 1; i < covs.length; i++) {
      expect(covs[i]!).toBeGreaterThan(covs[i - 1]!);
      expect(texels[i]!).toBeGreaterThan(texels[i - 1]!);
    }

    // Heavy pouring underneath the seam vs tight capillary rim on the upright upper half.
    const lowerReach = sb.measureSeamReach(lower);
    const upperReach = sb.measureSeamReach(upper);
    expect(lowerReach.maxDownhill).toBeGreaterThan(0.24);
    expect(lowerReach.stainedTris).toBeGreaterThan(upperReach.stainedTris * 2.5);
    expect(lowerReach.maxDownhill).toBeGreaterThan(upperReach.maxUphill * 1.8);

    // Verify 95%+ of stained upper-half triangles remain within a tight capillary rim (< 0.08 m above cut).
    const posA = upper.side.geometry.getAttribute('position')!;
    const uvA = upper.side.geometry.getAttribute('uv')!;
    const g0 = upper.side.geometry.groups[0]!;
    const idx = upper.side.geometry.getIndex();
    const upperHeights: number[] = [];
    for (let k = g0.start; k < g0.start + g0.count; k += 3) {
      const i0 = idx ? idx.getX(k) : k, i1 = idx ? idx.getX(k + 1) : k + 1, i2 = idx ? idx.getX(k + 2) : k + 2;
      const u = (uvA.getX(i0) + uvA.getX(i1) + uvA.getX(i2)) / 3;
      const v = (uvA.getY(i0) + uvA.getY(i1) + uvA.getY(i2)) / 3;
      const [r] = sb.sampleUv(layer, u, v);
      if (r * 255 >= 18) {
        const wy = (posA.getY(i0) + posA.getY(i1) + posA.getY(i2)) / 3 + upper.side.origin.y;
        upperHeights.push(Math.max(0, wy - cutPt.y));
      }
    }
    upperHeights.sort((a, b) => a - b);
    const p95Up = upperHeights[Math.floor(upperHeights.length * 0.95)] ?? 0;
    expect(p95Up).toBeLessThan(0.08);
    expect(lowerReach.maxDownhill).toBeGreaterThan(p95Up * 4);
  });

  it('5. redirects new droplets when a half flips upside down while preserving old UV stains, and supports Rag handoff', () => {
    const c = spawnTrooper();
    const cutPt = new THREE.Vector3(0, 1.08, 0);
    const halves = gore.sliced.cut(c, cutPt, new THREE.Vector3(0, 1, 0), makeDamage(cutPt));
    const sb = gore.sliced.seamBleed;
    const layer = sb.layerOf(halves[0]!);
    const upper = halves.reduce((a, b) => (a.side.origin.y > b.side.origin.y ? a : b));

    // Upright for 0.8 s: upper half's chest is UPHILL of the waist cut, so staining stays tight to rim.
    for (let s = 0; s < 40; s++) sb.update(1 / 50);
    const beforeFlipUpper = sb.measureSeamReach(upper, new THREE.Vector3(0, -1, 0));
    const snapshot = new Uint8Array(sb.data.subarray(layer * 256 * 256 * 2, (layer + 1) * 256 * 256 * 2));
    const spawnedBefore = sb.dropletsSpawned;

    // Flip upper half 180 deg upside-down so chest/shoulders are now DOWNHILL of the waist cut!
    const flipQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
    upper.q.copy(flipQ);
    upper.mesh.quaternion.copy(flipQ);

    for (let s = 0; s < 80; s++) sb.update(1 / 50);

    // Tilt-surge fired new droplets; chest is now heavily streamed downhill toward the floor!
    expect(sb.dropletsSpawned).toBeGreaterThan(spawnedBefore + 8);
    const afterFlipUpper = sb.measureSeamReach(upper, new THREE.Vector3(0, -1, 0));
    expect(afterFlipUpper.maxDownhill).toBeGreaterThan(beforeFlipUpper.maxUphill + 0.08);

    // Every previously stained R texel remained locked in place (monotonic R).
    const base = layer * 256 * 256 * 2;
    let regressions = 0;
    for (let i = 0; i < snapshot.length; i += 2) {
      if (sb.data[base + i]! < snapshot[i]!) regressions++;
    }
    expect(regressions).toBe(0);

    // Now test natural release -> multi-bone Rag handoff keeps bleeding smoothly with zero crashes.
    gore.clear();
    const c2 = spawnTrooper(2, 0);
    const cutPt2 = new THREE.Vector3(2, 1.08, 0);
    const h2 = gore.sliced.cut(c2, cutPt2, new THREE.Vector3(0, 1, 0), makeDamage(cutPt2));
    const l2 = sb.layerOf(h2[0]!);
    stepSim(0.6, 1 / 60);
    const covPreRag = sb.sumCoverage(l2);
    const anyRag = h2.some(h => h.rag !== null);
    stepSim(1.2, 1 / 60);
    expect(sb.sumCoverage(l2)).toBeGreaterThan(covPreRag);
    expect(anyRag || h2.some(h => h.rag !== null)).toBe(true);
  });

  it('6. detaches real falling world drops (BloodField.drip / droplet) off overhanging cut lips', () => {
    const c = spawnTrooper();
    const cutPt = new THREE.Vector3(0, 1.08, 0);
    const halves = gore.sliced.cut(c, cutPt, new THREE.Vector3(0, 1, 0), makeDamage(cutPt));
    for (const h of halves) {
      h.releaseAt = 9999;
      h.ragAt = 0;
    }

    // Step only the seam so the separation spray and organ trails don't enter
    // these counts. Allow one visible drip, then force the overflow path.
    const dripSpy = vi.spyOn(gore.blood, 'drip').mockReturnValueOnce(true).mockReturnValue(false);
    const dropletSpy = vi.spyOn(gore.blood, 'droplet');
    const sb = gore.sliced.seamBleed;
    for (let i = 0; i < 30; i++) sb.update(1 / 60);

    expect(sb.worldDropsDetached).toBeGreaterThan(0);
    expect(dripSpy.mock.calls.length).toBeGreaterThan(0);
    const skipped = dripSpy.mock.results.filter(r => r.value === false).length;
    expect(skipped).toBeGreaterThan(0);
    expect(dropletSpy.mock.calls.length).toBe(skipped);
    dripSpy.mockRestore();
    dropletSpy.mockRestore();
  });

  it('7. multi-slash stacked cuts inherit the shared layer, preserve existing stains, and add new plane emitters', () => {
    const c = spawnTrooper();
    const p1 = new THREE.Vector3(0, 1.0, 0);
    const firstHalves = gore.sliced.cut(c, p1, new THREE.Vector3(0, 1, 0), makeDamage(p1));
    const sb = gore.sliced.seamBleed;
    const layer = sb.layerOf(firstHalves[0]!);
    const group = sb.groupOf(firstHalves[0]!);
    expect(group).not.toBeNull();
    expect(group!.planes.length).toBe(1);

    // Extend grace window and step slightly so first cut starts staining.
    const eye = new THREE.Vector3(0, 1.4, 2.0);
    const fwd = new THREE.Vector3(0, 0, -1);
    gore.extendHeldSlices(eye, 4.0);
    stepSim(0.12, 1 / 60);
    const covBefore = sb.sumCoverage(layer);
    expect(covBefore).toBeGreaterThan(0);

    // Stack a second diagonal cut through the chest!
    const targets = gore.queryHeldSlices(eye, fwd, 4.0);
    expect(targets.length).toBe(1);
    const p2 = new THREE.Vector3(0, 1.32, 0);
    const n2 = new THREE.Vector3(0.35, 0.93, 0).normalize();
    const added = gore.addSliceCut(targets[0]!.handle, p2, n2, makeDamage(p2));
    expect(added).toBe(true);

    // Same single layer, never dropped/reallocated, planes grew to 2, existing stains preserved.
    expect(sb.activeLayers).toBe(1);
    expect(group!.active).toBe(true);
    expect(group!.planes.length).toBe(2);
    expect(sb.sumCoverage(layer)).toBeGreaterThanOrEqual(covBefore);

    const spawnedAtSplit = sb.dropletsSpawned;
    stepSim(0.25, 1 / 60);
    expect(sb.dropletsSpawned).toBeGreaterThan(spawnedAtSplit + 8);
    expect(sb.sumCoverage(layer)).toBeGreaterThan(covBefore);
  });

  it('8. excludes machines, vaporized/energy cuts, and cold burnt/sooted corpses', () => {
    const sb = gore.sliced.seamBleed;
    const pt = new THREE.Vector3(0, 1.08, 0);
    const n = new THREE.Vector3(0, 1, 0);

    // Machine
    const cm = spawnTrooper(-2, 0);
    const hm = gore.sliced.cut(cm, new THREE.Vector3(-2, 1.08, 0), n, makeDamage(pt), 0, true);
    expect(hm.length).toBeGreaterThan(0);
    expect(sb.layerOf(hm[0]!)).toBe(-1);

    // Vaporized / energy blade
    const cv = spawnTrooper(0, 0);
    const hv = gore.sliced.cut(cv, pt, n, makeDamage(pt, new THREE.Vector3(1, 0, 0), { vaporize: true }), 0, false);
    expect(hv.length).toBeGreaterThan(0);
    expect(sb.layerOf(hv[0]!)).toBe(-1);

    // Cold burnt / sooted corpse
    const cb = spawnTrooper(2, 0);
    const hb = gore.sliced.cut(cb, new THREE.Vector3(2, 1.08, 0), n, makeDamage(pt), FireTuning.sootFrom, false);
    expect(hb.length).toBeGreaterThan(0);
    expect(sb.layerOf(hb[0]!)).toBe(-1);

    stepSim(0.6, 1 / 60);
    expect(sb.activeLayers).toBe(0);
    expect(sb.activePieces).toBe(0);
    expect(sb.dropletsSpawned).toBe(0);
    expect(sb.worldDropsDetached).toBe(0);
  });

  it('9. recycles layers via LRU eviction (restoring baseSkin) and leaks zero slots on clear', () => {
    const sb = gore.sliced.seamBleed;
    const firstGroups: Array<ReturnType<typeof gore.sliced.cut>> = [];
    const totalVictims = SLICE_BLOOD_LAYERS + 3;
    for (let i = 0; i < totalVictims; i++) {
      const x = (i - 8) * 1.5;
      const c = spawnTrooper(x, 0);
      const pt = new THREE.Vector3(x, 1.08, 0);
      const h = gore.sliced.cut(c, pt, new THREE.Vector3(0, 1, 0), makeDamage(pt));
      for (const piece of h) {
        piece.releaseAt = 9999;
        piece.ragAt = 0;
      }
      firstGroups.push(h);
      // Small clock tick so bornAt is strictly ordered for deterministic LRU eviction.
      stepSim(0.02, 0.02);
    }

    expect(sb.activeLayers).toBe(SLICE_BLOOD_LAYERS);
    // Earliest victims must have been evicted and restored to `sharedSkinMat`!
    const evictedHalf = firstGroups[0]![0]!;
    expect(sb.layerOf(evictedHalf)).toBe(-1);
    const mats = evictedHalf.mesh.material as THREE.Material[];
    expect(mats[0]).toBe(sharedSkinMat);

    // Most recent victim owns a valid active layer.
    const newestHalf = firstGroups[totalVictims - 1]![0]!;
    expect(sb.layerOf(newestHalf)).toBeGreaterThanOrEqual(0);

    // Clearing releases every layer, piece, and droplet cleanly.
    gore.clear();
    expect(sb.activeLayers).toBe(0);
    expect(sb.activePieces).toBe(0);
    expect(sb.activeDroplets).toBe(0);
  });
});
