/**
 * Endless Humans: Overtime — Stage 5A: Air Liaison (`TROOPS.airLiaison`).
 *
 * Built on the `trooper` body (seats from round 12+, 1/squad, 1 alive / 2 from round 20, never rounds 1–10):
 *  - Tactical back radio pack with a tall `2.0 m` whip aerial (`aerial: 2`) and a small high-vis signal pennant
 *    near the crown so he reads unmistakably at 25 m in Kill House light.
 *  - Twin-lens laser target designator held to his right eye projecting a crisp red designator beam whenever he is
 *    actively marking a player (or posed in preview/Test Range).
 *  - Stays back at standoff range with line of sight rather than rushing into CQB (no edits to `squad.ts`,
 *    `planner.ts`, or `cover.ts`).
 *  - Sets chatter fact `observerUp` while alive; emits `overtime:troop` (`arrived` / `dead` / `captured`).
 *  - While alive and holding line of sight on the player, Overtime strikes land accurately on the player's
 *    position. When dead (or no live Liaison can see the player), strikes fall on last-seen with `>= 12 m`
 *    spread and every third strike is cancelled (`strikes.ts`).
 */
import * as THREE from 'three';
import { HumanoidBone as B, humanoidRig } from '../../../../characters/rig';
import { CG, type CharacterInstance, type Ctx, type PhysicsSystem } from '../../../../core/contracts';
import type { KillEvent } from '../../../../core/gameplay';
import { panel, shell } from '../plating';
import { ModelBuilder } from '../../../../progression/modelkit';
import type { Behaviour } from '../../../brain';
import type { Enemy } from '../../../Enemy';
import { SOLDIER_BEHAVIOURS } from '../../behaviours';
import type { RoleDef } from '../../doctrine';
import type { Outpost } from '../../index';
import { soldierOf, terrified, type Soldier } from '../../soldier';
import { TROOPS } from '../plan';
import { registerTroop } from '../troops';
import { dressSpecialist, setSpecialistGlow, specialistKitOf, type SpecialistKit } from '../../../../characters/elite/specialistKit';
import { SPECIAL } from '../../elite/specialistPlan';
import { canOpticSee } from './optic';

// ---------------------------------------------------------------------------------------------------------------------------
// Spec constants (sourced directly from TROOPS.airLiaison in plan.ts)
// ---------------------------------------------------------------------------------------------------------------------------

export const AIR_LIAISON_SHEET = TROOPS.airLiaison;
/** Required whip aerial height in metres (`TROOPS.airLiaison.numbers.aerial === 2`). */
export const AIR_LIAISON_AERIAL_HEIGHT = AIR_LIAISON_SHEET.numbers.aerial;
/** Maximum range (m) at which an Air Liaison can lase/spot a player for accurate strikes. */
export const AIR_LIAISON_SIGHT_RANGE = 80;
/** Preferred standoff distance band (m): stays back with line of sight instead of rushing into CQB. */
export const AIR_LIAISON_STANDOFF_MIN = 18;
export const AIR_LIAISON_STANDOFF_IDEAL = 28;
export const AIR_LIAISON_STANDOFF_MAX = 42;
/** Eye height offset (m) above feet when sampling line of sight headlessly. */
const EYE_HEIGHT = 1.62;
/** Duration (s) after a Liaison starts a strike countdown during which killing him cuts off his radio call. */
const CALLOUT_CUT_WINDOW = 3.2;

/** Role tuning: rifleman stats ("men stay men"), high discipline, holds standoff range to keep eyes on target. */
export const AIR_LIAISON_ROLE: RoleDef = {
  near: AIR_LIAISON_STANDOFF_MIN,
  far: AIR_LIAISON_STANDOFF_MAX,
  mag: 30,
  mags: 5,
  reload: 2.2,
  morale: 110,
  firesOnTheMove: false,
  base: true,
  twoHanded: true,
  sidearm: true,
};

// ---------------------------------------------------------------------------------------------------------------------------
// Visual kit palette & geometry (back radio pack, 2.0 m whip aerial + pennant, eye-mounted designator + red beam)
// ---------------------------------------------------------------------------------------------------------------------------

const PACK_OLIVE = 0x3b4731;
const PACK_DARK = 0x252c22;
const PACK_TRIM = 0x4b535a;
const STRAP_DARK = 0x1b2026;
const WHIP_STEEL = 0x2b3138;
const WHIP_TIP_STEEL = 0x434b54;
const PENNANT_RED = 0xd93a1e;
const PENNANT_STRIPE = 0xe8e2d2;
const PENNANT_SLEEVE = 0x1f242a;
const DESIG_BODY = 0x2a3036;
const DESIG_SHROUD = 0x3b4731;
const DESIG_LENS = 0x101419;
const DESIG_EMITTER = 0xff2416;
const LED_AMBER = 0xffaa33;
const LED_GREEN = 0x38d96b;
const BEAM_RED = 0xff2214;

/** Local coordinates of the whip aerial mount on `B.chest` (chest bone sits at ~1.25 m world Y). */
const WHIP_BASE_X = 0.115;
const WHIP_BASE_Y = 0.22;
const WHIP_BASE_Z = -0.235;
/** Local coordinates of the twin-lens designator emitter aperture on `B.head`. */
const DESIG_X = -0.056;
const DESIG_Y = 0.088;
const DESIG_Z = 0.142;
const DESIG_MUZZLE_Z = DESIG_Z + 0.125;

export interface AirLiaisonParts {
  /** The Elite Strike Director's: the ring on the floor round whoever he has locked. */
  lockRing?: THREE.Mesh;
  packGroup: THREE.Group;
  aerialGroup: THREE.Group;
  pennantGroup: THREE.Group;
  designatorGroup: THREE.Group;
  emitterAnchor: THREE.Object3D;
  beamGroup: THREE.Group;
  beamShaft: THREE.Mesh;
  beamDot: THREE.Mesh;
}

export interface AirLiaisonGeometryReport {
  aerialHeight: number;
  aerialTopWorldY: number;
  pennantHeight: number;
  pennantLength: number;
  hasDesignator: boolean;
  hasRadioPack: boolean;
  plainTrooperHeight: number;
}

