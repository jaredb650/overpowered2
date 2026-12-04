/**
 * A squad's brain. It runs about twice a second, reads what it believes into facts, picks a goal and asks the planner for the cheapest
 * drills that get there. The men then carry out one order each, so all the tactics live here as a choice of where to send whom.
 *
 * The doctrine is base of fire and manoeuvre (section 16.1), and only ever one fire team moves at a time. Drills, from planner.ts:
 *
 *   search      Nothing in view. Both teams go, a beat apart, with the pace set by how fresh the trail is.
 *   baseOfFire  Men with a line lay rounds on the threat and the guns work its lane, whether or not they can see it.
 *   flank       Team 1 goes round on a hidden route, re-aiming as the threat moves, while team 0 keeps it busy.
 *   cutOff      The threat is running. Men go to the exit it is heading for, not to where it was.
 *   frag, flash The threat has dug in or the squad wants a way in. It gets a grenade, and the squad goes in behind it.
 *   breach      The threat went through a door. Men stack on both sides, a banger goes in, then they enter.
 *   rush        There is an opening. Everyone goes in, firing, and the guns cover it.
 *   setAmbush, lieInWait  Men cover a door in silence, holding fire, until it comes through.
 *   retreat, regroup      Too hurt to stay: bounds backwards to better ground, then form up and go again.
 *
 * A squad says what it is doing, out loud, because a player gives credit only for what he hears announced.
 */
import * as THREE from 'three';
import type { KillEvent } from '../../core/gameplay';
import { FIRE } from './fireFear';
import { lerp, rand, wrapAngle } from '../../core/math';
import type { Squad } from '../director';
import type { CoverSpot, SpotQuery, SpotReading } from './cover';
import { MAX_SQUAD, SUCCESSION, type Role } from './doctrine';
import { FEAR, RAPID_SECONDS, RAPID_SHARE } from './morale';
import type { Outpost } from './index';
import {
  ACTION_COUNT, actionBit, ACTIONS, actionIndex, AIRBORNE, BASE_ACTION_COUNT, basePrices, CAMPING, CONTACT, DOOR, FORMED, GOALS, HAS_FLASH, HAS_FRAG, HEAVY_ARMOR, LOCATED, makePlan, MAX_PLAN, OPENING, PINNED, PLATOON_TASK, RUNNING, SAFE, SHIELDED, WAITING,
  type ActionId, type GoalId,
} from './planner';
import { TACTICS } from './overtime/plan';
import type { PlatoonOrder, PrecomputedExit, PrecomputedRoom } from './platoon';
import type { Rank } from './rank';
import { Route } from './routes';
import { soldierOf, type Grenade, type Soldier, type Urgency } from './soldier';
import { contactReport, radioLoss } from './chatter/radio';
import { revenge } from './chatter/outcomes';
import { AGAIN_AFTER } from './chatter/memory';
import { VOICE_COUNT } from './chatter/voices';

export type SquadMode = 'advance' | 'engage' | 'stack' | 'fallback' | 'regroup' | 'rush' | 'flush' | 'cutoff' | 'ambush';

/**
 * Most men one squad takes in when it absorbs survivors. The doctrine's six; Overtime raises it to the round's biggest squad
 * (overtime/loop.ts), so a section of ten is not refused its own men.
 */
let squadCap = MAX_SQUAD;
export function setSquadCap(n: number): void {
  squadCap = Math.max(MAX_SQUAD, Math.floor(n));
}
export const currentSquadCap = (): number => squadCap;

/** What one drill did on this tick. */
const GOING = 0;
const DONE = 1;
const FAILED = 2;
type StepResult = typeof GOING | typeof DONE | typeof FAILED;

export interface Door {
  x: number;
  z: number;
  /** Unit travel direction through it. */
  dx: number;
  dz: number;
  w: number;
}

/** Seconds a sighting counts as contact, and a position as worth acting on. */
const CONTACT_MEMORY = 3;
const LOCATED_MEMORY = 14;
/** Quiet this long and the next sighting is called out as new. */
const CALLOUT_GAP = 8;
/** Beyond this the squad moves in file. */
const BOUND_RANGE = 34;
const COLUMN_LEG = 22;
const BOUND_LENGTH = 15;
/** Reached the place and found nothing. */
const ARRIVED = 7;
const FALLBACK_LENGTH = 13;
const FALLBACK_BOUNDS = 4;
/** Far enough away to stop and think. */
const CLEAR_OF_THREAT = 30;
const REGROUP_SECONDS = 7;
const REGROUP_RADIUS = 8;
const REGROUP_NERVE = 15;
/** Seconds a squad stands stunned after its leader goes down. */
const LEADERLESS_SECONDS = 1.4;
const ORDER_STAGGER = 0.22;
/** A team that has not arrived by now is not going to. */
const STEP_TIMEOUT = 7;
const FLANK_TIMEOUT = 13;
const COVER_FIRE_SECONDS = 5;
/** Seconds of drill before a base of fire counts as laid, whoever has fired. */
const BASE_SETTLE = 2;
/** How far a door may be from the squad, and the threat from the door. */
const STACK_REACH = 16;
const STACK_DEPTH = 13;
/** Quiet this long before the squad assumes the threat has gone to ground behind the door. */
const STACK_AFTER = 2.5;
const STACK_GATHER_SECONDS = 6;
const STACK_FUSE_SECONDS = 1.4;
const STACK_ENTRY_SECONDS = 3;
const STACK_COOLDOWN = 14;
const GRENADE_MIN = 6;
const GRENADE_MAX = 28;
/** Seconds between grenades from one squad. A second one straight after the first is a thing a player cannot read. */
const GRENADE_COOLDOWN = 8;
/** Seconds a throw may take before the squad stops waiting for it. */
const THROW_PATIENCE = 2.6;
/** The furthest a man will walk for one manoeuvre. Past this a flank is a lap of the building, and the fight is over before he arrives. */
const MAX_MANOEUVRE = 56;
/** A firing line lost for this long is not coming back. */
const NO_SHOT_PATIENCE = 1.6;
const PANIC_RETREAT = 12;
const PANIC_COOLDOWN = 6;
/** The threat moved this far and flankers re-aim, no more often than this. */
const REAIM_METRES = 7;
const REAIM_SECONDS = 2.6;
/** Radians between the two teams, seen from the threat, before a flank counts. */
const FLANK_SUCCESS = 0.8;
/** Seconds an opening stays open. */
const OPENING_SECONDS = 6;
const RUSH_SECONDS = 6;
/** Metres from the threat a man in a rush stops at. */
const RUSH_STAND = 9;
const RUSH_STAND_CLOSE = 3.2;
const RUSH_REAIM: readonly [number, number] = [0.9, 1.5];
/** Seconds a drill that failed stays off the table. */
const BLOCK_SECONDS = 9;
/** A plan is thrown away and thought through again this often even if nothing went wrong. */
const PLAN_LIFE = 16;
/** After losing sight of it, a man keeps firing on the place for this long. */
const LAST_SEEN_FIRE = 3;
/** Metres above the threat that count as a commanding position, and how far a gunner will go to find one. */
const HIGH_GROUND = 2.5;
const CLIMB_REACH = 24;
/** Seconds since anyone saw it that covering fire stops being covering anything. */
const COVER_FIRE_STALE = 7;
/** How wide and how fast a gun works its lane when it cannot see. */
const LANE_WIDTH = 3.4;
const LANE_RATE = 1.7;
/** Metres the squad looks past a runner's last position, along its heading. */
const LEAD_THE_TRAIL = 7;
/** An ambush: how long the men wait, how close it gets before they open up, and how long a man can stare at it before he fires anyway. */
const AMBUSH_SECONDS = 15;
const AMBUSH_RANGE = 15;
/** The same, for men told to hold their fire until they hear the word. */
const AMBUSH_ARM_LENGTH = 3;
const AMBUSH_STARE = 2.2;
const AMBUSH_NEAR = 6;
const AMBUSH_FAR = 19;
/** How far from its mark a mission's squad will shift to find cover. */
const LYING_RADIUS = 7;
/** Seconds of silence a sprung ambush buys the squad before it may lie in wait again. */
const AMBUSH_REST = 40;
/** Chance per thought that a squad with a door to hand and a friend still pushing sets up on it. */
const AMBUSH_CHANCE = 0.2;
/** How near the door the threat has to be, and how squarely it has to be heading for it, for waiting there to be any use. */
const AMBUSH_THREAT_REACH = 24;
const AMBUSH_HEADING = 0.35;
/** Chance a squad that fell back and formed up waits for whoever followed it. */
const AMBUSH_AFTER_RETREAT = 0.6;
/** Seconds a retreat stays off the table once the squad has re-formed. */
const FALLBACK_REST = 20;
/** Seconds a threat has to stay put before it is camping, and what it has to be doing to count as running. */
const CAMP_SECONDS = 4;
const RUN_SPEED = 7.5;
/** Seconds ahead of a runner that a cut-off aims for, and how far from there a door still counts as its exit. */
const CUT_SECONDS = 2.2;
const CUT_DOOR_REACH = 11;
/** Further off than this and it will be gone before anyone arrives. */
const CUT_REACH = 32;
/** A price that loses to any plan at all. */
const NEVER = 99;
/** Seconds a base of fire counts as laid once it has been. */
const PINNED_MEMORY = 5;
/** What a change in the facts has to be for the squad to drop what it is doing and think again. */
const REACT_TO = OPENING | CAMPING | SHIELDED;
const GRIP_ON_THREAT = 0.8;

const _c = new THREE.Vector3();
const _anchor = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _otDest = new THREE.Vector3();
const _otStep = new THREE.Vector3();
const _reading: SpotReading = { hidden: false, canShoot: false, side: 0 };
const _query: SpotQuery = {
  anchor: _anchor, radius: 8, threat: new THREE.Vector3(), near: 0, far: 60, bearing: NaN, bearingSlack: 0.4, needShot: false, spacing: 2, uid: 0, from: new THREE.Vector3(), height: 0, anyFloor: false, avoidThin: false,
};
const _probePlan = new Int8Array(MAX_PLAN);

export class OutpostSquad implements Squad {
  size = 0;
  bearing = 0;
  readonly members: Soldier[] = [];
  leader: Soldier | null = null;
  mode: SquadMode = 'advance';
  /** Men it set out with. */
  strength = 0;
  /** What its men are. The leader sits a step above. */
  grade: Rank = 'regular';

  readonly threat = new THREE.Vector3();
  knownAt = -99;
  seenAt = -99;

  /** Which team moves next. */
  movingTeam: 0 | 1 = 1;
  /** Bearing from the threat this squad's base sits on. Spread by the Outpost so two squads make a crossfire. */
  sector = NaN;
  flankSide: 1 | -1 = 1;
  coverFireUntil = 0;
  thinkAt = 0;
  /** A long way off: moving in file, not by bounds. */
  filing = false;
  /** Answers to the Commander: its men have posts, so this brain stays out of it. */
  directed = false;

  /** What it wants, and the drill it is on, for anyone reading the fight. */
  goal: GoalId = 'destroy';
  drill: ActionId | null = null;
  /** The last drill it started, and when, because a short one can be over between two looks. */
  lastDrill: ActionId | null = null;
  lastDrillAt = -99;
  /** Where silent men point their guns. */
  readonly watch = new THREE.Vector3();

  /** Who carries the squad's radio (chatter/radio.ts). Null when it died with him and nobody picked it up. */
  radioman: Soldier | null = null;
  /** True once this squad has been reported wiped on the radio net, preventing duplicate announcements as downed men bleed out. */
  wipeReported = false;
  private stunnedUntil = 0;
  private readonly axis = new Route();
  private readonly rally = new THREE.Vector3();
  private bounds = 0;
  private fallbackReadyAt = 0;
  private grenadeReadyAt = 0;
  private readonly lossTimes: number[] = [];

  private readonly plan = new Int8Array(MAX_PLAN);
  private planLength = 0;
  private planStep = 0;
  private planAt = -99;
  private readonly prices = new Float32Array(ACTION_COUNT);
  private readonly blockedUntil = new Float64Array(ACTION_COUNT);
  private lastFacts = 0;
  private drillAt = 0;
  private stepUntil = 0;
  private stage = 0;
  private openUntil = 0;
  private pinnedUntil = 0;
  private safe = false;
  private formed = false;
  private waiting = false;
  /** Set by a mission: lie still on this mark until something happens. */
  private lying = false;
  private patient = false;
  private ambushUntil = 0;
  private ambushReadyAt = 0;
  private sightedSince = 0;
  private firedOn = false;
  /** The drill the Commander wants, and for how long. */
  /** When this squad's leader may next order "kill him now" at the flamethrower (fireFear.ts), and until when its rush is that. */
  fireRushAt = 0;
  private fireOrderUntil = 0;
  private ordered: ActionId | null = null;
  private orderedUntil = 0;
  private readonly flankAim = new THREE.Vector3();
  private reaimAt = 0;
  private readonly trail = new THREE.Vector3();

  private door: Door | null = null;
  /** +1 or -1 along the door's travel direction, pointing at the far side. */
  private doorInto = 1;
  private stackReadyAt = 0;

  /** Overtime platoon order awaiting its 1 s lead time (`movesAt`), and the currently executing order. */
  private pendingPlatoonOrder: PlatoonOrder | null = null;
  activePlatoonOrder: PlatoonOrder | null = null;
  private breachBangThrown = false;
  private baitRetreatUntil = 0;
  private lastBoundTeam: 0 | 1 = 0;
  private lastAmbushSprungAt = -99;

  constructor(readonly id: number, readonly name: string, readonly outpost: Outpost) {}

  // -------------------------------------------------------------------------------------------
  // Membership
  // -------------------------------------------------------------------------------------------

  join(s: Soldier): void {
    s.squad = this;
    // The base of fire is team 0, so a squad's heavy weapon never gets sent round the side. Everyone else evens up the teams.
    s.team = s.def.base ? 0 : this.teamSize(0) > this.teamSize(1) ? 1 : 0;
    this.members.push(s);
    s.seat = this.size = this.members.length;
    s.silent = this.lying;
    this.strength = Math.max(this.strength, this.members.length);
    if (!this.leader || this.outranks(s.role, this.leader.role)) this.leader = s;
    this.pair(s);
    // His voice, once and for life: the next one from his buddy's, or dealt in turn from a place that moves with the squad's id
    // (so a leader is not always the same voice, and a squad of three still meets the fourth voice elsewhere), so a squad sounds
    // like several men.
    if (s.voice < 0) {
      const b = s.buddy;
      const first = b && b.buddy === s && b.voice >= 0 ? (b.voice + 1) % VOICE_COUNT : (this.id + this.members.length - 1) % VOICE_COUNT;
      // The first voice from there that nobody in the squad has yet (2026-12-04): a man joining a squad that has lost men would
      // otherwise repeat a voice still in it, and two men of one voice answering each other sound like one man. A fresh squad
      // deals exactly as before; only a fifth man shares a voice. A man who already has one keeps it for life (a merge).
      let v = first;
      for (let k = 0; k < VOICE_COUNT; k++) {
        const c = (first + k) % VOICE_COUNT;
        if (!this.members.some(m => m !== s && m.voice === c)) {
          v = c;
          break;
        }
      }
      s.voice = v;
    }
    // The first rifleman who is not the leader carries the radio; the leader only until somebody else can.
    const r = this.radioman;
    if (!r || !this.members.includes(r) || r === this.leader || r.role !== 'rifle') this.radioman = this.members.find(m => m.role === 'rifle' && m !== this.leader) ?? this.leader;
    this.wipeReported = false;
  }

