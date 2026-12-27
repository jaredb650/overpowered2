/** One man's state. The Enemy is the body; this is what he knows, what he has been told and how he feels. */
import * as THREE from 'three';
import { FEAR_POSTURES, type PostureName } from '../../characters/animation/postures';
import { chance } from '../../core/math';
import { finishAttack } from '../brain';
import { Attention } from './attention';
import { Injuries } from '../wounds/injuries';
import type { Vaulting } from './vault';
import type { Enemy } from '../Enemy';
import type { CoverSpot } from './cover';
import type { EliteState } from './elite/module';
import { ROLES, type Role, type RoleDef } from './doctrine';
import type { MoraleState } from './morale';
import { RANKS, type Rank, type RankDef } from './rank';
import { Route } from './routes';
import type { OutpostSquad } from './squad';
import type { VariantSheet } from './variants/plan';

export type Task = 'hold' | 'move';
export type HoldStage = 'hide' | 'peek';
export type Fate = 'none' | 'flee' | 'surrender';
/** A short job of his own that takes him out of the fight for a moment (moments.ts). */
export interface Errand {
  kind: 'table' | 'gun' | 'radio' | 'mourn';
  readonly at: THREE.Vector3;
  /** What it is about: the table's id, the gun's place in the list, the dead man's name. */
  id: number;
  who: Soldier | null;
  stage: 'go' | 'do';
  since: number;
  began: number;
  done: boolean;
}
export type AidStage = 'none' | 'reach' | 'tie' | 'drag' | 'treat';
export type Grenade = 'frag' | 'flash';
/** What is in his hands. */
export type Weapon = 'primary' | 'sidearm' | 'none';
/** 0 walks, 1 jogs, 2 sprints while the sprint lasts. */
export type Urgency = 0 | 1 | 2;

/**
 * Someone other than the player for a man to shoot: a friendly soldier (src/allies). Set from outside by the allies' system,
 * never by the squad, and only when the man can see him. `shotAt` rolls one round from `from`, hurts him and draws it; `blast`
 * lands a rocket's burst on him after `delay`.
 */
export interface Foe {
  readonly alive: boolean;
  readonly center: THREE.Vector3;
  shotAt(from: THREE.Vector3, damage: number, miss: number, source: string): void;
  blast(at: THREE.Vector3, radius: number, damage: number, delay: number, source: string): void;
}

/** A man can sprint this long before dropping back to a jog. */
export const SPRINT_SECONDS = 5;

export class Soldier {
  e!: Enemy;
  squad!: OutpostSquad;
  role: Role = 'rifle';
  def: RoleDef = ROLES.rifle;
  rank: Rank = 'regular';
  rankDef: RankDef = RANKS.regular;
  /** Number in the squad, for 'Alpha-2'. */
  seat = 0;
  /** His names, ids into chatter/names.ts `NAME_LIST`: surname, designation, nickname. -1 until he enlists, or if he has none. */
  name = -1;
  desig = -1;
  nick = -1;
  /** The others know his name. Nobody shouts the name of a man they never learned. */
  known = false;
  /** Chose to fight on when his nerve went: never breaks again, never surrenders (chatter/outcomes.ts). */
  holdout = false;
  /** Talks big while his nerve goes. */
  bravado = false;
  /** On his knees, already rolled for the fake surrender. */
  fakeRolled = false;
  /** A fake surrender under way: kneeling and waiting for someone to come close, the hand at his vest, the pin out (flight.ts). */
  fake: 'waiting' | 'fumbling' | 'pinned' | null = null;
  fakeAt = 0;
  /** Friends he has watched the player kill. A man who has seen it warns the others. */
  witnessed = 0;
  /** His voice for life, an index into chatter/voices.ts `VOICES`: dealt by his first squad, never changed. -1 until then. */
  voice = -1;
  /** His pair in the squad, who takes his death hardest (squad-chatter 4.7). The odd man out pairs one way with the leader. */
  buddy: Soldier | null = null;
  /** Which of the squad's two fire teams. One moves while the other covers. */
  team: 0 | 1 = 0;

