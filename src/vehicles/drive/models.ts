/**
 * High-detail procedural PBR 3D models for the player-driveable fleet.
 *
 * Conventions (matching src/enemies/vehicles/models.ts & loft.ts):
 *   - Nose along +Z, Up along +Y, Left along +X.
 *   - Every model sits on y = 0 at rest (wheels/tracks/skids grounded; Viper skiff floats on repulsors).
 *   - Uses VehicleBuilder (`textures.ts`) for cached 512x512 procedural PBR maps (riveted armor panels,
 *     brushed metal/diamond plate, deep knobby tire treads, woven carbon, glossy tinted canopies) while
 *     retaining rotating steered wheels, independent turrets, recoiling
 *     barrels, spinning rotors, hydraulic outriggers, emissive lights/afterburners, and visible articulated
 *     rider sockets (`riders.ts`) ready for solo & multi-seat co-op!
 */
import * as THREE from 'three';
import { ModelBuilder, type ModelMaterials } from '../../progression/modelkit';
import { warthogModel } from '../../progression/callins/warthog';
import type { CapturedAirframe } from '../../progression/callins/airframe';
import type { VehicleKind } from '../../campaign/types';
import { CHIN_GUN, GUNSHIP_AIRFRAME, gunshipTailGroup, groundHull, readGroundHull, PINTLE, PINTLE_GUN, TURRET_RING, TRUNNION, CANNON_MUZZLE } from '../../enemies/vehicles/models';
import { AEGIS_CUPOLA, aegisHowitzer, HOWITZER_MUZZLE } from './guns';
import { M134, type GunSpec } from '../guns';
import { UTILITY_AIRFRAME } from '../utilityModel';
import { jetSkin, swingWing } from '../jetSkins';
import { bubble, foil, shell, pipe } from '../aero';
import { hull } from '../loft';
import { VehicleBuilder, upgradeModelToPbrArmor } from './textures';
import { buildRiderRig, type RiderRig } from './riders';
import type { DriveVehicleId } from './types';

export interface VehicleModelRig {
  readonly root: THREE.Group;
  readonly body: THREE.Group;
  readonly turret: THREE.Group | null;
  readonly barrel: THREE.Group | null;
  readonly barrelBaseZ: number;
  readonly subTurret: THREE.Group | null;
  readonly cupola?: THREE.Group | null;
  readonly tracks?: readonly (readonly [THREE.Object3D, THREE.Object3D])[];
  readonly wheelsFront: THREE.Object3D[];
  readonly wheelsRear: THREE.Object3D[];
  readonly rotorMain: THREE.Group | null;
  readonly rotorTail: THREE.Group | null;
  readonly outriggers: THREE.Group[];
  readonly boostGlow: THREE.Object3D[];
  readonly resupplyRing: THREE.Mesh | null;
  readonly muzzles: Readonly<Record<'main' | 'coax' | 'podLeft' | 'podRight' | 'roof' | 'front' | 'rear', THREE.Object3D>>;
  readonly meshes: THREE.Object3D[];
  /** Visible articulated seated operator models indexed by `seatIndex` (co-op multi-seat ready). */
  readonly riders: readonly RiderRig[];
  /** Base Y offset of `body` relative to `root` (preserved during hover/bob sync). */
  readonly bodyBaseY?: number;
  /** Exterior canopy/turret parts hidden while in 1P so the camera never clips into vehicle geometry. */
  readonly fpHideParts?: THREE.Object3D[];
  /** Downward VTOL thruster cones visible when hovering in VTOL mode (Harrier / Warthog). */
  readonly vtolGlow?: THREE.Object3D[];
  /** Pivoting variable-geometry swing wings (Lancer: sweep smoothly backward with airspeed!). */
  readonly wingsLeft?: THREE.Group;
  readonly wingsRight?: THREE.Group;
  /** Animated 2D thrust-vectoring exhaust nozzle groups (F-22 Raptor). */
  readonly nozzles?: THREE.Group[];
  /** Giant trailing fuel-torch plumes for Lancer's [Q] Dump-and-Burn special! */
  readonly dumpBurnGlow?: THREE.Object3D[];
  /** Retractable tricycle landing gear group (hidden automatically once airborne above 3.2m). */
  readonly landingGear?: THREE.Group;
  /** Animated ventral internal bomb-bay door hinges (Lancer triple bays; each carries `userData.side = 1 | -1`). */
  readonly bombBayDoors?: THREE.Object3D[];
}

const ALONG_X: readonly [number, number, number] = [0, 0, Math.PI / 2];
const ALONG_Z: readonly [number, number, number] = [Math.PI / 2, 0, 0];

const TYRE = '#1a1d21';
const TYRE_LUG = '#282c32';
const RIM = '#5a636e';
const BOLT = '#b6c2cc';
const STEEL = '#262c33';
const GUNMETAL = '#39414a';
const GLASS = '#0e2230';
const CHROME = '#c4cfd9';
const BRAKE_RED = '#c9332b';
const SPRING_YELLOW = '#e0a92b';

function makeMarker(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

const wheelTemplates = new WeakMap<ModelMaterials, Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }[]>>();

