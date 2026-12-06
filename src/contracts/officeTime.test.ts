import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OFFICE_TIME_KEY,
  activeOfficeTime,
  loadOfficeTime,
  officeTimeNeedsReload,
  parseOfficeTime,
  resolveOfficeTime,
  saveOfficeTime,
  toggleOfficeTime,
} from './officeTime';
import { contractSearch } from './select';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('office time of day', () => {
  it('parses only day and night', () => {
    expect(parseOfficeTime('day')).toBe('day');
    expect(parseOfficeTime('night')).toBe('night');
    expect(parseOfficeTime('dawn')).toBeNull();
    expect(parseOfficeTime('')).toBeNull();
    expect(parseOfficeTime(null)).toBeNull();
    expect(parseOfficeTime(undefined)).toBeNull();
  });

  it('defaults to night, stores day, and removes the key when returned to night', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    expect(loadOfficeTime()).toBe('night');
    saveOfficeTime('day');
    expect(store.map.get(OFFICE_TIME_KEY)).toBe('day');
    expect(loadOfficeTime()).toBe('day');
    saveOfficeTime('night');
    expect(store.map.has(OFFICE_TIME_KEY)).toBe(false);
    expect(loadOfficeTime()).toBe('night');
    // Corrupt stored value falls back to default.
    store.map.set(OFFICE_TIME_KEY, 'twilight');
    expect(loadOfficeTime()).toBe('night');
  });

  it('lets ?time= override storage, and toggleOfficeTime flips and clears the URL override', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    let search = '?map=office&time=day&dev=1';
    vi.stubGlobal('location', { get search() { return search; }, pathname: '/' });
    vi.stubGlobal('history', {
      replaceState: (_s: unknown, _t: string, url: string) => {
        const q = url.indexOf('?');
        search = q >= 0 ? url.slice(q) : '';
      },
    });
    expect(resolveOfficeTime('?time=day', 'night')).toBe('day');
    expect(resolveOfficeTime('?time=night', 'day')).toBe('night');
    expect(resolveOfficeTime('?time=bogus', 'day')).toBe('day');
    expect(activeOfficeTime()).toBe('day');
    expect(officeTimeNeedsReload('office', 'night')).toBe(true);
    expect(officeTimeNeedsReload('crucible', 'night')).toBe(false);

    // Toggling while ?time=day is active flips to night and drops ?time= from URL.
    expect(toggleOfficeTime()).toBe('night');
    expect(loadOfficeTime()).toBe('night');
    expect(search).toBe('?map=office&dev=1');
    expect(officeTimeNeedsReload('office', 'night')).toBe(false);

    // Toggling again moves to day and requests reload against a night-baked page.
    expect(toggleOfficeTime()).toBe('day');
    expect(loadOfficeTime()).toBe('day');
    expect(officeTimeNeedsReload('office', 'night')).toBe(true);
    expect(officeTimeNeedsReload('office', 'day')).toBe(false);
  });

  it('drops stale ?time= when contractSearch builds a navigation URL', () => {
    const q = new URLSearchParams(contractSearch('crucible', '?map=office&time=day&dev=1', 'office'));
    expect(q.has('time')).toBe(false);
    expect(q.get('contract')).toBe('crucible');
    expect(q.get('map')).toBe('office');
    expect(q.get('dev')).toBe('1');
  });
});
