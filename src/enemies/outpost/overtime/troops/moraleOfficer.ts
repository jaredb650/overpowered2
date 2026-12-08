/**
 * Stage 3B — Morale Officer (`TROOPS.moraleOfficer`).
 *
 * A pressed-uniform officer in a peaked cap carrying a clipboard and a square megaphone on a shoulder strap.
 * - 14 m anti-break aura: while he stands and fights, no other soldier within 14 m breaks or surrenders.
 * - Collapse on death or capture: every man who was leaning on his aura drops to `shaken` or worse immediately (<= 1 s),
 *   and men whose morale was already below the break bar fold at once.
 * - Capture bounty: 900 credits (`TROOPS.moraleOfficer.capture.pays`).
 * - Megaphone speeches: reads bureaucratic regulations at his own side at least once every 8 s (`speaksEvery: 8`) through a
 *   bandpass/nasal WebAudio megaphone filter (cleanly guarded in headless tests) with visible speech-bubble comms text.
 * - Sets Overtime chatter fact `officerUp` while at least one Morale Officer is active, and emits `overtime:troop` lifecycle
 *   events (`arrived`, `dead`, `captured`).
 */
import * as THREE from 'three';
import { swapEnemyArchetype } from '../models';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import { clamp, lerp } from '../../../../core/math';
import { ModelBuilder, ModelMaterials } from '../../../../progression/modelkit';
import type { Enemy } from '../../../Enemy';
import { airtime } from '../../chatter/rules';
import type { Outpost } from '../../index';
import { effectiveMoraleState, moraleState, officerCollapseMorale } from '../../morale';
import type { Soldier } from '../../soldier';
import { dressSpecialist, setSpecialistGlow, specialistKitOf } from '../../../../characters/elite/specialistKit';
import { SPECIAL } from '../../elite/specialistPlan';
import { TROOPS } from '../plan';
import { registerTroop } from '../troops';

export const AURA_RADIUS = TROOPS.moraleOfficer.numbers.auraRadius;
export const SHAKEN_WITHIN = TROOPS.moraleOfficer.numbers.shakenWithin;
export const SPEAKS_EVERY = TROOPS.moraleOfficer.numbers.speaksEvery;
export const CAPTURE_BOUNTY = TROOPS.moraleOfficer.capture.pays;

/** Bounded megaphone speech cadence: always <= SPEAKS_EVERY (8 s), with light natural variation. */
const FIRST_SPEECH_DELAY = 2.0;
const MIN_SPEECH_GAP = 5.6;
const MAX_SPEECH_GAP = 7.4;

/** Dry bureaucratic regulation lines broadcast through his megaphone (mirrors tools/voice/ot-3b-morale-lines.json). */
export const MORALE_REGULATION_LINES: readonly string[] = [
  'Fear is not an approved category of leave.',
  'Section four: you will hold. Section five: see section four.',
  'Standing order twelve: panic requires a countersigned form.',
  'Article nine, subsection two: you are not authorised to retreat.',
  'Your boots were issued for standing in. Stand in them.',
  'Theatre has not declared a withdrawal. Return fire.',
  'Morale is not a mood, trooper. It is a regulation.',
  'Unscheduled movement to the rear will be docked from pay.',
  'Section seven: ammunition expenditure does not excuse cowardice.',
  'Check your spacing. Dying in a cluster is untidy.',
  'The threat is one individual. You are a regulated force. Act like it.',
  'Notice of distress is denied. Resume firing posture.',
  'You are still on the clock, soldier. Keep your rifle up.',
  'Clause eighteen: dropping issued kit is a court-martial offence.',
  'Silence in the ranks. Screaming is not a recognised callout.',
  'Your feelings are not entered in the engagement log.',
  'Hold the line. Your replacement has not yet been requisitioned.',
  'Section eleven: flinching counts as failure to maintain sight picture.',
  'Every round fired without aim is a waste of Council brass.',
  'Kneeling is reserved for inspection and prayer. Neither is scheduled.',
  'Maintain intervals! I am marking names on this board.',
  'Subsection six-B: surrender is an administrative impossibility today.',
  'Theatre Command expects composure. Give Theatre composure.',
  'Do not look at the casualties. Look at your front.',
  'By order of Theatre Command, Article twenty-two, paragraph four, subsection C—',
  'Pursuant to General Order nine, no trooper shall vacate his firing lane under any—',
];

/** Palette for the clean, pressed officer uniform & distinctive gear. */
const KHAKI_TUNIC = 0xa29268;
const KHAKI_SHADE = 0x8a7b55;
const KHAKI_CAP = 0x9c8c62;
const DARK_LAPEL = 0x222723;
const DARK_LEATHER = 0x382213;
const VISOR_BLACK = 0x0e1116;
const SHIRT_CREAM = 0xebe6d6;
const BRASS = 0xdfb84c;
const GOLD_BRIGHT = 0xf2cf60;
const MEGA_BODY = 0x2d353b;
const MEGA_TRIM = 0x1b2025;
const MEGA_MOUTH = 0xe8deb8;
const BOARD_WOOD = 0x6d4728;
const PAPER_WHITE = 0xf4f0e4;
const PAPER_INK = 0x3b4048;
const STAMP_RED = 0xb8241c;
const CLIP_STEEL = 0xc6cfd8;
const PISTOL_DARK = 0x1c2026;
const PISTOL_GRIP = 0x4c301c;

/** Megaphone slung vs raised speaking poses in `B.chest` local space. */
const MEGA_SLUNG_POS = new THREE.Vector3(0.135, -0.035, 0.13);
const MEGA_SLUNG_ROT = new THREE.Euler(0.28, 0.36, -0.18);
const MEGA_RAISED_POS = new THREE.Vector3(0.0, 0.22, 0.28);
const MEGA_RAISED_ROT = new THREE.Euler(-0.04, 0.02, 0.0);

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

interface DressedKit {
  megaphone: THREE.Group;
  raiseBlend: number;
}

