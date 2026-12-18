/**
 * Stage 3C — Optic (Endless Humans: Overtime, #19).
 *
 * Cybernetic spotter ("the Augmentation Programme"): one side of the head shaved, a jar-lid sized optical lens
 * set in a steel ring over his right eye, a telemetry cable sweeping behind the ear down to a battery/telemetry
 * pack on his back.
 *
 * Mechanics (`plan.ts` `TROOPS.optic`):
 * - Sees through 1 wall (`wallsSeen: 1`) and ignores smoke completely.
 * - While he lives and holds sight, keeps the squads' shared fix on the player fresh (age <= 1 s, error <= 2 m)
 *   via `outpost.intel.report` and `squad.adopt`, without editing `squad.ts`, `planner.ts`, or `cover.ts`.
 * - Broadcasts live factual radio commentary naming the player's current room/zone, held weapon, and action
 *   (including a cut-off warning line when the player aims directly at him).
 * - His artificial eye renders as a crisp white glowing point visible through walls up to 40 m (`eyeShowsTo: 40`),
 *   hidden beyond 40 m or immediately upon death/capture.
 * - Sets chatter fact `eyeUp` while alive; killing or capturing him stops forced fixes so normal sighting
 *   behaviour restores within 1 s (`restoreWithin: 1`).
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../../characters/rig';
import { CG, type CharacterInstance, type Ctx, type PhysicsSystem, type RayHit } from '../../../../core/contracts';
import type { WeaponId } from '../../../../core/gameplay';
import { clamp } from '../../../../core/math';
import { ModelBuilder, ModelMaterials } from '../../../../progression/modelkit';
import type { Enemy } from '../../../Enemy';
import type { Outpost } from '../../index';
import type { Soldier } from '../../soldier';
import { TROOPS } from '../plan';
import { registerTroop } from '../troops';
import { dressSpecialist, setSpecialistGlow, specialistKitOf } from '../../../../characters/elite/specialistKit';
import { SPECIAL } from '../../elite/specialistPlan';

// -------------------------------------------------------------------------------------------------
// Tuned constants (sourced from TROOPS.optic.numbers in plan.ts)
// -------------------------------------------------------------------------------------------------

export const OPTIC_SPEC = TROOPS.optic.numbers;
/** Maximum allowed shared-fix age while Optic lives (s). */
export const OPTIC_MAX_FIX_AGE = OPTIC_SPEC.fixAge;
/** Maximum allowed shared-fix position error while Optic lives (m). */
export const OPTIC_MAX_FIX_ERROR = OPTIC_SPEC.fixError;
/** Distance up to which Optic's white artificial eye glows through walls (m). */
export const OPTIC_EYE_SHOWS_TO = OPTIC_SPEC.eyeShowsTo;
/** Maximum solid walls Optic can see through. */
export const OPTIC_WALLS_SEEN = OPTIC_SPEC.wallsSeen;
/** Maximum seconds to restore normal sighting once Optic dies. */
export const OPTIC_RESTORE_WITHIN = OPTIC_SPEC.restoreWithin;

/** Cadence (s) for forced shared-fix refreshes — well below `fixAge` (1 s). */
const FIX_INTERVAL = 0.25;
/** Maximum XZ sensor drift (m) applied to Optic's reported fix — strictly <= `fixError` (2 m). */
const SENSOR_JITTER_RADIUS = 0.65;
/** Maximum range (m) at which Optic's augmented lens resolves the player through smoke / 1 wall. */
const OPTIC_SIGHT_RANGE = 80;
/** Maximum thickness (m) of a single wall slab Optic can penetrate. */
const MAX_WALL_THICKNESS = 2.0;
/** Step (m) when marching out of the interior of a solid collider during 1-wall penetration check. */
const WALL_EXIT_STEP = 0.22;
/** Regular radio commentary interval (s) when nothing major just changed. */
const COMMENTARY_INTERVAL = 5.2;
/** Faster commentary interval (s) when the player changes room, weapon, reloads, or aims at Optic. */
const COMMENTARY_REACTIVE_INTERVAL = 1.9;
/** Duration (s) during which killing or hitting Optic cuts off his last radio broadcast with `comms:cut`. */
const SPEAK_CUT_WINDOW = 2.8;
/** Minimum cosine of angle between player aim and vector to Optic to count as "aiming at me" (~14 deg). */
const AIMING_AT_OPTIC_COS = 0.97;
/** Maximum range (m) for "aiming at me" detection. */
const AIMING_AT_OPTIC_RANGE = 45;
/** Eye height offset (m) above an enemy's feet position when head bone world pos isn't sampled. */
const EYE_HEIGHT = 1.62;

// -------------------------------------------------------------------------------------------------
// Visual kit (half-shaved head, jar-lid steel ring lens, cable, telemetry/battery pack, X-ray eye)
// -------------------------------------------------------------------------------------------------

const SKIN_SHAVED = 0xb99680;
const STUBBLE_BAND = 0x7b6659;
const HAIR_DARK = 0x221b17;
const HAIR_HIGHLIGHT = 0x332923;
const STEEL_DARK = 0x2b323a;
const STEEL_MID = 0x4c5864;
const STEEL_BRIGHT = 0x8d9aa6;
const CABLE_RUBBER = 0x181c22;
const PACK_BODY = 0x252d35;
const PACK_CELL = 0x3e4b56;
const STRAP_DARK = 0x1b2026;
const LENS_GLASS = 0xcceeff;
const EYE_WHITE = 0xffffff;
const LED_CYAN = 0xc8f4ff;

export interface OpticVisuals {
  readonly headGroup: THREE.Group;
  readonly chestGroup: THREE.Group;
  readonly eyeGlow: THREE.Group;
  readonly eyeCore: THREE.Mesh;
  readonly eyeHalo: THREE.Sprite;
  readonly activeLeds: THREE.Object3D[];
  /** How many times the ordinary size the point through walls is drawn (the Elite Panoptic's is bigger). */
  readonly size?: number;
}

interface StandaloneOptic {
  readonly enemy: Enemy;
  readonly uid: number;
  readonly visuals: OpticVisuals;
}

const standaloneOptics: StandaloneOptic[] = [];
const visualsByEnemy = new WeakMap<Enemy, OpticVisuals>();
let sharedHaloTex: THREE.CanvasTexture | null = null;
let sharedMats: ModelMaterials | null = null;
let sharedMatsCtx: Ctx | null = null;

function getHaloTexture(): THREE.CanvasTexture | null {
  if (sharedHaloTex) return sharedHaloTex;
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.48, 'rgba(220, 245, 255, 0.42)');
  grad.addColorStop(0.78, 'rgba(180, 230, 255, 0.10)');
  grad.addColorStop(1.0, 'rgba(180, 230, 255, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  sharedHaloTex = new THREE.CanvasTexture(canvas);
  sharedHaloTex.needsUpdate = true;
  return sharedHaloTex;
}

function getMaterials(ctx: Ctx): ModelMaterials {
  if (sharedMats && sharedMatsCtx === ctx) return sharedMats;
  sharedMats = new ModelMaterials(ctx);
  sharedMatsCtx = ctx;
  return sharedMats;
}

/**
 * Pure visibility predicate for Optic's through-wall white eye glow (`eyeShowsTo: 40`).
 * Active only while Optic is alive and within `OPTIC_EYE_SHOWS_TO` metres of the viewer.
 */
