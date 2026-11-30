/**
 * Vat Bloater (`bloater`) AI: Slow Corridor Blocker with 4 Tracked Skitter Brood Cysts
 * (`cyst1..4`), Belly Slam, and Signature Counterplay:
 * - Sloppy torso/abdomen kill -> `popWindup` (0.5 s) -> pops intact cysts (`popped`),
 *   spawning up to 4 live Skitters at the cyst sockets + a toxic mist cloud.
 * - Clean headshot, fire (The Kiln), or heavy gib kill -> cooks all intact cysts (`cooked`),
 *   spawning ZERO Skitters and playing `deathClean` (1.2 s).
 *
 * Reference: `docs/notes/sump-models.md` §3.4, `src/campaign/sump/ids.ts`.
 */
import * as THREE from 'three';
import type { MoveStyle } from '../../../characters/animation/styles';
import { HumanoidBone, type GoreRegion, type Vec3Tuple } from '../../../characters/rig';
import type { DamageType } from '../../../core/contracts';
import { SUMP_NEW_ENEMIES, SUMP_WEAKSPOTS } from '../ids';

export const BLOATER_ID = SUMP_NEW_ENEMIES.bloater;
export const BLOATER_WEAKSPOT_KEY = SUMP_WEAKSPOTS.bloaterCysts;

/** Stage 1 stand-in archetype & proportions from `sump-models.md` §1 & §3.4. */
export const BLOATER_STANDIN = {
  archetype: 'brute',
  proportions: { scale: 1.05, bulk: 1.5, reach: 0.9, girth: 2.3 },
} as const;

/** HumanoidAnimator movement style row from `sump-models.md` §3.4. */
export const BLOATER_STYLE: MoveStyle = {
  hunch: 0.12,
  gazeLift: 0.8,
  crouch: 0.95,
  stance: 1.7,
  armsOut: 0.9,
  cadence: 0.6,
  bounce: 1.5,
  twitch: 0.25,
  armLift: 0.25,
};

export type BloaterCystId = 'cyst1' | 'cyst2' | 'cyst3' | 'cyst4';
export type BloaterCystState = 'whole' | 'popped' | 'cooked';

export interface BloaterCystSocketSpec {
  readonly id: BloaterCystId;
  readonly index: 0 | 1 | 2 | 3;
  readonly bone: number;
  /** Offset in bone space from `sump-models.md` §3.4. */
  readonly offset: Vec3Tuple;
  /** Approximate offset from floor root in standing bind pose for world spawn positions. */
  readonly rootOffset: Vec3Tuple;
  readonly radius: number;
}

/** Four brood cyst sockets from `sump-models.md` §3.4. */
export const BLOATER_CYST_SPECS: readonly [
  BloaterCystSocketSpec,
  BloaterCystSocketSpec,
  BloaterCystSocketSpec,
  BloaterCystSocketSpec,
] = [
  {
    id: 'cyst1',
    index: 0,
    bone: HumanoidBone.chest,
    offset: [-0.30, -0.10, 0.42],
    rootOffset: [-0.30, 1.21, 0.42],
    radius: 0.20,
  },
  {
    id: 'cyst2',
    index: 1,
    bone: HumanoidBone.spine,
    offset: [0.33, 0.05, 0.50],
    rootOffset: [0.33, 1.18, 0.50],
    radius: 0.20,
  },
  {
    id: 'cyst3',
    index: 2,
    bone: HumanoidBone.hips,
    offset: [-0.10, 0.02, 0.52],
    rootOffset: [-0.10, 1.04, 0.52],
    radius: 0.17,
  },
  {
    id: 'cyst4',
    index: 3,
    bone: HumanoidBone.hips,
    offset: [0.40, -0.12, 0.40],
    rootOffset: [0.40, 0.90, 0.40],
    radius: 0.13,
  },
] as const;

export const BLOATER_MIST_SOCKET = {
  name: 'mist',
  bone: HumanoidBone.spine,
  offset: [0, 0.1, 0] as Vec3Tuple,
  rootOffset: [0, 1.22, 0] as Vec3Tuple,
} as const;

