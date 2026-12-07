import { afterEach, describe, expect, it } from 'vitest';
import { FlashSetting, PostState, exposurePulseEnvelope } from './PostState';

describe('PostState.exposurePulse (flying knee brightness pulse)', () => {
  afterEach(() => {
    FlashSetting.reduced = false;
  });

  it('rises in 20 ms, holds peak for 30 ms, and fades out over 90 ms (140 ms total) with a cool-white tint', () => {
    const post = new PostState();
    post.exposurePulse(0.4, 0.02, 0.03, 0.09, 0xd8ecff, 0.05);

    // Mid-rise (10 ms): half peak.
    post.update(0.01);
    expect(post.exposureAdd).toBeCloseTo(0.2, 5);
    expect(post.flashColor.b).toBeGreaterThan(post.flashColor.r);
    expect(post.flashColor.b).toBeLessThan(0.1);

    // End of rise / into hold (20 ms, 35 ms, 50 ms): full +40% exposure peak, never whiteout.
    post.update(0.01);
    expect(post.exposureAdd).toBeCloseTo(0.4, 5);
    post.update(0.015);
    expect(post.exposureAdd).toBeCloseTo(0.4, 5);
    post.update(0.014);
    expect(post.exposureAdd).toBeCloseTo(0.4, 5);

    // Mid-fade (95 ms = 45 ms into 90 ms fade): smoothly decaying.
    post.update(0.046);
    expect(post.exposureAdd).toBeGreaterThan(0.05);
    expect(post.exposureAdd).toBeLessThan(0.3);

    // Past 140 ms total: completely back to 0.
    post.update(0.05);
    expect(post.exposureAdd).toBe(0);
    expect(post.flashColor.r + post.flashColor.g + post.flashColor.b).toBe(0);
  });

  it('skips the pulse completely when FlashSetting.reduced (reduceFlashes) is on', () => {
    FlashSetting.reduced = true;
    const post = new PostState();
    post.exposurePulse(0.4, 0.02, 0.03, 0.09, 0xd8ecff, 0.05);
    post.update(0.025);
    expect(post.exposureAdd).toBe(0);
    expect(post.flashColor.r + post.flashColor.g + post.flashColor.b).toBe(0);
  });

  it('envelope is bounded in [0, 1] across all times', () => {
    for (let ms = -5; ms <= 160; ms += 5) {
      const v = exposurePulseEnvelope(ms / 1000, 0.02, 0.03, 0.09);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});
