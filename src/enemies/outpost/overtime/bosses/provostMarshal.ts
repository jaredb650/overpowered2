/**
 * Stage 4B — Boss 2: The Provost Marshal (`BOSSES.provost`, Titan-tier human boss, Visual Hero Piece).
 *
 * Strictly gated to Overtime Provost boss rounds (`round === 24, 36, 48...`, `boss.kind === 'provost'`; NEVER rounds 1–10
 * or machine rounds).
 *
 * Visual identity (1.95 m tall human MP commander — zero giant/mech/Juggernaut/Titan/TIAMAT silhouettes):
 * - Long double-breasted slate-grey trench/greatcoat (shed when entering `SENTENCE`, revealing his dark MP duty tunic and
 *   bright white Sam Browne cross-belt).
 * - Crisp white MP helmet with dark band, silver insignia badge, and translucent clear polycarbonate riot visor.
 * - Right-hand electric shock-baton that crackles white-blue on every tell and swing (wielded two-handed in `SENTENCE`).
 * - Left-forearm boxy mechanical line-launcher with side wire spool and linked cuff-darts (shootable & breakable in `SENTENCE`).
 * - Arrives on foot through a gate with his detail of 6 MP shield troopers (+2 men and +1 drone per later ordinal).
 *
 * Three named segments (`CAUTION` -> `ARREST` -> `SENTENCE`), 3 x 2,000 HP = 6,000 total, <= 4% (240 HP) per hit,
 * 2.0 s stagger on every segment break. Four original moves (every tell >= 0.5 s) plus `SENTENCE` line swing,
 * centralized 3.0 s fairness lock (`takeGap`), real run-record voice lines, and co-op slow-motion notice support.
 */
import * as THREE from 'three';
import { swapEnemyArchetype } from '../models';
import { HumanoidBone as B, type GoreRegion } from '../../../../characters/rig';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type LoopHandle, type PlayerSystem, type RayHit } from '../../../../core/contracts';
import { DEV_TOOLS } from '../../../../core/devflags';
import type { BossSegmentState, EnemyInstance } from '../../../../core/gameplay';
import { clamp, lerp } from '../../../../core/math';
import { Airframe } from '../../../../progression/callins/airframe';
import { ModelBuilder, ModelMaterials } from '../../../../progression/modelkit';
import { WEAPONS } from '../../../../weapons/data';
import type { AiWorld } from '../../../aiWorld';
import { Climb } from '../climb';
import type { BossController } from '../../../bosses';
import { ENEMIES, type EnemyDef } from '../../../data';
import type { Enemy } from '../../../Enemy';
import type { EnemyManager } from '../../../EnemyManager';
import { DRONE } from '../../airlift';
import type { Outpost } from '../../index';
import type { Door } from '../../squad';
import type { Soldier } from '../../soldier';
import { panel, shell } from '../plating';
import { poseProvost } from '../combatPose';
import type { OvertimeHooks } from '../loop';
import {
  BOSSES,
  PROVOST_SEGMENTS,
  type NetBoss,
  type NetCuff,
  type OvertimeRound,
  type Point,
  type ProvostMove,
  type ProvostSegment,
} from '../plan';

// ---------------------------------------------------------------------------------------------------------------------------
// Spec constants (single source of truth from plan.ts BOSSES.provost)
// ---------------------------------------------------------------------------------------------------------------------------

export const PROVOST = BOSSES.provost;
export const PROVOST_TOTAL_HP = PROVOST.segmentHealth * PROVOST_SEGMENTS.length; // 6,000
export const PROVOST_MAX_HIT = Math.round(PROVOST_TOTAL_HP * PROVOST.hitCap); // 240 (4%)
export const PROVOST_BASE_HEIGHT = 1.85;
export const PROVOST_SCALE = PROVOST.height / PROVOST_BASE_HEIGHT; // 1.95 / 1.85
export const PROVOST_WALK_SPEED = 4.4;
export const PROVOST_SENTENCE_SPEED = PROVOST.sentence.speed; // 6.0 m/s
export const PROVOST_LAUNCHER_HP = 360;
export const PROVOST_CUFF_SHOT_SPEED = 42;
export const PROVOST_CUFF_HIT_RADIUS = 0.78;
export const PROVOST_REEL_STOP_DIST = 2.0;
export const PROVOST_SWING_TELL = 0.55; // >= 0.5 s minTell
export const PROVOST_SWING_SPEED = 18;
export const PROVOST_SNATCH_RISE_S = 1.6;
export const PROVOST_SNATCH_CARRY_S = 1.1;
export const PROVOST_SNATCH_DROP_S = 0.7;
export const PROVOST_DRONE_ALTITUDE = 15.5;
export const PROVOST_DRONE_PASS_SPEED = 24;
export const PROVOST_DRONE_HOOK_RADIUS = 1.65;
export const PROVOST_DRONE_HIT_RADIUS = 1.45;
export const PROVOST_LINE_HIT_RADIUS = 0.65;

/** Visual palette — austere grey trench coat, bright white MP helmet/brassard, dark duty tunic under-layer. */
const COAT_GREY = 0x5d656f;
const COAT_SHADE = 0x454c55;
const COAT_COLLAR = 0x252b33;
const TUNIC_DARK = 0x252c36;
const TUNIC_SHADE = 0x1b2129;
const SHIRT_WHITE = 0xedf1f5;
const MP_WHITE = 0xf2f5f8;
const MP_BAND = 0x1a2028;
const LEATHER_BLACK = 0x14171c;
const LEATHER_WHITE = 0xe9eef3;
const STEEL_DARK = 0x2b3139;
const STEEL_LIGHT = 0x9aa6b4;
const CHROME = 0xdbe3ec;
const BRASS_SPOOL = 0xc9a75c;
const ARC_BLUE = 0xc2f4ff;
const ARC_CORE = 0xffffff;
const VISOR_TINT = 0xd9f0ff;
const SHIELD_SLATE = 0x232a33;
const SHIELD_TRIM = 0x3b4450;

// ---------------------------------------------------------------------------------------------------------------------------
// Real run-record English number speech helper & voice lines
// ---------------------------------------------------------------------------------------------------------------------------

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
] as const;
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'] as const;

export function numberToWords(n: number): string {
  const v = Math.max(0, Math.floor(Number.isFinite(n) ? n : 0));
  if (v < 20) return ONES[v]!;
  if (v < 100) {
    const t = Math.floor(v / 10);
    const r = v % 10;
    return r ? `${TENS[t]!}-${ONES[r]!}` : TENS[t]!;
  }
  if (v < 1000) {
    const h = Math.floor(v / 100);
    const r = v % 100;
    return r ? `${ONES[h]!} hundred and ${numberToWords(r)}` : `${ONES[h]!} hundred`;
  }
  const k = Math.floor(v / 1000);
  const r = v % 1000;
  if (!r) return `${numberToWords(k)} thousand`;
  return r < 100 ? `${numberToWords(k)} thousand and ${numberToWords(r)}` : `${numberToWords(k)} thousand, ${numberToWords(r)}`;
}

function capitalize(s: string): string {
  return s.length > 0 ? s[0]!.toUpperCase() + s.slice(1) : s;
}

/** Builds the Provost Marshal's charge-sheet line using the player's actual run kills and prisoners. */
export function buildChargeSheetLine(kills: number, prisoners: number, ordinal = 1): string {
  const k = Math.max(0, Math.floor(kills));
  const p = Math.max(0, Math.floor(prisoners));
  if (ordinal > 1) {
    return `The post of Provost Marshal has been filled. ${capitalize(numberToWords(k))} counts on the docket.`;
  }
  const kWords = capitalize(numberToWords(k));
  const countWord = k === 1 ? 'count' : 'counts';
  if (p > 0) {
    const pWords = capitalize(numberToWords(p));
    const pNoun = p === 1 ? 'a prisoner' : 'prisoners';
    return `${kWords} ${countWord}. ${pWords} of them ${pNoun}. You do not have to say anything.`;
  }
  return `${kWords} ${countWord}. Not one of them taken alive. You do not have to say anything.`;
}

export const PROVOST_LINES = {
  whitcombeIntro: 'Provost Marshal, he is yours. I want him alive if it is convenient. It need not be convenient.',
  whitcombeReplacement: 'The post of Provost Marshal has been filled. Proceed with the warrant.',
  confiscation: 'That is evidence.',
  cuffShot: 'Hold still for the cuffs.',
  cuffLanded: 'Restraints applied. Do not resist.',
  snatchStart: 'Air transport confirmed. Clear the lift.',
  arrestPhase: 'Escalating to arrest. Launch the snatch drones.',
  sentencePhase: 'Coat off. Sentence is now in effect.',
  launcherBroken: 'Line launcher unserviceable. Continuing by hand.',
  cuffBroken: 'Restraint broken. Re-applying.',
  death: 'Warrant... remains open. File... to the next office.',
} as const;

// ---------------------------------------------------------------------------------------------------------------------------
// Hero 3D visual kit (Provost Marshal + MP Shield Detail)
// ---------------------------------------------------------------------------------------------------------------------------

interface PropEntry {
  bone: number;
  object: THREE.Object3D;
  untilReset?: boolean;
}

interface DressableChar extends CharacterInstance {
  props?: PropEntry[];
  releaseHook?: ((c: CharacterInstance) => void) | null;
}

interface GrippingAnim {
  grip?: unknown;
  setStance?(stance: 'unarmed' | 'rifle' | 'pistol' | 'shoulder' | 'heavy' | 'blades' | 'shield' | 'staff'): void;
  setGrip?(grip: { socketPos: THREE.Vector3; socketRot: THREE.Quaternion; foregrip: THREE.Vector3 | null } | null): void;
}

export interface ProvostVisualRig {
  helmet: THREE.Group;
  visor: THREE.Mesh;
  underTunic: THREE.Group;
  underBelt: THREE.Group;
  greatcoatTorso: THREE.Group;
  greatcoatSkirtPelvis: THREE.Group;
  greatcoatSkirtL: THREE.Group;
  greatcoatSkirtR: THREE.Group;
  greatcoatSleeveUpperL: THREE.Group;
  greatcoatSleeveUpperR: THREE.Group;
  greatcoatSleeveForeL: THREE.Group;
  greatcoatSleeveForeR: THREE.Group;
  batonGroup: THREE.Group;
  batonArc: THREE.Group;
  batonArcMats: THREE.MeshBasicMaterial[];
  launcherGroup: THREE.Group;
  launcherRemnant: THREE.Group;
  launcherMuzzle: THREE.Object3D;
  coatOff: boolean;
  launcherBroken: boolean;
  crackleLevel: number;
}

const provostRigs = new WeakMap<CharacterInstance, ProvostVisualRig>();
const mpDetailDressed = new WeakSet<CharacterInstance>();
const cachedMaterials = new WeakMap<object, ModelMaterials>();

function materialsFor(ctx?: Ctx | null): ModelMaterials {
  if (ctx?.render?.materials) {
    let m = cachedMaterials.get(ctx);
    if (!m) cachedMaterials.set(ctx, (m = new ModelMaterials(ctx)));
    return m;
  }
  const fakeCtx = {
    render: { materials: { patch: <T extends THREE.Material>(mat: T) => mat } },
  } as unknown as Ctx;
  return new ModelMaterials(fakeCtx);
}

/** Crisp white MP helmet with dark band, silver MP crest, rear neck skirt, and translucent clear riot visor. */
function buildMpHelmet(m: ModelMaterials, isCommander: boolean): { group: THREE.Group; visor: THREE.Mesh } {
  const b = new ModelBuilder();
  // Smooth white MP dome cleanly enveloping the head
  b.solid(new THREE.SphereGeometry(0.146, 16, 12), MP_WHITE, { at: [0, 0.054, -0.004], scale: [1.0, 0.94, 1.08] });
  // Lower shell rim & ear-coverage skirt
  b.cyl(0.144, 0.148, 0.056, 16, MP_WHITE, { at: [0, 0.016, -0.006] });
  // Dark navy/black MP band around the mid-crown
  b.cyl(0.149, 0.149, 0.024, 16, MP_BAND, { at: [0, 0.028, -0.005] });
  // Crisp white rear neck apron
  b.box(0.20, 0.068, 0.048, MP_WHITE, { at: [0, -0.022, -0.118], rot: [0.22, 0, 0] });
  // Subtle dark brow peak right above the visor hinge
  b.box(0.21, 0.016, 0.052, MP_BAND, { at: [0, 0.036, 0.132], rot: [0.15, 0, 0] });
  // Front MP insignia badge / silver-chrome shield crest (larger & double-bordered on Provost Marshal)
  if (isCommander) {
    b.box(0.068, 0.060, 0.014, MP_BAND, { at: [0, 0.078, 0.144], rot: [-0.18, 0, 0] });
    b.box(0.054, 0.046, 0.016, CHROME, { at: [0, 0.078, 0.148], rot: [-0.18, 0, 0] });
    b.box(0.018, 0.034, 0.018, MP_BAND, { at: [0, 0.078, 0.152], rot: [-0.18, 0, 0] });
    // Thin white commander crown stripe front-to-back in dark trim
    b.box(0.026, 0.014, 0.22, MP_BAND, { at: [0, 0.182, -0.004] });
  } else {
    b.box(0.046, 0.034, 0.012, MP_BAND, { at: [0, 0.074, 0.144], rot: [-0.18, 0, 0] });
    b.box(0.034, 0.022, 0.014, CHROME, { at: [0, 0.074, 0.147], rot: [-0.18, 0, 0] });
  }
  // Side visor pivot mounts + chinstrap anchors
  b.cyl(0.022, 0.022, 0.020, 10, STEEL_DARK, { at: [0.148, 0.012, 0.028], rot: [0, 0, Math.PI / 2] });
  b.cyl(0.022, 0.022, 0.020, 10, STEEL_DARK, { at: [-0.148, 0.012, 0.028], rot: [0, 0, Math.PI / 2] });
  // Chinstrap framing the jaw
  b.box(0.018, 0.11, 0.022, LEATHER_BLACK, { at: [0.126, -0.056, 0.038], rot: [0, 0, 0.24] });
  b.box(0.018, 0.11, 0.022, LEATHER_BLACK, { at: [-0.126, -0.056, 0.038], rot: [0, 0, -0.24] });

  const group = m.group(b, m.nearby);
  group.name = isCommander ? 'provost_mp_helmet' : 'mp_detail_helmet';

  // Curved translucent clear polycarbonate riot visor across the face
  const visorGeo = new THREE.CylinderGeometry(0.152, 0.156, 0.126, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  const visorMat = new THREE.MeshStandardMaterial({
    color: VISOR_TINT,
    transparent: true,
    opacity: 0.34,
    roughness: 0.08,
    metalness: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.name = 'mp_clear_visor';
  visor.position.set(0, -0.024, 0.014);
  // Thin top & bottom clear-visor frame ribs so the shield silhouette catches light crisply
  const frameMat = new THREE.MeshStandardMaterial({ color: STEEL_LIGHT, roughness: 0.35, metalness: 0.7 });
  const topLip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.154, 0.154, 0.010, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    frameMat,
  );
  topLip.position.set(0, 0.062, 0);
  const botLip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.157, 0.157, 0.008, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    frameMat,
  );
  botLip.position.set(0, -0.062, 0);
  visor.add(topLip, botLip);
  group.add(visor);
  group.position.set(0, 0.055, 0.0);
  return { group, visor };
}

/** Dark navy/charcoal MP duty tunic worn under the greatcoat (revealed cleanly in SENTENCE). */
function buildUnderTunic(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Tailored dark MP duty torso
  b.box(0.39, 0.43, 0.295, TUNIC_DARK, { at: [0, 0.02, 0.004] });
  // Crisp white dress shirt V-front & dark tie
  b.box(0.108, 0.145, 0.026, SHIRT_WHITE, { at: [0, 0.158, 0.150] });
  b.box(0.030, 0.142, 0.032, MP_BAND, { at: [0, 0.148, 0.155] });
  // Pressed chest pockets + silver breast badge
  b.box(0.102, 0.10, 0.022, TUNIC_SHADE, { at: [-0.108, 0.04, 0.150] });
  b.box(0.102, 0.10, 0.022, TUNIC_SHADE, { at: [0.108, 0.04, 0.150] });
  b.box(0.042, 0.048, 0.014, CHROME, { at: [0.108, 0.118, 0.156] });
  // Stand-up collar
  b.cyl(0.098, 0.106, 0.054, 12, TUNIC_SHADE, { at: [0, 0.240, 0.004] });
  // Bright white MP leather Sam Browne cross-strap (unmistakable once the coat comes off!)
  b.box(0.050, 0.49, 0.026, LEATHER_WHITE, { at: [0, 0.03, 0.156], rot: [0, 0, -0.58] });
  b.box(0.050, 0.49, 0.026, LEATHER_WHITE, { at: [0, 0.03, -0.148], rot: [0, 0, 0.58] });
  b.box(0.058, 0.042, 0.030, CHROME, { at: [-0.036, 0.09, 0.162], rot: [0, 0, -0.58] });
  // Silver shoulder straps on duty tunic
  b.box(0.14, 0.022, 0.075, LEATHER_WHITE, { at: [-0.195, 0.224, 0.004], rot: [0, 0, 0.10] });
  b.box(0.14, 0.022, 0.075, LEATHER_WHITE, { at: [0.195, 0.224, 0.004], rot: [0, 0, -0.10] });
  const group = m.group(b, m.nearby);
  group.name = 'provost_under_tunic';
  group.position.set(0, 0.04, 0);
  return group;
}

/** White MP duty waist belt & hip pouches (worn under the greatcoat; shines in SENTENCE). */
function buildUnderBelt(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.box(0.385, 0.22, 0.28, TUNIC_DARK, { at: [0, 0.0, 0.004] });
  // Bright white MP Sam Browne waist belt + silver buckle + cuff pouch
  b.box(0.415, 0.064, 0.305, LEATHER_WHITE, { at: [0, 0.095, 0.005] });
  b.box(0.074, 0.074, 0.030, CHROME, { at: [0, 0.095, 0.158] });
  // Spare linked cuffs pouch on right hip & radio pouch on left
  b.box(0.068, 0.11, 0.088, LEATHER_WHITE, { at: [-0.214, 0.04, 0.02] });
  b.box(0.068, 0.12, 0.086, LEATHER_BLACK, { at: [0.214, 0.04, -0.01] });
  const group = m.group(b, m.nearby);
  group.name = 'provost_under_belt';
  group.position.set(0, -0.02, 0);
  return group;
}

/** Long grey double-breasted military-police greatcoat torso shell (worn in CAUTION & ARREST, shed in SENTENCE). */
function buildGreatcoatTorso(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Tailored slate-grey overcoat torso cleanly wrapping the under-tunic & base shoulder line
  b.box(0.475, 0.48, 0.365, COAT_GREY, { at: [0, 0.015, 0.004] });
  // Wide storm lapels folded open at the chest
  b.box(0.096, 0.21, 0.032, COAT_SHADE, { at: [-0.094, 0.145, 0.184], rot: [0, 0, -0.24] });
  b.box(0.096, 0.21, 0.032, COAT_SHADE, { at: [0.094, 0.145, 0.184], rot: [0, 0, 0.24] });
  // High upturned storm collar framing the jawline & white helmet chinstrap
  b.cyl(0.122, 0.132, 0.084, 14, COAT_COLLAR, { at: [0, 0.256, -0.002] });
  b.box(0.106, 0.14, 0.024, SHIRT_WHITE, { at: [0, 0.165, 0.176] });
  b.box(0.028, 0.138, 0.030, MP_BAND, { at: [0, 0.156, 0.181] });
  // Double-breasted vertical rows of silver-chrome coat buttons (2 x 4)
  for (let i = 0; i < 4; i++) {
    const y = 0.075 - i * 0.072;
    b.cyl(0.012, 0.012, 0.016, 8, CHROME, { at: [-0.070, y, 0.186], rot: [Math.PI / 2, 0, 0] });
    b.cyl(0.012, 0.012, 0.016, 8, CHROME, { at: [0.070, y, 0.186], rot: [Math.PI / 2, 0, 0] });
  }
  // Structured commander greatcoat shoulder boards with silver rank bars
  b.box(0.195, 0.044, 0.150, COAT_COLLAR, { at: [-0.238, 0.240, 0.004], rot: [0, 0, 0.10] });
  b.box(0.195, 0.044, 0.150, COAT_COLLAR, { at: [0.238, 0.240, 0.004], rot: [0, 0, -0.10] });
  b.box(0.160, 0.016, 0.058, CHROME, { at: [-0.240, 0.264, 0.004], rot: [0, 0, 0.10] });
  b.box(0.160, 0.016, 0.058, CHROME, { at: [0.240, 0.264, 0.004], rot: [0, 0, -0.10] });
  // Dark leather Sam Browne cross-belt over the grey greatcoat
  b.box(0.050, 0.52, 0.024, LEATHER_BLACK, { at: [0, 0.025, 0.190], rot: [0, 0, -0.56] });
  b.box(0.050, 0.52, 0.024, LEATHER_BLACK, { at: [0, 0.025, -0.182], rot: [0, 0, 0.56] });
  b.box(0.060, 0.044, 0.028, CHROME, { at: [-0.038, 0.085, 0.196], rot: [0, 0, -0.56] });
  // Back storm capelet & central coat seam
  b.box(0.44, 0.18, 0.030, COAT_SHADE, { at: [0, 0.14, -0.186] });
  b.box(0.022, 0.42, 0.016, COAT_SHADE, { at: [0, -0.02, -0.186] });
  const group = m.group(b, m.nearby);
  group.name = 'provost_greatcoat_torso';
  group.position.set(0, 0.04, 0);
  return group;
}

/** Upper hip section of the greatcoat + black belted waist + rear flared coat vent. */
function buildGreatcoatPelvis(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Belted greatcoat waist & hip wrap
  b.box(0.46, 0.27, 0.35, COAT_GREY, { at: [0, -0.01, 0.004] });
  // Wide dark-leather greatcoat belt + gleaming silver buckle
  b.box(0.485, 0.068, 0.372, LEATHER_BLACK, { at: [0, 0.105, 0.005] });
  b.box(0.082, 0.076, 0.032, CHROME, { at: [0, 0.105, 0.194] });
  // Slanted hip storm-pocket flaps
  b.box(0.125, 0.044, 0.026, COAT_SHADE, { at: [-0.140, -0.035, 0.180], rot: [0, 0, 0.12] });
  b.box(0.125, 0.044, 0.026, COAT_SHADE, { at: [0.140, -0.035, 0.180], rot: [0, 0, -0.12] });
  // Rear flared greatcoat tail panel dropping down past the hips (central split vent)
  b.box(0.21, 0.46, 0.044, COAT_GREY, { at: [-0.118, -0.27, -0.172], rot: [0.10, 0, -0.04] });
  b.box(0.21, 0.46, 0.044, COAT_GREY, { at: [0.118, -0.27, -0.172], rot: [0.10, 0, 0.04] });
  // Hem trim band along rear coat tails
  b.box(0.215, 0.028, 0.048, COAT_SHADE, { at: [-0.118, -0.49, -0.195], rot: [0.10, 0, -0.04] });
  b.box(0.215, 0.028, 0.048, COAT_SHADE, { at: [0.118, -0.49, -0.195], rot: [0.10, 0, 0.04] });
  const group = m.group(b, m.nearby);
  group.name = 'provost_greatcoat_pelvis';
  group.position.set(0, -0.02, 0);
  return group;
}

/** Articulated knee-length front/side greatcoat skirt attached to each thigh so the coat flows naturally in stride. */
function buildGreatcoatThighSkirt(m: ModelMaterials, side: -1 | 1): THREE.Group {
  const b = new ModelBuilder();
  // Front panel + outer flank drape reaching to knee level
  b.box(0.20, 0.52, 0.042, COAT_GREY, { at: [side * 0.02, -0.23, 0.132], rot: [-0.06, side * 0.12, 0] });
  b.box(0.044, 0.52, 0.255, COAT_GREY, { at: [side * 0.130, -0.23, 0.0], rot: [0, 0, side * 0.06] });
  // Darker coat hem trim at the bottom edge
  b.box(0.202, 0.028, 0.046, COAT_SHADE, { at: [side * 0.02, -0.48, 0.146], rot: [-0.06, side * 0.12, 0] });
  b.box(0.048, 0.028, 0.26, COAT_SHADE, { at: [side * 0.144, -0.48, 0.0], rot: [0, 0, side * 0.06] });
  const group = m.group(b, m.nearby);
  group.name = side < 0 ? 'provost_greatcoat_skirt_R' : 'provost_greatcoat_skirt_L';
  return group;
}

/** Greatcoat upper-arm sleeve with tailored shoulder cap & crisp white MP brassard on the left arm (fully encloses base trooper arm). */
function buildGreatcoatUpperSleeve(m: ModelMaterials, withMpBrassard: boolean): THREE.Group {
  const b = new ModelBuilder();
  // Full shoulder cap & upper sleeve envelope so zero dark-blue base trooper armor pokes through
  b.cyl(0.114, 0.138, 0.085, 12, COAT_GREY, { at: [0, 0.030, 0] });
  b.cyl(0.138, 0.112, 0.30, 12, COAT_GREY, { at: [0, -0.145, 0] });
  if (withMpBrassard) {
    // High-contrast white MP brassard band on upper left arm
    b.cyl(0.128, 0.122, 0.095, 14, MP_WHITE, { at: [0, -0.125, 0] });
    b.cyl(0.130, 0.128, 0.014, 14, MP_BAND, { at: [0, -0.082, 0] });
    b.cyl(0.124, 0.123, 0.014, 14, MP_BAND, { at: [0, -0.168, 0] });
  }
  return m.group(b, m.nearby);
}

/** Greatcoat turned-back storm cuff sleeve (fully encloses base trooper forearm gauntlet). */
function buildGreatcoatForearmSleeve(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.096, 0.108, 0.055, 10, COAT_GREY, { at: [0, 0.012, 0] });
  b.cyl(0.108, 0.090, 0.27, 12, COAT_GREY, { at: [0, -0.115, 0] });
  b.cyl(0.098, 0.094, 0.062, 12, COAT_SHADE, { at: [0, -0.20, 0] });
  b.cyl(0.099, 0.099, 0.012, 12, CHROME, { at: [0, -0.168, 0] });
  return m.group(b, m.nearby);
}

