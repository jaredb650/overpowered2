/**
 * Pile-Driver Legs: a bent-kneed siege stance. Domed hips, thighs that taper into a tall knee shield, greaves that
 * flare round an exposed pile ram and its recoil stack, and a clawed foot wide enough to take the blow.
 */
import * as THREE from 'three';
import { ModelBuilder, type ModelMaterials, type Placement } from '../../progression/modelkit';
import { bearing, grille, shell } from './armor';
import {
  ACROSS, AMBER, BRASS, DARK, GUNMETAL, IRON, OBSIDIAN, PLATE, STEEL,
  prism, type FramePalette, type LegsVisual,
} from './shared';
import { buildPistonLegs } from './struts';

const HIP_DROP = 0.4;
const THIGH = 1.42;
/** Knee to ankle runs down and back, so the standing knee keeps a deep bend and spare reach. */
const ANKLE_Z = 1.12;

type Slice = [y: number, width: number, depth: number, z?: number, x?: number];
/** `shell` stood on end: armour lofted from the lowest slice to the highest. */
function limb(b: ModelBuilder, color: string, slices: Slice[], p: Placement = {}): void {
  const [rx, ry, rz] = p.rot ?? [0, 0, 0];
  shell(b, color, slices.map(([y, w, d, z = 0, x = 0]) => [y, w, d, -z, x]), { at: p.at, rot: [rx - Math.PI / 2, ry, rz] });
}

/** Lets the shin be drawn straight down -Y, then leans every part onto the solver's offset ankle. */
class Leaned extends ModelBuilder {
  constructor(private readonly target: ModelBuilder, private readonly lean: number) { super(); }
  private tip(p: Placement = {}): Placement {
    const [x, y, z] = p.at ?? [0, 0, 0], [rx, ry, rz] = p.rot ?? [0, 0, 0];
    const c = Math.cos(this.lean), s = Math.sin(this.lean);
    return { ...p, at: [x, y * c - z * s, y * s + z * c], rot: [rx + this.lean, ry, rz] };
  }
  override solid(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, p?: Placement): this {
    this.target.solid(geo, color, this.tip(p));
    return this;
  }
  override glow(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, boost?: number, p?: Placement): this {
    this.target.glow(geo, color, boost, this.tip(p));
    return this;
  }
}

function buildPelvis(b: ModelBuilder, hipsY: number): void {
  const z = 0.18, y = hipsY - HIP_DROP;
  b.cyl(1.12, 0.94, 0.24, 12, IRON, { at: [0, hipsY - 0.04, z] });
  b.cyl(1.17, 1.17, 0.09, 12, STEEL, { at: [0, hipsY + 0.02, z] });
  // Keel between the thighs, deepest at the front.
  shell(b, OBSIDIAN, [[-1.12, 0.62, 0.5, -0.14], [-0.62, 1.22, 1.02, -0.12], [0.5, 1.24, 0.94, -0.02],
    [1.08, 0.86, 0.56, 0.08]], { at: [0, y, z] });
  // Split glacis over an air intake, with a chin plate below it.
  for (const s of [-1, 1]) {
    shell(b, PLATE, [[-1.3, 0.3, 0.2, 0.16], [-0.78, 0.6, 0.42, 0.3], [-0.2, 0.54, 0.24, 0.42]],
      { at: [s * 0.33, y, z], rot: [0, -s * 0.16, -s * 0.1] });
  }
  grille(b, 0, y - 0.16, z - 1.15, 0.46, 0.34);
  shell(b, GUNMETAL, [[-1.02, 0.3, 0.22, -0.52], [-0.5, 0.62, 0.42, -0.6], [0.3, 0.5, 0.26, -0.56]], { at: [0, y, z] });
  shell(b, PLATE, [[0.62, 0.94, 0.3, 0.3], [1.02, 0.86, 0.4, 0.2], [1.3, 0.5, 0.2, 0.1]], { at: [0, y, z] });
  // Trunnion carrying both hips.
  b.cyl(0.33, 0.33, 2.5, 12, IRON, { at: [0, y, z], rot: [0, 0, Math.PI / 2] });
  for (const s of [-1, 1]) b.cyl(0.42, 0.42, 0.1, 12, BRASS, { at: [s * 0.67, y, z], rot: [0, 0, Math.PI / 2] });
  b.glow(new THREE.BoxGeometry(0.4, 0.035, 0.03), AMBER, 3.2, { at: [0, y + 0.06, z - 1.13] });
}

