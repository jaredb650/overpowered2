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
import { ParatrooperSystem } from '../../rooftop/paratroopers';
import { FastRopeHeli } from '../../vehicles/transport';
import type { Outpost } from '../index';
import { RANK_ORDER, type Rank } from '../rank';
import { soldierOf } from '../soldier';
import { setSquadCap } from '../squad';
import type { OutpostSquad } from '../squad';
import { composeOvertimeRound, type OtSquad, type OtWave } from './compose';
import { approachFrom, marksFor, pickMark } from './marks';
import {
  ACCEPT_BREAK_SECONDS, FIRST_OT_ROUND, ITEM9_CHANCE, nextItem9Chance, OT_MAX_ALIVE, overtimeRound, sheetOf, statWave,
  type OvertimeMarks, type OvertimeRound, type RetiredId, type Way,
} from './plan';
import { retireCommander } from './retire';
import { builderOf, troopSeats, TroopLedger } from './troops';

/** Seconds between men through a gate, and between squads going out (Dread stretches the second, as in rounds 1 to 10). */
const MAN_GAP = 0.55;
const SQUAD_GAP = 3.2;
/** Break between Overtime rounds before the supply pod stretches it: the Commander's briefing break (8 + 5). */
export const OT_BREAK = 13;
/** Transports and drop planes out at once (Rooftop's rule). */
export const MAX_TRANSPORTS = 2;
export const MAX_DROP_PLANES = 2;
/** Squads looked at past a blocked one. */
const LOOKAHEAD = 5;
/** Seconds with room on the field and no way free before a squad walks in by gate instead. */
const FALLBACK_AFTER = 8;
/** Metres a transport starts out along its approach heading. */
const APPROACH_DIST = 125;
/** A man spawning this close to one of our transports came down its rope. */
const ROPE_BIND = 10;

/**
 * Where stage 2 (the smarter squads: a platoon leader and schemes) and the later boss stage plug in. All optional. The loop calls
 * them; it never reads their state except `holdsClear`.
 */
export interface OvertimeHooks {
  /** A round starts, after its squads are composed. Whitcombe's intent and the platoon's plan start here. */
  round?(r: OvertimeRound, wave: OtWave): void;
  /** A squad has formed for its arrival, before its first man is on the field. */
  squad?(os: OutpostSquad, sq: OtSquad): void;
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
});

/** Aircraft models waiting to leave the scene before their geometry is freed. More than this and the oldest are let go. */
const MAX_PENDING_MODELS = 32;

const _v = new THREE.Vector3();
const _from = new THREE.Vector3();
const _lz = new THREE.Vector3();

export class OvertimeLoop {
  readonly ledger = new TroopLedger();
  readonly paratroopers: ParatrooperSystem;
  readonly hooks: OvertimeHooks[] = [];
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
  /**
   * Transports and drop planes build their model's geometry fresh each time (Airframe, warthogModel) and never free it, which a
   * Rooftop run hardly notices and an Overtime run of 10 rounds does (soak: buffers kept growing). The loop frees each one's own
   * geometry once it has left the scene. Shared pieces (the floodlight cone) are skipped. The real fix belongs in
   * vehicles/transport.ts and rooftop/paratroopers.ts.
   */
  private readonly models: { root: THREE.Object3D; keep: THREE.BufferGeometry | null }[] = [];
  private clock = 0;
  private waited = 0;
  private stuck = 0;
  private roll: () => number = Math.random;

  constructor(private readonly ctx: Ctx, private readonly o: Outpost, private readonly manager: EnemyManager) {
    this.paratroopers = new ParatrooperSystem(ctx, o, manager);
    this.marks = marksFor(ACTIVE.map);
    ctx.events.on('enemy:spawned', e => this.onSpawned(e.enemy as Enemy));
  }