export function isEyeGlowVisible(alive: boolean, distanceMeters: number, maxRange = OPTIC_EYE_SHOWS_TO): boolean {
  return alive && distanceMeters >= 0 && distanceMeters <= maxRange;
}

/**
 * Builds Optic's modular visual kit:
 * - Head prop (`B.head`): half-shaved head (shaved right side + surgical mounting flange vs cropped dark hair
 *   on left side), jar-lid sized optical lens in a machined steel ring over the right eye, upper cable sweeping
 *   behind the right ear down the neck.
 * - Chest/back prop (`B.chest`): lower cable into a ruggedized steel battery & telemetry pack with cooling fins,
 *   harness straps, short telemetry stub aerial, and status LED.
 * - Through-wall white eye glow (`eyeGlow` child of `headGroup`): depthTest-off white core + soft halo sprite.
 */
export function buildOpticVisuals(ctx: Ctx | null): OpticVisuals {
  const mats = ctx?.render?.materials ? getMaterials(ctx) : null;
  const makeGroup = (b: ModelBuilder): THREE.Group => {
    if (mats) return mats.group(b, mats.nearby);
    // Headless unit test fallback without a renderer.
    const g = new THREE.Group();
    g.name = 'optic_headless';
    return g;
  };

  // --- 1. Head assembly: half-shaved scalp, hair, jar-lid steel-ring lens, upper cable ---
  // Humanoid head bone `B.head` has skull centered near (0, 0.09, 0.008) with radius ~0.112.
  const headB = new ModelBuilder();
  const skullY = 0.092;
  const skullZ = 0.006;

  // Left half (+X, phi in [PI/2, 3*PI/2]): slightly thicker dark cropped hair dome hugging the left skull.
  headB
    .solid(
      new THREE.SphereGeometry(0.119, 14, 10, Math.PI * 0.5, Math.PI, 0, Math.PI * 0.62),
      HAIR_DARK,
      { at: [0.002, skullY, skullZ], scale: [1.02, 1.07, 1.08] },
    )
    // Secondary slightly layered crop tuft over the left crown/side for organic silhouette
    .solid(
      new THREE.SphereGeometry(0.123, 10, 7, Math.PI * 0.62, Math.PI * 0.72, 0.08, Math.PI * 0.42),
      HAIR_HIGHLIGHT,
      { at: [0.004, skullY + 0.003, skullZ - 0.002], scale: [1.02, 1.06, 1.06] },
    );

  // Right half (-X, phi in [-PI/2, PI/2]): tighter shaved bare/stubble scalp dome so the hair/shaved step reads cleanly.
  headB
    .solid(
      new THREE.SphereGeometry(0.112, 14, 10, -Math.PI * 0.5, Math.PI, 0, Math.PI * 0.58),
      SKIN_SHAVED,
      { at: [-0.001, skullY, skullZ], scale: [1.0, 1.06, 1.06] },
    )
    // Shaved stubble parting ridge curving over the crown along the sagittal line (x = 0)
    .solid(
      new THREE.TorusGeometry(0.116, 0.0065, 6, 16, Math.PI * 0.92),
      STUBBLE_BAND,
      { at: [0, skullY + 0.004, skullZ], rot: [0, Math.PI / 2, -0.08], scale: [1.06, 1.06, 1.0] },
    )
    // Curved bolted steel cranial strap hugging the shaved right temple from brow to behind ear
    .solid(
      new THREE.TorusGeometry(0.115, 0.011, 6, 14, Math.PI * 0.78),
      STEEL_MID,
      { at: [0, skullY + 0.014, skullZ], rot: [Math.PI / 2, 0.08, Math.PI * 0.58], scale: [1.01, 1.07, 1.0] },
    )
    // Titanium cranial anchor bolts seated along the shaved right side
    .cyl(0.0085, 0.0085, 0.016, 6, STEEL_BRIGHT, { at: [-0.114, skullY + 0.018, skullZ + 0.044], rot: [0, 0.35, Math.PI / 2] })
    .cyl(0.0085, 0.0085, 0.016, 6, STEEL_BRIGHT, { at: [-0.116, skullY + 0.015, skullZ - 0.014], rot: [0, -0.1, Math.PI / 2] })
    .cyl(0.0085, 0.0085, 0.016, 6, STEEL_BRIGHT, { at: [-0.104, skullY + 0.010, skullZ - 0.068], rot: [0, -0.55, Math.PI / 2] })
    .cyl(0.008, 0.008, 0.014, 6, STEEL_BRIGHT, { at: [-0.022, skullY + 0.048, skullZ + 0.106], rot: [Math.PI / 2, 0, 0] });

  // Jar-lid sized optical lens in heavy machined steel ring squarely over right eye (-X, +Z).
  // Diameter ~11.2 cm (radius 0.056 m) so it reads unmistakably as a jar-lid lens at close-up and 25 m.
  const lensX = -0.046;
  const lensY = 0.092;
  const lensZ = 0.108;
  headB
    // Base mounting flange seated into right orbital socket
    .cyl(0.058, 0.061, 0.026, 16, STEEL_DARK, { at: [lensX, lensY, lensZ - 0.008], rot: [Math.PI / 2, 0, 0] })
    // Heavy machined steel outer ring (jar-lid rim)
    .cyl(0.056, 0.058, 0.042, 18, STEEL_MID, { at: [lensX, lensY, lensZ + 0.015], rot: [Math.PI / 2, 0, 0] })
    // Bright chamfered steel bezel ring at front lip
    .solid(
      new THREE.TorusGeometry(0.051, 0.0065, 8, 20),
      STEEL_BRIGHT,
      { at: [lensX, lensY, lensZ + 0.038] },
    )
    // Recessed matte black inner optical barrel
    .cyl(0.045, 0.045, 0.016, 16, CABLE_RUBBER, { at: [lensX, lensY, lensZ + 0.032], rot: [Math.PI / 2, 0, 0] })
    // Top glare hood / rangefinder lip over the lens
    .box(0.078, 0.014, 0.044, STEEL_DARK, { at: [lensX, lensY + 0.053, lensZ + 0.024], rot: [0.08, 0, 0] })
    // Side focus dial on outer temple edge of the steel ring
    .cyl(0.014, 0.014, 0.020, 8, STEEL_BRIGHT, { at: [lensX - 0.058, lensY + 0.004, lensZ + 0.016], rot: [0, 0, Math.PI / 2] })
    // Four clamping bolts around the steel ring face
    .cyl(0.0055, 0.0055, 0.010, 6, STEEL_BRIGHT, { at: [lensX + 0.036, lensY + 0.036, lensZ + 0.039], rot: [Math.PI / 2, 0, 0] })
    .cyl(0.0055, 0.0055, 0.010, 6, STEEL_BRIGHT, { at: [lensX - 0.036, lensY + 0.036, lensZ + 0.039], rot: [Math.PI / 2, 0, 0] })
    .cyl(0.0055, 0.0055, 0.010, 6, STEEL_BRIGHT, { at: [lensX + 0.036, lensY - 0.036, lensZ + 0.039], rot: [Math.PI / 2, 0, 0] })
    .cyl(0.0055, 0.0055, 0.010, 6, STEEL_BRIGHT, { at: [lensX - 0.036, lensY - 0.036, lensZ + 0.039], rot: [Math.PI / 2, 0, 0] })
    // Recessed dark-tinted optical glass dome + crisp bright white focal pupil (kept controlled so close-up bezel stays sharp)
    .solid(new THREE.SphereGeometry(0.041, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), 0x264458, {
      at: [lensX, lensY, lensZ + 0.030],
      rot: [Math.PI / 2, 0, 0],
      scale: [1, 0.42, 1],
    })
    .glow(new THREE.CylinderGeometry(0.028, 0.032, 0.006, 16), LENS_GLASS, 1.05, { at: [lensX, lensY, lensZ + 0.039], rot: [Math.PI / 2, 0, 0] })
    .glow(new THREE.SphereGeometry(0.012, 10, 8), EYE_WHITE, 2.2, { at: [lensX, lensY, lensZ + 0.042] });

  // Upper armored telemetry cable: exits outer-lower edge of lens ring, sweeps behind right ear down neck.
  headB
    // Strain-relief gland on outer lower edge of lens ring
    .cyl(0.012, 0.010, 0.030, 8, STEEL_BRIGHT, { at: [lensX - 0.056, lensY - 0.018, lensZ - 0.002], rot: [0.35, 0.25, 1.15] })
    // Cable segment 1: temple sweep backward
    .cyl(0.0105, 0.0105, 0.102, 8, CABLE_RUBBER, { at: [-0.112, lensY - 0.020, 0.056], rot: [1.55, 0.08, -0.14] })
    // Cable clamp behind temple
    .cyl(0.0135, 0.0135, 0.018, 8, STEEL_MID, { at: [-0.116, lensY - 0.024, 0.002], rot: [1.45, 0.12, -0.1] })
    // Cable segment 2: loops behind right ear
    .cyl(0.0105, 0.0105, 0.095, 8, CABLE_RUBBER, { at: [-0.112, lensY - 0.038, -0.046], rot: [1.18, -0.18, 0.22] })
    // Cable segment 3: drops behind right ear down neck toward right shoulder & pack
    .cyl(0.0105, 0.0105, 0.120, 8, CABLE_RUBBER, { at: [-0.104, -0.004, -0.082], rot: [0.32, 0, -0.12] });

  const headGroup = makeGroup(headB);
  headGroup.name = 'optic_head_kit';

  // --- 2. Through-wall white eye glow (depthTest: false, visible <= 40 m while alive) ---
  const eyeGlow = new THREE.Group();
  eyeGlow.name = 'optic_eye_glow';
  eyeGlow.position.set(lensX, lensY, lensZ + 0.046);

  const coreMat = new THREE.MeshBasicMaterial({
    color: EYE_WHITE,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const eyeCore = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), coreMat);
  eyeCore.renderOrder = 1000;
  eyeCore.frustumCulled = false;
  eyeGlow.add(eyeCore);

  const haloTex = getHaloTexture();
  const haloMat = new THREE.SpriteMaterial({
    color: EYE_WHITE,
    ...(haloTex ? { map: haloTex } : {}),
    transparent: true,
    opacity: 0.80,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const eyeHalo = new THREE.Sprite(haloMat);
  eyeHalo.scale.setScalar(0.12);
  eyeHalo.renderOrder = 999;
  eyeHalo.frustumCulled = false;
  eyeGlow.add(eyeHalo);

  headGroup.add(eyeGlow);

  // --- 3. Back battery & telemetry pack + lower cable + harness straps (`B.chest`) ---
  const chestB = new ModelBuilder();
  chestB
    // Main ruggedized steel pack housing on upper/mid back
    .box(0.28, 0.36, 0.13, PACK_BODY, { at: [0, 0.08, -0.195] })
    // Twin cylindrical battery cells recessed on left/right sides of pack
    .cyl(0.044, 0.044, 0.27, 10, PACK_CELL, { at: [-0.125, 0.06, -0.205] })
    .cyl(0.044, 0.044, 0.27, 10, PACK_CELL, { at: [0.125, 0.06, -0.205] })
    // Steel end caps on battery cells
    .cyl(0.047, 0.047, 0.026, 10, STEEL_BRIGHT, { at: [-0.125, 0.195, -0.205] })
    .cyl(0.047, 0.047, 0.026, 10, STEEL_BRIGHT, { at: [0.125, 0.195, -0.205] })
    .cyl(0.047, 0.047, 0.026, 10, STEEL_MID, { at: [-0.125, -0.075, -0.205] })
    .cyl(0.047, 0.047, 0.026, 10, STEEL_MID, { at: [0.125, -0.075, -0.205] })
    // Heat-sink cooling ribs across pack backplate
    .box(0.18, 0.016, 0.032, STEEL_MID, { at: [0, 0.17, -0.265] })
    .box(0.18, 0.016, 0.032, STEEL_MID, { at: [0, 0.12, -0.265] })
    .box(0.18, 0.016, 0.032, STEEL_MID, { at: [0, 0.07, -0.265] })
    .box(0.18, 0.016, 0.032, STEEL_MID, { at: [0, 0.02, -0.265] })
    // Top telemetry transceiver hump + stub aerial rising slightly above shoulder line (reads at 25 m)
    .box(0.14, 0.075, 0.095, STEEL_DARK, { at: [-0.04, 0.285, -0.185] })
    .cyl(0.011, 0.015, 0.28, 8, STEEL_BRIGHT, { at: [-0.085, 0.44, -0.185], rot: [0.06, 0, 0.08] })
    .cyl(0.018, 0.018, 0.03, 8, STEEL_MID, { at: [-0.075, 0.565, -0.178], rot: [0.06, 0, 0.08] })
    // Lower armored cable sweeping from right neck/collar into top-right gland of battery pack
    .cyl(0.012, 0.012, 0.15, 8, CABLE_RUBBER, { at: [-0.112, 0.28, -0.108], rot: [0.58, 0.1, 0.16] })
    .cyl(0.016, 0.016, 0.026, 8, STEEL_BRIGHT, { at: [-0.105, 0.232, -0.158], rot: [0.42, 0, 0.1] })
    // Shoulder harness & belt straps tying the pack onto the trooper's torso
    .box(0.048, 0.035, 0.34, STRAP_DARK, { at: [-0.11, 0.25, -0.01], rot: [0.06, 0, 0] })
    .box(0.048, 0.035, 0.34, STRAP_DARK, { at: [0.11, 0.25, -0.01], rot: [0.06, 0, 0] })
    .box(0.36, 0.045, 0.032, STRAP_DARK, { at: [0, -0.08, -0.14] })
    .box(0.036, 0.045, 0.28, STRAP_DARK, { at: [-0.175, -0.08, -0.01] })
    .box(0.036, 0.045, 0.28, STRAP_DARK, { at: [0.175, -0.08, -0.01] });

  const chestGroup = makeGroup(chestB);
  chestGroup.name = 'optic_pack_kit';

  // Separate status LED bar on the pack so it can go dark immediately when Optic dies.
  const activeLeds: THREE.Object3D[] = [];
  const ledMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.022, 0.016),
    new THREE.MeshBasicMaterial({ color: LED_CYAN, toneMapped: false }),
  );
  ledMesh.position.set(0, -0.045, -0.264);
  chestGroup.add(ledMesh);
  activeLeds.push(ledMesh);

  const aerialTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.016, 8, 6),
    new THREE.MeshBasicMaterial({ color: EYE_WHITE, toneMapped: false }),
  );
  aerialTip.position.set(-0.072, 0.585, -0.174);
  chestGroup.add(aerialTip);
  activeLeds.push(aerialTip);

  return { headGroup, chestGroup, eyeGlow, eyeCore, eyeHalo, activeLeds };
}