export const BLOATER_TIMING = {
  bellySlam: {
    duration: 1.4,
    rearBackEnd: 0.7,
    hitMark: 0.9,
    pushUpDuration: 0.5,
  },
  popWindup: {
    duration: 0.5,
    popMark: 0.5,
  },
  deathClean: {
    duration: 1.2,
  },
} as const;

export const BLOATER_STATS = {
  hp: 340,
  speed: 2.1,
  height: 1.95,
  radius: 0.85,
  contactRadius: 0.7,
  mass: 0.95,
  staggerScale: 0.4,
  bellySlamReach: 2.5,
  bellySlamDamage: 28,
  bellySlamCooldown: 2.2,
  toxicMistRadius: 4.5,
  toxicMistDps: 12,
  toxicMistDuration: 7.0,
  /** Heavy explosive/overkill threshold that gibs the Bloater and cooks cysts. */
  heavyGibDamageThreshold: 140,
  heavyGibForceThreshold: 110,
  /** Sustained burn duration (seconds) that cooks all intact cysts even before death. */
  burnCookSeconds: 1.8,
} as const;

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface BloaterCystRuntime {
  readonly id: BloaterCystId;
  readonly index: 0 | 1 | 2 | 3;
  readonly spec: BloaterCystSocketSpec;
  state: BloaterCystState;
  /** 0..1 live Skitter twitch intensity inside the amber dome. */
  twitch: number;
}

export interface SkitterSpawnRequest {
  readonly enemyId: 'skitter';
  readonly cystId: BloaterCystId;
  readonly cystIndex: 0 | 1 | 2 | 3;
  readonly position: THREE.Vector3;
  readonly launchVelocity: THREE.Vector3;
}

export interface ToxicMistCloud {
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly dps: number;
  readonly maxDuration: number;
  remaining: number;
}

export type BloaterKillMethod = 'headshot' | 'fire' | 'heavy_gib' | 'torso_sloppy';

export type BloaterState = 'idle' | 'advance' | 'bellySlam' | 'popWindup' | 'deathClean' | 'dead';
export type BloaterAnimName = 'idle' | 'move' | 'bellySlam' | 'popWindup' | 'deathClean' | 'stagger' | 'roar';

export interface BloaterHitInput {
  readonly amount: number;
  readonly type?: DamageType;
  readonly region?: GoreRegion;
  readonly bone?: number;
  readonly weakspotKey?: string;
  readonly source?: string;
  readonly gib?: boolean;
  readonly vaporize?: boolean;
  readonly force?: number;
  readonly point?: Vec3Like;
}

export interface BloaterPopEvent {
  readonly skitters: readonly SkitterSpawnRequest[];
  readonly mistCloud: ToxicMistCloud;
  readonly poppedCystIds: readonly BloaterCystId[];
}

export interface BloaterDamageResult {
  readonly dealt: number;
  readonly killed: boolean;
  readonly killMethod: BloaterKillMethod | null;
  readonly cystsCooked: boolean;
  readonly popWindupStarted: boolean;
  /** Populated immediately as empty on clean kills; sloppy kills populate after `popWindup` (0.5 s). */
  readonly skittersSpawnedImmediately: readonly SkitterSpawnRequest[];
}

export interface BloaterTickInput {
  readonly dt: number;
  readonly targetPos: Vec3Like;
}

export interface BloaterTickOutput {
  readonly state: BloaterState;
  readonly anim: BloaterAnimName;
  readonly moveVelocity: THREE.Vector3;
  readonly desiredYaw: number;
  readonly bellySlamDamageDealt: number;
  /** 0..1 belly split seam blend (ramps at <= 50% HP). */
  readonly bellySplit: number;
  /** 0..1 pop swell blend during `popWindup`. */
  readonly popSwell: number;
  /** Per-cyst twitch amounts `0..1` for `cystTwitch(i, amount)` visual hooks. */
  readonly cystTwitches: readonly [number, number, number, number];
  /** Non-null on the exact tick `popWindup` reaches its `pop` mark (0.5 s). */
  readonly popEvent: BloaterPopEvent | null;
}

