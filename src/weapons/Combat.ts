/**
 * Hit resolution. Rays, blasts and everything that touches an enemy pass through here, so damage
 * numbers, feedback and kill credit have one code path instead of the first game's seven.
 */
import { piercesShields } from '../enemies/outpost/elite/shield';
import * as THREE from 'three';
import { kitImpactNormal } from '../gore/surface';
import { isBlunt } from './mattock';
import { shredOf } from '../gore/wounds';
import { CG, isDart, type AmmoLoad, type CorpseHit, type Ctx, type DamageInfo, type DamageType, type ExplosionKind, type ExplosionOptions, type ImpactSurface, type RayHit, type SurfaceKind } from '../core/contracts';
import type {
  CombatSystem, DamageResult, EnemyInstance, ExplosionSpec, MissileTarget, ProjectileSpec, ShotResult, ShotSpec, StruckList,
} from '../core/gameplay';
import { spares, toldKill, type CrashHit, type GrenadeReturn } from '../core/gameplay';
import type { GoreRegion } from '../characters/rig';
import type { MuzzleKind } from '../core/contracts';
import { clamp, rand } from '../core/math';
import { BURST_ON, Bursts } from './burst';
import { EXPLOSIONS, HIT_STOP, PENETRATION, SHAPED_CHARGE, SURFACE_SOUND, SWORD, TUNING, bossHit, under, type ShapedCharge, type SoundLayer } from './data';
import { BulletFlight, bulletImpact, nearMiss } from './bulletAudio';
import { wallContact } from '../world/wallFinish';
import { bulletScale, bulletSurface } from './roundImpact';
import { Feel } from './Feel';
import { Flames } from './Flames';
import { Needles } from './needles';
import { closestOnSegment, closestSegmentPoints } from './geometry';
import { canPassBody, damageKept, loadBudget, makeBudget, passBody, passWall, perWall, wallExit, type Budget } from './penetration';
import { Shells, Spall } from './augerFire';
import { AUGER } from './auger';
import type { FinsSpec } from './sabot';
import { SeekerFlight, makeRoute, planRoute, type Route } from './seeker';
import { PressureWaves, waveReach, type WaveTally } from './pressure';
import { Projectiles } from './Projectiles';
import { spotterReset, spotterUpdate } from './quiverSpotter';
import { isThrowbackSource, type IncomingGrenade, type ThrowbackResult } from './throwback';
import { CAPS, IMPLANTS_ON } from '../progression/implants';
import type { DecoyTarget } from '../core/targets';
import { cutPoint, toView } from './melee/deflect';
import { KATANA_PARRY, KATANA_RICOCHET } from './melee/data';
import { resolveParryBulletAim } from './melee/parry';
import { resolveRicochetDirection, rollBlockRicochet } from './melee/ricochet';
import { MeleeShow } from './melee/show';

const MAX_RANGE = 800;
/** Walls passed plus bounces. A sabot through a row of sheet metal is what needs the room. */
const MAX_SEGMENTS = 12;
/** Re-entrant calls happen when a kill's listeners fire guns. Deeper than this is a feedback loop. */
const MAX_RAY_DEPTH = 4;
const DAMAGE_RING = 128;
const MAX_PIERCE_SLOTS = 32;
const MAX_QUEUED_BLASTS = 48;
/** Blasts set off by a blast wait this long, so a row of barrels ripples instead of popping at once. */
const CHAIN_DELAY = 0.07;
/** Share of a travelling blast's shake felt with its flash. The rest comes when the wall of air does (pressure.ts). */
const WAVE_FLASH_SHAKE = 0.3;
const WALL_BLOOD_REACH = 5;
const PLAYER_RADIUS = 0.45;
const WHIZZ_RADIUS = 3;
const SHOCK = { range: 9, targets: 3, damage: 0.4 };
/** Quad size of the crater a round leaves coming out of a wall, at impact scale 1. The pale spall is about half of it. */
const EXIT_CRATER = 0.3;
/** Rounds this heavy light the far face up as they leave it. */
const EXIT_FLASH_SCALE = 1.5;
/** Kills closer than this put blood on the lens, scaled up as the range closes. */
const LENS_BLOOD_RANGE = 3.5;

/** Field by field on purpose: Object.assign leaves a recycled spec's old `instakill` behind when the new one omits it. */
function copyBlast(to: ExplosionSpec, from: ExplosionSpec): void {
  to.radius = from.radius;
  to.damage = from.damage;
  to.kind = from.kind;
  to.source = from.source;
  to.wreck = from.wreck;
  to.team = from.team;
  to.instakill = from.instakill;
  to.selfDamage = from.selfDamage;
  to.playerPush = from.playerPush;
  to.remoteSelf = from.remoteSelf;
  to.ignoresCover = from.ignoresCover;
  to.highExplosive = from.highExplosive;
  to.scale = from.scale;
  to.shake = from.shake;
  to.worldObject = from.worldObject;
  to.playerOnly = from.playerOnly;
  to.vaporize = from.vaporize;
  to.cosmetic = from.cosmetic;
  to.mirrored = from.mirrored;
  to.throwTag = from.throwTag;
  to.thrower = from.thrower;
  to.trick = from.trick;
  to.sparesWorld = from.sparesWorld;
  to.crash = from.crash;
}

interface HitSlot {
  surface?: DamageInfo['surface'];
  enemy: EnemyInstance;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  bone: number;
  region: GoreRegion;
}

/** Hitscan result extended with world surface metadata so callers need not re-cast a world ray. */
export interface CombatShotResult extends ShotResult {
  hitWorld: boolean;
  worldSurface: SurfaceKind;
  worldPoint: THREE.Vector3;
}

/** AUGER 20 mm small-explosion surface impact sound per surface kind (catalog.ts). */
const AUGER_IMPACT_SOUND: Record<SurfaceKind, string> = {
  concrete: 'auger_impact_concrete',
  metal: 'auger_impact_metal',
  grate: 'auger_impact_metal',
  dirt: 'auger_impact_dirt',
  glass: 'auger_impact_glass',
  flesh: 'auger_impact_flesh',
  armor: 'auger_impact_armor',
  energy: 'auger_impact_armor',
  lava: 'auger_impact_concrete',
};

/** Per-depth scratch, so a listener calling fireRay mid-shot cannot corrupt the shot in progress. */
interface RayState {
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  from: THREE.Vector3;
  end: THREE.Vector3;
  hits: HitSlot[];
  result: CombatShotResult;
  /** First corpse touched on this ray. hitCorpses can continue to a distant wall. */
  corpseAt?: number;
  /** Penetration left on the shot in progress. */
  budget: Budget;
  contact: THREE.Vector3;
  exit: THREE.Vector3;
  /** The way the face it left looks. */
  exitNormal: THREE.Vector3;
}

export interface StrikeOptions {
  type: DamageType;
  source: string;
  force: number;
  ragdollTorque: number | undefined;
  severMult: number;
  headshotMult: number;
  gib: boolean;
  slicePlaneNormal: THREE.Vector3 | undefined;
  explosionId: number | undefined;
  /** An enemy's own grenade's tag (ExplosionSpec.throwTag). */
  throwTag: number | undefined;
  trick?: DamageInfo['trick'];
  /** Hit-stop on a kill, 0 for none. */
  killStop: number;
  /** Per-hit sound, marker and blood stay off. The caller summarises instead. */
  quiet: boolean;
  /** A blast's splash: how far out the body stood, as a share of the radius, and what went off. */
  reach: number | undefined;
  blastKind: ExplosionKind | undefined;
  /** A shaped charge landing on the body itself. */
  charge: ShapedCharge | undefined;
  /** An armour-piercing round: neither plates nor a carried shield stop it. */
  pierces: boolean;
  /** Mod/fire-mode/direct-hit tag for riot shield resolution (DamageInfo.shieldMode). */
  shieldMode: import('../enemies/shieldRules').ShieldMode | undefined;
  /** Its kill is vaporized. */
  vaporize: boolean;
  /** The gun's ammo mod, AP or HP (DamageInfo.load). */
  load: AmmoLoad | undefined;
  /** The modded row's armour class (DamageInfo.armour). */
  armour: 'light' | 'medium' | 'heavy' | undefined;
  /** Damage override on bosses (e.g. Autocannon longer barrel, Bodkin tungsten darts). */
  bossDamage: number | undefined;
  /** True when the round penetrated wall or cover geometry before striking this body. */
  throughWall: boolean;
  throughBody?: boolean;
  trackLimit?: number;
  /** Optional slice options (e.g. delayed split hold for katana Dash Slash). */
  sliceOpts: DamageInfo['sliceOpts'] | undefined;
  /** Optional Knee Flurry held-slice payload (raised cut cap, external release, carried velocity). */
  flurrySlice: DamageInfo['flurrySlice'] | undefined;
}

interface QueuedBlast {
  /** Co-op host: whose hit set this off (net/world/credit.ts), so a chain's kills stay that player's. */
  owner: string | null;
  at: number;
  position: THREE.Vector3;
  normal: THREE.Vector3;
  hasNormal: boolean;
  spec: ExplosionSpec;
}

/** Deflection result reported by the sword. */
export type GuardResult = 'none' | 'block' | 'parry';

/** Optional metadata describing an incoming attack for shield/guard interception. */
export interface GuardOptions {
  armorPiercing?: boolean;
  explosive?: boolean;
  melee?: boolean;
}

