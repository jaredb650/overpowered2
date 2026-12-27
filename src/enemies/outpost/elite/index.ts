/**
 * Elite Troops at run time: the Outpost's one door to the faction (docs/notes/elite-foundation.md).
 *
 * It turns an Elite body into an Elite soldier (unit sheet, kit, guns, voice, team), keeps the teams, does the few things
 * every Elite does whatever the later builders add (no Dread, no panic, no surrender except the abandoned last man, radio
 * lines for the moments), and calls the builders' modules (module.ts).
 *
 * Nothing here runs for anybody else: a normal man's soldier has `elite === null`.
 */
import * as THREE from 'three';
import type { DamageInfo } from '../../../core/contracts';
import { isGuest } from '../../../core/coop';
import type { DamageResult, EnemyId, KillEvent } from '../../../core/gameplay';
import type { AttackDef, Behaviour } from '../../brain';
import type { Enemy } from '../../Enemy';
import { SOLDIER_BEHAVIOURS } from '../behaviours';
import type { Outpost } from '../index';
import { eliteLineRows } from '../chatter/elite';
import { VOICES } from '../chatter/voices';
import { soldierOf, type Soldier } from '../soldier';
import { OutpostSquad } from '../squad';
import { advisors, freshAdvisor } from './advisors';
import { quietEliteBody } from './body';
import { eliteVoiceIndex } from './chatter';
import { coop } from './coop';
import type { EliteHost, EliteModule, EliteSoldier, EliteTeam } from './module';
import type { EliteSpecialtyId } from './specialistPlan';
import { specialists } from './specialists';
import {
  ADAPTATIONS, ELITE_BOUNTY, ELITE_RANK, ELITE_TEAMS, ELITES, type EliteAdaptationId, type EliteId, type EliteLine, type EliteTeamId,
} from './plan';
import { ELITE_SPECIALISTS } from './specialistPlan';
import { freshSurvival, survival, survivalOf } from './survival';
import { freshTactics, tactics } from './tactics';
import { eliteAttacks } from './weapons';

export type { EliteHost, EliteModule, EliteSoldier, EliteState, EliteTeam } from './module';
export * from './plan';
export * from './specialistPlan';

/** Seconds the last man alive stands it out in contact before he has had enough, and the health under which he does at once. */
export const ALONE_SECONDS = 4;
export const ALONE_HEALTH = 0.35;
const TICK = 0.25;

export class EliteSystem implements EliteHost {
  readonly soldiers: EliteSoldier[] = [];
  readonly teams: EliteTeam[] = [];
  readonly adaptations = new Set<EliteAdaptationId>();
  /** The builders' modules, in the order they are asked. */
  readonly modules: EliteModule[];

  /** The team the next Elites spawned belong to: set around their spawn by whoever brings a team (`bring`). */
  private forming: EliteTeam | null = null;
  /** The specialty the next Elite spawned carries (`bring`): the Lab's way to one man on his own. */
  private nextSpecial: EliteSpecialtyId | null = null;
  private serial = 0;
  private tickAt = 0;
  private readonly lists = new Map<EliteId, { behaviours: Behaviour[]; attacks: AttackDef[] }>();

  constructor(readonly outpost: Outpost) {
    this.modules = [survival(this), tactics(this), advisors(this), specialists(this), coop(this)];
  }

  get w(): Outpost['w'] {
    return this.outpost.w;
  }

  get round(): number {
    const waves = this.outpost.waves;
    return waves?.overtime ? waves.overtimeLoop.round?.round ?? 0 : 0;
  }

  init(): void {
    const { events } = this.w.ctx;
    events.on('enemy:hit', h => this.onHit(h.enemy as Enemy, h.damage, h.result));
    events.on('enemy:killed', k => this.onKilled(k));
    events.on('prisoner:questioned', p => {
      const s = soldierOf(p.enemy);
      if (s?.elite) this.say(s, 'questioned', true);
    });
    events.on('player:died', () => this.playerDown(this.w.player.position));
    events.on('overtime:round', r => { for (const m of this.modules) m.roundStart?.(r.round); });
    events.on('overtime:cleared', r => { for (const m of this.modules) m.roundCleared?.(r.round); });
    for (const m of this.modules) m.init?.();
  }

