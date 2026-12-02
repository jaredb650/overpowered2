/**
 * ARBITRATION (PVP) mode rules: the one interface every game mode fills in, what a mode may ask of the server (`ModeHost`),
 * and the two pieces every mode shares: the match clock (`BaseMode`) and a capture zone (`CapturePoint`).
 *
 * A mode never touches a socket, the physics or a player's health. It reads where the players are and which buttons they
 * hold, keeps the score and the objectives, and tells the host what to do in a few words (award, announce, respawn everyone,
 * explode). That is what lets `server/__tests__/modes.test.ts` run every mode on a fake host, tick by tick, with no server.
 *
 * Time here is the server's simulation time in milliseconds. Nothing in a mode slows it: PVP has no slow motion.
 */
import type {
  ControlPointDef, PvpDamageSourceId, PvpFacilityKind, PvpMapLayout, PvpMatchPhase, PvpModeId, PvpObjectiveState, PvpStreakId,
  PvpTeam, SpawnPoint,
} from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import { PVP_VITALS } from '../../src/pvp/balance';

/** Metres, the map's axes (y up). Mutable: the server writes positions in place. */
export type V3 = [number, number, number];

/** What a mode sees of a player. The server's own player record fits it as it is. */
export interface ModePlayer {
  readonly slot: number;
  /** 0 in free-for-all: everybody's enemy. */
  team: PvpTeam;
  readonly alive: boolean;
  readonly bot: boolean;
  /** The floor under the player's feet: x, y, z. */
  readonly pos: readonly number[];
  /** `PVP_BUTTON` bits held this tick. */
  readonly buttons: number;
  /** The vehicle the player is in, or -1. A player in a vehicle captures nothing. */
  readonly vehicleSlot: number;
}

export type ModeAwardKind = 'capture' | 'defend' | 'hill' | 'flag_pickup' | 'flag_capture' | 'flag_return' | 'plant' | 'defuse';

/** What a mode may ask of the server. */
export interface ModeHost {
  /** The server's simulation clock, milliseconds. */
  readonly timeMs: number;
  /** Every seated player (no spectators), in slot order. */
  players(): readonly ModePlayer[];
  /** Objective points for one player: the scoreboard's OBJ column and the streak score. */
  award(slot: number, kind: ModeAwardKind, points: number): void;
  /** One line from the Council to everyone, or to one team. */
  announce(text: string, team?: PvpTeam): void;
  /** A new round: every seated player back at a spawn, alive, with a fresh loadout. */
  respawnAll(): void;
  /** A blast the mode sets off (the bomb). The server works out who it hurts. */
  explode(pos: V3, radius: number, damage: number, source: PvpDamageSourceId, attackerSlot: number): void;
  /** 0..1. A test hands in a seeded one. */
  random(): number;
}

export interface ModeKill {
  /** `PVP_NO_SLOT`: the world. */
  killer: number;
  victim: number;
  killerTeam: PvpTeam;
  victimTeam: PvpTeam;
  source: PvpDamageSourceId;
  headshot: boolean;
  pos: V3;
}

/** What a server operator may change about a mode. Unset takes the mode's own number. */
export interface ModeOptions {
  scoreLimit?: number;
  timeLimitSec?: number;
  /** Seconds before the first round goes live. 0: at once. */
  warmupSec?: number;
  /** Seconds between rounds. */
  roundEndSec?: number;
  halftimeSec?: number;
  /** Conquest: tickets a team starts with. */
  tickets?: number;
  /** King of the Hill: move the hill round every control point of the map. */
  kothRotate?: boolean;
  /** Seconds a hill stays before it moves, when it rotates. */
  kothRotateSec?: number;
}

/** Where a bot should go, and whether it should hold [E] when it gets there. */
export interface BotGoal {
  pos: V3;
  radius: number;
  use?: boolean;
  why: string;
}

export interface PvpModeRules {
  readonly id: PvpModeId;
  /** Free-for-all: no teams, every player hostile to every other. */
  readonly ffa: boolean;
  phase: PvpMatchPhase;
  round: number;
  scoreA: number;
  scoreB: number;
  scoreLimit: number;
  timeLeftMs: number;
  /** The team that won, at 'round_end' and 'postmatch'. 0: nobody yet, or a draw. */
  winner: PvpTeam;
  /** Free-for-all's winner, or `PVP_NO_SLOT`. */
  winnerSlot: number;
  /** Set when an objective changed: the server sends OBJECTIVE_STATE and clears it. */
  objectivesDirty: boolean;

  start(host: ModeHost): void;
  tick(dtMs: number, host: ModeHost): void;
  onKill(kill: ModeKill, host: ModeHost): void;
  onLeave(slot: number, host: ModeHost): void;