/** High-detail knobby off-road / sport wheel with PBR vulcanized tread, spoked alloy rim, brake disc & caliper. */
function makeWheelGroup(materials: ModelMaterials, radius: number, width: number, rimColor: string): THREE.Group {
  let byKey = wheelTemplates.get(materials);
  if (!byKey) {
    byKey = new Map();
    wheelTemplates.set(materials, byKey);
  }
  const key = `${radius}:${width}:${rimColor}`;
  let parts = byKey.get(key);
  if (!parts) {
    const b = new VehicleBuilder();
    // Round vulcanized knobby tire carcass + subtle sidewall shoulder bevels
    b.cyl(radius, radius, width, 24, TYRE, { rot: ALONG_X }, 'tread');
    b.cyl(radius * 0.88, radius * 0.88, width + 0.025, 20, '#1f2328', { rot: ALONG_X }, 'tread');
    // Recessed alloy wheel barrel & inner brake rotor
    b.cyl(radius * 0.62, radius * 0.62, width + 0.04, 16, rimColor, { rot: ALONG_X }, 'metal');
    b.cyl(radius * 0.54, radius * 0.54, width + 0.055, 16, '#1a1f25', { rot: ALONG_X }, 'metal');
    b.cyl(radius * 0.42, radius * 0.42, width * 0.45, 14, '#8d97a1', { rot: ALONG_X }, 'metal'); // ventilated brake disc
    b.box(width * 0.58, radius * 0.24, radius * 0.16, BRAKE_RED, { at: [0, radius * 0.34, radius * 0.24] }, 'metal'); // painted caliper
    b.cyl(radius * 0.24, radius * 0.24, width + 0.1, 12, STEEL, { rot: ALONG_X }, 'metal');

    // 5 machined alloy rim spokes + lug nuts
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      b.box(width + 0.07, radius * 0.46, radius * 0.1, rimColor, {
        at: [0, Math.cos(a) * radius * 0.34, Math.sin(a) * radius * 0.34],
        rot: [a, 0, 0],
      }, 'metal');
      b.cyl(0.028, 0.028, width + 0.115, 6, BOLT, {
        at: [0, Math.cos(a) * radius * 0.16, Math.sin(a) * radius * 0.16],
        rot: ALONG_X,
      }, 'metal');
    }

    // 12 sculpted off-road tread blocks so tire rotation reads cleanly at every speed
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const shift = i % 2 === 0 ? width * 0.12 : -width * 0.12;
      b.box(width * 0.72, radius * 0.13, radius * 0.2, TYRE_LUG, {
        at: [shift, Math.cos(a) * radius * 0.96, Math.sin(a) * radius * 0.96],
        rot: [a, 0, 0],
      }, 'tread');
    }
    const built = b.build(materials);
    parts = [];
    for (const child of built.children) {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        parts.push({ geometry: m.geometry, material: m.material as THREE.Material });
      }
    }
    byKey.set(key, parts);
  }
  const group = new THREE.Group();
  group.userData.treadWidth = width;
  for (const p of parts) {
    const mesh = new THREE.Mesh(p.geometry, p.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

// Follow the tire shoulder with a rolled lip, leaving an open wheel well.
function fender(b: VehicleBuilder, x: number, y: number, z: number, r: number, width: number, paint: string) {
  const arc = new THREE.Shape();
  arc.absarc(0, 0, r + 0.05, 0.46, Math.PI - 0.46, false);
  arc.absarc(0, 0, r, Math.PI - 0.46, 0.46, true);
  arc.closePath();
  const cover = new THREE.ExtrudeGeometry(arc, { depth: width, curveSegments: 10, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 });
  b.solid(cover, paint, {at:[x-width/2,y,z],rot:[0,Math.PI/2,0]});
}

function collectMeshes(root: THREE.Object3D): THREE.Object3D[] {
  const list: THREE.Object3D[] = [];
  root.traverse(o => {
    if ((o as THREE.Mesh).isMesh) list.push(o);
  });
  return list;
}

// =================================================================================================
// 1. JACKAL — 4WD Dune Technical (Sand Tan + Slate + Amber Racing Stripes + Rollcage + Roof Rotary)
// =================================================================================================

function buildJackal(materials: ModelMaterials): VehicleModelRig {
  const SAND = '#c9a268';
  const SAND_LIGHT = '#dbb982';
  const SAND_DARK = '#8e6e42';
  const AMBER = '#f59e0b';

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const b = new VehicleBuilder();
  // Heavy tubular desert chassis skid-plate, frame rails & coilover shocks
  b.box(1.5, 0.22, 4.4, STEEL, { at: [0, 0.68, 0] }, 'metal');
  b.box(1.75, 0.14, 0.9, GUNMETAL, { at: [0, 0.56, 2.15], rot: [-0.42, 0, 0] }, 'metal'); // front bash skid
  // Sculpted hood & cowl (lofted hull)
  b.solid(hull([
    { z: 0.45, w: 1.05, top: 1.48, bottom: 0.78 },
    { z: 1.55, w: 1.0, top: 1.38, bottom: 0.78 },
    { z: 2.52, w: 0.88, top: 1.15, bottom: 0.82 },
  ]), SAND, {}, 'armor');
  // Racing stripe, slatted radiator grille, winch drum & hood scoop
  b.box(0.46, 0.04, 1.8, AMBER, { at: [0, 1.39, 1.42], rot: [0.12, 0, 0] }, 'armor');
  b.box(0.54, 0.14, 0.75, GUNMETAL, { at: [0, 1.46, 1.15] }, 'metal');
  b.box(0.44, 0.07, 0.06, '#14171b', { at: [0, 1.46, 1.53] }, 'carbon'); // scoop intake vent
  b.box(1.18, 0.26, 0.08, '#171b20', { at: [0, 1.02, 2.51] }, 'metal'); // front grille housing
  for (let i = -2; i <= 2; i++) {
    b.box(1.12, 0.025, 0.1, GUNMETAL, { at: [0, 0.94 + (i + 2) * 0.045, 2.53] }, 'metal');
  }
  b.cyl(0.11, 0.11, 0.46, 12, CHROME, { at: [0, 0.86, 2.68], rot: ALONG_X }, 'metal'); // front winch drum
  // Bull-bar, headlights, suspension shocks & desert fenders
  b.box(1.95, 0.12, 0.12, GUNMETAL, { at: [0, 0.84, 2.66] }, 'metal');
  b.box(1.65, 0.08, 0.08, GUNMETAL, { at: [0, 1.24, 2.58] }, 'metal');
  for (const s of [-1, 1]) {
    b.box(0.08, 0.54, 0.08, GUNMETAL, { at: [s * 0.74, 1.02, 2.62] }, 'metal');
    b.glow(new THREE.BoxGeometry(0.32, 0.12, 0.06), '#fff1c1', 3.2, { at: [s * 0.64, 1.08, 2.52] });
    b.glow(new THREE.BoxGeometry(0.24, 0.1, 0.06), '#ff3b30', 2.6, { at: [s * 0.86, 1.12, -2.54] });
    // Flared desert fenders + fender bolt lips
    fender(b, s * 1.15, 0.56, 1.58, 0.63, 0.54, SAND_DARK);
    fender(b, s * 1.17, 0.59, -1.48, 0.67, 0.54, SAND_DARK);
    b.solid(
      pipe(
        [
          [s * 0.93, 0.89, 1.01],
          [s * 1.21, 0.68, 0.73],
          [s * 1.21, 0.68, -0.65],
          [s * 0.94, 0.9, -0.94],
        ],
        0.052,
      ),
      STEEL,
      {},
      'metal',
    );
    // Visible desert coilover suspension shocks inside wheel arches
    b.cyl(0.055, 0.055, 0.52, 10, SPRING_YELLOW, { at: [s * 0.96, 0.9, 1.58], rot: [0, 0, s * 0.24] }, 'armor');
    b.cyl(0.055, 0.055, 0.52, 10, SPRING_YELLOW, { at: [s * 0.96, 0.92, -1.48], rot: [0, 0, s * 0.22] }, 'armor');
    // Twin forward hood bumper MGs with flash hiders
    b.cyl(0.045, 0.055, 0.95, 10, STEEL, { at: [s * 0.54, 1.28, 2.28], rot: ALONG_Z }, 'metal');
    b.cyl(0.062, 0.052, 0.12, 10, GUNMETAL, { at: [s * 0.54, 1.28, 2.74], rot: ALONG_Z }, 'metal');
    // Side wing mirrors
    b.box(0.22, 0.12, 0.06, GUNMETAL, { at: [s * 1.12, 1.52, 0.52] }, 'metal');
  }
  // Open-air armored cockpit tub, interior dashboard, steering wheel & twin bucket seats
  b.box(1.96, 0.39, 1.45, SAND_LIGHT, { at: [0, 1.01, -0.05] }, 'armor');
  b.box(1.68, 0.36, 0.34, '#20252b', { at: [0, 1.42, 0.44] }, 'carbon'); // dashboard cowl
  b.glow(new THREE.BoxGeometry(0.42, 0.1, 0.04), '#38e8ff', 2.2, { at: [0.42, 1.46, 0.28] }); // digital cluster
  b.cyl(0.032, 0.032, 0.28, 8, STEEL, { at: [0.42, 1.46, 0.38], rot: [1.15, 0, 0] }, 'metal'); // steering column
  b.solid(new THREE.TorusGeometry(0.16, 0.025, 8, 16), '#1d2126', { at: [0.42, 1.52, 0.28], rot: [-0.42, 0, 0] }, 'carbon', true); // steering wheel
  for (const sx of [-0.42, 0.42]) {
    b.box(0.46, 0.12, 0.48, '#23282f', { at: [sx, 1.26, -0.14] }, 'carbon'); // seat cushion
    b.box(0.44, 0.56, 0.12, '#23282f', { at: [sx, 1.56, -0.38], rot: [-0.14, 0, 0] }, 'carbon'); // backrest
  }
  for (const s of [-1, 1]) {
    // Rear roll-cage struts & diamond-plate side step bars
    b.solid(
      shell(
        [
          [-0.67, 0.065, 1.31, 0.87],
          [-0.29, 0.085, 1.22, 0.81],
          [0.47, 0.067, 1.38, 0.86],
        ],
        0.42,
      ),
      SAND_DARK,
      { at: [s * 0.95, 0, 0] },
    );
    b.cyl(0.035, 0.035, 0.38, 12, STEEL, { at: [s * 1.04, 1.27, 0.19], rot: ALONG_Z });
    b.box(0.18, 0.07, 1.75, STEEL, { at: [s * 1.1, 0.66, 0.05] }, 'metal');
  }
  // Rear truck bed + spare desert tire + jerrycan + ammo crate + twin nitro exhaust pipes
  b.box(1.94, 0.56, 1.75, SAND, { at: [0, 1.12, -1.65] }, 'armor');
  b.box(1.72, 0.14, 1.56, GUNMETAL, { at: [0, 0.94, -1.62] }, 'metal');
  b.box(0.24, 0.44, 0.34, '#a83228', { at: [-0.72, 1.24, -1.88] }, 'armor'); // red fuel jerrycan
  b.box(0.42, 0.3, 0.56, '#4c5b3f', { at: [0.64, 1.16, -1.85] }, 'armor'); // green ammo crate
  b.cyl(0.5, 0.5, 0.28, 18, TYRE, { at: [0, 1.32, -2.35], rot: [0.72, 0, 0] }, 'tread');
  b.cyl(0.28, 0.28, 0.31, 12, RIM, { at: [0, 1.32, -2.35], rot: [0.72, 0, 0] }, 'metal');
  for (const s of [-1, 1]) {
    b.cyl(0.07, 0.09, 0.65, 10, GUNMETAL, { at: [s * 0.56, 0.92, -2.52], rot: ALONG_Z }, 'metal');
  }
  // Turret ring mount on rear deck
  b.solid(new THREE.TorusGeometry(0.56, 0.07, 10, 22), GUNMETAL, { at: [0, 2.18, -0.78], rot: [Math.PI / 2, 0, 0] }, 'metal', true);
  body.add(b.build(materials));

  // Front windshield, A-pillars, roof rails & amber lightbar (hidden in 1P driver view for zero clipping)
  const fpB = new VehicleBuilder();
  fpB.solid(
    shell(
      [
        [0.25, 0.85, 2.1, 2.04],
        [0.32, 0.92, 2.06, 1.91],
        [0.63, 0.96, 1.58, 1.36],
        [0.68, 0.89, 1.47, 1.38],
      ],
      0.44,
    ),
    GLASS,
    {},
    'canopy',
  );
  for (const s of [-1, 1]) {
    fpB.solid(
      pipe(
        [
          [s * 0.96, 1.19, 0.73],
          [s * 0.94, 1.73, 0.55],
          [s * 0.92, 2.13, 0.26],
          [s * 0.92, 2.16, -0.68],
          [s * 0.93, 2.05, -0.97],
          [s * 0.99, 1.19, -1.9],
        ],
        0.065,
        20,
      ),
      GUNMETAL,
      {},
      'metal',
    );
    fpB.cyl(0.055, 0.055, 1.1, 12, GUNMETAL, { at: [s * 0.93, 1.64, -0.77] });
  }
  fpB.cyl(0.055, 0.055, 1.84, 10, CHROME, { at: [0, 2.16, 0.26], rot: ALONG_X }, 'metal');
  fpB.cyl(0.055, 0.055, 1.84, 10, CHROME, { at: [0, 2.16, -0.82], rot: ALONG_X }, 'metal');
  fpB.glow(new THREE.BoxGeometry(1.36, 0.09, 0.1), '#ffbe3b', 3.4, { at: [0, 2.24, 0.26] });
  const fpHideGroup = fpB.build(materials);
  body.add(fpHideGroup);

  // Nitro boost exhaust flame cones (toggled when boosting)
  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const fb = new ModelBuilder();
    fb.glow(new THREE.ConeGeometry(0.14, 0.85, 8), '#38e8ff', 4.5, { at: [0, 0, -0.4], rot: [-Math.PI / 2, 0, 0] });
    const g = materials.group(fb);
    g.position.set(s * 0.56, 0.92, -2.85);
    g.visible = false;
    body.add(g);
    boostGlow.push(g);
  }

  // Roof Novel Twin-Barrel Dual-Belt Combo Turret (.50-cal HMG + 40mm AGL, rotates independently!)
  const turret = new THREE.Group();
  turret.position.set(0, 2.22, -0.78);
  body.add(turret);
  const tb = new VehicleBuilder();
  // Monolithic twin-channel combo receiver + angled gun shield with viewport
  tb.box(0.56, 0.36, 0.72, GUNMETAL, { at: [0, 0.24, 0] }, 'metal');
  tb.box(0.22, 0.14, 0.62, STEEL, { at: [-0.14, 0.42, 0.02] }, 'metal'); // left .50-cal breech cowl
  tb.box(0.24, 0.16, 0.56, STEEL, { at: [0.14, 0.43, 0.04] }, 'metal'); // right 40mm AGL breech cowl
  tb.box(0.92, 0.52, 0.07, SAND_DARK, { at: [0, 0.36, 0.46], rot: [-0.22, 0, 0] }, 'armor'); // armored shield
  tb.box(0.28, 0.14, 0.09, GLASS, { at: [0, 0.5, 0.44], rot: [-0.22, 0, 0] }, 'canopy'); // viewport
  // Right flank: olive .50-cal ammo box + visible brass bullet belt (facing +Z forward in exterior vehicle space)
  tb.box(0.22, 0.26, 0.36, '#434b35', { at: [0.42, 0.2, -0.04] }, 'armor');
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    tb.cyl(0.018, 0.02, 0.18, 6, '#c59d45', { at: [0.36 - t * 0.14, 0.34 + Math.sin(t * Math.PI * 0.7) * 0.08, 0.02], rot: ALONG_Z }, 'metal');
  }
  // Left flank: amber-striped 40mm grenade box + visible chunky gold 40mm grenade belt
  tb.box(0.24, 0.28, 0.34, SAND_DARK, { at: [-0.43, 0.2, -0.02] }, 'armor');
  tb.box(0.03, 0.06, 0.26, AMBER, { at: [-0.56, 0.22, -0.02] }, 'armor');
  for (let i = 0; i < 3; i++) {
    const t = i / 2;
    tb.cyl(0.032, 0.032, 0.15, 8, '#e8a82e', { at: [-0.36 + t * 0.14, 0.35 + Math.sin(t * Math.PI * 0.7) * 0.08, 0.02], rot: ALONG_Z }, 'metal');
  }
  // Dual spade handles at rear of receiver
  for (const s of [-1, 1]) {
    tb.cyl(0.024, 0.024, 0.22, 8, STEEL, { at: [s * 0.18, 0.24, -0.38] }, 'metal');
  }
  turret.add(tb.build(materials));

  const barrel = new THREE.Group();
  barrel.position.set(0, 0.32, 0.44);
  turret.add(barrel);
  const bb = new VehicleBuilder();
  // 2 Distinct side-by-side barrels bridged by twin-bore clamps (novel combo silhouette!)
  // Right (+X in +Z forward space): long heavy .50-cal barrel + cooling shroud + wedge brake
  bb.cyl(0.058, 0.062, 0.56, 10, GUNMETAL, { at: [0.11, 0.02, 0.34], rot: ALONG_Z }, 'metal');
  bb.cyl(0.034, 0.036, 1.38, 10, STEEL, { at: [0.11, 0.02, 0.74], rot: ALONG_Z }, 'metal');
  bb.box(0.11, 0.075, 0.18, GUNMETAL, { at: [0.11, 0.02, 1.46] }, 'metal');
  // Left (-X in +Z forward space): thick wide-bore 40mm Smart-AGL barrel + radiator rings + diffuser
  bb.cyl(0.062, 0.066, 0.96, 12, GUNMETAL, { at: [-0.11, 0.01, 0.54], rot: ALONG_Z }, 'metal');
  for (const rz of [0.36, 0.54, 0.72, 0.88]) {
    bb.cyl(0.078, 0.078, 0.035, 12, AMBER, { at: [-0.11, 0.01, rz], rot: ALONG_Z }, 'armor');
  }
  bb.cyl(0.078, 0.068, 0.14, 12, STEEL, { at: [-0.11, 0.01, 1.06], rot: ALONG_Z }, 'metal');
  // Twin-bore barrel clamps bridging both barrels
  for (const cz of [0.32, 0.76]) {
    bb.box(0.32, 0.1, 0.08, STEEL, { at: [0, 0.015, cz] }, 'metal');
  }
  barrel.add(bb.build(materials));

  // 4 Independent Big Off-Road Wheels
  const wheelsFront: THREE.Group[] = [];
  const wheelsRear: THREE.Group[] = [];
  const wRad = 0.56;
  const wWid = 0.42;
  for (const s of [-1, 1]) {
    const wf = makeWheelGroup(materials, wRad, wWid, AMBER);
    wf.position.set(s * 1.18, wRad, 1.58);
    root.add(wf);
    wheelsFront.push(wf);

    const wr = makeWheelGroup(materials, wRad * 1.06, wWid * 1.08, AMBER);
    wr.position.set(s * 1.2, wRad * 1.06, -1.48);
    root.add(wr);
    wheelsRear.push(wr);
  }

  // Visible co-op ready crew: Seat 0 seated driver inside open cab + Seat 1 roof gunner rotating with turret!
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0.42, 1.4, -0.16], posture: 'seated', scale: 0.96 }),
    buildRiderRig(materials, { seatIndex: 1, parent: turret, at: [0, -0.22, -0.84], posture: 'gunner', scale: 0.95 }),
  ];

  const mRoof = makeMarker(barrel, 0, 0, 1.42);
  const mCoax = makeMarker(body, 0, 1.28, 2.8);
  const mMain = makeMarker(body, 0, 1.08, 2.75);
  return {
    root,
    body,
    turret,
    barrel,
    barrelBaseZ: 0.44,
    subTurret: null,
    wheelsFront,
    wheelsRear,
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    resupplyRing: null,
    fpHideParts: [fpHideGroup],
    riders,
    muzzles: { main: mMain, coax: mCoax, podLeft: mMain, podRight: mMain, roof: mRoof, front: mMain, rear: mRoof },
    meshes: collectMeshes(root),
  };
}

// =================================================================================================
// 2. AEGIS — split-track assault chassis
// =================================================================================================

const AEGIS_PLATE = '#c9cdc6';
const AEGIS_FRAME = '#344252';
const AEGIS_MARK = '#ff7123';
const AEGIS_LENS = '#49dcff';

function aegisTrack(b: VehicleBuilder, side: number, front: boolean) {
  const x = side * 1.58;
  const z = front ? 1.85 : -1.85;
  // Each belt wraps two sprockets with a recessed road wheel between them.
  for (const y of [0.07, 0.95]) {
    b.box(0.8, 0.1, 2.2, TYRE, { at: [x, y, z] }, 'tread');
    for (let i = -4; i <= 4; i++) {
      b.box(0.84, 0.13, 0.13, GUNMETAL, { at: [x, y, z + i * 0.245] }, 'tread');
    }
  }
  for (const end of [-1, 1]) {
    for (let i = -5; i <= 5; i++) {
      const a = i * Math.PI / 10;
      b.box(0.84, 0.13, 0.1, GUNMETAL, {
        at: [x, 0.51 + 0.44 * Math.sin(a), z + end * (1.1 + 0.44 * Math.cos(a))],
        rot: [-end * a, 0, 0],
      }, 'tread');
    }
  }
  for (const offset of [-1.1, 0, 1.1]) {
    const wheelZ = z + offset;
    b.cyl(0.44, 0.44, 0.8, 20, TYRE, { at: [x, 0.51, wheelZ], rot: ALONG_X }, 'tread');
    b.cyl(0.31, 0.31, 0.83, 12, RIM, { at: [x, 0.51, wheelZ], rot: ALONG_X });
    b.cyl(0.24, 0.24, 0.85, 10, STEEL, { at: [x, 0.51, wheelZ], rot: ALONG_X });
    b.cyl(0.12, 0.14, 0.88, 8, offset ? RIM : AEGIS_MARK, { at: [x, 0.51, wheelZ], rot: ALONG_X });
  }
  // Overhanging prow, cut back at the central suspension joint.
  b.solid(hull([
    { z: -1.58, w: 0.4, top: 1.38, bottom: 0.91 },
    { z: -1.12, w: 0.54, top: 1.68, bottom: 0.57 },
    { z: 0.74, w: 0.54, top: 1.61, bottom: 0.57 },
    { z: 1.74, w: 0.49, top: 1.32, bottom: 0.78 },
    { z: 1.85, w: 0.39, top: 1.21, bottom: 1.01 },
  ]), front ? AEGIS_PLATE : AEGIS_FRAME, { at: [x, 0, z], rot: [0, front ? 0 : Math.PI, 0] });
  const outer = side * 2.125;
  b.box(0.035, 0.27, 1.62, STEEL, { at: [outer, 1.1, z] }, 'metal');
  for (let i = 0; i < 3; i++) {
    b.box(0.05, 0.28, 0.15, AEGIS_MARK, { at: [outer, 1.1, z + 0.09 + i * 0.25], rot: [0.38, 0, 0] });
  }
  if (front) {
    b.box(0.74, 0.19, 0.18, STEEL, { at: [x, 1.17, 3.63] }, 'metal');
    b.glow(new THREE.BoxGeometry(0.58, 0.068, 0.04), AEGIS_LENS, 2.6, { at: [x, 1.18, 3.73] });
  } else {
    b.box(0.62, 0.14, 1.48, TYRE, { at: [x, 1.62, -1.76] }, 'metal');
    for (let i = 0; i < 6; i++) {
      b.box(0.58, 0.08, 0.12, RIM, { at: [x, 1.7, -2.36 + i * 0.24], rot: [0.36, 0, 0] }, 'metal');
    }
    b.glow(new THREE.BoxGeometry(0.44, 0.07, 0.04), '#ff381c', 2, { at: [x, 1.13, -3.7] });
  }
}

