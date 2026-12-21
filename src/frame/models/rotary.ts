/** The 20 mm six-barrel Vulcan with an armoured forearm shroud, side drum and brass feed chute. */
import * as THREE from 'three';
import { TAU } from '../../core/math';
import type { GunSpec } from '../../vehicles/guns';
import { bore } from './ordnance';
import { ACROSS, ALONG_Z, AMBER, BRASS, DARK, FLAT, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL, ngon, prism } from './shared';

const PITCH = 0.165;

// The crown sockets run all the way through. The six smaller holes between them are air passages.
function rotorPlate(radius: number, depth: number, crown = false): THREE.BufferGeometry {
  const face = new THREE.Shape(ngon(radius, 36).map(([x, y]) => new THREE.Vector2(x, y)));
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    if (crown) {
      const socket = new THREE.Path();
      socket.absarc(PITCH * Math.cos(a), PITCH * Math.sin(a), 0.06, 0, TAU, true);
      face.holes.push(socket);
    }
    const vent = new THREE.Path();
    const v = a + TAU / 12;
    vent.absarc(0.185 * Math.cos(v), 0.185 * Math.sin(v), 0.026, 0, TAU, true);
    face.holes.push(vent);
  }
  return new THREE.ExtrudeGeometry(face, { depth, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -depth / 2);
}

