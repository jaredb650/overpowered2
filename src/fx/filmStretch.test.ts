import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FilmStretch } from './filmStretch';

const parcel = (x: number, y: number, vx: number, vy: number) => ({
  p: new Vector3(x, y, 0.04), v: new Vector3(vx, vy, 1.8),
});
function pair() {
  const a = { root: parcel(-0.007, 1, -0.02, 0.85), tip: parcel(-0.023, 1.038, -2.1, 3.25), width: 0.009 };
  const b = { root: parcel(0.007, 1, 0.05, 0.68), tip: parcel(0.018, 1.04, 1.89, 3.7), width: 0.009 };
  return [a, b] as const;
}
const row = (f: FilmStretch, age: number) => Array.from({ length: f.rows }, (_, j) => f.open(j, f.distance(age)));

describe('stretch of a local film', () => {
  it('separates near the tip first and survives a change of scale, viewpoint and translation', () => {
    const f = new FilmStretch(7, 2.2);
    const sides = pair();
    f.fit(...sides, 0);
    const before = row(f, 0.017);
    expect(before[6]!).toBeGreaterThan(before[0]! + 0.3);
    expect(before[6]!).toBeLessThan(1);
    for (const s of sides) {
      for (const q of [s.root, s.tip]) {
        q.p.multiplyScalar(1.65).addScalar(-2.1);
        q.v.multiplyScalar(1.65).addScalar(4);
        q.v.applyAxisAngle(new Vector3(1, 0, 0), 1.66);
        q.p.applyAxisAngle(new Vector3(1, 0, 0), 1.66);
      }
      s.width *= 1.65;
    }
    f.fit(...sides, 0);
    row(f, 0.017).forEach((x, i) => expect(x).toBeCloseTo(before[i]!, 10));
  });

  it('carries the tear through another impulse, including a skipped draw, and clears on pool reuse', () => {
    const run = (coarse: boolean) => {
      const f = new FilmStretch(7, 2.2), [a, b] = pair();
      f.fit(a, b, 0);
      if (!coarse) for (let t = 0; t < 0.04; t += 1 / 180) row(f, t);
      const torn = row(f, 0.04);
      for (const side of [a, b]) for (const q of [side.tip, side.root]) {
        q.p.addScaledVector(q.v, f.distance(0.04));
        q.v.multiplyScalar(-0.86);
      }
      f.fit(a, b, 0.04);
      const after = row(f, 0.088);
      after.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(torn[i]! - 1e-7));
      expect(after[6]).toBe(1);
      f.fit(...pair(), 0);
      expect(row(f, 0)[6]).toBeLessThan(0.02);
      return after;
    };
    expect(run(false)).toEqual(run(true));
  });

  it('prevents closing at a fold, including reversing and twisting edges', () => {
    const f = new FilmStretch(7, 2.2);
    for (let i = 0; i < 21; i++) {
      const sides = pair();
      for (const [j, s] of sides.entries()) {
        s.tip.v.set(Math.cos(i - j) * 2.4, Math.sin(i / 5) * 3.6, Math.cos(i / 3) * 1.4);
      }
      f.fit(...sides, 0);
      let last = row(f, 0);
      for (let j = 1; j < 20; j++) {
        const at = row(f, j / 120);
        expect(at.every((v, k) => v >= last[k]! - 1e-10 && v <= 1)).toBe(true);
        last = at;
      }
    }
  });
});