export interface BloaterOptions {
  readonly position?: Vec3Like;
  readonly yaw?: number;
  readonly hp?: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Classifies whether a lethal hit cleanly cooks cysts (`headshot`, `fire`, `heavy_gib`) or causes a sloppy pop (`torso_sloppy`). */
export function classifyBloaterKill(hit: BloaterHitInput, isBurning: boolean): BloaterKillMethod {
  // 1. Fire (The Kiln / flamer / active burning) cooks all cysts cleanly.
  const src = (hit.source ?? '').toLowerCase();
  if (
    hit.type === 'fire' ||
    src === 'kiln' ||
    src === 'the_kiln' ||
    src === 'flamer' ||
    src === 'fire' ||
    isBurning
  ) {
    return 'fire';
  }

  // 2. Heavy gib / vaporize / crush / massive explosive overkill cooks all cysts cleanly.
  if (
    hit.gib === true ||
    hit.vaporize === true ||
    hit.type === 'crush' ||
    (hit.type === 'explosive' &&
      (hit.amount >= BLOATER_STATS.heavyGibDamageThreshold ||
        (hit.force ?? 0) >= BLOATER_STATS.heavyGibForceThreshold))
  ) {
    return 'heavy_gib';
  }

  // 3. Clean headshot cooks all cysts cleanly.
  if (
    hit.region === 'head' ||
    hit.bone === HumanoidBone.head ||
    hit.bone === HumanoidBone.neck
  ) {
    return 'headshot';
  }

  // 4. Everything else (especially torso `chest` / `abdomen` / `cysts`) is a sloppy pop!
  return 'torso_sloppy';
}

export class VatBloaterAI {
  readonly id = BLOATER_ID;
  readonly weakspotKey = BLOATER_WEAKSPOT_KEY;
  readonly position: THREE.Vector3;
  yaw: number;

  readonly maxHp: number;
  hp: number;

  state: BloaterState = 'idle';
  anim: BloaterAnimName = 'idle';
  killMethod: BloaterKillMethod | null = null;

  /** Four tracked brood cysts (`cyst1..4`). */
  readonly cysts: readonly [
    BloaterCystRuntime,
    BloaterCystRuntime,
    BloaterCystRuntime,
    BloaterCystRuntime,
  ];

  burning = false;
  burnRemaining = 0;
  fireExposure = 0;
  bellySplit = 0;
  popSwell = 0;

  activeMistCloud: ToxicMistCloud | null = null;
  lastPopEvent: BloaterPopEvent | null = null;

  private stateTime = 0;
  private slamCooldown = 0;
  private slamHitFired = false;
  private popped = false;

  constructor(options: BloaterOptions = {}) {
    this.position = new THREE.Vector3(
      options.position?.x ?? 0,
      options.position?.y ?? 0,
      options.position?.z ?? 0,
    );
    this.yaw = options.yaw ?? 0;
    this.maxHp = options.hp ?? BLOATER_STATS.hp;
    this.hp = this.maxHp;

    this.cysts = [
      { id: 'cyst1', index: 0, spec: BLOATER_CYST_SPECS[0], state: 'whole', twitch: 0.2 },
      { id: 'cyst2', index: 1, spec: BLOATER_CYST_SPECS[1], state: 'whole', twitch: 0.2 },
      { id: 'cyst3', index: 2, spec: BLOATER_CYST_SPECS[2], state: 'whole', twitch: 0.2 },
      { id: 'cyst4', index: 3, spec: BLOATER_CYST_SPECS[3], state: 'whole', twitch: 0.2 },
    ];
  }

  get alive(): boolean {
    return this.hp > 0 && this.state !== 'popWindup' && this.state !== 'deathClean' && this.state !== 'dead';
  }

  /** `sump-models.md` §3.4: spine and thighs cannot be cut (it pops instead of splitting in half). */
  canSeverBone(bone: number): boolean {
    return (
      bone !== HumanoidBone.spine &&
      bone !== HumanoidBone.thighL &&
      bone !== HumanoidBone.thighR
    );
  }

