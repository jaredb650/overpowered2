/** Runtime state of one enemy. Pooled; `reset` must restore every field a previous life could have touched. */
import * as THREE from 'three';
import type { GoreRegion } from '../characters/rig';
import type { CharacterInstance, DamageInfo, EmitterHandle, LoopHandle, PlayerSystem } from '../core/contracts';
import type { BossSegmentState, BurnKind, EnemyId, EnemyInstance } from '../core/gameplay';
import type { AttackDef, AttackPhase, Behaviour } from './brain';
import type { EnemyDef } from './data';
import type { Plate } from './armor';
import type { Squad } from './director';
import type { BossController } from './bosses';
import type { Bladework } from './bladework';
import type { EliteBody } from './outpost/elite/body';

export type MoveMode =
  /** Follow the shared flow field to the player. */
  | 'flow'
  /** Straight line to `moveTarget`, falling back to flow when blocked. */
  | 'point'
  /** Circle the player at `orbitRadius`. */
  | 'orbit'
  /** Walk up the path-distance field, away from the player by the real route. */
  | 'flee'
  /** Stand still. */
  | 'hold';

export type FaceMode = 'move' | 'player' | 'lock';

/** What remains of the body. Every maimed rule reads this and nothing else. */
export interface MaimState {
  legs: number;
  arms: number;
  /** The arm that holds the weapon. */
  gunArm: boolean;
  offArm: boolean;
  head: boolean;
}

export type EntranceKind = 'none' | 'drop' | 'gate' | 'fly' | 'boss';

/** A coated man against fire: shares of how fast it cooks him through, of each tick's damage and of a flame's own bite. */
export interface BurnRules {
  cook: number;
  bite: number;
  contact: number;
  /** A burning neighbour brushing past can light him (false while his coating is sound). */
  spread: boolean;
}

export class Enemy implements EnemyInstance {
  get machine(): boolean {
    return this.def.machine === true;
  }

  uid = 0;
  id: EnemyId = 'husk';
  def!: EnemyDef;
  char!: CharacterInstance;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly center = new THREE.Vector3();
  yaw = 0;
  health = 0;
  maxHealth = 0;
  armor = 0;
  alive = false;
  score = 0;
  isBoss = false;
  frozen = 0;
  burning = 0;
  /** Times as fast his fire runs: 1, or thermite's (weapons/kilnMods.ts). Back to 1 when the fire is out. */
  burnRate = 1;
  /** Sticky fuel can wear out before the ordinary fire it started. */
  stickyBurn = 0;
  directBurn = false;
  /** Cumulative share of the heat needed to burn through the body. */
  burnCooked = 0;
  /** World time the body gives out, once it has burned through. */
  burnCollapseAt = 0;
  /** What he burns with, for its sound (core/gameplay.ts `burnKind`). */
  burnKind: BurnKind = 'fire';
  /** Badly burnt: never talks normally again (enemies/burnt.ts). */
  burnt = false;
  /** Seconds on fire, on a co-op guest's copy, which has no `burnCooked`: what marks him burnt there (enemies/burnt.ts). */
  burnHeld = 0;
  /** Same neighbour at consecutive fire ticks. Both participants stop spreading once fire transfers. */
  burnContactUid = 0;
  burnContactSince = 0;
  burnSpreadSpent = false;
  /**
   * Caught by white phosphorus (enemies/phosphorus.ts): the world time his reaction began (0: none), and when he next
   * lurches while it holds him on his feet.
   */
  searedAt = 0;
  searedLurch = 0;
  /**
   * The slow burn (enemies/slowBurn.ts), on the host: the world time he throws himself down to roll it out (0 not decided
   * for this fire yet, Infinity he will not), and the world time the roll has the fire out (0: not rolling).
   */
  burnRollAt = 0;
  /** Seconds water has been on his fire (EnemyManager `douse`). */
  soaked = 0;
  burnRolling = 0;
  /** He rolled the fire out and lived: burnt for good, out of the fight for good, until his burns take him (`burnSurvivorUntil`). */
  burnSurvivor = false;
  burnSurvivorUntil = 0;
  bolted = 0;

  /** Multipliers from the wave this enemy spawned in. */
  damageMul = 1;
  speedMul = 1;

