import { expect, it } from 'vitest';
import { Geo } from './geo';
import type { Kit } from './kit';
import { loft, smooth } from './remains';

it('smooth blends the normals of what it draws and leaves what was there alone', () => {
  const k = { geo: new Geo() } as unknown as Kit, tube = () => loft(k, [[0, 1, 1], [1, 1, 1]], 8);
  k.geo.use('plaster');
  tube();
  // Around the origin, so the tube is split between chunks as a body on a chunk line is.
  const had = new Map([...k.geo.buckets.values()].map(b => [b, b.n.slice(0, b.nv * 3)]));
  smooth(k, tube);
  expect(had.size).toBeGreaterThan(1);
  for (const [b, flat] of had) {
    expect(b.n.slice(0, flat.length)).toEqual(flat);
    for (let i = flat.length; i < b.nv * 3; i += 3) {
      // On a tube a blended normal points straight out from the axis.
      const r = Math.hypot(b.p[i]!, b.p[i + 2]!);
      expect(b.n[i]!).toBeCloseTo(b.p[i]! / r, 3);
      expect(b.n[i + 2]!).toBeCloseTo(b.p[i + 2]! / r, 3);
    }
  }
});