  reset(): void {
    this.soldiers.length = 0;
    this.teams.length = 0;
    this.adaptations.clear();
    this.forming = null;
    this.nextSpecial = null;
    this.serial = 0;
    this.tickAt = 0;
    for (const m of this.modules) m.reset?.();
  }

  // -------------------------------------------------------------------------------------------
  // Radio and adaptations
  // -------------------------------------------------------------------------------------------

  say(s: Soldier | null, key: EliteLine, force = false): number {
    // With no man named, the first one on his feet whose voice has such a line (an Advisor has no rally or wiped-team words).
    const who = s ?? this.soldiers.find(m => m.fighting && eliteLineRows(key, VOICES[m.voice] ?? '').length > 0) ?? null;
    return who?.elite ? this.outpost.comms.sayElite(key, who, force) : -1;
  }

  adapt(id: EliteAdaptationId, on = true): void {
    if (this.adaptations.has(id) === on) return;
    if (on) this.adaptations.add(id);
    else this.adaptations.delete(id);
    this.w.ctx.events.emit('elite:adapt', { what: id, round: this.round, on });
    if (on) this.say(null, ADAPTATIONS[id].line, true);
  }

  // -------------------------------------------------------------------------------------------
  // Teams
  // -------------------------------------------------------------------------------------------

  /** A new team that is `squad`. */
  private team(type: EliteTeamId, squad: OutpostSquad, size: number): EliteTeam {
    const t: EliteTeam = { serial: ++this.serial, type, squad, size, members: [], joined: 0 };
    this.teams.push(t);
    squad.eliteTeam = t;
    // Anyone who landed before the team was named (a rope's first man) is in it.
    for (const s of squad.members) {
      if (!s.elite) continue;
      s.elite.team = t;
      t.members.push(s);
      t.joined++;
    }
    return t;
  }

  /** `squad` is a team of this type with `size` men to come (the Overtime loop's arrivals). */
  muster(type: EliteTeamId, squad: OutpostSquad, size: number, members?: readonly EnemyId[], specials?: readonly (EliteSpecialtyId | null)[]): EliteTeam {
    const t = squad.eliteTeam ?? this.team(type, squad, size);
    if (members && specials && !t.pending) this.owe(t, members, specials);
    return t;
  }

  /** What the team's men are still to be given. */
  private owe(team: EliteTeam, members: readonly EnemyId[], specials: readonly (EliteSpecialtyId | null)[]): void {
    const pending: { id: EliteId; special: EliteSpecialtyId }[] = [];
    members.forEach((id, i) => {
      const special = specials[i];
      if (special) pending.push({ id: id as EliteId, special });
    });
    if (pending.length > 0) team.pending = pending;
  }

  /** The specialty the man arriving now carries, or null. */
  private claimSpecial(team: EliteTeam | null, id: EliteId): EliteSpecialtyId | null {
    const asked = this.nextSpecial;
    if (asked) {
      this.nextSpecial = null;
      return asked;
    }
    const k = team?.pending?.findIndex(p => p.id === id) ?? -1;
    return k < 0 ? null : team!.pending!.splice(k, 1)[0]!.special;
  }

  /**
   * One specialist on his own (the Lab, a test): spawned into `squad`, or into a new one of his own. Returns his body, or
   * null when there was no room.
   */
  bring(special: EliteSpecialtyId, at: THREE.Vector3, squad: OutpostSquad | null = null): Enemy | null {
    const unit = ELITE_SPECIALISTS[special].unit;
    const q = squad ?? this.outpost.muster(1, at);
    this.nextSpecial = special;
    const e = this.outpost.enlistInto(q, unit, at);
    this.nextSpecial = null;
    return e;
  }

  /**
   * A whole team at once at the places given, one man a place (the Lab). Returns the bodies that fitted. `ids` overrides the
   * template's men.
   */
  deploy(type: EliteTeamId, places: readonly THREE.Vector3[], ids: readonly EliteId[] = ELITE_TEAMS[type].members, specials?: readonly (EliteSpecialtyId | null)[]): Enemy[] {
    const o = this.outpost;
    const first = places[0];
    if (!first) return [];
    const squad = o.muster(ids.length, first);
    const team = this.team(type, squad, ids.length);
    if (specials) this.owe(team, ids, specials);
    const out: Enemy[] = [];
    for (let i = 0; i < ids.length; i++) {
      const e = o.enlistInto(squad, ids[i]!, places[i % places.length]!);
      if (e) out.push(e);
    }
    // Fewer fitted than the template: the team is the men that did.
    if (out.length < ids.length) {
      team.size = team.joined;
      if (team.joined > 0) this.formed(team);
    }
    return out;
  }

