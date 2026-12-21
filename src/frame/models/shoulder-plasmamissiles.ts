/**
 * Vertical Plasma Missile Rack 3D model (`plasmaMissiles`).
 * Tilted 6-cell vertical-launch VLS honeycomb silo box with bevelled hinged blast doors,
 * glowing plasma cell rims, and rear exhaust blast deflector louvers.
 */
import * as THREE from 'three';
import type { ModelBuilder } from '../../progression/modelkit';
import {
  ACROSS, AMBER, BRASS, DARK, FLAT, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL,
  ngon, prism, type ShoulderModelBuilder,
} from './shared';

/** Slight backward cant (~14 deg) so VLS tubes clear the chassis crown on vertical ignition. */
const VLS_TILT = 0.24;

/** Builds the 6-Cell Vertical Plasma Missile Rack in local mount space (origin = shoulder pylon, -Z = forward). */
export function buildPlasmaMissiles(b: ModelBuilder): void {
  // ---- Reinforced VLS pedestal & lower exhaust plenum ----
  b.solid(prism(ngon(0.3, 8, Math.PI / 8), 0.14, 0.02), IRON, { at: [0, -0.44, 0.06], rot: FLAT });
  b.cyl(0.15, 0.19, 0.26, 20, STEEL, { at: [0, -0.28, 0.06] });

  // Heavy lower blast-deflector manifold box.
  b.solid(
    prism([[-0.56, -0.24], [0.52, -0.24], [0.62, -0.06], [0.54, 0.12], [-0.52, 0.12], [-0.62, -0.06]], 1.02, 0.04),
    IRON,
    { rot: ACROSS },
  );

  // Rear exhaust blast deflector louvers (venting vertical ignition plume backward/downward).
  for (let i = 0; i < 4; i++) {
    b.solid(
      prism([[-0.42, -0.02], [0.42, -0.02], [0.38, 0.05], [-0.38, 0.05]], 0.18, 0.012),
      PLATE,
      { at: [0, -0.14 + i * 0.13, 0.56 + i * 0.03], rot: [0.58, 0, 0] },
    );
  }

  // ---- Tilted 6-cell VLS honeycomb silo casing ----
  b.solid(
    prism([
      [-0.48, -0.1], [0.46, -0.1], [0.54, 0.06], [0.54, 0.72],
      [0.42, 0.84], [-0.42, 0.84], [-0.54, 0.68], [-0.54, 0.06],
    ], 0.96, 0.045),
    OBSIDIAN,
    { at: [0, 0.06, 0.04], rot: [0, Math.PI / 2, 0] },
  );

  // Side cheek reinforcing plates & brass hydraulic door actuators.
  for (const s of [-1, 1]) {
    b.solid(
      prism([[-0.38, 0.02], [0.38, 0.02], [0.44, 0.66], [-0.36, 0.66]], 0.09, 0.02),
      GUNMETAL,
      { at: [s * 0.5, 0.08, 0.04], rot: ACROSS },
    );
    b.cyl(0.042, 0.042, 0.48, 14, BRASS, { at: [s * 0.55, 0.44, -0.14], rot: [VLS_TILT, 0, 0] });
    b.cyl(0.03, 0.03, 0.52, 14, STEEL, { at: [s * 0.55, 0.48, 0.18], rot: [VLS_TILT, 0, 0] });
    // Mount the rams in stepped sockets at the ends of the strokes.
    for (const d of [-0.198, 0.198]) {
      for (const z of [-0.14, 0.18]) {
        b.cyl(0.053, 0.058, 0.073, 14, IRON, {
          at: [s * 0.534, (z < 0 ? 0.44 : 0.48) + Math.cos(VLS_TILT) * d, z + Math.sin(VLS_TILT) * d],
          rot: [VLS_TILT, 0, 0],
        });
      }
    }
    b.solid(prism([[-0.052, -0.26], [0.052, -0.26], [0.052, 0.21], [0, 0.268], [-0.052, 0.21]], 0.039, 0.009),
      DARK, { at: [s * 0.542, 0.42, 0.02], rot: ACROSS });
    // Glowing side capacitor strip.
    b.glow(new THREE.BoxGeometry(0.026, 0.46, 0.055), AMBER, 3.8, { at: [s * 0.56, 0.42, 0.02] });
  }

  // ---- 2×3 Honeycomb hexagonal VLS launch cells facing UP (+Y) ----
  const topY = 0.88;
  const colXs = [-0.28, 0, 0.28];
  const rowZs = [-0.22, 0.18];

  // Recessed dark cell deck plate.
  b.solid(prism([[-0.43, -0.36], [0.43, -0.36], [0.43, 0.36], [-0.43, 0.36]], 0.032, 0.008),
    DARK, { at: [0, 0.938, -0.02], rot: FLAT });
  for (const cz of rowZs) {
    for (const cx of colXs) {
      // Cut through the hex collar and turn the lit ring inward over the launch well.
      const shell = new THREE.Shape(ngon(0.13, 6).map(([x, y]) => new THREE.Vector2(x, y)));
      const hole = new THREE.Path();
      hole.absarc(0, 0, 0.092, 0, 2 * Math.PI, true);
      shell.holes.push(hole);
      b.solid(new THREE.ExtrudeGeometry(shell, {
        depth: 0.03, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, curveSegments: 8,
      }), GUNMETAL, { at: [cx, 0.95, cz], rot: FLAT });
      b.glow(new THREE.LatheGeometry([
        new THREE.Vector2(0.106, 0), new THREE.Vector2(0.104, 0.009),
        new THREE.Vector2(0.094, 0.009), new THREE.Vector2(0.092, 0),
      ], 16), RED, 4.3, { at: [cx, 0.984, cz] });
      b.cyl(0.025, 0.072, 0.065, 16, PLATE, { at: [cx, 0.98, cz] });
    }
  }

  // ---- Hinged bevelled blast doors flared open fore and aft ----
  b.solid(
    prism([[-0.44, -0.04], [0.44, -0.04], [0.4, 0.24], [-0.4, 0.24]], 0.065, 0.018),
    PLATE,
    { at: [0, topY + 0.14, -0.48], rot: [-0.52, 0, 0] },
  );
  b.solid(
    prism([[-0.44, -0.04], [0.44, -0.04], [0.4, 0.24], [-0.4, 0.24]], 0.065, 0.018),
    PLATE,
    { at: [0, topY + 0.14, 0.46], rot: [0.58, 0, 0] },
  );

  for (const s of [-1, 1]) {
    const angle = s < 0 ? -0.52 : 0.58;
    const z = s < 0 ? -0.48 : 0.46;
    for (const x of [-0.28, 0, 0.28]) {
      b.cyl(0.05, 0.05, 0.19, 14, IRON, { at: [x, 0.958, z - s * 0.035], rot: [0, 0, Math.PI / 2] });
      b.cyl(0.026, 0.026, 0.26, 12, BRASS, { at: [x, 0.958, z - s * 0.035], rot: [0, 0, Math.PI / 2] });
      b.solid(prism([[-0.098, 0], [0.098, 0], [0.075, 0.19], [-0.075, 0.19]], 0.024, 0.007)
        .translate(0, 0, s * 0.034), GUNMETAL, { at: [x, topY + 0.14, z], rot: [angle, 0, 0] });
    }
  }

  // Forward target-acquisition optical visor bar.
  b.solid(
    prism([[-0.38, -0.06], [0.38, -0.06], [0.34, 0.08], [-0.34, 0.08]], 0.12, 0.02),
    PLATE,
    { at: [0, 0.54, -0.52] },
  );
  b.glow(new THREE.BoxGeometry(0.62, 0.032, 0.026), AMBER, 4.2, { at: [0, 0.54, -0.59] });
}

export const SHOULDER_PLASMA_MISSILES: ShoulderModelBuilder = buildPlasmaMissiles;
