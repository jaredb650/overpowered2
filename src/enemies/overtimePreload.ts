import type { ContractId } from '../contracts/data';
import { cheatsOn } from '../core/cheats';
import type { Ctx } from '../core/contracts';
import { DEV_ASKED } from '../core/devflags';
import { enqueueIdle } from '../core/idleBudget';
import { preloadEliteModels } from './outpost/elite/dress';
import { ELITE_IDS, ELITE_TEAMS } from './outpost/elite/plan';
import { forcedOvertime } from './outpost/overtime/dev';
import { OVERTIME_ARCHETYPES, preloadOvertimeModels } from './outpost/overtime/models';

// The officer and Phalanx can arrive in round 11. Leave the later specialists and bosses until last.
const ORDER = [...new Set(['ot_officer', ...ELITE_TEAMS.phalanx.members, ...ELITE_IDS, ...OVERTIME_ARCHETYPES])];

export function prepareOvertimeModels(ctx: Ctx, contract: ContractId, mission: string | null): void {
  if (!ctx.characters?.load) return;
  if (mission === 'outpost') {
    // The campaign's ejected pilot can use this uniform if outpost_commander fails to load.
    void ctx.characters.load(['ot_officer']).catch(err => console.warn('[outpost] officer model did not load', err));
  }
  if (contract !== 'proving_ground' && (contract !== 'outpost' || mission)) return;

  // Before the lobby has synced, a guest may be joining a fight already in Overtime. Keep the
  // original non-blocking head start for these replicas and for immediate spawns in the Lab.
  const coop = ctx.coop;
  const joining = coop && !coop.hosting && (!coop.lobby?.match || !coop.lobby.you || coop.lobby.live);
  if (contract === 'proving_ground' || DEV_ASKED || cheatsOn() || forcedOvertime() || joining) {
    void preloadOvertimeModels(ctx);
    void preloadEliteModels(ctx);
    return;
  }

  // CharacterLibrary uploads atlases as downloads complete. Keep only one body in flight, and
  // check again at each idle callback in case a menu closed or the player skipped the break.
  const queue = [...ORDER];
  let pending = false;
  const schedule = () => {
    if (pending || !queue.length) return;
    pending = true;
    enqueueIdle(() => {
      pending = false;
      if (ctx.pvp?.active) return;
      const state = ctx.game?.state;
      // Leave the last three countdown ticks (including a direct start's entire countdown) clear.
      const between = state === 'playing' && ctx.waves.phase === 'intermission' && ctx.waves.nextWaveIn > 3;
      if (!between && state !== 'menu' && !(state === 'paused' && !ctx.coop)) return;
      while (queue.length && ctx.characters.has?.(queue[0]!)) queue.shift();
      const id = queue.shift();
      if (!id) return;
      pending = true;
      void ctx.characters.load([id]).catch(err => {
        console.warn('[overtime] model did not load', id, err);
        // The library evicts failed loads. Give it another chance in the long round-11 break.
        ctx.events.once('overtime:entered', () => { queue.unshift(id); schedule(); });
      }).then(() => {
        pending = false;
        schedule();
      });
    }, 'high');
  };
  ctx.events.on('game:state', schedule);
  ctx.events.on('wave:clear', schedule);
  ctx.events.on('overtime:entered', schedule);
}