function buildThigh(b: ModelBuilder, s: number): void {
  b.cyl(0.46, 0.46, 1.04, 12, IRON, { rot: [0, 0, Math.PI / 2] });
  // The mass is set outboard, clear of the pelvis.
  limb(b, OBSIDIAN, [[-1.2, 0.64, 0.66, 0], [-0.92, 1, 0.94, -0.02], [-0.44, 1.3, 1.28, -0.05],
    [0.06, 1.18, 1.14, 0], [0.42, 0.76, 0.68, 0.04]], { at: [s * 0.08, 0, 0] });
  // Overlapping lames down the front, cut short of the knee shield.
  limb(b, GUNMETAL, [[-1.06, 0.74, 0.2, -0.42], [-0.95, 0.8, 0.26, -0.46], [-0.62, 0.72, 0.2, -0.48]], { at: [s * 0.06, 0, 0] });
  limb(b, PLATE, [[-0.72, 0.94, 0.24, -0.59], [-0.61, 1.04, 0.32, -0.6], [-0.26, 0.9, 0.2, -0.58]], { at: [s * 0.07, 0, 0] });
  limb(b, PLATE, [[-0.34, 1, 0.26, -0.65], [-0.23, 1.1, 0.34, -0.65], [0.1, 0.84, 0.28, -0.52], [0.24, 0.56, 0.12, -0.4]], { at: [s * 0.08, 0, 0] });
  // Domed hip cap over the joint and a blade running down the outer thigh.
  shell(b, GUNMETAL, [[-0.3, 0.66, 0.72], [0, 1.16, 1.18], [0.2, 1.3, 1.32]],
    { at: [s * 0.82, -0.04, 0], rot: [0, -s * Math.PI / 2, 0] });
  b.cyl(0.29, 0.29, 0.14, 6, IRON, { at: [s * 1.12, -0.04, 0], rot: [0, 0, Math.PI / 2] });
  b.solid(prism([[-0.3, 0.44], [0.32, 0.4], [0.5, 0.02], [0.24, -0.98], [-0.12, -1.04], [-0.42, -0.2]], 0.16, 0.035),
    PLATE, { at: [s * 0.8, 0, 0], rot: ACROSS });
  // Hamstring rams.
  for (const t of [-1, 1]) {
    b.cyl(0.18, 0.18, 0.6, 10, IRON, { at: [t * 0.27, -0.44, 0.51], rot: [0.16, 0, 0] });
    b.cyl(0.12, 0.12, 0.98, 10, STEEL, { at: [t * 0.27, -0.76, 0.46], rot: [0.16, 0, 0] });
    b.cyl(0.2, 0.2, 0.09, 10, BRASS, { at: [t * 0.27, -0.74, 0.465], rot: [0.16, 0, 0] });
  }
  bearing(b, 0, -THIGH, 0, 0.46, 1.2);
}