function buildAegis(materials: ModelMaterials): VehicleModelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const b = new VehicleBuilder();
  b.solid(hull([
    { z: -3.48, w: 1.29, top: 1.59, bottom: 0.69 },
    { z: -2.4, w: 1.42, top: 1.72, bottom: 0.46 },
    { z: 1.48, w: 1.42, top: 1.72, bottom: 0.46 },
    { z: 3.28, w: 1.07, top: 1.06, bottom: 0.79 },
  ]), AEGIS_FRAME);
  b.solid(hull([
    { z: 1.42, w: 0.84, top: 1.75, bottom: 1.46 },
    { z: 3.36, w: 0.55, top: 1.12, bottom: 0.89 },
  ]), AEGIS_PLATE);
  b.box(0.27, 0.04, 2.02, AEGIS_MARK, { at: [0, 1.44, 2.39], rot: [0.314, 0, 0] });
  b.box(0.81, 0.17, 0.45, STEEL, { at: [0, 1.69, 1.93] }, 'metal');
  b.glow(new THREE.BoxGeometry(0.64, 0.065, 0.04), AEGIS_LENS, 2, { at: [0, 1.71, 2.16] });
  for (const s of [-1, 1]) {
    aegisTrack(b, s, true);
    aegisTrack(b, s, false);
    b.cyl(0.32, 0.32, 0.8, 10, STEEL, { at: [s * 1.61, 1.12, 0], rot: ALONG_X });
    b.cyl(0.21, 0.21, 0.1, 10, AEGIS_MARK, { at: [s * 2, 1.12, 0], rot: ALONG_X });
    b.cyl(0.13, 0.13, 0.12, 8, TYRE, { at: [s * 2, 1.12, 0], rot: ALONG_X });
    // Turbine outlets align with the two boost plumes.
    b.cyl(0.37, 0.31, 0.42, 10, RIM, { at: [s * 0.88, 1.22, -3.42], rot: ALONG_Z });
    b.cyl(0.26, 0.26, 0.05, 10, TYRE, { at: [s * 0.88, 1.22, -3.63], rot: ALONG_Z });
    b.glow(new THREE.TorusGeometry(0.19, 0.035, 5, 12), '#ff6321', 2.4, { at: [s * 0.88, 1.22, -3.66] });
  }
  // Twin cooling fans behind the turret ring, recessed under crossbars.
  for (const s of [-1, 1]) {
    const x = s * 0.49;
    b.cyl(0.43, 0.46, 0.13, 12, RIM, { at: [x, 1.66, -2.91] });
    b.cyl(0.37, 0.37, 0.08, 12, TYRE, { at: [x, 1.7, -2.91] });
    for (let i = -2; i <= 2; i++) {
      b.box(0.78 - i * i * 0.06, 0.04, 0.052, GUNMETAL, { at: [x, 1.75, -2.91 + i * 0.14] }, 'metal');
    }
    b.box(0.14, 0.41, 0.09, AEGIS_MARK, { at: [s * 0.31, 1.12, -3.49], rot: [0, 0, -s * 0.43] });
  }
  b.cyl(1.12, 1.25, 0.17, 16, STEEL, { at: [0, 1.77, -0.15] });
  // Stretch only the chassis lengthwise so the turret stays round as it slews.
  body.scale.setScalar(1.12);
  const chassis = b.build(materials);
  chassis.scale.z = 1.07;
  body.add(chassis);

  // Turbine overdrive rear glow
  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const fb = new ModelBuilder();
    fb.glow(new THREE.ConeGeometry(0.24, 1.1, 8), '#ff8c38', 4.2, { at: [0, 0, -0.5], rot: [-Math.PI / 2, 0, 0] });
    const g = materials.group(fb);
    g.position.set(s * 0.88, 1.22, -3.65 * chassis.scale.z);
    g.visible = false;
    body.add(g);
    boostGlow.push(g);
  }

  // Heavy Composite Wedge Turret (360° independent slew!)
  const turret = new THREE.Group();
  turret.position.set(0, 1.78, -0.15);
  body.add(turret);
  const tb = new VehicleBuilder();
  tb.solid(hull([
    { z: -2.39, w: 0.96, top: 0.94, bottom: 0.32 },
    { z: -1.52, w: 1.38, top: 1.15, bottom: 0.08 },
    { z: 0.55, w: 1.25, top: 1.15, bottom: 0.08 },
    { z: 1.58, w: 0.68, top: 0.89, bottom: 0.22 },
  ]), AEGIS_FRAME);
  // Split cheek armour leaves a deep notch for the elevating howitzer.
  for (const s of [-1, 1]) {
    const x = s * 1.17;
    tb.solid(hull([
      { z: -2.16, w: 0.34, top: 1.11, bottom: 0.47 },
      { z: -1.28, w: 0.61, top: 1.24, bottom: 0.18 },
      { z: 0.46, w: 0.61, top: 1.19, bottom: 0.18 },
      { z: 1.75, w: 0.48, top: 0.84, bottom: 0.22 },
      { z: 2.17, w: 0.31, top: 0.59, bottom: 0.39 },
    ]), AEGIS_PLATE, { at: [x, 0, 0] });
    tb.box(0.055, 0.28, 1.58, STEEL, { at: [s * 1.78, 0.69, -0.39] }, 'metal');
    for (let i = 0; i < 5; i++) {
      tb.box(0.075, 0.24, 0.084, RIM, { at: [s * 1.78, 0.69, -0.96 + i * 0.19], rot: [0.36, 0, 0] }, 'metal');
    }
    tb.box(0.27, 0.045, 1.36, AEGIS_MARK, { at: [x, 1.02, 1.1], rot: [0.265, 0, 0] });
    tb.box(0.53, 0.21, 0.2, STEEL, { at: [x, 0.57, 2.09] }, 'metal');
    tb.glow(new THREE.BoxGeometry(0.41, 0.065, 0.025), AEGIS_LENS, 2.6, { at: [x, 0.58, 2.2] });
    // Raised smoke launchers at the back of each shoulder.
    for (let i = 0; i < 3; i++) {
      const atX = s * (0.97 + i * 0.2);
      tb.cyl(0.096, 0.096, 0.46, 10, STEEL, { at: [atX, 1.26, -1.54], rot: [0.52, 0, -s * 0.24] });
      tb.cyl(0.072, 0.072, 0.05, 10, TYRE, { at: [atX + s * 0.055, 1.46, -1.43], rot: [0.52, 0, -s * 0.24] });
    }
    tb.box(0.97, 0.54, 0.39, STEEL, { at: [s * 0.55, 0.65, -2.39] }, 'metal');
    for (let i = 0; i < 3; i++) {
      tb.box(0.84, 0.08, 0.09, RIM, { at: [s * 0.55, 0.5 + i * 0.15, -2.59], rot: [-0.38, 0, 0] }, 'metal');
    }
    tb.box(0.14, 0.44, 0.06, AEGIS_MARK, { at: [s * 1.13, 0.79, -2.17] });
  }
  tb.box(0.56, 0.35, 0.64, STEEL, { at: [0.65, 1.26, 0.38] }, 'metal');
  tb.glow(new THREE.BoxGeometry(0.43, 0.12, 0.025), AEGIS_LENS, 3, { at: [0.65, 1.31, 0.71] });
  turret.add(tb.build(materials));

  // Commander Cupola + 20mm AA Autocannon + TOW ATGM tube
  const subTurret = new THREE.Group();
  subTurret.position.set(-0.55, 1.14, -0.52);
  turret.add(subTurret);
  const sb = new VehicleBuilder();
  sb.cyl(0.48, 0.54, 0.32, 16, AEGIS_FRAME, { at: [0, 0.16, 0] }, 'armor');
  subTurret.add(sb.build(materials));
  const cupola = exteriorMount(materials, AEGIS_CUPOLA);
  cupola.position.y = 0.46;
  subTurret.add(cupola);

  // 105 mm howitzer and coaxial machine gun share a recoil cradle.
  const barrel = new THREE.Group();
  barrel.position.set(0, 0.64, 1.65);
  turret.add(barrel);
  const bb = new VehicleBuilder();
  bb.cyl(0.45, 0.45, 1.16, 12, STEEL, { at: [0, 0, 0], rot: ALONG_X });
  bb.cyl(0.34, 0.4, 0.64, 12, GUNMETAL, { at: [0, 0, 0.27], rot: ALONG_Z });
  aegisHowitzer(bb, 1);
  bb.cyl(0.046, 0.062, 1.25, 10, STEEL, { at: [0.46, 0.04, 0.85], rot: ALONG_Z });
  barrel.add(bb.build(materials));

  // Seat 1 commander peeking from cupola hatch when manned
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 1, parent: subTurret, at: [0, 0.04, -0.26], posture: 'cockpit', scale: 0.88 }),
  ];

  const mMain = makeMarker(barrel, 0, 0, HOWITZER_MUZZLE);
  const mCoax = makeMarker(barrel, 0.46, 0.04, 1.5);
  const mRoof = makeMarker(cupola, ...AEGIS_CUPOLA.muzzle);
  return {
    root,
    body,
    turret,
    barrel,
    barrelBaseZ: 1.65,
    subTurret,
    cupola,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    resupplyRing: null,
    riders,
    muzzles: { main: mMain, coax: mCoax, podLeft: mMain, podRight: mMain, roof: mRoof, front: mMain, rear: mRoof },
    meshes: collectMeshes(root),
    fpHideParts: [turret, barrel],
  };
}

// =================================================================================================
// 3. KESTREL — Twin-Turbine Attack Gunship (Stealth Charcoal + Crimson Stripes + Hydra Pods + Chin Gun)
// =================================================================================================

function buildKestrel(materials: ModelMaterials): VehicleModelRig {
  const CHARCOAL = '#282f37';
  const SLATE = '#3e4854';
  const CRIMSON = '#dc2626';
  const CANOPY = '#9c7830';
  const OPTIC = '#38e8ff';

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const b = new VehicleBuilder();
  b.solid(
    shell(
      [
        [-6.86, 0.18, 1.88, 1.42],
        [-4.34, 0.39, 1.97, 1.26],
        [-2.83, 0.62, 2.17, 0.97],
        [-1.4, 1, 2.46, 0.69],
        [0.72, 1.03, 2.42, 0.68],
        [1.89, 0.87, 2.11, 0.65],
        [3.1, 0.64, 1.57, 0.74],
        [4.17, 0.29, 1.14, 0.84],
      ],
      0.74,
    ),
    CHARCOAL,
  );
  bubble(
    b,
    [
      [-0.06, 0.47, 2.46, 1.65],
      [0.67, 0.69, 2.81, 1.52],
      [1.28, 0.74, 2.76, 1.44],
      [1.89, 0.68, 2.48, 1.32],
      [2.52, 0.59, 2.12, 1.25],
      [3.03, 0.46, 1.81, 1.19],
      [3.61, 0.26, 1.34, 0.96],
    ],
    CANOPY,
    [1, 3, 5],
  );
  b.sphere(0.3, STEEL, { at: [0, 1.02, 4.18] }, 'metal');
  b.glow(new THREE.CircleGeometry(0.14, 12), OPTIC, 3.4, { at: [0, 1.02, 4.46] });
  // Twin turbine engine nacelles, intakes, weapon wings & crimson stripes
  for (const s of [-1, 1]) {
    b.solid(
      shell([
        [-2.22, 0.29, 2.41, 1.94],
        [-1.53, 0.46, 2.54, 1.73],
        [0.38, 0.48, 2.59, 1.72],
        [0.91, 0.36, 2.5, 1.82],
      ]),
      SLATE,
      { at: [s * 1.11, 0, 0] },
    );
    b.solid(new THREE.TorusGeometry(0.293, 0.049, 7, 20), RIM, { at: [s * 1.11, 2.16, 0.92] }, 'metal');
    b.cyl(0.28, 0.28, 0.09, 20, TYRE, { at: [s * 1.11, 2.16, 0.902], rot: ALONG_Z });
    foil(
      b,
      s,
      [
        [0.78, 1.55, -0.54, 1.65, 0.31],
        [3.07, 0.81, -0.48, 1.34, 0.16],
        [3.36, 0.76, -0.46, 1.29, 0.12],
      ],
      [SLATE, RIM, CHARCOAL, CRIMSON],
    );
    // 70mm Hydra 19-tube Rocket Pods + dual Hellfire rails on wingtips
    b.cyl(0.32, 0.34, 1.85, 16, GUNMETAL, { at: [s * 2.25, 1.16, 0.62], rot: ALONG_Z }, 'metal');
    b.glow(new THREE.CircleGeometry(0.24, 12), '#ff9e3b', 2.2, { at: [s * 2.25, 1.16, 1.56] });
    b.cyl(0.12, 0.12, 1.95, 10, CRIMSON, { at: [s * 3.15, 1.16, 0.55], rot: ALONG_Z }, 'armor');
    // Landing skids / rugged gear struts
    b.solid(
      pipe(
        [
          [s * 1.25, 0.21, -1.97],
          [s * 1.25, 0.12, -1.69],
          [s * 1.25, 0.12, 1.92],
          [s * 1.25, 0.17, 2.31],
          [s * 1.25, 0.36, 2.66],
        ],
        0.065,
      ),
      STEEL,
      {},
      'metal',
    );
    for (const z of [-0.85, 1.25])
      b.solid(
        pipe(
          [
            [s * 1.25, 0.12, z],
            [s * 1.17, 0.41, z],
            [s * 0.66, 1.05, z],
          ],
          0.08,
        ),
        RIM,
        {},
        'metal',
      );
    foil(
      b,
      s,
      [
        [0, -5.17, -6.43, 1.72, 0.17],
        [1.37, -5.92, -6.48, 1.66, 0.08],
      ],
      [SLATE, RIM, CHARCOAL, CRIMSON],
    );
  }
  foil(
    b,
    1,
    [
      [1.34, -5.36, -6.89, 0, 0.33],
      [2.26, -5.95, -7.04, 0, 0.22],
      [3.12, -6.46, -7.22, 0, 0.16],
      [3.42, -6.63, -7.23, 0, 0.09],
    ],
    [CHARCOAL, SLATE, STEEL, CRIMSON],
    Math.PI / 2,
  );
  b.cyl(0.12, 0.15, 0.46, 14, RIM, { at: [0.08, 2.88, -6.58], rot: ALONG_X });
  // Rotor mast housing & swashplate collar
  b.cyl(0.24, 0.36, 0.72, 14, GUNMETAL, { at: [0, 2.86, 0.15] }, 'metal');
  b.cyl(0.42, 0.42, 0.1, 14, CHROME, { at: [0, 3.06, 0.15] }, 'metal');
  body.add(b.build(materials));

  // Twin rear turbine afterburner glows
  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const fb = new ModelBuilder();
    fb.glow(new THREE.ConeGeometry(0.24, 1.35, 8), '#ff7b2e', 4.4, { at: [0, 0, -0.6], rot: [-Math.PI / 2, 0, 0] });
    const g = materials.group(fb);
    g.position.set(s * 1.15, 2.14, -2.12);
    g.visible = false;
    body.add(g);
    boostGlow.push(g);
  }

  // Spinning 4-blade Main Rotor
  const rotorMain = new THREE.Group();
  rotorMain.position.set(0, 3.24, 0.15);
  body.add(rotorMain);
  const mb = new VehicleBuilder();
  mb.cyl(0.36, 0.36, 0.2, 14, STEEL, {}, 'metal');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    mb.box(0.34, 0.04, 6.2, GUNMETAL, { at: [Math.sin(a) * 3.1, 0, Math.cos(a) * 3.1], rot: [0, a, 0] }, 'carbon');
    mb.box(0.35, 0.045, 0.45, CRIMSON, { at: [Math.sin(a) * 5.95, 0, Math.cos(a) * 5.95], rot: [0, a, 0] }, 'armor');
  }
  rotorMain.add(mb.build(materials));

  // Spinning Tail Rotor
  const rotorTail = new THREE.Group();
  rotorTail.position.set(0.28, 2.88, -6.58);
  body.add(rotorTail);
  const trb = new VehicleBuilder();
  trb.cyl(0.14, 0.14, 0.16, 10, STEEL, { rot: ALONG_X }, 'metal');
  trb.box(0.04, 2.1, 0.18, GUNMETAL, {}, 'carbon');
  trb.box(0.04, 0.18, 2.1, GUNMETAL, {}, 'carbon');
  rotorTail.add(trb.build(materials));

  // Articulating Chin 30mm Chain Gun Turret
  const turret = new THREE.Group();
  turret.position.set(0, 0.64, 3.22);
  body.add(turret);
  const barrel = new THREE.Group();
  turret.add(barrel);
  const cb = new VehicleBuilder();
  cb.box(0.36, 0.32, 0.56, GUNMETAL, { at: [0, -0.1, 0] }, 'metal');
  cb.cyl(0.055, 0.068, 1.65, 10, STEEL, { at: [0, -0.14, 0.95], rot: ALONG_Z }, 'metal');
  barrel.add(cb.build(materials));

  // Tandem cockpit pilot + gunner silhouettes
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0, 1.95, 0.98], posture: 'cockpit', scale: 0.82 }),
    buildRiderRig(materials, { seatIndex: 1, parent: body, at: [0, 1.66, 2.12], posture: 'cockpit', scale: 0.78 }),
  ];

  const mMain = makeMarker(barrel, 0, -0.14, 1.85);
  const mPodLeft = makeMarker(body, 2.25, 1.16, 1.75);
  const mPodRight = makeMarker(body, -2.25, 1.16, 1.75);
  return {
    root,
    body,
    turret,
    barrel,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain,
    rotorTail,
    outriggers: [],
    boostGlow,
    resupplyRing: null,
    riders,
    muzzles: { main: mMain, coax: mMain, podLeft: mPodLeft, podRight: mPodRight, roof: mMain, front: mMain, rear: mMain },
    meshes: collectMeshes(root),
    fpHideParts: [turret],
  };
}

