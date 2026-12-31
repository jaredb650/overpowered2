/**
 * The Commander: section 16's enemy mind. An unseen officer who watches how the player fights and answers it, one new answer a wave,
 * and whose answers stay for the rest of the run. Rule-based on purpose. It works because it tells the player what it noticed and
 * then does something real about it.
 *
 *   adaptations.ts  every answer and trick, with its tell and counterplay, and the arc of a run
 *   tracker.ts      what the player did, as counts
 *   director.ts     what comes next, and who turns up for it
 *   units.ts        men with a job and a post, not a squad leader
 *   posts.ts        where they stand
 *   mortars.ts      fire missions, and thrower.ts the men who throw the smoke for them
 *   sappers.ts      who sets the traps, and where
 *   jammerBox.ts    the man with the sonar jammer
 *   cloakers.ts     the men you cannot see, cloakLook.ts how that looks, ambush.ts the room whose doors shut
 *   devices.ts      mines, wires, charges, beacons, the jammer box, tubes
 *   jam.ts          what the sonar and the minimap may say
 *   smoke.ts, barricades.ts, props.ts, behaviours.ts   the rest of the kit
 *   person.ts       the end of a run
 *   orders.ts       on the radio mid-fight, directing men who visibly do as they are told
 *   said.ts         his words in Endless Humans, the owner's own; lines.ts every other word
 *
 * The spec is docs/proposals/commander-2.md.
 *
 * The Outpost owns this and calls it at a handful of points. Off the contract none of it exists.
 */
import { arrange } from '../outpost/variants/roster';
import * as THREE from 'three';
import { ACTIVE } from '../../contracts/select';
import type { PlayerSystem } from '../../core/contracts';
import { isGuest } from '../../core/coop';
import { DEV_TOOLS } from '../../core/devflags';
import type { CallInId, EnemyId, KillEvent } from '../../core/gameplay';
import { clamp, rand } from '../../core/math';
import { isMelee } from '../../weapons/melee/data';
import type { AiWorld } from '../aiWorld';
import type { EnemyManager } from '../EnemyManager';
import { GIFT_SOURCES } from '../../progression/data';
import { MAX_SQUAD, waveStrength } from '../outpost/doctrine';
import type { Outpost } from '../outpost';
import type { CrowdPlayer, JamState, Note } from '../outpost/crowd';
import type { Soldier } from '../outpost/soldier';
import { soldierOf } from '../outpost/soldier';
import type { Door } from '../outpost/squad';
import { isUnderRoof } from '../outpost/overtime/strikes';
import { ACCEPT_BREAK_SECONDS } from '../outpost/overtime/plan';
import { ADAPTATIONS, adaptationDef, FINAL_WAVE, phaseOf, type AdaptationId, type Phase } from './adaptations';
import { Ambush } from './ambush';
import { Barricades } from './barricades';
import { Books } from './books';
import { Cloakers } from './cloakers';
import { isCloaked, putCloak } from './cloakLook';
import { Devices } from './devices';
import { isDesperate, isFinal, pickAdaptation, plansFor, refit, teamsFor, type SquadPlan } from './director';
import './events';
import type { Briefing, StatusFlag } from './events';
import { SonarJam } from './jam';
import { JammerBox } from './jammerBox';
import { radioLine } from './lines';
import { Mortars } from './mortars';
import { RadioOrders } from './orders';
import { Person } from './person';
import { Posts } from './posts';
import { GEAR_CLOAK, GEAR_CLOAK_STILL, GEAR_HEAVY, Props } from './props';
import { FEINT, type OrderKey } from './said';
import { Sappers } from './sappers';
import { Smoke } from './smoke';
import { Thrower } from './thrower';
import type { StyleTracker, Tally } from './tracker';
import { unitOf, Units } from './units';
import { bladeNotShot } from '../../weapons/bayonet';

/** Seconds between looks at the player. A habit is not a frame-rate thing. */
const WATCH_EVERY = 0.25;
/** Seconds the box may hold the next wave for, at the most: long enough for one of his rants to be heard out. E moves it along. */
const BRIEFING_SECONDS = 42;
/** After his death: long enough for his last words, the receipt and the Overtime handover, and the break an accepted Overtime starts with. */
const RUN_OVER = ACCEPT_BREAK_SECONDS;
/** Skipped, this is what is left of the break. */
const AFTER_SKIP = 3;
/** The player heard a voice. Seconds later, metres closer and within this of it: they went to look. */
const FOLLOW_WINDOW = 7;
const FOLLOW_MOVED = 5;
const FOLLOW_REACH = 14;
/** Air call-ins. An orbital laser cares very little about a man with a tube. */
const AIRCRAFT: ReadonlySet<CallInId> = new Set<CallInId>(['airstrike', 'warthog', 'doorGunner', 'attackChopper', 'ac130']);
const LOCK_SECONDS = 3;
/** Metres a man will not let the player inside, once he has been told to back off. */
const KEEP_OUT = 7;
const BACK_OFF = 9;
const BACK_OFF_REST = 2.4;
/** Blasts below this are footsteps. */
const BLAST_FLOOR = 18;
/** What a heavier helmet multiplies the head plate by. */
const HELMET_MULT = 3;
const HEAVY_HELMET_SCALE = 1.1;
/** Answers that change how men already in the fight behave. Everything else arrives with a wave built round it. */
const WORKS_IN_FIGHT: ReadonlySet<AdaptationId> = new Set<AdaptationId>(['spread', 'shotguns', 'helmets', 'noSurrender', 'radioSilence']);
/** Answers that take something out of the game for everybody, and the rounds they last. */
const WEARS_OFF: ReadonlySet<AdaptationId> = new Set<AdaptationId>(['noSurrender', 'radioSilence']);
const HOLDS = 2;
/** Metres of clear air over a man that count as the open sky. */
const SKY_LOOK = 60;
const NEEDS_A_WAVE: readonly AdaptationId[] = ADAPTATIONS.map(a => a.id).filter(id => !WORKS_IN_FIGHT.has(id));

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const FLAGS = DEV_TOOLS && typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;

