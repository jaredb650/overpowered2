/**
 * When the Overtime net rows are said (the approved script, sections 1.3, 2's net replies, 4, plus Stage 2D tactics on the net
 * and Stages 3W–7W troops, bosses, strikes, machine rounds, and tank drops): the triggers, wired to the Overtime events and
 * chatter facts.
 *
 * - Handover (1.3): while Theatre's first page is up, one survivor on the net, maybe one "Quiet. He's listening."
 * - Authorisation replies (2): the first time a troop arrives, the General's order to it on the net, then its man answers (and the
 *   Weapons Team's loader, the Linked Pair's second man).
 * - Theatre on the net (4b): at most one exchange a round, not every round.
 * - Orders (4c): `order(squad, drill)` from the orders driver says his order; `obeyed(id)` has the squad answer as it moves.
 * - Fear (4d) and "they keep sending us" (4e): `flags()` gives the briefing and quiet moments `theatreHeard` and `overtimeLate`.
 * - Troops (4f to 4l): near a living troop now and then, when one dies, is taken, bursts, sets up or loses its gun.
 * - Stage 2D Tactics: `overtime:order` (platoon leader / sergeant orders + squad acks), `overtime:scheme` (4-voice habit calls),
 *   and `overtime:fact` (`platoonLeaderDown` leader-down & sergeant-succession calls + habit facts).
 * - Stages 4W–7W: `overtime:boss` (Captured Frame / W.O. Rook & Provost Marshal), `overtime:strike` / `overtime:strikeCancelled`
 *   (Air Liaison & squad warnings), `overtime:machine` (Helicopter / Jets / Combined), `overtime:tankDrop` & `overtime:canopy`.
 *
 * Rounds 1–10 gating: `flags()` returns `{}` whenever `round < FIRST_OT_ROUND`, and non-handover Overtime scheduling never fires
 * during Rounds 1–10.
 */
import type { CommsBubbleStyle } from '../events';
import {
  FIRST_OT_ROUND,
  type BossKind, type CanopyState, type ChatterFact, type DropOutcome, type FramePart,
  type HabitRead, type MachineKind, type OrderBy, type ProvostSegment, type SchemeId,
  type SquadTask, type StrikeOrder, type TankDropPhase, type TroopId,
} from './plan';

/** The concepts of the Overtime rows (added to `CommsKind` with the rows). */
export type OtConcept =
  // Stage 1D (30 concepts)
  | 'otHandover' | 'otHandoverHush' | 'otAuthOrder' | 'otAuthReply' | 'otAuthReply2' | 'otBrief' | 'otBriefAsk' | 'otBriefAnswer'
  | 'otBriefMore' | 'otNetAsk' | 'otNetReply' | 'otNetCall' | 'otNetAnswer' | 'otNetClose' | 'otOrder' | 'otOrderAck' | 'otFear'
  | 'otFearAnswer' | 'otSending' | 'otSendingAnswer' | 'otTroopRumour' | 'otTroopRumourAnswer' | 'otTroopNear' | 'otTroopNearAnswer'
  | 'otTroopDown' | 'otTroopDownAnswer' | 'otTroopTaken' | 'otTroopTakenAnswer' | 'otTroopBurst' | 'otItem9Ask'
  // Stage 2D (5 concepts)
  | 'otPlatoonOrder' | 'otPlatoonAck' | 'otPlatoonLeaderDown' | 'otPlatoonSergeantUp' | 'otHabitCall'
  // Stages 3W–7W (24 concepts)
  | 'otFlamerOwn' | 'otFlamerSquad' | 'otMoraleReg' | 'otMoraleSquad' | 'otOpticCall' | 'otOpticSquad'
  | 'otLinkedCall' | 'otLinkedSquad' | 'otGunTeamCall' | 'otGunTeamSquad' | 'otItem9Squad' | 'otTroopNet'
  | 'otFrameBoss' | 'otFrameSquad' | 'otProvostBoss' | 'otProvostSquad' | 'otBossNet'
  | 'otLiaisonCall' | 'otStrikeWarn' | 'otStrikeNet'
  | 'otMachineCall' | 'otMachineNet'
  | 'otTankDropCall' | 'otTankDropNet';

