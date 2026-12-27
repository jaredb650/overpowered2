/**
 * Stage 3E — Weapons Team (Endless Humans: Overtime, #3).
 *
 * Two-man heavy machine gun crew arriving on foot or by fast-rope (never parachute: `ways: ['gate', 'rope']`):
 * - **Gunner** carries the heavy `.50` barrel/receiver assembly horizontally across his shoulders while moving.
 * - **Loader / Assistant** carries the folded M3 steel tripod towering above his shoulders, the folded olive
 *   ballistic shield plate on his back, and bulky olive `.50` ammunition boxes slung at his hips.
 *
 * Mechanics (`plan.ts` `TROOPS.weaponsTeam`):
 * - Selects a deployment spot with a clear firing lane of `>= 25 m` (`laneMin: 25`) using live physics raycasts
 *   against world geometry (`CG.World`).
 * - Takes `4.0 s` (`setupSeconds: 4`) to unpack and level the tripod gun (vulnerable during setup; aborted if
 *   interrupted or crew eliminated before completion).
 * - Places a real mounted heavy gun (`src/vehicles/emplacement.ts`) with its front ballistic shield (flankable
 *   from sides/rear) and elevated anti-air pitch (`pitchMax: 0.95 rad`) so steady fire takes an attack
 *   helicopter's tail off in 6–10 s (`tailOffMin: 6`, `tailOffMax: 10`).
 * - Enforces at most 3 emplaced Weapons Team guns on the map at once (`gunsOnMap: 3`), evicting the oldest
 *   unmanned gun when a 4th deploys.
 * - Loader steps onto the gun if the Gunner falls; when both crew die or break, the gun stays intact and
 *   usable by the player with `E`.
 * - Sets Overtime facts `gunUp` (while an enemy-manned gun is deployed and active) and `playerHasGun`
 *   (while the player mans a captured Weapons Team gun).
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../../characters/rig';
import { CG, type Ctx, type PhysicsSystem } from '../../../../core/contracts';
import { clamp, rand, wrapAngle } from '../../../../core/math';
import { ModelBuilder, ModelMaterials } from '../../../../progression/modelkit';
import type { CallInManager } from '../../../../progression/callins/manager';
import type { Emplacement, Emplacements } from '../../../../vehicles/emplacement';
import type { AiWorld } from '../../../aiWorld';
import type { AttackDef, Behaviour } from '../../../brain';
import type { Enemy } from '../../../Enemy';
import { SOLDIER_BEHAVIOURS } from '../../behaviours';
import type { Outpost } from '../../index';
import { Route } from '../../routes';
import { pose, type Soldier } from '../../soldier';
import { TROOPS } from '../plan';
import { registerTroop } from '../troops';
import { dressSpecialist } from '../../../../characters/elite/specialistKit';
import { SPECIAL } from '../../elite/specialistPlan';
import { survivalBusy } from '../../elite/survivalCore';
import { SURVIVAL_ATTACKS } from '../../elite/survivalShots';
import { ELITE_MOUNT } from '../../../../vehicles/emplacements/elite';

// -------------------------------------------------------------------------------------------------
// Tuned constants (sourced from TROOPS.weaponsTeam.numbers in plan.ts)
// -------------------------------------------------------------------------------------------------

export const WEAPONS_TEAM_SPEC = TROOPS.weaponsTeam.numbers;
/** Seconds the two-man crew must hold unbroken at the chosen lane to unpack and level the tripod gun. */
export const WEAPONS_TEAM_SETUP_SECONDS = WEAPONS_TEAM_SPEC.setupSeconds;
/** Minimum unobstructed firing lane length in metres required for a deployment spot. */
export const WEAPONS_TEAM_LANE_MIN = WEAPONS_TEAM_SPEC.laneMin;
/** Minimum steady-fire seconds to sever an attack helicopter's tail rotor/tail section. */
export const WEAPONS_TEAM_TAIL_OFF_MIN = WEAPONS_TEAM_SPEC.tailOffMin;
/** Maximum steady-fire seconds to sever an attack helicopter's tail rotor/tail section. */
export const WEAPONS_TEAM_TAIL_OFF_MAX = WEAPONS_TEAM_SPEC.tailOffMax;
/** Maximum intact emplaced Weapons Team guns permitted on the map simultaneously. */
export const WEAPONS_TEAM_GUNS_ON_MAP = WEAPONS_TEAM_SPEC.gunsOnMap;
/** Arrival modes allowed for Weapons Team (never parachute). */
export const WEAPONS_TEAM_WAYS = ['gate', 'rope'] as const;

/** Horizontal traverse half-arc (rad) for deployed Weapons Team guns — covers the lane, still flankable. */
export const WEAPONS_TEAM_ARC = Math.PI * 0.48;
/** Max upward pitch (rad) so a captured gun can track and shoot down an attack helicopter overhead. */
export const WEAPONS_TEAM_PITCH_MAX = 0.95;

/** Minimum separation (m) between two Weapons Team gun positions. */
const MIN_GUN_SPACING = 4.5;
/** Pivot height (m) matching `src/vehicles/emplacement.ts` PIVOT (1.28 m). */
const GUN_PIVOT_HEIGHT = 1.28;
/** Gunner stand-back distance (m) matching `src/vehicles/emplacement.ts` STAND_BACK (0.95 m). */
const GUN_STAND_BACK = 0.95;
/** Distance (m) from deployment spot where crew stops to unpack. */
const ARRIVE_RADIUS = 1.7;
/** Maximum distance (m) crew members may drift from the spot while unpacking before setup pauses/aborts. */
const SETUP_HOLD_RADIUS = 3.2;
/** Walking pace multiplier while carrying the heavy tripod & `.50` receiver. */
const CARRY_PACE = 0.72;
/** Nodes an Elite crew's route search may open. */
const ROUTE_BUDGET = 9000;
const ELITE_ARRIVE_RADIUS = 2.4;
/** Seconds the first man of an Elite crew waits for the second to arrive. */
const ELITE_MATE_WAIT = 20;
/** Maximum range (m) an enemy gunner engages targets downrange. */
const GUNNER_ENGAGE_RANGE = 78;
/** Enemy gunner burst cadence (s). */
const BURST_ON = 1.45;
const BURST_OFF = 0.9;
/** Seconds within which a freshly spoken banter line can be cut short (`comms:cut`) when shot. */
const BANTER_CUT_WINDOW = 2.6;
/** Maximum wait (s) for a second crew member to pair with a lone gunner before the gunner proceeds solo. */
const PAIR_WINDOW_SECONDS = 3.5;

// -------------------------------------------------------------------------------------------------
// Visual kit: Gunner (heavy `.50` across shoulders) & Loader (folded tripod + shield + ammo boxes)
// -------------------------------------------------------------------------------------------------

const GUN_STEEL = 0x262b30;
const GUN_RECEIVER = 0x353c43;
const STEEL_BRIGHT = 0x7c8894;
const OLIVE_DRAB = 0x333c27;
const OLIVE_LIGHT = 0x455035;
const SHIELD_PLATE = 0x303827;
const AMMO_STENCIL = 0xb5943a;
const BRASS = 0xb28d34;
const STRAP_DARK = 0x1d2125;
const PAD_KHAKI = 0x6b6249;

export type WeaponsTeamRole = 'gunner' | 'loader';

export interface WeaponsTeamVisuals {
  readonly role: WeaponsTeamRole;
  /** Props kept on after deployment (yoke pad, ear-pro helmet band, brass belt, harness). */
  readonly persistentGroup: THREE.Group;
  /** Heavy carried load hidden once the tripod gun is placed on the ground. */
  readonly carriedGroup: THREE.Group;
  /** Helmet/head gear (heavy gunner ear-defenders + olive team band) attached to `B.head`. */
  readonly headGroup: THREE.Group;
}

interface PostureAnim {
  disarm?(): void;
  rearm?(): void;
}

const visualsByEnemy = new WeakMap<Enemy, WeaponsTeamVisuals>();

/** The Elite crew's add-ons (characters/elite/specialistKit.ts), as the system reads a kit. */
export function dressEliteCrew(e: Enemy, role: WeaponsTeamRole, ctx: Ctx | null, carrying = true): WeaponsTeamVisuals {
  const kit = dressSpecialist(ctx, e.char, role);
  const visuals: WeaponsTeamVisuals = {
    role,
    persistentGroup: kit.hung[0]!.object as THREE.Group,
    headGroup: kit.hung[1]!.object as THREE.Group,
    carriedGroup: kit.carried as THREE.Group,
  };
  visuals.carriedGroup.visible = carrying;
  visualsByEnemy.set(e, visuals);
  const anim = e.char.anim as unknown as PostureAnim | undefined;
  if (carrying) anim?.disarm?.();
  else anim?.rearm?.();
  return visuals;
}
let sharedMats: ModelMaterials | null = null;
let sharedMatsCtx: Ctx | null = null;

function getMaterials(ctx: Ctx): ModelMaterials {
  if (sharedMats && sharedMatsCtx === ctx) return sharedMats;
  sharedMats = new ModelMaterials(ctx);
  sharedMatsCtx = ctx;
  return sharedMats;
}

function makeKitGroup(b: ModelBuilder, mats: ModelMaterials | null, name: string): THREE.Group {
  const g = mats ? mats.group(b, mats.nearby) : new THREE.Group();
  g.name = name;
  return g;
}

/**
 * Builds the modular visual kit for either the Gunner or Loader of a Weapons Team.
 * Designed for crisp readability both up close and at 25 m in Kill House light:
 * - Gunner: ~1.72 m heavy `.50` barrel/receiver/spade-grips carried horizontally across both shoulders.
 * - Loader: 1.15 m folded M3 steel tripod rising well above his shoulders, folded ballistic shield plate,
 *   and oversized olive `.50` ammo boxes with yellow stencil stripes & gleaming brass belt lips at his hips.
 */
