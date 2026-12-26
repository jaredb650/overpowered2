import { describe, expect, it } from 'vitest';
import { B, BRIDGE, CANOPY, PARK, ROOMS } from './plan';
import { faceLooks } from './wallLook';
import { ROOFS } from './weather';

describe('faceLooks', () => {
  it('covers a face from end to end, whatever rooms are behind it', () => {
    for (const [axis, at, from, to] of [['x', -6, -28, 14], ['x', -2, -28, 28], ['z', -14, -18, 18], ['z', 14, -18, 18]] as const) {
      for (const side of [-1, 1]) for (const y of [1, 6]) {
        const f = faceLooks(axis, at, side, from, to, y);
        expect(f[0]!.from).toBe(from);
        expect(f.at(-1)!.to).toBe(to);
        for (let i = 1; i < f.length; i++) expect(f[i]!.from).toBe(f[i - 1]!.to);
      }
    }
  });
  it('gives the lobby stone and the corridor beyond it paint', () => {
    const f = faceLooks('x', -6, 1, -28, 14, 1);
    expect(f.map(l => l.wall.mat)).toEqual(['wallPaint', 'marble']);
    expect(f[1]!.from).toBe(-4);
  });
  it('tiles the stairs on the rail side and plasters the other', () => {
    expect(faceLooks('z', -4, 1, -18, -6, 1)[0]!.wall.mat).toBe('glazed');
    expect(faceLooks('z', 2, -1, -18, -6, 1)[0]!.wall.mat).toBe('wallPaint');
  });
});

describe('rain', () => {
  const land = (x: number, z: number) => ROOFS.find(r => x > r.x0 && z > r.z0 && x < r.x1 && z < r.z1)?.y ?? 0;
  it('never falls in a room, on the bridge, in the car park or under the canopy', () => {
    for (const r of ROOMS) expect(land((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2), r.id).toBeGreaterThan(7);
    for (const r of [B, PARK, BRIDGE, CANOPY]) for (const x of [r.x0 + 0.1, r.x1 - 0.1]) for (const z of [r.z0 + 0.1, r.z1 - 0.1]) expect(land(x, z)).toBeGreaterThan(2);
  });
  it('falls on the plaza and in the alley', () => {
    expect(land(5, 38)).toBe(0);
    expect(land(34, 6)).toBe(0);
  });
});