export const ROTARY_ARM: GunSpec = {
  name: 'frame-rotary',
  build: b => {
    b.solid(prism([[-1.12, -0.34], [0.46, -0.32], [0.64, -0.14], [0.64, 0.22], [0.36, 0.42], [-0.95, 0.42], [-1.18, 0.18]], 0.78, 0.05), OBSIDIAN, { rot: ACROSS });
    // Lowered radiator bed between two full-height cowling shoulders.
    const hood = [[-0.88, 0.38], [0.36, 0.34], [0.56, 0.26], [0.22, 0.49], [-0.74, 0.49]] as const;
    b.solid(prism(hood, 0.72, 0.02), PLATE, { rot: ACROSS });
    for (const s of [-1, 1]) {
      b.solid(prism([[-0.8, 0.485], [0.25, 0.475], [0.18, 0.536], [-0.72, 0.536]], 0.085, 0.014), PLATE, {
        at: [s * 0.325, 0, 0], rot: ACROSS,
      });
      for (const z of [-0.12, 0.64]) b.cyl(0.023, 0.023, 0.015, 6, IRON, { at: [s * 0.325, 0.542, z] });
    }
    b.solid(prism([[-0.26, -0.68], [0.26, -0.68], [0.26, 0.12], [0.2, 0.19], [-0.2, 0.19], [-0.26, 0.12]], 0.022, 0.006), DARK, {
      at: [0, 0.505, 0], rot: FLAT,
    });
    for (let i = 0; i < 5; i++) {
      b.solid(prism([[-0.055, 0.51], [0.03, 0.51], [0.064, 0.543], [-0.02, 0.543]], 0.495, 0.007), GUNMETAL, {
        at: [0, 0, -0.1 + i * 0.168], rot: ACROSS,
      });
    }
    // Outer forearm shield plate, drum hoops and recessed drive hub.
    b.solid(prism([[-0.9, -0.26], [0.52, -0.22], [0.62, 0.04], [0.36, 0.28], [-0.78, 0.3]], 0.18, 0.03), GUNMETAL, { at: [-0.46, 0.02, 0], rot: ACROSS });
    b.cyl(0.3, 0.3, 0.6, 32, GUNMETAL, { at: [-0.512, -0.22, 0.32], rot: ALONG_Z });
    for (const z of [0.04, 0.6]) {
      b.cyl(0.32, 0.32, 0.06, 32, PLATE, { at: [-0.512, -0.22, z], rot: ALONG_Z });
      b.cyl(0.265, 0.265, 0.08, 28, IRON, { at: [-0.512, -0.22, z], rot: ALONG_Z });
      b.cyl(0.16, 0.16, 0.1, 20, GUNMETAL, { at: [-0.512, -0.22, z], rot: ALONG_Z });
      b.cyl(0.082, 0.082, 0.12, 6, STEEL, { at: [-0.512, -0.22, z], rot: ALONG_Z });
    }
    for (let i = 0; i < 5; i++) {
      b.cyl(0.031, 0.038, 0.29, 10, BRASS, { at: [-0.648, 0.092, 0.155 + i * 0.082], rot: [0, 0, -1.04] });
    }
    // Front bearing race and inner rotor drive housing.
    b.cyl(0.34, 0.38, 0.28, 32, STEEL, { at: [0, 0, -0.66], rot: ALONG_Z });
    b.cyl(0.37, 0.36, 0.055, 32, IRON, { at: [0, 0, -0.744], rot: ALONG_Z });
    b.cyl(0.32, 0.29, 0.1, 32, GUNMETAL, { at: [0, 0, -0.837], rot: ALONG_Z });
    b.cyl(0.28, 0.28, 0.09, 32, DARK, { at: [0, 0, -0.85], rot: ALONG_Z });
    b.cyl(0.28, 0.28, 0.52, 28, STEEL, { at: [0, 0.18, 0.96], rot: [0, 0, Math.PI / 2] });
    // A stepped cheek wraps the lamps and a bank of angled cooling slots.
    b.solid(prism([[-0.69, -0.12], [0.28, -0.12], [0.47, 0.08], [0.38, 0.29], [-0.55, 0.29]], 0.028, 0.009), GUNMETAL, {
      at: [0.39, 0, 0], rot: ACROSS,
    });
    for (let i = 0; i < 5; i++) {
      b.solid(prism([[-0.075, -0.06], [-0.012, -0.06], [0.065, 0.12], [0.002, 0.12]], 0.014, 0.002), DARK, {
        at: [0.405, 0, -0.15 + i * 0.145], rot: ACROSS,
      });
    }
    b.glow(new THREE.BoxGeometry(0.035, 0.035, 0.64), RED, 3.8, { at: [0.4, 0.22, 0.05] });
    b.glow(new THREE.BoxGeometry(0.03, 0.12, 0.04), AMBER, 3, { at: [0.4, 0.04, -0.35] });
  },
  moving: b => {
    b.cyl(0.075, 0.075, 1.76, 20, IRON, { at: [0, 0, -1.59], rot: ALONG_Z });
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      const x = Math.cos(a) * PITCH, y = Math.sin(a) * PITCH;
      b.cyl(0.052, 0.056, 1.705, 20, i % 2 ? DARK : STEEL, { at: [x, y, -1.6325], rot: ALONG_Z });
      b.cyl(0.067, 0.06, 0.23, 16, GUNMETAL, { at: [x, y, -0.935], rot: ALONG_Z });
      // Ferrules seat the six tubes in the brass carrier. The scalloped lugs turn with the crown.
      b.cyl(0.059, 0.069, 0.078, 16, GUNMETAL, { at: [x, y, -2.382], rot: ALONG_Z });
      b.solid(prism([[-0.056, 0.245], [0.056, 0.245], [0.037, 0.266], [-0.037, 0.266]], 0.124, 0.005),
        GUNMETAL, { at: [0, 0, -2.56], rot: [0, 0, a - Math.PI / 2] });
      bore(b, x, y, -2.67, 0.064, 0.036, 0.185, STEEL, 16);
    }
    for (const z of [-1.08, -1.86]) {
      b.solid(rotorPlate(0.255, 0.09), PLATE, { at: [0, 0, z] });
      b.solid(new THREE.LatheGeometry([
        new THREE.Vector2(0.25, 0.01), new THREE.Vector2(0.265, 0.023),
        new THREE.Vector2(0.265, 0.04), new THREE.Vector2(0.247, 0.05),
      ], 36), IRON, { at: [0, 0, z], rot: ALONG_Z });
    }
    b.solid(rotorPlate(0.257, 0.18, true), OBSIDIAN, { at: [0, 0, -2.56] });
    b.cyl(0.23, 0.23, 0.05, 32, BRASS, { at: [0, 0, -2.441], rot: ALONG_Z });
    b.cyl(0.075, 0.075, 0.04, 6, IRON, { at: [0, 0, -2.645], rot: ALONG_Z });
    b.cyl(0.04, 0.04, 0.026, 6, DARK, { at: [0, 0, -2.655], rot: ALONG_Z });
  },
  muzzle: [0, 0, -2.68],
  follow: 22,
  return: 22,
};
