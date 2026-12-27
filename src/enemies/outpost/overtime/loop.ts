/**
 * The Overtime wave loop (plan stage 1, piece 1B). `OutpostWaves` hands every round from 11 on to this once `enterOvertime()` has
 * run (1A calls it when the form is accepted; the dev link `?cmdwave=N&ot=1` calls it at the start).
 *
 * A round: `overtimeRound(n)` gives the men, how many fight at once, the biggest squad and the share of each way in; compose.ts
 * turns that into squads, each with its way. Squads go out one after another, a gap apart, whenever the field has room for them:
 *  - gate: the squad forms at a gate out of sight and walks in one man at a time, as rounds 1 to 10 do;
 *  - rope: a transport (Rooftop's `FastRopeHeli`) flies in on an approach heading, hovers over a hover mark and ropes them down;
 *  - parachute: a drop plane (Rooftop's `ParatrooperSystem`) crosses a drop mark and they come down under canopies.
 * Nobody appears anywhere else: every man is bound to an arrival as he spawns, and `stats.unbound` counts any who is not.
 *
 * Pacing: men fighting, plus men still aboard or walking in, plus the next squad, never pass the round's "at once"; bodies alive
 * never pass 48 (`OT_MAX_ALIVE`). At most two transports and two drop planes are out at once. A squad whose way is busy waits while
 * a later one whose way is free goes, and after `FALLBACK_AFTER` seconds of room and no way free it walks in through a gate.
 *
 * Men stay men: a man is built at round 10's health and damage (`statWave`), whatever the round.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { ACTIVE } from '../../../contracts/select';
import type { Enemy } from '../../Enemy';
import type { EnemyManager } from '../../EnemyManager';
import { eliteRound } from '../elite/arrival';
import { dealSpecialists, ELITE_SPECIALISTS, type EliteSpecialtyId } from '../elite/specialistPlan';
import { ParatrooperSystem } from '../../rooftop/paratroopers';
import type { FastRopeHeli } from '../../vehicles/transport';
import type { Outpost } from '../index';
import { RANK_ORDER, type Rank } from '../rank';
import { soldierOf, type Soldier } from '../soldier';
import { setSquadCap } from '../squad';
import type { OutpostSquad } from '../squad';
import { composeOvertimeRound, type OtSquad, type OtWave, type Seat } from './compose';
import { approachFrom, marksFor, pickMark, stands } from './marks';
import { OvertimeMachines } from './machines';
import {
  ACCEPT_BREAK_SECONDS, FIRST_OT_ROUND, ITEM9_CHANCE, MINI_BOSS_CLEAR_BONUS, OT_MAX_ALIVE, overtimeRound, statWave,
  type DropMark, type HoverMark, type OvertimeMarks, type OvertimeRound, type Point, type RetiredId, type Way,
} from './plan';
import { DEV_TOOLS } from '../../../core/devflags';
import { retireCommander } from './retire';
import { SkySlots } from './sky';
import { OvertimeStrikes } from './strikes';
import { TankDropSystem } from './tankDrop';
import { ProvostMarshalManager } from './bosses/provostMarshal';
import { builderOf, isBuilt, item9Roll, TroopLedger } from './troops';
import { resetAirLiaisons } from './troops/airLiaison';
import { CapturedFrameController } from './bosses/capturedFrame';
import { DuelistManager } from './bosses/duel/duelists';
import './troops/flameTrooper';
import './troops/linkedPair';
import './troops/moraleOfficer';
import './troops/item9';

/** Seconds between men through a gate, and between squads going out (Dread stretches the second, as in rounds 1 to 10). */
const MAN_GAP = 0.55;
const SQUAD_GAP = 3.2;
/**
 * Seconds of break between Overtime rounds, before the supply pod stretches it (to 25 s alone; co-op's team break is its own).
 * The Commander's briefing break (8 + 5), so Whitcombe's commitments have time to be read. A number to tune after playtesting.
 */
export const OT_BREAK_S = 13;
/** Squads looked at past a blocked one. */
const LOOKAHEAD = 5;
/** Seconds with room on the field and no way free before a squad walks in by gate instead. */
const FALLBACK_AFTER = 8;
/** Metres a transport starts out along its approach heading. */
const APPROACH_DIST = 125;
const _herdPos = new THREE.Vector3();
/** Where a later stage wants a squad to land: one of the map's marks by id (rope: a hover mark, parachute: a drop mark), or a
 * point on the ground for a squad walking in (a gate of its choosing, the boss's entrance). */
