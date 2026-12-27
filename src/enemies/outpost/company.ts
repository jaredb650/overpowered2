/**
 * Squads that fight as one (docs/proposals/soldier-ai-2.md section 5, "one chain of command"), from the middle rounds up to round 10. From
 * round 11 General Whitcombe's platoon leader does this job with more of everything (platoon/platoon.ts); this is the ordinary soldiers'
 * version: two or three squad leaders who can see and hear each other and agree on something, one thing at a time, and stick to it.
 *
 *   pincer   the squad in the best place keeps your head down, and another goes right round, out of your sight. As they go in, the first
 *            lifts its fire ("Shift fire!")
 *   siege    you are in a room and staying there. Every way out gets somebody's gun on it, and nobody comes in. They wait, they talk to you,
 *            they roll things in, and after a while they either come in behind a grenade or give it up
 *   bait     they pull back a little too easily. Whoever follows them round the corner finds out why
 *   help     a squad that is losing calls another by name, and that squad really comes. No radio man, no call further than a shout
 *
 * Which squads know which is in wits.ts. Nothing here says where you are: it goes by what the squads know, and it is called out loud before
 * it happens. Host only.
 */
import { livelySquads } from '../../core/coop';
import * as THREE from 'three';
import type { DamageInfo } from '../../core/contracts';
import type { WeaponId } from '../../core/gameplay';
import { rand, wrapAngle } from '../../core/math';
import type { Outpost } from './index';
import { HabitTracker, type HabitEmitter } from './platoon/habits';
import type { PrecomputedExit, PrecomputedRoom } from './platoon';
import type { Soldier } from './soldier';
import type { OutpostSquad } from './squad';
import { knows } from './wits';

export type Role = 'pin' | 'round' | 'seal';

/** A squad's share of a joint plan. The squad carries it out (squad.ts `playPart`). */
export interface Part {
  readonly role: Role;
  readonly at: THREE.Vector3;
  /** Bearing from the threat it comes in on. */
  sector: number;
  until: number;
  readonly exits: PrecomputedExit[];
  room: PrecomputedRoom | null;
  /** Set once it is where it should be. */
  ready: boolean;
}

type Kind = 'pincer' | 'siege';
interface Plan { kind: Kind; squads: OutpostSquad[]; began: number; until: number; room: PrecomputedRoom | null; talkAt: number; throwAt: number }

const THINK = 0.8;
/** Seconds between joint plans, so a fight is not one long set piece. */
const REST: Record<Kind, readonly [number, number]> = { pincer: [10, 18], siege: [24, 36] };
const PINCER_SECONDS = 24;
const SIEGE_SECONDS = [22, 34] as const;
/** Seconds you have to have been in one place, or in one room, before anybody thinks of sitting you out. */
const SETTLED = 4.5;
const ROOMED = 11;
/** Metres from the fight another squad may be and still be part of it. */
const IN_REACH = 62;
/** Radians round from the first squad the second comes in on. */
const ROUND = [1.6, 2.4] as const;
const HELP_EVERY = 26;
const HELP_REACH = 80;
const SHOUT = 24;
const BAIT_EVERY = 45;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const quiet: HabitEmitter = { emitFact: () => undefined };

export class Company {
  readonly stats = { pincers: 0, closed: 0, sieges: 0, stormed: 0, liftedSiege: 0, baits: 0, helps: 0, arrived: 0 };
  /** What the player does over and over, read as the platoon reads it (platoon/habits.ts). */
  readonly habits = new HabitTracker();
  plan: Plan | null = null;
  private nextAt = 0;
  private readonly readyAt: Record<Kind, number> = { pincer: 0, siege: 0 };
  private baitAt = 0;
  private roomId: string | null = null;
  private roomSince = 0;
  private wasThin = false;

  constructor(private readonly o: Outpost) {}

  reset(): void {
    this.habits.reset();
    this.plan = null;
    this.nextAt = this.baitAt = this.roomSince = 0;
    this.readyAt.pincer = this.readyAt.siege = 0;
    this.roomId = null;
    this.wasThin = false;
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[k] = 0;
  }

  /** From round 11 the platoon leader does all this. */
  get on(): boolean {
    return !this.o.overtimeActive && !this.o.isStealthMode && livelySquads(this.o.w?.ctx);
  }

  // -------------------------------------------------------------------------------------------
  // What he does over and over
  // -------------------------------------------------------------------------------------------