/** Implemented by WeaponSystem. Combat asks before an enemy shot lands. */
export interface Guard {
  guard(incoming: THREE.Vector3, damage?: number, opts?: GuardOptions): GuardResult;
  /** Returns true on the first shot parried by a click so parry feel/sound fire once per click. */
  consumeParryFeedback?(): boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Combat implements CombatSystem {
  private ctx!: Ctx;
  readonly feel: Feel;
  readonly projectiles: Projectiles;
  readonly flames: Flames;
  /** Small cannon rounds going off where they land: `ShotSpec.burst`. Never a blast. See burst.ts. */
  readonly bursts: Bursts;
  /** The AUGER's fragment cones, thrown out of every body and wall its round leaves (augerFire.ts). */
  readonly spall: Spall;
  /** The charges in the AUGER's rounds (augerFire.ts). */
  readonly shells: Shells;
  /** Flechettes standing in the walls they stopped in, for a moment. */
  readonly needles: Needles;
  /** Blasts whose wall of air travels (a thermobaric rocket, a fuel-air bomb): pressure.ts. */
  readonly waves: PressureWaves;

  private readonly damageRing: DamageInfo[] = [];
  private damageHead = 0;
  private readonly stack: RayState[] = [];
  private rayDepth = 0;
  /**
   * Above 0 while another player's shot is drawn here (co-op, weapons/watch.ts): a ray, a projectile, a burst or a beam runs
   * the code the shooter's own ran, so it looks and sounds the same, and hurts nothing. `strike` and `explode` do nothing (the
   * host's word on the damage and the blast come by their own events), corpses, map objects and vehicles are not touched,
   * and no blood is drawn (the hit's own event brings it).
   */
  watching = 0;
  private exploding = false;
  /** Hellfire's bullet blasts this frame, against `CAPS.blastsPerFrame`. */
  private bulletBlasts = 0;
  private explosionSerial = 0;
  private readonly queue: QueuedBlast[] = [];
  private queueLen = 0;
  /**
   * Set while several charges go off in one frame: each blast is whole (flash, sound, damage, throw) but for what it breaks of the
   * map, which waits in `breakage`. Cutting up doors, walls and furniture is 95 % of what a blast costs.
   */
  salvo = false;
  private readonly breakage: { at: THREE.Vector3; radius: number; damage: number; source: string }[] = [];
  private readonly blastList: EnemyInstance[] = [];
  private readonly hopList: EnemyInstance[] = [];
  private readonly hopHit: EnemyInstance[] = [];
  /** Cooldowns (`realElapsed`) so single-take gore3 accents never repeat back-to-back under sustained fire. */
  private lastBloodSpritzAt = -Infinity;
  private readonly flight = new BulletFlight();
  private lastHardFleshAt = -Infinity;

  private readonly opts: StrikeOptions = {
    type: 'bullet', source: '', force: 0, ragdollTorque: undefined, severMult: 1, headshotMult: 2, gib: false,
    slicePlaneNormal: undefined, explosionId: undefined, throwTag: undefined, killStop: 0, quiet: false, reach: undefined, blastKind: undefined, charge: undefined, pierces: false, shieldMode: undefined, vaporize: false, load: undefined, armour: undefined, bossDamage: undefined, throughWall: false, sliceOpts: undefined, flurrySlice: undefined,
  };

  // Scratch. Each is used within one function and never held across a call that could re-enter it.
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly vD = new THREE.Vector3();
  private readonly vE = new THREE.Vector3();
  private readonly vRemote = new THREE.Vector3();
  private readonly exitContact = new THREE.Vector3();
  private readonly vF = new THREE.Vector3();
  /** The katana guard's cut point for the shot being deflected (melee/deflect.ts), and it in view space. */
  private readonly cutAt = new THREE.Vector3();
  private readonly cutView = new THREE.Vector3();
  private readonly ricochetDir = new THREE.Vector3();
  private readonly parryDir = new THREE.Vector3();
  private readonly resolveHead = (enemy: EnemyInstance, out: THREE.Vector3): THREE.Vector3 => this.headOf(enemy, out);
  private readonly ricochetShot: ShotSpec = {
    damage: KATANA_RICOCHET.minDamage,
    source: 'sword_ricochet',
    team: 'player',
    tracer: 'heavy',
    tracerFrom: this.cutAt,
    force: KATANA_RICOCHET.force,
    headshotMult: KATANA_RICOCHET.headshotMult,
  };
  private readonly parryShot: ShotSpec = {
    damage: KATANA_PARRY.minDamage * SWORD.windup.parryDamage,
    source: 'sword_parry',
    team: 'player',
    tracer: 'heavy',
    tracerFrom: this.cutAt,
    force: KATANA_PARRY.force,
    headshotMult: KATANA_PARRY.headshotMult,
  };
  /** The guard's sparks and halves, told to the other players in co-op as the swings' effects are. */
  private show!: MeleeShow;
  private readonly blastCenter = new THREE.Vector3();
  private readonly playPosition = { position: undefined as THREE.Vector3 | undefined, volume: 1, pitch: 1, pitchJitter: 0 };

  /** The seeking dart (the Sabot's `sabotFins`, seeker.ts), and what the shot that threw it was. */
  readonly seeker = new SeekerFlight(this);
  private readonly finRoute = makeRoute();
  private readonly finSpec: ShotSpec = { damage: 0, source: '', team: 'player' };
  private readonly finFirst: HitSlot = { enemy: null as unknown as EnemyInstance, distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: 0, region: 'chest' };
  private readonly finFrom = new THREE.Vector3();
  private readonly finEnd = new THREE.Vector3();
  private readonly finContact = new THREE.Vector3();
  private finResult: CombatShotResult | null = null;
  private readonly headAt = (e: EnemyInstance, out: THREE.Vector3): THREE.Vector3 => this.headOf(e, out);

  constructor(ctx: Ctx) {
    this.ctx = ctx;
    this.feel = new Feel(ctx);
    this.projectiles = new Projectiles(ctx, this);
    this.flames = new Flames(ctx, this);
    this.bursts = new Bursts(ctx, this);
    this.spall = new Spall(ctx, this);
    this.shells = new Shells(ctx, this);
    this.needles = new Needles(ctx);
    this.waves = new PressureWaves(ctx, this.feel, (e, center, spec, id, tally, front) => this.blastOne(e, center, spec, id, tally, front));
    for (let i = 0; i < DAMAGE_RING; i++) {
      this.damageRing.push({ amount: 0, type: 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: '' });
    }
    for (let i = 0; i < MAX_RAY_DEPTH; i++) {
      const hits: HitSlot[] = [];
      for (let h = 0; h < MAX_PIERCE_SLOTS; h++) {
        hits.push({
          enemy: null as unknown as EnemyInstance, distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: 0, region: 'chest',
        });
      }
      this.stack.push({
        origin: new THREE.Vector3(), dir: new THREE.Vector3(), from: new THREE.Vector3(), end: new THREE.Vector3(), hits,
        result: {
          hitEnemy: false, headshot: false, killed: false, kills: 0, end: new THREE.Vector3(),
          hitWorld: false, worldSurface: 'concrete', worldPoint: new THREE.Vector3(),
        },
        budget: makeBudget(), contact: new THREE.Vector3(), exit: new THREE.Vector3(), exitNormal: new THREE.Vector3(),
      });
    }
    for (let i = 0; i < MAX_QUEUED_BLASTS; i++) {
      this.queue.push({
        owner: null, at: 0, position: new THREE.Vector3(), normal: new THREE.Vector3(), hasNormal: false,
        spec: { radius: 0, damage: 0, kind: 'rocket', source: '', team: 'player' },
      });
    }
  }

  init(ctx: Ctx): void {
    this.ctx = ctx;
    this.show = new MeleeShow(ctx);
    this.projectiles.init();
    this.flames.init();
    ctx.events.on('world:explosion', e => {
      // Its own scratch: this fires from inside blast(), which may still be reading scratchBlast.
      const blast = this.worldBlast;
      blast.radius = e.radius;
      blast.damage = e.damage;
      blast.source = e.source;
      blast.trick = e.chained ? 'chainBlast' : e.kind;
      const harmless = e.source.startsWith('execute_') || spares(e.source);
      blast.selfDamage = harmless ? 0 : undefined;
      blast.playerPush = harmless ? 0 : undefined;
      this.explode(e.position, blast);
    });
    ctx.events.on('enemy:killed', e => {
      if (e.distance >= LENS_BLOOD_RANGE || e.enemy.id === 'skitter' || e.enemy.id === 'drone' || ctx.player.parked) return;
      const close = 1 - e.distance / LENS_BLOOD_RANGE;
      ctx.fx.lensBlood(close * close);
    });
  }

  update(): void {
    const dt = this.ctx.time.dt;
    this.bulletBlasts = 0;
    this.drainBlasts();
    const b = this.breakage.shift();
    if (b) this.ctx.world.objects?.damageExplosivesInRadius(b.at, b.radius, b.damage, b.source);
    this.stepWaves(dt);
    this.projectiles.update(dt);
    this.flames.update(dt);
    this.needles.update();
    this.shells.update(dt);
    this.seeker.update(dt);
    spotterUpdate(this.ctx);
  }

  reset(): void {
    this.projectiles.clear();
    this.flames.clear();
    this.bursts.reset();
    this.spall.reset();
    this.shells.reset();
    this.needles.clear();
    this.seeker.drop();
    spotterReset();
    this.feel.reset();
    this.flight.reset();
    this.queueLen = this.breakage.length = 0;
    this.waves.reset();
    this.exploding = false;
    this.rayDepth = 0;
    this.lastBloodSpritzAt = -Infinity;
    this.lastHardFleshAt = -Infinity;
  }

  /** A DamageInfo that stays valid for the next DAMAGE_RING hits, long enough for anything that keeps it briefly. */
  private nextDamage(): DamageInfo {
    const d = this.damageRing[this.damageHead]!;
    this.damageHead = (this.damageHead + 1) % DAMAGE_RING;
    d.region = undefined;
    d.surface = undefined;
    d.throughBody = undefined;
    d.trackLimit = undefined;
    d.bone = undefined;
    d.slicePlaneNormal = undefined;
    d.gib = undefined;
    d.severMult = undefined;
    d.explosionId = undefined;
    d.throwTag = undefined;
    d.trick = undefined;
    d.headshotMult = undefined;
    d.reach = undefined;
    d.blastKind = undefined;
    d.pierces = undefined;
    d.armorPiercing = undefined;
    d.shieldMode = undefined;
    d.vaporize = undefined;
    d.load = undefined;
    d.armour = undefined;
    d.torso = undefined;
    d.spill = undefined;
    d.from = undefined;
    d.claim = undefined;
    d.ragdollTorque = undefined;
    d.throughWall = undefined;
    d.sliceOpts = undefined;
    d.flurrySlice = undefined;
    return d;
  }

  private sound(layer: SoundLayer, position?: THREE.Vector3): void {
    const p = this.playPosition;
    p.position = position;
    p.volume = layer.volume ?? 1;
    p.pitch = layer.pitch ?? 1;
    p.pitchJitter = layer.pitchJitter ?? 0;
    this.ctx.audio.play(layer.id, p);
  }

  private play(id: string, position?: THREE.Vector3, volume = 1, pitchJitter = 0, pitch = 1): void {
    const p = this.playPosition;
    p.position = position;
    p.volume = volume;
    p.pitch = pitch;
    p.pitchJitter = pitchJitter;
    this.ctx.audio.play(id, p);
  }

  /**
   * Positional 3D flesh impact audio for live enemies. Multi-take `bullet_body` (6 takes) and
   * `flesh_bullet_impact` (7 takes) carry every hit so rapid fire stays varied; single-take accents
   * (`flesh_bullet_hard`, `blood_spritz`) are rate-limited so they never loop back-to-back.
   */
  private playFleshHit(point: THREE.Vector3, heavyFlesh: boolean, bodyHit: boolean): void {
    const now = this.ctx.time.realElapsed;
    if (bodyHit) this.play('bullet_body', point, 0.45, 0.06);
    if (heavyFlesh && now - this.lastHardFleshAt >= HARD_FLESH_GAP) {
      this.lastHardFleshAt = now;
      this.play('flesh_bullet_hard', point, bodyHit ? 0.92 : 0.85, 0.09);
      this.play('flesh_bullet_impact', point, bodyHit ? 0.65 : 0.55, 0.08, 0.92);
    } else {
      this.play('flesh_bullet_impact', point, bodyHit ? 1 : 0.9, 0.08, heavyFlesh ? 0.9 : 1);
    }
    if (bodyHit && now - this.lastBloodSpritzAt >= BLOOD_SPRITZ_GAP) {
      this.lastBloodSpritzAt = now;
      this.play('blood_spritz', point, heavyFlesh ? 0.58 : 0.45, 0.14);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Touching an enemy
  // -------------------------------------------------------------------------------------------

  /** Scratch options for strike(). Fill it and pass it straight back. */
  strikeOptions(type: DamageType, source: string): StrikeOptions {
    const o = this.opts;
    o.type = type;
    o.source = source;
    o.force = 0;
    o.ragdollTorque = undefined;
    o.severMult = 1;
    o.headshotMult = 2;
    o.gib = false;
    o.slicePlaneNormal = undefined;
    o.explosionId = undefined;
    o.throwTag = undefined;
    o.trick = undefined;
    o.killStop = 0;
    o.quiet = false;
    o.reach = undefined;
    o.blastKind = undefined;
    o.charge = undefined;
    o.pierces = false;
    o.shieldMode = undefined;
    o.vaporize = false;
    o.load = undefined;
    o.armour = undefined;
    o.bossDamage = undefined;
    o.throughWall = false;
    o.throughBody = undefined;
    o.trackLimit = undefined;
    o.sliceOpts = undefined;
    o.flurrySlice = undefined;
    return o;
  }

  /** The one place this system hands damage to an enemy. */
  strike(
    enemy: EnemyInstance, point: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3,
    bone: number | undefined, region: GoreRegion | undefined, amount: number, o: StrikeOptions, surface?: DamageInfo['surface'],
  ): DamageResult {
    if (this.watching > 0) return NO_DAMAGE;
    const c = this.ctx;
    const d = this.nextDamage();
    d.amount = bossHit(enemy.isBoss, amount, o.bossDamage);
    d.type = o.type;
    d.point.copy(point);
    d.dir.copy(dir);
    d.force = o.force;
    d.ragdollTorque = o.ragdollTorque;
    d.source = o.source;
    d.region = region;
    d.bone = bone;
    d.surface = surface;
    d.throughBody = o.throughBody;
    d.trackLimit = o.trackLimit;
    d.severMult = o.severMult;
    d.headshotMult = o.headshotMult;
    d.gib = o.gib || undefined;
    d.slicePlaneNormal = o.slicePlaneNormal;
    d.explosionId = o.explosionId;
    d.throwTag = o.throwTag;
    d.trick = o.trick;
    d.reach = o.reach;
    d.blastKind = o.blastKind;
    d.shieldMode = o.shieldMode;
    d.vaporize = o.vaporize || undefined;
    d.load = o.load;
    d.armour = o.armour;
    d.throughWall = o.throughWall || undefined;
    d.sliceOpts = o.sliceOpts;
    d.flurrySlice = o.flurrySlice;
    if (o.charge && enemy.armor > 0) {
      d.amount *= o.charge.direct;
      d.pierces = true;
    }
    if (o.pierces) {
      d.armorPiercing = true;
      if (enemy.armor > 0) d.pierces = true;
    }
    // Read before the damage: `o` is the one shared scratch, and a blast the damage itself sets off (a struck tank) fills it
    // again for its own strikes, `quiet` among them.
    const killStop = o.killStop;
    const wasQuiet = o.quiet;
    const result = c.enemies.applyDamage(enemy, d);
    if (!result) return NO_DAMAGE;
    // A co-op guest's round into a body it has already been told it killed: a round into a corpse, which says nothing.
    const quiet = wasQuiet || result.doomed === true;

    const augerRound = d.source === 'auger' && d.type === 'bullet';
    if (result.blocked) {
      // Cut out of the air: the swordsman shows it himself (overtime/bosses/duel). The shooter is told it was stopped.
      if (result.cut) {
        if (!quiet) c.hud.hitMarker('armor');
        return result;
      }
      if (!quiet) {
        this.platePop(point, normal);
        this.play(augerRound ? 'auger_impact_armor' : 'impact_armor', point, 0.9, 0.05);
        // A pellet the plate turned: it glances off where it can be seen, with a whine.
        if (d.type === 'pellet' && result.armour === 'stopped') {
          c.fx.sparks(point, normal, 8, 0xffd9a0);
          this.play('ricochet', point, 0.8, 0.1);
        }
        c.hud.hitMarker(result.armour === 'broken' ? 'armorBroken' : 'armor');
      }
      return result;
    }

    if (!quiet) {
      const kit = d.surface && d.surface.part !== -1;
      if (kit) this.platePop(point, normal);
      // Armour that broke or let the round through has its own marker; the 2D armour sound comes from audio's enemy:hit.
      const armour = result.armour === 'broken' ? 'armorBroken' : result.armour === 'through' ? 'armorThrough' : null;
      // A dart through a plate flashes white off it; an incendiary round spits fire where it goes in.
      if (isDart(d.load) && armour) c.fx.sparks(point, normal, 2, 0xf2f8ff);
      else if (d.load === 'api') c.fx.sparks(point, normal, 3, 0xff5a1e);
      else if (d.load === 'pyro') c.fx.sparks(point, normal, 22, 0xffd9a0);
      else if (d.load === 'dragon') {
        c.fx.sparks(point, normal, 6, 0xff9228);
        c.fx.flameLick?.(point, 0.24, 1);
      }
      // A co-op guest's enemy dies on the host's word; what tells the shooter of the kill goes by its own guess, at once.
      const killed = toldKill(result);
      const heavyFlesh = d.type === 'pellet' || d.amount >= 55 || d.force >= 25;
      if (isBlunt(d.load)) {
        // A rubber round or a flash shell: a dull thud and a puff of dust off the clothes, no blood (weapons/mattock.ts).
        this.play('hit_punch', point, 1, 0.06, 0.8);
        c.fx.smoke(point, 0xb9b3a8, 0.22, 0.45);
        c.hud.hitMarker(killed ? 'kill' : result.headshot ? 'head' : 'body');
        if (killed && killStop > 0) this.feel.stop(killStop);
        return result;
      }
      if (result.headshot) {
        // You can hear whether it killed: the old headshot and a 2D puff over a little red mist, or a dry crack and nothing to see.
        if (killed) {
          c.fx.bloodMist(point, HEADSHOT_MIST, 'headshot');
          this.play('headshot');
          this.play('headshot_puff');
        } else {
          this.play('headshot_crack');
          if (!enemy.machine) this.playFleshHit(point, heavyFlesh, false);
        }
        if (augerRound) this.play(enemy.machine ? 'auger_impact_armor' : 'auger_impact_flesh', point, 0.85, 0.05);
        c.hud.hitMarker(killed ? 'kill' : armour ?? 'head');
        this.feel.stop(killed ? HIT_STOP.headshotKill : HIT_STOP.headshot);
      } else {
        if (!kit) c.fx.bloodHit(point, dir, isDart(d.load) && !shredOf(d.source) ? 0.35 : 1);
        // The material of the hit, played strictly 3D from the body itself.
        if (augerRound) {
          this.play(enemy.machine || kit ? 'auger_impact_armor' : 'auger_impact_flesh', point, 0.9, 0.05);
        } else if (enemy.machine) {
          this.play('machine_hit', point, 1, 0.06);
        } else {
          this.playFleshHit(point, heavyFlesh, true);
        }
        c.hud.hitMarker(killed ? 'kill' : armour ?? 'body');
      }
      if (killed && killStop > 0) this.feel.stop(killStop);
      else if (result.severed.length > 0) {
        this.play('limb_sever', point, 1, 0.06);
        this.feel.stop(HIT_STOP.sever);
      }
    }
    return result;
  }

  /**
   * Co-op: a round somebody else's gun landed, as the world shows it, by the same lines `strike` draws the local player's
   * with: sparks and the ring of armour, or blood and the thud of a body, where it struck. A killing headshot is its mist.
   * Nothing of the shooter's own (marker, 2D sounds, hit-stop). Blasts, blades and fire are quiet here as they are there.
   */
  remoteHit(enemy: EnemyInstance, d: DamageInfo, result: DamageResult): void {
    const c = this.ctx;
    const point = d.point;
    if (result.killed && result.headshot) {
      c.fx.bloodMist(point, HEADSHOT_MIST, 'headshot');
      return;
    }
    if (d.type !== 'bullet' && d.type !== 'pellet') return;
    if (isBlunt(d.load)) {
      this.play('hit_punch', point, 1, 0.06, 0.8);
      c.fx.smoke(point, 0xb9b3a8, 0.22, 0.45);
      return;
    }
    const augerRound = d.source === 'auger' && d.type === 'bullet';
    const normal = this.vRemote.copy(d.dir).negate();
    kitImpactNormal(enemy.char, d.bone, d.surface, normal);
    if (d.surface && d.surface.part !== -1 && !result.blocked) {
      this.platePop(point, normal);
      this.play(augerRound ? 'auger_impact_armor' : 'impact_armor', point, 0.9, 0.05);
      return;
    }
    if (result.blocked) {
      this.platePop(point, normal);
      this.play(augerRound ? 'auger_impact_armor' : 'impact_armor', point, 0.9, 0.05);
      if (d.type === 'pellet' && result.armour === 'stopped') {
        c.fx.sparks(point, normal, 8, 0xffd9a0);
        this.play('ricochet', point, 0.8, 0.1);
      }
      return;
    }
    if (isDart(d.load) && result.armour) c.fx.sparks(point, normal, 2, 0xf2f8ff);
    else if (d.load === 'api') c.fx.sparks(point, normal, 3, 0xff5a1e);
    else if (d.load === 'dragon') {
      c.fx.sparks(point, normal, 6, 0xff9228);
      c.fx.flameLick?.(point, 0.24, 1);
    }
    if (result.headshot) return;
    c.fx.bloodHit(point, d.dir, isDart(d.load) && !shredOf(d.source) ? 0.35 : 1);
    if (augerRound) {
      this.play(enemy.machine ? 'auger_impact_armor' : 'auger_impact_flesh', point, 0.9, 0.05);
    } else if (enemy.machine) {
      this.play('machine_hit', point, 1, 0.06);
    } else {
      const heavyFlesh = d.type === 'pellet' || d.amount >= 55 || d.force >= 25;
      this.playFleshHit(point, heavyFlesh, true);
    }
  }

  /** Co-op guest: the host says the local player's hit killed and the gun did not say so when it fired. The kill's marker and, for a head, its sound and mist. */
  killConfirm(point: THREE.Vector3, headshot: boolean): void {
    const c = this.ctx;
    if (headshot) {
      c.fx.bloodMist(point, HEADSHOT_MIST, 'headshot');
      this.play('headshot');
      this.play('headshot_puff');
      this.feel.stop(HIT_STOP.headshotKill);
    }
    c.hud.hitMarker('kill');
  }

  /** Co-op guest: the host says the local player's hit took a limb. The sound and the stop `strike` gives one. */
  severConfirm(point: THREE.Vector3): void {
    this.play('limb_sever', point, 1, 0.06);
    this.feel.stop(HIT_STOP.sever);
  }

  // -------------------------------------------------------------------------------------------
  // Hitscan
  // -------------------------------------------------------------------------------------------

  fireRay(origin: THREE.Vector3, dir: THREE.Vector3, spec: ShotSpec): CombatShotResult {
    const depth = this.rayDepth;
    if (depth >= MAX_RAY_DEPTH) {
      const r = this.stack[MAX_RAY_DEPTH - 1]!.result;
      r.hitEnemy = r.headshot = r.killed = r.hitWorld = false;
      r.kills = 0;
      r.worldSurface = 'concrete';
      r.end.copy(origin);
      return r;
    }
    this.rayDepth = depth + 1;
    const st = this.stack[depth]!;
    st.origin.copy(origin);
    st.corpseAt = undefined;
    st.dir.copy(dir).normalize();
    if (spec.fins) this.finFrom.copy(origin);
    st.from.copy(spec.tracerFrom ?? origin);
    const r = st.result;
    r.hitEnemy = r.headshot = r.killed = r.hitWorld = false;
    r.kills = 0;
    r.worldSurface = 'concrete';
    try {
      if (spec.team === 'enemy') this.enemyRay(st, spec);
      else if (spec.spall) {
        // The AUGER's fragments: noted while the round is traced, thrown once it is done, one slot down the ray stack so this
        // round's result is not overwritten (augerFire.ts `Spall`).
        this.spall.begin();
        // A proximity fuze ends the round abreast of the man it passes. The charge goes off last, in what the round went into.
        const reach = spec.maxDistance;
        const air = spec.he ? this.shells.passing(st.origin, st.dir, spec.he) : 0;
        if (spec.he) this.shells.begin();
        if (air > 0) spec.maxDistance = air;
        this.playerRay(st, spec);
        spec.maxDistance = reach;
        if (depth === 0) this.ctx.bulletCam?.wallFragments();
        this.spall.flush(spec);
        if (depth === 0) this.ctx.bulletCam?.wallDone();
        if (spec.he) this.shells.finish(spec, st.dir, air > 0 ? st.end : null);
      } else this.playerRay(st, spec);
    } finally {
      this.rayDepth = depth;
    }
    r.end.copy(st.end);
    this.ctx.world.objects?.rustle?.(origin, st.end, spec.damage, spec.source);
    if (depth === 0 && spec.team === 'player') {
      this.flight.play(this.ctx, spec, origin, st.end);
      this.ctx.bulletCam?.followRay(spec.source, origin, dir, st.end, st.corpseAt);
    }
    return r;
  }

  /**
   * `skip` is the list of a round that is resolved in more than one ray (the Lance's beam, a few bodies a frame): a body
   * already in it is not met again, so a later ray can start where the last one stopped without striking a survivor twice.
   */
  private collectHits(st: RayState, limit: number, pierce: number, precise: boolean, skip?: StruckList, throughShields = false): number {
    const c = this.ctx;
    const hits = st.hits;
    if (pierce > 0 || skip) {
      const want = Math.min(pierce + 1, MAX_PIERCE_SLOTS);
      const list = c.enemies.raycastAll(st.origin, st.dir, limit, skip ? MAX_PIERCE_SLOTS : want, precise, throughShields);
      if (!list) return 0;
      let n = 0;
      for (let i = 0; i < list.length && n < want; i++) {
        const h = list[i]!;
        if (skip && wasStruck(skip, h.enemy)) continue;
        const s = hits[n++]!;
        s.enemy = h.enemy;
        s.surface = h.surface;
        s.distance = h.distance;
        s.point.copy(h.point);
        s.normal.copy(h.normal);
        s.bone = h.bone;
        s.region = h.region;
      }
      return n;
    }
    const h = c.enemies.raycast(st.origin, st.dir, limit, precise, throughShields);
    if (!h) return 0;
    const s = hits[0]!;
    s.enemy = h.enemy;
    s.surface = h.surface;
    s.distance = h.distance;
    s.point.copy(h.point);
    s.normal.copy(h.normal);
    s.bone = h.bone;
    s.region = h.region;
    return 1;
  }

  private playerRay(st: RayState, spec: ShotSpec): void {
    const c = this.ctx;
    const r = st.result;
    let left = spec.maxDistance ?? MAX_RANGE;
    /** The round's damage before range and penetration take their share. Bounces cut it. */
    let damage = spec.damage;
    let pierce = spec.pierce ?? 0;
    let bounces = spec.ricochet ?? 0;
    let cleave = spec.cleave ?? 0;
    /** Meters flown before this segment, for falloff. */
    let flown = 0;
    const blood = spec.force ?? 0;
    const budget = loadBudget(st.budget, spec.penetrate, spec.bodyCost, spec.penetrateKeep, spec.penetrateWalls);
    const falloff = spec.falloff;
    const scale = bulletScale(spec, spec.impactScale ?? 1);
    const precise = spec.type === undefined || spec.type === 'bullet' || spec.type === 'pellet';
    // A cannon round bursts on the first thing it strikes and again where it stops, if it went on: two at most. A round
    // with a real blast of its own (Hellfire Rounds) has that instead.
    const burst = BURST_ON && !spec.blastRadius ? spec.burst : undefined;
    let burstFirst = burst !== undefined;
    let throughWall = spec.throughWall === true;

    const worldMask = spec.source === 'sentry' ? CG.World | CG.Air : CG.World;
    for (let segment = 0; segment < MAX_SEGMENTS; segment++) {
      const wall = c.physics.raycast(st.origin, st.dir, left, worldMask);
      const limit = wall ? wall.distance : left;
      // Bodies this round could still go through: the free ones, plus what its budget buys.
      let through = pierce;
      if (budget.left > 0) through += budget.body > 0 ? Math.floor(budget.left / budget.body + 1e-6) : MAX_PIERCE_SLOTS;
      // A round that pierces shields is not stopped by the face of a wide one (enemies/outpost/elite/shield.ts).
      const count = this.collectHits(st, limit, Math.min(through, MAX_PIERCE_SLOTS - 1), precise, spec.struck, piercesShields(spec.source, spec.armorPiercing, spec.load, spec.shieldMode));
      const stopsOnEnemy = count > 0 && count > through;
      const firstStop = stopsOnEnemy ? st.hits[count - 1]!.distance : limit;

      const watching = this.watching > 0;
      const shot = watching ? null : this.projectiles.shootable(st.origin, st.dir, count > 0 ? st.hits[0]!.distance : limit);
      if (shot) {
        st.end.copy(st.origin).addScaledVector(st.dir, shot.at);
        if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
        this.projectiles.detonate(shot.projectile);
        return;
      }

      // Shootable heavy allies (e.g., TIAMAT): allow the player to test shots against his armor without turning him hostile.
      const allyMaxDist = count > 0 ? st.hits[0]!.distance : limit;
      const allyHit = !watching ? c.allies?.shootableProvider?.(st.origin, st.dir, allyMaxDist) ?? null : null;
      if (allyHit) {
        let allyDmg = damage * damageKept(budget);
        if (falloff) allyDmg *= rangeFalloff(falloff, flown + allyHit.distance);
        st.end.copy(allyHit.point);
        allyHit.hit(allyDmg, allyHit.point, st.dir, spec.source, allyHit.headshot);
        c.hud.hitMarker(
          allyHit.weakspot !== undefined
            ? (allyHit.weakspot ? 'head' : 'armor')
            : (allyHit.headshot ? 'head' : spec.armorPiercing ? 'armorThrough' : 'armor'),
        );
        if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
        if (spec.blastRadius) this.bulletBlast(st.end, allyHit.normal, allyDmg, spec);
        else if (burst) this.bursts.at(st.end, allyHit.normal, burst, spec.source, null);
        r.hitEnemy = true;
        if (allyHit.headshot) r.headshot = true;
        return;
      }

      // A friend's round (co-op, `watching`) marks the corpses on this screen as the player's own does: bodies on the floor
      // are each screen's own, and nothing of it is a fact (gore/index.ts `damageCorpse` decides and raises nothing).
      if (!spec.skipCorpses) this.hitCorpses(st, firstStop, damage * damageKept(budget), spec);

      let stopped = false;
      let hopFrom: HitSlot | null = null;
      let dealt = damage;
      for (let i = 0; i < count; i++) {
        const h = st.hits[i]!;
        dealt = damage * damageKept(budget);
        if (falloff) dealt *= rangeFalloff(falloff, flown + h.distance);
        const o = this.strikeOptions(spec.type ?? (spec.source === 'shotgun' ? 'pellet' : 'bullet'), spec.source);
        o.force = blood;
        o.ragdollTorque = spec.ragdollTorque;
        o.severMult = spec.severMult ?? 1;
        o.headshotMult = spec.headshotMult ?? 2;
        o.killStop = spec.killStop ?? 0;
        o.gib = spec.gib ?? false;
        o.pierces = spec.armorPiercing ?? false;
        o.shieldMode = spec.shieldMode;
        o.load = spec.load;
        o.armour = spec.armour;
        o.bossDamage = spec.bossDamage;
        o.throughWall = throughWall;
        // Wounds are placed inside strike, before passBody debits this victim. A blocked hit never reaches flesh.
        o.throughBody = pierce > 0 || canPassBody(budget, false);
        o.trackLimit = limit - h.distance;
        if (bounces < (spec.ricochet ?? 0)) o.trick = 'bank';
        else if (r.kills > 0) o.trick = 'collateral';
        else if (r.hitEnemy) o.trick = 'throughBody';
        const splits = cleave > 0 && h.region !== 'head';
        // Vertical, through the line of the shot, so the two halves fall away either side of it.
        if (splits) o.slicePlaneNormal = this.vE.crossVectors(st.dir, UP).normalize();
        const replayHit = this.rayDepth === 1 && spec.team === 'player'
          ? c.bulletCam?.pelletHit(spec.source, h.enemy.uid, h.point, h.normal, h.enemy.char, h.bone) : undefined;
        const res = this.strike(h.enemy, h.point, h.normal, st.dir, h.bone, h.region, dealt, o, h.surface);
        replayHit?.record(res);
        r.hitEnemy = true;
        if (res.cut) {
          // Two halves of a round go nowhere, and nothing in it goes off.
          st.end.copy(h.point);
          if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
          return;
        }
        if (spec.he) this.shells.note(h.point, h.normal, h.enemy);
        // For a weapon that does something at every body its round struck: the Lance sets a plasma burst off at each.
        const list = spec.struck;
        if (list && list.count < list.points.length) {
          list.points[list.count]!.copy(h.point);
          if (list.armoured) list.armoured[list.count] = res.blocked || res.armour !== undefined;
          list.enemies[list.count++] = h.enemy;
        }
        if (res.headshot) r.headshot = true;
        // A co-op guest's enemy dies on the host's word: what a shot counts as its kills (the Lance's cleave and its stop,
        // a round's blood on the wall behind) goes by the guest's own guess, as the marker does. Alone it is `killed`.
        const killed = toldKill(res);
        if (killed) {
          r.killed = true;
          r.kills++;
          if (splits) cleave--;
        }
        if (!res.blocked && !watching && wall && wall.distance - h.distance < WALL_BLOOD_REACH && !isBlunt(spec.load)) {
          c.render.decals.add('blood', wall.point, wall.normal, rand(0.5, 1.1) * (killed ? 1.5 : 1), rand(0, 6.28));
        }
        if (spec.shock && !res.blocked) this.arc(h.point, h.enemy, dealt * SHOCK.damage, spec);
        if (spec.fins && this.steer(st, h, dealt, spec, spec.fins)) {
          st.end.copy(h.point);
          if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
          return;
        }
        if (pierce > 0) {
          pierce--;
          if (spec.pierceKeep !== undefined) damage *= spec.pierceKeep;
          continue;
        }
        // Read now: a burst below strikes other bodies, and the results come from a ring.
        const headshot = res.headshot;
        const blocked = res.blocked;
        // False for a body an earlier burst of this same round already killed.
        const struck = res.killed || h.enemy.alive;
        if (passBody(budget, blocked)) {
          // Precise skin wounds already spray at each measured exit. A fixed offset can land in empty air.
          if (blocked || h.enemy.machine || h.surface?.part !== -1) this.exitBody(h.point, st.dir, blocked || h.enemy.machine);
          if (spec.spall) this.spall.note(spec.spall, 'body', h.point, st.dir, h.enemy);
          // Hellfire Rounds go off on every body the round struck, not only the one that stops it: a round that goes
          // through its target would otherwise burst on whatever is behind, or on nothing.
          if (spec.blastRadius && struck) this.bulletBlast(h.point, h.normal, dealt, spec);
          else if (burst && burstFirst) this.bursts.at(h.point, h.normal, burst, spec.source, h.enemy);
          burstFirst = false;
          continue;
        }
        stopped = true;
        hopFrom = h;
        if (spec.headHops && headshot) this.hopHeads(h.point, h.enemy, spec.headHops, dealt, spec);
        break;
      }

      if (stopped) {
        const h = hopFrom!;
        st.end.copy(h.point);
        if (bounces > 0) {
          bounces--;
          if (this.hopNearest(st, h, dealt * 0.8, spec, bounces)) bounces = 0;
        }
        if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
        if (spec.blastRadius) this.bulletBlast(st.end, h.normal, dealt, spec);
        else if (burst) this.bursts.at(st.end, h.normal, burst, spec.source, h.enemy);
        return;
      }

      if (!wall) {
        st.end.copy(st.origin).addScaledVector(st.dir, left);
        if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
        return;
      }

      const atWall = damage * damageKept(budget);
      // The gun's own round, not one a hit set off. The camera may follow it through.
      const film = this.rayDepth === 1 && budget.left > 0 ? c.bulletCam : undefined;
      film?.wallHit(spec.source);
      if (!r.hitWorld) {
        r.hitWorld = true;
        r.worldSurface = wall.surface;
        r.worldPoint.copy(wall.point);
      }
      st.end.copy(wall.point);
      if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
      const material = bulletSurface(c, wall, st.dir, st.contact);
      if (spec.impactFx !== 'auger') bulletImpact(c, wall, spec, 1, material);
      if (isDart(spec.load)) this.needles.stick(wall.point, st.dir);
      else if (spec.load === 'api') {
        c.fx.sparks(wall.point, wall.normal, 5, 0xff5a1e);
        if (!watching) c.world.objects?.fire?.addHeat(wall.point, 0.9, 0.35, spec.source);
      } else if (spec.load === 'pyro') {
        c.fx.sparks(wall.point, wall.normal, 26, 0xffe0b0);
        c.fx.embers(wall.point, 6, 0.4);
        if (!watching) c.world.objects?.fire?.addHeat(wall.point, 1.2, 0.5, spec.source);
      } else if (spec.load === 'dragon') {
        c.fx.sparks(wall.point, wall.normal, 8, 0xff9a28);
        c.render.decals.add('scorch', wall.point, wall.normal, rand(0.32, 0.52), rand(0, 6.2832));
        if (!watching) c.world.objects?.fire?.addHeat(wall.point, 1.2, 0.55, spec.source);
      }
      const vehicleDmg = spec.bossDamage ? spec.bossDamage * damageKept(budget) : atWall;
      // AUGER exit/wall spall fragments keep source 'auger' on enemies, but bounce off tank/chopper armour and walls like shrapnel.
      const vehicleSource = spec.type === 'pellet' && spec.source === 'auger' ? 'auger_spall' : spec.source;
      if (watching) c.world.objects?.markCar?.(wall.collider, wall.point);
      else c.world.objects?.damageExplosive(wall.collider, atWall, spec.source, wall.point, spec.wallSource ?? vehicleSource);
      const vehicle = !watching && (c.enemies.vehicles?.shot(wall.collider, wall.point, vehicleDmg, vehicleSource)
        ?? c.progression?.driveables?.hitParked(wall.collider, wall.point, vehicleDmg)) === true;
      left -= wall.distance;
      flown += wall.distance;

      // A vehicle is not cover to shoot through: its parts take the round and that is the end of it. The per-wall rule
      // is older than that and keeps what it did.
      const penetrated = budget.left > 0 && (!vehicle || perWall(budget)) && passWall(c.physics, budget, wall, st.dir, st.exit, st.exitNormal);
      // Wait for the actual penetration result before choosing a dent or a puncture.
      if (material && spec.impactFx !== 'auger') {
        if (spec.impactFx === 'slug' && !penetrated) c.fx.slugImpact(st.contact, wall.normal, material);
        else c.fx.impact(st.contact, wall.normal, material, scale, penetrated ? 'entry' : undefined);
      }
      if (!penetrated) film?.wallDone();
      else {
        throughWall = true;
        const thickness = st.exit.distanceTo(wall.point);
        if (spec.struck) spec.struck.walls++;
        if (burst && burstFirst) this.bursts.at(wall.point, wall.normal, burst, spec.source, null);
        burstFirst = false;
        // Through: the ordinary entry mark at the round's size plus the Auger's surface impact; its burst is only where the world stops it.
        if (material && spec.impactFx === 'auger') {
          c.fx.impact(st.contact, wall.normal, material, scale, 'entry');
          this.play(AUGER_IMPACT_SOUND[wall.surface], wall.point, 0.78, 0.05);
        }
        film?.wallPass(wall.point, wall.normal, st.exit, st.exitNormal, material ?? 'wood', scale);
        if (material) this.exitWall(st.exit, st.dir, st.exitNormal, material, scale, wall.collider);
        film?.wallDone();
        if (spec.spall) this.spall.note(spec.spall, 'wall', st.exit, st.dir, null);
        if (spec.he) this.shells.note(st.exit, st.exitNormal, null);
        if (spec.load === 'pyro') {
          // What it scraped off going through comes out alight.
          c.fx.sparks(st.exit, st.dir, 34, 0xffe0b0);
          c.fx.embers(st.exit, 12, 0.6);
          if (!watching) c.world.objects?.fire?.addHeat(st.exit, 1.6, 0.7, spec.source);
        }
        left -= thickness;
        flown += thickness;
        st.from.copy(st.exit);
        st.origin.copy(st.exit).addScaledVector(st.dir, 0.02);
        if (left > 0.05) continue;
        return;
      }

      if (bounces > 0 && left > 1) {
        if (material && spec.impactFx === 'auger') {
          c.fx.impact(st.contact, wall.normal, material, scale);
          this.play(AUGER_IMPACT_SOUND[wall.surface], wall.point, 0.85, 0.05);
        }
        bounces--;
        damage *= 0.8;
        this.reflect(st, wall.normal);
        st.origin.copy(wall.point).addScaledVector(wall.normal, 0.02);
        st.from.copy(wall.point);
        this.play('ricochet', wall.point, 0.8, 0.08);
        c.fx.sparks(wall.point, st.dir, 6, 0xffee88);
        continue;
      }

      if (material && spec.impactFx === 'auger') this.augerStop(st.contact, wall.normal, material);
      if (spec.he) this.shells.note(wall.point, wall.normal, null);
      if (spec.blastRadius) this.bulletBlast(wall.point, wall.normal, atWall, spec);
      else if (burst) this.bursts.at(wall.point, wall.normal, burst, spec.source, null);
      // A Scab round stopped by a wall: its far face bursts off if the wall is thin enough (raufoss.ts probes it the same way).
      const scab = spec.spall?.scab ?? 0;
      if (scab > 0 && wallExit(c.physics, wall.point, st.dir, scab, st.exit, st.exitNormal) >= 0) {
        if (material) this.exitWall(st.exit, st.dir, st.exitNormal, material, scale, wall.collider);
        this.spall.note(spec.spall!, 'wall', st.exit, st.dir, null);
      }
      return;
    }
  }

  /**
   * The AUGER's 20 mm shot stopped by the world (fx/recipes/augerImpact.ts): its own burst, its surface-specific
   * small-explosion impact sound (`auger_impact_*`), and a shake for whoever is near. Only where it stops.
   */
  private augerStop(point: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface): void {
    const c = this.ctx;
    c.fx.augerImpact(point, normal, surface);
    this.play(AUGER_IMPACT_SOUND[under(surface)], point, 1, 0.05);
    const close = 1 - Math.min(1, point.distanceTo(c.player.eye) / AUGER.impactShake.reach);
    if (close > 0) this.feel.shake(AUGER.impactShake.shake * close * close);
  }

  /**
   * The far side of a wall a round went through: the surface's own impact off the face it left, a spall crater, and a puff
   * of what the wall is made of thrown on along the shot. `normal` is that face's, from the probe: marks laid along the
   * shot instead stand off a wall it left at a slant, and the decal pass cuts away whatever stands off.
   */
  exitWall(exit: THREE.Vector3, dir: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface, scale: number, collider: RayHit['collider']): void {
    const c = this.ctx;
    const face = this.vF.copy(normal);
    const at = this.exitContact;
    const finish = wallContact(collider, exit, face, dir, at);
    surface = c.world.objects?.finishAt?.(collider, at, face) ?? finish ?? surface;
    c.fx.impact(at, face, surface, scale, 'exit');
    // It bursts out wider than it went in.
    if (!this.watching) c.world.objects?.facing?.hit(at, 46 * scale);
    const debris = under(surface);
    this.play(SURFACE_SOUND[debris], exit, 0.9, 0.06);
    // Only masonry sheds the wide pale cone of spall.
    if (surface === 'concrete' || surface === 'stone') {
      c.render.decals.add('exit', at, face, EXIT_CRATER * scale, rand(0, 6.28));
    }
    const out = this.vA.copy(exit).addScaledVector(dir, 0.12);
    c.fx.smoke(out, EXIT_DUST[debris], 0.3 * Math.sqrt(scale), 0.8);
    if (scale >= EXIT_FLASH_SCALE) c.render.lights.flash(out, 0xffd9a8, 2.5 * scale, 5, 0.18);
  }

  /** The back of a body a round went through. `point` is where it went in. */
  exitBody(point: THREE.Vector3, dir: THREE.Vector3, sparks: boolean): void {
    // A friend's round (co-op): the blood out of his back comes with the hit's own event.
    if (this.watching > 0) return;
    const c = this.ctx;
    const out = this.vA.copy(point).addScaledVector(dir, PENETRATION.bodyDepth);
    if (sparks) c.fx.sparks(out, dir, 6, 0xffee88);
    else c.fx.bloodHit(out, dir, 1.3);
  }

  /** Bends a reflected shot toward anything close to its new line, so a bounce reads as skill, not noise. */
  private reflect(st: RayState, normal: THREE.Vector3): void {
    const c = this.ctx;
    st.dir.addScaledVector(normal, -2 * st.dir.dot(normal)).normalize();
    const n = c.enemies.query(st.end, 30, this.hopList) || 0;
    let best = 0.94;
    let target: EnemyInstance | null = null;
    for (let i = 0; i < n; i++) {
      const e = this.hopList[i]!;
      if (!e.alive) continue;
      const dot = this.vA.subVectors(e.center, st.end).normalize().dot(st.dir);
      if (dot > best) {
        best = dot;
        target = e;
      }
    }
    if (target) st.dir.subVectors(target.center, st.end).normalize();
  }

  private bulletBlast(point: THREE.Vector3, normal: THREE.Vector3, damage: number, spec: ShotSpec): void {
    // Past the cap the round has hit as a plain one, at Hellfire's 1.25x, with no blast: this is where the lag was.
    if (IMPLANTS_ON && ++this.bulletBlasts > CAPS.blastsPerFrame) return;
    const blast = this.scratchBlast;
    blast.radius = spec.blastRadius!;
    blast.damage = damage;
    blast.kind = 'hellfireBullet';
    blast.source = spec.source;
    blast.team = spec.team;
    blast.normal = normal;
    blast.selfDamage = undefined;
    blast.playerPush = undefined;
    blast.instakill = undefined;
    blast.scale = undefined;
    this.explode(point, blast);
  }

  private readonly scratchBlast: ExplosionSpec = { radius: 0, damage: 0, kind: 'hellfireBullet', source: '', team: 'player' };
  private readonly worldBlast: ExplosionSpec = { radius: 0, damage: 0, kind: 'barrel', source: '', team: 'player', worldObject: true };

  private hitCorpses(st: RayState, limit: number, damage: number, spec: ShotSpec): void {
    const c = this.ctx;
    const tries = spec.pierce || spec.penetrate ? 3 : 1;
    const from = this.vC.copy(st.origin);
    let left = limit;
    for (let i = 0; i < tries; i++) {
      const hit = c.gore.raycastCorpses(from, st.dir, left, spec.type === undefined || spec.type === 'bullet' || spec.type === 'pellet', spec.type === 'pellet');
      if (!hit) return;
      const d = this.nextDamage();
      d.amount = damage;
      d.type = spec.type ?? (spec.source === 'shotgun' || spec.source === 'deuce' || spec.source === 'thresher' ? 'pellet' : 'bullet');
      if (this.rayDepth === 1 && spec.team === 'player' && hit.body)
        c.bulletCam?.pelletBodyHit(spec.source, hit.body.root, hit.point, hit.normal, hit.body, hit.bone,
          hit.surface !== undefined && hit.surface.part !== -1);
      st.corpseAt ??= st.origin.distanceTo(hit.point);
      d.point.copy(hit.point);
      d.dir.copy(st.dir);
      d.force = spec.force ?? 0;
      d.ragdollTorque = spec.ragdollTorque;
      d.source = spec.source;
      d.severMult = spec.severMult ?? 1;
      d.gib = spec.gib || undefined;
      d.load = spec.load;
      d.armour = spec.armour;
      if (spec.armorPiercing) {
        d.armorPiercing = true;
        d.pierces = true;
      }
      d.from = st.origin;
      if (spec.cleave && spec.cleave > 0 && hit.region !== 'head') {
        d.slicePlaneNormal = this.vE.crossVectors(st.dir, UP).normalize();
      }
      c.gore.damageCorpse(hit, d);
      left -= hit.distance + 0.25;
      if (left <= 0) return;
      from.addScaledVector(st.dir, hit.distance + 0.25);
    }
  }

  /** Writes the middle of `enemy`'s head into `out`. Anything without a head offers its chest. */
  headOf(enemy: EnemyInstance, out: THREE.Vector3): THREE.Vector3 {
    const rig = enemy.char.rig;
    for (let i = 0; i < rig.bones.length; i++) {
      const def = rig.bones[i]!;
      if (def.name !== 'head') continue;
      const hit = def.hit;
      if (!hit) break;
      out.set((hit.from[0] + hit.to[0]) / 2, (hit.from[1] + hit.to[1]) / 2, (hit.from[2] + hit.to[2]) / 2);
      return enemy.char.bones[i]!.localToWorld(out);
    }
    return out.copy(enemy.center);
  }

  private boneIndex(enemy: EnemyInstance, name: string): number {
    const bones = enemy.char.rig.bones;
    for (let i = 0; i < bones.length; i++) if (bones[i]!.name === name) return i;
    return 0;
  }

  private readonly losOut = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete' as const, collider: null };

  private blockedByWorld(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): boolean {
    const phys = this.ctx.physics;
    if (typeof phys.raycastInto === 'function') return phys.raycastInto(origin, dir, maxDist, CG.World, this.losOut);
    return phys.raycast(origin, dir, maxDist, CG.World) !== null;
  }

  /**
   * The Judge's fanning: a round from `from` into `target`'s head, sure to land there while nothing is in the way, his own
   * arms included. Cover or another man in the line takes it instead, as a plain shot down that line.
   */
  fireAtHead(from: THREE.Vector3, target: EnemyInstance, spec: ShotSpec): void {
    const c = this.ctx;
    const head = this.headOf(target, this.vE);
    const dir = this.vF.subVectors(head, from);
    const dist = Math.max(dir.length(), 1e-4);
    dir.divideScalar(dist);
    const near = c.enemies.raycast(from, dir, dist + 0.3);
    if ((near && near.enemy !== target) || this.blockedByWorld(from, dir, dist)) {
      this.fireRay(from, dir, spec);
      return;
    }
    const bone = this.boneIndex(target, 'head');
    this.flight.play(c, spec, from, head);
    const replayHit = c.bulletCam?.pelletHit(spec.source, target.uid, head, this.vA.copy(dir).negate(), target.char, bone);
    c.bulletCam?.followRay(spec.source, from, dir, head);
    if (spec.tracer) c.fx.tracer(spec.tracerFrom ?? from, head, spec.tracer);
    const o = this.strikeOptions(spec.type ?? 'bullet', spec.source);
    o.force = spec.force ?? 0;
    o.severMult = spec.severMult ?? 1;
    o.headshotMult = spec.headshotMult ?? 2;
    o.killStop = spec.killStop ?? 0;
    o.gib = spec.gib ?? false;
    o.pierces = spec.armorPiercing ?? false;
    o.shieldMode = spec.shieldMode;
    o.load = spec.load;
    o.armour = spec.armour;
    const result = this.strike(target, head, this.vA.copy(dir).negate(), dir, bone, 'head', spec.damage, o);
    replayHit?.record(result);
  }

  /** The Judge's signature: the slug leaves one skull for the next. Each hop is a real headshot. */
  private hopHeads(from: THREE.Vector3, first: EnemyInstance, hops: number, damage: number, spec: ShotSpec): void {
    const c = this.ctx;
    const seen = this.hopHit;
    seen.length = 0;
    seen.push(first);
    const at = this.vD.copy(from);
    const head = this.vE;
    let dealt = damage;
    for (let i = 0; i < hops; i++) {
      const target = this.nearestVisible(at, TUNING.judge.ricochetRange, seen, head);
      if (!target) return;
      seen.push(target);
      dealt *= TUNING.judge.ricochetDamage;
      this.headOf(target, head);
      const dir = this.vF.subVectors(head, at).normalize();
      if (spec.tracer) c.fx.tracer(at, head, spec.tracer);
      this.play('revolver_ricochet', at);
      c.fx.sparks(at, dir, 8, 0xffee88);
      const o = this.strikeOptions(spec.type ?? 'bullet', spec.source);
      o.force = spec.force ?? 0;
      o.severMult = spec.severMult ?? 1;
      o.headshotMult = spec.headshotMult ?? 2;
      o.gib = spec.gib ?? false;
      o.pierces = spec.armorPiercing ?? false;
      o.shieldMode = spec.shieldMode;
      o.load = spec.load;
      o.armour = spec.armour;
      o.trick = 'headHop';
      this.strike(target, head, this.vA.copy(dir).negate(), dir, this.boneIndex(target, 'head'), 'head', dealt, o);
      this.feel.stop(HIT_STOP.judgeHeadshot, true);
      at.copy(head);
    }
  }

  /**
   * The Sabot's seeker fins: past the man it was aimed at, the dart bends for the heads close by him (seeker.ts). False when there is
   * nobody it can bend to, and it flies on as any dart does. Alone it takes its time, a head every twentieth of a second; in co-op, and
   * for a friend's dart drawn here, the whole route is struck at once.
   */
  private steer(st: RayState, first: HitSlot, damage: number, spec: ShotSpec, fins: FinsSpec): boolean {
    const r = planRoute(this.ctx, this.headAt, fins, this.finFrom, st.dir, first.enemy, first.point, this.finRoute);
    if (r.count < 2) return false;
    this.takeSeeker(spec, damage);
    this.exitBody(first.point, st.dir, first.enemy.machine);
    this.finResult = st.result;
    this.seeker.launch(r, fins.keep, 0, false);
    if (this.watching > 0 || this.ctx.coop) this.seeker.finish();
    this.finResult = null;
    return true;
  }

  /**
   * A seeking dart the bullet camera can ride from the muzzle through every head (player/bulletDirector.ts `guide`). True when it has
   * taken the shot: nothing has been struck yet, each man is when it gets to him. Else the caller fires the round as usual.
   */
  seek(origin: THREE.Vector3, dir: THREE.Vector3, spec: ShotSpec): boolean {
    const c = this.ctx;
    const cam = c.bulletCam;
    if (!spec.fins || !cam || c.coop) return false;
    const h = c.enemies.raycast(origin, dir, 250, true, piercesShields(spec.source, spec.armorPiercing, spec.load, spec.shieldMode));
    if (!h || !h.enemy.alive || this.blockedByWorld(origin, dir, h.distance)) return false;
    const r = planRoute(c, this.headAt, spec.fins, origin, dir, h.enemy, h.point, this.finRoute);
    if (r.count < 2 || !cam.guideable(r.men, r.count)) return false;
    this.takeSeeker(spec, spec.damage);
    const s = this.finFirst;
    s.enemy = h.enemy;
    s.surface = h.surface;
    s.normal.copy(h.normal);
    s.bone = h.bone;
    s.region = h.region;
    r.from.copy(spec.tracerFrom ?? origin);
    this.seeker.launch(r, spec.fins.keep, -1, true);
    cam.guide(this.seeker);
    return true;
  }

  /** What the dart in flight needs of the shot that threw it: the caller's spec is scratch and will be another round's by then. */
  private takeSeeker(from: ShotSpec, damage: number): void {
    const s = this.finSpec;
    s.damage = damage;
    s.source = from.source;
    s.type = from.type;
    s.force = from.force;
    s.severMult = from.severMult;
    s.headshotMult = from.headshotMult;
    s.killStop = from.killStop;
    s.armorPiercing = from.armorPiercing;
    s.shieldMode = from.shieldMode;
    s.load = from.load;
    s.bossDamage = from.bossDamage;
    s.tracer = from.tracer;
    s.impactScale = from.impactScale;
    s.impactCaliber = from.impactCaliber;
    s.wallSource = from.wallSource;
  }

  seekerHit(r: Route, i: number, point: THREE.Vector3, dir: THREE.Vector3, share: number): void {
    const e = r.men[i];
    if (!e?.alive) return;
    const s = this.finSpec;
    const o = this.strikeOptions(s.type ?? 'bullet', s.source);
    o.force = s.force ?? 0;
    o.severMult = s.severMult ?? 1;
    o.headshotMult = s.headshotMult ?? 2;
    // Riding along, the world is all but stopped as it is.
    o.killStop = this.seeker.guided ? 0 : s.killStop ?? 0;
    o.pierces = s.armorPiercing ?? false;
    o.shieldMode = s.shieldMode;
    o.load = s.load;
    o.bossDamage = s.bossDamage;
    o.throughBody = true;
    if (i > 0) o.trick = 'headHop';
    const f = this.finFirst;
    const aimed = i === 0;
    const res = this.strike(e, point, aimed ? f.normal : this.vA.copy(dir).negate(), dir, aimed ? f.bone : this.boneIndex(e, 'head'), aimed ? f.region : 'head',
      s.damage * share, o, aimed ? f.surface : undefined);
    if (this.finResult && toldKill(res)) { this.finResult.killed = true; this.finResult.kills++; }
    if (i > 0) this.play('bullet_flyby', point, 0.7, 0.06, 1.5);
  }

  /** A round on a plate. Not with the camera a metre off and the world all but stopped: its three frames of light would fill the picture for a second. */
  private platePop(point: THREE.Vector3, normal: THREE.Vector3): void {
    if (!(this.seeker.live && this.seeker.guided)) this.ctx.fx.impact(point, normal, 'armor');
  }

  seekerTrace(from: THREE.Vector3, to: THREE.Vector3): void {
    if (this.finSpec.tracer) this.ctx.fx.tracer(from, to, this.finSpec.tracer);
  }

  /** Past the last of them it goes on into whatever stands behind him, spent. */
  seekerEnd(_r: Route, from: THREE.Vector3, dir: THREE.Vector3): void {
    const c = this.ctx;
    const wall = c.physics.raycast(from, dir, 80, CG.World);
    const end = this.finEnd.copy(from).addScaledVector(dir, wall ? wall.distance : 80);
    this.seekerTrace(from, end);
    if (!wall) return;
    const material = bulletSurface(c, wall, dir, this.finContact);
    bulletImpact(c, wall, this.finSpec, 1, material);
    if (material) c.fx.impact(this.finContact, wall.normal, material, this.finSpec.impactScale ?? 1);
  }

  private nearestVisible(from: THREE.Vector3, range: number, skip: EnemyInstance[], scratch: THREE.Vector3): EnemyInstance | null {
    const c = this.ctx;
    const n = c.enemies.query(from, range, this.hopList) || 0;
    let best: EnemyInstance | null = null;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const e = this.hopList[i]!;
      if (!e.alive || skip.includes(e)) continue;
      const d = from.distanceToSquared(e.center);
      if (d >= bestD) continue;
      this.headOf(e, scratch);
      const dist = from.distanceTo(scratch);
      const dir = this.vB.subVectors(scratch, from).divideScalar(Math.max(dist, 1e-4));
      if (this.blockedByWorld(from, dir, dist)) continue;
      best = e;
      bestD = d;
    }
    return best;
  }

  /** A bounce off a body. Returns true when it landed on another enemy. */
  private hopNearest(st: RayState, from: HitSlot, damage: number, spec: ShotSpec, left: number): boolean {
    const c = this.ctx;
    const seen = this.hopHit;
    seen.length = 0;
    seen.push(from.enemy);
    const at = this.vD.copy(from.point);
    let dealt = damage;
    let hopped = false;
    for (let i = 0; i <= left; i++) {
      const target = this.nearestVisible(at, 24, seen, this.vE);
      if (!target) break;
      seen.push(target);
      const to = this.vE.copy(target.center);
      const dir = this.vF.subVectors(to, at).normalize();
      if (spec.tracer) c.fx.tracer(at, to, spec.tracer);
      this.play('ricochet', at, 0.8, 0.08);
      const o = this.strikeOptions(spec.type ?? 'bullet', spec.source);
      o.force = spec.force ?? 0;
      o.severMult = spec.severMult ?? 1;
      o.load = spec.load;
      o.trick = 'bank';
      this.strike(target, to, this.vA.copy(dir).negate(), dir, undefined, undefined, dealt, o);
      at.copy(to);
      dealt *= 0.8;
      hopped = true;
    }
    if (hopped) st.from.copy(at);
    return hopped;
  }

  /** Shock Rounds: a bolt from the struck enemy to its nearest neighbours. */
  private arc(from: THREE.Vector3, first: EnemyInstance, damage: number, spec: ShotSpec): void {
    const c = this.ctx;
    const n = c.enemies.query(from, SHOCK.range, this.hopList) || 0;
    let struck = 0;
    for (let i = 0; i < n && struck < SHOCK.targets; i++) {
      const e = this.hopList[i]!;
      if (e === first || !e.alive) continue;
      struck++;
      const to = this.vE.copy(e.center);
      const dir = this.vF.subVectors(to, from).normalize();
      c.fx.arc(from, to, 0x88ddff);
      const o = this.strikeOptions('shock', spec.source);
      o.trick = 'arc';
      o.quiet = true;
      this.strike(e, to, this.vA.copy(dir).negate(), dir, undefined, undefined, damage, o);
    }
    if (struck > 0) this.play('lightning_arc', from, 0.7, 0.1);
  }

  private readonly decoyAt = { s: 0 };

  /** An enemy ray that struck a hologram decoy: the tracer ends on it and it takes the damage. */
  private shootDecoy(st: RayState, spec: ShotSpec, decoy: DecoyTarget, limit: number): void {
    st.end.copy(st.origin).addScaledVector(st.dir, limit * this.decoyAt.s);
    st.result.hitEnemy = true;
    if (spec.tracer) this.ctx.fx.tracer(st.from, st.end, spec.tracer);
    decoy.hurt(spec.damage, st.origin);
  }

  private enemyRay(st: RayState, spec: ShotSpec): void {
    const c = this.ctx;
    const r = st.result;
    const max = spec.maxDistance ?? MAX_RANGE;
    const wall = c.physics.raycast(st.origin, st.dir, max, CG.World);
    const limit = wall ? wall.distance : max;
    st.end.copy(st.origin).addScaledVector(st.dir, limit);

    // A Bulwark wall stops an enemy ray from its front: the tracer ends in the shield and the wall takes the damage.
    if (c.shields?.list.length && c.shields.clip(st.origin, st.end, spec.damage, this.vA)) {
      st.end.copy(this.vA);
      r.hitWorld = true;
      if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
      return;
    }
    // A hologram decoy draws the shot if it is the first thing on the line (core/targets.ts).
    const decoy = c.decoys?.count ? c.decoys.sweep(st.origin, st.end, this.decoyAt) : null;

    // A friend behind the hologram is not hit through it: the ray they could take ends where the hologram's does.
    const remoteEnd = decoy ? this.vD.copy(st.origin).addScaledVector(st.dir, limit * this.decoyAt.s) : st.end;
    const remoteHit = c.coop?.world?.enemyRay(st.origin, remoteEnd, spec.damage, spec.source, true, spec.tracer, spec.whizz, spec.armorPiercing);
    if (remoteHit) {
      st.end.copy(remoteHit);
      r.hitEnemy = true;
      if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
      return;
    }

    const player = c.player;
    if (player.alive) {
      const inVehicle = player.parked && player.interceptor !== null;
      const top = inVehicle ? this.vB.set(player.position.x, player.position.y + 2.6, player.position.z) : player.eye;
      const hitRadius = inVehicle ? 2.15 : PLAYER_RADIUS;
      const hit = closestSegmentPoints(st.origin, st.end, player.position, top);
      if (decoy && (hit.dist2 >= hitRadius * hitRadius || this.decoyAt.s <= hit.s)) {
        this.shootDecoy(st, spec, decoy, limit);
        return;
      }
      if (hit.dist2 < hitRadius * hitRadius) {
        st.end.copy(st.origin).addScaledVector(st.dir, limit * hit.s);
        r.hitEnemy = true;
        const guard = inVehicle ? 'none' : this.guard(st.dir, spec.damage, { armorPiercing: spec.armorPiercing });
        if (guard !== 'none') {
          // The katana's guard cuts the shot in front of the eyes: its tracer ends there, not at the body.
          const cut = this.guardCut(st.end, st.dir, this.cutAt);
          if (spec.tracer) c.fx.tracer(st.from, cut ?? st.end, spec.tracer);
          this.deflected(st.end, st.dir, spec.damage, guard, spec.shooter, st.origin);
          return;
        }
        if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
        player.takeDamage({ amount: spec.damage, from: st.origin, type: 'bullet', source: spec.source });
        return;
      }
      if (hit.dist2 < WHIZZ_RADIUS * WHIZZ_RADIUS && hit.s > 0.02 && hit.s < 0.98) {
        nearMiss(c, this.vA.copy(st.origin).addScaledVector(st.dir, limit * hit.s), spec.whizz);
      }
    }
    if (decoy) {
      this.shootDecoy(st, spec, decoy, limit);
      return;
    }
    if (spec.tracer) c.fx.tracer(st.from, st.end, spec.tracer);
    if (wall) {
      const material = bulletSurface(c, wall, st.dir, st.contact);
      if (material) c.fx.impact(st.contact, wall.normal, material, bulletScale(spec, spec.impactScale ?? 0.7));
      bulletImpact(c, wall, spec, 0.9, material);
      c.world.objects?.damageExplosive(wall.collider, spec.damage, spec.source, wall.point);
    }
  }

  /**
   * BLU-27 Napalm bomb detonation: lays an elongated carpet of persistent burning napalm patches
   * along the drop direction, showers fiery splashes, and ignites every enemy caught in the inferno.
   */
  napalmBurst(center: THREE.Vector3, velocity: THREE.Vector3, source: string, radius: number, cosmetic = false): void {
    const c = this.ctx;
    const fx = c.fx;
    const fxDir = this.vA.set(velocity.x, 0, velocity.z);
    if (fxDir.lengthSq() > 0.25) fxDir.normalize();
    else fxDir.set(0, 0, 1);
    const sideX = -fxDir.z;
    const sideZ = fxDir.x;

    const stripLen = Math.max(10, radius * 1.15);
    const stripWid = Math.max(4.5, radius * 0.48);
    const pt = this.vB;
    const puff = this.vC;
    const patches = 10;
    for (let i = 0; i < patches; i++) {
      const frac = i / (patches - 1);
      const along = (frac - 0.32) * stripLen * 1.45;
      const across = ((i % 2 === 0 ? 1 : -1) * (0.28 + (i % 3) * 0.24) + rand(-0.18, 0.18)) * stripWid;
      const px = center.x + fxDir.x * along + sideX * across;
      const pz = center.z + fxDir.z * along + sideZ * across;
      const navY = c.world?.nav?.groundHeight?.(px, center.y + 4, pz);
      const py = typeof navY === 'number' && Number.isFinite(navY) ? navY + 0.06 : center.y;
      pt.set(px, py, pz);
      const patch = this.flames.feed(pt, UP, source, cosmetic);
      patch.radius = Math.max(patch.radius, 3.6);
      fx.napalmSplash?.(pt, UP);
      puff.set(rand(-0.5, 0.5), 1, rand(-0.5, 0.5)).normalize();
      fx.flame?.(pt, puff, 6);
    }

    c.audio.play('flame_ignite', { position: center, volume: 0.96, pitch: 0.72 });
    c.audio.play('flame_splash', { position: center, volume: 0.9, pitch: 0.78 });

    if (!cosmetic) {
      c.world.objects?.fire?.spillFuel(center, UP, Math.min(5.0, radius * 0.45), 'napalm', 1.2);
      c.render.decals?.stampScorchFloor?.(center.x, center.y, center.z, Math.min(6.0, radius * 0.5), 0.9, false);
      const burnReach = Math.max(radius, 12);
      const n = c.enemies.query(center, burnReach, this.blastList) || 0;
      for (let i = 0; i < n; i++) {
        const e = this.blastList[i]!;
        if (e.alive) c.enemies.afflict(e, 'burn', 9, 'direct');
      }
    }
  }

  /** Asks the sword or raised riot shield whether it took the shot. */
  guard(incoming: THREE.Vector3, damage?: number, opts?: GuardOptions): GuardResult {
    const g = this.ctx.weapons as unknown as Partial<Guard>;
    return g.guard?.(incoming, damage, opts) ?? 'none';
  }

  /** Sweeps incoming enemy projectiles that would reach the player within `seconds` and parries them immediately. */
  parryLookahead(seconds: number, energy: boolean): number {
    return this.projectiles.parryLookahead(seconds, energy);
  }

  /**
   * Computes the katana guard's cut point for an incoming attack (`out`), plays the guard's FX, viewmodel snap,
   * sound and camera feel, and returns `out` (or `null` when the guard was not the katana, e.g. riot shield).
   * On a parry, feel (hit-stop, shake, chromatic flash, big sparks, and pitched perfect-parry sound) fires once
   * per click even when several shots are parried at once.
   */
  katanaDeflectVisual(
    point: THREE.Vector3,
    incoming: THREE.Vector3,
    guard: GuardResult,
    ricochet: boolean,
    out: THREE.Vector3,
  ): THREE.Vector3 | null {
    const c = this.ctx;
    const cut = this.guardCut(point, incoming, out);
    if (!cut) return null;
    const isParry = guard === 'parry';
    if (isParry) {
      const g = c.weapons as unknown as Partial<Guard>;
      const first = g.consumeParryFeedback ? g.consumeParryFeedback() : true;
      if (first) {
        this.show.deflect(cut, incoming, true, true);
        const v = toView(cut, c.player.eye, c.player.forward, this.cutView);
        if (c.viewmodel.deflect) c.viewmodel.deflect(v.x, v.y, v.z, true);
        else c.viewmodel.swing('block', 0.16);
        const pitch = rand(KATANA_PARRY.pitchMin, KATANA_PARRY.pitchMax);
        c.audio.play(KATANA_PARRY.sound, { pitch, pitchJitter: 0 });
        this.show.sound(KATANA_PARRY.sound, pitch, cut);
        this.feel.shake(0.03);
        this.feel.stop(HIT_STOP.parry, true);
        c.render.post.chromatic(0.25, 0.12);
      }
      return cut;
    }
    this.show.deflect(cut, incoming, false, ricochet);
    const v = toView(cut, c.player.eye, c.player.forward, this.cutView);
    if (c.viewmodel.deflect) c.viewmodel.deflect(v.x, v.y, v.z, false);
    else c.viewmodel.swing('block', 0.16);
    if (ricochet) this.play(KATANA_RICOCHET.ricochetSound, cut, KATANA_RICOCHET.ricochetVolume, 0.12);
    this.feel.shake(0.01);
    return cut;
  }

  /**
   * Another sword turned aside (docs/notes/duelists.md). Steel on steel throws pale sparks all fight long, off his plates, off a
   * block, off a wall: this is the one thing that is gold, big and rings, so that nobody has to ask whether it was a parry.
   */
  bladeTurned(point: THREE.Vector3, incoming: THREE.Vector3, out: THREE.Vector3): void {
    const c = this.ctx;
    const cut = this.guardCut(point, incoming, out) ?? out.copy(point);
    this.show.deflect(cut, incoming, true, true);
    this.bladeSnap(cut, true);
    const back = this.vA.copy(incoming).negate();
    c.fx.sparks(cut, back, 46, 0xffa820);
    c.fx.star?.(cut, 0.5, 0.06, 0xffa000, 2.2, 6);
    c.render.lights?.flash?.(cut, 0xffa030, 18, 9, 0.24);
    c.audio.play(KATANA_PARRY.sound, { pitch: 1, pitchJitter: 0, volume: 1 });
    this.show.sound(KATANA_PARRY.sound, 1, cut);
    c.render.post.chromatic(0.35, 0.2);
  }

  /** ...and one only held: a dull knock and a few cold sparks. */
  bladeHeld(point: THREE.Vector3, incoming: THREE.Vector3, out: THREE.Vector3): void {
    const c = this.ctx;
    const cut = this.guardCut(point, incoming, out) ?? out.copy(point);
    this.show.knock(cut, incoming);
    this.bladeSnap(cut, false);
  }

  private bladeSnap(cut: THREE.Vector3, parry: boolean): void {
    const c = this.ctx;
    const v = toView(cut, c.player.eye, c.player.forward, this.cutView);
    if (c.viewmodel.deflect) c.viewmodel.deflect(v.x, v.y, v.z, parry);
    else c.viewmodel.swing('block', 0.16);
  }

  /**
   * Katana guard: an active click-in-guard parry sends every shot straight back at the shooter that fired it
   * (`sword_parry`), falling back to the nearest live enemy in front within 40 m or the crosshair. An ordinary block
   * rolls 50/50 between slicing the bullet in half (sparks + halves, stops dead) and ricocheting it either at a live
   * enemy in sight or off in a random direction away from the player (`sword_ricochet`). Riot shield blocks stop dead.
   */
  deflected(
    point: THREE.Vector3,
    incoming: THREE.Vector3,
    damage: number,
    guard: GuardResult,
    shooter?: MissileTarget | null,
    fromOrigin?: THREE.Vector3 | null,
  ): void {
    const c = this.ctx;
    if (c.weapons?.current === 'sword' || c.weapons?.current === 'greatsword') {
      const isParry = guard === 'parry';
      const ricochet = !isParry && rollBlockRicochet();
      const cut = this.katanaDeflectVisual(point, incoming, guard, ricochet, this.cutAt)!;
      if (isParry) {
        resolveParryBulletAim(c, cut, c.player.forward, shooter, fromOrigin, this.resolveHead, this.parryDir);
        this.parryShot.damage = Math.max(damage, KATANA_PARRY.minDamage) * SWORD.windup.parryDamage;
        this.parryShot.tracerFrom = cut;
        const r = this.fireRay(cut, this.parryDir, this.parryShot);
        this.show.ricochet(cut, r.end);
        return;
      }
      if (!ricochet) return;
      resolveRicochetDirection(c, cut, c.player.forward, this.ricochetDir);
      this.ricochetShot.damage = Math.max(damage, KATANA_RICOCHET.minDamage);
      this.ricochetShot.tracerFrom = cut;
      const r = this.fireRay(cut, this.ricochetDir, this.ricochetShot);
      this.show.ricochet(cut, r.end);
      return;
    }

    if (c.weapons?.bayonetUp) {
      const cut = cutPoint(point, incoming, c.player.eye, c.player.forward, this.cutAt);
      this.show.deflect(cut, incoming, true, true);
      return;
    }

    // Riot shield (or non-katana guard): untouched.
    this.play('sword_deflect', undefined, 1, 0.08);
    c.fx.sparks(point, this.vA.copy(incoming).negate(), guard === 'parry' ? 24 : 10, 0xfff2cc);
    if (guard !== 'parry') {
      this.feel.shake(0.01);
      return;
    }
    this.feel.shake(0.03);
    this.feel.stop(HIT_STOP.parry, true);
    c.render.post.chromatic(0.25, 0.12);
    this.parryShot.damage = Math.max(damage, KATANA_PARRY.minDamage) * SWORD.windup.parryDamage;
    this.parryShot.tracerFrom = point;
    this.fireRay(c.player.eye, c.player.forward, this.parryShot);
  }

  /**
   * Where the katana/claymore guard cuts a shot on the line through `point` going `incoming`, written to `out`: null when what
   * took it was not a sword (the riot shield stops a shot where it is).
   */
  private guardCut(point: THREE.Vector3, incoming: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 | null {
    const c = this.ctx;
    if (c.weapons?.current !== 'sword' && c.weapons?.current !== 'greatsword' && !c.weapons?.bayonetUp) return null;
    return cutPoint(point, incoming, c.player.eye, c.player.forward, out);
  }

  enemyMuzzle(position: THREE.Vector3, dir: THREE.Vector3, kind: MuzzleKind, source?: THREE.Object3D): void {
    const c = this.ctx;
    c.fx.muzzleFlash(position, dir, kind, { source, world: true });
    // Co-op host: the flash on every screen (not sent for an attack the guests are playing themselves).
    c.coop?.world?.enemyFlash(position, dir, kind);
  }

  spawnProjectile(spec: ProjectileSpec): void {
    // Co-op host: an enemy's projectile flies as a copy on every screen. A flame is drawn by each screen's own copy of the attack.
    const netId = spec.team === 'enemy' && !spec.cosmetic ? this.ctx.coop?.world?.projectile(spec) ?? 0 : 0;
    // Co-op: a round of the player's own flies on the others' screens too, as a copy that hurts nothing (weapons/watch.ts).
    // It is given a number there, so the copies can be ended when this one goes off (Projectiles.explode).
    if (spec.team === 'player' && !spec.cosmetic) spec.tag = this.ctx.coop?.world?.launched(spec) ?? 0;
    if (spec.kind === 'flame') {
      this.flames.spawn(spec);
      return;
    }
    this.projectiles.spawn(spec, netId);
  }

  /** Co-op guest: a harmless copy of the host's enemy projectile `netId` (0: its end is never told). */
  spawnCopy(spec: ProjectileSpec, netId: number): void {
    this.projectiles.spawn(spec, netId);
  }

  /** Co-op guest: the host's projectile `netId` is gone, and its copy with it. */
  dropProjectileCopy(netId: number): void {
    this.projectiles.dropCopy(netId);
  }

  /** Co-op host: a guest shot the copy of enemy projectile `netId` out of the air, so the real one blows up. */
  detonateProjectile(netId: number): void {
    const p = this.projectiles.byNetId(netId);
    if (p && !p.cosmetic) this.projectiles.detonate(p);
  }

  /** Co-op host: a guest sent enemy grenade `netId` back on their screen (net/world/enemyFire.ts `projret`). Null when refused. */
  returnProjectile(netId: number, how: GrenadeReturn): { flash: boolean; thrower: number; position?: THREE.Vector3 } | null {
    return this.projectiles.returnedByGuest(netId, how);
  }

  /** Co-op guest: the host's word on this player's return of `netId` (`projok`). */
  returnVerdict(netId: number, ok: boolean): void {
    this.projectiles.returnVerdict(netId, ok);
  }

  // -------------------------------------------------------------------------------------------
  // Explosions
  // -------------------------------------------------------------------------------------------

  /** Whose blast is being worked out this moment, for whoever hears it through `physics.radialListeners`. */
  blasting: 'player' | 'enemy' | null = null;

  explode(position: THREE.Vector3, spec: ExplosionSpec): void {
    // A friend's shot drawn here (co-op): their own game's blast comes as its own event, drawn and heard once.
    if (this.watching > 0) return;
    // A blast that sets off another blast waits its turn: it keeps this one's scratch intact, and a
    // short ripple through a stack of barrels looks far better than one big pop.
    if (this.exploding) {
      // The map already showed its explosive going off, so its damage should not trail the flash.
      this.enqueueBlast(position, spec, spec.worldObject ? 0 : CHAIN_DELAY);
      return;
    }
    this.exploding = true;
    this.blasting = spec.team === 'enemy' ? 'enemy' : 'player';
    try {
      this.blast(position, spec);
    } finally {
      this.exploding = false;
      this.blasting = null;
    }
  }

  private enqueueBlast(position: THREE.Vector3, spec: ExplosionSpec, delay: number): void {
    if (this.queueLen >= MAX_QUEUED_BLASTS) return;
    const q = this.queue[this.queueLen++]!;
    q.at = this.ctx.time.elapsed + delay;
    q.owner = this.ctx.coop?.world?.crediting ?? null;
    q.position.copy(position);
    q.hasNormal = !!spec.normal;
    if (spec.normal) q.normal.copy(spec.normal);
    copyBlast(q.spec, spec);
  }

  private drainBlasts(): void {
    const now = this.ctx.time.elapsed;
    for (let i = 0; i < this.queueLen;) {
      const q = this.queue[i]!;
      if (q.at > now) {
        i++;
        continue;
      }
      const position = this.vA.copy(q.position);
      const hasNormal = q.hasNormal;
      const normal = this.vB.copy(q.normal);
      const spec = this.scratchChain;
      copyBlast(spec, q.spec);
      spec.normal = hasNormal ? normal : undefined;
      this.queueLen--;
      this.queue[i] = this.queue[this.queueLen]!;
      this.queue[this.queueLen] = q;
      const world = q.owner ? this.ctx.coop?.world : undefined;
      const before = world?.creditAs(q.owner);
      this.explode(position, spec);
      world?.creditAs(before ?? null);
    }
  }

  private readonly scratchChain: ExplosionSpec = { radius: 0, damage: 0, kind: 'rocket', source: '', team: 'player' };

  private blast(position: THREE.Vector3, spec: ExplosionSpec): void {
    const c = this.ctx;
    const def = EXPLOSIONS[spec.kind];
    const radius = spec.radius;
    const id = ++this.explosionSerial;
    const center = this.blastCenter.copy(position);

    if (spec.crash && !spec.cosmetic && !spec.playerOnly) this.crush(spec.crash, spec.source);
    if (spec.radius <= 0) return;
    if (!spec.worldObject) {
      const look = this.fxBlast;
      look.radius = radius;
      look.kind = spec.look ?? spec.kind;
      look.scale = spec.scale;
      look.normal = spec.normal;
      c.fx.explosion(center, look);
      for (let i = 0; i < def.sounds.length; i++) this.sound(def.sounds[i]!, center);
    }
    if (spec.cosmetic) {
      // Someone else's: bodies already on the floor are thrown and the view shakes, and that is all.
      if (!this.waves.start(center, spec, id, true)) c.physics.radialImpulse(center, radius * 1.35, def.impulse * radius);
      const far = c.player.parked ? Infinity : c.player.eye.distanceTo(center);
      const felt = clamp(1 - Math.max(0, far - radius) / def.shakeRange) ** 2;
      this.feel.shake((spec.shake ?? def.shake) * felt);
      if (def.fovPunch > 0 && felt > 0.05) c.camera.fovPunch(def.fovPunch * felt, 0.18);
      if (def.flash > 0 && felt > 0.2) c.render.post.flash(0xffcc88, def.flash * felt, 0.14);
      return;
    }
    // Co-op guest, a blast the host already counted (`playerOnly`): no enemy is hurt from here, or it would be hurt twice.
    // A blast whose wall travels strikes and throws each body as the wall reaches it (pressure.ts). The fireball, what it
    // does to the player and to the world are still of this frame.
    const waved = this.waves.start(center, spec, id, spec.playerOnly === true);
    const hit = spec.playerOnly || waved ? this.noHits : this.blastEnemies(center, spec, id);
    if (!spec.playerOnly) {
      if (c.enemies.vehicles) c.enemies.vehicles.blast(center, spec);
      else if (!spec.sparesWorld) c.progression?.driveables?.blastParked(center, spec);
    }
    if (!spec.playerOnly && !spec.sparesWorld && !spec.source.startsWith('ally_tiamat_')) {
      c.allies?.blastReceiver?.(center, radius, spec.damage, spec.source);
    }
    // After the damage, so a body this blast kills is thrown by it like any other, and not only the bodies already dead.
    if (!waved) c.physics.radialImpulse(center, radius * 1.35, def.impulse * radius);
    this.blastPlayer(center, spec);
    this.projectiles.caughtInBlast(center, radius);
    if ((!spec.worldObject || spec.crash) && !spec.playerOnly && !spec.sparesWorld) {
      if (this.salvo) this.breakage.push({ at: center.clone(), radius, damage: spec.damage, source: spec.wreck ?? spec.source });
      else c.world.objects?.damageExplosivesInRadius(center, radius, spec.damage, spec.wreck ?? spec.source);
    }
    if (!spec.playerOnly) {
      const incendiary = spec.kind === 'thermobaric'
        || spec.kind === 'hellfire'
        || spec.kind === 'hellfireBullet'
        || spec.kind === 'nuke'
        || spec.source.includes('napalm')
        || spec.source.includes('_wp');
      c.world.objects?.fire?.blastDisrupt(center, radius, incendiary);
      if (spec.kind === 'acid') {
        this.projectiles.acid.spawn(center, {
          radius: Math.max(2.4, radius * 0.72),
          duration: 5.5,
          source: spec.source || 'spitter',
          playerOwned: spec.team === 'player',
          cosmetic: spec.cosmetic,
        });
      }
      // The blast's lasting mark is the explosion recipe's crater (fx/recipes/craters.ts), not a char stamp here.
    }

    // A parked body feels nothing, and the player's eyes are up in a seat, not beside it.
    const eyeDist = c.player.parked ? Infinity : c.player.eye.distanceTo(center);
    const reach = clamp(1 - Math.max(0, eyeDist - radius) / def.shakeRange);
    const closeness = reach * reach;
    if (waved && eyeDist <= waveReach(spec.kind, radius)) {
      // The flash is light and is seen at once. The thump is air, and comes with the wall.
      this.feel.shake((spec.shake ?? def.shake) * closeness * WAVE_FLASH_SHAKE);
      this.waves.feelLater(id, eyeDist, closeness);
    } else {
      this.feel.shake((spec.shake ?? def.shake) * closeness);
      if (def.fovPunch > 0 && closeness > 0.05) c.camera.fovPunch(def.fovPunch * closeness, 0.18);
    }
    if (def.flash > 0 && closeness > 0.2) c.render.post.flash(0xffcc88, def.flash * closeness, 0.14);

    if (hit.count > 0) c.hud.hitMarker(hit.kills > 0 ? 'kill' : 'body');
    if (hit.kills > 0 && spec.team === 'player' && isThrowbackSource(spec.source)) {
      // ScoreKeeper pays the specific throw, kick, bat or trick shot once per victim.
      c.hud.callout?.('RETURN TO SENDER');
    }
    const near = closeness > 0.5 && def.fovPunch > 0 ? HIT_STOP.explosionNear : 0;
    const stop = Math.min(HIT_STOP.explosionMax, near + hit.kills * HIT_STOP.explosionKills);
    if (stop > 0 && spec.team === 'player' && !def.noKillStop) this.feel.stop(stop);
  }

  /** An aircraft's hull goes through what it struck, and whoever is under it is dead. */
  private crush(hit: CrashHit, source: string): void {
    if (!this.ctx.world.objects?.crash?.(hit, source)) return;
    const hull = this.hull;
    hull.source = source;
    hull.radius = hit.size === 'plane' ? 5.5 : 3.4;
    this.blastEnemies(hit.point, hull, ++this.explosionSerial);
  }

  private readonly hull: ExplosionSpec = { radius: 0, damage: 420, kind: 'rocket', source: '', team: 'player', ignoresCover: true };
  private readonly blastTally = { count: 0, kills: 0 };
  private readonly noHits = { count: 0, kills: 0 };
  private readonly fxBlast: ExplosionOptions = { radius: 0 };

  private blastEnemies(center: THREE.Vector3, spec: ExplosionSpec, id: number): { count: number; kills: number } {
    const c = this.ctx;
    const tally = this.blastTally;
    tally.count = tally.kills = 0;
    const list = this.blastList;
    const n = c.enemies.query(center, spec.radius + 1.5, list) || 0;
    for (let i = 0; i < n; i++) {
      const e = list[i]!;
      if (e.alive) this.blastOne(e, center, spec, id, tally, Infinity);
    }
    return tally;
  }

  /**
   * What a blast does to one body. `front`: only what lies within this many metres is touched yet (a travelling wave,
   * pressure.ts). True once the blast is done with the body: struck, or spared for good by the cover it stood behind.
   */
  private blastOne(e: EnemyInstance, center: THREE.Vector3, spec: ExplosionSpec, id: number, tally: WaveTally, front: number): boolean {
    const c = this.ctx;
    const def = EXPLOSIONS[spec.kind];
    const radius = spec.radius;
    const foot = this.vD;
    const head = this.vE;
    const dir = this.vF;
    // Measured to the nearest part of the body, not the feet. The first game's feet test meant a
    // blast at chest height did less than one on the floor.
    foot.copy(e.position);
    head.copy(e.position);
    head.y += e.char.rig.height;
    const near = closestOnSegment(center, foot, head, dir);
    const dist = near.distanceTo(center);
    if (dist > radius || dist > front) return false;
    // The direct hit, its splash and the delayed wreck blast are one event for a bailing passenger.
    if (e.bailout && c.time.elapsed < e.bailout.until
      && (spec.source === e.bailout.source || spec.source === 'vehicle_blast')) return true;
    if (!def.ignoresCover && !spec.ignoresCover && !this.canReach(center, e)) return true;

    // Demolitions: the player's own blasts hurt more (not a map barrel's, not a friend's copy). The weapon's damage
    // modifier is already in `spec.damage`, so the bonus only fills what is left under the 6x cap.
    const wm = c.weapons?.modifiers;
    const playerBlast = wm && spec.team === 'player' && !spec.worldObject && !spec.cosmetic && (wm.blastDamage ?? 1) > 1
      ? Math.min(wm.blastDamage!, Math.max(1, CAPS.damage / Math.max(wm.damage, 1)))
      : 1;
    const falloff = 1 - (dist / radius) * (1 - def.edgeDamage);
    let amount = spec.instakill ? 99999 : spec.damage * falloff * playerBlast;
    if (spec.team === 'enemy') amount *= def.friendlyFire;
    const charge = SHAPED_CHARGE[spec.kind];
    if (charge && !spec.highExplosive && e.armor > 0) amount = Math.min(amount, charge.most) * charge.splash;

    dir.subVectors(e.center, center);
    dir.y += 0.6;
    dir.normalize();
    const o = this.strikeOptions('explosive', spec.source);
    o.force = TUNING.blastForce * def.impulse * radius * falloff;
    o.severMult = spec.team === 'player' && c.weapons.modifiers.alwaysSever ? 1000 : 1.5;
    o.reach = dist / radius;
    o.blastKind = spec.kind;
    o.vaporize = spec.vaporize === true;
    o.explosionId = id;
    o.throwTag = spec.throwTag;
    o.trick = spec.trick;
    if (spec.thrower === e.uid) {
      if (spec.trick === 'throwBack') o.trick = 'signedFor';
      else if (spec.trick === 'punt') o.trick = 'puntReturn';
      else if (spec.trick === 'bat') o.trick = 'batReturn';
      else if (!spec.trick && spec.team === 'enemy') o.trick = 'ownGoal';
    }
    if (spec.kind === 'lanceCombo' || spec.kind === 'lanceComboSticky' || spec.kind === 'lanceComboArc' || spec.kind === 'lanceComboImplosion') {
      o.trick = spec.kind;
    }
    o.quiet = true;
    const res = this.strike(e, e.center, UP, dir, undefined, undefined, amount, o);
    // A co-op guest's blast on a body its own contact already killed: in single player that body was gone by now.
    if (res.doomed) return true;
    tally.count++;
    if (res.blocked) return true;
    if (e.machine) c.fx.sparks(e.center, dir, 24);
    else c.fx.bloodHit(e.center, dir, 0.8);
    if (toldKill(res)) {
      tally.kills++;
      if (Math.random() < 0.5) this.play('enemy_explode', e.center);
    } else {
      this.play(e.machine ? 'machine_hit' : 'enemy_hit', e.center, 0.8, 0.05);
    }
    return true;
  }

  /** The waves in flight take their step. Whatever a step sets off waits its turn, as inside any blast. */
  private stepWaves(dt: number): void {
    if (this.waves.active === 0) return;
    const was = this.exploding;
    this.exploding = true;
    try {
      this.waves.update(dt);
    } finally {
      this.exploding = was;
    }
  }

  /**
   * Co-op: another player's blast of a kind whose wall travels (`boom`, net/world/booms.ts). What lies loose here is thrown
   * as the wall passes; nothing is hurt. False when the kind has no wave: the caller throws it all at once.
   */
  pressureWave(center: THREE.Vector3, kind: ExplosionKind, radius: number): boolean {
    const spec = this.waveSpec;
    spec.kind = kind;
    spec.radius = radius;
    return this.waves.start(center, spec, ++this.explosionSerial, true);
  }

  private readonly waveSpec: ExplosionSpec = { radius: 0, damage: 0, kind: 'rocket', source: '', team: 'player' };

  waveStrike(e: EnemyInstance, dir: THREE.Vector3, amount: number, force: number, kind: ExplosionKind, reach: number, id: number, source: string): DamageResult {
    if (this.watching > 0) return NO_DAMAGE;
    const c = this.ctx;
    const o = this.strikeOptions('explosive', source);
    o.force = force;
    o.severMult = c.weapons.modifiers.alwaysSever ? 1000 : 1.5;
    o.reach = reach;
    o.blastKind = kind;
    o.explosionId = id;
    o.quiet = true;
    const res = this.strike(e, e.center, UP, dir, undefined, undefined, amount, o);
    if (res.doomed || res.blocked || res === NO_DAMAGE) return res;
    if (e.machine) c.fx.sparks(e.center, dir, 16);
    else c.fx.bloodHit(e.center, dir, 0.8);
    return res;
  }

  blastId(): number {
    return ++this.explosionSerial;
  }

  /** Line of sight from a blast to either end of a body, so a sliver of cover does not save a target. */
  private canReach(center: THREE.Vector3, e: EnemyInstance): boolean {
    const to = this.vA.copy(e.center);
    const dir = this.vB.subVectors(to, center);
    let dist = dir.length();
    if (dist < 0.05) return true;
    dir.divideScalar(dist);
    if (!this.blockedByWorld(center, dir, dist)) return true;
    to.copy(e.position);
    to.y += 0.3;
    dir.subVectors(to, center);
    dist = dir.length();
    if (dist < 0.05) return true;
    dir.divideScalar(dist);
    return !this.blockedByWorld(center, dir, dist);
  }

  private blastPlayer(center: THREE.Vector3, spec: ExplosionSpec): void {
    const c = this.ctx;
    c.coop?.world?.blast(center, spec);
    // An enemy blast hurts a hologram decoy in its radius too (the player's own never does).
    if (spec.team === 'enemy' && c.decoys?.count) c.decoys.blast(center, spec.radius, spec.damage);
    const player = spec.remoteSelf ? c.coop?.world?.blastOwner(spec.remoteSelf) : c.player;
    if (!player?.alive) return;
    const def = EXPLOSIONS[spec.kind];
    const near = closestOnSegment(center, player.position, player.eye, this.vD);
    const dist = near.distanceTo(center);
    const radius = spec.radius;
    if (dist > radius) return;
    const dir = this.vB.subVectors(near, center);
    if (dist > 0.05) {
      dir.divideScalar(dist);
      if (!def.ignoresCover && this.blockedByWorld(center, dir, dist)) return;
    } else {
      dir.set(0, 1, 0);
    }

    const falloff = 1 - (dist / radius) * (1 - def.edgeDamage);
    // The cap is a mercy for the player's own blasts. An enemy rocket hits as hard as its spec says.
    const own = spec.team === 'player';
    const selfDmgScale = own ? ((player as { selfBlastDamageScale?: number }).selfBlastDamageScale ?? 1) : 1;
    const selfPushScale = own ? ((player as { selfBlastPushScale?: number }).selfBlastPushScale ?? 1) : 1;
    const fraction = own ? (spec.selfDamage ?? def.selfDamage) * selfDmgScale : 1;
    const raw = spec.damage * falloff * fraction;
    const amount = own ? Math.min(raw, def.selfCap) : raw;
    // A Bulwark wall between an enemy blast and the player takes it all: no damage, no shove (core/targets.ts).
    if (!own && amount > 0 && c.shields?.list.length && c.shields.clip(center, near, amount, this.vE)) return;
    if (amount > 0) player.takeDamage({ amount, from: center, type: 'explosive', source: spec.source });

    const push = (spec.playerPush ?? def.playerPush) * selfPushScale * (1 - (dist / radius) * (def.pushFall ?? 0.65));
    if (push < 0.5) return;
    // Biased upward: a blast at your feet is a jump, and a blast in a wall still lifts you off the floor.
    dir.y += 0.45;
    dir.normalize();
    const v = this.vE.copy(dir).multiplyScalar(push);
    v.y += Math.max(player.velocity.y, 0);
    player.launch(v);
  }

  interceptEnemyProjectiles(
    center: THREE.Vector3,
    radius: number,
    max: number,
    onIntercept?: (at: THREE.Vector3) => void,
  ): number {
    return this.projectiles.interceptEnemyProjectiles(center, radius, max, onIntercept);
  }

  hasIncomingEnemyMissile(center: THREE.Vector3, radius: number): boolean {
    return this.projectiles.hasIncomingEnemyMissile(center, radius);
  }

  listIncomingGrenades(center: THREE.Vector3, maxDist: number, out: IncomingGrenade[]): number {
    return this.projectiles.listIncomingGrenades(center, maxDist, out);
  }

  listPlayerGrenades(out: readonly { position: THREE.Vector3; fuse: number; speed: number }[]): number {
    return this.projectiles.listPlayerGrenades(out);
  }

  takePlayerGrenade(at: THREE.Vector3, reach: number): number {
    return this.projectiles.takePlayerGrenade(at, reach);
  }

  /** Co-op: a frag the host says an enemy has picked up (net/world/elite.ts `efrag`). */
  dropGrenade(tag: number, own: boolean): boolean {
    return this.projectiles.dropGrenade(tag, own);
  }

  throwBackGrenade(
    eye: THREE.Vector3,
    forward: THREE.Vector3,
    playerVel: THREE.Vector3,
    damageMult = 1,
  ): ThrowbackResult | null {
    return this.projectiles.throwBackGrenade(eye, forward, playerVel, damageMult);
  }

  batGrenade(
    eye: THREE.Vector3,
    forward: THREE.Vector3,
    reach?: number,
    speed?: number,
    includeOwn?: boolean,
    how?: GrenadeReturn,
  ): THREE.Vector3 | null {
    return this.projectiles.batGrenade(eye, forward, reach, speed, includeOwn, how);
  }

  puntEnemyGrenades(
    center: THREE.Vector3,
    radius: number,
    awayFrom: THREE.Vector3,
    speed?: number,
  ): number {
    return this.projectiles.puntEnemyGrenades(center, radius, awayFrom, speed);
  }
}

/** True for a body the round that owns `list` has already struck. */
function wasStruck(list: StruckList, enemy: EnemyInstance): boolean {
  for (let i = 0; i < list.count; i++) if (list.enemies[i] === enemy) return true;
  return false;
}

/** Damage a round keeps at `distance`, by its falloff: all of it to `from`, `floor` of it from `to` on. */
export function rangeFalloff(f: NonNullable<ShotSpec['falloff']>, distance: number): number {
  if (distance <= f.from) return 1;
  if (distance >= f.to) return f.floor;
  return 1 - (1 - f.floor) * ((distance - f.from) / (f.to - f.from));
}

/** The puff on the far side of a wall, by what the wall is made of. */
const EXIT_DUST: Record<SurfaceKind, number> = {
  concrete: 0xb8b0a4, metal: 0x8a8d92, grate: 0x8a8d92, dirt: 0x8a7458, glass: 0xd8e4ea, flesh: 0x7a1010, armor: 0x8a8d92,
  energy: 0x88ddff, lava: 0xff7733,
};

/** Size of the red mist a fatal headshot leaves: a puff over the wound, not a burst. */
const HEADSHOT_MIST = 2.2;
/** Minimum seconds between single-take `blood_spritz` accents on live flesh hits. */
const BLOOD_SPRITZ_GAP = 3.2;
/** Minimum seconds between single-take `flesh_bullet_hard` accents on heavy flesh hits. */
const HARD_FLESH_GAP = 1.1;
const NO_DAMAGE: DamageResult = { dealt: 0, killed: false, headshot: false, severed: [], blocked: false };

