import { Bone, Color, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { VISOR, MASK } from '../characters/anatomy/faceGear';
import type { ChunkField } from './chunks';
import { coating, laminate, releaseChips } from './visorChips';

describe('laminated debris', () => {
  it('closes each bevel with the opposite winding, keeping the backing dark', () => {
    const g = laminate();
    const p = g.getAttribute('position'), c = g.getAttribute('color');
    expect(c.count).toBe(p.count);
    const key = (i: number) => new Vector3().fromBufferAttribute(p, i).toArray().join(',');
    const edges = new Map<string, number>();
    let volume = 0;
    for (let i = 0; i < p.count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = key(i + j), b = key(i + (j + 1) % 3);
        const k = [a, b].sort().join('/');
        edges.set(k, (edges.get(k) ?? 0) + (a > b ? 1 : -1));
      }
      const v = [0, 1, 2].map(n => new Vector3().fromBufferAttribute(p, i + n));
      const normal = v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!));
      expect(normal.lengthSq()).toBeGreaterThan(1e-8);
      volume += normal.dot(v[0]!) / 6;
    }
    expect(volume).toBeGreaterThan(0.15);
    expect([...edges.values()].every(e => e === 0)).toBe(true);
    expect(c.getZ(6)).toBeGreaterThan(8 * c.getZ(3));
    g.dispose();
  });
  it('separates the two broken surfaces in local axes without extra random calls', () => {
    const head = new Bone();
    head.rotation.set(0.8, 0.4, -1.7);
    head.position.set(0.6, 1.65, 2);
    head.updateMatrixWorld();
    const fit = { scale: 1, eyeX: 0.034, eyeY: 0.063, eyeZ: 0.076, mouthZ: 0.074, front: 0.107, mouthY: 0.03, brow: 0.11 };
    const lens = new Vector3(0.006, 0.075, 0.114);
    const spawn = vi.fn(), rng = vi.spyOn(Math, 'random');
    try {
      releaseChips({ spawn } as unknown as ChunkField, head, fit, VISOR | MASK, new Vector3(0, 0, -1), lens,
        'trooper', new Vector3(0.04, 0.07, 0.114));
      expect(rng).not.toHaveBeenCalled();
    } finally {
      rng.mockRestore();
    }
    expect(spawn).toHaveBeenCalledTimes(10);
    for (const [i, args] of spawn.mock.calls.entries()) {
      const p = head.worldToLocal(new Vector3(...args.slice(1, 4)));
      expect(Math.abs(p.y - (i < 6 ? lens.y : fit.mouthY))).toBeLessThan(0.019);
      expect(args[0]).toBe('scrap');
      expect(args[7]).toBeLessThan(0.02);
      expect(!!args[10]).toBe(i < 6);
    }
    const reused = coating(new Color(1, 1045, 0), 0x00eeff);
    expect(reused.g).toBeGreaterThan(4 * reused.r);
    const dry = coating(reused.setRGB(0.06, 660, 0), 0);
    expect(dry.g).toBeLessThan(0.03);
  });
});
