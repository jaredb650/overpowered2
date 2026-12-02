/**
 * Demolition ("Summary Judgment"): rounds of one life. Team B attacks first: one of them carries the bomb and plants it on
 * Site A or Site B by holding [E] there for 3 s. It then burns for 40 s. The defenders win the round by killing every
 * attacker before the plant, by holding the clock out, or by defusing the bomb (5 s of [E] beside it). The attackers win it
 * by killing every defender, or when the bomb goes off. Nobody respawns until the next round. After round 6 the sides swap;
 * the first team to 7 rounds wins.
 *
 * Objectives 0 and 1 are the two sites; objective 2 (sent as a 'flag', the wire's word for a thing that is carried) is the
 * bomb itself while it is carried or lying on the ground.
 */
import { PVP_SCORE } from '../../src/pvp/balance';
import { PVP_BUTTON } from '../../src/net/pvpWire';
import type { PvpMapLayout, PvpModeId, PvpObjectiveState, PvpStreakId, PvpTeam, SpawnPoint } from '../../src/pvp/types';
import { PVP_NO_SLOT } from '../../src/pvp/types';
import {
  aliveOf, BaseMode, capturePoints, dist2d, otherTeam, v3, type BotGoal, type ModeHost, type ModeKill, type ModeOptions,
  type ModePlayer, type V3,
} from './types';

export const DEMOLISH_ROUNDS_TO_WIN = 7;
/** The sides swap after this many rounds. */
export const DEMOLISH_HALF_ROUNDS = 6;
export const DEMOLISH_ROUND_SEC = 120;
export const DEMOLISH_PLANT_SEC = 3;
export const DEMOLISH_FUSE_SEC = 40;
export const DEMOLISH_DEFUSE_SEC = 5;
/** Metres from the bomb a defender may defuse it, or an attacker pick it up, from. */
export const DEMOLISH_REACH_M = 2;
export const DEMOLISH_BLAST = { radius: 14, damage: 500 } as const;
/** The streaks that come from the air: none of them in a round of one life. */
const AERIAL: readonly PvpStreakId[] = ['airstrike', 'warthog', 'orbital_lance', 'ac130'];

export interface BombSite { id: string; pos: V3; radius: number }

export interface Bomb {
  state: 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';
  carrier: number;
  pos: V3;
  /** The site it is planted on, or -1. */
  site: number;
  fuseLeftMs: number;
  plantMs: number;
  /** The site the carrier is planting on now, or -1. */
  plantingSite: number;
  planter: number;
  defuseMs: number;
  defuser: number;
}

function sitesOf(layout: PvpMapLayout): BombSite[] {
  if (layout.bombSites && layout.bombSites.length > 0) return layout.bombSites.map(s => ({ id: s.id, pos: v3(s.pos), radius: s.radius }));
  // A map with no sites drawn: its first two control points stand in.
  const points = capturePoints(layout).slice(0, 2);
  return points.map((p, i) => ({ id: i === 0 ? 'A' : 'B', pos: v3(p.def.pos), radius: p.def.radius }));
}

export class DemolishMode extends BaseMode {
  readonly id: PvpModeId = 'demolish';
  readonly sites: BombSite[];
  /** Team B plants first. */
  attackers: PvpTeam = 2;
  readonly bomb: Bomb = {
    state: 'carried', carrier: PVP_NO_SLOT, pos: [0, 0, 0], site: -1, fuseLeftMs: 0, plantMs: 0, plantingSite: -1,
    planter: PVP_NO_SLOT, defuseMs: 0, defuser: PVP_NO_SLOT,
  };

  constructor(layout: PvpMapLayout, opts: ModeOptions = {}) {
    super(layout, opts, { scoreLimit: DEMOLISH_ROUNDS_TO_WIN, timeLimitSec: DEMOLISH_ROUND_SEC });
    this.sites = sitesOf(layout);
  }

  get defenders(): PvpTeam { return otherTeam(this.attackers); }

  protected override setup(): void {
    this.attackers = 2;
    this.resetBomb();
  }

  protected override onRoundStart(): void {
    this.resetBomb();
  }

  private resetBomb(): void {
    const b = this.bomb;
    b.state = 'carried';
    b.carrier = PVP_NO_SLOT;
    b.site = -1;
    b.fuseLeftMs = 0;
    b.plantMs = 0;
    b.plantingSite = -1;
    b.planter = PVP_NO_SLOT;
    b.defuseMs = 0;
    b.defuser = PVP_NO_SLOT;
    this.objectivesDirty = true;
  }

  /** A round of one life needs somebody on each side. */
  protected override readyToStart(host: ModeHost): boolean {
    const players = host.players();
    return players.some(p => p.team === 1) && players.some(p => p.team === 2);
  }

  private siteAt(pos: readonly number[]): number {
    return this.sites.findIndex(s => Math.abs(pos[1]! - s.pos[1]) < 3.5 && dist2d(pos, s.pos) <= s.radius);
  }