export type Placement = { mark: string } | { at: Point };

/**
 * Where stage 2 (the smarter squads: a platoon leader and schemes) and the later boss stage plug in. All optional. The loop calls
 * them; it never reads their state except `holdsClear`.
 */
export interface OvertimeHooks {
  /** A round starts, after its squads are composed. Whitcombe's intent and the platoon's plan start here. */
  round?(r: OvertimeRound, wave: OtWave): void;
  /** A squad has formed for its arrival, before its first man is on the field (a rope squad: as its transport comes to the hover). */
  squad?(os: OutpostSquad, sq: OtSquad): void;
  /** A man of the round is on the field, in his seat (compose.ts `Seat`; stage 2 deals the platoon's seats in `round`). */
  man?(s: Soldier, os: OutpostSquad, seat: Seat, index: number): void;
  /** Where this squad lands (the reserve's spot, the one exit left open, a boss's entrance); null leaves it to the loop. A mark
   * that is busy or not of the squad's way is ignored. */
  place?(sq: OtSquad, way: Way, marks: OvertimeMarks | null): Placement | null;
  /** True while no squad may go out (a scheme waiting for its moment). Waiting while held is not counted as a gap. */
  holdsArrivals?(): boolean;
  /** Every frame while Overtime runs. */
  update?(dt: number): void;
  /** The round's boss slot (`r.boss`): the boss stage brings him. Called once as the round starts. */
  boss?(r: OvertimeRound): void;
  /** True while something of theirs must finish before the round may clear (a boss still on the field). */
  holdsClear?(): boolean;
  /** The round is clear. */
  cleared?(r: OvertimeRound): void;
}

/** One squad on its way in, and the men of it seen so far. */
interface Arrival {
  sq: OtSquad;
  index: number;
  way: Way;
  /** Men of this arrival on the field so far, in seat order. */
  entered: number;
  os: OutpostSquad | null;
  heli: FastRopeHeli | null;
  mark: string | null;
}

interface GateStream {
  arrival: Arrival;
  seat: number;
  clock: number;
  at: THREE.Vector3;
  /** `at` is a later stage's chosen entrance, not yet the first man's gate. */
  chosen: boolean;
}

export interface OvertimeStats {
  /** Men on the field by way in, this round. */
  entered: Record<Way, number>;
  /** Squads sent by way in, this round, and how many of those had to walk in by gate instead of their own way. */
  squads: Record<Way, number>;
  fallbacks: number;
  /** Soldiers who appeared bound to no gate, rope or canopy this round. Must stay 0. */
  unbound: number;
  /** Men who never got off a transport that was shot down. */
  lostAboard: number;
  /** Most men fighting at once, most bodies alive, this round. */
  peakHostile: number;
  peakAlive: number;
  /** Longest stretch, in seconds, with a squad waiting, room for it on the field, and nothing sent. */
  longestWait: number;
  item9Rolled: boolean;
  /** Most the enemies-left count (`manager.queued`) ever differed from the men still to come. Must stay 0. */
  queuedDrift: number;
  /** Squads bound only as their first man appeared (the `squad` hook came late). Must stay 0. */
  lateBinds: number;
}

const freshStats = (): OvertimeStats => ({
  entered: { gate: 0, rope: 0, parachute: 0 },
  squads: { gate: 0, rope: 0, parachute: 0 },
  fallbacks: 0,
  unbound: 0,
  lostAboard: 0,
  peakHostile: 0,
  peakAlive: 0,
  longestWait: 0,
  item9Rolled: false,
  queuedDrift: 0,
  lateBinds: 0,
});

const _v = new THREE.Vector3();
const _from = new THREE.Vector3();
const _lz = new THREE.Vector3();