  onDamage(s: Soldier, d: DamageInfo): void {
    if (this.on) this.habits.onDamage(d, s.e.position.distanceTo(this.o.w.player.position), this.o.w.now, quiet);
  }

  onFired(weapon: WeaponId): void {
    if (this.on) this.habits.onPlayerWeapon(weapon, this.o.w.now, quiet);
  }

  onSonar(at: THREE.Vector3): void {
    if (!this.on) return;
    const now = this.o.w.now;
    this.habits.onSonarPing(at, now, quiet);
    for (const q of this.o.squads) if (knows(q, 'habits')) q.onSonarShift(at, now);
  }

  // -------------------------------------------------------------------------------------------
  // The plan
  // -------------------------------------------------------------------------------------------

  update(now: number): void {
    if (now < this.nextAt) return;
    this.nextAt = now + THINK;
    const { o } = this;
    if (!this.on) {
      this.drop();
      return;
    }
    const graph = o.platoon.graph;
    const known = o.intel.at >= 0 ? o.intel.position : null;
    if (!known) return;
    const room = graph.built ? graph.roomAt(_a.copy(known).setY(known.y - 0.9)) : null;
    const id = room?.isIndoorRoom ? room.id : null;
    if (id !== this.roomId) {
      this.roomId = id;
      this.roomSince = now;
    }
    this.habits.tick(now, known, room, graph, o.stillFor, o.track.speed, (o.w.ctx.weapons as unknown as { current?: string } | undefined)?.current, o.hoses.n > 0, o.squads.some(q => q.inContact), quiet);
    this.leaveThinWalls(now);
    this.callForHelp(now);
    if (this.plan) this.carry(this.plan, now);
    else this.choose(room, known, now);
  }

  private fit(q: OutpostSquad): boolean {
    return !q.directed && !q.eliteTeam && !q.inAmbush && q.fighters() >= 2 && q.steadyEnough && !q.standing;
  }

  private near(q: OutpostSquad, at: THREE.Vector3): number {
    return q.middle(_b) ? Math.hypot(_b.x - at.x, _b.z - at.z) : Infinity;
  }

  private choose(room: PrecomputedRoom | null, known: THREE.Vector3, now: number): void {
    const { o } = this;
    // Nobody makes plans about a man nobody has seen.
    if (now - o.intel.seenAt > 7) return;
    const about = o.squads.filter(q => this.fit(q) && this.near(q, known) < IN_REACH).sort((a, b) => this.near(a, known) - this.near(b, known));
    if (about.length === 0) return;
    const settled = o.stillFor >= SETTLED || (this.roomId !== null && now - this.roomSince > ROOMED);
    if (room?.isIndoorRoom && settled && room.exits.length > 0 && now >= this.readyAt.siege && !this.habits.has('flamethrower')) {
      const squads = about.filter(q => knows(q, 'siege'));
      let men = 0;
      for (const q of squads) men += q.fighters();
      // A gun for every way out, or it is not a siege.
      if (men >= Math.min(room.exits.length + 1, 6) && (squads.length >= 2 || men >= 4) && Math.random() < 0.6) {
        this.siege(squads.slice(0, 3), room, now);
        return;
      }
    }
    if (about.length >= 2 && now >= this.readyAt.pincer && about.some(q => q.inContact)) {
      const pin = about.find(q => q.inContact)!;
      const round = about.find(q => q !== pin && knows(q, 'pincer') && q.fighters() >= 2 && !q.flanking);
      if (round && knows(pin, 'pincer') && this.pincer(pin, round, now)) return;
    }
    if (now >= this.baitAt && (this.habits.has('routes') || this.habits.has('rangeClose') || this.habits.has('swordRush'))) {
      const q = about.find(k => knows(k, 'bait') && k.inContact && k.fighters() >= 3 && this.near(k, known) > 9);
      this.baitAt = now + (q && Math.random() < 0.45 && q.feint() ? BAIT_EVERY : 9);
      if (q?.feinting) this.stats.baits++;
    }
  }