  protected tickLive(dtMs: number, host: ModeHost): void {
    const players = host.players();
    const b = this.bomb;
    const attackers = aliveOf(players, this.attackers), defenders = aliveOf(players, this.defenders);

    if (b.state === 'carried') {
      let carrier = players.find(p => p.slot === b.carrier && p.alive && p.team === this.attackers);
      if (!carrier && b.carrier === PVP_NO_SLOT && attackers.length > 0) {
        // The round's first carrier: one of the attackers, drawn.
        carrier = attackers[Math.floor(host.random() * attackers.length) % attackers.length]!;
        b.carrier = carrier.slot;
        this.objectivesDirty = true;
      }
      if (!carrier) {
        if (b.carrier !== PVP_NO_SLOT) { b.state = 'dropped'; b.carrier = PVP_NO_SLOT; b.plantMs = 0; b.plantingSite = -1; this.objectivesDirty = true; }
      } else {
        b.pos[0] = carrier.pos[0]; b.pos[1] = carrier.pos[1]; b.pos[2] = carrier.pos[2];
        const site = carrier.vehicleSlot < 0 ? this.siteAt(carrier.pos) : -1;
        if (site >= 0 && (carrier.buttons & PVP_BUTTON.use) !== 0) {
          if (b.plantingSite !== site) b.plantMs = 0;
          b.plantingSite = site;
          b.plantMs += dtMs;
          this.objectivesDirty = true;
          if (b.plantMs >= DEMOLISH_PLANT_SEC * 1000) {
            b.state = 'planted';
            b.site = site;
            b.planter = carrier.slot;
            b.carrier = PVP_NO_SLOT;
            b.fuseLeftMs = DEMOLISH_FUSE_SEC * 1000;
            b.plantMs = 0;
            b.plantingSite = -1;
            host.award(carrier.slot, 'plant', PVP_SCORE.capture);
            host.announce(`Charge planted on Site ${this.sites[site]!.id}. ${DEMOLISH_FUSE_SEC} seconds.`);
          }
        } else if (b.plantMs > 0) {
          b.plantMs = 0;
          b.plantingSite = -1;
          this.objectivesDirty = true;
        }
      }
    } else if (b.state === 'dropped') {
      const taker = attackers.find(p => Math.abs(p.pos[1] - b.pos[1]) < 2.6 && dist2d(p.pos, b.pos) <= DEMOLISH_REACH_M);
      if (taker) { b.state = 'carried'; b.carrier = taker.slot; this.objectivesDirty = true; }
    }

    if (b.state === 'planted') {
      b.fuseLeftMs -= dtMs;
      this.timeLeftMs = Math.max(0, b.fuseLeftMs);
      // One defender defuses at a time: the one already at it, else the first beside the bomb holding [E].
      const reach = (p: ModePlayer): boolean =>
        p.vehicleSlot < 0 && (p.buttons & PVP_BUTTON.use) !== 0 && Math.abs(p.pos[1] - b.pos[1]) < 2.6 && dist2d(p.pos, b.pos) <= DEMOLISH_REACH_M;
      const defuser = defenders.find(p => p.slot === b.defuser && reach(p)) ?? defenders.find(reach);
      if (defuser) {
        if (b.defuser !== defuser.slot) b.defuseMs = 0;
        b.defuser = defuser.slot;
        b.defuseMs += dtMs;
        this.objectivesDirty = true;
        if (b.defuseMs >= DEMOLISH_DEFUSE_SEC * 1000) {
          b.state = 'defused';
          host.award(defuser.slot, 'defuse', PVP_SCORE.capture);
          host.announce('Charge defused.');
          return this.winRound(this.defenders, host);
        }
      } else if (b.defuseMs > 0 || b.defuser !== PVP_NO_SLOT) {
        b.defuseMs = 0;
        b.defuser = PVP_NO_SLOT;
        this.objectivesDirty = true;
      }
      if (b.fuseLeftMs <= 0) {
        b.state = 'exploded';
        host.explode(v3(b.pos), DEMOLISH_BLAST.radius, DEMOLISH_BLAST.damage, 'satchel', b.planter);
        host.announce(`Site ${this.sites[b.site]?.id ?? ''} demolished.`);
        return this.winRound(this.attackers, host);
      }
    }

    // Elimination. A side nobody is on cannot be wiped out.
    const hasAttackers = players.some(p => p.team === this.attackers), hasDefenders = players.some(p => p.team === this.defenders);
    if (hasDefenders && defenders.length === 0) return this.winRound(this.attackers, host);
    if (b.state !== 'planted' && hasAttackers && attackers.length === 0) return this.winRound(this.defenders, host);
  }