  /** The last man without a pair of his own takes the newcomer. With none, the newcomer pairs one way with the leader. */
  private pair(s: Soldier): void {
    for (let i = this.members.length - 2; i >= 0; i--) {
      const m = this.members[i]!;
      if (m.buddy?.buddy === m && m.buddy.squad === this) continue;
      m.buddy = s;
      s.buddy = m;
      return;
    }
    s.buddy = this.leader === s ? null : this.leader;
  }

  private teamSize(team: 0 | 1): number {
    let n = 0;
    for (const m of this.members) if (m.team === team) n++;
    return n;
  }

  private outranks(a: Role, b: Role): boolean {
    return SUCCESSION.indexOf(a) < SUCCESSION.indexOf(b);
  }

  /** He is gone from the squad: dead, broken or off the map. */
  leave(s: Soldier): void {
    const i = this.members.indexOf(s);
    if (i < 0) return;
    this.members.splice(i, 1);
    this.size = this.members.length;
    if (this.leader === s) this.promote();
  }

  private promote(): void {
    this.leader = null;
    let best = Infinity;
    for (const m of this.members) {
      const rank = SUCCESSION.indexOf(m.role);
      if (m.fighting && rank < best) {
        best = rank;
        this.leader = m;
      }
    }
  }

  /** A death in this squad. It frightens them, and the leader's frightens them more. */
  onLoss(kill: KillEvent, wasLeader: boolean): void {
    const { outpost: o } = this;
    const now = o.w.now;
    const dead = soldierOf(kill.enemy) ?? null;
    this.lossTimes.push(now);
    // Killed mid-chat (squad chatter 2, stage 5): the man he was talking to reacts ("Hale? ...Hale!") in place of the grief line,
    // whoever he was; who leads now is decided as always.
    const cut = o.comms.talk?.quiet.cutShort(dead) ?? false;
    if (wasLeader && this.leader) {
      this.stunnedUntil = now + LEADERLESS_SECONDS;
      if (!cut) o.comms.say('leaderDown', this.leader, dead);
      for (const m of this.members) o.scare(m, FEAR.leaderDown);
      this.leader.morale += 12;
      const newLeader = this.leader;
      o.comms.after(1.5, () => {
        if (newLeader.fighting && newLeader.e.alive && this.leader === newLeader) o.comms.say('takingCommand', newLeader);
      });
    } else if (this.members.length > 0) {
      // His pair says it if he can. Who speaks changes, never what anyone does.
      const buddy = dead?.buddy;
      const voice = buddy && buddy.squad === this && buddy.fighting && !buddy.injuries.mute && this.members.includes(buddy) ? buddy : this.members[0]!;
      // How he died, if a man saw it (squad chatter 2, part D: "Where's his head?"); otherwise a body taken apart is said as one.
      if (!cut && !o.comms.talk?.witness.grief(kill, dead, voice)) o.comms.say('manDown', voice, dead, { flags: { brutal: kill.gibbed || kill.headshot || kill.severedCount > 0 } });
      // The squad's anchor: losing him is said, and the men hear it (chatter/listeners.ts).
      if (dead?.role === 'machinegun') {
        o.comms.after(1.5, () => {
          if (voice.fighting && voice.e.alive) o.comms.say('gunDown', voice, dead);
        });
      }
    }
    const pal = dead?.buddy;
    if (pal && pal.squad === this && this.members.includes(pal)) revenge(o, pal, dead!);
    const deadRadio = dead !== null && dead === this.radioman;
    if (deadRadio || this.fighters() === 0) radioLoss(o, this, dead);
    else o.comms.after(1.8, () => { if (this.fighters() > 0 && this.radioman) radioLoss(o, this, dead); });
    while (this.lossTimes.length > 0 && now - this.lossTimes[0]! > RAPID_SECONDS) this.lossTimes.shift();
    if (this.lossTimes.length >= Math.ceil(this.strength * RAPID_SHARE) && this.members.length > 0) {
      // A squad cut down this fast leaves survivors who have just watched it happen.
      this.lossTimes.length = 0;
      for (const m of this.members) o.scare(m, FEAR.rapidLosses);
      o.squadShattered(this, kill);
    }
  }

  fighters(): number {
    let n = 0;
    for (const m of this.members) if (m.fighting) n++;
    return n;
  }

  private centroid(out: THREE.Vector3): number {
    return this.teamCentre(out, -1);
  }

  private teamCentre(out: THREE.Vector3, team: number): number {
    out.set(0, 0, 0);
    let n = 0;
    for (const m of this.members) {
      if (!m.fighting || (team >= 0 && m.team !== team)) continue;
      out.add(m.e.position);
      n++;
    }
    if (n > 0) out.multiplyScalar(1 / n);
    return n;
  }

  private meanMorale(): number {
    let sum = 0;
    let n = 0;
    for (const m of this.members) {
      if (!m.fighting) continue;
      sum += m.morale;
      n++;
    }
    return n > 0 ? sum / n : 0;
  }

  private teamBusy(): boolean {
    for (const m of this.members) if (m.fighting && (m.task === 'move' || m.hasOrder)) return true;
    return false;
  }

  private moverBusy(): boolean {
    for (const m of this.members) if (m.fighting && m.team === this.movingTeam && (m.task === 'move' || m.hasOrder)) return true;
    return false;
  }

  /** Deaths empty one team faster than the other, and a squad with no team to send cannot flank. */
  private evenTeams(): void {
    let team1 = 0;
    let spare: Soldier | null = null;
    for (const m of this.members) {
      if (!m.fighting) continue;
      if (m.team === 1) team1++;
      else if (!m.def.base) spare = m;
    }
    if (team1 === 0 && spare && this.fighters() >= 2) spare.team = 1;
  }

  // -------------------------------------------------------------------------------------------
  // Knowledge
  // -------------------------------------------------------------------------------------------

  /** Lying in ambush, keeping silent (the chatter's small talk leaves such a squad alone). */
  get inAmbush(): boolean {
    return this.lying;
  }

  get inContact(): boolean {
    return this.outpost.w.now - this.seenAt < CONTACT_MEMORY;
  }

  /** Someone in the squad saw or heard something. It goes round the squad at once and out on the radio. */
  report(s: Soldier, at: THREE.Vector3, seen: boolean): void {
    const { outpost: o } = this;
    const now = o.w.now;
    // Noise is no reason to doubt what somebody can see.
    if (!seen && now - this.seenAt < 3) return;
    const stale = now - this.knownAt;
    this.threat.copy(at);
    this.knownAt = now;
    if (seen) {
      if (now - this.seenAt > CALLOUT_GAP) {
        // Found again after a long while, or by a man who has watched him kill: chatter/memory.ts.
        o.comms.say('contact', s, null, { flags: { again: this.seenAt > 0 && now - this.seenAt > AGAIN_AFTER, survivor: s.witnessed > 0 } });
        o.comms.after(1.5, () => { if (this.fighters() > 0) contactReport(o, this); });
      }
      this.seenAt = now;
      this.trail.copy(o.track.velocity);
      if (o.overtimeActive) o.platoon.onSighting(now);
    } else if (stale > 6) o.comms.say('noise', s);
    o.radio(at, seen, this);
  }

  /** The radio has something newer than this squad knows. */
  adopt(at: THREE.Vector3, time: number): void {
    if (time <= this.knownAt) return;
    this.threat.copy(at);
    this.knownAt = time;
  }

  /** Somebody saw a moment worth having: the threat reloading, blinded or hurt. */
  /** Hold where they are and think again after `seconds`: the gun is gone and nobody moves until somebody decides. */
  hold(seconds: number): void {
    this.stunnedUntil = Math.max(this.stunnedUntil, this.outpost.w.now + seconds);
  }

  opening(seconds: number): void {
    this.openUntil = Math.max(this.openUntil, this.outpost.w.now + seconds);
  }

  /** Rounds landed among the men. An ambush that has been found is an ambush no longer. */
  fired(): void {
    this.firedOn = true;
  }

  /**
   * The Commander says so. Prices the drill at nothing for a while and the planner does the rest. False if the squad has no way to do it,
   * and then nothing has changed: he must never be heard giving an order his men cannot carry out.
   */
  obey(drill: ActionId, seconds: number): boolean {
    const now = this.outpost.w.now;
    const facts = this.readFacts(now);
    const until = now + seconds;
    this.buildPrices(now, facts, drill, until);
    const probeLen = makePlan(facts, GOALS.destroy, this.blocked(now, 'destroy'), this.prices, _probePlan);
    const index = actionIndex(drill);
    let found = false;
    for (let i = 0; i < probeLen; i++) {
      if (_probePlan[i] === index) {
        found = true;
        break;
      }
    }
    if (!found) return false;
    this.ordered = drill;
    this.orderedUntil = until;
    this.goal = 'destroy';
    if (this.drill) this.leaveDrill();
    this.evenTeams();
    for (let i = 0; i < probeLen; i++) this.plan[i] = _probePlan[i]!;
    this.planLength = probeLen;
    this.planStep = 0;
    this.planAt = now;
    return true;
  }

  /** A mission's 'hold': quiet, on this mark, until somebody comes close or starts shooting. `patient` lets the player walk right in first. */
  lieStill(patient = false): void {
    this.lying = true;
    this.patient = patient;
    this.goal = 'waylay';
    this.planLength = 0;
    this.ambushUntil = Infinity;
    for (const s of this.members) s.silent = true;
  }

  /** Let off the leash. */
  stopLying(): void {
    if (!this.lying) return;
    this.lying = false;
    this.ambushUntil = 0;
    this.spring();
  }

  // -------------------------------------------------------------------------------------------
  // Overtime platoon hooks (strictly inactive in rounds 1-10)
  // -------------------------------------------------------------------------------------------

  /** Queues a platoon order announced on radio; the squad waits until `order.movesAt` before acting. */
  schedulePlatoonOrder(order: PlatoonOrder): void {
    this.pendingPlatoonOrder = order;
  }

  /** Immediate wall-shooting counter: anyone behind thin cover (or thin partition) shifts to thick cover at once. */
  onWallShootingDetected(now: number): void {
    const { outpost: o } = this;
    if (!o.overtimeActive || this.directed) return;
    const playerPos = o.w.player.position;
    let moved = 0;
    for (const s of this.members) {
      if (!s.fighting || s.role === 'shield') continue;
      if (s.spot && !o.cover.isSpotExposedToWallShot(playerPos, s.spot)) continue;
      _anchor.copy(s.e.position);
      const spot = this.seek(s, 26, Math.max(s.def.near * 0.65, 7), Math.max(s.def.far, 45), NaN, false, playerPos);
      if (spot && spot !== s.spot && !o.cover.isSpotExposedToWallShot(playerPos, spot) && this.overtimeSpotAllowed(spot)) {
        this.send(s, spot, 2, moved++ * 0.1);
      }
    }
    if (moved > 0) this.coverFireUntil = Math.max(this.coverFireUntil, now + 4);
  }