export class OvertimeLoop {
  readonly ledger = new TroopLedger();
  readonly paratroopers: ParatrooperSystem;
  readonly tankDrops: TankDropSystem;
  readonly hooks: OvertimeHooks[] = [];
  /** What is up in the sky, from every piece (sky.ts). Later stages register their aircraft here. */
  readonly sky = new SkySlots();
  /** Stage 5A: enemy sky strikes on the player (shelling, strafe, rocket, bombs) and Air Liaison linkage. */
  readonly strikes: OvertimeStrikes;
  /** Stage 6A: machine rounds (attack helicopters, strike jets, combined arms, and 7A's tank hook). */
  readonly machines: OvertimeMachines;
  /** Stage 4A: Captured Frame & Warrant Officer Rook boss controller (rounds 18, 30, 42...). */
  readonly capturedFrames: CapturedFrameController;
  /** Stage 4B: Boss 2 — The Provost Marshal (rounds 24, 36, 48...). */
  readonly provost: ProvostMarshalManager;
  /** The two swordsmen (rounds 15, 21, 27...). */
  readonly duelists: DuelistManager;
  /** Living Elites allowed this round (outpost/elite/arrival.ts `eliteCap`). */
  eliteCap = 0;
  /** Elite specialists still to come before any comes twice (outpost/elite/specialistPlan.ts). */
  private readonly specialistBag: EliteSpecialtyId[] = [];
  /** Item 9 came this round (his builder brought him). */
  private item9Brought = false;
  /** Overtime has begun (the handover is over). Never goes back for the rest of the run. */
  entered = false;
  round: OvertimeRound | null = null;
  wave: OtWave | null = null;
  stats: OvertimeStats = freshStats();
  /** Item 9's chance this round (0 on a machine or boss round), and the running chance with its pity (`nextItem9Chance`). */
  item9Chance = 0;
  private item9Running = ITEM9_CHANCE;

  private readonly marks: OvertimeMarks | null;
  private queue: Arrival[] = [];
  private stream: GateStream | null = null;
  private readonly air: Arrival[] = [];
  private readonly bySquad = new WeakMap<OutpostSquad, Arrival>();
  private readonly markUsedAt = new Map<string, number>();
  private clock = 0;
  private waited = 0;
  private stuck = 0;
  private roll: () => number = Math.random;

  constructor(private readonly ctx: Ctx, private readonly o: Outpost, private readonly manager: EnemyManager) {
    this.paratroopers = new ParatrooperSystem(ctx, o, manager);
    this.marks = marksFor(ACTIVE.map);
    this.strikes = new OvertimeStrikes(ctx, o, manager, this.sky, this.marks);
    this.provost = new ProvostMarshalManager(ctx, o, manager);
    this.provost.setDoorCoordinator(() => {
      this.o.platoon?.requestHoldDoors(this.o.w.now + 3.0);
    });
    this.addHooks(this.provost.hooks());
    this.duelists = new DuelistManager(ctx, o, manager);
    this.addHooks(this.duelists.hooks());
    if (DEV_TOOLS && typeof window !== 'undefined') {
      (window as unknown as { __otStrikes?: OvertimeStrikes }).__otStrikes = this.strikes;
    }
    this.tankDrops = new TankDropSystem(ctx, manager, this.sky, this.marks);
    this.machines = new OvertimeMachines(ctx, o, manager, this.sky, () => this.marks);
    this.machines.setTankHandler({
      schedule: () => { /* scheduled by OvertimeLoop via tankDrops.onRoundStart */ },
      holdsClear: () => this.tankDrops.holdsClear,
      update: () => { /* ticked by OvertimeLoop via tankDrops.update */ },
      reset: () => { /* reset by OvertimeLoop via tankDrops.reset */ },
      anyDowned: () => this.tankDrops.anyDowned,
    });
    this.addHooks(this.machines);
    this.capturedFrames = new CapturedFrameController(ctx, o, manager);
    this.addHooks({
      boss: r => {
        if (r.boss?.kind === 'capturedFrame') this.capturedFrames.onBossRound(r);
      },
      holdsClear: () => this.capturedFrames.holdsClear(),
      update: dt => this.capturedFrames.update(dt),
    });
    ctx.events.on('enemy:spawned', e => this.onSpawned(e.enemy as Enemy));
  }

  /** Open-ground herd target for Stage 2C's platoon to push players into an active Captured Frame's line of fire. */
  get herdTarget(): Point | null {
    return this.capturedFrames.herdTarget;
  }