interface Shooter {
  shootDown?(id: CallInId): boolean;
}

/** What hurt a player that the Commander put there, by the damage's source: a guest's hurt is told with it (`learn`). */
const HIS: ReadonlySet<string> = new Set(['mortar', 'mine', 'tripwire', 'rigged', 'sniper']);

export class Commander {
  /** What every player did (books.ts). Alone it is the one notebook, `tracker`. */
  readonly books = new Books();
  /** The host's own player's notebook, and alone the player's. */
  readonly tracker: StyleTracker = this.books.own;
  readonly devices: Devices;
  readonly mortars: Mortars;
  readonly units: Units;
  readonly jam: SonarJam;
  readonly smoke: Smoke;
  readonly sappers: Sappers;
  readonly jammer: JammerBox;
  readonly cloakers: Cloakers;
  readonly ambush: Ambush;
  readonly thrower: Thrower;
  readonly barricades: Barricades;
  readonly person: Person;
  readonly props: Props;
  readonly posts: Posts;
  readonly orders: RadioOrders;
  /** In the order they were fielded. Nothing leaves this list during a run. */
  readonly fielded: AdaptationId[] = [];
  private readonly have = new Set<AdaptationId>();
  /** The teams on the field this round, and when each last came and how often (director.ts `teamsFor`). */
  private teams: AdaptationId[] = [];
  private readonly came = new Map<AdaptationId, { wave: number; times: number }>();
  /** The new answer of this round, or the one whose turn it is. */
  private lead: AdaptationId | null = null;
  /** Seconds his page takes to say, from the box (`commander:speaking`). */
  private speaking = 0;
  /** What a blast about to go off is, so the damage event can be pinned on it. */
  private cause: string | null = null;
  private readonly flags = new Map<StatusFlag, boolean>();
  private watchAt = 0;
  private wave = 0;
  private mapReady = false;
  private forcedDone = false;
  private readonly backedOffAt = new WeakMap<Soldier, number>();
  /** Men whose helmet is the heavy one (`thicken`). By body: a pooled body loses it at the gate (`onSpawn`). */
  private readonly heavy = new WeakSet<object>();
  /** Where the last voice on the radio was. If the player then walks there, they are listening. */
  private readonly heardAt = new THREE.Vector3();
  private heardFrom = 0;
  /** Co-op: how far each guest was from that voice (by lobby id), beside the host's own `heardFrom`. */
  private readonly heardFromOf = new Map<string, number>();
  private heardUntil = 0;
  private lockAt = -1;
  private lockFor: CallInId | null = null;
  /** Co-op: whose call-in the lock is on, by lobby slot. -1 is this player's own. */
  private lockSlot = -1;
  /** The room the player spent the last wave in. */
  lastRoom = '';
  /**
   * The Office: ceilings on every floor, and a shell cannot find anybody under one. There the mortar is only for a player in the open,
   * and its men fight like everyone else meanwhile (units.ts, `duty`). His other maps have no roofs and are as they were.
   */
  roofed = ACTIVE.map === 'office';
  /** Every door on the map, shut or not. What the tracker's numbers index. */
  doorList: readonly Door[] = [];

  constructor(readonly w: AiWorld, readonly o: Outpost, readonly manager: EnemyManager) {
    this.props = new Props(w.ctx);
    this.devices = new Devices(this);
    this.mortars = new Mortars(this);
    this.units = new Units(this);
    this.jam = new SonarJam(this);
    this.smoke = new Smoke(this);
    this.sappers = new Sappers(this);
    this.jammer = new JammerBox(this);
    this.cloakers = new Cloakers(this);
    this.ambush = new Ambush(this);
    this.thrower = new Thrower(this);
    this.barricades = new Barricades(this);
    this.person = new Person(this);
    this.posts = new Posts(this);
    this.orders = new RadioOrders(this);
  }

  /** True when the active contract explicitly disables The Commander (e.g. Rooftop Mode). */
  get disabled(): boolean {
    return ACTIVE.def.noCommander === true;
  }

