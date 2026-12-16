import * as THREE from 'three';
import type { ModelBuilder, ModelMaterials } from '../../../progression/modelkit';
import { bearing, grille, shell, yoke } from '../armor';
import {
  ACROSS, ALONG_Z, AMBER, BRASS, DARK, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL, frameBuilder, prism,
  type ChassisPlaces, type CockpitVisual, type FramePalette,
} from '../shared';

function spine(b: ModelBuilder, width: number): void {
  b.cyl(0.89, 0.76, 0.42, 12, IRON, { at: [0, 0.21, 0] });
  b.cyl(0.92, 0.92, 0.085, 12, STEEL, { at: [0, 0.32, 0] });
  shell(b, OBSIDIAN, [[-1.63, 0.98, 0.68, 0.92], [-0.74, width, 1.72, 1.17],
    [0.53, width, 1.96, 1.27], [1.52, 1.73, 1.43, 1.22]]);
  for (const s of [-1, 1]) {
    b.cyl(0.11, 0.14, 0.88, 10, STEEL, { at: [s * 0.63, 0.46, -0.71], rot: [-0.51, 0, s * -0.31] });
    b.cyl(0.17, 0.17, 0.24, 10, BRASS, { at: [s * 0.57, 0.31, -0.61], rot: [-0.51, 0, s * -0.31] });
    b.box(1.02, 0.63, 0.87, IRON, { at: [s * 1.27, 1.43, -0.16] });
    shell(b, GUNMETAL, [[0.68, 0.64, 0.86], [1.57, 0.82, 1.64, 0.17], [2.06, 0.68, 1.18, 0.06]],
      { at: [s * 1.14, 1.35, 0] });
    b.cyl(0.27, 0.37, 0.67, 12, IRON, { at: [s * 1.2, 0.84, 1.91], rot: [0.23, 0, -s * 0.09] });
    b.cyl(0.36, 0.39, 0.12, 12, STEEL, { at: [s * 1.2, 0.51, 1.98], rot: [0.23, 0, -s * 0.09] });
    b.glow(new THREE.CylinderGeometry(0.25, 0.3, 0.08, 12), AMBER, 3, { at: [s * 1.2, 0.43, 2], rot: [0.23, 0, -s * 0.09] });
    for (let i = 0; i < 3; i++) {
      b.box(0.44, 0.09, 0.15, DARK, { at: [s * 1.14, 1.66 - i * 0.17, 2.05], rot: [-0.2, 0, 0] });
    }
  }
  // Split radiator, visible on the chase camera.
  shell(b, IRON, [[1.09, 1.92, 1.52], [1.82, 1.68, 1.96], [2.15, 1.46, 1.46]], { at: [0, 1.33, 0] });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const y = 0.76 + i * 0.26;
      b.box(0.64, 0.095, 0.28, PLATE, { at: [s * 0.39, y, 2.22], rot: [0.4, 0, s * 0.24] });
      b.glow(new THREE.BoxGeometry(0.45, 0.035, 0.06), AMBER, 2.1, { at: [s * 0.39, y - 0.092, 2.16], rot: [0, 0, s * 0.24] });
    }
  }
}

export function bureauHull(b: ModelBuilder): void {
  spine(b, 2.36);
  yoke(b, 1.75, 2.21);
  shell(b, GUNMETAL, [[-2.16, 1.16, 0.74, 1.19], [-1.64, 1.61, 1.38, 1.24],
    [-0.75, 1.46, 1.56, 1.27], [0.29, 1.54, 1.14, 1.46]]);
  shell(b, PLATE, [[-2.34, 1.23, 0.11, 1.5], [-1.49, 1.63, 0.48, 1.81],
    [-0.38, 1.17, 0.44, 2.1], [0.41, 1.31, 0.22, 2.16]]);
  shell(b, OBSIDIAN, [[-2.31, 0.71, 0.18, 0.96], [-1.86, 1.13, 0.59, 0.81], [-0.52, 1.31, 0.55, 0.57]]);
  b.box(1.16, 0.35, 0.13, DARK, { at: [0, 1.28, -2.16] });
  grille(b, 0, 0.86, -2.19, 0.52, 0.21, 3);
  for (const s of [-1, 1]) {
    shell(b, OBSIDIAN, [[-2.19, 0.28, 0.62, 1.15, 0.69 * s], [-1.51, 0.88, 1.03, 1.32, 0.95 * s],
      [-0.35, 0.74, 1.14, 1.57, s]]);
    shell(b, PLATE, [[-2.09, 0.24, 0.16, 1.54, 0.78 * s], [-1.55, 0.66, 0.38, 1.84, 1.02 * s],
      [-0.44, 0.52, 0.48, 1.98, 1.1 * s]]);
    b.cyl(0.09, 0.1, 0.1, 8, STEEL, { at: [s * 0.69, 1.25, -2.21], rot: ALONG_Z });
    b.glow(new THREE.CylinderGeometry(0.054, 0.054, 0.055, 8), RED, 3, { at: [s * 0.69, 1.25, -2.26], rot: ALONG_Z });
    b.box(0.42, 0.16, 0.67, IRON, { at: [s * 1.55, 2.19, 0.2] });
  }
  for (let i = 0; i < 2; i++) {
    b.cyl(0.014, 0.043, 1.55 - i * 0.54, 7, STEEL, { at: [-1.49 - i * 0.14, 2.84 - i * 0.27, 0.47], rot: [0.22, 0, 0.14] });
  }
}