  reset(): void {
    this.entered = false;
    this.round = this.wave = null;
    this.stats = freshStats();
    this.item9Chance = 0;
    this.item9Running = ITEM9_CHANCE;
    this.eliteCap = 0;
    this.specialistBag.length = 0;
    this.queue = [];
    this.stream = null;
    this.air.length = 0;
    this.markUsedAt.clear();
    this.clock = this.waited = this.stuck = 0;
    this.paratroopers.reset();
    this.strikes.reset();
    this.provost.reset();
    this.duelists.reset();
    resetAirLiaisons();
    this.tankDrops.reset();
    this.machines.reset();
    this.sky.reset();
    this.capturedFrames.reset();
    this.ledger.reset();
    this.o.gradeRoll = null;
    setSquadCap(0);
  }

  /** Stage 2 and the boss stage: returns a function that takes the hooks off again. */
  addHooks(h: OvertimeHooks): () => void {
    this.hooks.push(h);
    return () => {
      const i = this.hooks.indexOf(h);
      if (i >= 0) this.hooks.splice(i, 1);
    };
  }

  /** The handover is accepted: the Commander's things go, and the break before round 11 begins. Returns the break's length. */
  enter(): number {
    if (this.entered) return ACCEPT_BREAK_SECONDS;
    this.entered = true;
    const retired: readonly RetiredId[] = retireCommander(this.o.commander, this.o);
    this.o.gradeRoll = () => this.gradeOf();
    this.ctx.events.emit('overtime:entered', { retired });
    this.announce(FIRST_OT_ROUND);
    return ACCEPT_BREAK_SECONDS;
  }

  /** Round `n` starts. Returns the men in it. */
  begin(n: number): number {
    const { ctx, o, manager } = this;
    const r = overtimeRound(n);
    this.round = r;
    this.stats = freshStats();
    this.ledger.begin(r);
    setSquadCap(r.biggestSquad);
    // Men stay men: bodies are built at round 10's numbers. Fire rules and training go by the real round.
    manager.setWave(statWave(n));
    o.setWave(n);

    // Item 9: a chance on every ordinary round from 15 (the table's base is 0 on machine and boss rounds), growing while he does
    // not come; never two at once; and nothing at all until his builder exists (troops.ts `item9Roll`).
    const i9 = item9Roll(r.item9Chance, this.item9Running, isBuilt('item9'), this.ledger.alive('item9'), this.roll);
    this.item9Chance = i9.chance;
    this.item9Running = i9.next;
    this.item9Brought = false;
    const c = this.o.commander;
    // Elite Troops (outpost/elite): whole teams, inside the round's men, never more alive than this round allows.
    const elite = eliteRound(n, r.men, this.roll);
    this.eliteCap = elite.cap;
    o.elite?.composeTeams(elite.teams, n);
    // From round 20 some of their seats are specialists (outpost/elite/specialistPlan.ts), each taking a place of the
    // Garrison specialist's he upgrades: the ledger is told before it seats the Garrison's.
    const picked = dealSpecialists(r, elite.teams, this.specialistBag, this.roll, id => this.ledger.room(ELITE_SPECIALISTS[id].troop));
    for (const id of picked) this.ledger.reserve(ELITE_SPECIALISTS[id].troop);
    const wave = composeOvertimeRound(r, {
      roll: this.roll,
      have: new Set(c.fielded.filter(id => c.has(id))),
      seat: sq => this.ledger.seat(sq),
      item9Chance: 0,
      elite: elite.teams,
    });
    wave.item9 = i9.comes;
    this.wave = wave;
    this.stats.item9Rolled = wave.item9;

    // The Commander's kept teams take their posts through his units, by the squad's place in the round.
    c.units.setPlans(wave.squads.map(s => s.plan));
    this.queue = wave.squads.map((sq, index) => ({ sq, index, way: sq.way, entered: 0, os: null, heli: null, mark: null }));
    this.stream = null;
    this.clock = 0.4;
    this.waited = this.stuck = 0;
    manager.queued = wave.men;
    this.strikes.begin(r);
    ctx.events.emit('overtime:round', { round: n, miniBoss: r.miniBoss?.kind ?? null, boss: r.boss?.kind ?? null });
    this.tankDrops.onRoundStart(r, this.roll);
    for (const h of this.hooks) h.round?.(r, wave);
    if (r.boss) for (const h of this.hooks) h.boss?.(r);
    return wave.men;
  }

