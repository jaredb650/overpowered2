/**
 * Telescoping Roman Tower Shield (*scutum*) for TIAMAT (`buildTiamatShield`, `updateTiamatShield`).
 *
 * Mounts onto TIAMAT's siege-claw forearm (`bones[foreArmL]`):
 *  - Stowed (`deploy = 0`): collapses flush into a compact, bevelled forearm vambrace hugging the
 *    outer left gauntlet so it never clips his chest or claw during melee/vulcan/throws.
 *  - Deployed (`deploy = 1`): telescopes out vertically along twin steel hydraulic rails (upper +
 *    lower curved armor slabs) and unfolds curved left/right flank wings on brass hinge knuckles
 *    into a ~2.22 m tall, ~1.54 m wide curved Roman tower shield with a faceted iron *umbo* boss,
 *    crimson war stripes, serrated ramming teeth along the lower rim, and thin inset heat slits.
 *
 * Also provides pure geometric front-arc blocking (`isIncomingBlockedByShield`) shared by
 * `controller.ts` and unit tests (reusable when TIAMAT acts as a boss).
 */
import * as THREE from 'three';
import { clamp, wrapAngle } from '../../core/math';
import { prism } from '../../frame/models/shared';
import { ModelBuilder, type ModelMaterials } from '../../progression/modelkit';
import { smooth01 } from './anim';

const CHASSIS_DARK = '#252b31';
const CHASSIS_MID = '#434e58';
const CHASSIS_OBSIDIAN = '#161b20';
const CHASSIS_IRON = '#2e363f';
const PISTON_STEEL = '#8c97a3';
const WAR_STRIPE_MAIN = '#a81c14';
const CLAW_TIP_STEEL = '#aab4be';
const SHELL_BRASS = '#c69a42';

/** Cylinder curvature radius of the deployed scutum (m). */
const SHIELD_RADIUS = 1.26;
/** Half-angle of the center slab on the cylinder (~15 deg -> 30 deg center span). */
const CENTER_HALF_ARC = 0.265;
/** Angular span of each curved folding flank wing (~23 deg -> ~76 deg total scutum arc). */
const WING_ARC = 0.40;

const COOL_GLOW = new THREE.Color('#ff9a2e');
const HOT_GLOW = new THREE.Color('#ff2610');
const FLASH_GLOW = new THREE.Color('#ffe0a0');
const _workColor = new THREE.Color();

export interface TiamatShieldRig {
  /** Root mounted on the left forearm bone (`bones[foreArmL]`). */
  readonly root: THREE.Group;
  /** Swivel & stand-off carriage so the deployed scutum clears the gauntlet and squares to the chest. */
  readonly carriage: THREE.Group;
  /** Upper telescoping curved plate + piston rods. */
  readonly upperSlide: THREE.Group;
  /** Lower telescoping curved plate + serrated ramming edge + piston rods. */
  readonly lowerSlide: THREE.Group;
  /** Left hinged curved flank wing. */
  readonly wingL: THREE.Group;
  /** Right hinged curved flank wing. */
  readonly wingR: THREE.Group;
  /** Telescoping upper/lower sub-flaps on each wing. */
  readonly wingUpperL: THREE.Group;
  readonly wingLowerL: THREE.Group;
  readonly wingUpperR: THREE.Group;
  readonly wingLowerR: THREE.Group;
  /** World-space center of the shield outer face (for spark/impact placement & front-arc checks). */
  readonly faceAnchor: THREE.Object3D;
  /** Thin inset heat/status line material updated dynamically with deploy, heat, and impact jolt. */
  readonly glowMat: THREE.MeshStandardMaterial;
  /** Current smoothed mechanical deploy fraction (0..1). */
  deploy: number;
  /** Disposes custom shield material on teardown. */
  dispose(): void;
}

/**
 * Builds a genuine curved rectangular armor slab (a cylindrical arc strip in X-Z extruded along Y
 * with bevelled top, bottom, and side edges).
 *
 * At angle `a = 0`, the outer face lies at `(x = 0, z = 0)` and curves backward (`z < 0`) as `|a|` grows,
 * wrapping around the bearer just like a Roman *scutum*.
 */
