import { describe, expect, it } from 'vitest';
import { BufferAttribute, Matrix3, Quaternion, Vector3 as V } from 'three';
import { DamageMemory } from './damageMemory';
import { FibreMotion, stepFibres } from './fibreMotion';
import { FibreSeam, fitSeams } from './fibreSeam';
import { WoundKind, newWoundSpec } from './wounds';

const outward = new V(0, 0, 1), steady = new Quaternion(), zero = new V(), spin = new Matrix3().multiplyScalar(0);
const step = 1 / 120;
function sample(gap = 0.021, width = 3) {
  const c = new DamageMemory().strike(undefined, { ...newWoundSpec(), nz: -1, radius: 0.02, depth: 0.04 },
    true, 1, 3, WoundKind.hole, 0.02, 0.04);
  c.hits = 2;
  const source = new Float32Array(2 * width * 5 * 3), normals = source.slice();
  const fibres = [-1, 1].map((side, i) => {
    const first = i * width * 5;
    for (let row = 0; row < 5; row++) for (let col = 0; col < width; col++) {
      const at = (first + row * width + col) * 3;
      source[at] = side * (gap * 0.5 + (4 - row) * 0.004);
      source[at + 1] = (col - width / 2) * 0.0015;
      normals[at + 2] = 1;
    }
    return new FibreMotion({ key: 'band4', seam: 'band', first, width, rows: 5, side }, c, outward, source);
  });
  const p = new BufferAttribute(source.slice(), 3), n = new BufferAttribute(normals.slice(), 3);
  const seam = () => fitSeams(c, fibres, source, c.slot)![0]!;
  const draw = (s: FibreSeam) => {
    p.array.set(source);
    n.array.set(normals);
    s.write(p, n, outward);
    return Array.from({ length: width }, (_, i) => p.getX(9 * width + i) - p.getX(4 * width + i));
  };
  return { c, source, p, n, fibres, seam, draw };
}

describe('surviving material at a newly split row', () => {
  it('holds all rails, peels from an edge and releases without moving the roots', () => {
    for (const width of [3, 5]) {
      const { seam, draw, p, n, source } = sample(0.028, width);
      const s = seam();
      expect(draw(s)).toEqual(Array(width).fill(0));
      let partial = false;
      for (let i = 0; i < 40; i++) {
        s.step(step, 0);
        const gaps = draw(s);
        partial ||= gaps.includes(0) && Math.max(...gaps) > 0;
        for (let j = 1; j < gaps.length; j++) expect(Math.abs(gaps[j]! - gaps[j - 1]!)).toBeLessThan(0.0043);
        for (const offset of [0, 15 * width]) {
          const range = [offset, offset + 3 * width] as const;
          expect(p.array.slice(...range)).toEqual(source.slice(...range));
        }
        expect([...p.array, ...n.array].every(Number.isFinite)).toBe(true);
      }
      expect(partial).toBe(true);
      expect(s.done).toBe(true);
      expect(p.array).toEqual(source);
    }
  });

  it('shares a balanced pull and tears a taut strip before a slack one', () => {
    function firstRelease(gap: number) {
      const { fibres, draw, seam } = sample(gap);
      const s = seam();
      for (let i = 0; i < 24; i++) {
        s.step(step, 0);
        const a = fibres[0]!.probe.v, b = fibres[1]!.probe.v;
        expect(a.clone().add(b).length()).toBeLessThan(1e-7);
        expect(a.x).toBeGreaterThan(0);
        if (Math.max(...draw(s)) > 0) return i;
      }
      throw Error('never released');
    }
    expect(firstRelease(0.032)).toBeLessThan(firstRelease(0.004));
  });

  it('gives the same intermediate samples when presented at 30, 60 or 120 Hz', () => {
    const run = (hz: number) => {
      const { fibres, seam } = sample(), seams = [seam()], out = [];
      for (let i = 1; i <= hz / 3; ++i) {
        stepFibres(fibres, undefined, outward, steady, zero, spin, zero, false, i === 1, 1 / hz, 0, seams);
        if (i % (hz / 30) === 0) out.push(...FibreSeam.capture(seams, fibres), ...fibres[0]!.probe.p.toArray().map(Math.fround));
      }
      return out;
    };
    expect(run(30)).toEqual(run(120));
    expect(run(60)).toEqual(run(120));
  });

  it('keeps a partial release during refit and a live handoff, without borrowing the old body', () => {
    const a = sample(), b = sample(), s = a.seam();
    for (let i = 0; i < 4; i++) s.step(step, 0);
    const saved = FibreSeam.capture([s], a.fibres);
    expect(fitSeams(a.c, a.fibres, a.source, -1, a.fibres, [s])?.[0]).toBe(s);
    const copy = FibreSeam.restore(saved, b.fibres, b.c, b.source)![0]!;
    expect(copy.left).toBe(b.fibres[0]);
    expect(a.draw(s)).toEqual(b.draw(copy));
    copy.step(step, 0);
    expect(FibreSeam.capture([s], a.fibres)).toEqual(saved);
    expect(FibreSeam.restore(saved, [b.fibres[0]!], b.c, b.source)).toBeUndefined();
  });

  it('waits for an advancing cut before consuming a tie, including between fixed steps', () => {
    const a = sample(), b = sample();
    for (const { c, fibres } of [a, b]) {
      c.hits = 1;
      for (const f of fibres) f.span.seam = 'blade';
    }
    a.fibres[0]!.span.arrival = 2.5 * step;
    const late = a.seam(), early = b.seam();
    late.step(step, 0);
    late.step(step, 0);
    expect(a.fibres[0]!.probe.v.length()).toBe(0);
    late.step(step, 0);
    early.step(step / 2, 0);
    expect(a.fibres[0]!.probe.v.x).toBeCloseTo(b.fibres[0]!.probe.v.x, 9);
    expect(a.draw(late)).toEqual(b.draw(early));
  });

  it('keeps older ties and fills all free slots regardless of the new strip order', () => {
    const { c, source } = sample();
    const build = (keys: string[]) => keys.flatMap(key => {
      const { fibres } = sample();
      for (const f of fibres) f.span.key = key;
      return fibres;
    });
    for (const order of [['a', 'b', 'c', 'd', 'e', 'f'], ['c', 'd', 'e', 'f', 'b', 'a']]) {
      const original = build(['a', 'b', 'removed']);
      const active = fitSeams(c, original, source, c.slot)!;
      for (const tie of active) tie.step(step, 0);
      const updated = build(order);
      const joined = fitSeams(c, updated, source, c.slot, original, active)!;
      expect(joined).toHaveLength(5);
      expect(joined.filter(t => t.started)).toEqual(active.slice(0, 2));
      expect(joined.map(t => t.left.span.key).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
      expect(joined.every(t => updated.includes(t.left) && updated.includes(t.right))).toBe(true);
    }
  });

  it('rejects a replay, mismatched sides, unrelated contacts and unsupported spans', () => {
    const { c, fibres, source } = sample();
    expect(fitSeams(c, fibres, source, -1)).toBeUndefined();
    expect(fitSeams(c, fibres, source, 8)).toBeUndefined();
    expect(fitSeams(c, fibres, source, 3, fibres)).toBeUndefined();
    for (const gap of [0.002, 0.11]) {
      const other = sample(gap);
      expect(fitSeams(other.c, other.fibres, other.source, 3)).toBeUndefined();
    }
    fibres[1]!.span.key = 'other';
    expect(fitSeams(c, fibres, source, 3)).toBeUndefined();
  });
});