// =================================================================================================
// 4. VIPER — Repulsor Jet-Skiff (Burnt Crimson + Carbon + Cyan Repulsor Rings + Twin Jet Intakes)
// =================================================================================================

function buildViper(materials: ModelMaterials): VehicleModelRig {
  const CRIMSON = '#b91c1c';
  const CRIMSON_BRIGHT = '#ef4444';
  const CARBON = '#1f252d';
  const TITANIUM = '#94a3b8';
  const CYAN = '#38e8ff';

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const b = new VehicleBuilder();
  // Razor-sleek aerodynamic jet-bike fairing lofted from jet tail to needle nose
  b.solid(hull([
    { z: -2.05, w: 0.42, top: 0.96, bottom: 0.44 },
    { z: -0.95, w: 0.56, top: 1.06, bottom: 0.38 },
    { z: 0.45, w: 0.64, top: 1.18, bottom: 0.36 },
    { z: 1.55, w: 0.52, top: 0.98, bottom: 0.46 },
    { z: 2.38, w: 0.22, top: 0.68, bottom: 0.52 },
  ]), CRIMSON, {}, 'armor');
  // Woven carbon spine saddle + glossy sculpted windscreen + HUD dash + twin handlebars
  b.solid(
    shell([
      [-1.54, 0.13, 1.17, 0.83],
      [-1.19, 0.37, 1.23, 0.88],
      [-0.55, 0.3, 1.19, 0.94],
      [0.26, 0.18, 1.23, 0.95],
    ]),
    CARBON,
    {},
    'carbon',
  );
  bubble(
    b,
    [
      [0.35, 0.28, 1.51, 1.06],
      [0.56, 0.34, 1.52, 1.02],
      [1.08, 0.32, 1.29, 0.93],
      [1.53, 0.19, 1.03, 0.79],
    ],
    GLASS,
    [0],
    0.018,
  );
  b.glow(new THREE.BoxGeometry(0.28, 0.06, 0.04), CYAN, 2.8, { at: [0, 1.22, 0.54] });
  for (const s of [-1, 1]) {
    // Swept forward stabilization outrigger fins + twin 20mm pulse blasters
    b.solid(
      hull([
        { z: -1.35, w: 0.2, top: 0.78, bottom: 0.42 },
        { z: 0.65, w: 0.22, top: 0.82, bottom: 0.36 },
        { z: 2.08, w: 0.14, top: 0.68, bottom: 0.48 },
      ]),
      CARBON,
      { at: [s * 0.72, 0, 0] },
      'carbon',
    );
    b.solid(
      shell([
        [-1.71, 0.06, 0.85, 0.64],
        [-0.82, 0.18, 0.92, 0.58],
        [0.7, 0.18, 0.83, 0.56],
        [1.91, 0.04, 0.68, 0.55],
      ]),
      CRIMSON_BRIGHT,
      { at: [s * 0.79, 0, 0] },
    );
    for (let i = 0; i < 5; i++) b.box(0.15, 0.05, 0.047, STEEL, { at: [s * 0.79, 0.904, -0.8 + i * 0.12], rot: [0.22, s * 0.25, 0] }, 'metal');
    b.cyl(0.055, 0.065, 1.15, 12, TITANIUM, { at: [s * 0.72, 0.64, 2.12], rot: ALONG_Z }, 'metal');
    b.glow(new THREE.CircleGeometry(0.06, 10), CYAN, 3.8, { at: [s * 0.72, 0.64, 2.71] });
    // Handlebar grips & foot stirrups
    b.cyl(0.032, 0.032, 0.46, 10, TITANIUM, { at: [s * 0.36, 1.16, 0.36], rot: [0, s * -0.32, Math.PI / 2] }, 'metal');
    b.box(0.18, 0.05, 0.32, TITANIUM, { at: [s * 0.44, 0.62, -0.05] }, 'metal');
    // Swept rear twin stabilizer tailfins
    foil(
      b,
      s,
      [
        [0.9, -0.66, -1.93, -0.19, 0.19],
        [1.48, -1.87, -2.25, -0.19, 0.06],
      ],
      [CRIMSON_BRIGHT, TITANIUM, CARBON, CARBON],
      1.24,
    );
    // Rear twin jet thruster nozzles
    b.cyl(0.18, 0.22, 0.48, 14, TITANIUM, { at: [s * 0.26, 0.68, -2.14], rot: ALONG_Z }, 'metal');
    b.glow(new THREE.CircleGeometry(0.16, 12), CYAN, 3.6, { at: [s * 0.26, 0.68, -2.39], rot: [0, Math.PI, 0] });
  }
  // Glowing cyan underside repulsor levitation rings (front & rear)
  b.glow(new THREE.TorusGeometry(0.46, 0.055, 8, 20), CYAN, 3.8, { at: [0, 0.34, 1.08], rot: [Math.PI / 2, 0, 0] });
  b.glow(new THREE.TorusGeometry(0.44, 0.055, 8, 20), CYAN, 3.8, { at: [0, 0.34, -1.05], rot: [Math.PI / 2, 0, 0] });
  b.glow(new THREE.BoxGeometry(0.36, 0.09, 0.08), '#ffffff', 3.6, { at: [0, 0.74, 2.34] });
  body.add(b.build(materials));

  // Mach boost afterburner plumes
  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const fb = new ModelBuilder();
    fb.glow(new THREE.ConeGeometry(0.18, 1.65, 8), CYAN, 4.8, { at: [0, 0, -0.8], rot: [-Math.PI / 2, 0, 0] });
    const g = materials.group(fb);
    g.position.set(s * 0.26, 0.68, -2.36);
    g.visible = false;
    body.add(g);
    boostGlow.push(g);
  }

  // 2 visible riders: Pilot straddling the hover-bike + rear pillion gunner!
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0, 1.14, -0.24], posture: 'straddle' }),
    buildRiderRig(materials, { seatIndex: 1, parent: body, at: [0, 1.17, -0.86], posture: 'pillion' }),
  ];

  const mMain = makeMarker(body, 0, 0.64, 2.75);
  const mRear = makeMarker(body, 0, 1.38, -1.25);
  return {
    root,
    body,
    turret: null,
    barrel: null,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    resupplyRing: null,
    riders,
    muzzles: { main: mMain, coax: mMain, podLeft: mMain, podRight: mMain, roof: mMain, front: mMain, rear: mRear },
    meshes: collectMeshes(root),
  };
}

// =================================================================================================
// 5. BASTION — 6×6 Armored Guntruck (Ochre + Steel V-Plow + 4 Hydraulic Outriggers + Twin Turrets)
// =================================================================================================