  morale = 100;
  baseMorale = 100;
  state: MoraleState = 'steady';
  /** Last time something frightened him. Morale only comes back after a quiet spell. */
  scaredAt = -99;
  /** When he walked in, and since when his nerve has been gone (nerve.ts). */
  arrivedAt = -99;
  panickedAt = -99;
  /** Deaths he has just seen, wearing off: the fifth in ten seconds frightens him less than the first did (`Outpost.shock`). */
  numb = 0;
  numbAt = -99;
  /** A friend got hold of him: until then little gets through. When he may be tried again, how often he has been, when he may help. */
  steadiedUntil = -99;
  steadyAt = 0;
  steadyTries = 0;
  helpAt = 0;
  /** The last of another squad, taken in by this one and not yet asked about it. */
  stray = false;
  /** Knelt with the rest of his squad on the leader's word. */
  together = false;
  /** One of the last men of the wave, and what he is doing about it (lastMen.ts). */
  lastMan = false;
  charging = false;
  /** He has said his last words on the radio already (flight.ts `selfFrame`). */
  lastWords = false;
  /** A short gesture to make where he stands, from when until when (`Nerve.gesture`, played by `hold`). */
  gesture: PostureName | null = null;
  gestureAt = 0;
  gestureUntil = 0;
  /** The player's gun has been on him since then (-1: it is not), and when he may next duck for it. */
  aimedSince = -1;
  duckReadyAt = 0;
  /** Behind a wall taller than he is, on his feet: which side he waits at (walls.ts), and whether he comes out low. */
  wallSide: -1 | 0 | 1 = 0;
  wallLow = false;
  /** The man he shares a corner with, him over or under. */
  corner2: Soldier | null = null;
  /** Of the two, the one who came: he waits further back along the wall and fires over the other (scenes.ts). */
  cornerBack = false;
  /** Going over something waist-high, and when he may look for the next (vault.ts). */
  vaulting: Vaulting | null = null;
  vaultAt = 0;
  /** Something he has gone to fetch or do (moments.ts). */
  errand: Errand | null = null;

  /** 0..1 how sure he is he saw something. Reaching 1 is a sighting. */
  notice = 0;
  readonly attention = new Attention();
  sensedAt = -99;
  sprintSpent = false;
  dry = false;
  sees = false;
  /** Heard something, or was shot at. He looks harder. */
  alertUntil = 0;
  /** Last time he had a fix of his own. */
  knownAt = -99;
  /** Own visual contact only. Hearing a shot also updates knownAt. */
  playerSeenAt = -99;
  senseAt = 0;

  task: Task = 'hold';
  readonly route = new Route();
  readonly dest = new THREE.Vector3();
  spot: CoverSpot | null = null;
  /** Overtime staggered order: destination cover spot held until `depart()` starts moving, keeping current `spot` active while waiting. */
  pendingSpot: CoverSpot | null = null;
  /** A delayed move into the open also releases the old spot, only on departure. */
  pendingMove = false;

  cancelOrder(): void {
    if (this.pendingSpot?.claimedBy === this.e.uid && this.pendingSpot !== this.spot) this.pendingSpot.claimedBy = 0;
    this.pendingSpot = null;
    this.pendingMove = this.hasOrder = false;
    this.orderLockUntil = this.orderPriority = 0;
  }

  leaveCover(): void {
    if (this.spot?.claimedBy === this.e.uid) this.spot.claimedBy = 0;
    this.spot = null;
    this.canShoot = false;
    this.burstsAtSpot = this.noShotSince = 0;
  }
  /** An order waiting to be walked. Orders reach men a beat apart, so a team never moves as one body. */
  hasOrder = false;
  orderAt = 0;
  orderPriority = 0;
  orderLockUntil = 0;
  urgency: Urgency = 1;
  sprintLeft = SPRINT_SECONDS;
  /** Route stall detection. */
  progressAt = 0;
  readonly progressFrom = new THREE.Vector3();
  stalls = 0;
  /** When he may next ask for a new way because he is on the wrong storey (behaviours.ts `walkRoute`). */
  floorAt = 0;