  /** World position of brood cyst `i` (`0..3`). */
  getCystWorldPosition(index: 0 | 1 | 2 | 3): THREE.Vector3 {
    return this.localToWorld(this.cysts[index].spec.rootOffset);
  }

  /** World position of the `mist` socket on the spine. */
  getMistWorldPosition(): THREE.Vector3 {
    return this.localToWorld(BLOATER_MIST_SOCKET.rootOffset);
  }

  private localToWorld(local: Vec3Tuple): THREE.Vector3 {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    return new THREE.Vector3(
      this.position.x + local[0] * c + local[2] * s,
      this.position.y + local[1],
      this.position.z - local[0] * s + local[2] * c,
    );
  }

  /** Counts cysts currently in a given state (`'whole' | 'popped' | 'cooked'`). */
  countCysts(state: BloaterCystState): number {
    let n = 0;
    for (const c of this.cysts) {
      if (c.state === state) n++;
    }
    return n;
  }

  /** Ignites the Bloater (e.g. from The Kiln); sustained burn cooks all intact cysts. */
  ignite(durationSeconds = 3.5): void {
    this.burning = true;
    this.burnRemaining = Math.max(this.burnRemaining, durationSeconds);
  }

  /** Cooks all currently `'whole'` cysts (e.g., clean kill or Kiln burn). */
  cookAllIntactCysts(): number {
    let cooked = 0;
    for (const c of this.cysts) {
      if (c.state === 'whole') {
        c.state = 'cooked';
        c.twitch = 0;
        cooked++;
      }
    }
    return cooked;
  }

  /**
   * Immediately executes the brood-cyst pop: every `'whole'` cyst becomes `'popped'`,
   * spawning 1 live `'skitter'` per popped cyst at its world socket + the toxic mist cloud.
   */
  resolvePopNow(): BloaterPopEvent {
    this.popped = true;
    this.state = 'dead';
    this.popSwell = 1;

    const skitters: SkitterSpawnRequest[] = [];
    const poppedCystIds: BloaterCystId[] = [];
    const center = this.getMistWorldPosition();

    for (const c of this.cysts) {
      if (c.state !== 'whole') continue;
      c.state = 'popped';
      c.twitch = 0;
      poppedCystIds.push(c.id);

      const pos = this.getCystWorldPosition(c.index);
      const out = pos.clone().sub(center);
      out.y = 0;
      if (out.lengthSq() < 1e-4) out.set(0, 0, 1);
      out.normalize().multiplyScalar(2.6);
      out.y = 1.8;

      skitters.push({
        enemyId: 'skitter',
        cystId: c.id,
        cystIndex: c.index,
        position: pos,
        launchVelocity: out,
      });
    }

    const mistCloud: ToxicMistCloud = {
      position: center,
      radius: BLOATER_STATS.toxicMistRadius,
      dps: BLOATER_STATS.toxicMistDps,
      maxDuration: BLOATER_STATS.toxicMistDuration,
      remaining: BLOATER_STATS.toxicMistDuration,
    };
    this.activeMistCloud = mistCloud;

    const event: BloaterPopEvent = { skitters, mistCloud, poppedCystIds };
    this.lastPopEvent = event;
    return event;
  }

  /** Computes toxic mist cloud damage for an actor at `point`. */
  sampleMistDamage(point: Vec3Like, dt: number): number {
    if (!this.activeMistCloud || this.activeMistCloud.remaining <= 0 || dt <= 0) return 0;
    const m = this.activeMistCloud;
    const dist = Math.hypot(
      point.x - m.position.x,
      point.y - m.position.y,
      point.z - m.position.z,
    );
    return dist <= m.radius ? m.dps * dt : 0;
  }

