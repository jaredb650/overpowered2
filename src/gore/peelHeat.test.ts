import { describe, expect, it, vi } from 'vitest';
import { Matrix4, Vector3 as V } from 'three';
import type { Island } from '../characters/anatomy/islandShape';
import { WoundKind } from '../characters/anatomy/wounds';
import { Family, type DamageFamily } from './damageFamily';
import { IslandMotion } from './islandMotion';
import { PeelHeat, flashMaterial } from './peelHeat';
import { PeelMotion } from './peelMotion';
import { ROWS } from './peelSurface';

const pose = new Matrix4();
const make = (rigid = false) => new PeelMotion({ side: new V(1, 0, 0), down: new V(0, -1, 0), normal: new V(0, 0, 1),
  hinge: new V(0, 0.96, 0), width: 0.038, length: 0.048, precise: true, bone: 2 }, pose, 0, rigid, 0.64, 0.14);
const ground = () => ({ point: new V(), velocity: new V(), normal: new V(0, 1, 0) });
const strike = (point: V, radius = 0.03, family: DamageFamily = Family.heat) => ({ kind: WoundKind.burn, bone: 2, family, point,
  dir: new V(0, 0, -1), depth: 0.04, radius, ragged: 0.1 });
const length = (m: PeelMotion, band: number) => {
  let sum = 0;
  for (let row = 1; row < ROWS; row++) {
    const k = (band * ROWS + row) * 2;
    sum += m.p[k]!.distanceTo(m.p[k - 2]!);
  }
  return sum;
};

