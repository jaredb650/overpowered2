/**
 * Thermal Brain Chip Removal & Migration Verification (docs/proposals/implants-v2.md).
 * The Thermal brain chip was cut in Implants v2; legacy saves/missions migrate 'thermal' -> 'tag'.
 * Vehicle/AC-130/Frame `GRADES.thermal` and the Frame Sensor Cockpit `THERMAL` highlight palette remain intact.
 */
import { describe, expect, it } from 'vitest';
import { cleanKit } from '../net/kit';
import { GRADES } from '../render/post/grades';
import { CHIPS, CHIP_ORDER, ChipRack, THERMAL, migrateChipId } from './chips';

describe('Thermal brain chip cut & migration', () => {
  it('removes thermal from the player brain chip catalog and migrates legacy ids to tag', () => {
    expect((CHIP_ORDER as readonly string[]).includes('thermal')).toBe(false);
    expect(Object.hasOwn(CHIPS, 'thermal')).toBe(false);
    expect(migrateChipId('thermal')).toBe('tag');
    expect(migrateChipId('tag')).toBe('tag');
    expect(migrateChipId('bogus')).toBeNull();
  });

  it('migrates legacy thermal entries in ChipRack and co-op Kit payloads to tag', () => {
    const rack = new ChipRack();
    rack.grant('thermal' as never);
    expect(rack.owned.has('tag')).toBe(true);
    rack.fit('thermal' as never, true);
    expect(rack.fitted).toContain('tag');

    const kit = cleanKit({
      guns: [{ weapon: 'smg', mods: [], fitted: [], mag: 10, reserve: 30 }],
      current: 'smg',
      grenades: 1,
      stims: 1,
      implants: ['bloodthirst'],
      implantsFitted: ['bloodthirst'],
      implantSlots: 2,
      chips: ['sonar', 'thermal'],
      chipsFitted: ['thermal'],
      chipSlots: 2,
      callIns: [],
      combo: 0,
      headshots: 0,
    })!;
    expect(kit.chips).toEqual(['sonar', 'tag']);
    expect(kit.chipsFitted).toEqual(['tag']);
  });

  it('preserves AC-130 / vehicle GRADES.thermal and Frame Sensor Cockpit THERMAL highlight palette', () => {
    expect(GRADES.thermal).toBeDefined();
    expect(THERMAL.enemyColor).toBe('#ffffff');
    expect(THERMAL.visibleFill).toBeGreaterThan(0);
  });
});
