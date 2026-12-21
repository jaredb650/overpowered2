/** The 105 mm siege howitzer with heavy recuperators, bore evacuator and dual-baffle muzzle brake. */
import * as THREE from 'three';
import type { GunSpec } from '../../vehicles/guns';
import { bore } from './ordnance';
import { ACROSS, ALONG_Z, AMBER, BRASS, DARK, FLAT, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL, prism } from './shared';

export const HOWITZER_ARM: GunSpec = {
  name: 'frame-howitzer',
  build: b => {
    b.solid(prism([[-1.28, -0.44], [0.64, -0.42], [0.92, -0.14], [0.88, 0.34], [0.42, 0.58], [-1.06, 0.58], [-1.34, 0.24]], 1.02, 0.06), OBSIDIAN, { rot: ACROSS });
    // Split armour hood over the cylindrical breech lock. The brass indexing bar faces the pilot.
    const hood = [[-1.0, 0.5], [0.45, 0.49], [0.78, 0.34], [0.3, 0.7], [-0.88, 0.68]] as const;
    for (const s of [-1, 1]) {
      b.solid(prism(hood, 0.264, 0.034), PLATE, { at: [s * 0.338, 0, 0], rot: ACROSS });
      b.solid(prism([[-0.72, 0.58], [0.38, 0.58], [0.27, 0.669], [-0.63, 0.669]], 0.06, 0.012), STEEL, {
        at: [s * 0.192, 0, 0], rot: ACROSS,
      });
      for (const z of [-0.225, 0.742]) {
        b.cyl(0.052, 0.052, 0.026, 16, IRON, { at: [s * 0.34, 0.717 - z * 0.017, z] });
        b.cyl(0.03, 0.03, 0.022, 6, STEEL, { at: [s * 0.34, 0.724 - z * 0.017, z] });
      }
    }
    b.cyl(0.177, 0.177, 0.998, 28, GUNMETAL, { at: [0, 0.542, 0.15], rot: ALONG_Z });
    for (const z of [-0.252, 0.12, 0.462]) {
      b.cyl(0.19, 0.19, 0.068, 28, IRON, { at: [0, 0.542, z], rot: ALONG_Z });
    }
    b.solid(prism([[-0.84, 0.6], [-0.54, 0.6], [-0.54, 0.68], [-0.61, 0.724], [-0.78, 0.724]], 0.392, 0.016), GUNMETAL, { rot: ACROSS });
    b.solid(prism([[-0.134, -0.738], [0.134, -0.738], [0.134, -0.663], [-0.134, -0.663]], 0.02, 0.005), BRASS, { at: [0, 0.73, 0], rot: FLAT });

    // Twin hydraulic recuperators with ring seals and turned rod ends.
    for (const s of [-1, 1]) {
      const x = s * 0.36;
      b.cyl(0.135, 0.135, 1.48, 24, IRON, { at: [x, -0.34, -0.82], rot: ALONG_Z });
      b.cyl(0.088, 0.088, 0.68, 24, STEEL, { at: [x, -0.34, -1.62], rot: ALONG_Z });
      b.cyl(0.15, 0.15, 0.09, 28, BRASS, { at: [x, -0.34, -1.42], rot: ALONG_Z });
      b.cyl(0.146, 0.11, 0.12, 28, PLATE, { at: [x, -0.34, -1.525], rot: ALONG_Z });
      b.cyl(0.106, 0.106, 0.04, 24, DARK, { at: [x, -0.34, -1.59], rot: ALONG_Z });
      b.cyl(0.116, 0.1, 0.112, 24, GUNMETAL, { at: [x, -0.34, -1.91], rot: ALONG_Z });
      b.cyl(0.058, 0.058, 0.036, 6, IRON, { at: [x, -0.34, -1.97], rot: ALONG_Z });
    }
    b.solid(prism([[0.41, -0.388], [1.64, -0.388], [1.77, -0.305], [1.77, -0.257], [0.41, -0.257]], 0.62, 0.022), GUNMETAL, { rot: ACROSS });
    b.solid(prism([[-0.38, -0.396], [0.38, -0.396], [0.38, -0.305], [0.2, -0.25], [-0.2, -0.25], [-0.38, -0.305]], 0.105, 0.02), IRON, { at: [0, 0, -1.9] });

    // Reinforced strike blade and cheek insert, keyed together by three transverse pins.
    b.solid(prism([[-0.35, -0.46], [1.0, -0.44], [1.34, -0.18], [1.1, 0.14], [-0.25, 0.2]], 0.24, 0.04), PLATE, { at: [0.62, -0.12, -0.52], rot: ACROSS });
    b.solid(prism([[-0.19, -0.34], [0.96, -0.34], [1.195, -0.16], [1.024, 0.025], [-0.14, 0.09]], 0.055, 0.018), STEEL, {
      at: [0.747, -0.12, -0.52], rot: ACROSS,
    });
    for (const z of [-0.54, -1.0, -1.46]) {
      b.cyl(0.067, 0.067, 0.045, 6, IRON, { at: [0.752, -0.25, z], rot: [0, 0, Math.PI / 2] });
    }
    b.cyl(0.35, 0.35, 0.66, 32, STEEL, { at: [0, 0.2, 1.06], rot: [0, 0, Math.PI / 2] });

    // Inboard bolster with a sunken ribbed recoil guide and two framed status strips.
    b.solid(prism([[-0.84, -0.19], [0.43, -0.19], [0.685, 0.07], [0.544, 0.376], [-0.665, 0.376]], 0.034, 0.012), GUNMETAL, { at: [-0.51, 0, 0], rot: ACROSS });
    b.solid(prism([[-0.578, -0.11], [0.31, -0.11], [0.424, 0.107], [-0.463, 0.107]], 0.02, 0.005), DARK, { at: [-0.522, 0, 0], rot: ACROSS });
    for (let i = 0; i < 5; i++) {
      b.solid(prism([[-0.04, -0.125], [0.04, -0.125], [0.152, 0.132], [0.072, 0.132]], 0.021, 0.005), PLATE, { at: [-0.529, 0, 0.49 - i * 0.182], rot: ACROSS });
    }
    b.glow(new THREE.BoxGeometry(0.04, 0.055, 0.82), AMBER, 4.4, { at: [-0.52, 0.28, -0.02] });
    b.glow(new THREE.BoxGeometry(0.04, 0.16, 0.06), RED, 4.0, { at: [-0.52, 0.06, -0.52] });
  },
  moving: b => {
    b.cyl(0.32, 0.36, 0.94, 36, GUNMETAL, { at: [0, 0.04, -0.92], rot: ALONG_Z });
    b.cyl(0.364, 0.364, 0.096, 36, IRON, { at: [0, 0.04, -1.284], rot: ALONG_Z });
    b.cyl(0.36, 0.296, 0.103, 36, PLATE, { at: [0, 0.04, -1.412], rot: ALONG_Z });
    b.cyl(0.275, 0.245, 2.06, 36, STEEL, { at: [0, 0.04, -2.25], rot: ALONG_Z });
    // Tapered shoulders and longitudinal stiffeners on the banded bore evacuator.
    b.cyl(0.326, 0.326, 0.66, 36, PLATE, { at: [0, 0.04, -2.05], rot: ALONG_Z });
    for (const s of [-1, 1]) {
      const z = -2.05 + s * 0.33;
      b.cyl(0.35, 0.35, 0.06, 36, BRASS, { at: [0, 0.04, z], rot: ALONG_Z });
      b.cyl(0.308 - s * 0.034, 0.308 + s * 0.034, 0.112, 36, IRON, { at: [0, 0.04, z + s * 0.086], rot: ALONG_Z });
    }
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      b.solid(prism([[-0.035, 0.312], [0.035, 0.312], [0.023, 0.34], [-0.023, 0.34]], 0.526, 0.007), GUNMETAL, {
        at: [0, 0.04, -2.05], rot: [0, 0, a],
      });
    }
    b.cyl(0.27, 0.306, 0.116, 36, IRON, { at: [0, 0.04, -3.146], rot: ALONG_Z });

    // Open, swept side ports between the three brake partitions. The centre tube ends behind the liner.
    for (const s of [-1, 1]) {
      const rail = [[-0.395, 0.231], [0.525, 0.231], [0.45, 0.294], [-0.33, 0.294], [-0.395, 0.248]] as const;
      b.solid(prism(rail.map(([u, v]) => [u, v * s]), 0.754, 0.022), OBSIDIAN, { at: [0, 0.06, -3.56], rot: ACROSS });
      for (const z of [-3.253, -3.602]) {
        b.solid(prism([[-0.083, -0.232], [0.036, -0.232], [0.083, 0.232], [-0.036, 0.232]], 0.246, 0.021), GUNMETAL, {
          at: [s * 0.297, 0.06, z], rot: ACROSS,
        });
      }
    }
    b.cyl(0.243, 0.228, 0.46, 36, IRON, { at: [0, 0.04, -3.46], rot: ALONG_Z });
    const face = new THREE.Shape();
    face.moveTo(-0.374, -0.149).lineTo(-0.28, -0.254).lineTo(0.28, -0.254).lineTo(0.374, -0.149)
      .lineTo(0.374, 0.189).lineTo(0.28, 0.294).lineTo(-0.28, 0.294).lineTo(-0.374, 0.189).closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.231, 0, Math.PI * 2, true);
    face.holes.push(hole);
    b.solid(new THREE.ExtrudeGeometry(face, { depth: 0.134, bevelSegments: 1, bevelSize: 0.022, bevelThickness: 0.022, curveSegments: 18 }), OBSIDIAN, { at: [0, 0.04, -4.09] });
    bore(b, 0, 0.04, -4.14, 0.233, 0.18, 0.45, STEEL, 36);
    for (const x of [-0.308, 0.308]) {
      b.cyl(0.04, 0.04, 0.032, 6, PLATE, { at: [x, 0.06, -4.114], rot: ALONG_Z });
    }
  },
  muzzle: [0, 0.04, -3.96],
  follow: 14,
  return: 5.5,
};