function buildShin(target: ModelBuilder, s: number, footY: number): void {
  const ankleY = footY + 0.36;
  const b = new Leaned(target, -Math.atan2(ANKLE_Z, -ankleY));
  const end = -Math.hypot(ankleY, ANKLE_Z);
  // Prow-shaped knee shield: two raked halves on a backing plate, braced to the axle.
  limb(b, OBSIDIAN, [[-0.52, 0.6, 0.2, -0.54], [-0.16, 1.18, 0.34, -0.56], [0.2, 1.2, 0.34, -0.58], [0.56, 0.6, 0.16, -0.62]]);
  for (const t of [-1, 1]) {
    const half = (points: [number, number][]) => prism(points.map(([u, v]) => [u * t, v]), 0.2, 0.05);
    const rot = [0.08, -t * 0.42, 0] as const;
    b.solid(half([[0.05, -0.56], [0.26, -0.5], [0.5, -0.18], [0.62, 0.08], [0.62, 0.34], [0.4, 0.62], [0.05, 0.62]]), PLATE,
      { at: [0, 0, -0.84], rot });
    b.solid(half([[0.09, 0.12], [0.42, 0.24], [0.48, 0.4], [0.32, 0.68], [0.09, 0.74]]), OBSIDIAN, { at: [0, 0, -0.94], rot });
    b.solid(prism([[-0.12, -0.2], [0.62, -0.26], [0.62, 0.16], [-0.12, 0.2]], 0.14, 0.03), IRON, { at: [t * 0.46, 0, 0], rot: ACROSS });
  }
  b.glow(new THREE.BoxGeometry(0.035, 0.34, 0.03), AMBER, 3.6, { at: [0, -0.16, -0.95], rot: [0.08, 0, 0] });
  limb(b, GUNMETAL, [[-0.82, 0.5, 0.2, -0.46], [-0.7, 0.72, 0.32, -0.48], [-0.36, 0.84, 0.3, -0.46]]);
  limb(b, IRON, [[-0.9, 0.56, 0.6], [-0.3, 0.7, 0.66], [0.02, 0.5, 0.5]]);
  // Greaves flare to the ankle and leave the pile open between them.
  for (const t of [-1, 1]) {
    // The outboard greave is the thicker one.
    const o = t === s ? 0.14 : 0, x = t * o / 2;
    limb(b, OBSIDIAN, [[end + 0.4, 0.32 + o, 0.8, -0.1, t * 0.82 + x], [end + 0.66, 0.54 + o, 1.26, -0.08, t * 0.76 + x],
      [-0.72, 0.46 + o, 1.12, -0.04, t * 0.6 + x], [-0.16, 0.2 + o, 0.64, 0, t * 0.6 + x]]);
    limb(b, PLATE, [[end + 0.46, 0.3 + o, 0.2, -0.58, t * 0.8 + x], [end + 0.7, 0.5 + o, 0.34, -0.68, t * 0.73 + x],
      [-0.72, 0.34 + o, 0.24, -0.6, t * 0.57 + x]]);
    limb(b, PLATE, [[end + 0.54, 0.12, 0.62, 0.06, t * (1.02 + o)], [end + 0.74, 0.14, 0.84, 0.05, t * (1.01 + o)],
      [-0.92, 0.13, 0.68, 0.02, t * (0.88 + o)]]);
    for (let i = 0; i < 3; i++) b.box(0.06, 0.05, 0.44 - i * 0.05, i ? IRON : BRASS, { at: [t * (0.83 + o - i * 0.025), -0.7 + i * 0.12, 0.02] });
  }
  // The pile: housing, striker sleeve, bright ram, recoil stack and collar.
  b.cyl(0.38, 0.42, 0.5, 12, GUNMETAL, { at: [0, -0.8, 0] });
  b.cyl(0.48, 0.48, 0.15, 12, BRASS, { at: [0, -1.06, 0] });
  b.cyl(0.31, 0.31, 0.8, 12, STEEL, { at: [0, -1.44, 0] });
  for (let i = 0; i < 2; i++) b.cyl(0.39, 0.39, 0.06, 12, IRON, { at: [0, end + 0.46 + i * 0.11, 0] });
  b.cyl(0.46, 0.37, 0.16, 12, STEEL, { at: [0, end + 0.32, 0] });
  // Twin hammer cylinders ride behind the calf and drive the collar.
  for (const t of [-1, 1]) {
    b.cyl(0.22, 0.22, 0.62, 12, GUNMETAL, { at: [t * 0.26, -0.87, 0.53] });
    b.cyl(0.25, 0.18, 0.12, 12, BRASS, { at: [t * 0.26, -1.2, 0.53] });
    b.cyl(0.13, 0.13, 0.58, 10, STEEL, { at: [t * 0.25, -1.42, 0.42], rot: [0.42, 0, 0] });
  }
  limb(b, PLATE, [[-1.1, 0.5, 0.14, 0.72], [-0.86, 0.86, 0.26, 0.73], [-0.56, 0.68, 0.16, 0.62]]);
  b.cyl(0.27, 0.27, 1.02, 10, IRON, { at: [0, end, 0], rot: [0, 0, Math.PI / 2] });
}