  stage: HoldStage = 'hide';
  /** Where he stands to fire from this spot, and which way he leans. */
  readonly firePoint = new THREE.Vector3();
  fireSide = 0;
  canShoot = false;
  noShotSince = 0;
  checkCoverAt = 0;
  /** Part of what he hides behind has just been shot away: he looks at once, whatever he is at. */
  coverGone = false;
  nextPeekAt = 0;
  peekUntil = 0;
  /** Weapon up and able to fire. */
  exposed = false;
  /** Firing round the corner without looking. */
  blind = false;
  /** What his body was last asked to do (`pose`, below), which is what says whether he may fire. */
  posture: PostureName = 'stand';
  /** What he was last told to do with it, before his wounds had their say (`worn`). */
  asked: PostureName = 'stand';
  /** The way he cowers, picked once each time his nerve goes. Null while he has it. */
  cowers: PostureName | null = null;
  /** Getting hold of himself after cowering in the open: gun in hand, not up yet. */
  gatherUntil = 0;
  /** Down on a knee to fire in the open, and since when he has stood still. */
  kneeling = false;
  stillSince = 0;
  /** Going back or sideways with the gun on the threat, rather than turning to run. */
  backing = false;
  /** Running with his hands over his head until then: rounds have just gone past. */
  duckUntil = 0;
  /** Told to keep a position under fire while the other team moves. */
  suppressing = false;
  /** Where the gun points when he cannot see the player. */
  readonly aim = new THREE.Vector3();
  /** Per-guard look target (e.g. stealth patrol/investigate), so guards do not clobber squad.watch. */
  readonly watch = new THREE.Vector3();
  hasWatch = false;
  mag = 0;
  /** Spare magazines left. */
  reserve = 0;
  reloadUntil = 0;
  /** Last round he sent, which is how the squad knows it has fire on the threat. */
  firedAt = -99;
  /** Overtime cover discipline: bursts fired from current spot (shift after TACTICS.burstsPerSpot) and time left cover. */
  burstsAtSpot = 0;
  outOfCoverSince = -1;
  /** Holding fire and keeping quiet until the squad springs. */
  silent = false;
  /** When he next gets a fresh place to run to in a rush. */
  rushAt = 0;
  /** The hose he faces this morale tick (fireFear.ts): 0 none, 1 the flamethrower, 2 with thermite. */
  fireLevel: 0 | 1 | 2 = 0;
  /** When he may next back away from the hose, and next beg not to go near it. */
  fireBackAt = 0;
  fireBegAt = -99;
  /** His current order came from his squad's own planning (not stealth, the Commander or a mission): fear may change it. */
  squadOrder = false;

  grenades = 0;
  flashes = 0;
  /** A throw the squad has ordered. */
  throwKind: Grenade | null = null;
  /** His "Frag out!" for the throw in hand was said: if not, he says it as it leaves his hand (outpost/weapons.ts). */
  throwCalled = false;
  readonly throwAt = new THREE.Vector3();

  fate: Fate = 'none';
  /** A mission target already finished fighting. Fatal hits skip the ordinary wounded recovery. */
  noLastStand = false;
  /** Hands up and out of the fight, until he is shot or walks away. */
  surrendered = false;
  surrenderedAt = 0;
  /** Finished kneeling: led off the map, or left to walk. */
  released = false;
  /** The player has him by the collar. See prisoners.ts. */
  collared = false;
  /** In cuffs, waiting for the drone or on its line. Nothing he does is his own any more. See airlift.ts. */
  cuffed = false;
  /** An execution is playing on him (enemies/outpost/executions): its id. His brain, wound clock and morale leave him be. */
  executing: string | null = null;
  /** Already questioned. A man has one chance to talk. */
  questioned = false;
  /** Running (flight.ts): since when (-1 until he starts), last plan, a breather at the end of a run, a player on him since. */
  fledAt = -1;
  plannedAt = -99;
  restUntil = 0;
  caughtSince = -1;
  /** Caught while running and not on his knees: how he is taking it, since when, and how far the pistol has got. */
  corner: 'none' | 'cower' | 'taunt' | 'self' = 'none';
  cornerAt = 0;
  selfStage = 0;
  /** He has been shot on his knees. Nothing makes him give up a second time. */
  refused = false;
  /** Last time a round hit him, so that the shot itself can never be what makes him give up. */
  hitAt = -99;
  /** Next look at whether the fight has turned, or for a prisoner, at what he can get away with. */
  judgeAt = 0;
  /** Separate cooldown for failed prisoner rearm rolls so rescue/release checks stay live. */
  rearmCheckAt = 0;
  /** Last moment the player could see this prisoner. */
  watchedAt = 0;

  /** Led the squad at the moment he left it. Read once, after the body is gone. */
  wasLeader = false;