  init(): void {
    if (this.disabled) return;
    const { ctx } = this.w;
    const { events } = ctx;
    this.jam.init();
    events.on('weapon:fired', f => {
      // A bayonet's stab or charge is not a shot (weapons/bayonet.ts).
      if (bladeNotShot(f)) return;
      this.tracker.shot(f.weapon);
      // A blade or a club reaches nothing, and a rocket or a Quiver missile arrives as a blast, not along the crosshair.
      if (!isMelee(f.weapon) && f.weapon !== 'rocket' && f.weapon !== 'quiver') this.devices.onShot(f.origin, f.dir);
    });
    events.on('enemy:killed', k => this.onKilled(k));
    events.on('enemy:severed', () => { this.book().round.limbs++; });
    events.on('enemy:executed', () => this.book().shotPrisoner());
    events.on('prisoner:secured', () => { this.book().round.captured++; });
    // His line about his radio, and how long the page takes, from the box (ui/commander). He only says what he then does.
    events.on('commander:speaking', e => {
      this.speaking = e.seconds;
      if (e.ids.includes(FEINT)) this.orders.feint = true;
    });
    events.on('sonar:ping', () => { this.tracker.round.pings++; });
    events.on('pickup:collected', p => {
      this.tracker.pickup(p.kind);
      this.sappers.onPickup(p.kind, p.position);
    });
    events.on('callin:used', c => this.onCallIn(c.id));
    // Co-op: a teammate's aircraft is answered as the host's own is.
    events.on('callin:teammate', c => this.onCallIn(c.id, c.slot));
    events.on('player:damaged', d => {
      this.tracker.round.damageTaken += d.amount;
      if (this.cause) this.tracker.trapped(this.cause, d.amount);
      else if (d.from && this.fromSniper(d.from)) this.tracker.trapped('sniper', d.amount);
    });
    events.on('comms:line', l => this.onHeard(l.position, l.speaker !== null && !l.offAir));
    events.on('commander:skipped', () => {
      // Co-op: the break is the team's to end, by its ready vote (net/teamBreak.ts). Pressing through his briefing is this
      // player's vote: it says "I am ready", as it does alone, and never ends the break for anyone by itself.
      if (ctx.coop?.world) {
        ctx.coop.world.team.rest.readyUp();
        return;
      }
      const { waves } = this.o;
      if (waves.phase === 'intermission') waves.nextWaveIn = Math.min(waves.nextWaveIn, AFTER_SKIP);
    });
    ctx.physics.radialListeners.add((center, radius, strength) => {
      if (strength < BLAST_FLOOR) return;
      const ours = !this.cause && ctx.combat.blasting === 'player';
      this.devices.onBlast(center, radius, ours);
      this.barricades.onBlast(center, radius);
    });
  }

  reset(): void {
    if (!this.mapReady && this.o.doors.length > 0) {
      this.mapReady = true;
      this.doorList = this.o.doors;
      this.books.setDoors(this.doorList);
    }
    this.books.reset();
    this.heardFromOf.clear();
    this.units.reset();
    this.devices.clear();
    this.mortars.reset();
    this.jam.reset();
    this.smoke.reset();
    this.sappers.reset();
    this.jammer.reset();
    this.cloakers.reset();
    this.ambush.reset();
    this.thrower.reset();
    this.barricades.reset();
    this.person.reset();
    this.orders.reset();
    this.have.clear();
    this.until.clear();
    this.lapsed.clear();
    this.teams = [];
    this.came.clear();
    this.lead = null;
    this.speaking = 0;
    this.fielded.length = 0;
    this.flags.clear();
    this.cause = null;
    this.watchAt = 0;
    this.wave = 0;
    this.heardUntil = 0;
    this.lockAt = -1;
    this.lockFor = null;
    this.forcedDone = false;
    this.lastRoom = '';
  }

  get phase(): Phase {
    return phaseOf(Math.max(this.wave, 1));
  }

  get desperate(): boolean {
    return isDesperate(this.wave);
  }

  /** The player is up on the decks, which changes which spots see them. */
  get highGround(): boolean {
    return this.w.player.position.y > 3;
  }

  has(id: AdaptationId): boolean {
    return this.have.has(id);
  }

  /** Fielded, and his men for it came this round. */
  here(id: AdaptationId): boolean {
    return this.teams.includes(id);
  }

  /** Rounds his jammer man has come in. */
  get jammerRounds(): number {
    return this.came.get('jammers')?.times ?? 0;
  }

  /** The call-in uplink is down. Progression reads this. */
  get callInDelay(): number {
    return this.units.count('radio') > 0 ? 1 : 0;
  }

  // -------------------------------------------------------------------------------------------
  // The wave
  // -------------------------------------------------------------------------------------------