  private pincer(pin: OutpostSquad, round: OutpostSquad, now: number): boolean {
    const { o } = this;
    const nav = o.w.ctx.world.nav;
    const threat = pin.threat;
    const base = pin.bearingFromThreat();
    let best: { sector: number; length: number } | null = null;
    if (!round.middle(_b)) return false;
    const from = round.leader?.e.position ?? _b;
    for (const side of [1, -1]) {
      const sector = wrapAngle(base + side * rand(ROUND[0], ROUND[1]));
      _a.set(threat.x + Math.sin(sector) * 13, from.y, threat.z + Math.cos(sector) * 13);
      if (!nav.nearest(_a, 6, _a) || !round.wayTo(from, _a)) continue;
      const { length } = round.way;
      // Past him, or half way round the map, and it is no plan.
      if (length > 58 || round.wayComesNear(threat, 6)) continue;
      if (!best || length < best.length) best = { sector, length };
    }
    if (!best) {
      this.readyAt.pincer = now + 6;
      return false;
    }
    const until = now + PINCER_SECONDS;
    const side = wrapAngle(best.sector - base);
    this.plan = { kind: 'pincer', squads: [pin, round], began: now, until, room: null, talkAt: 0, throwAt: 0 };
    this.stats.pincers++;
    pin.part = { role: 'pin', at: threat.clone(), sector: base, until, exits: [], room: null, ready: true };
    round.part = { role: 'round', at: threat.clone(), sector: best.sector, until, exits: [], room: null, ready: false };
    pin.takePart(now);
    round.takePart(now + 0.9);
    if (pin.leader) o.comms.say('pinning', pin.leader);
    const lead = round.leader;
    if (lead) {
      o.nerve.gesture(lead, 'handGo', now, 0.4);
      o.comms.after(1.6, () => { if (lead.fighting && lead.e.alive) o.comms.say('flanking', lead, null, { flags: { left: side < 0, right: side > 0 } }); });
    }
    return true;
  }

  private siege(squads: OutpostSquad[], room: PrecomputedRoom, now: number): void {
    const { o } = this;
    const until = now + rand(SIEGE_SECONDS[0], SIEGE_SECONDS[1]);
    this.plan = { kind: 'siege', squads, began: now, until, room, talkAt: now + rand(5, 8), throwAt: now + rand(7, 10) };
    this.stats.sieges++;
    // Each way out to the squad nearest it, and the one he likes best gets somebody first.
    const exits = [...room.exits].sort((a, b) => Number(b.index === this.habits.favouriteExit) - Number(a.index === this.habits.favouriteExit));
    const share = new Map<OutpostSquad, PrecomputedExit[]>(squads.map(q => [q, []]));
    for (const ex of exits) {
      let to: OutpostSquad | null = null;
      let least = Infinity;
      for (const q of squads) {
        const has = share.get(q)!.length;
        if (has >= q.fighters()) continue;
        const cost = this.near(q, ex.outsidePoint) + has * 14;
        if (cost < least) {
          least = cost;
          to = q;
        }
      }
      if (to) share.get(to)!.push(ex);
    }
    let delay = 0;
    for (const q of squads) {
      const mine = share.get(q)!;
      if (mine.length === 0) mine.push(exits[0]!);
      q.part = { role: 'seal', at: mine[0]!.outsidePoint.clone(), sector: 0, until, exits: mine, room, ready: false };
      q.takePart(now + delay);
      delay += 0.5;
    }
    const lead = squads[0]!.leader;
    if (lead) {
      o.comms.say('waitHimOut', lead, null, { flags: { start: true } });
      o.nerve.gesture(lead, 'handStop', now);
    }
  }

