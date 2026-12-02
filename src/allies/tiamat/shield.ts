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
const SCUTUM_CRIMSON = '#8f1913';
const SCUTUM_CRIMSON_DEEP = '#6c120d';
const CLAW_TIP_STEEL = '#aab4be';
const SHELL_BRASS = '#c69a42';

/** Cylinder curvature radius of the deployed scutum (m) — tight enough for unmistakable Roman barrel curve. */
const SHIELD_RADIUS = 0.92;
/** Half-angle of the center slab on the cylinder (~19.5 deg -> 39 deg center span). */
const CENTER_HALF_ARC = 0.34;
/** Angular span of each curved folding flank wing (~31 deg -> ~101 deg total scutum wrap, ~1.42 m chord, ~0.33 m depth). */
const WING_ARC = 0.54;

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
  arcSegs = 12,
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

  const b = Math.min(bevel, thickness * 0.34, height * 0.22);
  const core = Math.max(0.004, height - b * 2);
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

/** Octagonal chamfered slab for the forearm cradle clamp details. */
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

/** Smooth lathed hemispherical Roman *umbo* dome oriented along +Z. */
function umboDomeGeo(outerRadius: number, depth: number, radialSegs = 20): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  // Machined outer collar step -> smooth convex dome -> subtle apex boss
  pts.push(new THREE.Vector2(outerRadius, 0));
  pts.push(new THREE.Vector2(outerRadius, depth * 0.14));
  pts.push(new THREE.Vector2(outerRadius * 0.9, depth * 0.22));
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const theta = t * (Math.PI * 0.5);
    const r = Math.cos(theta) * outerRadius * 0.88;
    const y = depth * 0.22 + Math.sin(theta) * (depth * 0.78);
    pts.push(new THREE.Vector2(Math.max(0.002, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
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

  // ---- 1. Vambrace Forearm Clamp & Curved Crimson Center Field + Umbo ------------------------------------------
  const coreB = new ModelBuilder();

  // Forearm clamping cradle + hydraulic swivel ring (hugs the left gauntlet behind the core shield spine)
  coreB.solid(octoBox(0.36, 0.58, 0.12, 0.03), CHASSIS_OBSIDIAN, { at: [0, 0, -0.14] });
  coreB.cyl(0.16, 0.18, 0.07, 12, PISTON_STEEL, { at: [0, 0, -0.11], rot: [Math.PI / 2, 0, 0] });
  coreB.solid(octoBox(0.38, 0.11, 0.16, 0.02), CHASSIS_IRON, { at: [0, 0.2, -0.16] });
  coreB.solid(octoBox(0.38, 0.11, 0.16, 0.02), CHASSIS_IRON, { at: [0, -0.2, -0.16] });
  for (const sy of [-0.2, 0.2]) {
    for (const sx of [-0.15, 0.15]) {
      coreB.cyl(0.022, 0.022, 0.18, 8, SHELL_BRASS, { at: [sx, sy, -0.16], rot: [Math.PI / 2, 0, 0] });
    }
  }

  // Twin vertical telescoping steel rail housings behind the center slab
  for (const sx of [-0.19, 0.19]) {
    coreB.solid(octoBox(0.075, 0.72, 0.08, 0.015), CHASSIS_IRON, { at: [sx, 0, -0.10] });
    coreB.cyl(0.026, 0.026, 0.74, 10, PISTON_STEEL, { at: [sx, 0, -0.10] });
  }

  // Continuous curved crimson scutum field (outer face) backed by forged obsidian inner liner
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS, 0.056, -CENTER_HALF_ARC, CENTER_HALF_ARC, 0.72, 0.012, 12), SCUTUM_CRIMSON);
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS - 0.052, 0.028, -CENTER_HALF_ARC + 0.012, CENTER_HALF_ARC - 0.012, 0.70, 0.006, 10), CHASSIS_OBSIDIAN);

  // Subtle tapered dark-iron Roman *spina* midrib running vertically through the umbo
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.022, 0.024, -0.044, 0.044, 0.72, 0.006, 4), CHASSIS_IRON);
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.026, 0.014, -0.054, -0.044, 0.70, 0.003, 2), SHELL_BRASS);
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.026, 0.014, 0.044, 0.054, 0.70, 0.003, 2), SHELL_BRASS);

  // Sculpted Roman *Umbo* (central shield boss): curved iron escutcheon + brushed brass collar + smooth steel dome
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.032, 0.036, -0.22, 0.22, 0.38, 0.012, 8), CHASSIS_IRON);
  coreB.solid(curvedPlateGeo(SHIELD_RADIUS + 0.038, 0.020, -0.20, 0.20, 0.34, 0.008, 8), SCUTUM_CRIMSON_DEEP);
  // Brushed brass flanged boss ring + sculpted domed steel umbo + central machined cap
  coreB.cyl(0.155, 0.172, 0.038, 20, SHELL_BRASS, { at: [0, 0, 0.038], rot: [Math.PI / 2, 0, 0] });
  coreB.solid(umboDomeGeo(0.136, 0.145, 20), CHASSIS_MID, { at: [0, 0, 0.048] });
  coreB.cyl(0.038, 0.048, 0.026, 12, SHELL_BRASS, { at: [0, 0, 0.184], rot: [Math.PI / 2, 0, 0] });
  // 4 forged brass diagonal wing-straps radiating from the umbo (classic legionary fulmen motif, curved onto cylinder)
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      const ang = sx * 0.21;
      const rx = Math.sin(ang) * (SHIELD_RADIUS + 0.024);
      const rz = (Math.cos(ang) - 1) * (SHIELD_RADIUS + 0.024);
      const wing = prism([[-0.085, -0.016], [0.085, -0.01], [0.085, 0.01], [-0.085, 0.016]], 0.018, 0.004);
      coreB.solid(wing, SHELL_BRASS, {
        at: [rx, sy * 0.145, rz],
        rot: [0, ang, sx * sy * 0.42],
      });
    }
  }
  // 4 perimeter escutcheon rivets
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      const ang = sx * 0.175;
      coreB.cyl(0.016, 0.016, 0.036, 8, PISTON_STEEL, {
        at: [Math.sin(ang) * (SHIELD_RADIUS + 0.036), sy * 0.14, (Math.cos(ang) - 1) * (SHIELD_RADIUS + 0.036)],
        rot: [Math.PI / 2, 0, -ang],
      });
    }
  }

  // Mechanical brass/steel hinge knuckles tucked neatly along the vertical seams
  const edgeX = Math.sin(CENTER_HALF_ARC) * SHIELD_RADIUS;
  const edgeZ = (Math.cos(CENTER_HALF_ARC) - 1) * SHIELD_RADIUS;
  for (const side of [-1, 1] as const) {
    for (const hy of [-0.24, 0.24]) {
      coreB.cyl(0.028, 0.028, 0.12, 10, SHELL_BRASS, { at: [side * edgeX, hy, edgeZ - 0.028] });
      coreB.cyl(0.018, 0.018, 0.155, 8, PISTON_STEEL, { at: [side * edgeX, hy, edgeZ - 0.028] });
    }
  }

  carriage.add(materials.group(coreB, gearMat));

  // Razor-thin inset vertical glow channels recessed along the center spina above/below the umbo
  addGlowStrip(carriage, curvedPlateGeo(SHIELD_RADIUS + 0.028, 0.009, -0.009, 0.009, 0.155, 0.001, 2), 0, 0.275, 0);
  addGlowStrip(carriage, curvedPlateGeo(SHIELD_RADIUS + 0.028, 0.009, -0.009, 0.009, 0.155, 0.001, 2), 0, -0.275, 0);

  const faceAnchor = new THREE.Object3D();
  faceAnchor.position.set(0, 0, 0.18);
  carriage.add(faceAnchor);

  // ---- 2. Upper Telescoping Curved Crimson Slab (+ Bevelled Roman Brow Rim) ------------------------------------
  const upperSlide = new THREE.Group();
  upperSlide.name = 'tiamat_shield_upper';
  carriage.add(upperSlide);
  const upB = new ModelBuilder();
  const upR = SHIELD_RADIUS - 0.008;
  // Continuous curved crimson upper field + dark backing
  upB.solid(curvedPlateGeo(upR, 0.052, -CENTER_HALF_ARC + 0.004, CENTER_HALF_ARC - 0.004, 0.76, 0.010, 12), SCUTUM_CRIMSON);
  upB.solid(curvedPlateGeo(upR - 0.048, 0.024, -CENTER_HALF_ARC + 0.014, CENTER_HALF_ARC - 0.014, 0.72, 0.005, 10), CHASSIS_OBSIDIAN);
  // Continuing vertical spina midrib tapering into the brow
  upB.solid(curvedPlateGeo(upR + 0.020, 0.022, -0.038, 0.038, 0.64, 0.005, 4), CHASSIS_IRON, { at: [0, -0.04, 0] });
  upB.solid(curvedPlateGeo(upR + 0.024, 0.012, -0.046, -0.038, 0.62, 0.002, 2), SHELL_BRASS, { at: [0, -0.04, 0] });
  upB.solid(curvedPlateGeo(upR + 0.024, 0.012, 0.038, 0.046, 0.62, 0.002, 2), SHELL_BRASS, { at: [0, -0.04, 0] });
  // Continuous bevelled top rim (dark forged iron binding + thin brushed brass edging flanking a shallow eye-peek notch)
  upB.solid(curvedPlateGeo(upR + 0.028, 0.064, -CENTER_HALF_ARC + 0.002, -0.088, 0.092, 0.012, 6), CHASSIS_DARK, { at: [0, 0.355, 0] });
  upB.solid(curvedPlateGeo(upR + 0.028, 0.064, 0.088, CENTER_HALF_ARC - 0.002, 0.092, 0.012, 6), CHASSIS_DARK, { at: [0, 0.355, 0] });
  upB.solid(curvedPlateGeo(upR + 0.034, 0.032, -CENTER_HALF_ARC + 0.002, -0.088, 0.028, 0.006, 6), SHELL_BRASS, { at: [0, 0.388, 0] });
  upB.solid(curvedPlateGeo(upR + 0.034, 0.032, 0.088, CENTER_HALF_ARC - 0.002, 0.028, 0.006, 6), SHELL_BRASS, { at: [0, 0.388, 0] });
  upB.solid(curvedPlateGeo(upR + 0.024, 0.042, -0.095, 0.095, 0.046, 0.008, 4), CHASSIS_IRON, { at: [0, 0.322, 0] });
  // Twin hydraulic telescoping rods sliding down into the core rail sleeves
  for (const sx of [-0.19, 0.19]) {
    upB.cyl(0.024, 0.024, 0.72, 10, PISTON_STEEL, { at: [sx, -0.34, -0.096] });
  }
  upperSlide.add(materials.group(upB, gearMat));
  // Thin curved inset glow line tucked directly beneath the upper bevelled rim
  addGlowStrip(upperSlide, curvedPlateGeo(upR + 0.016, 0.010, -CENTER_HALF_ARC + 0.024, CENTER_HALF_ARC - 0.024, 0.010, 0.001, 10), 0, 0.292, 0);

  // ---- 3. Lower Telescoping Curved Crimson Slab (+ Bevelled Iron Ramming Rim) ----------------------------------
  const lowerSlide = new THREE.Group();
  lowerSlide.name = 'tiamat_shield_lower';
  carriage.add(lowerSlide);
  const loB = new ModelBuilder();
  const loR = SHIELD_RADIUS - 0.008;
  // Continuous curved crimson lower field + dark backing
  loB.solid(curvedPlateGeo(loR, 0.052, -CENTER_HALF_ARC + 0.004, CENTER_HALF_ARC - 0.004, 0.80, 0.010, 12), SCUTUM_CRIMSON);
  loB.solid(curvedPlateGeo(loR - 0.048, 0.024, -CENTER_HALF_ARC + 0.014, CENTER_HALF_ARC - 0.014, 0.76, 0.005, 10), CHASSIS_OBSIDIAN);
  // Continuing vertical spina midrib
  loB.solid(curvedPlateGeo(loR + 0.020, 0.022, -0.038, 0.038, 0.64, 0.005, 4), CHASSIS_IRON, { at: [0, 0.06, 0] });
  loB.solid(curvedPlateGeo(loR + 0.024, 0.012, -0.046, -0.038, 0.62, 0.002, 2), SHELL_BRASS, { at: [0, 0.06, 0] });
  loB.solid(curvedPlateGeo(loR + 0.024, 0.012, 0.038, 0.046, 0.62, 0.002, 2), SHELL_BRASS, { at: [0, 0.06, 0] });
  // Continuous bevelled lower iron shoe + brushed brass trim band
  loB.solid(curvedPlateGeo(loR + 0.028, 0.066, -CENTER_HALF_ARC + 0.002, CENTER_HALF_ARC - 0.002, 0.115, 0.012, 10), CHASSIS_DARK, { at: [0, -0.355, 0] });
  loB.solid(curvedPlateGeo(loR + 0.034, 0.030, -CENTER_HALF_ARC + 0.002, CENTER_HALF_ARC - 0.002, 0.028, 0.006, 10), SHELL_BRASS, { at: [0, -0.292, 0] });
  // 5 forged bevelled steel ramming teeth along the bottom edge (for shield charge/bash!)
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.12;
    const tx = Math.sin(a) * (loR - 0.006);
    const tz = (Math.cos(a) - 1) * (loR - 0.006);
    const tooth = prism([[-0.036, 0.05], [0.036, 0.05], [0.014, -0.068], [-0.014, -0.068]], 0.048, 0.008);
    loB.solid(tooth, CLAW_TIP_STEEL, { at: [tx, -0.435, tz], rot: [0, a, 0] });
  }
  // Twin hydraulic telescoping rods sliding up into the core rail sleeves
  for (const sx of [-0.19, 0.19]) {
    loB.cyl(0.024, 0.024, 0.72, 10, PISTON_STEEL, { at: [sx, 0.34, -0.096] });
  }
  lowerSlide.add(materials.group(loB, gearMat));
  // Thin curved inset glow line above the lower brass rim
  addGlowStrip(lowerSlide, curvedPlateGeo(loR + 0.016, 0.010, -CENTER_HALF_ARC + 0.024, CENTER_HALF_ARC - 0.024, 0.010, 0.001, 10), 0, -0.264, 0);

  // ---- 4. Left & Right Folding Curved Flank Wings (continuous cylindrical crimson arc + bevelled outer rim) ----
  const buildWing = (side: -1 | 1): { pivot: THREE.Group; upper: THREE.Group; lower: THREE.Group } => {
    const pivot = new THREE.Group();
    pivot.name = side < 0 ? 'tiamat_shield_wing_R' : 'tiamat_shield_wing_L';
    pivot.position.set(side * edgeX, 0, edgeZ - 0.016);
    carriage.add(pivot);

    const aStart = side > 0 ? CENTER_HALF_ARC : -(CENTER_HALF_ARC + WING_ARC);
    const aEnd = side > 0 ? CENTER_HALF_ARC + WING_ARC : -CENTER_HALF_ARC;
    const shiftX = -side * edgeX;
    const shiftZ = -edgeZ + 0.016;

    const shiftGeo = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      g.translate(shiftX, 0, shiftZ);
      return g;
    };

    // Outer perimeter vertical iron & brass rim angles
    const rimIronA0 = side > 0 ? aEnd - 0.088 : aStart;
    const rimIronA1 = side > 0 ? aEnd : aStart + 0.088;
    const rimBrassA0 = side > 0 ? aEnd - 0.118 : aStart + 0.088;
    const rimBrassA1 = side > 0 ? aEnd - 0.088 : aStart + 0.118;
    const glowRimA0 = side > 0 ? aEnd - 0.138 : aStart + 0.126;
    const glowRimA1 = side > 0 ? aEnd - 0.126 : aStart + 0.138;

    // Wing center section: continuous crimson field with bevelled outer rim (no boxy horizontal collars!)
    const wB = new ModelBuilder();
    const wR = SHIELD_RADIUS - 0.004;
    wB.solid(shiftGeo(curvedPlateGeo(wR, 0.052, aStart, aEnd, 0.72, 0.010, 10)), SCUTUM_CRIMSON);
    wB.solid(shiftGeo(curvedPlateGeo(wR - 0.048, 0.024, aStart + 0.012, aEnd - 0.012, 0.68, 0.005, 8)), CHASSIS_OBSIDIAN);
    // Bevelled dark-iron outer edge binding + thin brushed brass inlay strip
    wB.solid(shiftGeo(curvedPlateGeo(wR + 0.024, 0.062, rimIronA0, rimIronA1, 0.72, 0.010, 3)), CHASSIS_DARK);
    wB.solid(shiftGeo(curvedPlateGeo(wR + 0.022, 0.024, rimBrassA0, rimBrassA1, 0.72, 0.004, 2)), SHELL_BRASS);
    // Inner structural gusset ribs behind wing (concave side)
    wB.solid(shiftGeo(curvedPlateGeo(wR - 0.062, 0.028, aStart + 0.04, aEnd - 0.04, 0.085, 0.005, 6)), CHASSIS_IRON, { at: [0, 0.22, 0] });
    wB.solid(shiftGeo(curvedPlateGeo(wR - 0.062, 0.028, aStart + 0.04, aEnd - 0.04, 0.085, 0.005, 6)), CHASSIS_IRON, { at: [0, -0.22, 0] });
    pivot.add(materials.group(wB, gearMat));

    // Thin curved vertical inset glow line tracing inside the brass outer rim
    addGlowStrip(pivot, shiftGeo(curvedPlateGeo(wR + 0.015, 0.010, glowRimA0, glowRimA1, 0.68, 0.001, 2)), 0, 0, 0);

    // Wing upper telescoping sub-flap
    const upper = new THREE.Group();
    pivot.add(upper);
    const wuB = new ModelBuilder();
    const wuR = wR - 0.008;
    wuB.solid(shiftGeo(curvedPlateGeo(wuR, 0.048, aStart + 0.004, aEnd - 0.004, 0.74, 0.010, 10)), SCUTUM_CRIMSON);
    wuB.solid(shiftGeo(curvedPlateGeo(wuR - 0.044, 0.022, aStart + 0.014, aEnd - 0.014, 0.70, 0.005, 8)), CHASSIS_OBSIDIAN);
    // Continuous top & outer curved bevelled rim meeting the center brow flush
    wuB.solid(shiftGeo(curvedPlateGeo(wuR + 0.026, 0.060, aStart + 0.002, aEnd - 0.002, 0.092, 0.012, 8)), CHASSIS_DARK, { at: [0, 0.345, 0] });
    wuB.solid(shiftGeo(curvedPlateGeo(wuR + 0.032, 0.030, aStart + 0.002, aEnd - 0.002, 0.028, 0.006, 8)), SHELL_BRASS, { at: [0, 0.378, 0] });
    wuB.solid(shiftGeo(curvedPlateGeo(wuR + 0.024, 0.058, rimIronA0, rimIronA1, 0.74, 0.010, 3)), CHASSIS_DARK);
    wuB.solid(shiftGeo(curvedPlateGeo(wuR + 0.022, 0.022, rimBrassA0, rimBrassA1, 0.70, 0.004, 2)), SHELL_BRASS, { at: [0, -0.02, 0] });
    // Corner brass boss rivet where top & side rims meet
    const cornerA = side > 0 ? aEnd - 0.048 : aStart + 0.048;
    wuB.cyl(0.020, 0.020, 0.034, 8, SHELL_BRASS, {
      at: [Math.sin(cornerA) * (wuR + 0.026) + shiftX, 0.345, (Math.cos(cornerA) - 1) * (wuR + 0.026) + shiftZ],
      rot: [Math.PI / 2, 0, -cornerA],
    });
    upper.add(materials.group(wuB, gearMat));
    // Thin inset glow continuation along upper rim + vertical side rim
    const topGlowA0 = side > 0 ? aStart + 0.016 : aStart + 0.132;
    const topGlowA1 = side > 0 ? aEnd - 0.132 : aEnd - 0.016;
    addGlowStrip(upper, shiftGeo(curvedPlateGeo(wuR + 0.015, 0.010, topGlowA0, topGlowA1, 0.010, 0.001, 8)), 0, 0.282, 0);
    addGlowStrip(upper, shiftGeo(curvedPlateGeo(wuR + 0.015, 0.010, glowRimA0, glowRimA1, 0.56, 0.001, 2)), 0, -0.01, 0);

    // Wing lower telescoping sub-flap
    const lower = new THREE.Group();
    pivot.add(lower);
    const wlB = new ModelBuilder();
    const wlR = wR - 0.008;
    wlB.solid(shiftGeo(curvedPlateGeo(wlR, 0.048, aStart + 0.004, aEnd - 0.004, 0.78, 0.010, 10)), SCUTUM_CRIMSON);
    wlB.solid(shiftGeo(curvedPlateGeo(wlR - 0.044, 0.022, aStart + 0.014, aEnd - 0.014, 0.74, 0.005, 8)), CHASSIS_OBSIDIAN);
    // Continuous bottom & outer curved bevelled rim meeting the center ramming shoe flush
    wlB.solid(shiftGeo(curvedPlateGeo(wlR + 0.026, 0.062, aStart + 0.002, aEnd - 0.002, 0.115, 0.012, 8)), CHASSIS_DARK, { at: [0, -0.345, 0] });
    wlB.solid(shiftGeo(curvedPlateGeo(wlR + 0.032, 0.028, aStart + 0.002, aEnd - 0.002, 0.028, 0.006, 8)), SHELL_BRASS, { at: [0, -0.282, 0] });
    wlB.solid(shiftGeo(curvedPlateGeo(wlR + 0.024, 0.058, rimIronA0, rimIronA1, 0.78, 0.010, 3)), CHASSIS_DARK);
    wlB.solid(shiftGeo(curvedPlateGeo(wlR + 0.022, 0.022, rimBrassA0, rimBrassA1, 0.72, 0.004, 2)), SHELL_BRASS, { at: [0, 0.02, 0] });
    // Corner brass rivet + flanking ramming tooth
    wlB.cyl(0.020, 0.020, 0.034, 8, SHELL_BRASS, {
      at: [Math.sin(cornerA) * (wlR + 0.026) + shiftX, -0.345, (Math.cos(cornerA) - 1) * (wlR + 0.026) + shiftZ],
      rot: [Math.PI / 2, 0, -cornerA],
    });
    const tA = (aStart + aEnd) * 0.5;
    const tooth = prism([[-0.036, 0.048], [0.036, 0.048], [0.014, -0.066], [-0.014, -0.066]], 0.046, 0.008);
    wlB.solid(tooth, CLAW_TIP_STEEL, {
      at: [Math.sin(tA) * (wlR - 0.006) + shiftX, -0.42, (Math.cos(tA) - 1) * (wlR - 0.006) + shiftZ],
      rot: [0, tA, 0],
    });
    lower.add(materials.group(wlB, gearMat));
    // Thin inset glow continuation along lower rim + vertical side rim
    addGlowStrip(lower, shiftGeo(curvedPlateGeo(wlR + 0.015, 0.010, topGlowA0, topGlowA1, 0.010, 0.001, 8)), 0, -0.256, 0);
    addGlowStrip(lower, shiftGeo(curvedPlateGeo(wlR + 0.015, 0.010, glowRimA0, glowRimA1, 0.58, 0.001, 2)), 0, 0.02, 0);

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
