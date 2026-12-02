/**
 * Capture the Flag ("Asset Recovery"): each team's flag stands at its base. Touch the other team's flag to take it, carry it
 * to your own base, and it scores if your own flag is at home. A carrier who dies drops it where they fell: the other side
 * takes it up again by touching it, its own side sends it home by touching it, and after 20 s on the ground it goes home by
 * itself. First to 3 captures, or the side ahead after 15 minutes.
 *
 * Objective 0 is Team A's flag, objective 1 is Team B's. `contested` on a flag means it is lying on the ground.
 */
import { PVP_SCORE } from '../../src/pvp/balance';
import type { PvpMapLayout, PvpModeId, PvpObjectiveState, PvpTeam } from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import { BaseMode, dist2d, otherTeam, v3, type BotGoal, type ModeHost, type ModeKill, type ModeOptions, type ModePlayer, type V3 } from './types';

export const CTF_CAPTURES_TO_WIN = 3;
export const CTF_TIME_LIMIT_SEC = 900;
export const CTF_WAVE_SEC = 6;
/** Seconds a dropped flag lies before it returns by itself. */
export const CTF_RETURN_SEC = 20;
/** Metres from a flag, or from a base, that count as touching it. */
export const CTF_TOUCH_M = 1.8;
export const CTF_PICKUP_SCORE = 50;
export const CTF_RETURN_SCORE = 50;

export interface Flag {
  team: PvpTeam;
  home: V3;
  pos: V3;
  state: 'home' | 'carried' | 'dropped';
  carrier: number;
  /** The server time a dropped flag goes home. */
  returnAtMs: number;
}

const centre = (spawns: readonly { pos: readonly number[] }[]): V3 => {
  if (spawns.length === 0) return [0, 0, 0];
  const c: V3 = [0, 0, 0];
  for (const s of spawns) { c[0] += s.pos[0]!; c[1] += s.pos[1]!; c[2] += s.pos[2]!; }
  return [c[0] / spawns.length, c[1] / spawns.length, c[2] / spawns.length];
};

const touching = (p: ModePlayer, at: V3): boolean =>
  p.alive && Math.abs(p.pos[1] - at[1]) < 2.6 && dist2d(p.pos, at) <= CTF_TOUCH_M;

export class CtfMode extends BaseMode {
  readonly id: PvpModeId = 'ctf';
  /** Index 0 is Team A's flag, 1 is Team B's. */
  readonly flags: [Flag, Flag];

  constructor(layout: PvpMapLayout, opts: ModeOptions = {}) {
    super(layout, opts, { scoreLimit: CTF_CAPTURES_TO_WIN, timeLimitSec: CTF_TIME_LIMIT_SEC, waveSec: CTF_WAVE_SEC });
    // A map with no flag stands gets them in the middle of each team's spawns.
    const a = layout.flagSpawns ? v3(layout.flagSpawns.a) : centre(layout.spawnsA);
    const b = layout.flagSpawns ? v3(layout.flagSpawns.b) : centre(layout.spawnsB);
    this.flags = [
      { team: 1, home: a, pos: v3(a), state: 'home', carrier: PVP_NO_SLOT, returnAtMs: 0 },
      { team: 2, home: b, pos: v3(b), state: 'home', carrier: PVP_NO_SLOT, returnAtMs: 0 },
    ];
  }

  flagOf(team: PvpTeam): Flag { return this.flags[team === 2 ? 1 : 0]; }

  protected override setup(): void {
    for (const f of this.flags) this.sendHome(f);
  }

  private sendHome(f: Flag): void {
    f.state = 'home';
    f.carrier = PVP_NO_SLOT;
    f.pos = v3(f.home);
    f.returnAtMs = 0;
    this.objectivesDirty = true;
  }

  private drop(f: Flag, at: readonly number[], host: ModeHost): void {
    f.state = 'dropped';
    f.carrier = PVP_NO_SLOT;
    f.pos = v3(at);
    f.returnAtMs = host.timeMs + CTF_RETURN_SEC * 1000;
    this.objectivesDirty = true;
  }

