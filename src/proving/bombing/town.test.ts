import { describe, expect, it } from 'vitest';
import { BOMBING_RANGE_SPEC } from '../../world/map/proving/plan';
import { boxesOverlap, clusterFor, footprint, GARRISON_CAP, LOT_MARGIN, planTown, ringVehicles, TOWN_SEED } from './town';

const lot = BOMBING_RANGE_SPEC.mockTownLot;
const plan = planTown(lot);
const boxes = plan.pieces.map(p => footprint(clusterFor(p, `t.${p.index}`)));

describe('Mock Town layout', () => {
  it('fills the lot with a few dozen buildings of every district', () => {
    expect(plan.pieces.length).toBeGreaterThanOrEqual(40);
    expect(plan.pieces.length).toBeLessThanOrEqual(110);
    const kinds = new Set(plan.pieces.map(p => p.kind));
    for (const k of ['houseBrick', 'houseWood', 'office', 'shack', 'shanty', 'barracks', 'shed', 'container']) expect(kinds, k).toContain(k);
  });

  it('keeps every piece inside the lot, clear of its painted edge', () => {
    for (const [i, b] of boxes.entries()) {
      expect(b.x0, `piece ${i}`).toBeGreaterThanOrEqual(lot.x0 + LOT_MARGIN - 0.01);
      expect(b.x1, `piece ${i}`).toBeLessThanOrEqual(lot.x1 - LOT_MARGIN + 0.01);
      expect(b.z0, `piece ${i}`).toBeGreaterThanOrEqual(lot.z0 + LOT_MARGIN - 0.01);
      expect(b.z1, `piece ${i}`).toBeLessThanOrEqual(lot.z1 - LOT_MARGIN + 0.01);
    }
  });

  it('keeps every street clear', () => {
    expect(plan.streets.length).toBe(7);
    for (const [i, b] of boxes.entries()) {
      for (const s of plan.streets) expect(boxesOverlap(b, s), `piece ${i} (${plan.pieces[i]!.kind}) in a street`).toBe(false);
    }
  });

  it('never overlaps two buildings (1 m kept between any two)', () => {
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(boxesOverlap(boxes[i]!, boxes[j]!, 1), `${plan.pieces[i]!.kind} ${i} and ${plan.pieces[j]!.kind} ${j}`).toBe(false);
      }
    }
  });

  it('fronts every building on a street', () => {
    for (const p of plan.pieces) expect([0, Math.PI]).toContain(p.yaw);
  });

  it('is the same town every time for one seed, and another for another', () => {
    expect(planTown(lot, TOWN_SEED)).toEqual(plan);
    expect(planTown(lot, TOWN_SEED + 1).pieces.map(p => p.kind)).not.toEqual(plan.pieces.map(p => p.kind));
  });

  it('stands the garrison on roofs, decks and floors that exist, in doorways and the streets, at most the cap', () => {
    expect(plan.garrison.length).toBeGreaterThanOrEqual(24);
    expect(plan.garrison.length).toBeLessThanOrEqual(GARRISON_CAP);
    const raised = plan.garrison.filter(g => g.y > 0.5);
    expect(raised.length).toBeGreaterThanOrEqual(10);
    for (const g of plan.garrison) {
      if (g.piece < 0) {
        expect(plan.streets.some(s => g.x >= s.x0 && g.x <= s.x1 && g.z >= s.z0 && g.z <= s.z1), 'street soldier in a street').toBe(true);
        continue;
      }
      const spec = clusterFor(plan.pieces[g.piece]!, 'g');
      if (!g.node) continue;
      // The node is there, the feet are on its top and inside its outline.
      const node = spec.nodes.find(n => n.id === g.node);
      if (!node) throw new Error(`${g.node} missing on ${plan.pieces[g.piece]!.kind}: ${spec.nodes.map(n => n.id).join(',')}`);
      const top = footprint({ ...spec, nodes: [node] });
      expect(Math.abs(top.top - g.y), `${g.node} top`).toBeLessThan(0.2);
      expect(g.x).toBeGreaterThan(top.x0);
      expect(g.x).toBeLessThan(top.x1);
      expect(g.z).toBeGreaterThan(top.z0);
      expect(g.z).toBeLessThan(top.z1);
    }
  });

  it('parks the town vehicles in the streets and the ring vehicles on the bullseyes', () => {
    for (const v of plan.vehicles) expect(plan.streets.some(s => v.x >= s.x0 && v.x <= s.x1 && v.z >= s.z0 && v.z <= s.z1)).toBe(true);
    const rings = ringVehicles(BOMBING_RANGE_SPEC.targetRings);
    expect(rings.length).toBe(6);
    for (const v of rings) {
      const ring = BOMBING_RANGE_SPEC.targetRings.find(r => Math.hypot(r.center[0] - v.x, r.center[1] - v.z) <= r.radii[2]);
      expect(ring).toBeDefined();
    }
  });
});
