import { describe, expect, it } from 'vitest';
import { cavityEnvelope, cavityPush, contactHeight, contactRadius, CONTACT_END } from './cavitation';

describe('loaded contact patch in bind space', () => {
  const t = 0.017;
  const radius = contactRadius(0.015, 1, t), height = contactHeight(t, 0.013, radius);
  const push = (x: number, z = 0, normal = 1, cut = 0) =>
    cavityPush([x, 0, z], [0, 0, normal], [0, 0, 0], [0, 0, -0.3],
      0.015, 0.16, height, cut, cut ? 0.04 : 0, [0, 0, 0], radius);

  it('recesses the centre and pulls in the lifted edge, independent of backing normals', () => {
    expect(push(0)[2]).toBeCloseTo(height, 8);
    expect(push(0)[2]).toBeLessThan(-0.03);
    expect(push(radius)[2]).toBeGreaterThan(0.004);
    expect(push(radius * 0.6)[0]).toBeLessThan(-0.012);
    expect(push(-radius * 0.6)[0]).toBeCloseTo(-push(radius * 0.6)[0], 8);
    expect(push(radius * 0.45)).toEqual(push(radius * 0.45, 0, -1));
  });

  it('stops before the opposite side, a nearby patch beyond the lip, and a held head', () => {
    expect(push(0, -0.16)).toEqual([0, 0, 0]);
    expect(push(radius * 2.1)).toEqual([0, 0, 0]);
    expect(Math.hypot(...push(0, 0, 1, -0.05))).toBe(0);
  });

  it('keeps radial samples in order even under a large load', () => {
    const r = contactRadius(1, 1, t), h = contactHeight(t, 10, r);
    let previous = -1;
    for (let i = 0; i <= 100; i++) {
      const x = r * 0.02 * i;
      const offset = cavityPush([x, 0, 0], [0, 0, 1], [0, 0, 0], [0, 0, -0.3],
        0.1, 0.3, h, 0, 0, [0, 0, 0], r);
      expect(x + offset[0]).toBeGreaterThan(previous);
      previous = x + offset[0];
    }
  });

  it('keeps scale and absolute time, joining the existing spring before its ordinary undershoot', () => {
    expect(contactHeight(-1, 0.02, radius)).toBe(0);
    expect(contactHeight(0, 0, radius)).toBe(0);
    for (const ms of [0, 17, 33, 43, 67, 100, 132, 250, 500]) {
      const sec = ms / 1000;
      const h = contactHeight(sec, 0.02, contactRadius(0.03, 1, sec));
      expect(contactHeight(sec, 0.04, contactRadius(0.06, 2, sec))).toBeCloseTo(2 * h, 8);
      if (sec >= CONTACT_END) expect(h).toBeCloseTo(0.02 * cavityEnvelope(sec), 9);
    }
  });
});