  /** Men not yet on the field: queued squads, the gate's walkers, and everyone still aboard a transport or a drop plane. */
  get inbound(): number {
    let n = 0;
    for (const a of this.queue) n += a.sq.members.length;
    if (this.stream) n += this.stream.arrival.sq.members.length - this.stream.seat;
    n += this.aboard();
    return n;
  }

  /** Every squad has gone out and every man of them is on the field (or died aboard). */
  get allIn(): boolean {
    return this.queue.length === 0 && this.stream === null && this.aboard() === 0;
  }

  /** The round may clear. */
  get clear(): boolean {
    if (!this.allIn || this.o.hostile > 0 || this.manager.bossDying || this.tankDrops.holdsClear) return false;
    for (const h of this.hooks) if (h.holdsClear?.()) return false;
    return true;
  }

  /** Round clear score: withholds `MINI_BOSS_CLEAR_BONUS` when every aircraft on a machine round departed on fuel instead of being downed. */
  get clearScore(): number {
    const r = this.round;
    if (!r) return 0;
    return this.machines.allMachinesDeparted ? Math.max(0, r.clearScore - MINI_BOSS_CLEAR_BONUS) : r.clearScore;
  }

  /** Every frame, in a round or a break. */
  update(dt: number, spawning: boolean): void {
    this.paratroopers.update(dt);
    this.tankDrops.update(dt);
    this.bindMusters();
    this.pruneAir();
    // Nothing falls out of the sky on a sword fight: the round's strikes wait for the end of it.
    this.strikes.update(dt, spawning && this.round !== null && !this.duelists.active);
    if (spawning && this.round) {
      this.feed(dt);
      const s = this.stats;
      s.peakHostile = Math.max(s.peakHostile, this.o.hostile);
      s.peakAlive = Math.max(s.peakAlive, this.manager.alive.length);
      // The enemies-left count must be exactly the men still to come, whatever way they come by.
      s.queuedDrift = Math.max(s.queuedDrift, Math.abs(this.manager.queued - this.inbound));
    }
    for (const h of this.hooks) h.update?.(dt);
    const herd = this.capturedFrames.herdTarget;
    if (herd && this.o.platoon) {
      _herdPos.set(herd.x, herd.y, herd.z);
      this.o.platoon.requestHerdTo(_herdPos, this.o.w.now + 3.0);
    }
  }

  /** The round is clear: closes the Commander's notebook for it (kept per round, so it stays small) and tells everyone. */
  cleared(n: number): void {
    const r = this.round;
    if (!r) return;
    this.strikes.clearActive();
    this.o.commander.books.closeRound(n);
    this.ctx.events.emit('overtime:cleared', { round: n, special: r.miniBoss !== null || r.boss !== null || r.duel !== null, score: this.clearScore, credits: r.clearCredits });
    for (const h of this.hooks) h.cleared?.(r);
    this.announce(n + 1);
  }

  /** What Whitcombe commits in the break before round `n` (the first time each thing appears). */
  private announce(n: number): void {
    for (const what of overtimeRound(n).commit) this.ctx.events.emit('overtime:commit', { round: n, what });
  }

  /** A squad's training, by the round's shares. */
  private gradeOf(): Rank {
    const shares = this.round?.ranks ?? overtimeRound(FIRST_OT_ROUND).ranks;
    let r = Math.random();
    for (let i = 0; i < shares.length; i++) {
      r -= shares[i]!;
      if (r <= 0 && shares[i]! > 0) return RANK_ORDER[i]!;
    }
    return 'veteran';
  }

  // -------------------------------------------------------------------------------------------
  // Sending squads out
  // -------------------------------------------------------------------------------------------