  reset(): void {
    this.entered = false;
    this.round = this.wave = null;
    this.stats = freshStats();
    this.item9Chance = 0;
    this.item9Running = ITEM9_CHANCE;
    this.queue = [];
    this.stream = null;
    this.air.length = 0;
    this.markUsedAt.clear();
    this.clock = this.waited = this.stuck = 0;
    this.paratroopers.reset();
    this.freeModels(true);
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
    // not come; never two at once.
    const ordinary = r.item9Chance > 0;
    this.item9Chance = ordinary ? this.item9Running : 0;
    const c = this.o.commander;
    const wave = composeOvertimeRound(r, {
      roll: this.roll,
      have: new Set(c.fielded.filter(id => c.has(id))),
      seat: sq => this.ledger.seat(sq),
      item9Chance: this.ledger.alive('item9') > 0 ? 0 : this.item9Chance,
    });
    this.wave = wave;
    this.stats.item9Rolled = wave.item9;
    if (ordinary) this.item9Running = nextItem9Chance(this.item9Running, wave.item9);

    // The Commander's kept teams take their posts through his units, by the squad's place in the round.
    c.units.setPlans(wave.squads.map(s => s.plan));
    this.queue = wave.squads.map((sq, index) => ({ sq, index, way: sq.way, entered: 0, os: null, heli: null, mark: null }));
    this.stream = null;
    this.clock = 0.4;
    this.waited = this.stuck = 0;
    manager.queued = wave.men;
    ctx.events.emit('overtime:round', { round: n, miniBoss: r.miniBoss?.kind ?? null, boss: r.boss?.kind ?? null });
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
    if (!this.allIn || this.o.hostile > 0 || this.manager.bossDying) return false;
    for (const h of this.hooks) if (h.holdsClear?.()) return false;
    return true;
  }

  /** Every frame, in a round or a break. */
  update(dt: number, spawning: boolean): void {
    this.paratroopers.update(dt);
    this.pruneAir();
    if (spawning && this.round) {
      this.feed(dt);
      const s = this.stats;
      s.peakHostile = Math.max(s.peakHostile, this.o.hostile);
      s.peakAlive = Math.max(s.peakAlive, this.manager.alive.length);
    }
    for (const h of this.hooks) h.update?.(dt);
  }

