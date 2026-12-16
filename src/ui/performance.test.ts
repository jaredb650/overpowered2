import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { FrameSample } from '../core/frameHealth';
import { graphicsProfile, savedQuality } from '../render/quality';
import { PerformanceGuide } from './performance';
import { DEFAULTS, loadSettings, saveSettings } from './settings';

afterEach(() => vi.unstubAllGlobals());
const graphics: FrameSample = {
  p50Ms: 25, p95Ms: 35, p99Ms: 45, peakCpuMs: 10, triangles: 50000, minScalePct: 75,
  frames: 145, durationMs: 4000, cpuMs: 5, fps: 36.2, low: 21, worstMs: 50, spikes: 1, draws: 158, enemies: 18,
  issue: 'graphics', sustained: true, quality: 2, width: 1190, height: 670, ping: -1, highPing: false, host: false,
};
function setup(gpu = 'RTX 3060', extra = {}) {
  vi.stubGlobal('navigator', { userAgent: 'Windows Chrome/159.0 OPR/141.0', hardwareConcurrency: 12 });
  const profile = graphicsProfile(gpu, 12, 8);
  const settings = { ...DEFAULTS, quality: profile.level };
  const guide = new PerformanceGuide({ render: { graphicsProfile: profile }, ...extra } as unknown as Ctx, settings);
  return { settings, guide };
}

describe('Auto and manual graphics', () => {
  it('uses the active renderer and corroborating hints without treating unknown specs as weak', () => {
    expect(graphicsProfile('Software', 32, 32).level).toBe(0);
    expect(graphicsProfile('Unknown').level).toBe(2);
    expect(graphicsProfile('Unknown', 2).level).toBe(2);
    expect(graphicsProfile('Intel UHD Graphics 620', 8, 8).level).toBe(1);
    expect(graphicsProfile('Intel UHD Graphics 620', 4, 4).level).toBe(0);
    expect(graphicsProfile('Unknown', 4, 4).level).toBe(1);
    expect(graphicsProfile('Apple M1', 8, 8).level).toBe(1);
    for (const gpu of ['Apple M1 Pro', 'Apple M1 Max', 'Apple M1 Ultra', 'Apple M2', 'Apple GPU']) {
      expect(graphicsProfile(gpu, 8, 8).level).toBe(2);
    }
    expect(graphicsProfile('RTX 4090', 32, 8).level).toBe(2);
  });
  it('retains legacy presets, recalculates Auto when saved and leaves broken storage usable', () => {
    let raw = '{"quality":3}';
    vi.stubGlobal('localStorage', { getItem: () => raw, setItem: (_: string, v: string) => { raw = v; } });
    expect(loadSettings()).toMatchObject({ quality: 3, autoQuality: false });
    expect(savedQuality(0)).toBe(3);
    saveSettings({ ...DEFAULTS, quality: 0, autoQuality: true, music: 0.1 });
    expect(loadSettings().autoQuality).toBe(true);
    expect(savedQuality(2)).toBe(2);
    for (raw of ['{', '{}', '{"quality":"Low"}', '{"music":0.3}', 'null']) {
      expect(loadSettings().autoQuality).toBe(true);
      expect(savedQuality(1)).toBe(1);
    }
    vi.stubGlobal('localStorage', { getItem() { throw Error('denied'); } });
    expect(loadSettings().autoQuality).toBe(true);
    expect(savedQuality(0)).toBe(0);
  });
  it('applies a single step at a safe break and leaves active play alone', () => {
    const { guide, settings } = setup();
    guide.setAdaptive(true);
    guide.record(graphics);
    expect(guide.atRest('playing')).toBe(false);
    expect(settings.quality).toBe(2);
    expect(guide.atRest('paused')).toBe(true);
    expect(settings.quality).toBe(1);
    expect(guide.atRest('menu')).toBe(false);
    expect(settings.quality).toBe(1);
    guide.record({ ...graphics, quality: 1 });
    expect(guide.atRest('menu')).toBe(true);
    expect(settings.quality).toBe(0);
  });
  it('does not lower quality in a live multiplayer menu or override a manual preference', () => {
    for (const extra of [{ coop: {} }, { pvp: { active: true } }]) {
      const { guide } = setup('RTX 4090', extra);
      guide.setAdaptive(true);
      guide.record(graphics);
      expect(guide.atRest('paused')).toBe(false);
    }
    const { guide, settings } = setup();
    guide.setAdaptive(true);
    settings.autoQuality = false;
    guide.record(graphics);
    expect(guide.atRest('paused')).toBe(false);
    expect(settings.quality).toBe(2);
    guide.chooseAuto();
    expect(settings).toMatchObject({ autoQuality: true, quality: 1 });
  });
  it('keeps a cap, stutters, CPU cost, a transient dip and high ping separate from graphics pressure', () => {
    for (const patch of [{ sustained: false }, { issue: 'stutter' }, { issue: 'limit' }, { issue: 'busy' },
      { issue: 'smooth', highPing: true, ping: 240 }] as const) {
      const { guide } = setup();
      guide.setAdaptive(true);
      guide.record({ ...graphics, ...patch });
      expect(guide.atRest('paused')).toBe(false);
    }
  });
});

