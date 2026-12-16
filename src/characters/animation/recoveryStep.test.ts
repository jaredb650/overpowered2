import { describe, expect, it } from 'vitest';
import { Footing } from './footing';
import { RecoveryStep } from './recoveryStep';

const level = () => 0;

describe('interrupted corrective step', () => {
  it('preserves translation and velocity at a mid-swing change, landing with zero residual speed', () => {
    const boot = new RecoveryStep();
    boot.begin();
    boot.plan(() => 0.115, 0.14, 0.33, 1, 1.8, 0, 0, 0, 0, -0.14, 0.05, 0.48);
    const xyz = (t: number) => {
      boot.sample(t);
      return [boot.x, boot.y, boot.z];
    };
    const epsilon = 1e-6;
    const before = xyz(0.49 - epsilon), p = xyz(0.49);
    expect(boot.due(0.49, 0.33, 2, 0, 0, 0, 1.8)).toBe(true);
    boot.plan(level, 0.49, 0.33, 2, 1.8, 0, 0, 0, 0, -0.055, -0.065, -0.4);
    expect(xyz(0.49)).toEqual(p);
    const after = xyz(0.49 + epsilon);
    for (let i = 0; i < p.length; i++) {
      expect((p[i] - before[i])/epsilon).toBeCloseTo((after[i] - p[i])/epsilon, 4);
    }
    const prior = xyz(1 - epsilon);
    expect(xyz(1)).toEqual([-0.055, 0, -0.065]);
    for (let i = 0; i < 3; i++) expect(prior[i]).toBeCloseTo(xyz(1)[i], 9);
    boot.begin();
    expect(xyz(0)).toEqual([-0.055, 0, -0.065]);
    expect(xyz(1)).toEqual([0, 0, 0]);
  });

  it('tests the heel and toe on the same tread and rechecks the floor before touch down', () => {
    const boot = new RecoveryStep();
    const seam = (x: number, _y: number, z: number) => x > 0.13 && z > 0.05 ? NaN : 0.13;
    boot.plan(seam, 0.16, 0.37, 4, 1.8, 0, 0, 0, 0, 0.2, 0, 0.34);
    expect(boot.due(0.4, 0.37, 4, 0, 0, 0, 1.8)).toBe(false);
    expect(boot.due(0.4, 0.37, 4, 0, 0, -0.53, 1.8)).toBe(true);
    expect(boot.due(0.71, 0.37, 4, 0, 0, 0, 1.8)).toBe(true);
    const copy = Object.assign(new RecoveryStep(), boot);
    copy.sample(1);
    expect(copy.x).toBeCloseTo(0.098);
    expect(copy.y).toBeCloseTo(0.13);
    boot.plan(level, 0.71, 0.37, 4, 1.8, 0, 0, 0, 0, 0, 0, 0);
    boot.sample(1);
    expect(boot.y).toBe(0);
    expect(boot.x).toBeCloseTo(copy.x);
    expect(boot.due(0.95, 0.37, 5, 0, 0, 0, 1.8)).toBe(false);
  });

  it('rejects empty space, an unwalkable climb or a split heel, and bounds the search in a burst', () => {
    for (const y of [NaN, 0.34, -0.29]) {
      const boot = new RecoveryStep();
      let reads = 0;
      const floor = (x: number, _y: number, z: number) => { reads++; return z < -0.03 && x > 0.001 ? y : 0; };
      for (let i = 1; i <= 60; i++) {
        const t = i / 60;
        if (boot.due(t, 0.44, i, 0, 0, 0, 1.8)) boot.plan(floor, t, 0.44, i, 1.8, 0, 0, 0, 0, 0.152, 0, 0.3);
        boot.sample(t);
      }
      expect(boot.x).toBe(0);
      expect(boot.y).toBe(0);
      expect(boot.checks).toBe(4);
      expect(reads).toBeLessThanOrEqual(4*9);
    }
  });

  it('retains direction when both ankles had the same weight share and the actor turns', () => {
    const run = (hz: number, x: number, z: number, yaw: number) => {
      const f = new Footing();
      f.hit(0.7,0.3,0.65);
      for (let i = 0; i < hz/5; i++) {
        f.weight(0.5,x,z);
        f.step(1/hz, undefined, true, true, 1, yaw);
      }
      const v = [f.lean, f.pitch];
      f.clear();
      expect(f.lean).toBe(0);
      expect(f.pitch).toBe(0);
      return v;
    };
    const base = run(120, 0.1, -0.1, 0);
    expect(base[0]).toBeGreaterThan(0.02);
    expect(base[1]).toBeLessThan(-0.02);
    for (const rate of [30,60,120]) {
      const rotated = run(rate, -0.1,-0.1, Math.PI/2);
      expect(Math.abs(base[0]-rotated[0])).toBeLessThan(0.01);
      expect(Math.abs(base[1]-rotated[1])).toBeLessThan(0.01);
    }
  });
});