  // Perception, refreshed on think ticks.
  dist = 999;
  pathDist = 999;
  hasLos = false;
  losAt = 0;
  /** True when the enemy sits inside the player's view cone. */
  inView = false;
  /** Seconds the crosshair has been on this enemy. */
  aimedAt = 0;
  /** Decaying 0..1 from near misses and hits. Drives cover and dodges. */
  pressure = 0;
  lastDodgeAt = -99;
  thinkAt = 0;
  /** Next line it may say out loud. */
  barkAt = 0;
  /** Next time being hurt may make it cry out. */
  painAt = 0;
  /** World time a plain flinch may next send a hand to the wound (`DamageModel.respond`): under an SMG every round would. */
  clutchAt = 0;

  // Movement intent, written by behaviours.
  mode: MoveMode = 'flow';
  face: FaceMode = 'move';
  /** Fraction of the def's run speed. */
  pace = 1;
  readonly moveTarget = new THREE.Vector3();
  orbitRadius = 6;
  orbitDir = 1;
  /** Extra sideways weave on flow movement, so runners do not form a queue. */
  weave = 0;
  weavePhase = 0;
  /** Which side this enemy favours. Squads split flankers with it. */
  side = 1;

  // Movement state.
  readonly desired = new THREE.Vector3();
  /** Knockback, decays on its own. */
  readonly push = new THREE.Vector3();
  groundY = 0;
  airborne = false;
  verticalSpeed = 0;
  /** While jumping on a set arc the horizontal velocity is not steered. */
  ballistic = false;
  /** Seconds until a leap reaches the point it was aimed at. Zero for a fall or a pad flight, which have no aim. */
  flightLeft = 0;
  readonly leapTarget = new THREE.Vector3();
  /** Held off the ground by its own behaviour: clinging to a wall, or hovering. */
  pinned = false;
  bailout?: { source: string; until: number };
  /** Test Range: stands where it was put. Knockback still moves it, and nothing else does. */
  dummy = false;
  /** Never leaps up a ledge it runs into. The swarm flows that way, and a man in kit does not clear 4.5 m from a stand. */
  footbound = false;
  /** Optional mission limits for AI routes and movement, shared by the squad. */
  combatBounds: THREE.Box3 | null = null;
  /** Someone has him by the collar: the player's own hostage is no body to bump into. */
  carried = false;
  /** How long progress has been too slow while trying to move. */
  stuck = 0;
  /** After getting stuck in point mode, follow flow until this time. */
  flowUntil = 0;
  /** Next wall ray for moves that leave the flow field. */
  probeAt = 0;
  readonly lastProgress = new THREE.Vector3();
  readonly groundSampleAt = new THREE.Vector2();
  /** Pulse phase for crawling and hopping gaits. */
  gaitPhase = 0;
  /** Shortest path to the player in the current window, and when it last got shorter. Finds the truly stranded. */
  bestPath = Infinity;
  bestPathAt = 0;
  /** Where the body stood when that window opened. */
  readonly windowStart = new THREE.Vector3();
  /** Last time the player shouldered through this body. */
  lastBumpAt = -99;
  /** Clock for damage from standing on a live hazard. */
  hazardTick = 0;

  // Entrance.
  entrance: EntranceKind = 'none';
  entranceTime = 0;
  readonly entranceDir = new THREE.Vector3();

  // Brain.
  behaviours: Behaviour[] = [];
  behaviour: Behaviour | null = null;
  behaviourUntil = 0;
  /** Free slots for the current behaviour, cleared on enter. Avoids a state object per role. */
  timerA = 0;
  timerB = 0;
  stage = 0;
  readonly scratchPoint = new THREE.Vector3();

  attacks: AttackDef[] = [];
  attack: AttackDef | null = null;
  attackPhase: AttackPhase = 'idle';
  attackClock = 0;
  attackWindup = 0;
  attackShots = 0;
  attackReadyAt = 0;
  /** Free slot for the running attack, so attacks never fight behaviours over `stage`. */
  attackStage = 0;
  readonly attackCooldowns = new Map<AttackDef, number>();
  /** Direction or point an attack locked at the end of its telegraph. */
  readonly aimDir = new THREE.Vector3(0, 0, 1);
  readonly aimPoint = new THREE.Vector3();
  /** Handle into the telegraph pool, or -1. */
  laser = -1;
  /** The wind-up of an attack that homes (`AttackDef.homes`) is on a Distraint Frame's pilot. */
  locksFrame = false;
  /** Sound that lasts as long as the attack: a minigun, a flame, a beam. */
  attackLoop: LoopHandle | null = null;
  /** Sound the body always makes: rotors, legs. */
  bodyLoop: LoopHandle | null = null;
  /** Shots since the last change of position. */
  shotsFired = 0;
  /** Earliest time it may run for cover again. */
  coverReadyAt = 0;

