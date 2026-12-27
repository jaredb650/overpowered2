/**
 * Stage 3F: Item 9, the Cyborg (`TROOPS.item9` in plan.ts).
 *
 * A lone, tall, lean industrial cyborg who ignores squad plans (`slot: 'loose'`), cannot be pinned,
 * frightened, broken, or captured (`capture.allowed: false`), never repairs himself, and dies without
 * slow motion (`slowMoOnDeath: false`) or a HUD health bar — his body IS his readout.
 *
 * Five independent parts (`TROOPS.item9.numbers.parts`):
 *  - `leftArm`  (180 HP): raises a frontal pulse shield for 1.5 s (`shieldSeconds`) on incoming frontal
 *                         rockets/grenades/shells, then 4.0 s recharge (`shieldRecharge`). Destroyed -> shield gone.
 *  - `rightArm` (180 HP): built-in arm cannon firing 3-round bursts (`burst: 3`) after a visible charge telegraph.
 *                         Destroyed -> cannon gone; closes in to melee strike.
 *  - `legs`     (220 HP): 12 m leap (`leap: 12`) to close distance. Destroyed -> drags himself across the floor,
 *                         still shooting if `rightArm` works.
 *  - `head`     (150 HP): optical sensor that tracks the player through 1 wall (`wallsSeen: 1`).
 *                         Destroyed -> hunts by sound only and can be led/decoyed by noise.
 *  - `core`     (250 HP): back-mounted reactor, armoured (0 damage) until at least 1 limb (`coreOpensAfter: 1`)
 *                         is destroyed. Once open, destroying `core` kills Item 9 (all 4 limbs destroyed also kills).
 *
 * Light lines on each part show status directly on his body:
 *  - White: working (> 50% part HP)
 *  - Flickering amber/white: damaged (<= 50% part HP)
 *  - Dark + sparking: destroyed (0 HP)
 */
import * as THREE from 'three';
import { swapEnemyArchetype } from '../models';
import { HumanoidBone as B, type GoreRegion } from '../../../../characters/rig';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type PhysicsSystem, type RayHit } from '../../../../core/contracts';
import type { EnemyInstance } from '../../../../core/gameplay';
import { clamp, mulberry32, rand } from '../../../../core/math';
import { registerImpactPlate } from '../../../../gore/surface';
import { WEAPONS } from '../../../../weapons/data';
import type { Projectile } from '../../../../weapons/Projectiles';
import type { AiWorld } from '../../../aiWorld';
import { aimAtPlayer, grazed, leadLanding, meleeConnect, muzzleOf } from '../../../attacks';
import type { AttackDef, Behaviour } from '../../../brain';
import { ENEMIES, type EnemyDef } from '../../../data';
import type { Enemy } from '../../../Enemy';
import type { EnemyManager } from '../../../EnemyManager';
import { leapTo } from '../../../movement';
import { Climb } from '../climb';
import { loanArmor } from './loanArmor';
import { LoanMove, poseItem9 } from '../combatPose';
import { Item9Talk } from '../item9Talk';
import {
  ITEM9_CHANCE,
  overtimeRound,
  TROOPS,
  type Item9Part,
  type LimbState,
  type Way,
} from '../plan';
import { item9Roll, registerTroop } from '../troops';

// -------------------------------------------------------------------------------------------------
// Tuned constants sourced from `TROOPS.item9` in plan.ts
// -------------------------------------------------------------------------------------------------

export const ITEM9_SPEC = TROOPS.item9;
export const ITEM9_NUMBERS = ITEM9_SPEC.numbers;
export const ITEM9_PARTS: readonly Item9Part[] = ['leftArm', 'rightArm', 'legs', 'head', 'core'] as const;
export const ITEM9_LIMBS: readonly Exclude<Item9Part, 'core'>[] = ['leftArm', 'rightArm', 'legs', 'head'] as const;

/** Taller (~2.12 m on 1.85 m humanoid rig) and noticeably narrower silhouette than a plain trooper. */
export const ITEM9_SCALE = { x: 0.86, y: 1.15, z: 0.88 } as const;

/** Fraction of part max HP at or below which a working part's light begins flickering ('damaged'). */
export const ITEM9_DAMAGED_FRAC = 0.5;
/** Incoming projectile detection radius for reactive frontal pulse shield (metres). */
const SHIELD_DETECT_RANGE = 15;
/** Minimum frontal cosine (~75 deg half-cone) for frontal explosive shield blocking. */
const SHIELD_FRONT_COS = 0.25;
/** Minimum damage from a single hit to cut Item 9 off mid-sentence (`Item9Talk.cut`). */
const TALK_CUT_DAMAGE = 35;
/** Maximum wall thickness (m) penetrated by Item 9's 1-wall optical sensor. */
const MAX_WALL_THICKNESS = 2.0;
const WALL_EXIT_STEP = 0.22;
const SENSOR_RANGE = 68;
/** Minimum / maximum distance (m) for Item 9's 12 m leap attack. */
const LEAP_MIN_DIST = 5.5;
const LEAP_MAX_DIST = ITEM9_NUMBERS.leap + 2.0;
const LEAP_COOLDOWN = 4.3;
const LEAP_FLIGHT = 0.62;
/** Right arm cannon tuning: visible charge telegraph then 3-round burst. */
const CANNON_RANGE_MIN = 2.2;
const CANNON_RANGE_MAX = 42;
const CANNON_CHARGE_SECONDS = 0.62;
const CANNON_SHOT_GAP = 0.13;
const CANNON_SHOT_DAMAGE = 13;
const CANNON_SHOT_SPEED = 72;
/** Close-quarters melee fallback once rightArm cannon is destroyed (or target is within arm's reach). */
const MELEE_REACH = 2.35;
const MELEE_DAMAGE = 25;
/** Seconds a heard sound lingers as Item 9's active hunt target after his head is destroyed. */
const SOUND_MEMORY_SECONDS = 12;

// -------------------------------------------------------------------------------------------------
// Pure part health, shield, hit classification, and vision state machine (unit-testable)
// -------------------------------------------------------------------------------------------------

export type Item9HitZone = Item9Part | 'armour';

export interface Item9PartPool {
  hp: number;
  maxHp: number;
  state: LimbState;
}

export interface Item9State {
  parts: Record<Item9Part, Item9PartPool>;
  /** True once at least `coreOpensAfter` (1) non-core limb has been destroyed. */
  coreOpen: boolean;
  /** Remaining active pulse shield seconds (> 0 means shield is raised). */
  shieldActive: number;
  /** Remaining recharge seconds before pulse shield can raise again. */
  shieldCooldown: number;
  /** True while Item 9 is alive. */
  alive: boolean;
  /** Number of non-core limbs destroyed (0..4). */
  destroyedLimbs: number;
}

export interface Item9LimbTransition {
  readonly part: Item9Part;
  readonly from: LimbState;
  readonly to: LimbState;
}

export interface Item9DamageOutcome {
  readonly zone: Item9HitZone;
  readonly dealt: number;
  readonly blocked: boolean;
  readonly reason: 'none' | 'armour' | 'coreLocked' | 'pulseShield' | 'alreadyDestroyed' | 'dead';
  readonly transitions: readonly Item9LimbTransition[];
  readonly coreJustOpened: boolean;
  readonly shieldTriggered: boolean;
  readonly killed: boolean;
}

export function partStateOf(hp: number, maxHp: number): LimbState {
  if (hp <= 0) return 'destroyed';
  if (hp <= maxHp * ITEM9_DAMAGED_FRAC) return 'damaged';
  return 'working';
}

export function createItem9State(): Item9State {
  const p = ITEM9_NUMBERS.parts;
  return {
    parts: {
      leftArm: { hp: p.leftArm, maxHp: p.leftArm, state: 'working' },
      rightArm: { hp: p.rightArm, maxHp: p.rightArm, state: 'working' },
      legs: { hp: p.legs, maxHp: p.legs, state: 'working' },
      head: { hp: p.head, maxHp: p.head, state: 'working' },
      core: { hp: p.core, maxHp: p.core, state: 'working' },
    },
    coreOpen: false,
    shieldActive: 0,
    shieldCooldown: 0,
    alive: true,
    destroyedLimbs: 0,
  };
}

/** Whether Item 9's left-arm pulse shield is currently ready to deploy. */
export function canDeployPulseShield(state: Item9State): boolean {
  return state.alive && state.parts.leftArm.state !== 'destroyed' && state.shieldActive <= 0 && state.shieldCooldown <= 0;
}

/** Attempts to raise the left-arm frontal pulse shield for `shieldSeconds` (1.5 s). */
export function deployPulseShield(state: Item9State): boolean {
  if (!canDeployPulseShield(state)) return false;
  state.shieldActive = ITEM9_NUMBERS.shieldSeconds;
  return true;
}

/** Advances the pulse shield active timer and 4.0 s recharge cooldown. */
export function stepItem9Shield(state: Item9State, dt: number): void {
  if (dt <= 0) return;
  if (state.parts.leftArm.state === 'destroyed') {
    state.shieldActive = 0;
    state.shieldCooldown = 0;
    return;
  }
  if (state.shieldActive > 0) {
    state.shieldActive -= dt;
    if (state.shieldActive <= 0) {
      const overflow = -state.shieldActive;
      state.shieldActive = 0;
      state.shieldCooldown = Math.max(0, ITEM9_NUMBERS.shieldRecharge - overflow);
    }
    return;
  }
  if (state.shieldCooldown > 0) {
    state.shieldCooldown = Math.max(0, state.shieldCooldown - dt);
  }
}

/**
 * Classifies a hit on Item 9 into one of his 5 parts or his armoured front torso (`'armour'`).
 * - Limbs and head map directly from their `GoreRegion`.
 * - Torso (`chest` / `abdomen`) distinguishes front (armoured steel chestplate -> `'armour'`)
 *   from back (back-mounted reactor -> `'core'`), using hit travel direction and hit offset relative to Item 9's facing.
 */
export function classifyItem9Hit(
  region: GoreRegion | undefined,
  hitPoint: THREE.Vector3 | undefined,
  hitDir: THREE.Vector3 | undefined,
  enemyPos: THREE.Vector3,
  enemyYaw: number,
): Item9HitZone {
  switch (region) {
    case 'head':
      return 'head';
    case 'armL':
    case 'forearmL':
    case 'handL':
      return 'leftArm';
    case 'armR':
    case 'forearmR':
    case 'handR':
      return 'rightArm';
    case 'legL':
    case 'shinL':
    case 'footL':
    case 'legR':
    case 'shinR':
    case 'footR':
      return 'legs';
    case 'chest':
    case 'abdomen':
    default: {
      const fx = Math.sin(enemyYaw);
      const fz = Math.cos(enemyYaw);
      // 1. Check hit position relative to torso centerline along Item 9's facing vector.
      if (hitPoint) {
        const relAlong = (hitPoint.x - enemyPos.x) * fx + (hitPoint.z - enemyPos.z) * fz;
        if (relAlong < -0.03) return 'core';
        if (relAlong > 0.05) return 'armour';
      }
      // 2. Fallback to shot direction: a round travelling along Item 9's forward vector struck him in the back.
      if (hitDir) {
        const dirDot = hitDir.x * fx + hitDir.z * fz;
        if (dirDot > 0.15) return 'core';
      }
      return 'armour';
    }
  }
}

/** True when an attack coming from `fromPos` (or travelling along `travelDir`) approaches Item 9's frontal arc. */
export function isFrontalApproach(
  enemyPos: THREE.Vector3,
  enemyYaw: number,
  fromPos?: THREE.Vector3,
  travelDir?: THREE.Vector3,
): boolean {
  const fx = Math.sin(enemyYaw);
  const fz = Math.cos(enemyYaw);
  if (fromPos) {
    const dx = fromPos.x - enemyPos.x;
    const dz = fromPos.z - enemyPos.z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) return (dx * fx + dz * fz) / len >= SHIELD_FRONT_COS;
  }
  if (travelDir) {
    const len = Math.hypot(travelDir.x, travelDir.z);
    // An incoming round from the front travels opposite to Item 9's facing vector.
    if (len > 1e-4) return -(travelDir.x * fx + travelDir.z * fz) / len >= SHIELD_FRONT_COS;
  }
  return true;
}

export interface ApplyPartDamageOptions {
  explosive?: boolean;
  frontal?: boolean;
}

/**
 * Applies a hit to Item 9's five-part health model.
 * - Frontal explosives trigger/hit the `leftArm` pulse shield if `leftArm` is intact and shield is active or ready.
 * - `'armour'` (front steel torso) absorbs all hits for 0 damage.
 * - `'core'` absorbs all hits for 0 damage until at least `coreOpensAfter` (1) limb is destroyed.
 * - Destroying `core` (or all 4 non-core limbs) kills Item 9.
 */
