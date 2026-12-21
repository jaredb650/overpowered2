import { readFileSync } from 'node:fs';
import { archetypeById, rigFor } from '../../characters/archetypes';
import { parseModel } from '../../characters/model';
import { HumanoidBone as B } from '../../characters/rig';
import type { CharacterInstance } from '../../core/contracts';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { farGeometryFor } from '../../characters/Character';
import {
  buildFaceDent, buildPunchFaces, danglingEyeGeometry, dentAmountAt, eyeballGibAsset, FACE_DENT_CENTER, FACE_DENT_DEPTH,
  faceDentFarGeometry, faceDentGeometry, faceDentTriangles, leftEyeSocket, rightEyePivot,
} from './faceDent';
import { fitFor, UNIT_HEAD, UNIT_NECK, type StumpFit } from './index';

const UNIT: StumpFit = { scale: 1, neck: [UNIT_NECK, UNIT_NECK], head: UNIT_HEAD, neckColor: 0x223038, headColor: 0x806558 };

describe('faceDent prebuilt gore head', () => {
  const g = faceDentGeometry(UNIT);
  const pos = g.getAttribute('position');
  const idx = g.getIndex()!;

  it('builds a clean, cached mesh within triangle budget with all stump attributes finite and valid', () => {
    expect(idx.count / 3).toBe(faceDentTriangles());
    expect(faceDentTriangles()).toBeGreaterThan(2000);
    expect(faceDentTriangles()).toBeLessThanOrEqual(7500);
    expect(pos.count).toBeLessThan(65536);
    expect(faceDentGeometry(UNIT)).toBe(g);

    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aTis', 4], ['aCoat', 4]] as const) {
      const a = g.getAttribute(name);
      expect(a, name).toBeDefined();
      expect(a.itemSize, name).toBe(size);
      expect(a.count, name).toBe(pos.count);
      const arr = a.array as Float32Array;
      for (let i = 0; i < arr.length; i++) expect(Number.isFinite(arr[i]!)).toBe(true);
    }
  });

  it('caves the front of the face in 4 to 5 cm centred on the nose', () => {
    const centreDepth = dentAmountAt(FACE_DENT_CENTER);
    expect(FACE_DENT_DEPTH).toBeGreaterThanOrEqual(0.04);
    expect(FACE_DENT_DEPTH).toBeLessThanOrEqual(0.05);
    expect(centreDepth).toBeGreaterThanOrEqual(0.04);
    expect(centreDepth).toBeLessThanOrEqual(0.052);
    // Back of the head is untouched.
    expect(dentAmountAt(new THREE.Vector3(0, 0.1, -0.09))).toBe(0);

    // Front-most vertex near nose centre is pushed well back compared to un-dented +0.104 m.
    let noseMaxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(x) < 0.012 && Math.abs(y - 0.088) < 0.012 && z > 0) {
        noseMaxZ = Math.max(noseMaxZ, z);
      }
    }
    expect(noseMaxZ).toBeLessThan(0.072);
    expect(noseMaxZ).toBeGreaterThan(0.035);
  });

  it('builds a separate swinging right eye child pivoted at the right socket and a free left eyeball gib', () => {
    const fit = fitFor('trooper');
    const { head, danglingEye } = buildFaceDent(fit);
    expect(head.children).toContain(danglingEye);
    const pivot = rightEyePivot(fit);
    expect(danglingEye.position.distanceTo(pivot)).toBeLessThan(1e-6);
    expect(danglingEye.position.x).toBeLessThan(0); // victim's right eye (-X)
    expect(leftEyeSocket(fit).x).toBeGreaterThan(0); // victim's left eye (+X)

    const eyeGeo = danglingEyeGeometry(fit);
    expect(eyeGeo.getIndex()!.count / 3).toBeGreaterThan(100);
    // Eye sticks forward out of the socket pivot (+Z).
    eyeGeo.computeBoundingBox();
    expect(eyeGeo.boundingBox!.max.z).toBeGreaterThan(0.03);

    // Free eyeball gib uses vertex colours and is cached.
    const gib = eyeballGibAsset();
    expect(gib.geometry).toBe(eyeballGibAsset().geometry);
    expect(gib.geometry.getAttribute('color')).toBeDefined();
    expect(gib.half.length()).toBeGreaterThan(0.01);
  });

  it('registers a compact far-batch proxy for settled corpses', () => {
    const { head } = buildFaceDent(UNIT);
    const far = farGeometryFor(head);
    expect(far).not.toBeNull();
    expect(far!.getIndex()!.count / 3).toBeLessThan(400);
    expect(faceDentFarGeometry(UNIT)).toBe(far);
  });
});

describe('helmet-off head silhouette', () => {
  for (const id of ['trooper', 'gunner', 'sniper'] as const) {
    it(`keeps the original ${id} crown, temples and back of the head through both punches`, () => {
      const data = readFileSync(`public/assets/characters/${id}.bin`);
      const model = parseModel(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
      const source = model.lods[0]!;
      const char = { mesh: { geometry: source }, rig: rigFor(archetypeById(id)) } as unknown as CharacterInstance;
      const fit = fitFor(id);
      const origin = new THREE.Vector3(...model.meta.skeleton[B.head]!.pos);
      const { position, skinIndex } = model.attributes;
      const original = position.array.slice();
      const { bruised, shattered } = buildPunchFaces(fit, undefined, char);
      const knee = buildFaceDent(fit, undefined, char);
      expect(knee.head.geometry).toBe(shattered.geometry);
      expect(knee.head.children).toHaveLength(1);
      expect(shattered.children).toHaveLength(2);
      expect(bruised.geometry).not.toBe(shattered.geometry);
      const point = new THREE.Vector3();
      const key = () => point.toArray().map(x => Math.round(x * 1e5)).join(',');
      const intact = new Set<string>();
      for (const i of source.index!.array) {
        if (skinIndex!.getX(i) !== B.head) continue;
        point.fromBufferAttribute(position, i).sub(origin).divideScalar(fit.scale);
        if (point.y > 0.01 && point.z < 0.03) intact.add(key());
      }
      expect(intact.size).toBeGreaterThan(20);
      for (const stage of [bruised, shattered]) {
        const surface = stage.geometry.getAttribute('position');
        const found = new Set<string>();
        for (let i = 0; i < surface.count; i++) {
          point.fromBufferAttribute(surface, i);
          found.add(key());
        }
        expect([...intact].filter(p => !found.has(p))).toEqual([]);
      }
      expect(position.array).toEqual(original);
    });
  }
});