  /** What he has wrong with him. See src/enemies/wounds. */
  readonly injuries = new Injuries();
  /** His speed before any wound. */
  baseSpeed = 1;
  weapon: Weapon = 'primary';
  /** Already used up the pistol. A man has one. */
  spentSidearm = false;
  /** Holding it in his left, because his right is gone. */
  sidearmLeft = false;
  /** Where the gun he dropped is, and the same again when he is going for it. */
  droppedAt: THREE.Vector3 | null = null;
  scramble: THREE.Vector3 | null = null;
  /** Dragging himself somewhere, and when he next thinks again about where. */
  crawling = false;
  crawlPlanAt = 0;
  /** Last time he called out, which is what brings people. */
  calledAt = -99;
  /** Squad chatter 2 (chatter/states.ts): dazed until then after getting up from a knockdown; the condition he last spoke from. */
  dazedUntil = 0;
  chatCond = 0;
  /** When he last said a line, and when he first spoke as a Voice Box recruit (-1: never). */
  spokeAt = -99;
  recruitAt = -1;
  /** His "Reloading!" calls, and when the count started: three in a minute brings "Again?". */
  reloadCalls = 0;
  reloadSince = -99;

  /** An ally he has turned his gun on instead of the player. See `Foe`. */
  foe: Foe | null = null;

  /** On the ground, unable to act, and since when. Set through Outpost.setDowned. */
  downed = false;
  downedAt = -99;
  /** Patched up and sat against a wall with a gun, because his legs will not hold him (`Outpost.propUp`). */
  propped = false;
  rescuer: Soldier | null = null;
  patient: Soldier | null = null;
  aidStage: AidStage = 'none';
  aidUntil = 0;
  aidStalls = 0;
  /** Never to fight again, and tied off (medic.ts): 1 waiting to be moved, 2 laid down out of the way. Not in the round's count. */
  evacuee: 0 | 1 | 2 = 0;
  /** No player has been able to see him since then, once he is out of it. */
  unseenSince = -1;
  /** Custom capture bounty (credits) overriding `BOUNTY[rank]` when set (e.g. Overtime's Morale Officer). */
  bounty: number | null = null;
  /** The subtype he is (variants/), or null for a man of his type as issued. */
  variant: VariantSheet | null = null;
  /** A Smoke Man's order: a round is wanted, and where. */
  smokeWanted = false;
  readonly smokeAt = new THREE.Vector3();
  /** How much faster than other men he sprints: the Runner and the Double-Barrel. */
  hustle = 1;
  /** When he next acts on his own judgement: a lob, a flash, a run round the side (variants/index.ts). */
  ownAt = 0;
  /** How long the last thing he decided for himself still stands, 0 for nothing. */
  ownUntil = 0;
  /** A Warden's (ward.ts): the friend his next bubble is for, and how many of his are up. */
  wardFor: Soldier | null = null;
  wardsUp = 0;
  /** Set on an Elite (elite/index.ts): his unit, team and each builder's own state. Null for everyone else. */
  elite: EliteState | null = null;