export type OrderDrill = 'flank' | 'frag' | 'flash' | 'cutOff' | 'rush' | 'baseOfFire';

export interface Where {
  x: number;
  y: number;
  z: number;
}

/** Who says a trooper's row: a given man, the nearest man within `radius` of a place, or any man on the net. */
export type Who = { id: number } | { near: Where; radius: number; not?: number } | { any: true; not?: number };

/** What was said: who said it, the row's criteria (for its follow-up) and its seconds on the air. */
export interface Said {
  speaker: number;
  criteria: Readonly<Record<string, boolean>>;
  /** The flag its answer needs (the row's `follow`), if it has one. */
  follow?: string;
  seconds: number;
}

/** Options for emitting a named specialist, boss, crew, or platoon-leader radio line. */
export interface SpecialVoiceOpts {
  speaker?: string;
  squad?: string;
  slots?: Record<string, string>;
  voice?: string;
  bubble?: CommsBubbleStyle;
}

export interface NetVoice {
  /** A trooper says a row of this concept that fits `flags`, or nobody can (null). */
  trooper(concept: OtConcept, who: Who, flags: Record<string, boolean>, slots?: Record<string, string>): Said | null;
  /** The General says a row of his on the net. Seconds on the air, or -1. */
  theatre(concept: OtConcept, flags: Record<string, boolean>, slots?: Record<string, string>): number;
  /** Optional named specialist / platoon leader / boss / air-crew / tank-commander radio line. Seconds on the air, or -1. */
  special?(concept: OtConcept, flags: Record<string, boolean>, opts?: SpecialVoiceOpts): number;
  /** Where a man is, or null once gone. */
  body(id: number): Where | null;
  /** 0 to 1. */
  roll(): number;
}

export interface NetBus {
  on<K extends keyof NetEvents>(type: K, fn: (e: NetEvents[K]) => void): () => void;
}
interface NetEvents {
  'commander:fulfilled': unknown;
  'overtime:round': { round: number };
  'overtime:troop': { troop: TroopId; id: number; state: 'arrived' | 'dead' | 'captured' };
  'overtime:fact': { fact: ChatterFact; on: boolean };
  'overtime:disconnect': { id: number; clean: boolean };
  'overtime:order': {
    squad: string; task: SquadTask; scheme: SchemeId; place: string | null; target: string | null; by: OrderBy; movesAt: number;
  };
  'overtime:scheme': { scheme: SchemeId; target: string | null; habit: HabitRead | null; on: boolean };
  'overtime:boss': {
    kind: BossKind; ordinal: number; state: 'arrived' | 'part' | 'segment' | 'pilotOut' | 'dead' | 'captured';
    part: FramePart | null; segment: ProvostSegment | null;
  };
  'overtime:strike': StrikeOrder;
  'overtime:strikeCancelled': { id: number };
  'overtime:machine': { kind: MachineKind; id: number; state: 'inbound' | 'engaged' | 'leaving' | 'gone' | 'downed' };
  'overtime:tankDrop': { pad: string; phase: TankDropPhase; canopiesShot: number; outcome: DropOutcome | null };
  'overtime:canopy': { owner: 'man' | 'pallet'; id: number; canopy: number; state: CanopyState };
}

/** Seconds from the Commander's death to Theatre's first page (his last words and the Council's receipt), then a moment. */
export const HANDOVER_NET_AFTER = 11;
/** The chance a round has one exchange with Theatre on the net, and when in the round it may come. */
export const NET_CHANCE = 0.4;
export const NET_FROM: readonly [number, number] = [30, 90];
/** Seconds between lines near a living troop (per troop), and how near. */
export const NEAR_GAP: readonly [number, number] = [35, 60];
const NEAR_RADIUS = 14;
const DEAD_RADIUS = 25;
/** "They keep sending us" from this round. */
export const LATE_FROM = 13;
const STEP = 0.5;
/** Two men of one troop arriving this close together are one unit (a pair, a gun team). */
const SAME_UNIT = 1.5;
/** Minimum seconds between repeated calls of the same habit on the net. */
const HABIT_COOLDOWN = 25;