export function buildWeaponsTeamVisuals(role: WeaponsTeamRole, ctx: Ctx | null): WeaponsTeamVisuals {
  const mats = ctx?.render?.materials ? getMaterials(ctx) : null;

  // --- Head gear: olive crew helmet band + bulky gun-crew ear defenders ---
  const headB = new ModelBuilder();
  headB
    // Olive crew headband wrapping the helmet rim (distinct from plain dark troopers)
    .cyl(0.128, 0.130, 0.036, 16, role === 'gunner' ? OLIVE_LIGHT : OLIVE_DRAB, { at: [0, 0.125, 0.005] })
    // High-contrast stencil tab on helmet front/side so crew stays readable behind the gun shield
    .box(0.068, 0.022, 0.018, AMMO_STENCIL, { at: [0, 0.132, 0.126] })
    // Heavy steel/olive over-ear hearing protection cups (left + right)
    .box(0.036, 0.082, 0.072, GUN_STEEL, { at: [-0.126, 0.068, 0.004] })
    .box(0.036, 0.082, 0.072, GUN_STEEL, { at: [0.126, 0.068, 0.004] })
    .box(0.014, 0.056, 0.048, AMMO_STENCIL, { at: [-0.144, 0.068, 0.004] })
    .box(0.014, 0.056, 0.048, AMMO_STENCIL, { at: [0.144, 0.068, 0.004] })
    // Over-crown ear-pro steel headband
    .solid(new THREE.TorusGeometry(0.126, 0.0085, 6, 16, Math.PI), STEEL_BRIGHT, { at: [0, 0.085, 0.004] });
  const headGroup = makeKitGroup(headB, mats, `wt_${role}_head`);

  if (role === 'gunner') {
    // Persistent Gunner rig: padded khaki carry yoke + cross-chest brass `.50` belt + spare barrel pouch
    const persistB = new ModelBuilder();
    persistB
      // Padded khaki shoulder yoke cushions (takes the weight of the 38 kg receiver)
      .box(0.115, 0.045, 0.24, PAD_KHAKI, { at: [-0.145, 0.245, -0.015], rot: [0.06, 0, -0.08] })
      .box(0.115, 0.045, 0.24, PAD_KHAKI, { at: [0.145, 0.245, -0.015], rot: [0.06, 0, 0.08] })
      // Rear padded collar bolster
      .box(0.28, 0.055, 0.09, PAD_KHAKI, { at: [0, 0.235, -0.105] })
      // Diagonal brass `.50` cartridge bandolier across chest (strap along diagonal, brass rounds perpendicular)
      .box(0.056, 0.36, 0.018, STRAP_DARK, { at: [0.01, 0.06, 0.146], rot: [0, 0, 0.78] })
      .cyl(0.010, 0.010, 0.054, 6, BRASS, { at: [-0.09, 0.16, 0.159], rot: [0, 0, -0.78] })
      .cyl(0.010, 0.010, 0.054, 6, BRASS, { at: [-0.04, 0.11, 0.159], rot: [0, 0, -0.78] })
      .cyl(0.010, 0.010, 0.054, 6, BRASS, { at: [0.01, 0.06, 0.159], rot: [0, 0, -0.78] })
      .cyl(0.010, 0.010, 0.054, 6, BRASS, { at: [0.06, 0.01, 0.159], rot: [0, 0, -0.78] })
      .cyl(0.010, 0.010, 0.054, 6, BRASS, { at: [0.11, -0.04, 0.159], rot: [0, 0, -0.78] })
      // Olive waist tool & headspace gauge pouch on right hip
      .box(0.13, 0.15, 0.095, OLIVE_DRAB, { at: [-0.19, -0.12, 0.03] })
      .box(0.09, 0.025, 0.02, AMMO_STENCIL, { at: [-0.19, -0.08, 0.08] });

    // Carried Heavy `.50` Machine Gun Barrel & Receiver across shoulders (`y = 0.305`, `z = -0.065`)
    // Runs along X: spade grips on right (-X, -0.68), receiver centered on shoulders, heavy barrel & flash hider on left (+X, +1.04)
    const carryB = new ModelBuilder();
    const gunY = 0.31;
    const gunZ = -0.075;
    carryB
      // Main heavy steel receiver box sitting solidly on the padded shoulder yoke
      .box(0.56, 0.145, 0.135, GUN_RECEIVER, { at: [-0.02, gunY, gunZ] })
      // Top hinged feed cover with ribbing and latch
      .box(0.46, 0.038, 0.118, GUN_STEEL, { at: [-0.02, gunY + 0.086, gunZ] })
      .box(0.10, 0.026, 0.138, STEEL_BRIGHT, { at: [-0.18, gunY + 0.096, gunZ] })
      // Exposed brass feed-tray mouth on front/top of receiver
      .box(0.12, 0.042, 0.045, BRASS, { at: [0.04, gunY + 0.02, gunZ + 0.075] })
      // Olive stencil plate on receiver side
      .box(0.18, 0.052, 0.016, OLIVE_LIGHT, { at: [0.02, gunY - 0.01, gunZ + 0.072] })
      .box(0.12, 0.018, 0.018, AMMO_STENCIL, { at: [0.02, gunY - 0.01, gunZ + 0.076] })
      // Side charging handle knob protruding forward
      .cyl(0.014, 0.014, 0.085, 8, STEEL_BRIGHT, { at: [-0.14, gunY + 0.01, gunZ + 0.10], rot: [Math.PI / 2, 0, 0] })
      .cyl(0.024, 0.024, 0.032, 8, GUN_STEEL, { at: [-0.14, gunY + 0.01, gunZ + 0.145], rot: [Math.PI / 2, 0, 0] })
      // Heavy barrel support trunnion & perforated cooling jacket (+X left shoulder side)
      .cyl(0.056, 0.058, 0.28, 12, GUN_STEEL, { at: [0.39, gunY + 0.006, gunZ], rot: [0, 0, Math.PI / 2] })
      // Cooling jacket accent bands
      .cyl(0.062, 0.062, 0.024, 12, STEEL_BRIGHT, { at: [0.31, gunY + 0.006, gunZ], rot: [0, 0, Math.PI / 2] })
      .cyl(0.062, 0.062, 0.024, 12, STEEL_BRIGHT, { at: [0.47, gunY + 0.006, gunZ], rot: [0, 0, Math.PI / 2] })
      // Long heavy `.50` barrel extending far past left shoulder (unmistakable silhouette at 25 m)
      .cyl(0.032, 0.042, 0.62, 12, GUN_STEEL, { at: [0.78, gunY + 0.006, gunZ], rot: [0, 0, Math.PI / 2] })
      // Conical flared flash hider at muzzle tip (+X = +1.10 m)
      .cyl(0.050, 0.030, 0.13, 12, STEEL_BRIGHT, { at: [1.10, gunY + 0.006, gunZ], rot: [0, 0, Math.PI / 2] })
      // Folded barrel carry handle sticking up near trunnion
      .box(0.032, 0.095, 0.028, STEEL_BRIGHT, { at: [0.32, gunY + 0.095, gunZ] })
      .cyl(0.016, 0.016, 0.14, 8, OLIVE_LIGHT, { at: [0.38, gunY + 0.135, gunZ], rot: [0, 0, Math.PI / 2] })
      // Rear buffer plate + twin vertical spade grips (-X right shoulder side)
      .box(0.065, 0.15, 0.13, GUN_STEEL, { at: [-0.33, gunY, gunZ] })
      .cyl(0.024, 0.024, 0.18, 10, STEEL_BRIGHT, { at: [-0.44, gunY, gunZ], rot: [0, 0, Math.PI / 2] })
      .cyl(0.018, 0.018, 0.18, 8, GUN_STEEL, { at: [-0.52, gunY, gunZ - 0.075] })
      .cyl(0.018, 0.018, 0.18, 8, GUN_STEEL, { at: [-0.52, gunY, gunZ + 0.075] })
      .box(0.035, 0.045, 0.17, STEEL_BRIGHT, { at: [-0.52, gunY + 0.08, gunZ] })
      .box(0.035, 0.045, 0.17, STEEL_BRIGHT, { at: [-0.52, gunY - 0.08, gunZ] })
      // Heavy carry sling straps looping from receiver down over front of both shoulders
      .box(0.044, 0.22, 0.025, STRAP_DARK, { at: [-0.15, 0.19, 0.125], rot: [0.42, 0, 0] })
      .box(0.044, 0.22, 0.025, STRAP_DARK, { at: [0.15, 0.19, 0.125], rot: [0.42, 0, 0] });

    return {
      role,
      persistentGroup: makeKitGroup(persistB, mats, 'wt_gunner_persist'),
      carriedGroup: makeKitGroup(carryB, mats, 'wt_gunner_carried'),
      headGroup,
    };
  }

  // --- Loader / Assistant kit ---
  const persistB = new ModelBuilder();
  persistB
    // Load-bearing olive pack frame harness straps over shoulders & waist
    .box(0.052, 0.34, 0.026, OLIVE_DRAB, { at: [-0.12, 0.11, 0.155] })
    .box(0.052, 0.34, 0.026, OLIVE_DRAB, { at: [0.12, 0.11, 0.155] })
    .box(0.32, 0.052, 0.03, STRAP_DARK, { at: [0, 0.04, 0.158] })
    .box(0.38, 0.058, 0.30, STRAP_DARK, { at: [0, -0.09, 0] })
    // Linked brass `.50` spare belt draped over right shoulder (visible even after tripod is set down)
    .cyl(0.011, 0.011, 0.062, 6, BRASS, { at: [-0.12, 0.22, 0.168], rot: [0, 0, Math.PI / 2] })
    .cyl(0.011, 0.011, 0.062, 6, BRASS, { at: [-0.12, 0.17, 0.172], rot: [0, 0, Math.PI / 2] })
    .cyl(0.011, 0.011, 0.062, 6, BRASS, { at: [-0.12, 0.12, 0.172], rot: [0, 0, Math.PI / 2] })
    .cyl(0.011, 0.011, 0.062, 6, BRASS, { at: [-0.12, 0.07, 0.172], rot: [0, 0, Math.PI / 2] });

  // Carried load: folded M3 steel tripod rising ~0.46 m above shoulders + folded shield plate + two bulky olive `.50` ammo boxes
  const carryB = new ModelBuilder();
  carryB
    // Back pack-frame backing plate
    .box(0.34, 0.44, 0.045, STRAP_DARK, { at: [0, 0.08, -0.175] })
    // Folded olive steel front ballistic shield plate strapped flat to back frame
    .box(0.46, 0.38, 0.036, SHIELD_PLATE, { at: [0, 0.10, -0.215] })
    // Gun slot cutout detail & corner bolts on folded shield
    .box(0.14, 0.08, 0.042, GUN_STEEL, { at: [0, 0.24, -0.215] })
    .box(0.36, 0.034, 0.040, AMMO_STENCIL, { at: [0, -0.02, -0.218] })
    // Folded M3 Steel Tripod: 3 clustered heavy tubular legs rising 0.48 m above shoulder line (distinctive at 25 m!)
    // Center front leg
    .cyl(0.026, 0.028, 1.16, 10, STEEL_BRIGHT, { at: [0, 0.26, -0.285], rot: [0.06, 0, 0.06] })
    // Left rear leg (angled slightly outward)
    .cyl(0.024, 0.026, 1.12, 10, GUN_RECEIVER, { at: [-0.075, 0.24, -0.275], rot: [0.04, 0, 0.14] })
    // Right rear leg (angled slightly outward)
    .cyl(0.024, 0.026, 1.12, 10, GUN_RECEIVER, { at: [0.075, 0.24, -0.275], rot: [0.04, 0, -0.02] })
    // Heavy cast pintle cradle head crowning the folded tripod above the loader's head!
    .cyl(0.062, 0.072, 0.13, 12, GUN_STEEL, { at: [-0.03, 0.80, -0.255] })
    .box(0.18, 0.065, 0.095, STEEL_BRIGHT, { at: [-0.03, 0.86, -0.255] })
    // Traversing & elevating crossbar strapped across middle of folded legs
    .box(0.30, 0.038, 0.042, STEEL_BRIGHT, { at: [0.01, 0.42, -0.275], rot: [0, 0, 0.06] })
    // Three splayed tripod spade feet at bottom (-0.30 m)
    .box(0.11, 0.035, 0.09, GUN_STEEL, { at: [0.04, -0.29, -0.31] })
    .box(0.11, 0.035, 0.09, GUN_STEEL, { at: [-0.14, -0.29, -0.29] })
    .box(0.11, 0.035, 0.09, GUN_STEEL, { at: [0.10, -0.29, -0.29] })
    // Bulky primary `.50` olive steel ammunition box carried in left hand (+X = +0.29 m, handle at wrist/hand)
    .box(0.16, 0.22, 0.34, OLIVE_DRAB, { at: [0.29, -0.50, 0.04], rot: [0.03, 0, -0.04] })
    .box(0.172, 0.034, 0.352, OLIVE_LIGHT, { at: [0.29, -0.39, 0.04], rot: [0.03, 0, -0.04] })
    .box(0.015, 0.044, 0.22, AMMO_STENCIL, { at: [0.375, -0.50, 0.04], rot: [0.03, 0, -0.04] })
    // Brass cartridge feed lip peeking from top of left ammo box + steel carrying handle at hand height
    .box(0.052, 0.026, 0.19, BRASS, { at: [0.29, -0.368, 0.04], rot: [0.03, 0, -0.04] })
    .cyl(0.011, 0.011, 0.16, 8, STEEL_BRIGHT, { at: [0.29, -0.348, 0.04], rot: [Math.PI / 2, 0, 0] })
    // Matching bulky `.50` reserve ammunition box carried in right hand (-X = -0.29 m, handle at wrist/hand)
    .box(0.16, 0.21, 0.33, OLIVE_DRAB, { at: [-0.29, -0.50, 0.02], rot: [0.02, 0, 0.04] })
    .box(0.172, 0.032, 0.342, OLIVE_LIGHT, { at: [-0.29, -0.395, 0.02], rot: [0.02, 0, 0.04] })
    .box(0.015, 0.042, 0.21, AMMO_STENCIL, { at: [-0.375, -0.50, 0.02], rot: [0.02, 0, 0.04] })
    .cyl(0.011, 0.011, 0.15, 8, STEEL_BRIGHT, { at: [-0.29, -0.352, 0.02], rot: [Math.PI / 2, 0, 0] });

  return {
    role,
    persistentGroup: makeKitGroup(persistB, mats, 'wt_loader_persist'),
    carriedGroup: makeKitGroup(carryB, mats, 'wt_loader_carried'),
    headGroup,
  };
}

