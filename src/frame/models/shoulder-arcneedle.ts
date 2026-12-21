/**
 * Shock-Needle Launcher 3D model (`arcNeedle`).
 * Long sleek split-prong electromagnetic rail-spire pod with exposed brass/copper accelerator coils,
 * underslung harpoon needle magazine cassette, and high-voltage capacitor fins.
 */
import * as THREE from 'three';
import type { ModelBuilder } from '../../progression/modelkit';
import {
  ACROSS, ALONG_Z, AMBER, BRASS, DARK, FLAT, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL,
  ngon, prism, type ShoulderModelBuilder,
} from './shared';

/** Builds the Shock-Needle Rail-Spire Pod in local mount space (origin = shoulder pylon, -Z = forward). */
export function buildArcNeedle(b: ModelBuilder): void {
  // ---- Heavy recoil mount & articulated pivot saddle ----
  b.solid(prism(ngon(0.26, 8, Math.PI / 8), 0.12, 0.02), IRON, { at: [0, -0.44, 0.12], rot: FLAT });
  b.cyl(0.12, 0.16, 0.32, 20, STEEL, { at: [0, -0.26, 0.12] });
  b.cyl(0.1, 0.1, 0.56, 20, GUNMETAL, { at: [0, -0.08, 0.12], rot: [0, 0, Math.PI / 2] });
  for (const s of [-1, 1]) {
    b.cyl(0.06, 0.06, 0.06, 14, BRASS, { at: [s * 0.31, -0.08, 0.12], rot: [0, 0, Math.PI / 2] });
  }

  // ---- Sleek elongated breech & capacitor spine ----
  b.solid(
    prism([
      [-0.74, -0.14], [0.64, -0.14], [0.84, 0.04], [0.62, 0.34],
      [-0.56, 0.38], [-0.82, 0.16],
    ], 0.52, 0.035),
    OBSIDIAN,
    { rot: ACROSS },
  );
  b.solid(
    prism([[-0.5, 0.3], [0.58, 0.28], [0.46, 0.44], [-0.42, 0.44]], 0.38, 0.022),
    PLATE,
    { rot: ACROSS },
  );

  // Two slotted rail carriers run back into the breech below the capacitor fins.
  for (const s of [-1, 1]) {
    b.solid(prism([[-0.59, 0.01], [0.59, 0.01], [0.76, 0.11], [0.58, 0.29], [-0.58, 0.29], [-0.71, 0.14]],
      0.067, 0.014), GUNMETAL, { at: [s * 0.282, 0, 0], rot: ACROSS });
    b.solid(prism([[-0.46, 0.079], [0.53, 0.079], [0.61, 0.17], [0.5, 0.217], [-0.53, 0.217]],
      0.028, 0.007), DARK, { at: [s * 0.314, 0, 0], rot: ACROSS });
    for (let i = 0; i < 5; i++) {
      b.box(0.024, 0.126, 0.042, PLATE, { at: [s * 0.33, 0.148, -0.43 + i * 0.2], rot: [-0.47, 0, 0] });
    }
  }

  // Underslung 3-needle vertical magazine cassette.
  b.solid(
    prism([[-0.34, -0.34], [0.28, -0.34], [0.36, -0.12], [-0.28, -0.12]], 0.34, 0.025),
    GUNMETAL,
    { at: [0, 0, -0.06], rot: ACROSS },
  );
  // 3 visible glowing charge pips on the magazine flank.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      b.glow(new THREE.BoxGeometry(0.022, 0.045, 0.1), AMBER, 4.0, {
        at: [s * 0.18, -0.24, -0.2 + i * 0.14],
      });
    }
  }

  // ---- High-voltage swept capacitor fins along rear hull ----
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const fz = 0.05 + k * 0.24;
      b.solid(
        prism([[-0.08, -0.04], [0.1, -0.04], [0.06, 0.32], [-0.06, 0.26]], 0.05, 0.012),
        PLATE,
        { at: [s * 0.32, 0.24, fz], rot: [0, Math.PI / 2, -s * 0.48] },
      );
      const fin = { at: [s * 0.349, 0.24, fz] as const, rot: [0, Math.PI / 2, -s * 0.48] as const };
      b.solid(prism([[-0.045, 0.005], [0.052, 0.005], [0.033, 0.26], [-0.03, 0.22]], 0.018, 0.004), IRON, fin);
      b.glow(new THREE.BoxGeometry(0.021, 0.18, 0.012).translate(0, 0.117, 0.009 * s), RED, 3.8, fin);
      b.cyl(0.043, 0.043, 0.098, 12, BRASS, { at: [s * 0.363, 0.249, fz], rot: [0, 0, Math.PI / 2] });
    }
  }

  // ---- Long split-prong electromagnetic rail-spire extending forward (-Z) ----
  for (const s of [-1, 1]) {
    // Bevelled blades with a steel wear strip on each tip.
    b.solid(
      prism([
        [0.42, 0.08], [2.22, 0.06], [2.36, 0.11], [2.14, 0.2], [0.5, 0.24],
      ], 0.085, 0.018),
      GUNMETAL,
      { at: [s * 0.13, 0.08, 0], rot: ACROSS },
    );
    b.solid(prism([[1.95, 0.1], [2.21, 0.092], [2.3, 0.11], [2.12, 0.169], [1.97, 0.17]],
      0.022, 0.006), STEEL, { at: [s * 0.174, 0.08, 0], rot: ACROSS });
    // Inner glowing accelerator track lining the split gap.
    b.glow(new THREE.BoxGeometry(0.022, 0.036, 1.56), RED, 4.4, {
      at: [s * 0.078, 0.18, -1.36],
    });
  }

  // Bottom stabilizer spine beneath the rail gap.
  b.solid(
    prism([[0.48, -0.06], [1.92, -0.02], [2.04, 0.04], [0.54, 0.06]], 0.14, 0.018),
    OBSIDIAN,
    { rot: ACROSS },
  );

  // ---- Exposed copper/brass induction coil rings wrapping the rail spire ----
  for (const cz of [-0.76, -1.04, -1.32, -1.6, -1.88]) {
    // Turn an open winding around the prongs so the needle stays visible down the centre.
    const coil = { at: [0, 0.15, cz] as const, rot: ALONG_Z };
    b.solid(new THREE.LatheGeometry([
      new THREE.Vector2(0.16, -0.032), new THREE.Vector2(0.184, -0.032),
      new THREE.Vector2(0.194, -0.022), new THREE.Vector2(0.194, 0.022),
      new THREE.Vector2(0.184, 0.032), new THREE.Vector2(0.16, 0.032),
    ], 20), BRASS, coil);
    b.solid(new THREE.LatheGeometry([
      new THREE.Vector2(0.16, 0.032), new THREE.Vector2(0.145, 0.032),
      new THREE.Vector2(0.145, -0.032), new THREE.Vector2(0.16, -0.032),
    ], 20), DARK, coil);
  }

  // ---- Visibly chambered steel harpoon needle sitting inside the split prongs ----
  b.cyl(0.026, 0.036, 1.85, 14, STEEL, { at: [0, 0.15, -1.48], rot: ALONG_Z });
  b.cyl(0.046, 0.047, 0.058, 16, GUNMETAL, { at: [0, 0.15, -2.355], rot: ALONG_Z });
  // Sharp conical harpoon tip jutting past the rail forks.
  b.cyl(0.004, 0.038, 0.28, 14, STEEL, { at: [0, 0.15, -2.52], rot: [-Math.PI / 2, 0, 0] });
  // Glowing ionized charge collar behind the harpoon tip.
  b.glow(new THREE.CylinderGeometry(0.039, 0.039, 0.08, 12), AMBER, 4.6, {
    at: [0, 0.15, -2.28],
    rot: ALONG_Z,
  });
}

export const SHOULDER_ARC_NEEDLE: ShoulderModelBuilder = buildArcNeedle;