const ARBITER: ChassisPlaces = {
  eye: [0, 1.33, -1.02], head: [0, 2.26, -0.78],
  leftArm: [-2.02, 0.04, -1.14], rightArm: [2.02, 0.04, -1.14],
  shoulders: [[1.82, 2.61, 0.28], [-1.82, 2.61, 0.28], [0, 2.96, 1.24]], jets: [0, 1, 1.95],
};
const SHRIKE: ChassisPlaces = {
  eye: [0, 1.26, -1.2], head: [0, 2.14, -0.92],
  leftArm: [-1.59, 0.02, -1.33], rightArm: [1.59, 0.02, -1.33],
  shoulders: [[1.55, 2.43, 0.52], [-1.55, 2.43, 0.52], [0, 2.7, 1]], jets: [0, 1, 1.95],
  posturePitch: -0.08,
};

export function foundryChassis(materials: ModelMaterials, palette: FramePalette | undefined, heavy: boolean): CockpitVisual {
  const b = frameBuilder(palette);
  const places = heavy ? ARBITER : SHRIKE;
  spine(b, heavy ? 2.85 : 1.87);
  yoke(b, places.rightArm[0], heavy ? 2.44 : 2.15, heavy);
  if (heavy) {
    shell(b, GUNMETAL, [[-2.03, 1.58, 1.14, 1.19], [-1.28, 2.63, 1.68, 1.28], [0.45, 2.67, 1.46, 1.35]]);
    grille(b, 0, 1.03, -2.07, 1.04, 0.57, 6);
    shell(b, PLATE, [[-2.23, 1.29, 0.16, 1.63], [-1.62, 1.88, 0.42, 1.85], [-0.43, 1.68, 0.25, 2.12]]);
    b.glow(new THREE.BoxGeometry(0.87, 0.055, 0.08), RED, 3, { at: [0, 1.46, -2.06] });
    bearing(b, 0, 2.46, 1.23, 0.46, 1.08);
    for (const s of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        shell(b, j === 1 ? OBSIDIAN : PLATE, [[-0.67, 0.45, 0.24], [-0.27, 0.85, 0.41, 0.03], [0.41, 0.77, 0.36]],
          { at: [s * (1.02 + j * 0.08), 0.85 + 0.42 * j, -1.54 + j * 0.11], rot: [0, -s * 0.28, s * 0.22] });
      }
      shell(b, GUNMETAL, [[0.32, 0.58, 1.09], [1.09, 0.86, 2.12, 0.45], [1.89, 0.66, 1.9, 0.58]],
        { at: [s * 1.06, 1.87, 0], rot: [0, 0, -s * 0.13] });
      grille(b, s * 1.24, 2.81, 0.74, 0.5, 0.65);
      b.box(0.48, 0.52, 0.75, IRON, { at: [s * 1.82, 2.36, 0.27] });
    }
  } else {
    // Split forward chines, ventral keel and swept blade stabilisers.
    shell(b, IRON, [[-2.61, 0.32, 0.36, 0.91], [-1.34, 1.18, 1.26, 1.25], [0.38, 1.46, 1.52, 1.33]]);
    for (const s of [-1, 1]) {
      shell(b, PLATE, [[-2.71, 0.13, 0.12, 1.08, s * 0.22], [-1.45, 0.62, 0.67, 1.56, s * 0.58],
        [-0.23, 0.69, 0.74, 1.68, s * 0.77], [0.65, 0.45, 0.56, 1.56, s * 0.87]]);
      shell(b, OBSIDIAN, [[-2.45, 0.16, 0.09, 0.81, s * 0.19], [-1.37, 0.69, 0.46, 0.92, s * 0.63],
        [0.1, 0.82, 0.69, 1.12, s * 0.74]]);
      b.glow(new THREE.BoxGeometry(0.07, 0.05, 0.58), RED, 3, { at: [s * 0.51, 1.14, -1.97], rot: [-0.14, s * 0.33, 0] });
      for (let j = 0; j < 2; j++) {
        shell(b, j ? GUNMETAL : PLATE, [[-0.42, 0.38, 0.27], [0.75, 0.65, 0.79, 0.18, s * 0.45],
          [2.86 - j * 0.38, 0.13, 0.33, 1.16, s * 1.86]], { at: [s * 1.64, 1.82 - j * 0.51, 0.44] });
      }
    }
  }
  const exterior = materials.group(b);
  exterior.name = heavy ? 'chassis.arbiter' : 'chassis.shrike';
  return { exterior, replacesHull: true, places };
}