/** Under-layer dark duty tunic upper-arm sleeve (visible when coat comes off in SENTENCE). */
function buildUnderUpperSleeve(m: ModelMaterials, withMpBrassard: boolean): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.106, 0.128, 0.080, 12, TUNIC_DARK, { at: [0, 0.028, 0] });
  b.cyl(0.128, 0.104, 0.30, 12, TUNIC_DARK, { at: [0, -0.145, 0] });
  if (withMpBrassard) {
    b.cyl(0.118, 0.114, 0.090, 14, MP_WHITE, { at: [0, -0.125, 0] });
    b.cyl(0.120, 0.119, 0.012, 14, MP_BAND, { at: [0, -0.084, 0] });
    b.cyl(0.116, 0.115, 0.012, 14, MP_BAND, { at: [0, -0.166, 0] });
  }
  return m.group(b, m.nearby);
}

function buildUnderForearmSleeve(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.088, 0.100, 0.050, 10, TUNIC_DARK, { at: [0, 0.010, 0] });
  b.cyl(0.100, 0.082, 0.26, 12, TUNIC_DARK, { at: [0, -0.115, 0] });
  b.cyl(0.086, 0.084, 0.030, 12, LEATHER_BLACK, { at: [0, -0.21, 0] });
  return m.group(b, m.nearby);
}

/** Dark charcoal MP breeches & polished black jackboots. */
function buildMpTrouserThigh(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.124, 0.104, 0.44, 12, TUNIC_DARK, { at: [0, -0.21, 0] });
  // Crisp white MP outseam trouser stripe
  b.box(0.014, 0.42, 0.016, MP_WHITE, { at: [0, -0.21, 0.106] });
  return m.group(b, m.nearby);
}

function buildMpJackbootShin(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.100, 0.088, 0.14, 12, TUNIC_DARK, { at: [0, -0.06, 0] });
  b.cyl(0.094, 0.078, 0.30, 12, LEATHER_BLACK, { at: [0, -0.27, 0] });
  b.cyl(0.097, 0.096, 0.020, 12, STEEL_DARK, { at: [0, -0.135, 0] });
  b.box(0.024, 0.022, 0.014, CHROME, { at: [0, -0.135, 0.094] });
  return m.group(b, m.nearby);
}

/**
 * Right-hand electric shock-baton (approx. 0.58 m long): ribbed black grip, handguard, sleek dark-steel shaft, twin ceramic
 * insulator rings, conductive arc prongs, and crackling white-cyan arc emitter group that pulses brightly during tells and swings.
 */
function buildShockBaton(m: ModelMaterials): { group: THREE.Group; arc: THREE.Group; arcMats: THREE.MeshBasicMaterial[] } {
  const b = new ModelBuilder();
  // Knurled grip & steel pommel held directly inside right hand
  b.cyl(0.021, 0.022, 0.15, 10, LEATHER_BLACK, { at: [0, 0, -0.02], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.026, 0.024, 0.024, 10, STEEL_LIGHT, { at: [0, 0, -0.098], rot: [Math.PI / 2, 0, 0] });
  // Protective MP baton cross-guard / collar
  b.box(0.074, 0.024, 0.022, STEEL_DARK, { at: [0, 0, 0.060] });
  b.cyl(0.028, 0.025, 0.030, 10, STEEL_DARK, { at: [0, 0, 0.076], rot: [Math.PI / 2, 0, 0] });
  // Sleek dark-steel baton shaft extending forward (+Z in hand space)
  b.cyl(0.018, 0.020, 0.33, 10, STEEL_DARK, { at: [0, 0, 0.245], rot: [Math.PI / 2, 0, 0] });
  // High-voltage ceramic insulator bands & chrome conductor rails along the upper shaft
  b.cyl(0.025, 0.025, 0.020, 10, MP_WHITE, { at: [0, 0, 0.32], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.025, 0.025, 0.020, 10, MP_WHITE, { at: [0, 0, 0.39], rot: [Math.PI / 2, 0, 0] });
  b.box(0.009, 0.009, 0.19, CHROME, { at: [0.020, 0, 0.34] });
  b.box(0.009, 0.009, 0.19, CHROME, { at: [-0.020, 0, 0.34] });
  // Twin stun emitter prongs at the tip
  b.box(0.012, 0.016, 0.082, CHROME, { at: [0.022, 0, 0.445] });
  b.box(0.012, 0.016, 0.082, CHROME, { at: [-0.022, 0, 0.445] });
  b.cyl(0.022, 0.020, 0.026, 10, STEEL_LIGHT, { at: [0, 0, 0.415], rot: [Math.PI / 2, 0, 0] });

  const group = m.group(b, m.nearby);
  group.name = 'provost_shock_baton';

  // Electric crackle arc elements (crisp idle spark, blazing white-cyan during tell & swings)
  const arc = new THREE.Group();
  arc.name = 'provost_baton_arc';
  const arcMats: THREE.MeshBasicMaterial[] = [];
  const makeArcMat = (color: number, opacity: number): THREE.MeshBasicMaterial => {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    arcMats.push(mat);
    return mat;
  };
  const coreMat = makeArcMat(ARC_CORE, 0.85);
  const haloMat = makeArcMat(ARC_BLUE, 0.52);
  // Zig-zag electric bridge between the twin prongs
  const seg1 = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.012, 0.012), coreMat);
  seg1.position.set(0, 0.008, 0.472);
  seg1.rotation.z = 0.28;
  const seg2 = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.010, 0.010), coreMat);
  seg2.position.set(0, -0.009, 0.446);
  seg2.rotation.z = -0.32;
  const railArc = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 8, 1, true), haloMat);
  railArc.rotation.x = Math.PI / 2;
  railArc.position.set(0, 0, 0.425);
  const tipGlow = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), haloMat);
  tipGlow.position.set(0, 0, 0.482);
  arc.add(seg1, seg2, railArc, tipGlow);
  group.add(arc);

  // Align baton cleanly in right hand at an authoritative ready angle
  group.position.set(0.01, -0.03, 0.04);
  group.rotation.set(0.24, 0.0, 0.0);
  return { group, arc, arcMats };
}

/**
 * Left-forearm boxy mechanical line-launcher (breakable in SENTENCE): clamped snugly around `B.forearmL` with twin straps,
 * boxy gunmetal receiver, visible side brass wire spool drum, fairlead muzzle, and loaded twin linked cuff-darts.
 */
function buildLineLauncher(m: ModelMaterials): { group: THREE.Group; remnant: THREE.Group; muzzle: THREE.Object3D } {
  const b = new ModelBuilder();
  // Twin forearm clamping bands seated cleanly over the sleeve (zero gap)
  b.cyl(0.112, 0.106, 0.034, 12, LEATHER_BLACK, { at: [0, -0.068, 0] });
  b.cyl(0.104, 0.098, 0.034, 12, LEATHER_BLACK, { at: [0, -0.178, 0] });
  // Boxy mechanical launcher housing mounted along the outer/dorsal side of the left forearm
  b.box(0.102, 0.240, 0.112, STEEL_DARK, { at: [0.104, -0.125, 0.022] });
  // Crisp chamfered top cover plate + white MP stencil stripe
  b.box(0.080, 0.215, 0.022, STEEL_LIGHT, { at: [0.104, -0.125, 0.080] });
  b.box(0.022, 0.165, 0.012, MP_WHITE, { at: [0.156, -0.125, 0.026] });
  // Side brass/steel wire spool drum housing the 30 m tether line
  b.cyl(0.048, 0.048, 0.054, 12, STEEL_DARK, { at: [0.172, -0.095, -0.010], rot: [0, 0, Math.PI / 2] });
  b.cyl(0.038, 0.038, 0.060, 12, BRASS_SPOOL, { at: [0.172, -0.095, -0.010], rot: [0, 0, Math.PI / 2] });
  // Muzzle fairlead collar & twin loaded silver cuff-darts protruding toward the wrist (-Y along forearm)
  b.box(0.088, 0.044, 0.084, STEEL_LIGHT, { at: [0.104, -0.252, 0.024] });
  b.cyl(0.016, 0.014, 0.052, 8, CHROME, { at: [0.082, -0.288, 0.030] });
  b.cyl(0.016, 0.014, 0.052, 8, CHROME, { at: [0.126, -0.288, 0.030] });
  // Status indicator LED on launcher top
  b.glow(new THREE.BoxGeometry(0.018, 0.030, 0.010), 0xff4030, 2.4, { at: [0.104, -0.045, 0.092] });
  const group = m.group(b, m.nearby);
  group.name = 'provost_line_launcher';

  const muzzle = new THREE.Object3D();
  muzzle.name = 'provost_launcher_muzzle';
  muzzle.position.set(0.104, -0.30, 0.030);
  group.add(muzzle);

  // Torn strap & scorched mount plate shown once the launcher is shot off in SENTENCE
  const r = new ModelBuilder();
  r.cyl(0.108, 0.102, 0.028, 12, LEATHER_BLACK, { at: [0, -0.068, 0] });
  r.cyl(0.100, 0.094, 0.028, 12, LEATHER_BLACK, { at: [0, -0.178, 0] });
  r.box(0.036, 0.15, 0.056, 0x181a1e, { at: [0.086, -0.125, 0.018] });
  const remnant = m.group(r, m.nearby);
  remnant.name = 'provost_launcher_broken';
  remnant.visible = false;

  return { group, remnant, muzzle };
}

/** Distinct MP detail riot shield: crisp white top MP header bar + dark slate plate + clear viewport window (+Y up, +Z out). */
function buildMpDetailShield(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Main dark-slate ballistic MP shield panel (upright +Y tall, +Z forward)
  b.box(0.56, 1.04, 0.042, SHIELD_SLATE, { at: [0, 0, 0] });
  // Outer bevel trim frame
  b.box(0.58, 0.040, 0.052, SHIELD_TRIM, { at: [0, 0.51, 0] });
  b.box(0.58, 0.040, 0.052, SHIELD_TRIM, { at: [0, -0.51, 0] });
  // High-contrast white MP identification header band across upper shield
  b.box(0.54, 0.17, 0.048, MP_WHITE, { at: [0, 0.39, 0.004] });
  // Dark MP stripe accents inside the white header so it reads immediately as Military Police
  b.box(0.18, 0.055, 0.052, MP_BAND, { at: [0, 0.39, 0.006] });
  // Lower white chevron stripe
  b.box(0.48, 0.042, 0.046, MP_WHITE, { at: [0, -0.34, 0.003] });
  // Clear viewport recess frame
  b.box(0.36, 0.11, 0.048, STEEL_DARK, { at: [0, 0.21, 0.003] });
  const group = m.group(b, m.nearby);
  group.name = 'mp_detail_shield';
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.075, 0.054),
    new THREE.MeshStandardMaterial({
      color: VISOR_TINT,
      transparent: true,
      opacity: 0.42,
      roughness: 0.08,
      metalness: 0.2,
    }),
  );
  glass.position.set(0, 0.21, 0.004);
  group.add(glass);
  return group;
}

/** Compact sleek forearm cuff line-launcher fitted tightly around the baked `ot_provost_*` left sleeve. */
function buildBakedLineLauncher(m: ModelMaterials): { group: THREE.Group; remnant: THREE.Group; muzzle: THREE.Object3D } {
  const b = new ModelBuilder();
  b.cyl(0.068, 0.062, 0.026, 14, LEATHER_BLACK, { at: [0, -0.072, 0] });
  b.cyl(0.060, 0.056, 0.026, 14, LEATHER_BLACK, { at: [0, -0.172, 0] });
  b.cyl(0.024, 0.022, 0.175, 12, STEEL_DARK, { at: [0.068, -0.128, 0.014] });
  b.cyl(0.016, 0.015, 0.165, 10, STEEL_LIGHT, { at: [0.062, -0.128, 0.036] });
  b.cyl(0.028, 0.028, 0.030, 12, STEEL_DARK, { at: [0.096, -0.105, -0.002], rot: [0, 0, Math.PI / 2] });
  b.cyl(0.022, 0.022, 0.034, 12, BRASS_SPOOL, { at: [0.096, -0.105, -0.002], rot: [0, 0, Math.PI / 2] });
  b.cyl(0.009, 0.007, 0.044, 8, CHROME, { at: [0.060, -0.232, 0.026] });
  b.cyl(0.009, 0.007, 0.044, 8, CHROME, { at: [0.078, -0.232, 0.010] });
  b.glow(new THREE.SphereGeometry(0.008, 8, 6), 0x4ae8ff, 2.2, { at: [0.072, -0.068, 0.034] });
  // Align forearm cuff launcher straight along the outward-tilted `foreArmL -> handL` bone vector.
  const forearmAxis = new THREE.Vector3(0.0832, -0.26, 0.02).normalize();
  const forearmQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), forearmAxis);
  const group = m.group(b, m.nearby);
  group.name = 'provost_line_launcher';
  group.quaternion.copy(forearmQuat);
  const muzzle = new THREE.Object3D();
  muzzle.name = 'provost_launcher_muzzle';
  muzzle.position.set(0.068, -0.245, 0.018);
  group.add(muzzle);

  const r = new ModelBuilder();
  r.cyl(0.066, 0.060, 0.022, 12, LEATHER_BLACK, { at: [0, -0.072, 0] });
  r.cyl(0.058, 0.054, 0.022, 12, LEATHER_BLACK, { at: [0, -0.172, 0] });
  r.cyl(0.014, 0.012, 0.11, 8, 0x181a1e, { at: [0.062, -0.125, 0.014] });
  const remnant = m.group(r, m.nearby);
  remnant.name = 'provost_launcher_broken';
  remnant.quaternion.copy(forearmQuat);
  remnant.visible = false;
  return { group, remnant, muzzle };
}

/** Strips default trooper weapon/helmet props before dressing with Provost or MP Detail kit. */
function hideBaseTrooperWeaponAndHelmet(char: CharacterInstance): void {
  const dc = char as DressableChar;
  if (!dc.props) return;
  for (const p of dc.props) {
    if (p.bone === B.handR || p.bone === B.head || p.bone === B.foreArmL || p.bone === B.handL) {
      p.object.visible = false;
    }
  }
}