interface AirLiaisonMaterials {
  matte: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
  beam: THREE.MeshBasicMaterial;
  dot: THREE.MeshBasicMaterial;
}

const matCache = new WeakMap<object, AirLiaisonMaterials>();

function getMaterials(ctx?: Ctx): AirLiaisonMaterials {
  if (ctx?.render?.materials) {
    const cached = matCache.get(ctx.render.materials);
    if (cached) return cached;
    const mats: AirLiaisonMaterials = {
      matte: ctx.render.materials.patch(
        new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.12, roughness: 0.84 }),
      ),
      metal: ctx.render.materials.patch(
        new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.58, roughness: 0.42 }),
      ),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }),
      beam: new THREE.MeshBasicMaterial({
        color: BEAM_RED,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        side: THREE.DoubleSide,
      }),
      dot: new THREE.MeshBasicMaterial({
        color: 0xff4028,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    };
    matCache.set(ctx.render.materials, mats);
    return mats;
  }
  return {
    matte: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.12, roughness: 0.84 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.58, roughness: 0.42 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }),
    beam: new THREE.MeshBasicMaterial({ color: BEAM_RED, transparent: true, opacity: 0.78, depthWrite: false, toneMapped: false }),
    dot: new THREE.MeshBasicMaterial({ color: 0xff4028, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }),
  };
}