/** The fact a living troop sets, and what the near lines are about. */
const NEAR_FACT: Readonly<Partial<Record<ChatterFact, TroopId>>> = {
  officerUp: 'moraleOfficer', eyeUp: 'optic', ourFlamer: 'flameTrooper', twinsUp: 'linkedPair', item9Out: 'item9', observerUp: 'airLiaison',
};
/** Maps Stage 2D habit ChatterFacts to their `otHabitCall` flag keys. */
const HABIT_FACT_KEY: Readonly<Partial<Record<ChatterFact, string>>> = {
  wallShooting: 'wallShooting',
  swordRush: 'swordRush',
  playerFlamer: 'flamethrower',
  favouriteDoor: 'routes',
  campSpot: 'campRoom',
};
const AUTHORISED: ReadonlySet<TroopId> = new Set<TroopId>(['moraleOfficer', 'optic', 'airLiaison', 'flameTrooper', 'weaponsTeam', 'linkedPair']);
const ANSWER: Readonly<Partial<Record<OtConcept, OtConcept>>> = {
  otTroopRumour: 'otTroopRumourAnswer', otTroopNear: 'otTroopNearAnswer', otTroopDown: 'otTroopDownAnswer',
  otTroopTaken: 'otTroopTakenAnswer', otFear: 'otFearAnswer', otSending: 'otSendingAnswer', otBriefAsk: 'otBriefAnswer',
};

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

interface Job {
  at: number;
  run: () => number;
  /** A scripted answer refused (his squad was talking) is asked again a second later, this many more times. */
  tries: number;
}
/** How often and how many more times a scripted answer is asked for when a man cannot say it yet (6 s total). */
const ANSWER_RETRY = 0.25;
const ANSWER_TRIES = 24;

export class OvertimeNet {
  private now = 0;
  private nextBossCue = 0;
  private provostIntro = 0;
  private round = 0;
  private readonly jobs: Job[] = [];
  private theatreHeard = false;
  private netAt = Infinity;
  private readonly authorised = new Set<TroopId>();
  /** Living troops: id -> troop. */
  private readonly troops = new Map<number, TroopId>();
  private readonly nearAt = new Map<TroopId, number>();
  private readonly facts = new Set<ChatterFact>();
  /** The last arrival of each troop, to find a unit's second man. */
  private readonly lastIn = new Map<TroopId, { id: number; at: number }>();
  /** Per-habit debounce timestamp so `overtime:scheme` and `overtime:fact` never double-call the same habit. */
  private readonly habitAt = new Map<string, number>();
  /** Pallet canopies shot per drop id for 1/2/3 Tank Commander callouts. */
  private readonly palletShot = new Map<number, number>();
  /** This run's round 11 briefing (1 to 4), drawn once. */
  private take = 0;
  private readonly offs: (() => void)[] = [];

  constructor(events: NetBus | null, private readonly voice: NetVoice, private readonly offering: () => boolean = () => true) {
    if (!events) return;
    this.offs.push(
      events.on('commander:fulfilled', () => { if (this.offering()) this.later(HANDOVER_NET_AFTER, () => this.handover()); }),
      events.on('overtime:round', e => this.roundStarts(e.round)),
      events.on('overtime:troop', e => this.troop(e.troop, e.id, e.state)),
      events.on('overtime:fact', e => this.fact(e.fact, e.on)),
      events.on('overtime:disconnect', e => this.disconnect(e.id, e.clean)),
      events.on('overtime:order', e => this.platoonOrder(e)),
      events.on('overtime:scheme', e => this.schemeChanged(e)),
      events.on('overtime:boss', e => this.bossEvent(e)),
      events.on('overtime:strike', e => this.strikeOrdered(e)),
      events.on('overtime:strikeCancelled', () => this.strikeCancelled()),
      events.on('overtime:machine', e => this.machineEvent(e)),
      events.on('overtime:tankDrop', e => this.tankDropEvent(e)),
      events.on('overtime:canopy', e => this.canopyEvent(e)),
    );
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
  }

