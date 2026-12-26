import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CharacterInstance, Ctx } from '../core/contracts';
import {
  bucklePlate,
  DEFAULT_SHATTER_CHANCE,
  deformPlateLocal,
  MAX_FLYING,
  PlateDebris,
  plateGeometry,
  plateMaterial,
  plateShards,
  resetPlateDeform,
  type Plate,
  type PlatePaint,
  type PlateSpec,
} from './armor';
import { plateShatterChance } from './damage';

const PAINT: PlatePaint = {
  body: 0x607080,
  rib: 0x506070,
  edge: 0x90a0b0,
  bolt: 0xc0c8d0,
  stripe: 0xd0a030,
};

const HELMET_SPEC: PlateSpec = {
  regions: ['head'],
  bone: 0,
  hp: 0.3,
  size: [0.26, 0.24, 0.08],
  offset: [0, 0.04, 0],
  shape: 'slab',
  paint: PAINT,
  worn: 'helmet',
};

const BRUTE_CHEST_SPEC: PlateSpec = {
  regions: ['chest'],
  bone: 1,
  hp: 0.15,
  size: [0.56, 0.4, 0.09],
  offset: [0, 0.02, 0.27],
  shape: 'slab',
  paint: PAINT,
};

const BRUTE_SLEEVE_SPEC: PlateSpec = {
  regions: ['armL'],
  bone: 2,
  hp: 0.07,
  size: [0.2, 0.26, 0.03],
  offset: [0.1, -0.2, 0],
  shape: 'sleeve',
  paint: PAINT,
};

function makeCtx(): { ctx: Ctx; scene: THREE.Scene } {
  const scene = new THREE.Scene();
  const ctx = {
    time: { frame: 41 },
    render: {
      scene,
      materials: {
        patch: <T extends THREE.Material>(m: T): T => m,
      },
    },
  } as unknown as Ctx;
  return { ctx, scene };
}

function makePlate(spec: PlateSpec, ctx: Ctx, worn = false): { plate: Plate; bone: THREE.Group } {
  const bone = new THREE.Group();
  bone.position.set(1, 1.5, -2);
  bone.updateMatrixWorld(true);
  const geom = worn ? new THREE.SphereGeometry(0.14, 8, 6) : plateGeometry(spec);
  const mat = worn ? new THREE.MeshStandardMaterial({ color: spec.paint.body }) : plateMaterial(ctx);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
  bone.add(mesh);
  bone.updateMatrixWorld(true);
  return { plate: { spec, hp: 20, mesh, worn }, bone };
}

function minLuminance(geometry: THREE.BufferGeometry): number {
  const col = geometry.getAttribute('color') as THREE.BufferAttribute;
  let min = Infinity;
  for (let i = 0; i < col.count; i++) {
    const lum = 0.299 * col.getX(i) + 0.587 * col.getY(i) + 0.114 * col.getZ(i);
    if (lum < min) min = lum;
  }
  return min;
}

function maxLuminance(geometry: THREE.BufferGeometry): number {
  const col = geometry.getAttribute('color') as THREE.BufferAttribute;
  let max = -Infinity;
  for (let i = 0; i < col.count; i++) {
    const lum = 0.299 * col.getX(i) + 0.587 * col.getY(i) + 0.114 * col.getZ(i);
    if (lum > max) max = lum;
  }
  return max;
}