describe('temperature follows the fitted strip', () => {
  it('parting keeps only local heat and lets the two copies of a cut edge cool independently', () => {
    const h = new PeelHeat(false, true);
    h.flash(1, 1, true);
    h.flash(2, 0.55, false);
    h.source(3, 0.52, 0.9, false);
    h.step(1 << 2);
    const left = h.portion(0b1001111), right = h.portion(0b1111001);
    expect(left.arc[1]).toBe(h.arc[1]);
    expect(right.arc[1]).toBe(0);
    for (let i = 0; i < 180; i++) {
      left.step(1 << 2);
      right.step(0);
    }
    expect(left.dose[1]).toBeCloseTo(0.69);
    expect(right.dose[1]).toBe(0);
    expect(left.hot[3]).toBeGreaterThan(0.4);
    expect(right.hot[3]).toBe(0);
    expect(right.dose[3]).toBeCloseTo(left.dose[3]!);
    expect(right.dry[0]).toBeCloseTo(1.93 * 0.52 / 5);
    right.underfoot(0, 1);
    for (let i = 0; i < 120; i++) right.step(0);
    expect(right.hot[6]).toBe(1);
    expect(right.hot[1]).toBe(0);
    expect(left.hot[6]).toBe(0);
    expect(h.dose[1]).toBeLessThan(left.dose[1]!);
  });

  it('shrinks a singed free end first, keeping both anchors where the body put them', () => {
    const m = make();
    for (let i = 0; i < 12; i++) m.update(0.1, pose);
    expect(m.rest).toBeGreaterThan(0.23);
    const tip = m.p[8]!.clone().lerp(m.p[9]!, 0.41);
    flashMaterial(m, strike(tip, 0.022));
    expect(m.update(1 / 60, pose)).toBe(true);
    for (let i = 0; i < 150; i++) m.update(1 / 60, pose);
    expect(m.split).toBeGreaterThan(0);
    expect(m.held).toBe(3);
    expect(m.p[0]!.distanceTo(m.frame.hinge)).toBeLessThan(1e-6);
    expect(m.heat!.dose[0]).toBe(0);
    expect(m.heat!.dose[4]).toBeGreaterThan(0.94);
    expect(m.heat!.hot.every(x => x === 0)).toBe(true);
    expect(length(m, 0)).toBeLessThan(length(m, 1) - 0.003);
  });

  it('only loses the damaged fastening, and carries the loss into cold free flight', () => {
    for (const rigid of [false, true]) {
      const m = make(rigid), planes = [ground(), ground()];
      m.update(0.1, pose, planes);
      const root = m.frame.hinge.clone().addScaledVector(m.frame.side, -0.017);
      flashMaterial(m, strike(root));
      expect(m.held).toBe(3);
      m.update(0.1, pose, planes);
      m.update(0.1, pose, planes);
      expect(m.held).toBe(rigid ? 3 : 2);
      if (rigid) flashMaterial(m, strike(root));
      let max = 0;
      for (let i = 0; i < 240; i++) {
        m.update(1 / 60, pose, planes);
        max = Math.max(max, ...m.velocity.map(v => v.length()));
        expect(Math.min(...m.p.map(p => p.y))).toBeGreaterThanOrEqual(0.00269);
      }
      expect(m.held).toBe(2);
      expect(m.heat!.hot.every(x => x === 0)).toBe(true);
      expect(m.leaves[0].centre.y).toBeLessThan(0.03);
      expect(m.leaves[1].centre.y).toBeGreaterThan(0.9);
      expect(max).toBeLessThan(8.99);
      if (rigid) expect(length(m, 0)).toBeCloseTo(length(m, 1), 3);
      else expect(length(m, 0)).toBeLessThan(length(m, 1) * 0.90);
    }
  });

  it('retains the stain of a local energy contact after the arc is gone', () => {
    const m = make(true);
    m.update(0.1, pose);
    flashMaterial(m, strike(new V(0, 0.96, -0.4), 0.06));
    expect(m.heat).toBeUndefined();
    const at = m.p[6]!.clone().lerp(m.p[7]!, 0.41);
    flashMaterial(m, strike(at, 0.021, Family.energy));
    m.update(1 / 120, pose);
    const h = m.heat!;
    expect(h.arc[3]).toBeGreaterThan(0.8);
    expect(h.arc[8]).toBe(0);
    for (let i = 0; i < 150; i++) m.update(1 / 60, pose);
    expect(h.arc.every(x => x === 0)).toBe(true);
    expect(h.dose[3]).toBeGreaterThan(0.65);
    expect(h.active).toBe(false);
    expect(m.held).toBe(3);
  });

  it('keeps the corners at rest while a fallen strip warms and cools again', () => {
    const m = make(), planes = [ground(), ground()];
    m.heat = new PeelHeat(false, false);
    for (let i = 0; i < ROWS * 2; i++) m.heat.flash(i, 1, false);
    for (let i = 0; i < 212; i++) m.update(1 / 120, pose, planes);
    expect(m.held).toBe(0);
    const rest = m.p.map(p => p.clone());
    for (let i = 0; i < 300; i++) {
      if (i % 24 === 0) m.heat.underfoot(1, i < 110 ? (i % 48 ? 0.36 : 0.62) : 0);
      m.update(1 / 120, pose, planes);
    }
    expect(Math.max(...m.p.map((p, i) => p.distanceTo(rest[i]!)))).toBeLessThan(0.001);
    expect(m.rest).toBeGreaterThan(0.23);
    expect(m.update(1 / 120, pose, planes)).toBe(false);
  });

  it('combines earlier mechanical loading and later heat on the same attachment', () => {
    const m = make(true);
    m.update(0.1, pose);
    const point = m.frame.hinge.clone().addScaledVector(m.frame.side, -0.017);
    m.strike(point, new V(0, 0, -1), 0.38, false, 1);
    expect(m.held).toBe(3);
    flashMaterial(m, strike(point));
    for (let i = 0; i < 90; i++) m.update(1 / 120, pose);
    expect(m.held).toBe(2);
  });

  it('keeps the same release path under different frame rates without random work', () => {
    const random = vi.spyOn(Math, 'random');
    try {
      const outcomes = [20, 30, 60, 120].map(hz => {
        const m = make();
        m.update(0.1, pose);
        flashMaterial(m, strike(m.frame.hinge.clone().addScaledVector(m.frame.side, -0.016)));
        for (let i = 0; i < hz / 2; i++) m.update(1 / hz, pose);
        expect(m.held).toBe(2);
        return m.leaves[0].centre;
      });
      for (const p of outcomes) expect(p.distanceTo(outcomes[0]!)).toBeLessThan(1e-7);
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); }
  });

  it('stops feeding a settled glow as soon as the attachment releases', () => {
    const h = new PeelHeat(false, false);
    h.source(0, 0.5, 1, true);
    h.step(3);
    h.step(3);
    expect(h.active).toBe(false);
    for (let i = 0; i < 240; i++) h.step(2);
    expect(h.hot[0]).toBe(0);
    expect(h.dose[0]).toBe(0.5);
  });

  it('carries heat off a closing perimeter without collapsing the original cells', () => {
    const patch: Island = { corners: [new V(-0.07, -0.04), new V(0.07, -0.04), new V(0, 0.08)], centre: new V(), outward: new V(0, 0, 1),
      region: 1, bone: 2, radius: 0.038, thickness: 0.028, load: 0.38, perimeter: 'cut' };
    const start = new Matrix4().makeTranslation(0, 0.84, 0), floor = ground();
    const run = (hot: boolean) => {
      const m = new IslandMotion(patch, start, false, new V(0, 0.79, 0), new V(1, 0, 0));
      let release = 0;
      for (let i = 0; i < 320; i++) {
        if (hot && i === 1) flashMaterial(m, strike(m.centre, 0.16));
        m.update(1 / 120, start, floor);
        if (!m.held && !release) release = i;
        expect(m.leastVolumeRatio).toBeGreaterThan(0.3);
      }
      if (hot) {
        expect(m.heat!.hot.every(x => x === 0)).toBe(true);
        expect(m.heat!.dose[6]).toBeGreaterThan(0.8);
      }
      return release;
    };
    expect(run(true)).toBeLessThan(run(false));
  });
});