/**
 * Dresses an enemy body with Gunner or Loader gear via `attachProp(..., true)` so `Character.reset()`
 * cleans everything cleanly upon pool reuse. Safe for both live Overtime squads and Test Range dummies.
 */
export function dressWeaponsTeamMember(
  e: Enemy,
  role: WeaponsTeamRole,
  ctx: Ctx | null,
  carrying = true,
): WeaponsTeamVisuals {
  const existing = visualsByEnemy.get(e);
  if (existing && existing.role === role && existing.persistentGroup.parent) {
    if (existing.carriedGroup.visible !== carrying) {
      existing.carriedGroup.visible = carrying;
      const anim = e.char.anim as unknown as PostureAnim | undefined;
      if (carrying) anim?.disarm?.();
      else anim?.rearm?.();
    }
    return existing;
  }
  const visuals = buildWeaponsTeamVisuals(role, ctx);
  visuals.carriedGroup.visible = carrying;
  e.char.attachProp(B.head, visuals.headGroup, true);
  e.char.attachProp(B.chest, visuals.persistentGroup, true);
  e.char.attachProp(B.chest, visuals.carriedGroup, true);
  visualsByEnemy.set(e, visuals);
  if (carrying) {
    (e.char.anim as unknown as PostureAnim | undefined)?.disarm?.();
  }
  return visuals;
}

/** Builds the temporary ground unpacking tripod + open ammo crate shown during the 4.0 s setup timer. */
function buildSetupProp(ctx: Ctx | null): THREE.Group {
  const mats = ctx?.render?.materials ? getMaterials(ctx) : null;
  const b = new ModelBuilder();
  b
    // Low splayed tripod legs being levelled on the floor
    .cyl(0.022, 0.024, 0.85, 8, STEEL_BRIGHT, { at: [0, 0.32, -0.35], rot: [0.58, 0, 0] })
    .cyl(0.022, 0.024, 0.88, 8, GUN_RECEIVER, { at: [-0.32, 0.32, 0.28], rot: [-0.45, 0, -0.45] })
    .cyl(0.022, 0.024, 0.88, 8, GUN_RECEIVER, { at: [0.32, 0.32, 0.28], rot: [-0.45, 0, 0.45] })
    .cyl(0.065, 0.075, 0.14, 10, GUN_STEEL, { at: [0, 0.62, 0] })
    // Open olive `.50` ammo crate resting beside the tripod feet
    .box(0.24, 0.24, 0.36, OLIVE_DRAB, { at: [0.48, 0.12, 0.12], rot: [0, 0.25, 0] })
    .box(0.08, 0.04, 0.26, BRASS, { at: [0.48, 0.25, 0.12], rot: [0, 0.25, 0] })
    .box(0.02, 0.05, 0.24, AMMO_STENCIL, { at: [0.60, 0.12, 0.12], rot: [0, 0.25, 0] });
  const g = makeKitGroup(b, mats, 'wt_setup_prop');
  ctx?.render?.scene?.add(g);
  return g;
}

function disposeSetupProp(prop: THREE.Group | null): void {
  if (!prop) return;
  prop.removeFromParent();
  prop.traverse(o => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry?.dispose();
  });
}

// -------------------------------------------------------------------------------------------------
// Lane selection (>= 25 m clear firing lane on Kill House, Office, or any map)
// -------------------------------------------------------------------------------------------------

export interface DeploymentSpot {
  readonly pos: THREE.Vector3;
  /** Emplacement yaw (rad): gun fires along `(-sin(yaw), 0, -cos(yaw))`, gunner stands behind at `+sin/+cos`. */
  readonly yaw: number;
  /** Unobstructed firing lane length (m) along `yaw`. */
  readonly laneLength: number;
}

export interface NavFloorProbe {
  groundHeight(x: number, y: number, z: number): number;
  nearest?(p: THREE.Vector3, radius: number, out: THREE.Vector3): boolean;
}

export interface LaneSelectionOptions {
  /** Minimum clear lane length in metres (defaults to `WEAPONS_TEAM_LANE_MIN` = 25). */
  laneMin?: number;
  /** Anchor near where the team entered or currently stands. */
  anchor?: THREE.Vector3;
  /** Preferred threat / player position to bias firing direction toward. */
  threat?: THREE.Vector3 | null;
  /** Existing intact gun positions to stay clear of. */
  existingGuns?: readonly THREE.Vector3[];
  /** Explicit candidate floor spots to test before/alongside map scanning. */
  candidates?: readonly THREE.Vector3[];
  /** Optional world nav system for snapping candidates to walkable ground. */
  nav?: NavFloorProbe | null;
  /** Optional world extent half-size (m) for fallback grid scanning. */
  scanRadius?: number;
  /** Optional grid step (m) for fallback map scan. */
  scanStep?: number;
  /** A last say on each candidate floor point (the Elite crew keeps to ground a man can walk to). */
  accept?: (p: THREE.Vector3) => boolean;
}

