/**
 * Team Deathmatch ("Dispute Resolution"): Team A against Team B. A kill of the other side is a point. First to 75, or the
 * side ahead after 10 minutes. Three seconds dead, then back in.
 */
import type { PvpMapLayout, PvpModeId, PvpTeam } from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import { BaseMode, type BotGoal, type ModeHost, type ModeKill, type ModeOptions, type ModePlayer } from './types';

export const TDM_SCORE_LIMIT = 75;
export const TDM_TIME_LIMIT_SEC = 600;

export class TdmMode extends BaseMode {
  readonly id: PvpModeId = 'tdm';

  constructor(layout: PvpMapLayout, opts: ModeOptions = {}) {
    super(layout, opts, { scoreLimit: TDM_SCORE_LIMIT, timeLimitSec: TDM_TIME_LIMIT_SEC });
  }

  protected tickLive(): void {}

  override onKill(kill: ModeKill, host: ModeHost): void {
    if (this.phase !== 'live') return;
    // A kill of your own side, of yourself, or by the world is nobody's point.
    if (kill.killer === PVP_NO_SLOT || kill.killer === kill.victim || kill.killerTeam === kill.victimTeam || kill.killerTeam === 0) return;
    this.addScore(kill.killerTeam);
    if (this.scoreOf(kill.killerTeam) >= this.scoreLimit) this.endMatch(kill.killerTeam, PVP_NO_SLOT, host);
  }

  protected onTimeUp(host: ModeHost): void {
    this.endMatch(this.leader(), PVP_NO_SLOT, host);
  }

  /** Nothing to hold: a bot goes looking for the other side's spawn. */
  override botGoal(player: ModePlayer, host: ModeHost): BotGoal | null {
    const theirs: PvpTeam = player.team === 1 ? 2 : 1;
    const spawns = theirs === 1 ? this.layout.spawnsA : this.layout.spawnsB;
    if (spawns.length === 0) return null;
    const s = spawns[Math.floor(host.random() * spawns.length) % spawns.length]!;
    return { pos: [s.pos[0], s.pos[1], s.pos[2]], radius: 6, why: 'hunt' };
  }
}
