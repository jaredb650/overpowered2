import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { mulberry32 } from '../core/math';
import { makeCtx } from '../sandbox/harness';
import { BloodField } from './blood';
import { ChunkField } from './chunks';
import { FleshClock } from './cooked';
import { ImpactEvents } from './impacts';

const original = Gore4.viscera;
afterEach(() => {
  Gore4.viscera = original;
  vi.restoreAllMocks();
});

function load(enabled: boolean) {
  Gore4.viscera = enabled;
  const scene = new THREE.Scene();
  const ctx = makeCtx({ render: { scene } as unknown as Ctx['render'] });
  const chunks = new ChunkField(ctx, new BloodField(ctx), new ImpactEvents(ctx));
  const random = vi.spyOn(Math, 'random').mockImplementation(mulberry32(151));
  chunks.ensure();
  const draws = random.mock.calls.length;
  random.mockRestore();
  const { meshes, extent } = chunks as unknown as {
    meshes: Map<string, THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>>;
    extent: Map<string, THREE.Vector3>;
  };
  return { meshes, extent, draws, scene };
}

describe('loose fragment surfaces', () => {
  it('preserves all boxes, instanced draws, seeded UUIDs and random draws across the switch', () => {
    const old = load(false), updated = load(true);
    expect(updated.draws).toBe(old.draws);
    expect(updated.extent).toEqual(old.extent);
    expect(updated.scene.children.map(m => m.uuid)).toEqual(old.scene.children.map(m => m.uuid));
    for (const kind of ['meat', 'boneShaft', 'boneSliver']) {
      const a = old.meshes.get(kind)!, b = updated.meshes.get(kind)!;
      expect(b.geometry.uuid).toBe(a.geometry.uuid);
      expect(b.material.uuid).toBe(a.material.uuid);
      expect(b.geometry.boundingBox).toEqual(a.geometry.boundingBox);
      expect(b.geometry.index!.count).toBe(a.geometry.index!.count);
      expect(b.geometry.getAttribute('position').array).not.toEqual(a.geometry.getAttribute('position').array);
      const normal = b.geometry.getAttribute('normal');
      for (let j = 0; j < normal.count; j++) {
        expect(Math.hypot(normal.getX(j), normal.getY(j), normal.getZ(j))).toBeCloseTo(1, 4);
      }
    }
    expect(old.meshes.get('meat')!.material.clearcoat).toBe(0.9);
    expect(updated.meshes.get('meat')!.material.clearcoat).toBeLessThan(0.5);
  });

  it('has dark recesses and an unbroken surface with every edge paired in reverse', () => {
    const g = load(true).meshes.get('meat')!.geometry;
    const pos = g.getAttribute('position'), colors = g.getAttribute('color'), indices = g.index!.array;
    expect(pos.count).toBe(92);
    expect(indices.length).toBe(180 * 3);
    const points = Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i));
    const edges = new Set<number>();
    let recessed = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
      const face = new THREE.Triangle(points[a]!, points[b]!, points[c]!);
      expect(face.getArea()).toBeGreaterThan(0.001);
      if (face.getNormal(new THREE.Vector3()).dot(points[a]!) < 0) recessed++;
      for (const [x, y] of [[a, b], [b, c], [c, a]]) {
        const edge = x * pos.count + y;
        expect(edges.has(edge)).toBe(false);
        edges.add(edge);
      }
    }
    for (const edge of edges) expect(edges.has((edge % pos.count) * pos.count + Math.floor(edge / pos.count))).toBe(true);
    expect(recessed).toBeGreaterThan(4);
    expect(points.filter((_, i) => colors.getX(i) < 0.1).length).toBeGreaterThan(10);
    expect(Math.max(...points.map((_, i) => colors.getY(i)))).toBeLessThan(0.2);
  });

  it('shades before the original burn and dry blends with a stable per-instance coordinate', () => {
    const { meshes } = load(true);
    const meat = meshes.get('meat')!.material, bone = meshes.get('boneSliver')!.material;
    expect(bone.customProgramCacheKey()).not.toBe(meat.customProgramCacheKey());
    for (const material of [meat, bone]) {
      const shader = { ...THREE.ShaderLib.physical, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      expect(shader.uniforms.uFleshNow).toBe(FleshClock);
      expect(shader.vertexShader).toContain('float(gl_InstanceID)');
      expect(shader.fragmentShader).toContain('float valley');
      expect(shader.fragmentShader.indexOf('float valley')).toBeLessThan(shader.fragmentShader.indexOf('float lum'));
      expect(shader.fragmentShader).toContain('roughnessFactor -=');
      expect(shader.fragmentShader.indexOf('roughnessFactor -=')).toBeLessThan(shader.fragmentShader.indexOf('0.86, vCooked'));
      expect(shader.fragmentShader).toContain('material.clearcoat *= (1.0 - vCooked)');
    }
  });
});