function buildBastion(materials: ModelMaterials): VehicleModelRig {
  const OCHRE = '#a1824d';
  const OCHRE_DARK = '#725a32';
  const PLATE = '#384048';
  const HAZARD = '#eab308';
  const GREEN = '#22c55e';

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const b = new VehicleBuilder();
  // Massive 6x6 ladder chassis & armored belly
  b.box(2.4, 0.42, 7.6, STEEL, { at: [0, 0.86, 0] }, 'metal');
  // Sloped armored engine bonnet & heavy cab
  b.solid(hull([
    { z: 0.9, w: 1.48, top: 2.78, bottom: 1.02 },
    { z: 2.45, w: 1.46, top: 2.66, bottom: 1.02 },
    { z: 3.1, w: 1.38, top: 2.02, bottom: 1.02 },
    { z: 4.1, w: 1.26, top: 1.78, bottom: 1.02 },
  ]), OCHRE, {}, 'armor');
  // Armored engine hood louvers
  for (let i = 0; i < 4; i++) {
    b.box(1.56, 0.05, 0.14, STEEL, { at: [0, 1.94 - i * 0.04, 3.16 + i * 0.22], rot: [0.22, 0, 0] }, 'metal');
  }
  // Massive welded V-shaped steel Ramming Plow at the nose!
  b.solid(
    shell(
      [
        [4.01, 1.08, 1.51, 0.56],
        [4.56, 0.3, 1.54, 0.39],
        [4.78, 0.14, 1.46, 0.36],
      ],
      0.45,
    ),
    HAZARD,
  );
  for (const s of [-1, 1]) {
    b.solid(
      shell(
        [
          [-0.15, 0.86, 1.53, 0.54],
          [0.06, 0.86, 1.51, 0.41],
          [0.18, 0.85, 0.62, 0.36],
        ],
        0.31,
      ),
      PLATE,
      { at: [s * 0.82, 0, 4.37], rot: [0, s * 0.33, 0] },
    );
    for (let j = 0; j < 5; j++) {
      b.cyl(0.046, 0.046, 0.12, 8, RIM, { at: [s * (0.37 + j * 0.276), 0.57, 4.71 - j * 0.096], rot: ALONG_Z });
      b.box(0.09, 0.78, 0.08, OCHRE_DARK, { at: [s * (0.37 + j * 0.276), 0.99, 4.61 - j * 0.096], rot: [-0.11, s * 0.33, 0] });
    }
    fender(b, s * 1.46, 0.68, 2.65, 0.76, 0.58, OCHRE_DARK);
    for (const z of [-1.25, -2.85]) fender(b, s * 1.49, 0.68, z, 0.76, 0.58, OCHRE_DARK);
    for (const z of [-3.51, -2.6, -1.69, -0.78, 0.13]) {
      b.solid(
        shell(
          [
            [-0.39, 0.061, 2.27, 1.52],
            [-0.28, 0.104, 2.35, 1.48],
            [0.31, 0.104, 2.35, 1.48],
            [0.4, 0.06, 2.27, 1.52],
          ],
          0.46,
        ),
        OCHRE,
        { at: [s * 1.61, 0, z] },
      );
      b.box(0.09, 0.085, 0.34, STEEL, { at: [s * 1.71, 2.2, z] }, 'metal');
    }
    b.glow(new THREE.BoxGeometry(0.36, 0.16, 0.08), '#fff0b8', 3.2, { at: [s * 0.98, 1.56, 4.12] });
    // Heavy steel exhaust stacks behind cab
    b.cyl(0.11, 0.12, 2.15, 12, GUNMETAL, { at: [s * 1.56, 2.15, 0.65] }, 'metal');
    // Armored weapon deck side-walls + resupply medical/ammo lockers
    b.box(0.24, 1.35, 4.6, OCHRE_DARK, { at: [s * 1.48, 1.72, -1.65] }, 'armor');
    b.box(0.08, 0.1, 4.4, HAZARD, { at: [s * 1.706, 1.68, -1.65] }, 'armor');
    b.glow(new THREE.BoxGeometry(0.05, 0.18, 0.48), GREEN, 2.6, { at: [s * 1.72, 1.98, -0.65] });
    // Bumper twin HMGs
    b.cyl(0.05, 0.06, 1.0, 10, STEEL, { at: [s * 0.84, 1.48, 4.45], rot: ALONG_Z }, 'metal');
  }
  // Armored weapon deck floor & rear bulkhead
  b.box(2.85, 0.28, 4.7, PLATE, { at: [0, 1.24, -1.65] }, 'metal');
  b.box(2.96, 1.28, 0.28, OCHRE_DARK, { at: [0, 1.74, -3.98] }, 'armor');
  body.add(b.build(materials));

  // Slotted armored windshield visor + cab beacon (hidden in 1P so driver & gunner views never clip!)
  const fpB = new VehicleBuilder();
  fpB.box(1.99, 0.66, 0.1, GLASS, { at: [0, 2.34, 2.86], rot: [-0.79, 0, 0] }, 'canopy');
  for (let i = -2; i <= 2; i++) {
    fpB.box(0.06, 0.73, 0.14, PLATE, { at: [i * 0.48, 2.34, 2.9], rot: [-0.79, 0, 0] }, 'metal');
  }
  for (const s of [-1, 1]) {
    fpB.solid(
      shell(
        [
          [1.26, 0.07, 2.33, 1.91],
          [1.49, 0.09, 2.42, 1.85],
          [2.23, 0.09, 2.36, 1.85],
          [2.61, 0.06, 2.16, 1.92],
        ],
        0.49,
      ),
      GLASS,
      { at: [s * 1.38, 0, 0] },
      'canopy',
    );
  }
  fpB.glow(new THREE.CylinderGeometry(0.18, 0.24, 0.22, 12), GREEN, 3.0, { at: [0, 2.94, 1.75] });
  const fpHideGroup = fpB.build(materials);
  body.add(fpHideGroup);

  // Boost exhaust glows
  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const fb = new ModelBuilder();
    fb.glow(new THREE.ConeGeometry(0.2, 0.95, 8), '#ff9e3b', 4.0, { at: [0, 0.45, 0] });
    const g = materials.group(fb);
    g.position.set(s * 1.56, 3.24, 0.65);
    g.visible = false;
    body.add(g);
    boostGlow.push(g);
  }

  // 4 Animated Hydraulic Stabilizer Outriggers (swing out & lock to ground when Deployed via [Q]!)
  const outriggers: THREE.Group[] = [];
  const outriggerSpots: readonly (readonly [number, number])[] = [
    [1.58, 1.85], [-1.58, 1.85], [1.58, -3.15], [-1.58, -3.15],
  ];
  for (const [ox, oz] of outriggerSpots) {
    const side = Math.sign(ox);
    const og = new THREE.Group();
    og.position.set(ox, 1.02, oz);
    const ob = new VehicleBuilder();
    ob.box(0.86, 0.22, 0.34, HAZARD, { at: [side * 0.42, 0, 0] }, 'armor');
    ob.box(0.28, 1.12, 0.32, GUNMETAL, { at: [side * 0.86, -0.45, 0] }, 'metal');
    ob.box(0.56, 0.14, 0.56, STEEL, { at: [side * 0.86, -1.0, 0] }, 'metal');
    og.add(ob.build(materials));
    og.rotation.z = side * 1.15;
    body.add(og);
    outriggers.push(og);
  }

  // Glowing ground resupply aura ring (visible when Deployed via [Q])
  const ringGeo = new THREE.RingGeometry(13.2, 14.0, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const resupplyRing = new THREE.Mesh(ringGeo, ringMat);
  resupplyRing.position.set(0, 0.12, 0);
  resupplyRing.visible = false;
  root.add(resupplyRing);

  // Front Twin 20mm Vulcan Turret (over cab roof)
  const turret = new THREE.Group();
  turret.position.set(0, 2.86, 1.05);
  body.add(turret);
  const tb = new VehicleBuilder();
  tb.cyl(0.66, 0.74, 0.36, 16, PLATE, { at: [0, 0.18, 0] }, 'metal');
  tb.box(0.92, 0.52, 0.84, OCHRE, { at: [0, 0.54, 0] }, 'armor');
  turret.add(tb.build(materials));

  const barrel = new THREE.Group();
  barrel.position.set(0, 0.56, 0.48);
  turret.add(barrel);
  const bb = new VehicleBuilder();
  for (const s of [-1, 1]) {
    bb.cyl(0.085, 0.095, 1.65, 12, STEEL, { at: [s * 0.34, 0, 0.82], rot: ALONG_Z }, 'metal');
    bb.cyl(0.11, 0.11, 0.16, 12, HAZARD, { at: [s * 0.34, 0, 1.38], rot: ALONG_Z }, 'armor');
  }
  barrel.add(bb.build(materials));

  // Rear Quad 35mm Flak / Siege Mortar Turret (in armored bed)
  const subTurret = new THREE.Group();
  subTurret.position.set(0, 2.15, -2.15);
  body.add(subTurret);
  const sb = new VehicleBuilder();
  sb.cyl(0.82, 0.92, 0.45, 16, PLATE, { at: [0, 0.22, 0] }, 'metal');
  sb.box(1.18, 0.64, 1.05, OCHRE_DARK, { at: [0, 0.68, -0.05] }, 'armor');
  for (const sx of [-0.34, 0.34]) {
    for (const sy of [-0.14, 0.16]) {
      sb.cyl(0.055, 0.068, 2.15, 10, STEEL, { at: [sx, 0.72 + sy, 1.35], rot: ALONG_Z }, 'metal');
    }
  }
  sb.cyl(0.16, 0.18, 1.35, 12, HAZARD, { at: [0, 1.12, 0.55], rot: [Math.PI / 2 - 0.38, 0, 0] }, 'armor');
  subTurret.add(sb.build(materials));

  // 6 Heavy 6×6 Armored Wheels
  const wheelsFront: THREE.Group[] = [];
  const wheelsRear: THREE.Group[] = [];
  const wRad = 0.68;
  const wWid = 0.48;
  for (const s of [-1, 1]) {
    const wf = makeWheelGroup(materials, wRad, wWid, OCHRE_DARK);
    wf.position.set(s * 1.48, wRad, 2.65);
    root.add(wf);
    wheelsFront.push(wf);

    for (const rz of [-1.25, -2.85]) {
      const wr = makeWheelGroup(materials, wRad, wWid, OCHRE_DARK);
      wr.position.set(s * 1.48, wRad, rz);
      root.add(wr);
      wheelsRear.push(wr);
    }
  }

  // Rear deck flak gunner visible behind the armored flak mount when Seat 2 is manned!
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 2, parent: subTurret, at: [0, 0.16, -0.92], posture: 'gunner', scale: 0.94 }),
  ];

  const mFront = makeMarker(barrel, 0, 0, 1.72);
  const mRear = makeMarker(subTurret, 0, 0.72, 2.55);
  const mCoax = makeMarker(body, 0, 1.48, 4.95);
  return {
    root,
    body,
    turret,
    barrel,
    barrelBaseZ: 0.48,
    subTurret,
    wheelsFront,
    wheelsRear,
    rotorMain: null,
    rotorTail: null,
    outriggers,
    boostGlow,
    resupplyRing,
    fpHideParts: [fpHideGroup],
    riders,
    muzzles: { main: mCoax, coax: mCoax, podLeft: mFront, podRight: mFront, roof: mFront, front: mFront, rear: mRear },
    meshes: collectMeshes(root),
  };
}

// =============================================================================
// 6. NOMAD — Unarmed 4WD Combat Quad ATV (Nimble Jumper + 2-Up Co-op Saddle!)
// =============================================================================
function buildQuad(materials: ModelMaterials): VehicleModelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const b = new VehicleBuilder();
  const OLIVE = '#4d5d3d';
  const TAN = '#b69c6d';
  const ACCENT = '#9cff57';

  // Rugged tubular chassis, bash skidplate, footboards & engine cooling block
  b.box(0.86, 0.24, 1.85, STEEL, { at: [0, 0.56, 0] }, 'metal');
  b.box(0.74, 0.14, 0.65, GUNMETAL, { at: [0, 0.48, 1.05], rot: [-0.42, 0, 0] }, 'metal');
  b.box(0.46, 0.28, 0.56, GUNMETAL, { at: [0, 0.62, 0.12] }, 'metal'); // V-twin engine casing
  b.box(1.16, 0.05, 0.62, STEEL, { at: [0, 0.48, -0.05] }, 'metal'); // diamond-plate footboards
  // Sculpted angular fenders, tank shroud & fuel cap
  for (const s of [-1, 1]) {
    fender(b, s * 0.62, 0.38, 0.78, 0.45, 0.5, OLIVE);
    fender(b, s * 0.62, 0.4, -0.78, 0.47, 0.54, OLIVE);
    b.solid(
      pipe(
        [
          [s * 0.45, 0.51, 1.19],
          [s * 0.54, 0.81, 1.24],
          [s * 0.41, 0.96, 1.2],
          [s * 0.12, 0.96, 1.18],
        ],
        0.03,
      ),
      STEEL,
      {},
      'metal',
    );
  }
  b.solid(
    shell(
      [
        [-1.22, 0.36, 0.96, 0.59],
        [-0.73, 0.5, 1.01, 0.51],
        [-0.18, 0.36, 0.9, 0.54],
        [0.5, 0.51, 0.99, 0.48],
        [1.15, 0.42, 0.95, 0.65],
      ],
      0.56,
    ),
    OLIVE,
  );
  b.solid(
    shell([
      [-0.22, 0.16, 0.98, 0.79],
      [0.19, 0.31, 1.14, 0.77],
      [0.4, 0.29, 1.14, 0.78],
      [0.68, 0.22, 0.94, 0.82],
    ]),
    TAN,
  );
  b.cyl(0.055, 0.055, 0.04, 10, CHROME, { at: [0, 1.14, 0.34] }, 'metal'); // machined fuel cap
  // Two-up ribbed rider + rear passenger saddle + steel front/rear utility racks
  b.solid(
    shell([
      [-1, 0.19, 1.12, 0.84],
      [-0.71, 0.27, 1.1, 0.79],
      [-0.23, 0.25, 1.01, 0.84],
      [0.14, 0.15, 1.08, 0.86],
    ]),
    TYRE,
    {},
    'carbon',
  );
  for (const z of [-1, 0.93]) {
    for (let i = -2; i <= 2; i++) b.cyl(0.025, 0.025, 0.93, 10, STEEL, { at: [0, 1.045, z + i * 0.082], rot: ALONG_X });
    for (const s of [-1, 1]) b.cyl(0.026, 0.026, 0.41, 10, RIM, { at: [s * 0.44, 1.028, z], rot: ALONG_Z });
  }
  b.box(0.88, 0.2, 0.07, GUNMETAL, { at: [0, 0.76, 1.14] }, 'metal'); // front bull-bar
  // Steering column, handlebars, grips, handguards & suspension A-arm shocks
  b.cyl(0.035, 0.04, 0.48, 10, STEEL, { at: [0, 1.12, 0.6], rot: [-0.32, 0, 0] }, 'metal');
  b.cyl(0.025, 0.025, 0.82, 10, CHROME, { at: [0, 1.28, 0.52], rot: ALONG_X }, 'metal');
  for (const s of [-1, 1]) {
    b.cyl(0.036, 0.036, 0.16, 10, '#181b20', { at: [s * 0.36, 1.28, 0.52], rot: ALONG_X }, 'carbon'); // handlebar grip
    b.box(0.14, 0.09, 0.05, OLIVE, { at: [s * 0.36, 1.29, 0.6], rot: [0, s * -0.18, 0] }, 'armor'); // handguard
    // Visible front & rear yellow coilover suspension shocks + lower control A-arms
    b.cyl(0.042, 0.042, 0.38, 10, SPRING_YELLOW, { at: [s * 0.52, 0.64, 0.76], rot: [0, 0, s * 0.32] }, 'armor');
    b.cyl(0.042, 0.042, 0.38, 10, SPRING_YELLOW, { at: [s * 0.52, 0.65, -0.76], rot: [0, 0, s * 0.3] }, 'armor');
    b.box(0.38, 0.05, 0.08, STEEL, { at: [s * 0.48, 0.44, 0.78] }, 'metal');
    b.glow(new THREE.BoxGeometry(0.18, 0.1, 0.06), '#f0ffe0', 3.4, { at: [s * 0.3, 0.92, 1.12] });
    b.glow(new THREE.BoxGeometry(0.14, 0.07, 0.05), '#ff3428', 2.4, { at: [s * 0.32, 0.92, -1.16] });
    // Twin rear exhaust cans + chrome tips
    b.cyl(0.055, 0.065, 0.46, 12, GUNMETAL, { at: [s * 0.24, 0.68, -1.02], rot: ALONG_Z }, 'metal');
    b.cyl(0.046, 0.046, 0.08, 10, CHROME, { at: [s * 0.24, 0.68, -1.26], rot: ALONG_Z }, 'metal');
  }
  b.glow(new THREE.BoxGeometry(0.24, 0.04, 0.04), ACCENT, 2.2, { at: [0, 1.14, 0.42] });
  body.add(b.build(materials));

  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.65, 8),
      new THREE.MeshBasicMaterial({ color: 0x9cff57, transparent: true, opacity: 0.85, toneMapped: false }),
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(s * 0.24, 0.68, -1.52);
    flame.visible = false;
    body.add(flame);
    boostGlow.push(flame);
  }

  // 4 chunky knobby ATV wheels
  const wheelsFront: THREE.Group[] = [];
  const wheelsRear: THREE.Group[] = [];
  const wRad = 0.38;
  for (const s of [-1, 1]) {
    const wf = makeWheelGroup(materials, wRad, 0.3, TAN);
    wf.position.set(s * 0.68, wRad, 0.78);
    root.add(wf);
    wheelsFront.push(wf);
    const wr = makeWheelGroup(materials, wRad * 1.05, 0.34, TAN);
    wr.position.set(s * 0.7, wRad * 1.05, -0.78);
    root.add(wr);
    wheelsRear.push(wr);
  }

  // Two-up co-op rider sockets: Seat 0 driver straddling handlebars + Seat 1 rear pillion gunner!
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0, 1.05, -0.08], posture: 'straddle' }),
    buildRiderRig(materials, { seatIndex: 1, parent: body, at: [0, 1.06, -0.66], posture: 'pillion' }),
  ];

  const mFront = makeMarker(body, 0, 1.0, 1.2);
  return {
    root,
    body,
    turret: null,
    barrel: null,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront,
    wheelsRear,
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    resupplyRing: null,
    riders,
    muzzles: { main: mFront, coax: mFront, podLeft: mFront, podRight: mFront, roof: mFront, front: mFront, rear: mFront },
    meshes: collectMeshes(root),
  };
}