  /** Takes the wave the Outpost would have sent and returns the one the Commander is sending. */
  compose(wave: number, base: EnemyId[][]): EnemyId[][] {
    if (this.disabled) return base;
    this.wave = wave;
    this.applyForced();
    refit(base, this.have, wave);
    // His refit may have given away the medic's seat (outpost/variants/roster.ts): 1 rolls no second chance of a gunner for a Brute.
    base = base.map(s => arrange(s, wave, MAX_SQUAD, () => 1, true));
    this.sendTeams(wave);
    const plans = plansFor(this.teams);
    // His teams come on top of the wave (they used to come out of it, and half of a late one stood about at posts). An ordinary squad
    // opens the round, then a team after each, so the fight is on before the special men walk in; only the sappers and the cloakers go first, who have somewhere to be.
    const squads: EnemyId[][] = [];
    const table: (SquadPlan | null)[] = [];
    const send = (members: readonly EnemyId[], plan: SquadPlan | null): void => {
      squads.push([...members].slice(0, MAX_SQUAD));
      table.push(plan);
    };
    const first = plans.filter(p => p.jobs[0] === 'sapper' || p.jobs[0] === 'cloaker');
    const rest = plans.filter(p => p.jobs[0] !== 'sapper' && p.jobs[0] !== 'cloaker');
    for (const p of first) send(p.members, p);
    for (const squad of base) {
      send(squad, null);
      const p = rest.shift();
      if (p) send(p.members, p);
    }
    for (const p of rest) send(p.members, p);
    this.units.setPlans(table);
    return squads;
  }

  /** Who comes this round: the new answer, and up to two of the old ones that have waited longest. */
  private sendTeams(wave: number): void {
    this.teams = teamsFor(this.fielded, this.lead, this.came);
    for (const id of this.teams) this.came.set(id, { wave, times: (this.came.get(id)?.times ?? 0) + 1 });
    this.lead = null;
  }

  onSquadFormed(index: number): void {
    if (this.disabled) return;
    this.units.onSquadFormed(index);
  }

  /** One of his teams, now, through the gate, whatever round it is: the dev panel. Returns what came. */
  send(id: AdaptationId): string {
    if (this.disabled) return 'no Commander on this contract';
    this.adopt(id);
    if (!adaptationDef(id).team) return `${id} in force`;
    if (!this.teams.includes(id)) this.teams.push(id);
    this.came.set(id, { wave: this.wave, times: (this.came.get(id)?.times ?? 0) + 1 });
    if (id === 'sappers') this.sappers.orders(Math.max(this.wave, 7));
    if (id === 'mortars') this.mortars.chooseSite();
    if (id === 'cloakers') this.ambush.prepare();
    for (const p of plansFor([id])) {
      this.units.setPlans([p]);
      this.o.formSquad(p.members.length, undefined, p.members);
      this.units.onSquadFormed(0);
      for (const m of p.members) this.o.sendIn(m);
    }
    return id;
  }

  /** Called with the wave open, once the banner is up. */
  onWaveStart(): void {
    if (this.disabled) return;
    const { o } = this;
    this.sappers.sweep();
    if (this.here('sappers')) this.sappers.orders(this.wave);
    if (this.here('mortars')) this.mortars.chooseSite();
    if (this.here('cloakers')) this.ambush.prepare();
    if (isFinal(this.wave)) {
      this.person.arm();
      if (this.person.pending) this.bark('cmd.boss.suit');
    }
    if (this.has('radioSilence') && !this.lapsed.has('radioSilence')) o.doctrine.radioSilence = true;
  }

  /** Answers that switch something off for everybody. They hold for `HOLDS` rounds and then wear off (owner, 2026-12-27). */
  private readonly until = new Map<AdaptationId, number>();
  private readonly lapsed = new Set<AdaptationId>();

  /** Is this answer of his still in force? One that wore off stays on his list (he does not give it twice) and does nothing. */
  holds(id: AdaptationId): boolean {
    return this.have.has(id) && !this.lapsed.has(id);
  }

  /** The round is over: what he had switched off comes back on when its time is up. */
  private wearOff(wave: number): void {
    for (const [id, last] of this.until) {
      if (wave < last) continue;
      this.until.delete(id);
      this.lapsed.add(id);
    }
    const { doctrine } = this.o;
    if (this.lapsed.has('radioSilence')) doctrine.radioSilence = false;
    if (this.lapsed.has('noSurrender')) doctrine.surrender = true;
  }

