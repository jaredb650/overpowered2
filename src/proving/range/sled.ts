/**
 * The motorised target carriage that runs a rail target back and forth on the 75 m and 250 m rails (docs/notes/proving-ground.md,
 * "Range"). One model built once and shared: a bevelled chassis on four flanged wheels that sit on the rail's twin steel beams,
 * a lighter deck plate the target stands on, rubber buffers at both ends and one thin red glow line along each side. Two draw calls
 * a carriage (lit metal, glow), as every model built with the progression model kit.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { ModelBuilder, ModelMaterials } from '../../progression/modelkit';

/** The rail's steel beams: their tops (south.ts: beams at y 0.24, 0.08 half height) and their gauge either side of the rail's line. */
export const RAIL_TOP = 0.32;
export const RAIL_GAUGE = 0.45;
/** Where a rider's feet go: the deck plate's top. */
export const SLED_DECK = 0.74;
/** Half the carriage's length along the rail. */
export const SLED_HALF = 0.9;

const WHEEL_R = 0.1;
const CHASSIS = '#27313c';
const DECK = '#5a6773';
const STEEL = '#8c98a4';
const RUBBER = '#121519';
const HAZARD = '#c9a227';

/** The carriage's parts, travel along local Z, width along X, origin on the rail's line at the ground. */
function buildSled(b: ModelBuilder): void {
  // Chassis: a side profile (Z along, Y up) with sloped ends and a chamfered top, extruded across the gauge, bevelled.
  const side = new THREE.Shape();
  const y0 = RAIL_TOP + WHEEL_R + 0.02;
  const y1 = SLED_DECK - 0.07;
  side.moveTo(-SLED_HALF + 0.14, y0);
  side.lineTo(SLED_HALF - 0.14, y0);
  side.lineTo(SLED_HALF, y0 + 0.1);
  side.lineTo(SLED_HALF, y1 - 0.04);
  side.lineTo(SLED_HALF - 0.04, y1);
  side.lineTo(-SLED_HALF + 0.04, y1);
  side.lineTo(-SLED_HALF, y1 - 0.04);
  side.lineTo(-SLED_HALF, y0 + 0.1);
  side.closePath();
  const width = 1.06;
  const chassis = new THREE.ExtrudeGeometry(side, { depth: width - 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 2 });
  // Shape X is the carriage's Z: turn it so the profile runs along Z and the extrusion across X, centred.
  chassis.translate(0, 0, -(width - 0.06) / 2);
  chassis.rotateY(Math.PI / 2);
  b.solid(chassis, CHASSIS);

  // Deck plate: a rounded slab, chamfered, the light steel the target stands on.
  const deck = new THREE.Shape();
  const dx = 0.5;
  const dz = SLED_HALF - 0.08;
  const r = 0.08;
  deck.moveTo(-dx + r, -dz);
  deck.lineTo(dx - r, -dz);
  deck.quadraticCurveTo(dx, -dz, dx, -dz + r);
  deck.lineTo(dx, dz - r);
  deck.quadraticCurveTo(dx, dz, dx - r, dz);
  deck.lineTo(-dx + r, dz);
  deck.quadraticCurveTo(-dx, dz, -dx, dz - r);
  deck.lineTo(-dx, -dz + r);
  deck.quadraticCurveTo(-dx, -dz, -dx + r, -dz);
  const plate = new THREE.ExtrudeGeometry(deck, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1, curveSegments: 3 });
  plate.rotateX(-Math.PI / 2);
  plate.translate(0, SLED_DECK - 0.047, 0);
  b.solid(plate, DECK);
  // Tread ribs across the deck, so it reads as a step and not a lid.
  for (let i = -4; i <= 4; i++) {
    const rib = new THREE.CylinderGeometry(0.008, 0.008, 0.86, 4);
    rib.rotateZ(Math.PI / 2);
    b.solid(rib, STEEL, { at: [0, SLED_DECK + 0.004, i * 0.17] });
  }

  // Four flanged wheels on the beams, on axles across the gauge, and the axle boxes outboard.
  for (const sz of [-1, 1]) {
    const axle = new THREE.CylinderGeometry(0.03, 0.03, RAIL_GAUGE * 2 + 0.2, 8);
    axle.rotateZ(Math.PI / 2);
    b.solid(axle, STEEL, { at: [0, RAIL_TOP + WHEEL_R, sz * (SLED_HALF - 0.28)] });
    for (const sx of [-1, 1]) {
      const wheel = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.07, 14);
      wheel.rotateZ(Math.PI / 2);
      b.solid(wheel, STEEL, { at: [sx * RAIL_GAUGE, RAIL_TOP + WHEEL_R, sz * (SLED_HALF - 0.28)] });
      const flange = new THREE.CylinderGeometry(WHEEL_R + 0.025, WHEEL_R + 0.025, 0.018, 14);
      flange.rotateZ(Math.PI / 2);
      b.solid(flange, STEEL, { at: [sx * (RAIL_GAUGE - 0.045), RAIL_TOP + WHEEL_R, sz * (SLED_HALF - 0.28)] });
      const box = new THREE.CylinderGeometry(0.07, 0.07, 0.1, 6);
      box.rotateZ(Math.PI / 2);
      b.solid(box, CHASSIS, { at: [sx * (RAIL_GAUGE + 0.11), RAIL_TOP + WHEEL_R, sz * (SLED_HALF - 0.28)] });
    }
  }

  // Rubber buffers at both ends, and a hazard band on each end's slope.
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const buffer = new THREE.CylinderGeometry(0.06, 0.07, 0.12, 12);
      buffer.rotateX(Math.PI / 2);
      b.solid(buffer, RUBBER, { at: [sx * 0.3, y0 + 0.17, sz * (SLED_HALF + 0.05)] });
    }
    const band = new THREE.CylinderGeometry(0.012, 0.012, width - 0.12, 4);
    band.rotateZ(Math.PI / 2);
    b.solid(band, HAZARD, { at: [0, y1 - 0.06, sz * (SLED_HALF + 0.012)] });
  }

  // One thin red glow line inset along each side.
  for (const sx of [-1, 1]) {
    const line = new THREE.PlaneGeometry((SLED_HALF - 0.2) * 2, 0.014);
    line.rotateY(sx * Math.PI / 2);
    b.glow(line, '#ff3b2e', 2.2, { at: [sx * (width / 2 + 0.002), (y0 + y1) / 2 + 0.03, 0] });
  }
}

/** The carriage's geometry and materials, made once per page and shared by every carriage. */
export class SledModel {
  private readonly solid: THREE.BufferGeometry;
  private readonly glow: THREE.BufferGeometry;
  private readonly materials: ModelMaterials;

  constructor(ctx: Ctx) {
    const b = new ModelBuilder();
    buildSled(b);
    this.solid = b.solidGeometry()!;
    this.glow = b.glowGeometry()!;
    this.materials = new ModelMaterials(ctx);
  }

  /** A carriage: a group of two meshes sharing the model's geometry. */
  make(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'range-sled';
    const solid = new THREE.Mesh(this.solid, this.materials.solid);
    solid.castShadow = true;
    g.add(solid, new THREE.Mesh(this.glow, this.materials.glow));
    return g;
  }
}
