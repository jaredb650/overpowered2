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
import { livelySquads } from '../../core/coop';
import * as THREE from 'three';
import type { EnemyId, KillEvent } from '../../core/gameplay';
import { FIRE } from './fireFear';
import { lerp, rand, wrapAngle } from '../../core/math';
import type { Squad } from '../director';
import type { CoverSpot, SpotQuery, SpotReading } from './cover';
import type { EliteTeam } from './elite/module';
import { MAX_SQUAD, NEVER_LEADS, SUCCESSION, type Role } from './doctrine';
import { FEAR, RAPID_SECONDS, RAPID_SHARE } from './morale';
import type { Outpost, PullSearch } from './index';
import {
  ACTION_COUNT, actionBit, ACTIONS, actionIndex, AIRBORNE, BASE_ACTION_COUNT, basePrices, CAMPING, CONTACT, DOOR, FORMED, GOALS, HAS_FLASH, HAS_FRAG, HEAVY_ARMOR, LOCATED, makePlan, MAX_PLAN, OPENING, PINNED, PLATOON_TASK, RUNNING, SAFE, SHIELDED, WAITING,
  type ActionId, type GoalId,
} from './planner';
import { TACTICS } from './overtime/plan';
import type { PlatoonOrder, PrecomputedExit, PrecomputedRoom } from './platoon';
import { RANKS, type Rank } from './rank';
import { Route } from './routes';
import { soldierOf, type Grenade, type Soldier, type Urgency } from './soldier';
import { snapDead } from './comms';
import { contactReport, radioLoss } from './chatter/radio';
import { revenge } from './chatter/outcomes';
import { AGAIN_AFTER } from './chatter/memory';
import { VOICE_COUNT } from './chatter/voices';
import { PlayBook, RISKY } from './plays';
import { knows } from './wits';
import type { Part } from './company';
import { KIND_FACT } from './variants/plan';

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
  /** Its own floor and the height of its opening, on a map that says. */
  y?: number;
  h?: number;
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
const REGROUP_SECONDS = 7;
const REGROUP_RADIUS = 8;
const REGROUP_NERVE = 20;
/** Seconds a squad does nothing together after its leader goes down, by its training, and how long after that it keeps to simple things. */
const LEADERLESS_SECONDS: Record<Rank, number> = { conscript: 5.5, regular: 4.2, veteran: 2.6, elite: 1.6 };
const SIMPLE_SECONDS = 20;
/** Losses this far apart belong to different fights. */
const SAME_FIGHT = 45;
/** Odds a squad pulls out together: when its leader falls, on its second man, on its first. Times its training's. */
const PULL_OUT = { leader: 0.72, second: 0.9, first: 0.16 } as const;
const STAYS: Record<Rank, number> = { conscript: 1.1, regular: 0.95, veteran: 0.7, elite: 0.4 };
/** Seconds between men breaking contact: one at a time past the others, or all as fast as they can turn round. */
const PEEL_GAP = 1.15;
const ROUT_GAP = 0.28;
const PULL_SECONDS = 15;
const RALLIED = 9;
/** Seconds of shooting it out before a squad gets restless, and how long it then wants to do something else. */
const FIREFIGHT = [9, 16] as const;
const RESTLESS = 15;
/** Seconds between one man at a time shifting to another place in a firefight. */
const SHIFT_EVERY = [3.2, 5.4] as const;
/** What a man sent to cut somebody off is taken to run at, and how much later than him he may get there. */
const CUT_RUN = 5.4;
const CUT_LATE = 1.3;
const CUT_WAIT = 6.8;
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
/** The same while they shoot it out: somebody always has a poor view, and a man who keeps getting up to find a better one gets shot. */
const FIGHT_PATIENCE = 4.5;
/** Seconds a man stays in a place he has just run to before he thinks it was the wrong one. */
const SETTLE = 5;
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
/** Seconds without sight of anything before a gun comes down off its tower. */
const HEIGHT_PATIENCE = 14;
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
const REACT_TO = OPENING | CAMPING | SHIELDED | AIRBORNE | HEAVY_ARMOR;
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
  /** Who was sent, in the order they come, when whoever sent them said (variants/roster.ts); and how many have come so far. */
  roster: readonly EnemyId[] | null = null;
  arrived = 0;
  /** A machine gun is owed to this squad: its Brute has a cannon, or it came with no Brute at all. */
  owedGunner = false;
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
  /** The side the Commander named for the next flank (commander/orders.ts), or 0. It is taken whatever the ground says. */
  flankSideOrdered: 1 | -1 | 0 = 0;
  coverFireUntil = 0;
  thinkAt = 0;
  /** A long way off: moving in file, not by bounds. */
  filing = false;
  /** Answers to the Commander: its men have posts, so this brain stays out of it. */
  directed = false;
  /** A sniper and his Spotter (sniperTeam.ts): `directed` as well, for as long as they are a pair. */
  sniperTeam = false;
  /** Set on a squad that is an Elite team (elite/index.ts). */
  eliteTeam: EliteTeam | null = null;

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
  /** Fought by the book until then: nothing clever, the man in charge has only just got the job. */
  private simpleUntil = 0;
  /** What it has tried here and how that went (plays.ts). */
  readonly book = new PlayBook();
  /** Men lost in this fight, when the last was, and whether that was the moment to go. */
  private fightLosses = 0;
  /** Men it has lost in this fight. */
  get lossesLately(): number {
    return this.outpost.w.now - this.lossAt < SAME_FIGHT ? this.fightLosses : 0;
  }
  private lossAt = -99;
  private pullOut = false;
  /** Who still has to break contact, nearest the threat first. */
  private readonly peelers: Soldier[] = [];
  private peelAt = 0;
  private canPull = false;
  /** Still looking for a way out (`lookBack`). */
  private looking = false;
  private readonly pull: PullSearch = { pass: 0, next: -1, places: [] };
  private smokeAt = -99;
  private restlessUntil = 0;
  private shiftAt = 0;
  private readonly cutters: Soldier[] = [];
  /** When its leader may next go round his men (nerve.ts). */
  rallyAt = 0;
  /** The last few of a wave: the ground they are making their stand on, and until when they stay on it (lastMen.ts). */
  private readonly standAt = new THREE.Vector3();
  private standUntil = 0;
  /** Another squad asked for help there, until when it is on its way, and when it may next ask for some itself (`company.ts`). */
  readonly helpAt = new THREE.Vector3();
  helpUntil = 0;
  helpAsked = 0;
  /** Its share of a plan made with other squads (`company.ts`), and when it starts on it. */
  part: Part | null = null;
  private partFrom = 0;
  private partAt = 0;
  /** The next room to go through while nobody knows where he is, until when, and what they knew when they started (`Outpost.nextRoom`). */
  private readonly sweepAt = new THREE.Vector3();
  private sweepUntil = 0;
  private sweepFrom = 0;
  /** Pulling back to be followed. */
  feinting = false;
  /** Scratch for a way somebody is thinking of sending it. */
  readonly way = new Route();
  private readonly axis = new Route();
  private readonly rally = new THREE.Vector3();
  private bounds = 0;
  private fallbackReadyAt = 0;
  private grenadeReadyAt = 0;
  private pendingThrow: Soldier | null = null;
  private throwerUid = 0;
  private throwerAmmo = 0;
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
  private throughUntil = -1;
  /** When two of them may next share a corner (scenes.ts). */
  pairAt = 0;
  /** A man of theirs is at the shut door they are stacked on, until then. */
  private bargeUntil = -1;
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
  /** A last sighting survives new sounds and other squads' radio reports. */
  readonly lastSight = new THREE.Vector3();
  readonly trail = new THREE.Vector3();
  lastSpeed = 0;
  lastHurt = false;
  private observed = 0;
  private lastObserver = -1;
  private rearAt = -99;
  private lostAt = -99;
  private bestEar = Infinity;
  private checkedAt = -99;
  private readonly searchAim = new THREE.Vector3();
  private searchAt = -99;

  private door: Door | null = null;
  /** +1 or -1 along the door's travel direction, pointing at the far side. */
  private doorInto = 1;
  private stackReadyAt = 0;

  /** Overtime platoon order awaiting its 1 s lead time (`movesAt`), and the currently executing order. */
  private pendingPlatoonOrder: PlatoonOrder | null = null;
  activePlatoonOrder: PlatoonOrder | null = null;
  private breachBangThrown = false;
  private breachThrower: Soldier | null = null;
  private breachThrowerAmmo = 0;
  private baitRetreatUntil = 0;
  private lastBoundTeam: 0 | 1 = 0;
  lastAmbushSprungAt = -99;

  constructor(readonly id: number, readonly name: string, readonly outpost: Outpost) {}

  // -------------------------------------------------------------------------------------------
  // Membership
  // -------------------------------------------------------------------------------------------

  join(s: Soldier): void {
    s.squad = this;
    // The base of fire is team 0, so a squad's heavy weapon never gets sent round the side. Everyone else evens up the teams.
    s.team = s.def.base ? 0 : this.teamSize(0) > this.teamSize(1) ? 1 : 0;
    this.members.push(s);
    // A replacement gets the vacant callsign, not the last survivor's number.
    this.size = this.members.length;
    s.seat = 1;
    while (this.members.some(m => m !== s && m.seat === s.seat)) s.seat++;
    s.silent = this.lying;
    this.strength = Math.max(this.strength, this.members.length);
    if (this.mayLead(s) && (!this.leader || this.outranks(s.role, this.leader.role))) this.leader = s;
    this.pair(s);
    // His voice, once and for life: the next one from his buddy's, or dealt in turn from a place that moves with the squad's id
    // (so a leader is not always the same voice, and a squad of three still meets the fourth voice elsewhere), so a squad sounds
    // like several men.
    // An Elite's voice is his unit's (elite/chatter.ts); none of the garrison's four is ever dealt to him.
    if (s.voice < 0 && !s.elite) {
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
      if (m.buddy?.buddy === m && this.members.includes(m.buddy)) continue;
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

  /** An Elite team's lead is its own business (elite/). */
  private mayLead(s: Soldier): boolean {
    return !NEVER_LEADS.has(s.e?.id);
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
      if (m.fighting && this.mayLead(m) && rank < best) {
        best = rank;
        this.leader = m;
      }
    }
    // A squad of conscripts has nobody better: the man who takes it over is made up on the spot. No conscript leads.
    const lead = this.leader as Soldier | null;
    if (lead?.rank === 'conscript') {
      lead.rank = 'regular';
      lead.rankDef = RANKS.regular;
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
    // Knocked down first and dead of it after: that was one man lost, not two.
    if (!dead || dead.downedAt < 0) this.loseOne(now, wasLeader);
    if (wasLeader && this.leader) {
      if (!cut) o.comms.say('leaderDown', this.leader, dead);
      for (const m of this.members) o.shock(m, FEAR.leaderDown);
      this.leader.morale += 12;
      this.leaderFell(now);
    } else if (this.members.length > 0) {
      // His pair says it if he can. Who speaks changes, never what anyone does.
      const buddy = dead?.buddy;
      const voice = buddy && buddy.squad === this && buddy.fighting && !buddy.injuries.mute && this.members.includes(buddy) ? buddy : this.members[0]!;
      // How he died, if a man saw it (squad chatter 2, part D: "Where's his head?"); otherwise a body taken apart is said as one.
      if (!cut && !o.comms.talk?.witness.grief(kill, dead, voice)) o.comms.say('manDown', voice, dead, { flags: { brutal: kill.gibbed || kill.sliced || kill.severedCount > 0 } });
      // The squad's anchor: losing him is said, and the men hear it (chatter/listeners.ts).
      // Whoever carried the machine gun, a Brute or a trooper: "Gun's down!". A Cannon Brute was never the gunner, and he and the
      // other subtypes are called by what they were.
      if (dead?.variant && dead.role !== 'machinegun') {
        const uid = voice.e.uid;
        const fallen = snapDead(dead, voice);
        const flags = { [KIND_FACT[dead.variant.id].him]: true };
        o.comms.after(1.5, () => {
          if (voice.e.uid === uid && voice.squad === this && voice.fighting && voice.e.alive) o.comms.say('kindDown', voice, fallen, { flags });
        });
      } else if (dead?.role === 'machinegun') {
        const uid = voice.e.uid;
        const fallen = snapDead(dead, voice);
        o.comms.after(1.5, () => {
          if (voice.e.uid === uid && voice.squad === this && voice.fighting && voice.e.alive) o.comms.say('gunDown', voice, fallen);
        });
      }
    }
    const pal = dead?.buddy;
    if (pal && pal.squad === this && this.members.includes(pal)) {
      if (pal.fighting && pal.e.position.distanceToSquared(kill.enemy.position) < 14 ** 2) {
        pal.attention.attend('voice', kill.enemy.position, now);
        pal.attention.startledAt = now;
      }
      revenge(o, pal, dead!);
    }
    const deadRadio = dead !== null && dead === this.radioman;
    if (deadRadio || this.fighters() === 0) radioLoss(o, this, dead);
    // Only a status update remains. The dead soldier can be a new recruit by the time this runs.
    else o.comms.after(1.8, () => { if (this.fighters() > 0 && this.radioman) radioLoss(o, this, null); });
    while (this.lossTimes.length > 0 && now - this.lossTimes[0]! > RAPID_SECONDS) this.lossTimes.shift();
    if (this.lossTimes.length >= Math.ceil(this.strength * RAPID_SHARE) && this.members.length > 0) {
      // A squad cut down this fast leaves survivors who have just watched it happen.
      this.lossTimes.length = 0;
      for (const m of this.members) o.shock(m, FEAR.rapidLosses);
      o.squadShattered(this, kill);
    }
  }

  /** A man is on the floor, not dead: it counts, and his own squad stops what it is doing for him. */
  hurtOne(_s: Soldier, wasLeader: boolean): void {
    const now = this.outpost.w.now;
    this.loseOne(now, wasLeader);
    if (wasLeader) this.leaderFell(now);
  }

  /**
   * One of them is down. Heads go down first, whatever they were doing, and then the squad may decide that this place is not worth it:
   * seldom for the first man, nearly always for the second, or when it was the leader. They go together, while there is still a squad to
   * go (until 2026-12-27 a squad waited for half of it to be dead, and then one or two men "fell back").
   */
  private loseOne(now: number, wasLeader: boolean): void {
    const { outpost: o } = this;
    if (this.directed || this.eliteTeam || o.isStealthMode) return;
    this.book.loss();
    if (now - this.lossAt > SAME_FIGHT) this.fightLosses = 0;
    this.lossAt = now;
    this.fightLosses++;
    for (const m of this.members) {
      if (!m.fighting || m.lastMan || m.silent || m.elite) continue;
      if (m.task === 'hold' && m.spot && m.stage === 'peek' && !m.suppressing) o.hide(m);
      m.nextPeekAt = Math.max(m.nextPeekAt, now + rand(0.6, 1.5));
    }
    this.thinkAt = Math.min(this.thinkAt, now + 0.25);
    if (this.standUntil > 0 || this.pullOut || this.goal === 'survive' || this.goal === 'recover' || now < this.fallbackReadyAt || this.fighters() < 2) return;
    let odds = (wasLeader ? PULL_OUT.leader : this.fightLosses >= 2 ? PULL_OUT.second : PULL_OUT.first) * STAYS[this.grade];
    // He is nearly done for: this is no time to leave. And nobody walks away with Elites watching.
    if (this.inContact && this.lastHurt) odds *= 0.35;
    if (o.soldiers.some(m => m.elite && m.fighting && this.leader && m.e.position.distanceToSquared(this.leader.e.position) < 400)) odds *= 0.25;
    if (Math.random() < odds) this.pullOut = true;
  }

  /** The play falls apart, everybody gets behind something, and it is a while before anybody says anything worth doing. */
  private leaderFell(now: number): void {
    const { outpost: o } = this;
    if (this.directed || this.eliteTeam) return;
    const gap = LEADERLESS_SECONDS[this.grade];
    if (this.drill && this.goal !== 'survive') this.leaveDrill();
    this.planLength = 0;
    this.stunnedUntil = Math.max(this.stunnedUntil, now + gap);
    this.simpleUntil = now + gap + SIMPLE_SECONDS;
    this.openUntil = 0;
    for (const m of this.members) {
      if (!m.fighting || m.elite || m.silent) continue;
      if (m.task === 'hold' && !m.spot && m.role !== 'shield' && !m.hasOrder) {
        _anchor.copy(m.e.position);
        const spot = this.seek(m, 10, m.def.near * 0.6, m.def.far * 1.3, NaN, false);
        if (spot) this.send(m, spot, 2, rand(0, 0.5));
      }
    }
    const lead = this.leader;
    if (!lead) return;
    const uid = lead.e.uid;
    o.comms.after(gap * 0.75, () => {
      if (lead.e.uid !== uid || !lead.fighting || !lead.e.alive || this.leader !== lead) return;
      o.comms.say('takingCommand', lead);
      o.nerve?.gesture(lead, 'handGo');
    });
  }

  /** The last few make their stand here (lastMen.ts): on this ground until `until`, and then out after him together. */
  makeStand(at: THREE.Vector3, until: number): void {
    this.standAt.copy(at);
    this.standUntil = until;
    this.pullOut = false;
    this.safe = this.formed = false;
    this.goal = 'destroy';
    if (this.drill) this.leaveDrill();
    this.planLength = 0;
    this.stunnedUntil = 0;
    let i = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      _anchor.copy(at);
      const spot = s.role === 'shield' ? null : this.seek(s, 6, 0, 80, NaN, false);
      if (spot) this.send(s, spot, 2, i++ * 0.2, 1, 3);
      else this.outpost.order(s, at, null, 2, i++ * 0.2, 1, 3);
    }
    this.thinkAt = this.outpost.w.now + 1.5;
  }

  // -------------------------------------------------------------------------------------------
  // Its share of something bigger (company.ts)
  // -------------------------------------------------------------------------------------------

  /** Making its stand, or out hunting after one. */
  get standing(): boolean {
    return this.standUntil > 0 || this.restlessUntil === Infinity;
  }

  /** Somebody in charge, and nerve enough to be given something to do. */
  get steadyEnough(): boolean {
    return this.leader !== null && this.leader.state !== 'panicked' && this.outpost.w.now >= this.stunnedUntil && this.goal !== 'survive' && this.goal !== 'recover' && !this.pullOut;
  }

  /** It has lost men just now, or most of it, and is still in it. */
  beaten(now: number): boolean {
    return (this.inContact || now - this.lossAt < 12) && ((this.fightLosses >= 2 && now - this.lossAt < 20) || this.fighters() * 2 <= this.strength);
  }

  middle(out: THREE.Vector3): boolean {
    return this.centroid(out) > 0;
  }

  wayTo(from: THREE.Vector3, to: THREE.Vector3): boolean {
    return this.outpost.routes.find(from, to, this.way, this.outpost.intel);
  }

  wayComesNear(p: THREE.Vector3, metres: number): boolean {
    for (let i = 0; i < this.way.count; i++) if (Math.hypot(this.way.x[i]! - p.x, this.way.z[i]! - p.z) < metres) return true;
    return false;
  }

  takePart(from: number): void {
    this.partFrom = from;
    this.partAt = 0;
    this.thinkAt = Math.min(this.thinkAt, from);
    if (this.part?.role !== 'pin' && this.drill) this.leaveDrill();
    this.planLength = 0;
    if (this.part?.role === 'pin') {
      this.ordered = 'firefight';
      this.orderedUntil = this.part.until;
      this.restlessUntil = 0;
    }
  }

  endPart(now: number): void {
    const { part } = this;
    this.part = null;
    if (!part) return;
    if (part.role === 'pin') this.orderedUntil = 0;
    if (part.role === 'seal') for (const s of this.members) s.hasWatch = false;
    this.thinkAt = Math.min(this.thinkAt, now + 0.15);
    this.planLength = 0;
  }

  /** The others are going in: guns off him, for as long as that takes. */
  shiftFire(now: number): void {
    this.coverFireUntil = 0;
    this.orderedUntil = 0;
    for (const s of this.members) {
      if (!s.fighting || s.task !== 'hold' || !s.spot) continue;
      s.nextPeekAt = Math.max(s.nextPeekAt, now + rand(2.2, 3.4));
      s.peekUntil = Math.min(s.peekUntil, now + 0.3);
    }
  }

  /** Off to help. It goes as if it had seen him itself. */
  comeTo(q: OutpostSquad, at: THREE.Vector3, now: number): void {
    this.helpAt.copy(at);
    this.helpUntil = now + 24;
    this.adopt(q.threat, now);
    if (this.goal === 'waylay' && !this.lying) {
      this.quietOff();
      this.goal = 'destroy';
    }
    this.planLength = 0;
    this.thinkAt = now + 0.6;
  }

  /** Back they go, a shade too easily. False when there is no ground to do it on. */
  feint(): boolean {
    const lead = this.leader;
    if (!lead?.fighting || this.goal !== 'destroy' || this.outpost.w.now < this.fallbackReadyAt || !this.outpost.pullBackGround(lead, this.threat, this.rally, { pass: 0, next: -1, places: [] })) return false;
    this.pullOut = this.feinting = true;
    this.thinkAt = Math.min(this.thinkAt, this.outpost.w.now + 0.2);
    return true;
  }

  get canStorm(): boolean {
    return this.hasAnyGrenade();
  }

  /** In through the door with the room behind it, grenade first. */
  storm(now: number): void {
    const ex = this.part?.exits[0];
    this.endPart(now);
    if (!ex) return;
    this.door = ex.door;
    this.doorInto = (this.threat.x - ex.door.x) * ex.door.dx + (this.threat.z - ex.door.z) * ex.door.dz >= 0 ? 1 : -1;
    this.stackReadyAt = 0;
    this.goal = 'destroy';
    this.plan[0] = actionIndex('breach');
    this.plan[1] = actionIndex('rush');
    this.planLength = 2;
    this.planStep = 0;
    this.planAt = now;
    this.enter('breach', now);
  }

  /** Something through the door for him to think about, from whoever has a line on him or his doorway. */
  lobIn(now: number): boolean {
    const ex = this.part?.exits[0];
    if (!ex) return false;
    const direct = this.thrower('frag') ?? this.thrower('flash');
    const s = direct ?? this.members.find(m => m.fighting && !m.throwKind && m.e.maim.arms > 0 && (m.grenades > 0 || m.flashes > 0) && m.task === 'hold'
      && Math.hypot(m.e.position.x - ex.door.x, m.e.position.z - ex.door.z) < 16) ?? null;
    if (!s) return false;
    s.throwKind = s.grenades > 0 ? 'frag' : 'flash';
    if (direct) s.throwAt.copy(this.threat);
    else s.throwAt.set(ex.door.x - ex.outX * 3.2, this.threat.y - 0.8, ex.door.z - ex.outZ * 3.2);
    this.grenadeReadyAt = now + GRENADE_COOLDOWN;
    this.outpost.comms.say('flushing', s);
    return true;
  }

  /** Whoever is behind something he shoots through finds something he does not. */
  leaveThin(now: number): void {
    for (const s of this.members) {
      if (!s.fighting || !s.spot || s.elite || s.role === 'shield' || !this.outpost.cover.isCoverThinFrom(s.spot, this.threat)) continue;
      s.leaveCover();
      this.thinkAt = Math.min(this.thinkAt, now + 0.2);
    }
  }

  /** Its part in a joint plan, if it has one that is not the ordinary run of drills. True while it is at it. */
  private playPart(now: number): boolean {
    const { part, outpost: o } = this;
    if (!part || part.role === 'pin') return false;
    if (now >= part.until || this.pullOut || (this.leader === null)) {
      o.company?.leave(this);
      return false;
    }
    if (now < this.partFrom) return true;
    return part.role === 'round' ? this.goRound(part, now) : this.sealExits(part, now);
  }

  /** The whole squad, out of his sight, to ground he is not looking at. */
  private goRound(part: Part, now: number): boolean {
    const { outpost: o } = this;
    this.mode = 'engage';
    const aim = part.at.distanceToSquared(this.threat) > REAIM_METRES ** 2;
    if (this.partAt === 0 || (aim && now - this.partAt > REAIM_SECONDS)) {
      part.at.copy(this.threat);
      this.partAt = now;
      let sent = 0;
      for (const s of this.members) {
        if (!s.fighting || s.patient || s.errand) continue;
        const range = lerp(s.def.near, s.def.far, 0.25);
        _anchor.set(this.threat.x + Math.sin(part.sector) * range, s.e.position.y, this.threat.z + Math.cos(part.sector) * range);
        if (!o.w.ctx.world.nav.nearest(_anchor, 7, _anchor)) continue;
        const spot = s.role === 'shield' ? null : this.seek(s, 10, s.def.near * 0.6, s.def.far, part.sector, false);
        if (spot && spot !== s.spot) this.send(s, spot, 2, sent++ * ORDER_STAGGER);
        else o.order(s, _anchor, null, 2, sent++ * ORDER_STAGGER);
      }
      if (sent === 0) {
        o.company.leave(this);
        return false;
      }
      if (knows(this, 'prep') && this.leader) this.screen(this.leader, now);
      return true;
    }
    let there = 0;
    let all = 0;
    for (const s of this.members) {
      if (!s.fighting || s.patient) continue;
      all++;
      const off = Math.abs(wrapAngle(Math.atan2(s.e.position.x - this.threat.x, s.e.position.z - this.threat.z) - part.sector));
      if (off < 0.75 && (s.task === 'hold' || s.sees)) there++;
    }
    if (all > 0 && there * 2 >= all) {
      part.ready = true;
      this.opening(OPENING_SECONDS);
      return false;
    }
    // Everybody stopped, and not where they were going: it did not come off.
    if (!this.teamBusy() && now - this.partAt > 3) {
      o.company.leave(this);
      return false;
    }
    return true;
  }

  /** A gun on every way out, from behind something, and nobody goes in. */
  private sealExits(part: Part, now: number): boolean {
    const { outpost: o } = this;
    this.mode = 'engage';
    this.coverFireUntil = 0;
    if (now - this.partAt < 1.6) return true;
    this.partAt = now;
    let i = 0;
    let set = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      const ex = part.exits[i++ % part.exits.length]!;
      // A gun to spare, and he can be seen from out here some other way: through a window, or the hole somebody blew in the wall.
      if (i > part.exits.length && !s.hasOrder && s.task === 'hold' && !s.patient && !s.errand && part.room) {
        if (s.spot && s.canShoot && !this.isInsideRoomPadded(s.spot.position, part.room, 0.4)) { set++; continue; }
        const hole = now - this.knownAt < 8 ? this.seek(s, 16, 5, 28, NaN, true) : null;
        if (hole && hole !== s.spot && !this.isInsideRoomPadded(hole.position, part.room, 0.4) && this.withinReach(s, hole.position)) {
          s.hasWatch = false;
          this.send(s, hole, 2, i * 0.12);
          set++;
          continue;
        }
      }
      s.watch.set(ex.door.x, ex.outsidePoint.y + 1.2, ex.door.z);
      s.hasWatch = true;
      if (s.hasOrder || s.task !== 'hold' || s.patient || s.errand) continue;
      const mine = s.spot !== null && (ex.blockSpots.includes(s.spot) || Math.hypot(s.e.position.x - ex.door.x, s.e.position.z - ex.door.z) < 13);
      if (mine) {
        set++;
        s.alertUntil = Math.max(s.alertUntil, now + 3);
        continue;
      }
      let spot: CoverSpot | null = null;
      for (const c of ex.blockSpots) {
        if (c.claimedBy !== 0 && c.claimedBy !== s.e.uid) continue;
        if (Math.hypot(c.position.x - ex.door.x, c.position.z - ex.door.z) < 3.4) continue;
        spot = c;
        break;
      }
      if (spot) this.send(s, spot, 2, i * 0.12);
      else if (s.e.position.distanceToSquared(ex.outsidePoint) > 30) o.order(s, ex.outsidePoint, null, 2, i * 0.12);
    }
    if (set * 3 >= this.fighters() * 2) part.ready = true;
    return true;
  }

  /** On the ground they picked, and not going anywhere for now. */
  private standFast(now: number): boolean {
    if (this.standUntil <= 0) return false;
    if (now >= this.standUntil) {
      // Nobody came. They go and find him, and they do not stop.
      this.standUntil = 0;
      this.restlessUntil = Infinity;
      return false;
    }
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    for (const s of this.members) {
      if (!s.fighting || s.task !== 'hold' || s.hasOrder || (s.spot && s.spot.position.distanceToSquared(this.standAt) < 64)) continue;
      _anchor.copy(this.standAt);
      const spot = this.seek(s, 7, 0, 80, NaN, false);
      if (spot && spot !== s.spot) this.send(s, spot, 2, 0);
    }
    this.fixFiringLines(now);
    return true;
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
    let base = false;
    let mover: Soldier | null = null;
    let spare: Soldier | null = null;
    for (const m of this.members) {
      if (!m.fighting) continue;
      if (m.team === 1) mover = m;
      else {
        base = true;
        if (!m.def.base) spare = m;
      }
    }
    if (!base && mover) mover.team = 0;
    else if (!mover && spare && this.fighters() >= 2) spare.team = 1;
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
    // Several men can hear one footstep. Use the closest estimate instead of the last man in the roster.
    if (!seen) {
      const distance = s.e.position.distanceToSquared(at);
      if (stale === 0 && distance >= this.bestEar) return;
      this.bestEar = distance;
    } else this.bestEar = Infinity;
    this.threat.copy(at);
    this.knownAt = now;
    if (seen) {
      if (!this.inContact && !s.silent && !this.directed && !this.eliteTeam) this.onContact(s, now);
      this.lastSight.copy(at);
      this.lastObserver = s.e.uid;
      this.trail.copy(o.w.player.decoy ? o.w.player.velocity : o.track.velocity);
      this.lastSpeed = o.w.player.speed;
      // What he was doing at the sighting. A player can change course or stop after rounding a corner.
      this.observed = (!o.w.player.decoy && o.stillFor >= CAMP_SECONDS ? CAMPING : 0) | (Math.hypot(this.trail.x, this.trail.z) >= RUN_SPEED ? RUNNING : 0)
        | (o.w.player.airborne ? AIRBORNE : 0) | (o.w.player.heavyArmor ? HEAVY_ARMOR : 0);
      const player = o.w.ctx.coop?.world?.targetPlayer ?? o.w.ctx.player;
      this.lastHurt = player?.maxHealth > 0 && player.health < player.maxHealth * 0.5;
      const rear = now - this.rearAt > 12 && !s.silent && !this.directed && this.warnRear(s, at, now);
      if (rear) {
        this.rearAt = now;
        o.comms.say('behindUs', s, null, { noQueue: true });
      }
      if (!s.silent && now - this.seenAt > CALLOUT_GAP) {
        if (!rear) o.comms.say('contact', s, null, { flags: { again: this.seenAt >= 0 && now - this.seenAt > AGAIN_AFTER, survivor: s.witnessed > 0 } });
        o.comms.after(1.5, () => { if (this.fighters() > 0 && this.inContact) contactReport(o, this); });
      }
      this.seenAt = now;
      if (o.overtimeActive) o.platoon.onSighting(now);
    } else if (stale > 6) o.comms.say('noise', s);
    if (!s.silent) o.radio(at, seen, this);
  }

  /** A call makes the others look. Only an ordinary search can be interrupted by a sighting. */
  private onContact(spotter: Soldier, now: number): void {
    this.thinkAt = Math.min(this.thinkAt, now + 0.12);
    for (const m of this.members) {
      if (!m.fighting || m.silent || m.elite || m.injuries.concussed(now)) continue;
      m.alertUntil = Math.max(m.alertUntil, now + 2);
      if (m.patient || m.scramble || m.throwKind || m.orderLockUntil > now) continue;
      if ((this.drill === 'search' || this.drill === null) && m.squadOrder && !this.outpost.overtimeActive && !this.outpost.isStealthMode) {
        // A delayed departure would carry the rear guard away just as the front makes contact.
        if ((m.hasOrder && m.task === 'hold') || (m.task === 'move' && (m === spotter || m.team === 0) && m.sees && m.e.dist <= m.def.far)) this.stopMove(m);
        // Keep a sightline while the others find cover. Release it if he comes under pressure.
        if (m === spotter && m.sees && m.mag > 0 && m.state !== 'panicked') m.attention.coverUntil = Math.max(m.attention.coverUntil, now + 1.35);
        // Whoever was on his way somewhere gets behind the nearest thing instead of finishing the walk.
        else if ((m.task === 'move' || m.hasOrder) && m.role !== 'shield' && !m.patient && !m.errand && m.e.position.distanceToSquared(m.dest) > 30) {
          _anchor.copy(m.e.position);
          const spot = this.seek(m, 9, m.def.near * 0.5, m.def.far * 1.4, NaN, true);
          if (spot && spot !== m.spot && spot.position.distanceToSquared(m.e.position) < m.e.position.distanceToSquared(m.dest)) {
            m.cancelOrder();
            this.send(m, spot, 2, 0.05 * m.seat);
          }
        }
      }
      if (m.task === 'hold' && m.stage === 'hide' && m.state !== 'panicked' && m.e.pressure < m.rankDef.pinnedAt) {
        m.nextPeekAt = Math.min(m.nextPeekAt, now + 0.15 + 0.08 * m.seat);
      }
    }
  }

  private stopMove(s: Soldier): void {
    s.cancelOrder();
    s.route.clear();
    if (s.spot && s.spot.position.distanceToSquared(s.e.position) > 2.2 ** 2) s.leaveCover();
    s.task = 'hold';
    s.e.thinkAt = 0;
  }

  /** A spotter catches the player behind a nearby teammate. The warning turns a listener, never grants sight. */
  private warnRear(s: Soldier, at: THREE.Vector3, now: number): boolean {
    let warned = false;
    for (const m of this.members) {
      if (m === s || !m.fighting || m.silent || m.sees || m.injuries.concussed(now) || m.e.position.distanceToSquared(s.e.position) > 22 * 22) continue;
      const dx = at.x - m.e.position.x, dz = at.z - m.e.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 14 || d < 0.1 || dx * Math.sin(m.e.yaw) + dz * Math.cos(m.e.yaw) > -0.55 * d) continue;
      m.attention.attend('rear', at, now);
      m.attention.startledAt = now;
      m.alertUntil = Math.max(m.alertUntil, now + 3);
      m.e.thinkAt = 0;
      warned = true;
    }
    return warned;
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
    if (this.openUntil <= this.outpost.w.now) this.thinkAt = Math.min(this.thinkAt, this.outpost.w.now + 0.12);
    this.openUntil = Math.max(this.openUntil, this.outpost.w.now + seconds);
  }

  /** Rounds landed among the men. An ambush that has been found is an ambush no longer. */
  fired(): void {
    this.firedOn = true;
    if (this.waiting) this.thinkAt = Math.min(this.thinkAt, this.outpost.w.now + 0.1);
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

  /** Immediate wall-shooting counter: anyone behind thin cover or an intervening thin wall shifts to safe cover under fire. */
  onWallShootingDetected(now: number): void {
    const { outpost: o } = this;
    if (!o.overtimeActive || this.directed) return;
    if (this.drill === 'breach' || this.drill === 'rush') {
      this.leaveDrill();
      this.planLength = 0;
      this.openUntil = 0;
    }
    const playerPos = o.w.player.position;
    const playerEye = o.w.player.eye;
    const pRoom = o.platoon.graph.roomAt(playerPos);
    const excludeBounds = pRoom && pRoom.isIndoorRoom ? pRoom.bounds : null;
    let moved = 0;
    for (const s of this.members) {
      if (!s.fighting || s.role === 'shield') continue;
      const dist = Math.hypot(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z);
      const spotBad = s.spot !== null && o.cover.isSpotExposedToWallShot(playerEye, s.spot);
      const bodyBad = dist < 40.5 && o.cover.isPosExposedToWallShot(playerEye, s.e.position);
      if (!spotBad && !bodyBad && s.spot !== null) continue;
      if (spotBad && s.spot) {
        if (s.spot.claimedBy === s.e.uid) s.spot.claimedBy = 0;
        s.spot = null;
      }
      const safeSpot = o.cover.pickSafeFromWallShot(
        playerEye,
        playerPos,
        s.e.position,
        s.e.uid,
        64,
        _reading,
        excludeBounds,
      );
      if (safeSpot && safeSpot !== s.spot && this.overtimeSpotAllowed(safeSpot)) {
        let delay = moved++ * 0.12;
        if (dist <= 52 && !this.hasCoveringFire(s, now)) {
          this.forceCoveringTeam(s.team, now);
          delay += 0.55;
        }
        this.send(s, safeSpot, 2, delay);
      }
    }
    if (moved > 0) this.coverFireUntil = Math.max(this.coverFireUntil, now + 4);
  }

  /** Immediate flamethrower counter: abort doorway stacks/rushes and push anyone < 18 m back out. */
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
      if (dist >= 18.0) continue;
      const away = Math.atan2(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z);
      _anchor.set(playerPos.x + Math.sin(away) * 25, s.e.position.y, playerPos.z + Math.cos(away) * 25);
      if (o.w.ctx.world.nav.nearest(_anchor, 8, _anchor)) {
        const spot = this.seek(s, 12, 18.5, 44, away, false, playerPos);
        if (spot && spot !== s.spot && this.overtimeSpotAllowed(spot)) this.send(s, spot, 2, moved++ * 0.08);
        else o.order(s, _anchor, null, 2, moved++ * 0.08);
      }
    }
    if (moved > 0) this.coverFireUntil = Math.max(this.coverFireUntil, now + 4);
  }

  /** Immediate sword counter: abort solo chases/rushes, pull men into buddy clusters, and volley fire. */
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

  /**
   * Immediately snaps an uncovered Overtime soldier holding within 42 m onto the nearest valid `CoverSpot`,
   * respecting active counter-habits (`wallShooting`, `flamethrower`, `swordRush`) and room-entry discipline.
   */
  snapToCoverNow(s: Soldier, now: number): boolean {
    const { outpost: o } = this;
    if (!o.overtimeActive || !s.fighting || s.role === 'shield' || s.spot !== null || s.hasOrder) return false;
    const playerPos = o.w.player.position;
    const dist = s.e.position.distanceTo(playerPos);
    if (dist > 42) return false;
    const habits = o.platoon.habits;
    if (habits.has('wallShooting')) {
      const pRoom = o.platoon.graph.roomAt(playerPos);
      const excludeBounds = pRoom && pRoom.isIndoorRoom ? pRoom.bounds : null;
      const safe = o.cover.pickSafeFromWallShot(
        o.w.player.eye,
        playerPos,
        s.e.position,
        s.e.uid,
        62,
        _reading,
        excludeBounds,
      );
      if (safe && this.overtimeSpotAllowed(safe)) {
        this.send(s, safe, 2, 0);
        return true;
      }
      return false;
    }
    const isSword = habits.has('swordRush');
    const isFlamer = habits.has('flamethrower');
    const flamerMin = isFlamer && this.activePlatoonOrder !== null && this.activePlatoonOrder.exitIndex >= 0 ? 12.6 : 17.5;
    const searchR = isSword ? 2.4 : 11.5;
    const near = isFlamer ? flamerMin : 2.0;
    _anchor.copy(s.e.position);
    const spot = this.seek(s, searchR, near, Math.max(s.def.far, 46), NaN, false, playerPos);
    if (
      spot &&
      (!isSword || spot.position.distanceTo(s.e.position) <= 2.4) &&
      (!isFlamer || spot.position.distanceTo(playerPos) >= flamerMin) &&
      this.overtimeSpotAllowed(spot)
    ) {
      this.send(s, spot, 2, 0);
      return true;
    }
    s.orderAt = now;
    return false;
  }

  /** Sonar counter: men holding cover shift 6-10 m laterally after a ping so the scan goes stale. */
  onSonarShift(at: THREE.Vector3, now: number): void {
    const { outpost: o } = this;
    if (this.directed || this.drill === 'breach' || this.drill === 'lieInWait') return;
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
    if (this.standFast(now) || this.playPart(now)) return;
    let orderActivated = false;
    if (o.overtimeActive && this.pendingPlatoonOrder && now >= this.pendingPlatoonOrder.movesAt) {
      const ord = this.pendingPlatoonOrder;
      this.pendingPlatoonOrder = null;
      ord.activated = true;
      this.activePlatoonOrder = ord;
      if (ord.task === 'ambushLong' || ord.task === 'ambushShort') {
        this.waiting = false;
      }
      if (Number.isFinite(ord.sector)) this.sector = ord.sector;
      orderActivated = true;
    }
    // Local loss comes before the later all-squads radio check. One call per actual break.
    const age = now - this.seenAt;
    if (this.seenAt >= 0 && age > CONTACT_MEMORY && age < CONTACT_MEMORY + 2 && this.lostAt !== this.seenAt && !this.lying) {
      const last = this.members.find(m => m.fighting && !m.silent && m.e.uid === this.lastObserver);
      if (last && !this.members.some(m => m.fighting && m.sees)) {
        this.lostAt = this.seenAt;
        o.comms.say('lost', last, null, { noQueue: true });
      }
    }
    this.checkPanic(now);
    const facts = this.readFacts(now);
    const goal = this.chooseGoal(now, facts);
    const fresh = facts & ~this.lastFacts & REACT_TO;
    const found = this.drill === 'search' && (facts & CONTACT) && !o.overtimeActive;
    this.lastFacts = facts;
    if (orderActivated || found || goal !== this.goal || fresh !== 0 || this.planStep >= this.planLength || now - this.planAt > PLAN_LIFE) this.replan(now, goal, facts);
    const skipGenericCover =
      o.overtimeActive &&
      (o.platoon.habits.has('swordRush') ||
        o.platoon.habits.has('wallShooting') ||
        this.drill === 'block' ||
        this.drill === 'setAmbush' ||
        this.drill === 'lieInWait');
    if (this.goal === 'destroy' && this.drill !== 'rush' && !skipGenericCover && (this.planStep < this.planLength || this.inContact)) {
      this.takeCover();
      this.fixFiringLines(now);
    }
    if (this.planStep >= this.planLength) return;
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
    if ((f & LOCATED) && this.knownAt === this.seenAt) {
      f |= this.observed;
      // Equipment is remembered. A sprint is a poor prediction once contact breaks.
      if (!(f & CONTACT)) f &= ~RUNNING;
    }
    if (this.waiting) f |= WAITING;
    if (this.safe) f |= SAFE;
    if (this.formed) f |= FORMED;
    if (o.captives.held) f |= SHIELDED;
    if (
      (o.doctrine.stacks && now >= this.stackReadyAt && now - this.seenAt > STACK_AFTER && this.fighters() >= 3 && this.findDoor()) ||
      (o.overtimeActive && this.activePlatoonOrder?.task === 'clear' && now >= this.stackReadyAt && this.hasAnyGrenade())
    ) {
      f |= DOOR;
    }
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
        if (ex && this.hasAnyGrenade()) {
          this.door = ex.door;
          this.doorInto = (this.threat.x - ex.door.x) * ex.door.dx + (this.threat.z - ex.door.z) * ex.door.dz >= 0 ? 1 : -1;
          f |= DOOR;
          f &= ~CONTACT;
        }
      }
    }
    return f;
  }

  private chooseGoal(now: number, facts: number): GoalId {
    if (this.lying) return 'waylay';
    if (this.goal === 'survive' && this.canPull) return facts & SAFE ? 'recover' : 'survive';
    if (this.goal === 'recover') {
      if (!(facts & FORMED)) return 'recover';
      this.safe = this.formed = false;
      this.fightLosses = 0;
      const feint = this.feinting;
      this.feinting = false;
      if (this.outpost.overtimeActive) return 'destroy';
      if (feint) return this.startWaylay(now);
      return Math.random() < AMBUSH_AFTER_RETREAT && this.ambushDoor(this.rally) ? this.startWaylay(now) : 'destroy';
    }
    if (now >= this.fallbackReadyAt && (this.pullOut || this.shouldFallBack())) {
      this.pullOut = false;
      this.canPull = true;
      return 'survive';
    }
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
    if (this.knownAt !== this.seenAt) return false;
    const v = this.trail;
    const dx = door.x - threat.x, dz = door.z - threat.z;
    const reach = Math.hypot(dx, dz);
    const speed = Math.hypot(v.x, v.z);
    return reach < AMBUSH_THREAT_REACH && speed > 2 && (v.x * dx + v.z * dz) / (speed * reach || 1) > AMBUSH_HEADING;
  }

  private shouldFallBack(): boolean {
    if (this.fighters() < 2) return false;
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
    // Shooting it out is what a squad does when nothing better offers, and it does not do it for ever.
    const fight = actionIndex('firefight');
    prices[fight]! *= rand(0.88, 1.12);
    if (now < this.restlessUntil) prices[fight] = 7;
    else if (facts & (CAMPING | RUNNING)) prices[fight] = 2.7;
    if (facts & OPENING) prices[fight]! *= 1.6;
    if (facts & HEAVY_ARMOR || !livelySquads(this.outpost.w?.ctx)) prices[fight] = NEVER;
    // Green men do not go round the side much.
    if (this.grade === 'conscript') prices[actionIndex('flank')]! *= 1.35;
    // What has cost them men here is off the table, and what came to nothing costs more.
    for (const a of ACTIONS) {
      if (!RISKY.has(a.id) || a.id === ordered) continue;
      const mul = this.book.price(a.id, this.threat.x, this.threat.z, now);
      if (mul === Infinity) prices[actionIndex(a.id)] = knows(this, 'learn') || this.outpost.overtimeActive ? NEVER : prices[actionIndex(a.id)]! * 1.5;
      else prices[actionIndex(a.id)]! *= mul;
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
          if (facts & DOOR) {
            prices[actionIndex('breach')] = 0.05;
            prices[actionIndex('rush')] = 0.05;
          }
          if (facts & HAS_FRAG) prices[actionIndex('flush')] = 0.3;
          prices[actionIndex('block')] = 0.5;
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
    // Nothing anybody would choose costs this much.
    for (let i = 0; i < ACTION_COUNT; i++) if (this.prices[i]! >= NEVER) mask |= 1 << i;
    if (now < this.simpleUntil && !this.outpost.overtimeActive) mask |= actionBit('flank') | actionBit('cutOff') | actionBit('breach') | actionBit('flash');
    // Under a platoon order the squad's own firefight is not on offer: the order says where it stands.
    if (this.outpost.overtimeActive && this.activePlatoonOrder) mask |= actionBit('firefight');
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
      if ((facts & action.needs) !== action.needs || (facts & action.forbids) !== 0) {
        this.planLength = 0;
        return;
      }
      this.enter(action.id, now);
    }
    const result = this.step(action.id, now);
    if (result === GOING) return;
    const how = this.book.end(result === DONE, now);
    this.leaveDrill();
    // The rest of the side hears about a door that cost somebody.
    if (how === 'cost') for (const q of this.outpost.squads) if (q !== this && !q.directed) q.book.learnFrom(this.book);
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
    this.book.begin(id, this.threat.x, this.threat.z);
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
      case 'retreat': this.enterRetreat(now); break;
      case 'regroup': this.enterRegroup(now); break;
      case 'block': this.enterBlock(now); break;
      case 'bait': this.enterBait(now); break;
      case 'flush': this.enterFlush(now); break;
      case 'holdAngle': this.enterHoldAngle(now); break;
      case 'firefight': this.enterFirefight(now); break;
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
      case 'flush': return this.stepThrow(now);
      case 'holdAngle': return this.stepHoldAngle(now);
      case 'firefight': return this.stepFirefight(now);
    }
  }

  /** Whatever the drill left switched on, because a squad can be pulled out of one at any moment. */
  private leaveDrill(): void {
    if (this.drill === 'setAmbush' || this.drill === 'lieInWait') {
      if (!this.waiting || this.goal !== 'waylay') this.quietOff();
    }
    if (this.drill === 'breach') this.door = null;
    const s = this.pendingThrow;
    if (s && s.e.uid === this.throwerUid && s.squad === this && s.e.attack?.name !== 'grenade') s.throwKind = null;
    this.pendingThrow = null;
    // Pulled out of it half way: what it cost them still counts.
    this.book.end(false, this.outpost.w.now);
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

  /** Cover for this man near `at`, in his own ranges: for a man acting on his own judgement (variants/index.ts). */
  coverNear(s: Soldier, at: THREE.Vector3, radius: number): CoverSpot | null {
    _anchor.copy(at);
    return this.seek(s, radius, s.def.near * 0.7, Math.max(s.def.far, 24), NaN, false);
  }

  private queryFor(s: Soldier, radius: number, near: number, far: number, target: THREE.Vector3 = this.threat): SpotQuery {
    const q = _query;
    q.radius = radius;
    q.threat.copy(target);
    q.near = near;
    q.far = far;
    q.bearing = NaN;
    q.needShot = true;
    q.exclude = null;
    q.needShelter = false;
    q.spacing = this.outpost.doctrine.spacing;
    q.uid = s.e.uid;
    q.from.copy(s.e.position);
    // A belt or a long rifle wants height.
    q.height = s.def.base ? 1 : 0;
    q.avoidThin = false;
    q.threatEye = undefined;
    const company = this.outpost.company;
    if (company?.on && knows(this, 'habits')) {
      // What they have learned about him, one habit at a time.
      if (company.habits.has('wallShooting')) {
        q.avoidThin = true;
        q.radius = Math.max(q.radius, 18);
      }
      if (company.habits.has('explosives')) q.spacing = Math.max(q.spacing, 4.2);
      if (company.habits.has('rangeClose')) q.near = Math.max(q.near, Math.min(14, s.def.far * 0.6));
    }
    if (this.outpost.overtimeActive) {
      q.threatEye = this.outpost.w.player.eye;
      const habits = this.outpost.platoon.habits;
      if (habits.has('wallShooting')) {
        q.avoidThin = true;
        q.radius = Math.max(q.radius, 22);
      }
      if (habits.has('flamethrower')) {
        q.near = Math.max(q.near, 18.5);
        q.far = Math.max(q.far, 44);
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

  private send(s: Soldier, spot: CoverSpot, urgency: Urgency, delay: number, priority = 0, lock = 0): void {
    this.outpost.order(s, spot.position, spot, urgency, delay, priority, lock);
    if (s.spot === spot) this.outpost.fireFrom(s, spot, _reading);
  }

  /** Near `_anchor`, or at it when no cover is to be had: nobody stays where he was just because there is no wall. */
  private moveUp(s: Soldier, urgency: Urgency, delay: number, radius: number): boolean {
    // Looking for him, a man with a long rifle comes in as close as the rest: the distance he likes to shoot from sent him back the way he
    // had come, for ever.
    const near = this.outpost.w.now - this.seenAt > 10 ? Math.min(s.def.near, 5) : s.def.near;
    const spot = s.role === 'shield' ? null : this.seek(s, radius, near, s.def.far, NaN, false);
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
    return this.outpost.routes.find(s.e.position, to, this.axis, this.outpost.intel, undefined, s.e.combatBounds) && this.axis.length <= MAX_MANOEUVRE;
  }

  /** Nobody stays in the open by choice. A shield is its own cover. */
  private takeCover(): void {
    const ot = this.outpost.overtimeActive;
    for (const s of this.members) {
      if (!s.fighting || s.task !== 'hold' || s.hasOrder || s.spot || s.role === 'shield') continue;
      if (!ot && (s.throwKind || s.patient || s.scramble || s.errand || this.covering(s, this.outpost.w.now))) continue;
      _anchor.copy(s.e.position);
      // Somewhere he can shoot from; failing that somewhere he cannot be shot; and a long way to either beats standing there.
      const spot = this.seek(s, ot ? 13 : 9, s.def.near * 0.6, s.def.far, NaN, !ot) ?? (ot ? null : this.seek(s, 17, s.def.near * 0.5, s.def.far * 1.3, NaN, true) ?? this.seek(s, 13, 2, 80, NaN, false));
      if (spot && (!ot || this.overtimeSpotAllowed(spot))) this.send(s, spot, 2, 0);
    }
  }

  private covering(s: Soldier, now: number): boolean {
    return s.sees && s.e.pressure < s.rankDef.pinnedAt && now - s.hitAt > 1 &&
      (s.attention.coverUntil > now || !!s.e.attack);
  }

  /** Furniture went to pieces at `at`: whoever shelters beside it checks what is left. */
  coverBroke(at: THREE.Vector3): void {
    for (const s of this.members) if (s.spot && s.spot.position.distanceToSquared(at) < 2.4 ** 2) s.coverGone = true;
  }

  /**
   * One of theirs is being fetched. This man sees it done: from where he is if he can shoot from there, from behind something nearer if he
   * cannot. (They used to run out and stand round him.)
   */
  escort(s: Soldier, at: THREE.Vector3, delay: number): void {
    const now = this.outpost.w.now;
    s.attention.coverUntil = Math.max(s.attention.coverUntil, now + 5);
    s.nextPeekAt = Math.min(s.nextPeekAt, now + 0.2 + delay);
    this.coverFireUntil = Math.max(this.coverFireUntil, now + COVER_FIRE_SECONDS);
    if (s.spot && s.canShoot && s.e.position.distanceToSquared(at) < 18 ** 2) return;
    _anchor.copy(at);
    const spot = s.role === 'shield' ? null : this.seek(s, 9, 0, 80, NaN, true) ?? this.seek(s, 7, 0, 80, NaN, false);
    if (spot && spot !== s.spot) this.send(s, spot, 2, delay, 1);
    else if (!spot && s.role === 'shield') this.outpost.order(s, at, null, 2, delay, 1);
  }

  /** Between manoeuvres: a man who cannot see the fight from where he is should go somewhere he can. */
  private fixFiringLines(now: number): void {
    const { outpost: o } = this;
    const ot = o.overtimeActive;
    for (const s of this.members) {
      if (!s.fighting || !s.spot || s.task !== 'hold' || s.hasOrder || s.patient || s.scramble || s.throwKind || s.silent || s.orderLockUntil > now) continue;
      const blocked = !s.canShoot && s.noShotSince > 0 && now - s.noShotSince >= (this.drill === 'firefight' ? FIGHT_PATIENCE : NO_SHOT_PATIENCE);
      if (!blocked) {
        // Flanked, or the wall has come down. Move only for a verified improvement.
        if (s.elite || (!s.coverGone && (ot || now - this.seenAt > 1.25 || now < s.checkCoverAt || this.covering(s, now) || s.reloadUntil > now))) continue;
        // One who has only just got here gives it a chance, unless it is getting him shot.
        if (!s.coverGone && !ot && now - s.orderAt < SETTLE && s.e.pressure < 0.4 && now - s.hitAt > 1.5) continue;
        s.coverGone = false;
        s.checkCoverAt = now + 1.25;
        if (o.cover.protectedFrom(s.spot, this.threat)) continue;
      }
      _anchor.copy(s.e.position);
      const query = this.queryFor(s, 11, s.def.near, s.def.far);
      query.exclude = s.spot;
      query.needShelter = !blocked;
      const spot = o.cover.pick(query, _reading);
      if (spot && this.withinReach(s, spot.position) && (!ot || this.overtimeSpotAllowed(spot))) {
        let delay = 0;
        if (ot && s.e.position.distanceTo(o.w.player.position) <= 52 && !this.hasCoveringFire(s, now)) {
          this.forceCoveringTeam(s.team, now);
          delay = 0.55;
        }
        this.send(s, spot, blocked ? 1 : 2, delay);
      } else if (blocked) {
        // The last candidate's reading says nothing about the spot he actually kept.
        s.noShotSince = now;
        o.cover.read(s.spot, this.threat, _reading);
        o.fireFrom(s, s.spot, _reading);
      }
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
    return quiet < LAST_SEEN_FIRE || now < this.throughUntil || (now < this.coverFireUntil && quiet < COVER_FIRE_STALE);
  }

  /** Rounds into something he is standing behind, for `seconds`, though nobody can see him (scenes.ts: a door he has just shut). */
  fireThrough(now: number, seconds: number): void {
    this.throughUntil = now + seconds;
  }

  // -------------------------------------------------------------------------------------------
  // Search
  // -------------------------------------------------------------------------------------------

  private checkExits(now: number): boolean {
    this.checkedAt = this.seenAt;
    const o = this.outpost;
    if (this.fighters() < 2 || this.directed || this.lying || o.isStealthMode) return false;
    const moving = this.knownAt === this.seenAt && this.trail.lengthSq() > 1;
    const heading = moving ? Math.atan2(this.trail.x, this.trail.z) : Math.atan2(this.threat.x - _c.x, this.threat.z - _c.z);
    let sent = 0;
    for (const s of this.members) {
      if (!s.fighting || s.silent || s.patient || s.hasOrder || s.def.base || s.throwKind ||
          s.e.pressure > s.rankDef.pinnedAt || s.state === 'panicked' || s.injuries.concussed(now)) continue;
      const bearing = heading + (sent ? -1 : 1) * (moving ? 0.84 : 1.32);
      _p.set(this.threat.x + Math.sin(bearing) * 5, s.e.position.y, this.threat.z + Math.cos(bearing) * 5);
      if (!o.w.ctx.world.nav.nearest(_p, 2, _p) || _p.distanceToSquared(s.e.position) < 4) continue;
      o.order(s, _p, null, 0, sent * 0.45);
      if (++sent >= 2 || sent >= this.fighters() - 1) break;
    }
    this.stepUntil = now + 3.2;
    return sent > 0;
  }

  private stepSearch(now: number): StepResult {
    const { outpost: o } = this;
    if (this.inContact) return DONE;
    if (now < this.stepUntil && this.teamBusy()) {
      // Don't walk a whole bound in the wrong direction after a new clue. Ignore small sound errors.
      if (o.overtimeActive || this.knownAt <= this.searchAt || now - this.searchAt < REAIM_SECONDS ||
          this.searchAim.distanceToSquared(this.threat) < REAIM_METRES ** 2) return GOING;
    }
    this.searchAim.copy(this.threat);
    this.searchAt = now;
    this.centroid(_c);
    if (o.overtimeActive) {
      if (o.platoon.habits.has('swordRush') || o.platoon.habits.has('wallShooting')) {
        this.stepUntil = now + 2.0;
        return GOING;
      }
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
    if (fresh && this.seenAt === this.knownAt && Math.hypot(this.trail.x, this.trail.z) > RUN_SPEED) {
      const speed = Math.hypot(this.trail.x, this.trail.z);
      _p.x += (this.trail.x / speed) * LEAD_THE_TRAIL;
      _p.z += (this.trail.z / speed) * LEAD_THE_TRAIL;
      if (!o.w.ctx.world.nav.nearest(_p, 5, _p)) _p.copy(this.threat);
    }
    // Nothing where he was, and nobody can say where he is now: they go through the rooms about, each squad its own.
    if (this.sweepUntil > 0 && this.knownAt > this.sweepFrom) this.sweepUntil = 0;
    if (now < this.sweepUntil) _p.copy(this.sweepAt);
    // From where a man of theirs is standing. The middle of a squad can be inside a wall, or half way between two floors, and a way from
    // there leads nowhere: two men on different storeys looked for a man on a third for ten minutes.
    const guide = this.guide();
    if (guide) _c.copy(guide.e.position);
    if (!o.routes.find(_c, _p, this.axis)) return FAILED;
    const left = this.axis.length;
    this.filing = left > BOUND_RANGE;
    if (left < ARRIVED) {
      // A fresh trail ends here. Two people check opposite exits while the rest watch the last contact.
      if (fresh && this.checkedAt < this.seenAt && this.checkExits(now)) return GOING;
      o.lostTheTrail();
      if (this.knownAt < now - 1 && o.nextRoom(this, this.sweepAt)) {
        this.sweepFrom = this.knownAt;
        this.sweepUntil = now + 22;
      }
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

  /** On height with a gun: he has what he came for, and nobody walks him down off it to go looking, while there is something to see from it. */
  private holdsHeight(s: Soldier): boolean {
    return s.def.base && s.e.position.y - this.threat.y >= HIGH_GROUND && this.outpost.w.now - this.seenAt < HEIGHT_PATIENCE;
  }

  /** Whoever the rest go by: the leader if he can walk, else the first man who can. */
  private guide(): Soldier | null {
    if (this.leader?.fighting && !this.holdsHeight(this.leader)) return this.leader;
    for (const m of this.members) if (m.fighting && !this.holdsHeight(m)) return m;
    return null;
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
    if (mover) o.comms.say('flanking', mover, null, { flags: this.sideWords() });
    const cover = this.pick(0);
    if (cover) {
      if (mover) o.comms.after(1.5, () => { if (cover.fighting && cover.e.alive) o.comms.say('covering', cover); });
      else o.comms.say('covering', cover);
    }
  }

  /** Left or right, as he who says it sees it: round toward a growing bearing is to the right of a man facing the threat. */
  private sideWords(side: number = this.flankSide): Record<string, boolean> {
    return { left: side < 0, right: side > 0 };
  }

  /** The side whose ground the threat cannot see, because a flank is worth nothing once it has been watched coming. */
  private chooseFlankSide(): void {
    const { outpost: o } = this;
    if (this.flankSideOrdered !== 0) {
      this.flankSide = this.flankSideOrdered;
      this.flankSideOrdered = 0;
      return;
    }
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

  /** A man who can be sent to be somewhere before somebody else. */
  private canCut(s: Soldier, now: number): boolean {
    return s.fighting && !s.def.base && !s.patient && !s.throwKind && !s.errand && !s.scramble && s.state !== 'panicked' && s.orderLockUntil <= now && s.role !== 'shield' && !s.injuries.concussed(now) && s.e.maim.legs === 2;
  }

  /**
   * Whoever can be there first. Every way out ahead of him is looked at with a watch in hand: his way to it against each man's, and the one
   * most men can beat him to is where they go. Nobody is sent who would arrive to look at his back (which is what 19 in 20 did).
   */
  private enterCutOff(now: number): void {
    const { outpost: o } = this;
    this.mode = 'cutoff';
    this.movingTeam = 1;
    this.cutters.length = 0;
    this.stage = 0;
    const speed = Math.max(5, Math.hypot(this.trail.x, this.trail.z));
    const vx = this.trail.x / speed, vz = this.trail.z / speed;
    let bestMen = 0;
    let bestTime = Infinity;
    const nav = o.w.ctx.world.nav;
    const most = Math.max(1, Math.min(3, this.fighters() - 1));
    const consider = (x: number, z: number, taken: boolean): void => {
      const dx = x - this.threat.x, dz = z - this.threat.z;
      const way = Math.hypot(dx, dz);
      if (taken || way < 5 || way > 30 || dx * vx + dz * vz < way * 0.35) return;
      const his = way / speed;
      _p.set(x, this.threat.y - 1, z);
      if (!nav.nearest(_p, 3, _p)) return;
      let men = 0;
      for (const s of this.members) {
        if (men >= most || !this.canCut(s, now)) continue;
        // As the crow flies first: it is free, and rules most of them out.
        const crow = s.e.position.distanceTo(_p);
        if (crow / CUT_RUN > his + CUT_LATE || crow > MAX_MANOEUVRE) continue;
        if (!o.routes.find(s.e.position, _p, this.axis, null, undefined, s.e.combatBounds) || this.axis.length / CUT_RUN > his + CUT_LATE) continue;
        men++;
      }
      if (men > bestMen || (men > 0 && men === bestMen && his < bestTime)) {
        bestMen = men;
        bestTime = his;
        this.watch.copy(_p);
      }
    };
    let looked = 0;
    for (const d of o.doors) {
      if (looked >= 5) break;
      const reach = Math.hypot(d.x - (this.threat.x + this.trail.x * CUT_SECONDS), d.z - (this.threat.z + this.trail.z * CUT_SECONDS));
      if (reach > CUT_DOOR_REACH + 3) continue;
      looked++;
      consider(d.x, d.z, o.doorTaken(d, this));
    }
    // No door about: across his path, a couple of seconds ahead of him.
    if (bestMen === 0) consider(this.threat.x + vx * speed * 2.4, this.threat.z + vz * speed * 2.4, false);
    if (bestMen === 0) return;
    const at = _q.copy(this.watch);
    let i = 0;
    for (const s of this.members) {
      if (i >= most || !this.canCut(s, now)) continue;
      if (!o.routes.find(s.e.position, at, this.axis, null, undefined, s.e.combatBounds) || this.axis.length / CUT_RUN > bestTime + CUT_LATE) continue;
      _anchor.copy(at);
      const spot = this.seek(s, 8, 2.5, 13, NaN, true, at);
      if (spot && this.withinReach(s, spot.position) && this.axis.length / CUT_RUN < bestTime + CUT_LATE + 0.8) this.send(s, spot, 2, i * 0.1, 1, 3);
      else o.order(s, at, null, 2, i * 0.1, 1, 3);
      this.cutters.push(s);
      i++;
    }
    this.watch.copy(at);
    this.stage = i;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.stepUntil = now + CUT_WAIT;
    if (i > 0 && this.leader) o.comms.say('cutoff', this.leader);
  }

  private stepCutOff(now: number): StepResult {
    if (this.stage === 0) return FAILED;
    this.coverFireUntil = now + 2;
    const { watch, threat } = this;
    // Turned round in front of somebody's eyes: they are running to an empty door.
    const dx = watch.x - threat.x, dz = watch.z - threat.z;
    const reversed = this.seenAt > this.drillAt + 0.8 && now - this.seenAt < 0.6 && dx * this.trail.x + dz * this.trail.z < -5 * RUN_SPEED;
    let there = 0;
    let coming = 0;
    for (const m of this.cutters) {
      if (!m.fighting || m.squad !== this) continue;
      const d2 = m.e.position.distanceToSquared(watch);
      if (m.task === 'move' || m.hasOrder) coming++;
      if (d2 > 14 ** 2) continue;
      there++;
      // Ahead of him, and he is in front of the gun.
      if (m.sees || (m.task === 'hold' && threat.distanceToSquared(watch) < 100 && now - this.knownAt < 2)) {
        this.opening(OPENING_SECONDS * 0.6);
        return DONE;
      }
      // At the door before him, gun on it, waiting. He is not told where it is: he can see it.
      if (m.task === 'hold') m.alertUntil = Math.max(m.alertUntil, now + 2);
    }
    if (reversed || (coming === 0 && there === 0)) {
      for (const m of this.cutters) if (m.fighting && m.squad === this && !m.patient && !m.scramble && (m.task === 'move' || m.hasOrder)) this.stopMove(m);
      return FAILED;
    }
    if (now < this.stepUntil) return GOING;
    return there > 0 ? DONE : FAILED;
  }

  // -------------------------------------------------------------------------------------------
  // Shooting it out
  // -------------------------------------------------------------------------------------------

  private enterFirefight(now: number): void {
    this.mode = 'engage';
    this.stepUntil = now + rand(FIREFIGHT[0], FIREFIGHT[1]);
    this.shiftAt = now + rand(SHIFT_EVERY[0], SHIFT_EVERY[1]);
    this.sector = this.bearingFromThreat();
    this.climb();
    let i = 0;
    for (const s of this.members) {
      if (!s.fighting || s.task !== 'hold' || s.hasOrder || s.role === 'shield' || s.throwKind || s.patient || s.errand) continue;
      if (s.spot && s.canShoot && this.outpost.cover.protectedFrom(s.spot, this.threat)) continue;
      _anchor.copy(s.e.position);
      const query = this.queryFor(s, 14, s.def.near * 0.8, s.def.far);
      query.needShelter = true;
      const spot = this.outpost.cover.pick(query, _reading);
      if (spot && spot !== s.spot && this.withinReach(s, spot.position)) this.send(s, spot, 2, i++ * 0.35);
    }
    const lead = this.leader;
    if (lead && this.fighters() > 1) this.outpost.comms.say('holdHere', lead);
  }

  /** From behind something, taking turns, one man at a time finding a better place, until it has gone on long enough. */
  private stepFirefight(now: number): StepResult {
    const { outpost: o } = this;
    this.coverFireUntil = now + 3;
    // Keeping his head down for somebody else: until they are there, sight of him or not.
    if (this.part?.role === 'pin') this.stepUntil = Math.max(this.stepUntil, this.part.until);
    else if (!this.inContact && now - this.seenAt > CONTACT_MEMORY + 2.2) return DONE;
    if (now >= this.stepUntil) {
      this.restlessUntil = now + RESTLESS;
      return DONE;
    }
    if (now < this.shiftAt || this.teamBusy()) return GOING;
    this.shiftAt = now + rand(SHIFT_EVERY[0], SHIFT_EVERY[1]);
    // Whoever has been in one place longest, or has nothing to shoot at from it.
    let who: Soldier | null = null;
    let most = 0;
    for (const s of this.members) {
      if (!s.fighting || s.def.base || s.role === 'shield' || s.task !== 'hold' || s.throwKind || s.patient || s.errand || s.reloadUntil > now || s.state === 'panicked' || s.e.pressure > s.rankDef.pinnedAt * 0.8) continue;
      const due = now - s.orderAt + (s.canShoot ? 0 : 6) + (s.spot ? 0 : 9);
      if (due > most && due > 6) {
        most = due;
        who = s;
      }
    }
    if (!who) return GOING;
    // A little nearer, or a little round: never back the way they came, never far.
    const side = Math.random() < 0.5 ? 1 : -1;
    const from = who.e.position;
    const b = Math.atan2(from.x - this.threat.x, from.z - this.threat.z) + side * rand(0.25, 0.6);
    const d = Math.max(who.def.near, Math.hypot(from.x - this.threat.x, from.z - this.threat.z) - rand(0, 4));
    _anchor.set(this.threat.x + Math.sin(b) * d, from.y, this.threat.z + Math.cos(b) * d);
    if (!o.w.ctx.world.nav.nearest(_anchor, 6, _anchor)) return GOING;
    const query = this.queryFor(who, 7, who.def.near * 0.7, who.def.far);
    query.exclude = who.spot;
    query.needShelter = true;
    const spot = o.cover.pick(query, _reading);
    if (!spot || !this.withinReach(who, spot.position) || this.axis.length > 15) return GOING;
    this.send(who, spot, 2, 0);
    // The rest see him across.
    for (const m of this.members) if (m !== who && m.fighting && m.task === 'hold' && m.stage === 'hide' && m.e.pressure < m.rankDef.pinnedAt) m.nextPeekAt = Math.min(m.nextPeekAt, now + 0.1 + 0.15 * m.seat);
    return GOING;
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
      if (!s.fighting || s.throwKind || s.silent || s.e.maim.arms === 0 || s.patient || s.scramble ||
          s.reloadUntil > o.w.now || s.orderLockUntil > o.w.now || s.injuries.concussed(o.w.now)) continue;
      if ((kind === 'frag' ? s.grenades : s.flashes) <= 0) continue;
      const d = s.e.position.distanceTo(this.threat);
      const cost = d + (s.task === 'hold' ? 0 : 4);
      if (d < GRENADE_MIN || d > GRENADE_MAX || cost >= bestD) continue;
      _p.copy(s.e.position);
      _p.y += 1.7;
      if (!o.w.director.clearLine(_p, _q)) continue;
      best = s;
      bestD = cost;
    }
    return best;
  }

  private enterThrow(now: number, kind: Grenade): void {
    this.assignThrow(now, this.thrower(kind), kind);
  }

  private assignThrow(now: number, s: Soldier | null, kind: Grenade): void {
    this.mode = 'flush';
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.pendingThrow = s;
    if (!s) return;
    this.throwerUid = s.e.uid;
    this.throwerAmmo = s.grenades + s.flashes;
    s.throwKind = kind;
    if (this.drill === 'flush') this.flushTargetAwayFromOpen(this.activePlatoonOrder, s.throwAt);
    else s.throwAt.copy(this.threat);
    this.grenadeReadyAt = now + GRENADE_COOLDOWN;
    this.stepUntil = now + THROW_PATIENCE;
    this.outpost.comms.say('flushing', s);
  }

  private stepThrow(now: number): StepResult {
    const s = this.pendingThrow;
    if (!s || s.e.uid !== this.throwerUid || s.squad !== this) return FAILED;
    // A cancelled wind-up or a casualty never earns a rush. Only the release spends a grenade.
    if (s.grenades + s.flashes >= this.throwerAmmo) return s.fighting && s.throwKind && now < this.stepUntil ? GOING : FAILED;
    if (this.drill !== 'flush') this.opening(OPENING_SECONDS);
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
    this.breachThrower = null;
    this.breachThrowerAmmo = 0;
    let ex: PrecomputedExit | null = null;
    if (o.overtimeActive && this.activePlatoonOrder?.task === 'clear') {
      ex = o.platoon.graph.exitFor(this.activePlatoonOrder.roomId, this.activePlatoonOrder.exitIndex);
      if (ex) {
        this.door = ex.door;
        this.doorInto = (this.threat.x - ex.door.x) * ex.door.dx + (this.threat.z - ex.door.z) * ex.door.dz >= 0 ? 1 : -1;
      }
    }
    if (!this.door && !this.findDoor()) return;
    const door = this.door!;
    const into = this.doorInto;
    const pRoom = o.overtimeActive ? o.platoon.graph.roomAt(o.w.player.position) : null;
    const guardRoom = pRoom !== null && pRoom.isIndoorRoom;
    this.stepUntil = now + (o.overtimeActive ? 10 : STACK_GATHER_SECONDS);
    let i = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      if (o.overtimeActive) s.silent = false;
      const side = i % 2 === 0 ? 1 : -1;
      const rank = Math.floor(i / 2);
      // Either side of the frame, on the near side, so nobody stands in the doorway.
      const back = (o.overtimeActive ? 3.4 : 1.4) + rank * 1.1;
      const across = door.w / 2 + 0.9;
      _anchor.set(door.x - door.dx * into * back - door.dz * side * across, s.e.position.y, door.z - door.dz * into * back + door.dx * side * across);
      if (o.w.ctx.world.nav.nearest(_anchor, 2.2, _anchor)) {
        if (guardRoom && this.isInsideRoomPadded(_anchor, pRoom!, 0.95)) {
          if (ex && !this.isInsideRoomPadded(ex.outsidePoint, pRoom!, 0.9)) {
            _anchor.copy(ex.outsidePoint);
          } else {
            _anchor.set(door.x - door.dx * into * (back + 1.6), s.e.position.y, door.z - door.dz * into * (back + 1.6));
            if (!o.w.ctx.world.nav.nearest(_anchor, 2.2, _anchor) || this.isInsideRoomPadded(_anchor, pRoom!, 0.95)) {
              i++;
              continue;
            }
          }
        }
        o.order(s, _anchor, null, 2, i * ORDER_STAGGER);
      }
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
      let closestDoorDist = Infinity;
      for (const s of this.members) {
        if (!s.fighting) continue;
        const dDoor = Math.hypot(s.e.position.x - door.x, s.e.position.z - door.z);
        if (dDoor < closestDoorDist) closestDoorDist = dDoor;
        const nearDoor = dDoor <= 8.5;
        if (o.overtimeActive) {
          if (nearDoor) ready++;
        } else if (s.task === 'hold' && !s.hasOrder) {
          ready++;
        }
      }
      const needReady = o.overtimeActive
        ? (closestDoorDist <= 7.5 ? 1 : Math.min(2, this.fighters()))
        : Math.min(3, this.fighters());
      if (ready < needReady && now < this.stepUntil) return GOING;
      // A door that is shut is opened first, by a man who runs at it.
      if (now < this.bargeUntil) return GOING;
      if (this.bargeUntil < this.drillAt && ready > 0 && o.scenes?.barge(this, door, this.doorInto)) {
        this.bargeUntil = now + 1.7;
        this.stepUntil = Math.max(this.stepUntil, now + 2.2);
        return GOING;
      }
      // Trained men do not go through a door with nothing going through it first.
      if (!o.overtimeActive && knows(this, 'prep') && !this.hasAnyGrenade()) {
        this.stackReadyAt = now + STACK_COOLDOWN;
        return FAILED;
      }
      if (o.overtimeActive) {
        if (closestDoorDist > 9.5) {
          // Timed out before reaching the doorway; abort cleanly instead of throwing from across the map.
          this.stackReadyAt = now + 4;
          return FAILED;
        }
        const goAt = this.activePlatoonOrder?.goAt ?? 0;
        if (goAt > 0 && now < goAt - STACK_FUSE_SECONDS) return GOING;
        this.breachBangThrown = this.bang(door);
        if (!this.breachBangThrown) {
          // Overtime never trickles dry through a doorway without a grenade/flash leading the entry.
          this.stackReadyAt = now + 6;
          return FAILED;
        }
        this.stage = 1;
        this.stepUntil = now + 1.1;
        return GOING;
      }
      this.bang(door);
      this.stage = 1;
      this.stepUntil = now + STACK_FUSE_SECONDS;
    } else if (this.stage === 1) {
      if (o.overtimeActive) {
        const th = this.breachThrower;
        const released = th !== null && (th.flashes + th.grenades) < this.breachThrowerAmmo;
        if (!released) {
          // Wait for throw windup to complete; if thrower died or cancelled before release, abort instead of breaching dry!
          if (th && th.fighting && th.throwKind !== null && now < this.stepUntil + 2.8) return GOING;
          this.stackReadyAt = now + 5;
          return FAILED;
        }
        if (now < this.stepUntil - 0.35) return GOING;
      } else if (now < this.stepUntil) {
        return GOING;
      }
      this.stage = 2;
      this.stepUntil = now + (o.overtimeActive ? 4.2 : STACK_ENTRY_SECONDS);
      this.opening(OPENING_SECONDS);
      let i = 0;
      if (o.overtimeActive) {
        // Pick the two fighting squadmates closest to the doorway so they clear the threshold while the flash/frag is fresh.
        const picked: Soldier[] = [];
        for (let k = 0; k < 2; k++) {
          let best: Soldier | null = null;
          let bestD = Infinity;
          for (const s of this.members) {
            if (!s.fighting || picked.includes(s)) continue;
            const d = Math.hypot(s.e.position.x - door.x, s.e.position.z - door.z);
            if (d < bestD) {
              bestD = d;
              best = s;
            }
          }
          if (best && bestD <= 11.5) picked.push(best);
        }
        for (const s of picked) {
          const side = i % 2 === 0 ? 1 : -1;
          const deep = 3.6 + (i >> 1) * 1.4;
          _anchor.set(door.x + door.dx * this.doorInto * deep - door.dz * side * 1.4, s.e.position.y, door.z + door.dz * this.doorInto * deep + door.dx * side * 1.4);
          if (o.w.ctx.world.nav.nearest(_anchor, 2.5, _anchor)) o.order(s, _anchor, null, 2, i * 0.08);
          i++;
        }
      } else {
        for (const s of this.members) {
          if (!s.fighting) continue;
          const side = i % 2 === 0 ? 1 : -1;
          const deep = 3.0 + (i >> 1) * 1.4;
          _anchor.set(door.x + door.dx * this.doorInto * deep - door.dz * side * 1.4, s.e.position.y, door.z + door.dz * this.doorInto * deep + door.dx * side * 1.4);
          if (o.w.ctx.world.nav.nearest(_anchor, 2.5, _anchor)) o.order(s, _anchor, null, 2, i * 0.35);
          i++;
        }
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
      let bestD = Infinity;
      for (const m of this.members) {
        if (m.fighting && !m.throwKind && m.e.maim.arms > 0 && (m.flashes > 0 || m.grenades > 0)) {
          const d = Math.hypot(m.e.position.x - door.x, m.e.position.z - door.z);
          if (d < bestD) {
            bestD = d;
            s = m;
          }
        }
      }
    }
    if (!s) return false;
    const kind: Grenade | null = s.flashes > 0 ? 'flash' : s.grenades > 0 ? 'frag' : null;
    if (!kind) return false;
    if (this.outpost.overtimeActive) {
      s.silent = false;
      s.route.clear();
      s.cancelOrder();
      s.task = 'hold';
      s.stage = 'peek';
      s.exposed = true;
    }
    this.breachThrower = s;
    this.breachThrowerAmmo = s.flashes + s.grenades;
    s.throwKind = kind;
    s.throwAt.set(door.x + door.dx * this.doorInto * 4, s.e.position.y + 0.3, door.z + door.dz * this.doorInto * 4);
    return true;
  }

  /**
   * How he stands while the squad waits by the door: the first man on either side with his gun up at it, the ones behind with a hand on
   * the man in front. `aim` is set to what he faces. Null when they are not waiting by one.
   */
  stackStance(s: Soldier, aim: THREE.Vector3): 'ready' | 'stackUp' | null {
    const { door } = this;
    if (this.drill !== 'breach' || !door || this.stage > 1 || s.role === 'shield') return null;
    const p = s.e.position;
    const mine = Math.hypot(p.x - door.x, p.z - door.z);
    if (mine > 6.5) return null;
    aim.set(door.x, p.y + 1.3, door.z);
    let ahead: Soldier | null = null;
    let least = 1.9;
    for (const m of this.members) {
      if (m === s || !m.fighting || m.task !== 'hold') continue;
      const q = m.e.position;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d >= least || Math.hypot(q.x - door.x, q.z - door.z) > mine - 0.35) continue;
      least = d;
      ahead = m;
    }
    if (!ahead) return 'ready';
    aim.set(ahead.e.position.x, p.y + 1.3, ahead.e.position.z);
    return 'stackUp';
  }

  /** Its rounds are going onto the threat right now, so that another squad can use them. */
  layingFire(now: number): boolean {
    return now < this.pinnedUntil && this.inContact && this.members.some(m => m.fighting && now - m.firedAt < 1.5);
  }

  /** Men are on their way round right now. */
  get flanking(): boolean {
    return this.drill === 'flank';
  }

  /** The door this squad is stacked on, if any. */
  get stackedOn(): Door | null {
    return this.drill === 'breach' ? this.door : null;
  }

  /** Set by an Elite team's own brain (elite/tac/): its grenade is in, or it has broken out close, and it may go in. */
  eliteEntry = false;

  /** True only after a breach squad has released its grenade and opened the entry phase (`stage === 2`). */
  get breachEntryOpen(): boolean {
    return this.eliteEntry || (this.drill === 'breach' && this.stage === 2);
  }

  // -------------------------------------------------------------------------------------------
  // Rush
  // -------------------------------------------------------------------------------------------

  private enterRush(now: number): void {
    const { outpost: o } = this;
    this.mode = 'rush';
    this.stepUntil = now + RUSH_SECONDS;
    this.movingTeam = 1;
    // Half of them, then the other half, so somebody is always shooting. All at once at the flamethrower.
    for (const m of this.members) m.rushAt = now > this.fireOrderUntil && m.team === 0 && this.fighters() > 2 ? now + 1.3 : 0;
    // A rush at the flamethrower has its own words (chatter/fire.ts), said when it was ordered.
    if (this.leader && now > this.fireOrderUntil) {
      o.comms.say('rushing', this.leader);
      o.nerve?.gesture(this.leader, 'handGo');
      o.moments?.refuse(this, now);
    }
  }

  private stepRush(now: number): StepResult {
    const { outpost: o } = this;
    if (o.overtimeActive && this.activePlatoonOrder?.task === 'clear') {
      this.openUntil = 0;
      return DONE;
    }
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
      if (!nav.nearest(_anchor, 5, _anchor)) continue;
      // From cover to cover, closing. Only a man with a shotgun or a shield, or nothing to get behind, stops in the open.
      const gap = Math.hypot(s.e.position.x - this.threat.x, s.e.position.z - this.threat.z);
      if (!close && now > this.fireOrderUntil) {
        const spot = this.seek(s, 7, stand * 0.45, stand + 5, NaN, true);
        if (spot && spot !== s.spot && Math.hypot(spot.position.x - this.threat.x, spot.position.z - this.threat.z) < gap - 1.5 && this.withinReach(s, spot.position)) {
          this.send(s, spot, 2, i++ * 0.15);
          s.rushAt = now + 2.6;
          continue;
        }
        if (s.spot && s.canShoot && gap < stand + 6) continue;
      }
      o.order(s, _anchor, null, 2, i++ * 0.15);
    }
    return GOING;
  }

  /** A rush is over once there is nobody left who has to get closer. */
  private anyoneInTheOpen(): boolean {
    const now = this.outpost.w.now;
    if (now - this.drillAt < 1) return true;
    for (const s of this.members) {
      if (s.fighting && (s.task === 'move' || s.hasOrder || s.e.position.distanceToSquared(this.threat) > (RUSH_STAND + 3) ** 2)) return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // Stand-off (anti-air / anti-armor dispersion)
  // -------------------------------------------------------------------------------------------

  private enterStandOff(now: number): void {
    const { outpost: o } = this;
    const p = o.w.player;
    if (!p.airborne && !p.heavyArmor) return;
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
    else if (o.routes.find(_c, this.threat, this.axis)) {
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
        closest < (playerStillInRoom ? 9 : 17) ||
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
      if (closest < Infinity) o.radio(this.threat, true, this);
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

  /**
   * Out, together, to ground somebody has actually looked at: a real way there, a good distance off, out of his sight. The man nearest
   * him goes first, past the others, who shoot until it is their turn. With no such ground nobody shouts anything, and they stay.
   */
  private enterRetreat(now: number): void {
    this.mode = 'fallback';
    this.door = null;
    this.peelers.length = 0;
    this.peelAt = now + 0.35;
    this.pull.pass = 0;
    this.pull.next = -1;
    this.lookBack(now);
  }

  /** A couple of ways out looked at each time it thinks, until one is good. They are on their way the moment there is one. */
  private lookBack(now: number): void {
    const { outpost: o } = this;
    let lead = this.leader?.fighting ? this.leader : null;
    for (const m of this.members) if (!lead && m.fighting) lead = m;
    const way = lead ? o.pullBackGround(lead, this.threat, this.rally, this.pull) : false;
    this.looking = way === null;
    this.canPull = way !== false;
    if (this.looking) this.thinkAt = Math.min(this.thinkAt, now + 0.05);
    if (!lead || !way) return;
    this.peelAt = now + 0.35;
    for (const s of this.members) if (s.fighting) this.peelers.push(s);
    const t = this.threat;
    this.peelers.sort((a, b) => a.e.position.distanceToSquared(t) - b.e.position.distanceToSquared(t));
    this.stage = this.peelers.length;
    this.stepUntil = now + PULL_SECONDS;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    o.comms.say(this.stage > 1 && (this.fightLosses > 0 || this.feinting) ? 'pullBack' : 'fallback', lead);
    o.nerve?.gesture(lead, 'beckon', now);
    this.screen(lead, now);
  }

  /** Something between them and him while they go: whoever has a hand free throws it. */
  private screen(lead: Soldier, now: number): void {
    const { outpost: o } = this;
    const smoke = o.commander?.smoke;
    if (!smoke || now - this.smokeAt < 22 || this.grade === 'conscript' || Math.random() > (knows(this, 'prep') ? 0.75 : 0.35)) return;
    const d = lead.e.position.distanceTo(this.threat);
    if (d < 9 || d > 45) return;
    const by = this.members.find(m => m.fighting && !m.throwKind && m.e.maim.arms > 0 && m.task === 'hold' && !m.e.attack) ?? null;
    if (!by) return;
    this.smokeAt = now;
    _p.lerpVectors(by.e.position, this.threat, Math.min(0.45, 6.5 / d));
    if (!o.w.ctx.world.nav.nearest(_p, 4, _p)) return;
    by.e.char.anim.play('throw', 1);
    o.w.ctx.audio.play('grenade_throw', { position: by.e.center, volume: 0.7 });
    const at = _p.clone();
    o.comms.after(0.7, () => smoke.pop(at));
  }

  private stepRetreat(now: number): StepResult {
    const { outpost: o } = this;
    if (this.looking) {
      this.lookBack(now);
      if (this.looking) return GOING;
    }
    if (!this.canPull) {
      this.fallbackReadyAt = now + 9;
      return FAILED;
    }
    // Whoever has not gone yet keeps his head down: this is the difference between a withdrawal and a rout.
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.thinkAt = Math.min(this.thinkAt, now + 0.2);
    const peel = knows(this, 'peel') || o.overtimeActive;
    while (this.peelers.length > 0 && now >= this.peelAt) {
      const s = this.peelers.shift()!;
      if (!s.fighting || s.squad !== this || o.nerve?.busy(s)) continue;
      _anchor.copy(this.rally);
      const spot = s.role === 'shield' ? null : this.seek(s, 9, 0, 90, NaN, false);
      // The last man out of a feint makes sure he is seen going.
      if (this.feinting && this.peelers.length === 0 && s.spot && s.task === 'hold') {
        o.comms.say('baitRun', s, null, { noQueue: true });
        s.nextPeekAt = now;
      }
      s.cancelOrder();
      // On his way past, a hand on the shoulder of the man who goes after him.
      const mate = peel && !this.feinting ? this.peelers.find(m => m.fighting && m.task === 'hold' && m.e.position.distanceToSquared(s.e.position) < 9) : undefined;
      const tap = mate !== undefined && !s.sees && (o.nerve?.gesture(s, 'tapOut', now) ?? false);
      if (tap) s.attention.attend('voice', mate.e.center, now);
      const wait = tap ? 0.4 : 0;
      // A man on his way to a casualty turns round; one with his hands on him already brings him along as best he can.
      const urgent = s.patient && s.aidStage === 'reach' ? 2 : 1;
      if (spot) this.send(s, spot, 2, wait, urgent, 6);
      else o.order(s, this.rally, null, 2, wait, urgent, 6);
      this.peelAt = now + (peel ? PEEL_GAP : ROUT_GAP);
      const next = this.peelers[0];
      if (peel && next && next.fighting) {
        o.comms.say(this.peelers.length % 2 ? 'peelGo' : 'peelMove', this.peelers.length % 2 ? next : s, null, { noQueue: true });
        if (s.e.position.distanceToSquared(next.e.position) < 9) next.attention.attend('voice', s.e.center, now);
      }
      for (const m of this.peelers) {
        if (!m.fighting || m.task !== 'hold' || m.e.pressure > m.rankDef.pinnedAt) continue;
        m.nextPeekAt = Math.min(m.nextPeekAt, now + 0.1);
        if (m.stage === 'peek') m.peekUntil = Math.max(m.peekUntil, this.peelAt + 0.3);
      }
    }
    if (this.peelers.length > 0 && now < this.stepUntil) return GOING;
    let out = 0;
    let left = 0;
    for (const s of this.members) {
      if (!s.fighting || s.patient || o.nerve?.busy(s)) continue;
      left++;
      if (s.e.position.distanceToSquared(this.rally) < RALLIED * RALLIED) out++;
    }
    if (out < left && now < this.stepUntil && this.teamBusy()) return GOING;
    this.safe = true;
    return DONE;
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
      if (s.spot && s.e.position.distanceToSquared(this.rally) < 36) continue;
      const spot = this.seek(s, 7, 0, 80, NaN, false);
      if (spot && spot !== s.spot && (!o.overtimeActive || this.overtimeSpotAllowed(spot))) this.send(s, spot, 1, i++ * ORDER_STAGGER);
    }
    o.comms.say('regroup', lead);
    o.nerve?.gesture(lead, 'handStop', now, 0.4);
  }

  private stepRegroup(now: number): StepResult {
    const { outpost: o } = this;
    let scattered = 0;
    for (const s of this.members) {
      if (s.fighting && s.e.position.distanceToSquared(this.rally) > REGROUP_RADIUS * REGROUP_RADIUS) scattered++;
    }
    if ((scattered > 0 || now - this.drillAt < 2.8) && now < this.stepUntil && !(this.inContact && now - this.drillAt > 1)) return GOING;
    for (const s of this.members) {
      if (!s.fighting) continue;
      if (o.nerve) o.nerve.steady(s, REGROUP_NERVE, 8, now);
      else s.morale += REGROUP_NERVE;
      if (s !== this.leader && s.task === 'hold' && !s.sees) o.nerve?.gesture(s, 'nod', now, rand(0.4, 1.2));
    }
    this.fallbackReadyAt = now + FALLBACK_REST;
    this.formed = true;
    this.sector = NaN;
    // Not the same way again. He says which way that was.
    const { lesson } = this.book;
    this.book.lesson = null;
    this.flankSide = this.flankSide === 1 ? -1 : 1;
    if (lesson && this.leader?.fighting && knows(this, 'learn')) {
      o.comms.say('badGround', this.leader, null, { flags: { door: lesson === 'breach' || lesson === 'rush', side: lesson === 'flank' || lesson === 'cutOff' } });
      o.nerve?.gesture(this.leader, 'handGo', now, 0.2);
    }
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
    if (!this.outpost.overtimeActive) return true;
    const ord = this.activePlatoonOrder;
    const stayOutside = ord ? ord.stayOutside : !this.breachEntryOpen;
    if (!stayOutside) return true;
    const pRoom = this.outpost.platoon.graph.roomAt(this.outpost.w.player.position);
    if (!pRoom || !pRoom.isIndoorRoom) return true;
    return !this.isInsideRoomPadded(spot.position, pRoom, 0.9);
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
    const o = this.outpost;
    const isWall = o.platoon.habits.has('wallShooting');
    const throttleFrontal = o.overtimeActive && o.platoon.hasMultiSquad && !o.platoon.habits.has('swordRush') && !isWall;
    const playerPos = o.w.player.position;
    const playerFwd = o.w.player.forward;
    let someoneAlreadyFiring = false;
    for (let i = 0; i < o.soldiers.length; i++) {
      const m = o.soldiers[i]!;
      if (m.fighting && (m.squad !== this || m.team !== movingTeam) && now - m.firedAt <= 1.6) {
        someoneAlreadyFiring = true;
        break;
      }
    }
    let frontalPeekers = 0;
    for (const s of this.members) {
      if (!s.fighting || s.team === movingTeam || s.task !== 'hold') continue;
      if (throttleFrontal) {
        const dx = s.e.position.x - playerPos.x;
        const dz = s.e.position.z - playerPos.z;
        const dXZ = Math.hypot(dx, dz);
        const lookDot = dXZ > 1.0 ? (dx * playerFwd.x + dz * playerFwd.z) / dXZ : 1;
        if (lookDot >= 0.28) {
          if (someoneAlreadyFiring && (o.platoon.hasActiveFlanker || o.platoon.hasFlankingShooter || this.activePlatoonOrder?.task !== 'fix')) {
            continue;
          }
          if (frontalPeekers >= 1) continue;
          frontalPeekers++;
          s.silent = false;
          s.suppressing = true;
          s.alertUntil = Math.max(s.alertUntil, now + 2.0);
          s.stage = 'peek';
          s.exposed = true;
          s.peekUntil = Math.max(s.peekUntil, now + 1.1);
          continue;
        }
      }
      s.silent = false;
      s.suppressing = true;
      s.alertUntil = Math.max(s.alertUntil, now + 4);
      s.stage = 'peek';
      s.exposed = true;
      s.peekUntil = Math.max(s.peekUntil, now + 3.0);
    }
  }

  /**
   * Moves one soldier toward `dest` in a covered bound (`<= 8.5 m`, `< 2.0 s`, well under `TACTICS.rushMax = 5 s`),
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
    const avoidThin = o.platoon.habits.has('wallShooting');
    const isSword = o.platoon.habits.has('swordRush');
    const isFlamer = o.platoon.habits.has('flamethrower');
    const flamerMin = isFlamer && this.activePlatoonOrder !== null && this.activePlatoonOrder.exitIndex >= 0 ? 12.6 : 17.5;
    const distToDest = s.e.position.distanceTo(dest);
    if (distToDest < 2.2 && s.spot) return false;

    // Let a soldier already sprinting to a valid cover spot finish landing rather than chaining moves in the open.
    if (
      s.task === 'move' &&
      s.spot !== null &&
      s.e.position.distanceTo(s.spot.position) <= 14.0 &&
      (!avoidThin || !o.cover.isSpotExposedToWallShot(o.w.player.eye, s.spot)) &&
      (!isFlamer || s.spot.position.distanceTo(playerPos) >= flamerMin)
    ) {
      return false;
    }

    const pRoom = stayOutside ? o.platoon.graph.roomAt(playerPos) : null;
    const blockInside = stayOutside && pRoom !== null && pRoom.isIndoorRoom;
    const alreadyInside = blockInside && this.isInsideRoomPadded(s.e.position, pRoom!, 0.35);

    const isDoorCordon = this.drill === 'block' || this.drill === 'setAmbush';
    const MAX_HOP = isDoorCordon ? 13.5 : 8.5;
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
      if (this.isInsideRoomPadded(_otStep, pRoom!, 0.95) || this.segmentCrossesRoom(s.e.position, _otStep, pRoom!, 0.85)) {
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
      const searchR = isSword ? 3.2 : 12.0;
      const nearDist = isFlamer ? flamerMin : Math.max(s.def.near * 0.55, 4.5);
      let spot = this.seek(s, searchR, nearDist, Math.max(s.def.far, 46), bearing, false);
      if (spot && blockInside && !alreadyInside && this.isInsideRoomPadded(spot.position, pRoom!, 0.9)) {
        spot = null;
      }
      if (spot && isSword && spot.position.distanceTo(_otStep) > 3.2) {
        spot = null;
      }
      if (spot && spot !== s.spot) {
        this.send(s, spot, urgency, finalDelay);
        return true;
      }
      // Fallback: grab any nearby cover spot within 18 m rather than falling back to holding in the open.
      if (distToPlayer <= 42 && !isSword) {
        _anchor.copy(s.e.position).lerp(_otStep, 0.5);
        const nearSpot = this.seek(s, 18.0, isFlamer ? flamerMin : 2.5, Math.max(s.def.far, 46), bearing, false);
        if (
          nearSpot &&
          nearSpot !== s.spot &&
          (!blockInside || alreadyInside || !this.isInsideRoomPadded(nearSpot.position, pRoom!, 0.9))
        ) {
          this.send(s, nearSpot, urgency, finalDelay);
          return true;
        }
        // Already in cover within 42 m and no safe cover hop available: hold cover instead of standing open
        // (unless closing on an assigned exit cordon).
        if (s.spot && (!isDoorCordon || distToDest <= 6.0)) return false;
      }
    }

    if (blockInside && !alreadyInside && (this.isInsideRoomPadded(_otStep, pRoom!, 0.95) || this.segmentCrossesRoom(s.e.position, _otStep, pRoom!, 0.85))) {
      return false;
    }
    if (nav.nearest(_otStep, 4, _otStep)) {
      if (blockInside && !alreadyInside && this.isInsideRoomPadded(_otStep, pRoom!, 0.95)) return false;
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
   *  - Flamethrower: immediate back-off whenever inside keepout (13.8 m indoor exit watch, 17.5 m outdoors)
   *  - Wall-shooting: pull all soldiers outside 36.6 m wall-bang range onto verified non-thin CoverSpots (36.8-40.2 m preferred)
   *  - Cover time: snap un-covered holds, off-spot drifts, and long open sprints immediately to real cover
   *  - Flank vs frontal fire discipline: unseen flankers (`lookDot < 0.28`) sustain fire while frontal men stay low
   *  - Periodic cover shift after 3 bursts (short hops <= 4.8 m, throttled >= 9 s)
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

    const hasFlanker = !isSword && (o.platoon.hasActiveFlanker || o.platoon.hasFlankingShooter);
    const hasMultiSquad = o.platoon.hasMultiSquad;
    const isIndoorFlamerWatch =
      isFlamer && this.activePlatoonOrder !== null && this.activePlatoonOrder.exitIndex >= 0;
    const flamerKeep = isIndoorFlamerWatch ? 13.0 : 18.8;
    const flamerSpotMin = isIndoorFlamerWatch ? 13.2 : 19.5;

    for (const s of this.members) {
      if (!s.fighting || s.role === 'shield') continue;
      const dist = s.e.position.distanceTo(playerPos);

      // 1. Flamethrower keepout: sprint back immediately whenever inside keepout
      if (isFlamer && dist < flamerKeep && !s.hasOrder && (s.task === 'hold' || now - s.orderAt >= 0.55)) {
        const away = Math.atan2(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z);
        const retreatR = isIndoorFlamerWatch ? 15.5 : 26.0;
        _anchor.set(playerPos.x + Math.sin(away) * retreatR, s.e.position.y, playerPos.z + Math.cos(away) * retreatR);
        if (o.w.ctx.world.nav.nearest(_anchor, 8, _anchor)) {
          const spot = this.seek(s, 12, flamerSpotMin, 44, away, false, playerPos);
          if (spot && spot !== s.spot && spot.position.distanceTo(playerPos) >= flamerKeep && this.overtimeSpotAllowed(spot)) {
            this.send(s, spot, 2, 0);
          } else {
            o.order(s, _anchor, null, 2, 0);
          }
        }
        continue;
      }

      // 2. Wall-shooting: keep verified safe cover anchored; move CoverSpot-to-CoverSpot under covering fire and shoot back!
      if (avoidThin) {
        if (s.pendingSpot && o.cover.isSpotExposedToWallShot(playerEye, s.pendingSpot)) {
          s.cancelOrder();
        }
        const spotExposed = s.spot !== null && o.cover.isSpotExposedToWallShot(playerEye, s.spot);
        if (spotExposed && s.spot) {
          if (s.spot.claimedBy === s.e.uid) s.spot.claimedBy = 0;
          s.spot = null;
        }
        if (s.hasOrder) continue;
        const distXZ = Math.hypot(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z);
        const bodyExposed = distXZ < 36.6 && o.cover.isPosExposedToWallShot(playerEye, s.e.position);
        const atSafeSpot = s.spot !== null && !spotExposed && s.e.position.distanceTo(s.spot.position) <= 2.4;
        const movingToSafeSpot = s.task === 'move' && s.spot !== null && !spotExposed;
        const noSpot =
          !s.spot &&
          distXZ <= 44 &&
          (s.task === 'hold' || (s.outOfCoverSince >= 0 && now - s.outOfCoverSince >= 0.45));
        const needMove = spotExposed || (!atSafeSpot && !movingToSafeSpot && bodyExposed) || noSpot;
        if (needMove && (spotExposed || s.task === 'hold' || now - s.orderAt >= 1.8)) {
          const pRoom = o.platoon.graph.roomAt(playerPos);
          const excludeBounds = pRoom && pRoom.isIndoorRoom ? pRoom.bounds : null;
          const safeSpot = o.cover.pickSafeFromWallShot(
            playerEye,
            playerPos,
            s.e.position,
            s.e.uid,
            72,
            _reading,
            excludeBounds,
          );
          if (safeSpot && safeSpot !== s.spot && this.overtimeSpotAllowed(safeSpot)) {
            let delay = 0;
            if (dist <= 52 && !this.hasCoveringFire(s, now)) {
              this.forceCoveringTeam(s.team, now);
              delay = 0.55;
            }
            this.send(s, safeSpot, 2, delay);
            continue;
          }
        }
        // If sprinting > 2.4 s toward a distant wallshoot safe spot while inside 40 m, duck into a nearby non-thin CoverSpot to reset coverTime!
        if (
          distXZ <= 40 &&
          s.task === 'move' &&
          s.outOfCoverSince >= 0 &&
          now - s.outOfCoverSince >= 2.4 &&
          (!s.spot || s.e.position.distanceTo(s.spot.position) > 6.5)
        ) {
          _anchor.copy(s.e.position);
          const hop = this.seek(s, 11, 8.0, 56, NaN, false, playerPos);
          if (hop && !o.cover.isSpotExposedToWallShot(playerEye, hop) && this.overtimeSpotAllowed(hop)) {
            this.send(s, hop, 2, 0);
            continue;
          }
        }
        if (atSafeSpot && (s.canShoot || s.sees) && s.task === 'hold') {
          s.alertUntil = Math.max(s.alertUntil, now + 4.5);
          s.stage = 'peek';
          s.exposed = true;
          s.peekUntil = Math.max(s.peekUntil, now + 4.5);
        }
      }

      // 3. Cover time discipline within 42 m: snap un-covered holds and long sprints (> 2.2 s) into real cover inside 5 s rushMax
      if (dist <= 42 && this.drill !== 'breach' && !isSword && !avoidThin) {
        const driftedOffSpot = s.spot !== null && s.e.position.distanceTo(s.spot.position) > 1.75;
        const exposedHold = s.task === 'hold' && !s.hasOrder && (!s.spot || driftedOffSpot);
        const longOpenSprint =
          s.outOfCoverSince >= 0 &&
          ((s.spot === null && now - s.outOfCoverSince >= 0.45) ||
            (s.spot !== null && now - s.outOfCoverSince >= 2.2 && s.e.position.distanceTo(s.spot.position) > 4.5));
        if (exposedHold || longOpenSprint) {
          _anchor.copy(s.e.position);
          const spot = this.seek(s, 12, isFlamer ? flamerSpotMin : 2.0, Math.max(s.def.far, 46), NaN, false);
          if (spot && (!isFlamer || spot.position.distanceTo(playerPos) >= flamerKeep) && this.overtimeSpotAllowed(spot)) {
            this.send(s, spot, 2, 0);
            continue;
          }
        }
      }

      // 4. Flank vs frontal fire discipline: unseen flankers fire sustained bursts; frontal men stay low while flankers work
      if (s.sees && dist <= 50 && s.task === 'hold' && !s.silent && this.drill !== 'breach' && this.drill !== 'lieInWait') {
        const dx = s.e.position.x - playerPos.x;
        const dz = s.e.position.z - playerPos.z;
        const dXZ = Math.hypot(dx, dz);
        if (dXZ > 1.5) {
          const lookDot = (dx * playerFwd.x + dz * playerFwd.z) / dXZ;
          const isDesignatedPinner = this.activePlatoonOrder?.task === 'fix' && s.seat === 1;
          const isCoveringNow = s.suppressing && now < this.coverFireUntil;
          const frontCutoff = hasFlanker ? 0.22 : 0.28;
          if (lookDot < frontCutoff && (s.canShoot || s.sees)) {
            s.alertUntil = Math.max(s.alertUntil, now + 5.0);
            s.stage = 'peek';
            s.exposed = true;
            s.peekUntil = Math.max(s.peekUntil, now + 5.0);
          } else if (
            lookDot >= frontCutoff &&
            !isSword &&
            !avoidThin &&
            !isCoveringNow &&
            s.spot &&
            (hasFlanker || (hasMultiSquad && dXZ > 5.5 && !isDesignatedPinner))
          ) {
            s.stage = 'hide';
            s.exposed = false;
            s.nextPeekAt = Math.max(s.nextPeekAt, now + 4.5);
          }
        }
      }

      // 5. Periodic short cover shift after 3 bursts (throttled >= 9 s so men stay anchored in cover >= 85% of time)
      if (
        s.spot &&
        s.burstsAtSpot >= TACTICS.burstsPerSpot + 1 &&
        s.task === 'hold' &&
        !s.hasOrder &&
        now - s.orderAt >= 9.0 &&
        this.drill !== 'breach' &&
        this.drill !== 'lieInWait' &&
        !s.silent &&
        !isSword &&
        !avoidThin &&
        !(this.activePlatoonOrder?.place && now - this.activePlatoonOrder.issuedAt < 14)
      ) {
        s.burstsAtSpot = 0;
        const side = s.seat % 2 === 0 ? 1 : -1;
        const b = Math.atan2(s.e.position.x - playerPos.x, s.e.position.z - playerPos.z) + side * 0.22;
        const r = Math.max(isFlamer ? 14.5 : 10, Math.min(28, dist));
        _anchor.set(playerPos.x + Math.sin(b) * r, s.e.position.y, playerPos.z + Math.cos(b) * r);
        if (o.w.ctx.world.nav.nearest(_anchor, 4, _anchor)) {
          const spot = this.seek(s, 4.8, isFlamer ? flamerSpotMin : Math.max(s.def.near * 0.7, 7), s.def.far, NaN, true);
          if (
            spot &&
            spot !== s.spot &&
            spot.position.distanceTo(s.e.position) <= 4.8 &&
            (!isFlamer || spot.position.distanceTo(playerPos) >= flamerKeep) &&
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
   * Sword counter (Platoon Firing Line + Melee Pair Lock):
   *  - Unengaged squads (`> 14 m` from the sword) converge onto ONE sticky cover-anchored platoon firing line
   *    (`o.platoon.swordRally`), building an 8-12 man volley ball (`swordLoneKills <= 25%`, `swordKillDrop >= 30%`,
   *    high `coverTime`).
   *  - Soldiers already inside `<= 14 m` with `>= 1` buddy within `4.4 m` lock in place and pour uninterrupted volley
   *    fire (never turning their backs to create a conga line); any lone soldier (`buddiesNear === 0`) sprints straight
   *    to the nearest fighting ally.
   */
  private overtimeSwordDiscipline(now: number): void {
    const { outpost: o } = this;
    const nav = o.w.ctx.world.nav;
    const playerPos = o.w.player.position;
    const myCount = this.fighters();
    if (myCount === 0) return;

    const pRoom = o.platoon.graph.roomAt(playerPos);
    const guardRoom = pRoom !== null && pRoom.isIndoorRoom;
    const all = o.soldiers;

    // Determine shared platoon rally point (fallback to our densest local fighter if rally not yet initialized).
    const hasPlatoonRally =
      o.platoon.swordRally.lengthSq() > 0.01 &&
      (!guardRoom || !this.isInsideRoomPadded(o.platoon.swordRally, pRoom!, 0.95));
    let localAnchor: Soldier | null = null;
    if (!hasPlatoonRally) {
      let bestLocal = -Infinity;
      for (const a of this.members) {
        if (!a.fighting) continue;
        if (guardRoom && this.isInsideRoomPadded(a.e.position, pRoom!, 0.95)) continue;
        let sc = a.spot ? 5.0 : 0;
        for (const b of this.members) {
          if (b === a || !b.fighting) continue;
          if (a.e.position.distanceToSquared(b.e.position) <= 16.0) sc += 3.0;
        }
        if (sc > bestLocal) {
          bestLocal = sc;
          localAnchor = a;
        }
      }
    }
    const rallyPos = hasPlatoonRally
      ? o.platoon.swordRally
      : localAnchor
        ? (localAnchor.spot ? localAnchor.spot.position : localAnchor.e.position)
        : null;

    let slotIdx = 0;
    for (const s of this.members) {
      if (!s.fighting) continue;
      s.silent = false;
      const distToPlayer = s.e.position.distanceTo(playerPos);

      // Count nearby fighting buddies (<= 4.5 m, safely inside TACTICS.swordPairWithin = 6.0 m)
      let nearestBuddy: Soldier | null = null;
      let buddyDist = Infinity;
      let buddiesNear = 0;
      for (let i = 0; i < all.length; i++) {
        const m = all[i]!;
        if (!m.fighting || m === s) continue;
        const d = s.e.position.distanceTo(m.e.position);
        if (d <= 4.5) buddiesNear++;
        if (d < buddyDist) {
          buddyDist = d;
          nearestBuddy = m;
        }
      }

      const pickTightSpot = (center: THREE.Vector3, radius: number, preferShot: boolean): CoverSpot | null => {
        if (s.role === 'shield') return null;
        _anchor.copy(center);
        const q = this.queryFor(s, radius, 2.5, 56, playerPos);
        q.spacing = 0.9;
        if (preferShot) {
          q.needShot = true;
          const spShot = o.cover.pick(q, _reading);
          if (spShot && spShot.position.distanceTo(center) <= radius && this.overtimeSpotAllowed(spShot)) return spShot;
        }
        q.needShot = false;
        const sp = o.cover.pick(q, _reading);
        return sp && sp.position.distanceTo(center) <= radius && this.overtimeSpotAllowed(sp) ? sp : null;
      };

      const sAlreadyIn = guardRoom && this.isInsideRoomPadded(s.e.position, pRoom!, 0.95);

      // Case A: Sword is close (<= 16 m) — paired fighters lock in place & volley fire; lone fighter sprints directly to buddy!
      if (distToPlayer <= 16.0) {
        if (buddiesNear >= 1) {
          if (s.task === 'move' && (!s.spot || s.spot.position.distanceTo(s.e.position) > 2.6)) {
            s.route.clear();
            s.cancelOrder();
            s.leaveCover();
            s.task = 'hold';
          }
          s.alertUntil = Math.max(s.alertUntil, now + 5.0);
          s.stage = 'peek';
          s.exposed = true;
          s.peekUntil = Math.max(s.peekUntil, now + 4.5);
          if (!s.spot && !s.hasOrder && buddiesNear >= 2 && distToPlayer > 6.0) {
            const spot = pickTightSpot(s.e.position, 2.5, true);
            if (spot && nearestBuddy && spot.position.distanceTo(nearestBuddy.e.position) <= 4.4) {
              this.send(s, spot, 2, 0);
            }
          }
          slotIdx++;
          continue;
        }
        if (nearestBuddy && (s.task === 'hold' || now - s.orderAt >= 0.25)) {
          const bp = nearestBuddy.e.position;
          const angle = (slotIdx * 2.1) % (Math.PI * 2);
          _anchor.set(bp.x + Math.sin(angle) * 0.4, bp.y, bp.z + Math.cos(angle) * 0.4);
          if (nav.nearest(_anchor, 2.5, _anchor)) {
            if (!guardRoom || sAlreadyIn || !this.isInsideRoomPadded(_anchor, pRoom!, 0.95)) {
              o.order(s, _anchor, null, 2, 0);
            }
          }
        }
        slotIdx++;
        continue;
      }

      // Case B: Outside immediate melee (> 16 m) — converge into ONE tight platoon cover firing ball!
      const buddySafer = nearestBuddy !== null && nearestBuddy.e.position.distanceTo(playerPos) >= distToPlayer - 2.0;
      const regroupToBuddy = myCount >= 2 && buddiesNear === 0 && buddySafer && buddyDist > 4.6 && buddyDist <= 14.0;
      const targetPos = regroupToBuddy ? nearestBuddy!.e.position : (rallyPos ?? nearestBuddy?.e.position ?? null);
      if (!targetPos) {
        slotIdx++;
        continue;
      }
      const distToRally = s.e.position.distanceTo(targetPos);
      if (!regroupToBuddy && distToRally <= 5.4 && (buddiesNear >= 1 || myCount === 1)) {
        if (s.task === 'move' && (!s.spot || s.spot.position.distanceTo(targetPos) > 5.4)) {
          s.route.clear();
          s.cancelOrder();
          s.leaveCover();
          s.task = 'hold';
        }
        if (distToPlayer < 55) {
          s.alertUntil = Math.max(s.alertUntil, now + 5.0);
          s.stage = 'peek';
          s.exposed = true;
          s.peekUntil = Math.max(s.peekUntil, now + 4.5);
        }
        if (!s.spot && !s.hasOrder) {
          const spot = pickTightSpot(targetPos, 3.8, true) ?? pickTightSpot(targetPos, 5.4, false);
          if (spot) this.send(s, spot, 2, 0);
        }
        slotIdx++;
        continue;
      }

      if (s.task === 'hold' || now - s.orderAt >= (regroupToBuddy ? 0.4 : 0.9)) {
        const spot = regroupToBuddy
          ? pickTightSpot(targetPos, 3.2, false)
          : (pickTightSpot(targetPos, 3.8, true) ?? pickTightSpot(targetPos, 5.4, false));
        if (spot && spot !== s.spot) {
          this.send(s, spot, 2, 0);
        } else {
          const angle = (slotIdx * 2.1) % (Math.PI * 2);
          _anchor.set(targetPos.x + Math.sin(angle) * 0.75, targetPos.y, targetPos.z + Math.cos(angle) * 0.75);
          if (nav.nearest(_anchor, 3.0, _anchor)) {
            if (!guardRoom || sAlreadyIn || !this.isInsideRoomPadded(_anchor, pRoom!, 0.95)) {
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

  // --- Drill: block (hold 1-3 exits shut from precomputed outside cover spots; flush away from open exit on `push`) ---

  private enterBlock(now: number): void {
    this.mode = 'engage';
    this.coverFireUntil = now + COVER_FIRE_SECONDS;
    this.stepUntil = now + 2.0;
    this.stage = 0;
    this.assignBlockPositions(now);
  }

  private assignBlockPositions(now: number): void {
    const { outpost: o } = this;
    const ord = this.activePlatoonOrder;
    if (!ord) return;
    const ex1 = o.platoon.graph.exitFor(ord.roomId, ord.exitIndex);
    const ex2 = ord.exitIndex2 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex2) : null;
    const ex3 = ord.exitIndex3 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex3) : null;
    const exCount = (ex1 ? 1 : 0) + (ex2 ? 1 : 0) + (ex3 ? 1 : 0);
    const playerPos = o.w.player.position;
    const playerEye = o.w.player.eye;
    const avoidThin = o.platoon.habits.has('wallShooting');
    const isSword = o.platoon.habits.has('swordRush');
    const isFlamer = o.platoon.habits.has('flamethrower');

    if (ex1) {
      this.watch.set(ex1.door.x, ex1.outsidePoint.y + 1.0, ex1.door.z);
    }

    // Move full squad while closing or covering multiple exits so all exits shut well inside 25 s.
    this.centroid(_c);
    const distToDoor = ex1 ? Math.hypot(_c.x - ex1.door.x, _c.z - ex1.door.z) : 0;
    const nearPlayer = _c.distanceTo(playerPos) <= 52;
    const moveTeam: -1 | 0 | 1 =
      nearPlayer && !isSword && exCount <= 1 && distToDoor <= 6.5
        ? (this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0)
        : -1;
    if (moveTeam !== -1) this.forceCoveringTeam(moveTeam, now);

    let moved = 0;
    let aliveIdx = 0;
    for (const s of this.members) {
      if (!s.fighting || this.holdsHeight(s)) continue;
      const myIdx = aliveIdx++;
      if (moveTeam >= 0 && s.team !== moveTeam) continue;

      let ex = ex1;
      if (exCount === 2) {
        ex = myIdx % 2 === 1 ? (ex2 ?? ex1) : ex1;
      } else if (exCount >= 3) {
        const slot = myIdx % 3;
        ex = slot === 0 ? ex1 : slot === 1 ? ex2 : ex3;
      }
      let chosen: CoverSpot | null = null;
      if (ex && ex.blockSpots.length > 0) {
        if (isFlamer) {
          // Against flamer, pick the FARTHEST LOS-verified blockSpot (<= 15.5 m from door, >= 12.15 m from flamer)!
          for (let i = ex.blockSpots.length - 1; i >= 0; i--) {
            const sp = ex.blockSpots[i]!;
            if (sp.claimedBy !== 0 && sp.claimedBy !== s.e.uid) continue;
            if (sp.position.distanceTo(playerPos) < 12.15) continue;
            if (!this.overtimeSpotAllowed(sp)) continue;
            chosen = sp;
            break;
          }
        } else {
          let closeFallback: CoverSpot | null = null;
          for (let i = 0; i < ex.blockSpots.length; i++) {
            const sp = ex.blockSpots[i]!;
            if (sp.claimedBy !== 0 && sp.claimedBy !== s.e.uid) continue;
            if (avoidThin && o.cover.isSpotExposedToWallShot(playerEye, sp)) continue;
            if (!this.overtimeSpotAllowed(sp)) continue;
            const dDoor = Math.hypot(sp.position.x - ex.door.x, sp.position.z - ex.door.z);
            if (dDoor >= 3.2) {
              chosen = sp;
              break;
            }
            if (!closeFallback) closeFallback = sp;
          }
          if (!chosen) chosen = closeFallback;
        }
      }
      if (!chosen && ex && s.role !== 'shield') {
        if (isFlamer) {
          _anchor.copy(ord.anchor);
          const fallbackSpot = this.seek(s, 11.0, 12.15, 46, NaN, false, playerPos);
          if (
            fallbackSpot &&
            fallbackSpot.position.distanceTo(playerPos) >= 12.15 &&
            this.overtimeSpotAllowed(fallbackSpot)
          ) {
            chosen = fallbackSpot;
          }
        } else {
          // Only accept a fallback CoverSpot within 2.95 m of the doorway (guaranteed to block the exit!);
          // otherwise hold `ex.outsidePoint` directly so blockers never stall behind a wall 8 m away.
          _anchor.copy(ex.outsidePoint);
          const q = this.queryFor(s, 2.95, 2.0, 46, playerPos);
          q.needShot = false;
          q.spacing = 1.0;
          const closeSpot = o.cover.pick(q, _reading);
          if (
            closeSpot &&
            Math.hypot(closeSpot.position.x - ex.door.x, closeSpot.position.z - ex.door.z) <= 2.95 &&
            this.overtimeSpotAllowed(closeSpot)
          ) {
            chosen = closeSpot;
          }
        }
      }
      const dest = chosen ? chosen.position : (ex ? (isFlamer ? ord.anchor : ex.outsidePoint) : ord.anchor);
      const dist = s.e.position.distanceTo(dest);
      const rushClose = distToDoor > 14.5;
      if (chosen && dist <= 16.5) {
        if (chosen !== s.spot) {
          let delay = rushClose ? 0 : moved * ORDER_STAGGER;
          if (nearPlayer && !this.hasCoveringFire(s, now)) {
            this.forceCoveringTeam(s.team, now);
            delay += 0.45;
          }
          this.send(s, chosen, 2, delay);
          moved++;
        }
      } else if (!chosen && ex && dist <= 12.0) {
        o.order(s, dest, null, 2, rushClose ? 0 : moved * ORDER_STAGGER);
        moved++;
      } else if (dist > 2.8) {
        if (this.overtimeBoundMember(s, dest, 2, rushClose ? 0 : moved * ORDER_STAGGER, true, now)) moved++;
      }
    }
  }

  private stepBlock(now: number): StepResult {
    const { outpost: o } = this;
    const ord = this.activePlatoonOrder;
    if (!ord) return DONE;
    this.coverFireUntil = now + COVER_FIRE_SECONDS;

    // Keep men already at any assigned doorway actively covering/suppressing so all exits stay shut,
    // without forcing frontal blockers to peek down the player's barrel ahead of arriving flankers.
    const ex1 = o.platoon.graph.exitFor(ord.roomId, ord.exitIndex);
    const ex2 = ord.exitIndex2 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex2) : null;
    const ex3 = ord.exitIndex3 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex3) : null;
    const exCount = (ex1 ? 1 : 0) + (ex2 ? 1 : 0) + (ex3 ? 1 : 0);
    const playerPos = o.w.player.position;
    const playerFwd = o.w.player.forward;
    let stillClosing = false;
    if (exCount > 0) {
      let aliveIdx = 0;
      for (const s of this.members) {
        if (!s.fighting) continue;
        const myIdx = aliveIdx++;
        let ex = ex1;
        if (exCount === 2) ex = myIdx % 2 === 1 ? (ex2 ?? ex1) : ex1;
        else if (exCount >= 3) {
          const slot = myIdx % 3;
          ex = slot === 0 ? ex1 : slot === 1 ? ex2 : ex3;
        }
        if (!ex) continue;
        const d = Math.hypot(s.e.position.x - ex.door.x, s.e.position.z - ex.door.z);
        if (d > 15.0 || ((!s.spot || !ex.blockSpots.includes(s.spot)) && d > 3.0)) stillClosing = true;
        if (d <= 15.8) {
          s.suppressing = true;
          s.alertUntil = Math.max(s.alertUntil, now + 3.5);
          if (s.task === 'hold') {
            const pdx = s.e.position.x - playerPos.x;
            const pdz = s.e.position.z - playerPos.z;
            const pd = Math.hypot(pdx, pdz);
            const lookDot = pd > 1.0 ? (pdx * playerFwd.x + pdz * playerFwd.z) / pd : 1;
            if (lookDot < 0.22 && s.stage !== 'peek' && now - s.firedAt > 1.5) {
              s.stage = 'peek';
              s.exposed = true;
              s.peekUntil = now + 2.5;
            }
          }
        }
      }
    }

    // Drive flush pressure (frag/flash shifted away from openExit) whenever pushing or herding an indoor camper,
    // while keeping at least 1 grenade/flash in reserve so clean `clear` breaches always have ammo.
    const wantsFlush = ord.task === 'push' || (ord.task === 'block' && ord.openExitIndex >= 0 && o.stillFor >= 2.0);
    if (wantsFlush && now >= this.grenadeReadyAt) {
      let totalAmmo = 0;
      for (const m of this.members) if (m.fighting && m.e.maim.arms > 0) totalAmmo += m.grenades + m.flashes;
      if (totalAmmo >= 2) {
        const t = this.thrower('frag') ?? this.thrower('flash');
        if (t) {
          t.throwKind = t.grenades > 0 ? 'frag' : 'flash';
          this.flushTargetAwayFromOpen(ord, t.throwAt);
          this.grenadeReadyAt = now + GRENADE_COOLDOWN;
          o.comms.say('flushing', t);
        }
      }
    }

    if (now >= this.stepUntil) {
      this.stage++;
      this.assignBlockPositions(now);
      this.stepUntil = now + (stillClosing ? 1.0 : 3.4);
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
    // Against wall-shooters and sword rushers, let `overtimeCoverDiscipline` / `overtimeSwordDiscipline` place every man.
    if (this.outpost.platoon.habits.has('wallShooting') || this.outpost.platoon.habits.has('swordRush')) return;
    this.centroid(_c);
    const dist = _c.distanceTo(ord.anchor);
    if (dist <= 5.5) {
      // Already in position: keep guns up on the angle.
      this.forceCoveringTeam(this.lastBoundTeam, now);
      return;
    }
    const nearPlayer = _c.distanceTo(this.outpost.w.player.position) <= 52;
    const team: -1 | 0 | 1 = nearPlayer ? (this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0) : -1;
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
    if (o.platoon.habits.has('swordRush')) return;
    const playerPos = o.w.player.position;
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

    const team: -1 | 0 | 1 = (this.lastBoundTeam = this.lastBoundTeam === 0 ? 1 : 0);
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
    const frag = this.thrower('frag');
    this.assignThrow(now, frag ?? this.thrower('flash'), frag ? 'frag' : 'flash');
  }

  /** Spreads a survivor into a squad with room, so nobody fights on alone when there is someone left to fight beside. */
  absorb(s: Soldier): boolean {
    if (this.directed || s.squad.directed || this.members.length >= squadCap || this.fighters() === 0) return false;
    // Elites keep to Elites, and Advisors to Advisors.
    if (s.elite ? !this.outpost.elite.fits(this, s.elite.id) : this.members.some(m => m.elite)) return false;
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