const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _stand = new THREE.Vector3();

/**
 * Measures the unobstructed firing lane distance (m) from `pos` facing emplacement yaw `yaw`
 * (`forward = (-sin(yaw), 0, -cos(yaw))`) against static world geometry (`CG.World`).
 * Samples center bore plus narrow ±0.24 m lateral offsets so the team never picks a hairline crack.
 */
export function measureLaneLength(
  pos: THREE.Vector3,
  yaw: number,
  physics: Pick<PhysicsSystem, 'raycast'>,
  maxRange = 64,
): number {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  _dir.set(fx, 0, fz);

  const startOffset = 0.72;
  const rayLen = Math.max(1, maxRange - startOffset);

  // Center bore ray at pivot height.
  _origin.set(pos.x + fx * startOffset, pos.y + GUN_PIVOT_HEIGHT, pos.z + fz * startOffset);
  const centerHit = physics.raycast(_origin, _dir, rayLen, CG.World);
  const centerDist = centerHit ? startOffset + centerHit.distance : maxRange;

  // Narrow shoulder-width clearance rays so the tripod muzzle isn't jammed flush against a wall corner.
  let minShoulder = centerDist;
  for (const s of [-0.24, 0.24]) {
    _origin.set(
      pos.x + fx * startOffset + rx * s,
      pos.y + GUN_PIVOT_HEIGHT,
      pos.z + fz * startOffset + rz * s,
    );
    const hit = physics.raycast(_origin, _dir, rayLen, CG.World);
    const d = hit ? startOffset + hit.distance : maxRange;
    if (d < minShoulder) minShoulder = d;
  }

  return Math.min(centerDist, minShoulder);
}

/**
 * Checks whether `pos` with emplacement yaw `yaw` has solid floor beneath both tripod and gunner `standAt`,
 * clear standing room behind the gun, lateral clearance for tripod legs, and spacing from existing guns.
 */
export function isDeploymentSpotClear(
  pos: THREE.Vector3,
  yaw: number,
  physics: Pick<PhysicsSystem, 'raycast'>,
  existingGuns: readonly THREE.Vector3[] = [],
): boolean {
  for (let i = 0; i < existingGuns.length; i++) {
    if (existingGuns[i]!.distanceToSquared(pos) < MIN_GUN_SPACING * MIN_GUN_SPACING) return false;
  }

  const bx = Math.sin(yaw);
  const bz = Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);

  // 1. Solid floor directly under the tripod.
  _origin.set(pos.x, pos.y + 0.55, pos.z);
  const floorHere = physics.raycast(_origin, _down, 1.05, CG.World);
  if (!floorHere || Math.abs((pos.y + 0.55 - floorHere.distance) - pos.y) > 0.35) return false;

  // 2. Solid floor at the gunner's standAt position (0.95 m behind pivot).
  _stand.set(pos.x + bx * GUN_STAND_BACK, pos.y, pos.z + bz * GUN_STAND_BACK);
  _origin.set(_stand.x, _stand.y + 0.55, _stand.z);
  const floorBehind = physics.raycast(_origin, _down, 1.05, CG.World);
  if (!floorBehind || Math.abs((_stand.y + 0.55 - floorBehind.distance) - pos.y) > 0.35) return false;

  // 3. Unobstructed volume between tripod and 1.35 m behind it so gunner doesn't spawn inside a wall.
  _origin.set(pos.x, pos.y + 0.9, pos.z);
  _dir.set(bx, 0, bz);
  if (physics.raycast(_origin, _dir, 1.35, CG.World)) return false;

  // 4. Lateral clearance (±0.65 m) for tripod feet and shield width.
  _side.set(rx, 0, rz);
  if (physics.raycast(_origin, _side, 0.65, CG.World)) return false;
  _side.set(-rx, 0, -rz);
  if (physics.raycast(_origin, _side, 0.65, CG.World)) return false;

  // 5. Headroom check (at least 1.9 m clear above standAt).
  _origin.set(_stand.x, _stand.y + 0.3, _stand.z);
  _dir.set(0, 1, 0);
  if (physics.raycast(_origin, _dir, 1.75, CG.World)) return false;

  return true;
}

/** Snaps an `(x, yHint, z)` probe onto walkable world floor via nav or physics raycast. */
function snapFloor(
  x: number,
  yHint: number,
  z: number,
  physics: Pick<PhysicsSystem, 'raycast'>,
  nav?: NavFloorProbe | null,
): THREE.Vector3 | null {
  if (nav && typeof nav.groundHeight === 'function') {
    const g = nav.groundHeight(x, yHint + 1.5, z);
    if (!Number.isNaN(g) && Math.abs(g - yHint) <= 2.2) {
      return new THREE.Vector3(x, g, z);
    }
  }
  _origin.set(x, yHint + 1.5, z);
  const hit = physics.raycast(_origin, _down, 3.2, CG.World);
  if (!hit) return null;
  const y = yHint + 1.5 - hit.distance;
  if (Math.abs(y - yHint) > 2.2) return null;
  return new THREE.Vector3(x, y, z);
}

/**
 * Selects the best valid deployment spot on the map that guarantees a clear firing lane `>= laneMin` (25 m).
 * Works against both real maps (Kill House, Office) and synthetic test arenas.
 */
