/** The corner plate's label: "wave" as ever, "round" in Endless Humans' Overtime (round 11 on), as the banner says. */
import { afterEach, expect, it, vi } from 'vitest';
import { CONTRACTS } from '../../contracts/data';
import { ACTIVE } from '../../contracts/select';
import type { HudState } from '../state';
import { Tally } from './tally';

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

const label = (contract: 'outpost' | 'crucible', wave: number, phase: 'spawning' | 'intermission'): string => {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
  (ACTIVE as { def: typeof real }).def = CONTRACTS.find(c => c.id === contract)!;
  const tally = new Tally();
  tally.update({ wave, phase, nextWaveIn: 30, remaining: 20, score: 0, highScore: 0, customRules: false } as unknown as HudState, 0.016);
  return (tally as unknown as { waveTag: { el: HTMLElement } }).waveTag.el.textContent ?? '';
};

it('says round from round 11 in Endless Humans, and wave everywhere before and elsewhere', () => {
  expect(label('outpost', 10, 'spawning')).toBe('wave');
  expect(label('outpost', 11, 'spawning')).toBe('round');
  expect(label('outpost', 25, 'spawning')).toBe('round');
  // In a break the plate shows the round to come: after round 10, that is 11.
  expect(label('outpost', 9, 'intermission')).toBe('wave');
  expect(label('outpost', 10, 'intermission')).toBe('round');
  expect(label('crucible', 15, 'spawning')).toBe('wave');
});