  /** May this dead player come back now? False in a round with one life. */
  canRespawn(player: ModePlayer): boolean;
  /** Milliseconds a player who died at `nowMs` waits. Wave modes round it up to the team's next wave. */
  respawnDelayMs(player: ModePlayer, nowMs: number): number;
  /** Where this team may spawn now: its base, and any forward spawn whose point it holds. */
  spawnPoints(team: PvpTeam): readonly SpawnPoint[];
  /** Is anyone to be hurt just now? False between rounds and after the match. */
  damageEnabled(): boolean;
  objectives(): PvpObjectiveState[];

  /** Who holds a control point, by its id. Null: this mode does not rule the points, so nothing is locked behind one. */
  pointOwner(id: string): PvpTeam | null;
  /** Conquest: does the team hold a facility of this kind? True where the map has none of the kind. */
  facilityHeld(team: PvpTeam, kind: PvpFacilityKind): boolean;
  /** Armor on top of the spawn armor (a Motor Pool). */
  spawnArmorBonus(team: PvpTeam): number;
  /** What the team's streak score is multiplied by (an Uplink). */
  streakScoreMult(team: PvpTeam): number;
  /** Seconds between a held Uplink's radar sweeps for the team. 0: none. */
  reconPulseSec(team: PvpTeam): number;
  allowsStreak(id: PvpStreakId): boolean;
  /** The flag or the bomb is on this player. */
  isCarrier(slot: number): boolean;
  botGoal(player: ModePlayer, host: ModeHost): BotGoal | null;
  /** Ends the match now with this winner: the Tactical Nuke. */
  forceEnd(winner: PvpTeam, winnerSlot: number, host: ModeHost): void;
}

// ---------------------------------------------------------------------------------------------
// Small arithmetic every mode uses
// ---------------------------------------------------------------------------------------------

export const dist2d = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!);
export const dist3d = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
export const otherTeam = (team: PvpTeam): PvpTeam => (team === 1 ? 2 : team === 2 ? 1 : 0);
export const v3 = (p: readonly number[]): V3 => [p[0]!, p[1]!, p[2]!];

/** How much faster n players capture than one: 1, 1.5, 1.83, 2.08 and so on (1 + 1/2 + 1/3 ...), never more than 3 times. */
export function captureMult(n: number): number {
  let m = 0;
  for (let k = 1; k <= n; k++) m += 1 / k;
  return Math.min(3, m);
}

/** A point of ground a team takes by standing on it: 5-CP, Attack / Defend, Conquest and the hill all use it. */
export class CapturePoint {
  owner: PvpTeam;
  /** The team whose bar is on the point. */
  capturer: PvpTeam = 0;
  /** 0..1. */
  progress = 0;
  contested = false;
  /** Nobody may capture it just now (the chain, the stage or the lattice says so). */
  locked = false;
  /** Players of each team standing on it, as of the last `step`. */
  readonly present: [number[], number[], number[]] = [[], [], []];

  constructor(readonly def: ControlPointDef, readonly index: number) {
    this.owner = def.initialOwner;
  }

  get id(): string { return this.def.id; }

  reset(owner: PvpTeam = this.def.initialOwner): void {
    this.owner = owner;
    this.capturer = 0;
    this.progress = 0;
    this.contested = false;
  }

  /** On foot, alive, inside the radius, and between a little under the point and its height above it. */
  holds(p: ModePlayer): boolean {
    if (!p.alive || p.vehicleSlot >= 0 || p.team === 0) return false;
    const d = this.def;
    const below = (d as { depth?: number }).depth ?? 1.5;
    if (p.pos[1] < d.pos[1] - below || p.pos[1] > d.pos[1] + (d.height ?? 4)) return false;
    return dist2d(p.pos, d.pos) <= d.radius;
  }

  /**
   * One tick. `mayCapture(team)` is the mode's lock. Returns the team that took the point this tick, or 0.
   * Both teams on it: nothing moves. One team on it that may take it: its bar fills, faster with more players, after first
   * wearing down the other team's bar. Nobody capturing: the bar drains, quickly if the owners are standing on it.
   */
  step(dtSec: number, players: readonly ModePlayer[], mayCapture: (team: PvpTeam) => boolean): PvpTeam {
    const a = this.present[1], b = this.present[2];
    a.length = 0; b.length = 0;
    for (const p of players) if (this.holds(p)) this.present[p.team].push(p.slot);
    this.locked = !mayCapture(1) && !mayCapture(2);
    this.contested = a.length > 0 && b.length > 0;
    if (this.contested) return 0;
    const active: PvpTeam = a.length > 0 ? 1 : b.length > 0 ? 2 : 0;
    const rate = dtSec / Math.max(0.1, this.def.captureSeconds);
    if (active !== 0 && active !== this.owner && mayCapture(active)) {
      const push = rate * captureMult(this.present[active].length);
      if (this.capturer !== active && this.progress > 0) {
        this.progress -= push;
        if (this.progress <= 0) { this.progress = 0; this.capturer = active; }
        return 0;
      }
      this.capturer = active;
      this.progress += push;
      if (this.progress >= 1) {
        this.owner = active;
        this.progress = 0;
        this.capturer = 0;
        return active;
      }
      return 0;
    }
    if (this.progress > 0) {
      this.progress -= rate * (active !== 0 && active === this.owner ? 2 : 0.5);
      if (this.progress <= 0) { this.progress = 0; this.capturer = 0; }
    }
    return 0;
  }