  reset(): void {
    this.now = this.round = this.take = this.nextBossCue = 0;
    this.provostIntro++;
    this.jobs.length = 0;
    this.theatreHeard = false;
    this.netAt = Infinity;
    this.authorised.clear();
    this.troops.clear();
    this.nearAt.clear();
    this.facts.clear();
    this.lastIn.clear();
    this.habitAt.clear();
    this.palletShot.clear();
  }

  /** True once Overtime (Round 11+) has started. Always false in Rounds 1–10. */
  isActive(): boolean {
    return this.round >= FIRST_OT_ROUND;
  }

  /** For the briefing and the quiet moments: Overtime, this run's round 11 take, the General heard this round, the later rounds. */
  flags(): Record<string, boolean> {
    if (this.round < FIRST_OT_ROUND) return {};
    if (this.take === 0) this.take = 1 + Math.min(3, Math.floor(this.voice.roll() * 4));
    const f: Record<string, boolean> = { overtime: true, [`otTake${this.take}`]: true };
    if (this.theatreHeard) f.theatreHeard = true;
    if (this.round >= LATE_FROM) f.overtimeLate = true;
    // A troop's rumour belongs to the briefing of a round it is in.
    for (const t of new Set(this.troops.values())) f[t] = true;
    return f;
  }

  /** The orders driver: the General tells a squad to do a drill. Seconds on the air, or -1. */
  order(squad: string, drill: OrderDrill): number {
    return this.general('otOrder', { [drill]: true }, { squad });
  }

  /** The squad he spoke to has started: its man answers. */
  obeyed(id: number): void {
    this.voice.trooper('otOrderAck', { id }, {});
  }

  /** A Flame Trooper's tanks burst (his builder). */
  burst(at: Where): void {
    this.trooperSay('otTroopBurst', { near: at, radius: DEAD_RADIUS }, { flameTrooper: true, burst: true });
  }

  update(dt: number): void {
    this.now += dt;
    for (let i = 0; i < this.jobs.length; i++) {
      const j = this.jobs[i]!;
      if (this.now < j.at) continue;
      this.jobs.splice(i--, 1);
      if (j.run() < 0 && j.tries > 0) this.jobs.push({ at: this.now + ANSWER_RETRY, run: j.run, tries: j.tries - 1 });
    }
    if (this.now >= this.netAt) {
      this.netAt = Infinity;
      this.netExchange();
    }
    for (const [fact, troop] of Object.entries(NEAR_FACT) as [ChatterFact, TroopId][]) {
      if (!this.facts.has(fact) || this.now < (this.nearAt.get(troop) ?? 0)) continue;
      this.nearAt.set(troop, this.now + this.gap(NEAR_GAP));
      const id = [...this.troops].find(([, t]) => t === troop)?.[0];
      const at = id === undefined ? null : this.voice.body(id);
      if (at) this.trooperSay('otTroopNear', { near: at, radius: NEAR_RADIUS, not: id }, { [troop]: true, near: true });
    }
  }

  private roundStarts(round: number): void {
    if (round < FIRST_OT_ROUND) {
      this.round = 0;
      this.netAt = Infinity;
      return;
    }
    this.round = round;
    this.nextBossCue = 0;
    this.provostIntro++;
    this.theatreHeard = false;
    this.palletShot.clear();
    this.netAt = this.voice.roll() < NET_CHANCE ? this.now + this.gap(NET_FROM) : Infinity;
  }

  private handover(): number {
    const said = this.voice.trooper('otHandover', { any: true }, {});
    if (said && this.voice.roll() < 0.5) this.later(said.seconds + STEP, () => this.trooperSay('otHandoverHush', { any: true, not: said.speaker }, {}));
    return said ? said.seconds : -1;
  }

