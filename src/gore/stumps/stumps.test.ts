import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARCHETYPES } from '../../characters/archetypes';
import {
  buildStump, fitFor, STUMP_FITS, STUMP_KINDS, stumpGeometry, stumpMaterial, stumpSeat, stumpSeenColors, stumpTriangles, UNIT_HEAD,
  UNIT_NECK, type StumpFit,
} from './index';

const UNIT: StumpFit = { scale: 1, neck: [UNIT_NECK, UNIT_NECK], head: UNIT_HEAD, neckColor: 0x808080, headColor: 0x808080 };
/** The most a stump may weigh. They are drawn on many bodies at once. */
const BUDGET = 6000;

describe('the generic stumps', () => {
  it('has five partial stumps for the head bone and one neck hole for the neck joint', () => {
    expect(STUMP_KINDS).toHaveLength(6);
    expect(STUMP_KINDS.filter(k => stumpSeat(k) === 'head')).toHaveLength(5);
    expect(stumpSeat('neckhole')).toBe('neck');
  });

  for (const kind of STUMP_KINDS) {
    describe(kind, () => {
      const g = stumpGeometry(kind, UNIT);
      const pos = g.getAttribute('position');
      const index = g.getIndex()!;

      it('builds inside its budget', () => {
        expect(index.count / 3).toBe(stumpTriangles(kind));
        expect(stumpTriangles(kind)).toBeGreaterThan(1500);
        expect(stumpTriangles(kind)).toBeLessThanOrEqual(BUDGET);
        expect(pos.count).toBeLessThan(65536);
      });

      it('has every attribute the material reads, with nothing not a number in any of them', () => {
        for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aTis', 4], ['aCoat', 4]] as const) {
          const a = g.getAttribute(name);
          expect(a, name).toBeDefined();
          expect(a.itemSize, name).toBe(size);
          expect(a.count, name).toBe(pos.count);
          const arr = a.array as Float32Array;
          for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i]!)) throw new Error(`${kind}.${name}[${i}] is ${arr[i]}`);
        }
        for (let i = 0; i < index.count; i++) expect(index.getX(i)).toBeLessThan(pos.count);
      });

      it('keeps colours and weights between 0 and 1, and its normals unit length', () => {
        for (const name of ['color', 'aTis', 'aCoat'] as const) {
          const arr = g.getAttribute(name).array as Float32Array;
          for (let i = 0; i < arr.length; i++) {
            if (arr[i]! < 0 || arr[i]! > 1) throw new Error(`${kind}.${name}[${i}] is ${arr[i]}`);
          }
        }
        const nor = g.getAttribute('normal');
        let bad = 0;
        for (let i = 0; i < nor.count; i++) {
          const l = Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i));
          if (Math.abs(l - 1) > 1e-3) bad++;
        }
        // A vertex only a sliver of a triangle uses may have none.
        expect(bad / nor.count).toBeLessThan(0.005);
      });

      it('stays inside the neck and head it was fitted to', () => {
        const b = g.boundingBox!;
        if (stumpSeat(kind) === 'neck') {
          // A neck stub: from inside the body to a few centimetres over the joint, no wider than the neck and what hangs off it.
          expect(b.min.y).toBeGreaterThan(-0.06);
          expect(b.max.y).toBeLessThan(0.09);
          for (let i = 0; i < pos.count; i++) expect(Math.hypot(pos.getX(i), pos.getZ(i))).toBeLessThan(UNIT_NECK + 0.02);
        } else {
          // From inside the collar to the crown, no wider than the head and a burst edge.
          expect(b.min.y).toBeGreaterThan(-0.125);
          expect(b.max.y).toBeLessThan(UNIT_HEAD[1] + 0.02);
          expect(Math.max(-b.min.x, b.max.x)).toBeLessThan(UNIT_HEAD[0] + 0.03);
          expect(Math.max(-b.min.z, b.max.z)).toBeLessThan(UNIT_HEAD[2] + 0.035);
        }
        // It reaches down into the body, so no seam shows where it meets the neck.
        expect(b.min.y).toBeLessThan(stumpSeat(kind) === 'neck' ? -0.04 : -0.1);
      });

      it('follows the fit: a thicker neck and a bigger head give a bigger stump', () => {
        const big = stumpGeometry(kind, { neck: [UNIT_NECK * 1.25, UNIT_NECK * 1.25], head: [UNIT_HEAD[0] * 1.2, UNIT_HEAD[1] * 1.1, UNIT_HEAD[2] * 1.2] });
        const a = g.boundingBox!, b = big.boundingBox!;
        expect(b.max.x - b.min.x).toBeGreaterThan((a.max.x - a.min.x) * 1.12);
        expect(big.getIndex()!.count).toBe(index.count);
        // And the bottom of it, which is the neck's, by the neck alone.
        let wide = 0, wideBig = 0;
        const bp = big.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          if (pos.getY(i) > g.boundingBox!.min.y + 0.01) continue;
          wide = Math.max(wide, Math.abs(pos.getX(i)));
          wideBig = Math.max(wideBig, Math.abs(bp.getX(i)));
        }
        expect(wideBig / wide).toBeCloseTo(1.25, 2);
      });

      it('is built once: the same fit gives the same geometry', () => {
        expect(stumpGeometry(kind, UNIT)).toBe(g);
        expect(stumpGeometry(kind, { neck: [UNIT_NECK, UNIT_NECK], head: [...UNIT_HEAD] as [number, number, number] })).toBe(g);
      });

      it('gives the far batch its colours as they are seen', () => {
        const seen = stumpSeenColors(kind, { neckColor: 0x102040, headColor: 0x102040 });
        expect(seen.count).toBe(pos.count);
        expect(seen.itemSize).toBe(4);
        // Some of it is the body's own dark blue covering, and some is red.
        let blue = 0, red = 0;
        for (let i = 0; i < seen.count; i++) {
          if (seen.getZ(i) > seen.getX(i) * 1.5) blue++;
          if (seen.getX(i) > 0.3 && seen.getX(i) > seen.getZ(i) * 3) red++;
        }
        expect(blue).toBeGreaterThan(10);
        expect(red).toBeGreaterThan(200);
      });
    });
  }

  it('raises the neck hole on a body that would bury it, leaving its foot where it was', () => {
    const flat = stumpGeometry('neckhole', UNIT).boundingBox!;
    const up = stumpGeometry('neckhole', { ...UNIT, rise: 0.05 }).boundingBox!;
    expect(up.max.y - flat.max.y).toBeCloseTo(0.05, 5);
    expect(up.min.y).toBeCloseTo(flat.min.y, 5);
    // The partial stumps sit on the head bone and take no notice of it.
    expect(stumpGeometry('jaw', { ...UNIT, rise: 0.05 })).toBe(stumpGeometry('jaw', UNIT));
  });

  it('makes one mesh a call, sharing geometry and material, scaled to the body', () => {
    const fit = fitFor('juggernaut');
    const a = buildStump('jaw', fit), b = buildStump('jaw', fit);
    expect(a).not.toBe(b);
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).toBe(b.material);
    expect(a.scale.x).toBe(fit.scale);
    expect(a.castShadow).toBe(true);
    expect(stumpMaterial({ neck: 0x112233, head: 0x445566 })).toBe(stumpMaterial({ neck: 0x112233, head: 0x445566 }));
    expect(stumpMaterial({ neck: 0x112233, head: 0x445566 })).not.toBe(stumpMaterial({ neck: 0x112233, head: 0x445566, look: 'dead' }));
    expect((a.material as THREE.MeshPhysicalMaterial).vertexColors).toBe(true);
  });

  it('has a fit for every humanoid of flesh, at its own scale, and none for a machine', () => {
    const flesh = ARCHETYPES.filter(a => a.rig === 'humanoid' && a.stumps === 'flesh' && a.id !== 'tiamat');
    for (const a of flesh) {
      const fit = STUMP_FITS[a.id];
      expect(fit, a.id).toBeDefined();
      expect(fit!.scale, a.id).toBe(a.proportions.scale);
      // Necks and heads in the cast are within a quarter of the unit's.
      for (const r of fit!.neck) expect(r / UNIT_NECK, a.id).toBeGreaterThan(0.8), expect(r / UNIT_NECK, a.id).toBeLessThan(1.35);
      fit!.head.forEach((h, i) => { expect(h / UNIT_HEAD[i]!, a.id).toBeGreaterThan(0.9); expect(h / UNIT_HEAD[i]!, a.id).toBeLessThan(1.15); });
    }
    // No machine has one: their stumps spark. (A fit may be ahead of the cast: one for an archetype still being added.)
    for (const a of ARCHETYPES) if (a.rig !== 'humanoid' || a.stumps === 'machine') expect(STUMP_FITS[a.id], a.id).toBeUndefined();
    expect(STUMP_FITS.titan).toBeUndefined();
    expect(STUMP_FITS.tiamat).toBeUndefined();
    // One with no entry gets the Trooper's proportions at the scale asked for.
    expect(fitFor('nobody', 1.3).scale).toBe(1.3);
    expect(fitFor('nobody', 1.3).neck).toEqual(STUMP_FITS.trooper!.neck);
  });
});