  squad: Squad | null = null;
  /** Bearing around the player this enemy tries to hold. */
  slotAngle = 0;
  /** Token flags, so a dying enemy can give its slot back. */
  holdsRanged = false;
  holdsMelee = false;

  // Damage state.
  readonly limbHp = new Map<GoreRegion, number>();
  plates: Plate[] = [];
  readonly maim: MaimState = { legs: 2, arms: 2, gunArm: true, offArm: true, head: true };
  /** Poise spent since it last recovered. Staggers when it passes the def's limit. */
  poise = 0;
  stagger = 0;
  /** What recent hits have done to its balance. Fades by itself. See reactions.ts. */
  shock = 0;
  /** Last bullet that got through, in world seconds. The killing round can arrive mid-reaction. */
  lastBulletAt = -Infinity;
  /** World time it may next be staggered. */
  reactAt = 0;
  /** How far a hit has put its aim off, 0..1, gone in a third of a second (`SPOIL` in reactions.ts). The deciding machine's alone. */
  shaken = 0;
  /** Seconds hits have put back the wind-up of the attack it is in. */
  attackLate = 0;
  /** Catch steps: where the hit is carrying the body, in m/s. Fades faster than a walk and slower than knockback. */
  readonly reel = new THREE.Vector3();
  /**
   * Reel and knockback that hits have added since its last step, and the world time they came at. It has not moved with
   * them yet, so a body that dies before its next step does not keep them. See `deathVelocity`.
   */
  readonly unmoved = new THREE.Vector3();
  unmovedAt = -1;
  /** Seconds until a stagger becomes a fall, and how hard. Zero if it is keeping its feet. */
  fallIn = 0;
  fallStrength = 0;
  fallBone = 0;
  /** Gore has the body. Nothing here moves or poses it until it comes back. */
  downed = false;
  /**
   * Gore has its bones on its feet on its muscles and it is still in the fight (gore overhaul 2, stage 4a; gore's
   * `DownedBody.led`): the AI runs as on any enemy, `position` and `yaw` are the truth and gore's body follows them, and
   * nothing here places the root or runs the animator. `bodyStrength` is how strictly the body follows, 0..1 (1 for any
   * body not on its muscles), and gates what it may do (`mayAim`, `moveShare` in gore/stand.ts).
   */
  physical = false;
  bodyStrength = 1;
  /** Seconds of get-up left once it has. */
  rising = 0;
  /** Largest recent share of health lost. A stagger can take a few steps before it becomes a fall. */
  fallDamage = 0;
  fallDamageAt = -Infinity;
  /** How long this get-up runs, and how long it stands there after, for when gore gives it back. */
  riseSeconds = 0;
  dazeSeconds = 0;
  blood = 0;
  /** HP per second lost through open stumps. */
  bleed = 0;
  /** HP still to bleed from flechette holes (AMMO.flechette), drained in EnemyManager.updateStatus. */
  darts = 0;
  /** Co-op guest: health its own player's hits should take once the host has answered them (net/world/hits.ts). */
  owed = 0;
  /**
   * Co-op guest: when (`performance.now()`) this player's own hit dropped this copy for dead ahead of the host's word
   * (net/world/hits.ts, kill prediction), 0 when it has not. It lies until the host answers that hit.
   */
  predead = 0;
  burnTick = 0;
  burnEmitter: EmitterHandle | null = null;
  /** Its fire has caught and been heard to: the sizzle plays once a fire, not once a frame. */
  alight = false;
  /** 0..1 how much of the skin has blackened. It stays after the fire goes out. */
  charred = 0;
  /** Warden shield hit points. */
  ward = 0;
  wardBy: Enemy | null = null;
  wardVisual = -1;
  /** Speed multiplier from a Warden's aura, faded by the aura tick. */
  buff = 0;
  /** Riot shield is still up. */
  shield = false;
  /** Seconds the riot shield stance has been kicked wide open (frontal shots bypass shield). */
  shieldBroken = 0;
  /** Short-memory strain accumulated on the riot shield (0..SHIELD_TUNING.strainThreshold); drains linearly back to 0. */
  shieldStrain = 0;
  /** Explicit uninterrupted Flail LMG hit streak on the riot shield. Resets on any pause > flailMaxGapSeconds or reload. */
  shieldFlailCount = 0;
  /** World time of the last Flail hit on the riot shield. */
  shieldFlailAt = -99;
  /** Rolling history of the last 2 katana swing times on the riot shield (for 3 swings in 1.5 s stance break). */
  shieldSwordT0 = -99;
  shieldSwordT1 = -99;
  /** World time and weapon source when the shield shattered on a stopped blast, so remaining pellets of that same pull don't leak onto the man. */
  shieldShatteredAt = -99;
  shieldShatterSource = '';
  /** True once a Gaff harpoon has pinned the riot shield to this enemy's chest. */
  shieldPinned = false;