// =============================================================================
// 7. RAZOR — Unarmed Combat Dirtbike / Motorcycle (Deep Lean Banking + 2-Up Co-op!)
// =============================================================================
function buildMoto(materials: ModelMaterials): VehicleModelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const b = new VehicleBuilder();
  const FAIRING = '#2b323c';
  const CRIMSON = '#e0355d';

  // Spine trellis frame, V-twin engine block with finned cylinder heads, fuel tank & front cowl
  b.box(0.32, 0.42, 0.78, GUNMETAL, { at: [0, 0.62, 0.05] }, 'metal');
  b.cyl(0.11, 0.11, 0.28, 12, '#48525d', { at: [0, 0.68, 0.22], rot: [0.42, 0, 0] }, 'metal'); // front V-twin cyl
  b.cyl(0.11, 0.11, 0.28, 12, '#48525d', { at: [0, 0.68, -0.06], rot: [-0.42, 0, 0] }, 'metal'); // rear V-twin cyl
  b.solid(
    shell(
      [
        [-0.19, 0.12, 0.98, 0.84],
        [0.04, 0.21, 1.069, 0.78],
        [0.28, 0.24, 1.11, 0.76],
        [0.51, 0.19, 1.06, 0.81],
        [0.62, 0.12, 0.99, 0.84],
      ],
      0.86,
    ),
    CRIMSON,
  );
  b.cyl(0.045, 0.045, 0.03, 14, CHROME, { at: [0, 1.11, 0.32] });
  b.solid(
    shell([
      [-1.14, 0.08, 1.11, 1],
      [-0.84, 0.18, 1.06, 0.85],
      [-0.38, 0.19, 0.97, 0.78],
      [0.09, 0.13, 0.99, 0.81],
    ]),
    TYRE,
    {},
    'carbon',
  );
  b.solid(
    shell([
      [0.53, 0.09, 1.15, 0.86],
      [0.71, 0.21, 1.23, 0.89],
      [0.95, 0.18, 1.13, 0.95],
      [1.03, 0.1, 1.06, 0.99],
    ]),
    FAIRING,
  );
  bubble(
    b,
    [
      [0.53, 0.12, 1.36, 1.09],
      [0.66, 0.15, 1.33, 1.07],
      [0.91, 0.12, 1.12, 1],
    ],
    GLASS,
    [0],
    0.012,
  );
  fender(b, 0, 0.42, 0.96, 0.47, 0.23, CRIMSON);
  for (const s of [-1, 1]) {
    b.solid(
      pipe(
        [
          [s * 0.16, 0.6, -0.58],
          [s * 0.21, 0.77, -0.2],
          [s * 0.21, 0.73, 0.22],
          [s * 0.11, 1, 0.55],
        ],
        0.036,
      ),
      RIM,
      {},
      'metal',
    );
    b.cyl(0.138, 0.138, 0.063, 16, STEEL, { at: [s * 0.17, 0.57, 0.03], rot: ALONG_X });
    b.cyl(0.093, 0.093, 0.067, 16, RIM, { at: [s * 0.18, 0.57, 0.03], rot: ALONG_X });
  }
  b.cyl(0.045, 0.045, 0.34, 10, SPRING_YELLOW, { at: [0, 0.64, -0.44], rot: [0.65, 0, 0] }, 'armor'); // rear mono-shock
  // Raked inverted telescopic front forks, swingarm, twin exhausts, footpegs & handlebars
  for (const s of [-1, 1]) {
    b.cyl(0.036, 0.032, 0.92, 12, CHROME, { at: [s * 0.14, 0.78, 0.78], rot: [-0.42, 0, 0] }, 'metal');
    b.cyl(0.044, 0.044, 0.38, 12, SPRING_YELLOW, { at: [s * 0.14, 0.96, 0.68], rot: [-0.42, 0, 0] }, 'armor'); // gold fork uppers
    b.box(0.05, 0.08, 0.72, GUNMETAL, { at: [s * 0.16, 0.44, -0.56] }, 'metal'); // rear swingarm
    b.cyl(0.045, 0.055, 0.62, 12, STEEL, { at: [s * 0.2, 0.64, -0.78], rot: [Math.PI / 2 - 0.18, 0, 0] }, 'metal');
    b.cyl(0.036, 0.036, 0.08, 10, CHROME, { at: [s * 0.2, 0.7, -1.09], rot: [Math.PI / 2 - 0.18, 0, 0] }, 'metal');
    // Rider & pillion footpegs
    b.cyl(0.02, 0.02, 0.14, 8, CHROME, { at: [s * 0.24, 0.46, 0.06], rot: ALONG_X }, 'metal');
    b.cyl(0.018, 0.018, 0.14, 8, CHROME, { at: [s * 0.24, 0.5, -0.46], rot: ALONG_X }, 'metal');
    // Handlebar grips
    b.cyl(0.03, 0.03, 0.15, 10, '#181b20', { at: [s * 0.32, 1.18, 0.56], rot: ALONG_X }, 'carbon');
  }
  b.cyl(0.022, 0.022, 0.74, 10, STEEL, { at: [0, 1.18, 0.56], rot: ALONG_X }, 'metal');
  b.glow(new THREE.BoxGeometry(0.2, 0.12, 0.06), '#fff4e0', 4.0, { at: [0, 1.02, 1.02] });
  b.glow(new THREE.BoxGeometry(0.18, 0.07, 0.05), '#ff2a4a', 2.8, { at: [0, 0.96, -0.92] });
  b.glow(new THREE.BoxGeometry(0.16, 0.04, 0.04), '#ff4f7a', 2.4, { at: [0, 1.14, 0.5] });
  body.add(b.build(materials));

  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.78, 8),
      new THREE.MeshBasicMaterial({ color: 0xff5a82, transparent: true, opacity: 0.9, toneMapped: false }),
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(s * 0.2, 0.7, -1.42);
    flame.visible = false;
    body.add(flame);
    boostGlow.push(flame);
  }

  // Front & rear oversized knobby motorcycle wheels (mounted on body so wheels lean WITH the bike!)
  const wf = makeWheelGroup(materials, 0.42, 0.18, CRIMSON);
  wf.position.set(0, 0.42, 0.96);
  body.add(wf);
  const wr = makeWheelGroup(materials, 0.42, 0.22, CRIMSON);
  wr.position.set(0, 0.42, -0.92);
  body.add(wr);

  // Two-up co-op rider sockets (mounted on `body` so BOTH riders lean into corners & wheelies!)
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0, 1.0, -0.06], posture: 'straddle' }),
    buildRiderRig(materials, { seatIndex: 1, parent: body, at: [0, 1.03, -0.62], posture: 'pillion' }),
  ];

  const mFront = makeMarker(body, 0, 0.95, 1.1);
  return {
    root,
    body,
    turret: null,
    barrel: null,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [wf],
    wheelsRear: [wr],
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    resupplyRing: null,
    riders,
    muzzles: { main: mFront, coax: mFront, podLeft: mFront, podRight: mFront, roof: mFront, front: mFront, rear: mFront },
    meshes: collectMeshes(root),
  };
}

// =============================================================================
// 8. VALKYRIE — Pilotable Door-Gunner Utility Chopper (Reuses Packmule Airframe!)
// =============================================================================
// A stowed mount shares its art with the live mounted view. Gun assets face -Z.
const mounts = new WeakMap<ModelMaterials, Map<GunSpec, THREE.Group>>();
function exteriorMount(materials: ModelMaterials, spec: GunSpec): THREE.Group {
  let cache = mounts.get(materials);
  if (!cache) mounts.set(materials, cache = new Map());
  let tpl = cache.get(spec);
  if (!tpl) {
    const b = new ModelBuilder();
    spec.build(b);
    spec.moving(b);
    tpl = materials.group(b);
    if (spec === M134 || spec === AEGIS_CUPOLA) upgradeModelToPbrArmor(tpl, materials, 'metal');
    tpl.rotation.y = Math.PI;
    tpl.scale.setScalar(spec.scale ?? 1);
    cache.set(spec, tpl);
  }
  return tpl.clone();
}

function capturedGround(materials: ModelMaterials, kind: 'humvee' | 'truck' | 'tank', root: THREE.Group): VehicleModelRig {
  const hull = readGroundHull(root);
  root.visible = true;
  hull.body.position.y = 0;
  const roof = new THREE.Group();
  roof.position.fromArray(PINTLE[kind]);
  if (hull.turret) roof.position.sub(new THREE.Vector3(...TURRET_RING));
  (hull.turret ?? hull.body).add(roof);
  roof.add(exteriorMount(materials, PINTLE_GUN));
  const mg = makeMarker(roof, 0, 0.02, 1.46);
  const main = hull.barrel ? makeMarker(hull.barrel, ...CANNON_MUZZLE) : mg;
  const front = makeMarker(hull.body, 0, 1.3, kind === 'truck' ? 4.1 : 2.6);
  const tracks = hull.tracks.map(t => {
    t.belt.visible = t.links[0].visible = true;
    t.links[1].visible = false;
    return t.links;
  });
  return {
    root, body: hull.body, turret: hull.turret ?? roof, barrel: hull.barrel, barrelBaseZ: TRUNNION[2],
    subTurret: hull.turret ? roof : null, tracks,
    wheelsFront: [...hull.steered], wheelsRear: hull.wheels.map(w => w.part).filter(w => !hull.steered.includes(w)),
    rotorMain: null, rotorTail: null, outriggers: [], boostGlow: [], resupplyRing: null, riders: [],
    muzzles: { main, coax: main, podLeft: main, podRight: main, roof: mg, front, rear: mg },
    fpHideParts: [hull.body], meshes: collectMeshes(root),
  };
}

export function syncTracks(rig: VehicleModelRig, spin: number): void {
  if (!rig.tracks) return;
  const phase = (Math.floor(spin * 2) & 1) === 0;
  for (const [a, b] of rig.tracks) { a.visible = phase; b.visible = !phase; }
}

function buildValkyrie(materials: ModelMaterials, captured?: VehicleKind): VehicleModelRig {
  const attack = captured === 'chopper';
  const frame = attack ? GUNSHIP_AIRFRAME : UTILITY_AIRFRAME;
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.65;
  root.add(body);

  const hb = new ModelBuilder();
  frame.build(hb);
  const shell = new THREE.Group();
  body.add(shell);
  const hullGroup = materials.group(hb);
  if (!captured) upgradeModelToPbrArmor(hullGroup, materials, 'armor');
  shell.add(hullGroup);

  // Main & tail rotors from UTILITY_AIRFRAME spec
  const rMainSpec = frame.rotors[0]!;
  const rmb = new ModelBuilder();
  rMainSpec.build(rmb);
  const rotorMain = materials.group(rmb);
  if (!captured) upgradeModelToPbrArmor(rotorMain, materials, 'metal');
  rotorMain.position.set(rMainSpec.at[0], rMainSpec.at[1], rMainSpec.at[2]);
  shell.add(rotorMain);

  const rTailSpec = frame.rotors[1]!;
  const rtb = new ModelBuilder();
  rTailSpec.build(rtb);
  const rotorTail = materials.group(rtb);
  if (!captured) upgradeModelToPbrArmor(rotorTail, materials, 'metal');
  rotorTail.position.set(rTailSpec.at[0], rTailSpec.at[1], rTailSpec.at[2]);
  shell.add(rotorTail);

  const mount = new THREE.Group();
  const barrel = new THREE.Group();
  body.add(mount);
  mount.add(barrel);
  if (attack) {
    shell.add(gunshipTailGroup(materials));
    mount.position.fromArray(GUNSHIP_AIRFRAME.mounts.chin);
    barrel.add(exteriorMount(materials, CHIN_GUN));
  } else {
    mount.position.set(1.55, -0.17, 0.2);
    mount.rotation.y = Math.PI / 2;
    barrel.add(exteriorMount(materials, M134));
  }

  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 1.1, 8),
      new THREE.MeshBasicMaterial({ color: 0xff9c3b, transparent: true, opacity: 0.85, toneMapped: false }),
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(s * 0.62, 1.5, -2.7);
    flame.visible = false;
    body.add(flame);
    boostGlow.push(flame);
  }

  // Visible pilot + side door gunner!
  const riders: RiderRig[] = attack ? [] : [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0.36, -0.18, 2.05], posture: 'cockpit', scale: 0.86 }),
    buildRiderRig(materials, { seatIndex: 1, parent: body, at: [0.92, -0.36, 0.2], posture: 'gunner', yawOffset: Math.PI / 2, scale: 0.9 }),
  ];

  const left = attack ? makeMarker(body, ...GUNSHIP_AIRFRAME.mounts.podLeft) : mount;
  const right = attack ? makeMarker(body, ...GUNSHIP_AIRFRAME.mounts.podRight) : mount;
  const mDoor = makeMarker(body, 1.55, -0.1, 0.2);
  const mNose = attack ? makeMarker(barrel, 0, 0, 1.98) : makeMarker(body, 0, -0.2, 4.8);
  return {
    root,
    body,
    bodyBaseY: 1.65,
    turret: attack ? mount : null,
    barrel: attack ? barrel : null,
    fpHideParts: [mount],
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain,
    rotorTail,
    outriggers: [],
    boostGlow,
    resupplyRing: null,
    riders,
    muzzles: { main: mNose, coax: mDoor, podLeft: left, podRight: right, roof: mDoor, front: mNose, rear: mDoor },
    meshes: collectMeshes(root),
  };
}

/** Common oleos, bracing, tires and wheel hubs, all under the existing gear visibility switch. */
function flightGear(materials: ModelMaterials, kind: 'harrier' | 'warthog' | 'raptor' | 'hornet') {
  const b = new VehicleBuilder();
  const height = { harrier: 1.45, warthog: 1.65, raptor: 1.42, hornet: 1.46 }[kind];
  function leg(x: number, z: number, radius: number, dual = false) {
    const y = radius - height;
    b.cyl(0.072, 0.062, -y - 0.22, 12, STEEL, { at: [x, (y - 0.22) / 2, z] });
    b.cyl(0.051, 0.051, 0.44, 12, CHROME, { at: [x, y + 0.26, z] });
    b.cyl(0.036, 0.036, 0.82, 10, RIM, { at: [x, y + 0.55, z - 0.24], rot: [-0.68, 0, 0] });
    b.cyl(0.06, 0.06, dual ? 0.4 : 0.2, 12, GUNMETAL, { at: [x, y, z], rot: ALONG_X });
    for (const offset of dual ? [-0.135, 0.135] : [0]) {
      const at = [x + offset, y, z] as const;
      b.solid(new THREE.TorusGeometry(radius * 0.69, radius * 0.31, 8, 20), TYRE, { at, rot: [0, Math.PI / 2, 0] }, 'tread');
      b.cyl(radius * 0.49, radius * 0.49, 0.13, 16, RIM, { at, rot: ALONG_X });
      b.cyl(radius * 0.29, radius * 0.29, 0.15, 12, BOLT, { at, rot: ALONG_X });
    }
  }
  leg(0, kind === 'harrier' ? 2.1 : kind === 'warthog' ? 3.5 : 3.2, 0.22, kind === 'hornet');
  if (kind === 'harrier') leg(0, -1.2, .28, true);
  else for (const s of [-1, 1]) {
    if (kind === 'warthog') leg(s * 1.8, .3, .3);
    else leg(s * 1.15, -1.2, .26);
  }
  return b.build(materials);
}

