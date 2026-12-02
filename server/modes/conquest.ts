/**
 * Lattice Conquest ("Total Liquidation"): the map's facilities are joined by lattice lines, and a team may only take a
 * facility that a line joins to one it already holds. Each team starts with 500 tickets. A death costs one. The team that
 * holds more facilities bleeds the other's tickets, faster the further ahead it is. Out of tickets, or behind when the
 * clock runs out, loses.
 *
 * What a facility gives the team that holds it:
 *   uplink      a radar sweep every 20 s, and a quarter more streak score
 *   airfield    the aircraft pads linked to it (server/sim/vehicles.ts reads `pointOwner` and `facilityHeld`)
 *   mech_bay    the Distraint Frame pads linked to it, and Frame drops on a map that has one
 *   motor_pool  25 more armor at spawn, and the armor pads linked to it
 *
 * `scoreA` and `scoreB` are the tickets left.
 */
import { PVP_SCORE } from '../../src/pvp/balance';
import type { PvpFacilityKind, PvpMapLayout, PvpModeId, PvpObjectiveState, PvpTeam } from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import {
  BaseMode, CapturePoint, capturePoints, dist2d, otherTeam, v3, type BotGoal, type ModeHost, type ModeKill, type ModeOptions,
  type ModePlayer,
} from './types';

export const CONQUEST_TICKETS = 500;
export const CONQUEST_TIME_LIMIT_SEC = 1200;
export const CONQUEST_WAVE_SEC = 7;
/** Tickets a second the team behind loses, for each facility it is behind by. */
export const CONQUEST_BLEED_PER_SEC = 0.4;
export const CONQUEST_UPLINK_PULSE_SEC = 20;
export const CONQUEST_UPLINK_SCORE_MULT = 1.25;
export const CONQUEST_MOTOR_POOL_ARMOR = 25;

export class ConquestMode extends BaseMode {
  readonly id: PvpModeId = 'conquest';
  readonly points: CapturePoint[];
  /** For each point, the indexes (into `points`) of the points a lattice line joins it to. */
  readonly links: number[][];
  /** Tickets, as fractions while they bleed. Index 1 is Team A, 2 is Team B. */
  readonly tickets: [number, number, number];
  private readonly startTickets: number;

  constructor(layout: PvpMapLayout, opts: ModeOptions = {}) {
    const tickets = Math.max(1, Math.round(opts.tickets ?? opts.scoreLimit ?? CONQUEST_TICKETS));
    super(layout, { ...opts, scoreLimit: tickets }, { scoreLimit: tickets, timeLimitSec: CONQUEST_TIME_LIMIT_SEC, waveSec: CONQUEST_WAVE_SEC });
    this.startTickets = tickets;
    this.tickets = [0, tickets, tickets];
    this.points = capturePoints(layout);
    this.links = this.points.map(() => []);
    for (const [from, to] of layout.latticeEdges ?? []) {
      const i = this.points.findIndex(p => p.id === from), j = this.points.findIndex(p => p.id === to);
      if (i < 0 || j < 0 || i === j) continue;
      if (!this.links[i]!.includes(j)) this.links[i]!.push(j);
      if (!this.links[j]!.includes(i)) this.links[j]!.push(i);
    }
  }

  protected override setup(): void {
    this.tickets[1] = this.tickets[2] = this.startTickets;
    for (const p of this.points) p.reset();
    this.relock();
    this.publish();
  }

  /**
   * The lattice rule: a team may take a point only if a line joins it to a point the team holds. A team that holds nothing
   * may take back the points the layout started it with, so it is never locked out of the map altogether.
   */
  mayCapture(i: number, team: PvpTeam): boolean {
    const point = this.points[i];
    if (!point || team === 0 || point.owner === team) return false;
    if (this.links[i]!.some(j => this.points[j]!.owner === team)) return true;
    return point.def.initialOwner === team && !this.points.some(p => p.owner === team);
  }

  private relock(): void {
    this.points.forEach((p, i) => { p.locked = !this.mayCapture(i, 1) && !this.mayCapture(i, 2); });
  }

  held(team: PvpTeam): number {
    return this.points.filter(p => p.owner === team).length;
  }