  /** Set after the killing blow while the body plays out a death: a drone's crash, a boss's last act. */
  dying = 0;
  dyingKind: 'none' | 'crash' | 'boss' = 'none';
  /**
   * Given his death blow and only waiting to fall (an execution's man left bleeding out on his knees past the player's
   * release, `ExecScene.ragdollAt` in its tail): still alive, but a wave does not wait on him.
   */
  doomed = false;
  /** Distance tier for animation and think rates. */
  lod = 0;
  /**
   * Co-op host: the player this enemy is after, as of its last update (net/world/targeting.ts `select`). Null alone, on a
   * guest, and until it has picked one: then it is the one player. What runs outside its own update and is about "the
   * player" (what it sees, where its squad goes, who its spotter paints) asks this.
   */
  quarry: PlayerSystem | null = null;
  boss: BossController | null = null;
  /** A swordsman's blade (overtime/bosses/duel): it meets hits and rockets before his plates do. Null for everyone else. */
  blade: Bladework | null = null;
  /** Bomber, burner and rocketeer tanks have blown. Stops a chain from firing twice. */
  tankBlown = false;
  /** Whoever is finishing him has hold of him, or has torn the tanks off him: they do not go up. */
  tankSafe = false;
  /** His head is what the kill takes: no dying line, no last groan. */
  noLastBreath = false;
  /** Ignored by ally targeting and enemy aggro (e.g. cuffed/scripted NPCs). */
  nonHostile = false;
  outOfIt = false;
  /** Skips normal AI think/behaviour/attack ticks while keeping locomotion, hitboxes, wounds, gore, and ragdoll. */
  scriptedNpc = false;
  /** Walking with the player, in cuffs: a mission's sweep of everyone left on the map does not take him (campaign/host.ts). */
  escorted = false;
  /** Optional per-hit filter; returning false drops the hit before any damage, wounds, or reactions. */
  damageFilter: ((d: DamageInfo) => boolean) | null = null;
  /** Optional HUD display name overriding ENEMY_NAMES[id] (e.g. 'HADREK QUIST'). */
  displayName?: string;
  /** Optional named health segments for multi-segment bosses (e.g. Provost Marshal). */
  bossSegments?: readonly BossSegmentState[];
  /** An Elite's moving parts (outpost/elite/body.ts): barrels, shield wings. Null for everyone else. */
  eliteBody: EliteBody | null = null;
  /** A fire coating (outpost/elite/survivalFire.ts): how fire treats him now. Null for everyone else. */
  burnRules: BurnRules | null = null;
  /** Which subtype he is, as a place in `VARIANT_IDS` plus one (0: an ordinary man, untouched), and how he was issued (outpost/variants). */
  variantCode = 0;
  variantLook = 0;
  /** The dressings on him, a bit a bone (characters/bandages.ts). Crosses to co-op guests. */
  bandages = 0;
  /** How much blood has come through each of them, two bits a bone. */
  soaks = 0;
  /** And the patches over single holes, a number each (`packPatch`). */
  readonly patches: number[] = [];
  /** Blasts his bomb suit has soaked up lately, and when the last one came (`EnemyDef.suit`). */
  rocked = 0;
  rockedAt = 0;
  /** Share of a flash's daze he takes (shuttered visors, outpost/elite/survivalAdapt.ts). */
  flashScale = 1;