  /**
   * The wave is clear. Writes up the round, picks the answer and returns how long the break is. A mission has no wave to build an answer
   * into, so with `inFight` he promises only what changes for men already out there: nothing he says may fail to happen.
   */
  intermission(wave: number, base: number, inFight = false): number {
    if (this.disabled) return base;
    // Nothing of his comes after the last wave. The box is saying goodbye, then offering Overtime (ui/commander/overtime.ts), and
    // the break it runs in is the 60 s an accepted Overtime starts with. Overtime's own breaks are the ordinary ones.
    if (this.person.dead) return wave <= FINAL_WAVE ? RUN_OVER : base;
    // Co-op: every player's round is closed, and a player who has left takes their habits along.
    const crowd = this.o.crowd?.players();
    if (crowd) this.books.keep(new Set(crowd.map(p => p.id)));
    let report = this.books.closeRound(wave, ACTIVE.map);
    const next = wave + 1;
    if (!inFight) this.wearOff(wave);
    // Nothing of the last round's is left lying about.
    this.sappers.sweep();
    this.barricades.reset();
    this.jammer.reset();
    let adaptation: AdaptationId | null = null;
    if (next <= FINAL_WAVE) {
      adaptation = pickAdaptation(this.books.habits(), inFight ? new Set([...this.have, ...NEEDS_A_WAVE]) : this.have, next);
      if (adaptation) this.adopt(adaptation);
    }
    const order = this.orderFor(adaptation, next, inFight);
    // Co-op: the box quotes the round of the player whose habit he is answering, so every number in it is true of someone.
    if (crowd && adaptation) {
      const habit = ADAPTATIONS.find(a => a.id === adaptation)?.habit;
      const lead = habit ? this.books.leader.get(habit) ?? null : null;
      report = this.books.report(lead) ?? report;
    }
    this.lastRoom = report.room;
    // He is coming down himself in two rounds: the suit is a big thing to load.
    if (next >= FINAL_WAVE - 1 && !inFight) this.person.prepare();
    const seconds = base + 5;
    const briefing: Briefing = { wave, next, phase: phaseOf(next), report, adaptation, order, fielded: this.fielded, seconds };
    this.speaking = 0;
    this.w.ctx.events.emit('commander:briefing', briefing);
    // The box says how long its pages are as it opens them: the break waits for him to finish.
    return clamp(this.speaking + 2, seconds, Math.max(seconds, BRIEFING_SECONDS));
  }

  /**
   * The order the player overhears: the new answer's, or with nothing new, that of the team whose turn it is to come again. So he is never
   * heard giving an order nobody carries out.
   */
  private orderFor(adaptation: AdaptationId | null, next: number, inFight: boolean): OrderKey | null {
    this.lead = adaptation && adaptationDef(adaptation).team ? adaptation : null;
    if (inFight) return adaptation;
    let id = adaptation;
    if (!id && next <= FINAL_WAVE) {
      id = teamsFor(this.fielded, null, this.came)[0] ?? null;
      this.lead = id;
    }
    // With doors to shut he says so. Whether there is a room for it is settled when the round opens, and until then he means it.
    if (id === 'cloakers' && this.ambush.allowed && this.ambush.survey().length > 0) return 'ambush';
    return id;
  }

  /** Puts an answer into play, for good. */
  adopt(id: AdaptationId): void {
    if (this.have.has(id)) return;
    this.have.add(id);
    this.fielded.push(id);
    if (WEARS_OFF.has(id)) this.until.set(id, this.wave + HOLDS);
    const { doctrine } = this.o;
    switch (id) {
      case 'spread':
        doctrine.spacing = 5.5;
        doctrine.stacks = false;
        break;
      case 'shotguns':
        doctrine.keepOut = KEEP_OUT;
        break;
      case 'smoke':
        doctrine.flankAngle = 130;
        break;
      case 'noSurrender':
        doctrine.surrender = false;
        break;
      case 'radioSilence':
        doctrine.radioSilence = true;
        break;
      default:
        break;
    }
  }

  /** `?dev=1&cmd=mortars,jammers&cmdwave=6`: fields answers and jumps to a wave, for tests. */
  private applyForced(): void {
    if (this.forcedDone) return;
    this.forcedDone = true;
    const asked = FLAGS?.get('cmd');
    if (asked) for (const id of asked.split(',')) if (ADAPTATIONS.some(a => a.id === id)) {
      this.adopt(id as AdaptationId);
      this.lead ??= adaptationDef(id as AdaptationId).team ? id as AdaptationId : null;
    }
  }

  /** The wave a dev flag asked to start on, or 0. */
  static forcedWave(): number {
    return Number(FLAGS?.get('cmdwave') ?? 0);
  }

  // -------------------------------------------------------------------------------------------
  // The men
  // -------------------------------------------------------------------------------------------

  onSpawn(s: Soldier): void {
    if (this.disabled) return;
    this.props.strip(s.e.char);
    this.heavy.delete(s.e);
    putCloak(s.e.char, false);
    if (!s.elite) this.units.onSpawn(s);
    this.backedOffAt.delete(s);
    // An Elite Trooper takes nothing of his (outpost/elite): only what the pooled body and record held before comes off.
    // Left on, a heavy-helmet man's body told a guest to triple the next Elite's helmet plate.
    if (s.elite) return;
    // Co-op guest: this is a copy of the host's man. What he wears is the host's word (`wear`): this page's own roll of his
    // rank, and its own Commander, who fields nothing, would dress him wrongly.
    if (isGuest(this.w.ctx)) return;
    if (this.has('helmets')) this.heavyHelmet(s);
    // Rank has to read at 30 m, and all a man has at 30 m is a silhouette. A visor is a man to take seriously.
    // Not over a subtype's own mask or helmet: that says who he is already.
    else if (s.rank === 'elite' && !s.variant) this.props.fit(s.e.char, 'visor');
  }

  private heavyHelmet(s: Soldier): void {
    if (this.thicken(s) && !s.variant) this.props.fit(s.e.char, 'visor');
  }