export function applyItem9PartDamage(
  state: Item9State,
  zone: Item9HitZone,
  rawAmount: number,
  opts: ApplyPartDamageOptions = {},
): Item9DamageOutcome {
  if (!state.alive) {
    return {
      zone, dealt: 0, blocked: true, reason: 'dead',
      transitions: [], coreJustOpened: false, shieldTriggered: false, killed: false,
    };
  }
  const amount = Math.max(0, rawAmount);
  if (amount <= 0) {
    return {
      zone, dealt: 0, blocked: true, reason: 'none',
      transitions: [], coreJustOpened: false, shieldTriggered: false, killed: false,
    };
  }

  // Frontal explosives are blocked by the left-arm pulse shield if active or ready to raise.
  if (opts.explosive && opts.frontal !== false && state.parts.leftArm.state !== 'destroyed') {
    if (state.shieldActive > 0) {
      return {
        zone, dealt: 0, blocked: true, reason: 'pulseShield',
        transitions: [], coreJustOpened: false, shieldTriggered: false, killed: false,
      };
    }
    if (deployPulseShield(state)) {
      return {
        zone, dealt: 0, blocked: true, reason: 'pulseShield',
        transitions: [], coreJustOpened: false, shieldTriggered: true, killed: false,
      };
    }
  }

  if (zone === 'armour') {
    return {
      zone, dealt: 0, blocked: true, reason: 'armour',
      transitions: [], coreJustOpened: false, shieldTriggered: false, killed: false,
    };
  }

  if (zone === 'core' && !state.coreOpen) {
    return {
      zone, dealt: 0, blocked: true, reason: 'coreLocked',
      transitions: [], coreJustOpened: false, shieldTriggered: false, killed: false,
    };
  }

  const pool = state.parts[zone];
  if (pool.state === 'destroyed') {
    return {
      zone, dealt: 0, blocked: true, reason: 'alreadyDestroyed',
      transitions: [], coreJustOpened: false, shieldTriggered: false, killed: false,
    };
  }

  const prevState = pool.state;
  const dealt = Math.min(pool.hp, amount);
  pool.hp = Math.max(0, pool.hp - amount);
  const nextState = partStateOf(pool.hp, pool.maxHp);
  pool.state = nextState;

  const transitions: Item9LimbTransition[] = [];
  if (nextState !== prevState) {
    transitions.push({ part: zone, from: prevState, to: nextState });
  }

  let coreJustOpened = false;
  if (zone !== 'core' && nextState === 'destroyed') {
    state.destroyedLimbs++;
    if (zone === 'leftArm') {
      state.shieldActive = 0;
      state.shieldCooldown = 0;
    }
    if (!state.coreOpen && state.destroyedLimbs >= ITEM9_NUMBERS.coreOpensAfter) {
      state.coreOpen = true;
      coreJustOpened = true;
    }
  }

  const killed = state.parts.core.state === 'destroyed' || state.destroyedLimbs >= ITEM9_LIMBS.length;
  if (killed) {
    state.alive = false;
    state.shieldActive = 0;
  }

  return {
    zone,
    dealt,
    blocked: false,
    reason: 'none',
    transitions,
    coreJustOpened,
    shieldTriggered: false,
    killed,
  };
}

/**
 * Total remaining effective health across parts (used to keep `Enemy.health` sensible for debug overlays,
 * though Item 9 shows NO HUD bar and dies strictly via his 5-part state machine).
 */
export function item9RemainingHealth(state: Item9State): number {
  let sum = 0;
  for (const k of ITEM9_PARTS) sum += state.parts[k].hp;
  return sum;
}

export const ITEM9_TOTAL_PART_HP =
  ITEM9_NUMBERS.parts.leftArm
  + ITEM9_NUMBERS.parts.rightArm
  + ITEM9_NUMBERS.parts.legs
  + ITEM9_NUMBERS.parts.head
  + ITEM9_NUMBERS.parts.core;

// -------------------------------------------------------------------------------------------------
// 1-Wall optical sensor (head working) vs sound-only hunting (head destroyed)
// -------------------------------------------------------------------------------------------------

const _rayDir = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();

/**
 * Checks whether Item 9's head optical sensor can see `targetPos` from `eyePos` through at most
 * `maxWalls` (`TROOPS.item9.numbers.wallsSeen === 1`) solid walls.
 * Returns `{ sees: false }` immediately when `headWorking === false` (sound-only mode).
 */
export function canItem9See(
  eyePos: THREE.Vector3,
  targetPos: THREE.Vector3,
  physics: Pick<PhysicsSystem, 'raycast'>,
  headWorking: boolean,
  maxWalls = ITEM9_NUMBERS.wallsSeen,
  maxRange = SENSOR_RANGE,
): { sees: boolean; walls: number; distance: number } {
  if (!headWorking) return { sees: false, walls: 0, distance: eyePos.distanceTo(targetPos) };
  _rayDir.subVectors(targetPos, eyePos);
  const totalDist = _rayDir.length();
  if (totalDist < 0.05) return { sees: true, walls: 0, distance: totalDist };
  if (totalDist > maxRange) return { sees: false, walls: 0, distance: totalDist };
  _rayDir.multiplyScalar(1 / totalDist);

  let cursor = 0;
  let walls = 0;
  for (let step = 0; step < 24 && cursor < totalDist - 0.1; step++) {
    _rayOrigin.copy(eyePos).addScaledVector(_rayDir, cursor);
    const remaining = totalDist - cursor - 0.08;
    if (remaining <= 0.05) break;

    const hit: RayHit | null = physics.raycast(_rayOrigin, _rayDir, remaining, CG.World);
    if (!hit) return { sees: walls <= maxWalls, walls, distance: totalDist };

    if (hit.normal.dot(_rayDir) > 0.15 && walls > 0) {
      cursor += Math.max(hit.distance, 0.02) + 0.05;
      continue;
    }

    walls++;
    if (walls > maxWalls) return { sees: false, walls, distance: totalDist };

    const wallEntry = cursor + hit.distance;
    let exitCursor = wallEntry + 0.08;
    let exited = false;
    while (exitCursor - wallEntry <= MAX_WALL_THICKNESS && exitCursor < totalDist - 0.08) {
      _rayOrigin.copy(eyePos).addScaledVector(_rayDir, exitCursor);
      const probe = physics.raycast(_rayOrigin, _rayDir, 0.06, CG.World);
      if (!probe || probe.distance > 0.002) {
        if (probe && probe.normal.dot(_rayDir) > 0.15) {
          exitCursor += probe.distance + 0.06;
        }
        exited = true;
        break;
      }
      exitCursor += WALL_EXIT_STEP;
    }
    if (!exited) return { sees: false, walls, distance: totalDist };
    cursor = exitCursor;
  }

  return { sees: walls <= maxWalls, walls, distance: totalDist };
}

// -------------------------------------------------------------------------------------------------
// Headless simulation helpers (cadence & Round-15 combat balance checks)
// -------------------------------------------------------------------------------------------------

export interface CadenceSimResult {
  readonly runs: number;
  readonly averageAppearances: number;
  readonly minAppearances: number;
  readonly maxAppearances: number;
  readonly machineOrBossAppearances: number;
  readonly preRound15Appearances: number;
  readonly doubleInSameRound: number;
}

/**
 * Simulates `runs` independent Overtime runs across rounds 11..30 using `overtimeRound` and `item9Roll`,
 * verifying spawn cadence (3 to 4 times on average in rounds 15..30, never on machine/boss rounds, never twice).
 */
export function simulateItem9Cadence(runs = 200, seed = 9001): CadenceSimResult {
  const rng = mulberry32(seed);
  let total = 0;
  let minAppearances = Infinity;
  let maxAppearances = 0;
  let machineOrBossAppearances = 0;
  let preRound15Appearances = 0;
  let doubleInSameRound = 0;

  for (let run = 0; run < runs; run++) {
    let running = ITEM9_CHANCE;
    let count = 0;
    for (let round = 11; round <= 30; round++) {
      const r = overtimeRound(round);
      const first = item9Roll(r.item9Chance, running, true, 0, rng);
      running = first.next;
      if (first.comes) {
        count++;
        if (round < 15) preRound15Appearances++;
        if (r.miniBoss !== null || r.boss !== null) machineOrBossAppearances++;
        // Verify a second roll while alive can NEVER spawn a second Item 9 in the same round.
        const second = item9Roll(r.item9Chance, running, true, 1, rng);
        if (second.comes) doubleInSameRound++;
      }
    }
    total += count;
    if (count < minAppearances) minAppearances = count;
    if (count > maxAppearances) maxAppearances = count;
  }

  return {
    runs,
    averageAppearances: total / runs,
    minAppearances,
    maxAppearances,
    machineOrBossAppearances,
    preRound15Appearances,
    doubleInSameRound,
  };
}

export type FightStrategy = 'limbs_then_core' | 'chest_only';

export interface FightSimResult {
  readonly killed: boolean;
  readonly seconds: number;
  readonly shotsFired: number;
  readonly hitsLanded: number;
  readonly coreOpenAt: number | null;
  readonly finalState: Item9State;
}

/**
 * Headless combat balance simulation against Item 9 using a real Round-15 shop kit (`WEAPONS.smg` by default).
 * Models realistic Round-15 combat cadence: burst-firing while dodging his 12 m leaps and 3-round cannon bursts,
 * magazines + reloads, limb precision on a moving target, and flanking to hit his back-mounted core once open.
 */
export function simulateItem9Fight(
  strategy: FightStrategy,
  options: { weaponId?: 'smg' | 'gimlet'; maxSeconds?: number; seed?: number; targetLimb?: Exclude<Item9Part, 'core'> } = {},
): FightSimResult {
  const weapon = WEAPONS[options.weaponId ?? 'smg'];
  const maxSeconds = options.maxSeconds ?? 60;
  const rng = mulberry32(options.seed ?? 9015);
  const targetLimb = options.targetLimb ?? 'legs';
  const state = createItem9State();

  const dt = 0.05;
  let elapsed = 0;
  let mag = weapon.magSize;
  let fireCooldown = 0;
  let reloadLeft = 0;
  let flankPause = 0; // time spent repositioning/dodging bursts or flanking behind him
  let burstLeft = 5;
  let shotsFired = 0;
  let hitsLanded = 0;
  let coreOpenAt: number | null = null;

  while (elapsed < maxSeconds && state.alive) {
    stepItem9Shield(state, dt);
    elapsed += dt;

    if (reloadLeft > 0) {
      reloadLeft -= dt;
      if (reloadLeft <= 0) mag = weapon.magSize;
      continue;
    }
    if (flankPause > 0) {
      flankPause -= dt;
      continue;
    }
    fireCooldown -= dt;
    if (fireCooldown > 0) continue;

    // Fire a round in a controlled combat burst.
    shotsFired++;
    mag--;
    burstLeft--;
    fireCooldown = weapon.interval;

    if (strategy === 'chest_only') {
      // Bot fires exclusively at chest/core without ever breaking a limb.
      const zone: Item9HitZone = rng() < 0.7 ? 'armour' : 'core';
      if (rng() < 0.65) {
        const res = applyItem9PartDamage(state, zone, weapon.damage);
        if (!res.blocked) hitsLanded++;
      }
    } else {
      // Smart Round-15 player: focus a limb until core opens, then flank behind and shoot the open core.
      if (!state.coreOpen) {
        // Moving limb hit probability under combat fire (~34% on limb, ~30% clipped chest armour, ~36% miss).
        const r = rng();
        if (r < 0.34) {
          const res = applyItem9PartDamage(state, targetLimb, weapon.damage);
          if (!res.blocked) hitsLanded++;
          if (res.coreJustOpened) {
            coreOpenAt = elapsed;
            // Player takes ~2.0 s to flank around behind Item 9 once the core shutters swing open.
            flankPause = 2.0;
          }
        } else if (r < 0.64) {
          applyItem9PartDamage(state, 'armour', weapon.damage);
        }
      } else {
        // Flanking back-core shots while Item 9 turns to track (~32% land on exposed back core, rest clipped armour/miss).
        const r = rng();
        if (r < 0.32) {
          const res = applyItem9PartDamage(state, 'core', weapon.damage);
          if (!res.blocked) hitsLanded++;
        } else if (r < 0.62) {
          applyItem9PartDamage(state, 'armour', weapon.damage);
        }
      }
    }

    if (mag <= 0) {
      reloadLeft = weapon.reloadTime;
      burstLeft = 5;
    } else if (burstLeft <= 0) {
      // Short evade / dodge window between bursts (~1.05 s) as Item 9 fires bursts or leaps.
      flankPause = 1.05;
      burstLeft = 4 + Math.floor(rng() * 3);
    }
  }

  return {
    killed: !state.alive,
    seconds: elapsed,
    shotsFired,
    hitsLanded,
    coreOpenAt,
    finalState: state,
  };
}

// -------------------------------------------------------------------------------------------------
// Procedural Cyborg Body & Body-as-HUD Readout Visuals
// -------------------------------------------------------------------------------------------------

export interface Item9PartVisuals {
  readonly lightMat: THREE.MeshStandardMaterial;
  readonly haloMat: THREE.MeshBasicMaterial;
  readonly meshes: THREE.Mesh[];
}

export interface Item9VisualRig {
  readonly parts: Record<Item9Part, Item9PartVisuals>;
  readonly rootGroups: THREE.Group[];
  readonly shieldGroup: THREE.Group;
  readonly shieldArcMat: THREE.MeshBasicMaterial;
  readonly shieldFrameMat: THREE.MeshStandardMaterial;
  readonly chargeMat: THREE.MeshStandardMaterial;
  readonly blind?: THREE.Mesh;
  readonly shutterL: THREE.Group;
  readonly shutterR: THREE.Group;
  readonly coreHitMesh: THREE.Mesh;
  readonly coreInnerMat: THREE.MeshStandardMaterial;
  readonly cannonMuzzle: THREE.Object3D;
  /** Current visual shutter opening 0 (armoured/closed) .. 1 (open). */
  coreOpenVisual: number;
  /** Current charge glow 0..1 for the arm cannon telegraph. */
  chargeVisual: number;
}

const STEEL_BRUSHED = 0xb8c3cc;
const STEEL_MID = 0x77838f;
const STEEL_DARK = 0x2a3139;
const STEEL_RIVET = 0x1a1f24;
const CABLE_BLACK = 0x14171c;
const CABLE_COPPER = 0x7c4a2e;
const SKIN_JAW = 0xc59a80;
const SKIN_SHADOW = 0xa47a62;
const EYE_SCLERA = 0xe8e4dc;
const EYE_IRIS = 0x38505e;
const LANYARD_STRAP = 0x203c5c;
const LANYARD_CLIP = 0xaeb8c2;

