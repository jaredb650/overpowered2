import { describe, expect, it } from 'vitest';
import type { Ctx } from './contracts';
import { FrameHealth, type FrameSample } from './frameHealth';

function setup(scale = 0.62, latency = 0) {
  let now = 0;
  const monitor = new FrameHealth();
  const ctx = {
    render: {
      qualityLevel: 2,
      dynamicResolution: { scale, enabled: true, starved: false },
      renderSize: () => ({ width: 1280, height: 720, scale }),
    },
    pvp: { active: !!latency, session: { pingMs: latency } },
  } as unknown as Ctx;
  const frame = (dt: number, busy = 5) => monitor.update(ctx, now += dt, busy);
  const window = (dt: number, busy = 5): FrameSample => {
    for (let i = 0; i < 1000; i++) {
      const sample = frame(dt, busy);
      if (sample) return sample;
    }
    throw Error('Missing sample');
  };
  return { frame, window, monitor, ctx };
}

describe('local visible gameplay samples', () => {
  it('requires two consecutive windows at reduced resolution and rechecks after a recovery', () => {
    const { window } = setup();
    expect(window(28)).toMatchObject({ issue: 'graphics', sustained: false });
    expect(window(28)).toMatchObject({ issue: 'graphics', sustained: true });
    expect(window(16.67).issue).toBe('smooth');
    expect(window(28).sustained).toBe(false);
  });
  it('ignores warmup and never combines play across a pause or suspension', () => {
    const { frame, window, monitor } = setup();
    for (let i = 0; i < 180; i++) expect(frame(30)).toBeUndefined();
    expect(window(30).sustained).toBe(false);
    monitor.interrupt();
    expect(window(30).sustained).toBe(false);
    frame(5000);
    expect(window(30).sustained).toBe(false);
  });
  it('separates long game frames, a stable cap, poor performance at full size and isolated stalls', () => {
    expect(setup().window(29, 23).issue).toBe('busy');
    expect(setup().window(1000 / 30).issue).toBe('limit');
    expect(setup(1).window(27).issue).toBe('slow');
    const run = setup();
    run.window(16.67);
    run.frame(250);
    expect(run.window(16.67)).toMatchObject({ issue: 'stutter', spikes: 1 });
  });
  it('requires repeated network delay even with smooth graphics', () => {
    const { window } = setup(1, 195);
    expect(window(16.67)).toMatchObject({ highPing: false, ping: 195 });
    expect(window(16.67)).toMatchObject({ issue: 'smooth', highPing: true });
    expect(setup().window(16.67).ping).toBe(-1);
  });
});