  /** His helmet becomes the heavy one: three times the plate, and a size up. False if he has none. */
  private thicken(s: Soldier): boolean {
    const e = s.e;
    for (const p of e.plates) {
      if (!p.spec.regions.includes('head')) continue;
      e.armor += p.hp * (HELMET_MULT - 1);
      p.hp *= HELMET_MULT;
      // His own helmet, a size up, so the order reads before the first shot. fitPlates puts it back to size on respawn.
      if (p.worn) p.mesh.scale.multiplyScalar(HEAVY_HELMET_SCALE);
      this.heavy.add(e);
      return true;
    }
    return false;
  }

  /**
   * What this man wears that says what he is: his props as bits in `PROP_KINDS` order, and `GEAR_HEAVY` for the heavy helmet.
   * Co-op: the host tells its guests (net/world/identity.ts), because a guest's own Commander fields nothing and its own
   * roll of a man's rank is not the host's, so every tell (the jammer's whip, the spotter's designator, the rigged man's
   * vest, the visor, the thick helmet) was missing or on the wrong man on a guest's screen.
   */
  gearOf(s: Soldier): number {
    return this.props.mask(s.e.char) | (this.heavy.has(s.e) ? GEAR_HEAVY : 0)
      | (isCloaked(s.e.char) ? GEAR_CLOAK | (this.cloakers.unseen(s) ? GEAR_CLOAK_STILL : 0) : 0);
  }

  /** Co-op guest: the host's word on what this copy wears. */
  wear(s: Soldier, gear: number): void {
    this.props.dress(s.e.char, gear & (GEAR_HEAVY - 1));
    if ((gear & GEAR_HEAVY) !== 0 && !this.heavy.has(s.e)) this.thicken(s);
    putCloak(s.e.char, (gear & GEAR_CLOAK) !== 0, (gear & GEAR_CLOAK_STILL) !== 0);
  }

  onDetach(s: Soldier): void {
    if (this.disabled) return;
    putCloak(s.e.char, false);
    this.units.drop(s);
  }

  private onKilled(k: KillEvent): void {
    const s = soldierOf(k.enemy);
    const source = k.damage.source;
    // Co-op: whoever's kill it is, it goes in their notebook (the host applies a guest's claim as that guest).
    const book = this.book();
    this.ambush.onDeath(k.enemy.position);
    if (GIFT_SOURCES.test(source)) {
      book.round.gifts++;
      this.w.ctx.events.emit('commander:gift', { position: k.enemy.position, cause: source });
      return;
    }
    book.kill(source, k.distance, k.headshot);
    this.sappers.onKilled(k);
    if (s?.patient) book.round.rescuersKilled++;
  }

  /** The notebook of whoever did what is happening now: the guest whose claim the host is applying, else the host's own. */
  private book(): StyleTracker {
    const who = this.o.crowd?.applying();
    return who ? this.books.of(who.id) : this.tracker;
  }

  /** A player's notebook: the host's own player's is `tracker`. */
  private bookOf(p: CrowdPlayer): StyleTracker {
    return p.own ? this.tracker : this.books.of(p.id);
  }

  /** Co-op host: points everything that reads "the player" at `player` (null: the host's own back). Nothing alone. */
  focus(player: PlayerSystem | null): void {
    this.o.focus(player);
  }

  /**
   * Co-op host: what a guest did that he would have noted had the host's own player done it (outpost/crowd.ts `Note`).
   * Each lands in that guest's own notebook, by the same calls the host's own events make.
   */
  learn(who: CrowdPlayer, note: Note): void {
    if (this.disabled) return;
    const book = this.bookOf(who);
    switch (note.kind) {
      case 'shots':
        for (let i = 0; i < note.n; i++) book.shot(note.what);
        break;
      case 'ping':
        book.round.pings++;
        break;
      case 'pickup':
        book.pickup(note.what);
        this.sappers.onPickup(note.what as never, note.at);
        break;
      case 'hurt':
        book.round.damageTaken += note.n;
        break;
      default:
        break;
    }
  }

  /** Co-op host: one of his own things hurt a guest (the host's own player's is heard as `player:damaged`). */
  trapped(who: CrowdPlayer, cause: string, amount: number): void {
    if (!who.own && HIS.has(cause)) this.bookOf(who).trapped(cause, amount);
  }

  /** Co-op host: what the guests' sonar and minimap may say (jam.ts). */
  tellJam(state: JamState): void {
    this.o.crowd?.jam(state);
  }

  private fromSniper(at: THREE.Vector3): boolean {
    for (const s of this.o.soldiers) if (s.role === 'marksman' && s.e.position.distanceTo(at) < 3) return true;
    return false;
  }

  private onHeard(at: THREE.Vector3, real: boolean): void {
    if (!real || this.w.now < this.heardUntil) return;
    this.heardAt.copy(at);
    this.heardFrom = this.w.player.position.distanceTo(at);
    this.heardUntil = this.w.now + FOLLOW_WINDOW;
    // Co-op: each guest heard it from where they stood.
    const crowd = this.o.crowd?.players();
    if (crowd) for (const p of crowd) if (!p.own) this.heardFromOf.set(p.id, p.player.position.distanceTo(at));
  }

