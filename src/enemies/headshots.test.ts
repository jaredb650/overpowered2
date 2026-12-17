import { describe, expect, it } from 'vitest';
import { headImpact } from '../gore/headTrauma';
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

describe('weapon-specific killing hits', () => {
  it('keeps fitted openings in the mix and scales up to full bursts with rifle energy', () => {
    const hit = (source: string, amount: number, roll: number) =>
      headOutcome(amount, false, 'trooper', roll, 'bullet', headImpact({ source, type: 'bullet' }));
    expect(hit('harrow', 60, 0.1)).toBe('hole');
    expect(hit('harrow', 60, 0.2)).toBe('partial');
    expect(hit('harrow', 60, 0.92)).toBe('burst');
    expect(hit('shear', 38, 0.81)).toBe('partial');
    expect(hit('awl', 180, 0.6)).toBe('partial');
    expect(hit('awl', 180, 0.85)).toBe('burst');
    expect(hit('mattock', 300, 0.72)).toBe('burst');
    expect(hit('smg', 25, 0.99)).toBe('hole');
    expect(hit('judge', 60, 0.81)).toBe('hole');
    expect(headOutcome(60, true, 'skitter', 0.6, 'bullet', 'rifle')).toBe('hole');
  });

  it('favours partial destruction over both small wounds and total loss', () => {
    for (const [impact, amount, pellets] of [['rifle', 60, 0], ['heavyRifle', 180, 0], ['buck', 26, 4], ['slug', 300, 0]] as const) {
      const outcomes = Array.from({ length: 1000 }, (_, i) =>
        headOutcome(amount, true, 'trooper', i / 1000, pellets ? 'pellet' : 'bullet', impact, pellets));
      expect(outcomes.filter(o => o === 'partial').length).toBeGreaterThan(550);
      expect(outcomes.filter(o => o === 'burst').length).toBeLessThan(340);
    }
  });

  it('distinguishes a clustered blast, an isolated pellet, darts and shell fragments', () => {
    const hit = (n: number, source = 'shotgun', load?: 'flechette') =>
      headOutcome(22, n >= 2, 'trooper', 0.8, 'pellet', headImpact({ source, type: 'pellet', load }), n);
    expect(hit(1)).toBe('hole');
    expect(hit(2)).toBe('partial');
    expect(hit(4)).toBe('burst');
    expect(hit(4, 'mattock', 'flechette')).toBe('hole');
    expect(hit(4, 'rocket')).toBe('hole');
  });
});