interface HeadgearCharacter extends CharacterInstance {
  shedHeadgear?(out: THREE.Object3D[]): number;
}

const _shedScratch: THREE.Object3D[] = [];

/**
 * Strips the trooper's helmet & head armor plate and fits Optic's visual kit onto `e`.
 * Safe to call both from Overtime's `enlist(s)` and from the Test Range Lab button.
 */
export function dressOptic(e: Enemy, ctx: Ctx | null): OpticVisuals {
  const existing = visualsByEnemy.get(e);
  if (existing && existing.headGroup.parent) return existing;

  // Remove baked trooper helmet (automatically restored by Character.restoreHeadgear on pool reset).
  const hc = e.char as HeadgearCharacter;
  if (hc.shedHeadgear) {
    _shedScratch.length = 0;
    hc.shedHeadgear(_shedScratch);
    _shedScratch.length = 0;
  }

  // Strip any head armor plate so Optic's exposed half-shaved head has no invisible helmet plate.
  bareHead(e);

  const visuals = buildOpticVisuals(ctx);
  e.char.attachProp(B.head, visuals.headGroup, true);
  e.char.attachProp(B.chest, visuals.chestGroup, true);
  visualsByEnemy.set(e, visuals);

  // Track for standalone eye-glow updates (Test Range / non-Outpost scenes).
  standaloneOptics.push({ enemy: e, uid: e.uid, visuals });
  return visuals;
}

