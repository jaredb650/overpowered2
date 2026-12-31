/**
 * Everything with travel time. Each projectile sweeps a ray along its whole step, so nothing tunnels
 * at any frame rate, and all of them share one fixed pool with oldest-out eviction.
 */
import { piercesShields } from '../enemies/outpost/elite/shield';
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { bladesOut, type Bladework } from '../enemies/bladework';
import { CG, type CharacterInstance, type Ctx, type CorpseHit, type ExplosionKind, type LoopHandle, type RayHit, type SeveredLimb, type SurfaceImpact } from '../core/contracts';
import { toldKill, type Bore, type ChargeKind, type DamageResult, type EnemyInstance, type ExplosionSpec, type GrenadeReturn, type MissileTarget, type ProjectileSpec, type ProjectileTrail, type ShotSpec, type Team } from '../core/gameplay';
import { clamp, rand } from '../core/math';
import type { GoreRegion } from '../characters/rig';
import type { Combat, GuardResult } from './Combat';
import { EXPLOSIONS, SHAPED_CHARGE, SURFACE_SOUND, TUNING } from './data';
import { KATANA_PARRY, KATANA_RICOCHET } from './melee/data';
import { cutPoint, guardCovers } from './melee/deflect';
import { resolveParryProjectileTarget } from './melee/parry';
import { resolveRicochetDirection, tankShellReturnDirection } from './melee/ricochet';
import { deflectFx } from './melee/show';
import { bulletImpact, nearMiss } from './bulletAudio';
import { bulletScale, bulletSurface } from './roundImpact';
import { closestSegmentPoints } from './geometry';
import { boreThrough } from './bore';
import { damageKept, loadBudget, makeBudget, passBody, passWall, wallExit, type Budget } from './penetration';
import { retarget, turnToward, weave } from './swarm';
import { helixOffset, type HelixSpec } from './helix';
import { ROCKET_LASER } from './laser';
import { ProjectileVisuals } from './ProjectileVisuals';
import { CHARGES, lies, special } from './chargeData';
import { clearVolleys, fireCharge, hullNear, seatCharge, stepVolleys, watchCharge } from './charges';
import { flakBurst, flakFuze, nearestAhead } from './flak';
import { WpCloud } from './wp';
import { AcidPuddleSystem } from './acid';
import { QuiverFields } from './quiverFields';
import { jumboBlast } from './quiverEndings';
import { QUIVER_MODS } from './quiverMods';
import { HOLD_BONE, HOLD_NONE, Hold, boneOnBody, carrierLinks, carrierOf, seat } from './hold';
import { checkAerialClusterAirburst, checkClusterStandoff, detonateAerialCluster, detonateCluster } from './cluster';
import { THROWBACK, announceReturn, isFlashSource, safeThrowbackFuse, throwbackPriority, type IncomingGrenade, type ThrowbackResult } from './throwback';
import {
  QPHASE, clearQuiverState, createQuiverState, endQuiverRound, guideQuiverMissile, initQuiverProjectile,
  afterQuiver, landCosmeticQuiver, lodgeCosmeticFuse, noteFuseDeath, onQuiverEnemyHit, onQuiverWorldHit, preStepQuiver, quiverStays,
  stepLodgedFuse, type QuiverState,
} from './quiverRounds';
import { isGuest } from '../core/coop';
import { ArcStormPool } from './lanceArcStorm';
import { ImplosionPool } from './lanceImplosion';
import { LANCE_MODS, type LanceComboVariant } from './lanceMods';
import { shieldBlocksAngleAndRegion } from '../enemies/shieldRules';

const MAX_PROJECTILES = 256;
/** Seconds a planted charge that lost its hold has to land again before it goes off where it is. */
const DROP_LIFE = 20;
const UP = new THREE.Vector3(0, 1, 0);
const HELIX_SMOKE_STEP = 0.4;
/** Metres between volumetric smoke billows along an aircraft missile contrail. */
const MISSILE_SMOKE_STEP = 4.2;
const PLAYER_RADIUS = 0.45;
const WHIZZ_RADIUS = 3;
const GRENADE_RADIUS = 0.11;
/** Minimum game-clock seconds between bounce clinks on one grenade, so a final settle never machine-guns. */
const GRENADE_CLINK_GAP = 0.06;
/** Seconds a co-op guest's returned grenade waits for the host's word before it is given up (`returnVerdict`). */
const RETURN_WAIT = 4;
/** Seconds a friend's frag is ahead of its copy on the host: the way here, taken off what an enemy thinks is left. */
const COPY_LEAD = 0.2;
/** A shot passing this close to a live grenade or rocket hits it. Generous, because it is a trick shot. */
const SHOOTABLE_RADIUS = 0.42;
/** Rockets go off this close to a body, so a skimming hit still reads as a hit. */
const PROXIMITY = 0.75;
/** Metres from the middle of a swordsman at which his blade can reach a rocket, and what one he has turned is worth. */
const BLADE_REACH = 1.15;
const TURNED = { damage: 42, radius: 3.6 } as const;
/** Metres past this frame's move a rocket looks for a body it is on course to hit. Past anything the fuse can reach from. */
const ON_COURSE = PROXIMITY + 1;
/** Rings and puffs hold this spacing during a hit-stop, when the clock runs but the shell barely moves. */
const MIN_TRAIL_SPACING = 0.5;
/** Co-op guest: seconds after a stake stops in a body the host's word of the kill may still nail it up. */
const LATE_PIN = 1.5;
const MAX_PENDING_PINS = 8;
/** Metres an exploding bolt's centre stands back out of what it stuck in: its nose in, the shaft and its light out. */
const BOLT_SINK = 0.28;
/** Bodies one penetrating round can meet in a single step. */
const MAX_SWEEP = 12;
/** The `plasma` trail: metres of path between its sparks and between its rings, and seconds of flight before either. */
const PLASMA_WAKE = 1.4;
const PLASMA_RING = 4.2;
const PLASMA_WAKE_AFTER = 0.05;

interface SweptHit {
  surface?: SurfaceImpact;
  enemy: EnemyInstance;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  bone: number;
  region: GoreRegion;
}

/** A pin waiting for the frame after the stake struck. CorpseHits are ring-allocated, so this keeps its own copy. */
interface PendingPin {
  hit: CorpseHit;
  anchor: THREE.Vector3;
}

export type ProjectileKind = Exclude<ProjectileSpec['kind'], 'flame'>;

export interface Projectile {
  live: boolean;
  serial: number;
  kind: ProjectileKind;
  team: Team;
  damage: number;
  bossDamage: number | undefined;
  source: string;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  gravity: number;
  life: number;
  fuse: number;
  homing: number;
  trail: ProjectileTrail;
  ringClock: number;
  smokeClock: number;
  lastTrail: THREE.Vector3;
  /** Where the mesh is drawn relative to the true path. Shrinks to zero so shots leave the muzzle but fly true. */
  visualOffset: THREE.Vector3;
  visualHold: number;
  whizzed: boolean;
  resting: boolean;
  spin: number;
  gib: boolean;
  severMult: number;
  force: number;
  headshotMult: number;
  killStop: number;
  explosive: boolean;
  blastRadius: number;
  blastDamage: number;
  blastKind: ExplosionKind;
  blastInstakill: boolean;
  blastSelf: number | undefined;
  blastPush: number | undefined;
  /** Stake only: it has already nailed something, so it just carries on to the wall. */
  pinned: boolean;
  /**
   * An exploding bolt (a stake with a `fuse`) that has stuck: `resting`, and goes with this bone when it stuck in a body,
   * at `stuckLocal` along `stuckAxis` in its space. `stuckNormal` is the face of a wall it is in, zero in a body.
   */
  stuckBone: THREE.Object3D | null;
  /** What a planted sticky bomb or satchel charge holds on to and goes with: a body's bone, a cut limb, a vehicle (hold.ts). */
  hold: Hold;
  stuckLocal: THREE.Vector3;
  stuckAxis: THREE.Vector3;
  stuckNormal: THREE.Vector3;
  /** Milkor MGL sticky bomb: adheres to world geometry or enemies and awaits remote/swap detonation. */
  sticky: boolean;
  /** Enemy this sticky charge is planted on (satchel/MGL), its uid, and whether it landed on an active frontal shield. */
  stuckEnemy: EnemyInstance | null;
  stuckEnemyUid: number;
  stuckOnShield: boolean;
  /**
   * The satchel's kind (charges.ts), null for the plain one and everything else. `inward`: a shaped charge on a man or a machine,
   * so its jet goes into what it is on. `chargeClock`: seconds to its next look for someone to set it off. A claymore's way is
   * `tripDir`, a shaped charge's beam `tripLen` and `tripEnd`, and either is `tripArmed` as a tripwire rocket is.
   */
  charge: ChargeKind | null;
  inward: boolean;
  chargeClock: number;
  /** What walls take its blast for (ExplosionSpec.wreck). */
  blastWreck: string | undefined;
  /** A vehicle charge whose remote detonation is resolved on the host. */
  vehicleSticky: boolean;
  popPending: boolean;
  /** Set off together with other charges: the frames until its turn. 0 is not set off. */
  goesIn: number;
  /** Beeps it has given, and seconds left of the light that blinks with each. */
  beeps: number;
  blink: number;
  /** Direct damage already spent on this enemy, so a stake does not hit one body twice. */
  lastHit: number;
  /** The swordsman who has had his one chance to turn this (`bladeTurn`), by uid. */
  metBlade: number;
  /** Penetration it has left. `full` 0 on everything that stops where it lands. */
  budget: Budget;
  /** True once this projectile has penetrated at least one wall/cover collider. */
  throughWall: boolean;
  /** Damage it left the barrel with: what it deals now is this times what its budget keeps. */
  baseDamage: number;
  armorPiercing: boolean;
  /** A guided missile's mark. Null on everything else, and on a missile flying dumb. */
  target: MissileTarget | null;
  /** Radians a second; above 0 makes it a guided missile. */
  turnRate: number;
  /** The line a guided missile with no mark flies and weaves about: its launch heading, or its heading when its mark died. */
  line: THREE.Vector3;
  steerDelay: number;
  weave: number;
  weavePhase: number;
  helix: HelixSpec | null;
  helixData: HelixSpec;
  helixTravel: number;
  helixRight: THREE.Vector3;
  helixUp: THREE.Vector3;
  helixOffset: THREE.Vector3;
  accel: number;
  topSpeed: number;
  /** Seconds since launch. */
  age: number;
  /** Drawn size. */
  size: number;
  /** Steers for ROCKET_LASER while it is on. */
  wired: boolean;
  blastScale: number | undefined;
  /** The kind of blast it is drawn as, when not `blastKind`. */
  blastLook: ExplosionKind | undefined;
  blastShake: number | undefined;
  /** Co-op: a call-in copy's round (ProjectileSpec.ghost), and whether this round's blast is drawn by the other screens' copies. */
  ghost: boolean;
  blastMirrored: boolean;
  /** An enemy soldier's grenade: its tag in squad chatter's ledger (ExplosionSpec.throwTag), 0 for none. */
  blastTag: number;
  /** An autocannon flak shell: a proximity fuze, and its blast is the flak's air burst and cone (flak.ts). */
  flak: boolean;
  /** White phosphorus rocket warhead: spawns a 6 m burning cloud for 12 s on detonation (wp.ts). */
  wp: boolean;
  /** Howitzer cluster shell: bursts ~7 m short of targets/walls into an 18-bomblet carpet (cluster.ts). */
  cluster: boolean;
  /** The Rocket's thermobaric round: drawn with its own warhead (ProjectileVisuals). Its blast is its `blastKind`. */
  thermo: boolean;
  /** Heavy bomber CBU-105 aerial cluster canister: bursts ~28 m above ground into 52 heavy AP submunitions. */
  aerialCluster: boolean;
  /** BLU-121/B thermobaric fuel-air warhead: juiced-up howitzer blast, Tier-3 destruction, massive knockback. */
  thermobaric: boolean;
  /** Modeled aerial gravity bomb (Mk-82 / Mk-84 HE or BLU-27 napalm canister) with falling whistle audio. */
  bomb: boolean;
  /** Positional falling whistle loop attached to aerial bombs; stopped immediately on detonation/retire. */
  whistleLoop: LoopHandle | null;
  /** BLU-27 incendiary napalm bomb: spreads a burning napalm carpet on detonation. */
  napalm: boolean;
  /** Mk-82 Snake-Eye retarded parachute bomb: deploys drag chute after release to shed forward speed for safe low-level bombing. */
  chute: boolean;
  /** Sideways speed lost to the air, a second (ProjectileSpec `drag`). */
  drag: number;
  /** A bomb that breaks its way down through roofs (ProjectileSpec `bore`). */
  bore: Bore | null;
  /** How many things it has gone through so far. */
  bored: number;
  /**
   * Co-op: a copy of a projectile another browser owns: an enemy's on a guest, or a friend's round (ProjectileSpec.cosmetic).
   * It flies, trails, sticks, beeps and bursts here as the real one does there, stepped under `Combat.watching`, and hurts
   * and blows up nothing. The real one's blast comes from its owner (`boom`).
   */
  cosmetic: boolean;
  /** Co-op: the host's number for this enemy projectile (0: none), so its end can be told to the other screens. */
  netId: number;
  /** The laser a wired rocket steers for: the player's own (ROCKET_LASER), or the friend's whose rocket it is. */
  laser: { on: boolean; at: THREE.Vector3 };
  /** Co-op: the number a player's own round goes by between screens (ProjectileSpec.tag), 0 for none. */
  tag: number;
  /** Initial fuse seconds at spawn (for normalized grenade warning countdown rings). */
  initialFuse: number;
  /** Game-clock timestamp (`ctx.time.elapsed`) of the last bounce clink played by this grenade. */
  lastClinkAt: number;
  /** True once the player has snatched or batted this enemy grenade back. */
  thrownBack: boolean;
  /** Kept on this projectile until it explodes, even across a co-op return verdict. */
  trick?: ExplosionSpec['trick'];
  /** An enemy's grenade: the uid of the man who threw it (ProjectileSpec.thrower), 0 for none. */
  thrower: number;
  /**
   * Co-op guest: the host's number for the enemy grenade this one was sent back from (0 for none), and whether the host has
   * still to say it is this player's (`projok`). Until it does, it flies but cannot go off: one grenade, one blast.
   */
  returnedNet: number;
  awaiting: boolean;
  /** Seconds left to wait for the host's word; past it the grenade goes quietly. */
  awaitLeft: number;
  /** Programmed airburst distance in metres (OICW 20 mm smart grenade or Rocket Airburst fuze), 0 when impact-only. */
  airburstDist: number;
  /** Cumulative distance travelled along flight path in metres (used by programmed airburst). */
  traveled: number;
  /** Pooled Quiver mod state (weapons/quiverRounds.ts). */
  quiver: QuiverState;
  /** Lance plasma ball mod (`lanceArc` / `lanceImplosion`), null for plain or sticky. */
  lanceMod: 'arc' | 'implosion' | null;
  /** Seconds until next Arc Ball zap tick. */
  arcClock: number;
  /** Previous frame position for swept Lance Beam × Plasma Ball combo checks. */
  prevPosition: THREE.Vector3;
  /** Internal: sticky combo scatter sub-charges skip Beam × Ball re-triggering. */
  noCombo: boolean;
  /** Rocket tandem warhead (`rocketTandem`): precursor strips riot shields & armour plates before main charge. */
  tandem: boolean;
  tandemFired: boolean;
  /** Rocket bunker buster (`rocketBunker`): pierces 1 wall and detonates on far side. */
  bunker: boolean;
  bunkerBreached: boolean;
  /** The Rocket's oversize round (`rocketSiege`), with whichever warhead. */
  siege: boolean;
  /** Rocket tripwire (`rocketTripwire`): sticks to wall, arms laser beam, detonates when enemy crosses. */
  tripwire: boolean;
  tripArmed: boolean;
  tripEnd: THREE.Vector3;
  tripDir: THREE.Vector3;
  tripLen: number;
  /** Who fired this projectile (e.g. enemy tank for `tank_cannon`), so katana deflection sends tank shells back at them. */
  shooter: MissileTarget | null;
  /** Where this projectile was spawned from (fallback return point if shooter is unavailable). */
  spawnOrigin: THREE.Vector3;
  /** Co-op host: lobby id of remote player who deflected this projectile, so damage and kills credit to them. */
  creditOwner: string | null;
}

function createProjectile(): Projectile {
  return {
    live: false, serial: 0, kind: 'bullet', team: 'player', damage: 0, bossDamage: undefined, source: '',
    position: new THREE.Vector3(), velocity: new THREE.Vector3(), gravity: 0, life: 0, fuse: 0, homing: 0,
    trail: 'none', ringClock: 0, smokeClock: 0, lastTrail: new THREE.Vector3(),
    visualOffset: new THREE.Vector3(), visualHold: 0, whizzed: false, resting: false, spin: 0,
    gib: false, severMult: 1, force: 0, headshotMult: 2, killStop: 0,
    stuckBone: null, hold: new Hold(), stuckLocal: new THREE.Vector3(), stuckAxis: new THREE.Vector3(), stuckNormal: new THREE.Vector3(), sticky: false,
    stuckEnemy: null, stuckEnemyUid: 0, stuckOnShield: false, beeps: 0, blink: 0,
    vehicleSticky: false, popPending: false, goesIn: 0, charge: null, inward: false, chargeClock: 0, blastWreck: undefined,
    explosive: false, blastRadius: 0, blastDamage: 0, blastKind: 'rocket', blastInstakill: false,
    blastSelf: undefined, blastPush: undefined, pinned: false, lastHit: -1, metBlade: -1,
    budget: makeBudget(), throughWall: false, baseDamage: 0, armorPiercing: false,
    target: null, turnRate: 0, line: new THREE.Vector3(), steerDelay: 0, weave: 0, weavePhase: 0, accel: 0, topSpeed: 0, age: 0, size: 1, wired: false,
    blastScale: undefined, blastLook: undefined, drag: 0, bore: null, bored: 0, blastShake: undefined, flak: false, wp: false, cluster: false, thermo: false, aerialCluster: false, thermobaric: false, bomb: false, whistleLoop: null, napalm: false, chute: false, cosmetic: false, netId: 0, laser: ROCKET_LASER, tag: 0, ghost: false, blastMirrored: false, blastTag: 0,
    initialFuse: 0, lastClinkAt: -Infinity, thrownBack: false, thrower: 0, returnedNet: 0, awaiting: false, awaitLeft: 0, airburstDist: 0, traveled: 0,
    quiver: createQuiverState(),
    lanceMod: null, arcClock: 0, prevPosition: new THREE.Vector3(), noCombo: false,
    tandem: false, tandemFired: false, bunker: false, bunkerBreached: false, siege: false,
    tripwire: false, tripArmed: false, tripEnd: new THREE.Vector3(), tripDir: new THREE.Vector3(), tripLen: 0,
    shooter: null, spawnOrigin: new THREE.Vector3(), creditOwner: null,
    helix: null, helixData: { phase: 0, reach: 0, radius: 0, pitch: 0, startRadius: 0, convergence: 0 }, helixTravel: 0, helixRight: new THREE.Vector3(), helixUp: new THREE.Vector3(), helixOffset: new THREE.Vector3(),
  };
}

const DEFAULT_TRAIL: Record<ProjectileKind, ProjectileTrail> = {
  rocket: 'smoke', shell: 'rings', grenade: 'none', bullet: 'none', plasma: 'sparks', stake: 'none', acid: 'acid',
};

const DEFAULT_LIFE: Record<ProjectileKind, number> = {
  rocket: 6, shell: 5, grenade: 8, bullet: 5, plasma: 5, stake: 3, acid: 6,
};

export class Projectiles {
  private readonly free: Projectile[] = [];
  private readonly live: Projectile[] = [];
  private serial = 0;
  readonly visuals: ProjectileVisuals;

  private readonly dir = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly exit = new THREE.Vector3();
  private readonly contact = new THREE.Vector3();
  private readonly exitNormal = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private readonly nearby: EnemyInstance[] = [];
  /** Pooled scratch vectors & shot specs for rocket airburst shrapnel, tandem precursor, and tripwire crossing checks. */
  private readonly tripMid = new THREE.Vector3();
  private readonly tripNormal = new THREE.Vector3();
  private readonly tripTargets: EnemyInstance[] = [];
  private readonly airburstFrag: ShotSpec = {
    damage: 0, source: 'rocket', team: 'player', maxDistance: 14, force: 10, severMult: 1.8, type: 'pellet', tracer: 'heavy', impactScale: 0.9,
  };
  /** A missile's retarget candidates: the enemies near it, then every live vehicle and aircraft. */
  private readonly candidates: MissileTarget[] = [];
  private readonly hulls: MissileTarget[] = [];
  private readonly want = new THREE.Vector3();
  private readonly swept: SweptHit[] = [];
  private readonly pendingPins: PendingPin[] = [];
  private pendingCount = 0;
  private readonly shotResult = { projectile: null as unknown as Projectile, at: 0 };
  /** The `flashbang:bang` payload, reused. */
  private readonly bang = { position: new THREE.Vector3(), by: 0, returned: false };
  private readonly ahead: [number, number] = [Infinity, 0];
  private readonly wallHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  /** The rocket fuse's look ahead (`solidAhead`): its own, so it never overwrites `wallHit` mid-step. */
  private readonly aheadHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private readonly steerTargets: import('../core/gameplay').VehicleRadarTarget[] = [];
  private readonly blastSpec: ExplosionSpec = {
    radius: 0, damage: 0, kind: 'rocket' as ExplosionKind, source: '', team: 'player' as Team,
    instakill: undefined as boolean | undefined, selfDamage: undefined as number | undefined,
    playerPush: undefined as number | undefined, normal: undefined as THREE.Vector3 | undefined,
    scale: undefined as number | undefined, shake: undefined as number | undefined,
    cosmetic: undefined as boolean | undefined, mirrored: undefined as boolean | undefined, throwTag: undefined as number | undefined,
    worldObject: undefined as boolean | undefined,
  };
  private readonly deflectCut = new THREE.Vector3();
  private readonly deflectDir = new THREE.Vector3();
  private readonly deflectVel = new THREE.Vector3();
  private readonly remoteDeflectCut = new THREE.Vector3();
  private readonly remoteDeflectFwd = new THREE.Vector3();
  private readonly returnedPos = new THREE.Vector3();
  private readonly lookaheadList: Projectile[] = [];
  private readonly lookA = new THREE.Vector3();
  private readonly lookB = new THREE.Vector3();
  private readonly lookVel = new THREE.Vector3();
  private readonly lookDir = new THREE.Vector3();
  private readonly deflectBlast: ExplosionSpec = {
    radius: 0, damage: 0, kind: 'rocket', source: 'sword_ricochet', team: 'player', selfDamage: 0,
  };
  private readonly returnedFlashSpec: ProjectileSpec = {
    origin: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    kind: 'grenade',
    team: 'player',
    damage: 0,
    source: THROWBACK.flashSource,
    tracer: 'heavy',
    explosion: { radius: 0, damage: 0, kind: 'grenade' },
  };
  private readonly deflectSpec: ProjectileSpec = {
    origin: this.deflectCut,
    velocity: this.deflectVel,
    kind: 'rocket',
    team: 'player',
    damage: 0,
    source: 'sword_ricochet',
    explosion: this.deflectBlast,
  };

