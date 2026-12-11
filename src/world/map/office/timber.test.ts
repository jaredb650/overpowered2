import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Timber } from './timber';

describe('Office door timber', () => {
  it('tiles each leaf without gaps and produces the same fracture map on different clients', () => {
    for (const w of [0.905, 1.105, 2.905, 3.905]) {
      const t = new Timber(w, 2.69, 1297);
      let area = 0, asymmetric = 0;
      for (const [i, f] of t.fibres.entries()) {
        let a = f.corners[f.corners.length - 1]!;
        for (const b of f.corners) {
          area += (a.x * b.y - b.x * a.y) / 2;
          if (b.across !== -1 && !t.fibres[b.across]!.corners.some(c => c.across === i)) asymmetric++;
          a = b;
        }
      }
      expect(asymmetric).toBe(0);
      expect(area).toBeCloseTo(t.w * t.h, 6);
      expect(t.fibres).toEqual(new Timber(w, 2.69, 1297).fibres);
    }
  });

  it('drops the lower section once separated from the last intact hinge, with no cut across the top', () => {
    const t = new Timber(1.105, 2.69, 3041);
    const live = new Uint8Array(t.fibres.length).fill(1);
    const bottom = t.at(0.7, 0.6), top = t.at(0.7, 2);
    for (let i = 0; i < live.length; i++) if (Math.abs(t.fibres[i]!.y - 1.3) < 0.25) live[i] = 0;
    expect(t.connected(live, t.anchors)[bottom]).toBe(1);
    live[t.anchors[0]!] = 0;
    const hanging = t.connected(live, t.anchors);
    expect(hanging[top]).toBe(1);
    expect(hanging[bottom]).toBe(0);
    const mesh = t.geometry(hanging, new THREE.Color());
    mesh.computeBoundingBox();
    expect(mesh.boundingBox!.min.y).toBeGreaterThan(1);
    expect(mesh.userData.solidIndices).toBeLessThan(mesh.index!.count);
    mesh.dispose();
  });
});