  /** Back to a blank man for the pool. */
  clear(): void {
    this.role = 'rifle';
    this.def = ROLES.rifle;
    this.rank = 'regular';
    this.rankDef = RANKS.regular;
    this.seat = 0;
    this.name = this.desig = this.nick = -1;
    this.known = this.holdout = this.bravado = this.fakeRolled = false;
    this.fake = null;
    this.fakeAt = 0;
    this.buddy = null;
    this.witnessed = 0;
    this.voice = -1;
    this.team = 0;
    this.morale = this.baseMorale = 100;
    this.state = 'steady';
    this.scaredAt = this.arrivedAt = this.panickedAt = this.numbAt = this.steadiedUntil = -99;
    this.numb = this.steadyAt = this.steadyTries = this.helpAt = 0;
    this.stray = this.together = this.lastMan = this.charging = this.lastWords = false;
    this.gesture = null;
    this.gestureAt = this.gestureUntil = 0;
    this.aimedSince = -1;
    this.duckReadyAt = 0;
    this.wallSide = 0;
    this.wallLow = false;
    this.corner2 = null;
    this.cornerBack = false;
    this.errand = null;
    this.vaulting = null;
    this.vaultAt = 0;
    this.attention.clear();
    this.sensedAt = -99;
    this.dry = this.sprintSpent = false;
    this.aim.set(0, 0, 0);
    this.dest.set(0, 0, 0);
    this.firePoint.set(0, 0, 0);
    this.throwAt.set(0, 0, 0);
    this.progressFrom.set(0, 0, 0);
    this.notice = 0;
    this.sees = false;
    this.alertUntil = 0;
    this.knownAt = this.playerSeenAt = -99;
    this.senseAt = 0;
    this.task = 'hold';
    this.route.clear();
    this.spot = null;
    this.pendingSpot = null;
    this.pendingMove = this.hasOrder = false;
    this.orderAt = 0;
    this.orderPriority = 0;
    this.orderLockUntil = 0;
    this.urgency = 1;
    this.sprintLeft = SPRINT_SECONDS;
    this.progressAt = this.floorAt = 0;
    this.stalls = 0;
    this.stage = 'hide';
    this.fireSide = 0;
    this.canShoot = false;
    this.noShotSince = this.checkCoverAt = 0;
    this.coverGone = false;
    this.nextPeekAt = this.peekUntil = 0;
    this.exposed = this.blind = this.suppressing = this.kneeling = this.backing = false;
    this.posture = this.asked = 'stand';
    this.cowers = null;
    this.gatherUntil = this.stillSince = this.duckUntil = 0;
    this.watch.set(0, 0, 0);
    this.hasWatch = false;
    this.mag = this.reserve = 0;
    this.reloadUntil = 0;
    this.firedAt = -99;
    this.burstsAtSpot = 0;
    this.outOfCoverSince = -1;
    this.silent = false;
    this.rushAt = 0;
    this.fireLevel = 0;
    this.fireBackAt = 0;
    this.fireBegAt = -99;
    this.squadOrder = false;
    this.grenades = this.flashes = 0;
    this.throwKind = null;
    this.throwCalled = false;
    this.fate = 'none';
    this.noLastStand = this.surrendered = this.released = false;
    this.surrenderedAt = 0;
    this.collared = this.cuffed = false;
    this.executing = null;
    this.questioned = this.refused = false;
    this.fledAt = this.caughtSince = -1;
    this.plannedAt = -99;
    this.restUntil = this.cornerAt = this.selfStage = 0;
    this.corner = 'none';
    this.hitAt = -99;
    this.judgeAt = this.rearmCheckAt = this.watchedAt = 0;
    this.wasLeader = false;
    this.downed = false;
    this.downedAt = -99;
    this.propped = false;
    this.rescuer = this.patient = null;
    this.aidStage = 'none';
    this.aidUntil = 0;
    this.aidStalls = 0;
    this.evacuee = 0;
    this.unseenSince = -1;
    this.injuries.clear();
    this.baseSpeed = 1;
    this.weapon = 'primary';
    this.spentSidearm = this.sidearmLeft = this.crawling = false;
    this.droppedAt = this.scramble = null;
    this.crawlPlanAt = 0;
    this.calledAt = -99;
    this.dazedUntil = this.chatCond = this.reloadCalls = 0;
    this.reloadSince = this.spokeAt = -99;
    this.recruitAt = -1;
    this.foe = null;
    this.bounty = null;
    this.elite = null;
    this.variant = null;
    this.smokeWanted = false;
    this.smokeAt.set(0, 0, 0);
    this.hustle = 1;
    this.ownAt = this.ownUntil = 0;
    this.wardFor = null;
    this.wardsUp = 0;
  }

  get callsign(): string {
    return `${this.squad.name}-${this.seat}`;
  }

  /** How he comes up on the feed. A voice with a rank is a man the player can picture. */
  get titled(): string {
    return `${this.rankDef.label} ${this.callsign}`;
  }

  /** Still takes orders. */
  get fighting(): boolean {
    return this.fate === 'none' && !this.downed && this.executing === null;
  }

  get isLeader(): boolean {
    return this.squad.leader === this;
  }
}

const ENLISTED = new WeakMap<object, Soldier>();

/** The soldier riding on a body, if it has one. Lives here, not on Enemy, because only one contract needs it. */
export const soldierOf = (e: object): Soldier | undefined => ENLISTED.get(e);
export const enlist = (e: Enemy, s: Soldier): void => void ENLISTED.set(e, s);
export const discharge = (e: Enemy): void => void ENLISTED.delete(e);

interface Posed {
  setPosture?(posture: PostureName): void;
}

/** Postures a man holds a pistol out in, when the hand with the grip is gone. */
const AIMING: ReadonlySet<PostureName> = new Set<PostureName>(['stand', 'ready', 'guard', 'kneelFire', 'peek', 'leanLeft', 'leanRight', 'wallLeanLeft', 'wallLeanRight', 'wallLowLeft', 'wallLowRight', 'charge']);
/** Postures a gut wound will not let him straighten up into. */
const UPRIGHT: ReadonlySet<PostureName> = new Set<PostureName>(['stand', 'ready', 'guard', 'kneelFire', 'crouch', 'peek']);
/** Seconds between a man's last moment of cowering and the first thing he can do with his hands: he has to pick the gun up. */
const COLLECT = 0.45;
export const COWERS: readonly PostureName[] = ['cower', 'cowerPlead', 'cowerHuddle'];