  private feed(dt: number): void {
    this.streamGate(dt);
    if (this.queue.length === 0) return;
    // A later stage holding every squad for its moment: not a gap, and nothing goes.
    for (const h of this.hooks) if (h.holdsArrivals?.()) return;
    this.clock -= dt;
    const room = this.roomFor();
    // The longest a waiting squad that fits stood with nothing sent (the finish line's "no gap over 20 s").
    let fits = false;
    for (let i = 0; i < Math.min(LOOKAHEAD, this.queue.length); i++) if (this.fits(this.queue[i]!, room)) fits = true;
    if (fits) {
      this.waited += dt;
      this.stats.longestWait = Math.max(this.stats.longestWait, this.waited);
    }
    if (this.clock > 0 || !fits) return;
    for (let i = 0; i < Math.min(LOOKAHEAD, this.queue.length); i++) {
      const a = this.queue[i]!;
      if (!this.fits(a, room) || !this.wayOpen(a.way)) continue;
      this.queue.splice(i, 1);
      this.dispatch(a, a.way);
      if (this.wave?.item9 && !this.item9Brought) this.item9Brought = this.bringItem9();
      return;
    }
    // Room, but every way that fits is busy. After a while the first that fits walks in instead.
    this.stuck += dt;
    if (this.stuck < FALLBACK_AFTER || this.stream) return;
    const i = this.queue.findIndex(a => this.fits(a, room));
    if (i < 0) return;
    const a = this.queue.splice(i, 1)[0]!;
    this.stats.fallbacks++;
    this.dispatch(a, 'gate');
  }

  /** Room on the field for this squad, and for an Elite team under the round's Elite cap too. */
  private fits(a: Arrival, room: number): boolean {
    const men = a.sq.members.length;
    return men <= room && (!a.sq.elite || this.elitesOut() + men <= this.eliteCap);
  }

  /** Elites on the field or already on their way. */
  private elitesOut(): number {
    let n = this.o.elite?.soldiers.length ?? 0;
    const st = this.stream;
    if (st?.arrival.sq.elite) n += st.arrival.sq.members.length - st.seat;
    for (const a of this.air) if (a.sq.elite) n += Math.max(0, a.sq.members.length - a.entered);
    return n;
  }

  /**
   * Men the field can take now: under the round's "at once" and under the 48 bodies, counting everyone already on the way.
   * Prisoners count against "at once" too: one left alone may go back for his gun (prisoners.ts `rearm`) and fight again.
   */
  private roomFor(): number {
    const r = this.round!;
    const coming = this.inboundNotQueued();
    const fighting = this.o.hostile + this.o.prisoners + coming;
    const bodies = this.manager.alive.length + coming;
    return Math.max(0, Math.min(r.atOnce - fighting, OT_MAX_ALIVE - bodies));
  }

  private inboundNotQueued(): number {
    let n = this.aboard();
    if (this.stream) n += this.stream.arrival.sq.members.length - this.stream.seat;
    return n;
  }

  /** Men still aboard our transports and drop planes. */
  private aboard(): number {
    let n = this.paratroopers.pendingCount;
    for (const a of this.air) if (a.heli && a.heli.alive && !a.heli.retired) n += a.heli.onboardCount;
    return n;
  }

  /** Marks with an arrival still on them (a transport with men aboard or on the ropes, men still coming down), or with no floor left: a hard no. */
  private busyMarks(): Set<string> {
    const busy = new Set<string>();
    for (const a of this.air) if (a.mark) busy.add(a.mark);
    if (this.marks && this.ctx.world.lostFloors) {
      for (const m of this.marks.hover) if (!stands(m, this.ctx.world)) busy.add(m.id);
      for (const m of this.marks.drop) if (!stands(m, this.ctx.world)) busy.add(m.id);
    }
    return busy;
  }

  private wayOpen(way: Way): boolean {
    if (way === 'gate') return this.stream === null;
    if (!this.marks || !this.manager.vehicles) return false;
    const busy = this.busyMarks();
    if (way === 'rope') return this.sky.room('transport') && this.marks.hover.some(m => !busy.has(m.id));
    return this.sky.room('dropPlane') && this.marks.drop.some(m => !busy.has(m.id));
  }

  /** A later stage's choice of mark for this squad, if it names a free mark of the right kind. */
  private placed<T extends HoverMark | DropMark>(a: Arrival, way: Way, list: readonly T[], busy: ReadonlySet<string>): T | null {
    for (const h of this.hooks) {
      const p = h.place?.(a.sq, way, this.marks);
      if (!p || !('mark' in p)) continue;
      const m = list.find(k => k.id === p.mark);
      if (m && !busy.has(m.id)) return m;
    }
    return null;
  }

