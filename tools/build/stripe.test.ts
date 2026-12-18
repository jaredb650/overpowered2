import { expect, it } from 'vitest';
import { stripeTipUrl } from './stripe';

const sandbox = 'https://buy.stripe.com/test_ExampleOnly';
const override = 'https://buy.stripe.com/ExampleOnly';

it('uses the public tip link in release builds and supports an explicit override or opt-out', () => {
  const live = stripeTipUrl(undefined, 'build');
  expect(live).toMatch(/^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+$/);
  expect(stripeTipUrl('', 'build')).toBe(live);
  expect(stripeTipUrl(override, 'build')).toBe(override);
  expect(stripeTipUrl('off', 'build')).toBe('');
});

it('allows only sandbox links on the development server', () => {
  expect(stripeTipUrl(sandbox, 'serve')).toBe(sandbox);
  expect(stripeTipUrl(undefined, 'serve')).toBe('');
  expect(stripeTipUrl(override, 'serve')).toBe('');
  expect(stripeTipUrl('off', 'serve')).toBe('');
  expect(stripeTipUrl(sandbox + '?prefilled_email=player@example.org', 'serve')).toBe('');
});

it.each([
  sandbox,
  'http://buy.stripe.com/ExampleOnly',
  'https://buy.stripe.com.example.org/ExampleOnly',
  'https://user@buy.stripe.com/ExampleOnly',
  override + '?prefilled_email=player@example.org',
  override + '#fragment',
  'https://buy.stripe.com/',
  'invalid',
])('rejects an unsafe release setting before Vite emits assets (%s)', value => {
  expect(() => stripeTipUrl(value, 'build')).toThrow('VITE_OP2_TIP_URL');
});
