import { describe, expect, it } from 'vitest';
import { armCheck } from '../armCheck';
import scene from './backhand';

describe('bare hand contact on different soldier builds', () => {
  for (const body of scene.bodies) {
    it(`${scene.id} keeps the arms within reach on ${body}`, () => {
      for (const type of ['trooper', 'brute', 'sniper'] as const) {
        const report = armCheck(scene, body, { posed: true, type });
        expect(report.notes).toEqual([]);
        expect(report.over, type).toEqual([]);
        expect(report.rows.some(row => row.sleeve), type).toBe(false);
      }
    });
  }
});