  private watchEars(): void {
    if (this.heardUntil === 0 || this.w.now < this.heardUntil) return;
    this.heardUntil = 0;
    const d = this.w.player.position.distanceTo(this.heardAt);
    if (this.heardFrom - d >= FOLLOW_MOVED && d < FOLLOW_REACH) this.tracker.round.chatterFollowed++;
    const crowd = this.o.crowd?.players();
    if (!crowd) return;
    // Co-op: whoever walked toward the voice is the one who is listening.
    for (const p of crowd) {
      const from = this.heardFromOf.get(p.id);
      if (p.own || from === undefined) continue;
      const now = p.player.position.distanceTo(this.heardAt);
      if (from - now >= FOLLOW_MOVED && now < FOLLOW_REACH) this.books.of(p.id).round.chatterFollowed++;
    }
    this.heardFromOf.clear();
  }

  private onCallIn(id: CallInId, slot = -1): void {
    // Co-op: a teammate's call-in goes in the teammate's notebook.
    const caller = slot >= 0 ? this.o.crowd?.bySlot(slot) : null;
    const { round } = caller ? this.bookOf(caller) : this.tracker;
    round.callIns++;
    if (AIRCRAFT.has(id)) round.planes++;
    if (!AIRCRAFT.has(id) || this.units.count('manpads') === 0) return;
    this.lockAt = this.w.now + LOCK_SECONDS;
    this.lockFor = id;
    this.lockSlot = slot;
    this.status('aaLock', true);
    this.radio('radio.manpads.lock', this.units.first('manpads')?.s ?? null);
  }

  private fireManpads(): void {
    const { ctx } = this.w;
    const id = this.lockFor;
    const u = this.units.first('manpads');
    this.lockAt = -1;
    this.lockFor = null;
    this.status('aaLock', false);
    if (!u || !id) return;
    _a.copy(u.s.e.center);
    _a.y += 0.5;
    _b.set(rand(-4, 4), 42, rand(-4, 4));
    ctx.combat.spawnProjectile({
      origin: _a, velocity: _b, kind: 'rocket', team: 'enemy', damage: 0, source: 'manpads', gravity: 0, lifetime: 1.6, trail: 'smoke', shooter: u.s.e,
    });
    ctx.audio.play('enemy_rocket_fire', { position: _a, volume: 1 });
    // A teammate's (co-op): their own game brings it down, told by the host.
    const hit = this.lockSlot >= 0 ? ctx.coop?.world?.shootDown(this.lockSlot, id) ?? false
      : (ctx.progression as unknown as Shooter).shootDown?.(id) ?? false;
    if (hit) this.tracker.trapped('manpads', 0);
    this.radio(hit ? 'radio.manpads.hit' : 'radio.manpads.miss', u.s);
  }