const LIGHT_WHITE = new THREE.Color(0xf2f9ff);
const LIGHT_AMBER = new THREE.Color(0xff9f2e);
const LIGHT_DARK = new THREE.Color(0x0c1015);
const SHIELD_CYAN = new THREE.Color(0x66e6ff);
const CHARGE_HOT = new THREE.Color(0xff9838);
const _colorTmp = new THREE.Color();

let sharedStencilTex: THREE.CanvasTexture | null = null;
let sharedBadgeTex: THREE.CanvasTexture | null = null;
let sharedMats: {
  brushed: THREE.MeshStandardMaterial;
  mid: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  rivet: THREE.MeshStandardMaterial;
  cable: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  skinDark: THREE.MeshStandardMaterial;
  sclera: THREE.MeshStandardMaterial;
  iris: THREE.MeshStandardMaterial;
  pupil: THREE.MeshStandardMaterial;
  lanyard: THREE.MeshStandardMaterial;
  clip: THREE.MeshStandardMaterial;
  lensGlass: THREE.MeshStandardMaterial;
  stencilPlate: THREE.MeshStandardMaterial;
  badgeCard: THREE.MeshStandardMaterial;
} | null = null;

function createStencilTexture(): THREE.CanvasTexture | null {
  if (sharedStencilTex) return sharedStencilTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d');
  if (!g) return null;

  // Brushed bare steel plate base
  const grad = g.createLinearGradient(0, 0, 256, 160);
  grad.addColorStop(0, '#c0cad2');
  grad.addColorStop(0.5, '#a8b4be');
  grad.addColorStop(1, '#8c99a4');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 160);

  // Subtle horizontal brushed-metal streaks
  g.strokeStyle = 'rgba(255,255,255,0.14)';
  for (let y = 2; y < 160; y += 3) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(256, y);
    g.stroke();
  }

  // Riveted dark border seam
  g.strokeStyle = '#2d353d';
  g.lineWidth = 6;
  g.strokeRect(6, 6, 244, 148);

  // Industrial hazard/stock stripe
  g.fillStyle = '#252c33';
  g.fillRect(14, 16, 228, 22);
  g.fillStyle = '#dce4ea';
  g.font = 'bold 14px monospace';
  g.textAlign = 'center';
  g.fillText('SURPLUS UNIT // PAYROLL', 128, 32);

  // Bold stencilled stock number: ITEM-9 / 09
  g.fillStyle = '#1b2026';
  g.font = '900 68px Impact, sans-serif';
  g.fillText('09', 128, 108);
  g.font = 'bold 20px monospace';
  g.fillText('ITEM-9', 128, 138);

  // Corner rivets
  g.fillStyle = '#20262c';
  for (const [rx, ry] of [[18, 142], [238, 142], [18, 48], [238, 48]] as const) {
    g.beginPath();
    g.arc(rx, ry, 4.5, 0, Math.PI * 2);
    g.fill();
  }

  sharedStencilTex = new THREE.CanvasTexture(c);
  sharedStencilTex.colorSpace = THREE.SRGBColorSpace;
  sharedStencilTex.needsUpdate = true;
  return sharedStencilTex;
}

function createBadgeTexture(): THREE.CanvasTexture | null {
  if (sharedBadgeTex) return sharedBadgeTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const g = c.getContext('2d');
  if (!g) return null;

  // Faded off-white plastic corporate ID card
  g.fillStyle = '#e7e4d8';
  g.fillRect(0, 0, 128, 192);
  g.strokeStyle = '#6f7882';
  g.lineWidth = 5;
  g.strokeRect(3, 3, 122, 186);

  // Top blue payroll office banner
  g.fillStyle = '#1e4268';
  g.fillRect(6, 6, 116, 36);
  g.fillStyle = '#f2f5f7';
  g.font = 'bold 16px sans-serif';
  g.textAlign = 'center';
  g.fillText('PAYROLL', 64, 30);

  // Faded portrait box
  g.fillStyle = '#b9c2c8';
  g.fillRect(28, 52, 72, 68);
  g.fillStyle = '#505c66';
  g.beginPath();
  g.arc(64, 78, 16, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(64, 122, 26, Math.PI, 0);
  g.fill();

  // Employee text + barcode
  g.fillStyle = '#1b232a';
  g.font = 'bold 14px monospace';
  g.fillText('ACCT #09', 64, 142);
  g.fillStyle = '#222830';
  for (let x = 18; x < 110; x += 6) {
    g.fillRect(x, 154, (x % 12 === 0 ? 3 : 2), 24);
  }

  sharedBadgeTex = new THREE.CanvasTexture(c);
  sharedBadgeTex.colorSpace = THREE.SRGBColorSpace;
  sharedBadgeTex.needsUpdate = true;
  return sharedBadgeTex;
}

function getSharedMaterials() {
  if (sharedMats) return sharedMats;
  const stencilTex = createStencilTexture();
  const badgeTex = createBadgeTexture();
  sharedMats = {
    brushed: new THREE.MeshStandardMaterial({
      color: 0xc8d3de,
      emissive: 0x1a232e,
      emissiveIntensity: 0.30,
      metalness: 0.48,
      roughness: 0.30,
    }),
    mid: new THREE.MeshStandardMaterial({
      color: 0x82909e,
      emissive: 0x101820,
      emissiveIntensity: 0.24,
      metalness: 0.52,
      roughness: 0.36,
    }),
    dark: new THREE.MeshStandardMaterial({
      color: 0x3b444e,
      emissive: 0x090d12,
      emissiveIntensity: 0.18,
      metalness: 0.55,
      roughness: 0.46,
    }),
    rivet: new THREE.MeshStandardMaterial({ color: 0x222830, metalness: 0.72, roughness: 0.38 }),
    cable: new THREE.MeshStandardMaterial({ color: CABLE_BLACK, metalness: 0.15, roughness: 0.75 }),
    copper: new THREE.MeshStandardMaterial({
      color: 0xc27a46,
      emissive: 0x241206,
      emissiveIntensity: 0.25,
      metalness: 0.52,
      roughness: 0.38,
    }),
    skin: new THREE.MeshStandardMaterial({
      color: 0xe6baa0,
      emissive: 0x3c271c,
      emissiveIntensity: 0.34,
      metalness: 0.03,
      roughness: 0.64,
    }),
    skinDark: new THREE.MeshStandardMaterial({
      color: 0xae7f65,
      emissive: 0x24150e,
      emissiveIntensity: 0.26,
      metalness: 0.03,
      roughness: 0.70,
    }),
    sclera: new THREE.MeshStandardMaterial({
      color: 0xf7f3ed,
      emissive: 0x5c574f,
      emissiveIntensity: 0.48,
      metalness: 0.0,
      roughness: 0.22,
    }),
    iris: new THREE.MeshStandardMaterial({
      color: 0x5e95b5,
      emissive: 0x1e3c4f,
      emissiveIntensity: 0.40,
      metalness: 0.08,
      roughness: 0.20,
    }),
    pupil: new THREE.MeshStandardMaterial({ color: 0x06080a, metalness: 0.0, roughness: 0.08 }),
    lanyard: new THREE.MeshStandardMaterial({
      color: 0x2e64b8,
      emissive: 0x122b52,
      emissiveIntensity: 0.42,
      metalness: 0.04,
      roughness: 0.76,
    }),
    clip: new THREE.MeshStandardMaterial({
      color: 0xd0d8e0,
      emissive: 0x1e242a,
      emissiveIntensity: 0.25,
      metalness: 0.65,
      roughness: 0.25,
    }),
    lensGlass: new THREE.MeshStandardMaterial({ color: 0x99d9ff, emissive: 0x3b8ab8, emissiveIntensity: 0.85, metalness: 0.2, roughness: 0.12 }),
    stencilPlate: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(stencilTex ? { map: stencilTex, emissive: 0xffffff, emissiveMap: stencilTex, emissiveIntensity: 0.28 } : {}),
      metalness: 0.38,
      roughness: 0.34,
    }),
    badgeCard: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(badgeTex ? { map: badgeTex, emissive: 0xffffff, emissiveMap: badgeTex, emissiveIntensity: 0.36 } : {}),
      metalness: 0.06,
      roughness: 0.32,
    }),
  };
  return sharedMats;
}

function makePartLight(): Item9PartVisuals {
  const lightMat = new THREE.MeshStandardMaterial({
    color: LIGHT_WHITE.clone(),
    emissive: LIGHT_WHITE.clone(),
    emissiveIntensity: 3.1,
    roughness: 0.18,
    metalness: 0.1,
    toneMapped: false,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    color: LIGHT_WHITE.clone(),
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    toneMapped: false,
  });
  return { lightMat, haloMat, meshes: [] };
}