/** The Panoptic's point through walls against the Garrison Optic's: a red one reads smaller than a white one. */
const PANOPTIC_POINT = 2.4;

function bareHead(e: Enemy): void {
  if (!e.plates) return;
  for (let i = e.plates.length - 1; i >= 0; i--) {
    const p = e.plates[i]!;
    if (!p.spec.regions.includes('head')) continue;
    if (p.mesh) {
      p.mesh.visible = false;
      if (!p.worn) p.mesh.removeFromParent();
    }
    e.plates.splice(i, 1);
  }
}

/**
 * The Elite Panoptic's kit (characters/elite/specialistKit.ts): helmet off, three lenses, a red point through walls. His
 * head is as bare as the Garrison Optic's.
 */
export function dressPanoptic(e: Enemy, ctx: Ctx | null): OpticVisuals {
  const existing = visualsByEnemy.get(e);
  if (existing && existing.headGroup.parent) return existing;
  const kit = dressSpecialist(ctx, e.char, 'panoptic');
  bareHead(e);
  const eye = kit.eye!;
  const visuals: OpticVisuals = {
    headGroup: kit.hung[0]!.object as THREE.Group,
    chestGroup: kit.hung[2]!.object as THREE.Group,
    eyeGlow: eye.group,
    eyeCore: eye.core,
    eyeHalo: eye.halo,
    activeLeds: [],
    size: PANOPTIC_POINT,
  };
  visualsByEnemy.set(e, visuals);
  standaloneOptics.push({ enemy: e, uid: e.uid, visuals });
  return visuals;
}

/** What the faction says and does as a Panoptic watches (specialists.ts): a fix called, a grenade asked for. */
export interface PanopticHooks {
  sees(panoptic: Soldier): void;
  throughWall(panoptic: Soldier): void;
}
let panopticHooks: PanopticHooks | null = null;
export function setPanopticHooks(hooks: PanopticHooks | null): void {
  panopticHooks = hooks;
}

const _eyePos = new THREE.Vector3();

/** Updates a single Optic's through-wall white eye glow and pack LEDs against `cameraPos`. */
export function syncOpticGlow(visuals: OpticVisuals, alive: boolean, cameraPos: THREE.Vector3): boolean {
  if (!alive) {
    visuals.eyeGlow.visible = false;
    for (let i = 0; i < visuals.activeLeds.length; i++) visuals.activeLeds[i]!.visible = false;
    return false;
  }
  visuals.eyeGlow.getWorldPosition(_eyePos);
  const dist = _eyePos.distanceTo(cameraPos);
  const show = isEyeGlowVisible(true, dist, OPTIC_EYE_SHOWS_TO);
  visuals.eyeGlow.visible = show;
  if (show) {
    // Keep the eye a crisp pinpoint up close (preserving steel bezel detail) and clearly readable through walls to 40 m.
    const haloScale = clamp(0.06 + dist * 0.012, 0.06, 0.52);
    const coreScale = clamp(0.7 + dist * 0.038, 0.7, 2.2);
    visuals.eyeHalo.scale.setScalar(haloScale * (visuals.size ?? 1));
    visuals.eyeCore.scale.setScalar(coreScale * (visuals.size ?? 1));
  }
  for (let i = 0; i < visuals.activeLeds.length; i++) visuals.activeLeds[i]!.visible = true;
  return show;
}

/**
 * Per-frame eye-glow update for every dressed Optic (works in Overtime, Outpost, and Test Range).
 * Called once per frame from `EnemyManager.update`. Zero work when no Optic is dressed.
 */
export function updateOpticGlows(ctx: Ctx): void {
  if (standaloneOptics.length === 0) return;
  const camPos = ctx.render?.camera?.position ?? ctx.player.eye;
  for (let i = standaloneOptics.length - 1; i >= 0; i--) {
    const rec = standaloneOptics[i]!;
    const stillSame = rec.enemy.uid === rec.uid;
    if (!stillSame || !rec.visuals.headGroup.parent) {
      standaloneOptics.splice(i, 1);
      continue;
    }
    const alive = rec.enemy.alive;
    syncOpticGlow(rec.visuals, alive, camPos);
    if (!alive) {
      standaloneOptics.splice(i, 1);
    }
  }
}

/** Clears standalone Optic glow tracking (used on reset / tests). */
export function clearStandaloneOptics(): void {
  standaloneOptics.length = 0;
}

/** Co-op host snapshot of standalone dressed Optics (including Test Range / direct dressOptic calls). */
export function snapshotStandaloneOptics(): { uid: number; eyeGlow: boolean }[] {
  const out: { uid: number; eyeGlow: boolean }[] = [];
  for (let i = 0; i < standaloneOptics.length; i++) {
    const rec = standaloneOptics[i]!;
    if (rec.enemy.uid !== rec.uid || !rec.enemy.alive) continue;
    out.push({ uid: rec.uid, eyeGlow: true });
  }
  return out;
}

// -------------------------------------------------------------------------------------------------
// 1-Wall & Smoke Vision
// -------------------------------------------------------------------------------------------------

export interface OpticSightResult {
  readonly sees: boolean;
  /** Number of solid walls between Optic and target (0, 1, or 2+ when blocked). */
  readonly walls: number;
  readonly distance: number;
}

const _rayDir = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();

/**
 * Checks whether Optic can see `targetPos` from `eyePos` through smoke and up to `maxWalls` solid walls.
 * Smoke is ignored entirely. Handles solid box colliders (where starting inside a collider returns `distance === 0`),
 * hollow double-faced walls (ignoring back-face exits where `normal.dot(dir) > 0`), and thin planes.
 */