  private troop(troop: TroopId, id: number, state: 'arrived' | 'dead' | 'captured'): void {
    if (state === 'arrived') {
      this.troops.set(id, troop);
      const prev = this.lastIn.get(troop);
      this.lastIn.set(troop, { id, at: this.now });
      if (!AUTHORISED.has(troop)) return;
      if (this.authorised.has(troop)) {
        // The second man of the unit whose order was just given answers after the first.
        if (prev && this.now - prev.at <= SAME_UNIT && (troop === 'weaponsTeam' || troop === 'linkedPair')) this.second = { troop, id };
        return;
      }
      this.authorised.add(troop);
      this.second = null;
      const s = this.general('otAuthOrder', { [troop]: true });
      if (s < 0) return;
      this.later(s + STEP, () => {
        const a = this.voice.trooper('otAuthReply', { id }, { [troop]: true });
        if (!a) return -1;
        this.later(a.seconds + 0.2, () => {
          const two = this.second?.troop === troop ? this.second.id : null;
          return two === null ? -1 : (this.voice.trooper('otAuthReply2', { id: two }, { [troop]: true })?.seconds ?? -1);
        }, ANSWER_TRIES);
        return a.seconds;
      }, ANSWER_TRIES);
      return;
    }
    this.troops.delete(id);
    if (![...this.troops.values()].includes(troop)) for (const [f, t] of Object.entries(NEAR_FACT)) if (t === troop) this.facts.delete(f as ChatterFact);
    // A pair's deaths are the disconnect's to talk about.
    if (troop === 'linkedPair') return;
    const at = this.voice.body(id);
    const who: Who = at ? { near: at, radius: DEAD_RADIUS, not: id } : { any: true, not: id };
    if (state === 'dead') this.trooperSay('otTroopDown', who, { [troop]: true, troopDead: true });
    else this.trooperSay('otTroopTaken', who, { [troop]: true, captured: true });
  }

  private second: { troop: TroopId; id: number } | null = null;

  private fact(fact: ChatterFact, on: boolean): void {
    if (!on) {
      const wasOn = this.facts.delete(fact);
      // Stage 2D: once the 20s leaderless gap ends (`platoonLeaderDown` flips off), the Sergeant announces succession.
      if (wasOn && fact === 'platoonLeaderDown') {
        this.saySpecialOrTrooper('otPlatoonSergeantUp', { sergeantUp: true }, {
          speaker: 'Platoon Sergeant', squad: 'Platoon', bubble: 'rank',
        });
      }
      return;
    }
    const fresh = !this.facts.has(fact);
    this.facts.add(fact);
    if (!fresh) return;
    if (fact === 'gunUp') this.trooperSay('otTroopNear', this.nearTroop('weaponsTeam'), { weaponsTeam: true, gunUp: true });
    else if (fact === 'playerHasGun') this.trooperSay('otTroopTaken', { any: true }, { weaponsTeam: true, playerHasGun: true });
    else if (fact === 'platoonLeaderDown') {
      if (this.trooperSay('otPlatoonLeaderDown', { any: true }, { platoonLeaderDown: true }) < 0) {
        this.later(STEP, () => this.trooperSay('otPlatoonLeaderDown', { any: true }, { platoonLeaderDown: true }), ANSWER_TRIES);
      }
    } else if (HABIT_FACT_KEY[fact]) {
      this.sayHabit(HABIT_FACT_KEY[fact]!);
    } else {
      const troop = NEAR_FACT[fact];
      // The first near line waits its gap: they have only just arrived.
      if (troop && !this.nearAt.has(troop)) this.nearAt.set(troop, this.now + this.gap(NEAR_GAP) / 2);
    }
  }

  private disconnect(id: number, clean: boolean): void {
    const at = this.voice.body(id);
    const who: Who = at ? { near: at, radius: DEAD_RADIUS, not: id } : { any: true, not: id };
    this.trooperSay('otTroopDown', who, { linkedPair: true, [clean ? 'bothDead' : 'oneDead']: true });
  }