  state(kind: PvpObjectiveState['kind'] = 'control_point'): PvpObjectiveState {
    return {
      id: this.index, kind, owner: this.owner, capturer: this.capturer, progress: this.progress, contested: this.contested,
      locked: this.locked, carrier: PVP_NO_SLOT, timerMs: 0, pos: v3(this.def.pos),
    };
  }
}

// ---------------------------------------------------------------------------------------------
// The match clock every mode runs on
// ---------------------------------------------------------------------------------------------

export interface ModeDefaults {
  scoreLimit: number;
  timeLimitSec: number;
  /** Seconds between the waves a team respawns in. 0: each player waits `PVP_VITALS.respawnSec` alone. */
  waveSec?: number;
}

/**
 * warmup -> live -> (round_end -> live)* -> postmatch, with a halftime where a mode swaps sides. A mode fills in what happens
 * while a round is live (`tickLive`), what a kill is worth, and what ends a round.
 */
export abstract class BaseMode implements PvpModeRules {
  abstract readonly id: PvpModeId;
  readonly ffa: boolean = false;
  phase: PvpMatchPhase = 'warmup';
  round = 1;
  scoreA = 0;
  scoreB = 0;
  scoreLimit: number;
  timeLeftMs: number;
  winner: PvpTeam = 0;
  winnerSlot: number = PVP_NO_SLOT;
  objectivesDirty = true;

  protected readonly timeLimitMs: number;
  protected readonly warmupMs: number;
  protected readonly roundEndMs: number;
  protected readonly halftimeMs: number;
  protected readonly waveSec: number;
  /** Milliseconds left of warmup, the pause after a round, or halftime. */
  protected phaseLeftMs = 0;

  constructor(readonly layout: PvpMapLayout, readonly opts: ModeOptions, defaults: ModeDefaults) {
    this.scoreLimit = Math.max(1, Math.round(opts.scoreLimit ?? defaults.scoreLimit));
    this.timeLimitMs = Math.max(10, opts.timeLimitSec ?? defaults.timeLimitSec) * 1000;
    this.timeLeftMs = this.timeLimitMs;
    this.warmupMs = Math.max(0, opts.warmupSec ?? 10) * 1000;
    this.roundEndMs = Math.max(0, opts.roundEndSec ?? 5) * 1000;
    this.halftimeMs = Math.max(0, opts.halftimeSec ?? 8) * 1000;
    this.waveSec = defaults.waveSec ?? 0;
  }

  start(host: ModeHost): void {
    this.phase = 'warmup';
    this.phaseLeftMs = this.warmupMs;
    this.round = 1;
    this.scoreA = this.scoreB = 0;
    this.winner = 0;
    this.winnerSlot = PVP_NO_SLOT;
    this.timeLeftMs = this.timeLimitMs;
    this.setup(host);
    this.objectivesDirty = true;
  }

  tick(dtMs: number, host: ModeHost): void {
    switch (this.phase) {
      case 'warmup':
        this.phaseLeftMs -= dtMs;
        if (this.phaseLeftMs <= 0 && this.readyToStart(host)) this.goLive(host);
        break;
      case 'live':
        this.timeLeftMs = Math.max(0, this.timeLeftMs - dtMs);
        this.tickLive(dtMs, host);
        if (this.phase === 'live' && this.timeLeftMs <= 0 && !this.overtime(host)) this.onTimeUp(host);
        break;
      case 'round_end':
      case 'halftime':
        this.phaseLeftMs -= dtMs;
        if (this.phaseLeftMs <= 0) this.nextRound(host);
        break;
      case 'postmatch':
        break;
    }
  }