export function canOpticSee(
  eyePos: THREE.Vector3,
  targetPos: THREE.Vector3,
  physics: Pick<PhysicsSystem, 'raycast'>,
  maxWalls = OPTIC_WALLS_SEEN,
  maxRange = OPTIC_SIGHT_RANGE,
): OpticSightResult {
  _rayDir.subVectors(targetPos, eyePos);
  const totalDist = _rayDir.length();
  if (totalDist < 0.05) return { sees: true, walls: 0, distance: totalDist };
  if (totalDist > maxRange) return { sees: false, walls: 0, distance: totalDist };
  _rayDir.multiplyScalar(1 / totalDist);

  let cursor = 0;
  let walls = 0;
  const maxSteps = 24;

  for (let step = 0; step < maxSteps && cursor < totalDist - 0.1; step++) {
    _rayOrigin.copy(eyePos).addScaledVector(_rayDir, cursor);
    const remaining = totalDist - cursor - 0.08;
    if (remaining <= 0.05) break;

    const hit: RayHit | null = physics.raycast(_rayOrigin, _rayDir, remaining, CG.World);
    if (!hit) {
      return { sees: walls <= maxWalls, walls, distance: totalDist };
    }

    // Back-face exit of a wall we already entered: skip past it without counting another wall.
    if (hit.normal.dot(_rayDir) > 0.15 && walls > 0) {
      cursor += Math.max(hit.distance, 0.02) + 0.05;
      continue;
    }

    walls++;
    if (walls > maxWalls) {
      return { sees: false, walls, distance: totalDist };
    }

    // Step past the entry face and march out of the solid wall interior (up to MAX_WALL_THICKNESS).
    const wallEntry = cursor + hit.distance;
    let exitCursor = wallEntry + 0.08;
    let exited = false;
    while (exitCursor - wallEntry <= MAX_WALL_THICKNESS && exitCursor < totalDist - 0.08) {
      _rayOrigin.copy(eyePos).addScaledVector(_rayDir, exitCursor);
      const probe = physics.raycast(_rayOrigin, _rayDir, 0.06, CG.World);
      // Rapier returns distance === 0 when the ray origin lies inside a solid collider.
      if (!probe || probe.distance > 0.002) {
        // If probe hit a back-face exit right ahead, step past it too.
        if (probe && probe.normal.dot(_rayDir) > 0.15) {
          exitCursor += probe.distance + 0.05;
        }
        exited = true;
        break;
      }
      exitCursor += WALL_EXIT_STEP;
    }

    if (!exited) {
      // Solid mass thicker than a single wall (terrain / thick concrete block > 2 m).
      return { sees: false, walls: maxWalls + 1, distance: totalDist };
    }
    cursor = exitCursor;
  }

  return { sees: walls <= maxWalls, walls, distance: totalDist };
}

// -------------------------------------------------------------------------------------------------
// Live Radio Commentary (room/zone, weapon, posture/action, aiming-at-me cut-off)
// -------------------------------------------------------------------------------------------------

export type PlayerActionKind =
  | 'aimingAtOptic'
  | 'reloading'
  | 'carrying'
  | 'sliding'
  | 'crouching'
  | 'behindCover'
  | 'vaulting'
  | 'wallrunning'
  | 'dashing'
  | 'airborne'
  | 'lowHealth'
  | 'sprinting'
  | 'holding';

export interface PlayerObservation {
  /** Spoken room / zone name (e.g. "Records", "the Copy Room", "the Yard"), or null if outside named zones. */
  readonly room: string | null;
  /** Raw zone id/name for change detection. */
  readonly rawZone: string | null;
  /** Player's currently held weapon id. */
  readonly weaponId: WeaponId | null;
  /** Spoken weapon callout (e.g. "the shotgun", "the flamer", "a blade"). */
  readonly weaponLabel: string | null;
  /** Most salient live action/posture Optic is currently observing. */
  readonly action: PlayerActionKind;
  /** Optional named prop or body the player is carrying / picking up. */
  readonly carriedProp?: string | null;
  /** True when the player is looking/aiming straight at Optic. */
  readonly aimingAtOptic: boolean;
  /** Number of walls Optic is looking through right now (0 or 1). */
  readonly throughWall: boolean;
}

export type CommentaryFocus = 'aiming' | 'room' | 'weapon' | 'action' | 'combined';

export interface OpticCommentary {
  readonly text: string;
  readonly focus: CommentaryFocus;
  /** True if this line is written to be cut off when the player shoots Optic. */
  readonly cutOff: boolean;
  /** What factual elements the line names (for tests & verification). */
  readonly namesRoom: boolean;
  readonly namesWeapon: boolean;
  readonly namesAction: boolean;
}

/** Natural spoken room phrasing for Kill House and Office map zones. */
const ZONE_PHRASES: Readonly<Record<string, string>> = {
  RECORDS: 'Records',
  'COPY ROOM': 'the Copy Room',
  'SERVER ROOM': 'the Server Room',
  'BREAK ROOM': 'the Break Room',
  LOBBY: 'the Lobby',
  CUBICLES: 'Cubicles',
  PLAZA: 'the Plaza',
  ROOF: 'the Roof',
  'CAR PARK': 'the Car Park',
  YARD: 'the Yard',
  TYRES: 'Tyres',
  LANES: 'the Lanes',
  CRATES: 'Crates',
  STREET: 'the Street',
  SANDBAGS: 'Sandbags',
  PLYWOOD: 'Plywood',
  TILES: 'Tiles',
  PLANT: 'the Plant',
  COURT: 'the Court',
  RING: 'the Ring',
  RANGE: 'the Range',
};

export function formatZoneName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const key = raw.trim().toUpperCase();
  if (!key) return null;
  const known = ZONE_PHRASES[key];
  if (known) return known;
  // Title-case any custom/unlisted map zone cleanly.
  const titled = key
    .toLowerCase()
    .replace(/\b\w/g, ch => ch.toUpperCase());
  return `the ${titled}`;
}

/** Spoken tactical weapon callouts covering every weapon id in `src/core/gameplay.ts`. */
const WEAPON_PHRASES: Readonly<Record<WeaponId, string>> = {
  smg: 'the SMG',
  gimlet: 'the carbine',
  harrow: 'the rifle',
  shear: 'the burst rifle',
  bodkin: 'the flechette rifle',
  flail: 'the LMG',
  shotgun: 'the shotgun',
  thresher: 'the auto-shotgun',
  deuce: 'the double-barrel',
  billhook: 'the combat shotgun',
  mattock: 'the heavy shotgun',
  rocket: 'the rocket launcher',
  quiver: 'the missile pod',
  mgl: 'the grenade launcher',
  satchel: 'satchel charges',
  howitzer: 'the howitzer',
  sabot: 'the sniper rifle',
  awl: 'the bolt rifle',
  auger: 'the anti-tank rifle',
  furrow: 'the service rifle',
  autocannon: 'the autocannon',
  sword: 'the sword',
  greatsword: 'the greatsword',
  knife: 'a knife',
  crowbar: 'a crowbar',
  shovel: 'a shovel',
  fists: 'bare hands',
  baton: 'a baton',
  judge: 'the revolver',
  rivet: 'the pistol',
  sprig: 'the service pistol',
  ultramag: 'the heavy pistol',
  autoraffica: 'the machine pistol',
  tacker: 'the machine pistol',
  lance: 'the beam gun',
  autoclave: 'the bellows',
  buzzsaw: 'the rotary gun',
  piledriver: 'the heavy machine gun',
  metalstorm: 'the volley gun',
  kiln: 'the flamer',
  stakegun: 'the stakegun',
  gaff: 'the harpoon gun',
};

