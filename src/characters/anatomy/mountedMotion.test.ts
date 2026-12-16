import { describe, expect, it } from 'vitest';
import { followFrame, packMounted } from './mountedMotion';

describe('motion inside the torso', () => {
  it('follows, overshoots and settles without pinning to the contact clock', () => {
    const motion = new Float32Array(6), frame = Float32Array.of(0.007, 0, 0, 1);
    const before = frame.slice();
    followFrame(motion, frame, 1);
    expect(motion[0]).toBeGreaterThan(0);
    expect(motion[0]).toBeLessThan(0.002);
    const travel: number[] = [];
    for (let i = 1; i < 100; i++) {
      followFrame(motion, frame, 1);
      travel.push(motion[0]!);
    }
    expect(Math.max(...travel)).toBeGreaterThan(0.009);
    expect(motion[0]).toBeCloseTo(0.007, 5);
    expect(frame).toEqual(before);
    expect(motion[1]).toBe(0);
    expect(motion[2]).toBe(0);
  });

  it('preserves momentum through a reversal, limits stretch and drops support cleanly', () => {
    const motion = new Float32Array(6), frame = Float32Array.of(0.006, 0, 0, 0.4);
    for (let i = 0; i < 3; i++) followFrame(motion, frame, 1);
    frame[0] = -0.001;
    followFrame(motion, frame, 1);
    expect(motion[3]).toBeGreaterThan(0);
    for (let i = 0; i < 48; i++) {
      frame.set([i % 2 ? 0.017 : -0.017, 0.003, 0.002]);
      followFrame(motion, frame, 0.8);
      const d = Math.hypot(...motion.slice(0, 3).map((x, j) => x - frame[j]!));
      expect(d).toBeLessThanOrEqual(0.009601);
    }
    frame[3] = 0;
    followFrame(motion, frame, 1);
    expect(motion.some(Boolean)).toBe(false);
  });

  it('uses spare positive draw words only and fades with the supported grid', () => {
    const frame = new Float32Array(20), mounted = new Float32Array(30);
    for (let i = 0; i < 5; i++) {
      frame[i*4 + 3] = 0.65;
      mounted.set([0.005, -0.009, 0.012], i*6);
    }
    const data = new Float32Array(24);
    data.set(frame, 4);
    data[11] = -0.25;
    data[15] = -516;
    data[19] = 0;
    mounted.fill(0, 24);
    const before = data.slice();
    packMounted(data, 4, mounted, frame, 0.5);
    const q = data[7]!;
    expect(q).toBeGreaterThan(1);
    expect(q).toBeLessThan(2**24);
    for (let d = 0; d < 3; d++) {
      const delta = (((q >> (8*d)) & 255) - 128) / 8192;
      expect(Math.abs(delta - mounted[d]! * 0.5)).toBeLessThan(0.000062);
    }
    data[7] = before[7]!;
    expect(data).toEqual(before);
    packMounted(data, 4, mounted, frame, 0);
    expect(data).toEqual(before);
  });
});