  /** The round is clear: closes the Commander's notebook for it (kept per round, so it stays small) and tells everyone. */
  cleared(n: number): void {
    const r = this.round;
    if (!r) return;
    this.o.commander.books.closeRound(n);
    this.ctx.events.emit('overtime:cleared', { round: n, special: r.miniBoss !== null || r.boss !== null, score: r.clearScore, credits: r.clearCredits });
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
    this.clock -= dt;
    const room = this.roomFor();
    // The longest a waiting squad that fits stood with nothing sent (the finish line's "no gap over 20 s").
    let fits = false;
    for (let i = 0; i < Math.min(LOOKAHEAD, this.queue.length); i++) if (this.queue[i]!.sq.members.length <= room) fits = true;
    if (fits) {
      this.waited += dt;
      this.stats.longestWait = Math.max(this.stats.longestWait, this.waited);
    }
    if (this.clock > 0 || !fits) return;
    for (let i = 0; i < Math.min(LOOKAHEAD, this.queue.length); i++) {
      const a = this.queue[i]!;
      if (a.sq.members.length > room || !this.wayOpen(a.way)) continue;
      this.queue.splice(i, 1);
      this.dispatch(a, a.way);
      return;
    }
    // Room, but every way that fits is busy. After a while the first that fits walks in instead.
    this.stuck += dt;
    if (this.stuck < FALLBACK_AFTER || this.stream) return;
    const i = this.queue.findIndex(a => a.sq.members.length <= room);
    if (i < 0) return;
    const a = this.queue.splice(i, 1)[0]!;
    this.stats.fallbacks++;
    this.dispatch(a, 'gate');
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

  private wayOpen(way: Way): boolean {
    if (way === 'gate') return this.stream === null;
    if (!this.marks || !this.manager.vehicles) return false;
    if (way === 'rope') return this.transports() < MAX_TRANSPORTS && this.marks.hover.length > 0;
    return this.paratroopers.activeJets < MAX_DROP_PLANES && this.marks.drop.length > 0;
  }

  private transports(): number {
    let n = 0;
    for (const a of this.air) if (a.heli && a.heli.alive && !a.heli.retired && a.heli.hasActivePayload) n++;
    return n;
  }

  private dispatch(a: Arrival, way: Way): void {
    const { ctx, o } = this;
    const now = ctx.time.elapsed;
    a.way = way;
    this.waited = this.stuck = 0;
    this.clock = SQUAD_GAP * o.dread.hesitation;
    const marks = this.marks;
    let sent = false;
    if (way === 'rope' && marks && this.manager.vehicles) {
      const m = pickMark(marks.hover, k => o.playerDistance(_v.set(k.x, k.y, k.z)), this.markUsedAt, now, this.roll);
      if (m) {
        const ap = marks.approaches[Math.floor(this.roll() * marks.approaches.length)]!;
        const from = approachFrom(ap, m.x, m.z, APPROACH_DIST);
        _from.set(from.x, Math.max(from.y, m.y + m.hover + 8), from.z);
        _lz.set(m.x, m.y, m.z);
        a.heli = this.manager.vehicles.spawnTransport(_from, _lz, m.y + m.hover, a.sq.members, null);
        this.watchModel(a.heli['frame'].root, (a.heli['floodlight'] as THREE.Mesh).geometry);
        a.mark = m.id;
        this.markUsedAt.set(m.id, now);
        this.air.push(a);
        ctx.hud.feed('TRANSPORT INBOUND', '#ffba58');
        sent = true;
      }
    } else if (way === 'parachute' && marks) {
      const m = pickMark(marks.drop, k => o.playerDistance(_v.set(k.x, k.y, k.z)), this.markUsedAt, now, this.roll);
      if (m) {
        const ap = marks.approaches[Math.floor(this.roll() * marks.approaches.length)]!;
        // `launchDrop` takes the plane's travel as a bearing in the ground plane; an approach mark's yaw travels (-sin, -cos).
        const bearing = Math.atan2(-Math.cos(ap.yaw), -Math.sin(ap.yaw));
        const before = o.squads.length;
        this.paratroopers.launchDrop(m, a.sq.members, bearing);
        const drops = this.paratroopers['drops'];
        const jet = drops[drops.length - 1]?.jet;
        if (jet) this.watchModel(jet, null);
        a.mark = m.id;
        this.markUsedAt.set(m.id, now);
        if (o.squads.length > before) this.bind(o.squads[o.squads.length - 1]!, a);
        this.air.push(a);
        sent = true;
      }
    }
    if (!sent) {
      if (way !== 'gate') this.stats.fallbacks++;
      a.way = 'gate';
      this.stream = { arrival: a, seat: 0, clock: 0, at: new THREE.Vector3() };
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
      o.formSquad(a.sq.members.length);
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
    for (const h of this.hooks) h.squad?.(os, a.sq);
  }

  /** Every soldier spawned while Overtime runs: which arrival he is, and his troop seat if he sits in one. */
  private onSpawned(e: Enemy): void {
    if (!this.entered || !this.round) return;
    const s = soldierOf(e);
    if (!s) return;
    let a = this.bySquad.get(s.squad);
    if (!a) {
      // A rope man: his squad was mustered by the transport as it came to the hover. Bind it by the rope he came down.
      for (const x of this.air) {
        if (!x.heli || x.os || x.heli.retired) continue;
        if (x.heli.center.distanceTo(e.position) <= ROPE_BIND) {
          this.bind(s.squad, x);
          a = x;
          break;
        }
      }
    }
    if (!a) {
      this.stats.unbound++;
      return;
    }
    const seat = a.entered++;
    this.stats.entered[a.way]++;
    const troop = a.sq.troop;
    if (troop && troopSeats(a.sq.members, sheetOf(troop)?.men ?? 1).includes(seat)) this.ledger.claim(troop, s, s.squad);
  }

  private watchModel(root: THREE.Object3D, keep: THREE.BufferGeometry | null): void {
    if (this.models.length >= MAX_PENDING_MODELS) this.models.shift();
    this.models.push({ root, keep });
  }

  /** Frees the geometry of aircraft models that have left the scene (or all of them, at a reset). */
  private freeModels(all = false): void {
    for (let i = this.models.length - 1; i >= 0; i--) {
      const m = this.models[i]!;
      if (m.root.parent && !all) continue;
      m.root.removeFromParent();
      m.root.traverse(o => {
        const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        if ((o as THREE.Mesh).isMesh && g && g !== m.keep) g.dispose();
      });
      this.models.splice(i, 1);
    }
  }

  private pruneAir(): void {
    this.freeModels();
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
    return b.arrive(_v, 'gate') !== null;
  }
}
