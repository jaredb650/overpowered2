/**
 * 5-Point Push ("Hostile Takeover"): five control points in a chain, A - B - C - D - E, Team A's home at one end and Team
 * B's at the other. Only the front line is open: a team may take just the first point along the chain that it does not
 * hold, and only while it holds every point behind it. More players on a point take it faster (up to 3 times); both teams
 * on it and the bar stops. Each capture puts time on the clock. Hold all five to win the round; best of three.
 */
import { PVP_SCORE } from '../../src/pvp/balance';
import type { PvpMapLayout, PvpModeId, PvpObjectiveState, PvpTeam } from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import {
  BaseMode, CapturePoint, capturePoints, otherTeam, v3, type BotGoal, type ModeHost, type ModeOptions, type ModePlayer,
} from './types';

export const CP5_ROUNDS_TO_WIN = 2;
export const CP5_ROUND_TIME_SEC = 600;
/** Seconds a capture adds to the round. */
export const CP5_CAPTURE_BONUS_SEC = 60;
export const CP5_WAVE_SEC = 6;

/** The five points of a layout's chain, from Team A's home to Team B's. Fewer than two: the map has no such mode. */
export function cp5Chain(layout: PvpMapLayout): CapturePoint[] {
  const all = capturePoints(layout);
  const named = (layout as { cp5?: readonly string[] }).cp5;
  if (named && named.length >= 2) {
    const chain = named.map(id => all.find(p => p.id === id)).filter((p): p is CapturePoint => !!p);
    if (chain.length >= 2) return chain;
  }
  return all.filter(p => p.def.order !== undefined).sort((x, y) => x.def.order! - y.def.order!).slice(0, 5);
}

export class Cp5Mode extends BaseMode {
  readonly id: PvpModeId = 'cp5';
  readonly chain: CapturePoint[];

  constructor(layout: PvpMapLayout, opts: ModeOptions = {}) {
    super(layout, opts, { scoreLimit: CP5_ROUNDS_TO_WIN, timeLimitSec: CP5_ROUND_TIME_SEC, waveSec: CP5_WAVE_SEC });
    this.chain = cp5Chain(layout);
  }

  protected override setup(): void {
    this.resetPoints();
  }

  protected override onRoundStart(): void {
    this.resetPoints();
  }

  /** Each point back to who the layout gives it to; the two ends are always the teams' homes. */
  private resetPoints(): void {
    const last = this.chain.length - 1;
    this.chain.forEach((p, i) => p.reset(i === 0 ? 1 : i === last ? 2 : p.def.initialOwner));
    this.relock();
    this.objectivesDirty = true;
  }

  /**
   * May `team` take the point at `i`? Only the front line: the point is not theirs, and every point between it and
   * their own home is.
   */
  mayCapture(i: number, team: PvpTeam): boolean {
    const point = this.chain[i];
    if (!point || point.owner === team || team === 0) return false;
    if (team === 1) {
      for (let k = 0; k < i; k++) if (this.chain[k]!.owner !== 1) return false;
    } else {
      for (let k = this.chain.length - 1; k > i; k--) if (this.chain[k]!.owner !== 2) return false;
    }
    return true;
  }

  private relock(): void {
    this.chain.forEach((p, i) => { p.locked = !this.mayCapture(i, 1) && !this.mayCapture(i, 2); });
  }

  protected tickLive(dtMs: number, host: ModeHost): void {
    const players = host.players();
    const dt = dtMs / 1000;
    for (let i = 0; i < this.chain.length; i++) {
      const point = this.chain[i]!;
      const before = point.progress, wasContested = point.contested;
      const taker = point.step(dt, players, team => this.mayCapture(i, team));
      if (point.progress !== before || point.contested !== wasContested) this.objectivesDirty = true;
      if (taker === 0) continue;
      for (const slot of point.present[taker]) host.award(slot, 'capture', PVP_SCORE.capture);
      this.timeLeftMs = Math.min(this.timeLimitMs, this.timeLeftMs + CP5_CAPTURE_BONUS_SEC * 1000);
      host.announce(`${point.def.name} taken by ${taker === 1 ? 'COMPLIANT' : 'LIQUIDATORS'}. ${CP5_CAPTURE_BONUS_SEC} seconds added.`);
      this.relock();
      this.objectivesDirty = true;
      if (this.chain.every(p => p.owner === taker)) {
        this.win(taker, host);
        return;
      }
    }
  }

  private win(team: PvpTeam, host: ModeHost): void {
    this.addScore(team);
    if (team !== 0 && this.scoreOf(team) >= this.scoreLimit) this.endMatch(team, PVP_NO_SLOT, host);
    // A run of drawn rounds must end somewhere: after twice the rounds a win takes, whoever is ahead has it.
    else if (this.round >= this.scoreLimit * 2 + 1) this.endMatch(this.leader(), PVP_NO_SLOT, host);
    else this.endRound(team, host);
  }

  /** The clock stops at zero while a bar is on a point. */
  protected override overtime(): boolean {
    return this.chain.some(p => p.progress > 0 || p.contested);
  }

  protected onTimeUp(host: ModeHost): void {
    const a = this.chain.filter(p => p.owner === 1).length, b = this.chain.filter(p => p.owner === 2).length;
    this.win(a > b ? 1 : b > a ? 2 : 0, host);
  }

  override pointOwner(id: string): PvpTeam | null {
    return this.chain.find(p => p.id === id)?.owner ?? null;
  }

  override objectives(): PvpObjectiveState[] {
    return this.chain.map(p => p.state());
  }

  /** The point the team may take; failing that, the point of theirs the other team may. */
  override botGoal(player: ModePlayer): BotGoal | null {
    const attack = this.chain.find((_, i) => this.mayCapture(i, player.team));
    const defend = this.chain.find((p, i) => p.owner === player.team && this.mayCapture(i, otherTeam(player.team)));
    // Odd slots hold what is theirs, even slots push: a team of bots does both.
    const pick = (player.slot % 3 === 0 ? defend ?? attack : attack ?? defend);
    return pick ? { pos: v3(pick.def.pos), radius: pick.def.radius * 0.6, why: pick === attack ? 'capture' : 'defend' } : null;
  }
}
