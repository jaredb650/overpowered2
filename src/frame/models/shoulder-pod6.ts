/** Six-tube lock-on missile pod model, with paired banks of recessed launch cells. */
import * as THREE from 'three';
import { bore } from './ordnance';
import type { ModelBuilder } from '../../progression/modelkit';
import { ACROSS, ALONG_Z, DARK, IRON, OBSIDIAN, PLATE, RED, STEEL, prism } from './shared';

/** Shoulder 6-tube lock-on missile pod built in local mount space so it can slump when knocked offline. */
export function buildPod6(b: ModelBuilder): void {
  b.cyl(0.12, 0.14, 0.55, 20, STEEL, { at: [-0.12, -0.52, 0.06], rot: [0, 0, -0.22] });
  b.solid(prism([[-0.684, -0.44], [0.68, -0.44], [0.76, -0.28], [0.76, 0.32], [0.58, 0.46], [-0.64, 0.46], [-0.706, 0.28]], 1.18, 0.05), OBSIDIAN, { rot: ACROSS });
  b.solid(prism([[-0.56, 0.38], [0.58, 0.38], [0.46, 0.519], [-0.48, 0.519]], 1.06, 0.03), PLATE, { rot: ACROSS });
  // Three rear blast grilles line up with the paired cells.
  for (const x of [-0.31, 0, 0.31]) {
    b.solid(prism([[-0.122, -0.28], [0.122, -0.28], [0.122, 0.2], [0.076, 0.26], [-0.122, 0.26]],
      0.06, 0.009), DARK, { at: [x, 0, 0.745] });
    for (let i = 0; i < 5; i++) {
      b.box(0.196, 0.037, 0.058, PLATE, { at: [x, -0.211 + i * 0.1, 0.777], rot: [-0.42, 0, 0] });
    }
  }
  // Clipped faceplate and horizontal divider shield the two rows of seekers.
  b.solid(prism([[-0.48, -0.35], [0.48, -0.35], [0.53, -0.27], [0.53, 0.27],
    [0.46, 0.35], [-0.46, 0.35], [-0.53, 0.27], [-0.53, -0.27]], 0.08, 0.012),
    DARK, { at: [0, 0, -0.795] });
  b.solid(prism([[-0.49, -0.016], [0.49, -0.016], [0.46, 0.016], [-0.46, 0.016]], 0.08, 0.008),
    PLATE, { at: [0, 0, -0.86] });
  // Armour seams and inset maintenance panel on the lid.
  b.solid(prism([[-0.32, -0.29], [0.32, -0.29], [0.38, -0.2], [0.38, 0.28], [-0.38, 0.28], [-0.38, -0.2]],
    0.024, 0.006), IRON, { at: [0, 0.541, 0.02], rot: ALONG_Z });
  for (let i = 0; i < 5; i++) {
    b.box(0.56, 0.014, 0.044, PLATE, { at: [0, 0.557, -0.16 + i * 0.09], rot: [0.3, 0, 0] });
  }
  for (const s of [-1, 1]) {
    b.solid(prism([[-0.66, -0.32], [0.86, -0.28], [0.98, 0.23], [0.46, 0.41], [-0.6, 0.31]], 0.12, 0.02),
      PLATE, { at: [s * 0.59, 0, 0], rot: ACROSS });
    b.solid(prism([[-0.12, -0.17], [0.4, -0.17], [0.44, 0.11], [0.34, 0.19], [-0.12, 0.19]], 0.026, 0.008),
      OBSIDIAN, { at: [s * 0.65, 0, 0], rot: ACROSS });
    for (let i = 0; i < 4; i++) {
      b.box(0.02, 0.24, 0.05, STEEL, { at: [s * 0.664, 0, -0.32 + i * 0.11], rot: [-0.36, 0, 0] });
    }
    for (const z of [-0.51, 0.17, 0.49]) {
      b.solid(prism([[-0.03, -0.24], [0.03, -0.24], [0.044, 0.22], [0, 0.26], [-0.03, 0.22]], 0.066, 0.009),
        IRON, { at: [s * 0.645, 0, z], rot: ACROSS });
      for (const y of [-0.19, 0.19]) {
        b.cyl(0.021, 0.021, 0.016, 6, STEEL, { at: [s * 0.679, y, z], rot: [0, 0, Math.PI / 2] });
      }
    }
  }
  for (let i = 0; i < 6; i++) {
    const tx = ((i % 3) - 1) * 0.31;
    const ty = i < 3 ? 0.18 : -0.18;
    bore(b, tx, ty, -0.92, 0.12, 0.092, 0.085, IRON, 18);
    // The larger cylinder end faces the launch cell, leaving the seeker visible at the point.
    b.cyl(0.075, 0.055, 0.072, 16, PLATE, { at: [tx, ty, -0.87], rot: ALONG_Z });
    b.cyl(0.06, 0.058, 0.016, 16, STEEL, { at: [tx, ty, -0.907], rot: ALONG_Z });
    b.cyl(0.056, 0.03, 0.058, 16, PLATE, { at: [tx, ty, -0.94], rot: ALONG_Z });
    b.glow(new THREE.CylinderGeometry(0.028, 0.022, 0.03, 12), RED, 4.2, { at: [tx, ty, -0.974], rot: ALONG_Z });
  }
}
