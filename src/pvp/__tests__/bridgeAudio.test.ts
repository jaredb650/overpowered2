/**
 * ARBITRATION (PVP): the match's sounds on the game's own cues (src/pvp/bridge.ts `PVP_AUDIO`). Every `pvp.*` id the session,
 * the pads and the streaks can ask for has a row, and every row has a cue this build's catalog really holds: a match never
 * asks the engine for a sound it does not have, and never plays nothing where it meant to play something.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lookup } from '../../audio/catalog';
import { PVP_AUDIO } from '../bridge';
import { PVP_CAPSULES } from '../balance';

const read = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

describe('PVP sounds', () => {
  it('has a row, and a cue that exists, for every sound a match asks for', () => {
    const asked = new Set<string>();
    for (const file of ['client.ts', 'streaks.ts', 'pickups.ts', 'vehicles.ts', 'hud.ts', 'hitboxes.ts']) {
      for (const m of read(file).matchAll(/'(pvp\.[a-z0-9.]+)'/g)) asked.add(m[1]!);
    }
    // The capsule's own sound is made from its kind (client.ts: `pvp.pickup.${kind}`).
    for (const kind of Object.keys(PVP_CAPSULES)) asked.add(`pvp.pickup.${kind}`);
    expect(asked.size).toBeGreaterThan(25);
    const noRow = [...asked].filter(id => !PVP_AUDIO[id]).sort();
    expect(noRow, 'a pvp.* sound with no row in PVP_AUDIO').toEqual([]);
    const silent = Object.entries(PVP_AUDIO).filter(([, cues]) => !cues.some(c => lookup(c) !== undefined)).map(([id]) => id).sort();
    expect(silent, 'a row none of whose cues is in the catalog').toEqual([]);
  });
});