  reset(): void {
    this.position.set(0, 0, 0);
    this.velocity.set(0, 0, 0);
    this.center.set(0, 0, 0);
    this.yaw = 0;
    this.health = this.maxHealth = this.armor = 0;
    this.alive = false;
    this.score = 0;
    this.isBoss = false;
    this.frozen = this.burning = this.bolted = 0;
    this.burnRate = 1;
    this.stickyBurn = this.burnCooked = this.burnCollapseAt = 0;
    this.directBurn = false;
    this.burnKind = 'fire';
    this.burnt = false;
    this.burnHeld = 0;
    this.burnContactUid = this.burnContactSince = 0;
    this.burnSpreadSpent = false;
    this.searedAt = this.searedLurch = 0;
    this.soaked = 0;
    this.burnRollAt = this.burnRolling = this.burnSurvivorUntil = 0;
    this.burnSurvivor = false;
    this.damageMul = this.speedMul = 1;
    this.dist = this.pathDist = 999;
    this.hasLos = this.inView = false;
    this.losAt = this.aimedAt = this.pressure = 0;
    this.lastDodgeAt = -99;
    this.thinkAt = this.barkAt = this.painAt = this.clutchAt = 0;
    this.mode = 'flow';
    this.face = 'move';
    this.pace = 1;
    this.moveTarget.set(0, 0, 0);
    this.orbitRadius = 6;
    this.orbitDir = 1;
    this.weave = this.weavePhase = 0;
    this.side = 1;
    this.desired.set(0, 0, 0);
    this.push.set(0, 0, 0);
    this.groundY = 0;
    this.combatBounds = null;
    this.airborne = this.ballistic = this.pinned = this.dummy = this.footbound = this.carried = false;
    this.bailout = undefined;
    this.verticalSpeed = this.flightLeft = 0;
    this.leapTarget.set(0, 0, 0);
    this.stuck = this.flowUntil = this.probeAt = 0;
    this.gaitPhase = 0;
    this.bestPath = Infinity;
    this.bestPathAt = 0;
    this.windowStart.set(0, 0, 0);
    this.lastBumpAt = -99;
    this.hazardTick = 0;
    this.entrance = 'none';
    this.entranceTime = 0;
    this.behaviours = [];
    this.behaviour = null;
    this.behaviourUntil = this.timerA = this.timerB = this.stage = 0;
    this.attacks = [];
    this.attack = null;
    this.attackPhase = 'idle';
    this.attackClock = this.attackWindup = this.attackShots = this.attackReadyAt = this.attackStage = 0;
    this.attackCooldowns.clear();
    this.laser = -1;
    this.attackLoop = this.bodyLoop = null;
    this.shotsFired = this.coverReadyAt = 0;
    this.squad = null;
    this.slotAngle = 0;
    this.holdsRanged = this.holdsMelee = false;
    this.limbHp.clear();
    this.plates = [];
    this.maim.legs = this.maim.arms = 2;
    this.maim.gunArm = this.maim.offArm = this.maim.head = true;
    this.poise = this.stagger = this.blood = this.bleed = this.darts = this.burnTick = this.charred = 0;
    this.shock = this.reactAt = this.fallIn = this.fallStrength = this.fallBone = 0;
    this.lastBulletAt = -Infinity;
    this.shaken = this.attackLate = 0;
    this.reel.set(0, 0, 0);
    this.unmoved.set(0, 0, 0);
    this.unmovedAt = -1;
    this.downed = false;
    this.physical = false;
    this.bodyStrength = 1;
    this.fallDamage = 0;
    this.fallDamageAt = -Infinity;
    this.rising = this.riseSeconds = this.dazeSeconds = 0;
    this.owed = 0;
    this.predead = 0;
    this.burnEmitter = null;
    this.alight = false;
    this.ward = 0;
    this.wardBy = null;
    this.wardVisual = -1;
    this.buff = 0;
    this.shield = false;
    this.shieldBroken = 0;
    this.shieldStrain = 0;
    this.shieldFlailCount = 0;
    this.shieldFlailAt = -99;
    this.shieldSwordT0 = -99;
    this.shieldSwordT1 = -99;
    this.shieldShatteredAt = -99;
    this.shieldShatterSource = '';
    this.shieldPinned = false;
    this.dying = 0;
    this.dyingKind = 'none';
    this.doomed = false;
    this.lod = 0;
    this.quarry = null;
    this.boss = null;
    this.blade = null;
    this.tankBlown = false;
    this.tankSafe = false;
    this.noLastBreath = false;
    this.nonHostile = this.outOfIt = false;
    this.scriptedNpc = false;
    this.escorted = false;
    this.damageFilter = null;
    this.displayName = undefined;
    this.bossSegments = undefined;
    this.eliteBody = null;
    this.burnRules = null;
    this.flashScale = 1;
    this.variantCode = this.variantLook = this.bandages = this.soaks = this.rocked = this.rockedAt = 0;
    this.patches.length = 0;
  }
}
