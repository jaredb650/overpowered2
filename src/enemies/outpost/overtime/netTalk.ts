/**
 * When the Overtime trooper rows are said (the approved script, sections 1.3, 2's net replies and 4): the triggers, wired to the
 * Overtime events and chatter facts. The rows themselves are staged in `tools/voice/overtime-rows.json` and go on the end of
 * `chatter/lines.json` after the `chatter-fire` rows; until then nothing makes one of these, and the tests drive it through a stand-in
 * voice. After the merge an adapter over `Comms.say` (a trooper's row) and a Theatre speaker (`voice: gwhit`, the General's rows on
 * the net) is the only new wiring; the briefing and the quiet moments read `flags()`.
 *
 * - Handover (1.3): while Theatre's first page is up, one survivor on the net, maybe one "Quiet. He's listening."
 * - Authorisation replies (2): the first time a troop arrives, the General's order to it on the net, then its man answers (and the
 *   Weapons Team's loader, the Linked Pair's second man).
 * - Theatre on the net (4b): at most one exchange a round, not every round.
 * - Orders (4c): `order(squad, drill)` from the orders driver says his order; `obeyed(id)` has the squad answer as it moves.
 * - Fear (4d) and "they keep sending us" (4e): `flags()` gives the briefing and quiet moments `theatreHeard` and `overtimeLate`.
 * - Troops (4f to 4l): near a living troop now and then, when one dies, is taken, bursts, sets up or loses its gun.
 * A row with a follow-up (its `follow`: `otAsk<n>`, `otSend<n>`, `otFearAsk`) is answered by another man, asked with that flag.
 */
import type { ChatterFact, TroopId } from './plan';

/** The concepts of the Overtime rows (added to `CommsKind` with the rows). */
export type OtConcept =
  | 'otHandover' | 'otHandoverHush' | 'otAuthOrder' | 'otAuthReply' | 'otAuthReply2' | 'otBrief' | 'otBriefAsk' | 'otBriefAnswer'
  | 'otBriefMore' | 'otNetAsk' | 'otNetReply' | 'otNetCall' | 'otNetAnswer' | 'otNetClose' | 'otOrder' | 'otOrderAck' | 'otFear'
  | 'otFearAnswer' | 'otSending' | 'otSendingAnswer' | 'otTroopRumour' | 'otTroopRumourAnswer' | 'otTroopNear' | 'otTroopNearAnswer'
  | 'otTroopDown' | 'otTroopDownAnswer' | 'otTroopTaken' | 'otTroopTakenAnswer' | 'otTroopBurst' | 'otItem9Ask';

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

export interface NetVoice {
  /** A trooper says a row of this concept that fits `flags`, or nobody can (null). */
  trooper(concept: OtConcept, who: Who, flags: Record<string, boolean>, slots?: Record<string, string>): Said | null;
  /** The General says a row of his on the net. Seconds on the air, or -1. */
  theatre(concept: OtConcept, flags: Record<string, boolean>, slots?: Record<string, string>): number;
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

/** The fact a living troop sets, and what the near lines are about. */
const NEAR_FACT: Readonly<Partial<Record<ChatterFact, TroopId>>> = {
  officerUp: 'moraleOfficer', eyeUp: 'optic', ourFlamer: 'flameTrooper', twinsUp: 'linkedPair', item9Out: 'item9', observerUp: 'airLiaison',
};
const AUTHORISED: ReadonlySet<TroopId> = new Set<TroopId>(['moraleOfficer', 'optic', 'airLiaison', 'flameTrooper', 'weaponsTeam', 'linkedPair']);
const ANSWER: Readonly<Partial<Record<OtConcept, OtConcept>>> = {
  otTroopRumour: 'otTroopRumourAnswer', otTroopNear: 'otTroopNearAnswer', otTroopDown: 'otTroopDownAnswer',
  otTroopTaken: 'otTroopTakenAnswer', otFear: 'otFearAnswer', otSending: 'otSendingAnswer', otBriefAsk: 'otBriefAnswer',
};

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
    );
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
  }

  reset(): void {
    this.now = this.round = this.take = 0;
    this.jobs.length = 0;
    this.theatreHeard = false;
    this.netAt = Infinity;
    this.authorised.clear();
    this.troops.clear();
    this.nearAt.clear();
    this.facts.clear();
    this.lastIn.clear();
  }

  /** For the briefing and the quiet moments: Overtime, this run's round 11 take, the General heard this round, the later rounds. */
  flags(): Record<string, boolean> {
    if (this.round === 0) return {};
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
    this.round = round;
    this.theatreHeard = false;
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
      this.facts.delete(fact);
      return;
    }
    const fresh = !this.facts.has(fact);
    this.facts.add(fact);
    if (!fresh) return;
    if (fact === 'gunUp') this.trooperSay('otTroopNear', this.nearTroop('weaponsTeam'), { weaponsTeam: true, gunUp: true });
    else if (fact === 'playerHasGun') this.trooperSay('otTroopTaken', { any: true }, { weaponsTeam: true, playerHasGun: true });
    else {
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

  /** A trooper's row, and its follow-up by another man when the row has one. */
  private trooperSay(concept: OtConcept, who: Who, flags: Record<string, boolean>): number {
    const said = this.voice.trooper(concept, who, flags);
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