describe('all-armor shattering (PlateDebris)', () => {
  it('marks only fresh debris with the current shot frame, including reused meshes', () => {
    const { ctx, scene } = makeCtx();
    const debris = new PlateDebris(ctx);
    const dir = new THREE.Vector3(0, 0, 1);
    const { plate, bone } = makePlate(HELMET_SPEC, ctx, true);
    debris.launch(plate, dir, 0);
    expect(plate.mesh.userData.detachedFrame).toBe(41);
    ctx.time.frame++;
    debris.launch(makePlate(BRUTE_CHEST_SPEC, ctx).plate, dir, 1);
    const shards = scene.children.filter(m => m !== plate.mesh);
    expect(shards.length).toBeGreaterThan(0);
    for (const shard of shards) expect(shard.userData.detachedFrame).toBe(42);
    expect(plate.mesh.userData.detachedFrame).toBe(41);
    expect(plate.mesh.visible).toBe(true);

    debris.release(plate.mesh);
    expect(plate.mesh.userData.detachedFrame).toBeUndefined();
    bone.add(plate.mesh);
    debris.clear();
    ctx.time.frame++;
    debris.launch(plate, dir, 1);
    expect(scene.children.some(m => shards.includes(m))).toBe(true);
    for (const shard of scene.children) expect(shard.userData.detachedFrame).toBe(43);
  });

  it('tags every riot shield fragment on the frame the shield breaks', () => {
    const { ctx, scene } = makeCtx();
    const debris = new PlateDebris(ctx);
    debris.shatterShield({ props: [] } as unknown as CharacterInstance, false, new THREE.Vector3(), 0, new THREE.Vector3(0, 0, 1));
    expect(scene.children).toHaveLength(6);
    for (const shard of scene.children) expect(shard.userData.detachedFrame).toBe(41);
  });

  it('shatters fallback head plates into 2–3 pieces with darker backing, or launches intact when shatter does not trigger', () => {
    const { ctx, scene } = makeCtx();
    const debris = new PlateDebris(ctx);
    const dir = new THREE.Vector3(0, 0.2, 1).normalize();

    // Shatter guaranteed: 2–3 shards, original helmet mesh detached & hidden.
    const counts = new Set<number>();
    for (let trial = 0; trial < 20; trial++) {
      const { plate, bone } = makePlate(HELMET_SPEC, ctx, true);
      debris.launch(plate, dir, 1);
      expect(plate.mesh.parent).toBeNull();
      expect(plate.mesh.visible).toBe(false);
      expect(scene.children.includes(plate.mesh)).toBe(false);
      expect(scene.children.length).toBeGreaterThanOrEqual(2);
      expect(scene.children.length).toBeLessThanOrEqual(3);
      counts.add(scene.children.length);

      // Shards diverge and tumble over time.
      const beforePos = scene.children.map(c => c.position.clone());
      const beforeRot = scene.children.map(c => c.rotation.clone());
      debris.update(0.1);
      for (let i = 0; i < scene.children.length; i++) {
        const c = scene.children[i]!;
        expect(c.position.distanceTo(beforePos[i]!)).toBeGreaterThan(0.1);
        const rotDelta = Math.abs(c.rotation.x - beforeRot[i]!.x) + Math.abs(c.rotation.y - beforeRot[i]!.y) + Math.abs(c.rotation.z - beforeRot[i]!.z);
        expect(rotDelta).toBeGreaterThan(0.1);
      }
      debris.clear();
      expect(bone.children.length).toBe(0);
    }
    expect(counts.has(2) || counts.has(3)).toBe(true);

    // Intact pop-off when shatterChance = 0.
    const { plate: intact } = makePlate(HELMET_SPEC, ctx, true);
    debris.launch(intact, dir, 0);
    expect(scene.children).toEqual([intact.mesh]);
    expect(intact.mesh.visible).toBe(true);
    expect(debris.activeCount).toBe(1);
    debris.clear();

    // Fallback plate geometry includes both painted outer face and darker backing, cached per spec.
    const shards = plateShards(HELMET_SPEC, 3);
    expect(shards).toHaveLength(3);
    expect(plateShards(HELMET_SPEC, 3)).toBe(shards);
    for (const s of shards) {
      expect(s.geometry.getAttribute('position').count).toBeGreaterThan(0);
      expect(minLuminance(s.geometry)).toBeLessThan(maxLuminance(s.geometry) * 0.4);
    }
  });

  it('shatters body/Brute slab and limb sleeve plates into 2–4 jagged shards, or launches intact when shatter does not trigger', () => {
    const { ctx, scene } = makeCtx();
    const debris = new PlateDebris(ctx);
    const dir = new THREE.Vector3(0.3, 0.1, 1).normalize();

    for (const spec of [BRUTE_CHEST_SPEC, BRUTE_SLEEVE_SPEC]) {
      for (let trial = 0; trial < 20; trial++) {
        const { plate } = makePlate(spec, ctx, false);
        debris.launch(plate, dir, 1);
        expect(plate.mesh.parent).toBeNull();
        expect(plate.mesh.visible).toBe(false);
        expect(scene.children.length).toBeGreaterThanOrEqual(2);
        expect(scene.children.length).toBeLessThanOrEqual(4);
        expect(debris.activeCount).toBe(scene.children.length);
        debris.clear();
      }

      // Intact pop-off when shatterChance = 0.
      const { plate: intact } = makePlate(spec, ctx, false);
      debris.launch(intact, dir, 0);
      expect(scene.children).toEqual([intact.mesh]);
      expect(intact.mesh.visible).toBe(true);
      expect(debris.activeCount).toBe(1);
      debris.clear();

      // Cached shard geometry with outer paint + darker fractured core.
      const cached4 = plateShards(spec, 4);
      expect(cached4).toHaveLength(4);
      expect(plateShards(spec, 4)).toBe(cached4);
      for (const s of cached4) {
        expect(s.geometry.getAttribute('position').count).toBeGreaterThan(0);
        expect(minLuminance(s.geometry)).toBeLessThan(maxLuminance(s.geometry) * 0.55);
      }
    }
  });

  it('keeps pooled plate.mesh restorable via release() and cleans up + recycles shards on expiry, clear(), and MAX_FLYING overflow', () => {
    const { ctx, scene } = makeCtx();
    const debris = new PlateDebris(ctx);
    const dir = new THREE.Vector3(0, 0, 1);

    // 1. Shattered plate mesh stays intact in memory and restores cleanly on release().
    const { plate, bone } = makePlate(BRUTE_CHEST_SPEC, ctx, false);
    const originalGeom = plate.mesh.geometry;
    const originalMat = plate.mesh.material;
    debris.launch(plate, dir, 1);
    expect(plate.mesh.visible).toBe(false);
    expect(plate.mesh.parent).toBeNull();

    // Simulate enemy respawn re-attaching its pooled plate mesh.
    debris.release(plate.mesh);
    bone.add(plate.mesh);
    expect(plate.mesh.visible).toBe(true);
    expect(plate.mesh.scale.x).toBe(1);
    expect(plate.mesh.scale.y).toBe(1);
    expect(plate.mesh.scale.z).toBe(1);
    expect(plate.mesh.geometry).toBe(originalGeom);
    expect(plate.mesh.material).toBe(originalMat);

    // 2. Expiry via update(dt) removes all shards from scene and returns them to the internal pool.
    const spawnedMeshes = new Set(scene.children);
    expect(spawnedMeshes.size).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < 30; i++) debris.update(0.1);
    expect(scene.children.length).toBe(0);
    expect(debris.activeCount).toBe(0);
    expect(debris.pooledCount).toBe(spawnedMeshes.size);

    // Next shatter reuses pooled shard meshes instead of leaking new ones.
    debris.launch(plate, dir, 1);
    const reusedCount = scene.children.filter(c => spawnedMeshes.has(c)).length;
    expect(reusedCount).toBeGreaterThan(0);

    // 3. clear() removes all remaining shards from the scene.
    debris.clear();
    expect(scene.children.length).toBe(0);
    expect(debris.activeCount).toBe(0);

    // 4. Intact plate released mid-fade restores visible = true and scale = 1.
    debris.release(plate.mesh);
    bone.add(plate.mesh);
    debris.launch(plate, dir, 0);
    debris.update(1.45);
    debris.release(plate.mesh);
    expect(plate.mesh.visible).toBe(true);
    expect(plate.mesh.scale.x).toBe(1);
    expect(plate.mesh.scale.y).toBe(1);
    expect(plate.mesh.scale.z).toBe(1);
    expect(debris.activeCount).toBe(0);

    // 5. Respects MAX_FLYING cap under heavy multi-shard bursts.
    for (let i = 0; i < 30; i++) {
      const { plate: burstPlate } = makePlate(BRUTE_CHEST_SPEC, ctx, false);
      debris.launch(burstPlate, dir, 1);
      expect(debris.activeCount).toBeLessThanOrEqual(MAX_FLYING);
      expect(scene.children.length).toBeLessThanOrEqual(MAX_FLYING);
    }
    debris.clear();
    expect(scene.children.length).toBe(0);
    expect(debris.activeCount).toBe(0);
  });

  it('scales shatter probability with weapon class, overkill, AP ammo, explosives, and piercing hits', () => {
    const light = plateShatterChance({ amount: 14, type: 'bullet', source: 'smg' }, 21, 0);
    expect(light).toBeCloseTo(DEFAULT_SHATTER_CHANCE, 5);

    const medium = plateShatterChance({ amount: 35, type: 'bullet', source: 'harrow' }, 21, 0);
    expect(medium).toBeGreaterThan(light);

    const heavy = plateShatterChance({ amount: 75, type: 'bullet', source: 'piledriver' }, 21, 15);
    expect(heavy).toBeGreaterThanOrEqual(0.9);
    expect(heavy).toBeLessThanOrEqual(1);

    const explosive = plateShatterChance({ amount: 120, type: 'explosive', source: 'rocket' }, 21, 0);
    expect(explosive).toBeGreaterThanOrEqual(0.9);

    const piercing = plateShatterChance({ amount: 90, type: 'bullet', source: 'sabot', pierces: true, armorPiercing: true }, 21, 0);
    expect(piercing).toBeGreaterThanOrEqual(0.9);
  });
});

