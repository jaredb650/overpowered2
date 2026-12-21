/** The 40 mm autocannon on hydraulic recoil rails with an armoured melee strike-gauntlet blade. */
import * as THREE from 'three';
import type { GunSpec } from '../../vehicles/guns';
import { bore } from './ordnance';
import { ACROSS, ALONG_Z, AMBER, BRASS, DARK, FLAT, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL, prism } from './shared';

export const CANNON_ARM: GunSpec = {
  name: 'frame-cannon',
  build: b => {
    // Heavy chamfered breech housing (+u forward along -Z).
    b.solid(prism([[-1.18, -0.36], [0.54, -0.34], [0.76, -0.1], [0.72, 0.26], [0.34, 0.48], [-0.98, 0.48], [-1.24, 0.2]], 0.84, 0.05), OBSIDIAN, { rot: ACROSS });
    // Sloped mantle with a gasketed, dogged-down inspection hatch.
    b.solid(prism([[-0.92, 0.42], [0.42, 0.4], [0.64, 0.28], [0.24, 0.536], [-0.8, 0.536]], 0.78, 0.028), PLATE, { rot: ACROSS });
    const hatch = [[-0.25, -0.64], [0.25, -0.64], [0.25, 0.04], [0.15, 0.16], [-0.15, 0.16], [-0.25, 0.04]] as const;
    b.solid(prism(hatch, 0.028, 0.009), DARK, { at: [0, 0.566, 0], rot: FLAT });
    b.solid(prism(hatch, 0.04, 0.013), GUNMETAL, { at: [0, 0.591, 0], scale: [0.9, 0.94, 1], rot: FLAT });
    for (const s of [-1, 1]) {
      b.cyl(0.043, 0.043, 0.17, 16, STEEL, { at: [0.26, 0.571, 0.25 + s * 0.215], rot: ALONG_Z });
      b.solid(prism([[-0.1, -0.038], [0.075, -0.038], [0.1, 0], [0.075, 0.038], [-0.1, 0.038]], 0.045, 0.009), STEEL, {
        at: [-0.246, 0.59, 0.25 + s * 0.215], rot: FLAT,
      });
      b.cyl(0.028, 0.028, 0.024, 6, IRON, { at: [-0.307, 0.602, 0.25 + s * 0.215] });
    }
    b.solid(prism([[-0.07, -0.49], [0.07, -0.49], [0.07, -0.1], [0, 0], [-0.07, -0.1]], 0.016, 0.003), IRON, { at: [0, 0.607, 0], rot: FLAT });

    // The clip's opening faces up. Each round has a rolled rim and a dark primer.
    b.solid(prism([[-0.64, -0.24], [0.24, -0.24], [0.28, 0.18], [-0.56, 0.24]], 0.34, 0.03), GUNMETAL, { at: [0.56, -0.02, 0.2], rot: ACROSS });
    b.solid(prism([[-0.61, 0.02], [0.05, 0.02], [0.08, 0.19], [-0.56, 0.23]], 0.272, 0.014), DARK, { at: [0.569, 0, 0], rot: ACROSS });
    for (let i = 0; i < 4; i++) {
      const z = 0.016 + i * 0.15, y = 0.202 + i * 0.009;
      b.cyl(0.057, 0.05, 0.25, 16, BRASS, { at: [0.565, y, z], rot: [0, 0, -Math.PI / 2] });
      b.cyl(0.063, 0.063, 0.032, 16, BRASS, { at: [0.705, y, z], rot: [0, 0, -Math.PI / 2] });
      b.cyl(0.023, 0.023, 0.018, 12, IRON, { at: [0.719, y, z], rot: [0, 0, -Math.PI / 2] });
    }
    // Twin hydraulic recoil recuperators and the cast fork tying the rods together.
    for (const s of [-1, 1]) {
      const x = s * 0.28;
      b.cyl(0.085, 0.085, 1.05, 20, IRON, { at: [x, -0.28, -0.68], rot: ALONG_Z });
      b.cyl(0.055, 0.055, 0.48, 20, STEEL, { at: [x, -0.28, -1.28], rot: ALONG_Z });
      b.cyl(0.095, 0.095, 0.06, 24, BRASS, { at: [x, -0.28, -1.12], rot: ALONG_Z });
      b.cyl(0.095, 0.073, 0.075, 24, PLATE, { at: [x, -0.28, -1.192], rot: ALONG_Z });
      b.cyl(0.08, 0.08, 0.105, 20, IRON, { at: [x, -0.28, -1.47], rot: ALONG_Z });
    }
    b.solid(prism([[-0.295, -0.323], [0.295, -0.323], [0.295, -0.246], [0.1, -0.17], [-0.1, -0.17], [-0.295, -0.246]], 0.084, 0.015), GUNMETAL, { at: [0, 0, -1.47] });
    // Laminated strike blade, with the steel insert following the bevel of the leading edge.
    b.solid(prism([[-0.35, -0.44], [0.95, -0.42], [1.28, -0.18], [1.05, 0.12], [-0.25, 0.18]], 0.22, 0.035), PLATE, { at: [0.52, -0.12, -0.48], rot: ACROSS });
    b.solid(prism([[-0.17, -0.32], [0.9, -0.32], [1.16, -0.16], [0.98, 0.03], [-0.1, 0.07]], 0.052, 0.016), STEEL, { at: [0.644, -0.12, -0.48], rot: ACROSS });
    b.solid(prism([[0, -0.23], [0.8, -0.23], [0.96, -0.14], [0.82, -0.08], [0.04, -0.05]], 0.024, 0.007), GUNMETAL, { at: [0.664, -0.12, -0.48], rot: ACROSS });
    b.cyl(0.3, 0.3, 0.56, 28, STEEL, { at: [0, 0.18, 1.0], rot: [0, 0, Math.PI / 2] });
    // Inboard service panel with a slide indicator below the lamp.
    b.solid(prism([[-0.75, -0.14], [0.34, -0.14], [0.52, 0.02], [0.46, 0.32], [-0.57, 0.32]], 0.033, 0.011), GUNMETAL, { at: [-0.42, 0, 0], rot: ACROSS });
    b.solid(prism([[-0.5, -0.05], [0.21, -0.05], [0.31, 0.1], [-0.43, 0.1]], 0.016, 0.003), DARK, { at: [-0.436, 0, 0], rot: ACROSS });
    b.cyl(0.032, 0.032, 0.46, 14, STEEL, { at: [-0.415, 0.025, 0.06], rot: ALONG_Z });
    b.cyl(0.043, 0.043, 0.112, 14, BRASS, { at: [-0.402, 0.025, -0.17], rot: ALONG_Z });
    b.glow(new THREE.BoxGeometry(0.035, 0.035, 0.68), RED, 3.8, { at: [-0.43, 0.24, 0.02] });
    b.glow(new THREE.BoxGeometry(0.03, 0.12, 0.04), AMBER, 3, { at: [-0.43, 0.06, -0.4] });
  },
  moving: b => {
    // Thermal jacket, stepped packing nut and bare tube with paired retaining bands.
    b.cyl(0.21, 0.24, 0.72, 32, GUNMETAL, { at: [0, 0.02, -0.78], rot: ALONG_Z });
    b.cyl(0.248, 0.248, 0.084, 32, IRON, { at: [0, 0.02, -1.04], rot: ALONG_Z });
    b.cyl(0.24, 0.19, 0.074, 32, PLATE, { at: [0, 0.02, -1.167], rot: ALONG_Z });
    b.cyl(0.162, 0.145, 1.82, 32, STEEL, { at: [0, 0.02, -2.06], rot: ALONG_Z });
    for (const [z, r] of [[-1.55, 0.18], [-2.35, 0.17]]) {
      b.cyl(r, r, 0.12, 32, IRON, { at: [0, 0.02, z], rot: ALONG_Z });
      b.cyl(r + 0.006, r - 0.009, 0.04, 32, PLATE, { at: [0, 0.02, z - 0.057], rot: ALONG_Z });
      b.solid(prism([[-0.065, -0.042], [0.065, -0.042], [0.049, 0.042], [-0.049, 0.042]], 0.03, 0.006),
        GUNMETAL, { at: [0, r + 0.024, z + 0.006], rot: FLAT });
      b.cyl(0.026, 0.026, 0.014, 6, STEEL, { at: [0, r + 0.041, z + 0.006] });
    }

    // Paired keys on the brake roof sit above the two baffles in the pilot's view.
    for (const x of [-0.145, 0.145]) {
      b.solid(prism([[-0.16, 0.194], [0.18, 0.194], [0.134, 0.221], [-0.123, 0.221]], 0.066, 0.006),
        GUNMETAL, { at: [x, 0, -3.12], rot: ACROSS });
      for (const z of [-3.196, -3.04]) b.cyl(0.022, 0.022, 0.01, 6, IRON, { at: [x, 0.227, z] });
    }
    // Two open side ports under the sloping roof. The liner passes through the brake face.
    for (const s of [-1, 1]) {
      const rail = [[-0.22, 0.112], [0.335, 0.112], [0.27, 0.169], [-0.18, 0.169], [-0.22, 0.14]] as const;
      b.solid(prism(rail.map(([u, v]) => [u, v * s]), 0.466, 0.012), OBSIDIAN, { at: [0, 0.03, -3.12], rot: ACROSS });
    }
    for (const z of [-2.945, -3.156]) {
      b.solid(prism([[-0.24, -0.09], [-0.19, -0.145], [0.19, -0.145], [0.24, -0.09], [0.24, 0.09], [0.19, 0.145], [-0.19, 0.145], [-0.24, 0.09]], 0.084, 0.013), GUNMETAL, { at: [0, 0.03, z] });
    }
    const face = new THREE.Shape();
    face.moveTo(-0.235, -0.079).lineTo(-0.181, -0.13).lineTo(0.181, -0.13).lineTo(0.235, -0.079)
      .lineTo(0.235, 0.096).lineTo(0.181, 0.15).lineTo(-0.181, 0.15).lineTo(-0.235, 0.096).closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.119, 0, Math.PI * 2, true);
    face.holes.push(hole);
    b.solid(new THREE.ExtrudeGeometry(face, { depth: 0.084, bevelSegments: 1, bevelSize: 0.012, bevelThickness: 0.012, curveSegments: 14 }), OBSIDIAN, { at: [0, 0.02, -3.456] });
    bore(b, 0, 0.02, -3.49, 0.12, 0.077, 0.288, STEEL, 32);
    b.cyl(0.113, 0.113, 0.22, 28, IRON, { at: [0, 0.02, -3.096], rot: ALONG_Z });
  },
  muzzle: [0, 0.02, -3.42],
  follow: 20,
  return: 14,
};