export function formatWeaponName(id: WeaponId | null | undefined): string | null {
  if (!id) return null;
  return WEAPON_PHRASES[id] ?? null;
}

export interface ObserveInput {
  readonly opticEye: THREE.Vector3;
  readonly playerPos: THREE.Vector3;
  readonly playerEye: THREE.Vector3;
  readonly playerForward: THREE.Vector3;
  readonly playerSpeed: number;
  readonly playerHealthFrac: number;
  readonly playerState: string;
  readonly crouched: boolean;
  readonly sliding: boolean;
  readonly wallRunning: boolean;
  readonly dashing: boolean;
  readonly grounded: boolean;
  readonly vaulting?: boolean;
  readonly weaponId: WeaponId | null;
  readonly reloading: boolean;
  readonly zoneName: string | null;
  readonly throughWall: boolean;
  readonly carriedProp?: string | null;
}

const _toOptic = new THREE.Vector3();

/** Reads live player state into a clean factual observation for Optic's commentary. */
export function observePlayer(input: ObserveInput): PlayerObservation {
  _toOptic.subVectors(input.opticEye, input.playerEye);
  const dist = _toOptic.length();
  let aimingAtOptic = false;
  if (dist > 0.25 && dist <= AIMING_AT_OPTIC_RANGE) {
    _toOptic.multiplyScalar(1 / dist);
    const dot = input.playerForward.dot(_toOptic);
    aimingAtOptic = dot >= AIMING_AT_OPTIC_COS;
  }

  let action: PlayerActionKind = 'holding';
  if (aimingAtOptic) action = 'aimingAtOptic';
  else if (input.reloading) action = 'reloading';
  else if (input.carriedProp) action = 'carrying';
  else if (input.sliding || input.playerState === 'slide') action = 'sliding';
  else if (input.crouched || input.playerState === 'crouch') action = 'crouching';
  else if (input.vaulting || input.playerState === 'vault') action = 'vaulting';
  else if (input.wallRunning || input.playerState === 'wallrun') action = 'wallrunning';
  else if (input.dashing || input.playerState === 'dash') action = 'dashing';
  else if (!input.grounded || input.playerState === 'air') action = 'airborne';
  else if (input.throughWall) action = 'behindCover';
  else if (input.playerHealthFrac > 0 && input.playerHealthFrac < 0.35) action = 'lowHealth';
  else if (input.playerSpeed > 6.0) action = 'sprinting';
  else action = 'holding';

  return {
    room: formatZoneName(input.zoneName),
    rawZone: input.zoneName,
    weaponId: input.weaponId,
    weaponLabel: formatWeaponName(input.weaponId),
    action,
    carriedProp: input.carriedProp ?? null,
    aimingAtOptic,
    throughWall: input.throughWall,
  };
}

/**
 * Formats a factual live radio commentary line from an observation and optional previous observation.
 * Always states true facts about the player's current room, weapon, or action.
 */
export function formatOpticCommentary(
  obs: PlayerObservation,
  prev: PlayerObservation | null,
  variant = 0,
): OpticCommentary {
  const room = obs.room;
  const weapon = obs.weaponLabel;
  const v = Math.abs(variant);

  // 1. Highest priority: player is aiming straight at Optic (iconic cut-off line).
  if (obs.aimingAtOptic) {
    const lines = [
      "He's looking at me. He's aiming at m—",
      "Wait — he's got eyes on me. He's lining up on m—",
      "He sees the lens. He's raising his sight at m—",
    ];
    return {
      text: lines[v % lines.length]!,
      focus: 'aiming',
      cutOff: true,
      namesRoom: false,
      namesWeapon: false,
      namesAction: true,
    };
  }

  // 2. Urgent tactical actions: reloading or carrying a prop/body.
  if (obs.action === 'reloading') {
    const text = room
      ? (v % 2 === 0 ? `He's reloading in ${room}. Push him now.` : `Dry mag — he's reloading in ${room}.`)
      : (v % 2 === 0 ? "He's reloading. Mag's out — move!" : "He's reloading right now.");
    return { text, focus: 'action', cutOff: false, namesRoom: Boolean(room), namesWeapon: false, namesAction: true };
  }

  if (obs.action === 'carrying' && obs.carriedProp) {
    const text = room
      ? `He's in ${room}. He's picked up ${obs.carriedProp}.`
      : `He's picked up ${obs.carriedProp}.`;
    return { text, focus: 'action', cutOff: false, namesRoom: Boolean(room), namesWeapon: false, namesAction: true };
  }

  // 3. Change-driven focus: if room changed, call the room; if weapon changed, call the weapon.
  const roomChanged = Boolean(room && (!prev || prev.rawZone !== obs.rawZone));
  const weaponChanged = Boolean(weapon && (!prev || prev.weaponId !== obs.weaponId));

  if (roomChanged && room) {
    if (obs.action === 'behindCover' && v % 3 === 1) {
      return {
        text: `He's in ${room}, tucked behind cover.`,
        focus: 'combined',
        cutOff: false,
        namesRoom: true,
        namesWeapon: false,
        namesAction: true,
      };
    }
    if (weapon && v % 3 === 2) {
      return {
        text: `He's moved into ${room} with ${weapon}.`,
        focus: 'combined',
        cutOff: false,
        namesRoom: true,
        namesWeapon: true,
        namesAction: false,
      };
    }
    const templates = [
      `He's in ${room}.`,
      `Target's in ${room} now.`,
      `I have him in ${room}.`,
    ];
    return {
      text: templates[v % templates.length]!,
      focus: 'room',
      cutOff: false,
      namesRoom: true,
      namesWeapon: false,
      namesAction: false,
    };
  }

  if (weaponChanged && weapon) {
    const templates = [
      `He's got ${weapon}.`,
      `Switched to ${weapon}.`,
      room ? `He's holding ${weapon} in ${room}.` : `He's carrying ${weapon}.`,
    ];
    const idx = v % templates.length;
    return {
      text: templates[idx]!,
      focus: idx === 2 && room ? 'combined' : 'weapon',
      cutOff: false,
      namesRoom: idx === 2 && Boolean(room),
      namesWeapon: true,
      namesAction: false,
    };
  }

  // 4. Live posture / action callouts.
  const actionLine = formatActionLine(obs.action, room, weapon, v);
  if (actionLine) return actionLine;

  // 5. Fallback: state room + weapon cleanly.
  if (room && weapon) {
    return {
      text: `Still in ${room}, holding ${weapon}.`,
      focus: 'combined',
      cutOff: false,
      namesRoom: true,
      namesWeapon: true,
      namesAction: false,
    };
  }
  if (room) {
    return {
      text: `Still got him in ${room}.`,
      focus: 'room',
      cutOff: false,
      namesRoom: true,
      namesWeapon: false,
      namesAction: false,
    };
  }
  if (weapon) {
    return {
      text: `Eyes on — he's got ${weapon}.`,
      focus: 'weapon',
      cutOff: false,
      namesRoom: false,
      namesWeapon: true,
      namesAction: false,
    };
  }
  return {
    text: "I've got him on the lens — he's holding position.",
    focus: 'action',
    cutOff: false,
    namesRoom: false,
    namesWeapon: false,
    namesAction: true,
  };
}