  private publish(): void {
    this.scoreA = Math.max(0, Math.ceil(this.tickets[1]));
    this.scoreB = Math.max(0, Math.ceil(this.tickets[2]));
  }

  protected tickLive(dtMs: number, host: ModeHost): void {
    const players = host.players();
    const dt = dtMs / 1000;
    for (let i = 0; i < this.points.length; i++) {
      const point = this.points[i]!;
      const before = point.progress, wasContested = point.contested;
      const taker = point.step(dt, players, team => this.mayCapture(i, team));
      if (point.progress !== before || point.contested !== wasContested) this.objectivesDirty = true;
      if (taker === 0) continue;
      for (const slot of point.present[taker]) host.award(slot, 'capture', PVP_SCORE.capture);
      host.announce(`${point.def.name} now answers to ${taker === 1 ? 'COMPLIANT' : 'LIQUIDATORS'}.`);
      this.relock();
      this.objectivesDirty = true;
    }
    // The bleed: the side with fewer facilities loses tickets for each one it is behind by.
    const a = this.held(1), b = this.held(2);
    if (a !== b) {
      const behind: PvpTeam = a > b ? 2 : 1;
      this.tickets[behind] -= CONQUEST_BLEED_PER_SEC * Math.abs(a - b) * dt;
    }
    this.publish();
    this.checkTickets(host);
  }

  private checkTickets(host: ModeHost): void {
    const outA = this.tickets[1] <= 0, outB = this.tickets[2] <= 0;
    if (!outA && !outB) return;
    this.endMatch(outA && outB ? 0 : outA ? 2 : 1, PVP_NO_SLOT, host);
  }

  /** A death is a ticket. */
  override onKill(kill: ModeKill, host: ModeHost): void {
    if (this.phase !== 'live' || kill.victimTeam === 0) return;
    this.tickets[kill.victimTeam] -= 1;
    this.publish();
    this.checkTickets(host);
  }

  protected onTimeUp(host: ModeHost): void {
    this.endMatch(this.leader(), PVP_NO_SLOT, host);
  }

  override pointOwner(id: string): PvpTeam | null {
    return this.points.find(p => p.id === id)?.owner ?? null;
  }

  /** True where the map has no facility of the kind: nothing is locked behind what does not exist. */
  override facilityHeld(team: PvpTeam, kind: PvpFacilityKind): boolean {
    const ofKind = this.points.filter(p => p.def.facility === kind);
    return ofKind.length === 0 || ofKind.some(p => p.owner === team);
  }

  /** Does the team hold a real facility of the kind (false where the map has none)? */
  private holdsFacility(team: PvpTeam, kind: PvpFacilityKind): boolean {
    return team !== 0 && this.points.some(p => p.def.facility === kind && p.owner === team);
  }

  override spawnArmorBonus(team: PvpTeam): number {
    return this.holdsFacility(team, 'motor_pool') ? CONQUEST_MOTOR_POOL_ARMOR : 0;
  }

  override streakScoreMult(team: PvpTeam): number {
    return this.holdsFacility(team, 'uplink') ? CONQUEST_UPLINK_SCORE_MULT : 1;
  }

  override reconPulseSec(team: PvpTeam): number {
    return this.holdsFacility(team, 'uplink') ? CONQUEST_UPLINK_PULSE_SEC : 0;
  }

  override objectives(): PvpObjectiveState[] {
    return this.points.map(p => p.state());
  }

  /** The nearest point the team may take; if there is none, the nearest of its own the other side may. */
  override botGoal(player: ModePlayer): BotGoal | null {
    const near = (list: CapturePoint[]): CapturePoint | null => {
      let best: CapturePoint | null = null, bestD = Infinity;
      for (const p of list) {
        const d = dist2d(player.pos, p.def.pos);
        if (d < bestD) { bestD = d; best = p; }
      }
      return best;
    };
    const attack = near(this.points.filter((_, i) => this.mayCapture(i, player.team)));
    const defend = near(this.points.filter((p, i) => p.owner === player.team && this.mayCapture(i, otherTeam(player.team))));
    const pick = player.slot % 3 === 0 ? defend ?? attack : attack ?? defend;
    return pick ? { pos: v3(pick.def.pos), radius: pick.def.radius * 0.6, why: pick === attack ? 'capture' : 'defend' } : null;
  }
}
