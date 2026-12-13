import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

async function make() {
  vi.stubGlobal('location', { search: '?drs=1' });
  vi.stubGlobal('navigator', { webdriver: true });
  const { DynamicResolution } = await import('./DynamicResolution');
  return new DynamicResolution();
}
const run = (d: { update(dt: number): boolean }, seconds: number, ms: number): number => {
  let steps = 0;
  for (let t = 0; t < seconds; t += ms / 1000) if (d.update(ms / 1000)) steps++;
  return steps;
};

describe('dynamic resolution says when resolution was not the cause', () => {
  it('holds full size and is not starved at 60', async () => {
    const d = await make();
    expect(run(d, 30, 16.7)).toBe(0);
    expect(d.scale).toBe(1);
    expect(d.starved).toBe(false);
  });

  it('a frame that stays slow at every size: it goes back to full size and says it is starved, for half a minute', async () => {
    const d = await make();
    run(d, 8, 22);
    expect(d.scale).toBe(1);
    expect(d.starved).toBe(true);
    run(d, 20, 22);
    expect(d.starved).toBe(true);
    // It tries again after its rest (30 s): on the way down it is not starved, it is trying.
    let tried = false;
    for (let t = 0; t < 8 && !tried; t += 0.022) {
      d.update(0.022);
      tried = !d.starved && d.scale < 1;
    }
    expect(tried).toBe(true);
    // And finds the same, so a processor-bound page is starved nearly all the time.
    run(d, 6, 22);
    expect(d.starved).toBe(true);
    expect(d.scale).toBe(1);
  });
});

it('keeps a steady display sharp across isolated shader stalls and a tab suspension', async () => {
  const d = await make();
  for (const ms of [16.7, 66, 220, 2000, 100, 33]) {
    d.update(ms / 1000);
    expect(run(d, 2, 16.7)).toBe(0);
    expect(d.scale).toBe(1);
  }
});

it('keeps a beneficial downscale even when both rates are slower than the simulation limit', async () => {
  const d = await make();
  for (let i = 0; i < 120; i++) d.update(0.11 * d.scale);
  expect(d.scale).toBe(0.62);
  expect(d.starved).toBe(false);
  run(d, 30, 16.67);
  expect(d.scale).toBe(1);
});

it('does not jump to full resolution if a later fight costs more than the opening scene', async () => {
  const d = await make();
  for (let i = 0; i < 160; i++) d.update(d.scale * 0.06);
  expect(d.scale).toBe(0.62);
  run(d, 5, 82);
  expect(d.scale).toBe(0.62);
  expect(d.starved).toBe(false);
});

it('starts at full preset resolution for players even when opening a shared benchmark link', async () => {
  vi.stubGlobal('navigator', { webdriver: false });
  const { DynamicResolution } = await import('./DynamicResolution');
  for (const search of ['', '?drs=1']) {
    vi.stubGlobal('location', { search });
    const d = new DynamicResolution();
    expect(d.enabled).toBe(false);
    expect(run(d, 20, 40)).toBe(0);
    expect(d.scale).toBe(1);
  }
});
