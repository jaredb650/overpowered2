import { expect, it } from 'vitest';
import { BREAK, contactTime, FIRST, HAMMER, LAND, PEEL, PLANT, RIP, SECOND, SNAP, SPIKE } from './direction';

it.each([30, 60, 144])('keeps each impact on its original frame at %i fps', fps => {
  for (const climb of [true, false]) {
    const hits = climb ? [FIRST, SECOND, LAND, BREAK, PEEL, 3.19, 3.655, SNAP] : [HAMMER, PLANT, 2.65, RIP, SPIKE];
    const clock = (elapsed: number) => contactTime(elapsed, climb);
    for (const hit of hits) {
      expect(clock(hit)).toBe(hit);
      expect(clock(hit + 0.016) - hit).toBeGreaterThan(0.0035);
      expect(clock(hit + 0.016) - hit).toBeLessThan(0.005);
      expect(clock(hit + 0.15)).toBe(hit + 0.15);
      const frame = Math.ceil(hit * fps);
      expect(clock((frame - 1) / fps)).toBeLessThan(hit);
      expect(clock(frame / fps)).toBeGreaterThanOrEqual(hit);
    }
    for (let frame = 1; frame <= 6 * fps; frame++) {
      expect(clock(frame / fps)).toBeGreaterThan(clock((frame - 1) / fps));
    }
  }
});
