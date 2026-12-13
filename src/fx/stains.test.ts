import { describe, expect, it } from 'vitest';
import type { DecalSystem } from '../core/contracts';
import { StainQueue } from './stains';

describe('scheduled blood stains', () => {
  const landing = { time: 0, x: 0, y: 0, z: 0, vx: 1, vy: -1, vz: 0, nx: 0, ny: 1, nz: 0 };

  it('sets a detached bead on its floor without borrowing the ordinary impact callback', () => {
    const q = new StainQueue();
    const marks: number[] = [];
    const decals = { splat: () => marks.push(-1), bead: (p: { y: number }) => marks.push(p.y) };
    q.book(0.2, { ...landing, y: 0.995, floor: 1 }, 0.18, 'drop', 0.14);
    q.run(0.16, decals);
    expect(marks).toHaveLength(0);
    q.run(0.21, decals);
    q.run(0.25, decals);
    expect(marks).toEqual([1]);
  });

  it('wakes for earlier arrivals, stamps each landing once and forgets a cleared floor', () => {
    const queue = new StainQueue();
    const marks: number[] = [];
    const decals: Pick<DecalSystem, 'splat'> = { splat(p) { marks.push(p.x); } };
    queue.book(3, { ...landing, x: 3 }, 1);
    queue.run(1, decals);
    queue.book(2, { ...landing, x: 2 }, 1);
    queue.book(2, { ...landing, ny: 0 }, 1);
    queue.run(1.9, decals);
    expect(marks).toEqual([]);
    queue.run(2, decals);
    queue.run(2, decals);
    expect(marks).toEqual([2]);
    queue.run(3, decals);
    expect(marks).toEqual([2, 3]);
    queue.book(4, landing, 1);
    queue.clear();
    queue.run(5, decals);
    expect(marks).toEqual([2, 3]);
  });
});
