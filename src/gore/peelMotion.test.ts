import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3 as V } from 'three';
import { PeelMotion } from './peelMotion';
import { node, ROWS, type SurfaceFrame } from './peelSurface';

const pose = new Matrix4();
const make = (rigid = false) => {
  const frame: SurfaceFrame = {
    side: new V(1, 0, 0), normal: new V(0, 0, 1), down: new V(0, -1, 0),
    hinge: new V(0, 1.13, 0), width: 0.032, length: 0.041, bone: 2, precise: true,
  };
  return new PeelMotion(frame, pose, 0, rigid, 1.0, -0.58);
};
const ramp = (y = 0) => ({ point: new V(0, y, 0), normal: new V(0, 1, 0), velocity: new V() });
const into = new V(0, 0, -1);
const left = new V(-0.03, 1.1, 0), right = new V(0.03, 1.1, 0);

describe.each([false, true])('cut outfit, rigid = %j', rigid => {
  it('follows a rotated and translated bone at four fixed points and keeps the free edge outside', () => {
    const m = make(rigid);
    const a = new Matrix4();
    for (let i = 0; i < 65; i++) {
      a.makeRotationY(i * 0.015).setPosition(i * 0.0012, Math.cos(i / 24) * 0.012, 0);
      m.update(1 / 60, a);
      expect(m.held).toBe(3);
      for (let b = 0; b < 2; b++) for (let k = 0; k < 2; k++) {
        const expected = m.frame.hinge.clone().addScaledVector(m.frame.side, k * m.frame.width * (2 * b - 1)).applyMatrix4(a);
        expect(m.p[node(b, 0, k)]!.distanceTo(expected)).toBeLessThan(1e-6);
        expect(m.p[node(b, 4, k)]!.clone().sub(expected).dot(m.normal)).toBeGreaterThan(0);
      }
    }
  });

  it('breaks stitches from the tip, then two grips independently, without resetting velocity', () => {
    const m = make(rigid);
    m.update(0.1, pose);
    m.strike(left, into, 0.18);
    expect(m.split).toBeGreaterThan(0);
    expect(m.split).toBeLessThan(ROWS);
    expect(m.held).toBe(3);
    m.update(0.1, pose);
    m.strike(left, into, 0.68);
    expect(m.held).toBe(2);
    expect(m.split).toBe(ROWS);
    m.update(0.1, pose);
    expect(m.leaves[0].centre.z).toBeGreaterThan(0.015);
    const prior = m.velocity[3]!.clone();
    m.strike(right, into, 0.82, false, 2);
    expect(m.velocity[3]!.distanceTo(prior)).toEqual(0);
    expect(m.held).toBe(0);
    m.update(0.05, pose);
    expect(m.leaves[1].centre.z).toBeGreaterThan(0);
  });

  it('can land on a raised board while the other side stays pinned and later lands below', () => {
    const m = make(rigid);
    const planes = [ramp(0.31), ramp()];
    m.update(0.1, pose);
    m.strike(left, into, 0.78);
    const contacts = [0, 0];
    for (let k = 0; k < 290; k++) {
      if (k === 110) {
        expect(m.held).toBe(2);
        expect(m.leaves[0].centre.y).toBeCloseTo(0.31, 1);
        expect(m.leaves[1].centre.y).toBeGreaterThan(1);
        m.strike(right, into, 0.82, false, 2);
      }
      m.update(1 / 60, pose, planes);
      for (const [i, l] of m.leaves.entries()) {
        if (l.contact > 0.4) contacts[i]!++;
        expect(l.centre.y).toBeGreaterThan(planes[i]!.point.y);
      }
    }
    expect(contacts.every(n => n > 0)).toBe(true);
    expect(m.rest).toBeGreaterThan(0.23);
    expect(m.update(1 / 60, undefined, planes)).toBe(false);
    expect(m.leaves[1].centre.y).toBeCloseTo(0, 1);
    const before = m.leaves[0].centre.clone();
    planes[0]!.velocity.set(1, 0, 0);
    for (let i = 0; i < 9; i++) m.update(1 / 60, undefined, planes);
    expect(m.leaves[0].centre.x - before.x).toBeGreaterThan(0.02);
    m.strike(before, new V(1, 0.3, 0).normalize(), 1, true);
    expect(m.rest).toBe(0);
  });

  it('releases across pool jumps and missing roots without drawing a line between locations', () => {
    for (const moved of [new Matrix4().makeTranslation(7, 0, 5), undefined]) {
      const m = make(rigid);
      m.update(1 / 30, pose);
      const last = m.centre.clone();
      m.update(1 / 30, moved);
      expect(m.held).toBe(0);
      expect(m.centre.distanceTo(last)).toBeLessThan(0.25);
      expect(m.velocity.every(v => v.length() <= 9.001)).toBe(true);
    }
  });

  it('gives the same release path at 120, 60, 30 and 20 frames per second', () => {
    const outcomes = [120, 60, 30, 20].map(hz => {
      const m = make(rigid);
      for (let i = 0; i < hz; i++) {
        if (i === hz / 5) m.strike(left, into, 0.82);
        if (i === hz / 2) m.strike(right, into, 0.9, false, 2);
        m.update(1 / hz, pose);
      }
      return m;
    });
    for (const m of outcomes) {
      expect(m.held).toBe(0);
      expect(m.age).toBeCloseTo(1, 5);
      for (const [k, p] of m.p.entries()) expect(p.distanceTo(outcomes[0]!.p[k]!)).toBeLessThan(0.0001);
    }
  });
});