function curvedPlateGeo(
  radius: number,
  thickness: number,
  a0: number,
  a1: number,
  height: number,
  bevel = 0.014,
  arcSegs = 8,
  baseRadius = SHIELD_RADIUS,
): THREE.BufferGeometry {
  const rOut = radius;
  const rIn = Math.max(0.05, radius - thickness);
  const shape = new THREE.Shape();

  // Outer convex arc (drawn with y = baseRadius - r*cos(a) so after rotateX(-PI/2) it maps to z = r*cos(a) - baseRadius)
  for (let i = 0; i <= arcSegs; i++) {
    const a = a0 + ((a1 - a0) * i) / arcSegs;
    const x = Math.sin(a) * rOut;
    const y = baseRadius - Math.cos(a) * rOut;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  // Inner concave arc returning to a0
  for (let i = arcSegs; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / arcSegs;
    const x = Math.sin(a) * rIn;
    const y = baseRadius - Math.cos(a) * rIn;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const b = Math.min(bevel, thickness * 0.32, height * 0.16);
  const core = Math.max(0.006, height - b * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: core,
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b * 0.85,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.translate(0, 0, -core / 2);
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Octagonal chamfered slab for the Roman *umbo* boss & mechanical clamp details. */
function octoBox(w: number, h: number, d: number, chamfer = 0.025): THREE.BufferGeometry {
  const k = Math.min(chamfer, w * 0.34, h * 0.34);
  const b = Math.min(k * 0.55, d * 0.25);
  const x = w / 2 - b;
  const y = h / 2 - b;
  return prism(
    [
      [-x + k, -y], [x - k, -y],
      [x, -y + k], [x, y - k],
      [x - k, y], [-x + k, y],
      [-x, y - k], [-x, -y + k],
    ],
    d,
    b,
  );
}

/**
 * Builds the articulated Roman tower shield rig using TIAMAT's existing PBR material kit.
 */
export function buildTiamatShield(
  materials: ModelMaterials,
  gearMat: THREE.MeshStandardMaterial,
): TiamatShieldRig {
  const root = new THREE.Group();
  root.name = 'tiamat_siege_shield';

  const carriage = new THREE.Group();
  carriage.name = 'tiamat_shield_carriage';
  root.add(carriage);

  const glowMat = new THREE.MeshStandardMaterial({
    color: COOL_GLOW.clone(),
    emissive: COOL_GLOW.clone(),
    emissiveIntensity: 0.0,
    roughness: 0.25,
    metalness: 0.15,
  });

  const addGlowStrip = (parent: THREE.Object3D, geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0): void => {
    const m = new THREE.Mesh(geo, glowMat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    parent.add(m);
  };

  // ---- 1. Vambrace Forearm Clamp & Core Center Spine -----------------------------------------------------------
  const coreB = new ModelBuilder();

  // Forearm clamping cradle + hydraulic swivel ring (hugs the left gauntlet behind the core shield spine)
  coreB.solid(octoBox(0.36, 0.58, 0.12, 0.03), CHASSIS_OBSIDIAN, { at: [0, 0, -0.14] });
  coreB.cyl(0.16, 0.18, 0.07, 10, PISTON_STEEL, { at: [0, 0, -0.11], rot: [Math.PI / 2, 0, 0] });
  coreB.solid(octoBox(0.38, 0.11, 0.16, 0.02), CHASSIS_IRON, { at: [0, 0.2, -0.16] });
  coreB.solid(octoBox(0.38, 0.11, 0.16, 0.02), CHASSIS_IRON, { at: [0, -0.2, -0.16] });
  // Brass locking pins on clamp straps
  for (const sy of [-0.2, 0.2]) {
    for (const sx of [-0.15, 0.15]) {
      coreB.cyl(0.022, 0.022, 0.18, 8, SHELL_BRASS, { at: [sx, sy, -0.16], rot: [Math.PI / 2, 0, 0] });
    }
  }

  // Twin vertical telescoping steel rail housings behind the center slab
  for (const sx of [-0.19, 0.19]) {
    coreB.solid(octoBox(0.075, 0.72, 0.08, 0.015), CHASSIS_IRON, { at: [sx, 0, -0.09] });
    coreB.cyl(0.026, 0.026, 0.74, 10, PISTON_STEEL, { at: [sx, 0, -0.09] });
  }

  // Central curved scutum slab (bevelled ExtrudeGeometry)
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS, 0.078, -CENTER_HALF_ARC, CENTER_HALF_ARC, 0.72, 0.014, 8), CHASSIS_DARK);
  // Subtle recessed inner obsidian backing plate
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS - 0.068, 0.024, -CENTER_HALF_ARC + 0.03, CENTER_HALF_ARC - 0.03, 0.64, 0.006, 6), CHASSIS_OBSIDIAN);
  // Proud vertical chamfered steel center rib flanking the umbo
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.032, 0.028, -0.048, 0.048, 0.70, 0.006, 3), CHASSIS_MID);
  // Bold crimson Roman war-stripe plates proudly raised above the slab bevel!
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.026, 0.024, -CENTER_HALF_ARC + 0.025, -CENTER_HALF_ARC + 0.105, 0.64, 0.005, 4), WAR_STRIPE_MAIN);
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.026, 0.024, CENTER_HALF_ARC - 0.105, CENTER_HALF_ARC - 0.025, 0.64, 0.005, 4), WAR_STRIPE_MAIN);
  // Horizontal machined steel telescoping seam collars at top & bottom of core slab
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.034, 0.032, -CENTER_HALF_ARC + 0.004, CENTER_HALF_ARC - 0.004, 0.048, 0.006, 6), PISTON_STEEL, { at: [0, 0.34, 0] });
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.034, 0.032, -CENTER_HALF_ARC + 0.004, CENTER_HALF_ARC - 0.004, 0.048, 0.006, 6), PISTON_STEEL, { at: [0, -0.34, 0] });

  // Faceted Roman Umbo (central shield boss) — iron bevelled housing + brass collar + machined steel dome
  coreB.solid(octoBox(0.35, 0.37, 0.085, 0.07), CHASSIS_IRON, { at: [0, 0, 0.048] });
  coreB.solid(octoBox(0.25, 0.27, 0.09, 0.055), SHELL_BRASS, { at: [0, 0, 0.072] });
  coreB.cyl(0.096, 0.112, 0.058, 8, PISTON_STEEL, { at: [0, 0, 0.104], rot: [Math.PI / 2, Math.PI / 8, 0] });
  coreB.cyl(0.056, 0.07, 0.036, 8, CHASSIS_OBSIDIAN, { at: [0, 0, 0.132], rot: [Math.PI / 2, Math.PI / 8, 0] });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    coreB.cyl(0.017, 0.017, 0.038, 6, SHELL_BRASS, {
      at: [Math.cos(a) * 0.138, Math.sin(a) * 0.148, 0.088],
      rot: [Math.PI / 2, 0, 0],
    });
  }

  // Exposed mechanical brass/steel hinge knuckles on the left and right edges of the center plate
  const edgeX = Math.sin(CENTER_HALF_ARC) * SHIELD_RADIUS;
  const edgeZ = (Math.cos(CENTER_HALF_ARC) - 1) * SHIELD_RADIUS;
  for (const side of [-1, 1] as const) {
    for (const hy of [-0.24, 0.24]) {
      coreB.cyl(0.034, 0.034, 0.135, 10, SHELL_BRASS, { at: [side * edgeX, hy, edgeZ - 0.02] });
      coreB.cyl(0.02, 0.02, 0.175, 8, PISTON_STEEL, { at: [side * edgeX, hy, edgeZ - 0.02] });
    }
  }

  carriage.add(materials.group(coreB, gearMat));

  // Thin inset power slits framing the umbo (recessed crisp lines sitting flush on the center spine)
  addGlowStrip(carriage, new THREE.BoxGeometry(0.014, 0.17, 0.014), 0, 0.255, 0.042);
  addGlowStrip(carriage, new THREE.BoxGeometry(0.014, 0.17, 0.014), 0, -0.255, 0.042);

  const faceAnchor = new THREE.Object3D();
  faceAnchor.position.set(0, 0, 0.15);
  carriage.add(faceAnchor);

  // ---- 2. Upper Telescoping Curved Slab ------------------------------------------------------------------------
  const upperSlide = new THREE.Group();
  upperSlide.name = 'tiamat_shield_upper';
  carriage.add(upperSlide);
  const upB = new ModelBuilder();
  const upR = SHIELD_RADIUS - 0.012;
  // Curved rectangular top scutum segment
  upB.solid(curvedPlateGeo(upR, 0.068, -CENTER_HALF_ARC + 0.006, CENTER_HALF_ARC - 0.006, 0.76, 0.012, 8), CHASSIS_DARK);
  // Reinforced upper Roman brow trim (brass + steel crown flanking a center eye-peek notch)
  upB.solid(curvedPlateGeo(upR + 0.03, 0.052, -CENTER_HALF_ARC + 0.004, -0.072, 0.11, 0.01, 4), CHASSIS_MID, { at: [0, 0.35, 0] });
  upB.solid(curvedPlateGeo(upR + 0.03, 0.052, 0.072, CENTER_HALF_ARC - 0.004, 0.11, 0.01, 4), CHASSIS_MID, { at: [0, 0.35, 0] });
  upB.solid(curvedPlateGeo(upR + 0.036, 0.036, -CENTER_HALF_ARC + 0.004, -0.072, 0.036, 0.006, 4), SHELL_BRASS, { at: [0, 0.385, 0] });
  upB.solid(curvedPlateGeo(upR + 0.036, 0.036, 0.072, CENTER_HALF_ARC - 0.004, 0.036, 0.006, 4), SHELL_BRASS, { at: [0, 0.385, 0] });
  upB.solid(curvedPlateGeo(upR + 0.028, 0.034, -0.082, 0.082, 0.052, 0.007, 3), PISTON_STEEL, { at: [0, 0.31, 0] });
  // Bold crimson war stripes continuing cleanly from center slab (proud of bevel)
  upB.solid(curvedPlateGeo(upR + 0.025, 0.022, -CENTER_HALF_ARC + 0.026, -CENTER_HALF_ARC + 0.105, 0.62, 0.005, 4), WAR_STRIPE_MAIN, { at: [0, -0.03, 0] });
  upB.solid(curvedPlateGeo(upR + 0.025, 0.022, CENTER_HALF_ARC - 0.105, CENTER_HALF_ARC - 0.026, 0.62, 0.005, 4), WAR_STRIPE_MAIN, { at: [0, -0.03, 0] });
  // Vertical center ridge + brass corner studs
  upB.solid(curvedPlateGeo(upR + 0.028, 0.026, -0.04, 0.04, 0.60, 0.006, 2), CHASSIS_MID, { at: [0, -0.04, 0] });
  for (const sx of [-0.22, 0.22]) {
    upB.cyl(0.02, 0.02, 0.035, 6, SHELL_BRASS, { at: [sx, 0.25, 0.012], rot: [Math.PI / 2, 0, 0] });
  }
  // Twin hydraulic telescoping rods sliding down into the core rail sleeves
  for (const sx of [-0.19, 0.19]) {
    upB.cyl(0.024, 0.024, 0.72, 10, PISTON_STEEL, { at: [sx, -0.34, -0.088] });
  }
  upperSlide.add(materials.group(upB, gearMat));
  // Thin inset horizontal amber heat slit below brow
  addGlowStrip(upperSlide, curvedPlateGeo(upR + 0.024, 0.014, -0.18, 0.18, 0.014, 0.002, 5), 0, 0.26, 0);

  // ---- 3. Lower Telescoping Curved Slab (+ Serrated Ramming Rim) -----------------------------------------------
  const lowerSlide = new THREE.Group();
  lowerSlide.name = 'tiamat_shield_lower';
  carriage.add(lowerSlide);
  const loB = new ModelBuilder();
  const loR = SHIELD_RADIUS - 0.012;
  loB.solid(curvedPlateGeo(loR, 0.068, -CENTER_HALF_ARC + 0.006, CENTER_HALF_ARC - 0.006, 0.80, 0.012, 8), CHASSIS_DARK);
  // Heavy steel/brass lower ramming apron
  loB.solid(curvedPlateGeo(loR + 0.032, 0.052, -CENTER_HALF_ARC + 0.004, CENTER_HALF_ARC - 0.004, 0.15, 0.01, 6), CHASSIS_MID, { at: [0, -0.33, 0] });
  loB.solid(curvedPlateGeo(loR + 0.038, 0.034, -CENTER_HALF_ARC + 0.004, CENTER_HALF_ARC - 0.004, 0.036, 0.006, 6), SHELL_BRASS, { at: [0, -0.25, 0] });
  // Bold crimson stripes + center spine
  loB.solid(curvedPlateGeo(loR + 0.025, 0.022, -CENTER_HALF_ARC + 0.026, -CENTER_HALF_ARC + 0.105, 0.58, 0.005, 4), WAR_STRIPE_MAIN, { at: [0, 0.06, 0] });
  loB.solid(curvedPlateGeo(loR + 0.025, 0.022, CENTER_HALF_ARC - 0.105, CENTER_HALF_ARC - 0.026, 0.58, 0.005, 4), WAR_STRIPE_MAIN, { at: [0, 0.06, 0] });
  loB.solid(curvedPlateGeo(loR + 0.028, 0.026, -0.04, 0.04, 0.60, 0.006, 2), CHASSIS_MID, { at: [0, 0.06, 0] });
  // 5 bevelled steel ramming teeth along the bottom edge (reads clearly during shield charge/bash!)
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.098;
    const tx = Math.sin(a) * (loR - 0.008);
    const tz = (Math.cos(a) - 1) * (loR - 0.008);
    const tooth = prism([[-0.038, 0.055], [0.038, 0.055], [0.016, -0.075], [-0.016, -0.075]], 0.052, 0.008);
    loB.solid(tooth, CLAW_TIP_STEEL, { at: [tx, -0.435, tz], rot: [0, a, 0] });
  }
  // Twin hydraulic telescoping rods sliding up into the core rail sleeves
  for (const sx of [-0.19, 0.19]) {
    loB.cyl(0.024, 0.024, 0.72, 10, PISTON_STEEL, { at: [sx, 0.34, -0.088] });
  }
  lowerSlide.add(materials.group(loB, gearMat));
  addGlowStrip(lowerSlide, curvedPlateGeo(loR + 0.024, 0.014, -0.18, 0.18, 0.014, 0.002, 5), 0, -0.21, 0);

  // ---- 4. Left & Right Folding Curved Flank Wings (with telescoping upper/lower sub-flaps) ---------------------
  const buildWing = (side: -1 | 1): { pivot: THREE.Group; upper: THREE.Group; lower: THREE.Group } => {
    const pivot = new THREE.Group();
    pivot.name = side < 0 ? 'tiamat_shield_wing_R' : 'tiamat_shield_wing_L';
    // Hinge sits right at the vertical seam of the center plate
    pivot.position.set(side * edgeX, 0, edgeZ - 0.022);
    carriage.add(pivot);

    // Local coordinates inside the wing: build the curved segment starting from angle `side * CENTER_HALF_ARC`
    // and shift by `(-side * edgeX, 0, -edgeZ + 0.022)` so the hinge edge lies at local (0, 0, 0)!
    const aStart = side > 0 ? CENTER_HALF_ARC : -(CENTER_HALF_ARC + WING_ARC);
    const aEnd = side > 0 ? CENTER_HALF_ARC + WING_ARC : -CENTER_HALF_ARC;
    const shiftX = -side * edgeX;
    const shiftZ = -edgeZ + 0.022;

    const shiftGeo = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      g.translate(shiftX, 0, shiftZ);
      return g;
    };

    // Wing center section
    const wB = new ModelBuilder();
    const wR = SHIELD_RADIUS - 0.006;
    wB.solid(shiftGeo(curvedPlateGeo(wR, 0.068, aStart, aEnd, 0.70, 0.012, 6)), CHASSIS_DARK);
    // Proud outer vertical machined steel & brass edge bumper framing the curved scutum silhouette!
    const outerA0 = side > 0 ? aEnd - 0.068 : aStart;
    const outerA1 = side > 0 ? aEnd : aStart + 0.068;
    wB.solid(shiftGeo(curvedPlateGeo(wR + 0.026, 0.062, outerA0, outerA1, 0.72, 0.008, 2)), PISTON_STEEL);
    const brassA0 = side > 0 ? aEnd - 0.095 : aStart + 0.068;
    const brassA1 = side > 0 ? aEnd - 0.068 : aStart + 0.095;
    wB.solid(shiftGeo(curvedPlateGeo(wR + 0.024, 0.026, brassA0, brassA1, 0.70, 0.004, 2)), SHELL_BRASS);
    // Horizontal crimson war-band across center of each flank wing
    const midA = (aStart + aEnd) * 0.5;
    wB.solid(shiftGeo(curvedPlateGeo(wR + 0.024, 0.022, aStart + 0.06, aEnd - 0.095, 0.24, 0.005, 4)), WAR_STRIPE_MAIN);
    // Horizontal machined seam collars on wing
    wB.solid(shiftGeo(curvedPlateGeo(wR + 0.03, 0.028, aStart + 0.01, aEnd - 0.01, 0.044, 0.005, 5)), PISTON_STEEL, { at: [0, 0.33, 0] });
    wB.solid(shiftGeo(curvedPlateGeo(wR + 0.03, 0.028, aStart + 0.01, aEnd - 0.01, 0.044, 0.005, 5)), PISTON_STEEL, { at: [0, -0.33, 0] });
    // Inner structural gusset ribs behind wing
    wB.solid(shiftGeo(curvedPlateGeo(wR - 0.058, 0.032, aStart + 0.04, aEnd - 0.04, 0.09, 0.005, 4)), CHASSIS_OBSIDIAN, { at: [0, 0.22, 0] });
    wB.solid(shiftGeo(curvedPlateGeo(wR - 0.058, 0.032, aStart + 0.04, aEnd - 0.04, 0.09, 0.005, 4)), CHASSIS_OBSIDIAN, { at: [0, -0.22, 0] });
    // Brass rivets along outer flank
    for (const ry of [-0.22, 0, 0.22]) {
      const rx = Math.sin(midA) * (wR + 0.018) + shiftX;
      const rz = (Math.cos(midA) - 1) * (wR + 0.018) + shiftZ;
      wB.cyl(0.018, 0.018, 0.032, 6, SHELL_BRASS, { at: [rx, ry, rz], rot: [Math.PI / 2, 0, -midA] });
    }
    pivot.add(materials.group(wB, gearMat));

    // Thin inset vertical glow line along the seam edge
    const seamA0 = side > 0 ? aStart + 0.038 : aEnd - 0.054;
    const seamA1 = side > 0 ? aStart + 0.054 : aEnd - 0.038;
    addGlowStrip(pivot, shiftGeo(curvedPlateGeo(wR + 0.022, 0.014, seamA0, seamA1, 0.58, 0.002, 2)), 0, 0, 0);

    // Wing upper telescoping sub-flap
    const upper = new THREE.Group();
    pivot.add(upper);
    const wuB = new ModelBuilder();
    const wuR = wR - 0.012;
    wuB.solid(shiftGeo(curvedPlateGeo(wuR, 0.058, aStart + 0.008, aEnd - 0.008, 0.72, 0.011, 6)), CHASSIS_DARK);
    wuB.solid(shiftGeo(curvedPlateGeo(wuR + 0.028, 0.046, aStart + 0.006, aEnd - 0.006, 0.11, 0.008, 5)), CHASSIS_MID, { at: [0, 0.32, 0] });
    wuB.solid(shiftGeo(curvedPlateGeo(wuR + 0.034, 0.034, aStart + 0.006, aEnd - 0.006, 0.034, 0.005, 5)), SHELL_BRASS, { at: [0, 0.365, 0] });
    wuB.solid(shiftGeo(curvedPlateGeo(wuR + 0.024, 0.052, outerA0, outerA1, 0.72, 0.007, 2)), PISTON_STEEL);
    wuB.solid(shiftGeo(curvedPlateGeo(wuR + 0.022, 0.02, aStart + 0.05, aEnd - 0.095, 0.22, 0.004, 4)), WAR_STRIPE_MAIN, { at: [0, 0.04, 0] });
    upper.add(materials.group(wuB, gearMat));

    // Wing lower telescoping sub-flap
    const lower = new THREE.Group();
    pivot.add(lower);
    const wlB = new ModelBuilder();
    const wlR = wR - 0.012;
    wlB.solid(shiftGeo(curvedPlateGeo(wlR, 0.058, aStart + 0.008, aEnd - 0.008, 0.76, 0.011, 6)), CHASSIS_DARK);
    wlB.solid(shiftGeo(curvedPlateGeo(wlR + 0.03, 0.048, aStart + 0.006, aEnd - 0.006, 0.14, 0.009, 5)), CHASSIS_MID, { at: [0, -0.32, 0] });
    wlB.solid(shiftGeo(curvedPlateGeo(wlR + 0.034, 0.034, aStart + 0.006, aEnd - 0.006, 0.034, 0.005, 5)), SHELL_BRASS, { at: [0, -0.25, 0] });
    wlB.solid(shiftGeo(curvedPlateGeo(wlR + 0.024, 0.052, outerA0, outerA1, 0.76, 0.007, 2)), PISTON_STEEL);
    wlB.solid(shiftGeo(curvedPlateGeo(wlR + 0.022, 0.02, aStart + 0.05, aEnd - 0.095, 0.22, 0.004, 4)), WAR_STRIPE_MAIN, { at: [0, -0.02, 0] });
    // Flanking ramming tooth on outer lower corner
    const tA = (aStart + aEnd) * 0.5;
    const tooth = prism([[-0.038, 0.05], [0.038, 0.05], [0.015, -0.072], [-0.015, -0.072]], 0.048, 0.008);
    wlB.solid(tooth, CLAW_TIP_STEEL, {
      at: [Math.sin(tA) * (wlR - 0.008) + shiftX, -0.415, (Math.cos(tA) - 1) * (wlR - 0.008) + shiftZ],
      rot: [0, tA, 0],
    });
    lower.add(materials.group(wlB, gearMat));

    return { pivot, upper, lower };
  };

  const leftWing = buildWing(1);
  const rightWing = buildWing(-1);

  const rig: TiamatShieldRig = {
    root,
    carriage,
    upperSlide,
    lowerSlide,
    wingL: leftWing.pivot,
    wingR: rightWing.pivot,
    wingUpperL: leftWing.upper,
    wingLowerL: leftWing.lower,
    wingUpperR: rightWing.upper,
    wingLowerR: rightWing.lower,
    faceAnchor,
    glowMat,
    deploy: 0,
    dispose() {
      glowMat.dispose();
    },
  };

  // Start flush/stowed
  updateTiamatShield(rig, 0, 0, 0, 0);
  return rig;
}