const dressedKit = new WeakMap<CharacterInstance, DressedKit>();
const cachedMaterials = new WeakMap<object, ModelMaterials>();

function materialsFor(ctx?: Ctx | null): ModelMaterials {
  if (ctx) {
    let m = cachedMaterials.get(ctx);
    if (!m) cachedMaterials.set(ctx, (m = new ModelMaterials(ctx)));
    return m;
  }
  return new ModelMaterials(null as unknown as Ctx);
}

/** High-silhouette peaked officer cap: wide flared khaki crown, black lacquer peak, gold cord & front badge. */
function buildPeakedCap(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Lower cap band gripping the head cleanly right above the brow (no gap)
  b.cyl(0.132, 0.128, 0.050, 16, DARK_LAPEL, { at: [0, 0.016, 0] });
  // Flared saucer-top officer crown tilted slightly back for classic military profile
  b.cyl(0.172, 0.132, 0.072, 16, KHAKI_CAP, { at: [0, 0.072, -0.008], rot: [-0.08, 0, 0] });
  // Crisp flat-domed crown top lip so silhouette reads unmistakably from 25 m and above
  b.cyl(0.166, 0.172, 0.014, 16, KHAKI_TUNIC, { at: [0, 0.110, -0.010], rot: [-0.08, 0, 0] });
  // Gold bullion chin-cord across the front of the band
  b.box(0.22, 0.014, 0.018, GOLD_BRIGHT, { at: [0, 0.004, 0.124] });
  b.cyl(0.012, 0.012, 0.014, 8, GOLD_BRIGHT, { at: [0.115, 0.004, 0.088], rot: [0, 0, Math.PI / 2] });
  b.cyl(0.012, 0.012, 0.014, 8, GOLD_BRIGHT, { at: [-0.115, 0.004, 0.088], rot: [0, 0, Math.PI / 2] });
  // Glossy dark lacquered visor / peak jutting forward
  b.box(0.22, 0.012, 0.12, VISOR_BLACK, { at: [0, -0.009, 0.160], rot: [0.24, 0, 0] });
  b.box(0.18, 0.010, 0.038, VISOR_BLACK, { at: [0, -0.024, 0.218], rot: [0.30, 0, 0] });
  // Bright brass/gold officer cap badge on front crown (subtle warm catch in Kill House light)
  b.box(0.048, 0.048, 0.014, GOLD_BRIGHT, { at: [0, 0.060, 0.152], rot: [-0.16, 0, 0] });
  b.glow(new THREE.BoxGeometry(0.028, 0.028, 0.008), GOLD_BRIGHT, 1.4, { at: [0, 0.060, 0.160], rot: [-0.16, 0, 0] });
  const group = m.group(b, m.nearby);
  group.position.set(0, 0.084, 0.005);
  return group;
}

/** Clean, pressed khaki officer tunic upper shell: lapels, shirt/tie V, brass buttons, epaulettes, Sam Browne cross-belt. */
function buildOfficerTunic(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Tailored pressed khaki torso wrap cleanly enveloping the base trooper chest rig (front, back, sides)
  b.box(0.40, 0.44, 0.305, KHAKI_TUNIC, { at: [0, 0.02, 0.004] });
  // Crisp collar & lapel V-front showing white dress shirt and dark tie
  b.box(0.115, 0.155, 0.028, SHIRT_CREAM, { at: [0, 0.158, 0.154] });
  b.box(0.032, 0.155, 0.034, DARK_LAPEL, { at: [0, 0.148, 0.160] });
  // Left & right folded lapels
  b.box(0.068, 0.175, 0.026, KHAKI_SHADE, { at: [-0.074, 0.148, 0.156], rot: [0, 0, -0.22] });
  b.box(0.068, 0.175, 0.026, KHAKI_SHADE, { at: [0.074, 0.148, 0.156], rot: [0, 0, 0.22] });
  // Stand-up collar ring around neck
  b.cyl(0.098, 0.108, 0.056, 12, DARK_LAPEL, { at: [0, 0.242, 0.004] });
  // Vertical column of gleaming brass tunic buttons
  for (let i = 0; i < 4; i++) {
    b.cyl(0.012, 0.012, 0.014, 8, BRASS, { at: [0, 0.082 - i * 0.075, 0.160], rot: [Math.PI / 2, 0, 0] });
  }
  // Pressed chest pockets with brass flap buttons
  b.box(0.105, 0.108, 0.024, KHAKI_SHADE, { at: [-0.112, 0.04, 0.156] });
  b.box(0.105, 0.108, 0.024, KHAKI_SHADE, { at: [0.112, 0.04, 0.156] });
  b.cyl(0.009, 0.009, 0.012, 6, BRASS, { at: [-0.112, 0.068, 0.169], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.009, 0.009, 0.012, 6, BRASS, { at: [0.112, 0.068, 0.169], rot: [Math.PI / 2, 0, 0] });
  // Colorful service ribbon bar on left breast
  b.box(0.025, 0.018, 0.012, STAMP_RED, { at: [0.082, 0.118, 0.162] });
  b.box(0.025, 0.018, 0.012, GOLD_BRIGHT, { at: [0.109, 0.118, 0.162] });
  b.box(0.025, 0.018, 0.012, 0x26568a, { at: [0.136, 0.118, 0.162] });
  // Broad structured shoulder boards / epaulettes (distinctive squared officer shoulder line at 25 m)
  b.box(0.155, 0.034, 0.11, DARK_LAPEL, { at: [-0.21, 0.228, 0.004], rot: [0, 0, 0.12] });
  b.box(0.155, 0.034, 0.11, DARK_LAPEL, { at: [0.21, 0.228, 0.004], rot: [0, 0, -0.12] });
  b.box(0.145, 0.015, 0.052, GOLD_BRIGHT, { at: [-0.213, 0.247, 0.004], rot: [0, 0, 0.12] });
  b.box(0.145, 0.015, 0.052, GOLD_BRIGHT, { at: [0.213, 0.247, 0.004], rot: [0, 0, -0.12] });
  // Sam Browne diagonal leather cross-belt front & back
  b.box(0.048, 0.49, 0.024, DARK_LEATHER, { at: [0.0, 0.03, 0.162], rot: [0, 0, -0.58] });
  b.box(0.048, 0.49, 0.024, DARK_LEATHER, { at: [0.0, 0.03, -0.154], rot: [0, 0, 0.58] });
  b.box(0.058, 0.046, 0.028, BRASS, { at: [-0.035, 0.09, 0.168], rot: [0, 0, -0.58] });
  // Back coat vent seam detail
  b.box(0.018, 0.36, 0.016, KHAKI_SHADE, { at: [0, 0.0, -0.152] });
  const group = m.group(b, m.nearby);
  group.position.set(0, 0.04, 0);
  return group;
}

/** Pressed officer tunic skirt, Sam Browne waist belt with brass buckle, and right-hip officer holster. */
function buildOfficerBeltSkirt(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Pressed khaki tunic skirt wrapping hips cleanly
  b.box(0.39, 0.23, 0.285, KHAKI_TUNIC, { at: [0, 0.0, 0.004] });
  // Lower hip patch pockets
  b.box(0.115, 0.11, 0.024, KHAKI_SHADE, { at: [-0.115, -0.03, 0.146] });
  b.box(0.115, 0.11, 0.024, KHAKI_SHADE, { at: [0.115, -0.03, 0.146] });
  // Polished dark brown Sam Browne waist belt + rectangular brass buckle
  b.box(0.415, 0.062, 0.308, DARK_LEATHER, { at: [0, 0.098, 0.005] });
  b.box(0.076, 0.072, 0.028, BRASS, { at: [0, 0.098, 0.160] });
  // Leather officer holster on right hip
  b.box(0.070, 0.155, 0.10, DARK_LEATHER, { at: [-0.215, -0.02, 0.02], rot: [0.1, 0, -0.08] });
  b.cyl(0.010, 0.010, 0.014, 6, BRASS, { at: [-0.250, 0.01, 0.02], rot: [0, 0, Math.PI / 2] });
  const group = m.group(b, m.nearby);
  group.position.set(0, -0.02, 0);
  return group;
}

/** Clean pressed khaki upper-arm sleeve covering the trooper's blue shoulder pauldron from shoulder to elbow. */
function buildUpperSleeve(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.096, 0.104, 0.11, 12, KHAKI_TUNIC, { at: [0, -0.025, 0] });
  b.cyl(0.094, 0.074, 0.28, 12, KHAKI_TUNIC, { at: [0, -0.14, 0] });
  return m.group(b, m.nearby);
}