export function selectDeploymentSpot(
  physics: Pick<PhysicsSystem, 'raycast'>,
  opts: LaneSelectionOptions = {},
): DeploymentSpot | null {
  const laneMin = opts.laneMin ?? WEAPONS_TEAM_LANE_MIN;
  const anchor = opts.anchor ?? new THREE.Vector3(0, 0, 0);
  const threat = opts.threat ?? null;
  const existingGuns = opts.existingGuns ?? [];
  const nav = opts.nav ?? null;
  const scanRadius = opts.scanRadius ?? 44;
  const scanStep = opts.scanStep ?? 4;

  // Build candidate floor points: explicit candidates first, then rings around anchor, then map-wide grid.
  const points: THREE.Vector3[] = [];
  const seenKey = new Set<string>();
  const addPoint = (p: THREE.Vector3 | null) => {
    if (!p) return;
    const key = `${Math.round(p.x * 0.5)},${Math.round(p.y)},${Math.round(p.z * 0.5)}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    points.push(p);
  };

  if (opts.candidates) {
    for (let i = 0; i < opts.candidates.length; i++) {
      const c = opts.candidates[i]!;
      addPoint(snapFloor(c.x, c.y, c.z, physics, nav) ?? c.clone());
    }
  }

  // Ring samples around anchor (keeps travel time reasonable when a good lane is nearby).
  addPoint(snapFloor(anchor.x, anchor.y, anchor.z, physics, nav));
  for (const r of [4, 8, 12, 17, 23]) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      addPoint(snapFloor(anchor.x + Math.cos(a) * r, anchor.y, anchor.z + Math.sin(a) * r, physics, nav));
    }
  }

  // Map-wide grid scan so even if anchor is in a cramped corner, we always locate a >= 25 m corridor or yard lane.
  for (let gx = -scanRadius; gx <= scanRadius; gx += scanStep) {
    for (let gz = -scanRadius; gz <= scanRadius; gz += scanStep) {
      addPoint(snapFloor(gx, anchor.y, gz, physics, nav));
    }
  }

  // Test 16 compass headings (every 22.5°) plus direct bearing toward threat.
  const baseAngles: number[] = [];
  for (let i = 0; i < 16; i++) baseAngles.push((i / 16) * Math.PI * 2 - Math.PI);

  let best: DeploymentSpot | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    // Avoid spawning inside an existing gun's footprint early.
    let tooClose = false;
    for (let g = 0; g < existingGuns.length; g++) {
      if (existingGuns[g]!.distanceToSquared(p) < MIN_GUN_SPACING * MIN_GUN_SPACING) {
        tooClose = true;
        break;
      }
    }
    if (tooClose || (opts.accept && !opts.accept(p))) continue;

    const threatYaw = threat ? Math.atan2(-(threat.x - p.x), -(threat.z - p.z)) : null;
    const anglesToTry = threatYaw !== null ? [threatYaw, ...baseAngles] : baseAngles;

    for (let a = 0; a < anglesToTry.length; a++) {
      const yaw = anglesToTry[a]!;
      const laneLength = measureLaneLength(p, yaw, physics, 64);
      if (laneLength < laneMin) continue;
      if (!isDeploymentSpotClear(p, yaw, physics, existingGuns)) continue;

      const travelDist = p.distanceTo(anchor);
      let score = Math.min(laneLength, 48) * 1.15 - travelDist * 0.45;
      if (threat && threatYaw !== null) {
        const threatDist = p.distanceTo(threat);
        const angleDiff = Math.abs(wrapAngle(yaw - threatYaw));
        // Strong preference for aiming downrange toward the threat while keeping stand-off distance >= 12 m.
        score += Math.cos(angleDiff) * 18;
        if (threatDist < 10) score -= (10 - threatDist) * 3.5;
        else if (threatDist <= 38) score += 8;
      }

      if (score > bestScore) {
        bestScore = score;
        best = { pos: p.clone(), yaw, laneLength };
      }
    }
  }

  return best;
}

// -------------------------------------------------------------------------------------------------
// Old-married-couple banter lines (live radio/spoken colour alongside NetTalk)
// -------------------------------------------------------------------------------------------------

const SETUP_BANTER = [
  'Left leg. Your other left.',
  'It was level when I put it down.',
  'Don\'t drop the pintle on my boot again.',
  'Bubble\'s off. Kick the back spade.',
  'You always pick the uneven tile.',
] as const;

const DEPLOYED_BANTER = [
  'Gun\'s up! Stay out of its lane!',
  'Feed tray latched — lane is ours!',
  'Tripod locked. Give me the next tin.',
] as const;

// -------------------------------------------------------------------------------------------------
// WeaponsTeamSystem: manages active teams, 4.0 s setup, 3-gun cap, crew handoff, and Overtime facts
// -------------------------------------------------------------------------------------------------

export type WeaponsTeamState = 'moving' | 'setting_up' | 'deployed' | 'aborted';

export interface DeployedWeaponsGun {
  readonly id: number;
  readonly gun: Emplacement;
  readonly spot: DeploymentSpot;
  readonly deployedAt: number;
}

interface CrewMember {
  readonly soldier: Soldier;
  readonly enemy: Enemy;
  readonly uid: number;
  readonly role: WeaponsTeamRole;
  readonly visuals: WeaponsTeamVisuals;
}

const _goal = new THREE.Vector3();
const _near = new THREE.Vector3();
const _spare = new Route();

/**
 * How an Elite crewman gets to his place: the Elite formation's own walk (real routes, corners cut, men unstuck), handed
 * in by outpost/elite/specialists.ts. The Garrison's crew walks straight, as it always has.
 */
export type CrewWalk = (e: Enemy, w: AiWorld, dt: number, to: THREE.Vector3) => void;
let crewWalk: CrewWalk | null = null;
export function setEliteCrewWalk(walk: CrewWalk | null): void {
  crewWalk = walk;
}

/** What an Elite crewman's hands did before the gun took them. */
const heldAttacks = new WeakMap<Enemy, Enemy['attacks']>();
/** At work he fires nothing of his own: only the survival side's staged shots stay on him (co-op copies play them). */
const CREW_ATTACKS: AttackDef[] = [...SURVIVAL_ATTACKS];

interface ActiveTeam {
  readonly id: number;
  readonly squadId: number;
  /** An Elite Heavy Emplacement Team (outpost/elite): 3 s to set up, the armoured heavy mount, the Elites' rules. */
  readonly elite: boolean;
  /** The Elite gunner's aim: where it trails the target, and this burst's error. */
  aimed: boolean;
  readonly aimPoint: THREE.Vector3;
  readonly aimError: THREE.Vector3;
  readonly createdAt: number;
  state: WeaponsTeamState;
  gunner: CrewMember | null;
  loader: CrewMember | null;
  /** True once a second man joined this team (so we know whether a 2-man pair was formed). */
  paired: boolean;
  spot: DeploymentSpot | null;
  setupElapsed: number;
  setupProp: THREE.Group | null;
  gunRecord: DeployedWeaponsGun | null;
  burstClock: number;
  firingBurst: boolean;
  moveStuckClock: number;
  lastProgressPos: THREE.Vector3;
  /** The Garrison crew's best distance to its place (the farther man's), and the times it has stopped getting nearer. */
  nearest: number;
  stalls: number;
  spokeSetup: boolean;
  lastSpokeAt: number;
  lastSpokeText: string;
  lastSpeaker: CrewMember | null;
}

const teamByEnemy = new WeakMap<Enemy, { team: ActiveTeam; member: CrewMember }>();
let activeWeaponsTeamSystem: WeaponsTeamSystem | null = null;

/** What the faction says as an Elite crew sets up and opens (specialists.ts gives them voices). */
export type CrewTalk = (crewman: Soldier, what: 'setup' | 'set') => void;
let crewTalk: CrewTalk | null = null;
export function setEliteCrewTalk(talk: CrewTalk | null): void {
  crewTalk = talk;
}

/** Dedicated behaviour (priority 4.2: above normal rifle move/hold/aid; below flee/surrender/downed/held). */
const WEAPONS_TEAM_BEHAVIOUR: Behaviour = {
  name: 'weaponsTeam',
  score(e) {
    const link = teamByEnemy.get(e);
    if (!link) return 0;
    const { team, member } = link;
    if (member.uid !== e.uid || !e.alive) return 0;
    if (team.state === 'aborted') return 0;
    if (team.state === 'deployed' && team.gunRecord?.gun.destroyed) return 0;
    return 4.2;
  },
  enter(e) {
    e.mode = 'hold';
    e.face = 'lock';
    // Whatever he was doing before, cowering included: a crewman works his gun on his feet.
    pose(e, 'stand');
  },
  frame(e) {
    const link = teamByEnemy.get(e);
    if (!link) return;
    const { team, member } = link;
    if (member.uid !== e.uid) return;

    if (team.state === 'moving' && team.spot) {
      e.mode = 'point';
      e.face = 'move';
      e.pace = CARRY_PACE;
      const rightX = Math.cos(team.spot.yaw);
      const rightZ = -Math.sin(team.spot.yaw);
      const off = member.role === 'loader' ? 0.85 : 0;
      e.moveTarget.set(
        team.spot.pos.x + rightX * off,
        team.spot.pos.y,
        team.spot.pos.z + rightZ * off,
      );
      return;
    }

    if (team.state === 'setting_up' && team.spot) {
      e.mode = 'hold';
      e.face = 'lock';
      e.yaw = wrapAngle(team.spot.yaw + Math.PI);
      return;
    }

    if (team.state === 'deployed' && team.gunRecord) {
      const gun = team.gunRecord.gun;
      if (gun.occupant === e) {
        e.mode = 'hold';
        e.face = 'lock';
        e.position.copy(gun.standAt);
        e.yaw = wrapAngle(gun.aimYaw + Math.PI);
      } else {
        // Loader stands just beside/behind the shield feeding ammo or moves to standAt when promoting.
        const wantX = team.gunner === member
          ? gun.standAt.x
          : gun.standAt.x + Math.cos(gun.spec.yaw) * 0.88;
        const wantZ = team.gunner === member
          ? gun.standAt.z
          : gun.standAt.z - Math.sin(gun.spec.yaw) * 0.88;
        const dist = Math.hypot(e.position.x - wantX, e.position.z - wantZ);
        if (dist > 0.75) {
          e.mode = 'point';
          e.face = 'move';
          e.pace = 1.0;
          e.moveTarget.set(wantX, gun.standAt.y, wantZ);
        } else {
          e.mode = 'hold';
          e.face = 'lock';
          e.yaw = wrapAngle(gun.aimYaw + Math.PI);
        }
      }
    }
  },
};

const WEAPONS_TEAM_BEHAVIOURS: Behaviour[] = [...SOLDIER_BEHAVIOURS, WEAPONS_TEAM_BEHAVIOUR];

/**
 * The same work for an Elite crewman: on every Elite's list (outpost/elite/specialists.ts) and worth nothing to anyone else.
 * It gives way to everything that happens to a man (rescue, fire, wounds), unlike the Garrison's.
 */
export const eliteCrewBehaviour: Behaviour = {
  ...WEAPONS_TEAM_BEHAVIOUR,
  name: 'eliteCrew',
  score(e) {
    const link = teamByEnemy.get(e);
    if (!link || !link.team.elite || link.member.uid !== e.uid || !e.alive || survivalBusy(link.member.soldier)) return 0;
    const { team } = link;
    return team.state === 'aborted' || (team.state === 'deployed' && team.gunRecord?.gun.destroyed) ? 0 : 3.38;
  },
  frame(e, w, dt) {
    WEAPONS_TEAM_BEHAVIOUR.frame!(e, w, dt);
    const link = teamByEnemy.get(e);
    // On his way to the place with the load: the base frame has named the spot, the formation's walk gets him there.
    if (link?.team.state === 'moving' && link.team.spot && crewWalk) crewWalk(e, w, dt, _goal.copy(e.moveTarget));
  },
};

const _aimTmp = new THREE.Vector3();
const _sightDir = new THREE.Vector3();
const _sightStart = new THREE.Vector3();

function isMemberActive(m: CrewMember | null): m is CrewMember {
  if (!m) return false;
  return m.enemy.uid === m.uid && m.enemy.alive && m.soldier.fighting;
}

export class WeaponsTeamSystem {
  private readonly teams: ActiveTeam[] = [];
  private readonly deployedGuns: DeployedWeaponsGun[] = [];
  private nextTeamId = 1;
  private nextGunId = 1;
  private gunUpFact = false;
  private playerHasGunFact = false;
  private banterIndex = 0;

  constructor(private readonly outpost: Outpost) {
    activeWeaponsTeamSystem = this;
  }

  /** Intact emplaced guns currently owned/placed by Weapons Teams on the map (capped at 3). */
  get guns(): readonly DeployedWeaponsGun[] {
    return this.deployedGuns;
  }

  /** Co-op host snapshot of living Weapons Team crew members, their role, and whether they still carry packed gear. */
  snapshotCrew(): { uid: number; role: WeaponsTeamRole; carrying: boolean }[] {
    const out: { uid: number; role: WeaponsTeamRole; carrying: boolean }[] = [];
    for (let i = 0; i < this.teams.length; i++) {
      const t = this.teams[i]!;
      const carrying = t.state === 'moving' || t.state === 'setting_up';
      for (const m of [t.gunner, t.loader]) {
        if (!m || m.enemy.uid !== m.uid || !m.enemy.alive) continue;
        out.push({ uid: m.uid, role: m.role, carrying: carrying && m.visuals.carriedGroup.visible });
      }
    }
    return out;
  }

  /** Read-only view of deployed Weapons Team guns (for Stage 3N co-op gun replication). */
  get allDeployedGuns(): readonly DeployedWeaponsGun[] {
    return this.deployedGuns;
  }

  /** Number of non-aborted Weapons Teams currently moving, unpacking, or manning a gun. */
  get activeTeamCount(): number {
    let n = 0;
    for (let i = 0; i < this.teams.length; i++) {
      if (this.teams[i]!.state !== 'aborted') n++;
    }
    return n;
  }

  /** True while at least one intact Weapons Team gun is actively enemy-manned. */
  get gunUp(): boolean {
    return this.gunUpFact;
  }

  /** True while the player is actively manning a captured Weapons Team gun. */
  get playerHasGun(): boolean {
    return this.playerHasGunFact;
  }

  /** Resolves the live `Emplacements` manager owned by `CallInManager`. */
  private getEmplacements(): Emplacements | null {
    const prog = this.outpost.w.ctx.progression as unknown as { callInsManager?: CallInManager } | undefined;
    return prog?.callInsManager?.emplacements ?? null;
  }

  /** Enlists a soldier as the Gunner (1st man) or Loader (2nd man) of a Weapons Team. */
  enlist(s: Soldier, overrideSpot?: DeploymentSpot | null): ActiveTeam {
    const { ctx, now } = this.outpost.w;
    const squadId = s.squad?.id ?? -1;
    const elite = !!s.elite;

    // Look for an open team awaiting its Loader in the same squad (or formed very recently).
    let team: ActiveTeam | null = null;
    for (let i = this.teams.length - 1; i >= 0; i--) {
      const candidate = this.teams[i]!;
      if (candidate.elite !== elite || candidate.loader !== null || candidate.state === 'aborted' || candidate.state === 'deployed') continue;
      const sameSquad = squadId >= 0 && candidate.squadId === squadId;
      const recentOpen = !elite && now - candidate.createdAt <= PAIR_WINDOW_SECONDS;
      if (sameSquad || recentOpen) {
        team = candidate;
        break;
      }
    }

    const role: WeaponsTeamRole = team ? 'loader' : 'gunner';
    const visuals = elite ? dressEliteCrew(s.e, role, ctx, true) : dressWeaponsTeamMember(s.e, role, ctx, true);
    const member: CrewMember = { soldier: s, enemy: s.e, uid: s.e.uid, role, visuals };

    if (!team) {
      // An Elite still on his rope or under his canopy has nowhere to walk from yet: his place is picked once he is down.
      const spot = overrideSpot ?? (elite && s.e.pinned ? null : this.pickSpotFor(s.e.position, elite));
      team = {
        id: this.nextTeamId++,
        squadId,
        elite,
        aimed: false,
        aimPoint: new THREE.Vector3(),
        aimError: new THREE.Vector3(),
        createdAt: now,
        state: 'moving',
        gunner: member,
        loader: null,
        paired: false,
        spot,
        setupElapsed: 0,
        setupProp: null,
        gunRecord: null,
        burstClock: 0,
        firingBurst: false,
        moveStuckClock: 0,
        lastProgressPos: s.e.position.clone(),
        nearest: Infinity,
        stalls: 0,
        spokeSetup: false,
        lastSpokeAt: -Infinity,
        lastSpokeText: '',
        lastSpeaker: null,
      };
      this.teams.push(team);
    } else {
      team.loader = member;
      team.paired = true;
      if (overrideSpot) team.spot = overrideSpot;
    }

    // Bind dedicated Weapons Team behaviour without editing squad.ts / behaviours.ts.
    if (elite) {
      // An Elite already has the crew's behaviour on his list. His own gun is on his back until the work is over.
      heldAttacks.set(s.e, s.e.attacks);
      s.e.attacks = CREW_ATTACKS;
      s.elite!.busy = true;
    } else s.e.behaviours = WEAPONS_TEAM_BEHAVIOURS;
    teamByEnemy.set(s.e, { team, member });

    // Emit Overtime troop arrival for BOTH crewmen so OvertimeNet pairs them within SAME_UNIT (1.5 s).
    ctx.events.emit('overtime:troop', { troop: 'weaponsTeam', id: s.e.uid, state: 'arrived' });
    return team;
  }

  /** Per-frame update called from `Outpost.update(dt)`. Zero overhead when no team or gun exists. */
  update(dt: number): void {
    if (this.teams.length === 0 && this.deployedGuns.length === 0) {
      this.syncFacts();
      return;
    }
    const { now } = this.outpost.w;

    // Prune destroyed guns from our map-cap list.
    for (let i = this.deployedGuns.length - 1; i >= 0; i--) {
      if (this.deployedGuns[i]!.gun.destroyed) {
        this.deployedGuns.splice(i, 1);
      }
    }

    for (let i = this.teams.length - 1; i >= 0; i--) {
      const team = this.teams[i]!;
      this.tickTeam(team, dt, now);
      // Clean up teams that are finished (aborted or deployed with destroyed gun and dead crew).
      const gunDead = !team.gunRecord || team.gunRecord.gun.destroyed;
      const crewGone = !isMemberActive(team.gunner) && !isMemberActive(team.loader);
      if ((team.state === 'aborted' || (team.state === 'deployed' && gunDead)) && crewGone) {
        disposeSetupProp(team.setupProp);
        team.setupProp = null;
        this.teams.splice(i, 1);
      }
    }

    this.syncFacts();
  }

  /** Called from `Outpost.onHit` when a soldier takes damage or dies. */
  onHit(s: Soldier, killed: boolean): void {
    const link = teamByEnemy.get(s.e);
    if (!link || link.member.uid !== s.e.uid) return;
    const { team, member } = link;

    if (killed) {
      if (team.lastSpeaker === member) this.cutBanter(team, member);
      this.handleCrewLoss(team, member, 'dead');
    }
  }

  /** Called from `Outpost.onDetach` when a soldier is removed / recycled. */
  onDetach(s: Soldier): void {
    const link = teamByEnemy.get(s.e);
    if (!link || link.member.uid !== s.e.uid) return;
    teamByEnemy.delete(s.e);
    this.handleCrewLoss(link.team, link.member, s.surrendered ? 'captured' : 'dead');
  }

  /** Resets all Weapons Teams, unpacking props, deployed guns, and Overtime facts. */
  reset(): void {
    const emplacements = this.getEmplacements();
    for (let i = 0; i < this.teams.length; i++) {
      const t = this.teams[i]!;
      disposeSetupProp(t.setupProp);
      t.setupProp = null;
      if (t.gunner) teamByEnemy.delete(t.gunner.enemy);
      if (t.loader) teamByEnemy.delete(t.loader.enemy);
    }
    this.teams.length = 0;

    for (let i = 0; i < this.deployedGuns.length; i++) {
      const rec = this.deployedGuns[i]!;
      if (emplacements) emplacements.remove(rec.gun);
      else rec.gun.dispose();
    }
    this.deployedGuns.length = 0;

    if (this.gunUpFact) {
      this.gunUpFact = false;
      this.outpost.w.ctx.events.emit('overtime:fact', { fact: 'gunUp', on: false });
    }
    if (this.playerHasGunFact) {
      this.playerHasGunFact = false;
      this.outpost.w.ctx.events.emit('overtime:fact', { fact: 'playerHasGun', on: false });
    }
    activeWeaponsTeamSystem = this;
  }

  // ---- Internal state machine --------------------------------------------------------------------

  private tickTeam(team: ActiveTeam, dt: number, now: number): void {
    const gunnerOk = isMemberActive(team.gunner);
    const loaderOk = isMemberActive(team.loader);

    // Pre-deployment: both crew (or lone gunner if never paired) are needed to move & set up the gun.
    if (team.state === 'moving') {
      if (!gunnerOk || (team.paired && !loaderOk)) {
        this.abortTeam(team);
        return;
      }
      if (team.elite && this.eliteNotReady(team, now)) {
        team.moveStuckClock = 0;
        return;
      }
      if (!team.spot) {
        team.spot = this.pickSpotFor(team.gunner!.enemy.position, team.elite);
        if (!team.spot) {
          this.abortTeam(team);
          return;
        }
      }

      const gPos = team.gunner!.enemy.position;
      const gDist = Math.hypot(gPos.x - team.spot.pos.x, gPos.z - team.spot.pos.z);
      const lDist = team.loader
        ? Math.hypot(team.loader.enemy.position.x - team.spot.pos.x, team.loader.enemy.position.z - team.spot.pos.z)
        : 0;

      // An Elite crew stops a step further out: a kerb or a crate's corner at the spot does not hold it up.
      const reach = team.elite ? ELITE_ARRIVE_RADIUS : ARRIVE_RADIUS;
      if (gDist <= reach && (!team.loader || lDist <= reach + 1.1)) {
        team.state = 'setting_up';
        team.setupElapsed = 0;
        team.setupProp = buildSetupProp(this.outpost.w.ctx);
        team.setupProp.position.copy(team.spot.pos);
        team.setupProp.rotation.y = team.spot.yaw;
        team.setupProp.scale.set(1, 0.35, 1);
        if (!team.spokeSetup) {
          team.spokeSetup = true;
          if (team.elite) crewTalk?.(team.gunner!.soldier, 'setup');
          else {
            const line = SETUP_BANTER[this.banterIndex++ % SETUP_BANTER.length]!;
            this.speakBanter(team, team.gunner!, line, false);
          }
        }
        return;
      }

      // Guard against stuck navigation: 8 s with no progress picks a fresh lane. An Elite walks a route, so progress is
      // moving at all; the Garrison's crew walks straight, so it is getting nearer (a wall in the way left it shuffling
      // along it for good).
      const farther = Math.max(gDist, lDist);
      if (team.elite ? gPos.distanceToSquared(team.lastProgressPos) > 0.36 : farther < team.nearest - 0.6) {
        team.lastProgressPos.copy(gPos);
        team.nearest = farther;
        team.moveStuckClock = 0;
      } else {
        team.moveStuckClock += dt;
        if (team.moveStuckClock >= 8) {
          team.moveStuckClock = 0;
          team.nearest = Infinity;
          // Stopped twice on the way: the Garrison gives the gun up and fights as riflemen, who find their own way.
          if (!team.elite && ++team.stalls >= 2) {
            this.abortTeam(team);
            return;
          }
          const alt = this.pickSpotFor(gPos, team.elite);
          if (alt) team.spot = alt;
        }
      }
      return;
    }

    if (team.state === 'setting_up') {
      // Interrupt/abort immediately if either crewman dies, flees, surrenders, or is knocked away.
      if (!gunnerOk || (team.paired && !loaderOk) || !team.spot) {
        this.abortTeam(team);
        return;
      }
      const gPos = team.gunner!.enemy.position;
      const gDist = Math.hypot(gPos.x - team.spot.pos.x, gPos.z - team.spot.pos.z);
      const lDist = team.loader
        ? Math.hypot(team.loader.enemy.position.x - team.spot.pos.x, team.loader.enemy.position.z - team.spot.pos.z)
        : 0;
      if (gDist > SETUP_HOLD_RADIUS || (team.loader && lDist > SETUP_HOLD_RADIUS + 0.8)) {
        // Pulled off position: reset setup progress and walk back.
        team.setupElapsed = 0;
        disposeSetupProp(team.setupProp);
        team.setupProp = null;
        team.state = 'moving';
        return;
      }

      // An Elite crewman putting a fire out on himself or dragging a casualty is not setting anything up.
      if (team.elite && [team.gunner, team.loader].some(m => m && survivalBusy(m.soldier))) return;
      const seconds = team.elite ? SPECIAL.emplacement.setupSeconds : WEAPONS_TEAM_SETUP_SECONDS;
      team.setupElapsed += dt;
      if (team.setupProp) {
        const frac = clamp(team.setupElapsed / seconds, 0, 1);
        team.setupProp.scale.set(1, 0.35 + 0.65 * frac, 1);
      }

      if (team.setupElapsed >= seconds) {
        this.finishDeployment(team, now);
      }
      return;
    }

    if (team.state === 'deployed' && team.gunRecord) {
      const gun = team.gunRecord.gun;
      if (gun.destroyed) {
        this.releaseCrewToInfantry(team);
        return;
      }

      // If current enemy gunner is gone or broke nerve, vacate gun immediately.
      if (team.gunner && !gunnerOk) {
        if (gun.occupant === team.gunner.enemy) gun.vacate(team.gunner.enemy);
        team.gunner = null;
      }
      if (team.loader && !loaderOk) {
        if (gun.occupant === team.loader.enemy) gun.vacate(team.loader.enemy);
        team.loader = null;
      }

      // Loader replaces dead Gunner if the gun is not already manned by a player (local or co-op guest).
      const playerOnThisGun = gun.occupant === 'player' || (gun.occupant !== null && gun.remote && !gun.hostile);
      if (!team.gunner && team.loader && loaderOk && !playerOnThisGun) {
        team.gunner = team.loader;
        team.loader = null;
        (team.gunner.enemy.char.anim as unknown as PostureAnim | undefined)?.disarm?.();
        if (team.elite) team.gunner.enemy.attacks = CREW_ATTACKS;
      }

      // If no crew remains alive & fighting, leave the gun intact and unoccupied for the player to press E!
      if (!team.gunner) {
        if (gun.occupant && gun.occupant !== 'player' && !playerOnThisGun) gun.vacate(gun.occupant);
        return;
      }

      // If a player (host or guest) already took the gun, let surviving enemy crew fall back to personal rifle.
      if (playerOnThisGun) {
        this.releaseCrewToInfantry(team);
        return;
      }

      // Put gunner onto the gun once at standAt.
      const gEnemy = team.gunner.enemy;
      // An Elite gunner who has a fire or a casualty to see to lets go of the gun, and comes back to it.
      if (team.elite && survivalBusy(team.gunner.soldier)) {
        if (gun.occupant === gEnemy) gun.vacate(gEnemy);
        return;
      }
      if (gun.occupant !== gEnemy) {
        if (gEnemy.position.distanceTo(gun.standAt) <= 1.35) {
          gun.occupy(gEnemy, true);
          gEnemy.position.copy(gun.standAt);
          gEnemy.yaw = wrapAngle(gun.aimYaw + Math.PI);
        }
        return;
      }

      // Enemy gunner actively aims & fires suppressing bursts downrange.
      if (team.elite) this.operateEliteGun(team, gun, dt);
      else this.operateEnemyGun(team, gun, dt);
    }
  }

  /** An Elite crew is not all down yet, or its second man is still on his way in. */
  private eliteNotReady(team: ActiveTeam, now: number): boolean {
    if (team.gunner?.enemy.pinned || team.loader?.enemy.pinned) return true;
    // The mate who never comes (shot down on the way) is waited for only so long.
    return !team.paired && now - team.createdAt < ELITE_MATE_WAIT
      && !!team.gunner?.soldier.elite?.team?.pending?.some(p => p.special === 'emplacement');
  }

  private finishDeployment(team: ActiveTeam, now: number): void {
    disposeSetupProp(team.setupProp);
    team.setupProp = null;

    const emplacements = this.getEmplacements();
    if (!emplacements || !team.spot) {
      this.abortTeam(team);
      return;
    }

    // Enforce the map-wide cap (`gunsOnMap: 3`): evict oldest unmanned non-player gun first.
    this.enforceGunCap(emplacements);

    const gun = emplacements.place({
      pos: team.spot.pos.clone(),
      yaw: team.spot.yaw,
      arc: WEAPONS_TEAM_ARC,
      level: 1,
      pitchMax: WEAPONS_TEAM_PITCH_MAX,
      ...(team.elite ? { mount: ELITE_MOUNT } : {}),
    });

    if (!gun) {
      this.abortTeam(team);
      return;
    }
    const record: DeployedWeaponsGun = {
      id: this.nextGunId++,
      gun,
      spot: team.spot,
      deployedAt: now,
    };
    this.deployedGuns.push(record);
    team.gunRecord = record;
    team.state = 'deployed';

    // Hide heavy carried props now that the tripod gun is assembled on the floor.
    if (team.gunner) {
      team.gunner.visuals.carriedGroup.visible = false;
      team.gunner.enemy.position.copy(gun.standAt);
      team.gunner.enemy.yaw = wrapAngle(gun.spec.yaw + Math.PI);
      gun.occupy(team.gunner.enemy, true);
    }
    if (team.loader) {
      team.loader.visuals.carriedGroup.visible = false;
      // Loader guards flank with personal rifle while feeding the gun.
      (team.loader.enemy.char.anim as unknown as PostureAnim | undefined)?.rearm?.();
      if (team.elite) this.armLoader(team.loader);
    }

    if (team.gunner) {
      if (team.elite) crewTalk?.(team.gunner.soldier, 'set');
      else {
        const line = DEPLOYED_BANTER[this.banterIndex++ % DEPLOYED_BANTER.length]!;
        this.speakBanter(team, team.gunner, line, true);
      }
    }
    this.syncFacts();
  }

  /** Ensures `this.deployedGuns.length < WEAPONS_TEAM_GUNS_ON_MAP` before placing a new gun. */
  private enforceGunCap(emplacements: Emplacements): void {
    // Drop destroyed entries first.
    for (let i = this.deployedGuns.length - 1; i >= 0; i--) {
      if (this.deployedGuns[i]!.gun.destroyed) this.deployedGuns.splice(i, 1);
    }
    while (this.deployedGuns.length >= WEAPONS_TEAM_GUNS_ON_MAP) {
      // Prefer evicting the oldest unmanned gun; otherwise oldest gun not manned by a player; else oldest.
      let evictIdx = this.deployedGuns.findIndex(r => r.gun.occupant === null);
      if (evictIdx < 0) evictIdx = this.deployedGuns.findIndex(r => r.gun.occupant !== 'player' && !(r.gun.occupant !== null && r.gun.remote && !r.gun.hostile));
      if (evictIdx < 0) evictIdx = 0;

      const evicted = this.deployedGuns.splice(evictIdx, 1)[0]!;
      // Release any team still referencing the evicted gun.
      for (let i = 0; i < this.teams.length; i++) {
        if (this.teams[i]!.gunRecord === evicted) {
          this.teams[i]!.gunRecord = null;
          this.releaseCrewToInfantry(this.teams[i]!);
        }
      }
      emplacements.remove(evicted.gun);
    }
  }

  /** The Elite loader stands by the gun with his own up and firing: his hands are his again, his legs the crew's. */
  private armLoader(loader: CrewMember): void {
    const held = heldAttacks.get(loader.enemy);
    if (held) loader.enemy.attacks = held;
  }

  /**
   * The Elite on the heavy mount: no spread, so his error is where he holds it. One error a burst, an aim that trails a
   * moving target, and a gun that swings no faster than the mount says.
   */
  private operateEliteGun(team: ActiveTeam, gun: Emplacement, dt: number): void {
    const target = this.pickGunTarget(gun);
    if (!target) {
      gun.trigger(false);
      team.firingBurst = false;
      team.aimed = false;
      team.burstClock = 0;
      return;
    }
    if (!team.aimed) {
      team.aimed = true;
      team.aimPoint.copy(target);
    } else team.aimPoint.lerp(target, 1 - Math.exp(-dt / SPECIAL.emplacement.aimLag));
    _aimTmp.copy(team.aimPoint).add(team.aimError);
    gun.aimAt(_aimTmp);
    if (gun.heat.overheated || gun.heat.value > 0.82) {
      team.firingBurst = false;
      team.burstClock = 0;
      gun.trigger(false);
      return;
    }
    team.burstClock += dt;
    if (team.firingBurst) {
      if (team.burstClock >= SPECIAL.emplacement.burstOn) {
        team.firingBurst = false;
        team.burstClock = 0;
      }
    } else if (team.burstClock >= SPECIAL.emplacement.burstOff) {
      team.firingBurst = true;
      team.burstClock = 0;
      const off = SPECIAL.emplacement.aimError;
      team.aimError.set(rand(-off, off), rand(-off, off) * 0.6, rand(-off, off));
    }
    gun.trigger(team.firingBurst);
  }

  private operateEnemyGun(team: ActiveTeam, gun: Emplacement, dt: number): void {
    const target = this.pickGunTarget(gun);
    if (!target) {
      gun.trigger(false);
      team.firingBurst = false;
      team.burstClock = 0;
      return;
    }

    gun.aimAt(target);
    if (gun.heat.overheated || gun.heat.value > 0.78) {
      team.firingBurst = false;
      team.burstClock = 0;
      gun.trigger(false);
      return;
    }

    team.burstClock += dt;
    if (team.firingBurst) {
      if (team.burstClock >= BURST_ON) {
        team.firingBurst = false;
        team.burstClock = 0;
      }
    } else if (team.burstClock >= BURST_OFF) {
      team.firingBurst = true;
      team.burstClock = 0;
    }
    gun.trigger(team.firingBurst);
  }

  private pickGunTarget(gun: Emplacement): THREE.Vector3 | null {
    const { player, allies } = this.outpost.w.ctx;
    if (player.alive && !player.parked && this.canGunSee(gun, player.eye)) {
      return _aimTmp.copy(player.eye).setY(player.position.y + 1.25);
    }
    let best: THREE.Vector3 | null = null;
    let bestD = GUNNER_ENGAGE_RANGE;
    const list = allies?.allies ?? [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i]!;
      if (a.state !== 'up') continue;
      const d = a.body.center.distanceTo(gun.pivot);
      if (d < bestD && this.canGunSee(gun, a.body.center)) {
        bestD = d;
        best = _aimTmp.copy(a.body.center);
      }
    }
    return best;
  }

  private canGunSee(gun: Emplacement, point: THREE.Vector3): boolean {
    _sightDir.subVectors(point, gun.pivot);
    const dist = _sightDir.length();
    if (dist > GUNNER_ENGAGE_RANGE || dist < 1.2) return false;
    const targetYaw = Math.atan2(-_sightDir.x, -_sightDir.z);
    if (Math.abs(wrapAngle(targetYaw - gun.spec.yaw)) > gun.spec.arc) return false;
    _sightDir.multiplyScalar(1 / dist);
    // Start 1.15 m ahead of pivot so the gun's own ballistic shield doesn't block its own sightline.
    _sightStart.copy(gun.pivot).addScaledVector(_sightDir, 1.15);
    return !this.outpost.w.ctx.physics.raycast(_sightStart, _sightDir, Math.max(0.1, dist - 1.5), CG.World);
  }

  private abortTeam(team: ActiveTeam): void {
    if (team.state === 'aborted') return;
    team.state = 'aborted';
    disposeSetupProp(team.setupProp);
    team.setupProp = null;
    this.releaseCrewToInfantry(team);
  }

  private releaseCrewToInfantry(team: ActiveTeam): void {
    const gun = team.gunRecord?.gun ?? null;
    for (const member of [team.gunner, team.loader]) {
      if (!member) continue;
      if (gun && gun.occupant === member.enemy) gun.vacate(member.enemy);
      if (member.enemy.uid === member.uid) {
        member.visuals.carriedGroup.visible = false;
        (member.enemy.char.anim as unknown as PostureAnim | undefined)?.rearm?.();
        if (member.enemy.behaviours === WEAPONS_TEAM_BEHAVIOURS) {
          member.enemy.behaviours = SOLDIER_BEHAVIOURS;
        }
        if (team.elite) {
          const held = heldAttacks.get(member.enemy);
          if (held) member.enemy.attacks = held;
          if (member.soldier.elite) member.soldier.elite.busy = false;
        }
      }
      teamByEnemy.delete(member.enemy);
    }
  }

  private handleCrewLoss(team: ActiveTeam, member: CrewMember, state: 'dead' | 'captured'): void {
    const gun = team.gunRecord?.gun ?? null;
    if (gun && gun.occupant === member.enemy) {
      gun.vacate(member.enemy);
    }
    if (team.gunner === member) team.gunner = null;
    if (team.loader === member) team.loader = null;

    const playerOnGun = gun !== null && (gun.occupant === 'player' || (gun.occupant !== null && gun.remote && !gun.hostile));
    if (team.state === 'moving' || team.state === 'setting_up') {
      this.abortTeam(team);
    } else if (team.state === 'deployed' && !team.gunner && isMemberActive(team.loader) && gun && !gun.destroyed && !playerOnGun) {
      // Promote Loader immediately onto the gun.
      team.gunner = team.loader;
      team.loader = null;
      (team.gunner.enemy.char.anim as unknown as PostureAnim | undefined)?.disarm?.();
      if (team.elite) team.gunner.enemy.attacks = CREW_ATTACKS;
    }

    if (!isMemberActive(team.gunner) && !isMemberActive(team.loader)) {
      this.outpost.w.ctx.events.emit('overtime:troop', { troop: 'weaponsTeam', id: member.uid, state });
    }
    this.syncFacts();
  }

  private pickSpotFor(anchor: THREE.Vector3, reachable = false): DeploymentSpot | null {
    const { ctx } = this.outpost.w;
    const existingPositions = this.deployedGuns
      .filter(r => !r.gun.destroyed)
      .map(r => r.spot.pos);
    const threat = ctx.player?.alive ? ctx.player.position : null;
    const nav = ctx.world?.nav ?? null;
    // An Elite crew keeps to the map's own walkable ground: a lane out over the sea beyond the walls is no use to it.
    const accept = reachable && nav ? (p: THREE.Vector3): boolean => nav.nearest(p, 0.9, _near) && _near.distanceToSquared(p) < 0.9 * 0.9 : undefined;
    const pick = (): DeploymentSpot | null => selectDeploymentSpot(ctx.physics, {
      laneMin: WEAPONS_TEAM_LANE_MIN,
      anchor,
      threat,
      existingGuns: existingPositions,
      nav,
      accept,
    });
    let spot = pick();
    const routes = this.outpost.routes;
    if (!reachable || !routes) return spot;
    // ...and only a place it has a way to the very foot of; a few tries, each ruling out the last.
    for (let i = 0; spot && i < 4; i++) {
      const found = routes.find(anchor, spot.pos, _spare, null, ROUTE_BUDGET) && _spare.count > 0;
      const k = _spare.count - 1;
      if (found && Math.hypot(_spare.x[k]! - spot.pos.x, _spare.z[k]! - spot.pos.z) <= 1.3) return spot;
      existingPositions.push(spot.pos);
      spot = pick();
    }
    // No long lane it can walk to: the gun goes up where the crew stands, facing the player, if there is room for it.
    const yaw = threat ? Math.atan2(-(threat.x - anchor.x), -(threat.z - anchor.z)) : 0;
    return isDeploymentSpotClear(anchor, yaw, ctx.physics, existingPositions) ? { pos: anchor.clone(), yaw, laneLength: measureLaneLength(anchor, yaw, ctx.physics, 64) } : null;
  }

  private syncFacts(): void {
    let enemyGunUp = false;
    let playerOnGun = false;
    for (let i = 0; i < this.deployedGuns.length; i++) {
      const gun = this.deployedGuns[i]!.gun;
      if (gun.destroyed) continue;
      if (gun.occupant === 'player' || (gun.occupant !== null && gun.remote && !gun.hostile)) {
        playerOnGun = true;
      } else if (gun.occupant !== null) {
        enemyGunUp = true;
      }
    }

    const { events } = this.outpost.w.ctx;
    if (enemyGunUp !== this.gunUpFact) {
      this.gunUpFact = enemyGunUp;
      events.emit('overtime:fact', { fact: 'gunUp', on: enemyGunUp });
    }
    if (playerOnGun !== this.playerHasGunFact) {
      this.playerHasGunFact = playerOnGun;
      events.emit('overtime:fact', { fact: 'playerHasGun', on: playerOnGun });
    }
  }

  private speakBanter(team: ActiveTeam, member: CrewMember, text: string, radio: boolean): void {
    const { ctx, now } = this.outpost.w;
    const squadName = member.soldier.squad?.name ?? 'Weapons Team';
    const tag = member.role === 'gunner' ? 'Gunner' : 'Loader';
    const speaker = member.soldier.callsign
      ? `${member.soldier.callsign} (${tag}) · ${squadName}`
      : `${tag} · ${squadName}`;
    team.lastSpokeAt = now;
    team.lastSpokeText = text;
    team.lastSpeaker = member;
    ctx.events.emit('comms:line', {
      kind: 'pinning',
      text,
      squad: squadName,
      speaker,
      enemy: member.enemy,
      position: member.enemy.position,
      row: -1,
      radio,
    });
  }

  private cutBanter(team: ActiveTeam, member: CrewMember): void {
    const { ctx, now } = this.outpost.w;
    // An Elite's lines go through the radio, which cuts a dying man off by itself.
    if (team.elite || now - team.lastSpokeAt > BANTER_CUT_WINDOW || !team.lastSpokeText) return;
    const squadName = member.soldier.squad?.name ?? 'Weapons Team';
    const tag = member.role === 'gunner' ? 'Gunner' : 'Loader';
    const speaker = member.soldier.callsign
      ? `${member.soldier.callsign} (${tag}) · ${squadName}`
      : `${tag} · ${squadName}`;
    const frac = clamp((now - team.lastSpokeAt) / BANTER_CUT_WINDOW, 0.25, 0.85);
    const at = Math.max(4, Math.floor(team.lastSpokeText.length * frac));
    ctx.events.emit('comms:cut', { enemy: member.enemy, speaker, at, radio: false });
    team.lastSpokeAt = -Infinity;
  }
}

/** Registers Weapons Team in Overtime's troop ledger (`plan.ts` `TROOPS.weaponsTeam`, round 15+, gate/rope only). */
export function registerWeaponsTeamTroop(): void {
  registerTroop({
    id: 'weaponsTeam',
    ways: WEAPONS_TEAM_WAYS,
    enlist(s: Soldier) {
      if (activeWeaponsTeamSystem) {
        activeWeaponsTeamSystem.enlist(s);
      } else {
        dressWeaponsTeamMember(s.e, 'gunner', null, true);
      }
    },
  });
}

registerWeaponsTeamTroop();