  private dispatch(a: Arrival, way: Way): void {
    const { ctx, o } = this;
    const now = ctx.time.elapsed;
    a.way = way;
    this.waited = this.stuck = 0;
    this.clock = SQUAD_GAP * o.dread.hesitation;
    const marks = this.marks;
    const busy = this.busyMarks();
    const near = (k: HoverMark | DropMark): number => o.playerDistance(_v.set(k.x, k.y, k.z));
    let sent = false;
    if (way === 'rope' && marks && this.manager.vehicles) {
      const m = this.placed(a, way, marks.hover, busy) ?? pickMark(marks.hover, near, this.markUsedAt, now, this.roll, busy);
      if (m) {
        const ap = marks.approaches[Math.floor(this.roll() * marks.approaches.length)]!;
        const from = approachFrom(ap, m.x, m.z, APPROACH_DIST);
        _from.set(from.x, Math.max(from.y, m.y + m.hover + 8), from.z);
        _lz.set(m.x, m.y, m.z);
        const heli = this.manager.vehicles.spawnTransport(_from, _lz, m.y + m.hover, a.sq.members, null);
        a.heli = heli;
        this.sky.add('transport', () => heli.alive && !heli.retired && heli.hasActivePayload);
        a.mark = m.id;
        this.markUsedAt.set(m.id, now);
        this.air.push(a);
        ctx.hud.feed('TRANSPORT INBOUND', '#ffba58');
        sent = true;
      }
    } else if (way === 'parachute' && marks) {
      const m = this.placed(a, way, marks.drop, busy) ?? pickMark(marks.drop, near, this.markUsedAt, now, this.roll, busy);
      if (m) {
        const ap = marks.approaches[Math.floor(this.roll() * marks.approaches.length)]!;
        // `launchDrop` takes the plane's travel as a bearing in the ground plane; an approach mark's yaw travels (-sin, -cos).
        const bearing = Math.atan2(-Math.cos(ap.yaw), -Math.sin(ap.yaw));
        const before = o.squads.length;
        this.paratroopers.launchDrop(m, a.sq.members, bearing);
        a.mark = m.id;
        this.markUsedAt.set(m.id, now);
        if (o.squads.length > before) this.bind(o.squads[o.squads.length - 1]!, a);
        this.air.push(a);
        this.sky.add('dropPlane', () => this.air.includes(a) && a.entered < a.sq.members.length);
        sent = true;
      }
    }
    if (!sent) {
      if (way !== 'gate') this.stats.fallbacks++;
      a.way = 'gate';
      let at: THREE.Vector3 | null = null;
      for (const h of this.hooks) {
        const p = h.place?.(a.sq, 'gate', marks);
        if (p && 'at' in p) {
          at = new THREE.Vector3(p.at.x, p.at.y, p.at.z);
          break;
        }
      }
      this.stream = { arrival: a, seat: 0, clock: 0, at: at ?? new THREE.Vector3(), chosen: at !== null };
      this.streamGate(0);
    }
    this.stats.squads[a.way]++;
    ctx.events.emit('overtime:arrival', { squad: a.os?.name ?? `#${a.index}`, way: a.way, mark: a.mark, men: a.sq.members.length });
  }

  /** The gate's squad, one man at a time. The first through picks the gate; the rest follow him through it. */
  private streamGate(dt: number): void {
    const st = this.stream;
    if (!st) return;
    st.clock -= dt;
    if (st.clock > 0) return;
    const { o, manager } = this;
    // A body would not fit (prisoners fill the field): wait at the gate rather than lose him.
    if (manager.alive.length >= OT_MAX_ALIVE) return;
    const a = st.arrival;
    const id: EnemyId = a.sq.members[st.seat]!;
    if (st.seat === 0) {
      // A later stage's own entrance (`place` with a point), or a gate out of sight.
      o.formSquad(a.sq.members.length, st.chosen ? st.at : undefined, a.sq.members);
      const os = o.squads[o.squads.length - 1]!;
      this.bind(os, a);
      o.commander.units.onSquadFormed(a.sq.plan ? a.index : -1);
      if (a.sq.plan) os.directed = true;
      const before = manager.alive.length;
      o.sendIn(id);
      if (manager.alive.length === before) return; // no room after all: try again next frame
      st.at.copy(manager.alive[manager.alive.length - 1]!.position);
    } else {
      // Through the same gate as the first, whatever an air arrival's muster did to the Outpost's own gate since.
      if (!o.enlistInto(a.os!, id, st.at)) return;
    }
    manager.queued = Math.max(0, manager.queued - 1);
    st.seat++;
    st.clock = MAN_GAP;
    if (st.seat >= a.sq.members.length) this.stream = null;
  }

