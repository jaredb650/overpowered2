import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { GameHost } from '../host';
import type { Mission } from '../types';
import { createInitialSumpChainState } from './chain';
import { SUMP_HANDOFF_CURTAINS, readDescent } from './curtain';
import { missionWithCarriedGuns } from './kit';
import { sumpDeepMission } from './missions/deep';
import { sumpKettleMission } from './missions/kettle';

const chain = (over: Parameters<typeof createInitialSumpChainState>[0]) => createInitialSumpChainState(over);

describe('going down a level', () => {
  it('wears the curtain only on the page load a handoff caused', () => {
    const stored = JSON.stringify(chain({ partIndex: 1, bailiffsAlive: 8, kills: 40, limbsSevered: 9 }));
    expect(readDescent('?contract=sump_works&deploy=1', stored)).toEqual({
      copy: SUMP_HANDOFF_CURTAINS[1], part: 1, ledger: { bailiffsAlive: 8, kills: 40, limbsSevered: 9 },
    });
    expect(readDescent('?contract=sump_works', stored)).toBeNull();
    expect(readDescent('?contract=sump_deep&deploy=1', stored)).toBeNull();
    expect(readDescent('?contract=sump&deploy=1', JSON.stringify(chain({ partIndex: 0 })))).toBeNull();
    expect(readDescent('?contract=foreclosure&deploy=1', stored)).toBeNull();
    expect(readDescent('?contract=sump_works&deploy=1', null)).toBeNull();
    expect(readDescent('?contract=sump_works&deploy=1', '{broken')).toBeNull();
  });

  it('completes the mission at its end, never at a handoff', () => {
    const emit = vi.fn();
    const end = (carriesOn: (() => boolean) | null, coop: unknown = null): void => {
      GameHost.prototype.finished.call({ ctx: { events: { emit }, coop } as unknown as Ctx, carriesOn } as unknown as GameHost);
    };
    end(() => true);
    expect(emit).not.toHaveBeenCalled();
    end(() => false);
    end(null);
    end(() => true, { world: {} });
    expect(emit).toHaveBeenCalledTimes(3);
  });

  const kits = (m: Mission) => [m.loadout, ...m.beats.flatMap(b => b.checkpoint ? [b.checkpoint.loadout] : [])];

  it('brings the player\'s own guns down, over a minimum for the boss', () => {
    const light = missionWithCarriedGuns(sumpKettleMission, chain({ partIndex: 3, weaponIds: ['harrow', 'smg', 'lance'] }));
    for (const kit of kits(light)) {
      expect([...kit.weapons].sort()).toEqual(['buzzsaw', 'harrow', 'lance', 'rocket', 'shotgun', 'smg', 'sword']);
    }
    // The Kiln on Deep's own checkpoints is what its rack hands over, whatever came down the lift.
    const deep = missionWithCarriedGuns(sumpDeepMission, chain({ partIndex: 2, weaponIds: ['harrow'] }));
    expect(deep.loadout.weapons).not.toContain('stakegun');
    expect(deep.beats.at(-1)!.checkpoint!.loadout.weapons).toContain('kiln');
  });

  it('leaves a map launched on its own as authored', () => {
    expect(missionWithCarriedGuns(sumpKettleMission, null)).toBe(sumpKettleMission);
    expect(missionWithCarriedGuns(sumpKettleMission, chain({ partIndex: 1, weaponIds: ['harrow'] }))).toBe(sumpKettleMission);
    expect(missionWithCarriedGuns(sumpKettleMission, chain({ partIndex: 3 }))).toBe(sumpKettleMission);
  });
});