function addBox(
  parent: THREE.Object3D,
  w: number, h: number, d: number,
  mat: THREE.Material,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addCyl(
  parent: THREE.Object3D,
  rt: number, rb: number, h: number, seg: number,
  mat: THREE.Material,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addSphere(
  parent: THREE.Object3D,
  r: number,
  mat: THREE.Material,
  x: number, y: number, z: number,
  sx = 1, sy = 1, sz = 1,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/**
 * Adds a recessed glowing indicator line (core strip + soft additive halo) tied to `partVis`.
 */
function addLightLine(
  parent: THREE.Object3D,
  partVis: Item9PartVisuals,
  w: number, h: number, d: number,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
): void {
  const strip = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), partVis.lightMat);
  strip.position.set(x, y, z);
  strip.rotation.set(rx, ry, rz);
  parent.add(strip);
  partVis.meshes.push(strip);

  const halo = new THREE.Mesh(new THREE.BoxGeometry(w + 0.008, h + 0.008, d + 0.008), partVis.haloMat);
  halo.position.set(x, y, z);
  halo.rotation.set(rx, ry, rz);
  parent.add(halo);
}

/**
 * Attaches Item 9's complete custom cyborg chassis onto a character's 17-bone humanoid rig
 * (`untilReset = true` so `Character.reset()` strips everything on pool reuse).
 */
export function buildItem9Body(char: CharacterInstance, ctx?: Ctx): Item9VisualRig {
  const M = getSharedMaterials();
  const parts: Record<Item9Part, Item9PartVisuals> = {
    leftArm: makePartLight(),
    rightArm: makePartLight(),
    legs: makePartLight(),
    head: makePartLight(),
    core: makePartLight(),
  };
  const rootGroups: THREE.Group[] = [];

  const attach = (bone: number, name: string): THREE.Group => {
    const g = new THREE.Group();
    g.name = `item9_${name}`;
    char.attachProp(bone, g, true);
    rootGroups.push(g);
    return g;
  };

  // Keep the skinned chassis and mount rigid armour and interactive systems on its bones.
  if (char.archetype === 'ot_item9') {
    loanArmor(attach, ctx);
    const sc = 1.22;
    if (char.mesh) char.mesh.visible = true;
    char.root.scale.setScalar(1);

    // 1. Head: crisp secondary forehead/optic status ring (leaves blazing crimson baked Terminator lens unobstructed)
    const headG = attach(B.head, 'head');
    const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.025 * sc, 0.0018 * sc, 8, 16), parts.head.lightMat);
    eyeRing.position.set(-0.040 * sc, 0.088 * sc, 0.124 * sc);
    headG.add(eyeRing);
    const eyeHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff2a14,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      toneMapped: false,
    });
    const eyeHalo = new THREE.Mesh(new THREE.SphereGeometry(0.020 * sc, 10, 8), eyeHaloMat);
    eyeHalo.position.set(-0.040 * sc, 0.088 * sc, 0.129 * sc);
    headG.add(eyeHalo);
    // The fixed red lens in the skin needs an opaque shutter when he goes blind.
    const blind = addCyl(headG, .044, .05, .062, 10, M.dark, -.047, .104, .162, Math.PI / 2);
    blind.visible = false;

    // 2. Chest: dorsal reactor core cylinder (`rayKit` hittable) + heavy twin hinged armor shutters
    const chestG = attach(B.chest, 'chest');
    // Keep his stores number and old payroll pass on opposite sides of the new cuirass.
    addBox(chestG, .119, .072, .006, M.stencilPlate, -.117, .215, .285, -.02, -.235, -.18);
    addBox(chestG, .013, .105, .008, M.lanyard, .094, .077, .284, -.06, .235, -.12);
    addBox(chestG, .024, .024, .012, M.clip, .09, .04, .29);
    addBox(chestG, .066, .092, .007, M.badgeCard, .087, -.012, .291, -.06, .23, -.09);
    const coreMount = new THREE.Group();
    coreMount.name = 'item9_backCore';
    coreMount.position.set(0, (1.365 - 1.25) * sc, -0.276 * sc);
    const coreInnerMat = new THREE.MeshStandardMaterial({
      color: 0x26323d,
      emissive: LIGHT_WHITE.clone(),
      emissiveIntensity: 0.35,
      metalness: 0.4,
      roughness: 0.25,
      toneMapped: false,
    });
    const coreHitMesh = addCyl(coreMount, 0.042 * sc, 0.042 * sc, 0.175 * sc, 14, coreInnerMat, 0, 0, -0.012 * sc);
    coreHitMesh.name = 'item9_coreCylinder';
    registerImpactPlate(coreHitMesh, 9);
    addLightLine(coreMount, parts.core, 0.014 * sc, 0.155 * sc, 0.010 * sc, 0, 0, -0.056 * sc);

    const shutterL = new THREE.Group();
    shutterL.name = 'item9_coreShutterL';
    shutterL.position.set(-0.068 * sc, 0, -0.072 * sc);
    const shutterMat = new THREE.MeshStandardMaterial({ color: 0x677583, roughness: 0.48, metalness: 0.5 });
    addBox(shutterL, 0.066 * sc, 0.21 * sc, 0.022 * sc, shutterMat, 0.033 * sc, 0, 0);
    coreMount.add(shutterL);

    const shutterR = new THREE.Group();
    shutterR.name = 'item9_coreShutterR';
    shutterR.position.set(0.068 * sc, 0, -0.072 * sc);
    addBox(shutterR, 0.066 * sc, 0.21 * sc, 0.022 * sc, shutterMat, -0.033 * sc, 0, 0);
    coreMount.add(shutterR);
    chestG.add(coreMount);

    // 3. Left arm: flush outer indicator ring on heavy hexagonal buckler + reactive frontal pulse shield arc
    const fArmL = attach(B.foreArmL, 'foreArmL');
    const emGlow = new THREE.Mesh(new THREE.TorusGeometry(0.044 * sc, 0.0055 * sc, 8, 16), parts.leftArm.lightMat);
    emGlow.rotation.y = Math.PI / 2;
    emGlow.position.set(0.130 * sc, -0.130 * sc, 0.022 * sc);
    fArmL.add(emGlow);

    const shieldGroup = new THREE.Group();
    shieldGroup.name = 'item9_pulseShield';
    shieldGroup.position.set(0.08, -0.19, 0.22);
    shieldGroup.visible = false;
    const shieldArcMat = new THREE.MeshBasicMaterial({
      color: SHIELD_CYAN.clone(),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const shieldFrameMat = new THREE.MeshStandardMaterial({
      color: 0xccf6ff,
      emissive: SHIELD_CYAN.clone(),
      emissiveIntensity: 3.4,
      roughness: 0.15,
      metalness: 0.2,
      toneMapped: false,
    });
    const arcGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.32, 18, 1, true, -Math.PI * 0.34, Math.PI * 0.68);
    const arcMesh = new THREE.Mesh(arcGeo, shieldArcMat);
    arcMesh.position.set(-0.08, 0.12, -0.22);
    shieldGroup.add(arcMesh);
    for (const ry of [-0.54, 0, 0.54]) {
      const ribGeo = new THREE.CylinderGeometry(0.69, 0.69, 0.028, 18, 1, true, -Math.PI * 0.34, Math.PI * 0.68);
      const rib = new THREE.Mesh(ribGeo, shieldFrameMat);
      rib.position.set(-0.08, 0.12 + ry, -0.22);
      shieldGroup.add(rib);
    }
    // The field faces the player even when the emitter arm swings into a punch.
    chestG.add(shieldGroup);

    // 4. Right arm: cannon charge-up ring aligned with baked heavy twin-barrel burst cannon + muzzle Object3D
    const fArmR = attach(B.foreArmR, 'foreArmR');
    const cannonG = new THREE.Group();
    cannonG.name = 'item9_armCannonOverlay';
    const dx = -0.08, dy = -0.25, dz = 0.02;
    const flen = Math.hypot(dx, dy, dz);
    const dir = new THREE.Vector3(dx / flen, dy / flen, dz / flen);
    cannonG.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);

    const chargeMat = new THREE.MeshStandardMaterial({
      color: 0x3b444d,
      emissive: CHARGE_HOT.clone(),
      emissiveIntensity: 0.1,
      roughness: 0.2,
      metalness: 0.4,
      toneMapped: false,
    });
    const chargeRing = new THREE.Mesh(new THREE.TorusGeometry(0.049 * sc, 0.009 * sc, 8, 18), chargeMat);
    chargeRing.rotation.x = Math.PI / 2;
    chargeRing.position.set(0, -(flen + 0.19) * sc, -0.016 * sc);
    cannonG.add(chargeRing);
    addLightLine(cannonG, parts.rightArm, 0.007 * sc, 0.19 * sc, 0.007 * sc, 0, -0.175 * sc, 0.084 * sc);

    const cannonMuzzle = new THREE.Object3D();
    cannonMuzzle.position.set(0, -(flen + 0.25) * sc, -0.016 * sc);
    cannonG.add(cannonMuzzle);
    fArmR.add(cannonG);
    for (const side of [-1, 1]) {
      addLightLine(cannonG, parts.rightArm, .012, .215, .012, side * .09, -.225, .092);
    }

    // 5. Legs: flush outer-thigh capacitor strips tracking `parts.legs` status
    for (const side of [1, -1] as const) {
      const thighG = attach(side === 1 ? B.thighL : B.thighR, side === 1 ? 'thighL' : 'thighR');
      addLightLine(thighG, parts.legs, .012, .17, .012, side * .113, -.202, .13, 0, side * .28, 0);
    }

    return {
      parts,
      rootGroups,
      shieldGroup,
      shieldArcMat,
      shieldFrameMat,
      chargeMat,
      blind,
      shutterL,
      shutterR,
      coreHitMesh,
      coreInnerMat,
      cannonMuzzle,
      coreOpenVisual: 0,
      chargeVisual: 0,
    };
  }

  // Hide baked character mesh & default gear; our steel cyborg chassis replaces the silhouette cleanly.
  if (char.mesh) char.mesh.visible = false;
  char.root.scale.set(ITEM9_SCALE.x, ITEM9_SCALE.y, ITEM9_SCALE.z);
  const mc = char as CharacterInstance & { reset?: () => void; __item9ResetHooked?: boolean };
  if (!mc.__item9ResetHooked && typeof mc.reset === 'function') {
    mc.__item9ResetHooked = true;
    const baseReset = mc.reset.bind(mc);
    mc.reset = () => {
      if (mc.mesh) mc.mesh.visible = true;
      mc.root.scale.set(1, 1, 1);
      baseReset();
    };
  }

  // -----------------------------------------------------------------------------------------------
  // 1. HIPS & SPINE: skeletal brushed-steel pelvis + central hydraulic column + exposed cables
  // -----------------------------------------------------------------------------------------------
  const hipsG = attach(B.hips, 'hips');
  addBox(hipsG, 0.23, 0.11, 0.14, M.dark, 0, 0.01, 0);
  addBox(hipsG, 0.25, 0.075, 0.155, M.brushed, 0, 0.02, 0.005);
  addBox(hipsG, 0.09, 0.085, 0.165, M.mid, 0, -0.025, 0.01);
  // Hip ball-joint drums
  addCyl(hipsG, 0.044, 0.044, 0.07, 10, M.dark, 0.105, -0.045, 0, 0, 0, Math.PI / 2);
  addCyl(hipsG, 0.044, 0.044, 0.07, 10, M.dark, -0.105, -0.045, 0, 0, 0, Math.PI / 2);

  const spineG = attach(B.spine, 'spine');
  // Lean exposed steel spinal column + flanking hydraulic pistons + braided cables (extended cleanly into hips — zero gap!)
  addCyl(spineG, 0.048, 0.052, 0.30, 10, M.dark, 0, 0.055, -0.012);
  addCyl(spineG, 0.024, 0.024, 0.28, 8, M.brushed, 0.062, 0.055, 0.025, 0, 0, -0.08);
  addCyl(spineG, 0.024, 0.024, 0.28, 8, M.brushed, -0.062, 0.055, 0.025, 0, 0, 0.08);
  // Exposed black rubber + copper cable bundles wrapping waist cleanly down into pelvis
  addCyl(spineG, 0.013, 0.013, 0.28, 7, M.cable, 0.082, 0.055, -0.02, 0.08, 0, -0.12);
  addCyl(spineG, 0.013, 0.013, 0.28, 7, M.cable, -0.082, 0.055, -0.02, 0.08, 0, 0.12);
  addCyl(spineG, 0.010, 0.010, 0.27, 7, M.copper, 0.045, 0.055, -0.045, -0.06, 0, -0.05);
  addCyl(spineG, 0.010, 0.010, 0.27, 7, M.copper, -0.045, 0.055, -0.045, -0.06, 0, 0.05);
  // Segmented vertebral rings
  for (const vy of [-0.03, 0.03, 0.09, 0.15]) {
    addBox(spineG, 0.135, 0.028, 0.115, M.mid, 0, vy, 0.005);
  }

  // -----------------------------------------------------------------------------------------------
  // 2. CHEST: bare brushed steel cuirass, stencilled "09 / ITEM-9", payroll lanyard, & back CORE
  // -----------------------------------------------------------------------------------------------
  const chestG = attach(B.chest, 'chest');
  // Core structural steel chassis
  addBox(chestG, 0.29, 0.26, 0.175, M.dark, 0, 0.135, 0);
  // Sloped brushed-steel front breastplate + collar yoke
  addBox(chestG, 0.275, 0.23, 0.055, M.brushed, 0, 0.145, 0.088, -0.06, 0, 0);
  addBox(chestG, 0.34, 0.065, 0.15, M.brushed, 0, 0.255, 0.005);
  // Stencilled stock-number plate bolted onto right-center chest ("09 / ITEM-9"), clear of the lanyard
  addBox(chestG, 0.175, 0.108, 0.012, M.stencilPlate, -0.042, 0.178, 0.121, -0.06, 0, 0);
  // Ribcage hydraulic struts & cable bundles along sides
  for (const side of [-1, 1] as const) {
    addBox(chestG, 0.036, 0.19, 0.11, M.mid, side * 0.152, 0.135, 0.01);
    addCyl(chestG, 0.011, 0.011, 0.22, 7, M.cable, side * 0.168, 0.125, -0.03, 0.15, 0, side * 0.08);
    // Riveted shoulder collar flange
    addBox(chestG, 0.075, 0.05, 0.13, M.brushed, side * 0.175, 0.245, 0.005, 0, 0, side * -0.18);
    addCyl(chestG, 0.007, 0.007, 0.02, 6, M.rivet, side * 0.115, 0.225, 0.116, Math.PI / 2, 0, 0);
    addCyl(chestG, 0.007, 0.007, 0.02, 6, M.rivet, side * 0.115, 0.065, 0.112, Math.PI / 2, 0, 0);
  }

  // OLD PAYROLL OFFICE LANYARD & ID BADGE hanging around neck in a clean V down to the alligator clip
  const lanyardG = new THREE.Group();
  lanyardG.name = 'item9_payrollLanyard';
  // Left & right woven blue lanyard straps descending from neck collar into V-point at (0.062, 0.132)
  addBox(lanyardG, 0.016, 0.152, 0.007, M.lanyard, 0.072, 0.206, 0.132, -0.06, 0, -0.135);
  addBox(lanyardG, 0.016, 0.172, 0.007, M.lanyard, 0.020, 0.206, 0.132, -0.06, 0, 0.515);
  // Strap wrapping around back of neck collar
  addBox(lanyardG, 0.145, 0.016, 0.010, M.lanyard, 0, 0.282, -0.068);
  // Alligator metal clip at bottom of V
  addBox(lanyardG, 0.022, 0.026, 0.013, M.clip, 0.062, 0.128, 0.138);
  // Hanging corporate Payroll ID badge (slight natural tilt so it reads as worn & old)
  const badge = addBox(lanyardG, 0.078, 0.112, 0.008, M.badgeCard, 0.064, 0.064, 0.144, -0.05, 0.04, 0.05);
  badge.name = 'item9_idBadge';
  chestG.add(lanyardG);

  // BACK-MOUNTED REACTOR CORE (`core`, 250 HP) — armoured shutters closed until 1 limb is destroyed!
  const coreMount = new THREE.Group();
  coreMount.name = 'item9_backCore';
  coreMount.position.set(0, 0.145, -0.145);
  // Heavy steel chassis cradle bolted to spine/chest
  addBox(coreMount, 0.21, 0.24, 0.085, M.dark, 0, 0, 0.01);
  // Twin heavy power conduits feeding from core into shoulders and spine
  for (const side of [-1, 1] as const) {
    addCyl(coreMount, 0.014, 0.014, 0.16, 8, M.cable, side * 0.115, 0.06, 0.03, 0.25, 0, side * -0.45);
    addCyl(coreMount, 0.011, 0.011, 0.14, 8, M.copper, side * 0.095, -0.08, 0.04, -0.2, 0, side * 0.35);
  }
  // Inner glowing reactor core cylinder (exposed once shutters open!)
  const coreInnerMat = new THREE.MeshStandardMaterial({
    color: 0x26323d,
    emissive: LIGHT_WHITE.clone(),
    emissiveIntensity: 0.25,
    metalness: 0.4,
    roughness: 0.25,
    toneMapped: false,
  });
  const coreHitMesh = addCyl(coreMount, 0.064, 0.064, 0.19, 14, coreInnerMat, 0, 0, -0.042);
  coreHitMesh.name = 'item9_coreCylinder';
  // Register core reactor mesh with gore's `rayKit` so shots to the protruding back core register cleanly!
  registerImpactPlate(coreHitMesh, 9);
  // Core glowing indicator line running vertically down the core spine
  addLightLine(coreMount, parts.core, 0.022, 0.175, 0.018, 0, 0, -0.106);

  // Twin hinged steel armour shutters (closed over core while limbs intact; pivot open +/-44 deg once coreOpen)
  const shutterL = new THREE.Group();
  shutterL.name = 'item9_coreShutterL';
  shutterL.position.set(0.096, 0, -0.025);
  addBox(shutterL, 0.095, 0.215, 0.032, M.brushed, -0.046, 0, -0.065);
  addBox(shutterL, 0.082, 0.034, 0.038, M.mid, -0.046, 0.072, -0.068);
  addBox(shutterL, 0.082, 0.034, 0.038, M.mid, -0.046, -0.072, -0.068);
  coreMount.add(shutterL);

  const shutterR = new THREE.Group();
  shutterR.name = 'item9_coreShutterR';
  shutterR.position.set(-0.096, 0, -0.025);
  addBox(shutterR, 0.095, 0.215, 0.032, M.brushed, 0.046, 0, -0.065);
  addBox(shutterR, 0.082, 0.034, 0.038, M.mid, 0.046, 0.072, -0.068);
  addBox(shutterR, 0.082, 0.034, 0.038, M.mid, 0.046, -0.072, -0.068);
  coreMount.add(shutterR);
  chestG.add(coreMount);

  // -----------------------------------------------------------------------------------------------
  // 3. NECK & HEAD: riveted steel cranium/brow + right optical sensor + HUMAN LOWER JAW & LEFT EYE
  // -----------------------------------------------------------------------------------------------
  const neckG = attach(B.neck, 'neck');
  // Steel cervical piston + skin throat patch + twin side hydraulic cables
  addCyl(neckG, 0.042, 0.048, 0.105, 10, M.dark, 0, 0.045, -0.01);
  addCyl(neckG, 0.036, 0.040, 0.075, 10, M.skinDark, 0, 0.045, 0.022);
  addCyl(neckG, 0.012, 0.012, 0.11, 7, M.cable, 0.048, 0.045, -0.005, 0, 0, -0.1);
  addCyl(neckG, 0.012, 0.012, 0.11, 7, M.cable, -0.048, 0.045, -0.005, 0, 0, 0.1);

  const headG = attach(B.head, 'head');
  // Internal dark steel skull core (recessed slightly backward so the human eye & cheek sit cleanly in front)
  addSphere(headG, 0.092, M.dark, 0, 0.102, -0.008, 0.96, 1.06, 0.96);

  // HUMAN LOWER JAW & CHEEK (peering out beneath the riveted steel brow/cranium!)
  // Lower face & jaw block sculpted with warm weathered skin tone
  addBox(headG, 0.136, 0.084, 0.106, M.skin, 0, 0.042, 0.056);
  // Chin & mandible taper
  addBox(headG, 0.096, 0.044, 0.070, M.skin, 0, 0.006, 0.080, 0.14, 0, 0);
  // Subtle recessed mouth line & lower lip highlight
  addBox(headG, 0.058, 0.010, 0.012, M.skinDark, 0, 0.028, 0.112);
  // Left cheek & orbital skin surrounding the ONE HUMAN EYE (+X side)
  addBox(headG, 0.076, 0.072, 0.068, M.skin, 0.038, 0.095, 0.078);
  // Nose bridge (half-flesh, half-bolted steel seam)
  addBox(headG, 0.024, 0.046, 0.030, M.skin, 0.005, 0.074, 0.114, -0.18, 0, 0);

  // ONE HUMAN EYE (left eye, +X = +0.039) peering clearly out from under the heavy riveted steel brow
  const eyeSocket = new THREE.Group();
  eyeSocket.position.set(0.039, 0.098, 0.108);
  addSphere(eyeSocket, 0.022, M.sclera, 0, 0, 0, 1.18, 0.84, 0.68);
  addSphere(eyeSocket, 0.013, M.iris, 0, 0, 0.009, 1.0, 1.0, 0.55);
  addSphere(eyeSocket, 0.0065, M.pupil, 0, 0, 0.0135, 1.0, 1.0, 0.45);
  // Upper & lower eyelid rims
  addBox(eyeSocket, 0.046, 0.008, 0.016, M.skinDark, 0, 0.016, 0.006);
  addBox(eyeSocket, 0.044, 0.009, 0.016, M.skinDark, 0, -0.016, 0.006);
  headG.add(eyeSocket);

  // HEAVY RIVETED STEEL BROW & CRANIUM DOME covering top, back, and right side of face
  // Upper steel cranium shell
  const cranium = new THREE.Mesh(
    new THREE.SphereGeometry(0.114, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    M.brushed,
  );
  cranium.position.set(0, 0.120, 0.004);
  cranium.scale.set(0.98, 1.05, 1.08);
  cranium.castShadow = false;
  cranium.receiveShadow = true;
  headG.add(cranium);

  // Heavy overhanging riveted steel brow plate (castShadow=false so it frames the human eye without blacking out the face)
  const browTop = addBox(headG, 0.212, 0.040, 0.072, M.brushed, 0, 0.142, 0.088, 0.08, 0, 0);
  browTop.castShadow = false;
  const browLip = addBox(headG, 0.218, 0.015, 0.076, M.mid, 0, 0.124, 0.092, 0.08, 0, 0);
  browLip.castShadow = false;
  // Brow rivets across forehead
  for (const rx of [-0.082, -0.042, 0, 0.042, 0.082]) {
    addCyl(headG, 0.006, 0.006, 0.014, 6, M.rivet, rx, 0.144, 0.127, Math.PI / 2, 0, 0);
  }
  // Steel cheek/jaw clamp plates holding the steel cranium onto the human lower jaw
  addBox(headG, 0.032, 0.115, 0.125, M.mid, -0.086, 0.072, 0.015);
  addBox(headG, 0.026, 0.092, 0.105, M.mid, 0.088, 0.082, -0.008);
  // Rear occipital steel housing
  addBox(headG, 0.165, 0.145, 0.072, M.brushed, 0, 0.102, -0.092);

  // RIGHT-SIDE OPTICAL SENSOR HOUSING (replaces right eye, -X = -0.042) — sees through 1 wall
  const sensor = new THREE.Group();
  sensor.position.set(-0.042, 0.100, 0.104);
  addBox(sensor, 0.066, 0.056, 0.045, M.dark, 0, 0, -0.01);
  addCyl(sensor, 0.024, 0.026, 0.032, 12, M.brushed, 0, 0, 0.016, Math.PI / 2, 0, 0);
  addCyl(sensor, 0.017, 0.017, 0.012, 12, M.lensGlass, 0, 0, 0.028, Math.PI / 2, 0, 0);
  headG.add(sensor);

  // Head glowing light line (brow ridge bar + sensor dot) — goes dark when `head` is destroyed!
  addLightLine(headG, parts.head, 0.138, 0.012, 0.014, -0.012, 0.159, 0.125);
  addLightLine(headG, parts.head, 0.016, 0.016, 0.014, -0.042, 0.100, 0.134);

  // -----------------------------------------------------------------------------------------------
  // 4. LEFT ARM (`leftArm`, 180 HP): bare brushed steel + cable bundles + PULSE SHIELD emitter
  // -----------------------------------------------------------------------------------------------
  const uArmL = attach(B.upperArmL, 'upperArmL');
  // Shoulder pauldron with flush stencilled "09" plate facing outward along +X
  addBox(uArmL, 0.095, 0.095, 0.115, M.brushed, 0.025, 0.015, 0, 0, 0, -0.22);
  addBox(uArmL, 0.076, 0.066, 0.010, M.stencilPlate, 0.075, 0.014, 0, 0, Math.PI / 2, 0);
  // Brushed steel upper humerus beam (aligned along upperArmL -> foreArmL = (0.10, -0.28, 0))
  addCyl(uArmL, 0.034, 0.030, 0.28, 10, M.brushed, 0.050, -0.140, 0, 0, 0, 0.34);
  addCyl(uArmL, 0.014, 0.014, 0.26, 7, M.dark, 0.074, -0.135, -0.025, 0, 0, 0.34);
  addCyl(uArmL, 0.010, 0.010, 0.25, 7, M.cable, 0.026, -0.145, 0.028, 0, 0, 0.34);
  addLightLine(uArmL, parts.leftArm, 0.012, 0.17, 0.014, 0.088, -0.135, 0.012, 0, 0, 0.34);

  const fArmL = attach(B.foreArmL, 'foreArmL');
  // Riveted elbow drum
  addCyl(fArmL, 0.038, 0.038, 0.075, 10, M.dark, 0, 0, 0, 0, 0, Math.PI / 2);
  // Heavy steel forearm gauntlet + pulse-shield emitter rails (aligned toward (0.08, -0.25, 0.02))
  addCyl(fArmL, 0.036, 0.032, 0.24, 10, M.brushed, 0.040, -0.125, 0.010, 0.08, 0, 0.30);
  // Outer pulse-shield projector housing bolted to outside of left forearm
  addBox(fArmL, 0.048, 0.21, 0.088, M.mid, 0.078, -0.135, 0.025, 0.08, 0, 0.30);
  addBox(fArmL, 0.022, 0.23, 0.068, M.brushed, 0.098, -0.138, 0.028, 0.08, 0, 0.30);
  addCyl(fArmL, 0.009, 0.009, 0.20, 7, M.cable, 0.022, -0.120, -0.024, 0.08, 0, 0.30);
  addLightLine(fArmL, parts.leftArm, 0.014, 0.19, 0.018, 0.112, -0.140, 0.032, 0.08, 0, 0.30);

  // Deployable FRONTAL PULSE SHIELD mesh (hidden until shieldActive > 0, flashes on frontal rocket block!)
  const shieldGroup = new THREE.Group();
  shieldGroup.name = 'item9_pulseShield';
  shieldGroup.position.set(0.11, -0.16, 0.16);
  shieldGroup.visible = false;

  const shieldArcMat = new THREE.MeshBasicMaterial({
    color: SHIELD_CYAN.clone(),
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const shieldFrameMat = new THREE.MeshStandardMaterial({
    color: 0xccf6ff,
    emissive: SHIELD_CYAN.clone(),
    emissiveIntensity: 3.4,
    roughness: 0.15,
    metalness: 0.2,
    toneMapped: false,
  });
  // Curved frontal energy buckler (~1.05 m wide x 1.35 m tall) projecting cleanly ahead of the left forearm
  const arcGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.32, 18, 1, true, -Math.PI * 0.34, Math.PI * 0.68);
  const arcMesh = new THREE.Mesh(arcGeo, shieldArcMat);
  arcMesh.position.set(-0.08, 0.12, -0.22);
  shieldGroup.add(arcMesh);
  // Glowing top/bottom/side energy ribs so the pulse shield reads sharply in screenshots & combat
  for (const ry of [-0.54, 0, 0.54]) {
    const ribGeo = new THREE.CylinderGeometry(0.69, 0.69, 0.028, 18, 1, true, -Math.PI * 0.34, Math.PI * 0.68);
    const rib = new THREE.Mesh(ribGeo, shieldFrameMat);
    rib.position.set(-0.08, 0.12 + ry, -0.22);
    shieldGroup.add(rib);
  }
  fArmL.add(shieldGroup);

  const handL = attach(B.handL, 'handL');
  addBox(handL, 0.068, 0.095, 0.056, M.dark, 0.01, -0.045, 0.01);
  // Articulated steel fingers
  for (const fz of [-0.016, 0, 0.016]) {
    addBox(handL, 0.014, 0.052, 0.012, M.brushed, 0.016, -0.095, 0.01 + fz, 0, 0, 0.18);
  }

  // -----------------------------------------------------------------------------------------------
  // 5. RIGHT ARM (`rightArm`, 180 HP): bare brushed steel upper arm + BUILT-IN ARM CANNON
  // -----------------------------------------------------------------------------------------------
  const uArmR = attach(B.upperArmR, 'upperArmR');
  addBox(uArmR, 0.095, 0.095, 0.115, M.brushed, -0.025, 0.015, 0, 0, 0, 0.22);
  addCyl(uArmR, 0.036, 0.032, 0.28, 10, M.brushed, -0.050, -0.140, 0, 0, 0, -0.34);
  addCyl(uArmR, 0.015, 0.015, 0.26, 7, M.dark, -0.075, -0.135, -0.025, 0, 0, -0.34);
  addCyl(uArmR, 0.012, 0.012, 0.27, 7, M.cable, -0.028, -0.140, 0.026, 0, 0, -0.34);
  addLightLine(uArmR, parts.rightArm, 0.012, 0.17, 0.014, -0.090, -0.135, 0.012, 0, 0, -0.34);

  const fArmR = attach(B.foreArmR, 'foreArmR');
  addCyl(fArmR, 0.040, 0.040, 0.080, 10, M.dark, 0, 0, 0, 0, 0, Math.PI / 2);

  // Built-in heavy arm cannon replacing forearm & hand (extends along foreArmR down into heavy muzzle)
  const cannonG = new THREE.Group();
  cannonG.name = 'item9_armCannon';
  cannonG.position.set(-0.040, -0.140, 0.014);
  cannonG.rotation.set(0.08, 0, -0.28);
  // Breech & receiver block
  addBox(cannonG, 0.092, 0.25, 0.098, M.dark, 0, 0.02, 0);
  addBox(cannonG, 0.102, 0.19, 0.076, M.brushed, 0, 0.03, 0.012);
  // Ventilated heavy steel barrel shroud extending past hand
  addCyl(cannonG, 0.036, 0.040, 0.34, 12, M.mid, 0, -0.22, 0.008);
  addCyl(cannonG, 0.022, 0.022, 0.38, 10, M.dark, 0, -0.25, 0.008);
  // Side cooling fins & ammo/power feed cable
  addBox(cannonG, 0.020, 0.26, 0.068, M.brushed, -0.056, -0.06, 0.005);
  addCyl(cannonG, 0.012, 0.012, 0.28, 7, M.copper, 0.052, -0.03, -0.022);
  // Charge-up telegraph coil around the muzzle (glows hot orange-white during burst charge-up)
  const chargeMat = new THREE.MeshStandardMaterial({
    color: 0x3b444d,
    emissive: CHARGE_HOT.clone(),
    emissiveIntensity: 0.1,
    roughness: 0.2,
    metalness: 0.4,
    toneMapped: false,
  });
  addCyl(cannonG, 0.044, 0.044, 0.065, 12, chargeMat, 0, -0.34, 0.008);
  addLightLine(cannonG, parts.rightArm, 0.014, 0.26, 0.016, -0.066, -0.08, 0.016);
  const cannonMuzzle = new THREE.Object3D();
  cannonMuzzle.position.set(0, -0.45, 0.008);
  cannonG.add(cannonMuzzle);
  fArmR.add(cannonG);

  // -----------------------------------------------------------------------------------------------
  // 6. LEGS (`legs`, 220 HP): tall lean brushed-steel frames, leap hydraulics, light lines
  // -----------------------------------------------------------------------------------------------
  for (const side of [1, -1] as const) {
    const thighG = attach(side === 1 ? B.thighL : B.thighR, side === 1 ? 'thighL' : 'thighR');
    // Lean bare steel femur beam + outer armour guard + hydraulic damper rod
    addCyl(thighG, 0.046, 0.038, 0.43, 10, M.brushed, 0, -0.22, 0);
    addBox(thighG, 0.032, 0.30, 0.095, M.mid, side * 0.048, -0.20, 0.005);
    addCyl(thighG, 0.016, 0.016, 0.38, 8, M.dark, 0, -0.22, -0.045);
    addCyl(thighG, 0.011, 0.011, 0.38, 7, M.cable, side * -0.036, -0.21, -0.025);
    // Stencilled thigh stock number plate on left thigh
    if (side === 1) {
      addBox(thighG, 0.010, 0.095, 0.068, M.stencilPlate, 0.066, -0.18, 0.005, 0, Math.PI / 2, 0);
    }
    addLightLine(thighG, parts.legs, 0.012, 0.27, 0.016, side * 0.064, -0.22, 0.026);

    const shinG = attach(side === 1 ? B.shinL : B.shinR, side === 1 ? 'shinL' : 'shinR');
    // Riveted knee joint drum
    addCyl(shinG, 0.046, 0.046, 0.088, 10, M.dark, 0, 0, 0.01, 0, 0, Math.PI / 2);
    addBox(shinG, 0.072, 0.075, 0.045, M.brushed, 0, 0.005, 0.052);
    // Lean tibia strut + prominent rear hydraulic LEAP piston
    addCyl(shinG, 0.034, 0.028, 0.41, 10, M.brushed, 0, -0.21, 0.012);
    addCyl(shinG, 0.022, 0.018, 0.36, 8, M.dark, 0, -0.19, -0.048, 0.10, 0, 0);
    addCyl(shinG, 0.012, 0.012, 0.24, 8, M.brushed, 0, -0.27, -0.056, 0.10, 0, 0);
    addCyl(shinG, 0.010, 0.010, 0.36, 7, M.cable, side * 0.038, -0.21, -0.024);
    addLightLine(shinG, parts.legs, 0.012, 0.25, 0.016, side * 0.044, -0.21, 0.022);

    const footG = attach(side === 1 ? B.footL : B.footR, side === 1 ? 'footL' : 'footR');
    // Heavy industrial bolted steel boot
    addBox(footG, 0.092, 0.068, 0.215, M.dark, 0, -0.038, 0.048);
    addBox(footG, 0.084, 0.038, 0.115, M.brushed, 0, -0.022, 0.102);
    addBox(footG, 0.098, 0.024, 0.085, M.mid, 0, -0.058, -0.028);
  }

  return {
    parts,
    rootGroups,
    shieldGroup,
    shieldArcMat,
    shieldFrameMat,
    chargeMat,
    shutterL,
    shutterR,
    coreHitMesh,
    coreInnerMat,
    cannonMuzzle,
    coreOpenVisual: 0,
    chargeVisual: 0,
  };
}

/** Deterministic sputtering flicker wave in [0, 1] for damaged part lights. */
export function damagedFlicker(elapsed: number, seed: number): number {
  const s1 = Math.sin(elapsed * 23.0 + seed * 4.7);
  const s2 = Math.sin(elapsed * 41.3 + seed * 9.1);
  const s3 = Math.sin(elapsed * 7.4 + seed * 2.3);
  const combined = s1 * 0.5 + s2 * 0.35 + s3 * 0.15;
  return combined < -0.28 ? 0.06 : combined > 0.38 ? 1.0 : 0.45;
}

/** Updates the 5 glowing part light lines, core shutters, pulse shield mesh, and charge coil each frame. */
export function syncItem9Visuals(rig: Item9VisualRig, state: Item9State, elapsed: number, dt: number): void {
  // 1. Update each of the 5 body-as-HUD indicator light lines
  for (let i = 0; i < ITEM9_PARTS.length; i++) {
    const part = ITEM9_PARTS[i]!;
    const pool = state.parts[part];
    const vis = rig.parts[part];

    if (!state.alive || pool.state === 'destroyed') {
      vis.lightMat.color.copy(LIGHT_DARK);
      vis.lightMat.emissive.copy(LIGHT_DARK);
      vis.lightMat.emissiveIntensity = 0;
      vis.haloMat.opacity = 0;
      continue;
    }

    if (part === 'core' && !state.coreOpen) {
      // Armoured locked core: dim hairline glow behind closed shutters so it looks sealed until opened
      vis.lightMat.color.setHex(0x8899a6);
      vis.lightMat.emissive.setHex(0x9ab4c7);
      vis.lightMat.emissiveIntensity = 0.55;
      vis.haloMat.opacity = 0.06;
      continue;
    }

    if (pool.state === 'damaged') {
      const f = damagedFlicker(elapsed, i + 1);
      _colorTmp.copy(LIGHT_AMBER).lerp(LIGHT_WHITE, f * 0.45);
      vis.lightMat.color.copy(_colorTmp);
      vis.lightMat.emissive.copy(_colorTmp);
      vis.lightMat.emissiveIntensity = 0.2 + f * 3.1;
      vis.haloMat.color.copy(_colorTmp);
      vis.haloMat.opacity = 0.04 + f * 0.28;
    } else {
      // Working: clean crisp white light line
      vis.lightMat.color.copy(LIGHT_WHITE);
      vis.lightMat.emissive.copy(LIGHT_WHITE);
      vis.lightMat.emissiveIntensity = 3.2;
      vis.haloMat.color.copy(LIGHT_WHITE);
      vis.haloMat.opacity = 0.28;
    }
  }

  if (rig.blind) rig.blind.visible = !state.alive || state.parts.head.state === 'destroyed';

  // 2. Smoothly swing back core armour shutters open once `coreOpen === true`
  const targetOpen = state.coreOpen ? 1 : 0;
  rig.coreOpenVisual += (targetOpen - rig.coreOpenVisual) * Math.min(1, dt * 8);
  const openAngle = rig.coreOpenVisual * 1.48;
  rig.shutterL.rotation.y = openAngle;
  rig.shutterR.rotation.y = -openAngle;

  if (!state.alive || state.parts.core.state === 'destroyed') {
    rig.coreInnerMat.emissive.copy(LIGHT_DARK);
    rig.coreInnerMat.emissiveIntensity = 0;
  } else if (state.coreOpen) {
    const f = state.parts.core.state === 'damaged' ? damagedFlicker(elapsed, 7) : 1;
    _colorTmp.copy(state.parts.core.state === 'damaged' ? LIGHT_AMBER : LIGHT_WHITE);
    rig.coreInnerMat.emissive.copy(_colorTmp);
    rig.coreInnerMat.emissiveIntensity = 1.6 + f * 2.2;
  } else {
    rig.coreInnerMat.emissive.setHex(0x6d8799);
    rig.coreInnerMat.emissiveIntensity = 0.25;
  }

  // 3. Left-arm frontal pulse shield visual
  const shieldOn = state.alive && state.shieldActive > 0 && state.parts.leftArm.state !== 'destroyed';
  rig.shieldGroup.visible = shieldOn;
  if (shieldOn) {
    const pulse = 0.85 + 0.15 * Math.sin(elapsed * 28);
    rig.shieldArcMat.opacity = 0.36 * pulse;
    rig.shieldFrameMat.emissiveIntensity = 3.0 * pulse;
  }

  // 4. Right-arm cannon charge-up telegraph coil
  if (!state.alive || state.parts.rightArm.state === 'destroyed') {
    rig.chargeVisual = 0;
    rig.chargeMat.emissiveIntensity = 0;
  } else {
    rig.chargeMat.emissiveIntensity = 0.1 + rig.chargeVisual * 4.2;
  }
}

// -------------------------------------------------------------------------------------------------
// Custom EnemyDef, Behaviours, and Attacks for Item 9
// -------------------------------------------------------------------------------------------------

interface LiveItem9 {
  readonly enemy: Enemy;
  readonly uid: number;
  readonly state: Item9State;
  readonly rig: Item9VisualRig;
  /** Last known position of target (player via 1-wall sight, or last heard sound when head destroyed). */
  readonly huntTarget: THREE.Vector3;
  hasHuntTarget: boolean;
  soundAt: number;
  sawTargetAt: number;
  /** His way to a player on another floor of the Office. */
  climb: Climb;
  leapCooldown: number;
  sparkClock: number;
  huntTalkClock: number;
  /** On a miss he has to carry his weight past the target before turning. */
  overrun: number;
  lastLimbSparks: number;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** Active Item 9 system reference used by custom behaviours/attacks and `registerTroop`. */
let activeItem9System: Item9System | null = null;

export function setActiveItem9System(sys: Item9System | null): void {
  activeItem9System = sys;
}

export function getActiveItem9System(): Item9System | null {
  return activeItem9System;
}

function moveOf(u: LiveItem9): LoanMove {
  const e = u.enemy;
  if (u.overrun > 0) return LoanMove.Recover;
  switch (e.attack?.name) {
    case 'item9_cannon': return e.attackPhase === 'recover' ? LoanMove.Recover : LoanMove.Aim;
    case 'item9_leap': return e.attackPhase === 'windup' ? LoanMove.Coil : e.airborne ? LoanMove.Flight : LoanMove.Land;
    case 'item9_melee': return e.attackPhase === 'windup' && e.attackClock < e.attackWindup - .10
      ? LoanMove.Draw : e.attackPhase === 'recover' ? LoanMove.Recover : LoanMove.Strike;
    default: return LoanMove.Hunt;
  }
}

function makeItem9Def(behaviours: Behaviour[], attacks: AttackDef[]): EnemyDef {
  return {
    ...ENEMIES.husk,
    id: 'husk',
    name: 'Item 9',
    hp: ITEM9_TOTAL_PART_HP,
    speed: 5.6,
    accel: 9,
    turn: 5.2,
    radius: 0.44,
    eyeHeight: 1.92,
    chest: 1.38,
    score: 600,
    // Cannot be stun-locked or pinned by ordinary gunfire
    poise: 99,
    limbFrac: 1,
    headPool: ITEM9_NUMBERS.parts.head,
    headPoolFixed: true,
    ranged: true,
    sidearm: false,
    crawlPace: 0.50,
    muzzleBone: B.handR,
    muzzleForward: 0.45,
    mass: 0.65,
    machine: true,
    fireproof: false,
    mindless: true,
    footfall: { sound: 'footstep_metal', pitch: 0.76, volume: 0.52, impulse: 2 },
    voice: { bark: 'vox_radio', attack: 'vox_alert', pain: 'vox_pain', die: 'vox_dying_human', pitch: 0.86 },
    behaviours,
    attacks,
  };
}

function buildItem9Behaviours(lookup: (e: Enemy) => LiveItem9 | undefined): Behaviour[] {
  const relentlessHunt: Behaviour = {
    name: 'item9_hunt',
    score: () => 10,
    enter(e) {
      e.mode = 'flow';
      e.face = 'player';
      e.pace = 1;
    },
    frame(e, w) {
      const unit = lookup(e);
      if (!unit || !unit.state.alive) {
        e.mode = 'hold';
        return;
      }
      const legsAlive = unit.state.parts.legs.state !== 'destroyed';
      const headAlive = unit.state.parts.head.state !== 'destroyed';
      const cannonAlive = unit.state.parts.rightArm.state !== 'destroyed';

      e.pace = legsAlive ? 1.0 : e.def.crawlPace;

      if (unit.overrun > 0 || (e.attack?.name === 'item9_leap' && e.attackPhase === 'active')) {
        e.mode = 'hold';
        e.face = 'lock';
        return;
      }
      if (!headAlive) {
        // Head destroyed -> hunts by sound only and can be led/decoyed by noise!
        unit.climb.stop(e);
        if (unit.hasHuntTarget) {
          const d = Math.hypot(unit.huntTarget.x - e.position.x, unit.huntTarget.z - e.position.z);
          if (d > 1.4) {
            e.mode = 'point';
            e.moveTarget.copy(unit.huntTarget);
            e.face = 'move';
          } else {
            e.mode = 'hold';
            e.face = 'move';
          }
        } else {
          e.mode = 'hold';
          e.face = 'lock';
        }
        return;
      }

      if (unit.climb.lead(e, w, e.def.speed * (!legsAlive || cannonAlive ? e.pace : 1.52))) {
        e.face = e.hasLos ? 'player' : 'move';
        return;
      }
      e.face = 'player';
      e.mode = 'flow';
      if (!legsAlive) return;
      if (!cannonAlive) {
        // With the cannon gone he runs you down. On the draw, plant and commit.
        e.pace = 1.52;
      } else if (e.dist < 15 && e.dist > 4 && e.hasLos && !e.attack) {
        e.mode = 'orbit';
        e.orbitRadius = 7;
        e.pace = .94;
      }
      if (e.attack?.name === 'item9_melee') {
        e.mode = 'hold';
        if (e.attackPhase !== 'windup' || e.attackClock > e.attackWindup * .55) e.face = 'lock';
      }
    },
  };
  return [relentlessHunt];
}

function buildItem9Attacks(
  lookup: (e: Enemy) => LiveItem9 | undefined,
  onTalk: (e: Enemy, kind: 'leap' | 'charge') => void,
): AttackDef[] {
  const armCannonBurst: AttackDef = {
    name: 'item9_cannon',
    range: [CANNON_RANGE_MIN, CANNON_RANGE_MAX],
    // A blinded unit can still fire at a sound. The target check below owns sight.
    los: false,
    token: 'ranged',
    windup: CANNON_CHARGE_SECONDS,
    active: CANNON_SHOT_GAP,
    shots: ITEM9_NUMBERS.burst,
    recover: 0.45,
    cooldown: [1.55, 2.15],
    moveMul: 0.45,
    weight: 4,
    requires(e) {
      const u = lookup(e);
      if (!u || !u.state.alive) return false;
      // Works even when legs are destroyed (crawling across floor still shooting!)
      if (u.state.parts.rightArm.state === 'destroyed') return false;
      if (u.overrun > 0) return false;
      if (u.state.parts.head.state === 'destroyed') return u.hasHuntTarget && u.huntTarget.distanceTo(e.position) <= 14;
      // His optic can pursue through one wall, but the burst needs a clear lane.
      return e.hasLos;
    },
    begin(e, w) {
      const u = lookup(e);
      if (u) u.rig.chargeVisual = .1;
      e.aimPoint.copy(w.player.chest);
      onTalk(e, 'charge');
      w.ctx.audio.play('sniper_charge', { position: e.center, volume: 0.55, pitch: 0.85 });
    },
    windupTick(e, w) {
      const u = lookup(e);
      if (!u || u.state.parts.rightArm.state === 'destroyed') return;
      u.rig.chargeVisual = clamp(e.attackClock / e.attackWindup);
      // The last round goes to the mark. Changing direction after the lock beats it.
      if (u.state.parts.head.state === 'destroyed') return;
      if (e.attackWindup - e.attackClock > .18) {
        const lead = Math.min(.6, .18 + CANNON_SHOT_GAP * 2 + e.dist / CANNON_SHOT_SPEED);
        e.aimPoint.copy(w.player.chest).addScaledVector(w.player.velocity, lead);
      }
      if (u.rig.chargeVisual > .42) {
        u.rig.cannonMuzzle.getWorldPosition(_v1);
        w.ctx.fx.beam(_v1, e.aimPoint, 'laser', .025, .05);
      }
    },
    fire(e, w, index) {
      const u = lookup(e);
      if (!u || u.state.parts.rightArm.state === 'destroyed') return;
      const blind = u.state.parts.head.state === 'destroyed';
      if (blind && !u.hasHuntTarget) return;
      const finisher = !blind && index === ITEM9_NUMBERS.burst - 1;
      u.rig.chargeVisual = .95;

      // Fire one round of the 3-round burst from the arm cannon muzzle
      u.rig.cannonMuzzle.getWorldPosition(_v1);
      if (_v1.lengthSq() < 1e-4) muzzleOf(e, _v1);

      if (finisher) {
        _v2.subVectors(e.aimPoint, _v1).normalize();
      } else if (blind) {
        // Blinded: fires toward last heard sound position
        _v2.copy(u.huntTarget).setY(u.huntTarget.y + 1.0).sub(_v1).normalize();
      } else {
        aimAtPlayer(w, _v1, _v2, CANNON_SHOT_SPEED, .8, .20, 1.65, e);
      }

      w.ctx.combat.spawnProjectile({
        kind: 'bullet',
        team: 'enemy',
        shooter: e,
        origin: _v1,
        velocity: _v3.copy(_v2).multiplyScalar(CANNON_SHOT_SPEED),
        damage: grazed(w, (finisher ? 26 : CANNON_SHOT_DAMAGE) * e.damageMul),
        tracer: finisher ? 'heavy' : undefined,
        source: 'item9_cannon',
        trail: 'sparks',
        lifetime: 2.2,
      });
      w.ctx.fx.muzzleFlash(_v1, _v2, 'enemy');
      w.ctx.audio.play('autocannon_shot', { position: _v1, volume: 0.72, pitch: 1.05, pitchJitter: 0.05 });
    },
    end(e) {
      const u = lookup(e);
      if (u) u.rig.chargeVisual = 0;
      e.orbitDir *= -1;
    },
  };

  const legLeap: AttackDef = {
    name: 'item9_leap',
    range: [LEAP_MIN_DIST, LEAP_MAX_DIST],
    los: true,
    token: 'melee',
    windup: .48,
    active: LEAP_FLIGHT + .18,
    recover: 0.35,
    cooldown: [LEAP_COOLDOWN, LEAP_COOLDOWN + 1.5],
    moveMul: 0.15,
    weight: 7,
    requires(e) {
      const u = lookup(e);
      if (!u || !u.state.alive) return false;
      if (u.state.parts.legs.state === 'destroyed') return false;
      if (u.state.parts.head.state === 'destroyed') return false;
      if (u.leapCooldown > 0 || u.overrun > 0 || e.airborne) return false;
      return true;
    },
    begin(e, w) {
      e.attackStage = 0;
      onTalk(e, 'leap');
      w.ctx.audio.play('enemy_lunge', { position: e.position, volume: 0.7, pitch: 0.75 });
    },
    fire(e, w) {
      const u = lookup(e);
      if (!u || u.state.parts.legs.state === 'destroyed' || u.state.parts.head.state === 'destroyed') return;
      if (!w.director.clearLine(e.center, w.player.chest)) return;
      leadLanding(e, w, LEAP_FLIGHT * 0.55, 2.2, _v1);
      // Clamp leap reach to exactly `TROOPS.item9.numbers.leap` (12 m)
      _v2.subVectors(_v1, e.position);
      const flatDist = Math.hypot(_v2.x, _v2.z);
      if (flatDist > ITEM9_NUMBERS.leap) {
        const s = ITEM9_NUMBERS.leap / flatDist;
        _v1.x = e.position.x + _v2.x * s;
        _v1.z = e.position.z + _v2.z * s;
        const gy = w.ctx.world.nav.groundHeight(_v1.x, _v1.y + 2, _v1.z);
        if (!Number.isNaN(gy)) _v1.y = gy;
      }
      w.ctx.fx.ring(_v1, _up, '#89deff', MELEE_REACH + .85);
      leapTo(e, _v1, LEAP_FLIGHT);
      u.leapCooldown = LEAP_COOLDOWN;
      e.attackStage = 1;
      w.ctx.fx.sparks(e.position, _up, 10, 0xdceeff);
    },
    activeTick(e, w) {
      if (e.attackStage !== 1 || e.airborne) return;
      e.attackStage = 2;
      // Heavy metallic landing impact
      w.ctx.fx.sparks(e.position, _up, 12, 0xffd28a);
      w.ctx.audio.play('metal_clang', { position: e.position, volume: 0.85, pitch: 0.65 });
      const u = lookup(e);
      if (!u || u.state.parts.legs.state === 'destroyed') return;
      w.ctx.fx.ring(e.position, _up, '#89deff', MELEE_REACH + .85);
      w.ctx.fx.dust(e.position, _up, 1.1);
      const hit = meleeConnect(e, w, MELEE_REACH + .85, -1, 30, 'item9_leap', 8, 1.05);
      u.overrun = hit ? .24 : 1.15;
    },
  };

  const closeMelee: AttackDef = {
    name: 'item9_melee',
    range: [0, MELEE_REACH],
    los: false,
    token: 'melee',
    windup: 0.42,
    active: 0.16,
    recover: 0.4,
    cooldown: [1.1, 1.5],
    moveMul: 0.25,
    weight: 5,
    requires(e) {
      const u = lookup(e);
      if (!u || !u.state.alive) return false;
      if (u.overrun > 0) return false;
      return u.state.parts.head.state !== 'destroyed' || (u.hasHuntTarget && u.huntTarget.distanceTo(e.position) < 3);
    },
    begin(e, w) {
      w.ctx.audio.play('enemy_swing', { position: e.center, volume: 0.65, pitch: 0.82 });
    },
    fire(e, w) {
      const u = lookup(e);
      if (!u || (u.state.parts.head.state === 'destroyed' && !u.hasHuntTarget)) return;
      const hit = meleeConnect(e, w, MELEE_REACH, .36, MELEE_DAMAGE, 'item9_melee', 6);
      if (!hit) u.overrun = .83;
      w.ctx.audio.play('metal_clang', { position: e.center, volume: 0.7, pitch: 0.9 });
    },
  };

  return [armCannonBurst, legLeap, closeMelee];
}

// -------------------------------------------------------------------------------------------------
// Item9System: manages live Item 9 units, damageFilter routing, pulse shield, sounds, & Item9Talk
// -------------------------------------------------------------------------------------------------

export class Item9System {
  readonly talk: Item9Talk;
  private readonly units = new Map<Enemy, LiveItem9>();
  private readonly byUid = new Map<number, LiveItem9>();
  private readonly def: EnemyDef;
  private readonly behaviours: Behaviour[];
  private readonly attacks: AttackDef[];
  private elapsed = 0;
  private factActive = false;

  constructor(private readonly ctx: Ctx, private readonly manager: EnemyManager) {
    this.talk = new Item9Talk(ctx, {
      body: id => this.byUid.get(id)?.enemy ?? null,
      roll: () => Math.random(),
    });
    const lookup = (e: Enemy) => this.units.get(e);
    this.behaviours = buildItem9Behaviours(lookup);
    this.attacks = buildItem9Attacks(lookup, (e, kind) => {
      const u = this.units.get(e);
      if (u && u.state.alive) this.talk.say(u.uid, kind);
    });
    this.def = makeItem9Def(this.behaviours, this.attacks);

    // Sound listeners so a headless Item 9 hunts strictly by sound and can be led/decoyed by noise!
    const { events } = ctx;
    events.on('weapon:fired', ev => {
      if (ev.origin) this.hearNoise(ev.origin, (ev as { suppressed?: boolean }).suppressed ? 16 : 45);
    });
    events.on('player:landed', ev => {
      if (ev.impact > 0.35) this.hearNoise(ctx.player.position, ev.impact * 12);
    });
    events.on('player:slam', ev => {
      this.hearNoise(ev.position, Math.max(ev.radius * 4, 35));
    });
    events.on('player:died', () => {
      for (const u of this.units.values()) {
        if (u.state.alive) this.talk.say(u.uid, 'downsPlayer');
      }
    });
  }

  /** Number of living Item 9 units currently on the field. */
  get aliveCount(): number {
    let n = 0;
    for (const u of this.units.values()) if (u.state.alive && u.enemy.alive) n++;
    return n;
  }

  /** Inspects a live Item 9's state (for tests, lab inspection, and visual proofs). */
  getUnit(e: Enemy): LiveItem9 | undefined {
    return this.units.get(e);
  }

  /** Returns the first living Item 9 unit (handy for Test Range inspection). */
  firstAlive(): LiveItem9 | undefined {
    for (const u of this.units.values()) if (u.state.alive && u.enemy.alive) return u;
    return undefined;
  }

  /** Co-op host snapshot of every live Item 9's 5-part light states, back shutters, shield, and charge. */
  snapshot(): {
    uid: number;
    limbs: readonly [LimbState, LimbState, LimbState, LimbState, LimbState];
    coreOpen: boolean;
    shieldActive: boolean;
    charging: boolean;
    move: LoanMove;
  }[] {
    const out: {
      uid: number;
      limbs: readonly [LimbState, LimbState, LimbState, LimbState, LimbState];
      coreOpen: boolean;
      shieldActive: boolean;
      charging: boolean;
      move: LoanMove;
    }[] = [];
    for (const u of this.units.values()) {
      if (!u.state.alive || !u.enemy.alive || u.enemy.uid !== u.uid) continue;
      out.push({
        uid: u.uid,
        limbs: [
          u.state.parts.leftArm.state,
          u.state.parts.rightArm.state,
          u.state.parts.legs.state,
          u.state.parts.head.state,
          u.state.parts.core.state,
        ],
        coreOpen: u.state.coreOpen,
        shieldActive: u.state.shieldActive > 0,
        charging: u.rig.chargeVisual > 0.15,
        move: moveOf(u),
      });
    }
    return out;
  }

  /** Spawns Item 9 at `at` (via Overtime arrival or Test Range). Never spawns a second while one lives in Overtime. */
  spawn(at: THREE.Vector3, _way: Way = 'gate', opts: { allowMultiple?: boolean } = {}): Enemy | null {
    const aliveCap = ITEM9_SPEC.ration.alive[0]?.n ?? 1;
    if (!opts.allowMultiple && this.aliveCount >= aliveCap) return null;
    // Spawn on 'husk' so Outpost never enlists him into a squad, morale, surrender, or prisoner flow,
    // while `outpost.hostile` (`manager.alive.length - prisoners`) still counts him cleanly!
    const e = this.manager.spawn('husk', at);
    if (!e) return null;
    this.enlistEnemy(e);
    return e;
  }

  /** Converts a freshly spawned Enemy into Item 9 with custom chassis, 5-part damage filter, and relentless AI. */
  enlistEnemy(e: Enemy): LiveItem9 {
    e.def = this.def;
    e.isBoss = false; // NO HUD boss health bar, NO slowMoOnDeath!
    e.health = e.maxHealth = ITEM9_TOTAL_PART_HP;
    e.armor = 0;
    e.plates.length = 0;
    e.score = this.def.score;
    e.behaviours = this.behaviours;
    e.attacks = this.attacks;
    e.behaviour = null;
    e.attack = null;
    e.barkAt = Infinity;
    e.footbound = false;

    swapEnemyArchetype(e, this.ctx, 'ot_item9', { clearPlates: true });
    const state = createItem9State();
    const rig = buildItem9Body(e.char, this.ctx);
    const unit: LiveItem9 = {
      enemy: e,
      uid: e.uid,
      state,
      rig,
      huntTarget: this.ctx.player.position.clone(),
      hasHuntTarget: true,
      soundAt: this.elapsed,
      sawTargetAt: this.elapsed,
      climb: new Climb(w => w.enemies.outpost?.routes ?? null),
      leapCooldown: 1.5,
      sparkClock: 0.3,
      huntTalkClock: rand(12, 18),
      overrun: 0,
      lastLimbSparks: 0,
    };

    this.units.set(e, unit);
    this.byUid.set(e.uid, unit);

    // Intercept all incoming damage through Item 9's 5-part health + pulse-shield + armoured-core rules.
    e.damageFilter = (d: DamageInfo) => this.onDamage(unit, d);

    // Emit Overtime lifecycle events (`item9Talk.ts` listens to `overtime:troop` & `overtime:limb`!).
    this.ctx.events.emit('overtime:troop', { troop: 'item9', state: 'arrived', id: e.uid });
    this.syncFact();
    return unit;
  }

  /** Reports an acoustic noise event at `pos` (audible to a headless Item 9 so noise decoys/leads him). */
  hearNoise(pos: THREE.Vector3, radius = 30): void {
    for (const u of this.units.values()) {
      if (!u.state.alive || !u.enemy.alive) continue;
      if (u.state.parts.head.state !== 'destroyed') continue;
      if (u.enemy.position.distanceTo(pos) <= radius) {
        u.huntTarget.copy(pos);
        u.hasHuntTarget = true;
        u.soundAt = this.elapsed;
        this.talk.say(u.uid, 'bySound');
      }
    }
  }

  /** Programmatically damages one of Item 9's parts (used by tests & Test Range visual proofs). */
  damagePart(e: Enemy, zone: Item9HitZone, amount: number, opts: ApplyPartDamageOptions = {}): Item9DamageOutcome | null {
    const u = this.units.get(e);
    if (!u) return null;
    return this.resolvePartHit(u, zone, amount, opts, null);
  }

  /** Programmatically triggers the left-arm pulse shield if ready (useful for Test Range inspection/proofs). */
  triggerShield(e: Enemy): boolean {
    const u = this.units.get(e);
    if (!u) return false;
    const ok = deployPulseShield(u.state);
    if (ok) {
      syncItem9Visuals(u.rig, u.state, this.elapsed, 0.016);
      this.talk.say(u.uid, 'shieldRocket');
    }
    return ok;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.elapsed += dt;
    this.talk.update(dt);

    if (this.units.size === 0) return;

    const physics = this.ctx.physics;
    const player = this.ctx.player;

    for (const [e, u] of this.units) {
      // Detect external cleanup / pool reuse / killAll
      if (e.uid !== u.uid || !e.alive) {
        if (u.state.alive) {
          this.markDead(u);
        }
        syncItem9Visuals(u.rig, u.state, this.elapsed, dt);
        this.units.delete(e);
        this.byUid.delete(u.uid);
        continue;
      }

      // 1. Pulse shield timer & proactive interception of incoming player rockets/grenades/shells
      stepItem9Shield(u.state, dt);
      if (u.state.parts.leftArm.state !== 'destroyed') {
        this.interceptIncomingExplosives(u);
      }

      u.leapCooldown = Math.max(0, u.leapCooldown - dt);
      u.overrun = Math.max(0, u.overrun - dt);

      // 3. Optical 1-wall tracking (when head works) vs sound-only mode (when head destroyed)
      const headWorking = u.state.parts.head.state !== 'destroyed';
      if (headWorking && physics) {
        _v1.copy(e.position).setY(e.position.y + (u.state.parts.legs.state === 'destroyed' ? 0.55 : 1.92));
        const sight = canItem9See(_v1, player.eye, physics, true, ITEM9_NUMBERS.wallsSeen);
        e.hasLos = sight.sees && sight.walls === 0;
        if (sight.sees) {
          u.huntTarget.copy(player.position);
          u.hasHuntTarget = true;
          u.sawTargetAt = this.elapsed;
        }
      } else if (!headWorking) {
        if (this.elapsed - u.soundAt > SOUND_MEMORY_SECONDS) u.hasHuntTarget = false;
        e.hasLos = false;
      }

      // 4. Maintain crawl posture when legs are destroyed
      if (u.state.parts.legs.state === 'destroyed') {
        e.maim.legs = 0;
        e.center.y = e.position.y + 0.45;
      }

      // 5. Periodic ambient hunting voice lines
      u.huntTalkClock -= dt;
      if (u.huntTalkClock <= 0 && !e.dummy) {
        u.huntTalkClock = rand(15, 22);
        this.talk.say(u.uid, headWorking ? 'hunt' : 'bySound');
      }

      // 6. Periodic sparks from destroyed parts so broken limbs read immediately in motion & stills
      u.sparkClock -= dt;
      if (u.sparkClock <= 0) {
        u.sparkClock = rand(0.35, 0.75);
        this.emitDestroyedSparks(u);
      }

      poseItem9(e.char, u.state, moveOf(u));
      // 7. Sync glowing light lines, back core shutters, pulse shield mesh, & cannon charge coil
      syncItem9Visuals(u.rig, u.state, this.elapsed, dt);
    }

    this.syncFact();
  }

  reset(): void {
    for (const u of this.units.values()) {
      u.enemy.damageFilter = null;
      if (u.enemy.char.mesh) u.enemy.char.mesh.visible = true;
      u.enemy.char.root.scale.set(1, 1, 1);
    }
    this.units.clear();
    this.byUid.clear();
    this.talk.reset();
    this.elapsed = 0;
    if (this.factActive) {
      this.factActive = false;
      this.ctx.events.emit('overtime:fact', { fact: 'item9Out', on: false });
    }
  }

  // -----------------------------------------------------------------------------------------------
  // Internal damage, pulse shield interception, sparks, and death
  // -----------------------------------------------------------------------------------------------

  private onDamage(u: LiveItem9, d: DamageInfo): boolean {
    const e = u.enemy;
    // Allow synthetic lab killAll / lethal finish-off damage through cleanly
    if (d.source === 'lab' || d.source === 'item9_fatal') {
      if (u.state.alive) this.markDead(u);
      return true;
    }

    const explosive = d.type === 'explosive' || d.blastKind !== undefined;
    const frontal = isFrontalApproach(e.position, e.yaw, d.from ?? d.point, d.dir);

    let zone: Item9HitZone;
    if (explosive) {
      // Explosives that get past the pulse shield (or strike from behind) hit the exposed core if open,
      // otherwise the nearest intact limb (leftArm -> legs -> rightArm -> head).
      if (u.state.coreOpen && !frontal) zone = 'core';
      else {
        zone = ITEM9_LIMBS.find(p => u.state.parts[p].state !== 'destroyed') ?? (u.state.coreOpen ? 'core' : 'armour');
      }
    } else {
      zone = classifyItem9Hit(d.region, d.point, d.dir, e.position, e.yaw);
    }

    const outcome = this.resolvePartHit(u, zone, d.amount, { explosive, frontal }, d);
    // Let the killing blow pass through DamageModel.run -> DamageModel.kill so EnemyManager kills & ragdolls Item 9 cleanly!
    if (outcome.killed) {
      e.health = 0;
      e.isBoss = false; // Guarantees NO slowMoOnDeath!
      return true;
    }
    // Otherwise absorb inside our 5-part damage model (prevents default torso bleed/stagger/one-shot kills).
    return false;
  }

  private resolvePartHit(
    u: LiveItem9,
    zone: Item9HitZone,
    amount: number,
    opts: ApplyPartDamageOptions,
    d: DamageInfo | null,
  ): Item9DamageOutcome {
    const e = u.enemy;
    const outcome = applyItem9PartDamage(u.state, zone, amount, opts);
    const hitPoint = d?.point ?? e.center;

    if (outcome.blocked) {
      if (outcome.reason === 'pulseShield') {
        this.ctx.fx.sparks(hitPoint, _up, 16, 0x66e6ff);
        this.ctx.audio.play('impact_armor', { position: hitPoint, volume: 0.85, pitch: 1.45 });
        if (outcome.shieldTriggered) this.talk.say(u.uid, 'shieldRocket');
      } else if (outcome.reason === 'armour' || outcome.reason === 'coreLocked') {
        // Armoured ricochet — 0 damage!
        this.ctx.fx.sparks(hitPoint, _up, 6, 0xd4e2ee);
        this.ctx.audio.play('impact_armor', { position: hitPoint, volume: 0.45, pitch: 1.2 });
      }
      syncItem9Visuals(u.rig, u.state, this.elapsed, 0.016);
      return outcome;
    }

    // Valid part hit: sparks + metallic impact sound
    this.ctx.fx.sparks(hitPoint, _up, 9, 0xffcc66);
    this.ctx.audio.play('machine_hit', { position: hitPoint, volume: 0.55, pitch: 0.92 });
    if (amount >= TALK_CUT_DAMAGE) this.talk.cut(u.uid);

    // Keep Enemy.health reflecting sum of parts (purely internal; no HUD bar exists for non-bosses)
    e.health = Math.max(1, item9RemainingHealth(u.state));

    // Emit `overtime:limb` for every part state transition (`working` -> `damaged` -> `destroyed`)
    for (const tr of outcome.transitions) {
      this.ctx.events.emit('overtime:limb', { id: u.uid, part: tr.part, state: tr.to });
      if (tr.to === 'destroyed') {
        this.onPartDestroyed(u, tr.part);
      }
    }

    if (outcome.coreJustOpened && !outcome.killed) {
      this.ctx.hud?.feed?.('ITEM 9 · BACK CORE EXPOSED', '#83e8ff');
      this.ctx.audio.play('steam_burst', { position: e.center, pitch: 1.22, volume: .65 });
    }

    if (outcome.killed) {
      this.markDead(u);
    }

    syncItem9Visuals(u.rig, u.state, this.elapsed, 0.016);
    return outcome;
  }

  private onPartDestroyed(u: LiveItem9, part: Item9Part): void {
    const e = u.enemy;
    const boneIdx = part === 'head' ? B.head
      : part === 'leftArm' ? B.foreArmL
      : part === 'rightArm' ? B.foreArmR
      : part === 'legs' ? B.shinL
      : B.chest;
    const bone = e.char.bones[boneIdx];
    if (bone) bone.getWorldPosition(_v1);
    else _v1.copy(e.center);

    this.ctx.fx.sparks(_v1, _up, 22, 0xffaa33);
    this.ctx.fx.smoke(_v1, 0x262b30, 0.9, 0.65);
    this.ctx.audio.play('metal_plate_destroyed', { position: _v1, volume: 0.85, pitch: 0.85 });

    if (part === 'legs') {
      // Cannot leap any longer; drags himself across the floor while still able to fire `rightArm`.
      e.maim.legs = 0;
      // Keep gravity on if a player knocks the legs out in midair.
      if (e.airborne) e.flightLeft = 0;
    } else if (part === 'head') {
      // Optical sensor dead -> switches to sound-only hunting
      e.hasLos = false;
      u.hasHuntTarget = false;
    } else if (part === 'rightArm') {
      u.rig.chargeVisual = 0;
    }
  }

  private markDead(u: LiveItem9): void {
    u.state.alive = false;
    u.state.shieldActive = 0;
    u.enemy.isBoss = false;
    u.enemy.damageFilter = null;
    syncItem9Visuals(u.rig, u.state, this.elapsed, 0.016);
    this.ctx.events.emit('overtime:troop', { troop: 'item9', state: 'dead', id: u.uid });
    this.syncFact();
  }

  /** Scans live player explosive projectiles heading into Item 9's frontal arc and intercepts them with his pulse shield. */
  private interceptIncomingExplosives(u: LiveItem9): void {
    const combat = this.ctx.combat as unknown as { projectiles?: { all?: readonly Projectile[] } };
    const list = combat?.projectiles?.all;
    if (!list || list.length === 0) return;
    const e = u.enemy;

    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (!p.live || p.team !== 'player') continue;
      if (!p.explosive && p.kind !== 'rocket' && p.kind !== 'grenade' && p.kind !== 'shell') continue;

      const dist = p.position.distanceTo(e.center);
      if (dist > SHIELD_DETECT_RANGE) continue;

      // Must be moving toward Item 9 from the frontal hemisphere
      _v1.subVectors(e.center, p.position);
      const closing = _v1.dot(p.velocity) > 0;
      if (!closing) continue;
      if (!isFrontalApproach(e.position, e.yaw, p.position, p.velocity)) continue;

      if (u.state.shieldActive <= 0 && !deployPulseShield(u.state)) continue;
      if (u.state.shieldActive > ITEM9_NUMBERS.shieldSeconds - 0.05) {
        this.talk.say(u.uid, 'shieldRocket');
      }

      // Intercept the incoming explosive right outside the pulse shield!
      if (dist <= 2.3) {
        p.live = false;
        this.ctx.fx.sparks(p.position, _up, 20, 0x66e6ff);
        this.ctx.fx.smoke(p.position, 0x99d8ff, 0.7, 0.5);
        this.ctx.audio.play('impact_armor', { position: p.position, volume: 0.9, pitch: 1.4 });
      }
    }
  }

  private emitDestroyedSparks(u: LiveItem9): void {
    const e = u.enemy;
    for (const part of ITEM9_PARTS) {
      if (u.state.parts[part].state !== 'destroyed') continue;
      const boneIdx = part === 'head' ? B.head
        : part === 'leftArm' ? B.foreArmL
        : part === 'rightArm' ? B.foreArmR
        : part === 'legs' ? B.shinL
        : B.chest;
      const bone = e.char.bones[boneIdx];
      if (bone) bone.getWorldPosition(_v1);
      else _v1.copy(e.center);
      this.ctx.fx.sparks(_v1, _up, 4, 0xffaa33);
    }
  }

  private syncFact(): void {
    const active = this.aliveCount > 0;
    if (active === this.factActive) return;
    this.factActive = active;
    this.ctx.events.emit('overtime:fact', { fact: 'item9Out', on: active });
  }
}

// -------------------------------------------------------------------------------------------------
// Self-register Item 9 with the Overtime troop registry (`slot: 'loose'`, arrives via `arrive`)
// -------------------------------------------------------------------------------------------------

registerTroop({
  id: 'item9',
  enlist() {
    // Item 9 ignores squad plans (`slot: 'loose'`); he arrives solo through `arrive(at, way)`.
  },
  arrive(at, way) {
    return activeItem9System?.spawn(new THREE.Vector3(at.x, at.y, at.z), way) ?? null;
  },
});
