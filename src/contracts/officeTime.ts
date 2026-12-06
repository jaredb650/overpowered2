/**
 * The Office's time of day ('night' default, or 'day' for bright daytime lighting). Stored in localStorage like
 * Crucible rules (`contracts/crucible.ts`), with `?time=day` or `?time=night` as a per-page URL override.
 *
 * Lighting and sky irradiance are baked into the 3D LightVolume when the map loads, so switching time of day while
 * already sitting on the Office requires a page reload on Deploy (`officeTimeNeedsReload`).
 */
export type OfficeTime = 'night' | 'day';

export const OFFICE_TIME_KEY = 'op2.office.time.v1';
export const OFFICE_TIME_PARAM = 'time';

/** Set only when localStorage writes fail (e.g. private browsing), so the choice still lasts for this page. */
let unsaved: OfficeTime | null = null;

export function parseOfficeTime(raw: string | null | undefined): OfficeTime | null {
  if (raw === 'day' || raw === 'night') return raw;
  return null;
}

export function loadOfficeTime(): OfficeTime {
  if (unsaved) return unsaved;
  try {
    return parseOfficeTime(localStorage.getItem(OFFICE_TIME_KEY)) ?? 'night';
  } catch {
    return 'night';
  }
}

/** Stores 'day', and removes the key for the default 'night'. Returns what was kept. */
export function saveOfficeTime(time: OfficeTime): OfficeTime {
  const clean: OfficeTime = time === 'day' ? 'day' : 'night';
  try {
    if (clean === 'day') localStorage.setItem(OFFICE_TIME_KEY, 'day');
    else localStorage.removeItem(OFFICE_TIME_KEY);
    unsaved = null;
  } catch {
    unsaved = clean === 'night' ? null : clean;
  }
  return clean;
}

/** Effective Office lighting for a page search string: explicit `?time=` wins over what is stored. */
export function resolveOfficeTime(search: string, stored: OfficeTime = loadOfficeTime()): OfficeTime {
  const param = parseOfficeTime(new URLSearchParams(search).get(OFFICE_TIME_PARAM));
  return param ?? stored;
}

/** Current effective Office lighting for this browser page (evaluated dynamically so tests can stub location/storage). */
export function activeOfficeTime(): OfficeTime {
  const search = typeof location === 'undefined' ? '' : location.search;
  return resolveOfficeTime(search);
}

export const isOfficeDay = (): boolean => activeOfficeTime() === 'day';

/** The lighting this page's Office map was built with at boot. */
export const PAGE_OFFICE_TIME: OfficeTime = activeOfficeTime();

/** Drops any `?time=` query override from the current URL so a menu toggle takes effect without fighting the URL. */
export function clearOfficeTimeParam(): void {
  try {
    if (typeof location === 'undefined' || typeof history === 'undefined') return;
    const params = new URLSearchParams(location.search);
    if (!params.has(OFFICE_TIME_PARAM)) return;
    params.delete(OFFICE_TIME_PARAM);
    const rest = params.toString();
    history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}`);
  } catch { /* Non-browser / test history. */ }
}

/** Flips the effective Office lighting, saves it, and clears any stale `?time=` URL override. */
export function toggleOfficeTime(): OfficeTime {
  const next: OfficeTime = activeOfficeTime() === 'day' ? 'night' : 'day';
  saveOfficeTime(next);
  clearOfficeTimeParam();
  return next;
}

/** True when deploying to `map` from a page already built on `map` needs a reload to rebuild baked lighting. */
export const officeTimeNeedsReload = (map: string, pageTime: OfficeTime = PAGE_OFFICE_TIME): boolean =>
  map === 'office' && activeOfficeTime() !== pageTime;