  /**
   * Applies damage to the Vat Bloater and enforces the signature counterplay on lethal hits:
   * - Headshot / Fire (Kiln) / Heavy Gib -> cooks all cysts (`cooked`), 0 Skitters, `deathClean`.
   * - Sloppy torso/abdomen kill -> starts `popWindup` (0.5 s) -> pops intact cysts (`popped`),
   *   spawning up to 4 live Skitters + toxic mist cloud.
   */
  applyDamage(hit: BloaterHitInput): BloaterDamageResult {
    if (!this.alive || hit.amount <= 0) {
      return {
        dealt: 0,
        killed: false,
        killMethod: null,
        cystsCooked: false,
        popWindupStarted: false,
        skittersSpawnedImmediately: [],
      };
    }

    const src = (hit.source ?? '').toLowerCase();
    if (hit.type === 'fire' || src === 'kiln' || src === 'the_kiln' || src === 'flamer') {
      this.ignite(3.5);
    }

    const regionMult = hit.region === 'head' ? 2.2 : 1.0;
    const dealt = hit.amount * regionMult;
    this.hp = Math.max(0, this.hp - dealt);

    // At half health the belly skin splits along baked seams (`split` 0..1).
    if (this.hp <= this.maxHp * 0.5) {
      this.bellySplit = clamp01(1 - this.hp / (this.maxHp * 0.5));
    }

    if (this.hp <= 0) {
      const method = classifyBloaterKill(hit, this.burning);
      this.killMethod = method;
      this.stateTime = 0;

      if (method === 'headshot' || method === 'fire' || method === 'heavy_gib') {
        this.cookAllIntactCysts();
        this.state = 'deathClean';
        this.anim = 'deathClean';
        this.popSwell = 0;
        return {
          dealt,
          killed: true,
          killMethod: method,
          cystsCooked: true,
          popWindupStarted: false,
          skittersSpawnedImmediately: [],
        };
      }

      // Sloppy torso/abdomen kill -> enter `popWindup` (0.5 s) if any whole cysts remain, else die cleanly.
      if (this.countCysts('whole') > 0) {
        this.state = 'popWindup';
        this.anim = 'popWindup';
        this.popSwell = 0;
        this.popped = false;
        return {
          dealt,
          killed: true,
          killMethod: method,
          cystsCooked: false,
          popWindupStarted: true,
          skittersSpawnedImmediately: [],
        };
      }

      // All cysts were already cooked earlier (e.g. prolonged Kiln burn before torso finish).
      this.state = 'deathClean';
      this.anim = 'deathClean';
      return {
        dealt,
        killed: true,
        killMethod: method,
        cystsCooked: true,
        popWindupStarted: false,
        skittersSpawnedImmediately: [],
      };
    }

    return {
      dealt,
      killed: false,
      killMethod: null,
      cystsCooked: false,
      popWindupStarted: false,
      skittersSpawnedImmediately: [],
    };
  }

  /** Explicitly starts a `bellySlam` (1.4 s, mark `hit` at 0.9 s). */
  startBellySlam(): boolean {
    if (!this.alive) return false;
    this.state = 'bellySlam';
    this.anim = 'bellySlam';
    this.stateTime = 0;
    this.slamHitFired = false;
    return true;
  }