function buildGroup(b: ModelBuilder, solidMat: THREE.Material, glowMat: THREE.Material, name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const solid = b.solidGeometry();
  if (solid) {
    const m = new THREE.Mesh(solid, solidMat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  const glow = b.glowGeometry();
  if (glow) {
    const m = new THREE.Mesh(glow, glowMat);
    m.castShadow = false;
    m.receiveShadow = false;
    g.add(m);
  }
  return g;
}

/**
 * Builds the Air Liaison's modular gear in bone-local coordinates:
 *  - `packGroup` (`B.chest`): rugged military field radio pack, handset, harness straps, telemetry dials.
 *  - `aerialGroup` (`B.chest`): tall `2.0 m` whip aerial (`aerial: 2`) rising cleanly above the pack.
 *  - `pennantGroup` (`B.chest`): crisp high-vis red-ochre/white tactical signal pennant near the whip crown.
 *  - `designatorGroup` (`B.head`): twin-lens laser target designator held to his right eye + headset boom mic.
 *  - `beamGroup`: world/head-space crisp red laser beam shaft + target dot (toggled on when marking).
 */
export function buildAirLiaisonParts(ctx?: Ctx): AirLiaisonParts {
  const mats = getMaterials(ctx);

  // 1. Back field radio pack + shoulder webbing + handset on B.chest
  const packB = new ModelBuilder();
  // Cast radio case with chamfered corners, shock rails and rear cooling fins.
  panel(packB, [[-.17,-.094],[-.17,.234],[-.119,.28],[.119,.28],[.17,.234],[.17,-.094],[.14,-.13],[-.14,-.13]],
    .16,.008,PACK_OLIVE,{at:[0,0,-.29]});
  shell(packB,[[-.155,.135,.082,-.215],[-.135,.19,.099,-.215],[-.045,.19,.099,-.215],[-.028,.17,.092,-.215]],PACK_DARK,{},10);
  for (const sign of [-1,1]) {
    packB.cyl(.025,.022,.347,8,PACK_TRIM,{at:[sign*.154,.086,-.285]});
    packB.cyl(.026,.026,.062,8,PENNANT_STRIPE,{at:[sign*.154,.173,-.285]});
  }
  for (let i=0;i<6;i++) packB.cyl(.009,.009,.21,6,PACK_DARK,{at:[0,.012+i*.026,-.30],rot:[0,0,Math.PI/2]});
  // Frequency dial panel & knurled tuning knobs on top plate
  packB.box(0.18, 0.04, 0.12, PACK_DARK, { at: [-0.04, 0.315, -0.21] });
  packB.cyl(0.018, 0.018, 0.035, 8, PACK_TRIM, { at: [-0.10, 0.33, -0.19] });
  packB.cyl(0.018, 0.018, 0.035, 8, PACK_TRIM, { at: [-0.04, 0.33, -0.19] });
  // Subtle status LEDs on rear radio face
  packB.glow(new THREE.BoxGeometry(0.055, 0.022, 0.012), LED_GREEN, 2.2, { at: [-0.08, 0.20, -0.305] });
  packB.glow(new THREE.BoxGeometry(0.032, 0.022, 0.012), LED_AMBER, 2.2, { at: [-0.01, 0.20, -0.305] });
  // Shoulder harness straps wrapping over chest and shoulders
  for (const s of [-1, 1] as const) {
    packB.box(0.052, 0.38, 0.34, STRAP_DARK, { at: [s * 0.13, 0.09, -0.01] });
  }
  packB.box(0.38, 0.045, 0.32, STRAP_DARK, { at: [0, 0.04, -0.01] });
  // Handset clipped to left shoulder strap
  packB.box(0.045, 0.15, 0.042, PACK_DARK, { at: [0.145, 0.16, 0.155], rot: [0.1, 0, -0.18] });
  // Heavy base coil mount for the 2 m whip aerial on the right top corner of the radio
  packB.cyl(0.032, 0.038, 0.08, 10, PACK_TRIM, { at: [WHIP_BASE_X, WHIP_BASE_Y + 0.04, WHIP_BASE_Z] });
  const packGroup = buildGroup(packB, mats.matte, mats.glow, 'liaison_radio_pack');

  // 2. Tall 2.0 m whip aerial (exact 2.00 m vertical span from WHIP_BASE_Y to WHIP_BASE_Y + 2.00)
  // Thick enough (18 mm base tapering to 9 mm crown) to silhouette cleanly at 25 m without sub-pixel vanishing.
  const aerialB = new ModelBuilder();
  const h1 = 0.72;
  const h2 = 0.72;
  const h3 = AIR_LIAISON_AERIAL_HEIGHT - h1 - h2; // 0.56 m -> total = 2.00 m exact
  // Lower stiff fiberglass section
  aerialB.cyl(0.014, 0.018, h1, 8, WHIP_STEEL, {
    at: [WHIP_BASE_X, WHIP_BASE_Y + h1 * 0.5, WHIP_BASE_Z],
  });
  // Mid section coupling collar + tapered whip
  aerialB.cyl(0.020, 0.020, 0.045, 8, PACK_TRIM, {
    at: [WHIP_BASE_X, WHIP_BASE_Y + h1, WHIP_BASE_Z],
  });
  aerialB.cyl(0.011, 0.014, h2, 8, WHIP_STEEL, {
    at: [WHIP_BASE_X + 0.008, WHIP_BASE_Y + h1 + h2 * 0.5, WHIP_BASE_Z - 0.012],
    rot: [-0.02, 0, -0.012],
  });
  // Upper flexible whip section reaching exactly WHIP_BASE_Y + 2.00
  const tipX = WHIP_BASE_X + 0.022;
  const tipZ = WHIP_BASE_Z - 0.034;
  const tipY = WHIP_BASE_Y + AIR_LIAISON_AERIAL_HEIGHT;
  aerialB.cyl(0.0085, 0.011, h3, 8, WHIP_TIP_STEEL, {
    at: [WHIP_BASE_X + 0.016, WHIP_BASE_Y + h1 + h2 + h3 * 0.5, WHIP_BASE_Z - 0.024],
    rot: [-0.03, 0, -0.018],
  });
  // Crisp red aircraft-obstruction / observer crown tip bead right at the 2.0 m top
  aerialB.glow(new THREE.SphereGeometry(0.030, 8, 6), DESIG_EMITTER, 3.6, {
    at: [tipX, tipY, tipZ],
  });
  const aerialGroup = buildGroup(aerialB, mats.metal, mats.glow, 'liaison_whip_aerial');

  // 3. Small visible signal pennant near the crown of the 2.0 m whip (readable at 25 m!)
  const pennantB = new ModelBuilder();
  const penY = tipY - 0.14;
  // Dark sleeve clamped round the whip
  pennantB.cyl(0.016, 0.016, 0.16, 8, PENNANT_SLEEVE, { at: [tipX, penY, tipZ] });
  // Tapered triangular field pennant streaming back-right (~0.30 m long, 0.15 m hoist)
  const flag = { at: [tipX, penY, tipZ], rot: [0,1.35,0] } as const;
  panel(pennantB, [[0,.078],[.315,.012],[0,-.078]],.006,.001,PENNANT_RED,flag);
  panel(pennantB, [[.074,.063],[.129,.051],[.129,-.042],[.074,-.057]],.01,.001,PENNANT_STRIPE,
    {at:[tipX-.002,penY,tipZ], rot: [0,1.35,0]});
  const pennantGroup = buildGroup(pennantB, mats.matte, mats.glow, 'liaison_pennant');

  // 4. Twin-lens laser target designator held to his right eye + comms headset on B.head
  const desigB = new ModelBuilder();
  // Joined monocular pods, scalloped brow and captive rings. Retain the beam anchor.
  for (const sign of [-1,1]) {
    const x = DESIG_X + sign*.032;
    const y = DESIG_Y + (sign > 0 ? .006 : -.004);
    desigB.cyl(.04,.055,.157,10,DESIG_BODY,{at:[x,y,DESIG_Z+.009],rot:[Math.PI/2,0,0]});
    for (let i=0;i<3;i++) desigB.cyl(.044,.046,.011,12,i===1 ? PACK_TRIM : DESIG_SHROUD,
      {at:[x,y,DESIG_Z+.05+i*.019],rot:[Math.PI/2,0,0]});
  }
  panel(desigB,[[-.091,.003],[-.069,.052],[.05,.063],[.079,.04],[.057,.036],[-.055,.033],[-.078,-.005]],
    .128,.003,DESIG_SHROUD,{at:[DESIG_X,DESIG_Y,DESIG_Z-.068]});
  desigB.cyl(.038,.038,.06,10,STRAP_DARK,{at:[-.127,.083,.087],rot:[0,0,Math.PI/2]});
  desigB.cyl(.022,.022,.065,10,PACK_TRIM,{at:[-.13,.083,.087],rot:[0,0,Math.PI/2]});
  // Rubber eye-cup pressing cleanly back toward the brow
  desigB.cyl(0.032, 0.038, 0.055, 10, STRAP_DARK, {
    at: [DESIG_X + 0.006, DESIG_Y, DESIG_Z - 0.11],
    rot: [Math.PI / 2, 0, 0],
  });
  // Dual front optical barrels (observation optic + laser emitter lens)
  desigB.cyl(0.028, 0.032, 0.05, 10, PACK_TRIM, {
    at: [DESIG_X + 0.032, DESIG_Y + 0.006, DESIG_Z + 0.11],
    rot: [Math.PI / 2, 0, 0],
  });
  desigB.cyl(0.022, 0.022, 0.015, 10, DESIG_LENS, {
    at: [DESIG_X + 0.032, DESIG_Y + 0.006, DESIG_Z + 0.132],
    rot: [Math.PI / 2, 0, 0],
  });
  desigB.cyl(0.026, 0.030, 0.055, 10, PACK_TRIM, {
    at: [DESIG_X - 0.032, DESIG_Y - 0.004, DESIG_Z + 0.112],
    rot: [Math.PI / 2, 0, 0],
  });
  // Glowing red laser aperture at the emitter tip
  desigB.glow(new THREE.SphereGeometry(0.022, 8, 6), DESIG_EMITTER, 5.2, {
    at: [DESIG_X - 0.032, DESIG_Y - 0.004, DESIG_Z + 0.138],
  });
  // Tactical radio headset ear cup & boom microphone on left side of head
  desigB.cyl(0.048, 0.048, 0.032, 10, STRAP_DARK, {
    at: [0.112, 0.072, 0.004],
    rot: [0, 0, Math.PI / 2],
  });
  desigB.box(0.012, 0.012, 0.11, WHIP_STEEL, {
    at: [0.088, 0.028, 0.072],
    rot: [0.18, -0.42, 0],
  });
  const designatorGroup = buildGroup(desigB, mats.metal, mats.glow, 'liaison_designator');

  // Exact world-space emitter anchor child of designatorGroup
  const emitterAnchor = new THREE.Object3D();
  emitterAnchor.name = 'liaison_emitter';
  emitterAnchor.position.set(DESIG_X - 0.032, DESIG_Y - 0.004, DESIG_MUZZLE_Z + 0.016);
  designatorGroup.add(emitterAnchor);

  // 5. Crisp red laser designator beam (unit cylinder along +Z, scaled to exact ray length)
  const beamGroup = new THREE.Group();
  beamGroup.name = 'liaison_designator_beam';
  const shaftGeo = new THREE.CylinderGeometry(0.011, 0.016, 1, 8, 1, true);
  shaftGeo.rotateX(Math.PI / 2);
  shaftGeo.translate(0, 0, 0.5);
  const beamShaft = new THREE.Mesh(shaftGeo, mats.beam);
  beamShaft.frustumCulled = false;
  beamShaft.renderOrder = 16;
  beamGroup.add(beamShaft);

  const dotGeo = new THREE.SphereGeometry(0.065, 8, 6);
  const beamDot = new THREE.Mesh(dotGeo, mats.dot);
  beamDot.frustumCulled = false;
  beamDot.renderOrder = 17;
  beamGroup.add(beamDot);
  beamGroup.visible = false;

  return {
    packGroup,
    aerialGroup,
    pennantGroup,
    designatorGroup,
    emitterAnchor,
    beamGroup,
    beamShaft,
    beamDot,
  };
}

/**
 * Pure geometry audit helper: measures the exact whip aerial vertical span, crown height, pennant dimensions,
 * and confirms designator + radio pack presence on the standard humanoid rig.
 */
export function measureAirLiaisonGeometry(): AirLiaisonGeometryReport {
  const rig = humanoidRig('trooper');
  const parts = buildAirLiaisonParts();

  let chestY = 0;
  for (let idx: number = B.chest; idx >= 0; idx = rig.bones[idx]?.parent ?? -1) {
    chestY += rig.bones[idx]?.offset[1] ?? 0;
  }
  const aerialBox = new THREE.Box3().setFromObject(parts.aerialGroup);
  const pennantBox = new THREE.Box3().setFromObject(parts.pennantGroup);
  const desigBox = new THREE.Box3().setFromObject(parts.designatorGroup);
  const packBox = new THREE.Box3().setFromObject(parts.packGroup);

  const aerialHeight = Math.max(0, aerialBox.max.y - aerialBox.min.y);
  const aerialTopWorldY = chestY + aerialBox.max.y;
  const pennantHeight = Math.max(0, pennantBox.max.y - pennantBox.min.y);
  const pennantLength = Math.max(0, pennantBox.max.z - pennantBox.min.z);

  return {
    aerialHeight,
    aerialTopWorldY,
    pennantHeight,
    pennantLength,
    hasDesignator: !desigBox.isEmpty(),
    hasRadioPack: !packBox.isEmpty(),
    plainTrooperHeight: rig.height,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Character dressing & beam projection helpers
// ---------------------------------------------------------------------------------------------------------------------------

const dressedByChar = new WeakMap<CharacterInstance, AirLiaisonParts>();

export interface DressAirLiaisonOptions {
  /** If > 0, attaches and displays a forward preview laser beam of this length (m) straight from the designator. */
  previewBeamLength?: number;
}

/**
 * Fits the Air Liaison's back radio pack, `2.0 m` whip aerial + pennant, and eye-mounted designator onto `char`.
 * Attached with `untilReset = true` so props stay on the corpse and clean up automatically when pooled.
 */
export function dressAirLiaisonChar(char: CharacterInstance | null | undefined, ctx?: Ctx, opts?: DressAirLiaisonOptions): AirLiaisonParts {
  if (char) {
    const existing = dressedByChar.get(char);
    if (existing) {
      if (opts?.previewBeamLength && opts.previewBeamLength > 0) {
        attachPreviewBeam(existing, opts.previewBeamLength);
      }
      return existing;
    }
  }

  const parts = buildAirLiaisonParts(ctx);
  if (char) {
    if (typeof char.attachProp === 'function') {
      char.attachProp(B.chest, parts.packGroup, true);
      char.attachProp(B.chest, parts.aerialGroup, true);
      char.attachProp(B.chest, parts.pennantGroup, true);
      char.attachProp(B.head, parts.designatorGroup, true);
    } else if (char.bones) {
      char.bones[B.chest]?.add(parts.packGroup, parts.aerialGroup, parts.pennantGroup);
      char.bones[B.head]?.add(parts.designatorGroup);
    }
    dressedByChar.set(char, parts);
    const mc = char as CharacterInstance & { reset?: () => void; __liaisonResetHooked?: boolean };
    if (!mc.__liaisonResetHooked && typeof mc.reset === 'function') {
      mc.__liaisonResetHooked = true;
      const baseReset = mc.reset.bind(mc);
      mc.reset = () => {
        const prev = dressedByChar.get(char);
        if (prev) {
          disposeWorldBeam(prev);
          dressedByChar.delete(char);
        }
        baseReset();
      };
    }
  }

  if (opts?.previewBeamLength && opts.previewBeamLength > 0) {
    attachPreviewBeam(parts, opts.previewBeamLength);
  } else if (ctx?.render?.scene) {
    ctx.render.scene.add(parts.beamGroup);
  }

  return parts;
}

function attachPreviewBeam(parts: AirLiaisonParts, length: number): void {
  parts.beamGroup.removeFromParent();
  parts.emitterAnchor.add(parts.beamGroup);
  parts.beamGroup.position.set(0, 0, 0);
  parts.beamGroup.rotation.set(0, 0, 0);
  parts.beamShaft.scale.set(1, 1, length);
  parts.beamDot.position.set(0, 0, length);
  parts.beamGroup.visible = true;
}

const _beamFrom = new THREE.Vector3();
const _beamDir = new THREE.Vector3();
const _beamEnd = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayTarget = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _standoffGoal = new THREE.Vector3();

function aimWorldBeam(parts: AirLiaisonParts, from: THREE.Vector3, to: THREE.Vector3, ctx?: Ctx): void {
  if (ctx?.render?.scene && parts.beamGroup.parent !== ctx.render.scene) {
    parts.beamGroup.removeFromParent();
    ctx.render.scene.add(parts.beamGroup);
  }
  _beamDir.subVectors(to, from);
  const len = _beamDir.length();
  if (len < 0.05) {
    parts.beamGroup.visible = false;
    return;
  }
  parts.beamGroup.position.copy(from);
  parts.beamGroup.lookAt(to);
  parts.beamShaft.scale.set(1, 1, len);
  parts.beamDot.position.set(0, 0, len);
  parts.beamGroup.visible = true;
}

function hideBeam(parts: AirLiaisonParts | undefined): void {
  if (!parts) return;
  parts.beamGroup.visible = false;
  if (parts.lockRing) parts.lockRing.visible = false;
}

function disposeWorldBeam(parts: AirLiaisonParts | undefined): void {
  if (!parts) return;
  parts.beamGroup.visible = false;
  parts.beamGroup.removeFromParent();
  if (parts.lockRing) {
    parts.lockRing.visible = false;
    parts.lockRing.removeFromParent();
  }
}

/** The ring on the floor under whoever the Director has locked. */
function layRing(parts: AirLiaisonParts, x: number, y: number, z: number, now: number, ctx?: Ctx): void {
  const ring = parts.lockRing;
  if (!ring) return;
  if (ctx?.render?.scene && ring.parent !== ctx.render.scene) ctx.render.scene.add(ring);
  ring.position.set(x, y + 0.06, z);
  ring.scale.setScalar(1 + Math.sin(now * 9) * 0.1);
  ring.visible = true;
}

/**
 * Fits the Elite Strike Director's relay mast and designator (characters/elite/specialistKit.ts) and gives back the parts
 * the Liaison's rules drive.
 */
export function dressStrikeDirector(char: CharacterInstance, ctx?: Ctx): { parts: AirLiaisonParts; kit: SpecialistKit } {
  const kit = dressSpecialist(ctx ?? null, char, 'director');
  const beam = kit.beam!;
  const stand = kit.hung[0]!.object as THREE.Group;
  const parts: AirLiaisonParts = {
    packGroup: stand, aerialGroup: stand, pennantGroup: stand, designatorGroup: kit.hung[1]!.object as THREE.Group,
    emitterAnchor: beam.emitter, beamGroup: beam.group, beamShaft: beam.shaft, beamDot: beam.dot, lockRing: beam.ring,
  };
  if (ctx?.render?.scene) ctx.render.scene.add(beam.group);
  return { parts, kit };
}

/** Co-op guest helper: update an Air Liaison replica's red designator beam toward a target point (or hide it). */
export function syncAirLiaisonBeam(
  parts: AirLiaisonParts | null | undefined,
  active: boolean,
  target: { x: number; y: number; z: number } | null,
  ctx?: Ctx,
): void {
  if (!parts) return;
  if (!active || !target) {
    hideBeam(parts);
    return;
  }
  parts.emitterAnchor.updateWorldMatrix(true, false);
  parts.emitterAnchor.getWorldPosition(_beamFrom);
  _beamEnd.set(target.x, target.y, target.z);
  aimWorldBeam(parts, _beamFrom, _beamEnd, ctx);
  // The Director's beam rests on the chest of whoever he has locked: the ring goes under their feet.
  layRing(parts, target.x, target.y - 1.05, target.z, ctx?.time?.elapsed ?? 0, ctx);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Standoff LOS behaviour (stays back with a line of sight; no edits to squad.ts / planner.ts / cover.ts)
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * Keeps the Air Liaison at standoff range (`18–42 m`) where he can hold line of sight on the player without
 * walking into close-quarters firefights. Scores `1.55` (above ordinary `hold: 1` / `move: 1.4`, below `aid`/`downed`).
 */
export const airLiaisonStandOffBehaviour: Behaviour = {
  name: 'airLiaisonStandOff',
  score(e) {
    const s = soldierOf(e);
    if (!s || !s.fighting || !e.alive || terrified(s)) return 0;
    const dist = e.dist;
    if (dist < AIR_LIAISON_STANDOFF_MIN && s.sees) return 1.55;
    if (dist <= AIR_LIAISON_STANDOFF_MAX && s.sees) return 1.45;
    return 0;
  },
  enter(e) {
    const s = soldierOf(e);
    if (!s) return;
    if (e.dist < AIR_LIAISON_STANDOFF_MIN) {
      const target = e.quarry ?? s.squad.outpost.w.player;
      _standoffGoal.subVectors(e.position, target.position).setY(0);
      const len = _standoffGoal.length();
      if (len > 0.1) _standoffGoal.divideScalar(len);
      else _standoffGoal.set(1, 0, 0);
      _standoffGoal.multiplyScalar(AIR_LIAISON_STANDOFF_IDEAL - e.dist).add(e.position);
      const nav = s.squad.outpost.w.ctx.world?.nav;
      if (nav?.nearest(_standoffGoal, 6, _standoffGoal)) {
        e.mode = 'point';
        e.face = 'player';
        e.pace = 0.88;
        e.moveTarget.copy(_standoffGoal);
        return;
      }
    }
    e.mode = 'hold';
    e.face = 'player';
    e.pace = 0;
  },
  frame(e) {
    const s = soldierOf(e);
    if (!s) return;
    e.face = 'player';
    if (e.mode === 'point') {
      const dx = e.moveTarget.x - e.position.x;
      const dz = e.moveTarget.z - e.position.z;
      if (dx * dx + dz * dz < 1.5 * 1.5 || e.dist >= AIR_LIAISON_STANDOFF_MIN + 4) {
        e.mode = 'hold';
        e.pace = 0;
      }
    }
  },
};

const AIR_LIAISON_BEHAVIOURS: Behaviour[] = [airLiaisonStandOffBehaviour, ...SOLDIER_BEHAVIOURS];

// ---------------------------------------------------------------------------------------------------------------------------
// Active Air Liaison registry, `observerUp` fact, LOS query, and mid-count cut-off
// ---------------------------------------------------------------------------------------------------------------------------

export interface ActiveLiaisonRecord {
  readonly e: Enemy;
  readonly uid: number;
  readonly soldier: Soldier | null;
  readonly ctx: Ctx;
  readonly outpost: Outpost | null;
  readonly parts: AirLiaisonParts;
  /** World clock until which the Liaison is actively lasing a target for an incoming strike. */
  markingUntil: number;
  /** Target position currently being lased (for beam rendering). */
  readonly markPoint: THREE.Vector3;
  /** World clock when he last began a radio countdown (for mid-count cut-off on death). */
  calloutStartedAt: number;
  /** True if spawned on Test Range with static preview beam. */
  previewBeam: boolean;
  /** An Elite Strike Director (outpost/elite): he sees through a wall, and strikes come faster while he does. */
  elite?: boolean;
  /** Whether he has a lock now, when that was last looked at, and when the player may be warned again. */
  locked?: boolean;
  lookAt?: number;
  warnAt?: number;
}

/** Does this Liaison have the target? A Director looks through one wall as well as smoke. */
function liaisonSees(
  rec: ActiveLiaisonRecord,
  from: THREE.Vector3,
  target: { x: number; y: number; z: number },
  physics: Pick<PhysicsSystem, 'raycast'> | null | undefined,
): boolean {
  if (!rec.elite || !physics?.raycast) return canLiaisonSee(from, target, physics);
  _lockAt.set(target.x, target.y + 1.1, target.z);
  return canOpticSee(from, _lockAt, physics, SPECIAL.director.wallsSeen, AIR_LIAISON_SIGHT_RANGE).sees;
}
const _lockAt = new THREE.Vector3();

/** True while an Elite Strike Director has a lock on the player: strikes come faster (strikes.ts). */
export function directorHasLock(): boolean {
  for (const rec of activeLiaisons.values()) if (rec.elite && rec.locked && isLiaisonConscious(rec)) return true;
  return false;
}

/** What the faction does when a Director gets a lock or is lost (specialists.ts gives it voices and a warning). */
export interface DirectorHooks {
  locked(director: Soldier): void;
  marked(director: Soldier): void;
  lost(director: Soldier | null, at: THREE.Vector3): void;
}
let directorHooks: DirectorHooks | null = null;
export function setDirectorHooks(hooks: DirectorHooks | null): void {
  directorHooks = hooks;
}

const activeLiaisons = new Map<number, ActiveLiaisonRecord>();
const wiredBuses = new WeakSet<object>();
let observerFactOn = false;

const LIAISON_CALLOUTS: readonly string[] = [
  'Mark is good. Three seconds.',
  'Grid locked. Hold your heads down.',
  'Visual on target. Sending coordinates.',
  'Beam is on him. Stand by for impact.',
];
let calloutCursor = 0;

function isLiaisonConscious(rec: ActiveLiaisonRecord): boolean {
  const { e, soldier } = rec;
  if (!e.alive || e.uid !== rec.uid) return false;
  if (soldier && !soldier.fighting) return false;
  return true;
}

function syncObserverFact(events: Ctx['events'] | null | undefined): void {
  let live = 0;
  for (const [uid, rec] of activeLiaisons) {
    if (!rec.e.alive || rec.e.uid !== uid) {
      disposeWorldBeam(rec.parts);
      activeLiaisons.delete(uid);
      continue;
    }
    if (isLiaisonConscious(rec)) live++;
  }
  const next = live > 0;
  if (next !== observerFactOn) {
    observerFactOn = next;
    events?.emit?.('overtime:fact', { fact: 'observerUp', on: next });
  }
}

function announceObserverDown(rec: ActiveLiaisonRecord): void {
  const { outpost, ctx, soldier } = rec;
  // A Director's own side says it in their own words, and his radio line is cut by the radio itself.
  if (rec.elite) {
    directorHooks?.lost(soldier, rec.e.position);
    return;
  }
  const now = ctx.time?.elapsed ?? 0;
  // Cut off mid-count if he was speaking a strike countdown when shot!
  if (soldier && now - rec.calloutStartedAt <= CALLOUT_CUT_WINDOW) {
    ctx.events?.emit?.('comms:cut', { enemy: rec.e, at: ctx.time?.elapsed ?? 0, radio: true });
  }
  if (!outpost?.comms) return;
  // Find a nearby living squadmate to warn everyone that strikes just went blind.
  let speaker: Soldier | null = null;
  let bestDistSq = 36 * 36;
  for (const s of outpost.soldiers) {
    if (s === soldier || !s.fighting || !s.e.alive) continue;
    const dSq = s.e.position.distanceToSquared(rec.e.position);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      speaker = s;
    }
  }
  if (speaker) {
    outpost.comms.relay("Observer's down! We're blind!", speaker, null, null, true);
  }
}

function wireBus(ctx: Ctx): void {
  const events = ctx.events;
  if (!events || wiredBuses.has(events)) return;
  wiredBuses.add(events);

  events.on('enemy:killed', (k: KillEvent) => {
    const enemy = k.enemy as Enemy;
    const rec = activeLiaisons.get(enemy.uid);
    if (!rec || rec.e !== enemy) {
      syncObserverFact(events);
      return;
    }
    disposeWorldBeam(rec.parts);
    activeLiaisons.delete(enemy.uid);
    if (rec.elite) glow(rec, 0);
    events.emit('overtime:troop', { troop: 'airLiaison', id: enemy.uid, state: 'dead' });
    announceObserverDown(rec);
    syncObserverFact(events);
  });

  events.on('prisoner:secured', p => {
    const enemy = p.enemy as Enemy;
    const rec = activeLiaisons.get(enemy.uid);
    if (!rec || rec.e !== enemy) return;
    disposeWorldBeam(rec.parts);
    activeLiaisons.delete(enemy.uid);
    events.emit('overtime:troop', { troop: 'airLiaison', id: enemy.uid, state: 'captured' });
    syncObserverFact(events);
  });

  events.on('enemy:escaped', ev => {
    const enemy = ev.enemy as Enemy;
    const rec = activeLiaisons.get(enemy.uid);
    if (!rec || rec.e !== enemy) return;
    disposeWorldBeam(rec.parts);
    activeLiaisons.delete(enemy.uid);
    syncObserverFact(events);
  });

  events.on('game:state', g => {
    if (g.to === 'menu') resetAirLiaisons(events);
  });
}

/** Clears all tracked Air Liaisons and resets `observerUp` fact (called on menu/reset and between tests). */
export function resetAirLiaisons(events?: Ctx['events'] | null): void {
  for (const rec of activeLiaisons.values()) disposeWorldBeam(rec.parts);
  activeLiaisons.clear();
  if (observerFactOn) {
    observerFactOn = false;
    events?.emit?.('overtime:fact', { fact: 'observerUp', on: false });
  }
}

/** True while at least one conscious Air Liaison is alive on the field (`observerUp` chatter fact). */
export function isObserverUp(): boolean {
  let n = 0;
  for (const [uid, rec] of activeLiaisons) {
    if (rec.e.alive && rec.e.uid === uid && isLiaisonConscious(rec)) n++;
  }
  return n > 0;
}

/** Number of currently living, conscious Air Liaisons. */
export function aliveAirLiaisonCount(): number {
  let n = 0;
  for (const [uid, rec] of activeLiaisons) {
    if (rec.e.alive && rec.e.uid === uid && isLiaisonConscious(rec)) n++;
  }
  return n;
}

/**
 * Pure line-of-sight predicate between an Air Liaison's designator eye and a target's chest.
 * Uses `CG.World` raycast so solid walls, roofs, and crates block optical designation.
 */
export function canLiaisonSee(
  eyePos: { x: number; y: number; z: number },
  targetPos: { x: number; y: number; z: number },
  physics: Pick<PhysicsSystem, 'raycast'> | null | undefined,
  maxRange = AIR_LIAISON_SIGHT_RANGE,
): boolean {
  _rayOrigin.set(eyePos.x, eyePos.y, eyePos.z);
  _rayTarget.set(targetPos.x, targetPos.y + 1.1, targetPos.z);
  _rayDir.subVectors(_rayTarget, _rayOrigin);
  const dist = _rayDir.length();
  if (dist > maxRange) return false;
  if (dist < 0.25) return true;
  if (!physics?.raycast) return true;
  _rayDir.divideScalar(dist);
  const hit = physics.raycast(_rayOrigin, _rayDir, dist - 0.15, CG.World);
  return hit === null;
}

function liaisonEyeOf(rec: ActiveLiaisonRecord, out: THREE.Vector3): THREE.Vector3 {
  if (rec.parts.emitterAnchor.parent && rec.e.char?.root) {
    rec.parts.emitterAnchor.getWorldPosition(out);
    if (out.lengthSq() > 1e-6) return out;
  }
  return out.set(rec.e.position.x, rec.e.position.y + EYE_HEIGHT, rec.e.position.z);
}

/**
 * Finds a living, conscious Air Liaison who currently has unobstructed line of sight to `targetPos`.
 * Returns the spotting record or null if all Liaisons are dead, captured, or cannot see the target.
 */
export function findSpottingLiaison(
  targetPos: { x: number; y: number; z: number },
  physics: Pick<PhysicsSystem, 'raycast'> | null | undefined,
  events?: Ctx['events'] | null,
): ActiveLiaisonRecord | null {
  syncObserverFact(events);
  let best: ActiveLiaisonRecord | null = null;
  let bestDistSq = Infinity;
  for (const rec of activeLiaisons.values()) {
    if (!isLiaisonConscious(rec)) continue;
    liaisonEyeOf(rec, _beamFrom);
    if (!liaisonSees(rec, _beamFrom, targetPos, physics)) continue;
    const dx = rec.e.position.x - targetPos.x;
    const dz = rec.e.position.z - targetPos.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = rec;
    }
  }
  return best;
}

/**
 * Called by `strikes.ts` when a live Air Liaison designates a strike: lights his red designator beam
 * onto the target for `duration` seconds and speaks a calm-numbers radio line.
 */
export function markTargetWithLiaison(
  rec: ActiveLiaisonRecord,
  targetPos: { x: number; y: number; z: number },
  now: number,
  duration: number,
): void {
  rec.markingUntil = Math.max(rec.markingUntil, now + duration);
  rec.markPoint.set(targetPos.x, targetPos.y + 1.0, targetPos.z);
  rec.calloutStartedAt = now;
  rec.ctx.audio?.play?.('sniper_charge', { position: rec.e.center, pitch: rec.elite ? 1.0 : 1.45, volume: rec.elite ? 1 : 0.7 });
  if (rec.elite) {
    if (rec.soldier) directorHooks?.marked(rec.soldier);
    return;
  }
  if (rec.outpost?.comms && rec.soldier) {
    const line = LIAISON_CALLOUTS[calloutCursor++ % LIAISON_CALLOUTS.length]!;
    rec.outpost.comms.relay(line, rec.soldier, null, null, true);
  }
}

/** Co-op host snapshot of every living Air Liaison and their current red designator beam state. */
export function snapshotAirLiaisons(): { uid: number; designating: boolean; target: { x: number; y: number; z: number } | null }[] {
  const out: { uid: number; designating: boolean; target: { x: number; y: number; z: number } | null }[] = [];
  for (const [uid, rec] of activeLiaisons) {
    if (!rec.e.alive || rec.e.uid !== uid) continue;
    const conscious = isLiaisonConscious(rec);
    const active = conscious && rec.parts.beamGroup.visible;
    let target: { x: number; y: number; z: number } | null = null;
    if (active) {
      rec.parts.beamDot.updateWorldMatrix(true, false);
      rec.parts.beamDot.getWorldPosition(_beamEnd);
      target = { x: _beamEnd.x, y: _beamEnd.y, z: _beamEnd.z };
    }
    out.push({ uid, designating: active, target });
  }
  return out;
}

/**
 * Per-frame update for all active Air Liaisons: keeps `observerUp` synced and updates each Liaison's crisp
 * red laser designator beam whenever he is marking or tracking the player in sight.
 */
export function updateAirLiaisons(ctx: Ctx): void {
  const now = ctx.time?.elapsed ?? 0;
  const player = ctx.player;
  const physics = ctx.physics;
  syncObserverFact(ctx.events);

  for (const rec of activeLiaisons.values()) {
    if (!isLiaisonConscious(rec)) {
      hideBeam(rec.parts);
      rec.locked = false;
      if (rec.elite) glow(rec, rec.e.alive ? 0.4 : 0);
      continue;
    }
    if (rec.previewBeam) continue;

    if (rec.elite) {
      directorTick(rec, now);
      continue;
    }

    // Active strike designation beam or live LOS tracking beam on player
    if (now < rec.markingUntil) {
      liaisonEyeOf(rec, _beamFrom);
      if (player?.alive && canLiaisonSee(_beamFrom, player.position, physics)) {
        rec.markPoint.set(player.position.x, player.position.y + 1.05, player.position.z);
      }
      _beamEnd.copy(rec.markPoint);
      if (physics?.raycast) {
        _beamDir.subVectors(_beamEnd, _beamFrom);
        const dist = _beamDir.length();
        if (dist > 0.1) {
          _beamDir.divideScalar(dist);
          const hit = physics.raycast(_beamFrom, _beamDir, dist, CG.World);
          if (hit) _beamEnd.copy(hit.point);
        }
      }
      aimWorldBeam(rec.parts, _beamFrom, _beamEnd, rec.ctx);
    } else if (player?.alive && rec.soldier?.sees) {
      // Subtle live acquisition beam while he actively sees the player at range
      liaisonEyeOf(rec, _beamFrom);
      _beamEnd.set(player.position.x, player.position.y + 1.05, player.position.z);
      aimWorldBeam(rec.parts, _beamFrom, _beamEnd, rec.ctx);
    } else {
      hideBeam(rec.parts);
    }
  }
}

function glow(rec: ActiveLiaisonRecord, level: number): void {
  const kit = specialistKitOf(rec.e.char);
  if (kit) setSpecialistGlow(kit, level);
}

/**
 * The Director's own frame: a lock through one wall, looked for four times a second. The beam stays on the player's chest
 * (through the wall) and a ring turns under their feet for as long as he has it.
 */
function directorTick(rec: ActiveLiaisonRecord, now: number): void {
  const player = rec.ctx.player;
  if (!player?.alive) {
    rec.locked = false;
    hideBeam(rec.parts);
    glow(rec, 1);
    return;
  }
  liaisonEyeOf(rec, _beamFrom);
  if (now >= (rec.lookAt ?? 0)) {
    rec.lookAt = now + 0.25;
    const had = rec.locked === true;
    rec.locked = liaisonSees(rec, _beamFrom, player.position, rec.ctx.physics);
    if (rec.locked && !had && now >= (rec.warnAt ?? 0)) {
      rec.warnAt = now + SPECIAL.director.noticeGap;
      if (rec.soldier) directorHooks?.locked(rec.soldier);
    }
  }
  if (!rec.locked) {
    hideBeam(rec.parts);
    glow(rec, 1);
    return;
  }
  _beamEnd.set(player.position.x, player.position.y + 1.05, player.position.z);
  rec.markPoint.copy(_beamEnd);
  aimWorldBeam(rec.parts, _beamFrom, _beamEnd, rec.ctx);
  layRing(rec.parts, player.position.x, player.position.y, player.position.z, now, rec.ctx);
  glow(rec, now < rec.markingUntil ? 2.2 + Math.sin(now * 20) : 1.4);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Enlistment & Test Range / Lab spawning + registration
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * Turns a freshly-spawned Outpost `Soldier` (built on the `trooper` body) into an Overtime Air Liaison.
 * Registered with `registerTroop({ id: 'airLiaison', enlist })`.
 */
export function enlistAirLiaison(s: Soldier): void {
  const e = s.e;
  const outpost = s.squad?.outpost ?? null;
  const ctx = outpost?.w?.ctx;
  // An Elite keeps his own sheet and behaviours (the Director's standing back is one of them, outpost/elite/specialists.ts).
  const elite = !!s.elite;

  if (!elite) {
    s.def = AIR_LIAISON_ROLE;
    s.mag = AIR_LIAISON_ROLE.mag;
    s.reserve = AIR_LIAISON_ROLE.mag * AIR_LIAISON_ROLE.mags;
    s.morale = s.baseMorale = Math.max(s.baseMorale, AIR_LIAISON_ROLE.morale);
    e.behaviours = AIR_LIAISON_BEHAVIOURS;
  }
  const parts = elite ? dressStrikeDirector(e.char, ctx).parts : dressAirLiaisonChar(e.char, ctx);

  if (ctx) {
    wireBus(ctx);
    activeLiaisons.set(e.uid, {
      e,
      uid: e.uid,
      soldier: s,
      ctx,
      outpost,
      parts,
      markingUntil: -Infinity,
      markPoint: new THREE.Vector3(),
      calloutStartedAt: -Infinity,
      previewBeam: false,
      elite,
    });
    ctx.events.emit('overtime:troop', { troop: 'airLiaison', id: e.uid, state: 'arrived' });
    syncObserverFact(ctx.events);
  }
}

/**
 * Equips any `trooper` Enemy as an Air Liaison (used by the Test Range / Dev Panel spawn button).
 * When spawned with AI off/patrol on the Test Range, projects a crisp forward red designator beam so the full
 * silhouette (2 m whip aerial + pennant + eye designator + red beam) can be inspected immediately.
 */
export function equipAirLiaison(e: Enemy, ctx: Ctx, ai: 'off' | 'patrol' | 'on' = 'on'): Enemy {
  const s = soldierOf(e);
  if (s) {
    enlistAirLiaison(s);
    if (ai !== 'on') {
      e.attacks = [];
      const rec = activeLiaisons.get(e.uid);
      if (rec) {
        rec.previewBeam = true;
        attachPreviewBeam(rec.parts, 14);
      }
    }
    return e;
  }

  const parts = dressAirLiaisonChar(e.char, ctx, ai !== 'on' ? { previewBeamLength: 14 } : undefined);
  wireBus(ctx);
  activeLiaisons.set(e.uid, {
    e,
    uid: e.uid,
    soldier: null,
    ctx,
    outpost: null,
    parts,
    markingUntil: -Infinity,
    markPoint: new THREE.Vector3(),
    calloutStartedAt: -Infinity,
    previewBeam: ai !== 'on',
  });
  ctx.events.emit('overtime:troop', { troop: 'airLiaison', id: e.uid, state: 'arrived' });
  syncObserverFact(ctx.events);
  return e;
}

registerTroop({
  id: 'airLiaison',
  enlist: enlistAirLiaison,
});