  /** Men told to keep their distance take it: section 16.2's answer to a player who wants to be close. */
  private keepAway(now: number): void {
    const { o, w } = this;
    const keep = o.doctrine.keepOut;
    if (keep <= 0) return;
    for (const s of o.soldiers) {
      if (!s.fighting || s.role === 'shotgun' || s.role === 'shield' || s.e.dist > keep || s.task === 'move' || s.hasOrder || s.squad.directed) continue;
      if (now < (this.backedOffAt.get(s) ?? 0)) continue;
      this.backedOffAt.set(s, now + BACK_OFF_REST);
      // Co-op: away from the player he is too close to, who is the one he is after.
      const from = (s.e.quarry ?? w.player).position;
      const away = Math.atan2(s.e.position.x - from.x, s.e.position.z - from.z) + rand(-0.5, 0.5);
      _a.set(s.e.position.x + Math.sin(away) * BACK_OFF, s.e.position.y, s.e.position.z + Math.cos(away) * BACK_OFF);
      if (w.ctx.world.nav.nearest(_a, 5, _a)) o.order(s, _a, null, 2, 0);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  update(dt: number): void {
    if (this.disabled) return;
    const { w } = this;
    const now = w.now;
    if (now >= this.watchAt) {
      this.watchAt = now + WATCH_EVERY;
      this.watch(now);
    }
    this.units.update();
    this.mortars.update(dt);
    this.devices.update();
    this.jam.update();
    this.smoke.update(dt);
    this.sappers.update();
    this.thrower.update();
    this.cloakers.update(now);
    this.ambush.update(now);
    this.barricades.update(dt);
    this.person.update();
    this.orders.update(now);
    if (this.lockAt >= 0 && now >= this.lockAt) this.fireManpads();
  }

  private watch(now: number): void {
    const { o, w, tracker } = this;
    const crowd = o.crowd?.players();
    if (!crowd) {
      const p = w.player;
      tracker.sample(WATCH_EVERY, p.position.x, p.position.y, p.position.z, p.speed, o.hostile > 0, w.ctx.world.zoneAt(p.position)?.name ?? null);
    } else {
      // Co-op: one look at each living player, into their own notebook.
      for (const c of crowd) {
        const p = c.player;
        if (!p.alive) continue;
        const speed = Math.hypot(p.velocity.x, p.velocity.y * 0.5, p.velocity.z);
        this.bookOf(c).sample(WATCH_EVERY, p.position.x, p.position.y, p.position.z, speed, o.hostile > 0, w.ctx.world.zoneAt(p.position)?.name ?? null);
      }
    }
    this.watchEars();
    this.keepAway(now);
    this.status('uplink', this.callInDelay > 0);
  }

  // -------------------------------------------------------------------------------------------
  // Shared by everything in this folder
  // -------------------------------------------------------------------------------------------

  /** A blast of the Commander's making, on the floor at `at`. */
  boom(at: THREE.Vector3, radius: number, damage: number, cause: string): void {
    const { ctx } = this.w;
    _b.copy(at);
    _b.y += 0.7;
    this.cause = cause;
    ctx.combat.explode(_b, { radius, damage, kind: 'enemy', source: cause, team: 'enemy' });
    this.cause = null;
  }

  /** Damage that is no blast, and still the Commander's fault. `victim` is who it caught: in co-op any player (`hostPlayers`), not only the host's. */
  hurt(amount: number, from: THREE.Vector3, cause: string, victim: PlayerSystem = this.w.ctx.player): void {
    this.cause = cause;
    victim.takeDamage({ amount, from, type: 'crush', source: cause });
    this.cause = null;
  }

  /** Something of his the player broke or got out of, for what he says after the round. */
  noted(what: keyof Tally, n = 1): void {
    this.book().round[what] += n;
  }

  /** A line from lines.ts over the squad radio. */
  radio(id: string, s: Soldier | null, vars?: Readonly<Record<string, string>>): void {
    if (this.disabled) return;
    const line = radioLine(id);
    if (!line) return;
    let text = line.text;
    if (vars) for (const key in vars) text = text.replaceAll(`{${key}}`, vars[key]!);
    const clip = vars?.room ? `${id}~${vars.room}` : id;
    this.o.comms.relay(text, s, null, clip, true);
  }

  /** The Commander himself on the open channel. */
  bark(id: string): void {
    if (this.disabled) return;
    this.w.ctx.events.emit('commander:bark', { id });
  }

  status(flag: StatusFlag, on: boolean): void {
    if (this.disabled) return;
    if ((this.flags.get(flag) ?? false) === on) return;
    this.flags.set(flag, on);
    this.w.ctx.events.emit('commander:status', { flag, on });
  }

  /** Can a shell come down on `at`? Always, on a map with no roofs. */
  open(at: THREE.Vector3): boolean {
    // The exosuit's plates are world too, and he is not indoors for standing in it.
    const exo = this.person?.exo;
    return !this.roofed || !isUnderRoof(this.w.ctx.physics, at, at.y + SKY_LOOK, exo ? c => !exo.owns(c) : undefined);
  }

  /** Is anybody standing where a shell can land? */
  anyoneOut(): boolean {
    const crowd = this.o.crowd?.players();
    if (!crowd) return this.open(this.w.player.position);
    for (const p of crowd) if (p.player.alive && this.open(p.player.position)) return true;
    return false;
  }

  /**
   * Writes a place inside the gate furthest from the player. A map that marks no gates (the Office) is entered where its men walk in,
   * as the Outpost has it (`Outpost.gates`). `fits` may turn a place down.
   */
  farGate(out: THREE.Vector3, fits?: (at: THREE.Vector3) => boolean): boolean {
    const { world } = this.w.ctx;
    const nav = world.nav;
    const kind = world.spawnPoints.some(g => g.kind === 'gate') ? 'gate' : 'ground';
    let best = -Infinity;
    let found = false;
    for (const g of world.spawnPoints) {
      if (g.kind !== kind) continue;
      // Co-op: furthest from every player, which is furthest from the nearest of them.
      const d = this.o.playerDistance(g.position) + rand(0, 8);
      if (d <= best) continue;
      // A few metres in from the gate, so the crew are not standing in the road the next squad walks through.
      _a.copy(g.position).multiplyScalar(0.86);
      if (!nav.nearest(_a, 6, _b) || (fits && !fits(_b))) continue;
      out.copy(_b);
      best = d;
      found = true;
    }
    return found;
  }

  /** Everything in play right now, in one read, for bots and tests. */
  describe(): Record<string, unknown> {
    const count: Record<string, number> = {};
    for (const u of this.units.list) count[u.kind] = (count[u.kind] ?? 0) + 1;
    const devices: Record<string, number> = {};
    for (const d of this.devices.live) devices[d.kind] = (devices[d.kind] ?? 0) + 1;
    return { wave: this.wave, traps: { set: this.sappers.set, asked: this.sappers.asked }, ambush: this.ambush.state, phase: this.phase, fielded: [...this.fielded], teams: [...this.teams], units: count, devices, mortar: this.mortars.stage, missions: this.mortars.missions, jammed: this.jam.jammed, cloaked: this.cloakers.cloaks.filter(k => k.on).length };
  }
}