function formatActionLine(
  action: PlayerActionKind,
  room: string | null,
  weapon: string | null,
  v: number,
): OpticCommentary | null {
  switch (action) {
    case 'crouching':
      return {
        text: room ? `He's crouched down in ${room}.` : "He's crouching low.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'sliding':
      return {
        text: room ? `He's sliding through ${room}.` : "He's sliding — coming fast.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'behindCover':
      return {
        text: room
          ? (v % 2 === 0 ? `He's behind cover in ${room}.` : `I see him through the wall in ${room}.`)
          : (v % 2 === 0 ? "He's tucked behind cover — I can still see him." : "Behind the wall. Still got a clean fix."),
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'vaulting':
      return {
        text: room ? `He's vaulting over cover in ${room}.` : "He's vaulting cover now.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'wallrunning':
      return {
        text: room ? `He's running the wall in ${room}.` : "He's wall-running — eyes up.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'dashing':
      return {
        text: room ? `He just dashed across ${room}.` : "He's dashing — track left.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'airborne':
      return {
        text: room ? `He's airborne in ${room}.` : "He's off the floor — airborne.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'lowHealth':
      return {
        text: room ? `He's hurt bad in ${room} — finish him.` : "He's wounded — breathing hard.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'sprinting':
      return {
        text: room ? `He's sprinting through ${room}.` : "He's on the run — moving fast.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    case 'holding':
      if (v % 2 === 0 && weapon && room) {
        return {
          text: `He's holding in ${room} with ${weapon}.`,
          focus: 'combined',
          cutOff: false,
          namesRoom: true,
          namesWeapon: true,
          namesAction: true,
        };
      }
      return {
        text: room ? `He's holding still in ${room}.` : "He's stopped moving — holding his angle.",
        focus: 'action',
        cutOff: false,
        namesRoom: Boolean(room),
        namesWeapon: false,
        namesAction: true,
      };
    default:
      return null;
  }
}

// -------------------------------------------------------------------------------------------------
// Outpost Optic Controller (`OpticSystem`)
// -------------------------------------------------------------------------------------------------

interface ActiveOptic {
  readonly soldier: Soldier;
  readonly enemy: Enemy;
  readonly uid: number;
  readonly visuals: OpticVisuals;
  nextFixAt: number;
  nextTalkAt: number;
  lastSpokeAt: number;
  lastSpokeText: string;
  lastObs: PlayerObservation | null;
  lineCount: number;
  /** Deterministic phase offset for bounded sensor drift <= SENSOR_JITTER_RADIUS. */
  phase: number;
  /** An Elite Panoptic: red eyes, his own side's voice, and grenades called onto a man behind a wall. */
  elite: boolean;
  flushAt: number;
}

const _opticEye = new THREE.Vector3();
const _fixPos = new THREE.Vector3();

/** Active Outpost instance so `registerTroop`'s `enlist(s)` callback routes directly into it. */
let activeOpticSystem: OpticSystem | null = null;

/**
 * Manages live Optic units inside an `Outpost` run.
 * Zero work when no Optic is active (rounds 1–10 are completely untouched).
 */
export class OpticSystem {
  private readonly units: ActiveOptic[] = [];
  private eyeFactOn = false;

  constructor(private readonly outpost: Outpost) {
    activeOpticSystem = this;
  }

  /** Number of living, fighting Optic units currently active. */
  get aliveCount(): number {
    return this.units.length;
  }

  /** True when the `eyeUp` chatter fact is currently asserted. */
  get eyeUp(): boolean {
    return this.eyeFactOn;
  }

  /** True if `s` is currently tracked as an active Optic unit. */
  isOptic(s: Soldier): boolean {
    for (let i = 0; i < this.units.length; i++) {
      if (this.units[i]!.soldier === s && this.units[i]!.uid === s.e.uid) return true;
    }
    return false;
  }

  /** Co-op host snapshot of active Optic units and eye-glow state. */
  snapshot(): { uid: number; eyeGlow: boolean }[] {
    const out: { uid: number; eyeGlow: boolean }[] = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i]!;
      if (u.enemy.uid !== u.uid || !u.enemy.alive) continue;
      out.push({ uid: u.uid, eyeGlow: true });
    }
    return out;
  }

  /** Enlists a soldier as Optic: strips helmet, equips visual kit & eye glow, sets `eyeUp`, starts feed. */
  enlist(s: Soldier): void {
    // Guard against double enlistment of the same body.
    if (this.isOptic(s)) return;
    const { ctx } = this.outpost.w;
    const elite = !!s.elite;
    const visuals = elite ? dressPanoptic(s.e, ctx) : dressOptic(s.e, ctx);
    const now = this.outpost.w.now;

    this.units.push({
      soldier: s,
      enemy: s.e,
      uid: s.e.uid,
      visuals,
      nextFixAt: now,
      nextTalkAt: now + 1.4,
      lastSpokeAt: -Infinity,
      lastSpokeText: '',
      lastObs: null,
      lineCount: 0,
      phase: (s.e.uid * 1.6180339) % (Math.PI * 2),
      elite,
      flushAt: now + SPECIAL.panoptic.flushEvery / 2,
    });

    ctx.events.emit('overtime:troop', { troop: 'optic', id: s.e.uid, state: 'arrived' });
    this.syncEyeFact();
  }

  /** Called every frame by `Outpost.update(dt)`. Instant early-out when no Optic is active. */
  update(dt: number): void {
    if (this.units.length === 0) return;
    const { w } = this.outpost;
    const { ctx, now } = w;
    const camPos = ctx.render?.camera?.position ?? ctx.player.eye;

    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i]!;
      // Check death, pool reuse, or surrender/capture.
      if (!u.enemy.alive || u.enemy.uid !== u.uid) {
        this.retire(i, 'dead');
        continue;
      }
      if (u.soldier.surrendered) {
        this.retire(i, 'captured');
        continue;
      }

      syncOpticGlow(u.visuals, true, camPos);
      u.phase += dt * 0.9;

      if (!w.player.alive) continue;

      // Sample Optic's eye world position.
      const headBone = u.enemy.char.bones[B.head];
      if (headBone) {
        u.visuals.eyeGlow.getWorldPosition(_opticEye);
      } else {
        _opticEye.copy(u.enemy.position);
        _opticEye.y += EYE_HEIGHT;
      }

      // 1-wall & smoke-piercing sight check + continuous shared fix refresh (<= 1 s age, <= 2 m error).
      if (now >= u.nextFixAt) {
        u.nextFixAt = now + FIX_INTERVAL;
        const sight = canOpticSee(_opticEye, w.player.chest, ctx.physics, OPTIC_WALLS_SEEN, OPTIC_SIGHT_RANGE);
        if (sight.sees) {
          this.pushSharedFix(u, now);
          if (!u.elite) this.maybeBroadcastCommentary(u, sight.walls > 0, now);
          else this.watch(u, sight.walls > 0, now);
        }
      }
    }
  }

  /** The Elite's turn with a fix: his call now and then, and a grenade onto a man who is behind a wall. */
  private watch(u: ActiveOptic, throughWall: boolean, now: number): void {
    if (now >= u.nextTalkAt) {
      u.nextTalkAt = now + COMMENTARY_INTERVAL;
      panopticHooks?.sees(u.soldier);
    }
    if (throughWall && now >= u.flushAt) {
      u.flushAt = now + SPECIAL.panoptic.flushEvery;
      panopticHooks?.throughWall(u.soldier);
    }
    const kit = specialistKitOf(u.enemy.char);
    if (kit) setSpecialistGlow(kit, 1.1 + Math.max(0, Math.sin(now * 5)) * 0.9);
  }

  /** Called by `Outpost.onHit` so a heavy hit mid-sentence cuts Optic off on the radio. */
  onHit(s: Soldier, lethal: boolean): void {
    if (this.units.length === 0) return;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i]!;
      if (u.soldier !== s || u.uid !== s.e.uid) continue;
      if (lethal) {
        this.cutSpeech(u);
      }
      return;
    }
  }

  /** Called by `Outpost.onDetach` on kill, despawn, or surrender detach. */
  onDetach(s: Soldier): void {
    if (this.units.length === 0) return;
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i]!;
      if (u.soldier === s && u.uid === s.e.uid) {
        this.retire(i, s.surrendered ? 'captured' : 'dead');
      }
    }
  }

  /** Clears all Optic state on mission/match reset. */
  reset(): void {
    const camPos = this.outpost.w.ctx.player?.eye ?? _opticEye;
    for (let i = 0; i < this.units.length; i++) {
      syncOpticGlow(this.units[i]!.visuals, false, camPos);
    }
    this.units.length = 0;
    if (this.eyeFactOn) {
      this.eyeFactOn = false;
      this.outpost.w.ctx.events.emit('overtime:fact', { fact: 'eyeUp', on: false });
    }
    activeOpticSystem = this;
  }

  private pushSharedFix(u: ActiveOptic, now: number): void {
    const { w } = this.outpost;
    // Bounded smooth drift strictly inside SENSOR_JITTER_RADIUS (0.65 m << fixError 2 m).
    const r = SENSOR_JITTER_RADIUS * (0.4 + 0.6 * Math.abs(Math.sin(u.phase * 0.7)));
    _fixPos.set(
      w.player.chest.x + Math.cos(u.phase) * r,
      w.player.chest.y,
      w.player.chest.z + Math.sin(u.phase) * r,
    );

    // Update global Outpost Intel and every active squad's shared fix without modifying squad.ts.
    this.outpost.intel.report(_fixPos, now, true);
    const squads = this.outpost.squads;
    for (let i = 0; i < squads.length; i++) {
      squads[i]!.adopt(_fixPos, now);
    }

    // Keep Optic's own soldier perception aligned.
    u.soldier.sees = true;
    u.soldier.notice = 1;
  }

  private maybeBroadcastCommentary(u: ActiveOptic, throughWall: boolean, now: number): void {
    const { ctx } = this.outpost.w;
    const player = ctx.player;
    const weapons = ctx.weapons;
    const zone = ctx.world?.zoneAt?.(player.position) ?? null;

    const obs = observePlayer({
      opticEye: _opticEye,
      playerPos: player.position,
      playerEye: player.eye,
      playerForward: player.forward,
      playerSpeed: player.speed,
      playerHealthFrac: player.maxHealth > 0 ? player.health / player.maxHealth : 1,
      playerState: player.state,
      crouched: player.crouched,
      sliding: player.sliding,
      wallRunning: player.wallRunning,
      dashing: player.dashing,
      grounded: player.grounded,
      vaulting: player.vaulting,
      weaponId: weapons?.current ?? null,
      reloading: Boolean(weapons?.reloading),
      zoneName: zone?.name ?? null,
      throughWall,
    });

    const urgent =
      obs.aimingAtOptic ||
      obs.action === 'reloading' ||
      (u.lastObs !== null && (u.lastObs.rawZone !== obs.rawZone || u.lastObs.weaponId !== obs.weaponId));

    const earliest = urgent ? u.lastSpokeAt + COMMENTARY_REACTIVE_INTERVAL : u.nextTalkAt;
    if (now < earliest) return;
    // Do not spam the exact same aiming warning back-to-back.
    if (obs.aimingAtOptic && u.lastObs?.aimingAtOptic && now - u.lastSpokeAt < 3.5) return;

    const line = formatOpticCommentary(obs, u.lastObs, u.lineCount++);
    u.lastObs = obs;
    u.lastSpokeAt = now;
    u.lastSpokeText = line.text;
    u.nextTalkAt = now + COMMENTARY_INTERVAL;

    const squadName = u.soldier.squad?.name ?? 'Optic';
    const speaker = u.soldier.callsign ? `${u.soldier.callsign} (Optic) · ${squadName}` : `Optic · ${squadName}`;
    ctx.events.emit('comms:line', {
      kind: 'fix',
      text: line.text,
      squad: squadName,
      speaker,
      enemy: u.enemy,
      position: u.enemy.position,
      row: -1,
      radio: true,
    });
  }

  /** True if `s` is an Elite Panoptic on watch. */
  isPanoptic(s: Soldier): boolean {
    return this.units.some(u => u.elite && u.soldier === s && u.uid === s.e.uid);
  }

  private cutSpeech(u: ActiveOptic): void {
    const { ctx, now } = this.outpost.w;
    if (now - u.lastSpokeAt > SPEAK_CUT_WINDOW || !u.lastSpokeText) return;
    const squadName = u.soldier.squad?.name ?? 'Optic';
    const speaker = u.soldier.callsign ? `${u.soldier.callsign} (Optic) · ${squadName}` : `Optic · ${squadName}`;
    const frac = clamp((now - u.lastSpokeAt) / SPEAK_CUT_WINDOW, 0.25, 0.85);
    const at = Math.max(4, Math.floor(u.lastSpokeText.length * frac));
    ctx.events.emit('comms:cut', { enemy: u.enemy, speaker, at, radio: true });
    u.lastSpokeAt = -Infinity;
  }

  private retire(index: number, state: 'dead' | 'captured'): void {
    const u = this.units[index]!;
    this.units.splice(index, 1);
    const { ctx } = this.outpost.w;
    syncOpticGlow(u.visuals, false, ctx.player?.eye ?? _opticEye);
    if (u.elite && u.enemy.uid === u.uid) {
      const kit = specialistKitOf(u.enemy.char);
      if (kit && state === 'dead') setSpecialistGlow(kit, 0);
    }
    if (state === 'dead') this.cutSpeech(u);
    ctx.events.emit('overtime:troop', { troop: 'optic', id: u.uid, state });
    this.syncEyeFact();
  }

  private syncEyeFact(): void {
    const on = this.units.length > 0;
    if (on === this.eyeFactOn) return;
    this.eyeFactOn = on;
    this.outpost.w.ctx.events.emit('overtime:fact', { fact: 'eyeUp', on });
  }
}

/** Registers Optic in Overtime's troop ledger (`plan.ts` `TROOPS.optic`, round 12+, elite, 1 alive). */
export function registerOpticTroop(): void {
  registerTroop({
    id: 'optic',
    enlist(s: Soldier) {
      if (activeOpticSystem) {
        activeOpticSystem.enlist(s);
      } else {
        dressOptic(s.e, null);
      }
    },
  });
}

registerOpticTroop();