/**
 * Drives the mechanical telescoping & wing-unfolding kinematics of TIAMAT's Roman scutum.
 *
 * Staged motion:
 *  - `0.00 -> 0.55`: Carriage slides off the gauntlet rail & squares forward; upper/lower slabs telescope vertically.
 *  - `0.28 -> 1.00`: Left/right curved flank wings swing open on brass knuckles & extend their upper/lower sub-flaps.
 */
export function updateTiamatShield(
  rig: TiamatShieldRig,
  deploy: number,
  heat: number,
  impactJolt: number,
  animTime: number,
): void {
  const u = clamp(deploy, 0, 1);
  rig.deploy = u;

  // Stage 1: Vertical telescoping of center upper/lower slabs + rail standoff
  const vExt = smooth01(u / 0.58);
  // Stage 2: Curved flank wings swing outward & extend sub-flaps
  const wOpen = smooth01((u - 0.22) / 0.78);
  const wSub = smooth01((u - 0.35) / 0.65);

  const jolt = clamp(impactJolt, 0, 1);

  // Stowed: compact scale hugging the left forearm; Deployed: full boss-sized Roman scutum stand-off
  const baseScale = 0.66 + 0.34 * vExt;
  rig.carriage.scale.set(baseScale, baseScale, baseScale);
  // Carriage lifts slightly outward along +Z when deployed so the big curved shield clears the chest & claw cleanly
  rig.carriage.position.set(0, 0.04 * vExt, 0.04 + 0.24 * vExt - 0.075 * jolt);
  // Subtle micro-shudder on heavy impact
  rig.carriage.rotation.set(jolt * 0.045, 0, 0);

  // Upper & lower center slabs telescope out along twin hydraulic rails
  rig.upperSlide.position.set(0, 0.015 + 0.675 * vExt, -0.022 * (1 - vExt));
  rig.upperSlide.scale.set(1, 0.72 + 0.28 * vExt, 1);
  rig.lowerSlide.position.set(0, -0.015 - 0.705 * vExt, -0.022 * (1 - vExt));
  rig.lowerSlide.scale.set(1, 0.72 + 0.28 * vExt, 1);

  // Left & right curved flank wings fold backward tightly around the bracer when stowed (±1.58 rad),
  // swinging open to 0 rad to form the continuous cylindrical scutum curve!
  const foldAngle = 1.58 * (1 - wOpen);
  rig.wingL.rotation.y = -foldAngle;
  rig.wingR.rotation.y = foldAngle;
  const wingScale = 0.78 + 0.22 * wOpen;
  rig.wingL.scale.set(wingScale, 0.82 + 0.18 * wOpen, wingScale);
  rig.wingR.scale.set(wingScale, 0.82 + 0.18 * wOpen, wingScale);

  // Wing upper/lower telescoping sub-flaps nest inside the folded wing and lock flush at full deploy
  const subScaleY = 0.68 + 0.32 * wSub;
  rig.wingUpperL.position.set(0, 0.01 + 0.65 * wSub, -0.018 * (1 - wSub));
  rig.wingUpperL.scale.set(1, subScaleY, 1);
  rig.wingLowerL.position.set(0, -0.01 - 0.68 * wSub, -0.018 * (1 - wSub));
  rig.wingLowerL.scale.set(1, subScaleY, 1);

  rig.wingUpperR.position.set(0, 0.01 + 0.65 * wSub, -0.018 * (1 - wSub));
  rig.wingUpperR.scale.set(1, subScaleY, 1);
  rig.wingLowerR.position.set(0, -0.01 - 0.68 * wSub, -0.018 * (1 - wSub));
  rig.wingLowerR.scale.set(1, subScaleY, 1);

  // Thin inset power & heat slit glow
  const h = clamp(heat, 0, 1);
  _workColor.copy(COOL_GLOW).lerp(HOT_GLOW, h);
  if (jolt > 0.05) {
    _workColor.lerp(FLASH_GLOW, jolt * 0.65);
  }
  const flicker = h > 0.75 ? 0.78 + 0.22 * Math.sin(animTime * 28) : 1;
  rig.glowMat.color.copy(_workColor);
  rig.glowMat.emissive.copy(_workColor);
  rig.glowMat.emissiveIntensity = u > 0.06 ? (0.85 + h * 1.35 + jolt * 1.4) * u * flicker : 0;
}

/**
 * Pure geometric front-arc check: returns `true` when an attack originating from `fromPos`
 * approaches TIAMAT (`tiamatPos`) within `±halfArcRad` of `shieldFacingYaw` (TIAMAT's yaw
 * convention: `0 = +Z`, `+PI/2 = +X`).
 *
 * Used for both bullets (protecting front weak spots) and incoming explosives/rockets.
 * Back and wide flank shots outside the arc bypass the shield and still hit normally!
 */
export function isIncomingBlockedByShield(
  tiamatPos: THREE.Vector3,
  shieldFacingYaw: number,
  fromPos: THREE.Vector3 | null | undefined,
  halfArcRad = 1.18, // ~68 deg half-angle (~136 deg total curved tower shield coverage)
): boolean {
  if (!fromPos) return false;
  const dx = fromPos.x - tiamatPos.x;
  const dz = fromPos.z - tiamatPos.z;
  if (dx * dx + dz * dz < 1e-4) return false;
  const incomingYaw = Math.atan2(dx, dz);
  return Math.abs(wrapAngle(incomingYaw - shieldFacingYaw)) <= halfArcRad;
}