  /** Stage 2D: Platoon leader (or sergeant) order on the net, followed by a crisp squad acknowledgement. */
  private platoonOrder(e: NetEvents['overtime:order']): void {
    const flags: Record<string, boolean> = { [e.task]: true, [e.scheme]: true };
    if (e.task === 'holdAngle') flags.holdAngles = true;
    if (e.place) flags.hasPlace = true;
    if (e.by === 'sergeant') flags.sergeant = true;
    const slots: Record<string, string> = { squad: e.squad };
    if (e.place) slots.place = e.place;
    const secs = this.saySpecialOrTrooper('otPlatoonOrder', flags, {
      speaker: e.by === 'sergeant' ? 'Platoon Sergeant' : 'Platoon Leader',
      squad: 'Platoon',
      slots,
      bubble: 'rank',
    });
    if (secs > 0) {
      const ackFlags: Record<string, boolean> = { [e.task]: true };
      if (e.by === 'sergeant') ackFlags.sergeant = true;
      this.later(secs + STEP, () => this.voice.trooper('otPlatoonAck', { any: true }, ackFlags, { squad: e.squad })?.seconds ?? -1, ANSWER_TRIES);
    }
  }

  /** Stage 2D: Platoon adopts a scheme in response to a read player habit — a trooper calls the habit in their voice. */
  private schemeChanged(e: NetEvents['overtime:scheme']): void {
    if (!e.on || !e.habit) return;
    this.sayHabit(e.habit);
  }

  private sayHabit(habit: string): number {
    const last = this.habitAt.get(habit) ?? -Infinity;
    if (this.now - last < HABIT_COOLDOWN) return -1;
    const flags: Record<string, boolean> = { [habit]: true };
    if (habit === 'camping') flags.campRoom = true;
    else if (habit === 'campRoom') flags.camping = true;
    else if (habit === 'sonar') flags.sonarShift = true;
    else if (habit === 'sonarShift') flags.sonar = true;
    const s = this.trooperSay('otHabitCall', { any: true }, flags);
    if (s >= 0) {
      this.habitAt.set(habit, this.now);
      return s;
    }
    this.later(STEP, () => {
      if (this.now - (this.habitAt.get(habit) ?? -Infinity) < HABIT_COOLDOWN) return 0;
      const r = this.trooperSay('otHabitCall', { any: true }, flags);
      if (r >= 0) this.habitAt.set(habit, this.now);
      return r;
    }, ANSWER_TRIES);
    return -1;
  }

  /** Moves share airtime. A lost system or a stage change can cut a move short. */
  bossCue(kind: BossKind, flags: Record<string, boolean>, important = false): number {
    if (!this.isActive() || (!important && this.now < this.nextBossCue)) return -1;
    const frame = kind === 'capturedFrame';
    const seconds = this.voice.special?.(frame ? 'otFrameBoss' : 'otProvostBoss', { [kind]: true, ...flags },
      frame ? { speaker: 'W.O. Rook', squad: 'Frame' } : { speaker: 'Provost Marshal', squad: 'Provost' }) ?? -1;
    if (seconds > 0) this.nextBossCue = this.now + Math.max(3.5, seconds + STEP);
    return seconds;
  }

  private bossEvent(e: NetEvents['overtime:boss']): void {
    if (e.kind === 'capturedFrame') {
      if (e.state === 'arrived' || e.state === 'pilotOut') {
        const arrival = e.state === 'arrived';
        const seconds = this.bossCue(e.kind, arrival ? { arrived: true } : { pilotOut: true, hullZero: true }, true);
        this.later(Math.max(0, seconds) + STEP, () => this.trooperSay('otFrameSquad', { any: true },
          { capturedFrame: true, [arrival ? 'near' : 'pilotOut']: true }), ANSWER_TRIES);
      } else if (e.state === 'part' && e.part && e.part !== 'canopy' && !e.part.endsWith('Leg')) {
        // Leg count and canopy stage are known to the individual Frame.
        this.bossCue(e.kind, { partBreak: true, [`part${cap(e.part)}`]: true }, true);
      } else if (e.state === 'dead' || e.state === 'captured') {
        const dead = e.state === 'dead';
        const seconds = this.bossCue(e.kind, { [dead ? 'killed' : 'captured']: true }, true);
        this.later(Math.max(0, seconds) + STEP, () => this.trooperSay('otFrameSquad', { any: true },
          { capturedFrame: true, [dead ? 'bossDead' : 'bossCaptured']: true }), ANSWER_TRIES);
      }
      return;
    }

    const intro = ++this.provostIntro;
    if (e.state === 'arrived') {
      // Leave room for Whitcombe. The actual run counts are displayed by the manager.
      const delay = e.ordinal === 1 ? 7.9 : 5;
      this.nextBossCue = this.now + delay;
      this.later(delay, () => {
        if (this.provostIntro !== intro) return 0;
        const seconds = this.bossCue('provost', { segmentChange: true, segCaution: true }, true);
        this.later(Math.max(0, seconds) + STEP, () => this.trooperSay('otProvostSquad', { any: true },
          { provost: true, detail: true }), ANSWER_TRIES);
        return seconds;
      });
    } else if (e.state === 'segment' && e.segment) {
      this.bossCue('provost', { segmentChange: true, [`seg${cap(e.segment)}`]: true }, true);
    } else if (e.state === 'dead') {
      this.later(3.5, () => this.trooperSay('otProvostSquad', { any: true }, { provost: true, bossDead: true }), ANSWER_TRIES);
    }
  }