// =============================================================================
// 9. HARRIER — VTOL Jump-Jet Fighter (Swept Wings + Swivel Nozzles + Ordnance)
// =============================================================================
function buildHarrier(materials: ModelMaterials): VehicleModelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.45;
  root.add(body);

  const b = new VehicleBuilder();
  const DARK_GREY = '#2c343d';

  const canopyB = new VehicleBuilder();
  jetSkin('harrier', { core: b, glass: canopyB });
  b.box(0.42, 0.54, 0.22, DARK_GREY, { at: [0, 0.92, 1.34], rot: [-0.15, 0, 0] }, 'carbon'); // ejection seat back
  b.box(0.24, 0.12, 0.16, '#eab308', { at: [0, 1.18, 1.32] }, 'armor'); // ejection headrest pull loop
  b.glow(new THREE.BoxGeometry(0.26, 0.1, 0.04), '#46ff9a', 2.4, { at: [0, 0.82, 2.52] }); // cockpit HUD glass

  const canopyGroup = canopyB.build(materials);
  body.add(canopyGroup);

  for (const s of [-1, 1]) {
    // Underwing ordnance pylons: Mk-82 bombs & Sidewinder missiles
    for (const wx of [1.85, 3.15]) {
      b.box(0.1, 0.28, 0.65, DARK_GREY, { at: [s * wx, 0.18, -0.35] }, 'metal');
      b.cyl(0.14, 0.14, 1.85, 12, '#3d4a35', { at: [s * wx, -0.04, -0.25], rot: ALONG_Z }, 'armor');
      b.solid(new THREE.ConeGeometry(0.14, 0.38, 12), '#e6c24a', { at: [s * wx, -0.04, 0.85], rot: ALONG_Z }, 'armor', true);
    }
    // Vectored nozzles (front + rear per side)
    for (const nz of [0.45, -1.25]) {
      b.cyl(0.22, 0.26, 0.42, 14, STEEL, { at: [s * 0.96, -0.32, nz], rot: [0.35, 0, s * 0.25] }, 'metal');
    }
  }
  b.cyl(0.16, 0.18, 2.2, 12, STEEL, { at: [0, -0.72, 1.45], rot: ALONG_Z }, 'metal');
  body.add(b.build(materials));
  const landingGear = flightGear(materials, 'harrier');
  body.add(landingGear);

  const boostGlow: THREE.Object3D[] = [];
  const vtolGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const aft = new THREE.Mesh(
      new THREE.ConeGeometry(0.26, 2.6, 10),
      new THREE.MeshBasicMaterial({ color: 0x5ae8ff, transparent: true, opacity: 0.9, toneMapped: false }),
    );
    aft.rotation.x = -Math.PI / 2;
    aft.position.set(s * 0.92, -0.22, -2.7);
    aft.visible = false;
    body.add(aft);
    boostGlow.push(aft);

    for (const nz of [0.45, -1.25]) {
      const vt = new THREE.Mesh(
        new THREE.ConeGeometry(0.22, 1.65, 8),
        new THREE.MeshBasicMaterial({ color: 0xffa640, transparent: true, opacity: 0.82, toneMapped: false }),
      );
      vt.rotation.x = Math.PI;
      vt.position.set(s * 0.96, -1.18, nz);
      vt.visible = false;
      body.add(vt);
      vtolGlow.push(vt);
    }
  }

  // Visible pilot seated inside cockpit!
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0, 0.66, 1.82], posture: 'cockpit', scale: 0.8 }),
  ];

  const mNose = makeMarker(body, 0, -0.72, 3.2);
  const mLeft = makeMarker(body, 2.2, -0.25, 0.2);
  const mRight = makeMarker(body, -2.2, -0.25, 0.2);
  return {
    root,
    body,
    bodyBaseY: 1.45,
    turret: null,
    barrel: null,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    landingGear,
    vtolGlow,
    resupplyRing: null,
    fpHideParts: [canopyGroup],
    riders,
    muzzles: { main: mNose, coax: mNose, podLeft: mLeft, podRight: mRight, roof: mNose, front: mNose, rear: mNose },
    meshes: collectMeshes(root),
  };
}

// =============================================================================
// 10. WARTHOG — Flyable A-10 Thunderbolt II (Reuses Iconic warthogModel + PBR Armor!)
// =============================================================================
function buildWarthog(materials: ModelMaterials): VehicleModelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.65;
  root.add(body);

  const jet = warthogModel(materials);
  upgradeModelToPbrArmor(jet, materials, 'armor');
  jet.scale.setScalar(0.68);
  body.add(jet);

  const landingGear = flightGear(materials, 'warthog');
  body.add(landingGear);

  const boostGlow: THREE.Object3D[] = [];
  const vtolGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const aft = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 2.8, 10),
      new THREE.MeshBasicMaterial({ color: 0xff9b4a, transparent: true, opacity: 0.9, toneMapped: false }),
    );
    aft.rotation.x = -Math.PI / 2;
    aft.position.set(s * 0.98, 0.72, -5.1);
    aft.visible = false;
    body.add(aft);
    boostGlow.push(aft);

    const vt = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 1.6, 8),
      new THREE.MeshBasicMaterial({ color: 0xffa640, transparent: true, opacity: 0.78, toneMapped: false }),
    );
    vt.rotation.x = Math.PI;
    vt.position.set(s * 1.4, -0.95, 0.2);
    vt.visible = false;
    body.add(vt);
    vtolGlow.push(vt);
  }

  // Visible pilot inside A-10 titanium tub cockpit
  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0, 0.36, 2.45], posture: 'cockpit', scale: 0.8 }),
  ];

  const mGun = makeMarker(body, 0.08, -0.22, 6.2);
  const mLeft = makeMarker(body, 2.8, -0.68, 0.6);
  const mRight = makeMarker(body, -2.8, -0.68, 0.6);
  return {
    root,
    body,
    bodyBaseY: 1.65,
    turret: null,
    barrel: null,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    landingGear,
    vtolGlow,
    resupplyRing: null,
    fpHideParts: [jet],
    riders,
    muzzles: { main: mGun, coax: mGun, podLeft: mLeft, podRight: mRight, roof: mGun, front: mGun, rear: mGun },
    meshes: collectMeshes(root),
  };
}

// =============================================================================
// 11. RAPTOR — F-22 Stealth Air-Superiority Dogfighter (Chined Nose, Diamond Wings, Twin V-Tails, 2D Vector Nozzles)
// =============================================================================
function buildRaptor(materials: ModelMaterials): VehicleModelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.42;
  root.add(body);

  const b = new VehicleBuilder();
  const RAM_DARK = '#343d47';

  const canopyB = new VehicleBuilder();
  jetSkin('raptor', { core: b, glass: canopyB });
  b.box(0.42, 0.48, 0.22, RAM_DARK, { at: [0, 0.82, 1.55], rot: [-0.18, 0, 0] }, 'carbon'); // ejection seat
  b.glow(new THREE.BoxGeometry(0.28, 0.1, 0.04), '#38e8ff', 2.8, { at: [0, 0.74, 2.75] }); // stealth HUD glass

  const canopyGroup = canopyB.build(materials);
  body.add(canopyGroup);

  // Right-wing root internal 20mm M61A2 Vulcan gun port fairing
  b.box(0.24, 0.16, 1.45, STEEL, { at: [0.67, 0.23, 2.75] }, 'metal');
  body.add(b.build(materials));

  const landingGear = flightGear(materials, 'raptor');
  body.add(landingGear);

  // Animated 2D Rectangular Thrust-Vectoring Exhaust Nozzles + Twin Blue-White Afterburners!
  const nozzles: THREE.Group[] = [];
  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const noz = new THREE.Group();
    noz.position.set(s * 0.56, 0.08, -4.95);
    const nb = new VehicleBuilder();
    nb.solid(
      shell(
        [
          [-0.61, 0.33, 0.16, -0.16],
          [-0.39, 0.42, 0.22, -0.22],
          [0.18, 0.44, 0.29, -0.29],
        ],
        0.35,
      ),
      STEEL,
      {},
      'metal',
    );
    nb.solid(
      shell(
        [
          [-0.63, 0.29, 0.11, -0.11],
          [-0.56, 0.31, 0.14, -0.14],
        ],
        0.28,
      ),
      '#10171e',
      {},
      'metal',
    );
    for (const side of [-1, 1]) {
      for (let i = -2; i <= 2; i++) {
        nb.solid(
          shell(
            [
              [-0.71, 0.067, 0.033, -0.033],
              [-0.39, 0.071, 0.066, -0.066],
              [0.04, 0.078, 0.04, -0.04],
            ],
            0.42,
            12,
          ),
          i % 2 ? RIM : GUNMETAL,
          { at: [i * 0.145, side * 0.206, -0.024], rot: [-side * 0.132, 0, 0] },
          'metal',
        );
      }
    }
    noz.add(nb.build(materials));

    const aft = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 3.4, 10),
      new THREE.MeshBasicMaterial({ color: 0x4de8ff, transparent: true, opacity: 0.92, toneMapped: false }),
    );
    aft.rotation.x = -Math.PI / 2;
    aft.position.set(0, 0, -2.15);
    aft.visible = false;
    noz.add(aft);
    boostGlow.push(aft);

    body.add(noz);
    nozzles.push(noz);
  }

  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0, 0.62, 2.08], posture: 'cockpit', scale: 0.8 }),
  ];

  const mGun = makeMarker(body, 0.85, 0.36, 4.2);
  const mLeft = makeMarker(body, 1.35, -0.35, 0.4);
  const mRight = makeMarker(body, -1.35, -0.35, 0.4);
  return {
    root,
    body,
    bodyBaseY: 1.42,
    turret: null,
    barrel: null,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    nozzles,
    landingGear,
    resupplyRing: null,
    fpHideParts: [canopyGroup],
    riders,
    muzzles: { main: mGun, coax: mGun, podLeft: mLeft, podRight: mRight, roof: mGun, front: mGun, rear: mGun },
    meshes: collectMeshes(root),
  };
}

// =============================================================================
// 12. HORNET — F/A-18E Super Hornet (Sweeping LEX Strakes, Rhino Intakes, Twin Canted Tails, Wingtip Rails)
// =============================================================================
function buildHornet(materials: ModelMaterials): VehicleModelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.46;
  root.add(body);

  const b = new VehicleBuilder();
  const NAVY_DARK = '#343c46';

  const canopyB = new VehicleBuilder();
  jetSkin('hornet', { core: b, glass: canopyB });
  b.box(0.42, 0.5, 0.22, NAVY_DARK, { at: [0, 0.86, 1.55], rot: [-0.15, 0, 0] }, 'carbon'); // ejection seat
  b.glow(new THREE.BoxGeometry(0.26, 0.1, 0.04), '#6ec6ff', 2.6, { at: [0, 0.78, 2.7] });

  const canopyGroup = canopyB.build(materials);
  body.add(canopyGroup);

  for (const s of [-1, 1]) {
    // Wingtip Sidewinder rails + slim AIM-9 white missiles
    b.box(0.12, 0.12, 1.75, NAVY_DARK, { at: [s * 4.92, 0.24, -1.45] }, 'metal');
    b.cyl(0.06, 0.06, 1.95, 10, '#e6ecf2', { at: [s * 5.04, 0.24, -1.35], rot: ALONG_Z }, 'armor');
    // Underwing Maverick / JDAM pylons & ordnance
    for (const wx of [2.15, 3.35]) {
      b.box(0.1, 0.28, 0.72, NAVY_DARK, { at: [s * wx, 0.04, -0.85] }, 'metal');
      b.cyl(0.13, 0.13, 1.85, 12, '#dfe6ed', { at: [s * wx, -0.16, -0.78], rot: ALONG_Z }, 'armor');
      b.solid(new THREE.ConeGeometry(0.13, 0.34, 10), NAVY_DARK, { at: [s * wx, -0.16, 0.3], rot: ALONG_Z }, 'armor', true);
    }
  }
  // Nose-mounted M61A1 Vulcan port + carrier arrestor tailhook
  b.box(0.22, 0.14, 0.65, STEEL, { at: [0, 0.17, 4.9] }, 'metal');
  b.box(0.08, 0.08, 1.65, STEEL, { at: [0, -0.36, -4.45], rot: [0.14, 0, 0] }, 'metal');
  body.add(b.build(materials));

  const landingGear = flightGear(materials, 'hornet');
  body.add(landingGear);

  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const aft = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 3.0, 10),
      new THREE.MeshBasicMaterial({ color: 0xffa84c, transparent: true, opacity: 0.9, toneMapped: false }),
    );
    aft.rotation.x = -Math.PI / 2;
    aft.position.set(s * 0.44, 0.08, -6.8);
    aft.visible = false;
    body.add(aft);
    boostGlow.push(aft);
  }

  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0, 0.64, 2.02], posture: 'cockpit', scale: 0.8 }),
  ];

  const mGun = makeMarker(body, 0, 0.36, 5.25);
  const mLeft = makeMarker(body, 2.25, -0.2, -0.35);
  const mRight = makeMarker(body, -2.25, -0.2, -0.35);
  return {
    root,
    body,
    bodyBaseY: 1.46,
    turret: null,
    barrel: null,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    landingGear,
    resupplyRing: null,
    fpHideParts: [canopyGroup],
    riders,
    muzzles: { main: mGun, coax: mGun, podLeft: mLeft, podRight: mRight, roof: mGun, front: mGun, rear: mGun },
    meshes: collectMeshes(root),
  };
}

