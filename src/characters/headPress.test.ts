/** A head pressed out of shape: what is past the face it met is moved, sideways too; the rest and the shared original are not. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PressedHead, pressPoint, type HeadPress } from './headPress';

const face = (limit: number): HeadPress => ({ normal: new THREE.Vector3(0, 0, 1), limit, soft: 0.012, spread: 2 });

describe('a head driven against a floor', () => {
  it('is flat where it met it, wider for it, and untouched behind', () => {
    const nose = new THREE.Vector3(0.03, 0.1, 0.12), nape = new THREE.Vector3(0.03, 0.1, -0.09);
    pressPoint(nose, null, [face(0.07)], 1);
    pressPoint(nape, null, [face(0.07)], 1);
    expect(nose.z).toBeLessThan(0.078);
    expect(nose.x).toBeGreaterThan(0.031);
    expect(nape.toArray()).toEqual([0.03, 0.1, -0.09]);
  });
  it('moves only the head of a copy, and gives the original back when he is given back', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.7, 0.12, 0, 1.7, 0.12], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([4, 0, 0, 0, 2, 0, 0, 0], 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4));
    const head = new PressedHead(4, new THREE.Vector3(0, 1.6, 0), 1);
    expect(head.of(g)).toBe(g);
    head.set([face(0.05)]);
    const p = head.of(g).getAttribute('position');
    expect(p.getZ(0)).toBeLessThan(0.06);
    expect(p.getZ(1)).toBeCloseTo(0.12, 5);
    expect(g.getAttribute('position').getZ(0)).toBeCloseTo(0.12, 5);
    expect(head.of(head.of(g))).toBe(head.of(g));
    head.set([]);
    expect(head.of(g)).toBe(g);
  });
});
