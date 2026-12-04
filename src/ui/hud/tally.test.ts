/** The corner plate's label: "wave" as ever, "round" in Endless Humans' Overtime (round 11 on), as the banner says. */
import { afterEach, expect, it, vi } from 'vitest';
import { CONTRACTS } from '../../contracts/data';
import { ACTIVE } from '../../contracts/select';
import type { HudState } from '../state';
import { plate, Tally } from './tally';

class FakeElement {
  className = '';
  textContent = '';
  style = {};
  dataset = {};
  classList = { toggle: vi.fn(), add: vi.fn(), remove: vi.fn() };
  append = vi.fn();
  appendChild = vi.fn();
  setAttribute = vi.fn();
}

const real = ACTIVE.def;
afterEach(() => {
  (ACTIVE as { def: typeof real }).def = real;
  vi.unstubAllGlobals();
});

/** The plate as drawn: its word and its number. */
const face = (contract: 'outpost' | 'crucible', wave: number, phase: 'spawning' | 'intermission', overtime: boolean): string => {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
  (ACTIVE as { def: typeof real }).def = CONTRACTS.find(c => c.id === contract)!;
  const tally = new Tally();
  tally.update({ wave, phase, nextWaveIn: 30, remaining: 20, score: 0, highScore: 0, customRules: false } as unknown as HudState, 0.016, overtime);
  const t = tally as unknown as { waveTag: { el: HTMLElement }; wave: { el: HTMLElement } };
  return `${t.waveTag.el.textContent} ${t.wave.el.textContent}`;
};

it('says round from round 11 once Overtime is accepted, and wave everywhere before and elsewhere', () => {
  expect(face('outpost', 9, 'spawning', false)).toBe('wave 9');
  expect(face('outpost', 9, 'intermission', false)).toBe('wave 10');
  expect(face('outpost', 10, 'spawning', false)).toBe('wave 10');
  expect(face('outpost', 11, 'spawning', true)).toBe('round 11');
  expect(face('outpost', 25, 'spawning', true)).toBe('round 25');
  expect(face('outpost', 11, 'intermission', true)).toBe('round 12');
  expect(face('crucible', 15, 'spawning', false)).toBe('wave 15');
  expect(face('crucible', 15, 'intermission', true)).toBe('wave 16');
});

it('keeps wave 10 through the handover and the form: the plate never gives away the answer', () => {
  // The break after round 10, not yet answered (he may clock out).
  expect(face('outpost', 10, 'intermission', false)).toBe('wave 10');
  // Accepted: the round to come.
  expect(face('outpost', 10, 'intermission', true)).toBe('round 11');
  expect(plate('outpost', 10, true, false)).toEqual({ n: 10, word: 'wave' });
  expect(plate('outpost', 10, true, true)).toEqual({ n: 11, word: 'round' });
});
