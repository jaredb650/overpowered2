/**
 * Twin Shoulder Grenade Cannon 3D model (`twinGrenade`).
 * Heavy twin-tube side-by-side 80 mm breech cannon on an elevating trunnion yoke,
 * dual perforated muzzle brakes, twin curved side drum feeds, and brass pressure vent rings.
 */
import * as THREE from 'three';
import { bore } from './ordnance';
import type { ModelBuilder } from '../../progression/modelkit';
import {
  ACROSS, ALONG_Z, AMBER, BRASS, DARK, FLAT, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL,
  ngon, prism, type ShoulderModelBuilder,
} from './shared';

/** Builds the Twin 80 mm Shoulder Grenade Cannon in local mount space (origin = shoulder pylon, -Z = forward). */
export function buildTwinGrenade(b: ModelBuilder): void {
  // ---- Base turret pedestal & elevating trunnion yoke ----
  b.solid(prism(ngon(0.3, 8, Math.PI / 8), 0.14, 0.02), IRON, { at: [0, -0.48, 0.08], rot: FLAT });
  b.cyl(0.16, 0.21, 0.22, 18, GUNMETAL, { at: [0, -0.36, 0.08] });

  // Heavy elevating yoke cheeks & brass trunnion pivot drums.
  for (const s of [-1, 1]) {
    b.solid(
      prism([[-0.22, -0.38], [0.24, -0.38], [0.22, 0.02], [-0.18, 0.02]], 0.12, 0.02),
      GUNMETAL,
      { at: [s * 0.46, 0, 0.08], rot: ACROSS },
    );
    b.cyl(0.11, 0.11, 0.2, 20, STEEL, { at: [s * 0.54, -0.1, 0.08], rot: [0, 0, Math.PI / 2] });
    b.cyl(0.068, 0.068, 0.06, 14, BRASS, { at: [s * 0.65, -0.1, 0.08], rot: [0, 0, Math.PI / 2] });
    // Rear hydraulic elevation strut.
    b.cyl(0.044, 0.052, 0.36, 12, IRON, { at: [s * 0.28, -0.26, 0.36], rot: [-0.55, 0, 0] });
    b.cyl(0.028, 0.028, 0.42, 10, STEEL, { at: [s * 0.28, -0.18, 0.29], rot: [-0.55, 0, 0] });
  }
  b.box(0.86, 0.1, 0.26, OBSIDIAN, { at: [0, -0.34, 0.08] });

  // ---- Main twin-breech armoured receiver housing ----
  b.solid(
    prism([
      [-0.68, -0.18], [0.58, -0.18], [0.68, -0.04], [0.68, 0.34],
      [0.52, 0.46], [-0.56, 0.46], [-0.74, 0.28], [-0.74, -0.04],
    ], 0.92, 0.045),
    OBSIDIAN,
    { rot: ACROSS },
  );

  // Sloped upper ballistic breech hood & ammo mode indicator strip.
  b.solid(
    prism([[-0.52, 0.4], [0.56, 0.38], [0.66, 0.48], [0.42, 0.533], [-0.44, 0.533]], 0.82, 0.028),
    PLATE,
    { rot: ACROSS },
  );
  b.box(0.706, 0.054, 0.055, IRON, { at: [0, 0.47, -0.67] });
  b.glow(new THREE.BoxGeometry(0.68, 0.028, 0.032), AMBER, 3.8, { at: [0, 0.47, -0.7] });

  // Rear twin brass-capped recoil breech blocks.
  for (const s of [-1, 1]) {
    b.cyl(0.14, 0.14, 0.22, 20, GUNMETAL, { at: [s * 0.24, 0.16, 0.72], rot: ALONG_Z });
    b.cyl(0.095, 0.105, 0.07, 18, BRASS, { at: [s * 0.24, 0.16, 0.84], rot: ALONG_Z });
  }

  // Access hatches above the two breech locks.
  for (const s of [-1, 1]) {
    const x = s * 0.207;
    b.solid(prism([[-0.143, -0.3], [0.096, -0.3], [0.143, -0.21], [0.143, 0.29], [-0.143, 0.29]],
      0.03, 0.008), GUNMETAL, { at: [x, 0.555, 0], rot: ALONG_Z });
    for (let i = 0; i < 4; i++) {
      b.box(0.221, 0.018, 0.046, IRON, { at: [x, 0.572, -0.152 + i * 0.096], rot: [0.34, 0, 0] });
    }
  }

  // ---- Dual curved side-mounted drum feed magazines ----
  for (const s of [-1, 1]) {
    // Feed throat chute linking drum to breech.
    b.solid(
      prism([[-0.22, -0.1], [0.22, -0.1], [0.26, 0.18], [-0.26, 0.18]], 0.18, 0.02),
      IRON,
      { at: [s * 0.5, 0.08, 0.18], rot: ACROSS },
    );
    // Faceted rotary grenade drum with a steel outer rim.
    b.solid(
      prism(ngon(0.28, 20), 0.32, 0.025),
      GUNMETAL,
      { at: [s * 0.62, 0.04, 0.18], rot: ACROSS },
    );
    // Outer drum plate & brass windup hub.
    b.cyl(0.21, 0.21, 0.05, 24, PLATE, { at: [s * 0.78, 0.04, 0.18], rot: [0, 0, Math.PI / 2] });
    b.cyl(0.09, 0.09, 0.08, 16, BRASS, { at: [s * 0.81, 0.04, 0.18], rot: [0, 0, Math.PI / 2] });
    b.solid(new THREE.RingGeometry(0.217, 0.258, 24), STEEL, {
      at: [s * 0.781, 0.04, 0.18], rot: [0, s * Math.PI / 2, 0],
    });
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * i / 4;
      b.cyl(0.031, 0.031, 0.02, 8, IRON, {
        at: [s * 0.804, 0.04 + Math.sin(a) * 0.153, 0.18 + Math.cos(a) * 0.153], rot: [0, 0, Math.PI / 2],
      });
    }
    b.cyl(0.052, 0.052, 0.066, 8, IRON, { at: [s * 0.86, 0.04, 0.18], rot: [0, 0, Math.PI / 2] });
    b.cyl(0.036, 0.036, 0.036, 6, STEEL, { at: [s * 0.89, 0.04, 0.18], rot: [0, 0, Math.PI / 2] });
    // Drum readiness status pip.
    b.glow(new THREE.BoxGeometry(0.026, 0.14, 0.04), RED, 3.6, { at: [s * 0.79, 0.18, -0.02] });
  }

  // ---- Twin side-by-side 80 mm heavy cannons, brass vent rings & perforated muzzle brakes ----
  for (const s of [-1, 1]) {
    const bx = s * 0.24;
    const by = 0.16;

    // Stepped recoil jacket & hydraulic slide sleeve.
    b.cyl(0.155, 0.145, 0.31, 24, PLATE, { at: [bx, by, -0.763], rot: ALONG_Z });
    b.cyl(0.13, 0.12, 0.75, 22, GUNMETAL, { at: [bx, by, -1.265], rot: ALONG_Z });

    // Brass pressure vent collars along each barrel.
    for (const vz of [-0.94, -1.16, -1.38]) {
      b.cyl(0.136, 0.136, 0.055, 20, BRASS, { at: [bx, by, vz], rot: ALONG_Z });
    }

    // Underslung recoil recuperator rod under each tube.
    b.cyl(0.042, 0.042, 0.82, 12, STEEL, { at: [bx, by - 0.15, -1.04], rot: ALONG_Z });

    // Two open side ports between the brake baffles reveal the darker liner.
    b.cyl(0.105, 0.105, 0.26, 20, DARK, { at: [bx, by, -1.755], rot: ALONG_Z });
    for (const z of [-1.64, -1.76, -1.88]) {
      b.solid(prism(ngon(0.166, 8, Math.PI / 8), 0.056, 0.009), OBSIDIAN, { at: [bx, by, z] });
    }
    for (const side of [-1, 1]) {
      b.solid(prism([[-0.082, -0.03], [0.082, -0.03], [0.053, 0.031], [-0.053, 0.031]], 0.256, 0.009),
        OBSIDIAN, { at: [bx, by + side * 0.116, -1.76], rot: [0, 0, side < 0 ? Math.PI : 0] });
    }
    bore(b, bx, by, -1.98, 0.151, 0.095, 0.072, GUNMETAL);
  }

  // Central bridge clamp tying the twin barrels together.
  b.solid(
    prism([[-0.32, -0.14], [0.32, -0.14], [0.28, 0.14], [-0.28, 0.14]], 0.14, 0.02),
    PLATE,
    { at: [0, 0.16, -1.06] },
  );
  // Thin glowing fire-control optic perched between the barrels.
  b.solid(prism([[-0.05, -0.04], [0.05, -0.04], [0.045, 0.038], [-0.045, 0.038]], 0.24, 0.01),
    IRON, { at: [0, 0.32, -0.78] });
  b.glow(new THREE.BoxGeometry(0.07, 0.036, 0.024), RED, 4.2, { at: [0, 0.32, -0.91] });
}

export const SHOULDER_TWIN_GRENADE: ShoulderModelBuilder = buildTwinGrenade;