  /** Immediate flamethrower counter: abort doorway stacks/rushes and push anyone < 16 m back out. */
  onFlamerDetected(now: number): void {
    const { outpost: o } = this;
    if (!o.overtimeActive || this.directed) return;
    if (this.drill === 'breach' || this.drill === 'rush') {
      this.leaveDrill();
      this.planLength = 0;
      this.openUntil = 0;
    }
    const playerPos = o.w.player.position;
    let moved = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      const dist = s.e.position.distanceTo(playerPos);
      if (dist >= 16) continue;
      const away = Math.atan2(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z);
      _anchor.set(playerPos.x + Math.sin(away) * 21, s.e.position.y, playerPos.z + Math.cos(away) * 21);
      if (o.w.ctx.world.nav.nearest(_anchor, 7, _anchor)) {
        const spot = this.seek(s, 10, 17, 42, away, false, playerPos);
        if (spot && spot !== s.spot && this.overtimeSpotAllowed(spot)) this.send(s, spot, 2, moved++ * 0.1);
        else o.order(s, _anchor, null, 2, moved++ * 0.1);
      }
    }
    if (moved > 0) this.coverFireUntil = Math.max(this.coverFireUntil, now + 4);
  }

  /** Immediate sword counter: abort solo chases/rushes, pull men into buddy pairs, and kite back. */
  onSwordDetected(now: number): void {
    const { outpost: o } = this;
    if (!o.overtimeActive || this.directed) return;
    if (this.drill === 'breach' || this.drill === 'rush') {
      this.leaveDrill();
      this.planLength = 0;
      this.openUntil = 0;
    }
    this.overtimeSwordDiscipline(now);
  }

  /** Sonar counter: men holding cover shift 6-10 m laterally after a ping so the scan goes stale. */
  onSonarShift(at: THREE.Vector3, now: number): void {
    const { outpost: o } = this;
    if (!o.overtimeActive || this.directed || this.drill === 'breach' || this.drill === 'lieInWait') return;
    let moved = 0;
    for (const s of this.members) {
      if (!s.fighting || s.task !== 'hold' || s.hasOrder || s.role === 'shield') continue;
      if (s.e.position.distanceTo(at) > 45) continue;
      const side = (s.seat % 2 === 0 ? 1 : -1) * 1.1;
      const b = Math.atan2(s.e.position.x - at.x, s.e.position.z - at.z) + side * 0.55;
      _anchor.set(s.e.position.x + Math.sin(b) * 7.5, s.e.position.y, s.e.position.z + Math.cos(b) * 7.5);
      if (!o.w.ctx.world.nav.nearest(_anchor, 5, _anchor)) continue;
      const spot = this.seek(s, 8, Math.max(s.def.near * 0.7, 7), s.def.far, NaN, false);
      if (spot && spot !== s.spot && this.overtimeSpotAllowed(spot)) {
        this.send(s, spot, 2, moved++ * 0.15);
      }
    }
    if (moved > 0) this.coverFireUntil = Math.max(this.coverFireUntil, now + 3.5);
  }

  // -------------------------------------------------------------------------------------------
  // Thinking
  // -------------------------------------------------------------------------------------------

  think(): void {
    const { outpost: o } = this;
    const now = o.w.now;
    this.thinkAt = now + rand(0.4, 0.6);
    if (this.directed || now < this.stunnedUntil || this.knownAt < 0 || this.fighters() === 0) return;
    let orderActivated = false;
    if (o.overtimeActive && this.pendingPlatoonOrder && now >= this.pendingPlatoonOrder.movesAt) {
      const ord = this.pendingPlatoonOrder;
      this.pendingPlatoonOrder = null;
      ord.activated = true;
      this.activePlatoonOrder = ord;
      if (Number.isFinite(ord.sector)) this.sector = ord.sector;
      orderActivated = true;
    }
    this.checkPanic(now);
    const facts = this.readFacts(now);
    const goal = this.chooseGoal(now, facts);
    const fresh = facts & ~this.lastFacts & REACT_TO;
    this.lastFacts = facts;
    if (orderActivated || goal !== this.goal || fresh !== 0 || this.planStep >= this.planLength || now - this.planAt > PLAN_LIFE) this.replan(now, goal, facts);
    if (this.planStep >= this.planLength) return;
    if (this.goal === 'destroy' && this.drill !== 'rush') {
      this.takeCover();
      this.fixFiringLines(now);
    }
    if (o.overtimeActive) this.overtimeCoverDiscipline(now);
    this.run(now, facts);
  }

  /** What the squad believes, as bits. Everything it decides comes from these. */
  private readFacts(now: number): number {
    const { outpost: o } = this;
    let f = 0;
    if (now - this.knownAt < LOCATED_MEMORY) f |= LOCATED;
    if (this.inContact) f |= CONTACT;
    if (now < this.pinnedUntil || o.pinnedByAnother(this, now)) f |= PINNED;
    if (now < this.openUntil) f |= OPENING;
    if (o.stillFor >= CAMP_SECONDS) f |= CAMPING;
    if (o.track.speed >= RUN_SPEED) f |= RUNNING;
    if (this.waiting) f |= WAITING;
    if (this.safe) f |= SAFE;
    if (this.formed) f |= FORMED;
    if (o.captives.held) f |= SHIELDED;
    if (o.w.player.airborne) f |= AIRBORNE;
    if (o.w.player.heavyArmor) f |= HEAVY_ARMOR;
    if (o.doctrine.stacks && now >= this.stackReadyAt && now - this.seenAt > STACK_AFTER && this.fighters() >= 3 && this.findDoor()) f |= DOOR;
    if (now >= this.grenadeReadyAt && f & LOCATED) {
      if (this.thrower('frag')) f |= HAS_FRAG;
      if (this.thrower('flash')) f |= HAS_FLASH;
    }
    if (o.overtimeActive) {
      if (this.activePlatoonOrder) f |= PLATOON_TASK;
      const habits = o.platoon.habits;
      if (habits.has('flamethrower') || habits.has('swordRush')) {
        f &= ~DOOR;
      } else if (this.activePlatoonOrder?.task === 'clear' && this.fighters() >= 2 && now >= this.stackReadyAt) {
        const ex = o.platoon.graph.exitFor(this.activePlatoonOrder.roomId, this.activePlatoonOrder.exitIndex);
        if (ex && (this.hasAnyGrenade() || this.activePlatoonOrder.goAt > 0)) {
          this.door = ex.door;
          this.doorInto = (this.threat.x - ex.door.x) * ex.door.dx + (this.threat.z - ex.door.z) * ex.door.dz >= 0 ? 1 : -1;
          f |= DOOR;
        }
      }
    }
    return f;
  }

  private chooseGoal(now: number, facts: number): GoalId {
    if (this.lying) return 'waylay';
    if (this.goal === 'survive') return facts & SAFE ? 'recover' : 'survive';
    if (this.goal === 'recover') {
      if (!(facts & FORMED)) return 'recover';
      this.safe = this.formed = false;
      if (this.outpost.overtimeActive) return 'destroy';
      return Math.random() < AMBUSH_AFTER_RETREAT && this.ambushDoor(this.rally) ? this.startWaylay(now) : 'destroy';
    }
    if (now >= this.fallbackReadyAt && this.shouldFallBack()) return 'survive';
    if (this.outpost.overtimeActive && this.activePlatoonOrder) {
      const task = this.activePlatoonOrder.task;
      if (task === 'ambushLong' || task === 'ambushShort') {
        if (this.goal === 'waylay') {
          return now < this.ambushUntil ? 'waylay' : 'destroy';
        }
        if (this.activePlatoonOrder.issuedAt > this.lastAmbushSprungAt) {
          this.ambushUntil = now + 22;
          return 'waylay';
        }
        return 'destroy';
      }
      // Non-ambush platoon task ends any stale waylay state cleanly.
      if (this.goal === 'waylay') {
        this.quietOff();
        return 'destroy';
      }
      return 'destroy';
    }
    if (this.goal === 'waylay') return now < this.ambushUntil && !(facts & CONTACT && !this.waiting) ? 'waylay' : 'destroy';
    if (this.wantsAmbush(now, facts)) return this.startWaylay(now);
    return 'destroy';
  }

  private startWaylay(now: number): GoalId {
    this.ambushUntil = now + AMBUSH_SECONDS;
    return 'waylay';
  }

  /** One squad waits while another pushes. A side that all sat on doors would be a side the player could walk away from. */
  private wantsAmbush(now: number, facts: number): boolean {
    if (facts & CONTACT || now < this.ambushReadyAt || this.fighters() < 3 || this.grade === 'conscript' || Math.random() > AMBUSH_CHANCE) return false;
    let pushing = 0;
    for (const q of this.outpost.squads) {
      if (q === this) continue;
      if (q.goal === 'waylay') return false;
      if (q.goal === 'destroy' && q.fighters() > 0 && !q.directed) pushing++;
    }
    this.centroid(_c);
    const door = pushing > 0 ? this.ambushDoor(_c) : null;
    return door !== null && this.comingThrough(door);
  }

  /** Waiting on a door is only worth anything if something is about to use it. */
  private comingThrough(door: Door): boolean {
    const { threat } = this;
    const v = this.outpost.track.velocity;
    const dx = door.x - threat.x, dz = door.z - threat.z;
    const reach = Math.hypot(dx, dz);
    const speed = Math.hypot(v.x, v.z);
    return reach < AMBUSH_THREAT_REACH && speed > 2 && (v.x * dx + v.z * dz) / (speed * reach || 1) > AMBUSH_HEADING;
  }

  private shouldFallBack(): boolean {
    const dread = this.outpost.dread.value;
    const morale = this.meanMorale();
    const lost = this.strength - this.members.length;
    // Facing the flamethrower, a squad gives ground sooner (fireFear.ts).
    let fire = 0;
    for (const m of this.members) if (m.fighting && m.fireLevel > 0) fire = FIRE.fallBack;
    return (lost * 2 >= this.strength && morale < 72 + fire) || morale < 45 + fire + dread * 0.3;
  }

  /**
   * "Kill him now!": the leader facing the flamethrower orders a rush (an opening, and the drill priced at nothing). False when the
   * squad has no way to do it. Frightened men stop at the hose's line (`Outpost.order`); the determined go all the way.
   */
  fireRush(now: number): boolean {
    if (this.goal !== 'destroy') return false;
    this.opening(RUSH_SECONDS);
    if (!this.obey('rush', RUSH_SECONDS)) return false;
    this.fireOrderUntil = now + 3;
    return true;
  }

  private buildPrices(now: number, facts: number, ordered: ActionId | null, orderedUntil: number): void {
    const { prices } = this;
    basePrices(prices);
    // Round 1-10 PRNG invariance: draw exactly BASE_ACTION_COUNT randoms outside Overtime.
    const count = this.outpost.overtimeActive ? ACTION_COUNT : BASE_ACTION_COUNT;
    for (let i = 0; i < count; i++) prices[i]! *= rand(0.88, 1.12);
    if (facts & CAMPING) {
      prices[actionIndex('frag')] = 1.1;
      prices[actionIndex('flash')] = 1.6;
    }
    if (facts & RUNNING) prices[actionIndex('cutOff')] = 1.2;
    if (facts & AIRBORNE) {
      prices[actionIndex('standOff')] = 1.1;
      prices[actionIndex('baseOfFire')] = 0.7;
      prices[actionIndex('cutOff')] = NEVER;
      prices[actionIndex('flank')] = NEVER;
    } else if (facts & HEAVY_ARMOR) {
      prices[actionIndex('standOff')] = 1.4;
      prices[actionIndex('flank')] = 1.5;
      prices[actionIndex('cutOff')] = NEVER;
    }
    this.centroid(_c);
    if (_c.distanceTo(this.threat) > CUT_REACH) prices[actionIndex('cutOff')] = NEVER;
    // Somebody is holding one of ours. The way past that is round the side.
    if (facts & SHIELDED) prices[actionIndex('flank')] = 0.5;
    if (this.fighters() < 3) prices[actionIndex('flank')]! *= 1.6;
    if (now < orderedUntil && ordered) prices[actionIndex(ordered)] = 0;

    if (this.outpost.overtimeActive && this.activePlatoonOrder) {
      const task = this.activePlatoonOrder.task;
      switch (task) {
        case 'fix':
          prices[actionIndex('baseOfFire')] = 0.1;
          prices[actionIndex('holdAngle')] = 0.35;
          break;
        case 'hammer':
          prices[actionIndex('flank')] = 0.1;
          prices[actionIndex('holdAngle')] = 0.45;
          break;
        case 'block':
        case 'security':
          prices[actionIndex('block')] = 0.1;
          break;
        case 'push':
          if (facts & HAS_FRAG) prices[actionIndex('flush')] = 0.1;
          prices[actionIndex('block')] = 0.2;
          break;
        case 'clear':
          if (facts & DOOR) prices[actionIndex('breach')] = 0.05;
          if (facts & HAS_FRAG) prices[actionIndex('flush')] = 0.25;
          prices[actionIndex('block')] = 0.35;
          break;
        case 'bait':
          prices[actionIndex('bait')] = 0.1;
          break;
        case 'holdAngle':
        case 'overwatch':
        case 'reserve':
          prices[actionIndex('holdAngle')] = 0.1;
          break;
      }
    }
  }

  private replan(now: number, goal: GoalId, facts: number): void {
    // The new goal first: what a drill leaves behind depends on whether the squad still means to lie in wait.
    this.goal = goal;
    if (this.drill) this.leaveDrill();
    this.evenTeams();
    this.buildPrices(now, facts, this.ordered, this.orderedUntil);
    this.planLength = makePlan(facts, GOALS[goal], this.blocked(now, goal), this.prices, this.plan);
    this.planStep = 0;
    this.planAt = now;
  }

  private blocked(now: number, goal: GoalId): number {
    let mask = 0;
    for (let i = 0; i < ACTION_COUNT; i++) if (now < this.blockedUntil[i]!) mask |= 1 << i;
    if (goal === 'waylay') {
      for (const a of ACTIONS) if (a.id !== 'setAmbush' && a.id !== 'lieInWait') mask |= actionBit(a.id);
      return mask & ~(actionBit('setAmbush') | actionBit('lieInWait'));
    }
    mask |= actionBit('setAmbush') | actionBit('lieInWait');
    if (goal === 'destroy') mask |= actionBit('retreat') | actionBit('regroup');
    if (this.outpost.overtimeActive) {
      const habits = this.outpost.platoon.habits;
      if (habits.has('flamethrower') || habits.has('swordRush')) {
        mask |= actionBit('breach') | actionBit('rush');
      }
      if (this.activePlatoonOrder) {
        if (this.activePlatoonOrder.stayOutside) mask |= actionBit('rush');
        if (this.activePlatoonOrder.task !== 'clear') mask |= actionBit('breach');
      }
    }
    return mask;
  }

  private run(now: number, facts: number): void {
    const index = this.plan[this.planStep]!;
    const action = ACTIONS[index]!;
    if (this.drill !== action.id) {
      // A drill whose ground has gone by the time its turn comes is no use. Think again.
      if ((facts & action.needs) !== action.needs) {
        this.planLength = 0;
        return;
      }
      this.enter(action.id, now);
    }
    const result = this.step(action.id, now);
    if (result === GOING) return;
    this.leaveDrill();
    this.outpost.w.ctx.events.emit('squad:drill', { squad: this.name, drill: action.id, done: result === DONE, seconds: now - this.drillAt });
    if (result === DONE) this.planStep++;
    else {
      this.blockedUntil[index] = now + BLOCK_SECONDS;
      this.planLength = 0;
    }
  }

  private enter(id: ActionId, now: number): void {
    this.drill = this.lastDrill = id;
    this.drillAt = this.lastDrillAt = now;
    this.stage = 0;
    this.stepUntil = 0;
    switch (id) {
      case 'search': this.mode = 'advance'; break;
      case 'baseOfFire': this.enterBaseOfFire(now); break;
      case 'flank': this.enterFlank(now); break;
      case 'cutOff': this.enterCutOff(now); break;
      case 'frag': this.enterThrow(now, 'frag'); break;
      case 'flash': this.enterThrow(now, 'flash'); break;
      case 'breach': this.enterBreach(now); break;
      case 'rush': this.enterRush(now); break;
      case 'standOff': this.enterStandOff(now); break;
      case 'setAmbush': this.enterSetAmbush(now); break;
      case 'lieInWait': this.mode = 'ambush'; break;
      case 'retreat': this.enterRetreat(); break;
      case 'regroup': this.enterRegroup(now); break;
      case 'block': this.enterBlock(now); break;
      case 'bait': this.enterBait(now); break;
      case 'flush': this.enterFlush(now); break;
      case 'holdAngle': this.enterHoldAngle(now); break;
    }
  }

  private step(id: ActionId, now: number): StepResult {
    switch (id) {
      case 'search': return this.stepSearch(now);
      case 'baseOfFire': return this.stepBaseOfFire(now);
      case 'flank': return this.stepFlank(now);
      case 'cutOff': return this.stepCutOff(now);
      case 'frag':
      case 'flash': return this.stepThrow(now);
      case 'breach': return this.stepBreach(now);
      case 'rush': return this.stepRush(now);
      case 'standOff': return this.stepStandOff(now);
      case 'setAmbush': return this.stepSetAmbush(now);
      case 'lieInWait': return this.stepLieInWait(now);
      case 'retreat': return this.stepRetreat(now);
      case 'regroup': return this.stepRegroup(now);
      case 'block': return this.stepBlock(now);
      case 'bait': return this.stepBait(now);
      case 'flush': return this.stepFlush(now);
      case 'holdAngle': return this.stepHoldAngle(now);
    }
  }

  /** Whatever the drill left switched on, because a squad can be pulled out of one at any moment. */
  private leaveDrill(): void {
    if (this.drill === 'setAmbush' || this.drill === 'lieInWait') {
      if (!this.waiting || this.goal !== 'waylay') this.quietOff();
    }
    if (this.drill === 'breach') this.door = null;
    this.drill = null;
  }

  private quietOff(): void {
    this.waiting = false;
    for (const s of this.members) s.silent = false;
  }

  /** A panicking man stops waiting for orders. */
  private checkPanic(now: number): void {
    const { outpost: o } = this;
    const ot = o.overtimeActive;
    for (const s of this.members) {
      if (s.state !== 'panicked' || !s.fighting || s.task !== 'hold' || s.hasOrder || now < s.orderAt + PANIC_COOLDOWN) continue;
      const away = Math.atan2(s.e.position.x - this.threat.x, s.e.position.z - this.threat.z) + rand(-0.7, 0.7);
      _anchor.set(s.e.position.x + Math.sin(away) * PANIC_RETREAT, s.e.position.y, s.e.position.z + Math.cos(away) * PANIC_RETREAT);
      if (!o.w.ctx.world.nav.nearest(_anchor, 7, _anchor)) continue;
      const spot = this.seek(s, 9, 16, 60, NaN, false);
      s.orderAt = now;
      if (spot && spot !== s.spot && (!ot || this.overtimeSpotAllowed(spot))) {
        this.send(s, spot, 2, 0);
        o.comms.say('panic', s);
      }
    }
  }

  private seek(s: Soldier, radius: number, near: number, far: number, bearing: number, needShot: boolean, target: THREE.Vector3 = this.threat): CoverSpot | null {
    const q = this.queryFor(s, radius, near, far, target);
    q.bearing = bearing;
    q.needShot = needShot;
    return this.outpost.cover.pick(q, _reading);
  }

  private queryFor(s: Soldier, radius: number, near: number, far: number, target: THREE.Vector3 = this.threat): SpotQuery {
    const q = _query;
    q.radius = radius;
    q.threat.copy(target);
    q.near = near;
    q.far = far;
    q.bearing = NaN;
    q.needShot = true;
    q.spacing = this.outpost.doctrine.spacing;
    q.uid = s.e.uid;
    q.from.copy(s.e.position);
    // A belt or a long rifle wants height.
    q.height = s.def.base ? 1 : 0;
    q.avoidThin = false;
    q.threatEye = undefined;
    if (this.outpost.overtimeActive) {
      q.threatEye = this.outpost.w.player.eye;
      const habits = this.outpost.platoon.habits;
      if (habits.has('wallShooting')) {
        q.avoidThin = true;
        q.radius = Math.max(q.radius, 22);
      }
      if (habits.has('flamethrower')) {
        q.near = Math.max(q.near, 16.5);
        q.far = Math.max(q.far, 36);
      }
      if (habits.has('swordRush')) {
        q.spacing = 1.2;
        q.near = Math.max(q.near, 15);
      }
      if (habits.has('explosives')) {
        q.spacing = Math.max(q.spacing, 4.5);
      }
      if (habits.has('rangeClose')) {
        q.near = Math.max(q.near, 16);
      }
    }
    return q;
  }

  private send(s: Soldier, spot: CoverSpot, urgency: Urgency, delay: number): void {
    this.outpost.order(s, spot.position, spot, urgency, delay);
    this.outpost.fireFrom(s, spot, _reading);
  }

  /** Near `_anchor`, or at it when no cover is to be had: nobody stays where he was just because there is no wall. */
  private moveUp(s: Soldier, urgency: Urgency, delay: number, radius: number): boolean {
    const spot = s.role === 'shield' ? null : this.seek(s, radius, s.def.near, s.def.far, NaN, false);
    if (spot === s.spot && spot !== null) return false;
    if (spot) this.send(s, spot, urgency, delay);
    else this.outpost.order(s, _anchor, null, urgency, delay);
    return true;
  }

  /** Someone on `team`, preferring a man who is not moving. */
  private pick(team: 0 | 1): Soldier | null {
    let any: Soldier | null = null;
    for (const s of this.members) {
      if (!s.fighting || s.team !== team) continue;
      if (s.task === 'hold') return s;
      any = s;
    }
    return any;
  }

  private withinReach(s: Soldier, to: THREE.Vector3): boolean {
    return this.outpost.routes.find(s.e.position, to, this.axis, this.outpost.intel) && this.axis.length <= MAX_MANOEUVRE;
  }

  /** Nobody stays in the open by choice. A shield is its own cover. */
  private takeCover(): void {
    const ot = this.outpost.overtimeActive;
    for (const s of this.members) {
      if (!s.fighting || s.task !== 'hold' || s.hasOrder || s.spot || s.role === 'shield') continue;
      _anchor.copy(s.e.position);
      const spot = this.seek(s, ot ? 13 : 9, s.def.near * 0.6, s.def.far, NaN, !ot);
      if (spot && (!ot || this.overtimeSpotAllowed(spot))) this.send(s, spot, 2, 0);
    }
  }

  /** Between manoeuvres: a man who cannot see the fight from where he is should go somewhere he can. */
  private fixFiringLines(now: number): void {
    const { outpost: o } = this;
    const ot = o.overtimeActive;
    for (const s of this.members) {
      if (!s.fighting || s.task !== 'hold' || s.hasOrder) continue;
      if (s.canShoot || s.noShotSince === 0 || now - s.noShotSince < NO_SHOT_PATIENCE) continue;
      _anchor.copy(s.e.position);
      s.noShotSince = now;
      const spot = this.seek(s, 11, s.def.near, s.def.far, NaN, true);
      if (spot && spot !== s.spot && this.withinReach(s, spot.position) && (!ot || this.overtimeSpotAllowed(spot))) {
        let delay = 0;
        if (ot && s.e.position.distanceTo(o.w.player.position) <= 52 && !this.hasCoveringFire(s, now)) {
          this.forceCoveringTeam(s.team, now);
          delay = 0.55;
        }
        this.send(s, spot, 1, delay);
      } else o.fireFrom(s, s.spot, _reading);
    }
  }

  /** Where a man with no view puts his rounds. A gun walks them across the lane the threat was last in, so the ground stays denied. */
  fireOnLane(s: Soldier, out: THREE.Vector3, now: number): void {
    out.copy(this.threat);
    if (!s.def.base) return;
    const dx = this.threat.x - s.e.position.x, dz = this.threat.z - s.e.position.z;
    const d = Math.hypot(dx, dz) || 1;
    const sway = Math.sin(now * LANE_RATE + s.seat * 1.7) * LANE_WIDTH;
    out.x += (-dz / d) * sway;
    out.z += (dx / d) * sway;
  }

  /** Whether a man with no view should be firing at all. A belt spent on a place nobody has looked at for a while is a belt thrown away. */
  firesBlind(now: number): boolean {
    const quiet = now - this.seenAt;
    return quiet < LAST_SEEN_FIRE || (now < this.coverFireUntil && quiet < COVER_FIRE_STALE);
  }

  // -------------------------------------------------------------------------------------------
  // Search
  // -------------------------------------------------------------------------------------------

  private stepSearch(now: number): StepResult {
    const { outpost: o } = this;
    if (this.inContact) return DONE;
    if (now < this.stepUntil && this.teamBusy()) return GOING;
    this.centroid(_c);
    if (o.overtimeActive) {
      const target = this.activePlatoonOrder ? this.activePlatoonOrder.anchor : this.threat;
      const stayOut = this.activePlatoonOrder?.stayOutside ?? true;
      const distToPlayer = _c.distanceTo(o.w.player.position);
      const distToTarget = _c.distanceTo(target);
      if (distToTarget < ARRIVED && !this.activePlatoonOrder) {
        o.lostTheTrail();
        this.stepUntil = now + 1;
        return GOING;
      }
      if (distToPlayer <= 52 && !o.platoon.habits.has('swordRush')) {
        // Alternating fire-team covered bounds so movers are always screened by the other team or smoke.
        this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0;
        const moved = this.overtimeAdvanceTo(target, this.lastBoundTeam, 2, stayOut, now);
        if (moved === 0) {
          this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0;
          this.overtimeAdvanceTo(target, this.lastBoundTeam, 2, stayOut, now);
        }
        this.stepUntil = now + 3.8;
        return GOING;
      }
      this.overtimeAdvanceTo(target, -1, 2, stayOut, now);
      this.stepUntil = now + 4.5;
      return GOING;
    }
    // A runner keeps running. The place to go is ahead of where it was last seen, not the place itself.
    const fresh = now - this.seenAt < LOCATED_MEMORY;
    _p.copy(this.threat);
    if (fresh && Math.hypot(this.trail.x, this.trail.z) > RUN_SPEED) {
      const speed = Math.hypot(this.trail.x, this.trail.z);
      _p.x += (this.trail.x / speed) * LEAD_THE_TRAIL;
      _p.z += (this.trail.z / speed) * LEAD_THE_TRAIL;
      if (!o.w.ctx.world.nav.nearest(_p, 5, _p)) _p.copy(this.threat);
    }
    if (!o.routes.find(_c, _p, this.axis)) return FAILED;
    const left = this.axis.length;
    this.filing = left > BOUND_RANGE;
    if (left < ARRIVED) {
      // Nothing here. Only Command can say where to look next.
      o.lostTheTrail();
      this.stepUntil = now + 1;
      return GOING;
    }
    this.axis.pointAt(this.filing ? COLUMN_LEG : BOUND_LENGTH, _anchor);
    const pace: Urgency = fresh ? 2 : 1;
    let i = 0;
    for (const s of this.members) if (s.fighting && !this.holdsHeight(s) && this.moveUp(s, pace, i * ORDER_STAGGER + s.team * 0.8, 7)) i++;
    if (i > 0 && !this.filing && this.leader) o.comms.say('moving', this.leader);
    this.stepUntil = now + STEP_TIMEOUT;
    return GOING;
  }

  // -------------------------------------------------------------------------------------------
  // Base of fire
  // -------------------------------------------------------------------------------------------

  private enterBaseOfFire(now: number): void {
    const { outpost: o } = this;
    this.mode = 'engage';
    this.sector = this.bearingFromThreat();
    this.flankSide = this.id % 2 === 0 ? 1 : -1;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.climb();
    const gun = this.pick(0);
    if (gun) o.comms.say('pinning', gun);
  }

  /** A gun on a tower owns a lane the whole way down. A man with a belt who can get up onto something goes and does it. */
  private climb(): void {
    for (const s of this.members) {
      if (!s.fighting || !s.def.base || s.task !== 'hold' || this.holdsHeight(s)) continue;
      _anchor.copy(s.e.position);
      _query.anyFloor = true;
      const spot = this.outpost.cover.pick(this.queryFor(s, CLIMB_REACH, s.def.near, s.def.far * 2), _reading);
      _query.anyFloor = false;
      if (spot && spot !== s.spot && spot.position.y - s.e.position.y >= HIGH_GROUND && this.walksTo(s, spot)) this.send(s, spot, 2, 0);
    }
  }

  /** A route to the foot of a tower is not a route up it. */
  private walksTo(s: Soldier, spot: CoverSpot): boolean {
    const { axis } = this;
    return this.withinReach(s, spot.position) && Math.abs(axis.y[axis.count - 1]! - spot.position.y) < 1;
  }

  /** On height with a gun: he has what he came for, and nobody walks him down off it to go looking. */
  private holdsHeight(s: Soldier): boolean {
    return s.def.base && s.e.position.y - this.threat.y >= HIGH_GROUND;
  }

  private stepBaseOfFire(now: number): StepResult {
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    let firing = false;
    for (const m of this.members) if (m.fighting && now - m.firedAt < 1.2) firing = true;
    if (!firing && now - this.drillAt < BASE_SETTLE) return GOING;
    this.pinnedUntil = now + PINNED_MEMORY;
    return DONE;
  }

  // -------------------------------------------------------------------------------------------
  // Flank
  // -------------------------------------------------------------------------------------------

  private enterFlank(now: number): void {
    const { outpost: o } = this;
    this.mode = 'engage';
    this.movingTeam = 1;
    // Wherever the base is now, which is not always where it was when the drill was planned.
    if (this.teamCentre(_p, 0) === 0 && this.centroid(_p) === 0) {
      this.stage = 0;
      return;
    }
    if (o.overtimeActive && this.activePlatoonOrder && Number.isFinite(this.activePlatoonOrder.sector)) {
      this.sector = this.activePlatoonOrder.sector;
    } else {
      this.sector = Math.atan2(_p.x - this.threat.x, _p.z - this.threat.z);
      this.chooseFlankSide();
    }
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    const moved = this.sendFlankers();
    this.stage = moved;
    this.stepUntil = now + FLANK_TIMEOUT;
    this.flankAim.copy(this.threat);
    this.reaimAt = now + REAIM_SECONDS;
    if (moved === 0) return;
    const mover = this.pick(1);
    if (mover) o.comms.say('flanking', mover);
    const cover = this.pick(0);
    if (cover) {
      if (mover) o.comms.after(1.5, () => { if (cover.fighting && cover.e.alive) o.comms.say('covering', cover); });
      else o.comms.say('covering', cover);
    }
  }

  /** The side whose ground the threat cannot see, because a flank is worth nothing once it has been watched coming. */
  private chooseFlankSide(): void {
    const { outpost: o } = this;
    const nav = o.w.ctx.world.nav;
    this.centroid(_c);
    let best = Infinity;
    for (const side of [1, -1] as const) {
      const b = this.sector + (side * o.doctrine.flankAngle * Math.PI) / 180;
      _p.set(this.threat.x + Math.sin(b) * 14, _c.y, this.threat.z + Math.cos(b) * 14);
      if (!nav.nearest(_p, 7, _p) || !o.routes.find(_c, _p, this.axis, o.intel)) continue;
      if (this.axis.length < best) {
        best = this.axis.length;
        this.flankSide = side;
      }
    }
  }

  private sendFlankers(): number {
    const { outpost: o } = this;
    const now = o.w.now;
    const nav = o.w.ctx.world.nav;
    if (o.overtimeActive) {
      const ord = this.activePlatoonOrder;
      const bearing = ord && Number.isFinite(ord.sector)
        ? ord.sector
        : this.sector + (this.flankSide * o.doctrine.flankAngle * Math.PI) / 180;
      const stayOut = ord?.stayOutside ?? true;
      // Alternating fire-team advance when whole squad is assigned `hammer` so the whole squad reaches the flank sector under cover.
      const moveTeam: 0 | 1 = ord?.task === 'hammer' ? (this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0) : 1;
      this.movingTeam = moveTeam;
      this.forceCoveringTeam(moveTeam, now);
      let moved = 0;
      for (const s of this.members) {
        if (!s.fighting || s.team !== moveTeam) continue;
        const range = lerp(s.def.near, s.def.far, 0.35);
        _otDest.set(this.threat.x + Math.sin(bearing) * range, s.e.position.y, this.threat.z + Math.cos(bearing) * range);
        if (!nav.nearest(_otDest, 8, _otDest)) continue;
        if (this.overtimeBoundMember(s, _otDest, 2, moved * ORDER_STAGGER, stayOut, now, bearing)) moved++;
      }
      return moved;
    }
    const bearing = this.sector + (this.flankSide * o.doctrine.flankAngle * Math.PI) / 180;
    let moved = 0;
    for (const s of this.members) {
      if (!s.fighting || s.team !== 1) continue;
      const range = lerp(s.def.near, s.def.far, 0.3);
      _anchor.set(this.threat.x + Math.sin(bearing) * range, s.e.position.y, this.threat.z + Math.cos(bearing) * range);
      if (!nav.nearest(_anchor, 7, _anchor)) continue;
      if (s.role === 'shield') {
        // He is the cover. He walks to the ground the team wants, and the others can use him.
        o.order(s, _anchor, null, 1, moved++ * ORDER_STAGGER);
        continue;
      }
      const spot = this.seek(s, 9, s.def.near * 0.7, s.def.far, bearing, false);
      if (spot && spot !== s.spot && this.withinReach(s, spot.position)) this.send(s, spot, 2, moved++ * ORDER_STAGGER);
      else if (!spot && this.withinReach(s, _anchor)) o.order(s, _anchor, null, 2, moved++ * ORDER_STAGGER);
    }
    return moved;
  }

  private stepFlank(now: number): StepResult {
    if (this.stage === 0) return FAILED;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    if (now >= this.reaimAt && (this.flankAim.distanceToSquared(this.threat) > REAIM_METRES * REAIM_METRES || (this.outpost.overtimeActive && !this.moverBusy()))) {
      this.reaimAt = now + REAIM_SECONDS;
      this.flankAim.copy(this.threat);
      this.sendFlankers();
    }
    const round = this.flankAngle();
    let eyes = false;
    for (const m of this.members) if (m.fighting && m.team === this.movingTeam && m.sees) eyes = true;
    if (round >= FLANK_SUCCESS && (eyes || !this.moverBusy())) {
      this.opening(OPENING_SECONDS);
      return DONE;
    }
    if (now < this.stepUntil && (this.moverBusy() || now - this.drillAt < 2)) return GOING;
    // They got there and it was not enough. Round the side still beats stood in front of it.
    if (round >= FLANK_SUCCESS * 0.6) {
      this.opening(OPENING_SECONDS * 0.5);
      return DONE;
    }
    return FAILED;
  }

  /** Radians between the two teams as the threat sees them. */
  flankAngle(): number {
    const { threat } = this;
    if (this.teamCentre(_p, 0) === 0 || this.teamCentre(_q, 1) === 0) return 0;
    return Math.abs(wrapAngle(Math.atan2(_p.x - threat.x, _p.z - threat.z) - Math.atan2(_q.x - threat.x, _q.z - threat.z)));
  }

  // -------------------------------------------------------------------------------------------
  // Cut-off
  // -------------------------------------------------------------------------------------------

  private enterCutOff(now: number): void {
    const { outpost: o } = this;
    this.mode = 'cutoff';
    this.movingTeam = 1;
    const v = o.track.velocity;
    _p.set(this.threat.x + v.x * CUT_SECONDS, this.threat.y, this.threat.z + v.z * CUT_SECONDS);
    // It is going through a door, if there is one anywhere near where it is going.
    let best = CUT_DOOR_REACH;
    for (const d of o.doors) {
      const reach = Math.hypot(d.x - _p.x, d.z - _p.z);
      if (reach >= best) continue;
      best = reach;
      _p.x = d.x;
      _p.z = d.z;
    }
    let moved = 0;
    this.watch.copy(_p);
    for (const s of this.members) {
      if (!s.fighting || s.team !== 1) continue;
      _anchor.copy(_p);
      if (!o.w.ctx.world.nav.nearest(_anchor, 7, _anchor)) continue;
      const spot = this.seek(s, 11, 3, 16, NaN, false, _p);
      if (spot && this.withinReach(s, spot.position)) this.send(s, spot, 2, moved++ * ORDER_STAGGER);
      else if (this.withinReach(s, _anchor)) o.order(s, _anchor, null, 2, moved++ * ORDER_STAGGER);
    }
    this.stage = moved;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.stepUntil = now + STEP_TIMEOUT;
    if (moved > 0 && this.leader) o.comms.say('cutoff', this.leader);
  }

  private stepCutOff(now: number): StepResult {
    if (this.stage === 0) return FAILED;
    this.coverFireUntil = now + 2;
    let eyes = false;
    for (const m of this.members) if (m.fighting && m.team === 1 && m.sees) eyes = true;
    if (eyes) this.opening(OPENING_SECONDS * 0.6);
    return eyes || !this.moverBusy() || now >= this.stepUntil ? DONE : GOING;
  }

  // -------------------------------------------------------------------------------------------
  // Grenades
  // -------------------------------------------------------------------------------------------

  /** A man in range with a clear throw. A grenade that hits the wall in front of him is the squad's own problem. */
  private thrower(kind: Grenade): Soldier | null {
    const { outpost: o } = this;
    let best: Soldier | null = null;
    let bestD = Infinity;
    _q.copy(this.threat);
    _q.y += GRIP_ON_THREAT;
    for (const s of this.members) {
      if (!s.fighting || s.throwKind || s.silent || s.e.maim.arms === 0) continue;
      if ((kind === 'frag' ? s.grenades : s.flashes) <= 0) continue;
      const d = s.e.position.distanceTo(this.threat);
      if (d < GRENADE_MIN || d > GRENADE_MAX || d + (s.task === 'hold' ? 0 : 4) >= bestD) continue;
      _p.copy(s.e.position);
      _p.y += 1.7;
      if (!o.w.director.clearLine(_p, _q)) continue;
      best = s;
      bestD = d;
    }
    return best;
  }

  private enterThrow(now: number, kind: Grenade): void {
    const { outpost: o } = this;
    this.mode = 'flush';
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    const s = this.thrower(kind);
    this.stage = s ? 1 : 0;
    if (!s) return;
    s.throwKind = kind;
    s.throwAt.copy(this.threat);
    this.grenadeReadyAt = now + GRENADE_COOLDOWN;
    this.stepUntil = now + THROW_PATIENCE;
    o.comms.say('flushing', s);
  }

  private stepThrow(now: number): StepResult {
    if (this.stage === 0) return FAILED;
    let waiting = false;
    for (const m of this.members) if (m.throwKind) waiting = true;
    if (waiting && now < this.stepUntil) return GOING;
    // The move it forces is the opening: the squad goes in behind it, not after it.
    this.opening(OPENING_SECONDS);
    return DONE;
  }

  // -------------------------------------------------------------------------------------------
  // Door breach
  // -------------------------------------------------------------------------------------------

  /** The nearest door with the threat behind it, written to `door`. */
  private findDoor(): boolean {
    const { outpost: o } = this;
    this.centroid(_c);
    let best: Door | null = null;
    let bestD = Infinity;
    let into = 1;
    for (const d of o.doors) {
      if (o.doorTaken(d, this)) continue;
      const ours = (_c.x - d.x) * d.dx + (_c.z - d.z) * d.dz;
      const theirs = (this.threat.x - d.x) * d.dx + (this.threat.z - d.z) * d.dz;
      if (ours * theirs >= 0) continue;
      const reach = Math.hypot(_c.x - d.x, _c.z - d.z);
      const depth = Math.hypot(this.threat.x - d.x, this.threat.z - d.z);
      if (reach > STACK_REACH || depth > STACK_DEPTH || reach + depth >= bestD) continue;
      bestD = reach + depth;
      best = d;
      into = theirs > 0 ? 1 : -1;
    }
    this.door = best;
    this.doorInto = into;
    return best !== null;
  }

  private enterBreach(now: number): void {
    const { outpost: o } = this;
    this.mode = 'stack';
    this.breachBangThrown = false;
    if (o.overtimeActive && this.activePlatoonOrder?.task === 'clear') {
      const ex = o.platoon.graph.exitFor(this.activePlatoonOrder.roomId, this.activePlatoonOrder.exitIndex);
      if (ex) {
        this.door = ex.door;
        this.doorInto = (this.threat.x - ex.door.x) * ex.door.dx + (this.threat.z - ex.door.z) * ex.door.dz >= 0 ? 1 : -1;
      }
    }
    if (!this.door && !this.findDoor()) return;
    const door = this.door!;
    const into = this.doorInto;
    this.stepUntil = now + STACK_GATHER_SECONDS;
    let i = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      const side = i % 2 === 0 ? 1 : -1;
      const rank = Math.floor(i / 2);
      // Either side of the frame, on the near side, so nobody stands in the doorway.
      const back = (o.overtimeActive ? 2.1 : 1.4) + rank * 1.1;
      const across = door.w / 2 + 0.9;
      _anchor.set(door.x - door.dx * into * back - door.dz * side * across, s.e.position.y, door.z - door.dz * into * back + door.dx * side * across);
      if (o.w.ctx.world.nav.nearest(_anchor, 2.2, _anchor)) o.order(s, _anchor, null, 2, i * ORDER_STAGGER);
      i++;
    }
    if (this.leader) o.comms.say('breach', this.leader);
  }

  private stepBreach(now: number): StepResult {
    const { outpost: o } = this;
    const door = this.door;
    if (!door) return FAILED;
    if (o.overtimeActive) {
      const habits = o.platoon.habits;
      if (habits.has('flamethrower') || habits.has('swordRush')) return FAILED;
    }
    if (this.stage < 2 && now - this.seenAt < 1 && !o.overtimeActive) {
      this.stackReadyAt = now + STACK_COOLDOWN;
      return DONE;
    }
    if (this.stage === 0) {
      let ready = 0;
      for (const s of this.members) if (s.fighting && s.task === 'hold' && !s.hasOrder) ready++;
      if (ready < Math.min(3, this.fighters()) && now < this.stepUntil) return GOING;
      if (o.overtimeActive) {
        const goAt = this.activePlatoonOrder?.goAt ?? 0;
        if (goAt > 0 && now < goAt - STACK_FUSE_SECONDS) return GOING;
        this.breachBangThrown = this.bang(door);
        if (!this.breachBangThrown) {
          // Overtime never trickles dry through a doorway without a grenade/flash leading the entry.
          this.stackReadyAt = now + 6;
          return FAILED;
        }
        this.stage = 1;
        this.stepUntil = now + 0.6;
        return GOING;
      }
      this.bang(door);
      this.stage = 1;
      this.stepUntil = now + STACK_FUSE_SECONDS;
    } else if (this.stage === 1 && now >= this.stepUntil) {
      if (o.overtimeActive) {
        // Wait until the thrower actually releases the grenade/flash before crossing the threshold.
        let stillThrowing = false;
        for (const s of this.members) {
          if (s.fighting && s.throwKind !== null) {
            stillThrowing = true;
            break;
          }
        }
        if (stillThrowing) {
          if (now < this.stepUntil + 2.2) return GOING;
          return FAILED;
        }
      }
      this.stage = 2;
      this.stepUntil = now + (o.overtimeActive ? 3.0 : STACK_ENTRY_SECONDS);
      this.opening(OPENING_SECONDS);
      let i = 0;
      for (const s of this.members) {
        if (!s.fighting) continue;
        const side = i % 2 === 0 ? 1 : -1;
        const deep = 3 + (i >> 1) * 1.6;
        _anchor.set(door.x + door.dx * this.doorInto * deep - door.dz * side * 1.6, s.e.position.y, door.z + door.dz * this.doorInto * deep + door.dx * side * 1.6);
        if (o.w.ctx.world.nav.nearest(_anchor, 2.5, _anchor)) o.order(s, _anchor, null, 2, i * (o.overtimeActive ? 0.1 : 0.35));
        i++;
      }
      if (this.leader) o.comms.say('breach', this.leader);
    } else if (this.stage === 2 && now >= this.stepUntil) {
      this.stackReadyAt = now + STACK_COOLDOWN;
      return DONE;
    }
    return GOING;
  }

  /** Something goes through the door first: a banger if anyone has one, a frag if not, and failing both the first man through. */
  private bang(door: Door): boolean {
    let s: Soldier | null = this.leader?.fighting ? this.leader : this.pick(0);
    if (this.outpost.overtimeActive && (!s || (s.flashes <= 0 && s.grenades <= 0))) {
      s = null;
      for (const m of this.members) {
        if (m.fighting && !m.throwKind && m.e.maim.arms > 0 && (m.flashes > 0 || m.grenades > 0)) {
          s = m;
          break;
        }
      }
    }
    if (!s) return false;
    const kind: Grenade | null = s.flashes > 0 ? 'flash' : s.grenades > 0 ? 'frag' : null;
    if (!kind) return false;
    s.throwKind = kind;
    s.throwAt.set(door.x + door.dx * this.doorInto * 4, s.e.position.y + 0.3, door.z + door.dz * this.doorInto * 4);
    return true;
  }

  /** Its rounds are going onto the threat right now, so that another squad can use them. */
  layingFire(now: number): boolean {
    return now < this.pinnedUntil && this.inContact;
  }

  /** Men are on their way round right now. */
  get flanking(): boolean {
    return this.drill === 'flank';
  }

  /** The door this squad is stacked on, if any. */
  get stackedOn(): Door | null {
    return this.drill === 'breach' ? this.door : null;
  }

  /** True only after a breach squad has released its grenade and opened the entry phase (`stage === 2`). */
  get breachEntryOpen(): boolean {
    return this.drill === 'breach' && this.stage === 2;
  }

  // -------------------------------------------------------------------------------------------
  // Rush
  // -------------------------------------------------------------------------------------------

  private enterRush(now: number): void {
    const { outpost: o } = this;
    this.mode = 'rush';
    this.stepUntil = now + RUSH_SECONDS;
    this.movingTeam = 1;
    for (const m of this.members) m.rushAt = 0;
    // A rush at the flamethrower has its own words (chatter/fire.ts), said when it was ordered.
    if (this.leader && now > this.fireOrderUntil) o.comms.say('rushing', this.leader);
  }

  private stepRush(now: number): StepResult {
    const { outpost: o } = this;
    if (now >= this.stepUntil || !this.anyoneInTheOpen()) {
      this.openUntil = 0;
      return DONE;
    }
    const nav = o.w.ctx.world.nav;
    this.coverFireUntil = now + 1.5;
    let i = 0;
    for (const s of this.members) {
      if (!s.fighting || now < s.rushAt) continue;
      // The gun stays on its bipod and covers the rest in.
      if (s.def.base && s.canShoot) continue;
      s.rushAt = now + rand(RUSH_REAIM[0], RUSH_REAIM[1]);
      const close = s.role === 'shotgun' || s.role === 'shield';
      const stand = close ? RUSH_STAND_CLOSE : RUSH_STAND;
      if (s.e.position.distanceTo(this.threat) < stand + 1) continue;
      const a = Math.atan2(s.e.position.x - this.threat.x, s.e.position.z - this.threat.z) + rand(-0.6, 0.6);
      _anchor.set(this.threat.x + Math.sin(a) * stand, s.e.position.y, this.threat.z + Math.cos(a) * stand);
      if (nav.nearest(_anchor, 5, _anchor)) o.order(s, _anchor, null, 2, i++ * 0.15);
    }
    return GOING;
  }

  /** A rush is over once there is nobody left who has to get closer. */
  private anyoneInTheOpen(): boolean {
    const now = this.outpost.w.now;
    if (now - this.drillAt < 1) return true;
    for (const s of this.members) {
      if (s.fighting && (s.task === 'move' || s.hasOrder || s.e.dist > RUSH_STAND + 3)) return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // Stand-off (anti-air / anti-armor dispersion)
  // -------------------------------------------------------------------------------------------

  private enterStandOff(now: number): void {
    const { outpost: o } = this;
    const p = o.w.player;
    this.mode = 'engage';
    this.stepUntil = now + 7;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    const nav = o.w.ctx.world.nav;
    let i = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      if (this.holdsHeight(s) && s.canShoot) continue;
      // Spread troopers out around cover at safe stand-off distance (22-45m) so armor/air blasts don't wipe a cluster.
      const angle = Math.atan2(s.e.position.x - this.threat.x, s.e.position.z - this.threat.z) + (i % 2 === 0 ? 1 : -1) * (0.35 + (i >> 1) * 0.28);
      const stand = Math.max(24, Math.min(44, s.def.far * 0.85));
      _anchor.set(this.threat.x + Math.sin(angle) * stand, s.e.position.y, this.threat.z + Math.cos(angle) * stand);
      const spot = this.seek(s, 14, 18, Math.max(46, s.def.far), angle, false);
      if (spot && spot !== s.spot && this.withinReach(s, spot.position)) this.send(s, spot, 2, i++ * ORDER_STAGGER);
      else if (s.e.dist < 18 && nav.nearest(_anchor, 8, _anchor) && this.withinReach(s, _anchor)) o.order(s, _anchor, null, 2, i++ * ORDER_STAGGER);
    }
    if (this.leader) {
      const kind = p.airborne ? 'vehAir' : 'vehArmor';
      o.comms.say(kind, this.leader, null, { flags: { [p.mount]: true, deployedBunker: p.deployedBunker } });
    }
  }

  private stepStandOff(now: number): StepResult {
    const p = this.outpost.w.player;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    if (!p.airborne && !p.heavyArmor) return DONE;
    if (now >= this.stepUntil) return DONE;
    return GOING;
  }

  // -------------------------------------------------------------------------------------------
  // Ambush
  // -------------------------------------------------------------------------------------------

  /** The door nearest `near` that has the threat beyond it. */
  private ambushDoor(near: THREE.Vector3): Door | null {
    let best: Door | null = null;
    let bestD = STACK_REACH + 6;
    for (const d of this.outpost.doors) {
      const reach = Math.hypot(near.x - d.x, near.z - d.z);
      if (reach >= bestD) continue;
      const ours = (near.x - d.x) * d.dx + (near.z - d.z) * d.dz;
      const theirs = (this.threat.x - d.x) * d.dx + (this.threat.z - d.z) * d.dz;
      if (ours * theirs >= 0) continue;
      bestD = reach;
      best = d;
    }
    return best;
  }

  private enterSetAmbush(now: number): void {
    const { outpost: o } = this;
    this.mode = 'ambush';
    this.centroid(_c);
    if (o.overtimeActive && this.activePlatoonOrder && (this.activePlatoonOrder.task === 'ambushLong' || this.activePlatoonOrder.task === 'ambushShort')) {
      const ord = this.activePlatoonOrder;
      const ex = o.platoon.graph.exitFor(ord.roomId, ord.exitIndex);
      if (ex) {
        this.watch.set(ex.door.x, ex.outsidePoint.y + 1.0, ex.door.z);
      } else {
        this.watch.copy(ord.anchor);
        this.watch.y += 1.0;
      }
      this.stepUntil = now + 9;
      this.stage = 0;
      this.placeOvertimeAmbush(now, ex, ord);
      if (this.leader) {
        this.leader.silent = false;
        o.comms.say('ambushSet', this.leader);
        this.leader.silent = true;
      }
      return;
    }
    const door = this.ambushDoor(_c);
    this.stepUntil = now + STEP_TIMEOUT;
    // On a mark with no door, the men cover the way the threat will come.
    if (door) this.watch.set(door.x, _c.y + 1, door.z);
    else if (this.lying && o.routes.find(_c, this.threat, this.axis)) {
      this.axis.pointAt(AMBUSH_FAR * 0.7, this.watch);
      this.watch.y += 1;
    } else this.watch.copy(this.threat);
    let i = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      s.silent = true;
      // A mission picked the ground, so the men stay on it. Anyone else chooses where to stand.
      _anchor.copy(this.lying ? s.e.position : this.watch);
      const spot = this.seek(s, this.lying ? LYING_RADIUS : AMBUSH_FAR, AMBUSH_NEAR, AMBUSH_FAR, NaN, true, this.watch);
      if (spot && spot !== s.spot && this.withinReach(s, spot.position)) this.send(s, spot, 2, i++ * ORDER_STAGGER);
    }
    if (this.leader) {
      // The last thing anyone says. It goes out before the men fall silent, on purpose: it is the player's one warning.
      this.leader.silent = false;
      o.comms.say('ambushSet', this.leader);
      this.leader.silent = true;
    }
  }

  private placeOvertimeAmbush(now: number, ex: PrecomputedExit | null, ord: PlatoonOrder): void {
    const { outpost: o } = this;
    const avoidThin = o.platoon.habits.has('wallShooting');
    const playerEye = o.w.player.eye;
    const targetAnchor =
      ord.task === 'ambushShort' && ex
        ? ex.shortLegPoint
        : ex
          ? (ord.deepAmbush ? ex.deepAmbushPoint : ex.ambushPoint)
          : ord.anchor;
    const candidates =
      ord.task === 'ambushLong' && ex
        ? (ord.deepAmbush && ex.deepAmbushSpots.length > 0 ? ex.deepAmbushSpots : ex.ambushSpots)
        : null;

    let moved = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      s.silent = true;
      let chosen: CoverSpot | null = null;
      if (candidates && candidates.length > 0) {
        for (let ci = 0; ci < candidates.length; ci++) {
          const sp = candidates[ci]!;
          if (sp.claimedBy !== 0 && sp.claimedBy !== s.e.uid) continue;
          if (avoidThin && o.cover.isSpotExposedToWallShot(playerEye, sp)) continue;
          if (!this.overtimeSpotAllowed(sp)) continue;
          chosen = sp;
          break;
        }
      }
      const dest = chosen ? chosen.position : targetAnchor;
      const dist = s.e.position.distanceTo(dest);
      if (chosen && dist <= 8.5) {
        if (chosen !== s.spot) this.send(s, chosen, 2, moved++ * ORDER_STAGGER);
      } else if (dist > 3.2) {
        if (this.overtimeBoundMember(s, dest, 2, moved * ORDER_STAGGER, true, now)) moved++;
      }
    }
  }

  private stepSetAmbush(now: number): StepResult {
    const { outpost: o } = this;
    if (o.overtimeActive && this.activePlatoonOrder && (this.activePlatoonOrder.task === 'ambushLong' || this.activePlatoonOrder.task === 'ambushShort')) {
      const ord = this.activePlatoonOrder;
      let closest = Infinity;
      for (const m of this.members) if (m.fighting && m.sees && m.e.dist < closest) closest = m.e.dist;
      const pPos = o.w.player.position;
      const pRoom = ord.roomId ? o.platoon.graph.roomAt(pPos) : null;
      const playerStillInRoom = ord.roomId !== null && pRoom !== null && pRoom.id === ord.roomId;
      const springNow =
        this.firedOn ||
        closest < (ord.deepAmbush && playerStillInRoom ? 11 : 17) ||
        (ord.roomId !== null && !playerStillInRoom && pPos.distanceTo(this.watch) <= 18);
      if (springNow) {
        this.spring();
        return DONE;
      }
      if (!this.teamBusy() && now < this.stepUntil) {
        const ex = o.platoon.graph.exitFor(ord.roomId, ord.exitIndex);
        this.centroid(_c);
        const targetAnchor =
          ord.task === 'ambushShort' && ex
            ? ex.shortLegPoint
            : ex
              ? (ord.deepAmbush ? ex.deepAmbushPoint : ex.ambushPoint)
              : ord.anchor;
        if (_c.distanceTo(targetAnchor) > 8.5) {
          this.placeOvertimeAmbush(now, ex, ord);
          return GOING;
        }
      }
      if (this.teamBusy() && now < this.stepUntil) return GOING;
      this.waiting = true;
      this.sightedSince = 0;
      this.firedOn = false;
      return DONE;
    }
    if (this.inContact && !this.lying) {
      this.spring();
      return FAILED;
    }
    if (this.teamBusy() && now < this.stepUntil) return GOING;
    this.waiting = true;
    this.sightedSince = 0;
    this.firedOn = false;
    return DONE;
  }

  private stepLieInWait(now: number): StepResult {
    const { outpost: o } = this;
    if (now >= this.ambushUntil) {
      this.quietOff();
      this.ambushReadyAt = now + AMBUSH_REST;
      this.goal = 'destroy';
      return DONE;
    }
    let closest = Infinity;
    for (const m of this.members) if (m.fighting && m.sees && m.e.dist < closest) closest = m.e.dist;
    if (closest < Infinity && this.sightedSince === 0) this.sightedSince = now;
    if (closest === Infinity) this.sightedSince = 0;
    const ord = o.overtimeActive ? this.activePlatoonOrder : null;
    const pPos = o.w.player.position;
    const pRoom = ord?.roomId ? o.platoon.graph.roomAt(pPos) : null;
    const playerStillInRoom = ord?.roomId != null && pRoom !== null && pRoom.id === ord.roomId;

    const stared =
      !this.patient &&
      !(ord?.deepAmbush && playerStillInRoom) &&
      this.sightedSince > 0 &&
      now - this.sightedSince >= (o.overtimeActive ? 0.5 : AMBUSH_STARE);
    const triggerRange = this.patient
      ? AMBUSH_ARM_LENGTH
      : o.overtimeActive
        ? (ord?.deepAmbush && playerStillInRoom ? 12 : 24)
        : AMBUSH_RANGE;
    let exitedIntoLane = false;
    if (ord?.roomId && !playerStillInRoom && pPos.distanceTo(this.watch) <= 18) {
      exitedIntoLane = true;
    }
    if (this.firedOn || closest < triggerRange || stared || exitedIntoLane) {
      this.spring();
      this.ambushReadyAt = now + (o.overtimeActive ? 10 : AMBUSH_REST);
      this.goal = 'destroy';
      this.lying = false;
      this.planLength = 0;
      o.radio(o.w.player.chest, true, this);
      return DONE;
    }
    return GOING;
  }

  /** Everyone at once. This is the moment the silence was for. */
  private spring(): void {
    const { outpost: o } = this;
    const now = o.w.now;
    this.waiting = false;
    this.lastAmbushSprungAt = now;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.opening(OPENING_SECONDS);
    for (const s of this.members) {
      s.silent = false;
      if (!s.fighting) continue;
      s.alertUntil = now + 6;
      s.notice = 1;
      s.stage = 'peek';
      s.exposed = true;
      s.peekUntil = now + rand(3.5, 5);
    }
    if (this.leader) o.comms.say('spring', this.leader);
  }

  // -------------------------------------------------------------------------------------------
  // Falling back
  // -------------------------------------------------------------------------------------------

  private enterRetreat(): void {
    const { outpost: o } = this;
    this.mode = 'fallback';
    this.bounds = 0;
    this.stepUntil = 0;
    this.door = null;
    this.centroid(_c);
    o.betterGround(_c, this.threat, this.rally);
    if (this.leader) o.comms.say('fallback', this.leader);
  }

  private stepRetreat(now: number): StepResult {
    const { outpost: o } = this;
    if (now < this.stepUntil && this.teamBusy()) return GOING;
    this.centroid(_c);
    const clear = Math.hypot(_c.x - this.threat.x, _c.z - this.threat.z) > CLEAR_OF_THREAT;
    if (this.bounds >= FALLBACK_BOUNDS || clear || !o.routes.find(_c, this.rally, this.axis, o.intel) || this.axis.length < 6) {
      this.safe = true;
      return DONE;
    }
    this.movingTeam = this.movingTeam === 0 ? 1 : 0;
    this.axis.pointAt(FALLBACK_LENGTH, _anchor);
    const ot = o.overtimeActive;
    let moved = 0;
    for (const s of this.members) {
      if (!s.fighting || s.team !== this.movingTeam) continue;
      if (ot) {
        if (this.overtimeBoundMember(s, _anchor, 2, moved * ORDER_STAGGER, true, now)) moved++;
        continue;
      }
      const spot = this.seek(s, 8, 0, 80, NaN, false);
      if (spot && spot !== s.spot) this.send(s, spot, 2, moved * ORDER_STAGGER);
      else o.order(s, _anchor, null, 2, moved * ORDER_STAGGER);
      moved++;
    }
    // Whoever is not moving keeps the threat's head down: this is the difference between a withdrawal and a rout.
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.bounds++;
    this.stepUntil = now + STEP_TIMEOUT;
    return GOING;
  }

  private enterRegroup(now: number): void {
    const { outpost: o } = this;
    this.mode = 'regroup';
    this.stepUntil = now + REGROUP_SECONDS;
    const lead = this.leader ?? this.members[0];
    if (!lead) return;
    this.rally.copy(lead.e.position);
    let i = 0;
    for (const s of this.members) {
      if (!s.fighting || s === lead) continue;
      _anchor.copy(this.rally);
      const spot = this.seek(s, 7, 0, 80, NaN, false);
      if (spot && spot !== s.spot && (!o.overtimeActive || this.overtimeSpotAllowed(spot))) this.send(s, spot, 1, i++ * ORDER_STAGGER);
    }
    o.comms.say('regroup', lead);
  }

  private stepRegroup(now: number): StepResult {
    let scattered = 0;
    for (const s of this.members) {
      if (s.fighting && s.e.position.distanceToSquared(this.rally) > REGROUP_RADIUS * REGROUP_RADIUS) scattered++;
    }
    if (scattered > 0 && now < this.stepUntil) return GOING;
    for (const s of this.members) s.morale += REGROUP_NERVE;
    this.fallbackReadyAt = now + FALLBACK_REST;
    this.formed = true;
    this.sector = NaN;
    return DONE;
  }

  // -------------------------------------------------------------------------------------------
  // Overtime drills & discipline (strictly gated behind PLATOON_TASK / overtimeActive)
  // -------------------------------------------------------------------------------------------

  /** True if `pos` lies inside `room.bounds` padded horizontally by `pad` metres (same floor). */
  private isInsideRoomPadded(pos: THREE.Vector3, room: PrecomputedRoom, pad: number): boolean {
    const b = room.bounds;
    return (
      pos.x >= b.min.x - pad &&
      pos.x <= b.max.x + pad &&
      pos.z >= b.min.z - pad &&
      pos.z <= b.max.z + pad &&
      pos.y >= b.min.y - 0.5 &&
      pos.y <= b.max.y + 0.5
    );
  }

  /** True if the XZ segment `a -> b` enters the horizontally padded room box on the same floor. */
  private segmentCrossesRoom(a: THREE.Vector3, bPos: THREE.Vector3, room: PrecomputedRoom, pad: number): boolean {
    const rb = room.bounds;
    const minY = Math.min(a.y, bPos.y);
    const maxY = Math.max(a.y, bPos.y);
    if (maxY < rb.min.y - 0.5 || minY > rb.max.y + 0.5) return false;
    const minX = rb.min.x - pad;
    const maxX = rb.max.x + pad;
    const minZ = rb.min.z - pad;
    const maxZ = rb.max.z + pad;
    let t0 = 0;
    let t1 = 1;
    const dx = bPos.x - a.x;
    const dz = bPos.z - a.z;
    if (Math.abs(dx) < 1e-6) {
      if (a.x < minX || a.x > maxX) return false;
    } else {
      let tx0 = (minX - a.x) / dx;
      let tx1 = (maxX - a.x) / dx;
      if (tx0 > tx1) { const tmp = tx0; tx0 = tx1; tx1 = tmp; }
      if (tx0 > t0) t0 = tx0;
      if (tx1 < t1) t1 = tx1;
      if (t0 > t1) return false;
    }
    if (Math.abs(dz) < 1e-6) {
      if (a.z < minZ || a.z > maxZ) return false;
    } else {
      let tz0 = (minZ - a.z) / dz;
      let tz1 = (maxZ - a.z) / dz;
      if (tz0 > tz1) { const tmp = tz0; tz0 = tz1; tz1 = tmp; }
      if (tz0 > t0) t0 = tz0;
      if (tz1 < t1) t1 = tz1;
      if (t0 > t1) return false;
    }
    return true;
  }

  /** Deflects a step that would cut across `room` to the nearest exterior perimeter corner. */
  private detourAroundRoom(from: THREE.Vector3, dest: THREE.Vector3, room: PrecomputedRoom, out: THREE.Vector3): boolean {
    const nav = this.outpost.w.ctx.world.nav;
    const b = room.bounds;
    const m = 2.6;
    const cxs = [b.min.x - m, b.max.x + m, b.min.x - m, b.max.x + m];
    const czs = [b.min.z - m, b.min.z - m, b.max.z + m, b.max.z + m];
    let bestScore = Infinity;
    let found = false;
    for (let i = 0; i < 4; i++) {
      _p.set(cxs[i]!, from.y, czs[i]!);
      if (!nav.nearest(_p, 3.5, _p)) continue;
      if (this.isInsideRoomPadded(_p, room, 1.2)) continue;
      if (this.segmentCrossesRoom(from, _p, room, 0.8)) continue;
      const d = from.distanceTo(_p);
      if (d < 1.5 || d > 14) continue;
      const score = d + _p.distanceTo(dest) * 0.85;
      if (score < bestScore) {
        bestScore = score;
        out.copy(_p);
        found = true;
      }
    }
    return found;
  }

  /** Returns false if `spot` is inside the player's occupied indoor room while staying outside. */
  private overtimeSpotAllowed(spot: CoverSpot): boolean {
    const ord = this.activePlatoonOrder;
    const stayOutside = ord ? ord.stayOutside : (this.drill !== 'breach');
    if (!stayOutside) return true;
    const pRoom = this.outpost.platoon.graph.roomAt(this.outpost.w.player.position);
    if (!pRoom || !pRoom.isIndoorRoom) return true;
    // Outpost.walkTo already blocks non-breach A* routes from entering pRoom.bounds,
    // so a tight 0.15 m pad keeps exterior wall-hugging blockSpots usable to shut exits quickly.
    return !this.isInsideRoomPadded(spot.position, pRoom, 0.15);
  }

  private hasAnyGrenade(): boolean {
    for (const s of this.members) {
      if (s.fighting && !s.throwKind && s.e.maim.arms > 0 && (s.flashes > 0 || s.grenades > 0)) return true;
    }
    return false;
  }

  /** True if smoke screens `mover` or another fire team / squad fired within the last 1.8 s. */
  private hasCoveringFire(mover: Soldier, now: number): boolean {
    const { outpost: o } = this;
    if (o.commander.smoke.blocks(mover.e.position, o.w.player.position)) return true;
    for (let i = 0; i < o.soldiers.length; i++) {
      const other = o.soldiers[i]!;
      if (!other.fighting) continue;
      if (other.squad === mover.squad && other.team === mover.team) continue;
      if (now - other.firedAt <= 1.8) return true;
    }
    return false;
  }

  /** Forces the non-moving fire team to peek and lay covering fire so movers cross under suppression. */
  private forceCoveringTeam(movingTeam: 0 | 1, now: number): void {
    this.coverFireUntil = Math.max(this.coverFireUntil, now + COVER_FIRE_SECONDS);
    for (const s of this.members) {
      if (!s.fighting || s.team === movingTeam || s.task !== 'hold') continue;
      s.silent = false;
      s.alertUntil = Math.max(s.alertUntil, now + 4);
      s.stage = 'peek';
      s.exposed = true;
      s.peekUntil = Math.max(s.peekUntil, now + 3.0);
    }
  }

  /**
   * Moves one soldier toward `dest` in a short covered bound (`<= 7.5 m`, `< 2.2 s`, well under `TACTICS.rushMax = 5 s`),
   * landing at a real `CoverSpot`, detouring around the player's indoor room when `stayOutside`, and forcing
   * covering fire + smoke whenever crossing within 52 m of the player.
   */
  private overtimeBoundMember(
    s: Soldier,
    dest: THREE.Vector3,
    urgency: Urgency,
    delay: number,
    stayOutside: boolean,
    now: number,
    bearing = NaN,
  ): boolean {
    const { outpost: o } = this;
    const nav = o.w.ctx.world.nav;
    const playerPos = o.w.player.position;
    const isSword = o.platoon.habits.has('swordRush');
    const distToDest = s.e.position.distanceTo(dest);
    if (distToDest < 2.2 && s.spot) return false;

    const pRoom = stayOutside ? o.platoon.graph.roomAt(playerPos) : null;
    const blockInside = stayOutside && pRoom !== null && pRoom.isIndoorRoom;
    const alreadyInside = blockInside && this.isInsideRoomPadded(s.e.position, pRoom!, 0.25);

    const MAX_HOP = 6.8;
    if (distToDest > MAX_HOP) {
      if (o.routes.find(s.e.position, dest, this.axis, o.intel) && this.axis.length > 1) {
        this.axis.pointAt(Math.min(MAX_HOP, this.axis.length), _otStep);
      } else {
        const t = MAX_HOP / distToDest;
        _otStep.set(
          s.e.position.x + (dest.x - s.e.position.x) * t,
          s.e.position.y,
          s.e.position.z + (dest.z - s.e.position.z) * t,
        );
        if (!nav.nearest(_otStep, 5, _otStep)) return false;
      }
    } else {
      _otStep.copy(dest);
    }

    // Never cut through the player's indoor room when `stayOutside` (eliminates dry room entries).
    if (blockInside && !alreadyInside) {
      if (this.isInsideRoomPadded(_otStep, pRoom!, 0.3) || this.segmentCrossesRoom(s.e.position, _otStep, pRoom!, 0.2)) {
        if (!this.detourAroundRoom(s.e.position, dest, pRoom!, _otStep)) {
          return false;
        }
      }
    }

    let finalDelay = delay;
    const distToPlayer = s.e.position.distanceTo(playerPos);
    if (distToPlayer <= 52 && !this.hasCoveringFire(s, now)) {
      this.forceCoveringTeam(s.team, now);
      if (distToPlayer >= 15) o.platoon.requestSmoke(s.e.position, playerPos, now);
      finalDelay += 0.55;
    }

    _anchor.copy(_otStep);
    if (s.role !== 'shield') {
      const searchR = isSword ? 3.0 : 11.0;
      let spot = this.seek(s, searchR, Math.max(s.def.near * 0.6, 5.5), Math.max(s.def.far, 44), bearing, false);
      if (spot && blockInside && !alreadyInside && this.isInsideRoomPadded(spot.position, pRoom!, 0.15)) {
        spot = null;
      }
      if (spot && isSword && spot.position.distanceTo(_otStep) > 3.0) {
        spot = null;
      }
      if (spot && spot !== s.spot) {
        this.send(s, spot, urgency, finalDelay);
        return true;
      }
      // Fallback: grab any nearby cover spot within 18 m rather than falling back to holding in the open.
      if (distToPlayer <= 42 && !isSword) {
        _anchor.copy(s.e.position).lerp(_otStep, 0.5);
        const nearSpot = this.seek(s, 18.0, Math.max(s.def.near * 0.5, 5), Math.max(s.def.far, 44), bearing, false);
        if (
          nearSpot &&
          nearSpot !== s.spot &&
          (!blockInside || alreadyInside || !this.isInsideRoomPadded(nearSpot.position, pRoom!, 0.15))
        ) {
          this.send(s, nearSpot, urgency, finalDelay);
          return true;
        }
        // Already in cover within 42 m and no safe cover hop available: hold cover instead of standing open.
        if (s.spot) return false;
      }
    }

    if (blockInside && !alreadyInside && (this.isInsideRoomPadded(_otStep, pRoom!, 0.2) || this.segmentCrossesRoom(s.e.position, _otStep, pRoom!, 0.15))) {
      return false;
    }
    if (nav.nearest(_otStep, 4, _otStep)) {
      if (blockInside && !alreadyInside && this.isInsideRoomPadded(_otStep, pRoom!, 0.2)) return false;
      o.order(s, _otStep, null, urgency, finalDelay);
      return true;
    }
    return false;
  }

  /** Moves either one fire team (`team = 0 | 1`) or all members (`team = -1`) one covered hop toward `dest`. */
  private overtimeAdvanceTo(dest: THREE.Vector3, team: -1 | 0 | 1, urgency: Urgency, stayOutside: boolean, now: number, bearing = NaN): number {
    if (team !== -1) this.forceCoveringTeam(team, now);
    let moved = 0;
    for (const s of this.members) {
      if (!s.fighting || this.holdsHeight(s)) continue;
      if (team >= 0 && s.team !== team) continue;
      if (this.overtimeBoundMember(s, dest, urgency, moved * ORDER_STAGGER, stayOutside, now, bearing)) moved++;
    }
    return moved;
  }

  /**
   * Enforces Overtime soldier-level cover & counter-habit discipline every squad think tick:
   *  - Snap holding men with no cover spot (or drifted > 1.9 m off spot) within 42 m immediately into cover
   *  - Out-of-cover timer cap (`<= 1.5 s` -> snap to cover, well below `TACTICS.rushMax = 5 s`)
   *  - Flank vs frontal peek discipline (flankers sustain fire; frontal soldiers stay pinned in cover when flankers exist)
   *  - Burst shift after `TACTICS.burstsPerSpot` (2) bursts (short hops <= 7.0 m, throttled >= 4 s)
   *  - Wall-shooting: evacuate thin cover / thin drywall immediately onto map-verified thick cover / direct LOS
   *  - Flamethrower: stay >= 15.5 m back
   *  - Sword: each squad locks into a tight mutual-support firing ball (`<= 2.2 m` radius) and pours volley fire
   */
  private overtimeCoverDiscipline(now: number): void {
    const { outpost: o } = this;
    const habits = o.platoon.habits;
    const playerPos = o.w.player.position;
    const playerEye = o.w.player.eye;
    const playerFwd = o.w.player.forward;
    const avoidThin = habits.has('wallShooting');
    const isFlamer = habits.has('flamethrower');
    const isSword = habits.has('swordRush');

    if (isSword) this.overtimeSwordDiscipline(now);

    const hasFlanker = !isSword && o.platoon.hasActiveFlanker;

    for (const s of this.members) {
      if (!s.fighting || s.role === 'shield') continue;
      const dist = s.e.position.distanceTo(playerPos);

      // 1. Flamethrower keepout: sprint back if inside 15.5 m
      if (isFlamer && dist < 15.5 && s.task === 'hold' && !s.hasOrder) {
        const away = Math.atan2(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z);
        _anchor.set(playerPos.x + Math.sin(away) * 21, s.e.position.y, playerPos.z + Math.cos(away) * 21);
        if (o.w.ctx.world.nav.nearest(_anchor, 7, _anchor)) {
          const spot = this.seek(s, 11, 17, 42, away, false, playerPos);
          if (spot && spot !== s.spot && this.overtimeSpotAllowed(spot)) this.send(s, spot, 2, 0);
          else o.order(s, _anchor, null, 2, 0);
        }
        continue;
      }

      // 2. Wall-shooting: evacuate ANY thin cover spot or drywall-exposed soldier onto verified outside-room thick cover / direct LOS
      if (avoidThin && !s.hasOrder && (s.task === 'hold' || now - s.orderAt >= 1.2)) {
        const spotExposed = s.spot !== null && o.cover.isSpotExposedToWallShot(playerEye, s.spot);
        const bodyExposed = o.cover.isPosExposedToWallShot(playerEye, s.e.position);
        const noSpot = s.task === 'hold' && !s.spot && dist <= 40;
        if (spotExposed || bodyExposed || noSpot) {
          const pRoom = o.platoon.graph.roomAt(playerPos);
          const excludeBounds = pRoom && pRoom.isIndoorRoom ? pRoom.bounds : null;
          const safeSpot = o.cover.pickSafeFromWallShot(
            playerEye,
            playerPos,
            s.e.position,
            s.e.uid,
            58,
            _reading,
            excludeBounds,
          );
          if (safeSpot && safeSpot !== s.spot) {
            this.send(s, safeSpot, 2, 0);
            continue;
          }
          // In-map radial fallback: test 8 bearings at 10–16 m around the player for an unexposed hallway/thick-wall position.
          const baseA = Math.atan2(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z);
          let foundSafe = false;
          for (let ri = 0; ri < 8 && !foundSafe; ri++) {
            const a = baseA + (ri % 2 === 0 ? 1 : -1) * Math.ceil(ri / 2) * (Math.PI / 4);
            const r = ri < 4 ? 14.0 : 10.0;
            _anchor.set(playerPos.x + Math.sin(a) * r, s.e.position.y, playerPos.z + Math.cos(a) * r);
            if (!o.w.ctx.world.nav.nearest(_anchor, 5, _anchor)) continue;
            if (!o.cover.isPosExposedToWallShot(playerEye, _anchor)) {
              o.order(s, _anchor, null, 2, 0);
              foundSafe = true;
            }
          }
          if (foundSafe) continue;
        }
      }

      // 3. Cover time discipline within 42 m: snap un-covered holds, off-spot drifts, and long sprints immediately to real cover
      if (dist <= 42 && this.drill !== 'breach' && !isSword) {
        const driftedOffSpot = s.spot !== null && s.e.position.distanceTo(s.spot.position) > 1.75;
        const exposedHold = s.task === 'hold' && !s.hasOrder && (!s.spot || driftedOffSpot);
        const longSprint = s.outOfCoverSince >= 0 && now - s.outOfCoverSince >= 1.2;
        if (exposedHold || longSprint) {
          _anchor.copy(s.e.position);
          const spot = this.seek(s, 18, 2.0, Math.max(s.def.far, 46), NaN, false);
          if (spot && (!avoidThin || !o.cover.isSpotExposedToWallShot(playerEye, spot)) && this.overtimeSpotAllowed(spot)) {
            this.send(s, spot, 2, 0);
            continue;
          }
        }
      }

      // 4. Flank vs frontal fire discipline: unseen flankers fire sustained bursts; frontal soldiers stay low in cover while flankers shoot
      if (dist <= 50 && s.task === 'hold' && !s.silent && this.drill !== 'breach' && this.drill !== 'lieInWait') {
        const dx = s.e.position.x - playerPos.x;
        const dz = s.e.position.z - playerPos.z;
        const dXZ = Math.hypot(dx, dz);
        if (dXZ > 1.5) {
          const lookDot = (dx * playerFwd.x + dz * playerFwd.z) / dXZ;
          if (lookDot < 0.28 && (s.canShoot || s.sees)) {
            s.alertUntil = Math.max(s.alertUntil, now + 4.0);
            s.stage = 'peek';
            s.exposed = true;
            s.peekUntil = Math.max(s.peekUntil, now + 3.5);
          } else if (lookDot >= 0.28 && hasFlanker && !isSword && s.spot) {
            s.stage = 'hide';
            s.exposed = false;
            s.nextPeekAt = Math.max(s.nextPeekAt, now + 2.8);
          }
        }
      }

      // 5. Shift position after 2 bursts (`TACTICS.burstsPerSpot`), throttled so men stay in cover & firing
      if (
        s.spot &&
        s.burstsAtSpot >= TACTICS.burstsPerSpot &&
        s.task === 'hold' &&
        !s.hasOrder &&
        now - s.orderAt >= 4.0 &&
        this.drill !== 'breach' &&
        this.drill !== 'lieInWait' &&
        !s.silent &&
        !isSword &&
        !(this.activePlatoonOrder?.place && now - this.activePlatoonOrder.issuedAt < 14)
      ) {
        s.burstsAtSpot = 0;
        const side = s.seat % 2 === 0 ? 1 : -1;
        const b = Math.atan2(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z) + side * 0.28;
        const r = Math.max(10, Math.min(28, dist));
        _anchor.set(playerPos.x + Math.sin(b) * r, s.e.position.y, playerPos.z + Math.cos(b) * r);
        if (o.w.ctx.world.nav.nearest(_anchor, 5, _anchor)) {
          const spot = this.seek(s, 7.0, Math.max(s.def.near * 0.7, 7), s.def.far, NaN, true);
          if (
            spot &&
            spot !== s.spot &&
            spot.position.distanceTo(s.e.position) <= 7.0 &&
            (!avoidThin || !o.cover.isSpotExposedToWallShot(playerEye, spot)) &&
            this.overtimeSpotAllowed(spot)
          ) {
            let delay = 0;
            if (dist <= 52 && !this.hasCoveringFire(s, now)) {
              this.forceCoveringTeam(s.team, now);
              delay = 0.5;
            }
            this.send(s, spot, 2, delay);
          }
        }
      }
    }
  }

  /**
   * Sword counter (Tight Squad Defensive Balls):
   *  - NEVER jog single-file across the map past the sword bot (riflemen don't fire on the move and get sliced one-by-one!).
   *  - Each squad with >= 4 men immediately packs shoulder-to-shoulder (`<= 2.2 m`) around its own densest member (`squadAnchor`)
   *    and pours continuous simultaneous volley fire from up to 42 m away!
   *  - Depleted squads (`<= 3` men) immediately rally onto the nearest fighting ally/cluster so survivors are never picked off solo.
   *  - Whenever a soldier is within `2.8 m` of `squadAnchor` (with >= 2 buddies nearby) OR engaged close `<= 18 m` with a buddy, HALT AND SHOOT!
   */
  private overtimeSwordDiscipline(now: number): void {
    const { outpost: o } = this;
    const playerPos = o.w.player.position;
    const myCount = this.fighters();
    if (myCount === 0) return;

    const pRoom = o.platoon.graph.roomAt(playerPos);
    const guardRoom = pRoom !== null && pRoom.isIndoorRoom;
    const all = o.soldiers;

    // Pick THIS squad's densest fighting anchor when >= 2 strong; lone survivors rally onto the nearest allied cluster.
    let squadAnchor: Soldier | null = null;
    if (myCount >= 2) {
      let bestScore = -1;
      for (const a of this.members) {
        if (!a.fighting) continue;
        let close = a === this.leader ? 0.5 : 0;
        for (const b of this.members) {
          if (b === a || !b.fighting) continue;
          if (a.e.position.distanceToSquared(b.e.position) <= 25) close++;
        }
        if (close > bestScore) {
          bestScore = close;
          squadAnchor = a;
        }
      }
    } else {
      this.centroid(_c);
      let bestScore = -Infinity;
      for (let i = 0; i < all.length; i++) {
        const a = all[i]!;
        if (!a.fighting || a.squad === this) continue;
        if (guardRoom && this.isInsideRoomPadded(a.e.position, pRoom!, 0.45)) continue;
        const d = a.e.position.distanceTo(_c);
        const score = a.squad.fighters() * 4 - d;
        if (score > bestScore) {
          bestScore = score;
          squadAnchor = a;
        }
      }
    }

    let slotIdx = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      s.silent = false;
      const distToPlayer = s.e.position.distanceTo(playerPos);

      // Count nearby fighting buddies (<= 4.8 m)
      let nearestBuddy: Soldier | null = null;
      let buddyDist = Infinity;
      let buddiesNear = 0;
      for (let i = 0; i < all.length; i++) {
        const m = all[i]!;
        if (!m.fighting || m === s) continue;
        const d = s.e.position.distanceTo(m.e.position);
        if (d <= 4.8) buddiesNear++;
        if (d < buddyDist) {
          buddyDist = d;
          nearestBuddy = m;
        }
      }

      const distToAnchor = squadAnchor ? s.e.position.distanceTo(squadAnchor.e.position) : 0;

      // Once tightly packed beside a buddy (or engaged close <= 26 m with a buddy), HALT AND SHOOT immediately!
      const tightlyPacked =
        (buddiesNear >= 1 && distToAnchor <= 3.4) ||
        (buddiesNear >= 1 && distToPlayer <= 26) ||
        (buddyDist <= 4.5 && distToPlayer <= 18 && s.sees);

      if (tightlyPacked) {
        if (s.task === 'move') {
          s.route.clear();
          s.hasOrder = false;
          s.task = 'hold';
        }
        if (distToPlayer < 42) {
          s.alertUntil = Math.max(s.alertUntil, now + 5.0);
          s.stage = 'peek';
          s.exposed = true;
          s.peekUntil = Math.max(s.peekUntil, now + 4.0);
        }
        if (!s.spot && !s.hasOrder && s.role !== 'shield') {
          _anchor.copy(s.e.position);
          const spot = this.seek(s, 2.8, 4, 48, NaN, false, playerPos);
          if (spot && spot.position.distanceTo(s.e.position) <= 2.8 && this.overtimeSpotAllowed(spot)) {
            this.send(s, spot, 2, 0);
          }
        }
        slotIdx++;
        continue;
      }

      // Otherwise sprint IMMEDIATELY onto `squadAnchor` (or `nearestBuddy` if sword is closing) to form the tight firing ball!
      const sAlreadyIn = guardRoom && this.isInsideRoomPadded(s.e.position, pRoom!, 0.45);
      if (s.task === 'hold' || now - s.orderAt >= 0.65) {
        const targetRef =
          nearestBuddy && (distToPlayer <= 16.0 || buddyDist < distToAnchor * 0.6)
            ? nearestBuddy
            : squadAnchor ?? nearestBuddy;
        if (targetRef && targetRef !== s) {
          const angle = (slotIdx * 2.1) % (Math.PI * 2);
          _anchor.set(
            targetRef.e.position.x + Math.sin(angle) * 1.15,
            targetRef.e.position.y,
            targetRef.e.position.z + Math.cos(angle) * 1.15,
          );
          const spot = s.role === 'shield' ? null : this.seek(s, 2.2, 5, 48, NaN, false, playerPos);
          if (spot && spot !== s.spot && spot.position.distanceTo(targetRef.e.position) <= 2.2 && this.overtimeSpotAllowed(spot)) {
            this.send(s, spot, 2, 0);
          } else if (o.w.ctx.world.nav.nearest(_anchor, 2.5, _anchor)) {
            if (!guardRoom || sAlreadyIn || !this.isInsideRoomPadded(_anchor, pRoom!, 0.55)) {
              o.order(s, _anchor, null, 2, 0);
            }
          }
        }
      }
      slotIdx++;
    }
  }

  /** Computes a grenade throw target inside the player's room shifted AWAY from `openExit` to herd the player into the ambush. */
  private flushTargetAwayFromOpen(ord: PlatoonOrder | null, out: THREE.Vector3): void {
    out.copy(this.threat);
    if (!ord || ord.openExitIndex < 0) return;
    const openEx = this.outpost.platoon.graph.exitFor(ord.roomId, ord.openExitIndex);
    if (!openEx) return;
    const dx = this.threat.x - openEx.door.x;
    const dz = this.threat.z - openEx.door.z;
    const len = Math.hypot(dx, dz);
    if (len > 0.5) {
      out.x += (dx / len) * 2.5;
      out.z += (dz / len) * 2.5;
    }
  }

  // --- Drill: block (hold an exit shut from precomputed outside cover spots; flush away from open exit on `push`) ---

  private enterBlock(now: number): void {
    this.mode = 'engage';
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.stepUntil = now + 3.0;
    this.stage = 0;
    this.assignBlockPositions(now);
  }

  private assignBlockPositions(now: number): void {
    const { outpost: o } = this;
    const ord = this.activePlatoonOrder;
    if (!ord) return;
    const ex1 = o.platoon.graph.exitFor(ord.roomId, ord.exitIndex);
    const ex2 = ord.exitIndex2 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex2) : null;
    const playerPos = o.w.player.position;
    const playerEye = o.w.player.eye;
    const avoidThin = o.platoon.habits.has('wallShooting');
    const isSword = o.platoon.habits.has('swordRush');

    if (ex1) {
      this.watch.set(ex1.door.x, ex1.outsidePoint.y + 1.0, ex1.door.z);
    }

    // Move full squad while closing from > 6.5 m so exits shut fast; alternate fire teams only when already at the door.
    this.centroid(_c);
    const distToDoor = ex1 ? Math.hypot(_c.x - ex1.door.x, _c.z - ex1.door.z) : 0;
    const nearPlayer = _c.distanceTo(playerPos) <= 52;
    const moveTeam: -1 | 0 | 1 =
      nearPlayer && !isSword && !ex2 && distToDoor <= 6.5
        ? (this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0)
        : -1;
    if (moveTeam !== -1) this.forceCoveringTeam(moveTeam, now);

    let moved = 0;
    let aliveIdx = 0;
    for (const s of this.members) {
      if (!s.fighting || this.holdsHeight(s)) continue;
      const myIdx = aliveIdx++;
      if (moveTeam >= 0 && s.team !== moveTeam) continue;

      const ex = ex2 && myIdx % 2 === 1 ? ex2 : ex1;
      let chosen: CoverSpot | null = null;
      if (ex && ex.blockSpots.length > 0) {
        for (let i = 0; i < ex.blockSpots.length; i++) {
          const sp = ex.blockSpots[i]!;
          if (sp.claimedBy !== 0 && sp.claimedBy !== s.e.uid) continue;
          if (avoidThin && o.cover.isSpotExposedToWallShot(playerEye, sp)) continue;
          if (!this.overtimeSpotAllowed(sp)) continue;
          chosen = sp;
          break;
        }
      }
      const dest = chosen ? chosen.position : (ex ? ex.outsidePoint : ord.anchor);
      const dist = s.e.position.distanceTo(dest);
      if (chosen && dist <= 9.5) {
        if (chosen !== s.spot) {
          let delay = moved * ORDER_STAGGER;
          if (nearPlayer && !this.hasCoveringFire(s, now)) delay += 0.45;
          this.send(s, chosen, 2, delay);
          moved++;
        }
      } else if (!chosen && ex && dist <= 8.5) {
        o.order(s, ex.outsidePoint, null, 2, moved * ORDER_STAGGER);
        moved++;
      } else if (dist > 2.8) {
        if (this.overtimeBoundMember(s, dest, 2, moved * ORDER_STAGGER, true, now)) moved++;
      }
    }
  }

  private stepBlock(now: number): StepResult {
    const { outpost: o } = this;
    const ord = this.activePlatoonOrder;
    if (!ord) return DONE;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;

    // Keep men already at either assigned doorway actively covering/suppressing so all exits stay shut,
    // without forcing frontal blockers to peek down the player's barrel ahead of arriving flankers.
    const ex1 = o.platoon.graph.exitFor(ord.roomId, ord.exitIndex);
    const ex2 = ord.exitIndex2 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex2) : null;
    const playerPos = o.w.player.position;
    const playerFwd = o.w.player.forward;
    let stillClosing = false;
    if (ex1 || ex2) {
      let aliveIdx = 0;
      for (const s of this.members) {
        if (!s.fighting) continue;
        const myIdx = aliveIdx++;
        const ex = ex2 && myIdx % 2 === 1 ? ex2 : ex1;
        if (!ex) continue;
        const d = Math.hypot(s.e.position.x - ex.door.x, s.e.position.z - ex.door.z);
        if (d > 15.0) stillClosing = true;
        if (s.task === 'hold' && d <= 15.8) {
          s.suppressing = true;
          s.alertUntil = Math.max(s.alertUntil, now + 3.5);
          const pdx = s.e.position.x - playerPos.x;
          const pdz = s.e.position.z - playerPos.z;
          const pd = Math.hypot(pdx, pdz);
          const lookDot = pd > 1.0 ? (pdx * playerFwd.x + pdz * playerFwd.z) / pd : 1;
          if (lookDot < 0.28 && s.stage !== 'peek' && now - s.firedAt > 1.5) {
            s.stage = 'peek';
            s.exposed = true;
            s.peekUntil = now + 2.5;
          }
        }
      }
    }

    // If `push` task and grenade is ready, throw a flush grenade away from openExit!
    if (ord.task === 'push' && now >= this.grenadeReadyAt) {
      const t = this.thrower('frag') ?? this.thrower('flash');
      if (t) {
        t.throwKind = t.grenades > 0 ? 'frag' : 'flash';
        this.flushTargetAwayFromOpen(ord, t.throwAt);
        this.grenadeReadyAt = now + GRENADE_COOLDOWN;
        o.comms.say('flushing', t);
      }
    }

    if (now >= this.stepUntil) {
      this.stage++;
      this.assignBlockPositions(now);
      this.stepUntil = now + (stillClosing ? 2.2 : 4.0);
    }
    return GOING;
  }

  // --- Drill: holdAngle (stand-off / overwatch / reserve / anti-flamer envelope) ---

  private enterHoldAngle(now: number): void {
    this.mode = 'engage';
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.stepUntil = now + 4.0;
    this.stage = 0;
    this.advanceHoldAngle(now);
  }

  private advanceHoldAngle(now: number): void {
    const ord = this.activePlatoonOrder;
    if (!ord) return;
    this.centroid(_c);
    const dist = _c.distanceTo(ord.anchor);
    if (dist <= 5.5) {
      // Already in position: keep guns up on the angle.
      this.forceCoveringTeam(this.lastBoundTeam, now);
      return;
    }
    const isSword = this.outpost.platoon.habits.has('swordRush');
    const nearPlayer = _c.distanceTo(this.outpost.w.player.position) <= 52;
    const team: -1 | 0 | 1 = nearPlayer && !isSword ? (this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0) : -1;
    this.overtimeAdvanceTo(ord.anchor, team, 2, ord.stayOutside, now, ord.sector);
  }

  private stepHoldAngle(now: number): StepResult {
    if (!this.activePlatoonOrder) return DONE;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    if (now >= this.stepUntil) {
      this.stage++;
      this.advanceHoldAngle(now);
      this.stepUntil = now + 4.0;
    }
    return GOING;
  }

  // --- Drill: bait (paired lure that withdraws down the ambush leg against chasing / sword players) ---

  private enterBait(now: number): void {
    this.mode = 'engage';
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.stepUntil = now + 3.2;
    this.stage = 0;
    this.baitRetreatUntil = 0;
    this.stepBaitMove(now);
  }

  private stepBaitMove(now: number): void {
    const { outpost: o } = this;
    const playerPos = o.w.player.position;
    const isSword = o.platoon.habits.has('swordRush');
    this.centroid(_c);
    const dist = _c.distanceTo(playerPos);

    // Find an allied ambush squad to draw the chaser toward, if one exists.
    let drawToward: THREE.Vector3 | null = null;
    for (const q of o.squads) {
      if (q === this || q.fighters() === 0) continue;
      if (q.mode === 'ambush' || q.activePlatoonOrder?.task === 'ambushLong') {
        q.centroid(_otDest);
        drawToward = _otDest;
        break;
      }
    }

    const team: -1 | 0 | 1 = isSword ? -1 : (this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0);
    if (dist < 17.5 || now < this.baitRetreatUntil) {
      // Withdraw back toward the ambush leg while keeping pairs tight and firing.
      this.baitRetreatUntil = now + 3.5;
      if (!drawToward) {
        const away = Math.atan2(_c.x - playerPos.x, _c.z - playerPos.z);
        _otDest.set(playerPos.x + Math.sin(away) * 23, _c.y, playerPos.z + Math.cos(away) * 23);
      }
      this.overtimeAdvanceTo(_otDest, team, 2, true, now);
    } else if (dist > 26 && this.activePlatoonOrder) {
      // Show briefly at ~19 m to pull the chaser's attention.
      this.overtimeAdvanceTo(this.activePlatoonOrder.anchor, team, 2, true, now);
    }
  }

  private stepBait(now: number): StepResult {
    if (!this.activePlatoonOrder) return DONE;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    if (now >= this.stepUntil) {
      this.stage++;
      if (this.stage >= 3) return DONE;
      this.stepBaitMove(now);
      this.stepUntil = now + 3.0;
    }
    return GOING;
  }

  // --- Drill: flush (lob grenade away from openExit to drive target into L-ambush without dry-entering) ---

  private enterFlush(now: number): void {
    const { outpost: o } = this;
    this.mode = 'flush';
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    const s = this.thrower('frag') ?? this.thrower('flash');
    this.stage = s ? 1 : 0;
    if (!s) return;
    s.throwKind = s.grenades > 0 ? 'frag' : 'flash';
    this.flushTargetAwayFromOpen(this.activePlatoonOrder, s.throwAt);
    this.grenadeReadyAt = now + GRENADE_COOLDOWN;
    this.stepUntil = now + THROW_PATIENCE;
    o.comms.say('flushing', s);
  }

  private stepFlush(now: number): StepResult {
    if (this.stage === 0) return FAILED;
    let waiting = false;
    for (const m of this.members) if (m.throwKind) waiting = true;
    if (waiting && now < this.stepUntil) return GOING;
    return DONE;
  }

  /** Spreads a survivor into a squad with room, so nobody fights on alone when there is someone left to fight beside. */
  absorb(s: Soldier): boolean {
    if (this.directed || s.squad.directed || this.members.length >= squadCap || this.fighters() === 0) return false;
    this.join(s);
    return true;
  }

  /** Bearing from the threat to the squad's centre of mass, for spreading squads around it. */
  bearingFromThreat(): number {
    this.centroid(_p);
    return Math.atan2(_p.x - this.threat.x, _p.z - this.threat.z);
  }

  /** Moves the sector, keeping it the shortest way round. */
  shiftSector(to: number): void {
    this.sector = wrapAngle(to);
  }
}
