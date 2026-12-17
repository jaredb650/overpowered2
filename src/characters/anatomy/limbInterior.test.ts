import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../archetypes';
import { parseModel } from '../model';
import { HumanoidBone as HB } from '../rig';
import { buildInterior } from './build';
import { limbInterior } from './limbInterior';

describe('severed limb interiors', () => {
  it.each([1, 0.5])('keeps all triangles touching the arm and shares every original attribute at detail %s', detail => {
    const raw = readFileSync('public/assets/characters/trooper.bin');
    const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const bind = model.meta.skeleton.map(b => new THREE.Vector3(...b.pos));
    const source = buildInterior(model, rigFor(archetypeById('trooper')), bind, 17, detail);
    const chain = new Uint8Array(bind.length);
    chain[HB.upperArmL] = chain[HB.foreArmL] = chain[HB.handL] = 1;
    const arm = limbInterior(source, HB.upperArmL, chain);
    const expected: number[] = [];
    const bones = source.getAttribute('skinIndex'), weights = source.getAttribute('skinWeight');
    const attached = (v: number) => {
      for (let k = 0; k < 4; k++) if (chain[bones.getComponent(v, k)!] && weights.getComponent(v, k)) return true;
      return false;
    };
    const indices = source.index!.array;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
      if (attached(a) || attached(b) || attached(c)) expected.push(a, b, c);
    }
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.length).toBeLessThan(indices.length / 3);
    expect(Array.from(arm.index!.array)).toEqual(expected);
    for (const [name, attr] of Object.entries(source.attributes)) expect(arm.attributes[name]).toBe(attr);
    expect(limbInterior(source, HB.upperArmL, chain)).toBe(arm);
    const disposed = vi.fn();
    arm.addEventListener('dispose', disposed);
    source.dispose();
    expect(disposed).toHaveBeenCalledOnce();
  });

  it('includes joint seams even when only the last influence on one vertex belongs to the limb', () => {
    const g = new THREE.BufferGeometry();
    g.setIndex([0, 1, 2, 1, 2, 3]);
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute([0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
    g.setAttribute('skinWeight', new THREE.Uint8BufferAttribute([254, 0, 0, 1, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0], 4, true));
    const chain = new Uint8Array([0, 1]);
    expect(Array.from(limbInterior(g, 1, chain).index!.array)).toEqual([0, 1, 2]);
    chain.set([1, 0]);
    expect(Array.from(limbInterior(g, 0, chain).index!.array)).toEqual([0, 1, 2, 1, 2, 3]);
    g.dispose();
  });
});
