/** Maker Sets & Cross-Item Synergies (src/progression/synergies.ts). */
import { describe, expect, it } from 'vitest';
import { CHIPS, CHIP_ORDER } from '../contracts/chips';
import { IMPLANTS, IMPLANT_ORDER, MAKER_ORDER, type ImplantId } from './implants';
import { SYNERGIES, activeMakerSets, activeSynergies, hasMaker2, hasMaker3, hasSynergy, makerCount } from './synergies';

describe('Maker Sets', () => {
  it('every Maker has at least 3 catalog items across Streaks, Hardware, and Brain Chips', () => {
    for (const m of MAKER_ORDER) {
      const imps = IMPLANT_ORDER.filter(id => IMPLANTS[id].maker === m);
      const chips = CHIP_ORDER.filter(id => CHIPS[id].maker === m);
      expect(imps.length + chips.length, m).toBeGreaterThanOrEqual(3);
    }
  });

  it('counts fitted pieces across Streaks, Hardware, and Brain Chips for 2pc and 3pc bonuses', () => {
    const fittedImplants: ImplantId[] = ['skyfall', 'jumpJet'];
    expect(makerCount('aetherlift', fittedImplants, [])).toBe(2);
    expect(hasMaker2('aetherlift', fittedImplants, [])).toBe(true);
    expect(hasMaker3('aetherlift', fittedImplants, [])).toBe(false);
    expect(hasMaker3('aetherlift', fittedImplants, ['strafingRun'])).toBe(true);

    const sets = activeMakerSets(fittedImplants, ['strafingRun', 'sonar']);
    const aether = sets.find(s => s.maker.id === 'aetherlift');
    expect(aether).toMatchObject({ count: 3, twoPiece: true, threePiece: true });
  });

  it('Off-Label hardware contributes zero Maker Set points', () => {
    const off: ImplantId[] = ['glassJaw', 'bleeder', 'heavyFrame'];
    expect(activeMakerSets(off, [])).toEqual([]);
  });
});

describe('Cross-Item Synergies', () => {
  it('activates named synergies when their exact items are fitted', () => {
    expect(Object.keys(SYNERGIES)).toHaveLength(13);
    expect(hasSynergy('flashFreeze', new Set(['springHeels', 'coldFront']), [])).toBe(true);
    expect(hasSynergy('revolvingCredit', new Set(['salvageCoil', 'repoMan']), [])).toBe(true);
    expect(hasSynergy('hotSwap', new Set(['dashLoader', 'switchback']), [])).toBe(true);
    expect(hasSynergy('hotSwap', new Set(['dashLoader']), [])).toBe(false);
    expect(hasSynergy('volatileDecoy', new Set(['blastBoots']), ['decoy'])).toBe(true);
    expect(hasSynergy('volatileDecoy', new Set(['blastLining']), ['decoy'])).toBe(true);
    expect(hasSynergy('volatileDecoy', new Set(['jumpJet']), ['decoy'])).toBe(false);
    expect(hasSynergy('arterialHarvest', new Set(['butcher']), ['bloodhound'])).toBe(true);
    expect(hasSynergy('arterialHarvest', new Set(['frenzy']), ['bloodhound'])).toBe(true);
    expect(hasSynergy('chainCookOff', new Set(['chainReaction']), ['cookOff'])).toBe(true);
    expect(hasSynergy('massDefection', new Set(['voiceBox']), ['dread'])).toBe(true);
    expect(hasSynergy('ghostLoop', new Set(['unseen']), ['phase'])).toBe(true);
    expect(hasSynergy('warpMomentum', new Set(['momentum']), ['blink'])).toBe(true);
    expect(hasSynergy('aerialRefuel', new Set(['diveBomber', 'jumpJet']), [])).toBe(true);
    expect(hasSynergy('tacticalNet', new Set(), ['uplink', 'tag'])).toBe(true);

    const active = activeSynergies(new Set(['butcher', 'chainReaction']), ['bloodhound', 'cookOff', 'scramble']);
    expect(active.map(s => s.id).sort()).toEqual(['arterialHarvest', 'chainCookOff', 'scrambledTagged', 'taggedBounty']);
  });
});