  /** Stage 5W: Air Liaison strike marks, squad warnings, and cancelled blind missions. */
  private strikeOrdered(e: StrikeOrder): void {
    const strikeFlag = `strike${cap(e.kind)}`;
    const liaisonFlags: Record<string, boolean> = { airLiaison: true, [strikeFlag]: true, strikeMark: e.accurate, observerUp: e.accurate };
    const s = this.saySpecialOrTrooper('otLiaisonCall', liaisonFlags, { speaker: 'Air Liaison', squad: 'Air Net' });
    this.later(Math.max(STEP, s > 0 ? s + STEP : STEP), () => this.trooperSay('otStrikeWarn', { any: true }, { [strikeFlag]: true }), ANSWER_TRIES);
  }

  private strikeCancelled(): void {
    this.saySpecialOrTrooper('otLiaisonCall', { airLiaison: true, observerUp: false }, { speaker: 'Air Liaison', squad: 'Air Net' });
  }

  /** Stage 6W: Attack Helicopter & Strike Jet machine round net callouts. */
  private machineEvent(e: NetEvents['overtime:machine']): void {
    if (e.kind === 'tank') return; // Handled by Stage 7W tankDropEvent / canopyEvent
    const mFlag = e.kind === 'helicopter' ? 'machineHeli' : 'machineJet';
    const sFlag = `state${cap(e.state)}`;
    const flags: Record<string, boolean> = { [mFlag]: true, [sFlag]: true };
    if (e.state === 'inbound' || e.state === 'downed') {
      const g = this.general('otMachineCall', flags);
      if (g >= 0) {
        this.later(g + STEP, () => this.saySpecialOrTrooper('otMachineCall', flags, {
          speaker: e.kind === 'helicopter' ? 'Gunship Crew' : 'Strike Flight',
          squad: 'Air Net',
          voice: e.kind === 'helicopter' ? 'tchief' : 'pvet',
        }), ANSWER_TRIES);
        return;
      }
    }
    this.saySpecialOrTrooper('otMachineCall', flags, {
      speaker: e.kind === 'helicopter' ? 'Gunship Crew' : 'Strike Flight',
      squad: 'Air Net',
      voice: e.kind === 'helicopter' ? 'tchief' : 'pvet',
    });
  }

  /** Stage 7W: Tank Drop net exchanges, Tank Commander landing reports, and squad reactions. */
  private tankDropEvent(e: NetEvents['overtime:tankDrop']): void {
    if (e.phase === 'planeInbound') {
      const g = this.general('otTankDropNet', { tankDrop: true, planeInbound: true, otEx7a_1_1: true, turn1: true });
      this.later(Math.max(STEP, g > 0 ? g + STEP : STEP), () => this.trooperSay('otTankDropCall', { any: true }, { tankDrop: true, squadReaction: true, planeInbound: true }), ANSWER_TRIES);
    } else if (e.phase === 'wrecked') {
      const g = this.general('otTankDropNet', { tankDrop: true, outcomeWreck: true, otEx7a_4_1: true, turn1: true });
      this.later(Math.max(STEP, g > 0 ? g + STEP : STEP), () => this.trooperSay('otTankDropCall', { any: true }, { tankDrop: true, squadReaction: true, wrecked: true }), ANSWER_TRIES);
    } else if (e.phase === 'landed' || e.phase === 'fighting') {
      const t = this.saySpecialOrTrooper('otTankDropNet', { tankDrop: true, otEx7a_2_1: true, turn1: true }, {
        speaker: 'Tank Commander', squad: 'Armour', voice: 'tsgt',
      });
      if (t >= 0) {
        this.later(t + STEP, () => this.general('otTankDropNet', { tankDrop: true, otEx7a_2_1: true, turn2: true, otEx7a_2_1_t2: true }), ANSWER_TRIES);
      }
    }
  }