  private carry(plan: Plan, now: number): void {
    const { o } = this;
    plan.squads = plan.squads.filter(q => q.part && q.fighters() > 0 && o.squads.includes(q));
    if (plan.kind === 'pincer') {
      const pin = plan.squads.find(q => q.part?.role === 'pin'), round = plan.squads.find(q => q.part?.role === 'round');
      if (!pin || !round || now >= plan.until || round.goal === 'survive') return this.finish(plan, now);
      if (!round.part!.ready) return;
      // They are there. The first squad's fire goes off him, and the second goes in.
      this.stats.closed++;
      const voice = pin.leader ?? pin.members.find(m => m.fighting) ?? null;
      if (voice) o.comms.say('shiftFire', voice);
      pin.shiftFire(now);
      this.finish(plan, now);
      round.opening(6);
      return;
    }
    const { room } = plan;
    const gone = !room || (this.roomId !== null && this.roomId !== room.id) || (this.roomId === null && now - o.intel.seenAt < 2);
    if (plan.squads.length === 0 || gone) {
      // He came out. Whoever is there has him; the rest come round.
      for (const q of plan.squads) q.opening(3);
      return this.finish(plan, now);
    }
    if (now >= plan.talkAt) {
      plan.talkAt = now + rand(8, 13);
      const q = plan.squads[Math.floor(Math.random() * plan.squads.length)]!;
      const m = q.members.find(k => k.fighting && !k.injuries.mute && k.state === 'steady');
      if (m) o.comms.say('waitHimOut', m);
    }
    if (now >= plan.throwAt && now - o.intel.seenAt < 14) {
      plan.throwAt = now + rand(9, 13);
      for (const q of plan.squads) if (q.lobIn(now)) break;
    }
    if (now < plan.until) return;
    // Long enough. In behind a grenade, if there is one and enough of them left; or they give it up and it is a fight again.
    const storm = plan.squads.find(q => q.fighters() >= 3 && q.canStorm);
    if (storm) {
      this.stats.stormed++;
      storm.storm(now);
    } else this.stats.liftedSiege++;
    this.finish(plan, now);
  }

  private finish(plan: Plan, now: number): void {
    for (const q of plan.squads) q.endPart(now);
    const [lo, hi] = REST[plan.kind];
    this.readyAt[plan.kind] = now + rand(lo, hi);
    this.readyAt.pincer = Math.max(this.readyAt.pincer, now + 6);
    this.plan = null;
  }

  private drop(): void {
    if (this.plan) this.finish(this.plan, this.o.w.now);
  }

  /** Out of a joint plan early: it is being shot to pieces, or has better things to do. */
  leave(q: OutpostSquad): void {
    q.part = null;
    const { plan } = this;
    if (plan) plan.squads = plan.squads.filter(k => k !== q);
  }

  // -------------------------------------------------------------------------------------------
  // Habits, and help
  // -------------------------------------------------------------------------------------------

  /** He has been shooting them through the walls. Whoever is behind a thin one gets up and finds a thick one. */
  private leaveThinWalls(now: number): void {
    const thin = this.habits.has('wallShooting');
    if (thin === this.wasThin) return;
    this.wasThin = thin;
    if (!thin) return;
    for (const q of this.o.squads) if (knows(q, 'habits')) q.leaveThin(now);
  }

  private callForHelp(now: number): void {
    const { o } = this;
    for (const q of o.squads) {
      if (!this.asks(q, now)) continue;
      const voice = q.radioman?.fighting ? q.radioman : q.leader;
      if (!voice?.fighting) continue;
      const radio = o.hasLiveRadio(q);
      let best: OutpostSquad | null = null;
      let least = radio ? HELP_REACH : SHOUT;
      for (const k of o.squads) {
        if (k === q || k.directed || k.eliteTeam || k.part || k.standing || k.inContact || k.goal === 'survive' || k.goal === 'recover' || k.fighters() < 2 || now < k.helpUntil || (radio && !o.hasLiveRadio(k))) continue;
        const d = this.near(k, voice.e.position);
        if (d < least) {
          least = d;
          best = k;
        }
      }
      q.helpAsked = now + (best ? HELP_EVERY : 8);
      if (!best) continue;
      this.stats.helps++;
      o.comms.say('needHelp', voice, null, { slots: { squad: best.name }, flags: { shout: !radio } });
      const to = best.leader, squad = best;
      best.comeTo(q, voice.e.position, now);
      o.comms.after(2.6, () => { if (to?.fighting && to.e.alive && squad.fighters() > 0) o.comms.say('helpComing', to, null, { slots: { squad: q.name } }); });
      return;
    }
    // And they say so when they get there.
    for (const k of o.squads) {
      if (now >= k.helpUntil || !k.leader?.fighting || this.near(k, k.helpAt) > 13) continue;
      k.helpUntil = 0;
      this.stats.arrived++;
      o.comms.say('helpHere', k.leader);
      for (const q of o.squads) if (q !== k && !q.directed && this.near(q, k.helpAt) < 18) for (const m of q.members) if (m.fighting && !m.elite) o.nerve.steady(m, 14, 6, now);
    }
  }

  private asks(q: OutpostSquad, now: number): boolean {
    return !q.directed && !q.eliteTeam && now >= q.helpAsked && knows(q, 'help') && q.beaten(now) && q.fighters() > 0 && !q.standing;
  }
}