// =============================================================================
// 13. LANCER — B-1B Lancer Supersonic Heavy Strategic Bomber (~28.2 m L × ~26.8 m W unswept / ~16.4 m swept × ~6.8 m H)
// =============================================================================
function buildLancer(materials: ModelMaterials): VehicleModelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const BODY_BASE_Y = 2.48;
  body.position.y = BODY_BASE_Y;
  root.add(body);

  const b = new VehicleBuilder();
  const DARK_SLATE = '#21272f';
  const TRIM_GREY = '#556270';
  const BAY_INTERIOR = '#15191f';

  const canopyB = new VehicleBuilder();
  jetSkin('lancer', { core: b, glass: canopyB });
  // Recessed triple internal rotary bomb-bay cavity + rotary launcher drums (visible when belly doors swing open!)
  b.box(1.66, 0.22, 7.6, BAY_INTERIOR, { at: [0, -0.88, 2.3] }, 'metal');
  for (const bayZ of [4.9, 2.3, -0.3]) {
    b.cyl(0.32, 0.32, 2.05, 10, GUNMETAL, { at: [0, -0.78, bayZ], rot: ALONG_Z }, 'metal');
  }

  // Ventral nose M61 Vulcan rotary cannon fairing
  b.cyl(0.17, 0.21, 3.3, 12, STEEL, { at: [0, -0.82, 8.65], rot: ALONG_Z }, 'metal');
  b.box(0.56, 0.26, 2.4, DARK_SLATE, { at: [0, -0.74, 7.8] }, 'armor');

  // Fuel-dump vent pipe at extreme tailcone (extends to z = -13.90 m -> exact 28.20 m airframe length!)
  b.cyl(0.16, 0.22, 1.1, 12, STEEL, { at: [0, 0.26, -13.35], rot: ALONG_Z }, 'metal');
  // Flight-deck interior instrument glow & copilot seat silhouette
  b.box(0.48, 0.56, 0.24, DARK_SLATE, { at: [-0.38, 1.16, 7.92], rot: [-0.15, 0, 0] }, 'carbon');
  b.glow(new THREE.BoxGeometry(0.95, 0.12, 0.06), '#ffb444', 2.4, { at: [0, 1.24, 9.15] });
  body.add(b.build(materials));

  // ANIMATED TRIPLE BELLY BOMB-BAY DOORS (3 tandem bays × 2 clamshell doors = 6 hinged leaves; `userData.side = 1 | -1`)
  const bombBayDoors: THREE.Object3D[] = [];
  for (const bayZ of [4.9, 2.3, -0.3]) {
    for (const side of [1, -1] as const) {
      const hinge = new THREE.Group();
      hinge.position.set(side * 0.88, -0.94, bayZ);
      hinge.userData.side = side;
      const db = new VehicleBuilder();
      db.box(0.86, 0.10, 2.35, DARK_SLATE, { at: [-side * 0.43, 0, 0] }, 'armor');
      db.box(0.76, 0.04, 2.22, TRIM_GREY, { at: [-side * 0.43, -0.05, 0] }, 'metal');
      hinge.add(db.build(materials));
      body.add(hinge);
      bombBayDoors.push(hinge);
    }
  }

  // Retractable heavy strategic bomber landing gear (twin nose wheels + dual 4-wheel main bogies; flush at world y = 0.00!)
  const gearB = new VehicleBuilder();
  // Heavy nose gear strut & twin nose wheels (2.48 - 2.12 - 0.36 = 0.00)
  gearB.box(0.26, 1.56, 0.28, STEEL, { at: [0, -1.48, 8.2] }, 'metal');
  gearB.box(0.18, 0.22, 1.05, GUNMETAL, { at: [0, -1.16, 7.72], rot: [0.55, 0, 0] }, 'metal'); // drag brace
  for (const nw of [-0.26, 0.26]) {
    gearB.cyl(0.36, 0.36, 0.22, 16, TYRE, { at: [nw, -2.12, 8.2], rot: ALONG_X }, 'tread');
    gearB.cyl(0.18, 0.18, 0.24, 12, CHROME, { at: [nw, -2.12, 8.2], rot: ALONG_X }, 'metal');
  }
  // Dual 4-wheel main gear bogies (2.48 - 2.02 - 0.46 = 0.00)
  for (const s of [-1, 1]) {
    gearB.box(0.30, 1.64, 0.34, STEEL, { at: [s * 3.1, -1.36, -1.2] }, 'metal');
    gearB.box(0.20, 0.24, 1.25, GUNMETAL, { at: [s * 2.55, -1.12, -1.2], rot: [0, 0, s * 0.48] }, 'metal'); // side brace
    gearB.box(0.28, 0.22, 1.55, STEEL, { at: [s * 3.1, -2.02, -1.2] }, 'metal'); // bogie beam
    for (const bx of [-0.30, 0.30]) {
      for (const bz of [-0.56, 0.56]) {
        gearB.cyl(0.46, 0.46, 0.28, 16, TYRE, { at: [s * 3.1 + bx, -2.02, -1.2 + bz], rot: ALONG_X }, 'tread');
        gearB.cyl(0.22, 0.22, 0.30, 12, CHROME, { at: [s * 3.1 + bx, -2.02, -1.2 + bz], rot: ALONG_X }, 'metal');
      }
    }
  }
  const landingGear = gearB.build(materials);
  body.add(landingGear);

  const canopyGroup = canopyB.build(materials);
  body.add(canopyGroup);

  // HUGE ANIMATED VARIABLE-GEOMETRY SWING WINGS (15° unswept ~26.8 m span -> 60° swept ~16.4 m razor supersonic delta!)
  const makeSwingWing = (side: 1 | -1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 2.45, 0.28, 1.45);
    const wb = new VehicleBuilder();
    swingWing(wb, side);
    pivot.add(wb.build(materials));
    body.add(pivot);
    return pivot;
  };
  const wingsLeft = makeSwingWing(1);
  const wingsRight = makeSwingWing(-1);

  // 4 Roaring Orange F101 Afterburner Plumes (twin pods × 2 engines each, tucked inside z >= -13.6 so rest AABB = exact airframe!)
  const boostGlow: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    for (const nx of [-0.52, 0.52]) {
      const aft = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 4.8, 12),
        new THREE.MeshBasicMaterial({ color: 0xff9436, transparent: true, opacity: 0.9, toneMapped: false }),
      );
      aft.rotation.x = -Math.PI / 2;
      aft.position.set(s * 2.65 + nx, -0.68, -11.2);
      aft.visible = false;
      body.add(aft);
      boostGlow.push(aft);
    }
  }

  // Iconic "Dump-and-Burn" fiery fuel torch anchored at tailcone pipe (scale 0.001 at rest so rest AABB = exact 28.2 m airframe!)
  const dumpBurnGlow: THREE.Object3D[] = [];
  const outerTorchGeo = new THREE.ConeGeometry(1.15, 9.6, 12);
  outerTorchGeo.translate(0, 4.8, 0);
  const outerTorch = new THREE.Mesh(
    outerTorchGeo,
    new THREE.MeshBasicMaterial({ color: 0xff6218, transparent: true, opacity: 0.8, toneMapped: false }),
  );
  outerTorch.rotation.x = -Math.PI / 2;
  outerTorch.position.set(0, 0.26, -13.85);
  outerTorch.scale.setScalar(0.001);
  outerTorch.visible = false;
  body.add(outerTorch);
  dumpBurnGlow.push(outerTorch);

  const innerTorchGeo = new THREE.ConeGeometry(0.62, 6.8, 10);
  innerTorchGeo.translate(0, 3.4, 0);
  const innerTorch = new THREE.Mesh(
    innerTorchGeo,
    new THREE.MeshBasicMaterial({ color: 0xffe478, transparent: true, opacity: 0.94, toneMapped: false }),
  );
  innerTorch.rotation.x = -Math.PI / 2;
  innerTorch.position.set(0, 0.26, -13.85);
  innerTorch.scale.setScalar(0.001);
  innerTorch.visible = false;
  body.add(innerTorch);
  dumpBurnGlow.push(innerTorch);

  const riders: RiderRig[] = [
    buildRiderRig(materials, { seatIndex: 0, parent: body, at: [0.38, 0.98, 8.15], posture: 'cockpit', scale: 0.92 }),
  ];

  const mGun = makeMarker(body, 0, -0.82, 10.4);
  const mLeft = makeMarker(body, 0.36, -1.08, 2.3);
  const mRight = makeMarker(body, -0.36, -1.08, 2.3);
  return {
    root,
    body,
    bodyBaseY: BODY_BASE_Y,
    turret: null,
    barrel: null,
    barrelBaseZ: 0,
    subTurret: null,
    wheelsFront: [],
    wheelsRear: [],
    rotorMain: null,
    rotorTail: null,
    outriggers: [],
    boostGlow,
    wingsLeft,
    wingsRight,
    dumpBurnGlow,
    landingGear,
    bombBayDoors,
    resupplyRing: null,
    fpHideParts: [canopyGroup],
    riders,
    muzzles: { main: mGun, coax: mGun, podLeft: mLeft, podRight: mRight, roof: mGun, front: mGun, rear: mGun },
    meshes: collectMeshes(root),
  };
}

const vehicleTemplates = new WeakMap<ModelMaterials, Map<string, VehicleModelRig>>();

function buildVehicleTemplate(id: DriveVehicleId, materials: ModelMaterials): VehicleModelRig {
  switch (id) {
    case 'jackal': return buildJackal(materials);
    case 'quad': return buildQuad(materials);
    case 'moto': return buildMoto(materials);
    case 'aegis': return buildAegis(materials);
    case 'kestrel': return buildKestrel(materials);
    case 'viper': return buildViper(materials);
    case 'bastion': return buildBastion(materials);
    case 'valkyrie': return buildValkyrie(materials);
    case 'harrier': return buildHarrier(materials);
    case 'warthog': return buildWarthog(materials);
    case 'raptor': return buildRaptor(materials);
    case 'hornet': return buildHornet(materials);
    case 'lancer': return buildLancer(materials);
  }
}

function cloneVehicleRig(tpl: VehicleModelRig): VehicleModelRig {
  const map = new Map<THREE.Object3D, THREE.Object3D>();

  const cloneNode = (src: THREE.Object3D): THREE.Object3D => {
    let dst: THREE.Object3D;
    if ((src as THREE.Mesh).isMesh) {
      const m = src as THREE.Mesh;
      const dm = new THREE.Mesh(m.geometry, m.material);
      dm.castShadow = m.castShadow;
      dm.receiveShadow = m.receiveShadow;
      dm.frustumCulled = m.frustumCulled;
      dm.renderOrder = m.renderOrder;
      dst = dm;
    } else if ((src as THREE.Group).isGroup) {
      dst = new THREE.Group();
    } else {
      dst = new THREE.Object3D();
    }
    dst.name = src.name;
    dst.position.copy(src.position);
    dst.quaternion.copy(src.quaternion);
    dst.scale.copy(src.scale);
    dst.visible = src.visible;
    if (src.userData && Object.keys(src.userData).length > 0) {
      Object.assign(dst.userData, src.userData);
    }
    map.set(src, dst);
    for (let i = 0; i < src.children.length; i++) {
      dst.add(cloneNode(src.children[i]!));
    }
    return dst;
  };

  const root = cloneNode(tpl.root) as THREE.Group;
  const get = <T extends THREE.Object3D>(o: T): T => map.get(o) as T;
  const getOpt = <T extends THREE.Object3D>(o: T | null | undefined): T | null => (o ? (map.get(o) as T) : null);

  return {
    root,
    body: get(tpl.body),
    turret: getOpt(tpl.turret),
    barrel: getOpt(tpl.barrel),
    barrelBaseZ: tpl.barrelBaseZ,
    subTurret: getOpt(tpl.subTurret),
    cupola: getOpt(tpl.cupola),
    tracks: tpl.tracks?.map(([a, b]) => [get(a), get(b)] as const),
    wheelsFront: tpl.wheelsFront.map(get),
    wheelsRear: tpl.wheelsRear.map(get),
    rotorMain: getOpt(tpl.rotorMain),
    rotorTail: getOpt(tpl.rotorTail),
    outriggers: tpl.outriggers.map(get),
    boostGlow: tpl.boostGlow.map(get),
    resupplyRing: getOpt(tpl.resupplyRing),
    muzzles: {
      main: get(tpl.muzzles.main),
      coax: get(tpl.muzzles.coax),
      podLeft: get(tpl.muzzles.podLeft),
      podRight: get(tpl.muzzles.podRight),
      roof: get(tpl.muzzles.roof),
      front: get(tpl.muzzles.front),
      rear: get(tpl.muzzles.rear),
    },
    meshes: collectMeshes(root),
    riders: tpl.riders.map(r => ({
      seatIndex: r.seatIndex,
      posture: r.posture,
      root: get(r.root),
      torso: get(r.torso),
      head: get(r.head),
      accentMeshes: r.accentMeshes.map(get),
      occupantId: null,
    })),
    ...(tpl.bodyBaseY !== undefined ? { bodyBaseY: tpl.bodyBaseY } : {}),
    ...(tpl.fpHideParts ? { fpHideParts: tpl.fpHideParts.map(get) } : {}),
    ...(tpl.vtolGlow ? { vtolGlow: tpl.vtolGlow.map(get) } : {}),
    ...(tpl.wingsLeft ? { wingsLeft: get(tpl.wingsLeft) } : {}),
    ...(tpl.wingsRight ? { wingsRight: get(tpl.wingsRight) } : {}),
    ...(tpl.nozzles ? { nozzles: tpl.nozzles.map(get) } : {}),
    ...(tpl.dumpBurnGlow ? { dumpBurnGlow: tpl.dumpBurnGlow.map(get) } : {}),
    ...(tpl.landingGear ? { landingGear: get(tpl.landingGear) } : {}),
    ...(tpl.bombBayDoors ? { bombBayDoors: tpl.bombBayDoors.map(get) } : {}),
  };
}

export function buildVehicleModel(id: DriveVehicleId, materials: ModelMaterials, captured?: VehicleKind, groundRoot?: THREE.Group, airframe?: CapturedAirframe): VehicleModelRig {
  if (groundRoot && (captured === 'tank' || captured === 'truck' || captured === 'humvee')) {
    return capturedGround(materials, captured, groundRoot);
  }
  let byId = vehicleTemplates.get(materials);
  if (!byId) {
    byId = new Map();
    vehicleTemplates.set(materials, byId);
  }
  const key = captured ?? id;
  let tpl = byId.get(key);
  if (!tpl) {
    tpl = !captured ? buildVehicleTemplate(id, materials)
      : captured === 'tank' || captured === 'truck' || captured === 'humvee'
        ? capturedGround(materials, captured, groundHull(materials, captured))
        : buildValkyrie(materials, captured);
    byId.set(key, tpl);
  }
  let rig = cloneVehicleRig(tpl);
  if (airframe) {
    // The shell holds the hull, tail and both rotors. Player seat sockets and mounts live outside it.
    rig.rotorMain!.parent!.removeFromParent();
    airframe.root.position.set(0, 0, 0);
    airframe.root.quaternion.identity();
    airframe.root.visible = true;
    rig.body.add(airframe.root);
    rig = { ...rig, rotorMain: airframe.rotorMain, rotorTail: airframe.rotorTail, meshes: collectMeshes(rig.root) };
  }
  const reg = materials.ctx?.render?.registerBatchedProp?.bind(materials.ctx.render);
  if (reg) {
    const skip = rig.resupplyRing;
    for (const obj of rig.meshes) {
      if ((obj as THREE.Mesh).isMesh && obj !== skip) {
        reg(obj as THREE.Mesh);
      }
    }
  }
  return rig;
}
