import { afterEach, expect, it, vi } from 'vitest';
import { isPhone } from './phone';

afterEach(() => { vi.unstubAllGlobals(); });

it.each([
  ['iPhone; CPU iPhone OS 18_0', undefined, true],
  ['Linux; Android 14; Pixel 8 Mobile Safari/537.36', false, true],
  ['Chrome/130', true, true],
  ['iPad; CPU OS 18_0 Mobile/15E148 Safari/604.1', true, false],
  ['Linux; Android 14; Tablet', false, false],
  ['Windows NT 10.0; Win64; x64', undefined, false],
] as const)('checks phone identifiers for %s', (userAgent, mobile, expected) => {
  vi.stubGlobal('navigator', { userAgent, userAgentData: mobile === undefined ? undefined : { mobile } });
  expect(isPhone()).toBe(expected);
});

it.each([
  ['phone requesting desktop mode', 390, 844, 5, false, true],
  ['landscape phone requesting desktop mode', 844, 390, 5, false, true],
  ['small desktop display', 844, 390, 0, false, false],
  ['touchscreen laptop with a mouse', 960, 540, 5, true, false],
  ['tablet', 800, 1280, 5, false, false],
] as const)('checks the screen and available pointers for a %s', (_, width, height, maxTouchPoints, fine, expected) => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints });
  vi.stubGlobal('screen', { width, height });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(any-pointer: fine)' && fine }));
  expect(isPhone()).toBe(expected);
});