  protected tickLive(_dtMs: number, host: ModeHost): void {
    const players = host.players();
    for (const flag of this.flags) {
      if (flag.state === 'carried') {
        const carrier = players.find(p => p.slot === flag.carrier);
        if (!carrier || !carrier.alive || carrier.team === flag.team || carrier.team === 0) {
          this.drop(flag, carrier ? carrier.pos : flag.pos, host);
          continue;
        }
        flag.pos[0] = carrier.pos[0]; flag.pos[1] = carrier.pos[1]; flag.pos[2] = carrier.pos[2];
        // Home with it, and their own flag is on its stand: a capture.
        const own = this.flagOf(carrier.team);
        if (own.state === 'home' && touching(carrier, own.home)) {
          this.sendHome(flag);
          this.addScore(carrier.team);
          host.award(carrier.slot, 'flag_capture', PVP_SCORE.capture);
          host.announce(`${carrier.team === 1 ? 'COMPLIANT' : 'LIQUIDATORS'} recovered the asset. ${this.scoreA} : ${this.scoreB}`);
          if (this.scoreOf(carrier.team) >= this.scoreLimit) {
            this.endMatch(carrier.team, PVP_NO_SLOT, host);
            return;
          }
        }
        continue;
      }
      if (flag.state === 'dropped' && host.timeMs >= flag.returnAtMs) {
        this.sendHome(flag);
        host.announce(`${flag.team === 1 ? 'COMPLIANT' : 'LIQUIDATORS'} asset returned to base.`);
        continue;
      }
      for (const p of players) {
        if (p.team === 0 || !touching(p, flag.pos)) continue;
        if (p.team === flag.team) {
          if (flag.state !== 'dropped') continue;
          this.sendHome(flag);
          host.award(p.slot, 'flag_return', CTF_RETURN_SCORE);
          break;
        }
        // One flag a player: there is only one enemy flag.
        if (this.isCarrier(p.slot)) continue;
        const fresh = flag.state === 'home';
        flag.state = 'carried';
        flag.carrier = p.slot;
        flag.returnAtMs = 0;
        this.objectivesDirty = true;
        if (fresh) host.award(p.slot, 'flag_pickup', CTF_PICKUP_SCORE);
        host.announce(`${flag.team === 1 ? 'COMPLIANT' : 'LIQUIDATORS'} asset taken.`);
        break;
      }
    }
  }

  override onKill(kill: ModeKill, host: ModeHost): void {
    for (const f of this.flags) if (f.state === 'carried' && f.carrier === kill.victim) this.drop(f, kill.pos, host);
  }

  override onLeave(slot: number, host: ModeHost): void {
    for (const f of this.flags) if (f.state === 'carried' && f.carrier === slot) this.drop(f, f.pos, host);
  }

  protected onTimeUp(host: ModeHost): void {
    this.endMatch(this.leader(), PVP_NO_SLOT, host);
  }

  override isCarrier(slot: number): boolean {
    return this.flags.some(f => f.state === 'carried' && f.carrier === slot);
  }

  override objectives(): PvpObjectiveState[] {
    return this.flags.map((f, i) => ({
      id: i, kind: 'flag', owner: f.team, capturer: f.state === 'carried' ? otherTeam(f.team) : 0, progress: 0,
      contested: f.state === 'dropped', locked: false, carrier: f.state === 'carried' ? f.carrier : PVP_NO_SLOT,
      timerMs: f.state === 'dropped' ? Math.max(0, Math.round(f.returnAtMs - this.nowMs)) : 0, pos: v3(f.pos),
    }));
  }

  /** The server time of the last tick, for a dropped flag's countdown. */
  private nowMs = 0;

  override tick(dtMs: number, host: ModeHost): void {
    this.nowMs = host.timeMs;
    super.tick(dtMs, host);
    // A carried or a falling flag moves every tick: the objective is sent while it does.
    if (this.flags.some(f => f.state !== 'home')) this.objectivesDirty = true;
  }

  /** With the flag: home. Own flag on the ground: fetch it. Otherwise: go and get theirs. */
  override botGoal(player: ModePlayer): BotGoal | null {
    if (player.team === 0) return null;
    const own = this.flagOf(player.team), theirs = this.flagOf(otherTeam(player.team));
    if (this.isCarrier(player.slot)) return { pos: v3(own.home), radius: 1, why: 'score' };
    if (own.state === 'dropped') return { pos: v3(own.pos), radius: 1, why: 'return' };
    if (theirs.state !== 'carried') return { pos: v3(theirs.pos), radius: 1, why: 'take' };
    // A team mate has it: go with them.
    return { pos: v3(theirs.pos), radius: 6, why: 'escort' };
  }
}
