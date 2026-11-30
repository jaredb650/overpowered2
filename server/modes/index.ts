/**
 * The eight ARBITRATION modes, and the one place that makes one from its id (docs/proposals/pvp.md section 6).
 *
 *   const mode = createMode('conquest', layout, config);
 *   mode.start(host);  mode.tick(dtMs, host);
 */
import type { PvpMapLayout, PvpModeId } from '../../src/pvp/types';
import { AttackDefendMode } from './attackDefend';
import { ConquestMode } from './conquest';
import { Cp5Mode } from './cp5';
import { CtfMode } from './ctf';
import { DemolishMode } from './demolish';
import { FfaMode } from './ffa';
import { KothMode } from './koth';
import { TdmMode } from './tdm';
import type { ModeOptions, PvpModeRules } from './types';

export const PVP_MODE_IDS: readonly PvpModeId[] = ['tdm', 'ffa', 'cp5', 'attack_defend', 'conquest', 'koth', 'ctf', 'demolish'];

/** What a player reads for each mode. */
export const PVP_MODE_NAMES: Readonly<Record<PvpModeId, string>> = {
  tdm: 'Dispute Resolution', ffa: 'Open Contract', cp5: 'Hostile Takeover', attack_defend: 'Foreclosure',
  conquest: 'Total Liquidation', koth: 'Priority Claim', ctf: 'Asset Recovery', demolish: 'Summary Judgment',
};

export const isPvpMode = (id: unknown): id is PvpModeId => typeof id === 'string' && (PVP_MODE_IDS as readonly string[]).includes(id);

/** The mode's options out of a server config (`modeOptions`), or the options themselves. */
function optionsOf(config: ModeOptions | { modeOptions?: ModeOptions } | undefined): ModeOptions {
  if (!config) return {};
  const nested = (config as { modeOptions?: ModeOptions }).modeOptions;
  return nested && typeof nested === 'object' ? nested : (config as ModeOptions);
}

/**
 * A mode of this id on this map. A mode that needs something the map has none of (control points for 5-CP) still starts:
 * it has nothing to capture and runs out its clock, which is what an operator who forced the pairing asked for.
 */
export function createMode(modeId: PvpModeId, layout: PvpMapLayout, config?: ModeOptions | { modeOptions?: ModeOptions }): PvpModeRules {
  const opts = optionsOf(config);
  switch (modeId) {
    case 'tdm': return new TdmMode(layout, opts);
    case 'ffa': return new FfaMode(layout, opts);
    case 'cp5': return new Cp5Mode(layout, opts);
    case 'attack_defend': return new AttackDefendMode(layout, opts);
    case 'conquest': return new ConquestMode(layout, opts);
    case 'koth': return new KothMode(layout, opts);
    case 'ctf': return new CtfMode(layout, opts);
    case 'demolish': return new DemolishMode(layout, opts);
    default: throw new RangeError(`createMode: '${String(modeId)}' is not a mode`);
  }
}

/** Can this map hold this mode at all? The reason it cannot, or null. */
export function modeFits(modeId: PvpModeId, layout: PvpMapLayout): string | null {
  const points = layout.controlPoints?.length ?? 0;
  switch (modeId) {
    case 'cp5': return points >= 2 ? null : 'the map has no chain of control points';
    case 'attack_defend': return points >= 1 ? null : 'the map has no sectors to take';
    case 'conquest': return points >= 2 && (layout.latticeEdges?.length ?? 0) >= 1 ? null : 'the map has no lattice of facilities';
    case 'koth': return points >= 1 ? null : 'the map has no hill';
    case 'demolish': return (layout.bombSites?.length ?? 0) >= 1 || points >= 2 ? null : 'the map has no bomb sites';
    default: return null;
  }
}

export { AttackDefendMode, ConquestMode, Cp5Mode, CtfMode, DemolishMode, FfaMode, KothMode, TdmMode };
export type { ModeOptions, PvpModeRules } from './types';