  private formed(team: EliteTeam): void {
    this.w.ctx.events.emit('elite:team', { team: team.type, squad: team.squad.name, men: team.joined, round: this.round });
    for (const m of this.modules) m.teamFormed?.(team);
  }

  // -------------------------------------------------------------------------------------------
  // One man
  // -------------------------------------------------------------------------------------------

  /** What this unit does with its legs and hands, with whatever the modules add. One list a unit, shared. */
  private listsOf(id: EliteId): { behaviours: Behaviour[]; attacks: AttackDef[] } {
    let l = this.lists.get(id);
    if (!l) {
      const behaviours = [...SOLDIER_BEHAVIOURS];
      const attacks = [...eliteAttacks(id)];
      for (const m of this.modules) {
        if (m.behaviours) behaviours.push(...m.behaviours);
        if (m.attacks) attacks.push(...m.attacks(id));
      }
      this.lists.set(id, l = { behaviours, attacks });
    }
    return l;
  }

  /**
   * Called by `Outpost.onSpawn` before he joins a squad: his sheet. The squad he is about to join must be one for him, so a
   * team that is not Elite (or Advisors and anyone else) never mix.
   */
  prepare(s: Soldier, id: EliteId): void {
    const sheet = ELITES[id];
    s.elite = { id, team: null, abandoned: false, aloneSince: -1, special: null, busy: false, tactics: freshTactics(), survival: freshSurvival(), advisor: freshAdvisor() };
    s.role = sheet.role;
    s.def = sheet.kit;
    s.mag = sheet.kit.mag;
    s.reserve = sheet.kit.mags;
    s.morale = s.baseMorale = sheet.kit.morale;
  }

  /** The squad he may join: the one forming if it is the right kind, or null for a new one of his own. */
  fits(squad: OutpostSquad, id: EliteId): boolean {
    if (squad.members.length === 0) return true;
    return squad.members.every(m => !!m.elite && (m.elite.id === 'elite_advisor') === (id === 'elite_advisor'));
  }

  /** Called by `Outpost.onSpawn` once he is in his squad, in place of the garrison's rank, name and grenades. */
  enlist(s: Soldier, squad: OutpostSquad): void {
    const state = s.elite!;
    const sheet = ELITES[state.id];
    const e = s.e;
    s.rank = 'elite';
    s.rankDef = ELITE_RANK;
    s.bounty = ELITE_BOUNTY;
    s.grenades = sheet.grenades;
    s.flashes = sheet.flashes;
    s.voice = eliteVoiceIndex(state.id, squad.leader === s);
    const lists = this.listsOf(state.id);
    e.behaviours = lists.behaviours;
    e.attacks = lists.attacks;
    this.soldiers.push(s as EliteSoldier);
    // A man spawned outside `deploy` and the Overtime loop (a test, a single Lab spawn) has no team.
    const team = squad.eliteTeam;
    if (team) {
      state.team = team;
      team.members.push(s);
      team.joined++;
    }
    state.special = this.claimSpecial(team ?? null, state.id);
    this.w.ctx.events.emit('elite:spawned', { enemy: e, unit: state.id, team: team?.type ?? null });
    for (const m of this.modules) m.spawned?.(s as EliteSoldier);
    if (team && team.joined === team.size) this.formed(team);
  }

  /** He left the field. */
  detach(s: Soldier): void {
    const state = s.elite;
    if (!state) return;
    const i = this.soldiers.indexOf(s as EliteSoldier);
    if (i >= 0) this.soldiers.splice(i, 1);
    quietEliteBody(s.e.eliteBody);
    for (const m of this.modules) m.removed?.(s as EliteSoldier);
    const team = state.team;
    if (!team) return;
    const k = team.members.indexOf(s);
    if (k >= 0) team.members.splice(k, 1);
    if (team.members.length === 0 && team.joined >= team.size) {
      const t = this.teams.indexOf(team);
      if (t >= 0) this.teams.splice(t, 1);
      this.w.ctx.events.emit('elite:teamWiped', { team: team.type, squad: team.squad.name });
    }
  }

