import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Carriers, type CarrierSource } from './carriers';
import type { StructuralNode } from './destruction';

const V = (x: number, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A floor of 1 m cells along x, each released by hand. */
export function fakeFloor(n: number) {
  const nodes = Array.from({ length: n }, (_, i) => ({ basePos: V(i + 0.5, -0.1, 0.5), half: V(0.5, 0.1, 0.5), baseQuat: new THREE.Quaternion(), intact: true }));
  let hear: ((c: never, n: StructuralNode) => void) | null = null;
  const source: CarrierSource = {
    onRelease: fn => { hear = fn as never; return () => { hear = null; }; },
    carrierAt: (p, reach = 0.35, fit) => (nodes.find(c => c.intact && (!fit || fit(c as never)) && new THREE.Box3().setFromCenterAndSize(c.basePos, c.half.clone().multiplyScalar(2)).distanceToPoint(p) <= reach) ?? null) as never,
  };
  return { source, nodes, release: (i: number) => { nodes[i]!.intact = false; hear?.(null as never, nodes[i] as never); }, listening: () => !!hear };
}

describe('what holds things up', () => {
  it('drops a thing only when nothing is left at its point', () => {
    const floor = fakeFloor(6), near = vi.fn(), edge = vi.fn(), gone = vi.fn();
    const c = new Carriers(floor.source, [{ point: V(2.5, 0, 0.5), fall: near }, { point: V(3.9, 0, 0.5), fall: edge }, { point: V(40), fall: near }], gone);
    expect(c.count).toBe(2);
    floor.release(3);
    c.update();
    expect(gone).toHaveBeenCalledTimes(1);
    // The next cell is still within reach of its point.
    expect(edge).not.toHaveBeenCalled();
    floor.release(4);
    floor.release(2);
    c.update();
    expect(edge).toHaveBeenCalledTimes(1);
    expect(near).toHaveBeenCalledTimes(1);
    c.update();
    expect(near).toHaveBeenCalledTimes(1);
    c.dispose();
    expect(floor.listening()).toBe(false);
  });

  it('lets no wall hold up what stood on a floor', () => {
    const floor = fakeFloor(2), desk = vi.fn(), sign = vi.fn(), crate = vi.fn();
    // Cell 1 becomes a wall beside cell 0's far edge.
    floor.nodes[1]!.basePos.set(1.1, 1.5, 0.5);
    floor.nodes[1]!.half.set(0.1, 1.5, 0.5);
    floor.nodes[0]!.basePos.y = floor.nodes[0]!.basePos.y + 0.5;
    const c = new Carriers(floor.source, [{ point: V(0.9, 0.5, 0.5), fall: desk }, { point: V(0.95, 2, 0.5), fall: sign }, { point: V(1.3, 0, 0.5), fall: crate }], () => {});
    // The crate stands on the ground: no wall carries it.
    expect(c.count).toBe(2);
    floor.release(0);
    c.update();
    expect(desk).toHaveBeenCalledTimes(1);
    floor.release(1);
    c.update();
    expect(sign).toHaveBeenCalledTimes(1);
    expect(crate).not.toHaveBeenCalled();
  });

  it('drops a window with the wall round it, though its middle is a metre away', () => {
    const wall = fakeFloor(2), pane = vi.fn(), far = vi.fn();
    for (const n of wall.nodes) n.basePos.y += 3;
    const c = new Carriers(wall.source, [{ point: V(0.5, 4.4, 0.5), fall: pane }, { point: V(0.5, 9, 0.5), fall: far }], () => {});
    expect(c.count).toBe(1);
    wall.release(1);
    c.update();
    expect(pane).not.toHaveBeenCalled();
    wall.release(0);
    c.update();
    expect(pane).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a build or a map without falling pieces', () => {
    const c = new Carriers({}, [{ point: V(0), fall: () => { throw new Error('fell'); } }], () => {});
    c.update();
    expect(c.count).toBe(0);
    c.dispose();
  });
});
