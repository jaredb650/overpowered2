/**
 * Free-For-All ("Open Contract"): every contractor for themselves. Everybody is on team 0, which is hostile to everyone.
 * First to 30 kills, or the leader after 8 minutes. `scoreA` is the leader's kills and `scoreB` the runner-up's.
 */
import type { PvpMapLayout, PvpModeId, SpawnPoint, PvpTeam } from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import { BaseMode, type BotGoal, type ModeHost, type ModeKill, type ModeOptions, type ModePlayer } from './types';

export const FFA_SCORE_LIMIT = 30;
export const FFA_TIME_LIMIT_SEC = 480;

export class FfaMode extends BaseMode {
  readonly id: PvpModeId = 'ffa';
  override readonly ffa = true;
  /** Kills this match, by slot. */
  readonly kills = new Map<number, number>();

  constructor(layout: PvpMapLayout, opts: ModeOptions = {}) {
    super(layout, opts, { scoreLimit: FFA_SCORE_LIMIT, timeLimitSec: FFA_TIME_LIMIT_SEC });
  }

  protected override setup(): void {
    this.kills.clear();
  }

  protected tickLive(): void {}

  override onKill(kill: ModeKill, host: ModeHost): void {
    if (this.phase !== 'live') return;
    if (kill.killer === PVP_NO_SLOT || kill.killer === kill.victim) return;
    const n = (this.kills.get(kill.killer) ?? 0) + 1;
    this.kills.set(kill.killer, n);
    this.rank();
    if (n >= this.scoreLimit) this.endMatch(0, kill.killer, host);
  }

  override onLeave(slot: number): void {
    this.kills.delete(slot);
    this.rank();
  }

  /** The leader's and the runner-up's kills, and who the leader is. Returns the leader's slot, or `PVP_NO_SLOT` on a tie at the top. */
  private rank(): number {
    let best = PVP_NO_SLOT, first = 0, second = 0, tied = false;
    for (const [slot, n] of this.kills) {
      if (n > first) { second = first; first = n; best = slot; tied = false; }
      else if (n === first) { tied = true; second = n; }
      else if (n > second) second = n;
    }
    this.scoreA = first;
    this.scoreB = second;
    return tied || first === 0 ? PVP_NO_SLOT : best;
  }

  protected onTimeUp(host: ModeHost): void {
    this.endMatch(0, this.rank(), host);
  }

  override spawnPoints(_team: PvpTeam): readonly SpawnPoint[] {
    const l = this.layout;
    return l.spawnsFfa.length > 0 ? l.spawnsFfa : [...l.spawnsA, ...l.spawnsB];
  }

  override botGoal(_player: ModePlayer, host: ModeHost): BotGoal | null {
    const spawns = this.spawnPoints(0);
    if (spawns.length === 0) return null;
    const s = spawns[Math.floor(host.random() * spawns.length) % spawns.length]!;
    return { pos: [s.pos[0], s.pos[1], s.pos[2]], radius: 5, why: 'roam' };
  }
}
