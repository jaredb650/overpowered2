import { describe, expect, it } from 'vitest';
import { headOutcome } from './damage';
import { STUMP_FITS } from '../gore/stumps';

describe('what a killing round does to a head', () => {
  it('leaves a hole under 40 when not heavy, and never takes the head off whole', () => {
    for (const id of ['trooper', 'gunner', 'husk', 'brute', 'stalker']) {
      expect(headOutcome(20, false, id, 0), id).toBe('hole');
      expect(headOutcome(39.9, false, id, 0.99), id).toBe('hole');
    }
  });

  it('keeps most heads attached and still allows both scripted variants', () => {
    for (const id of Object.keys(STUMP_FITS)) {
      expect(headOutcome(40, false, id, 0.949)).toBe('hole');
      expect(headOutcome(40, false, id, 0.95)).toBe('partial');
      expect(headOutcome(40, false, id, 0.99)).toBe('burst');
      expect(headOutcome(20, true, id, 0.909)).toBe('hole');
      expect(headOutcome(20, true, id, 0.91)).toBe('partial');
      expect(headOutcome(20, true, id, 0.97)).toBe('burst');
      expect(headOutcome(300, true, id, 0.799)).toBe('hole');
      expect(headOutcome(300, true, id, 0.8)).toBe('partial');
      expect(headOutcome(300, true, id, 0.92)).toBe('burst');
      expect(headOutcome(20, true, id, 0.869, 'pellet')).toBe('hole');
      expect(headOutcome(20, true, id, 0.87, 'pellet')).toBe('partial');
      expect(headOutcome(20, true, id, 0.95, 'pellet')).toBe('burst');
      expect(headOutcome(100, true, id, 0.49, 'melee')).toBe('partial');
      expect(headOutcome(100, true, id, 0.5, 'melee')).toBe('burst');
    }
  });

  it('never chooses a partial model for an unfitted enemy', () => {
    expect(headOutcome(40, false, 'skitter', 0.1)).toBe('hole');
    expect(headOutcome(40, false, 'skitter', 0.96)).toBe('burst');
  });
});