  private canopyEvent(e: NetEvents['overtime:canopy']): void {
    if (e.owner !== 'pallet' || e.state !== 'shot') return;
    const count = Math.min(3, (this.palletShot.get(e.id) ?? 0) + 1);
    this.palletShot.set(e.id, count);
    this.saySpecialOrTrooper('otTankDropCall', { tankDrop: true, [`canopyShot${count}`]: true }, {
      speaker: 'Tank Commander', squad: 'Armour', voice: 'tsgt',
    });
  }

  /** One exchange with Theatre on the net: a squad asks, or he calls a squad. */
  private netExchange(): void {
    const n = 1 + Math.min(7, Math.floor(this.voice.roll() * 8));
    const flag = { [`otNet${n}`]: true };
    if (n <= 4) {
      const ask = this.voice.trooper('otNetAsk', { any: true }, flag);
      if (ask) this.later(ask.seconds + STEP, () => this.general('otNetReply', flag));
      return;
    }
    const call = this.general('otNetCall', flag);
    if (call < 0 || n === 8) return;
    this.later(call + STEP, () => {
      const a = this.voice.trooper('otNetAnswer', { any: true }, flag);
      if (a && n === 5) this.later(a.seconds + STEP, () => this.general('otNetClose', flag));
      return a ? a.seconds : -1;
    }, ANSWER_TRIES);
  }

  private general(concept: OtConcept, flags: Record<string, boolean>, slots?: Record<string, string>): number {
    const s = this.voice.theatre(concept, flags, slots);
    if (s >= 0) this.theatreHeard = true;
    return s;
  }

  /** Named specialist / crew / platoon-leader radio call, falling back to a trooper voice in test harnesses. */
  private saySpecialOrTrooper(concept: OtConcept, flags: Record<string, boolean>, opts?: SpecialVoiceOpts): number {
    if (this.voice.special) {
      const s = this.voice.special(concept, flags, opts);
      if (s >= 0) return s;
    }
    const said = this.voice.trooper(concept, { any: true }, flags, opts?.slots);
    return said ? said.seconds : -1;
  }

  /** A trooper's row, and its follow-up by another man when the row has one. */
  private trooperSay(concept: OtConcept, who: Who, flags: Record<string, boolean>, slots?: Record<string, string>): number {
    const said = this.voice.trooper(concept, who, flags, slots);
    if (!said) return -1;
    const answer = ANSWER[concept];
    const follow = said.follow;
    if (answer && follow) {
      const where = this.voice.body(said.speaker);
      const next: Who = where ? { near: where, radius: DEAD_RADIUS, not: said.speaker } : { any: true, not: said.speaker };
      this.later(said.seconds + STEP, () => this.voice.trooper(answer, next, { [follow]: true })?.seconds ?? -1, ANSWER_TRIES);
    }
    return said.seconds;
  }

  private nearTroop(troop: TroopId): Who {
    const id = [...this.troops].find(([, t]) => t === troop)?.[0];
    const at = id === undefined ? null : this.voice.body(id);
    return at ? { near: at, radius: NEAR_RADIUS } : { any: true };
  }

  private later(seconds: number, run: () => number, tries = 0): void {
    this.jobs.push({ at: this.now + seconds, run, tries });
  }

  private gap([lo, hi]: readonly [number, number]): number {
    return lo + (hi - lo) * this.voice.roll();
  }
}
