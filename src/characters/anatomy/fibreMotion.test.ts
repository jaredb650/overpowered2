import { describe, expect, it } from 'vitest';
import { Matrix3, Quaternion, Vector3 as V } from 'three';
import { DamageMemory } from './damageMemory';
import { FibreMotion, fitContacts, separateFibres, stepFibres } from './fibreMotion';
import { newWoundSpec, WoundKind } from './wounds';

const normal = new V(0, 0, 1), spin = new Matrix3().multiplyScalar(0);
const fixed = new Quaternion(), still = new V();
const cell = new DamageMemory().strike(undefined, {
  ...newWoundSpec(), nz: -1, radius: 0.02, depth: 0.03,
}, true, 1, 0, WoundKind.hole, 0.02, 0.03);

function strip(x: number, side: -1 | 0 | 1, width = 0.006) {
  const data = new Float32Array(5 * 6);
  for (let j = 0; j < 5; j++) {
    data.set([x, j * 0.008, -width / 2, x, j * 0.008, width / 2], j * 6);
  }
  return new FibreMotion({ key: 'a', first: 0, rows: 5, width: 2, side }, cell, normal, data);
}
function tips() {
  const a = strip(-0.004, -1), b = strip(0.004, 1);
  const fibres = [a, b], contacts = fitContacts(fibres)!;
  a.probe.v.set(0.7, 0, 0);
  b.probe.v.set(-0.7, 0, 0);
  return { a, b, fibres, contacts };
}

describe('local self-contact between mobile rows', () => {
  it('intercepts crossing tips within a substep and preserves the centre of the pair', () => {
    for (const collide of [true, false]) {
      const { a, b, fibres, contacts } = tips();
      expect(contacts).toHaveLength(1);
      stepFibres(fibres, collide ? contacts : undefined, normal, fixed, still, spin, still, false, false, 1 / 120);
      const gap = b.probe.p.x - a.probe.p.x;
      if (collide) expect(gap).toBeCloseTo(contacts[0]!.gap, 6);
      else expect(gap).toBeLessThan(0);
      expect(a.probe.p.x + b.probe.p.x).toBeCloseTo(0, 7);
      expect(a.probe.v.x + b.probe.v.x).toBeCloseTo(0, 7);
    }
  });

  it('allows a glancing pass, handles a fixed support and preserves the fitted clearance', () => {
    const { a, b, contacts } = tips(), c = contacts[0]!;
    a.active = true;
    b.active = false;
    const held = b.probe.p.clone();
    a.probe.p.copy(held).addScaledVector(normal, c.overlap + 0.0001);
    expect(separateFibres(c)).toBe(false);
    a.probe.p.copy(held);
    expect(separateFibres(c)).toBe(true);
    expect(b.probe.p).toEqual(held);
    expect(new V().subVectors(b.probe.p, a.probe.p).dot(c.axis)).toBeCloseTo(c.gap, 6);
    expect(fitContacts([a, strip(0.06, 0)])).toBeUndefined();
    expect(fitContacts([a, strip(-0.004, 1)])).toBeUndefined();
  });

  it('limits candidate count at refit and agrees at common presentation times', () => {
    const many = Array.from({ length: 36 }, (_, i) => strip(i * 0.004, 0));
    expect(fitContacts(many)).toHaveLength(24);
    const run = (hz: number) => {
      const { a, b, fibres, contacts } = tips();
      const gaps = [];
      for (let i = 1; i <= hz; i++) {
        stepFibres(fibres, contacts, normal, fixed, still, spin, still, false, false, 1 / hz);
        if (i % (hz / 30) === 0) gaps.push(b.probe.p.x - a.probe.p.x);
      }
      expect(Math.min(...gaps)).toBeGreaterThan(0);
      return gaps;
    };
    const reference = run(120);
    expect(run(30)).toEqual(reference);
    expect(run(60)).toEqual(reference);
  });
});