/** Clean pressed khaki forearm sleeve with dark officer cuff band & gold stripe. */
function buildSleeveTrim(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.072, 0.062, 0.25, 12, KHAKI_TUNIC, { at: [0, -0.10, 0] });
  b.cyl(0.066, 0.064, 0.036, 12, DARK_LAPEL, { at: [0, -0.185, 0] });
  b.cyl(0.068, 0.068, 0.012, 12, GOLD_BRIGHT, { at: [0, -0.164, 0] });
  return m.group(b, m.nearby);
}

/** Pressed dark-khaki officer breeches over the trooper's thigh. */
function buildTrouserThigh(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.116, 0.094, 0.44, 12, KHAKI_SHADE, { at: [0, -0.21, 0] });
  // Subtle dark trouser outseam stripe
  b.box(0.014, 0.42, 0.016, DARK_LAPEL, { at: [0, -0.21, 0.098] });
  return m.group(b, m.nearby);
}

/** Lower khaki trouser knee tucked into tall dark polished leather officer boot. */
function buildOfficerBootShin(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.092, 0.080, 0.17, 12, KHAKI_SHADE, { at: [0, -0.07, 0] });
  b.cyl(0.084, 0.070, 0.28, 12, DARK_LEATHER, { at: [0, -0.27, 0] });
  // Boot top strap + brass buckle
  b.cyl(0.088, 0.087, 0.022, 12, VISOR_BLACK, { at: [0, -0.145, 0] });
  b.box(0.026, 0.024, 0.014, BRASS, { at: [0, -0.145, 0.086] });
  return m.group(b, m.nearby);
}

