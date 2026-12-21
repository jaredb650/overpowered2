/**
 * Point Defence active protection turret model (`pointdef`).
 * Sleek bevelled dome turret in plate/steel with a canted phased-array radar panel (amber trim)
 * and a compact twin-barrel rapid interceptor stub.
 */
import * as THREE from 'three';
import { bore } from './ordnance';
import type { ModelBuilder } from '../../progression/modelkit';
import {
  ACROSS, ALONG_Z, AMBER, DARK, FLAT, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL,
  ngon, prism, type ShoulderModelBuilder,
} from './shared';

export function buildPointDef(b: ModelBuilder): void {
  // Turret pedestal & octagonal azimuth slewing ring.
  b.cyl(0.22, 0.28, 0.34, 24, IRON, { at: [0, -0.34, 0] });
  b.solid(prism(ngon(0.42, 8, Math.PI / 8), 0.14, 0.025), STEEL, { at: [0, -0.14, 0], rot: FLAT });

  // Sleek bevelled dome turret body: layered faceted cupola in PLATE / STEEL / OBSIDIAN.
  b.solid(prism(ngon(0.48, 8, Math.PI / 8), 0.24, 0.04), OBSIDIAN, { at: [0, 0.02, 0], rot: FLAT });
  b.solid(prism(ngon(0.44, 8, Math.PI / 8), 0.22, 0.045), PLATE, { at: [0, 0.2, 0], rot: FLAT });
  b.solid(prism(ngon(0.32, 8, Math.PI / 8), 0.14, 0.035), STEEL, { at: [0, 0.36, 0.02], rot: FLAT });

  // Rear sensor counterweight bustle & cooling gill collar.
  b.solid(
    prism([[-0.56, -0.06], [-0.14, -0.06], [-0.1, 0.28], [-0.46, 0.32], [-0.6, 0.12]], 0.54, 0.035),
    GUNMETAL,
    { rot: ACROSS },
  );

  // Stepped slew bearing and recessed rear cooling gills.
  b.cyl(0.38, 0.36, 0.042, 28, GUNMETAL, { at: [0, -0.216, 0] });
  b.solid(prism([[-0.18, -0.07], [0.18, -0.07], [0.21, 0.03], [0.16, 0.09], [-0.16, 0.09], [-0.21, 0.03]],
    0.04, 0.009), DARK, { at: [0, 0.06, 0.603] });
  for (let i = 0; i < 3; i++) {
    b.box(0.32, 0.02, 0.034, PLATE, { at: [0, 0.019 + i * 0.047, 0.619], rot: [-0.34, 0, 0] });
  }

  // Primary canted phased-array radar panel atop the rear dome + twin cheek track-radar pads.
  b.solid(
    prism([
      [-0.32, -0.2], [0.32, -0.2], [0.38, -0.1], [0.34, 0.18],
      [0.24, 0.24], [-0.24, 0.24], [-0.34, 0.18], [-0.38, -0.1],
    ], 0.1, 0.022),
    GUNMETAL,
    { at: [0, 0.56, 0.12], rot: [-0.34, 0, 0] },
  );
  // Recessed dark AESA emitter face + thin inset AMBER radar trim border.
  b.solid(
    prism([[-0.26, -0.14], [0.26, -0.14], [0.28, 0.12], [0.2, 0.18], [-0.2, 0.18], [-0.28, 0.12]], 0.04, 0.008),
    DARK,
    { at: [0, 0.57, 0.075], rot: [-0.34, 0, 0] },
  );
  // Lay out the emitter tiles and edge lights in the plane of the canted face.
  const face = (x: number, y: number) => ({
    at: [x, 0.57 + y * Math.cos(0.34) - 0.022 * Math.sin(0.34),
      0.075 - y * Math.sin(0.34) - 0.022 * Math.cos(0.34)] as const,
    rot: [-0.34, 0, 0] as const,
  });
  for (let i = -2; i <= 2; i++) {
    for (let j = -1; j <= 1; j++) {
      b.box(0.082, 0.062, 0.01, i === 0 ? PLATE : GUNMETAL, face(i * 0.097, 0.012 + j * 0.076));
    }
  }
  for (const y of [-0.119, 0.144]) {
    b.glow(new THREE.BoxGeometry(0.46, 0.018, 0.014), AMBER, 4.2, face(0, y));
  }
  // Radar support yoke struts.
  for (const s of [-1, 1]) {
    b.solid(
      prism([[-0.05, -0.14], [0.06, -0.14], [0.05, 0.16], [-0.04, 0.16]], 0.07, 0.012),
      STEEL,
      { at: [s * 0.24, 0.42, 0.16], rot: [-0.22, 0, 0] },
    );
    b.cyl(0.064, 0.064, 0.057, 16, IRON, { at: [s * 0.29, 0.407, 0.151], rot: [0, 0, Math.PI / 2] });
    b.cyl(0.036, 0.036, 0.032, 8, STEEL, { at: [s * 0.32, 0.407, 0.151], rot: [0, 0, Math.PI / 2] });
    // Side canted track-radar cheek pods.
    b.solid(
      prism([[-0.18, -0.1], [0.2, -0.1], [0.24, 0.08], [-0.14, 0.12]], 0.1, 0.02),
      PLATE,
      { at: [s * 0.46, 0.14, -0.02], rot: [0, s * 0.24, s * -0.18] },
    );
    b.solid(prism([[-0.122, -0.03], [0.127, -0.03], [0.146, 0.034], [-0.095, 0.034]], 0.04, 0.008),
      IRON, { at: [s * 0.494, 0.14, -0.04], rot: [0, Math.PI / 2 + s * 0.24, 0] });
    b.glow(new THREE.BoxGeometry(0.02, 0.022, 0.24), AMBER, 3.6, { at: [s * 0.51, 0.14, -0.04], rot: [0, s * 0.24, 0] });
  }

  // Compact twin-barrel rapid interceptor stub + bevelled armoured mantlet projecting along -Z.
  b.solid(
    prism([[-0.22, -0.12], [0.22, -0.12], [0.26, 0.04], [0.18, 0.14], [-0.18, 0.14], [-0.26, 0.04]], 0.34, 0.025),
    OBSIDIAN,
    { at: [0, 0.14, -0.42] },
  );
  b.solid(
    prism([[-0.17, -0.08], [0.17, -0.08], [0.19, 0.06], [-0.19, 0.06]], 0.16, 0.016),
    GUNMETAL,
    { at: [0, 0.14, -0.58] },
  );
  // Twin short rapid-fire interceptor barrels with steel shrouds and iron muzzle brakes.
  for (const x of [-0.095, 0.095]) {
    b.cyl(0.048, 0.042, 0.283, 18, STEEL, { at: [x, 0.14, -0.7785], rot: ALONG_Z });
    b.cyl(0.068, 0.059, 0.08, 20, PLATE, { at: [x, 0.14, -0.695], rot: ALONG_Z });
    b.cyl(0.053, 0.053, 0.026, 16, GUNMETAL, { at: [x, 0.14, -0.89], rot: ALONG_Z });
    bore(b, x, 0.14, -1.01, 0.052, 0.028, 0.09, IRON, 18);
  }

  // Forward electro-optical tracking lens + thin inset active status diode.
  b.cyl(0.048, 0.056, 0.12, 18, IRON, { at: [0, 0.34, -0.44], rot: ALONG_Z });
  bore(b, 0, 0.34, -0.554, 0.054, 0.039, 0.054, STEEL, 18);
  b.glow(new THREE.CylinderGeometry(0.03, 0.03, 0.014, 16), RED, 4.5, { at: [0, 0.34, -0.53], rot: ALONG_Z });
  b.glow(new THREE.BoxGeometry(0.2, 0.02, 0.02), AMBER, 3.8, { at: [0, 0.04, -0.592] });
}

export const SHOULDER_POINTDEF: ShoulderModelBuilder = buildPointDef;