  /** The clock ran out with no bomb down: the defenders held. */
  protected onTimeUp(host: ModeHost): void {
    if (this.bomb.state === 'planted') return;
    this.winRound(this.defenders, host);
  }

  /** While the bomb burns the clock is its fuse, and the fuse ends the round itself. */
  protected override overtime(): boolean {
    return this.bomb.state === 'planted';
  }

  private winRound(team: PvpTeam, host: ModeHost): void {
    this.addScore(team);
    if (this.scoreOf(team) >= this.scoreLimit) this.endMatch(team, PVP_NO_SLOT, host);
    else this.endRound(team, host, this.round === DEMOLISH_HALF_ROUNDS);
  }

  protected override nextRound(host: ModeHost): void {
    if (this.phase === 'halftime') {
      this.attackers = otherTeam(this.attackers);
      host.announce('Sides swapped.');
    }
    super.nextRound(host);
  }

  override onKill(kill: ModeKill, _host?: ModeHost): void {
    const b = this.bomb;
    if (b.state === 'carried' && b.carrier === kill.victim) {
      b.state = 'dropped';
      b.carrier = PVP_NO_SLOT;
      b.pos = v3(kill.pos);
      b.plantMs = 0;
      b.plantingSite = -1;
      this.objectivesDirty = true;
    }
  }

  override onLeave(slot: number, _host?: ModeHost): void {
    const b = this.bomb;
    if (b.state === 'carried' && b.carrier === slot) {
      b.state = 'dropped';
      b.carrier = PVP_NO_SLOT;
      b.plantMs = 0;
      b.plantingSite = -1;
      this.objectivesDirty = true;
    }
  }

  /** One life a round: the dead wait for the next one. */
  override canRespawn(_player?: ModePlayer): boolean {
    return this.phase === 'warmup';
  }

  /** The attackers start from Team B's side of the map, whichever team is attacking. */
  override spawnPoints(team: PvpTeam): readonly SpawnPoint[] {
    return team === this.attackers ? this.layout.spawnsB : this.layout.spawnsA;
  }

  override allowsStreak(id: PvpStreakId): boolean {
    return !AERIAL.includes(id);
  }

  override isCarrier(slot: number): boolean {
    return this.bomb.state === 'carried' && this.bomb.carrier === slot;
  }

  override objectives(): PvpObjectiveState[] {
    const b = this.bomb;
    const planted = b.state === 'planted' || b.state === 'defused' || b.state === 'exploded';
    const out: PvpObjectiveState[] = this.sites.map((s, i) => {
      const here = planted && b.site === i;
      const planting = b.state === 'carried' && b.plantingSite === i;
      return {
        id: i, kind: 'bomb_site', owner: b.state === 'exploded' && here ? this.attackers : this.defenders,
        capturer: here || planting ? this.attackers : 0,
        progress: planting ? Math.min(1, b.plantMs / (DEMOLISH_PLANT_SEC * 1000)) : here ? Math.min(1, b.defuseMs / (DEMOLISH_DEFUSE_SEC * 1000)) : 0,
        contested: here && b.state === 'planted', locked: planted && !here,
        carrier: planting ? b.carrier : here && b.defuser !== PVP_NO_SLOT ? b.defuser : here ? b.planter : PVP_NO_SLOT,
        timerMs: here && b.state === 'planted' ? Math.max(0, Math.round(b.fuseLeftMs)) : 0, pos: here ? v3(b.pos) : v3(s.pos),
      };
    });
    out.push({
      id: this.sites.length, kind: 'flag', owner: this.attackers, capturer: 0, progress: 0, contested: b.state === 'dropped',
      locked: planted, carrier: b.state === 'carried' ? b.carrier : PVP_NO_SLOT, timerMs: 0, pos: v3(b.pos),
    });
    return out;
  }

  /** Attackers: the carrier to a site and plant, the rest with them; once it is down, hold it. Defenders: a site each, then the bomb. */
  override botGoal(player: ModePlayer): BotGoal | null {
    const b = this.bomb;
    if (this.sites.length === 0) return null;
    if (b.state === 'planted') {
      return player.team === this.attackers
        ? { pos: v3(b.pos), radius: 8, why: 'guard' }
        : { pos: v3(b.pos), radius: 1.2, use: true, why: 'defuse' };
    }
    if (player.team === this.attackers) {
      if (b.state === 'dropped') return { pos: v3(b.pos), radius: 1, why: 'bomb' };
      // The whole team goes to the same site, and it changes from round to round.
      const site = this.sites[this.round % this.sites.length]!;
      return this.isCarrier(player.slot)
        ? { pos: v3(site.pos), radius: Math.max(0.8, site.radius * 0.4), use: true, why: 'plant' }
        : { pos: v3(site.pos), radius: site.radius, why: 'escort' };
    }
    const site = this.sites[player.slot % this.sites.length]!;
    return { pos: v3(site.pos), radius: site.radius, why: 'hold' };
  }
}
