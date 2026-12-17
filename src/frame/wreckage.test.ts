import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { ModelMaterials } from '../progression/modelkit';
import { FrameWreckage } from './wreckage';

function rig() {
  const scene = new THREE.Scene();
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true });
  const raycast = vi.fn((from: THREE.Vector3, dir: THREE.Vector3, reach: number) => {
    if (dir.y !== -1 || from.y - reach > 6) return null;
    return { point: new THREE.Vector3(from.x, 6, from.z), normal: new THREE.Vector3(0, 1, 0) };
  });
  const ctx = {
    render: { scene, lights: { flash: vi.fn() } }, physics: { raycast }, audio: { play: vi.fn() },
    fx: { dust: vi.fn(), chips: vi.fn(), explosion: vi.fn(), smoke: vi.fn(), embers: vi.fn() },
  };
  return { scene, solid, raycast, fx: ctx.fx, wreck: new FrameWreckage(ctx as unknown as Ctx, { solid } as ModelMaterials) };
}

describe('Frame wreckage', () => {
  it('folds and chars only the struck instance, then restores the shared panel', () => {
    const { solid, wreck } = rig();
    const shared = new THREE.BoxGeometry(2, 2, 2);
    shared.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(shared.attributes.position.count * 3).fill(1), 3));
    const m = new THREE.Mesh(shared, solid);
    m.position.set(10, 4, -10);
    wreck.dent(m, new THREE.Vector3(10, 4, -9), 0.8);
    expect(m.geometry).not.toBe(shared);
    expect(Math.min(...m.geometry.attributes.color.array)).toBeLessThan(0.3);
    const p = m.geometry.attributes.position;
    expect(Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i))
      .some(v => Math.abs(v.x) + Math.abs(v.y) < 0.01 && v.z > 0 && v.z < 0.6)).toBe(true);
    expect(Math.min(...shared.attributes.color.array)).toBe(1);
    const dispose = vi.spyOn(m.geometry, 'dispose');
    wreck.clear();
    expect(m.geometry).toBe(shared);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('settles on the deck and stops probing, limits repeat drops and disposes its own geometry', () => {
    const { scene, solid, raycast, fx, wreck } = rig();
    const burst = () => wreck.burst(new THREE.Vector3(18, 6, 0), '#978773', '#edaf37');
    burst();
    expect(scene.children).toHaveLength(10);
    const first = scene.children[0] as THREE.Mesh;
    const dispose = vi.spyOn(first.geometry, 'dispose');
    const keep = vi.spyOn(solid, 'dispose');
    for (let i = 0; i < 180; i++) wreck.update(1 / 60);
    for (const mesh of scene.children) {
      expect(mesh.visible).toBe(true);
      expect(new THREE.Box3().setFromObject(mesh).min.y).toBeCloseTo(6);
    }
    expect(fx.explosion).toHaveBeenCalledOnce();
    expect(fx.dust).toHaveBeenCalledTimes(10);
    raycast.mockClear();
    wreck.update(0.1);
    expect(raycast).not.toHaveBeenCalled();
    burst();
    burst();
    expect(dispose).toHaveBeenCalledOnce();
    expect(scene.children).toHaveLength(28);
    wreck.clear();
    expect(keep).not.toHaveBeenCalled();
    expect(scene.children).toHaveLength(0);
  });
});