function buildFoot(b: ModelBuilder): void {
  shell(b, IRON, [[-0.62, 1.34, 0.36, -0.17], [-0.2, 1.62, 0.46, -0.11], [0.4, 1.5, 0.42, -0.13], [0.74, 1, 0.28, -0.2]]);
  // Ankle cheeks carry the axle.
  for (const t of [-1, 1]) {
    shell(b, OBSIDIAN, [[-0.6, 0.26, 0.3, -0.06], [-0.2, 0.42, 0.56, -0.01], [0.28, 0.42, 0.54, -0.02], [0.72, 0.24, 0.26, -0.14]],
      { at: [t * 0.76, 0, 0] });
  }
  // Plough toe: a steel cutting edge under twin raked hoods. Its back edge stays low to clear the striker collar.
  shell(b, OBSIDIAN, [[-1.24, 0.76, 0.14, -0.27], [-1.04, 1.06, 0.36, -0.16], [-0.66, 1.16, 0.46, -0.11], [-0.36, 1, 0.32, -0.18]]);
  b.solid(prism([[0.9, -0.34], [1.42, -0.34], [1.27, -0.23], [0.9, -0.15]], 0.94, 0.02), STEEL, { rot: ACROSS });
  for (const t of [-1, 1]) {
    b.solid(prism([[0.4, 0], [0.66, 0.18], [1, 0.08], [1.24, -0.16], [1.08, -0.18], [0.5, -0.08]], 0.4, 0.04), PLATE,
      { at: [t * 0.25, 0, 0], rot: ACROSS });
    // Hooked side claws arch off the ground and bite at the tip.
    const at = [t * 0.7, 0, -0.1] as const, rot = [0, Math.PI / 2 - t * 0.5, 0] as const;
    b.solid(prism([[-0.3, -0.29], [0.4, -0.29], [0.5, -0.2], [0.74, -0.29], [0.82, -0.08], [0.58, 0.18], [0.22, 0.3], [-0.3, 0.2]], 0.48, 0.05),
      GUNMETAL, { at, rot });
    b.solid(prism([[0.06, 0.27], [0.22, 0.37], [0.62, 0.23], [0.88, -0.05], [0.76, -0.08], [0.52, 0.14]], 0.36, 0.035), PLATE, { at, rot });
    shell(b, STEEL, [[-1.08, 0.1, 0.05, -0.33], [-0.8, 0.36, 0.28, -0.2], [-0.62, 0.34, 0.22, -0.12]], { at, rot: [0, -t * 0.5, 0] });
  }
  // Two heel spades.
  for (const t of [-1, 1]) {
    shell(b, GUNMETAL, [[0, 0.6, 0.46, -0.08], [0.36, 0.56, 0.38, -0.15], [0.66, 0.4, 0.12, -0.3]],
      { at: [t * 0.44, 0, 0.46], rot: [0, t * 0.26, 0] });
  }
  b.box(1.36, 0.05, 1.3, DARK, { at: [0, -0.335, 0] });
}

export function buildHeavyLegs(materials: ModelMaterials, hipsY: number, palette?: FramePalette): LegsVisual {
  return buildPistonLegs(materials, hipsY, palette, 'heavy', HIP_DROP, -THIGH, 0,
    ANKLE_Z, buildPelvis, buildThigh, buildShin, buildFoot);
}