describe('performance guidance', () => {
  it('warns once and only offers to reduce effects that are above the proposed levels', () => {
    const { guide, settings } = setup();
    Object.assign(settings, { quality: 3, autoQuality: false, bodies: 5, fov: 120, mess: 3, gore: 2 });
    expect(guide.videoWarnings()).toHaveLength(3);
    expect(guide.goreWarnings()).toHaveLength(2);
    expect(guide.record({ ...graphics, issue: 'busy' })).toContain('Performance');
    expect(guide.record(graphics)).toBe('');
    expect(guide.advice).toContain('Opera GX');
    expect(guide.lighter()).toEqual({ bodies: 2, mess: 1, gore: 1 });
    Object.assign(settings, { bodies: 0, mess: 0, gore: 0 });
    expect(guide.details()).toMatch(/Mess Everything.*Changed since sample.*Mess Low/);
    expect(guide.lighter()).toEqual({ bodies: 0, mess: 0, gore: 0 });
  });
  it('makes network and hardware advice specific without claiming to see browser options', () => {
    const { guide } = setup('Intel UHD Graphics');
    expect(guide.advice).toContain('Windows');
    guide.record({ ...graphics, issue: 'smooth', highPing: true, ping: 225, host: true });
    expect(guide.advice).toContain('guest');
    expect(guide.advice).toContain('network limiter');
    expect(guide.details()).toContain('slowest guest 225 ms');
    expect(guide.details()).not.toContain('OPR/');
    expect(setup('Software').guide.videoWarnings().join(' ')).toContain('acceleration');
  });
});

describe('adaptive optimization consent', () => {
  function storage() {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    });
    return saved;
  }

  it('does not treat old Auto graphics or a performance warning as permission', () => {
    storage().set('op2.settings.v1', '{"autoQuality":true,"quality":2}');
    const { guide, settings } = setup();
    guide.record(graphics);
    expect(guide.adaptive).toBe(false);
    expect(guide.atRest('paused')).toBe(false);
    expect(guide.atRest('menu')).toBe(false);
    expect(settings.quality).toBe(2);
  });

  it('skips transients, single hitches, network problems and stable caps, then allows sustained low FPS', () => {
    storage();
    const { guide } = setup();
    for (const patch of [{ sustained: false }, { issue: 'smooth', highPing: true, ping: 200 },
      { issue: 'limit' }, { issue: 'stutter', spikes: 1 }] as const) {
      guide.record({ ...graphics, ...patch });
      expect(guide.claimOffer()).toBe(false);
    }
    // The normal symptom with adaptive resolution off is "slow", not "graphics".
    guide.record({ ...graphics, issue: 'slow' });
    expect(guide.claimOffer()).toBe(true);
    expect(guide.adaptive).toBe(false);
  });

  it('remembers dismissal across resets, reloads and other open tabs', () => {
    storage();
    const { guide } = setup();
    const other = setup().guide;
    guide.record({ ...graphics, issue: 'busy' });
    expect(guide.claimOffer()).toBe(true);
    expect(guide.claimOffer()).toBe(false);
    guide.reset();
    for (const g of [guide, other, setup().guide]) {
      g.record(graphics);
      expect(g.claimOffer()).toBe(false);
      expect(g.adaptive).toBe(false);
    }
  });

  it('allows a later manual opt-in, remembers both choices and restores the original Auto preset', () => {
    storage();
    const setAdaptive = vi.fn();
    const ctx = { render: { setAdaptive } };
    const { guide } = setup('Unknown', ctx);
    guide.record(graphics);
    expect(guide.claimOffer()).toBe(true);
    guide.setAdaptive(true);
    expect(setAdaptive).toHaveBeenLastCalledWith(true);
    const loaded = setup('Unknown', ctx);
    expect(loaded.guide.adaptive).toBe(true);
    loaded.guide.record(graphics);
    expect(loaded.guide.atRest('paused')).toBe(true);
    expect(loaded.settings.quality).toBe(1);
    loaded.guide.setAdaptive(false);
    expect(loaded.settings.quality).toBe(2);
    expect(setAdaptive).toHaveBeenLastCalledWith(false);
    const later = setup().guide;
    later.record(graphics);
    expect(later.adaptive).toBe(false);
    expect(later.claimOffer()).toBe(false);
  });

  it('never interrupts a live multiplayer menu and does not spend the offer there', () => {
    storage();
    for (const extra of [{ coop: {} }, { pvp: { active: true } }]) {
      const { guide } = setup('Unknown', extra);
      guide.record(graphics);
      expect(guide.claimOffer()).toBe(false);
    }
    const { guide } = setup();
    guide.record(graphics);
    expect(guide.claimOffer()).toBe(true);
  });

  it('skips the prompt when browser storage cannot remember a refusal', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() { throw Error('denied'); } });
    const { guide } = setup();
    guide.record(graphics);
    expect(guide.claimOffer()).toBe(false);
    expect(guide.adaptive).toBe(false);
    guide.setAdaptive(true);
    expect(guide.adaptive).toBe(true);
    guide.reset();
    expect(guide.adaptive).toBe(false);
  });
});