describe('locational armor plate deformation, scraping, and buckling', () => {
  it('drops the Brute optics on direct contact and restores them when the helmet is reused', () => {
    const { ctx } = makeCtx();
    const spec: PlateSpec = { ...HELMET_SPEC, shape: 'helmet' };
    const { plate } = makePlate(spec, ctx, false);
    const original = plate.mesh.geometry;
    const strike = (y: number) => deformPlateLocal(plate.mesh, new THREE.Vector3(0.025, y, 0.171),
      new THREE.Vector3(0, 0, 1), { amount: 14, type: 'bullet', source: 'smg', dir: new THREE.Vector3(0, 0, -1), force: 8 });
    strike(0.081);
    expect(plate.mesh.geometry.drawRange.count).toBe(Infinity);
    strike(0.003);
    expect(plate.mesh.geometry.drawRange.count).toBe(original.getAttribute('position').count - 36);
    expect(original.drawRange.count).toBe(Infinity);
    resetPlateDeform(plate.mesh);
    strike(0.081);
    expect(plate.mesh.geometry.drawRange.count).toBe(Infinity);
  });

  it('dents vertices locally around bullet hits without mutating the shared base plateGeometry and resets cleanly for pooling', () => {
    const { ctx } = makeCtx();
    const sharedGeo = plateGeometry(BRUTE_CHEST_SPEC);
    const sharedPosBefore = Float32Array.from((sharedGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array);

    const { plate } = makePlate(BRUTE_CHEST_SPEC, ctx, false);
    const { plate: pristineNeighbor } = makePlate(BRUTE_CHEST_SPEC, ctx, false);
    expect(plate.mesh.geometry).toBe(sharedGeo);

    // Strike the upper-right face of the chest plate.
    const hitPt = new THREE.Vector3(0.14, 0.1, 0.045);
    const hitN = new THREE.Vector3(0, 0, 1);
    deformPlateLocal(plate.mesh, hitPt, hitN, {
      amount: 65, type: 'bullet', source: 'harrow', dir: new THREE.Vector3(0, 0, -1), force: 25,
    });

    // Deformed mesh forked its own geometry, unbatched via userData.deformed, and left sharedGeo untouched.
    expect(plate.mesh.userData.deformed).toBe(true);
    expect(plate.mesh.geometry).not.toBe(sharedGeo);
    expect(pristineNeighbor.mesh.geometry).toBe(sharedGeo);
    const sharedPosAfter = (sharedGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    expect(Array.from(sharedPosAfter)).toEqual(Array.from(sharedPosBefore));

    // Measure locational displacement: vertices near upper-right hit moved more than distant lower-left vertices.
    const defPos = plate.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    let nearDisp = 0;
    let farDisp = 0;
    for (let i = 0; i < defPos.count; i++) {
      const bx = sharedPosBefore[i * 3]!;
      const by = sharedPosBefore[i * 3 + 1]!;
      const bz = sharedPosBefore[i * 3 + 2]!;
      const dx = defPos.getX(i) - bx;
      const dy = defPos.getY(i) - by;
      const dz = defPos.getZ(i) - bz;
      const disp = Math.hypot(dx, dy, dz);
      const distToHit = Math.hypot(bx - hitPt.x, by - hitPt.y, bz - hitPt.z);
      if (distToHit < 0.14) nearDisp = Math.max(nearDisp, disp);
      else if (distToHit > 0.34) farDisp = Math.max(farDisp, disp);
    }
    expect(nearDisp).toBeGreaterThan(0.005);
    expect(nearDisp).toBeGreaterThan(farDisp * 3);

    // Pooling reset restores the shared pristine geometry and clears deformed flag.
    resetPlateDeform(plate.mesh);
    expect(plate.mesh.userData.deformed).toBe(false);
    expect(plate.mesh.geometry).toBe(sharedGeo);
  });

  it('accumulates local fractures in the private shell finish, without touching wear, neighbours or reuse', () => {
    const { ctx } = makeCtx();
    const { plate } = makePlate(BRUTE_CHEST_SPEC, ctx, false);
    const base = plate.mesh.geometry;
    const face = new THREE.Vector3(0.094, 0.057, 0.072);
    const strike = (x: number) => {
      face.x = x;
      deformPlateLocal(plate.mesh, face, new THREE.Vector3(0, 0, 1),
        { amount: 40, type: 'bullet', source: 'smg', dir: new THREE.Vector3(0, 0, -1), force: 8 });
    };
    const pressure = () => {
      const uv = plate.mesh.geometry.attributes.uv!;
      return Array.from({ length: uv.count }, (_, k) => Math.max(0, -uv.getY(k) - 2));
    };
    const wear = () => {
      const uv = plate.mesh.geometry.attributes.uv!;
      return Array.from({ length: uv.count }, (_, k) => uv.getX(k));
    };
    const pristine = wear();
    strike(0.094);
    const first = pressure();
    expect(Math.max(...first)).toBeGreaterThan(0.38);
    expect(first.filter(v => v > 0).length).toBeLessThan(first.length / 2);
    strike(0.075);
    const second = pressure();
    expect(second.some((v, k) => first[k]! > 0 && v > first[k]!)).toBe(true);
    expect(second.every((v, k) => v >= first[k]!)).toBe(true);
    expect(wear()).toEqual(pristine);
    resetPlateDeform(plate.mesh);
    expect(plate.mesh.geometry).toBe(base);
    expect(Math.max(...pressure())).toBe(0);
    strike(0.094);
    expect(pressure()).toEqual(first);
    for (let k = 0; k < 8; k++) strike(0.094);
    expect(Math.max(...pressure())).toBeCloseTo(1.9, 5);
  });

  it('carves a directional blade crease with bare-steel scraping tint on katana slashes and buckles plates toward the struck quadrant', () => {
    const { ctx } = makeCtx();
    const { plate } = makePlate(BRUTE_CHEST_SPEC, ctx, false);
    const baseCol = Float32Array.from((plate.mesh.geometry.getAttribute('color') as THREE.BufferAttribute).array as Float32Array);

    const hitPt = new THREE.Vector3(-0.15, 0.08, 0.045);
    const hitN = new THREE.Vector3(0, 0, 1);
    deformPlateLocal(plate.mesh, hitPt, hitN, {
      amount: 42, type: 'slash', source: 'sword',
      dir: new THREE.Vector3(0.4, -0.2, -0.9).normalize(),
      slicePlaneNormal: new THREE.Vector3(0.3, 0.95, 0).normalize(),
      force: 55,
    });
    expect(plate.mesh.userData.deformed).toBe(true);

    // Brighter metallic vertex tint appears along the scraped groove.
    const col = plate.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    let maxBrightGain = 0;
    for (let i = 0; i < col.count; i++) {
      const before = baseCol[i * 3]! + baseCol[i * 3 + 1]! + baseCol[i * 3 + 2]!;
      const after = col.getX(i) + col.getY(i) + col.getZ(i);
      maxBrightGain = Math.max(maxBrightGain, after - before);
    }
    expect(maxBrightGain).toBeGreaterThan(0.05);

    // Progressive buckling tilts the plate directionally and droops it further as HP drops.
    const baseY = plate.mesh.position.y;
    const baseRotY = plate.mesh.rotation.y;
    plate.hp = 14; // 70% of maxHp=20
    bucklePlate(plate, 20, hitPt);
    const yAt70 = plate.mesh.position.y;
    expect(Math.abs(plate.mesh.rotation.y - baseRotY)).toBeGreaterThan(0.01);
    expect(yAt70).toBeLessThanOrEqual(baseY);

    plate.hp = 6; // 30% of maxHp=20 (< 55% droop threshold)
    bucklePlate(plate, 20, hitPt);
    expect(plate.mesh.position.y).toBeLessThan(yAt70 - 0.005);
  });
});