/**
 * Every posture goes through here, so a wound can overrule whatever his orders want from his body. A man on the floor stays on it
 * whatever behaviour last finished, and a gut-shot man does not stand up straight because he has been told to walk.
 *
 * It is also where fear and fighting are kept apart. No wound turns a fear posture into a fighting one, whatever he was firing
 * or throwing stops as he goes into it, and nothing starts until he has had time to come out of it (`calm`, weapons.ts).
 */
export function pose(e: Enemy, posture: PostureName): void {
  const s = soldierOf(e);
  let wanted = posture;
  if (s) {
    wanted = worn(s, posture);
    const was = !calm(s);
    s.asked = posture;
    s.posture = wanted;
    if (!calm(s)) {
      s.throwKind = null;
      if (e.attack) finishAttack(e, s.squad.outpost.w, true);
    } else if (was) e.attackReadyAt = Math.max(e.attackReadyAt, s.squad.outpost.w.now + COLLECT);
  }
  (e.char.anim as unknown as Posed).setPosture?.(wanted);
}

/** Neither afraid nor busy with his own wound: a man in either posture uses no weapon of any kind. */
/** A sniper settled at his post: his eye is on the glass and the gun is up, whether there is anyone in it or not. */
export const onScope = (s: Soldier): boolean =>
  s.role === 'marksman' && !!s.squad?.sniperTeam && s.e.behaviour?.name === 'hold' && s.reloadUntil === 0 && s.weapon === 'primary' && s.fighting;

export const calm = (s: Soldier): boolean => !FEAR_POSTURES.has(s.posture) && s.posture !== 'tend';

/**
 * What a posture looks like on this man, with his wounds. One thing at a time, the one that shows most: a fighting posture
 * becomes a wounded fighting one, flight becomes a limping flight, and the floor is told apart by what he is doing on it.
 * Cover, leans, cowers and prisoners stay as they are.
 */
export function worn(s: Soldier, posture: PostureName): PostureName {
  const b = s.injuries;
  const { e } = s;
  // Still staggering before he drops (`fallIn`), he is on his feet: lying down is the fall's to do, not the pose's.
  if (b.floored && (e.downed || !(e.fallIn > 0))) {
    // Gore has him: he gets back to the floor postures when it hands him over.
    if (e.downed) return 'downed';
    const still = e.mode !== 'point';
    if (s.propped && still) return 'propped';
    if (s.weapon === 'sidearm' && (e.attack !== null || still)) return 'floorFire';
    if (still) return 'floorDying';
    return b.limp < 0 ? 'floorCrawlRight' : 'floorCrawlLeft';
  }
  if (posture === 'flee' || posture === 'fleeDuck') {
    if (b.limp === 0 && !b.hunched && !b.breathless && b.condition !== 'mortal') return posture;
    return b.limp < 0 ? 'fleeHurtRight' : 'fleeHurtLeft';
  }
  if (posture === 'panicRun') {
    // A free hand goes to the wound, not to his helmet, and never with a pistol in it.
    if (b.limp === 0 && !b.hunched && !b.breathless && b.condition !== 'mortal' && !s.sidearmLeft) return posture;
    return b.limp < 0 ? 'panicRunRight' : 'panicRunLeft';
  }
  if (s.sidearmLeft && s.weapon === 'sidearm' && AIMING.has(posture)) return 'armRight';
  if (!UPRIGHT.has(posture)) return posture;
  if (b.concussed(s.squad.outpost.w.now)) return 'dazed';
  if (b.hunched) return 'hunched';
  if (b.limp !== 0) {
    if (posture === 'kneelFire' || posture === 'crouch') return b.limp > 0 ? 'limpKneelLeft' : 'limpKneelRight';
    return b.limp > 0 ? 'limpLeft' : 'limpRight';
  }
  if (b.breathless || b.condition === 'mortal') return 'lung';
  return b.armL || b.handL ? 'armLeft' : posture;
}

/** His nerve is gone and he is no use. A holdout's has gone too, but he has chosen to go down fighting. */
export const terrified = (s: Soldier): boolean => s.state === 'panicked' && !s.holdout;

/** How this man cowers, this time: picked as his nerve goes and kept until he has it back. */
export function cowerPose(s: Soldier): PostureName {
  s.cowers ??= COWERS[chance(1 / 3) ? 0 : chance(0.5) ? 1 : 2]!;
  return s.cowers;
}