  private bind(os: OutpostSquad, a: Arrival): void {
    a.os = os;
    this.bySquad.set(os, a);
    // Before his first man is on the field, so every Elite lands knowing his team.
    if (a.sq.elite) this.o.elite?.muster(a.sq.elite, os, a.sq.members.length, a.sq.members, a.sq.specials);
    for (const h of this.hooks) h.squad?.(os, a.sq);
  }

  /** A transport that has come to the hover has mustered its squad: bound now, before its first man is on the rope. */
  private bindMusters(): void {
    for (const a of this.air) if (a.heli && !a.os && a.heli.mustered) this.bind(a.heli.mustered, a);
  }

  /** The seat the next man of `os` takes, or null for a squad that is no arrival of the round's (outpost/variants asks as he spawns). */
  seatOf(os: OutpostSquad): Seat | null {
    if (!this.entered || !this.round) return null;
    if (!this.bySquad.has(os)) this.bindMusters();
    const a = this.bySquad.get(os);
    return a && !a.sq.elite && !a.sq.plan ? a.sq.seats[a.entered] ?? 'member' : null;
  }

  /** Ordinary troopers' seats still to come in `os` after the man now arriving: not the troops', nor the radio's. */
  rifleSeatsLeft(os: OutpostSquad): number {
    const a = this.bySquad.get(os);
    if (!a) return 0;
    let n = 0;
    for (let i = a.entered + 1; i < a.sq.members.length; i++) if (a.sq.members[i] === 'trooper' && a.sq.seats[i] === 'member') n++;
    return n;
  }

  /** Every soldier spawned while Overtime runs: which arrival he is, his seat, and his troop seat if he sits in one. */
  private onSpawned(e: Enemy): void {
    if (!this.entered || !this.round || this.capturedFrames.spawningRook) return;
    const s = soldierOf(e);
    if (!s) return;
    if (!this.bySquad.has(s.squad)) {
      // Should never be needed (`update` binds a transport's squad the frame it musters); counted so a test can say so.
      this.bindMusters();
      if (this.bySquad.has(s.squad)) this.stats.lateBinds++;
    }
    const a = this.bySquad.get(s.squad);
    if (!a) {
      this.stats.unbound++;
      return;
    }
    const seat = a.entered++;
    this.stats.entered[a.way]++;
    const name = a.sq.seats[seat] ?? 'member';
    if (a.sq.troop && name === 'troop') this.ledger.claim(a.sq.troop, s, s.squad);
    for (const h of this.hooks) h.man?.(s, s.squad, name, seat);
  }

  private pruneAir(): void {
    for (let i = this.air.length - 1; i >= 0; i--) {
      const a = this.air[i]!;
      if (a.heli) {
        if (a.heli.retired || !a.heli.alive) {
          // Shot down with men aboard: they died with it and never came in.
          this.stats.lostAboard += Math.max(0, a.sq.members.length - a.entered);
          this.air.splice(i, 1);
        } else if (!a.heli.hasActivePayload) this.air.splice(i, 1);
      } else if (a.entered >= a.sq.members.length) this.air.splice(i, 1);
      else if (this.paratroopers.activeJets === 0 && this.paratroopers.pendingCount === 0 && a.entered < a.sq.members.length) {
        // The plane has gone: any man not seen never jumped (no room for his body). Count him lost, never wait for him.
        this.stats.lostAboard += a.sq.members.length - a.entered;
        this.air.splice(i, 1);
      }
    }
  }

  /** Item 9's arrival, once he is built (stage 3): he walks in through the gate furthest from the players. */
  bringItem9(): boolean {
    const b = builderOf('item9');
    if (!b?.arrive || !this.wave?.item9) return false;
    if (!this.o.commander.farGate(_v)) return false;
    const e = b.arrive(_v, 'gate');
    if (!e) return false;
    // On the field he counts against his own alive cap, so no round rolls a second while he lives.
    this.ledger.loose('item9', e);
    return true;
  }
}