/** Sleek rounded conical military bullhorn for the baked `ot_officer` SDF model (replaces floating cube). */
function buildConicalMegaphone(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.cyl(0.032, 0.030, 0.085, 14, MEGA_TRIM, { at: [0, 0, -0.055], rot: [Math.PI / 2, 0, 0] });
  b.glow(new THREE.SphereGeometry(0.007, 8, 6), 0xffaa33, 2.2, { at: [0, 0.018, -0.10] });
  b.cyl(0.072, 0.028, 0.145, 18, MEGA_BODY, { at: [0, 0, 0.055], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.076, 0.073, 0.018, 18, MEGA_TRIM, { at: [0, 0, 0.128], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.064, 0.064, 0.010, 16, MEGA_MOUTH, { at: [0, 0, 0.122], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.022, 0.014, 0.026, 12, MEGA_TRIM, { at: [0, 0, 0.126], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.013, 0.011, 0.075, 10, DARK_LEATHER, { at: [0, -0.056, -0.028], rot: [0.28, 0, 0] });
  const group = m.group(b, m.nearby);
  group.scale.setScalar(0.85);
  group.position.copy(MEGA_SLUNG_POS);
  group.rotation.copy(MEGA_SLUNG_ROT);
  return group;
}

/** Distinctive boxy/square military megaphone with bright inner horn baffle, grip, LED, and shoulder strap. */
function buildSquareMegaphone(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Rear square battery & driver housing
  b.box(0.095, 0.095, 0.12, MEGA_TRIM, { at: [0, 0, -0.08] });
  // Power indicator LED on rear housing
  b.glow(new THREE.BoxGeometry(0.018, 0.018, 0.010), 0xff8822, 2.5, { at: [0.032, 0.032, -0.142] });
  // Stepped square horn flare (distinctively rectangular/boxy — never a round cone)
  b.box(0.145, 0.135, 0.075, MEGA_BODY, { at: [0, 0, 0.01] });
  b.box(0.205, 0.185, 0.085, MEGA_BODY, { at: [0, 0, 0.082] });
  // Bold square lip rim framing the horn mouth
  b.box(0.23, 0.022, 0.032, MEGA_TRIM, { at: [0, 0.092, 0.126] });
  b.box(0.23, 0.022, 0.032, MEGA_TRIM, { at: [0, -0.092, 0.126] });
  b.box(0.022, 0.185, 0.032, MEGA_TRIM, { at: [0.104, 0, 0.126] });
  b.box(0.022, 0.185, 0.032, MEGA_TRIM, { at: [-0.104, 0, 0.126] });
  // High-contrast bright cream/pale-khaki inner baffle + acoustic center box (pops clearly at 9 m and 25 m)
  b.box(0.184, 0.162, 0.018, MEGA_MOUTH, { at: [0, 0, 0.118] });
  b.box(0.068, 0.056, 0.030, MEGA_TRIM, { at: [0, 0, 0.128] });
  b.box(0.155, 0.010, 0.014, MEGA_TRIM, { at: [0, 0.048, 0.130] });
  b.box(0.155, 0.010, 0.014, MEGA_TRIM, { at: [0, -0.048, 0.130] });
  // Pistol grip handle underneath
  b.box(0.032, 0.105, 0.046, MEGA_TRIM, { at: [0, -0.095, -0.035], rot: [0.22, 0, 0] });
  // Shoulder strap loop anchored to rear & top D-rings
  b.box(0.022, 0.28, 0.012, DARK_LEATHER, { at: [-0.045, 0.145, -0.045], rot: [0.18, 0, 0.38] });
  const group = m.group(b, m.nearby);
  group.position.copy(MEGA_SLUNG_POS);
  group.rotation.copy(MEGA_SLUNG_ROT);
  return group;
}

/** Regulation clipboard held in his off-hand (`B.handL`): dark wood board, bright white sheet, printed lines, red seal, clip. */
function buildClipboard(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  // Masonite/hardboard base
  b.box(0.24, 0.32, 0.014, BOARD_WOOD, { at: [0, 0, 0] });
  // Bright white regulation form sheet (both faces slightly raised so it reads from every angle)
  b.box(0.205, 0.268, 0.018, PAPER_WHITE, { at: [0, -0.012, 0.002] });
  // Printed header bar & regulation lines on the front face
  b.box(0.155, 0.014, 0.004, PAPER_INK, { at: [0, 0.088, 0.012] });
  for (let i = 0; i < 5; i++) {
    b.box(i === 4 ? 0.10 : 0.165, 0.007, 0.004, PAPER_INK, { at: [i === 4 ? -0.032 : 0, 0.056 - i * 0.028, 0.012] });
  }
  // Red official Theatre approval stamp
  b.box(0.048, 0.034, 0.005, STAMP_RED, { at: [0.048, -0.098, 0.012], rot: [0, 0, 0.18] });
  // Metallic silver spring clip at top
  b.box(0.095, 0.034, 0.024, CLIP_STEEL, { at: [0, 0.132, 0.008] });
  b.box(0.044, 0.022, 0.030, CLIP_STEEL, { at: [0, 0.148, 0.010] });
  const group = m.group(b, m.nearby);
  // Seated in left hand facing forward-outward so paper & clip are readable from front, 3/4 left, and side
  group.position.set(0.035, 0.055, 0.055);
  group.rotation.set(0.25, -0.52, -0.18);
  return group;
}

/** Sleek matte-black officer sidearm held one-handed in `B.handR` (replaces bulky SMG so chest tunic reads cleanly). */
function buildOfficerSidearm(m: ModelMaterials): THREE.Group {
  const b = new ModelBuilder();
  b.box(0.034, 0.048, 0.195, PISTOL_DARK, { at: [0, 0.068, 0.065] });
  b.box(0.030, 0.098, 0.048, PISTOL_GRIP, { at: [0, 0.012, -0.005], rot: [-0.22, 0, 0] });
  b.box(0.014, 0.016, 0.022, BRASS, { at: [0, 0.095, 0.145] });
  const group = m.group(b, m.nearby);
  group.position.set(0, 0.02, 0.03);
  return group;
}

/**
 * Dresses any trooper `Enemy` in the Morale Officer's clean pressed khaki uniform, peaked cap, clipboard, square megaphone,
 * and officer sidearm. Safe to call in both Kill House (Outpost) and Test Range (Lab). Restores pooled body state cleanly on release.
 */
export function dressMoraleOfficer(e: Enemy, ctx?: Ctx | null): DressedKit | null {
  swapEnemyArchetype(e, ctx, 'ot_officer', { clearPlates: true });
  const char = e.char as unknown as DressableChar | undefined;
  if (!char || !char.bones || !char.attachProp) return null;
  const existing = dressedKit.get(char);
  if (existing) return existing;

  // Baked SDF Morale Officer (`ot_officer`): uniform, Sam Browne belt, peaked cap, radio & pistol are sculpted in.
  // Mount only his dynamic clipboard (off-hand) and sleek conical megaphone (smoothly raised on barks).
  if (char.archetype === 'ot_officer') {
    const mats = materialsFor(ctx);
    const megaphone = buildConicalMegaphone(mats);
    const clipboard = buildClipboard(mats);
    clipboard.scale.setScalar(0.84);
    clipboard.position.set(0.028, 0.048, 0.045);
    char.attachProp(B.chest, megaphone, true);
    char.attachProp(B.handL, clipboard, true);
    const prevRelease = char.releaseHook ?? null;
    char.releaseHook = inst => {
      dressedKit.delete(inst);
      (inst as DressableChar).releaseHook = prevRelease;
      prevRelease?.(inst);
    };
    const kit: DressedKit = { megaphone, raiseBlend: 0 };
    dressedKit.set(char, kit);
    return kit;
  }

  // Hide baked trooper helmet & SMG (restored automatically in Character.reset() when pooled body is reused)
  if (char.props) {
    for (const p of char.props) {
      if (!p.untilReset && (p.bone === B.head || p.bone === B.handR)) {
        p.object.visible = false;
      }
    }
  }
  // Hide head & chest armor plate meshes so the peaked cap and pressed khaki tunic read cleanly without grey tactical plate clipping
  const hiddenPlates: THREE.Object3D[] = [];
  if (e.plates) {
    for (const plate of e.plates) {
      if ((plate.spec.bone === B.head || plate.spec.bone === B.chest) && plate.mesh) {
        if (plate.mesh.visible) hiddenPlates.push(plate.mesh);
        plate.mesh.visible = false;
      }
    }
  }

  const mats = materialsFor(ctx);
  const cap = buildPeakedCap(mats);
  const tunic = buildOfficerTunic(mats);
  const skirt = buildOfficerBeltSkirt(mats);
  const megaphone = buildSquareMegaphone(mats);
  const clipboard = buildClipboard(mats);
  const sidearm = buildOfficerSidearm(mats);
  const upperL = buildUpperSleeve(mats);
  const upperR = buildUpperSleeve(mats);
  const cuffL = buildSleeveTrim(mats);
  const cuffR = buildSleeveTrim(mats);
  const thighL = buildTrouserThigh(mats);
  const thighR = buildTrouserThigh(mats);
  const bootL = buildOfficerBootShin(mats);
  const bootR = buildOfficerBootShin(mats);

  char.attachProp(B.head, cap, true);
  char.attachProp(B.chest, tunic, true);
  char.attachProp(B.chest, megaphone, true);
  char.attachProp(B.hips, skirt, true);
  char.attachProp(B.handL, clipboard, true);
  char.attachProp(B.handR, sidearm, true);
  char.attachProp(B.upperArmL, upperL, true);
  char.attachProp(B.upperArmR, upperR, true);
  char.attachProp(B.foreArmL, cuffL, true);
  char.attachProp(B.foreArmR, cuffR, true);
  char.attachProp(B.thighL, thighL, true);
  char.attachProp(B.thighR, thighR, true);
  char.attachProp(B.shinL, bootL, true);
  char.attachProp(B.shinR, bootR, true);

  // Switch to one-handed pistol stance so left hand holds the clipboard naturally and the pressed chest reads cleanly.
  // Restore original stance/grip & hidden plate meshes on releaseHook so pooled troopers never inherit officer posture.
  const anim = char.anim as unknown as GrippingAnim | undefined;
  const changedStance = Boolean(anim?.setStance && anim?.setGrip);
  const prevGrip = changedStance ? (anim!.grip ?? null) : null;
  if (changedStance) {
    anim!.setStance!('pistol');
    anim!.setGrip!({
      socketPos: new THREE.Vector3(0, 0.02, 0.03),
      socketRot: new THREE.Quaternion(),
      foregrip: null,
    });
  }
  const prevRelease = char.releaseHook ?? null;
  char.releaseHook = inst => {
    dressedKit.delete(inst);
    for (const mesh of hiddenPlates) mesh.visible = true;
    if (changedStance) {
      anim!.setStance?.('rifle');
      anim!.setGrip?.(prevGrip as { socketPos: THREE.Vector3; socketRot: THREE.Quaternion; foregrip: THREE.Vector3 | null } | null);
    }
    (inst as DressableChar).releaseHook = prevRelease;
    prevRelease?.(inst);
  };

  const kit: DressedKit = { megaphone, raiseBlend: 0 };
  dressedKit.set(char, kit);
  return kit;
}

/** Smoothly raises or lowers the officer's square megaphone on his chest strap (0 = slung, 1 = raised to mouth). */
export function setMegaphoneRaise(char: CharacterInstance | undefined, raised: boolean, dt: number, now: number): void {
  if (!char) return;
  const kit = dressedKit.get(char);
  if (!kit) return;
  const target = raised ? 1 : 0;
  const step = dt > 0 ? Math.min(1, dt * 7.5) : 1;
  kit.raiseBlend = lerp(kit.raiseBlend, target, step);
  const t = kit.raiseBlend;
  const bob = t > 0.5 ? Math.sin(now * 9.5) * 0.008 * t : 0;
  const tilt = t > 0.5 ? Math.sin(now * 6.2) * 0.04 * t : 0;
  kit.megaphone.position.set(
    lerp(MEGA_SLUNG_POS.x, MEGA_RAISED_POS.x, t),
    lerp(MEGA_SLUNG_POS.y, MEGA_RAISED_POS.y, t) + bob,
    lerp(MEGA_SLUNG_POS.z, MEGA_RAISED_POS.z, t),
  );
  kit.megaphone.rotation.set(
    lerp(MEGA_SLUNG_ROT.x, MEGA_RAISED_ROT.x, t) + tilt,
    lerp(MEGA_SLUNG_ROT.y, MEGA_RAISED_ROT.y, t),
    lerp(MEGA_SLUNG_ROT.z, MEGA_RAISED_ROT.z, t),
  );
}

// ---------------------------------------------------------------------------------------------
// WebAudio bandpass/nasal megaphone filter (cleanly guarded in headless tests)
// ---------------------------------------------------------------------------------------------

export interface MegaphoneChain {
  input: GainNode;
  highpass: BiquadFilterNode;
  bandpass: BiquadFilterNode;
  shaper: WaveShaperNode;
  output: GainNode;
}

let sharedMegaCtx: AudioContext | null = null;
let sharedMegaCurve: Float32Array<ArrayBuffer> | null = null;

function megaphoneCurve(): Float32Array<ArrayBuffer> {
  if (sharedMegaCurve) return sharedMegaCurve;
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    // Asymmetric horn soft-clip for authentic tinny bullhorn compression
    curve[i] = Math.tanh(x * 3.6 + 0.12 * x * x);
  }
  sharedMegaCurve = curve;
  return curve;
}

/** Builds the WebAudio megaphone bandpass + horn-clipping filter chain. */
export function createMegaphoneFilter(ac: AudioContext): MegaphoneChain {
  const input = ac.createGain();
  const highpass = ac.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 520;
  highpass.Q.value = 1.1;

  const bandpass = ac.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.value = 1380;
  bandpass.Q.value = 2.6;

  const shaper = ac.createWaveShaper();
  shaper.curve = megaphoneCurve();
  shaper.oversample = '2x';

  const output = ac.createGain();
  output.gain.value = 0.22;

  input.connect(highpass);
  highpass.connect(bandpass);
  bandpass.connect(shaper);
  shaper.connect(output);
  return { input, highpass, bandpass, shaper, output };
}

/** Plays a brief, distance-attenuated nasal bullhorn key-up & feedback cue when an officer begins a regulation. */
export function playMegaphoneCue(distance: number): boolean {
  if (typeof AudioContext === 'undefined') return false;
  if (distance > 55) return false;
  try {
    if (!sharedMegaCtx) sharedMegaCtx = new AudioContext({ latencyHint: 'interactive' });
    const ac = sharedMegaCtx;
    if (ac.state === 'suspended') void ac.resume();
    const now = ac.currentTime;
    const chain = createMegaphoneFilter(ac);
    const level = clamp(1 - Math.max(0, distance - 8) / 47, 0.08, 1) * 0.18;
    chain.output.gain.setValueAtTime(level, now);
    chain.output.connect(ac.destination);

    // Brief megaphone mic key-up click + nasal horn resonance chirp (~140 ms)
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(1640, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.13);

    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.6, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(env);
    env.connect(chain.input);
    osc.start(now);
    osc.stop(now + 0.15);
    osc.onended = () => {
      try {
        osc.disconnect();
        env.disconnect();
        chain.input.disconnect();
        chain.highpass.disconnect();
        chain.bandpass.disconnect();
        chain.shaper.disconnect();
        chain.output.disconnect();
      } catch { /* ignore teardown race */ }
    };
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Runtime Morale Officer Manager (aura, collapse on death/capture, 8 s speeches, facts/events)
// ---------------------------------------------------------------------------------------------

export interface OfficerSpeech {
  officerUid: number;
  at: number;
  text: string;
}

interface OfficerRecord {
  soldier: Soldier;
  uid: number;
  speakerTag: string;
  /** Soldiers currently or recently inside his 14 m aura who are leaning on him. */
  leaners: Set<Soldier>;
  /** Next time he must read a regulation through his megaphone. */
  nextSpeakAt: number;
  /** While `now < speakingUntil`, he is mid-regulation (megaphone raised; hit/death cuts him off). */
  speakingUntil: number;
  spokeAt: number;
  speakingText: string;
  lineCursor: number;
  /** True while he is alive and upright/fighting (projecting his 14 m anti-break aura). */
  auraActive: boolean;
  /** True once `dead` or `captured` overtime:troop lifecycle event has been emitted. */
  finalized: boolean;
  /** An Elite Doctrine Preacher (outpost/elite/specialists.ts): he preaches in an Elite's voice and turns runners back. */
  elite: boolean;
  /** His aura's radius, squared. */
  reach2: number;
}

const AURA_R2 = AURA_RADIUS * AURA_RADIUS;
const PREACHER_R2 = SPECIAL.preacher.aura * SPECIAL.preacher.aura;
/** Seconds the sermon's flare and floor ring take. */
export const SERMON_SECONDS = 3.4;

/** What a Preacher's sermon does to the men round him, and shows. Bound by outpost/elite/specialists.ts. */
export type SermonHook = (preacher: Soldier) => void;

export class MoraleOfficerManager {
  private readonly officers = new Map<Soldier, OfficerRecord>();
  private officerUp = false;
  private speechCursor = 0;
  /** Recorded speeches for deterministic verification in tests. */
  readonly speeches: OfficerSpeech[] = [];
  /** Each Preacher sermon calls this once. */
  onSermon: SermonHook | null = null;

  constructor(private readonly o: Outpost) {
    activeManager = this;
  }

  /** Number of Morale Officers currently projecting an active anti-break aura. */
  get activeCount(): number {
    let n = 0;
    for (const rec of this.officers.values()) if (rec.auraActive) n++;
    return n;
  }

  /** True if `s` is enlisted as a Morale Officer. */
  isOfficer(s: Soldier): boolean {
    return this.officers.has(s);
  }

  /** Co-op host snapshot of living Morale Officers and whether their megaphone is currently raised. */
  snapshot(now: number): { uid: number; raised: boolean }[] {
    const out: { uid: number; raised: boolean }[] = [];
    for (const rec of this.officers.values()) {
      if (rec.finalized || !rec.soldier.e.alive || rec.soldier.e.uid !== rec.uid) continue;
      out.push({ uid: rec.uid, raised: now < rec.speakingUntil });
    }
    return out;
  }

  reset(): void {
    const wasUp = this.officerUp;
    this.officers.clear();
    this.officerUp = false;
    this.speeches.length = 0;
    if (wasUp) this.emitFact(false);
  }

  /** True if `s` is an Elite Doctrine Preacher with his aura up. */
  isPreacher(s: Soldier): boolean {
    return this.officers.get(s)?.elite === true;
  }

  /**
   * Enlists a soldier as a Morale Officer: dresses him, sets 900-credit bounty, activates 14 m aura and speech clock. An
   * Elite becomes a Doctrine Preacher: 16 m, sermons in his own voice, 200 more if he is ever lifted out.
   */
  enlist(s: Soldier): void {
    if (this.officers.has(s)) return;
    const elite = !!s.elite;
    s.bounty = elite ? SPECIAL.preacher.bounty : CAPTURE_BOUNTY;
    s.silent = false;
    if (elite) {
      dressSpecialist(this.o.w.ctx, s.e.char, 'preacher');
    } else {
      // Officers carry high personal composure, though they can still be isolated and forced to surrender for the 900-credit bounty.
      s.baseMorale = Math.max(s.baseMorale, 100);
      s.morale = Math.max(s.morale, s.baseMorale);
      dressMoraleOfficer(s.e, this.o.w.ctx);
    }

    const now = this.o.w.now;
    const rec: OfficerRecord = {
      soldier: s,
      uid: s.e.uid,
      speakerTag: elite ? `Preacher · ${s.squad.name}` : `Morale Officer · ${s.squad.name}`,
      leaners: new Set<Soldier>(),
      nextSpeakAt: now + (elite ? SPECIAL.preacher.firstSermon : FIRST_SPEECH_DELAY),
      speakingUntil: -1,
      spokeAt: -99,
      speakingText: '',
      lineCursor: this.speechCursor++ % MORALE_REGULATION_LINES.length,
      auraActive: true,
      finalized: false,
      elite,
      reach2: elite ? PREACHER_R2 : AURA_R2,
    };
    this.officers.set(s, rec);

    // Immediately register nearby comrades already inside his 14 m aura
    this.refreshLeanersFor(rec);
    this.emitTroop(rec.uid, 'arrived');
    this.syncOfficerUp();
  }

  /**
   * True while a living, fighting Morale Officer stands within 14 m of `s` (excluding `s` himself so an officer can still be
   * forced to surrender and captured for his 900-credit bounty). Records `s` as leaning on that officer.
   */
  isProtected(s: Soldier): boolean {
    if (this.officers.size === 0) return false;
    const pos = s.e.position;
    let protectedByAny = false;
    for (const rec of this.officers.values()) {
      if (!rec.auraActive) continue;
      const off = rec.soldier;
      if (off === s || !off.e.alive || !off.fighting || off.surrendered || off.cuffed) continue;
      if (off.e.position.distanceToSquared(pos) <= rec.reach2) {
        rec.leaners.add(s);
        protectedByAny = true;
      }
    }
    return protectedByAny;
  }

  /** Computes `s`'s effective morale state accounting for any living Morale Officer within 14 m. */
  moraleStateOf(s: Soldier, dread: number): ReturnType<typeof moraleState> {
    if (this.officers.size === 0) return moraleState(s.morale, dread);
    return effectiveMoraleState(s.morale, dread, this.isProtected(s));
  }

  /** Per-frame update: refreshes aura leaners, drives <= 8 s megaphone regulation speeches, and animates megaphone raise. */
  update(dt: number, now: number): void {
    if (this.officers.size === 0) return;
    for (const [s, rec] of this.officers) {
      if (!rec.auraActive) {
        // An Elite's Corpsman can put him back on his feet: he takes up where he left off.
        if (rec.elite && !rec.finalized && s.e.alive && s.e.uid === rec.uid && s.fighting && !s.surrendered) {
          rec.auraActive = true;
          rec.nextSpeakAt = now + 1;
          this.syncOfficerUp();
        } else {
          this.show(rec, false, dt, now);
          continue;
        }
      }
      // If the officer died or stopped fighting without our explicit hook firing yet, collapse his aura immediately.
      if (!s.e.alive || !s.fighting || s.surrendered || s.cuffed) {
        this.collapseAura(rec, now, !s.e.alive ? 'dead' : null);
        this.show(rec, false, dt, now);
        continue;
      }

      this.refreshLeanersFor(rec);

      // Megaphone speech cadence: strictly <= SPEAKS_EVERY (8 s)
      if (now >= rec.nextSpeakAt) {
        if (rec.elite) this.sermon(rec, now);
        else this.speakRegulation(rec, now);
      }

      this.show(rec, now < rec.speakingUntil, dt, now);
    }
  }

  /** The megaphone up (the officer), or the vox and horns flaring (the Preacher). */
  private show(rec: OfficerRecord, speaking: boolean, dt: number, now: number): void {
    const e = rec.soldier.e;
    if (!rec.elite) {
      setMegaphoneRaise(e.char, speaking, dt, now);
      return;
    }
    const kit = specialistKitOf(e.char);
    if (kit) setSpecialistGlow(kit, !e.alive || e.uid !== rec.uid ? 0 : speaking ? 2.1 + Math.sin(now * 17) * 0.9 : 1);
  }

  /** The Preacher's turn: his voice, and whatever the faction does about it (specialists.ts: the ring, the rally). */
  private sermon(rec: OfficerRecord, now: number): void {
    const s = rec.soldier;
    rec.spokeAt = now;
    rec.speakingUntil = now + SERMON_SECONDS;
    rec.nextSpeakAt = now + SPECIAL.preacher.sermonEvery;
    rec.speakingText = 'sermon';
    this.speeches.push({ officerUid: rec.uid, at: now, text: 'sermon' });
    this.onSermon?.(s);
  }

  /** Called when a soldier is killed. If he was a Morale Officer, collapses every leaner to shaken or worse immediately. */
  onKilled(s: Soldier, now: number): void {
    const rec = this.officers.get(s);
    if (!rec) return;
    this.cutMidRegulation(rec, now);
    this.collapseAura(rec, now, 'dead');
    this.officers.delete(s);
    // A Preacher's own lights go out with him.
    const kit = rec.elite ? specialistKitOf(s.e.char) : null;
    if (kit) setSpecialistGlow(kit, 0);
  }

  /** Called when a soldier is hit: if a Morale Officer is hurt heavily mid-regulation, cut off his megaphone line. */
  onHit(s: Soldier, dealt: number, now: number): void {
    const rec = this.officers.get(s);
    if (!rec || !rec.auraActive) return;
    if (now < rec.speakingUntil && dealt >= s.e.maxHealth * 0.25) {
      this.cutMidRegulation(rec, now);
    }
  }

  /** Called when a soldier surrenders: a kneeling officer can no longer project his aura; leaners collapse immediately. */
  onSurrender(s: Soldier, now: number): void {
    const rec = this.officers.get(s);
    if (!rec) return;
    this.cutMidRegulation(rec, now);
    this.collapseAura(rec, now, null);
  }

  /** Called when a cuffed prisoner is secured by the capture drone (pays 900 credits and emits captured event). */
  onCaptured(s: Soldier, now: number): void {
    const rec = this.officers.get(s);
    if (!rec) return;
    this.cutMidRegulation(rec, now);
    this.collapseAura(rec, now, 'captured');
    this.officers.delete(s);
  }

  /** Called when a soldier is removed/pooled without death or capture. */
  onRelease(s: Soldier, now: number): void {
    const rec = this.officers.get(s);
    if (!rec) return;
    this.collapseAura(rec, now, null);
    this.officers.delete(s);
  }

  private refreshLeanersFor(rec: OfficerRecord): void {
    const off = rec.soldier;
    const pos = off.e.position;
    // Track everyone currently inside 14 m of this officer
    for (let i = 0; i < this.o.soldiers.length; i++) {
      const m = this.o.soldiers[i]!;
      // An Elite leans on nobody (he has no nerve to lose), so a death shakes none of them.
      if (m === off || !!m.elite || !m.e.alive || !m.fighting) {
        rec.leaners.delete(m);
        continue;
      }
      if (m.e.position.distanceToSquared(pos) <= rec.reach2) {
        rec.leaners.add(m);
      } else {
        rec.leaners.delete(m);
      }
    }
  }

  private speakRegulation(rec: OfficerRecord, now: number): void {
    const s = rec.soldier;
    const text = MORALE_REGULATION_LINES[rec.lineCursor % MORALE_REGULATION_LINES.length]!;
    rec.lineCursor = (rec.lineCursor + 1) % MORALE_REGULATION_LINES.length;
    const duration = clamp(airtime(text), 2.0, 5.2);
    rec.spokeAt = now;
    rec.speakingUntil = now + duration;
    rec.speakingText = text;
    // Schedule next speech strictly within SPEAKS_EVERY (8 s)
    const gap = MIN_SPEECH_GAP + Math.random() * (MAX_SPEECH_GAP - MIN_SPEECH_GAP);
    rec.nextSpeakAt = now + Math.min(SPEAKS_EVERY, gap);

    this.speeches.push({ officerUid: rec.uid, at: now, text });
    this.o.comms.relay(text, s, rec.speakerTag, null, false);

    const dist = this.o.playerDistance(s.e.position);
    playMegaphoneCue(dist);
  }

  private cutMidRegulation(rec: OfficerRecord, now: number): void {
    // A Preacher's line goes through the radio, which cuts a dying man off by itself.
    if (rec.elite) {
      rec.speakingUntil = -1;
      return;
    }
    if (now >= rec.speakingUntil || !rec.speakingText) return;
    const elapsed = Math.max(0.05, now - rec.spokeAt);
    const total = Math.max(0.2, rec.speakingUntil - rec.spokeAt);
    const ratio = clamp(elapsed / total, 0.15, 0.85);
    const cutAt = Math.max(4, Math.floor(rec.speakingText.length * ratio));
    rec.speakingUntil = -1;
    this.o.w.ctx.events.emit('comms:cut', {
      enemy: rec.soldier.e,
      speaker: rec.speakerTag,
      at: cutAt,
      radio: false,
    });
  }

  private collapseAura(rec: OfficerRecord, now: number, outcome: 'dead' | 'captured' | null): void {
    const wasActive = rec.auraActive;
    if (wasActive) {
      // Snapshot everyone inside 14 m right now in addition to recorded leaners
      const off = rec.soldier;
      const pos = off.e.position;
      for (let i = 0; i < this.o.soldiers.length; i++) {
        const m = this.o.soldiers[i]!;
        if (m !== off && !m.elite && m.e.alive && m.fighting && m.e.position.distanceToSquared(pos) <= rec.reach2) {
          rec.leaners.add(m);
        }
      }
      rec.auraActive = false;
      this.syncOfficerUp();

      const dread = this.o.dread.value;
      for (const m of rec.leaners) {
        if (!m.e.alive || !m.fighting) continue;
        // Another living Morale Officer within 14 m still holds them together
        if (this.isProtected(m)) continue;
        m.morale = officerCollapseMorale(m.morale, dread);
        m.scaredAt = now;
        m.state = moraleState(m.morale, dread);
        if (m.state === 'broken') {
          const fate = this.o.captives.fateOf(m, now);
          this.o.collapse(m, fate);
        }
      }
      rec.leaners.clear();
    }

    if (outcome && !rec.finalized) {
      rec.finalized = true;
      this.emitTroop(rec.uid, outcome);
    }
  }

  private syncOfficerUp(): void {
    const up = this.activeCount > 0;
    if (up === this.officerUp) return;
    this.officerUp = up;
    this.emitFact(up);
  }

  private emitFact(on: boolean): void {
    (this.o.w.ctx.events as unknown as { emit(t: string, p: unknown): void }).emit('overtime:fact', {
      fact: 'officerUp',
      on,
    });
  }

  private emitTroop(id: number, state: 'arrived' | 'dead' | 'captured'): void {
    (this.o.w.ctx.events as unknown as { emit(t: string, p: unknown): void }).emit('overtime:troop', {
      troop: 'moraleOfficer',
      id,
      state,
    });
  }
}

let activeManager: MoraleOfficerManager | null = null;

/** Binds the active MoraleOfficerManager (used automatically by Outpost and exposed for unit tests). */
export function bindMoraleOfficerManager(manager: MoraleOfficerManager | null): void {
  activeManager = manager;
}

/** Ensures the Morale Officer builder is registered with Overtime's troop ledger (`id: 'moraleOfficer'`). */
export function registerMoraleOfficer(): void {
  registerTroop({
    id: 'moraleOfficer',
    enlist(s: Soldier) {
      activeManager?.enlist(s);
    },
  });
}

registerMoraleOfficer();
