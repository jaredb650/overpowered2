import { afterEach, describe, expect, it, vi } from 'vitest';

async function flags(search: string) {
  vi.resetModules();
  vi.stubGlobal('location', { search });
  return (await import('./gore5')).Gore5;
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('continuity comparison switches', () => {
  it('runs without lab arguments and respects all previous master switches', async () => {
    expect(Object.values(await flags('')).every(Boolean)).toBe(true);
    for (const master of ['gore3', 'gore3Next', 'gore4', 'gore5']) {
      const state = await flags('?' + master + '=0&tissue5=1&liquid5=1');
      expect(Object.values(state).some(Boolean)).toBe(false);
    }
  });

  it('keeps each comparison separate and never revives an unavailable layer', async () => {
    for (const name of Object.keys(await flags(''))) {
      const state = await flags('?' + name + '5=0');
      expect(Object.entries(state).filter(([, v]) => !v).map(([k]) => k)).toEqual([name]);
    }
    expect(await flags('?anatomy4=0&tissue5=1')).toMatchObject({ tissue: false, fracture: false, support: true });
    expect(await flags('?contact4=0&balance4=0&liquid4=0')).toMatchObject({ contact: false, support: false, liquid: false });
  });
});