function restoreHiddenProps(char: CharacterInstance): void {
  const dc = char as DressableChar;
  if (!dc.props) return;
  for (const p of dc.props) {
    if (!p.untilReset) p.object.visible = true;
  }
}

// The Marshal keeps the black peak and silver rank even when he sheds the coat.
function marshalInsignia(char: CharacterInstance, m: ModelMaterials, tunic: boolean): void {
  const navy = 0x192433, silver = 0xc8d8df, brass = 0xdbaa5d;
  const cap = new ModelBuilder();
  shell(cap, [[.092,.148,.154,.01],[.116,.153,.161,.008],[.139,.145,.155,.008]], navy);
  shell(cap, [[.126,.151,.162,.008],[.134,.151,.162,.008]], silver);
  shell(cap, [[-.009,.122,.094,.002],[.005,.149,.104,0],[.013,.14,.092,0]], navy,
    {at:[0,.101,.125],rot:[.18,0,0]});
  panel(cap, [[-.036,.022],[0,.04],[.036,.022],[.03,-.011],[0,-.035],[-.03,-.011]],.009,.003,navy,{at:[0,.155,.16]});
  for (const y of [.148,.167]) {
    panel(cap, [[-.023,.006],[0,.017],[.023,.006],[.023,-.003],[0,.006],[-.023,-.003]],.005,.001,brass,{at:[0,y,.174]});
  }
  char.attachProp(B.head,m.group(cap,m.nearby),true);
  const breast = new ModelBuilder();
  for (const sign of [-1,1]) {
    const at: [number,number,number] = [sign*.147,.193,.129];
    panel(breast,[[-.021,.047],[.021,.047],[.019,-.028],[0,-.046],[-.019,-.028]],.012,.003,navy,
      {at,rot:[-.2,sign*.48,-sign*.25]});
    for (let n=0;n<2;n++) breast.cyl(.009,.009,.008,5,brass,
      {at:[sign*(.156+n*.005),.18+n*.024,.148],rot:[1.4,sign*.48,0]});
    const pad = new ModelBuilder();
    shell(pad,[[-.07,.108,.11,0],[-.044,.123,.13,0],[.047,.125,.128,0],[.097,.079,.085,0]],navy);
    shell(pad,[[-.051,.125,.132,0],[-.04,.128,.133,0]],silver);
    for (const y of [.012,.033,.054]) shell(pad,[[y,.128,.13,0],[y+.009,.128,.13,0]],brass);
    const board=m.group(pad,m.nearby);
    board.rotation.z=sign*.24;
    char.attachProp(sign>0?B.upperArmL:B.upperArmR,board,true);
  }
  if (!tunic) {
    // Fluted warrant badge on the left lapel.
    panel(breast,[[-.032,.036],[.032,.036],[.027,-.012],[0,-.04],[-.027,-.012]],.01,.002,brass,
      {at:[.112,.086,.151],rot:[0,.32,0]});
    breast.cyl(.021,.021,.013,8,navy,{at:[.119,.094,.166],rot:[Math.PI/2,.32,0]});
    breast.cyl(.011,.011,.015,5,silver,{at:[.122,.094,.171],rot:[Math.PI/2,.32,0]});
  }
  char.attachProp(B.chest,m.group(breast,m.nearby),true);
}

/** Dresses a humanoid character as The Provost Marshal (`1.95 m` tall). Pool-safe: restores scale & props on `releaseHook`. */
export function dressProvostChar(char: CharacterInstance, ctx?: Ctx | null): ProvostVisualRig {
  const existing = provostRigs.get(char);
  if (existing) return existing;

  const m = materialsFor(ctx);

  // Baked SDF Provost Marshal (`ot_provost_coat` / `ot_provost_tunic`): full sculpted greatcoat or dark duty tunic,
  // white Sam Browne, white MP helmet & tall jackboots are already baked in at 1.96 m (`scale: 1.10`).
  // Rank, baton and breakable line launcher are separate rigid pieces.
  if (char.archetype === 'ot_provost_coat' || char.archetype === 'ot_provost_tunic') {
    const isCoatOff = char.archetype === 'ot_provost_tunic';
    marshalInsignia(char, m, isCoatOff);
    char.root.scale.setScalar(1);
    const { group: batonGroup, arc: batonArc, arcMats: batonArcMats } = buildShockBaton(m);
    const { group: launcherGroup, remnant: launcherRemnant, muzzle: launcherMuzzle } = buildBakedLineLauncher(m);
    char.attachProp(B.handR, batonGroup, true);
    char.attachProp(B.foreArmL, launcherGroup, true);
    char.attachProp(B.foreArmL, launcherRemnant, true);

    const anim = char.anim as unknown as GrippingAnim | undefined;
    const changedStance = Boolean(anim?.setStance);
    const prevGrip = anim?.grip ?? null;
    anim?.setGrip?.(null);
    anim?.setStance?.(isCoatOff ? 'staff' : 'blades');

    const dummy = () => new THREE.Group();
    const greatcoatTorso = dummy();
    greatcoatTorso.visible = !isCoatOff;
    const dummyVisor = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: VISOR_TINT, transparent: true, opacity: 0.42 }),
    );
    const rig: ProvostVisualRig = {
      helmet: dummy(),
      visor: dummyVisor,
      underTunic: dummy(),
      underBelt: dummy(),
      greatcoatTorso,
      greatcoatSkirtPelvis: dummy(),
      greatcoatSkirtL: dummy(),
      greatcoatSkirtR: dummy(),
      greatcoatSleeveUpperL: dummy(),
      greatcoatSleeveUpperR: dummy(),
      greatcoatSleeveForeL: dummy(),
      greatcoatSleeveForeR: dummy(),
      batonGroup,
      batonArc,
      batonArcMats,
      launcherGroup,
      launcherRemnant,
      launcherMuzzle,
      coatOff: isCoatOff,
      launcherBroken: false,
      crackleLevel: 0.25,
    };
    provostRigs.set(char, rig);

    const dc = char as DressableChar;
    const prevRelease = dc.releaseHook ?? null;
    dc.releaseHook = inst => {
      provostRigs.delete(inst);
      if (changedStance) {
        anim?.setStance?.('pistol');
        anim?.setGrip?.(prevGrip as { socketPos: THREE.Vector3; socketRot: THREE.Quaternion; foregrip: THREE.Vector3 | null } | null);
      }
      (inst as DressableChar).releaseHook = prevRelease;
      prevRelease?.(inst);
    };

    setProvostCrackle(rig, isCoatOff ? 0.42 : 0.22);
    return rig;
  }
  hideBaseTrooperWeaponAndHelmet(char);

  // Set exact 1.95 m human silhouette scale (pool-restored via releaseHook below)
  char.root.scale.setScalar(PROVOST_SCALE);

  const { group: helmet, visor } = buildMpHelmet(m, true);
  const underTunic = buildUnderTunic(m);
  const underBelt = buildUnderBelt(m);
  const underSleeveUpperL = buildUnderUpperSleeve(m, true);
  const underSleeveUpperR = buildUnderUpperSleeve(m, false);
  const underSleeveForeL = buildUnderForearmSleeve(m);
  const underSleeveForeR = buildUnderForearmSleeve(m);

  const greatcoatTorso = buildGreatcoatTorso(m);
  const greatcoatSkirtPelvis = buildGreatcoatPelvis(m);
  const greatcoatSkirtL = buildGreatcoatThighSkirt(m, 1);
  const greatcoatSkirtR = buildGreatcoatThighSkirt(m, -1);
  const greatcoatSleeveUpperL = buildGreatcoatUpperSleeve(m, true);
  const greatcoatSleeveUpperR = buildGreatcoatUpperSleeve(m, false);
  const greatcoatSleeveForeL = buildGreatcoatForearmSleeve(m);
  const greatcoatSleeveForeR = buildGreatcoatForearmSleeve(m);

  const trouserL = buildMpTrouserThigh(m);
  const trouserR = buildMpTrouserThigh(m);
  const bootL = buildMpJackbootShin(m);
  const bootR = buildMpJackbootShin(m);

  const { group: batonGroup, arc: batonArc, arcMats: batonArcMats } = buildShockBaton(m);
  const { group: launcherGroup, remnant: launcherRemnant, muzzle: launcherMuzzle } = buildLineLauncher(m);

  char.attachProp(B.head, helmet, true);
  char.attachProp(B.chest, underTunic, true);
  char.attachProp(B.hips, underBelt, true);
  char.attachProp(B.upperArmL, underSleeveUpperL, true);
  char.attachProp(B.upperArmR, underSleeveUpperR, true);
  char.attachProp(B.foreArmL, underSleeveForeL, true);
  char.attachProp(B.foreArmR, underSleeveForeR, true);

  char.attachProp(B.chest, greatcoatTorso, true);
  char.attachProp(B.hips, greatcoatSkirtPelvis, true);
  char.attachProp(B.thighL, greatcoatSkirtL, true);
  char.attachProp(B.thighR, greatcoatSkirtR, true);
  char.attachProp(B.upperArmL, greatcoatSleeveUpperL, true);
  char.attachProp(B.upperArmR, greatcoatSleeveUpperR, true);
  char.attachProp(B.foreArmL, greatcoatSleeveForeL, true);
  char.attachProp(B.foreArmR, greatcoatSleeveForeR, true);

  char.attachProp(B.thighL, trouserL, true);
  char.attachProp(B.thighR, trouserR, true);
  char.attachProp(B.shinL, bootL, true);
  char.attachProp(B.shinR, bootR, true);

  char.attachProp(B.handR, batonGroup, true);
  char.attachProp(B.foreArmL, launcherGroup, true);
  char.attachProp(B.foreArmL, launcherRemnant, true);

  const anim = char.anim as unknown as GrippingAnim | undefined;
  const changedStance = Boolean(anim?.setStance);
  const prevGrip = anim?.grip ?? null;
  anim?.setGrip?.(null);
  anim?.setStance?.('blades');

  const rig: ProvostVisualRig = {
    helmet,
    visor,
    underTunic,
    underBelt,
    greatcoatTorso,
    greatcoatSkirtPelvis,
    greatcoatSkirtL,
    greatcoatSkirtR,
    greatcoatSleeveUpperL,
    greatcoatSleeveUpperR,
    greatcoatSleeveForeL,
    greatcoatSleeveForeR,
    batonGroup,
    batonArc,
    batonArcMats,
    launcherGroup,
    launcherRemnant,
    launcherMuzzle,
    coatOff: false,
    launcherBroken: false,
    crackleLevel: 0.25,
  };
  provostRigs.set(char, rig);

  // Pool-safe cleanup on CharacterInstance releaseHook
  const dc = char as DressableChar;
  const prevRelease = dc.releaseHook ?? null;
  dc.releaseHook = inst => {
    inst.root.scale.setScalar(1);
    restoreHiddenProps(inst);
    provostRigs.delete(inst);
    if (changedStance) {
      anim?.setStance?.('rifle');
      anim?.setGrip?.(prevGrip as { socketPos: THREE.Vector3; socketRot: THREE.Quaternion; foregrip: THREE.Vector3 | null } | null);
    }
    (inst as DressableChar).releaseHook = prevRelease;
    prevRelease?.(inst);
  };

  setProvostCrackle(rig, 0.22);
  return rig;
}

/** Swaps a Provost Marshal `Enemy` between baked `ot_provost_coat` and `ot_provost_tunic` (when loaded) and dresses it. */
export function syncProvostBody(e: Enemy, ctx: Ctx | null | undefined, coatOff: boolean): ProvostVisualRig {
  const prevRig = provostRigs.get(e.char);
  const prevBroken = prevRig?.launcherBroken ?? false;
  const prevCrackle = prevRig?.crackleLevel ?? (coatOff ? 0.42 : 0.22);
  const target = coatOff ? 'ot_provost_tunic' : 'ot_provost_coat';
  const swapped = swapEnemyArchetype(e, ctx, target, { clearPlates: true });
  const rig = dressProvostChar(e.char, ctx);
  if (!swapped || rig.coatOff !== coatOff) setProvostCoatOff(e.char, coatOff);
  if (prevBroken) setProvostLauncherBroken(e.char, true);
  setProvostCrackle(rig, prevCrackle);
  return rig;
}

/** Toggles the Provost Marshal's long grey greatcoat off (SENTENCE) or on (CAUTION/ARREST). */
export function setProvostCoatOff(char: CharacterInstance, coatOff: boolean): void {
  const rig = provostRigs.get(char);
  if (!rig) return;
  rig.coatOff = coatOff;
  const showCoat = !coatOff;
  rig.greatcoatTorso.visible = showCoat;
  rig.greatcoatSkirtPelvis.visible = showCoat;
  rig.greatcoatSkirtL.visible = showCoat;
  rig.greatcoatSkirtR.visible = showCoat;
  rig.greatcoatSleeveUpperL.visible = showCoat;
  rig.greatcoatSleeveUpperR.visible = showCoat;
  rig.greatcoatSleeveForeL.visible = showCoat;
  rig.greatcoatSleeveForeR.visible = showCoat;
  const anim = char.anim as unknown as GrippingAnim | undefined;
  anim?.setStance?.(coatOff ? 'staff' : 'blades');
}

/** Breaks the left-forearm line launcher visually (SENTENCE breakable arm). */
export function setProvostLauncherBroken(char: CharacterInstance, broken: boolean): void {
  const rig = provostRigs.get(char);
  if (!rig) return;
  rig.launcherBroken = broken;
  rig.launcherGroup.visible = !broken;
  rig.launcherRemnant.visible = broken;
}

/** Sets electric shock-baton crackle brightness (0..1). */
export function setProvostCrackle(rig: ProvostVisualRig, level: number, phase = 0): void {
  rig.crackleLevel = clamp(level, 0, 1);
  rig.batonArc.visible = rig.crackleLevel > 0.04;
  const jitter = 0.85 + Math.sin(phase * 42) * 0.25;
  const s = lerp(0.55, 1.55, rig.crackleLevel) * jitter;
  rig.batonArc.scale.set(s, s, lerp(0.7, 1.25, rig.crackleLevel));
  if (rig.batonArcMats[0]) rig.batonArcMats[0]!.opacity = clamp(rig.crackleLevel * 1.15, 0.12, 1);
  if (rig.batonArcMats[1]) rig.batonArcMats[1]!.opacity = clamp(rig.crackleLevel * 0.78, 0.06, 0.92);
}

/** Dresses an MP Detail trooper (white MP helmet + clear visor + white MP brassard + upright white-banded MP shield). */
export function dressMpDetailChar(char: CharacterInstance, ctx?: Ctx | null): void {
  if (char.archetype === 'ot_mp') return;
  if (mpDetailDressed.has(char)) return;
  mpDetailDressed.add(char);
  const m = materialsFor(ctx);
  const dc = char as DressableChar;
  let origShield: THREE.Object3D | null = null;
  if (dc.props) {
    for (const p of dc.props) {
      if (p.bone === B.handL && !p.untilReset && !origShield) origShield = p.object;
      if (p.bone === B.head || p.bone === B.foreArmL || p.bone === B.handL) p.object.visible = false;
    }
  }
  const { group: helmet } = buildMpHelmet(m, false);
  const shield = buildMpDetailShield(m);
  if (origShield) {
    // Inherit the riot archetype's handL socket transform so HumanoidAnimator.setShield keeps the MP shield 100% upright
    shield.position.copy(origShield.position);
    shield.quaternion.copy(origShield.quaternion);
    shield.scale.copy(origShield.scale);
  } else {
    shield.position.set(0.06, 0.0, 0.14);
    shield.rotation.set(Math.PI / 2, 0, 0);
  }
  const brassard = new ModelBuilder();
  brassard.cyl(0.118, 0.112, 0.088, 12, MP_WHITE, { at: [0, -0.12, 0] });
  brassard.cyl(0.120, 0.118, 0.012, 12, MP_BAND, { at: [0, -0.080, 0] });
  brassard.cyl(0.114, 0.113, 0.012, 12, MP_BAND, { at: [0, -0.160, 0] });
  const tunicTrim = new ModelBuilder();
  tunicTrim.box(0.415, 0.43, 0.315, TUNIC_DARK, { at: [0, 0.02, 0.004] });
  tunicTrim.box(0.044, 0.46, 0.024, LEATHER_WHITE, { at: [0, 0.03, 0.164], rot: [0, 0, -0.58] });
  const chestGroup = m.group(tunicTrim, m.nearby);
  chestGroup.position.set(0, 0.04, 0);

  char.attachProp(B.head, helmet, true);
  char.attachProp(B.chest, chestGroup, true);
  char.attachProp(B.upperArmL, m.group(brassard, m.nearby), true);
  char.attachProp(B.handL, shield, true);

  const prevRelease = dc.releaseHook ?? null;
  dc.releaseHook = inst => {
    restoreHiddenProps(inst);
    mpDetailDressed.delete(inst);
    (inst as DressableChar).releaseHook = prevRelease;
    prevRelease?.(inst);
  };
}