  /** Builds the mode's objectives. Called once, at `start`. */
  protected setup(_host: ModeHost): void {}
  /** Warmup ends only when this says so: a round of one life needs both sides to have somebody. */
  protected readyToStart(_host: ModeHost): boolean { return true; }
  protected abstract tickLive(dtMs: number, host: ModeHost): void;
  /** A round is starting: put the objectives back. */
  protected onRoundStart(_host: ModeHost): void {}
  /** The clock ran out. The mode says who won. */
  protected abstract onTimeUp(host: ModeHost): void;
  /** True holds the clock at zero: a capture is still being fought over. */
  protected overtime(_host: ModeHost): boolean { return false; }

  protected goLive(host: ModeHost): void {
    this.phase = 'live';
    this.winner = 0;
    this.winnerSlot = PVP_NO_SLOT;
    this.onRoundStart(host);
    host.respawnAll();
    this.objectivesDirty = true;
  }

  /** Stops the round with a winner (0: a draw), and waits `roundEndSec`, or `halftimeSec` when `halftime` is set. */
  protected endRound(winner: PvpTeam, host: ModeHost, halftime = false): void {
    if (this.phase !== 'live') return;
    this.winner = winner;
    this.phase = halftime ? 'halftime' : 'round_end';
    this.phaseLeftMs = halftime ? this.halftimeMs : this.roundEndMs;
    this.objectivesDirty = true;
    void host;
  }

  /** After the pause: the next round, unless the mode ended the match. */
  protected nextRound(host: ModeHost): void {
    this.round++;
    this.timeLeftMs = this.timeLimitMs;
    this.goLive(host);
  }

  protected endMatch(winner: PvpTeam, winnerSlot: number, host: ModeHost): void {
    if (this.phase === 'postmatch') return;
    this.phase = 'postmatch';
    this.winner = winner;
    this.winnerSlot = winnerSlot;
    this.phaseLeftMs = 0;
    this.objectivesDirty = true;
    void host;
  }

  /** The team ahead on score, or 0 for a draw. */
  protected leader(): PvpTeam {
    return this.scoreA > this.scoreB ? 1 : this.scoreB > this.scoreA ? 2 : 0;
  }

  protected addScore(team: PvpTeam, n = 1): void {
    if (team === 1) this.scoreA += n;
    else if (team === 2) this.scoreB += n;
  }

  protected scoreOf(team: PvpTeam): number {
    return team === 1 ? this.scoreA : team === 2 ? this.scoreB : 0;
  }

  forceEnd(winner: PvpTeam, winnerSlot: number, host: ModeHost): void {
    this.endMatch(winner, winnerSlot, host);
  }

  onKill(_kill: ModeKill, _host: ModeHost): void {}
  onLeave(_slot: number, _host: ModeHost): void {}

  canRespawn(_player: ModePlayer): boolean {
    return this.phase === 'live' || this.phase === 'warmup';
  }

  respawnDelayMs(_player: ModePlayer, nowMs: number): number {
    const least = PVP_VITALS.respawnSec * 1000;
    if (this.waveSec <= 0) return least;
    // The next wave that is at least a death cam away.
    const wave = this.waveSec * 1000;
    const at = Math.ceil((nowMs + least) / wave) * wave;
    return at - nowMs;
  }

  /** The base spawns of a side, and each forward spawn whose control point the team holds. */
  spawnPoints(team: PvpTeam): readonly SpawnPoint[] {
    const all = team === 1 ? this.layout.spawnsA : team === 2 ? this.layout.spawnsB : this.layout.spawnsFfa;
    const open = all.filter(s => !s.controlPoint || this.pointOwner(s.controlPoint) === team);
    return open.length > 0 ? open : all;
  }

  damageEnabled(): boolean {
    return this.phase === 'live' || this.phase === 'warmup';
  }

  objectives(): PvpObjectiveState[] { return []; }
  pointOwner(_id: string): PvpTeam | null { return null; }
  facilityHeld(_team: PvpTeam, _kind: PvpFacilityKind): boolean { return true; }
  spawnArmorBonus(_team: PvpTeam): number { return 0; }
  streakScoreMult(_team: PvpTeam): number { return 1; }
  reconPulseSec(_team: PvpTeam): number { return 0; }
  allowsStreak(_id: PvpStreakId): boolean { return true; }
  isCarrier(_slot: number): boolean { return false; }
  botGoal(_player: ModePlayer, _host: ModeHost): BotGoal | null { return null; }
}

/** The control points of a layout as capture zones, in the layout's order (an objective's id is its index there). */
export function capturePoints(layout: PvpMapLayout): CapturePoint[] {
  return (layout.controlPoints ?? []).map((def, i) => new CapturePoint(def, i));
}

/** Players of a team who are alive. */
export function aliveOf(players: readonly ModePlayer[], team: PvpTeam): ModePlayer[] {
  return players.filter(p => p.team === team && p.alive);
}