  readonly wp: WpCloud;
  readonly acid: AcidPuddleSystem;
  readonly implosions: ImplosionPool;
  readonly arcStorms: ArcStormPool;
  /** What the Quiver's warheads leave going: rains, storms, fences, drills (quiverFields.ts). */
  readonly fields: QuiverFields;

  constructor(private readonly ctx: Ctx, private readonly combat: Combat) {
    this.visuals = new ProjectileVisuals(ctx);
    this.wp = new WpCloud(ctx);
    this.acid = new AcidPuddleSystem(ctx);
    this.implosions = new ImplosionPool(ctx);
    this.arcStorms = new ArcStormPool(ctx);
    this.fields = new QuiverFields(ctx, combat);
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      this.free.push(createProjectile());
    }
    for (let i = 0; i < MAX_SWEEP; i++) {
      this.swept.push({ enemy: null as unknown as EnemyInstance, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: 0, region: 'chest' });
    }
    for (let i = 0; i < MAX_PENDING_PINS; i++) {
      this.pendingPins.push({
        hit: { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: 0, region: 'chest' },
        anchor: new THREE.Vector3(),
      });
    }
  }

  init(): void {
    this.visuals.init();
    // What steers at the player (`steer`) and has not been drawn off by a decoy, for a Frame's pilot.
    this.ctx.events?.on?.('frame:threats', sink => {
      for (const p of this.live) {
        if (!p.live || p.team !== 'enemy' || p.kind !== 'rocket' || p.homing <= 0 || p.cosmetic) continue;
        if (this.ctx.decoys?.count && this.ctx.decoys.pickTarget(p.position, 80)) continue;
        sink.add(p.position, true);
      }
    });
    // Planted charges go with what they are on (hold.ts): a cut limb takes its charge, and each is put right as the frame is drawn.
    this.ctx.events?.on?.('gore:limb', e => this.limbOff(e.char, e.limb, e.mask));
    // A Delayed fuse a co-op teammate lodged in a body that is already dead on this screen still finds it (quiverRounds.ts).
    this.ctx.events?.on?.('enemy:killed', e => noteFuseDeath(e.enemy));
    this.ctx.render?.beforeDraw?.add(this.settle);
  }

  clear(): void {
    for (let i = this.live.length - 1; i >= 0; i--) this.retire(i);
    this.pendingCount = 0;
    this.wp.reset();
    this.acid.reset();
    this.implosions.clear();
    this.arcStorms.clear();
    this.fields.clear();
    this.visuals.clear();
  }

  get count(): number {
    return this.live.length;
  }

  /** Live projectiles, for tests. */
  get active(): readonly Projectile[] {
    return this.live;
  }

  /** `netId` is co-op's number for an enemy projectile the other screens fly a copy of (net/world/enemyFire.ts). */
  spawn(spec: ProjectileSpec, netId = 0): void {
    const kind = spec.kind as ProjectileKind;
    let p = this.free.pop();
    if (!p) {
      // Oldest-out: at the cap a new shot beats an old one that has probably left the fight. Never one that has already
      // ended this frame and is still being read (a MIRV bus making its children): it goes back to the pool by itself.
      let oldest = -1;
      for (let i = 0; i < this.live.length; i++) {
        const q = this.live[i]!;
        if (q.live && (oldest < 0 || q.serial < this.live[oldest]!.serial)) oldest = i;
      }
      if (oldest < 0) return;
      this.retire(oldest);
      p = this.free.pop()!;
    }
    p.live = true;
    p.serial = ++this.serial;
    p.kind = kind;
    p.team = spec.team;
    p.damage = spec.damage;
    p.bossDamage = spec.bossDamage;
    p.source = spec.source;
    p.position.copy(spec.origin);
    p.velocity.copy(spec.velocity);
    p.gravity = spec.gravity === undefined ? 0 : Math.abs(spec.gravity);
    p.life = spec.lifetime ?? DEFAULT_LIFE[kind];
    p.fuse = spec.fuse ?? 0;
    p.initialFuse = p.fuse;
    p.lastClinkAt = -Infinity;
    p.thrownBack = false;
    p.trick = undefined;
    p.thrower = spec.thrower ?? 0;
    p.returnedNet = 0;
    p.awaiting = false;
    p.awaitLeft = 0;
    p.homing = spec.homing ?? 0;
    p.trail = spec.trail ?? DEFAULT_TRAIL[kind];
    p.ringClock = p.smokeClock = 0;
    p.lastTrail.copy(spec.origin);
    p.whizzed = p.resting = false;
    p.spin = rand(0, 6.28);
    p.gib = spec.gib ?? false;
    p.severMult = spec.severMult ?? 1;
    p.force = spec.force ?? 0;
    p.headshotMult = spec.headshotMult ?? 2;
    p.killStop = spec.killStop ?? 0;
    p.pinned = false;
    p.lastHit = p.metBlade = -1;
    loadBudget(p.budget, kind === 'grenade' ? 0 : spec.penetrate, spec.bodyCost);
    p.throughWall = false;
    p.baseDamage = spec.damage;
    p.armorPiercing = spec.armorPiercing ?? false;
    p.target = spec.target ?? null;
    p.turnRate = spec.turnRate ?? 0;
    p.line.copy(spec.velocity).normalize();
    p.steerDelay = spec.steerDelay ?? 0;
    p.weave = spec.weave ?? 0;
    p.weavePhase = rand(0, 6.28);
    if (spec.helix) {
      const hd = p.helixData;
      hd.phase = spec.helix.phase;
      hd.reach = spec.helix.reach;
      hd.radius = spec.helix.radius;
      hd.pitch = spec.helix.pitch;
      hd.startRadius = spec.helix.startRadius;
      hd.convergence = spec.helix.convergence;
      p.helix = hd;
    } else {
      p.helix = null;
    }
    p.helixTravel = 0;
    p.helixOffset.set(0, 0, 0);
    if (p.helix) {
      p.helixRight.crossVectors(p.line, UP).normalize();
      p.helixUp.crossVectors(p.helixRight, p.line).normalize();
      helixOffset(p.helixOffset, p.helixRight, p.helixUp, p.helix, 0);
    }
    p.accel = spec.accel ?? 0;
    p.topSpeed = spec.topSpeed ?? 0;
    p.age = 0;
    p.size = spec.size ?? 1;
    p.wired = spec.wired ?? false;
    p.flak = spec.flak ?? false;
    p.wp = spec.wp ?? false;
    p.cluster = spec.cluster ?? false;
    p.thermo = spec.thermo ?? false;
    p.tandem = spec.tandem ?? false;
    p.tandemFired = false;
    p.bunker = spec.bunker ?? false;
    p.siege = spec.siege ?? false;
    p.bunkerBreached = false;
    p.tripwire = spec.tripwire ?? false;
    p.tripArmed = false;
    p.tripEnd.set(0, 0, 0);
    p.tripDir.set(0, 0, 0);
    p.tripLen = 0;
    p.aerialCluster = spec.aerialCluster ?? false;
    p.thermobaric = spec.thermobaric ?? false;
    p.bomb = spec.bomb ?? false;
    p.napalm = spec.napalm ?? false;
    p.chute = spec.chute ?? false;
    p.drag = spec.drag ?? 0;
    p.bore = spec.bore ?? null;
    p.bored = 0;
    p.whistleLoop = p.bomb
      ? (this.ctx.audio?.startLoop?.('bomb_whistle_loop', {
        position: p.position,
        volume: p.thermobaric ? 0.36 : 0.22,
        pitch: p.thermobaric ? 0.72 : p.napalm ? 1.38 : p.chute ? 1.04 : 1.28,
        doppler: true,
      }) ?? null)
      : p.siege
        // Slow enough to be heard coming: a low motor roar that goes with it.
        ? (this.ctx.audio?.startLoop?.('frame_thrust_loop', { position: p.position, volume: 0.5, pitch: 0.6, doppler: true }) ?? null)
        : null;
    p.cosmetic = spec.cosmetic ?? false;
    p.netId = netId;
    p.laser = spec.laser ?? ROCKET_LASER;
    p.tag = spec.tag ?? 0;
    p.sticky = spec.sticky ?? false;
    p.charge = spec.charge ?? null;
    p.inward = false;
    p.chargeClock = 0;
    // The way it was thrown, level: the same on every screen, so a friend's claymore faces the same way here.
    if (p.charge) p.tripDir.set(spec.velocity.x, 0, spec.velocity.z).normalize();
    p.blastWreck = spec.explosion?.wreck;
    p.stuckEnemy = null;
    p.stuckEnemyUid = 0;
    p.stuckOnShield = false;
    p.vehicleSticky = false;
    p.popPending = false;
    p.goesIn = 0;
    // Lance ball mods only ever apply to Lance plasma balls (defense in depth against shared-spec leaks).
    p.lanceMod = p.kind === 'plasma' && p.source === 'lance' ? (spec.lanceMod ?? null) : null;
    p.arcClock = 0;
    p.prevPosition.copy(spec.origin);
    p.spawnOrigin.copy(spec.origin);
    p.shooter = spec.shooter ?? null;
    p.creditOwner = spec.creditOwner ?? null;
    p.noCombo = spec.noCombo === true;
    p.airburstDist = spec.airburstDist ?? 0;
    p.traveled = 0;
    p.hold.clear();
    p.stuckBone = null;
    p.stuckNormal.set(0, 0, 0);
    p.visualHold = 0;
    p.visualOffset.set(0, 0, 0);
    if (spec.visualFrom) {
      p.visualOffset.subVectors(spec.visualFrom, spec.origin);
      p.visualHold = 0.12;
    }
    const blast = spec.explosion;
    p.explosive = !!blast;
    p.ghost = spec.ghost === true;
    p.blastMirrored = blast?.mirrored === true;
    p.blastTag = blast?.throwTag ?? 0;
    if (blast) {
      p.blastRadius = blast.radius;
      p.blastDamage = blast.damage;
      p.blastKind = blast.kind;
      p.blastInstakill = blast.instakill ?? false;
      p.blastSelf = blast.selfDamage;
      p.blastPush = blast.playerPush;
      p.blastScale = blast.scale;
      p.blastLook = blast.look;
      p.blastShake = blast.shake;
    }
    initQuiverProjectile(this.ctx, p, spec, this.live);
    this.visuals.tint(p, spec.tracer);
    this.live.push(p);
  }

  private retire(index: number): void {
    const p = this.live[index]!;
    p.live = false;
    if (p.whistleLoop) {
      p.whistleLoop.stop(0.04);
      p.whistleLoop = null;
    }
    // Co-op: the host's enemy projectile is gone, so its copies go too (a copy that ends says nothing).
    if (p.netId && !p.cosmetic) this.ctx.coop?.world?.projectileGone(p.netId);
    p.netId = 0;
    // A pooled missile must not keep a dead enemy reachable.
    p.target = null;
    p.shooter = null;
    p.creditOwner = null;
    p.stuckBone = null;
    p.stuckEnemy = null;
    p.stuckEnemyUid = 0;
    p.stuckOnShield = false;
    p.hold.clear();
    p.sticky = false;
    p.charge = null;
    p.throughWall = false;
    p.lanceMod = null;
    p.arcClock = 0;
    p.noCombo = false;
    p.airburstDist = 0;
    p.traveled = 0;
    p.wp = false;
    p.cluster = false;
    p.thermo = false;
    p.tandem = false;
    p.tandemFired = false;
    p.siege = false;
    p.bunker = false;
    p.bunkerBreached = false;
    p.tripwire = false;
    p.tripArmed = false;
    p.tripLen = 0;
    p.aerialCluster = false;
    p.thermobaric = false;
    p.bomb = false;
    p.napalm = false;
    p.chute = false;
    p.drag = 0;
    clearQuiverState(p.quiver);
    p.laser = ROCKET_LASER;
    const last = this.live.pop()!;
    if (index < this.live.length) this.live[index] = last;
    this.free.push(p);
  }

  update(dt: number): void {
    this.drainPins();
    this.wp.update(dt);
    this.acid.update(dt);
    this.implosions.update(dt, this.combat);
    this.arcStorms.update(dt, this.combat);
    this.fields.update(dt);
    stepVolleys(this.ctx, this.combat);
    const realDt = this.ctx.time.realDt;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]!;
      if (!p.live) {
        this.retire(i);
        continue;
      }
      p.life -= dt;
      p.prevPosition.copy(p.position);
      // A friend's round (co-op): everything it does this step is for the eye and the ear only.
      const watched = p.cosmetic;
      if (watched) this.combat.watching++;
      try {
        if (p.goesIn > 0 && --p.goesIn === 0) this.goOff(p);
        else if (p.kind === 'grenade') this.stepGrenade(p, dt);
        else if (p.resting) {
          if (p.quiver.active && p.quiver.phase === QPHASE.lodged) stepLodgedFuse(this.ctx, this.combat, p, dt);
          else if (p.tripwire) this.stepTripwire(p, dt);
          else if (p.sticky) this.stepSticky(p, dt);
          else this.stepBomb(p, dt);
        } else this.step(p, dt);
        if (p.live && p.life <= 0) this.expire(p);
        // Gone this step, by whatever way: the Ground runner's kick and the Chain bus's next missile.
        if (!p.live && p.quiver.active) afterQuiver(this.ctx, this.combat, p);
      } finally {
        if (watched) this.combat.watching--;
      }
      if (!p.live) {
        // A hit can retire others through a chain detonation, so find this one again by value.
        const at = this.live.indexOf(p);
        if (at >= 0) this.retire(at);
        i = Math.min(i, this.live.length);
        continue;
      }
      if (p.whistleLoop && p.siege) {
        p.whistleLoop.setPosition(p.position);
        if (p.resting) {
          p.whistleLoop.stop(0.1);
          p.whistleLoop = null;
        }
      } else if (p.whistleLoop) {
        // Classic falling aerial bomb pitch drop as it accelerates down toward impact.
        const fallFrac = clamp(p.age / 2.8, 0, 1);
        const startPitch = p.thermobaric ? 0.72 : p.napalm ? 1.38 : p.chute ? 1.04 : 1.28;
        p.whistleLoop.setPosition(p.position);
        p.whistleLoop.setPitch(startPitch - fallFrac * (p.chute ? 0.34 : p.thermobaric ? 0.28 : 0.66), 0.08);
        p.whistleLoop.setVolume(0.22 + clamp(p.age / 0.6, 0, 1) * 0.72, 0.08);
      }
      this.emitTrail(p, realDt);
    }
    this.visuals.draw(this.live, dt);
  }

  private expire(p: Projectile): void {
    if (p.vehicleSticky && !p.cosmetic && !p.popPending && this.requestVehiclePop(p)) return;
    if (p.popPending) {
      p.live = false;
      return;
    }
    // A modded Quiver round whose time runs out still goes off as its warhead (a braid, an air burst, a jet), not as a plain blast.
    if (p.quiver.active && this.endQuiver(p, undefined, null)) {
      if (!quiverStays(p)) p.live = false;
      return;
    }
    if (p.tripwire && p.resting) {
      if (p.tag !== 0 && !p.cosmetic) this.ctx.coop?.world?.landed(p.tag, p.position);
      p.live = false;
      return;
    }
    if (p.explosive) {
      if (p.sticky) this.shatterStuckShield(p);
      this.explode(p, undefined);
    }
    p.live = false;
  }

  /** Ends a modded Quiver round as its own warhead where it is (quiverRounds.ts `endQuiverRound`). False: a plain one. */
  private endQuiver(p: Projectile, normal: THREE.Vector3 | undefined, near: EnemyInstance | null): boolean {
    const dir = this.v.copy(p.velocity);
    if (dir.lengthSq() > 1e-6) dir.normalize();
    else dir.copy(p.quiver.lastDir);
    return endQuiverRound(this.ctx, this.combat, p, dir, normal, near, this.live);
  }

  /** The MIRV bus's children, made while their parent is being stepped. One function for the pool's life, not one a frame. */
  private readonly spawnChild = (spec: ProjectileSpec): void => this.spawn(spec);

  /** The motor: speeds a guided round up toward its top speed, once a frame, whoever steers it. */
  private accelerate(p: Projectile, dt: number): void {
    if (p.accel <= 0) return;
    const speed = p.velocity.length();
    if (speed < p.topSpeed && speed > 1e-3) p.velocity.multiplyScalar(Math.min(p.topSpeed, speed + p.accel * dt) / speed);
  }

  private step(p: Projectile, dt: number): void {
    const c = this.ctx;
    p.age += dt;
    if (p.wired) {
      if (p.laser.on) this.wire(p, dt);
    } else if (p.quiver.active) {
      // The motor pushes once a frame, then the round steers: SAM PN, Loiter climb/orbit/dive and Top attack in quiverRounds,
      // anything else the plain guide (which then leaves the speed alone).
      this.accelerate(p, dt);
      if (!guideQuiverMissile(c, p, dt)) {
        if (p.turnRate > 0) this.guide(p, dt, false);
        else if (p.homing > 0) this.steer(p, dt);
      }
    } else if (p.turnRate > 0) this.guide(p, dt);
    else if (p.homing > 0) this.steer(p, dt);
    if (p.gravity > 0) p.velocity.y -= p.gravity * dt;
    if (p.drag > 0) {
      const keep = Math.exp(-p.drag * dt);
      p.velocity.x *= keep;
      p.velocity.z *= keep;
    }
    if (p.chute && p.age > 0.12) {
      // Mk-82 Snake-Eye drag chute pops open 0.12s after release: sheds forward velocity rapidly and caps descent!
      const drag = Math.exp(-3.4 * dt);
      p.velocity.x *= drag;
      p.velocity.z *= drag;
      if (p.velocity.y < -26) p.velocity.y = -26;
    }

    const speed = p.velocity.length();
    if (speed < 1e-3) return;
    const dir = this.dir.copy(p.velocity).divideScalar(speed);
    let len = speed * dt;
    if (p.helix) {
      p.helixTravel += len;
      const next = helixOffset(this.want, p.helixRight, p.helixUp, p.helix, p.helixTravel);
      dir.multiplyScalar(len).add(next).sub(p.helixOffset);
      p.helixOffset.copy(next);
      len = dir.length();
      if (len > 0) dir.divideScalar(len);
    }
    if (len <= 0) return;

    if (p.quiver.active && preStepQuiver(c, this.combat, p, dir, len, this.spawnChild, this.live)) return;
    if (p.flak && this.flakFuze(p, dir, len)) return;
    if (p.aerialCluster && p.age >= 0.08 && this.aerialClusterFuze(p, dt)) return;
    if (!p.aerialCluster && p.cluster && this.clusterFuze(p, dir, speed, dt)) return;
    const airburstRemain = p.airburstDist > 0 ? p.airburstDist - p.traveled : Infinity;
    const checkLen = Math.min(len, Math.max(0, airburstRemain));
    const projWorldMask =
      p.quiver.active || p.homing > 0 || p.source === 'airstrike' || p.source === 'gunship_rocket' || p.source === 'overtime_jet_rocket'
        ? CG.World | CG.Air
        : CG.World;
    const wall = checkLen > 0
      ? (typeof c.physics.raycastInto === 'function'
        ? (c.physics.raycastInto(p.position, dir, checkLen, projWorldMask, this.wallHit) ? this.wallHit : null)
        : c.physics.raycast(p.position, dir, checkLen, projWorldMask))
      : null;
    const limit = wall ? wall.distance : checkLen;
    if (p.ghost) {
      // A call-in copy's round: it bursts on the first body or wall in its way, as its caller's does, and hurts neither.
      const body = p.team === 'player' && limit > 0 ? c.enemies.raycast(p.position, dir, limit) : null;
      if (body) {
        p.position.copy(body.point);
        if (p.explosive) this.explode(p, undefined);
        p.live = false;
        return;
      }
      if (!wall) {
        if (airburstRemain <= len) {
          p.position.addScaledVector(dir, Math.max(0, airburstRemain));
          this.detonateAirburst(p, dir);
          p.live = false;
          return;
        }
        p.position.addScaledVector(dir, len);
        p.traveled += len;
        return;
      }
      if (this.boredThrough(p, wall, dir)) return;
      p.position.copy(wall.point);
      if (p.explosive) this.explode(p, wall.normal);
      else if (p.kind === 'bullet') {
        const material = bulletSurface(c, wall, dir, this.contact);
        if (material) c.fx.impact(this.contact, wall.normal, material, bulletScale(p, 0.7));
      } else c.fx.impact(wall.point, wall.normal, wall.surface, 0.7);
      p.live = false;
      return;
    }

    if (limit > 0) {
      if (p.team === 'player') {
        // A stake that punched through stops short for this frame, so the next enemy on the line still gets swept.
        if (bladesOut.n > 0 && this.bladeTurn(p, dir, limit)) return;
        if (this.sweepEnemies(p, dir, limit, wall !== null)) return;
        if (p.kind === 'stake' && !p.cosmetic) this.sweepCorpses(p, dir, limit);
      } else if (this.shieldStop(p, dir, limit) || this.sweepPlayer(p, dir, limit)) {
        return;
      }
    }

    if (wall) {
      if (this.boredThrough(p, wall, dir)) return;
      this.hitWorld(p, wall);
      return;
    }
    if (airburstRemain <= len) {
      p.position.addScaledVector(dir, Math.max(0, airburstRemain));
      this.detonateAirburst(p, dir);
      p.live = false;
      return;
    }
    p.position.addScaledVector(dir, len);
    p.traveled += len;
    if (p.lanceMod === 'arc') this.stepArcBall(p, dt);
  }

  /** Lance Arc Ball (`lanceArc`): zaps nearby living enemies in line of sight with cyan lightning as the ball flies past. */
  private stepArcBall(p: Projectile, dt: number): void {
    const c = this.ctx;
    const A = LANCE_MODS.arc;
    p.arcClock -= dt;
    if (p.arcClock > 0) return;
    p.arcClock += A.tick;
    const n = c.enemies.query(p.position, A.radius, this.nearby) || 0;
    if (n === 0) return;
    const dmgScale = p.baseDamage / Math.max(1, TUNING.lance.ball.damage);
    const dmg = A.damage * dmgScale;
    let zapped = 0;
    for (let i = 0; i < n && zapped < A.maxTargets; i++) {
      const e = this.nearby[i]!;
      if (!e.alive) continue;
      this.want.subVectors(e.center, p.position);
      const dist = this.want.length();
      if (dist > A.radius || dist < 1e-3) continue;
      this.want.divideScalar(dist);
      if (c.physics.raycast(p.position, this.want, dist, CG.World)) continue;
      c.fx.arc(p.position, e.center, 0x7ff4ff, 0.11, 0.028);
      c.fx.sparks(e.center, UP, 4, 0x7ff4ff);
      if (!p.cosmetic) {
        const o = this.combat.strikeOptions('shock', p.source);
        o.force = 2.5;
        o.quiet = true;
        this.combat.strike(e, e.center, UP, this.want, undefined, 'chest', dmg, o);
      }
      zapped++;
    }
    this.nearby.length = 0;
    if (zapped > 0) {
      c.audio.play('lance_arc', { position: p.position });
      if (!p.cosmetic) c.hud.hitMarker('body');
    }
  }

  /** Enemy team homes on the player (unless spoofed by vehicle IR flares/smoke!), player team on the closest enemy or vehicle. */
  private steer(p: Projectile, dt: number): void {
    const c = this.ctx;
    const to = this.w;
    if (p.team === 'enemy') {
      // If the player is in a vehicle that popped IR Flares or IR Smoke, spoof the seeker head so it veers wide!
      const driveables = (c.progression as unknown as { callInsManager?: { driveables?: { active?: { isCountermeasureActive?: boolean; position?: THREE.Vector3 } } } })?.callInsManager?.driveables;
      const activeVeh = driveables?.active;
      if (activeVeh?.isCountermeasureActive) {
        p.homing = 0;
        p.velocity.x += (Math.random() - 0.5) * 14;
        p.velocity.y += 6;
        p.velocity.z += (Math.random() - 0.5) * 14;
        return;
      }
      if (activeVeh?.position) {
        to.copy(activeVeh.position);
        to.y += 1.4;
      } else {
        const decoy = c.decoys?.count ? c.decoys.pickTarget(p.position, 80) : null;
        to.copy(decoy ? decoy.eye : c.player.eye);
      }
    } else {
      let best = Infinity;
      const n = c.enemies.query(p.position, 90, this.nearby) || 0;
      for (let i = 0; i < n; i++) {
        const e = this.nearby[i]!;
        const d = e.center.distanceToSquared(p.position);
        if (e.alive && d < best) {
          best = d;
          to.copy(e.center);
        }
      }
      // Player homing missiles also track live enemy vehicles & helicopters!
      const vTargets = this.steerTargets;
      vTargets.length = 0;
      c.enemies.vehicles?.listTargets?.(vTargets);
      for (let i = 0; i < vTargets.length; i++) {
        const vt = vTargets[i]!;
        const d = vt.position.distanceToSquared(p.position) * 0.45; // Strongly prioritize vehicles/aircraft!
        if (d < best) {
          best = d;
          to.copy(vt.position);
        }
      }
      if (best === Infinity) return;
    }
    const speed = p.velocity.length();
    to.sub(p.position).normalize().multiplyScalar(speed);
    p.velocity.lerp(to, 1 - Math.exp(-p.homing * dt));
    p.velocity.setLength(speed);
  }

  /** Wire guidance, HL2's: the nose turns toward wherever the laser dot is now, at `laserTurn`, so it arcs onto it. */
  private wire(p: Projectile, dt: number): void {
    const want = this.want.subVectors(p.laser.at, p.position);
    const dist = want.length();
    if (dist < 1e-3) return;
    const rate = p.turnRate > 0 ? p.turnRate : TUNING.rocket.laserTurn;
    turnToward(p.velocity, want.divideScalar(dist), rate * dt);
  }

  /**
   * A guided missile. It lights and speeds up, flies straight for `steerDelay` so a salvo leaves in a fan, then turns its
   * nose at `turnRate` toward its mark, weaving less as it closes. A mark that dies hands it to the nearest live enemy
   * ahead of it; with nobody there it flies on straight, a dumb rocket.
   */
  private guide(p: Projectile, dt: number, accelerate = true): void {
    if (accelerate) this.accelerate(p, dt);
    if (p.age < p.steerDelay) return;
    if (p.target && !p.target.alive) {
      const n = this.ctx.enemies.query(p.position, TUNING.quiver.retargetRange, this.nearby) || 0;
      const cands = this.candidates;
      cands.length = 0;
      for (let i = 0; i < n; i++) cands.push(this.nearby[i]!);
      // Vehicles and the chopper too: retarget() keeps only those in range and ahead.
      const v = this.ctx.enemies.vehicles;
      if (v && typeof v.paintable === 'function') {
        const m = v.paintable(this.hulls);
        for (let i = 0; i < m; i++) cands.push(this.hulls[i]!);
        this.hulls.length = 0;
      }
      p.target = retarget(p.position, p.velocity, cands, TUNING.quiver.retargetRange);
      cands.length = 0;
      // Nobody to take over: straight on from here.
      if (!p.target) p.line.copy(p.velocity).normalize();
    }
    const t = p.target;
    const want = this.want;
    if (t) {
      want.copy(t.center);
      want.y += t.aimLift ?? 0;
      want.sub(p.position);
    } else {
      // A fixed line, not the heading it has now: weaving about its own heading would wander off in a spiral.
      want.copy(p.line);
    }
    const dist = want.length();
    if (dist < 1e-3) return;
    want.divideScalar(dist);
    // The weave fades inside 12 m, so the last of the run is straight at the mark and the fuse gets its chance.
    p.weavePhase += dt * 7;
    weave(want, p.weavePhase, p.weave * (t ? Math.min(1, dist / 12) : 0.35));
    turnToward(p.velocity, want, p.turnRate * dt);
  }

  /**
   * A round with a budget meets everyone on this step's line in order, nearest first, and goes on until one of them
   * stops it. Returns true when one did.
   */
  private sweepThrough(p: Projectile, dir: THREE.Vector3, limit: number): boolean {
    const c = this.ctx;
    const list = c.enemies.raycastAll(p.position, dir, limit, MAX_SWEEP, p.kind === 'bullet', piercesShields(p.source, p.armorPiercing));
    const n = list ? Math.min(list.length, MAX_SWEEP) : 0;
    const allyMaxDist = n > 0 ? list![0]!.distance : limit;
    if (p.team === 'player' && !p.cosmetic) {
      const allyHit = c.allies?.shootableProvider?.(p.position, dir, allyMaxDist) ?? null;
      if (allyHit) {
        p.position.copy(allyHit.point);
        allyHit.hit(p.damage, allyHit.point, dir, p.source, allyHit.headshot);
        c.hud.hitMarker(
          allyHit.weakspot !== undefined
            ? (allyHit.weakspot ? 'head' : 'armor')
            : (allyHit.headshot ? 'head' : p.armorPiercing ? 'armorThrough' : 'armor'),
        );
        if (p.explosive) this.explode(p, undefined);
        p.live = false;
        return true;
      }
    }
    if (!list) return false;
    // The list is the enemy system's own scratch and a strike can re-enter it, so the hits are copied out first.
    for (let i = 0; i < n; i++) {
      const from = list[i]!;
      const to = this.swept[i]!;
      to.enemy = from.enemy;
      to.surface = from.surface;
      to.point.copy(from.point);
      to.normal.copy(from.normal);
      to.bone = from.bone;
      to.region = from.region;
    }
    for (let i = 0; i < n; i++) {
      const h = this.swept[i]!;
      if (h.enemy.uid === p.lastHit || !h.enemy.alive) continue;
      const res = this.strikeDirect(p, h.enemy, h.point, h.normal, dir, h.bone, h.region, h.surface);
      p.lastHit = h.enemy.uid;
      if (passBody(p.budget, res.blocked)) {
        this.combat.exitBody(h.point, dir, res.blocked || h.enemy.machine);
        p.damage = p.baseDamage * damageKept(p.budget);
        continue;
      }
      p.position.copy(h.point);
      if (p.explosive) this.explode(p, undefined);
      p.live = false;
      return true;
    }
    return false;
  }

  /**
   * A swordsman's blade meets a rocket, a shell or a grenade before it meets him (enemies/bladework.ts): it goes wide, or back
   * at whoever sent it, where a guard or a parry can send it home again. One chance each; a blast beside him he cannot turn,
   * and a charge that sticks still sticks. True when this one is no longer going where it was.
   */
  private bladeTurn(p: Projectile, dir: THREE.Vector3, limit: number): boolean {
    const c = this.ctx;
    if (p.cosmetic || p.ghost || p.sticky || p.tripwire || p.resting || p.kind === 'bullet' || p.kind === 'plasma' || p.kind === 'acid') return false;
    if (!p.explosive && p.kind !== 'grenade') return false;
    const end = this.end.copy(p.position).addScaledVector(dir, limit);
    const n = c.enemies.query(end, BLADE_REACH + limit + 1, this.nearby) || 0;
    for (let i = 0; i < n; i++) {
      const e = this.nearby[i] as EnemyInstance & { blade?: Bladework | null };
      const blade = e.blade;
      if (!blade || !e.alive || p.metBlade === e.uid) continue;
      // Nearest place on this step to the middle of him: is it coming in under his hands?
      const along = clamp(this.w.subVectors(e.center, p.position).dot(dir), 0, limit);
      const at = this.w.copy(p.position).addScaledVector(dir, along);
      if (Math.hypot(at.x - e.center.x, at.z - e.center.z) > BLADE_REACH || Math.abs(at.y - e.center.y) > 1.35) continue;
      p.metBlade = e.uid;
      const way = blade.turn(at, dir);
      if (!way) continue;
      p.position.copy(at);
      const speed = p.velocity.length();
      if (p.kind === 'grenade') {
        // Batted off with the fuse running: back over the player's head, or away to one side.
        const to = this.bladeWay.subVectors(c.player.position, at).setY(0);
        const far = Math.max(1, to.length());
        to.divideScalar(far);
        if (way === 'wide') to.applyAxisAngle(UP, (Math.random() < 0.5 ? -1 : 1) * rand(0.8, 1.5));
        p.velocity.copy(to).multiplyScalar(clamp(far * 0.95, 7, 17)).setY(rand(3.2, 5));
        p.fuse = Math.max(p.fuse, 0.7);
        return true;
      }
      p.live = false;
      const out = this.bladeWay.copy(c.player.eye).setY(c.player.eye.y - 0.35).sub(at).normalize();
      if (way === 'wide') {
        out.applyAxisAngle(UP, (Math.random() < 0.5 ? -1 : 1) * rand(0.6, 1.3));
        out.y = rand(0.15, 0.55);
        out.normalize();
      }
      const go = clamp(speed * 0.85, 22, 40);
      this.spawn({
        origin: at.clone().addScaledVector(out, 0.7), velocity: out.clone().multiplyScalar(go), kind: p.kind === 'shell' ? 'shell' : 'rocket', team: 'enemy',
        damage: TURNED.damage, source: 'duel_turned', lifetime: 5, gravity: 0, shooter: e, trail: 'smoke', size: Math.min(p.size, 1.4),
        explosion: { radius: TURNED.radius, damage: TURNED.damage, kind: 'enemy', selfDamage: 1 },
      });
      return true;
    }
    return false;
  }

  private readonly bladeWay = new THREE.Vector3();

  private sweepEnemies(p: Projectile, dir: THREE.Vector3, limit: number, hasWall = false): boolean {
    const c = this.ctx;
    if (p.budget.left > 0 && p.kind !== 'stake' && p.kind !== 'rocket') return this.sweepThrough(p, dir, limit);
    const isRocket = p.kind === 'rocket';
    // Rockets cast once out to `limit + ON_COURSE`: a hit within `limit` is direct contact, and any hit beyond `limit`
    // means the rocket is still on course so the proximity fuse holds off.
    const hit = c.enemies.raycast(p.position, dir, isRocket ? limit + ON_COURSE : limit, p.kind === 'bullet', piercesShields(p.source, p.armorPiercing));
    if (p.team === 'player' && !p.cosmetic && p.source !== 'ally_tiamat_rocket_return') {
      const allyMaxDist = hit && hit.distance <= limit ? hit.distance : limit;
      const allyHit = c.allies?.shootableProvider?.(p.position, dir, allyMaxDist) ?? null;
      if (allyHit) {
        // Give TIAMAT first refusal to catch an incoming player rocket cleanly out of the air before it detonates on him.
        if (isRocket && (c.allies as unknown as { interceptRocket?: (proj: Projectile) => boolean } | undefined)?.interceptRocket?.(p)) {
          p.live = false;
          return true;
        }
        p.position.copy(allyHit.point);
        allyHit.hit(p.damage, allyHit.point, dir, p.source, allyHit.headshot);
        c.hud.hitMarker(
          allyHit.weakspot !== undefined
            ? (allyHit.weakspot ? 'head' : 'armor')
            : (allyHit.headshot ? 'head' : p.armorPiercing ? 'armorThrough' : 'armor'),
        );
        if (p.explosive) this.explode(p, undefined);
        p.live = false;
        return true;
      }
    }
    if (hit) {
      if (hit.distance <= limit && hit.enemy.uid !== p.lastHit) {
        p.position.copy(hit.point);
        this.hitEnemy(p, hit.enemy, hit.point, hit.normal, dir, hit.bone, hit.region, hit.surface);
        return true;
      }
      if (isRocket) return false;
    }
    // When a non-Quiver rocket is hitting (or about to hit) a solid wall or vehicle right ahead, let `hitWorld`
    // resolve the direct impact (tank hull, bunker wall) instead of letting a nearby gunner/enemy hijack it via proximity fuse.
    if (!isRocket || p.tripwire) return false;
    // A Ram motor's round without a mark wants to touch them.
    if (p.quiver.rams > 0 && !p.target) return false;
    if (!p.quiver.active && (hasWall || this.solidAhead(p.position, dir, limit + PROXIMITY + 1))) return false;
    const end = this.end.copy(p.position).addScaledVector(dir, limit);
    const n = c.enemies.query(end, PROXIMITY + 1, this.nearby) || 0;
    // A guided missile's fuse is for its own mark: it may pass close by others on the way, and only a body square in its
    // path (the contact ray above) stops it short.
    const mark = p.turnRate > 0 ? p.target : null;
    const prox2 = (PROXIMITY + 0.5) * (PROXIMITY + 0.5);
    for (let i = 0; i < n; i++) {
      const e = this.nearby[i]!;
      if (mark && e !== mark) continue;
      if (e.alive && e.center.distanceToSquared(end) < prox2) {
        p.position.copy(end);
        // A modded Quiver round's near-miss fuse sets off its own warhead (jet, braid, air burst, fuse), not a plain blast.
        // A Delayed fuse lodges in its mark instead, and lives on.
        if (p.quiver.active && this.endQuiver(p, undefined, e)) {
          if (!quiverStays(p)) p.live = false;
          return true;
        }
        this.explode(p, undefined);
        p.live = false;
        return true;
      }
    }
    return false;
  }

  /** Whether a wall or a vehicle's hull lies within `reach` along `dir` (no allocation: the rocket fuse asks every frame). */
  private solidAhead(from: THREE.Vector3, dir: THREE.Vector3, reach: number): boolean {
    const physics = this.ctx.physics;
    return typeof physics.raycastInto === 'function'
      ? physics.raycastInto(from, dir, reach, CG.World, this.aheadHit)
      : physics.raycast(from, dir, reach, CG.World) !== null;
  }

  private strikeDirect(
    p: Projectile, enemy: EnemyInstance, point: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3,
    bone: number | undefined, region: GoreRegion | undefined, surface?: SurfaceImpact, forceCharge = false,
  ): DamageResult {
    const combat = this.combat;
    // Only rockets are area damage on contact. A shell or stake to the head has to read as a headshot.
    const o = combat.strikeOptions(p.kind === 'rocket' ? 'explosive' : 'bullet', p.source);
    o.force = p.force;
    o.severMult = p.severMult;
    o.headshotMult = p.headshotMult;
    o.gib = p.sticky ? false : p.gib;
    o.killStop = p.killStop;
    o.charge = p.explosive && !p.sticky ? SHAPED_CHARGE[p.blastKind] : undefined;
    o.pierces = p.armorPiercing;
    if (p.kind === 'plasma') o.shieldMode = 'lanceTap';
    else if (p.explosive && !p.sticky && p.kind !== 'stake') o.shieldMode = 'directBlast';
    // Tandem precursor just stripped the target's plates/shield: preserve the shaped-charge direct multiplier on the main warhead.
    const chargeMult = forceCharge && o.charge ? o.charge.direct : 1;
    o.bossDamage = p.bossDamage !== undefined ? p.bossDamage * chargeMult : undefined;
    o.throughWall = p.throughWall;
    if (p.lastHit >= 0 && p.lastHit !== enemy.uid) o.trick = 'throughBody';
    const owner = p.creditOwner;
    const world = owner ? this.ctx.coop?.world : null;
    if (!world) {
      const res = combat.strike(enemy, point, normal, dir, bone, region, p.damage * chargeMult, o, surface);
      if (res.killed && p.team === 'player' && !p.cosmetic && !p.throughWall && (p.kind === 'stake' || p.kind === 'shell')) {
        const kind = p.kind === 'stake' ? 'stake' : p.source === 'howitzer' ? 'howitzer' : p.flak ? 'flak' : 'shell';
        this.ctx.bulletCam?.projectile(kind, p.spawnOrigin, point, dir, enemy);
      }
      return res;
    }
    const prev = world.creditAs(owner);
    try { return combat.strike(enemy, point, normal, dir, bone, region, p.damage * chargeMult, o, surface); }
    finally { world.creditAs(prev); }
  }

  private hitEnemy(
    p: Projectile, enemy: EnemyInstance, point: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3,
    bone: number | undefined, region: GoreRegion | undefined, surface?: SurfaceImpact,
  ): void {
    // A friend's stake (co-op): whether it stopped in this body or went on through it is the shooter's to say, since the
    // body may stand somewhere else on their screen. The copy flies on, and ends where they say theirs did (`land`).
    if (p.cosmetic && p.kind === 'stake' && p.fuse <= 0 && !p.explosive) {
      p.lastHit = enemy.uid;
      return;
    }
    if (p.quiver.active && onQuiverEnemyHit(this.ctx, this.combat, p, enemy, point, normal, dir, bone, region, this.live)) return;
    // Tandem warhead: fire the small precursor charge first to shatter riot shields and strip armour plates before the main charge lands.
    const wasArmoured = enemy.armor > 0;
    if (p.tandem && !p.tandemFired) this.tandemPrecursor(p, point, dir, enemy);
    const res = this.strikeDirect(p, enemy, point, normal, dir, bone, region, surface, p.tandem && wasArmoured && enemy.armor === 0);

    if (p.kind === 'stake') {
      if (p.fuse > 0) {
        this.stickBomb(p, point, dir, null, enemy, bone);
        return;
      }
      if (p.explosive) this.explode(p, undefined);
      this.stakeThrough(p, enemy, res, point, dir);
      p.lastHit = enemy.uid;
      return;
    }
    if (p.sticky && lies(p.charge)) {
      // A mine is not glue: it knocks against him and drops at his feet.
      p.lastHit = enemy.uid;
      p.position.addScaledVector(dir, -0.12);
      p.velocity.multiplyScalar(-0.08);
      return;
    }
    if (p.sticky) {
      const onShield = res.blocked && (enemy as { shield?: boolean }).shield === true;
      this.stickCharge(p, point, normal, enemy, bone, null, onShield);
      return;
    }
    if (p.explosive) this.explode(p, undefined);
    p.live = false;
  }

  /**
   * A stake that kills or cuts keeps flying, and whatever it cut loose is nailed to the wall ahead.
   * gore.pin drags the bone there itself, so the body arrives with the stake.
   */
  private stakeThrough(p: Projectile, enemy: EnemyInstance, res: DamageResult, point: THREE.Vector3, dir: THREE.Vector3): void {
    // (`toldKill`: a co-op guest whose kill was played at once, ahead of the host's word, has the corpse on the line too.)
    if (toldKill(res) || res.severed.length > 0) {
      const back = this.w.copy(point).addScaledVector(dir, -1.2);
      // A burst skull leaves nothing on the stake's line, so a head kill takes the body by the hips. Aimed at the bone
      // itself, because gore tests last frame's pose and enemy.center has already moved on.
      const line = res.headshot ? this.v.setFromMatrixPosition(enemy.char.bones[0]!.matrixWorld).sub(back).normalize() : dir;
      const corpse = this.ctx.gore.raycastCorpses(back, line, 2.6);
      if (corpse) {
        this.nail(p, corpse, point, dir);
        return;
      }
    }
    // Nothing came loose, so a live body stops the stake.
    if (!res.killed) {
      p.live = false;
      // Co-op: the others' copies of it stop here too (an exploding stake has already said where it went off).
      if (p.tag !== 0 && !p.cosmetic && !p.explosive) this.ctx.coop?.world?.landed(p.tag, point);
    }
    // A co-op guest's enemy dies on the host's word: the body is nailed up when that comes, if it comes soon.
    const c = this.ctx;
    if (!res.killed && !res.blocked && isGuest(c)) {
      const from = point.clone();
      const along = dir.clone();
      const head = res.headshot;
      const until = c.time.realElapsed + LATE_PIN;
      c.coop.world.whenKilled(enemy, body => { if (c.time.realElapsed < until) this.nailLate(body, from, along, head); });
    }
  }

  /** The stake that killed it has stopped in it: the body goes to the wall behind as it would have with the stake. */
  private nailLate(enemy: EnemyInstance, point: THREE.Vector3, dir: THREE.Vector3, headshot: boolean): void {
    const c = this.ctx;
    const back = this.w.copy(point).addScaledVector(dir, -1.2);
    const line = headshot ? this.v.setFromMatrixPosition(enemy.char.bones[0]!.matrixWorld).sub(back).normalize() : dir;
    const corpse = c.gore.raycastCorpses(back, line, 2.6);
    const wall = corpse ? c.physics.raycast(point, dir, TUNING.stake.pinReach, CG.World) : null;
    if (!corpse || !wall || this.pendingCount >= MAX_PENDING_PINS) return;
    c.audio.play('stake_hit_flesh', { position: point });
    c.audio.play('stake_twang', { position: wall.point });
    this.visuals.stick(wall.point, dir, TUNING.stake.stuckSeconds);
    const pin = this.pendingPins[this.pendingCount++]!;
    pin.hit.distance = corpse.distance;
    pin.hit.point.copy(corpse.point);
    pin.hit.normal.copy(corpse.normal);
    pin.hit.handle = corpse.handle;
    pin.hit.bone = corpse.bone;
    pin.hit.region = corpse.region;
    pin.anchor.copy(wall.point);
  }

  private sweepCorpses(p: Projectile, dir: THREE.Vector3, limit: number): void {
    // An exploding bolt goes past the dead to stick in the living, or in the wall.
    if (p.pinned || p.fuse > 0) return;
    const hit = this.ctx.gore.raycastCorpses(p.position, dir, limit);
    if (hit) this.nail(p, hit, hit.point, dir);
  }

  /** The pin itself goes in next frame, which keeps a freshly made corpse from being pinned before its first physics step. */
  private nail(p: Projectile, corpse: CorpseHit, from: THREE.Vector3, dir: THREE.Vector3): void {
    const c = this.ctx;
    const wall = c.physics.raycast(from, dir, TUNING.stake.pinReach, CG.World);
    c.audio.play('stake_hit_flesh', { position: from });
    // Set either way: with no wall in reach the stake flies on, and it must not re-nail the same body next frame.
    p.pinned = true;
    if (!wall) return;
    if (this.pendingCount >= MAX_PENDING_PINS) return;
    const pin = this.pendingPins[this.pendingCount++]!;
    pin.hit.distance = corpse.distance;
    pin.hit.point.copy(corpse.point);
    pin.hit.normal.copy(corpse.normal);
    pin.hit.handle = corpse.handle;
    pin.hit.bone = corpse.bone;
    pin.hit.region = corpse.region;
    pin.anchor.copy(wall.point);
  }

  private drainPins(): void {
    for (let i = 0; i < this.pendingCount; i++) {
      const pin = this.pendingPins[i]!;
      this.ctx.gore.pin(pin.hit, pin.anchor);
      pin.hit.handle = null;
    }
    this.pendingCount = 0;
  }

  private readonly shieldPt = new THREE.Vector3();
  private readonly decoyAt = { s: 0 };

  /**
   * An enemy round that crosses a Bulwark wall from its front stops in it: a bullet ends in sparks, a rocket, shell or grenade
   * goes off on the near face (so nothing behind is reached) and the wall pays the round's damage (core/targets.ts).
   */
  private shieldStop(p: Projectile, dir: THREE.Vector3, limit: number): boolean {
    const c = this.ctx;
    if (!c.shields?.list.length) return false;
    const end = this.end.copy(p.position).addScaledVector(dir, limit);
    if (!c.shields.clip(p.position, end, Math.max(p.damage, p.blastDamage), this.shieldPt)) return false;
    p.position.copy(this.shieldPt);
    if (!p.cosmetic && p.explosive) this.explode(p, undefined);
    p.live = false;
    return true;
  }

  private sweepPlayer(p: Projectile, dir: THREE.Vector3, limit: number): boolean {
    const c = this.ctx;
    const player = c.player;
    const end = this.end.copy(p.position).addScaledVector(dir, limit);
    // A hologram decoy that is nearer than the player takes the round instead.
    const decoy = c.decoys?.count ? c.decoys.sweep(p.position, end, this.decoyAt) : null;
    if (decoy && !p.cosmetic) {
      let first = true;
      if (player.alive) {
        const inVeh = player.parked && player.interceptor !== null;
        const topP = inVeh ? this.want.set(player.position.x, player.position.y + 2.6, player.position.z) : player.eye;
        const pr = inVeh ? 2.15 : PLAYER_RADIUS;
        const ph = closestSegmentPoints(p.position, end, player.position, topP);
        first = ph.dist2 >= pr * pr || this.decoyAt.s <= ph.s;
      }
      if (first) {
        p.position.lerp(end, this.decoyAt.s);
        if (p.explosive) this.explode(p, undefined);
        else {
          decoy.hurt(p.damage, this.w.copy(p.position).addScaledVector(dir, -2));
          c.fx.impact(p.position, this.w.copy(dir).negate(), 'metal', 0.5);
        }
        p.live = false;
        return true;
      }
    }
    const remoteHit = c.coop?.world?.enemyRay(p.position, end, p.explosive ? 0 : p.damage, p.source, false);
    if (remoteHit) {
      p.position.copy(remoteHit);
      const rg = p.explosive ? c.coop?.world?.lastRemoteGuard : null;
      if (rg && rg.hit) {
        this.remoteDeflectCut.copy(rg.cut);
        this.remoteDeflectFwd.copy(rg.forward);
        this.deflectExplosiveRemote(p, dir, this.remoteDeflectCut, this.remoteDeflectFwd, rg.id, rg.parry === true);
      } else if (p.explosive) {
        this.explode(p, undefined);
      }
      p.live = false;
      return true;
    }
    if (!player.alive) return false;
    const inVehicle = player.parked && player.interceptor !== null;
    const top = inVehicle ? this.want.set(player.position.x, player.position.y + 2.6, player.position.z) : player.eye;
    const hitRadius = inVehicle ? 2.15 : PLAYER_RADIUS;
    const hit = closestSegmentPoints(p.position, end, player.position, top);
    if (hit.dist2 < hitRadius * hitRadius) {
      p.position.lerp(end, hit.s);
      // A copy stops here and no more: whether it hurt is the host's to say (`hurt`).
      if (p.cosmetic) {
        p.live = false;
        return true;
      }
      const guard = inVehicle ? 'none' : this.combat.guard(dir, p.damage, { armorPiercing: p.armorPiercing, explosive: p.explosive });
      if (guard !== 'none') {
        if (p.explosive && (c.weapons?.current === 'sword' || c.weapons?.current === 'greatsword')) {
          this.deflectExplosive(p, dir, guard);
        } else {
          this.combat.deflected(p.position, dir, p.damage, guard, p.shooter, p.spawnOrigin);
        }
        p.live = false;
        return true;
      }
      if (p.explosive) {
        this.explode(p, undefined);
      } else {
        player.takeDamage({ amount: p.damage, from: this.w.copy(p.position).addScaledVector(dir, -2), type: 'bullet', source: p.source });
      }
      p.live = false;
      return true;
    }
    if (!p.whizzed && hit.dist2 < WHIZZ_RADIUS * WHIZZ_RADIUS) {
      p.whizzed = true;
      nearMiss(c, this.w.copy(p.position).lerp(end, hit.s), 'bullet_whizz', 0.8);
    }
    return false;
  }

  /**
   * Immediately parries every in-flight enemy projectile that would reach the player within `seconds` inside the
   * katana/claymore guard cone with clear world line of sight. Returns the number of projectiles parried.
   */
  parryLookahead(seconds: number, energy: boolean): number {
    const c = this.ctx;
    const player = c.player;
    const cur = c.weapons?.current;
    const claymore = cur === 'greatsword';
    if (seconds <= 0 || !player.alive || (cur !== 'sword' && !claymore) || (!claymore && c.weapons?.katanaDrawn === false)) return 0;
    if (player.parked && player.interceptor !== null) return 0;

    const list = this.lookaheadList;
    list.length = 0;
    const hasInto = typeof c.physics.raycastInto === 'function';

    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.team !== 'enemy' || p.resting || (p.cosmetic && !this.canReturnFlashCopy(p))) continue;
      const horizon = Math.min(seconds, p.life > 0 ? p.life : seconds);
      if (horizon <= 0) continue;

      const steps = p.gravity > 0 ? 4 : 1;
      const stepDt = horizon / steps;
      const hitR = p.kind === 'grenade' ? PLAYER_RADIUS + GRENADE_RADIUS : PLAYER_RADIUS;
      const hitR2 = hitR * hitR;

      this.lookA.copy(p.position);
      this.lookVel.copy(p.velocity);

      for (let s = 0; s < steps; s++) {
        if (p.gravity > 0) this.lookVel.y -= p.gravity * stepDt;
        const speed = this.lookVel.length();
        if (speed < 1e-3) break;
        this.lookDir.copy(this.lookVel).divideScalar(speed);
        let segLen = speed * stepDt;
        const wall = hasInto
          ? (c.physics.raycastInto(this.lookA, this.lookDir, segLen, CG.World, this.aheadHit) ? this.aheadHit : null)
          : c.physics.raycast(this.lookA, this.lookDir, segLen, CG.World);
        if (wall) segLen = wall.distance;
        this.lookB.copy(this.lookA).addScaledVector(this.lookDir, segLen);
        const hit = closestSegmentPoints(this.lookA, this.lookB, player.position, player.eye);
        if (hit.dist2 < hitR2 && guardCovers(this.lookDir, player.forward, energy, claymore)) {
          list.push(p);
          break;
        }
        if (wall) break;
        this.lookA.copy(this.lookB);
      }
    }

    let parried = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (!p.live) continue;
      const speed = p.velocity.length();
      if (speed > 1e-3) this.lookDir.copy(p.velocity).divideScalar(speed);
      else this.lookDir.copy(player.forward).negate();

      if (p.explosive) {
        this.deflectExplosive(p, this.lookDir, 'parry');
      } else {
        this.combat.deflected(p.position, this.lookDir, p.damage, 'parry', p.shooter, p.spawnOrigin);
      }
      if (!p.thrownBack) {
        const idx = this.live.indexOf(p);
        if (idx >= 0) this.retire(idx);
        else p.live = false;
      }
      parried++;
    }

    list.length = 0;
    return parried;
  }

  private static isTankShell(p: Projectile): boolean {
    return p.source === 'tank_cannon' || (p.kind === 'shell' && p.gravity === 0 && p.shooter !== null);
  }

  private static deflectBlastKind(p: Projectile): ExplosionKind {
    if (p.blastKind !== 'enemy') return p.blastKind;
    if (p.kind === 'shell') return 'shell';
    if (p.kind === 'grenade') return 'grenade';
    return 'rocket';
  }

  /** Local katana guard deflection of an incoming explosive projectile or tank shell. Always deflects as a live player projectile. */
  private deflectExplosive(p: Projectile, incomingDir: THREE.Vector3, guard: GuardResult): void {
    const cut = this.combat.katanaDeflectVisual(p.position, incomingDir, guard, true, this.deflectCut);
    if (!cut) return;
    this.spawnDeflectedExplosive(p, cut, this.ctx.player.forward, guard === 'parry', null);
  }

  /** Host-authoritative katana guard deflection for a remote co-op guest holding katana guard. */
  private deflectExplosiveRemote(
    p: Projectile,
    incomingDir: THREE.Vector3,
    cut: THREE.Vector3,
    forward: THREE.Vector3,
    ownerId: string,
    isParry = false,
  ): void {
    const c = this.ctx;
    deflectFx(c, cut, incomingDir, isParry, false);
    if (isParry) {
      const pitch = rand(KATANA_PARRY.pitchMin, KATANA_PARRY.pitchMax);
      c.audio.play('katana_deflect_parry', { position: cut, volume: 0.85, pitchJitter: 0.05 });
      c.audio.play(KATANA_PARRY.sound, { position: cut, pitch, pitchJitter: 0 });
      c.coop?.world?.enemySound(KATANA_PARRY.sound, cut);
    } else {
      c.audio.play('sword_deflect', { position: cut, volume: 0.85, pitchJitter: 0.08 });
      c.audio.play(KATANA_RICOCHET.ricochetSound, { position: cut, volume: KATANA_RICOCHET.ricochetVolume, pitchJitter: 0.12 });
      c.coop?.world?.enemySound(KATANA_RICOCHET.ricochetSound, cut);
    }
    this.deflectCut.copy(cut);
    this.spawnDeflectedExplosive(p, this.deflectCut, forward, isParry, ownerId);
  }

  private spawnDeflectedExplosive(
    p: Projectile,
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    isParry: boolean,
    creditOwner: string | null,
  ): void {
    const flash = p.kind === 'grenade' && isFlashSource(p.source);
    const tank = Projectiles.isTankShell(p);
    let returnTarget: MissileTarget | null = null;
    let aimedTarget: EnemyInstance | null = null;
    if (isParry) {
      returnTarget = resolveParryProjectileTarget(this.ctx, origin, forward, p.shooter, p.spawnOrigin, this.deflectDir);
      if (!returnTarget && tank) {
        tankShellReturnDirection(origin, p.shooter, p.spawnOrigin, forward, this.deflectDir);
      }
    } else if (tank) {
      tankShellReturnDirection(origin, p.shooter, p.spawnOrigin, forward, this.deflectDir);
      if (p.shooter && p.shooter.alive) returnTarget = p.shooter;
    } else if (flash) {
      this.deflectDir.copy(forward);
    } else {
      const outcome = resolveRicochetDirection(this.ctx, origin, forward, this.deflectDir);
      aimedTarget = outcome.target;
    }

    const speed = Math.max(p.velocity.length(), KATANA_RICOCHET.minExplosiveSpeed);
    this.deflectVel.copy(this.deflectDir).multiplyScalar(speed);
    const homingParry = isParry && returnTarget !== null;
    if (!tank && !homingParry && p.gravity > 0) {
      if (aimedTarget) {
        const dist = origin.distanceTo(aimedTarget.center);
        const flight = dist / Math.max(1, speed);
        this.deflectVel.y += Math.min(0.5 * p.gravity * flight, speed * 0.65);
      } else if (p.kind === 'grenade' && this.deflectVel.y < 2.5) {
        this.deflectVel.y = 2.5;
      }
    }

    // Step slightly clear of the player's capsule along the launch direction unless blocked by a nearby wall.
    if (!this.solidAhead(origin, this.deflectDir, 0.25)) {
      origin.addScaledVector(this.deflectDir, 0.18);
    }

    // Flashbangs keep the original grenade, including its thrower and host ID. The blade changes its flight like a kick.
    if (flash) {
      this.convertToPlayerGrenade(p, 1, 'slice');
      p.position.copy(origin);
      p.velocity.copy(this.deflectVel);
      p.gravity = homingParry ? 0 : p.gravity;
      p.target = returnTarget;
      p.turnRate = homingParry ? KATANA_PARRY.homingTurnRate : 0;
      this.showReturnedFlash(p);
      return;
    }

    const src = isParry ? 'sword_parry' : 'sword_ricochet';
    const blast = this.deflectBlast;
    blast.radius = p.blastRadius;
    blast.damage = p.blastDamage;
    blast.kind = Projectiles.deflectBlastKind(p);
    blast.source = src;
    blast.team = 'player';
    blast.instakill = p.blastInstakill;
    blast.selfDamage = 0;
    blast.playerPush = p.blastPush;
    blast.scale = p.blastScale;
    blast.look = p.blastLook;
    blast.shake = p.blastShake;
    blast.mirrored = undefined;
    blast.throwTag = undefined;

    const spec = this.deflectSpec;
    spec.origin = origin;
    spec.velocity = this.deflectVel;
    spec.kind = p.kind;
    spec.team = 'player';
    spec.damage = Math.max(p.damage, KATANA_RICOCHET.minDamage);
    spec.bossDamage = p.bossDamage;
    spec.source = src;
    spec.gravity = homingParry ? 0 : p.gravity;
    const fuse = p.kind === 'grenade' || p.fuse > 0 ? Math.max(p.fuse, KATANA_RICOCHET.minDeflectFuse) : undefined;
    spec.fuse = fuse;
    spec.lifetime = Math.max(p.life, KATANA_RICOCHET.minDeflectLife, fuse !== undefined ? fuse + 1 : 0);
    spec.homing = 0;
    spec.trail = p.trail;
    spec.size = p.size;
    spec.tracer = 'heavy';
    spec.gib = p.gib;
    spec.severMult = p.severMult;
    spec.force = Math.max(p.force, KATANA_RICOCHET.force);
    spec.headshotMult = p.headshotMult;
    spec.killStop = p.killStop;
    spec.armorPiercing = p.armorPiercing || tank;
    spec.target = returnTarget;
    spec.turnRate = returnTarget ? (isParry ? KATANA_PARRY.homingTurnRate : KATANA_RICOCHET.tankReturnTurnRate) : 0;
    spec.steerDelay = 0;
    spec.weave = 0;
    spec.accel = 0;
    spec.topSpeed = 0;
    spec.wired = false;
    spec.flak = false;
    spec.sticky = false;
    spec.wp = false;
    spec.cluster = false;
    spec.thermo = false;
    spec.tandem = false;
    spec.bunker = false;
    spec.siege = p.siege;
    spec.tripwire = false;
    spec.aerialCluster = false;
    spec.thermobaric = false;
    spec.bomb = false;
    spec.napalm = false;
    spec.chute = false;
    spec.drag = undefined;
    spec.bore = undefined;
    spec.airburstDist = undefined;
    spec.quiver = undefined;
    spec.helix = undefined;
    spec.lanceMod = undefined;
    spec.visualFrom = undefined;
    spec.cosmetic = false;
    spec.ghost = false;
    spec.tag = 0;
    spec.shooter = null;
    spec.creditOwner = creditOwner;
    spec.explosion = blast;
    this.combat.spawnProjectile(spec);
    if (p.kind === 'grenade') this.playGrenadePunt(origin, true);
  }

  /** Checks whether a thrown enemy grenade flying along `dir` over `len` hits a katana-guarding local or remote player. */
  private deflectGrenadeStep(p: Projectile, dir: THREE.Vector3, len: number): boolean {
    const c = this.ctx;
    const end = this.end.copy(p.position).addScaledVector(dir, len);
    const hitR = PLAYER_RADIUS + GRENADE_RADIUS;
    const hitR2 = hitR * hitR;

    // Co-op host: check guarding remote teammates first.
    const remotes = c.coop?.hosting ? c.coop.remotes : undefined;
    if (remotes && remotes.size > 0) {
      for (const [id, remote] of remotes) {
        const rClaymore = remote.watcher.holding === 'greatsword';
        if (!remote.guardUp || (remote.watcher.holding !== 'sword' && !rClaymore)) continue;
        const pos = remote.char.root.position;
        const hit = closestSegmentPoints(p.position, end, pos, remote.eye);
        if (hit.dist2 >= hitR2) continue;
        if (!guardCovers(dir, remote.forward, !rClaymore && remote.watcher.has('swordEnergy'), rClaymore)) continue;
        p.position.lerp(end, hit.s);
        cutPoint(p.position, dir, remote.eye, remote.forward, this.remoteDeflectCut);
        this.remoteDeflectFwd.copy(remote.forward);
        this.deflectExplosiveRemote(p, dir, this.remoteDeflectCut, this.remoteDeflectFwd, id, remote.parrying === true);
        if (!p.thrownBack) p.live = false;
        return true;
      }
    }

    const player = c.player;
    const cur = c.weapons?.current;
    if (!player.alive || (cur !== 'sword' && cur !== 'greatsword') || (player.parked && player.interceptor !== null)) return false;
    const hit = closestSegmentPoints(p.position, end, player.position, player.eye);
    if (hit.dist2 >= hitR2) return false;
    const guard = this.combat.guard(dir, p.blastDamage || p.damage, { armorPiercing: p.armorPiercing, explosive: true });
    if (guard === 'none') return false;
    p.position.lerp(end, hit.s);
    this.deflectExplosive(p, dir, guard);
    if (!p.thrownBack) p.live = false;
    return true;
  }

  private boredThrough(p: Projectile, wall: RayHit, dir: THREE.Vector3): boolean {
    if (!p.bore || p.bored >= p.bore.most || !boreThrough(this.ctx, p.bore, wall, dir, p.source, p.ghost, p.position)) return false;
    p.bored++;
    return true;
  }

  private hitWorld(p: Projectile, wall: RayHit): void {
    const c = this.ctx;
    p.position.copy(wall.point);
    if (p.tripwire) {
      // A direct hit on a vehicle detonates on the hull instead of planting a floating tripwire.
      if (p.team === 'player' && !p.cosmetic && c.enemies.vehicles?.direct(wall.collider, wall.point, p.damage, p.blastKind, p.source)) {
        this.explode(p, wall.normal);
        p.live = false;
        return;
      }
      this.stickTripwire(p, wall.point, wall.normal);
      return;
    }
    if (p.sticky) {
      if (this.rebound(p, wall)) return;
      this.stickCharge(p, wall.point, wall.normal, null, undefined, wall.collider);
      return;
    }
    if (p.quiver.active && onQuiverWorldHit(c, this.combat, p, wall, this.dir, this.live)) return;
    if (p.bunker && !p.bunkerBreached) {
      // Vehicles are targets, not walls to burrow past.
      if (p.team === 'player' && !p.cosmetic && c.enemies.vehicles?.direct(wall.collider, wall.point, p.damage, p.blastKind, p.source)) {
        this.explode(p, wall.normal);
        p.live = false;
        return;
      }
      if (this.bunkerBreach(p, wall)) return;
    }
    // A stake's business with a wall is to stay in it.
    if (p.budget.left > 0 && p.kind !== 'stake' && this.goThrough(p, wall)) return;
    switch (p.kind) {
      case 'stake':
        this.stakeLands(p, wall);
        if (p.resting) return;
        break;
      case 'bullet': {
        const material = bulletSurface(c, wall, this.dir, this.contact);
        if (material) c.fx.impact(this.contact, wall.normal, material, bulletScale(p, 0.7));
        bulletImpact(c, wall, p, p.team === 'enemy' ? 0.9 : 1, material);
        if (p.cosmetic) break;
        c.world.objects?.damageExplosive(wall.collider, p.damage, p.source, wall.point);
        if (p.team === 'player' && c.enemies.vehicles) c.enemies.vehicles.shot(wall.collider, wall.point, p.damage, p.source);
        else c.progression?.driveables?.hitParked(wall.collider, wall.point, p.damage);
        break;
      }
      default:
        if (p.explosive) {
          if (p.tandem && !p.tandemFired) this.tandemPrecursor(p, wall.point, this.dir, null);
          const src = p.tandem ? 'rocket_tandem' : p.source;
          if (p.team === 'player' && !p.cosmetic) {
            const owner = p.creditOwner;
            const world = owner ? c.coop?.world : null;
            if (world) {
              const prev = world.creditAs(owner);
              try { c.enemies.vehicles?.direct(wall.collider, wall.point, p.damage, p.blastKind, src); }
              finally { world.creditAs(prev); }
            } else {
              c.enemies.vehicles?.direct(wall.collider, wall.point, p.damage, p.blastKind, src);
            }
          }
          this.explode(p, wall.normal);
        }
    }
    p.live = false;
  }

  /**
   * What lies on the ground (charges.ts `lies`) comes off anything steeper than a ramp and falls on. A claymore stays on a wall,
   * facing out of it, and an anti-tank mine clamps to a hull. True: it is still flying.
   */
  private rebound(p: Projectile, wall: RayHit): boolean {
    if (!lies(p.charge) || wall.normal.y > 0.55) return false;
    if (p.charge === 'claymore' && wall.normal.y > -0.55) return false;
    if (p.charge === 'tankmine' && hullNear(this.ctx, wall.point, 0.35) < Infinity) return false;
    p.position.addScaledVector(wall.normal, 0.08);
    p.velocity.addScaledVector(wall.normal, -1.25 * p.velocity.dot(wall.normal)).multiplyScalar(0.4);
    this.ctx.audio.play('mgl_stick', { position: p.position, volume: 0.35, pitch: 0.7 });
    return true;
  }

  /**
   * Bunker buster (`rocketBunker`): punches through one wall or obstacle up to `maxWallThickness` m, sprays spall on the
   * far face, and detonates on the far side with a concentrated breach blast. Thick terrain and ground planes stay solid.
   */
  private bunkerBreach(p: Projectile, wall: RayHit): boolean {
    // Never burrow beneath the ground plane.
    if (wall.normal.y > 0.85 && wall.point.y <= 0.15) return false;
    const c = this.ctx;
    const dir = this.dir;
    const t = TUNING.rocketBunker;
    // A siege rocket's reach is past what any bullet's wall test looks for (PENETRATION.maxWall), so it brings its own limit.
    const deep = p.siege ? TUNING.rocketSiege.maxWallThickness : t.maxWallThickness;
    const thickness = wallExit(c.physics, wall.point, dir, deep, this.exit, this.exitNormal, deep);
    if (thickness < 0) return false;
    p.bunkerBreached = true;
    // Entry punch on the near face.
    c.fx.impact(wall.point, wall.normal, wall.surface, 1.45);
    c.render.decals.add('crack', wall.point, wall.normal, 0.9, rand(0, 6.28));
    c.audio.play('concrete_crumble', { position: wall.point, volume: 0.95, pitch: 0.86, pitchJitter: 0.06 });
    if (!p.cosmetic) c.world.objects?.damageExplosive(wall.collider, p.damage * 0.5, p.source, wall.point);
    // Exit breach spall on the far face.
    this.combat.exitWall(this.exit, dir, this.exitNormal, wall.surface, 1.5, wall.collider);
    c.render.decals.add('crack', this.exit, this.exitNormal, 1.0, rand(0, 6.28));
    c.fx.sparks(this.exit, this.exitNormal, 12, 0xffaa44);
    // Step clear of the far face without clipping into a second wall immediately behind it.
    const probeStart = this.w.copy(this.exit).addScaledVector(dir, 0.04);
    const depth = p.siege ? TUNING.rocketSiege.exitDepth : t.exitDepth;
    const second = c.physics.raycast(probeStart, dir, depth, CG.World);
    const pushOut = second ? Math.max(0.08, second.distance * 0.5) : depth;
    p.position.copy(this.exit).addScaledVector(dir, pushOut);
    this.explode(p, this.exitNormal);
    p.live = false;
    return true;
  }

  /**
   * Tandem warhead (`rocketTandem`) precursor charge: a sharp small detonation right ahead of the main shaped charge that
   * shatters riot shields and strips all non-boss armour plates inside `precursorRadius` so the main warhead lands on flesh.
   */
  private tandemPrecursor(p: Projectile, center: THREE.Vector3, dir: THREE.Vector3, direct: EnemyInstance | null): void {
    p.tandemFired = true;
    const c = this.ctx;
    const back = this.tripNormal.copy(dir).negate();
    if (back.lengthSq() < 1e-4) back.copy(UP);
    else back.normalize();
    c.render.lights.flash(center, 0xffe0a0, 5, 6, 0.08);
    c.fx.sparks(center, back, 16, 0xffd890);
    c.fx.ring(center, back, 0xffe0a0, 2.2);
    c.audio.play('impact_armor', { position: center, volume: 0.95, pitch: 1.28, pitchJitter: 0.05 });
    if (p.cosmetic || p.ghost) return;

    const t = TUNING.rocketTandem;
    const o = this.combat.strikeOptions('explosive', p.source);
    o.force = 4;
    o.pierces = true;
    o.quiet = true;
    o.shieldMode = 'directBlast';
    if (direct && direct.alive) {
      this.combat.strike(direct, center, back, dir, undefined, 'chest', t.precursorDamage, o);
    }
    const reach = p.siege ? TUNING.rocketSiege.precursorRadius : t.precursorRadius;
    const n = c.enemies.query(center, reach, this.tripTargets) || 0;
    for (let i = 0; i < n; i++) {
      const e = this.tripTargets[i]!;
      if (!e.alive || e === direct) continue;
      const to = this.want.subVectors(e.center, center);
      const dist = to.length();
      if (dist > reach) continue;
      if (dist > 1e-3) to.divideScalar(dist);
      else to.copy(dir);
      const o2 = this.combat.strikeOptions('explosive', p.source);
      o2.force = 4;
      o2.pierces = true;
      o2.quiet = true;
      o2.reach = Math.max(0.01, dist / reach);
      this.combat.strike(e, e.center, back, to, undefined, 'chest', t.precursorDamage, o2);
    }
    this.tripTargets.length = 0;
  }

  /**
   * Tripwire rocket (`rocketTripwire`): sticks flush to the struck wall with its nose pointing outward along the surface
   * normal, enforces the hard cap (disarming the oldest planted rocket past the cap), and measures its laser beam span.
   */
  private stickTripwire(p: Projectile, point: THREE.Vector3, normal: THREE.Vector3): void {
    const c = this.ctx;
    const t = TUNING.rocketTripwire;
    if (!p.cosmetic) {
      // Hard cap on active planted tripwire rockets: oldest disarms cleanly when planting beyond the cap.
      let active = 0;
      let oldest: Projectile | null = null;
      for (let i = 0; i < this.live.length; i++) {
        const q = this.live[i]!;
        if (q === p || !q.live || q.cosmetic || !q.tripwire || !q.resting) continue;
        active++;
        if (!oldest || q.serial < oldest.serial) oldest = q;
      }
      if (active >= t.maxActive && oldest) {
        c.audio.play('fire_select', { position: oldest.position, volume: 0.6, pitch: 0.68 });
        c.fx.sparks(oldest.position, oldest.tripDir, 5, 0x88bbff);
        if (oldest.tag !== 0) c.coop?.world?.landed(oldest.tag, oldest.position);
        oldest.live = false;
        oldest.resting = false;
        oldest.life = 0;
      }
    }

    p.resting = true;
    p.age = 0;
    p.tripArmed = false;
    p.wired = false;
    p.trail = 'none';
    p.life = t.lifetime;
    p.blink = 1;

    const out = p.tripDir.copy(normal);
    if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
    else out.normalize();
    p.stuckNormal.copy(out);
    p.position.copy(point).addScaledVector(out, 0.14);
    p.velocity.copy(out).multiplyScalar(0.01);

    // Measure laser beam span straight out from the warhead along the wall normal.
    const wall = c.physics.raycast(p.position, out, t.beamLength, CG.World);
    p.tripLen = wall ? Math.max(0.4, wall.distance) : t.beamLength;
    p.tripEnd.copy(p.position).addScaledVector(out, p.tripLen);

    c.audio.play('mgl_stick', { position: p.position, pitch: 0.92 });
    c.audio.play('stake_beep', { position: p.position, volume: 0.5, pitch: 1.35 });
    c.fx.sparks(point, out, 6, 0xffaa44);
  }

  /** Planted tripwire rocket: arms after `armTime`, draws its thin visible beam, and detonates when an enemy crosses it. */
  private stepTripwire(p: Projectile, dt: number): void {
    const c = this.ctx;
    const t = TUNING.rocketTripwire;
    p.age += dt;
    if (p.age < t.armTime) {
      p.blink = (p.age * 10) % 1 < 0.5 ? 1 : 0;
      return;
    }
    if (!p.tripArmed) {
      p.tripArmed = true;
      c.audio.play('stake_beep', { position: p.position, volume: 0.65, pitch: 1.75 });
      c.render.lights.flash(p.position, 0xff4422, 2.5, 2.5, 0.12);
    }
    p.blink = (p.age * 1.6) % 1 < 0.3 ? 1 : 0;
    // Pooled, allocation-free thin beam drawn on both local and co-op screens.
    c.fx.beam(p.position, p.tripEnd, 'laser', 0.018, Math.max(0.06, dt * 2.2));
    if (p.cosmetic || p.ghost) return;

    // Check if any live enemy crosses the armed beam segment.
    const mid = this.tripMid.lerpVectors(p.position, p.tripEnd, 0.5);
    const queryR = p.tripLen * 0.5 + 2.0;
    const n = c.enemies.query(mid, queryR, this.tripTargets) || 0;
    const trig2 = t.triggerRadius * t.triggerRadius;
    for (let i = 0; i < n; i++) {
      const e = this.tripTargets[i]!;
      if (!e.alive) continue;
      const top = this.w.set(e.position.x, e.position.y + 1.75, e.position.z);
      const hit = closestSegmentPoints(p.position, p.tripEnd, e.position, top);
      if (hit.dist2 > trig2) continue;

      // Tripped! Flash the beam, detonate the planted rocket, and fire focused frag along the beam axis for long spans.
      this.tripTargets.length = 0;
      c.audio.play('stake_beep', { position: p.position, volume: 0.8, pitch: 2.15 });
      const crossAt = this.end.lerpVectors(p.position, p.tripEnd, hit.s);
      c.fx.beam(p.position, crossAt, 'laser', 0.06, 0.16);
      p.live = false;
      this.explode(p, p.stuckNormal);
      if (e.alive) {
        const frag = this.airburstFrag;
        frag.damage = p.blastDamage * 0.75;
        frag.source = p.source;
        frag.team = p.team;
        frag.maxDistance = p.tripLen + 1;
        frag.force = 22;
        frag.severMult = 2;
        frag.type = 'explosive';
        frag.tracer = 'heavy';
        frag.tracerFrom = p.position;
        frag.impactScale = 1.1;
        this.combat.fireRay(p.position, p.tripDir, frag);
      }
      return;
    }
    this.tripTargets.length = 0;
  }

  /**
   * A round with budget left meets a wall. It marks the near face, comes out of the far one and flies on from there next
   * frame. A vehicle takes the round instead: its parts are not cover.
   */
  private goThrough(p: Projectile, wall: RayHit): boolean {
    const c = this.ctx;
    const dir = this.dir;
    if (!p.cosmetic && (p.team === 'player' && c.enemies.vehicles
      ? c.enemies.vehicles.shot(wall.collider, wall.point, p.damage, p.source)
      : c.progression?.driveables?.hitParked(wall.collider, wall.point, p.damage))) {
      p.live = false;
      return true;
    }
    if (!passWall(c.physics, p.budget, wall, dir, this.exit, this.exitNormal)) return false;
    p.throughWall = true;
    const material = p.kind === 'bullet' ? bulletSurface(c, wall, dir, this.contact) : wall.surface;
    const scale = p.kind === 'bullet' ? bulletScale(p, 1) : 1;
    if (material) c.fx.impact(p.kind === 'bullet' ? this.contact : wall.point, wall.normal, material, scale, 'entry');
    if (p.kind === 'bullet') bulletImpact(c, wall, p, 0.9, material);
    else c.audio.play(SURFACE_SOUND[wall.surface], { position: wall.point, volume: 0.8, pitchJitter: 0.08 });
    if (!p.cosmetic) c.world.objects?.damageExplosive(wall.collider, p.damage, p.source, wall.point);
    if (material) this.combat.exitWall(this.exit, dir, this.exitNormal, material, scale, wall.collider);
    p.position.copy(this.exit).addScaledVector(dir, 0.02);
    p.damage = p.baseDamage * damageKept(p.budget);
    // Whoever stood against the near face has had their turn. Beyond the wall the round is new to everyone.
    p.lastHit = -1;
    return true;
  }

  private stakeLands(p: Projectile, wall: RayHit): void {
    const c = this.ctx;
    const bomb = p.fuse > 0;
    if (!bomb) this.visuals.stick(wall.point, this.dir, TUNING.stake.stuckSeconds);
    c.fx.impact(wall.point, wall.normal, wall.surface, 1.2);
    c.render.decals.add('crack', wall.point, wall.normal, 0.5, rand(0, 6.28));
    c.audio.play('stake_hit_wall', { position: wall.point });
    if (!p.cosmetic) c.world.objects?.damageExplosive(wall.collider, p.damage, p.source, wall.point);
    if (bomb) {
      this.stickBomb(p, wall.point, this.dir, wall.normal, null, undefined);
      return;
    }
    if (p.explosive) this.explode(p, wall.normal);
    if (p.pinned) {
      c.audio.play('stake_twang', { position: wall.point });
      this.combat.feel.stop(0.03);
    }
  }

  /**
   * An exploding bolt sticks: in the wall at `normal`, or in `enemy` by `bone`, where it rides his body, alive or a
   * ragdoll, until it goes off. Sunk nose first as a stake in a wall is, most of the shaft showing.
   */
  private stickBomb(
    p: Projectile, point: THREE.Vector3, dir: THREE.Vector3, normal: THREE.Vector3 | null, enemy: EnemyInstance | null,
    bone: number | undefined,
  ): void {
    p.resting = true;
    p.age = 0;
    p.beeps = 0;
    p.blink = 0;
    p.life = p.fuse + 1;
    p.position.copy(point).addScaledVector(dir, -BOLT_SINK);
    p.velocity.copy(dir).multiplyScalar(0.01);
    if (normal) p.stuckNormal.copy(normal);
    else p.stuckNormal.set(0, 0, 0);
    const b = enemy && bone !== undefined ? enemy.char.bones[bone] : undefined;
    p.stuckBone = b ?? null;
    if (!b || !enemy) return;
    const inv = this.inverse.copy(b.matrixWorld).invert();
    p.stuckLocal.copy(p.position).applyMatrix4(inv);
    p.stuckAxis.copy(dir).transformDirection(inv);
    // A friend's bolt rides his body here too; whether he panics is the host's word.
    if (!p.cosmetic) this.ctx.enemies.afflict(enemy, 'bolt', p.fuse);
  }

  /** A stuck exploding bolt: it follows its bone, beeps quicker and quicker, then goes off. */
  private stepBomb(p: Projectile, dt: number): void {
    const b = p.stuckBone;
    if (b) {
      p.position.copy(p.stuckLocal).applyMatrix4(b.matrixWorld);
      p.velocity.copy(p.stuckAxis).transformDirection(b.matrixWorld).multiplyScalar(0.01);
    }
    p.age += dt;
    p.blink -= dt;
    const beeps = TUNING.stake.bomb.beeps;
    while (p.beeps < beeps.length && p.age >= beeps[p.beeps]!) {
      const c = this.ctx;
      c.audio.play('stake_beep', { position: p.position, pitch: 1 + 0.06 * p.beeps });
      c.render.lights.flash(p.position, 0xff2a1a, 3, 3, 0.09);
      p.blink = 0.09;
      p.beeps++;
    }
    if (p.age < p.fuse) return;
    this.explode(p, p.stuckNormal.lengthSq() > 0 ? p.stuckNormal : undefined);
    p.live = false;
  }

  /**
   * A Milkor MGL sticky bomb or a satchel charge latches on where it lands, flush to `normal`, and takes hold of what it
   * landed on (hold.ts): the bone of a struck `enemy`, a vehicle or anything else whose hit box (`collider`) moves. It goes
   * where that goes until it is set off. Plain map geometry holds nothing: the charge just stays.
   */
  private stickCharge(
    p: Projectile, point: THREE.Vector3, normal: THREE.Vector3, enemy: EnemyInstance | null, bone: number | undefined,
    collider: RAPIER.Collider | null = null, onShield = false,
  ): void {
    const c = this.ctx;
    p.resting = true;
    p.age = 0;
    p.blink = 1;
    p.life = p.kind === 'plasma' ? (p.fuse > 0 ? p.fuse : LANCE_MODS.sticky.fuse) : 600;
    p.trail = 'none';
    const out = this.w.copy(normal);
    if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
    else out.normalize();
    const gap = p.kind === 'plasma' ? 0.08 : p.source === 'satchel' ? 0.055 : 0.045;
    p.position.copy(point).addScaledVector(out, gap);
    p.velocity.copy(out).multiplyScalar(0.01);
    p.stuckNormal.copy(enemy ? this.v.set(0, 0, 0) : out);
    p.stuckBone = null;
    p.stuckEnemy = enemy;
    p.stuckEnemyUid = enemy ? enemy.uid : 0;
    p.stuckOnShield = onShield;
    const h = p.hold;
    h.clear();
    if (enemy) {
      // The body is held by its bone whether the hit left him alive or not: a ragdoll is the same bones.
      const char = enemy.char;
      const held = bone !== undefined && char?.bones ? boneOnBody(char, bone) : -1;
      const b = held >= 0 ? char.bones[held] : undefined;
      if (b && b.parent && char.live !== false) h.toBone(char, held, b, p.position, out);
      else if (enemy.alive) h.toEnemy(enemy, p.position);
    } else if (collider) {
      const carrier = carrierOf(collider);
      if (carrier) {
        // Onto the model itself, not the plain box round it.
        seat(carrier, p.position, out, gap);
        h.toCarrier(carrier, p.position, out);
      } else if (this.moves(collider)) h.toBox(collider, p.position, out);
    }
    if (p.charge) {
      seatCharge(c, p);
      if (p.charge === 'tankmine' && !p.cosmetic && !enemy && hullNear(c, p.position, 0.35) < Infinity) p.goesIn = CHARGES.tankmine.clamp;
    }
    // Co-op: the others' copies of it take hold of the same thing, in the same place on it.
    if (p.tag !== 0 && !p.cosmetic) this.tellHold(p, enemy);
    if (p.kind === 'plasma') {
      c.audio.play('lance_plasma', { position: p.position, volume: 0.55, pitch: 1.35 });
      c.fx.sparks(point, out, 6, 0x5dff8a);
      c.render.lights?.flash?.(p.position, 0x5dff8a, 8, 5, 0.12);
    } else if (p.source === 'satchel') {
      p.beeps = 0;
      c.audio.play('body_thud', { position: p.position, volume: 0.65, pitch: 0.8 });
      c.audio.play('mgl_stick', { position: p.position, pitch: 0.78 });
      c.audio.play('stake_beep', { position: p.position, volume: 0.45, pitch: 1.15 });
      // Laid by hand, it strikes no sparks.
      if (p.charge !== 'ied') c.fx.sparks(point, out, 4, 0xff5522);
    } else {
      c.audio.play('mgl_stick', { position: p.position });
      c.fx.sparks(point, out, 3, 0xffaa44);
    }
  }

  /**
   * True for a hit box that something may move by hand: a box, a ball, a capsule. The map itself is triangle meshes and
   * height fields, which never move, so a charge on a wall or the floor holds nothing and costs nothing a frame.
   */
  private moves(collider: RAPIER.Collider): boolean {
    const shape = (collider as { shapeType?(): number }).shapeType?.();
    const kinds = this.ctx.physics.R?.ShapeType;
    return shape === undefined || !kinds || (shape !== kinds.TriMesh && shape !== kinds.HeightField);
  }

  /** Co-op: tells the other screens what the local player's charge `p` took hold of, and where on it. */
  private tellHold(p: Projectile, enemy: EnemyInstance | null): void {
    const world = this.ctx.coop?.world;
    if (!world?.stuck) return;
    const h = p.hold;
    if (enemy && h.kind === HOLD_BONE) world.stuck(p.tag, h.local, h.axis, enemy.uid, h.bone);
    else if (h.carrierLink && (p.source === 'satchel' || p.source === 'mgl')) {
      p.vehicleSticky = true;
      world.stuck(p.tag, h.local, h.axis, -h.carrierLink.id, -1);
    } else world.stuck(p.tag, p.position, this.v.copy(p.velocity).normalize(), 0, -1);
  }

  /** Planted sticky bomb, satchel charge, or sticky plasma ball: goes where what it holds goes, and pulses until pop/detonation. */
  private stepSticky(p: Projectile, dt: number): void {
    if (!this.ride(p, dt)) return;
    p.age += dt;
    if (p.kind === 'plasma') {
      const fuse = p.fuse > 0 ? p.fuse : LANCE_MODS.sticky.fuse;
      const frac = clamp(p.age / fuse);
      p.blink = Math.sin(p.age * (14 + 28 * frac)) > 0 ? 1 : 0;
      if (Math.random() < (6 + 18 * frac) * dt) this.ctx.fx.sparks(p.position, UP, 2, 0x5dff8a);
      if (frac > 0.72 && p.blink > 0) this.ctx.render.lights?.flash?.(p.position, 0x5dff8a, 10, 6, 0.06);
      return;
    }
    if (special(p.charge)) {
      // Clicked already: it is only counting down.
      if (p.goesIn > 0 || !watchCharge(this.ctx, p, dt)) return;
      // The click, then the blast: long enough to hear, too short to step off.
      this.ctx.audio.play('stake_beep', { position: p.position, volume: 0.9, pitch: 2.2 });
      this.ctx.audio.play('fire_select', { position: p.position, volume: 1, pitch: 0.8 });
      const click = p.charge === 'mine' ? CHARGES.mine.click : p.charge === 'tankmine' ? CHARGES.tankmine.click : 1;
      p.goesIn = click;
      return;
    }
    if (p.source === 'satchel') {
      const interval = TUNING.satchel.beepInterval;
      p.blink = (p.age % interval) < 0.24 ? 1 : 0;
      if (p.age >= (p.beeps + 1) * interval) {
        p.beeps++;
        if (!p.cosmetic) this.ctx.audio.play('stake_beep', { position: p.position, volume: 0.28, pitch: 1.15 });
      }
    } else {
      p.blink = (p.age * 2.2) % 1 < 0.38 ? 1 : 0;
    }
  }

  /**
   * Puts a planted charge where its hold is now. False: the hold is gone and the charge has dropped. A sticky plasma ball
   * whose hold is gone does not drop (it has no weight and its fuse is a second): it stays where it last was and pops on time.
   */
  private ride(p: Projectile, dt: number): boolean {
    const h = p.hold;
    if (h.kind === HOLD_NONE) return true;
    if (!h.follow(p.position, this.w, dt)) {
      if (p.kind === 'plasma') {
        h.clear();
        p.stuckNormal.set(0, 0, 0);
        return true;
      }
      this.dropCharge(p);
      return false;
    }
    p.velocity.copy(this.w).multiplyScalar(0.01);
    // A vehicle's face turns with it, and a blast stands off the face as it is now.
    if (h.surface) p.stuckNormal.copy(this.w);
    return true;
  }

  /**
   * What a planted charge held is gone (the body cleared away or blown apart, the vehicle destroyed and its hit box taken
   * off the map): it drops. It falls from where it was with the speed it was carried at, still armed, and sticks to
   * whatever it lands on.
   */
  private dropCharge(p: Projectile): void {
    p.resting = false;
    p.velocity.copy(p.hold.velocity);
    p.hold.clear();
    p.hold.dropped = true;
    p.stuckEnemy = null;
    p.stuckEnemyUid = 0;
    p.stuckOnShield = false;
    p.stuckNormal.set(0, 0, 0);
    p.life = DROP_LIFE;
    p.lastHit = -1;
    p.visualHold = 0;
    p.lastTrail.copy(p.position);
  }

  /** A limb came off a body (`gore:limb`): a charge on one of its bones goes with the limb. */
  private limbOff(char: CharacterInstance, limb: SeveredLimb, mask: Uint8Array): void {
    for (let i = 0; i < this.live.length; i++) {
      const h = this.live[i]!.hold;
      if (h.kind === HOLD_BONE && h.body === char && mask[h.bone] === 1) h.toLimb(limb);
    }
  }

  /**
   * As the frame is drawn (render `beforeDraw`): bodies, ragdolls and driven vehicles have moved since the projectiles'
   * own step, so the charges on them are put where they are now and drawn again. Without it a charge on a motorcycle
   * trails it by a frame of its speed. Does nothing with no charge on a body or a vehicle.
   */
  private readonly settle = (): void => {
    let moved = false;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.resting || !p.sticky || !p.hold.late) continue;
      // A hold lost here is left for the next step to drop, in its own place in the frame.
      if (!p.hold.follow(p.position, this.w, 0)) continue;
      p.velocity.copy(this.w).multiplyScalar(0.01);
      moved = true;
    }
    if (moved) this.visuals.draw(this.live, 0);
  };

  /**
   * Co-op: a friend's charge `tag` took hold on their screen. Its copy here goes to the same place: on `bone` of enemy
   * `uid` at `at` facing `axis`, both in the bone's own space, or (uid 0) at world `at` facing `axis`, where it takes hold
   * of whatever moving thing this screen has there. A negative uid identifies a player vehicle, in the hull's own space.
   */
  hold(tag: number, at: THREE.Vector3, axis: THREE.Vector3, uid: number, bone: number): void {
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.cosmetic || p.tag !== tag) continue;
      if (p.quiver.active && lodgeCosmeticFuse(this.ctx, p, at, axis, uid, bone)) return;
      if (!p.sticky) continue;
      const c = this.ctx;
      p.resting = true;
      p.life = p.kind === 'plasma' ? (p.fuse > 0 ? p.fuse : LANCE_MODS.sticky.fuse) + 0.5 : 600;
      p.trail = 'none';
      p.stuckBone = null;
      p.stuckNormal.set(0, 0, 0);
      p.hold.clear();
      if (uid < 0) {
        p.vehicleSticky = true;
        const links = carrierLinks(c);
        let link = links.get(-uid);
        if (!link) links.set(-uid, link = { id: -uid, current: null });
        p.hold.toCarrierLocal(link, at, axis);
        this.ride(p, 0);
        if (p.charge) seatCharge(c, p);
        return;
      }
      if (uid > 0) {
        let enemy: EnemyInstance | null = null;
        const alive = c.enemies.alive;
        for (let k = 0; k < alive.length; k++) if (alive[k]!.uid === uid) { enemy = alive[k]!; break; }
        const b = enemy?.char?.bones?.[bone];
        // Not on this screen (dead here already, or not yet arrived): the copy stays where its own flight left it.
        if (!enemy || !b || !b.parent) return;
        p.hold.toBoneLocal(enemy.char, bone, b, at, axis);
        this.ride(p, 0);
        if (p.charge) seatCharge(c, p);
        return;
      }
      const out = this.end.copy(axis);
      if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
      else out.normalize();
      p.position.copy(at);
      p.velocity.copy(out).multiplyScalar(0.01);
      p.stuckNormal.copy(out);
      p.age = 0;
      // What is under it here: a ray back into the face it sits on.
      const from = this.v.copy(at).addScaledVector(out, 0.25);
      const dir = this.want.copy(out).negate();
      const wall = c.physics.raycastInto?.(from, dir, 0.6, CG.World, this.wallHit) ? this.wallHit : null;
      const collider = wall?.collider ?? null;
      const carrier = collider ? carrierOf(collider) : null;
      if (carrier) p.hold.toCarrier(carrier, p.position, out);
      else if (collider && this.moves(collider)) p.hold.toBox(collider, p.position, out);
      if (p.charge) seatCharge(c, p);
      return;
    }
  }

  /** Host: settle the guest's accepted charge against the current hull and resolve its blast once. */
  popVehicleSticky(tag: number, owner: string, spec: ExplosionSpec): boolean {
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || !p.cosmetic || !p.vehicleSticky || p.tag !== tag) continue;
      if (p.resting) this.ride(p, 0);
      this.end.copy(p.position);
      if (p.stuckNormal.lengthSq() > 0) {
        this.end.addScaledVector(p.stuckNormal, 0.15);
        spec.normal = p.stuckNormal;
      } else spec.normal = undefined;
      p.live = false;
      const world = this.ctx.coop?.world;
      const before = world?.creditAs(owner);
      try {
        if (special(p.charge)) {
          // Theirs, but the vehicle and so the blast are the host's: here it is the real one, once.
          p.cosmetic = false;
          p.tag = 0;
          p.blastRadius = spec.radius;
          p.blastDamage = spec.damage;
          p.blastKind = spec.kind;
          fireCharge(this.ctx, this.combat, p, true);
        } else this.combat.explode(this.end, spec);
      } finally {
        world?.creditAs(before ?? null);
        const index = this.live.indexOf(p);
        if (index >= 0) this.retire(index);
      }
      return true;
    }
    return false;
  }

  /** The host answered a detonation request. The blast itself arrives through the normal world explosion path. */
  endVehicleSticky(tag: number, local: boolean): void {
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (p.tag !== tag || p.cosmetic === local || !p.vehicleSticky) continue;
      p.live = false;
      if (special(p.charge)) {
        // What it throws and burns is drawn by every screen for itself, as when it goes off on the ground (`land`).
        p.cosmetic = true;
        this.combat.watching++;
        try { fireCharge(this.ctx, this.combat, p); } finally { this.combat.watching--; }
      }
      this.retire(i);
      return;
    }
  }

  private requestVehiclePop(p: Projectile): boolean {
    if (!p.vehicleSticky || this.ctx.coop?.hosting !== false || !this.ctx.coop.world) return false;
    if (!p.popPending) {
      this.ctx.coop.world.requestVehiclePop(p.tag);
      p.popPending = true;
      p.life = 5;
    }
    return true;
  }

  private stepGrenade(p: Projectile, dt: number): void {
    const c = this.ctx;
    p.fuse -= dt;
    if (p.awaiting) {
      // Co-op guest: sent back, and the host has not yet said it is ours. It flies on, held, until it does (`returnVerdict`);
      // the host's own may have gone off first, and then this one never does.
      p.life = Math.max(p.life, 1);
      p.awaitLeft -= dt;
      if (p.awaitLeft <= 0) {
        p.live = false;
        return;
      }
      if (p.fuse < 0) p.fuse = 0;
    } else if (p.fuse <= 0) {
      this.explode(p, undefined);
      p.live = false;
      return;
    }
    if (p.resting) return;

    if (p.turnRate > 0 && p.target) this.guide(p, dt);
    p.velocity.y -= p.gravity * dt;
    let left = dt;
    for (let bounce = 0; bounce < 4 && left > 0; bounce++) {
      const speed = p.velocity.length();
      if (speed < 1e-3) break;
      const dir = this.dir.copy(p.velocity).divideScalar(speed);
      const len = speed * left;
      const reach = len + GRENADE_RADIUS;
      if (p.team === 'player' && !p.awaiting) {
        if (bladesOut.n > 0 && this.bladeTurn(p, dir, len)) return;
        const hit = c.enemies.raycast(p.position, dir, len);
        if (hit) {
          const shielded = hit.enemy as EnemyInstance & { shield?: boolean; shieldBroken?: number; downed?: boolean };
          if (
            shielded.shield
            && !(shielded.shieldBroken && shielded.shieldBroken > 0)
            && !shielded.downed
            && shieldBlocksAngleAndRegion(hit.enemy.yaw, dir.x, dir.y, dir.z, hit.region)
          ) {
            // Thrown grenades bounce off active frontal riot shields like off a wall and keep their normal fuse running.
            const travel = Math.max(0, hit.distance - GRENADE_RADIUS);
            p.position.addScaledVector(dir, travel);
            left -= travel / speed;
            const n = this.w.set(Math.sin(hit.enemy.yaw), 0.1, Math.cos(hit.enemy.yaw)).normalize();
            // Step clear along the shield outward normal so the next bounce iteration cannot re-hit the same capsule.
            p.position.addScaledVector(n, GRENADE_RADIUS * 0.6);
            const into = p.velocity.dot(n);
            if (into < 0) {
              p.velocity.addScaledVector(n, -into);
              p.velocity.multiplyScalar(TUNING.grenade.friction);
              p.velocity.addScaledVector(n, -into * TUNING.grenade.restitution);
            } else {
              p.velocity.addScaledVector(n, 2.5);
            }
            c.audio.play('riot_shield_hit', { position: p.position, volume: 0.78, pitch: 1.08, pitchJitter: 0.08 });
            p.trick ??= 'shieldBounce';
            this.playGrenadeClink(p, -into, 1.2, 10);
            c.fx.sparks?.(hit.point, n, 8, 0xffe0a0);
            continue;
          }
          // A frag to the bare body goes off there and then: bouncing off a target feels like a bug.
          p.position.copy(hit.point);
          this.explode(p, undefined);
          p.live = false;
          return;
        }
      }
      // A Bulwark wall stops a thrown enemy grenade from its front: it goes off on the face, the wall pays for it.
      if (p.team === 'enemy' && this.shieldStop(p, dir, len)) return;
      if (p.team === 'enemy' && p.explosive && (!p.cosmetic || this.canReturnFlashCopy(p)) && this.deflectGrenadeStep(p, dir, len)) return;
      const hasInto = typeof c.physics.raycastInto === 'function';
      const wall = hasInto
        ? (c.physics.raycastInto(p.position, dir, reach, CG.World, this.wallHit) ? this.wallHit : null)
        : c.physics.raycast(p.position, dir, reach, CG.World);
      if (!wall) {
        p.position.addScaledVector(dir, len);
        break;
      }
      const travel = Math.max(0, wall.distance - GRENADE_RADIUS);
      p.position.addScaledVector(dir, travel);
      left -= travel / speed;

      const n = wall.normal;
      const into = p.velocity.dot(n);
      if (into >= 0) break;
      p.velocity.addScaledVector(n, -into);
      p.velocity.multiplyScalar(TUNING.grenade.friction);
      p.velocity.addScaledVector(n, -into * TUNING.grenade.restitution);
      this.playGrenadeClink(p, -into, 1.5, 12);
      if (p.velocity.lengthSq() < 0.6 && n.y > 0.5) {
        p.velocity.set(0, 0, 0);
        p.resting = true;
        break;
      }
    }
  }

  /** Plays a positional bounce clink with audible floor (0.35..1), uniform 0.8..1.25 random pitch, and a per-grenade gap. */
  private playGrenadeClink(p: Projectile, intoSpeed: number, minSpeed: number, fullSpeed: number): void {
    if (intoSpeed <= minSpeed) return;
    const now = typeof this.ctx.time?.elapsed === 'number' ? this.ctx.time.elapsed : (p.initialFuse - p.fuse);
    if (now - p.lastClinkAt < GRENADE_CLINK_GAP) return;
    p.lastClinkAt = now;
    this.ctx.audio.play('grenade_clink', {
      position: p.position,
      volume: clamp(intoSpeed / fullSpeed, 0.35, 1),
      pitch: 0.8 + Math.random() * 0.45,
      pitchJitter: 0,
    });
  }

  /** Plays the positional grenade deflect/punt impact and, when hosting co-op, broadcasts it to guests via `efx`. */
  private playGrenadePunt(position: THREE.Vector3, broadcast: boolean): void {
    this.ctx.audio.play('grenade_punt', { position });
    if (broadcast && this.ctx.coop?.hosting) {
      this.ctx.coop.world?.enemySound?.('grenade_punt', position);
    }
  }

  /** A flak shell's fuze over this step: true when it went off. */
  private flakFuze(p: Projectile, dir: THREE.Vector3, len: number): boolean {
    const hasInto = typeof this.ctx.physics.raycastInto === 'function';
    const wall = hasInto
      ? (this.ctx.physics.raycastInto(p.position, dir, len + 1, CG.World, this.wallHit) ? this.wallHit : null)
      : this.ctx.physics.raycast(p.position, dir, len + 1, CG.World);
    const [along, off] = nearestAhead(this.ctx, p.position, dir, len, this.ahead);
    const at = flakFuze(len, wall ? wall.distance : Infinity, along, off);
    if (at < 0) return false;
    p.position.addScaledVector(dir, at);
    this.explode(p, undefined);
    p.live = false;
    return true;
  }

  /** A Howitzer cluster shell's standoff fuze (~7 m short of walls/enemies): true when it bursts into bomblets. */
  private clusterFuze(p: Projectile, dir: THREE.Vector3, speed: number, dt: number): boolean {
    const at = checkClusterStandoff(this.ctx, p.position, dir, speed, dt, this.w);
    if (!at) return false;
    p.position.copy(at);
    this.explode(p, undefined);
    p.live = false;
    return true;
  }

  /** Heavy bomber CBU-105 aerial cluster canister fuze (~28 m above ground on descent): true when it bursts into 52 AP bomblets. */
  private aerialClusterFuze(p: Projectile, dt: number): boolean {
    const at = checkAerialClusterAirburst(this.ctx, p.position, p.velocity, dt, this.w);
    if (!at) return false;
    p.position.copy(at);
    this.explode(p, undefined);
    p.live = false;
    return true;
  }

  /**
   * Programmed airburst (Bodkin OICW 20 mm grenade or Rocket Airburst fuze): detonates in mid-air at the set range with
   * a crisp amber shock ring, sparks, and downward-biased shrapnel that hits enemies behind cover from above.
   */
  private detonateAirburst(p: Projectile, dir: THREE.Vector3): void {
    const c = this.ctx;
    const at = this.end.copy(p.position);
    const isRocket = p.kind === 'rocket';
    p.trick = 'airburst';
    if (p.explosive) this.explode(p, undefined);
    c.fx.ring(at, UP, '#ffaa38', Math.max(isRocket ? 5.2 : 3.6, p.blastRadius * 1.15));
    c.fx.sparks(at, dir, isRocket ? 36 : 26, '#ffc864');
    c.render.lights.flash(at, '#ffaa38', isRocket ? 24 : 18, isRocket ? 16 : 12, 0.1);
    const S = p.siege ? TUNING.rocketSiege : TUNING.rocketAirburst;
    const radius = isRocket ? S.shrapnelRange : TUNING.oicw.shrapnelRadius;
    if (p.cosmetic || p.ghost) {
      if (isRocket) {
        const sprays = 8;
        for (let i = 0; i < sprays; i++) {
          const ang = (i / sprays) * Math.PI * 2;
          this.want.set(Math.cos(ang) * 0.65, -0.76, Math.sin(ang) * 0.65).normalize();
          const hit = typeof c.physics.raycastInto === 'function'
            ? (c.physics.raycastInto(at, this.want, radius, CG.World, this.wallHit) ? this.wallHit : null)
            : c.physics.raycast(at, this.want, radius, CG.World);
          const dist = hit ? hit.distance : radius;
          this.v.copy(at).addScaledVector(this.want, dist);
          c.fx.tracer(at, this.v, 'heavy');
          if (hit) c.fx.impact(hit.point, hit.normal, hit.surface, 0.9);
        }
      }
      return;
    }
    const maxHits = isRocket ? S.shrapnelCount : TUNING.oicw.shrapnelMaxTargets;
    const frag = this.airburstFrag;
    frag.damage = isRocket ? S.shrapnelDamage : TUNING.oicw.shrapnelDamage;
    frag.source = p.source || (isRocket ? 'rocket' : 'bodkin');
    frag.team = p.team;
    frag.maxDistance = radius;
    frag.force = isRocket ? 16 : 10;
    frag.severMult = 1.8;
    frag.type = 'pellet';
    frag.tracer = 'heavy';
    frag.tracerFrom = at;
    frag.impactScale = isRocket ? 1.1 : 0.9;

    const n = c.enemies.query(at, radius, this.nearby) || 0;
    let hits = 0;
    for (let i = 0; i < n && hits < maxHits; i++) {
      const e = this.nearby[i]!;
      if (!e.alive) continue;
      // Aim toward upper torso/head so overhead airburst clears waist-high cover cleanly.
      this.want.set(e.center.x, e.center.y + (isRocket ? 0.35 : 0), e.center.z).sub(at);
      const dist = this.want.length();
      if (dist < 1e-3 || dist > radius) continue;
      this.want.divideScalar(dist);
      this.combat.fireRay(at, this.want, frag);
      hits++;
    }
    this.nearby.length = 0;
    // Rocket airburst also paints a visible downward cone of hot shrapnel streaks for visual readability.
    if (isRocket) {
      const sprays = Math.min(8, Math.max(0, maxHits - hits));
      for (let i = 0; i < sprays; i++) {
        const ang = (i / Math.max(1, sprays)) * Math.PI * 2;
        this.want.set(Math.cos(ang) * 0.65, -0.76, Math.sin(ang) * 0.65).normalize();
        this.combat.fireRay(at, this.want, frag);
      }
    }
  }

  explode(p: Projectile, normal: THREE.Vector3 | undefined): void {
    // Co-op: the others' copy of this round ends here and now, wherever it has got to on their screens.
    if (p.tag !== 0 && !p.cosmetic) this.ctx.coop?.world?.landed(p.tag, p.position);
    // The full-size interceptor has a second, low report and a broad pressure ring. The ordinary
    // rocket explosion still owns all damage and cover checks, including on co-op clients.
    if (p.quiver.active && p.quiver.round.sam && !p.quiver.round.child) {
      this.ctx.fx.ring(p.position, normal ?? UP, '#ffba58', p.blastRadius * 1.8);
      this.ctx.audio.play('tank_cannon', { position: p.position, pitch: 0.68, volume: 0.8 });
      // One big rocket, one big explosion: the dome, the column and the dust of it, on every screen.
      jumboBlast(this.ctx, p.position, QUIVER_MODS.sam.dome);
    }
    // Tandem precursor strips shields & armour before main blast (runs once per rocket, even on near-miss/wall impact).
    if (p.tandem && !p.tandemFired) {
      const d = this.w.copy(p.velocity);
      if (d.lengthSq() > 1e-4) d.normalize();
      else d.set(0, -1, 0);
      this.tandemPrecursor(p, p.position, d, null);
    }
    if (special(p.charge)) {
      fireCharge(this.ctx, this.combat, p);
      return;
    }
    // Mirrored Sticky Cluster Shatter sub-orb on a co-op guest: draw & sound its cosmetic plasmaBurst locally (zero damage, zero wire).
    if (p.cosmetic && p.noCombo && p.kind === 'plasma') {
      const c = this.ctx;
      const at = this.v.copy(p.position);
      if (normal) at.addScaledVector(normal, 0.15);
      const def = EXPLOSIONS[p.blastKind];
      c.fx.explosion(at, { radius: p.blastRadius, kind: p.blastKind, scale: p.blastScale, normal });
      for (let i = 0; i < def.sounds.length; i++) {
        const s = def.sounds[i]!;
        c.audio.play(s.id, { position: at, volume: s.volume ?? 1, pitch: s.pitch ?? 1, pitchJitter: s.pitchJitter });
      }
      c.physics.radialImpulse?.(at, p.blastRadius * 1.35, def.impulse * p.blastRadius);
      return;
    }
    // A friend's flak, cluster, WP, napalm, or Lance implosion round bursts for the eye and the ear (stepped under `Combat.watching`).
    if (p.cosmetic && !p.flak && !p.cluster && !p.aerialCluster && !p.wp && !p.napalm && p.lanceMod !== 'implosion') return;
    if (p.lanceMod === 'implosion') {
      this.implosions.spawn(p.position, normal ?? null, p.blastDamage, p.cosmetic);
      return;
    }
    if (p.flak) {
      flakBurst(this.ctx, this.combat, p.position, this.v.copy(p.velocity).normalize(), p.source);
      return;
    }
    if (p.aerialCluster) {
      detonateAerialCluster(this.ctx, p.position, this.v.copy(p.velocity).normalize(), p.source || 'lancer_cluster', p.cosmetic);
      return;
    }
    if (p.cluster) {
      detonateCluster(this.ctx, p.position, this.v.copy(p.velocity).normalize(), `${p.source}_cluster`, p.cosmetic);
      return;
    }
    if (p.wp) {
      this.wp.spawn(p.position, `${p.source}_wp`, p.cosmetic, p.siege ? TUNING.rocketSiege.cloud : 1);
      if (p.cosmetic) return;
    }
    if (p.napalm) {
      this.combat.napalmBurst(p.position, p.velocity, `${p.source}_napalm`, Math.max(12, p.blastRadius), p.cosmetic);
      if (p.cosmetic) return;
    }
    // Lift the centre off the surface, or every line-of-sight ray starts inside the wall it hit.
    const at = this.v.copy(p.position);
    if (normal) at.addScaledVector(normal, 0.15);
    // The actual position of the grenade is the source of the flash. A guest's accepted return asks the host to bang it.
    if (isFlashSource(p.source)) {
      if (isGuest(this.ctx)) {
        if (p.returnedNet) this.ctx.coop?.world?.flashReturned(p.returnedNet, at);
      } else {
        const bang = this.bang;
        bang.position.copy(at);
        bang.by = p.thrower;
        bang.returned = p.thrownBack;
        this.ctx.events.emit('flashbang:bang', bang);
      }
      return;
    }

    const b = this.blastSpec;
    b.radius = p.blastRadius;
    b.damage = p.blastDamage;
    b.kind = p.blastKind;
    // Its own name, so walls, vehicles and the score know the siege blast from a plain rocket's.
    b.source = p.siege && p.blastKind === 'siege' && p.source === 'rocket' ? 'rocket_siege' : p.source;
    b.wreck = p.blastWreck;
    b.trick = p.trick;
    if (!b.trick && p.sticky && p.stuckEnemy) {
      b.trick = !p.stuckEnemy.alive || p.stuckEnemy.uid !== p.stuckEnemyUid ? 'corpseStick'
        : p.stuckOnShield ? 'shieldStick' : 'stick';
    }
    b.team = p.team;
    b.instakill = p.blastInstakill;
    b.selfDamage = p.blastSelf;
    b.playerPush = p.blastPush;
    b.scale = p.blastScale;
    b.look = p.blastLook;
    b.shake = p.blastShake;
    b.cosmetic = p.ghost;
    b.mirrored = p.blastMirrored;
    // Still the man's own grenade only while it is his: kicked or caught back, it is the player's.
    b.thrower = p.kind === 'grenade' && p.thrower > 0 ? p.thrower : undefined;
    b.throwTag = p.team === 'enemy' && p.blastTag > 0 ? p.blastTag : undefined;
    b.normal = normal;
    b.worldObject = undefined;
    if (p.thermobaric || p.blastKind === 'thermobaric') {
      const c = this.ctx;
      const radius = p.blastRadius;
      const def = EXPLOSIONS.thermobaric;
      c.fx?.explosion?.(at, { radius, kind: 'thermobaric', scale: p.blastScale ?? 1.45, normal });
      for (let i = 0; i < def.sounds.length; i++) {
        const s = def.sounds[i]!;
        c.audio?.play?.(s.id, { position: at, volume: s.volume ?? 1, pitch: s.pitch ?? 1, pitchJitter: s.pitchJitter });
      }
      // Strong shockwave camera shake & flash felt even by the high-flying B-1B pilot.
      const camPos = c.render?.camera?.position;
      if (camPos) {
        const dist = camPos.distanceTo(at);
        const shakeReach = Math.max(radius + def.shakeRange, 180);
        const k = clamp(1 - dist / shakeReach);
        if (k > 0) {
          this.combat.feel?.shake?.((p.blastShake ?? def.shake) * k);
          if (k > 0.25) c.render?.post?.flash?.(0xff8c3a, def.flash * k, 0.32);
        }
      }
      if (!p.ghost && !p.cosmetic) {
        // Tier-3 structural destruction across the full thermobaric radius (`ac130_bomb` is Tier-3 rated in destruction.ts).
        c.world?.objects?.damageExplosivesInRadius?.(at, radius, p.blastDamage, 'ac130_bomb');
        // Armor-crushing overpressure shock on enemy vehicles, tanks, and emplacements.
        c.enemies?.vehicles?.frameBlow?.(at, radius, p.blastDamage * 0.55, null, 'frame_howitzer');
      }
      // Run Combat.explode with 'thermobaric' blast rings and worldObject=true to skip duplicate FX/audio/world damage.
      b.kind = 'thermobaric';
      b.worldObject = true;
      // Its wall of air travels (EXPLOSIONS.thermobaric.wave, pressure.ts): bodies are struck and thrown as it reaches them,
      // and ragdolls and debris out to 1.5 radii as it passes, where one impulse used to throw it all on this frame.
      this.combat.explode(at, b);
      b.worldObject = undefined;
      return;
    }

    const owner = p.creditOwner;
    const world = owner ? this.ctx.coop?.world : null;
    if (world) {
      const prev = world.creditAs(owner);
      try { this.combat.explode(at, b); }
      finally { world.creditAs(prev); }
      return;
    }
    this.combat.explode(at, b);
  }

  private emitTrail(p: Projectile, realDt: number): void {
    if (p.trail === 'none') return;
    const fx = this.ctx.fx;
    p.ringClock += realDt;
    p.smokeClock += realDt;
    // Real time on purpose: at SLOWMO the shell crawls while rings keep coming, which coils the trail.
    const moved = p.position.distanceToSquared(p.lastTrail) > MIN_TRAIL_SPACING * MIN_TRAIL_SPACING;
    const at = this.v;
    switch (p.trail) {
      case 'smoke':
        if (p.smokeClock >= 0.06 && moved) {
          p.smokeClock = 0;
          p.lastTrail.copy(p.position);
          fx.smoke(this.behind(p, 0.3, at), 0xcccccc, 0.35, 1);
        }
        break;
      // The red canister a soldier throws for the mortars (enemies/commander/thrower.ts): you see where it came from.
      case 'marker':
        if (p.smokeClock >= 0.045 && moved) {
          p.smokeClock = 0;
          p.lastTrail.copy(p.position);
          fx.smoke(this.behind(p, 0.15, at), 0xff2a12, 0.7, 1.3);
        }
        break;
      case 'big':
        if (p.smokeClock >= 0.06 && moved) {
          p.smokeClock = 0;
          p.lastTrail.copy(p.position);
          fx.smoke(this.behind(p, 0.3, at), 0xcccccc, 1, 1.8);
        }
        break;
      case 'hellfire':
        if (p.smokeClock >= 0.06 && moved) {
          p.smokeClock = 0;
          p.lastTrail.copy(p.position);
          fx.smoke(this.behind(p, 0.3, at), 0xff6600, 0.4, 1.2);
          if (Math.random() < 0.5) fx.smoke(at, 0xffaa00, 0.3, 0.8);
        }
        break;
      case 'missile': {
        // Prominent aircraft missile contrail: distance-spaced lit smoke billows (size > 1.2 uses volumetric smoke
        // rather than tiny cubes) so curved air-to-air trajectories read cleanly across the sky without overwhelming
        // it like the killstreak anti-air SAM.
        const gap = p.lastTrail.distanceTo(p.position);
        const steps = Math.min(6, Math.floor(gap / MISSILE_SMOKE_STEP));
        if (steps > 0) {
          const smokeColor = p.team === 'enemy' ? 0xdcd6ce : 0xe4e8ec;
          for (let s = 1; s <= steps; s++) {
            at.lerpVectors(p.lastTrail, p.position, (s * MISSILE_SMOKE_STEP) / gap);
            fx.smoke(at, smokeColor, 1.32, 2.45);
          }
          p.lastTrail.lerp(p.position, (steps * MISSILE_SMOKE_STEP) / gap);
        }
        if (p.smokeClock >= 0.032) {
          p.smokeClock = 0;
          const tail = this.behind(p, 0.35, at);
          fx.smoke(tail, 0xffaa44, 0.42, 0.22);
          this.w.copy(p.velocity).negate();
          fx.sparks(tail, this.w, 2, p.team === 'enemy' ? 0xff9238 : 0xffcf70);
        }
        break;
      }
      case 'rings':
        if (p.ringClock >= 0.06 && moved) {
          p.ringClock = 0;
          p.lastTrail.copy(p.position);
          fx.ring(this.behind(p, 0.2, at), p.velocity, 0xffff00, 0.1, 'pressure');
        }
        if (p.smokeClock >= 0.03) {
          p.smokeClock = 0;
          fx.smoke(this.behind(p, 0.3, at), 0xaaaaaa, 0.1, 2);
        }
        break;
      case 'howitzer': {
        // Super-charged autocannon supersonic Mach vapor-ring tunnel: rapid expanding dual rings + crisp slipstream.
        if (p.ringClock >= 0.024 && moved) {
          const steps = Math.min(3, Math.floor(p.ringClock / 0.024));
          const ringScale = Math.max(1.2, (p.size || 1) * 0.68);
          const stride = p.lastTrail.distanceTo(p.position) / steps;
          for (let k = 1; k <= steps; k++) {
            at.lerpVectors(p.lastTrail, p.position, k / steps);
            // Clip the hot core to the sampled flight path, clear of the shooter's eye.
            const distance = p.traveled - (steps - k) * stride;
            const tail = Math.max(0, Math.min(stride, 6, distance - 2));
            if (fx.vaporRing) fx.vaporRing(at, p.velocity, ringScale, tail);
            else fx.ring(at, p.velocity, 0xfff4d6, 2.4 * ringScale);
          }
          p.ringClock -= steps * 0.024;
          p.lastTrail.copy(p.position);
        }
        if (p.smokeClock >= 0.022) {
          p.smokeClock = 0;
          fx.smoke(this.behind(p, 0.35, at), 0xc8ccd0, 0.16, 0.55);
        }
        break;
      }
      case 'swarm':
        if (p.helix) {
          const gap = p.lastTrail.distanceTo(p.position);
          const samples = Math.min(8, Math.floor(gap / HELIX_SMOKE_STEP));
          if (samples === 0) break;
          for (let sample = 1; sample <= samples; sample++) {
            at.lerpVectors(p.lastTrail, p.position, sample * HELIX_SMOKE_STEP / gap);
            fx.smoke(at, 0xd2d0cc, 0.2, 0.9);
          }
          p.lastTrail.lerp(p.position, samples * HELIX_SMOKE_STEP / gap);
          break;
        }
        // Thin and quick, so four of them are four lines and not one cloud.
        if (p.smokeClock >= 0.035 && p.position.distanceToSquared(p.lastTrail) > 0.09) {
          p.smokeClock = 0;
          p.lastTrail.copy(p.position);
          fx.smoke(this.behind(p, 0.2, at), 0xd2d0cc, 0.2, 0.9);
        }
        break;
      case 'sparks':
        if (p.smokeClock >= 0.03 && moved) {
          p.smokeClock = 0;
          p.lastTrail.copy(p.position);
          fx.sparks(this.behind(p, 0.2, at), p.velocity, 1, 0x66ccff);
        }
        break;
      case 'plasma': {
        // The Lance's ball. Sparks every `PLASMA_WAKE` metres of the path and a ring pulse every `PLASMA_RING`, laid along the
        // stretch flown since the last and not only where the ball is now, so the wake is as dense at 30 fps as at 144.
        // Nothing in the first few metres, where a ring would be a frame round the whole view. `ringClock` counts metres here.
        const gap = p.lastTrail.distanceTo(p.position);
        const n = Math.min(4, Math.floor(gap / PLASMA_WAKE));
        if (n === 0) {
          p.ringClock -= realDt;
          break;
        }
        const sparkCol = p.lanceMod === 'implosion' ? 0xb86eff : p.lanceMod === 'arc' ? 0x7ff4ff : p.sticky ? 0x5dff8a : 0x66ccff;
        const ringCol = p.lanceMod === 'implosion' ? 0xb86eff : p.lanceMod === 'arc' ? 0x7ff4ff : p.sticky ? 0x5dff8a : 0x59d0ff;
        for (let i = 1; i <= n; i++) {
          if (p.age < PLASMA_WAKE_AFTER) continue;
          at.lerpVectors(p.lastTrail, p.position, (i * PLASMA_WAKE) / gap);
          fx.sparks(at, p.velocity, 3, sparkCol);
          p.ringClock += PLASMA_WAKE;
          if (p.ringClock < PLASMA_RING) continue;
          p.ringClock = 0;
          fx.ring(at, p.velocity, ringCol, 0.1);
        }
        p.ringClock -= realDt;
        p.lastTrail.lerp(p.position, (n * PLASMA_WAKE) / gap);
        break;
      }
      case 'acid':
        if (p.smokeClock >= 0.032 && moved) {
          p.smokeClock = 0;
          p.lastTrail.copy(p.position);
          const tail = this.behind(p, 0.22, at);
          fx.smoke(tail, 0x4dff22, 0.28, 0.34);
          fx.sparks(tail, p.velocity, 1, 0x8eff38);
        }
        break;
    }
  }

  private behind(p: Projectile, by: number, out: THREE.Vector3): THREE.Vector3 {
    const speed = p.velocity.length();
    return out.copy(p.position).addScaledVector(p.velocity, speed > 1e-3 ? -by / speed : 0);
  }

  /** The nearest grenade or rocket on a ray, for shooting them out of the air. */
  shootable(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): { projectile: Projectile; at: number } | null {
    let best: Projectile | null = null;
    let bestT = maxDist;
    const r2 = SHOOTABLE_RADIUS * SHOOTABLE_RADIUS;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      // A friend's own round is not for shooting down; the copy of an enemy's rocket is (the host is asked: `netId`).
      if ((p.cosmetic && p.netId === 0) || (p.kind !== 'grenade' && !(p.kind === 'rocket' && p.team === 'enemy'))) continue;
      const to = this.w.subVectors(p.position, origin);
      const t = to.dot(dir);
      if (t < 0 || t > bestT) continue;
      const d2 = to.lengthSq() - t * t;
      if (d2 < r2) {
        best = p;
        bestT = t;
      }
    }
    if (!best) return null;
    this.shotResult.projectile = best;
    this.shotResult.at = bestT;
    return this.shotResult;
  }

  /** Co-op: the live projectile with this number, if any. */
  byNetId(netId: number): Projectile | null {
    for (let i = 0; i < this.live.length; i++) if (this.live[i]!.netId === netId) return this.live[i]!;
    return null;
  }

  /** Co-op guest: the host's projectile is gone, so its copy goes with it, quietly. */
  dropCopy(netId: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]!;
      if (p.cosmetic && p.netId === netId) this.retire(i);
    }
  }

  /** Blows a shootable up where it is. */
  detonate(p: Projectile): void {
    if (!p.live) return;
    // Co-op guest: the shot hit a copy. The host is asked to blow the real one up; the copy just goes.
    if (p.cosmetic) {
      if (p.netId) this.ctx.coop?.world?.projectileShot(p.netId);
      p.live = false;
      const copy = this.live.indexOf(p);
      if (copy >= 0) this.retire(copy);
      return;
    }
    // Read the flight state before changing teams or waiting for the host. A resting grenade is a different shot.
    if (p.kind === 'rocket') p.trick = 'rocketShot';
    else if (p.resting) p.trick = 'groundShot';
    else if (p.trick === 'punt' || p.trick === 'framePunt') p.trick = 'puntShot';
    else if (p.trick === 'bat') p.trick = 'batShot';
    else if (p.trick === 'throwBack') p.trick = 'throwShot';
    else p.trick = 'airShot';
    // A guest's own returned grenade the host has not yet given them: shot, it goes off when the host says so, if it does.
    if (p.awaiting) {
      p.fuse = 0;
      return;
    }
    // An enemy's grenade shot out of the air (here, or a guest's shot the host was asked to honour: `projhit`). The player
    // set it off, so it is a returned one: a flash shot down is no friendly fire (`flashbang:bang` `returned`).
    if (p.kind === 'grenade' && p.team === 'enemy') {
      announceReturn(this.ctx, 'shot', p.thrower, isFlashSource(p.source), p.position);
      p.thrownBack = true;
    }
    p.team = 'player';
    this.explode(p, undefined);
    p.live = false;
    const at = this.live.indexOf(p);
    if (at >= 0) this.retire(at);
  }

  /**
   * Co-op host: a guest sent enemy grenade `netId` back on their screen (`projret`). Theirs flies on from there; the real one
   * here leaves quietly (its copies with it), and the return is told as the host's own would be.
   */
  returnedByGuest(netId: number, how: GrenadeReturn): { flash: boolean; thrower: number; position: THREE.Vector3 } | null {
    const p = this.byNetId(netId);
    // Gone already (it went off, a shot set it off), or sent back first by another player: not theirs.
    if (!p || !p.live || p.cosmetic || p.kind !== 'grenade' || p.team !== 'enemy') return null;
    this.returnedPos.copy(p.position);
    const result = { flash: isFlashSource(p.source), thrower: p.thrower, position: this.returnedPos };
    announceReturn(this.ctx, how, result.thrower, result.flash, p.position);
    if (!this.consumeProjectile(p)) return null;
    if (how === 'kick' || how === 'slice') this.playGrenadePunt(this.returnedPos, false);
    return result;
  }

  /**
   * Co-op guest: the host's word on this player's return of its grenade `netId` (`projok`). Theirs: it may go off (at once, if
   * its fuse ran out while it waited). Not theirs (the host's went off first, or another player sent it back first): it goes
   * quietly, so the one grenade makes the one blast it already made.
   */
  returnVerdict(netId: number, ok: boolean): void {
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || !p.awaiting || p.returnedNet !== netId) continue;
      p.awaiting = false;
      if (ok) this.showReturnedFlash(p);
      else p.live = false;
    }
  }

  /** Removes a live projectile from flight without detonating it (e.g. TIAMAT catching or blocking an incoming rocket). */
  consumeProjectile(p: Projectile): boolean {
    const at = this.live.indexOf(p);
    if (at < 0) return false;
    this.retire(at);
    return true;
  }

  /**
   * Co-op: a friend's own round `tag` went off at `at` on their screen. Its copy here ends there too, if it is still flying
   * (a body it met there may stand somewhere else here): a flak shell bursts there, anything else just goes, and the blast
   * itself is drawn from the shooter's own word.
   */
  land(tag: number, at: THREE.Vector3): void {
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.cosmetic || p.tag !== tag) continue;
      p.position.copy(at);
      if (p.quiver.active) {
        this.combat.watching++;
        try {
          landCosmeticQuiver(this.ctx, this.combat, p, at);
          afterQuiver(this.ctx, this.combat, p);
        } finally {
          this.combat.watching--;
        }
      } else if (p.flak || p.cluster || p.wp || p.lanceMod === 'implosion' || p.tandem || p.airburstDist > 0 || special(p.charge)) {
        this.combat.watching++;
        try {
          if (p.airburstDist > 0) {
            const d = this.w.copy(p.velocity);
            if (d.lengthSq() > 1e-4) d.normalize();
            else d.set(0, -1, 0);
            this.detonateAirburst(p, d);
          } else {
            this.explode(p, undefined);
          }
        } finally {
          this.combat.watching--;
        }
      }
      p.live = false;
      this.retire(i);
      return;
    }
  }

  /**
   * Lance beam + plasma ball combo: finds the nearest live player plasma ball still in flight within `radius` of the
   * beam segment `[origin, origin + dir * reach]`, writes its position into `outAt`, retires it and returns true.
   * Matches both local balls and co-op teammates' copies so the host can detonate either.
   */
  comboPlasma(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    reach: number,
    radius: number,
    outAt: THREE.Vector3,
    outInfo?: { variant: LanceComboVariant },
  ): boolean {
    let bestIdx = -1;
    let bestT = reach;
    const r2 = radius * radius;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.kind !== 'plasma' || p.team !== 'player' || p.noCombo) continue;
      // Flying balls and latched Sticky Plasma balls are both valid combo targets.
      if (p.resting && !p.sticky) continue;
      // Check current position, previous frame position, and midpoint so fast 80 m/s balls never tunnel past a beam.
      let matched = false;
      let matchT = bestT;
      for (let sample = 0; sample < 3; sample++) {
        if (sample === 0) this.v.copy(p.position);
        else if (sample === 1) this.v.copy(p.prevPosition);
        else this.v.lerpVectors(p.prevPosition, p.position, 0.5);
        const to = this.w.subVectors(this.v, origin);
        const t = to.dot(dir);
        if (t < -0.5 || t > matchT) continue;
        const clampedT = Math.max(0, t);
        const d2 = to.lengthSq() - clampedT * clampedT;
        if (d2 <= r2) {
          matched = true;
          matchT = clampedT;
        }
      }
      if (matched) {
        bestIdx = i;
        bestT = matchT;
      }
    }
    if (bestIdx < 0) return false;
    const hit = this.live[bestIdx]!;
    outAt.copy(hit.position);
    if (outInfo) {
      outInfo.variant = hit.lanceMod === 'arc' ? 'arc' : hit.lanceMod === 'implosion' ? 'implosion' : hit.sticky ? 'sticky' : 'plain';
    }
    hit.live = false;
    this.retire(bestIdx);
    return true;
  }

  /** Co-op guest: removes any live plasma ball near a host-triggered Lance combo detonation so it disappears on cue. */
  clearPlasmaNear(at: THREE.Vector3, radius: number): void {
    const r2 = radius * radius;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]!;
      if (p.live && p.kind === 'plasma' && p.team === 'player' && p.position.distanceToSquared(at) <= r2) {
        p.live = false;
        this.retire(i);
      }
    }
  }

  /** Grenades in a blast cook off a moment later. */
  caughtInBlast(center: THREE.Vector3, radius: number): void {
    const r2 = radius * radius;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (p.kind === 'grenade' && !p.cosmetic && p.fuse > 0.08 && p.position.distanceToSquared(center) < r2) {
        p.fuse = 0.08;
        p.trick ??= 'grenadeChain';
      }
    }
  }

  /** The local player's own charges of `source` that are out, flying or planted: what the satchel pack's limit counts. */
  /**
   * The bodies a live sticky charge is riding (an enemy, or a character's bone), into `out`, no allocation: "Something's stuck
   * on your back" (squad chatter 2). Returns the count.
   */
  stuckBodies(out: unknown[]): number {
    let n = 0;
    for (let i = 0; i < this.live.length && n < out.length; i++) {
      const p = this.live[i]!;
      if (!p.live || !p.sticky || p.cosmetic || p.hold.dropped) continue;
      const on = p.hold.enemy ?? p.hold.body;
      if (on) out[n++] = on;
    }
    return n;
  }

  chargesOut(source: string): number {
    let n = 0;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (p.live && p.sticky && !p.cosmetic && p.source === source) n++;
    }
    return n;
  }

  /** Number of currently planted (stuck & armed) sticky bombs for `source` (or all sources if omitted), one that is dropping with them. */
  stickyCount(source?: string): number {
    let n = 0;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (p.live && p.sticky && (p.resting || p.hold.dropped) && !p.cosmetic && !p.popPending && !p.goesIn && (!source || p.source === source)) n++;
    }
    return n;
  }

  /** Number of currently planted (stuck) tripwire rockets. */
  tripwireCount(): number {
    let n = 0;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (p.live && p.tripwire && p.resting && !p.cosmetic) n++;
    }
    return n;
  }

  /**
   * Sets off all sticky bombs for `source` (planted only, or including in-flight when `includeInFlight` is true): the first at once,
   * the rest one every second frame, because fourteen satchels in one frame froze the game for up to half a second.
   * Returns how many stickies were set off.
   */
  detonateStickies(source?: string, includeInFlight = false): number {
    const targets: Projectile[] = [];
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (p.live && p.sticky && !p.cosmetic && !p.popPending && !p.goesIn && (includeInFlight || p.resting || p.hold.dropped) && (!source || p.source === source)) {
        targets.push(p);
      }
    }
    // Satchels go off as one (owner, 2026-12-27), and what they break of the map follows a charge a frame behind the fire
    // (`Combat.salvo`). Sticky grenades go one every second frame.
    for (let i = 0; i < targets.length; i++) {
      const p = targets[i]!;
      if (i && p.source !== 'satchel') p.goesIn = i * 2 + 1;
      // A claymore's or a jet's rays are dear: those go a frame apart.
      else if (i && (p.charge === 'claymore' || p.charge === 'shaped')) p.goesIn = i + 1;
      else if (p.live) {
        this.combat.salvo = i > 0;
        try { this.goOff(p); } finally { this.combat.salvo = false; }
      }
    }
    return targets.length;
  }

  /** The phone in every IED of the local player's rings, or (co-op) in a friend's copy `tag`. */
  ring(tag?: number): void {
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.charge !== 'ied' || (tag === undefined ? p.cosmetic : !p.cosmetic || p.tag !== tag)) continue;
      this.ctx.audio.play('phone_ring', { position: p.position });
      p.blink = 1;
      p.beeps = 1;
      if (tag === undefined && p.tag !== 0) this.ctx.coop?.world?.rang?.(p.tag);
    }
  }

  private goOff(p: Projectile): void {
    if (this.requestVehiclePop(p)) return;
    if (p.vehicleSticky && p.resting) this.ride(p, 0);
    // Mark dead before exploding so re-entrant chain blasts cannot detonate this sticky twice.
    p.live = false;
    this.shatterStuckShield(p);
    this.explode(p, p.stuckNormal.lengthSq() > 0 ? p.stuckNormal : undefined);
    const at = this.live.indexOf(p);
    if (at >= 0) this.retire(at);
  }

  /** Shatters an enemy's active riot shield when a satchel or sticky MGL charge sitting on it detonates. */
  private shatterStuckShield(p: Projectile): void {
    if (p.cosmetic || p.ghost || p.kind === 'plasma' || !p.stuckOnShield) return;
    const e = p.stuckEnemy;
    if (!e || !e.alive || e.uid !== p.stuckEnemyUid) return;
    if (!(e as { shield?: boolean }).shield) return;
    const into = this.w.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    const o = this.combat.strikeOptions('explosive', p.source);
    o.shieldMode = 'directBlast';
    o.quiet = true;
    o.force = 0;
    this.combat.strike(e, p.position, UP, into, undefined, 'chest', 0.01, o);
  }

  /** Silently removes sticky bombs (and planted tripwires on full reset) without detonating or dealing damage. */
  clearStickies(source?: string): void {
    clearVolleys();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]!;
      if ((p.sticky || (!source && p.tripwire)) && (!source || p.source === source)) this.retire(i);
    }
  }

  /**
   * Active protection (Point Defence): intercepts up to `max` live enemy rockets, grenades, or shells within `radius` m
   * of `center` (or heading toward the sphere within `radius * 1.5` m). Retires them without detonating.
   * Allocation-free: `onIntercept` receives a scratch vector valid only during the callback.
   */
  interceptEnemyProjectiles(
    center: THREE.Vector3,
    radius: number,
    max: number,
    onIntercept?: (at: THREE.Vector3) => void,
  ): number {
    if (max <= 0 || radius <= 0) return 0;
    const r2 = radius * radius;
    const lookR2 = (radius * 1.5) * (radius * 1.5);
    let count = 0;
    for (let i = this.live.length - 1; i >= 0 && count < max; i--) {
      const p = this.live[i]!;
      if (!p.live || p.team !== 'enemy') continue;
      if (p.kind !== 'rocket' && p.kind !== 'grenade' && p.kind !== 'shell') continue;
      if (p.cosmetic && p.netId === 0) continue;
      const to = this.w.subVectors(center, p.position);
      const d2 = to.lengthSq();
      let threat = d2 <= r2;
      if (!threat && d2 <= lookR2) {
        const v2 = p.velocity.lengthSq();
        if (v2 > 1e-4) {
          const dot = to.dot(p.velocity);
          if (dot > 0) {
            const perp2 = d2 - (dot * dot) / v2;
            threat = perp2 <= r2;
          }
        }
      }
      if (!threat) continue;
      this.end.copy(p.position);
      if (p.cosmetic && p.netId) this.ctx.coop?.world?.projectileShot(p.netId);
      this.retire(i);
      onIntercept?.(this.end);
      count++;
    }
    return count;
  }

  /** True when any live enemy rocket is within `radius` m of `center` (Countermeasure Rack auto-flares). */
  hasIncomingEnemyMissile(center: THREE.Vector3, radius: number): boolean {
    if (radius <= 0) return false;
    const r2 = radius * radius;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.team !== 'enemy' || p.kind !== 'rocket') continue;
      if (p.cosmetic && p.netId === 0) continue;
      if (p.position.distanceToSquared(center) <= r2) return true;
    }
    return false;
  }

  /**
   * Fills `out` with up to `out.length` live enemy grenades within `maxDist` m of `center`, sorted nearest first.
   * Zero allocations; used by the directional grenade danger HUD and throwback prompt.
   */
  listIncomingGrenades(center: THREE.Vector3, maxDist: number, out: IncomingGrenade[]): number {
    if (out.length === 0 || maxDist <= 0) return 0;
    const maxD2 = maxDist * maxDist;
    let count = 0;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.kind !== 'grenade' || p.team !== 'enemy' || p.fuse <= 0 || p.trail === 'marker') continue;
      if (p.cosmetic && p.netId === 0) continue;
      const d2 = p.position.distanceToSquared(center);
      if (d2 > maxD2) continue;
      const dist = Math.sqrt(d2);
      // Insert sorted by distance into fixed-size `out`.
      let slot = count < out.length ? count++ : -1;
      if (slot < 0) {
        if (dist >= out[out.length - 1]!.distance) continue;
        slot = out.length - 1;
      }
      while (slot > 0 && dist < out[slot - 1]!.distance) {
        const prev = out[slot - 1]!;
        const dst = out[slot]!;
        dst.position.copy(prev.position);
        dst.fuse = prev.fuse;
        dst.maxFuse = prev.maxFuse;
        dst.distance = prev.distance;
        dst.flash = prev.flash;
        dst.inReach = prev.inReach;
        slot--;
      }
      const dst = out[slot]!;
      dst.position.copy(p.position);
      dst.fuse = p.fuse;
      dst.maxFuse = Math.max(p.initialFuse, p.fuse, 0.5);
      dst.distance = dist;
      dst.flash = p.source === 'flashbang';
      dst.inReach = dist <= THROWBACK.grabReach;
    }
    return count;
  }

  /**
   * A player's thrown frag still to go off. On a co-op host a friend's counts too: its copy flies here (`cosmetic`, with a
   * tag), and the real one on their screen goes at the host's word (`dropGrenade`).
   */
  private isPlayerFrag(p: Projectile): boolean {
    if (!p.live || p.kind !== 'grenade' || p.team !== 'player' || p.source !== 'grenade' || p.fuse <= 0) return false;
    return !p.cosmetic || (p.tag !== 0 && !!this.ctx.coop?.hosting);
  }

  /** The players' thrown frags (not rockets), for enemies that answer them. No allocation. */
  listPlayerGrenades(out: readonly { position: THREE.Vector3; fuse: number; speed: number }[]): number {
    let count = 0;
    for (let i = 0; i < this.live.length && count < out.length; i++) {
      const p = this.live[i]!;
      if (!this.isPlayerFrag(p)) continue;
      const dst = out[count++]!;
      dst.position.copy(p.position);
      // A friend's copy left their hand a moment before it did here: it goes off that much sooner.
      dst.fuse = p.cosmetic ? Math.max(0, p.fuse - COPY_LEAD) : p.fuse;
      dst.speed = p.velocity.length();
    }
    return count;
  }

  /** An enemy picks up the player's frag nearest `at`: it leaves the world. Returns the fuse it had, or -1. */
  takePlayerGrenade(at: THREE.Vector3, reach: number): number {
    let best = -1;
    let bestD = reach * reach;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!this.isPlayerFrag(p)) continue;
      const d = p.position.distanceToSquared(at);
      if (d <= bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return -1;
    const p = this.live[best]!;
    const fuse = p.cosmetic ? Math.max(0, p.fuse - COPY_LEAD) : p.fuse;
    const tag = p.tag;
    const copy = p.cosmetic;
    this.retire(best);
    if (this.ctx.coop?.hosting) this.ctx.coop.world?.grenadeTaken(tag, copy);
    return fuse;
  }

  /** Co-op: the host says the frag numbered `tag` (`own`: this player's own, else a friend's copy) is in somebody's hand. */
  dropGrenade(tag: number, own: boolean): boolean {
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.kind !== 'grenade' || p.source !== 'grenade' || p.tag !== tag || p.cosmetic === own) continue;
      this.retire(i);
      return true;
    }
    return false;
  }

  private canReturnFlashCopy(p: Projectile): boolean {
    return p.kind === 'grenade' && p.netId > 0 && isFlashSource(p.source);
  }

  /** Co-op: fly the same harmless copy of an approved return on the other screens. */
  private showReturnedFlash(p: Projectile): void {
    const world = this.ctx.coop?.world;
    if (!world || p.awaiting || p.source !== THROWBACK.flashSource || p.fuse <= 0) return;
    const spec = this.returnedFlashSpec;
    spec.origin.copy(p.position);
    spec.velocity.copy(p.velocity);
    spec.gravity = -p.gravity;
    spec.fuse = p.fuse;
    spec.lifetime = p.life;
    spec.target = p.target;
    spec.turnRate = p.turnRate;
    p.tag = world.launched(spec);
  }

  /**
   * Converts a caught or batted enemy grenade into a live player projectile with a safe fuse,
   * and says so (`grenade:returned`). A co-op guest's copy: the host is told it was sent back (`projret`), and the host's real
   * one leaves its world quietly and says so there; this player's own goes on from here.
   */
  private convertToPlayerGrenade(p: Projectile, damageMult: number, how: GrenadeReturn): boolean {
    const flash = isFlashSource(p.source);
    const guestCopy = p.cosmetic && p.netId !== 0;
    if (guestCopy) {
      // A co-op guest's copy: the host is asked, and until it answers this one cannot go off (`returnVerdict`).
      this.ctx.coop?.world?.projectileReturned(p.netId, how);
      p.returnedNet = p.netId;
      p.awaiting = true;
      p.awaitLeft = RETURN_WAIT;
      p.netId = 0;
    } else {
      if (flash && p.netId) {
        this.ctx.coop?.world?.projectileGone(p.netId);
        p.netId = 0;
      }
      announceReturn(this.ctx, how, p.thrower, flash, p.position);
    }
    if (how === 'kick' || how === 'slice') {
      this.playGrenadePunt(p.position, !guestCopy);
    }
    p.cosmetic = false;
    p.team = 'player';
    p.resting = false;
    p.thrownBack = true;
    p.trick = how === 'kick' ? 'punt' : how === 'slice' ? 'bat' : 'throwBack';
    p.fuse = safeThrowbackFuse(p.fuse);
    p.initialFuse = Math.max(p.initialFuse, p.fuse);
    p.life = p.fuse + 1;
    p.source = flash ? THROWBACK.flashSource : THROWBACK.fragSource;
    p.explosive = true;
    if (!flash) {
      p.blastRadius = Math.max(p.blastRadius, TUNING.grenade.radius);
      p.blastDamage = Math.max(p.blastDamage, TUNING.grenade.damage) * damageMult;
      p.blastKind = 'grenade';
      p.blastScale = 1.1;
      p.blastSelf = 0.25;
    }
    this.visuals.tint(p, 'heavy');
    return flash;
  }

  /**
   * Snatches the best live enemy grenade within `THROWBACK.grabReach` and hurls it straight down `forward`.
   * Returns metadata on success or null when no enemy grenade is in reach.
   */
  throwBackGrenade(
    eye: THREE.Vector3,
    forward: THREE.Vector3,
    playerVel: THREE.Vector3,
    damageMult = 1,
  ): ThrowbackResult | null {
    const maxR2 = THROWBACK.grabReach * THROWBACK.grabReach;
    let best: Projectile | null = null;
    let bestScore = Infinity;
    let bestDist = 0;

    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.kind !== 'grenade' || p.team !== 'enemy' || p.fuse <= 0) continue;
      if (p.cosmetic && p.netId === 0) continue;
      const to = this.w.subVectors(p.position, eye);
      const d2 = to.lengthSq();
      if (d2 > maxR2) continue;
      const dist = Math.sqrt(d2);
      const dot = dist > 1e-4 ? to.dot(forward) / dist : 1;
      const score = throwbackPriority(dist, dot);
      if (score < bestScore) {
        bestScore = score;
        best = p;
        bestDist = dist;
      }
    }
    if (!best) return null;

    const flash = this.convertToPlayerGrenade(best, damageMult, 'throw');
    // Start safely in front of the player without clipping past thin cover.
    const wall = this.ctx.physics.raycast(eye, forward, 0.75, CG.World);
    best.position.copy(eye).addScaledVector(forward, wall ? Math.max(wall.distance - 0.16, 0.1) : 0.6);
    best.position.y -= 0.12;
    best.velocity.copy(forward).multiplyScalar(THROWBACK.throwSpeed);
    best.velocity.y += THROWBACK.throwUp;
    best.velocity.addScaledVector(playerVel, TUNING.grenade.inherit);
    best.gravity = Math.abs(TUNING.grenade.gravity);
    this.showReturnedFlash(best);

    return { flash, fuse: best.fuse, distance: bestDist };
  }

  /**
   * Baseball-bats a live grenade within `reach` m in front of `eye` along `forward`.
   * Works on enemy grenades (and optionally player grenades for trick-shot batting!).
   * Returns a scratch world position of impact (valid immediately), or null if none hit.
   */
  batGrenade(
    eye: THREE.Vector3,
    forward: THREE.Vector3,
    reach: number = THROWBACK.batReach,
    speed: number = THROWBACK.batSpeed,
    includeOwn = true,
    how: GrenadeReturn = 'slice',
  ): THREE.Vector3 | null {
    const r2 = reach * reach;
    let best: Projectile | null = null;
    let bestD2 = r2;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.kind !== 'grenade' || p.fuse <= 0) continue;
      if (p.team !== 'enemy' && (!includeOwn || p.age < 0.14)) continue;
      if (p.cosmetic && p.netId === 0) continue;
      const to = this.w.subVectors(p.position, eye);
      const d2 = to.lengthSq();
      if (d2 > bestD2) continue;
      if (d2 > 0.36) {
        const dot = to.dot(forward) / Math.sqrt(d2);
        if (dot < THROWBACK.batConeCos) continue;
      }
      bestD2 = d2;
      best = p;
    }
    if (!best) return null;

    this.end.copy(best.position);
    if (best.team === 'enemy') {
      this.convertToPlayerGrenade(best, this.ctx.weapons?.modifiers.damage ?? 1, how);
    } else {
      best.resting = false;
      best.trick = how === 'kick' ? 'punt' : 'bat';
      best.fuse = safeThrowbackFuse(best.fuse);
      best.life = best.fuse + 1;
      if (how === 'kick' || how === 'slice') {
        this.playGrenadePunt(best.position, true);
      }
    }
    best.velocity.copy(forward).multiplyScalar(speed);
    best.velocity.y += THROWBACK.batUp;
    best.gravity = Math.abs(TUNING.grenade.gravity);
    this.showReturnedFlash(best);
    return this.end;
  }

  /**
   * Punts all live enemy grenades within `radius` m of `center` away from `awayFrom` (used by Distraint Frame backhand/stomp).
   * Returns number of grenades punted.
   */
  puntEnemyGrenades(
    center: THREE.Vector3,
    radius: number,
    awayFrom: THREE.Vector3,
    speed: number = THROWBACK.framePuntSpeed,
  ): number {
    const r2 = radius * radius;
    let punted = 0;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      if (!p.live || p.kind !== 'grenade' || p.team !== 'enemy' || p.fuse <= 0) continue;
      if (p.cosmetic && p.netId === 0) continue;
      if (p.position.distanceToSquared(center) > r2) continue;
      this.convertToPlayerGrenade(p, 1.35, 'kick');
      p.trick = 'framePunt';
      const dir = this.w.subVectors(p.position, awayFrom);
      dir.y = 0;
      if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
      else dir.normalize();
      p.velocity.copy(dir).multiplyScalar(speed);
      p.velocity.y = 7.5;
      p.gravity = Math.abs(TUNING.grenade.gravity);
      this.showReturnedFlash(p);
      punted++;
    }
    return punted;
  }
}