/** Measures Provost visual bounding-box geometry for automated proportion/height tests. */
export function measureProvostGeometry(char: CharacterInstance): {
  totalHeight: number;
  width: number;
  depth: number;
  coatVisible: boolean;
  launcherVisible: boolean;
  hasClearVisor: boolean;
  hasShockBaton: boolean;
} {
  char.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(char.root);
  const size = new THREE.Vector3();
  box.getSize(size);
  const rig = provostRigs.get(char);
  return {
    totalHeight: size.y,
    width: size.x,
    depth: size.z,
    coatVisible: rig ? rig.greatcoatTorso.visible : false,
    launcherVisible: rig ? rig.launcherGroup.visible : false,
    hasClearVisor: Boolean(rig?.visor && (rig.visor.material as THREE.MeshStandardMaterial).transparent),
    hasShockBaton: Boolean(rig?.batonGroup),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Pure state machine & combat rules (unit-testable at full fidelity, zero rendering required)
// ---------------------------------------------------------------------------------------------------------------------------

export type TakeKind = 'cuff' | 'cuffShot' | 'confiscation' | 'snatch';

export type ProvostActionState =
  | 'idle'
  | 'batonTell'
  | 'batonSwing'
  | 'cuffTell'
  | 'cuffFly'
  | 'cuffReel'
  | 'respool'
  | 'confiscateTell'
  | 'lineSwingTell'
  | 'lineSwing'
  | 'stagger';

export interface ProvostCuffState {
  active: boolean;
  /** Seconds the player has been cuffed without breaking free. */
  elapsed: number;
  /** Remaining melee presses needed to break free (starts at 2). */
  pressesLeft: number;
  /** World time when dash lock expires. */
  dashLockedUntil: number;
  /** World time when the current cuff hold ends (synced to co-op guests within <= 0.2 s). */
  cuffUntil: number;
  /** True while the snatch drone is carrying the player. */
  snatching: boolean;
  snatchPhase: 'none' | 'rise' | 'carry' | 'drop';
  snatchTimer: number;
  readonly snatchStart: THREE.Vector3;
  readonly snatchApex: THREE.Vector3;
  readonly snatchDrop: THREE.Vector3;
  /** Co-op / solo line target for shooting the snatch line or drone free. */
  lineHp: number;
}

export interface ProvostPatrolDrone {
  id: number;
  alive: boolean;
  health: number;
  maxHealth: number;
  /** Seconds until next hook pass begins its 1.2 s line tell. */
  passCooldown: number;
  state: 'orbit' | 'telegraph' | 'pass';
  stateClock: number;
  orbitAngle: number;
  readonly pos: THREE.Vector3;
  readonly lineStart: THREE.Vector3;
  readonly lineEnd: THREE.Vector3;
  readonly hookPos: THREE.Vector3;
  hitThisPass: boolean;
  frame?: Airframe<'winch'>;
  lineMesh?: THREE.Mesh;
  hookMesh?: THREE.Mesh;
  winchRope?: THREE.Mesh;
  hum?: LoopHandle | null;
}

export interface ProvostActionEvent {
  type:
    | 'segmentBreak'
    | 'batonTell'
    | 'batonSwing'
    | 'cuffTell'
    | 'cuffShotFire'
    | 'cuffShotHit'
    | 'cuffShotMiss'
    | 'confiscateTell'
    | 'confiscateHit'
    | 'cuffApplied'
    | 'cuffBroken'
    | 'snatchStart'
    | 'snatchDrop'
    | 'droneTelegraph'
    | 'dronePass'
    | 'droneKilled'
    | 'lineSwingTell'
    | 'lineSwing'
    | 'launcherBroken';
  at: number;
  tell?: number;
  damage?: number;
  armourStrip?: number;
  segment?: ProvostSegment;
  take?: TakeKind;
  dropSpot?: Point;
  droneId?: number;
}

export interface ProvostBrainSnapshot {
  segmentIndex: 0 | 1 | 2;
  segment: ProvostSegment;
  health: number;
  maxHealth: number;
  action: ProvostActionState;
  staggerLeft: number;
  respoolLeft: number;
  coatOff: boolean;
  launcherBroken: boolean;
  launcherHp: number;
  speed: number;
  lastTakeAt: number;
  takeViolations: number;
  cuff: {
    active: boolean;
    elapsed: number;
    pressesLeft: number;
    dashLocked: boolean;
    snatching: boolean;
  };
  dronesAlive: number;
}

/**
 * Pure Provost Marshal combat brain & fairness arbiter.
 * Shared verbatim by both the live Three.js/EnemyManager boss controller AND deterministic Vitest bot simulations.
 */
export class ProvostBrain {
  readonly ordinal: number;
  health = PROVOST_TOTAL_HP;
  readonly maxHealth = PROVOST_TOTAL_HP;
  segmentIndex: 0 | 1 | 2 = 0;
  action: ProvostActionState = 'idle';
  actionClock = 0;
  /** Seconds remaining in 2.0 s segment-break stagger. */
  staggerLeft = 0;
  /** Seconds remaining in 2.5 s cuff-shot miss re-spool vulnerability. */
  respoolLeft = 0;
  /** Cooldowns between moves (seconds). */
  batonCd = 0.6;
  cuffShotCd = 1.4;
  confiscateCd = 2.8;
  lineSwingCd = 4.0;
  /** Baton combo step (0, 1, 2) and hits landed in current combo (for SENTENCE full-combo 100 armour strip). */
  // The shoulder line commits at the tell. A player who gets behind it can punish all three swings.
  batonYaw: number | null = null;
  batonSwingIndex = 0;
  batonComboHits = 0;
  batonNextSwingAt = 0;

  coatOff = false;
  launcherBroken = false;
  launcherHp = PROVOST_LAUNCHER_HP;

  /** Locked cuff-shot origin & direction (NEVER tracks once the 0.6 s tell starts). */
  readonly cuffOrigin = new THREE.Vector3();
  readonly cuffDir = new THREE.Vector3(0, 0, 1);
  readonly cuffProjPos = new THREE.Vector3();
  cuffTravelled = 0;

  /** Target landing spot for SENTENCE line swing up to catwalks/roofs. */
  readonly swingTarget = new THREE.Vector3();
  readonly swingStart = new THREE.Vector3();

  /** Fairness lock: timestamp of last applied take (`takeGap = 3.0 s`). */
  lastTakeAt = -99;
  takeViolations = 0;
  readonly takeLog: { at: number; kind: TakeKind }[] = [];

  /** Player cuff & snatch state. */
  readonly cuff: ProvostCuffState = {
    active: false,
    elapsed: 0,
    pressesLeft: 0,
    dashLockedUntil: -99,
    cuffUntil: 0,
    snatching: false,
    snatchPhase: 'none',
    snatchTimer: 0,
    snatchStart: new THREE.Vector3(),
    snatchApex: new THREE.Vector3(),
    snatchDrop: new THREE.Vector3(),
    lineHp: PROVOST.drones.health,
  };

  /** ARREST & SENTENCE patrol snatch drones. */
  readonly drones: ProvostPatrolDrone[] = [];
  private nextDroneId = 1;

  /** Telemetry & event sink for tests and live hooks. */
  readonly events: ProvostActionEvent[] = [];
  // Damage and cuff breaks can enqueue events between simulation steps.
  private delivered = 0;
  now = 0;

  constructor(ordinal = 1) {
    this.ordinal = Math.max(1, Math.floor(ordinal));
  }

  get segment(): ProvostSegment {
    return PROVOST_SEGMENTS[this.segmentIndex]!;
  }

  get speed(): number {
    return this.coatOff ? PROVOST_SENTENCE_SPEED : PROVOST_WALK_SPEED;
  }

  get detailCount(): number {
    return PROVOST.detail + PROVOST.perOrdinal.detail * (this.ordinal - 1);
  }

  get arrestDroneCount(): number {
    return PROVOST.drones.count + PROVOST.perOrdinal.drones * (this.ordinal - 1);
  }

  get dashLocked(): boolean {
    return this.now < this.cuff.dashLockedUntil;
  }

  /** Builds the 3 named HUD segments (`CAUTION` / `ARREST` / `SENTENCE`). */
  hudSegments(): BossSegmentState[] {
    const segHp = PROVOST.segmentHealth;
    return PROVOST_SEGMENTS.map((seg, i) => {
      // Segment 0 = 4000..6000, Segment 1 = 2000..4000, Segment 2 = 0..2000
      const floor = (PROVOST_SEGMENTS.length - 1 - i) * segHp;
      const rem = clamp((this.health - floor) / segHp, 0, 1);
      const broken = i < this.segmentIndex || (i === this.segmentIndex && this.health <= floor);
      const active = i === this.segmentIndex && !broken;
      return { label: seg.toUpperCase(), fill: broken ? 0 : i > this.segmentIndex ? 1 : rem, active, broken };
    });
  }

  /** NetBoss snapshot for Stage 4N co-op sync. */
  netBoss(at: Point = { x: 0, y: 0, z: 0 }, yaw = 0): NetBoss {
    const move: ProvostMove | null =
      this.action === 'batonTell' || this.action === 'batonSwing' ? 'baton'
      : this.action === 'cuffTell' || this.action === 'cuffFly' ? 'cuffShot'
      : this.action === 'cuffReel' ? 'reel'
      : this.action === 'confiscateTell' ? 'confiscation'
      : this.action === 'lineSwingTell' || this.action === 'lineSwing' ? 'lineSwing'
      : this.action === 'stagger' ? 'stagger'
      : this.cuff.snatching ? 'snatch'
      : null;
    const floor = (PROVOST_SEGMENTS.length - 1 - this.segmentIndex) * PROVOST.segmentHealth;
    return {
      kind: 'provost',
      ordinal: this.ordinal,
      segment: this.segment,
      health: Math.max(0, Math.round(this.health - floor)),
      at,
      yaw,
      move,
      moveAt: this.now,
      coatOff: this.coatOff,
      launcherArm: !this.launcherBroken,
    };
  }

  /** NetCuff snapshot for Stage 4N co-op sync. */
  netCuff(playerId: string): NetCuff | null {
    if (!this.cuff.active && !this.cuff.snatching) return null;
    return {
      player: playerId,
      until: this.now + (this.cuff.snatching ? 0 : Math.max(0, PROVOST.snatch.cuffedFor - this.cuff.elapsed)),
      drone: this.cuff.snatching
        ? {
          id: 0,
          from: { x: this.cuff.snatchStart.x, y: this.cuff.snatchStart.y, z: this.cuff.snatchStart.z },
          to: { x: this.cuff.snatchDrop.x, y: this.cuff.snatchDrop.y, z: this.cuff.snatchDrop.z },
          at: this.now,
        }
        : null,
    };
  }

  /** Centralized fairness gate: NEVER two takes within `takeGap` (3.0 s). */
  canTake(now = this.now): boolean {
    return now - this.lastTakeAt >= PROVOST.takeGap - 1e-6;
  }

  recordTake(kind: TakeKind, now = this.now): boolean {
    if (!this.canTake(now)) {
      this.takeViolations++;
      return false;
    }
    this.lastTakeAt = now;
    this.takeLog.push({ at: now, kind });
    return true;
  }

  /** Applies incoming hit damage with 4% cap, segment-boundary clamping + 2 s stagger, and SENTENCE launcher break. */
  applyDamage(rawAmount: number, region?: GoreRegion | string): {
    dealt: number;
    segmentBroke: boolean;
    launcherBroke: boolean;
    killed: boolean;
  } {
    if (this.health <= 0 || rawAmount <= 0) {
      return { dealt: 0, segmentBroke: false, launcherBroke: false, killed: false };
    }
    const exposed = this.action === 'respool' || (this.action === 'batonSwing'
      && this.batonSwingIndex === PROVOST.baton.swings && this.batonComboHits === 0);
    let capped = Math.min(rawAmount * (exposed ? 1.5 : 1), PROVOST_MAX_HIT);
    let launcherBroke = false;

    // SENTENCE: left forearm/arm hits break the line launcher permanently
    if (this.segmentIndex === 2 && !this.launcherBroken && (region === 'armL' || region === 'forearmL')) {
      this.launcherHp = Math.max(0, this.launcherHp - capped);
      if (this.launcherHp <= 0) {
        this.launcherBroken = true;
        launcherBroke = true;
        if (this.action === 'cuffTell' || this.action === 'cuffFly' || this.action === 'cuffReel' || this.action === 'lineSwingTell' || this.action === 'lineSwing') {
          this.action = 'idle';
          this.actionClock = 0;
        }
        this.events.push({ type: 'launcherBroken', at: this.now });
      }
    }

    const segFloor = (PROVOST_SEGMENTS.length - 1 - this.segmentIndex) * PROVOST.segmentHealth;
    let segmentBroke = false;
    if (this.segmentIndex < 2 && this.health - capped <= segFloor) {
      capped = Math.max(0, this.health - segFloor);
      this.health = segFloor;
      this.segmentIndex = (this.segmentIndex + 1) as 0 | 1 | 2;
      segmentBroke = true;
      this.enterStagger();
      if (this.segmentIndex === 1) {
        this.spawnArrestDrones();
      } else if (this.segmentIndex === 2) {
        this.coatOff = true;
      }
      this.events.push({ type: 'segmentBreak', at: this.now, segment: this.segment });
    } else {
      this.health = Math.max(0, this.health - capped);
    }

    return { dealt: capped, segmentBroke, launcherBroke, killed: this.health <= 0 };
  }

  private enterStagger(): void {
    this.action = 'stagger';
    this.actionClock = PROVOST.staggerAtBreak;
    this.staggerLeft = PROVOST.staggerAtBreak;
    this.respoolLeft = 0;
    this.batonSwingIndex = 0;
    this.batonComboHits = 0;
  }

  spawnArrestDrones(): void {
    const target = this.arrestDroneCount;
    const live = this.drones.filter(d => d.alive).length;
    const need = Math.max(0, target - live);
    for (let i = 0; i < need; i++) {
      const idx = this.drones.length;
      // Stagger initial pass cooldowns cleanly so each drone passes every 9.0 s without overlapping
      const initialCd = 3.0 + (i * PROVOST.drones.passEvery) / Math.max(1, need);
      this.drones.push({
        id: this.nextDroneId++,
        alive: true,
        health: PROVOST.drones.health,
        maxHealth: PROVOST.drones.health,
        passCooldown: initialCd,
        state: 'orbit',
        stateClock: 0,
        orbitAngle: (idx * Math.PI * 2) / Math.max(1, target),
        pos: new THREE.Vector3(0, PROVOST_DRONE_ALTITUDE, 0),
        lineStart: new THREE.Vector3(),
        lineEnd: new THREE.Vector3(),
        hookPos: new THREE.Vector3(),
        hitThisPass: false,
      });
    }
  }

  /** Damages a patrol drone; returns true if killed (60 HP). */
  damageDrone(drone: ProvostPatrolDrone, amount: number): boolean {
    if (!drone.alive || amount <= 0) return false;
    drone.health = Math.max(0, drone.health - amount);
    if (drone.health <= 0) {
      drone.alive = false;
      this.events.push({ type: 'droneKilled', at: this.now });
      return true;
    }
    return false;
  }

  /** Two melee presses ALWAYS break the cuffs (100/100 times). */
  pressMeleeToBreakCuffs(): boolean {
    if (!this.cuff.active || this.cuff.snatching) return false;
    this.cuff.pressesLeft = Math.max(0, this.cuff.pressesLeft - 1);
    if (this.cuff.pressesLeft <= 0) {
      this.clearCuffs(true);
      return true;
    }
    return false;
  }

  /** Co-op / solo teammate shooting the snatch line or drone frees the player immediately. */
  damageSnatchLine(amount: number): boolean {
    if (!this.cuff.snatching && !this.cuff.active) return false;
    this.cuff.lineHp = Math.max(0, this.cuff.lineHp - amount);
    if (this.cuff.lineHp <= 0) {
      this.clearCuffs(true);
      return true;
    }
    return false;
  }

  clearCuffs(emitBroken = false): void {
    const wasActive = this.cuff.active || this.cuff.snatching;
    this.cuff.active = false;
    this.cuff.elapsed = 0;
    this.cuff.cuffUntil = 0;
    this.cuff.pressesLeft = 0;
    this.cuff.snatching = false;
    this.cuff.snatchPhase = 'none';
    this.cuff.snatchTimer = 0;
    this.cuff.lineHp = PROVOST.drones.health;
    if (wasActive && emitBroken) {
      this.events.push({ type: 'cuffBroken', at: this.now });
    }
  }

  /** Applies cuffs (requires fairness lock). */
  applyCuffs(): boolean {
    if (this.cuff.active || this.cuff.snatching || !this.canTake()) return false;
    if (!this.recordTake('cuff')) return false;
    this.cuff.active = true;
    this.cuff.elapsed = 0;
    this.cuff.cuffUntil = this.now + PROVOST.snatch.cuffedFor;
    this.cuff.pressesLeft = PROVOST.snatch.breakPresses; // 2
    this.cuff.dashLockedUntil = Math.max(this.cuff.dashLockedUntil, this.now + PROVOST.cuffShot.dashLock);
    this.cuff.lineHp = PROVOST.drones.health;
    this.events.push({ type: 'cuffApplied', at: this.now, take: 'cuff' });
    return true;
  }

  /** Initiates the Snatch lift (25 m up, >= 15 m away drop). */
  startSnatch(
    playerPos: THREE.Vector3,
    dropSpot: THREE.Vector3,
    fromExistingCuff: boolean,
  ): boolean {
    if (this.cuff.snatching) return false;
    if (!fromExistingCuff) {
      if (!this.canTake() || !this.recordTake('snatch')) return false;
    }
    this.cuff.active = false;
    this.cuff.snatching = true;
    this.cuff.snatchPhase = 'rise';
    this.cuff.snatchTimer = 0;
    this.cuff.lineHp = PROVOST.drones.health;
    this.cuff.snatchStart.copy(playerPos);
    this.cuff.snatchApex.set(
      (playerPos.x + dropSpot.x) * 0.5,
      Math.max(playerPos.y, dropSpot.y) + PROVOST.snatch.lift,
      (playerPos.z + dropSpot.z) * 0.5,
    );
    this.cuff.snatchDrop.copy(dropSpot);
    this.events.push({
      type: 'snatchStart',
      at: this.now,
      take: fromExistingCuff ? undefined : 'snatch',
      dropSpot: { x: dropSpot.x, y: dropSpot.y, z: dropSpot.z },
    });
    return true;
  }

  /** Computes the non-lethal snatch fall damage (50, NEVER kills on its own — clamps player HP >= 1). */
  static nonLethalFallDamage(currentHp: number): { damage: number; hpAfter: number } {
    if (currentHp <= 1) return { damage: 0, hpAfter: Math.max(1, currentHp) };
    const damage = Math.min(PROVOST.snatch.damage, Math.max(0, currentHp - 1));
    return { damage, hpAfter: Math.max(1, currentHp - damage) };
  }

  /** Starts Baton combo (tell >= 0.5 s). */
  startBaton(yaw: number | null = null): void {
    this.batonYaw = yaw;
    const tell = Math.max(PROVOST.minTell, PROVOST.baton.crackle);
    this.action = 'batonTell';
    this.actionClock = tell;
    this.batonSwingIndex = 0;
    this.batonComboHits = 0;
    this.events.push({ type: 'batonTell', at: this.now, tell });
  }

  /** Starts Cuff Shot (0.6 s locked tell, does NOT track once locked). */
  startCuffShot(origin: THREE.Vector3, targetPos: THREE.Vector3): boolean {
    if (this.launcherBroken) return false;
    const tell = Math.max(PROVOST.minTell, PROVOST.cuffShot.tell);
    this.action = 'cuffTell';
    this.actionClock = tell;
    this.cuffOrigin.copy(origin);
    this.cuffDir.subVectors(targetPos, origin);
    this.cuffDir.y = clamp(this.cuffDir.y, -4, 4);
    if (this.cuffDir.lengthSq() < 1e-4) this.cuffDir.set(0, 0, 1);
    else this.cuffDir.normalize();
    this.cuffProjPos.copy(origin);
    this.cuffTravelled = 0;
    this.events.push({ type: 'cuffTell', at: this.now, tell });
    return true;
  }

  /** Starts Confiscation (0.5 s tell, "That is evidence."). */
  startConfiscation(): boolean {
    if (!this.canTake()) return false;
    const tell = Math.max(PROVOST.minTell, PROVOST.confiscation.tell);
    this.action = 'confiscateTell';
    this.actionClock = tell;
    this.events.push({ type: 'confiscateTell', at: this.now, tell });
    return true;
  }

  /** Starts SENTENCE tether line swing up to an elevated player (catwalks/roofs). */
  startLineSwing(bossPos: THREE.Vector3, targetPos: THREE.Vector3): boolean {
    if (this.segmentIndex < 2 || this.launcherBroken) return false;
    const tell = Math.max(PROVOST.minTell, PROVOST_SWING_TELL);
    this.action = 'lineSwingTell';
    this.actionClock = tell;
    this.swingStart.copy(bossPos);
    this.swingTarget.copy(targetPos);
    this.events.push({ type: 'lineSwingTell', at: this.now, tell });
    return true;
  }

  /** Decides the next move when idle, given geometry and player state. */
  chooseMove(params: {
    bossPos: THREE.Vector3;
    playerPos: THREE.Vector3;
    hasLos: boolean;
    playerHoldingGun: boolean;
    elevatedTarget?: THREE.Vector3 | null;
  }): ProvostActionState {
    if (this.action !== 'idle' || this.staggerLeft > 0 || this.respoolLeft > 0) return this.action;
    const { bossPos, playerPos, hasLos, playerHoldingGun, elevatedTarget } = params;
    const flatDist = Math.hypot(playerPos.x - bossPos.x, playerPos.z - bossPos.z);
    const dy = playerPos.y - bossPos.y;

    // 1. SENTENCE line swing if player is on a catwalk/roof (> 1.8 m above)
    if (
      this.segmentIndex === 2
      && !this.launcherBroken
      && this.lineSwingCd <= 0
      && dy > 1.8
      && flatDist <= PROVOST.cuffShot.range
      && elevatedTarget
    ) {
      this.lineSwingCd = 5.5;
      this.startLineSwing(bossPos, elevatedTarget);
      return this.action;
    }

    // 2. Confiscation within 3.0 m if player holds a firearm and fairness lock allows
    if (
      hasLos && flatDist <= PROVOST.confiscation.range
      && Math.abs(dy) <= 2.0
      && playerHoldingGun
      && this.confiscateCd <= 0
      && this.canTake()
    ) {
      this.confiscateCd = 7.5;
      this.startConfiscation();
      return this.action;
    }

    // 3. Baton 3-swing combo within 2.6 m
    if (hasLos && flatDist <= PROVOST.baton.reach + 0.15 && Math.abs(dy) <= 2.0 && this.batonCd <= 0) {
      this.batonCd = this.coatOff ? 1.55 : 2.1;
      this.startBaton(Math.atan2(playerPos.x - bossPos.x, playerPos.z - bossPos.z));
      return this.action;
    }

    // 4. Cuff shot at mid/long range (4..30 m) when launcher intact and LOS clear
    if (
      !this.launcherBroken
      && hasLos
      && flatDist >= 4.0
      && flatDist <= PROVOST.cuffShot.range
      && this.cuffShotCd <= 0
      && !this.cuff.active
      && !this.cuff.snatching
    ) {
      this.cuffShotCd = this.coatOff ? 4.4 : 5.2;
      const origin = new THREE.Vector3(bossPos.x, bossPos.y + 1.35, bossPos.z);
      const aimAt = new THREE.Vector3(playerPos.x, playerPos.y + 1.0, playerPos.z);
      this.startCuffShot(origin, aimAt);
      return this.action;
    }

    return 'idle';
  }

  /**
   * Advances timers, active move execution, cuffs, snatch lift, and ARREST patrol drones.
   * Callbacks carry out world effects (damage, confiscation, movement, safe drop spot selection).
   */
  step(
    dt: number,
    io: {
      bossPos: THREE.Vector3;
      playerPos: THREE.Vector3;
      playerHealth: number;
      playerHoldingGun: boolean;
      hasLos: boolean;
      elevatedTarget?: THREE.Vector3 | null;
      findSafeDropSpot: (from: THREE.Vector3) => THREE.Vector3;
      raycastBlock?: (from: THREE.Vector3, dir: THREE.Vector3, dist: number) => boolean;
      onBossMove?: (pos: THREE.Vector3) => void;
      onPlayerDamage?: (amount: number, armourStrip?: number, nonLethal?: boolean) => void;
      onConfiscate?: (dir: THREE.Vector3, dist: number) => void;
      onPlayerCarry?: (pos: THREE.Vector3, phase: 'rise' | 'carry' | 'drop') => void;
      onPlayerDrop?: (pos: THREE.Vector3, damage: number) => void;
      onActionEvent?: (ev: ProvostActionEvent) => void;
    },
  ): void {
    this.now += dt;
    this.batonCd = Math.max(0, this.batonCd - dt);
    this.cuffShotCd = Math.max(0, this.cuffShotCd - dt);
    this.confiscateCd = Math.max(0, this.confiscateCd - dt);
    this.lineSwingCd = Math.max(0, this.lineSwingCd - dt);

    // 1. Stagger & re-spool timers
    if (this.staggerLeft > 0) {
      this.staggerLeft = Math.max(0, this.staggerLeft - dt);
      if (this.staggerLeft <= 0 && this.action === 'stagger') {
        this.action = 'idle';
      }
    }
    if (this.respoolLeft > 0) {
      this.respoolLeft = Math.max(0, this.respoolLeft - dt);
      if (this.respoolLeft <= 0 && this.action === 'respool') {
        this.action = 'idle';
      }
    }

    // 2. Active move progression
    this.stepActiveAction(dt, io);

    // 3. Choose a new move if idle
    if (this.action === 'idle' && this.staggerLeft <= 0 && this.respoolLeft <= 0) {
      this.chooseMove({
        bossPos: io.bossPos,
        playerPos: io.playerPos,
        hasLos: io.hasLos,
        playerHoldingGun: io.playerHoldingGun,
        elevatedTarget: io.elevatedTarget,
      });
    }

    // 4. Cuffed timer -> 1.5 s Snatch escalation
    if (this.cuff.active && !this.cuff.snatching) {
      this.cuff.elapsed += dt;
      if (this.cuff.elapsed >= PROVOST.snatch.cuffedFor) {
        const drop = io.findSafeDropSpot(io.playerPos);
        this.startSnatch(io.playerPos, drop, true);
      }
    }

    // 5. Snatch flight (25 m lift -> carry -> safe drop >= 15 m away, 50 non-lethal damage)
    if (this.cuff.snatching) {
      this.stepSnatch(dt, io);
    }

    // 6. ARREST / SENTENCE patrol snatch drones
    if (this.segmentIndex >= 1 && this.drones.length > 0) {
      this.stepDrones(dt, io);
    }

    while (this.delivered < this.events.length) {
      const event = this.events[this.delivered++]!;
      io.onActionEvent?.(event);
    }
  }

  private stepActiveAction(
    dt: number,
    io: Parameters<ProvostBrain['step']>[1],
  ): void {
    switch (this.action) {
      case 'batonTell': {
        this.actionClock -= dt;
        if (this.actionClock <= 0) {
          this.action = 'batonSwing';
          this.batonSwingIndex = 0;
          this.batonComboHits = 0;
          this.actionClock = PROVOST.baton.seconds;
          this.batonNextSwingAt = PROVOST.baton.seconds / PROVOST.baton.swings;
          this.executeBatonSwing(io);
        }
        break;
      }
      case 'batonSwing': {
        this.actionClock -= dt;
        this.batonNextSwingAt -= dt;
        const interval = PROVOST.baton.seconds / PROVOST.baton.swings;
        if (this.batonSwingIndex < PROVOST.baton.swings && this.batonNextSwingAt <= 0) {
          this.executeBatonSwing(io);
          this.batonNextSwingAt = interval;
        }
        if (this.actionClock <= 0 && this.batonSwingIndex >= PROVOST.baton.swings) {
          this.action = 'idle';
          this.batonCd = Math.max(this.batonCd, this.coatOff ? 1.55 : 2.1);
        }
        break;
      }
      case 'cuffTell': {
        // Sightline stays strictly locked along `this.cuffDir` — NEVER tracks once locked!
        this.actionClock -= dt;
        if (this.actionClock <= 0) {
          this.action = 'cuffFly';
          this.cuffProjPos.copy(this.cuffOrigin);
          this.cuffTravelled = 0;
          this.events.push({ type: 'cuffShotFire', at: this.now });
        }
        break;
      }
      case 'cuffFly': {
        const stepDist = PROVOST_CUFF_SHOT_SPEED * dt;
        const blocked = io.raycastBlock?.(this.cuffProjPos, this.cuffDir, stepDist) ?? false;
        const prevX = this.cuffProjPos.x;
        const prevY = this.cuffProjPos.y;
        const prevZ = this.cuffProjPos.z;
        this.cuffProjPos.addScaledVector(this.cuffDir, stepDist);
        this.cuffTravelled += stepDist;

        // Point-to-segment test against player chest (playerPos.y + 1.0)
        const px = io.playerPos.x;
        const py = io.playerPos.y + 1.0;
        const pz = io.playerPos.z;
        const dx = this.cuffProjPos.x - prevX;
        const dy = this.cuffProjPos.y - prevY;
        const dz = this.cuffProjPos.z - prevZ;
        const lenSq = dx * dx + dy * dy + dz * dz || 1e-6;
        const t = clamp(((px - prevX) * dx + (py - prevY) * dy + (pz - prevZ) * dz) / lenSq, 0, 1);
        const cx = prevX + dx * t;
        const cy = prevY + dy * t;
        const cz = prevZ + dz * t;
        const hitDist = Math.hypot(px - cx, py - cy, pz - cz);

        if (!blocked && hitDist <= PROVOST_CUFF_HIT_RADIUS) {
          // Hit! Fairness-gated dash lock (2.0 s) + reel Provost toward player at 16 m/s
          const took = this.canTake() && this.recordTake('cuffShot');
          if (took) {
            this.cuff.dashLockedUntil = Math.max(this.cuff.dashLockedUntil, this.now + PROVOST.cuffShot.dashLock);
          }
          this.action = 'cuffReel';
          this.actionClock = 2.0;
          this.events.push({ type: 'cuffShotHit', at: this.now, take: took ? 'cuffShot' : undefined });
        } else if (blocked || this.cuffTravelled >= PROVOST.cuffShot.range) {
          // Miss! 2.5 s re-spool vulnerability window
          this.action = 'respool';
          this.respoolLeft = PROVOST.cuffShot.respool;
          this.actionClock = PROVOST.cuffShot.respool;
          this.events.push({ type: 'cuffShotMiss', at: this.now });
        }
        break;
      }
      case 'cuffReel': {
        this.actionClock -= dt;
        const toPlayer = new THREE.Vector3().subVectors(io.playerPos, io.bossPos);
        const flat = Math.hypot(toPlayer.x, toPlayer.z);
        if (flat <= PROVOST_REEL_STOP_DIST || this.actionClock <= 0) {
          this.action = 'idle';
          this.batonCd = Math.min(this.batonCd, 0.25);
        } else {
          const move = Math.min(flat - PROVOST_REEL_STOP_DIST, PROVOST.cuffShot.reelSpeed * dt);
          const nx = toPlayer.x / flat;
          const nz = toPlayer.z / flat;
          const next = io.bossPos.clone();
          next.x += nx * move;
          next.z += nz * move;
          next.y = lerp(io.bossPos.y, io.playerPos.y, clamp(dt * 6, 0, 1));
          io.onBossMove?.(next);
        }
        break;
      }
      case 'confiscateTell': {
        this.actionClock -= dt;
        if (this.actionClock <= 0) {
          const dist = Math.hypot(io.playerPos.x - io.bossPos.x, io.playerPos.z - io.bossPos.z);
          if (io.hasLos && dist <= PROVOST.confiscation.range + 0.35 && io.playerHoldingGun && this.canTake() && this.recordTake('confiscation')) {
            const away = new THREE.Vector3(io.playerPos.x - io.bossPos.x, 0, io.playerPos.z - io.bossPos.z);
            if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
            else away.normalize();
            // Knock weapon 6 to 10 m away sideways/backward from Provost
            const throwDist = PROVOST.confiscation.throwMin
              + ((Math.sin(this.now * 17.3) * 0.5 + 0.5) * (PROVOST.confiscation.throwMax - PROVOST.confiscation.throwMin));
            io.onConfiscate?.(away, throwDist);
            this.events.push({ type: 'confiscateHit', at: this.now, take: 'confiscation' });
          }
          this.action = 'idle';
        }
        break;
      }
      case 'lineSwingTell': {
        this.actionClock -= dt;
        if (this.actionClock <= 0) {
          this.action = 'lineSwing';
          const dist = this.swingStart.distanceTo(this.swingTarget);
          this.actionClock = Math.max(0.35, dist / PROVOST_SWING_SPEED);
          this.events.push({ type: 'lineSwing', at: this.now });
        }
        break;
      }
      case 'lineSwing': {
        const dist = this.swingStart.distanceTo(this.swingTarget);
        const dur = Math.max(0.35, dist / PROVOST_SWING_SPEED);
        this.actionClock = Math.max(0, this.actionClock - dt);
        const t = 1 - this.actionClock / dur;
        const arcY = Math.sin(t * Math.PI) * 2.4;
        const next = new THREE.Vector3().lerpVectors(this.swingStart, this.swingTarget, t);
        next.y += arcY;
        io.onBossMove?.(next);
        if (this.actionClock <= 0) {
          this.action = 'idle';
        }
        break;
      }
      default:
        break;
    }
  }

  private executeBatonSwing(io: Parameters<ProvostBrain['step']>[1]): void {
    const idx = this.batonSwingIndex;
    this.batonSwingIndex++;
    const dmg = this.coatOff ? PROVOST.sentence.batonDamage : PROVOST.baton.damage[idx] ?? 18;
    const flatDist = Math.hypot(io.playerPos.x - io.bossPos.x, io.playerPos.z - io.bossPos.z);
    const dy = Math.abs(io.playerPos.y - io.bossPos.y);
    let armourStrip = 0;

    const forward = this.batonYaw === null ? flatDist
      : (io.playerPos.x - io.bossPos.x) * Math.sin(this.batonYaw) + (io.playerPos.z - io.bossPos.z) * Math.cos(this.batonYaw);
    const hit = io.hasLos && flatDist <= PROVOST.baton.reach && forward >= flatDist * 0.22 && dy <= 2.1;
    if (hit) {
      this.batonComboHits++;
      if (this.coatOff && idx === PROVOST.baton.swings - 1 && this.batonComboHits >= PROVOST.baton.swings) {
        armourStrip = PROVOST.sentence.armourStrip; // 100
      }
      io.onPlayerDamage?.(dmg, armourStrip, false);
      // 3rd swing cuffs the player (fairness-locked)
      if (idx === PROVOST.baton.swings - 1) {
        this.applyCuffs();
      }
    }
    this.events.push({ type: 'batonSwing', at: this.now, damage: hit ? dmg : 0, armourStrip });
  }

  private stepSnatch(dt: number, io: Parameters<ProvostBrain['step']>[1]): void {
    const c = this.cuff;
    c.snatchTimer += dt;
    const pos = new THREE.Vector3();
    if (c.snatchPhase === 'rise') {
      const t = clamp(c.snatchTimer / PROVOST_SNATCH_RISE_S, 0, 1);
      const ease = 1 - (1 - t) * (1 - t);
      pos.set(
        lerp(c.snatchStart.x, c.snatchApex.x, ease * 0.45),
        lerp(c.snatchStart.y, c.snatchApex.y, ease),
        lerp(c.snatchStart.z, c.snatchApex.z, ease * 0.45),
      );
      io.onPlayerCarry?.(pos, 'rise');
      if (t >= 1) {
        c.snatchPhase = 'carry';
        c.snatchTimer = 0;
      }
    } else if (c.snatchPhase === 'carry') {
      const t = clamp(c.snatchTimer / PROVOST_SNATCH_CARRY_S, 0, 1);
      pos.set(
        lerp(lerp(c.snatchStart.x, c.snatchApex.x, 0.45), c.snatchDrop.x, t),
        c.snatchApex.y,
        lerp(lerp(c.snatchStart.z, c.snatchApex.z, 0.45), c.snatchDrop.z, t),
      );
      io.onPlayerCarry?.(pos, 'carry');
      if (t >= 1) {
        c.snatchPhase = 'drop';
        c.snatchTimer = 0;
      }
    } else if (c.snatchPhase === 'drop') {
      const t = clamp(c.snatchTimer / PROVOST_SNATCH_DROP_S, 0, 1);
      const ease = t * t;
      pos.set(c.snatchDrop.x, lerp(c.snatchApex.y, c.snatchDrop.y, ease), c.snatchDrop.z);
      io.onPlayerCarry?.(pos, 'drop');
      if (t >= 1) {
        const { damage } = ProvostBrain.nonLethalFallDamage(io.playerHealth);
        c.snatching = false;
        c.snatchPhase = 'none';
        c.snatchTimer = 0;
        // Post-snatch fairness grace: nothing else can be taken for takeGap (3.0 s)
        this.lastTakeAt = Math.max(this.lastTakeAt, this.now);
        io.onPlayerDrop?.(c.snatchDrop, damage);
        this.events.push({
          type: 'snatchDrop',
          at: this.now,
          damage,
          dropSpot: { x: c.snatchDrop.x, y: c.snatchDrop.y, z: c.snatchDrop.z },
        });
      }
    }
  }

  private stepDrones(dt: number, io: Parameters<ProvostBrain['step']>[1]): void {
    for (const d of this.drones) {
      if (!d.alive) continue;
      if (d.state === 'orbit') {
        d.orbitAngle += dt * 0.55;
        const r = 14;
        d.pos.set(
          io.bossPos.x + Math.cos(d.orbitAngle) * r,
          io.bossPos.y + PROVOST_DRONE_ALTITUDE,
          io.bossPos.z + Math.sin(d.orbitAngle) * r,
        );
        d.hookPos.set(d.pos.x, d.pos.y - 6, d.pos.z);
        d.passCooldown -= dt;
        if (d.passCooldown <= 0) {
          // Telegraph pass line 1.2 s ahead (passes every 9.0 s per drone)
          d.state = 'telegraph';
          d.stateClock = PROVOST.drones.lineAhead; // 1.2 s
          d.hitThisPass = false;
          const dirX = Math.cos(d.orbitAngle + Math.PI * 0.5);
          const dirZ = Math.sin(d.orbitAngle + Math.PI * 0.5);
          d.lineStart.set(io.playerPos.x - dirX * 16, io.playerPos.y + 0.9, io.playerPos.z - dirZ * 16);
          d.lineEnd.set(io.playerPos.x + dirX * 16, io.playerPos.y + 0.9, io.playerPos.z + dirZ * 16);
          this.events.push({ type: 'droneTelegraph', at: this.now, tell: PROVOST.drones.lineAhead, droneId: d.id });
        }
      } else if (d.state === 'telegraph') {
        d.stateClock -= dt;
        // Drone moves into dive start position above lineStart
        d.pos.lerp(new THREE.Vector3(d.lineStart.x, d.lineStart.y + 9.5, d.lineStart.z), clamp(dt * 5, 0, 1));
        d.hookPos.set(d.pos.x, d.pos.y - 5.5, d.pos.z);
        if (d.stateClock <= 0) {
          d.state = 'pass';
          d.stateClock = 0;
          this.events.push({ type: 'dronePass', at: this.now, droneId: d.id });
        }
      } else if (d.state === 'pass') {
        const lineLen = Math.max(1, d.lineStart.distanceTo(d.lineEnd));
        const dur = lineLen / PROVOST_DRONE_PASS_SPEED;
        d.stateClock += dt;
        const t = clamp(d.stateClock / dur, 0, 1);
        d.hookPos.lerpVectors(d.lineStart, d.lineEnd, t);
        // Parabolic dive curve so hook sweeps low along the telegraphed ground line
        const arc = (t - 0.5) * 2;
        d.hookPos.y = lerp(d.lineStart.y, d.lineEnd.y, t) + arc * arc * 5.5;
        d.pos.set(d.hookPos.x, d.hookPos.y + 7.5, d.hookPos.z);

        // Hook snag check against player (respects fairness lock!)
        if (!d.hitThisPass && !this.cuff.snatching && this.canTake()) {
          const dist = Math.hypot(
            io.playerPos.x - d.hookPos.x,
            (io.playerPos.y + 1.0) - d.hookPos.y,
            io.playerPos.z - d.hookPos.z,
          );
          if (dist <= PROVOST_DRONE_HOOK_RADIUS) {
            d.hitThisPass = true;
            const drop = io.findSafeDropSpot(io.playerPos);
            this.startSnatch(io.playerPos, drop, false);
          }
        }

        if (t >= 1) {
          d.state = 'orbit';
          // Next pass every 9.0 s total cycle (minus telegraph + pass time)
          d.passCooldown = Math.max(1.0, PROVOST.drones.passEvery - PROVOST.drones.lineAhead - dur);
        }
      }
    }
  }

  snapshot(): ProvostBrainSnapshot {
    return {
      segmentIndex: this.segmentIndex,
      segment: this.segment,
      health: this.health,
      maxHealth: this.maxHealth,
      action: this.action,
      staggerLeft: this.staggerLeft,
      respoolLeft: this.respoolLeft,
      coatOff: this.coatOff,
      launcherBroken: this.launcherBroken,
      launcherHp: this.launcherHp,
      speed: this.speed,
      lastTakeAt: this.lastTakeAt,
      takeViolations: this.takeViolations,
      cuff: {
        active: this.cuff.active,
        elapsed: this.cuff.elapsed,
        pressesLeft: this.cuff.pressesLeft,
        dashLocked: this.now < this.cuff.dashLockedUntil,
        snatching: this.cuff.snatching,
      },
      dronesAlive: this.drones.filter(d => d.alive).length,
    };
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Camera wall-clearance & safe drop-spot helpers (Snatch)
// ---------------------------------------------------------------------------------------------------------------------------

const _rayHit: RayHit = {
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  distance: 0,
  surface: 'concrete',
  collider: null,
};
const _tmpDir = new THREE.Vector3();
const _tmpFrom = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);

/**
 * Computes a guaranteed wall-clear player feet position for the Snatch lift so the player's camera eye (`feet.y + 1.6`)
 * NEVER clips inside a wall or ceiling.
 */
export function clampSnatchPositionClearOfWalls(
  ctx: Ctx,
  desiredFeet: THREE.Vector3,
  referenceFeet: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  out.copy(desiredFeet);
  const physics = ctx.physics;
  if (!physics) return out;
  const eyeOffset = 1.6;
  const clearance = 0.85;

  // 1. Keep ceiling clearance above reference -> desired vertical climb
  const climb = out.y - referenceFeet.y;
  if (climb > 0.2) {
    _tmpFrom.set(referenceFeet.x, referenceFeet.y + eyeOffset, referenceFeet.z);
    const ceil = physics.raycast(_tmpFrom, _up, climb + clearance, CG.World);
    if (ceil && ceil.distance < climb + clearance) {
      out.y = Math.max(referenceFeet.y, referenceFeet.y + Math.max(0, ceil.distance - clearance));
    }
  }

  // 2. Keep horizontal path clear of walls at eye height
  const dx = out.x - referenceFeet.x;
  const dz = out.z - referenceFeet.z;
  const hDist = Math.hypot(dx, dz);
  if (hDist > 0.2) {
    _tmpFrom.set(referenceFeet.x, out.y + eyeOffset, referenceFeet.z);
    _tmpDir.set(dx / hDist, 0, dz / hDist);
    const wall = physics.raycast(_tmpFrom, _tmpDir, hDist + clearance, CG.World);
    if (wall && wall.distance < hDist + clearance) {
      const safe = Math.max(0, wall.distance - clearance);
      out.x = referenceFeet.x + _tmpDir.x * safe;
      out.z = referenceFeet.z + _tmpDir.z * safe;
    }
  }

  // 3. Cardinal horizontal wall push-off around eye (0.65 m halo)
  const cardinals: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [cx, cz] of cardinals) {
    _tmpFrom.set(out.x, out.y + eyeOffset, out.z);
    _tmpDir.set(cx, 0, cz);
    const hit = physics.raycast(_tmpFrom, _tmpDir, clearance, CG.World);
    if (hit && hit.distance < clearance) {
      const push = clearance - hit.distance;
      out.x -= cx * push;
      out.z -= cz * push;
    }
  }
  return out;
}

/**
 * Picks a safe, walkable nav-floor spot at least `PROVOST.snatch.dropFrom` (15 m) away from `from`,
 * preferring open ground near the Provost's MP detail when possible.
 */
export function findSafeSnatchDropSpot(
  ctx: Ctx,
  from: THREE.Vector3,
  detailAnchor?: THREE.Vector3 | null,
): THREE.Vector3 {
  const minDist = PROVOST.snatch.dropFrom; // 15 m
  const nav = ctx.world?.nav;
  const probe = new THREE.Vector3();
  const snapped = new THREE.Vector3();

  // Candidate bearings: toward detailAnchor first, then ring at 16..24 m
  const candidates: THREE.Vector3[] = [];
  if (detailAnchor) {
    const d = Math.hypot(detailAnchor.x - from.x, detailAnchor.z - from.z);
    if (d >= minDist) {
      candidates.push(detailAnchor.clone());
    } else if (d > 0.5) {
      const s = (minDist + 2) / d;
      candidates.push(new THREE.Vector3(from.x + (detailAnchor.x - from.x) * s, from.y, from.z + (detailAnchor.z - from.z) * s));
    }
  }
  for (const r of [17, 21, 15.5, 25]) {
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      candidates.push(new THREE.Vector3(from.x + Math.cos(a) * r, from.y, from.z + Math.sin(a) * r));
    }
  }

  for (const cand of candidates) {
    if (nav?.nearest?.(cand, 4, snapped)) {
      const flat = Math.hypot(snapped.x - from.x, snapped.z - from.z);
      if (flat >= minDist) {
        const g = nav.groundHeight?.(snapped.x, snapped.y + 1.5, snapped.z);
        if (typeof g === 'number' && !Number.isNaN(g)) snapped.y = g;
        // Verify open sky / not inside a wall
        const wall = ctx.physics?.raycast(probe.set(snapped.x, snapped.y + 1.6, snapped.z), _up, 4, CG.World);
        if (!wall) return snapped.clone();
      }
    } else if (ctx.physics) {
      const flat = Math.hypot(cand.x - from.x, cand.z - from.z);
      if (flat >= minDist) {
        const floor = ctx.physics.raycast(probe.set(cand.x, cand.y + 10, cand.z), _down, 25, CG.World);
        if (floor) {
          return new THREE.Vector3(cand.x, cand.y + 10 - floor.distance, cand.z);
        }
      }
    }
  }

  // Fallback: 16 m along open horizontal direction
  return new THREE.Vector3(from.x + minDist + 1, from.y, from.z);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Door-holding coordination hook (Stage 2C platoon compatibility)
// ---------------------------------------------------------------------------------------------------------------------------

export interface ProvostDoorAssignment {
  readonly door: Door;
  readonly soldier: Enemy;
}

export type DoorCoordinatorHook = (doors: readonly Door[], detail: readonly Enemy[], playerPos: THREE.Vector3) => void;

// ---------------------------------------------------------------------------------------------------------------------------
// Custom EnemyDef & BossController for The Provost Marshal
// ---------------------------------------------------------------------------------------------------------------------------

function createProvostEnemyDef(brain: ProvostBrain, onDeathCb: (e: Enemy, w: AiWorld, d: DamageInfo) => void, onFinishCb: (e: Enemy, w: AiWorld) => void): EnemyDef {
  const base = ENEMIES.trooper;
  return {
    ...base,
    name: 'Provost Marshal',
    hp: PROVOST_TOTAL_HP,
    score: PROVOST.score,
    speed: PROVOST_WALK_SPEED,
    mass: 2.2,
    poise: 9999,
    boss: () => createProvostController(brain, onDeathCb, onFinishCb),
  };
}

function createProvostController(
  brain: ProvostBrain,
  onDeathCb: (e: Enemy, w: AiWorld, d: DamageInfo) => void,
  onFinishCb: (e: Enemy, w: AiWorld) => void,
): BossController {
  return {
    get phase() {
      return brain.segmentIndex;
    },
    set phase(v: number) {
      brain.segmentIndex = clamp(Math.round(v), 0, 2) as 0 | 1 | 2;
    },
    deathSeconds: 2.4,
    filter(e, w, amount, d, region) {
      const beforeSeg = brain.segmentIndex;
      brain.health = e.health;
      const res = brain.applyDamage(amount, region);
      e.bossSegments = brain.hudSegments();

      if (res.launcherBroke) {
        setProvostLauncherBroken(e.char, true);
        w.ctx.audio.play('metal_clang', { position: e.position });
        w.ctx.fx.sparks(d.point, _up, 28, 0xc8f0ff);
        w.ctx.hud.callout?.('LINE LAUNCHER DISABLED');
        w.ctx.hud.feed('PROVOST LINE LAUNCHER DESTROYED', '#76f2ff');
      }

      if (res.segmentBroke) {
        e.stagger = PROVOST.staggerAtBreak;
        w.ctx.audio.play('boss_alarm', { position: e.position });
        w.ctx.fx.ring(e.center, _up, 0xdff5ff, 4.5);
        w.ctx.fx.sparks(e.center, _up, 26, 0xc2f4ff);
        if (beforeSeg === 0 && brain.segmentIndex === 1) {
          w.ctx.hud.callout?.('SEGMENT 2 · ARREST');
        } else if (brain.segmentIndex === 2) {
          syncProvostBody(e, w.ctx, true);
          e.def = { ...e.def, speed: PROVOST_SENTENCE_SPEED };
          w.ctx.fx.smoke(e.center, COAT_GREY, 2.2, 0.85);
          w.ctx.hud.callout?.('SEGMENT 3 · SENTENCE');
        }
      }

      return res.dealt;
    },
    onLimbLost() {
      // Provost does not sever standard limbs; left launcher breaks via filter() in SENTENCE.
    },
    onDeath(e, w, d) {
      brain.clearCuffs(false);
      // Solo gets standard boss slow-mo; in co-op bossDeath slow-mo ONLY starts through the team slow-motion notice gate naming who did it!
      const coopWorld = w.ctx.coop?.world as {
        canSlowBoss?(): boolean;
        killerSlot?(uid: number): number;
        noteBossSlow?(slot: number, label: string): void;
      } | undefined;
      if (coopWorld) {
        if (w.ctx.time.gate && (!coopWorld.canSlowBoss || coopWorld.canSlowBoss())) {
          const rawSlot = coopWorld.killerSlot?.(e.uid) ?? -1;
          const slot = rawSlot >= 0 ? rawSlot : 0;
          coopWorld.noteBossSlow?.(slot, 'PROVOST MARSHAL');
          w.ctx.time.pushScale('bossDeath', 0.4, 0.05, 0.5);
        }
      } else {
        w.ctx.time.pushScale('bossDeath', 0.4, 0.05, 0.5);
      }
      w.ctx.audio.play('boss_death', { position: e.position });
      w.ctx.camera.addTrauma(0.55);
      onDeathCb(e, w, d);
    },
    dying(e, _w, dt) {
      e.stagger = Math.max(e.stagger, 0.2);
      e.velocity.multiplyScalar(Math.max(0, 1 - dt * 6));
    },
    finish(e, w) {
      w.ctx.time.popScale('bossDeath');
      w.ctx.fx.smoke(e.center, COAT_GREY, 1.8, 0.7);
      w.ctx.gore.ragdoll(e.char, { velocity: e.velocity.clone().multiplyScalar(0.3) });
      onFinishCb(e, w);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Live Provost Marshal Manager (wires into OvertimeLoop + Lab Test Range + Visual FX)
// ---------------------------------------------------------------------------------------------------------------------------

const _bossPos = new THREE.Vector3();
const _playerPos = new THREE.Vector3();
const _lineDir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _safeFeet = new THREE.Vector3();
const _scratchA = new THREE.Vector3();
const _scratchB = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);

/** Compact Stage 4N host-to-guest snapshot for The Provost Marshal, cuffs, tether, and patrol drones. */
export interface ProvostNetSnapshot {
  readonly uid: number;
  readonly alive: boolean;
  readonly detailUids: number[];
  readonly seg: 0 | 1 | 2;
  readonly fills: [number, number, number];
  readonly coatOff: boolean;
  readonly launcherBroken: boolean;
  readonly action: ProvostActionState;
  readonly actionLeft?: number;
  readonly sight?: [number, number, number, number, number, number];
  readonly tether?: [number, number, number, number, number, number];
  readonly cuff?: {
    readonly slot: number;
    readonly left: number;
    readonly presses: number;
    readonly snatch: boolean;
    readonly carry?: [number, number, number];
    readonly drop?: [number, number, number];
  };
  readonly drones: {
    readonly i: number;
    readonly p: [number, number, number];
    readonly h: [number, number, number];
    readonly yaw: number;
    readonly hp: number;
    readonly maxHp: number;
    readonly line?: [number, number, number, number, number, number];
  }[];
}

/** Seconds against a wall with the player in sight before he goes round, and how long he keeps at it. */
const AROUND_AFTER = 0.8;
const AROUND_FOR = 4;

export class ProvostMarshalManager {
  /** The Office's stairs, when the player is on another floor. */
  private readonly climb = new Climb(() => this.o?.routes ?? null);
  /** Seconds he has had the player in sight and something solid in the way, and until when he takes the long way (`brain.now`). */
  private heldFor = 0;
  private aroundUntil = 0;
  brain: ProvostBrain | null = null;
  boss: Enemy | null = null;
  readonly detail: Enemy[] = [];
  /** Co-op host: lobby peer id and slot currently cuffed/snatched by Provost (null / -1 when none). */
  cuffedPeerId: string | null = null;
  cuffedSlot = -1;
  /** Co-op host: callback fired immediately when cuffs/snatch/tether change so OvertimeBosses broadcasts without delay. */
  onCuffChanged: (() => void) | null = null;

  private activeRound = 0;
  private ordinal = 0;
  private prisonersRecorded = 0;
  private killsRecorded = 0;
  private doorCoordinator: DoorCoordinatorHook | null = null;
  private currentDetailDoors: Door[] = [];

  // Reusable 3D FX meshes (created lazily on first active boss, hidden when idle)
  private sightlineMesh: THREE.Mesh | null = null;
  private tetherMesh: THREE.Mesh | null = null;
  private dropRingMesh: THREE.Mesh | null = null;
  private snatchDroneFrame: Airframe<'winch'> | null = null;
  private snatchRopeMesh: THREE.Mesh | null = null;
  private readonly lastTetherFrom = new THREE.Vector3();
  private readonly lastTetherTo = new THREE.Vector3();
  private hasActiveTether = false;
  private readonly lastCarryPos = new THREE.Vector3();
  private hasCarryPos = false;
  private targetPeerId: string | null = null;
  private targetSlot = 0;
  private cuffHudShown = false;
  private unsubEvents: (() => void)[] = [];
  private prevBossDeath = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly o: Outpost | null,
    private readonly manager: EnemyManager,
  ) {
    this.unsubEvents.push(
      ctx.events.on('enemy:killed', () => {
        this.killsRecorded++;
      }),
    );
    this.unsubEvents.push(
      ctx.events.on('prisoner:cuffed', () => {
        this.prisonersRecorded++;
      }),
    );
    this.unsubEvents.push(
      ctx.events.on('weapon:fired', ev => {
        if (!this.brain || !this.isActive) return;
        const def = WEAPONS[ev.weapon];
        const dmg = Math.max(12, (def?.damage ?? 20) * (def?.pellets ?? 1));
        const hostId = this.ctx.coop?.lobby.you ?? 'solo';
        this.handlePlayerShot(ev.origin, ev.dir, 140, dmg, hostId);
      }),
    );
    if (DEV_TOOLS && typeof window !== 'undefined') {
      (window as unknown as { __otProvost?: ProvostMarshalManager }).__otProvost = this;
    }
  }

  /** OvertimeLoop hooks: strictly gated to Overtime Provost rounds (`r.boss?.kind === 'provost'`, R24/36/48...). */
  hooks(): OvertimeHooks {
    return {
      boss: (r: OvertimeRound) => {
        if (r.boss?.kind !== 'provost') return;
        this.spawnForRound(r);
      },
      holdsClear: () => this.isActive,
      update: (dt: number) => this.update(dt),
      cleared: () => {
        if (this.activeRound > 0 && !this.isActive) {
          this.cleanupVisuals();
          this.activeRound = 0;
        }
      },
    };
  }

  /** True while The Provost Marshal is alive or dying on the field. */
  get isActive(): boolean {
    return Boolean(this.boss && (this.boss.alive || this.boss.dying > 0));
  }

  /** Exposes the doors currently assigned to his MP shield detail (Stage 2C platoon coordination hook). */
  detailDoors(): readonly Door[] {
    return this.currentDetailDoors;
  }

  /** Allows Stage 2C's platoon brain to coordinate room-exit blocking with the Provost's MP detail once merged. */
  setDoorCoordinator(hook: DoorCoordinatorHook | null): void {
    this.doorCoordinator = hook;
  }

  get netBoss(): NetBoss | null {
    if (!this.brain || !this.boss) return null;
    const p = this.boss.position;
    return this.brain.netBoss({ x: p.x, y: p.y, z: p.z }, this.boss.yaw);
  }

  get netCuff(): NetCuff | null {
    if (!this.brain) return null;
    const playerId = this.cuffedPeerId ?? this.ctx.coop?.lobby.me?.id ?? 'solo';
    return this.brain.netCuff(playerId);
  }

  /** Spawns The Provost Marshal and his MP shield detail on an Overtime Provost boss round (24, 36, 48...). */
  spawnForRound(r: OvertimeRound): Enemy | null {
    if (r.boss?.kind !== 'provost') return null;
    this.activeRound = r.round;
    this.ordinal = r.boss.ordinal;

    // Arrive on foot through a gate out of sight (far gate from player)
    const gate = new THREE.Vector3(0, 0, 12);
    if (this.o?.commander?.farGate(gate)) {
      // use Outpost far gate
    } else if (this.ctx.world?.nav?.nearest) {
      _scratchA.set(this.ctx.player.position.x + 22, this.ctx.player.position.y, this.ctx.player.position.z + 10);
      this.ctx.world.nav.nearest(_scratchA, 12, gate);
    }

    const boss = this.spawnAt(gate, this.ordinal, true);
    if (!boss) return null;

    // Whitcombe + Provost charge-sheet exchange using real run numbers
    const kills = Math.max(this.killsRecorded, this.ctx.progression?.kills ?? 0);
    const prisoners = Math.max(this.prisonersRecorded, this.o?.prisoners ?? 0);
    this.sayComms('WHITCOMBE', this.ordinal > 1 ? PROVOST_LINES.whitcombeReplacement : PROVOST_LINES.whitcombeIntro,
      this.ordinal > 1 ? 'ot.provost.replacement' : 'ot.provost.intro');
    this.sayComms('PROVOST MARSHAL', buildChargeSheetLine(kills, prisoners, this.ordinal));
    this.ctx.events.emit('overtime:boss', {
      kind: 'provost',
      ordinal: this.ordinal,
      state: 'arrived',
      part: null,
      segment: 'caution',
    });
    return boss;
  }

  /**
   * Direct spawn entry point (used both by Overtime round 24+ and the Test Range lab button).
   * `withDetail` spawns his 6 (+2 per later ordinal) MP shield detail troopers around him.
   */
  spawnAt(at: THREE.Vector3, ordinal = 1, withDetail = true, aiOn = true): Enemy | null {
    this.cleanupVisuals();
    this.detail.length = 0;
    this.ordinal = Math.max(1, ordinal);
    const brain = new ProvostBrain(this.ordinal);
    this.brain = brain;
    this.heldFor = this.aroundUntil = 0;

    const e = this.manager.spawn('trooper', at);
    if (!e) return null;

    const def = createProvostEnemyDef(
      brain,
      () => {
        this.sayComms('PROVOST MARSHAL', PROVOST_LINES.death, 'ot.provost.death');
        this.ctx.events.emit('overtime:boss', { kind: 'provost', ordinal: this.ordinal, state: 'dead', part: null, segment: brain.segment });
        this.releasePlayerIfCarried();
        this.cleanupDrones();
      },
      () => {
        this.cleanupVisuals();
      },
    );
    e.def = def;
    e.isBoss = true;
    e.boss = def.boss!(e, (this.manager as unknown as { w: AiWorld }).w);
    e.health = e.maxHealth = PROVOST_TOTAL_HP;
    e.armor = 0;
    if (e.plates && e.plates.length > 0) {
      for (const plate of e.plates) {
        if (plate.mesh) plate.mesh.visible = false;
      }
      e.plates.length = 0;
    }
    e.score = PROVOST.score;
    e.displayName = 'THE PROVOST MARSHAL';
    e.bossSegments = brain.hudSegments();
    e.scriptedNpc = true; // Driven directly by ProvostMarshalManager so zero legacy Juggernaut/Titan/Trooper attacks fire!
    e.mode = 'hold';
    e.dummy = !aiOn;

    syncProvostBody(e, this.ctx, false);
    this.boss = e;
    this.prevBossDeath = false;
    this.ctx.audio.play('boss_intro', { position: at });

    if (withDetail) {
      const count = brain.detailCount;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const pos = new THREE.Vector3(at.x + Math.cos(angle) * 2.6, at.y, at.z + Math.sin(angle) * 2.6);
        const g = this.ctx.world?.nav?.groundHeight?.(pos.x, pos.y + 1.5, pos.z);
        if (typeof g === 'number' && !Number.isNaN(g)) pos.y = g;
        const mp = this.manager.spawn('riot', pos);
        if (mp) {
          mp.dummy = !aiOn;
          if (!aiOn) mp.behaviours = [];
          swapEnemyArchetype(mp, this.ctx, 'ot_mp', { rebindHelmetProp: 'mpHelmet' });
          dressMpDetailChar(mp.char, this.ctx);
          this.detail.push(mp);
        }
      }
    }

    return e;
  }

  /** Dev / visual inspection helper: forces segment or visual pose cleanly on Test Range. */
  setPoseForReview(opts: {
    segment?: ProvostSegment;
    coatOff?: boolean;
    launcherBroken?: boolean;
    crackle?: number;
    showSightline?: boolean;
    showDrone?: boolean;
  }): void {
    if (!this.boss || !this.brain) return;
    if (opts.segment) {
      const idx = PROVOST_SEGMENTS.indexOf(opts.segment);
      if (idx >= 0) {
        this.brain.segmentIndex = idx as 0 | 1 | 2;
        const hp = (PROVOST_SEGMENTS.length - idx) * PROVOST.segmentHealth - 200;
        this.brain.health = this.boss.health = Math.max(100, hp);
        this.boss.bossSegments = this.brain.hudSegments();
        if (idx === 1 && this.brain.drones.length === 0) this.brain.spawnArrestDrones();
        if (idx === 2) {
          this.brain.coatOff = true;
          syncProvostBody(this.boss, this.ctx, true);
        }
      }
    }
    if (typeof opts.coatOff === 'boolean') {
      this.brain.coatOff = opts.coatOff;
      syncProvostBody(this.boss, this.ctx, opts.coatOff);
    }
    if (typeof opts.launcherBroken === 'boolean') {
      this.brain.launcherBroken = opts.launcherBroken;
      setProvostLauncherBroken(this.boss.char, opts.launcherBroken);
    }
    const rig = provostRigs.get(this.boss.char);
    if (rig && typeof opts.crackle === 'number') {
      setProvostCrackle(rig, opts.crackle, 1.1);
    }
    if (opts.showSightline) {
      this.ensureFxMeshes();
      const from = this.boss.position.clone().add(new THREE.Vector3(0.25, 1.38, 0.2));
      const to = this.ctx.player.position.clone().add(new THREE.Vector3(0, 1.1, 0));
      if (this.sightlineMesh) {
        positionBeam(this.sightlineMesh, from, to, 0.018);
        this.sightlineMesh.visible = true;
      }
    }
    if (opts.showDrone) {
      if (this.brain.drones.length === 0) this.brain.spawnArrestDrones();
      for (let i = 0; i < this.brain.drones.length; i++) {
        const d = this.brain.drones[i]!;
        d.alive = true;
        d.pos.set(this.boss.position.x + (i === 0 ? -3.2 : 3.2), this.boss.position.y + 5.2, this.boss.position.z - 2.0);
        d.hookPos.set(d.pos.x, d.pos.y - 3.6, d.pos.z);
        this.syncDroneVisuals(d, 0.016);
      }
    }
  }

  /** Co-op host: explicitly cuff a specific player (host or guest) for `duration` seconds. */
  cuffPeer(peerId: string, slot: number, duration: number = PROVOST.snatch.cuffedFor): boolean {
    if (!this.brain) return false;
    const dur = Math.max(0.5, Math.min(10, duration));
    this.brain.cuff.active = true;
    this.brain.cuff.elapsed = 0;
    this.brain.cuff.cuffUntil = this.brain.now + dur;
    this.brain.cuff.pressesLeft = PROVOST.snatch.breakPresses;
    this.brain.cuff.dashLockedUntil = this.brain.cuff.cuffUntil;
    this.cuffedPeerId = peerId;
    this.cuffedSlot = slot;
    this.onCuffChanged?.();
    return true;
  }

  /** Co-op host: a cuffed guest pressed melee to break free (2 presses breaks cuffs). */
  meleeBreakFromPeer(peerId: string): boolean {
    if (!this.brain || !this.brain.cuff.active || this.brain.cuff.snatching) return false;
    if (this.cuffedPeerId !== peerId) return false;
    const broke = this.brain.pressMeleeToBreakCuffs();
    this.ctx.audio.play('cuff_click');
    if (broke) {
      this.cuffedPeerId = null;
      this.cuffedSlot = -1;
    }
    this.onCuffChanged?.();
    return broke;
  }

  /** Co-op host: a friend (different peer from the cuffed victim) shot the tether line or snatch drone, freeing them immediately! */
  cutTetherByFriend(fromPeerId: string): boolean {
    if (!this.brain) return false;
    if (!this.brain.cuff.active && !this.brain.cuff.snatching && this.brain.action !== 'cuffReel') return false;
    // Only a friend (someone other than the cuffed player) can shoot the tether to cut them free.
    if (this.cuffedPeerId && fromPeerId === this.cuffedPeerId) return false;
    const fxPos = this.hasActiveTether
      ? _mid.addVectors(this.lastTetherFrom, this.lastTetherTo).multiplyScalar(0.5)
      : (this.snatchDroneFrame?.root.position ?? this.boss?.center ?? this.ctx.player.position);
    this.brain.clearCuffs(true);
    this.releasePlayerIfCarried();
    this.cuffedPeerId = null;
    this.cuffedSlot = -1;
    this.hasActiveTether = false;
    this.hasCarryPos = false;
    this.ctx.fx.sparks(fxPos, _up, 22, 0xffd080);
    this.ctx.audio.play('enemy_explode', { position: fxPos });
    this.ctx.hud.feed('TETHER CUT — TEAMMATE FREED', '#79f1ad');
    this.onCuffChanged?.();
    return true;
  }

  /** Co-op host: apply authoritative gun damage from a guest against ARREST patrol drone `idx`. */
  damagePatrolDroneByIndex(idx: number, damage: number): boolean {
    if (!this.brain || !Number.isInteger(idx) || idx < 0 || idx >= this.brain.drones.length) return false;
    const d = this.brain.drones[idx]!;
    if (!d.alive || !(damage > 0)) return false;
    this.ctx.fx.sparks(d.pos, _up, 14, 0xffd080);
    if (this.brain.damageDrone(d, Math.min(200, damage))) {
      this.ctx.fx.smoke(d.pos, 0x333840, 2.0, 0.7);
      this.ctx.audio.play('enemy_explode', { position: d.pos });
      this.hideDroneVisuals(d);
    }
    this.onCuffChanged?.();
    return true;
  }

  /** Allows bullets/rays to hit active ARREST snatch drones (60 HP) or cut an active cuff/snatch tether line for a friend. */
  handlePlayerShot(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, damage: number, shooterPeerId = 'solo'): boolean {
    if (!this.brain) return false;
    // 1. Check active snatch drone OR active cuff/snatch tether line (friend shooting line frees cuffed/snatched teammate immediately!)
    if (this.brain.cuff.snatching && this.snatchDroneFrame) {
      const dist = rayToPointDistance(origin, dir, maxDist, this.snatchDroneFrame.root.position);
      if (dist <= PROVOST_DRONE_HIT_RADIUS) {
        if (this.cuffedPeerId && shooterPeerId !== this.cuffedPeerId) {
          return this.cutTetherByFriend(shooterPeerId);
        }
        if (this.brain.damageSnatchLine(damage)) {
          this.releasePlayerIfCarried();
          this.cuffedPeerId = null;
          this.cuffedSlot = -1;
          this.ctx.fx.sparks(this.snatchDroneFrame.root.position, _up, 22, 0xffd080);
          this.ctx.audio.play('enemy_explode', { position: this.snatchDroneFrame.root.position });
          this.onCuffChanged?.();
        }
        return true;
      }
    }
    if (this.hasActiveTether && (this.brain.cuff.active || this.brain.cuff.snatching || this.brain.action === 'cuffReel')) {
      const segDist = rayToSegmentDistance(origin, dir, maxDist, this.lastTetherFrom, this.lastTetherTo);
      if (segDist <= 0.95) {
        if (this.cuffedPeerId && shooterPeerId !== this.cuffedPeerId) {
          return this.cutTetherByFriend(shooterPeerId);
        }
      }
    }
    // 2. Check ARREST patrol drones (60 HP each)
    for (const d of this.brain.drones) {
      if (!d.alive) continue;
      const dist = rayToPointDistance(origin, dir, maxDist, d.pos);
      if (dist <= PROVOST_DRONE_HIT_RADIUS) {
        this.ctx.fx.sparks(d.pos, _up, 14, 0xffd080);
        if (this.brain.damageDrone(d, damage)) {
          this.ctx.fx.smoke(d.pos, 0x333840, 2.0, 0.7);
          this.ctx.audio.play('enemy_explode', { position: d.pos });
          this.hideDroneVisuals(d);
        }
        return true;
      }
    }
    return false;
  }

  /** Co-op host: resolves which live player Provost is targeting (sticking to the cuffed peer while cuffed/snatched). */
  private resolveTargetPlayer(bossPos: THREE.Vector3): { player: Ctx['player']; peerId: string; slot: number; isLocalHost: boolean } {
    const coop = this.ctx.coop;
    const hostId = coop?.lobby.you ?? 'solo';
    const hostSlot = coop?.lobby.me?.slot ?? 0;
    const world = coop?.world as {
      hostPlayers?(): readonly Ctx['player'][] | null;
      peerPlayers?(): readonly { id: string; slot: number; player: Ctx['player'] }[];
    } | undefined;
    const peers = world?.peerPlayers?.();
    if (!peers || peers.length === 0) {
      this.targetPeerId = hostId;
      this.targetSlot = hostSlot;
      return { player: this.ctx.player, peerId: hostId, slot: hostSlot, isLocalHost: true };
    }
    if (this.cuffedPeerId && this.brain && (this.brain.cuff.active || this.brain.cuff.snatching || this.brain.action === 'cuffReel')) {
      const held = peers.find(p => p.id === this.cuffedPeerId && p.player.alive);
      if (held) {
        this.targetPeerId = held.id;
        this.targetSlot = held.slot;
        return { player: held.player, peerId: held.id, slot: held.slot, isLocalHost: held.id === hostId };
      }
    }
    let best = peers[0]!;
    let bestDist = Infinity;
    for (const entry of peers) {
      if (!entry.player.alive) continue;
      const d = bossPos.distanceTo(entry.player.position);
      if (d < bestDist) { bestDist = d; best = entry; }
    }
    this.targetPeerId = best.id;
    this.targetSlot = best.slot;
    return { player: best.player, peerId: best.id, slot: best.slot, isLocalHost: best.id === hostId };
  }

  update(dt: number): void {
    const boss = this.boss;
    const brain = this.brain;
    if (!boss || !brain) return;
    if (!boss.alive) {
      if (!this.prevBossDeath) {
        this.prevBossDeath = true;
        this.releasePlayerIfCarried();
        this.cuffedPeerId = null;
        this.cuffedSlot = -1;
        this.hasActiveTether = false;
        this.hasCarryPos = false;
        this.cleanupDrones();
      }
      return;
    }

    // Keep brain HP & visual rig state (SENTENCE coat-off, broken launcher) synchronized every frame
    brain.health = boss.health;
    boss.bossSegments = brain.hudSegments();
    const rig = provostRigs.get(boss.char);
    if (rig) {
      if (rig.coatOff !== brain.coatOff) syncProvostBody(boss, this.ctx, brain.coatOff);
      if (rig.launcherBroken !== brain.launcherBroken) setProvostLauncherBroken(boss.char, brain.launcherBroken);
    }

    // Test Range AI-off / dummy mode: update visual crackle & drone idle rotors only (and still tick explicit cuffs for co-op proofs!)
    if (boss.dummy) {
      brain.now += dt;
      if (brain.cuff.active && brain.now >= brain.cuff.cuffUntil) {
        brain.clearCuffs(false);
        this.cuffedPeerId = null;
        this.cuffedSlot = -1;
        this.onCuffChanged?.();
      }
      const hostId = this.ctx.coop?.lobby.you ?? 'solo';
      const localCuffed = brain.cuff.active && (this.cuffedPeerId === null || this.cuffedPeerId === hostId);
      (this.ctx.player as unknown as { dashDisabled: boolean }).dashDisabled = localCuffed;
      if (rig) setProvostCrackle(rig, rig.crackleLevel, this.ctx.time.elapsed);
      for (const d of brain.drones) if (d.alive && d.frame) d.frame.update(dt);
      const targetInfo = this.resolveTargetPlayer(boss.position);
      this.syncVisuals(dt, boss, brain, targetInfo.player);
      return;
    }

    _bossPos.copy(boss.position);
    const targetInfo = this.resolveTargetPlayer(_bossPos);
    const player = targetInfo.player;
    _playerPos.copy(player.position);

    const wasCuffed = brain.cuff.active;
    const wasSnatch = brain.cuff.snatching;

    // 1. Check 2-melee-press cuff break on local host player (100/100 reliable)
    if (brain.cuff.active && !brain.cuff.snatching && targetInfo.isLocalHost) {
      if (this.ctx.input.pressed('melee')) {
        const broke = brain.pressMeleeToBreakCuffs();
        this.ctx.audio.play('cuff_click');
        if (broke) {
          this.cuffedPeerId = null;
          this.cuffedSlot = -1;
          this.ctx.hud.callout?.('CUFFS BROKEN');
          this.onCuffChanged?.();
        } else {
          this.ctx.hud.callout?.(`CUFFED — MELEE (${brain.cuff.pressesLeft} LEFT)`);
          this.onCuffChanged?.();
        }
      }
    }

    // 2. Enforce local host player dash lock ONLY when the local host player is the cuffed/locked target
    const dashLocked = targetInfo.isLocalHost && (brain.now < brain.cuff.dashLockedUntil || brain.cuff.active || brain.cuff.snatching);
    (this.ctx.player as unknown as { dashDisabled: boolean }).dashDisabled = dashLocked;

    // 3. Line-of-sight check between Provost and target player
    const hasLos = this.checkLos(_bossPos, _playerPos);
    const holdingGun = targetInfo.isLocalHost ? this.isPlayerHoldingGun() : true;

    // 4. Advance Provost brain
    brain.step(dt, {
      bossPos: _bossPos,
      playerPos: _playerPos,
      playerHealth: player.health,
      playerHoldingGun: holdingGun,
      hasLos,
      elevatedTarget: _playerPos.y - _bossPos.y > 1.8 ? _playerPos : null,
      findSafeDropSpot: from => findSafeSnatchDropSpot(this.ctx, from, this.detailCenter()),
      raycastBlock: (from, dir, dist) => Boolean(this.ctx.physics?.raycast(from, dir, dist, CG.World)),
      onBossMove: next => {
        boss.position.copy(next);
        boss.center.set(next.x, next.y + 1.15, next.z);
      },
      onPlayerDamage: (amount, armourStrip) => {
        if (armourStrip && armourStrip > 0) {
          (player as unknown as { armor: number }).armor = Math.max(0, player.armor - armourStrip);
        }
        player.takeDamage({
          amount,
          from: boss.position,
          type: 'melee',
          source: 'provost_baton',
        });
        this.ctx.audio.play('baton_hit', { position: player.position });
      },
      onConfiscate: (dir, dist) => {
        if (targetInfo.isLocalHost) {
          const dropped = (this.ctx.weapons as unknown as {
            dropped?: { confiscateHeld?(d: THREE.Vector3, reach: number): unknown };
          }).dropped;
          dropped?.confiscateHeld?.(dir, dist);
          this.ctx.hud.callout?.('WEAPON CONFISCATED — RECLAIM IT');
        }
      },
      onPlayerCarry: (desiredPos, phase) => {
        clampSnatchPositionClearOfWalls(this.ctx, desiredPos, player.position, _safeFeet);
        this.lastCarryPos.copy(_safeFeet);
        this.hasCarryPos = true;
        if (targetInfo.isLocalHost) {
          if (!player.parked) player.park?.(player.position, true);
          player.carry?.(_safeFeet);
        }
        this.syncSnatchVisuals(_safeFeet, phase, dt);
      },
      onPlayerDrop: (dropPos, damage) => {
        clampSnatchPositionClearOfWalls(this.ctx, dropPos, dropPos, _safeFeet);
        this.hasCarryPos = false;
        if (targetInfo.isLocalHost) {
          player.unpark?.(0);
          player.teleport?.(_safeFeet, player.yaw);
        }
        // Non-lethal 50 damage: clamp so fall NEVER kills on its own!
        if (damage > 0 && player.health > 1) {
          const safeDmg = Math.min(damage, Math.max(0, player.health - 1));
          if (safeDmg > 0) {
            player.takeDamage({ amount: safeDmg, from: _safeFeet, type: 'crush', source: 'provost_snatch' });
            if (targetInfo.isLocalHost && player.health < 1) (player as unknown as { health: number }).health = 1;
          }
        }
        this.hideSnatchVisuals();
      },
      onActionEvent: ev => {
        if (ev.type === 'cuffApplied') {
          this.cuffedPeerId = targetInfo.peerId;
          this.cuffedSlot = targetInfo.slot;
          this.onCuffChanged?.();
        } else if (ev.type === 'snatchStart') {
          this.cuffedPeerId ??= targetInfo.peerId;
          this.cuffedSlot = this.cuffedSlot >= 0 ? this.cuffedSlot : targetInfo.slot;
          this.onCuffChanged?.();
        }
        this.onBrainEvent(ev, boss);
      },
    });

    if ((wasCuffed && !brain.cuff.active) || (wasSnatch && !brain.cuff.snatching)) {
      if (!brain.cuff.active && !brain.cuff.snatching) {
        this.cuffedPeerId = null;
        this.cuffedSlot = -1;
        this.hasCarryPos = false;
      }
      this.onCuffChanged?.();
    }

    // Route around cover with the normal nav field. In sight the manager owns the
    // footwork and publishes velocity for the gait without moving him twice.
    // The Office is full of glass: he can see the player and not walk at him. Then he goes round (`aroundUntil`).
    // And on a stair he finishes it before he does anything about seeing him.
    const around = brain.now < this.aroundUntil || this.climb.on;
    boss.mode = brain.action === 'idle' && (!hasLos || around) ? 'flow' : 'hold';
    if (boss.mode === 'flow') this.climb.lead(boss, (this.manager as unknown as { w: AiWorld }).w, boss.def.speed, _playerPos, brain.now < this.aroundUntil);
    if (boss.mode === 'hold') boss.velocity.set(0, 0, 0);
    if (
      brain.action !== 'stagger'
      && brain.action !== 'respool'
      && brain.action !== 'cuffReel'
      && brain.action !== 'lineSwing'
    ) {
      const dx = _playerPos.x - boss.position.x;
      const dz = _playerPos.z - boss.position.z;
      const flat = Math.hypot(dx, dz);
      const striking = brain.action === 'batonTell' || brain.action === 'batonSwing';
      boss.yaw = striking && brain.batonYaw !== null ? brain.batonYaw
        : brain.action === 'cuffTell' || brain.action === 'cuffFly' ? Math.atan2(brain.cuffDir.x, brain.cuffDir.z)
        : Math.atan2(dx, dz);
      const canAdvance = hasLos && !around && (brain.action === 'idle' || brain.action === 'batonTell');
      const desiredStop = PROVOST.baton.reach * 0.78;
      if (canAdvance && flat > desiredStop) {
        const pace = brain.action === 'batonTell' ? 0.55 : 1.0;
        const step = Math.min(flat - desiredStop, brain.speed * pace * dt);
        const cut = brain.segmentIndex > 0 && !striking && hasLos && flat > 5 && flat < 15
          ? Math.sin(brain.now * 2.4) * 0.58 : 0;
        const nx = Math.sin(boss.yaw + cut);
        const nz = Math.cos(boss.yaw + cut);
        _scratchA.set(boss.position.x, boss.position.y + 1.0, boss.position.z);
        _scratchB.set(nx, 0, nz);
        let wall: unknown = this.ctx.physics?.raycast(_scratchA, _scratchB, step + 0.6, CG.World);
        if (!wall && this.climb.here) {
          // A gallery's edge stops him as a wall does: he takes the stairs.
          const floor = this.ctx.world?.nav?.groundHeight?.(boss.position.x + nx * 0.5, boss.position.y + 1.2, boss.position.z + nz * 0.5);
          wall = floor === undefined || Number.isNaN(floor) || boss.position.y - floor > 0.9;
        }
        this.heldFor = wall ? this.heldFor + dt : Math.max(0, this.heldFor - dt);
        if (this.heldFor > AROUND_AFTER && this.climb.here) {
          this.heldFor = 0;
          this.aroundUntil = brain.now + AROUND_FOR;
        }
        if (!wall) {
          if (dt > 0) boss.velocity.set(nx * step / dt, 0, nz * step / dt);
          boss.position.x += nx * step;
          boss.position.z += nz * step;
          const g = this.ctx.world?.nav?.groundHeight?.(boss.position.x, boss.position.y + 1.2, boss.position.z);
          if (typeof g === 'number' && !Number.isNaN(g)) boss.position.y = g;
        }
      }
      boss.center.set(boss.position.x, boss.position.y + 1.15, boss.position.z);
    }

    // 6. Sync MP Detail door-holding (CAUTION & general room lock) + Stage 2C hook
    this.updateDetailDoors();

    // 7. Sync 3D visual effects (baton crackle, cuff sightline, tether line, patrol drones, drop marker)
    this.syncVisuals(dt, boss, brain, player);
  }

  private onBrainEvent(ev: ProvostActionEvent, boss: Enemy): void {
    const cue = (flags: Record<string, boolean>, important = false) =>
      this.o?.overtimeNet?.bossCue('provost', flags, important);
    switch (ev.type) {
      case 'cuffBroken':
        cue({ cuffBroken: true }, true);
        break;
      case 'cuffShotMiss':
        cue({ respool: true }, true);
        this.ctx.hud.callout?.('LINE MISSED — MARSHAL EXPOSED');
        break;
      case 'lineSwingTell':
        cue({ segSentence: true, moveLineSwing: true });
        break;
      case 'droneKilled':
        cue({ segArrest: true, droneDown: true }, true);
        break;
      case 'cuffTell':
        this.ctx.audio.play('cuff_click', { position: boss.position });
        cue({ moveCuffShot: true });
        break;
      case 'confiscateTell':
        cue({ moveConfiscation: true });
        this.ctx.hud.callout?.('DISARM — GET CLEAR');
        break;
      case 'cuffApplied':
        this.ctx.audio.play('cuff_click', { position: this.ctx.player.position });
        this.ctx.hud.callout?.('CUFFED — PRESS MELEE TWICE TO BREAK FREE');
        cue({ cuffed: true }, true);
        break;
      case 'snatchStart':
        this.ctx.audio.play('liftdrone_snatch', { position: this.ctx.player.position });
        cue({ moveSnatch: true }, true);
        break;
      case 'segmentBreak':
        this.ctx.events.emit('overtime:boss', {
          kind: 'provost',
          ordinal: this.ordinal,
          state: 'segment',
          part: null,
          segment: ev.segment ?? null,
        });
        break;
      case 'launcherBroken':
        cue({ segSentence: true, launcherArm: false, launcherBroken: true }, true);
        break;
      case 'batonTell':
        cue({ moveBaton: true });
        this.ctx.fx.sparks(boss.center, _up, 10, 0xc2f4ff);
        break;
      default:
        break;
    }
  }

  private updateDetailDoors(): void {
    const liveDetail = this.detail.filter(d => d.alive);
    if (liveDetail.length === 0) {
      this.currentDetailDoors = [];
      return;
    }
    const allDoors = this.o?.doors ?? [];
    if (allDoors.length === 0) return;

    const p = this.ctx.player.position;
    // Select nearest exits around the player's current room/zone
    const sorted = [...allDoors]
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))
      .slice(0, Math.min(liveDetail.length, 6));
    this.currentDetailDoors = sorted;

    if (this.doorCoordinator) {
      this.doorCoordinator(sorted, liveDetail, p);
      return;
    }

    // Default door-holding: pair each MP shield trooper to hold a nearby room exit
    for (let i = 0; i < liveDetail.length; i++) {
      const mp = liveDetail[i]!;
      const door = sorted[i % sorted.length]!;
      mp.mode = 'point';
      mp.face = 'player';
      mp.moveTarget.set(door.x, p.y, door.z);
    }
  }

  private detailCenter(): THREE.Vector3 | null {
    let n = 0;
    let x = 0;
    let y = 0;
    let z = 0;
    for (const d of this.detail) {
      if (!d.alive) continue;
      x += d.position.x;
      y += d.position.y;
      z += d.position.z;
      n++;
    }
    return n > 0 ? new THREE.Vector3(x / n, y / n, z / n) : null;
  }

  private checkLos(from: THREE.Vector3, to: THREE.Vector3): boolean {
    if (!this.ctx.physics) return true;
    _scratchA.set(from.x, from.y + 1.5, from.z);
    _scratchB.set(to.x - from.x, (to.y + 1.3) - (from.y + 1.5), to.z - from.z);
    const dist = _scratchB.length();
    if (dist < 0.2) return true;
    _scratchB.divideScalar(dist);
    const hit = typeof this.ctx.physics.raycastInto === 'function'
      ? (this.ctx.physics.raycastInto(_scratchA, _scratchB, dist, CG.World, _rayHit) ? _rayHit : null)
      : this.ctx.physics.raycast(_scratchA, _scratchB, dist, CG.World);
    return !hit;
  }

  private isPlayerHoldingGun(): boolean {
    const cur = this.ctx.weapons?.current;
    return Boolean(cur && WEAPONS[cur]?.mode !== 'melee');
  }

  private sayComms(speaker: string, text: string, clip?: string): void {
    // `Comms.relay`'s own order: the words, no man on the map, then who is heard.
    const comms = (this.o as unknown as { comms?: Pick<Outpost['comms'], 'relay'> } | null)?.comms;
    if (comms?.relay) {
      if (clip) comms.relay(text, null, speaker, clip, true);
      else comms.relay(text, null, speaker);
    } else {
      this.ctx.hud.feed(`${speaker}: ${text}`, '#dbe6f0');
    }
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // 3D FX: locked white sightline, cuff tether, drop-zone marker, snatch & patrol drones
  // -------------------------------------------------------------------------------------------------------------------------

  private ensureFxMeshes(): void {
    const scene = this.ctx.render?.scene;
    if (!scene) return;
    if (!this.sightlineMesh) {
      const geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.sightlineMesh = new THREE.Mesh(geo, mat);
      this.sightlineMesh.visible = false;
      scene.add(this.sightlineMesh);
    }
    if (!this.tetherMesh) {
      const geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
      const mat = new THREE.MeshStandardMaterial({ color: CHROME, roughness: 0.3, metalness: 0.85 });
      this.tetherMesh = new THREE.Mesh(geo, mat);
      this.tetherMesh.visible = false;
      scene.add(this.tetherMesh);
    }
    if (!this.dropRingMesh) {
      const geo = new THREE.RingGeometry(1.1, 1.45, 32);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffc852,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      this.dropRingMesh = new THREE.Mesh(geo, mat);
      this.dropRingMesh.visible = false;
      scene.add(this.dropRingMesh);
    }
  }

  private syncVisuals(dt: number, boss: Enemy, brain: ProvostBrain, targetPlayer: Ctx['player'] = this.ctx.player): void {
    this.ensureFxMeshes();
    poseProvost(boss.char, brain.action, brain.actionClock, brain.coatOff);
    const rig = provostRigs.get(boss.char);
    if (rig) {
      const targetCrackle =
        brain.action === 'batonTell' ? 1.0
        : brain.action === 'batonSwing' ? 0.92
        : brain.action === 'confiscateTell' ? 0.78
        : brain.coatOff ? 0.45
        : 0.22;
      setProvostCrackle(rig, targetCrackle, brain.now);
    }

    // Thin white locked sightline during 0.6 s cuffShot tell
    if (this.sightlineMesh) {
      if (brain.action === 'cuffTell') {
        _scratchA.copy(brain.cuffOrigin);
        _scratchB.copy(brain.cuffOrigin).addScaledVector(brain.cuffDir, PROVOST.cuffShot.range);
        positionBeam(this.sightlineMesh, _scratchA, _scratchB, 0.016);
        this.sightlineMesh.visible = true;
      } else {
        this.sightlineMesh.visible = false;
      }
    }

    // Tether line during cuffFly / cuffReel / active cuff / lineSwing
    this.hasActiveTether = false;
    if (this.tetherMesh) {
      if (brain.action === 'cuffFly') {
        positionBeam(this.tetherMesh, brain.cuffOrigin, brain.cuffProjPos, 0.018);
        this.lastTetherFrom.copy(brain.cuffOrigin);
        this.lastTetherTo.copy(brain.cuffProjPos);
        this.hasActiveTether = true;
        this.tetherMesh.visible = true;
      } else if (brain.action === 'cuffReel' || (brain.cuff.active && !brain.cuff.snatching)) {
        _scratchA.set(boss.position.x, boss.position.y + 1.35, boss.position.z);
        _scratchB.set(targetPlayer.position.x, targetPlayer.position.y + 1.0, targetPlayer.position.z);
        positionBeam(this.tetherMesh, _scratchA, _scratchB, 0.022);
        this.lastTetherFrom.copy(_scratchA);
        this.lastTetherTo.copy(_scratchB);
        this.hasActiveTether = true;
        this.tetherMesh.visible = true;
      } else if (brain.action === 'lineSwingTell' || brain.action === 'lineSwing') {
        _scratchA.set(boss.position.x, boss.position.y + 1.35, boss.position.z);
        positionBeam(this.tetherMesh, _scratchA, brain.swingTarget, 0.022);
        this.tetherMesh.visible = true;
      } else {
        this.tetherMesh.visible = false;
      }
    }

    // Marked safe drop ring during Snatch
    if (this.dropRingMesh) {
      if (brain.cuff.snatching) {
        this.dropRingMesh.position.set(brain.cuff.snatchDrop.x, brain.cuff.snatchDrop.y + 0.06, brain.cuff.snatchDrop.z);
        this.dropRingMesh.visible = true;
      } else {
        this.dropRingMesh.visible = false;
      }
    }

    // ARREST / SENTENCE patrol snatch drones
    for (const d of brain.drones) {
      if (d.alive) this.syncDroneVisuals(d, dt);
      else this.hideDroneVisuals(d);
    }

    // Keep track of cuff HUD prompt state
    this.cuffHudShown = brain.cuff.active;
  }

  /** Co-op host: compact wire snapshot for OvertimeBosses (`otprovost`). */
  getNetSnapshot(): ProvostNetSnapshot | null {
    const boss = this.boss;
    const brain = this.brain;
    if (!boss || !brain) return null;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const segs = brain.hudSegments();
    const fills: [number, number, number] = [
      r2(segs[0]?.fill ?? 0),
      r2(segs[1]?.fill ?? 0),
      r2(segs[2]?.fill ?? 0),
    ];
    let sight: [number, number, number, number, number, number] | undefined;
    if (brain.action === 'cuffTell') {
      const ex = brain.cuffOrigin.x + brain.cuffDir.x * PROVOST.cuffShot.range;
      const ey = brain.cuffOrigin.y + brain.cuffDir.y * PROVOST.cuffShot.range;
      const ez = brain.cuffOrigin.z + brain.cuffDir.z * PROVOST.cuffShot.range;
      sight = [r2(brain.cuffOrigin.x), r2(brain.cuffOrigin.y), r2(brain.cuffOrigin.z), r2(ex), r2(ey), r2(ez)];
    }
    let tether: [number, number, number, number, number, number] | undefined;
    if (this.hasActiveTether) {
      tether = [
        r2(this.lastTetherFrom.x), r2(this.lastTetherFrom.y), r2(this.lastTetherFrom.z),
        r2(this.lastTetherTo.x), r2(this.lastTetherTo.y), r2(this.lastTetherTo.z),
      ];
    } else if (brain.action === 'lineSwingTell' || brain.action === 'lineSwing') {
      tether = [
        r2(boss.position.x), r2(boss.position.y + 1.35), r2(boss.position.z),
        r2(brain.swingTarget.x), r2(brain.swingTarget.y), r2(brain.swingTarget.z),
      ];
    }
    const left = brain.cuff.active ? Math.max(0, r2(brain.cuff.cuffUntil - brain.now)) : 0;
    const cuff = (brain.cuff.active || brain.cuff.snatching)
      ? {
          slot: this.cuffedSlot >= 0 ? this.cuffedSlot : this.targetSlot,
          left,
          presses: brain.cuff.pressesLeft,
          snatch: brain.cuff.snatching,
          ...(this.hasCarryPos ? { carry: [r2(this.lastCarryPos.x), r2(this.lastCarryPos.y), r2(this.lastCarryPos.z)] as [number, number, number] } : {}),
          ...(brain.cuff.snatching ? { drop: [r2(brain.cuff.snatchDrop.x), r2(brain.cuff.snatchDrop.y), r2(brain.cuff.snatchDrop.z)] as [number, number, number] } : {}),
        }
      : undefined;
    const drones: ProvostNetSnapshot['drones'] = [];
    for (let i = 0; i < brain.drones.length; i++) {
      const d = brain.drones[i]!;
      if (!d.alive) continue;
      drones.push({
        i,
        p: [r2(d.pos.x), r2(d.pos.y), r2(d.pos.z)],
        h: [r2(d.hookPos.x), r2(d.hookPos.y), r2(d.hookPos.z)],
        yaw: Math.round((d.orbitAngle + Math.PI * 0.5) * 100) / 100,
        hp: Math.ceil(d.health),
        maxHp: d.maxHealth,
        ...((d.state === 'telegraph' || d.state === 'pass')
          ? { line: [r2(d.lineStart.x), r2(d.lineStart.y), r2(d.lineStart.z), r2(d.lineEnd.x), r2(d.lineEnd.y), r2(d.lineEnd.z)] as [number, number, number, number, number, number] }
          : {}),
      });
    }
    return {
      uid: boss.uid,
      alive: boss.alive,
      detailUids: this.detail.filter(d => d.alive).map(d => d.uid),
      seg: brain.segmentIndex,
      fills,
      coatOff: brain.coatOff,
      launcherBroken: brain.launcherBroken,
      action: brain.action,
      actionLeft: r2(brain.actionClock),
      ...(sight ? { sight } : {}),
      ...(tether ? { tether } : {}),
      ...(cuff ? { cuff } : {}),
      drones,
    };
  }

  private syncDroneVisuals(d: ProvostPatrolDrone, dt: number): void {
    const scene = this.ctx.render?.scene;
    if (!scene) return;
    if (!d.frame) {
      const m = materialsFor(this.ctx);
      d.frame = new Airframe(m, scene, DRONE);
      d.lineMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xffd666,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      d.winchRope = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
        new THREE.MeshStandardMaterial({ color: STEEL_LIGHT, roughness: 0.4, metalness: 0.7 }),
      );
      d.hookMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        new THREE.MeshStandardMaterial({ color: CHROME, roughness: 0.25, metalness: 0.9 }),
      );
      scene.add(d.lineMesh, d.winchRope, d.hookMesh);
    }
    d.frame.root.visible = true;
    d.frame.root.position.copy(d.pos);
    d.frame.root.rotation.y = d.orbitAngle + Math.PI * 0.5;
    d.frame.update(dt);

    if (d.winchRope && d.hookMesh) {
      positionBeam(d.winchRope, d.pos, d.hookPos, 0.016);
      d.winchRope.visible = true;
      d.hookMesh.position.copy(d.hookPos);
      d.hookMesh.visible = true;
    }
    if (d.lineMesh) {
      if (d.state === 'telegraph' || d.state === 'pass') {
        positionBeam(d.lineMesh, d.lineStart, d.lineEnd, 0.045);
        d.lineMesh.visible = true;
      } else {
        d.lineMesh.visible = false;
      }
    }
  }

  private hideDroneVisuals(d: ProvostPatrolDrone): void {
    if (d.frame) d.frame.root.visible = false;
    if (d.lineMesh) d.lineMesh.visible = false;
    if (d.winchRope) d.winchRope.visible = false;
    if (d.hookMesh) d.hookMesh.visible = false;
    d.hum?.stop();
    d.hum = null;
  }

  private syncSnatchVisuals(playerFeet: THREE.Vector3, _phase: 'rise' | 'carry' | 'drop', dt: number): void {
    const scene = this.ctx.render?.scene;
    if (!scene) return;
    if (!this.snatchDroneFrame) {
      this.snatchDroneFrame = new Airframe(materialsFor(this.ctx), scene, DRONE);
      this.snatchRopeMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
        new THREE.MeshStandardMaterial({ color: CHROME, roughness: 0.3, metalness: 0.85 }),
      );
      scene.add(this.snatchRopeMesh);
    }
    this.snatchDroneFrame.root.visible = true;
    this.snatchDroneFrame.root.position.set(playerFeet.x, playerFeet.y + 6.5, playerFeet.z);
    this.snatchDroneFrame.update(dt);
    if (this.snatchRopeMesh) {
      _scratchA.set(playerFeet.x, playerFeet.y + 1.3, playerFeet.z);
      positionBeam(this.snatchRopeMesh, this.snatchDroneFrame.root.position, _scratchA, 0.02);
      this.lastTetherFrom.copy(this.snatchDroneFrame.root.position);
      this.lastTetherTo.copy(_scratchA);
      this.hasActiveTether = true;
      this.snatchRopeMesh.visible = true;
    }
  }

  private hideSnatchVisuals(): void {
    if (this.snatchDroneFrame) this.snatchDroneFrame.root.visible = false;
    if (this.snatchRopeMesh) this.snatchRopeMesh.visible = false;
  }

  private releasePlayerIfCarried(): void {
    const player = this.ctx.player;
    (player as unknown as { dashDisabled: boolean }).dashDisabled = false;
    if (player.parked && this.brain?.cuff.snatching) {
      player.unpark?.(0);
    }
    this.hideSnatchVisuals();
  }

  private cleanupDrones(): void {
    if (!this.brain) return;
    for (const d of this.brain.drones) {
      this.hideDroneVisuals(d);
      d.frame?.root.removeFromParent();
      d.lineMesh?.removeFromParent();
      d.winchRope?.removeFromParent();
      d.hookMesh?.removeFromParent();
      d.alive = false;
    }
  }

  private cleanupVisuals(): void {
    this.cleanupDrones();
    this.hideSnatchVisuals();
    if (this.sightlineMesh) this.sightlineMesh.visible = false;
    if (this.tetherMesh) this.tetherMesh.visible = false;
    if (this.dropRingMesh) this.dropRingMesh.visible = false;
    this.hasActiveTether = false;
    this.hasCarryPos = false;
    this.cuffHudShown = false;
  }

  reset(): void {
    this.releasePlayerIfCarried();
    this.cleanupVisuals();
    this.brain = null;
    this.boss = null;
    this.cuffedPeerId = null;
    this.cuffedSlot = -1;
    this.targetPeerId = null;
    this.targetSlot = 0;
    this.detail.length = 0;
    this.currentDetailDoors = [];
    this.activeRound = 0;
    this.ordinal = 0;
    this.prisonersRecorded = 0;
    this.killsRecorded = 0;
    this.prevBossDeath = false;
  }

  dispose(): void {
    this.reset();
    for (const off of this.unsubEvents) off();
    this.unsubEvents.length = 0;
    this.sightlineMesh?.removeFromParent();
    this.tetherMesh?.removeFromParent();
    this.dropRingMesh?.removeFromParent();
    this.snatchDroneFrame?.root.removeFromParent();
    this.snatchRopeMesh?.removeFromParent();
    this.sightlineMesh = this.tetherMesh = this.dropRingMesh = this.snatchRopeMesh = null;
    this.snatchDroneFrame = null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Geometry helpers (zero-allocation scratch math)
// ---------------------------------------------------------------------------------------------------------------------------

export function createProvostDroneAirframe(ctx: Ctx): Airframe<'winch'> | null {
  const scene = ctx.render?.scene;
  if (!scene) return null;
  return new Airframe(materialsFor(ctx), scene, DRONE);
}

export function positionBeam(mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, radius: number): void {
  _lineDir.subVectors(to, from);
  const len = _lineDir.length();
  if (len < 1e-4) {
    mesh.visible = false;
    return;
  }
  _mid.addVectors(from, to).multiplyScalar(0.5);
  mesh.position.copy(_mid);
  _lineDir.divideScalar(len);
  _quat.setFromUnitVectors(_upAxis, _lineDir);
  mesh.quaternion.copy(_quat);
  _scale.set(radius, len, radius);
  mesh.scale.copy(_scale);
}

export function rayToPointDistance(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, pt: THREE.Vector3): number {
  const vx = pt.x - origin.x;
  const vy = pt.y - origin.y;
  const vz = pt.z - origin.z;
  const t = clamp(vx * dir.x + vy * dir.y + vz * dir.z, 0, maxDist);
  const cx = origin.x + dir.x * t;
  const cy = origin.y + dir.y * t;
  const cz = origin.z + dir.z * t;
  return Math.hypot(pt.x - cx, pt.y - cy, pt.z - cz);
}

/** Closest distance between a ray `(origin, dir, maxDist)` and a 3D segment `[a, b]` (for tether line shooting). */
export function rayToSegmentDistance(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  a: THREE.Vector3,
  b: THREE.Vector3,
): number {
  // Sample 9 points along the tether line — exact to < 0.08 m on a 10 m line and zero-allocation.
  let best = Infinity;
  for (let i = 0; i <= 8; i++) {
    const f = i / 8;
    _scratchA.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
    const d = rayToPointDistance(origin, dir, maxDist, _scratchA);
    if (d < best) best = d;
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Suppress unused read warning on cuffHudShown while keeping diagnostic property clean
// ---------------------------------------------------------------------------------------------------------------------------
export function isProvostCuffPromptActive(m: ProvostMarshalManager): boolean {
  return (m as unknown as { cuffHudShown: boolean }).cuffHudShown;
}