  private onHit(e: Enemy, d: DamageInfo, res: DamageResult): void {
    if (res.killed || isGuest(this.w.ctx)) return;
    const s = soldierOf(e);
    if (!s?.elite) return;
    for (const m of this.modules) m.hit?.(s as EliteSoldier, d, res);
  }

  private onKilled(k: KillEvent): void {
    const s = soldierOf(k.enemy);
    if (!s?.elite || isGuest(this.w.ctx)) return;
    for (const m of this.modules) m.killed?.(s as EliteSoldier, k);
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  /** A player is down at `at` (in co-op a friend's too, net/world/elite.ts): the nearest man says so. */
  playerDown(at: THREE.Vector3): void {
    const s = this.nearestFighting(at);
    if (s) this.say(s, 'killPlayer', true);
  }

  private nearestFighting(at: THREE.Vector3): EliteSoldier | null {
    let best: EliteSoldier | null = null;
    let bestD = Infinity;
    for (const s of this.soldiers) {
      const d = s.e.position.distanceToSquared(at);
      if (s.fighting && d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  /** An Elite is on his way to this man, or has a gun on him: the garrison leaves him to it (outpost/nerve.ts). */
  holdsToAccount(s: Soldier): boolean {
    return survivalOf(this.modules)?.discipline.holds(s) ?? false;
  }

  /** The round's teams, as the modules would have them (adaptations change who comes). */
  composeTeams(teams: readonly { type: EliteTeamId; members: EliteId[] }[], round: number): void {
    for (const t of teams) for (const m of this.modules) m.composeTeam?.(t.type, t.members, round);
  }

  /** True when a module has given this squad its orders: its own planner stays quiet. */
  squadThink(squad: OutpostSquad, now: number): boolean {
    for (const m of this.modules) if (m.squadThink?.(squad, squad.eliteTeam, now)) return true;
    return false;
  }

  /** The share of this hit an enemy takes, as the modules would have it: 1 for anyone who is not an Elite. */
  damageShare(e: Enemy, d: DamageInfo): number {
    const s = soldierOf(e);
    if (!s?.elite) return 1;
    let share = 1;
    for (const m of this.modules) share *= m.damageShare?.(s as EliteSoldier, d) ?? 1;
    return share;
  }

  claimCasualty(hurt: Soldier, now: number): boolean {
    for (const m of this.modules) if (m.claimCasualty?.(hurt, now)) return true;
    return false;
  }

  update(dt: number, now: number): void {
    if (isGuest(this.w.ctx)) return;
    for (const m of this.modules) m.update?.(dt, now);
    if (now < this.tickAt) return;
    this.tickAt = now + TICK;
    this.watchAlone(now);
  }

  /** Nobody else left alive and nobody coming. */
  private lastOfWave(): boolean {
    if (this.outpost.hostile > 1) return false;
    const waves = this.outpost.waves;
    if (waves.overtime && waves.overtimeLoop.inbound > 0) return false;
    return this.w.enemies.queued === 0;
  }

  /**
   * The one way an Elite gives up: he is the last enemy of the wave, and he is badly hurt, has nothing to fight with, or has
   * stood alone in the player's sight for a few seconds. Advisors never. Prisoner controls are the ordinary ones.
   */
  private watchAlone(now: number): void {
    const s = this.soldiers.find(m => m.fighting && m.elite.id !== 'elite_advisor');
    if (!s || !this.lastOfWave()) {
      for (const m of this.soldiers) m.elite.aloneSince = -1;
      return;
    }
    const state = s.elite;
    const contact = s.sees || s.e.hasLos;
    if (!contact) state.aloneSince = -1;
    else if (state.aloneSince < 0) state.aloneSince = now;
    const beaten = s.e.health < s.e.maxHealth * ALONE_HEALTH || s.weapon === 'none';
    if (!beaten && !(state.aloneSince >= 0 && now - state.aloneSince >= ALONE_SECONDS)) return;
    state.abandoned = true;
    this.say(s, 'lastAlive', true);
    this.outpost.collapse(s, 'surrender');
    if (!s.fighting) this.w.ctx.events.emit('elite:abandoned', { enemy: s.e });
  }

  /** How many Elites are alive and not prisoners. */
  get alive(): number {
    let n = 0;
    for (const s of this.soldiers) if (!s.surrendered) n++;
    return n;
  }
}