  update(input: BloaterTickInput): BloaterTickOutput {
    const { dt, targetPos } = input;
    this.slamCooldown = Math.max(0, this.slamCooldown - dt);

    // Tick active toxic mist cloud lifetime.
    if (this.activeMistCloud && this.activeMistCloud.remaining > 0) {
      this.activeMistCloud.remaining = Math.max(0, this.activeMistCloud.remaining - dt);
    }

    // Tick ongoing fire exposure (sustained Kiln burn cooks cysts even while alive).
    if (this.burning && this.alive) {
      this.burnRemaining = Math.max(0, this.burnRemaining - dt);
      this.fireExposure += dt;
      if (this.fireExposure >= BLOATER_STATS.burnCookSeconds) {
        this.cookAllIntactCysts();
      }
      if (this.burnRemaining <= 0) {
        this.burning = false;
      }
    }

    const dx = targetPos.x - this.position.x;
    const dz = targetPos.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const desiredYaw = dist > 1e-4 ? Math.atan2(dx, dz) : this.yaw;

    // Update live Skitter twitch inside each intact cyst (harder as Bloater gets closer).
    const proximity = clamp01(1 - (dist - 2) / 14);
    for (const c of this.cysts) {
      c.twitch = c.state === 'whole' ? 0.2 + 0.8 * proximity : 0;
    }

    const moveVelocity = new THREE.Vector3();
    let bellySlamDamageDealt = 0;
    let popEvent: BloaterPopEvent | null = null;

    // `popWindup` (0.5 s): clutches belly, swells 0..1, then pops at 0.5 s spawning Skitters + mist!
    if (this.state === 'popWindup') {
      this.stateTime += dt;
      this.popSwell = clamp01(this.stateTime / BLOATER_TIMING.popWindup.duration);
      if (!this.popped && this.stateTime >= BLOATER_TIMING.popWindup.popMark) {
        popEvent = this.resolvePopNow();
      }
      return this.buildOutput(moveVelocity, this.yaw, 0, popEvent);
    }

    // `deathClean` (1.2 s): drops to knees, cysts cooked, zero Skitters.
    if (this.state === 'deathClean') {
      this.stateTime += dt;
      if (this.stateTime >= BLOATER_TIMING.deathClean.duration) {
        this.state = 'dead';
      }
      return this.buildOutput(moveVelocity, this.yaw, 0, null);
    }

    if (this.state === 'dead') {
      return this.buildOutput(moveVelocity, this.yaw, 0, null);
    }

    // `bellySlam` (1.4 s): rears back to 0.7 s, mark `hit` at 0.9 s, pushes up to 1.4 s.
    if (this.state === 'bellySlam') {
      this.stateTime += dt;
      const { duration, rearBackEnd, hitMark } = BLOATER_TIMING.bellySlam;
      if (this.stateTime < rearBackEnd) {
        this.yaw = desiredYaw;
      }
      if (!this.slamHitFired && this.stateTime >= hitMark) {
        this.slamHitFired = true;
        if (dist <= BLOATER_STATS.bellySlamReach + 0.35) {
          bellySlamDamageDealt = BLOATER_STATS.bellySlamDamage;
        }
      }
      if (this.stateTime >= duration) {
        this.state = 'advance';
        this.anim = 'move';
        this.stateTime = 0;
        this.slamCooldown = BLOATER_STATS.bellySlamCooldown;
      }
      return this.buildOutput(moveVelocity, this.yaw, bellySlamDamageDealt, null);
    }

    // Normal corridor-blocking advance & slam trigger.
    this.yaw = desiredYaw;
    if (dist <= BLOATER_STATS.bellySlamReach && this.slamCooldown <= 0) {
      this.startBellySlam();
      return this.buildOutput(moveVelocity, this.yaw, 0, null);
    }

    if (dist > BLOATER_STATS.bellySlamReach * 0.85) {
      const nx = dx / (dist || 1);
      const nz = dz / (dist || 1);
      moveVelocity.set(nx * BLOATER_STATS.speed, 0, nz * BLOATER_STATS.speed);
      this.position.addScaledVector(moveVelocity, dt);
      this.state = 'advance';
      this.anim = 'move';
    } else {
      this.state = 'idle';
      this.anim = 'idle';
    }

    return this.buildOutput(moveVelocity, this.yaw, 0, null);
  }

  private buildOutput(
    moveVelocity: THREE.Vector3,
    desiredYaw: number,
    bellySlamDamageDealt: number,
    popEvent: BloaterPopEvent | null,
  ): BloaterTickOutput {
    return {
      state: this.state,
      anim: this.anim,
      moveVelocity,
      desiredYaw,
      bellySlamDamageDealt,
      bellySplit: this.bellySplit,
      popSwell: this.popSwell,
      cystTwitches: [
        this.cysts[0].twitch,
        this.cysts[1].twitch,
        this.cysts[2].twitch,
        this.cysts[3].twitch,
      ],
      popEvent,
    };
  }
}
