import { describe, expect, it } from 'vitest';
import { OUTPOST } from '../missions/outpost';
import { missionWithCustomLoadout } from '../starter';
import { outpostWarmup } from './warmup';

describe('Outpost loading', () => {
  it('includes the pilot, reinforcements and optional racks, without the rest of the enemy cast', () => {
    const plan = outpostWarmup(OUTPOST);
    expect(plan.characters).toEqual(new Set(['trooper', 'brute', 'gunner', 'rocketeer', 'riot', 'sniper', 'warden', 'outpost_commander']));
    expect(plan.weapons).toEqual(new Set(['sword', 'smg', 'sprig', 'shotgun', 'rocket', 'autocannon', 'judge', 'kiln']));
  });

  it('uses the deployed replay kit and retains later pickups', () => {
    const replay = missionWithCustomLoadout(OUTPOST, [{ weapon: 'harrow', mods: [] }]);
    const plan = outpostWarmup(replay);
    expect(plan.weapons.has('harrow')).toBe(true);
    expect(plan.weapons.has('smg')).toBe(false);
    expect(plan.weapons.has('rocket')).toBe(true);
  });
});
