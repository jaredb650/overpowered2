/**
 * Bomblet Cannon arm model (`CLUSTER_ARM`): fat short-barrelled wide-bore siege cannon with slotted muzzle brake,
 * twin heavy hydraulic recoil cylinders, bevelled `prism()` breech block, and a side-mounted cluster drum feed with
 * `AMBER` hazard stripes. Drawn natively for the right arm (`+X` outer, `-X` inboard facing the cockpit).
 */
import * as THREE from 'three';
import { bore } from './ordnance';
import type { GunSpec } from '../../vehicles/guns';
import { ACROSS, ALONG_Z, AMBER, BRASS, DARK, GUNMETAL, IRON, OBSIDIAN, PLATE, STEEL, ngon, prism } from './shared';

export const CLUSTER_ARM: GunSpec = {
  name: 'frame-cluster',
  build: b => {
    // Bevelled heavy siege breech block (+u runs forward along -Z with rot: ACROSS).
    b.solid(
      prism(
        [[-1.24, -0.44], [0.68, -0.42], [0.94, -0.16], [0.92, 0.3], [0.46, 0.56], [-1.02, 0.56], [-1.3, 0.24]],
        1.04,
        0.055,
      ),
      OBSIDIAN,
      { rot: ACROSS },
    );
    // Sloped chamfered upper breech armour hood & breech-lock ribs.
    b.solid(
      prism([[-0.98, 0.48], [0.56, 0.48], [0.76, 0.34], [0.34, 0.68], [-0.84, 0.66]], 0.94, 0.04),
      PLATE,
      { rot: ACROSS },
    );
    b.solid(
      prism([[-0.26, -0.14], [0.26, -0.14], [0.34, 0.08], [0.22, 0.22], [-0.22, 0.22], [-0.34, 0.08]], 0.44, 0.03),
      GUNMETAL,
      { at: [0, 0.54, 0.42] },
    );
    // Split locking rails emerge from the rear bridge and taper into the hood.
    for (const s of [-1, 1]) {
      b.solid(prism([[-0.72, 0.65], [0.4, 0.66], [0.31, 0.72], [-0.68, 0.71]], 0.12, 0.012),
        IRON, { at: [s * 0.31, 0, 0], rot: ACROSS });
      b.solid(prism([[-0.16, 0.7], [0.26, 0.71], [0.18, 0.755], [-0.12, 0.755]], 0.08, 0.01),
        STEEL, { at: [s * 0.31, 0, 0], rot: ACROSS });
      b.cyl(0.052, 0.064, 0.035, 6, IRON, { at: [s * 0.135, 0.772, 0.42] });
    }

    // Lower armoured cradle sled under the wide-bore barrel.
    b.solid(
      prism([[-0.34, -0.1], [0.34, -0.1], [0.42, 0.08], [-0.42, 0.08]], 1.32, 0.03),
      GUNMETAL,
      { at: [0, -0.34, -1.02] },
    );

    // Twin heavy hydraulic recoil cylinders flanking the lower cradle.
    for (const s of [-1, 1]) {
      b.cyl(0.14, 0.14, 1.38, 20, IRON, { at: [s * 0.42, -0.28, -0.84], rot: ALONG_Z });
      b.cyl(0.09, 0.09, 0.64, 16, STEEL, { at: [s * 0.42, -0.28, -1.58], rot: ALONG_Z });
      b.cyl(0.16, 0.16, 0.09, 20, BRASS, { at: [s * 0.42, -0.28, -1.42], rot: ALONG_Z });
      b.cyl(0.155, 0.155, 0.08, 20, PLATE, { at: [s * 0.42, -0.28, -0.26], rot: ALONG_Z });
    }

    // Side-mounted cluster canister drum feed on the outer flank (+X) with feed chute & AMBER hazard stripes.
    b.cyl(0.42, 0.42, 0.86, 28, GUNMETAL, { at: [0.78, -0.02, -0.14], rot: ALONG_Z });
    b.cyl(0.45, 0.45, 0.09, 28, PLATE, { at: [0.78, -0.02, -0.54], rot: ALONG_Z });
    b.cyl(0.45, 0.45, 0.09, 28, PLATE, { at: [0.78, -0.02, 0.26], rot: ALONG_Z });
    b.cyl(0.18, 0.18, 0.94, 24, IRON, { at: [0.78, -0.02, -0.14], rot: ALONG_Z });
    b.cyl(0.11, 0.11, 0.98, 16, BRASS, { at: [0.78, -0.02, -0.14], rot: ALONG_Z });
    // Chamfered radial drive dogs and a keyed hub on each exposed drum face.
    for (const s of [-1, 1]) {
      const z = -0.14 + s * 0.45;
      b.cyl(0.065, 0.065, 0.03, 6, DARK, { at: [0.78, -0.02, z + s * 0.04], rot: ALONG_Z });
      for (let i = -2; i <= 2; i++) {
        const angle = i * Math.PI / 4;
        b.solid(prism([[0.17, -0.04], [0.36, -0.075], [0.39, 0.04], [0.22, 0.055]], 0.045, 0.01),
          GUNMETAL, { at: [0.78, -0.02, z], rot: [0, 0, angle] });
      }
    }
    // Angled canister feed chute linking drum into the breech.
    b.solid(
      prism([[-0.18, -0.22], [0.22, -0.22], [0.28, 0.16], [-0.14, 0.24]], 0.66, 0.03),
      STEEL,
      { at: [0.54, 0.14, -0.14] },
    );
    // Diagonal AMBER hazard stripes along the outer drum casing + thin inset amber charge strip.
    for (let i = 0; i < 4; i++) {
      const z = -0.4 + i * 0.18;
      b.box(0.05, 0.22, 0.075, AMBER, { at: [1.19, 0.04, z], rot: [0.42, 0, 0] });
    }
    b.solid(prism([[1.06, 0.21], [1.21, 0.19], [1.21, 0.28], [1.07, 0.29]], 0.73, 0.012), IRON, { at: [0, 0, -0.14] });
    b.glow(new THREE.BoxGeometry(0.03, 0.04, 0.64), AMBER, 3.6, { at: [1.21, 0.24, -0.14] });

    // Heavy rear elbow gimbal.
    b.cyl(0.35, 0.35, 0.66, 28, STEEL, { at: [0, 0.18, 1.04], rot: [0, 0, Math.PI / 2] });
    b.cyl(0.24, 0.24, 0.74, 24, IRON, { at: [0, 0.18, 1.04], rot: [0, 0, Math.PI / 2] });

    // Inboard cockpit-facing Bureau status strips (-X).
    b.solid(prism([[-0.66, -0.1], [0.64, -0.08], [0.73, 0.2], [0.45, 0.4], [-0.56, 0.4]], 0.04, 0.012),
      GUNMETAL, { at: [-0.52, 0, 0], rot: ACROSS });
    b.solid(prism([[-0.42, 0.205], [0.42, 0.205], [0.51, 0.35], [-0.42, 0.35]], 0.018, 0.004),
      DARK, { at: [-0.536, 0, 0], rot: ACROSS });
    for (let i = 0; i < 4; i++) {
      b.solid(prism([[-0.09, -0.02], [0.01, -0.02], [0.095, 0.13], [-0.005, 0.13]], 0.04, 0.008),
        i === 3 ? BRASS : PLATE, { at: [-0.54, 0, 0.38 - i * 0.21], rot: ACROSS });
    }
    b.glow(new THREE.BoxGeometry(0.035, 0.05, 0.78), AMBER, 4.2, { at: [-0.53, 0.28, -0.04] });
    b.glow(new THREE.BoxGeometry(0.035, 0.12, 0.05), AMBER, 3.8, { at: [-0.53, 0.06, -0.52] });
  },
  moving: b => {
    // Fat short-barrelled wide-bore siege tube + thermal jacket.
    b.cyl(0.36, 0.4, 0.82, 28, GUNMETAL, { at: [0, 0.04, -0.96], rot: ALONG_Z });
    b.cyl(0.31, 0.34, 1.32, 28, STEEL, { at: [0, 0.04, -1.72], rot: ALONG_Z });
    // Ribbed wide-bore reinforcement collars + brass gas-check bands.
    b.cyl(0.37, 0.37, 0.12, 28, PLATE, { at: [0, 0.04, -1.42], rot: ALONG_Z });
    b.cyl(0.37, 0.37, 0.12, 28, PLATE, { at: [0, 0.04, -1.78], rot: ALONG_Z });
    b.cyl(0.385, 0.385, 0.07, 28, BRASS, { at: [0, 0.04, -1.6], rot: ALONG_Z });
    b.cyl(0.385, 0.385, 0.07, 28, BRASS, { at: [0, 0.04, -2.06], rot: ALONG_Z });

    // Three bulkheads around the liner leave two deep pairs of open side ports.
    const octagon = ngon(0.46, 8, Math.PI / 8);
    b.solid(prism(octagon, 0.13, 0.045), OBSIDIAN, { at: [0, 0.04, -2.175] });
    b.solid(prism(octagon, 0.095, 0.032), OBSIDIAN, { at: [0, 0.04, -2.47] });
    const face = new THREE.Shape(octagon.map(([x, y]) => new THREE.Vector2(x, y)));
    face.holes.push(new THREE.Path().absarc(0, 0, 0.32, 0, 2 * Math.PI, true));
    b.solid(new THREE.ExtrudeGeometry(face, {
      depth: 0.05, bevelSize: 0.045, bevelThickness: 0.045, bevelSegments: 1, curveSegments: 14,
    }), OBSIDIAN, { at: [0, 0.04, -2.805] });
    b.cyl(0.34, 0.313, 0.35, 28, DARK, { at: [0, 0.04, -2.34], rot: ALONG_Z });
    bore(b, 0, 0.04, -2.88, 0.31, 0.25, 0.36, GUNMETAL, 32);
    for (const s of [-1, 1]) {
      b.solid(prism([[-0.365, 0.275], [0.365, 0.275], [0.184, 0.45], [-0.184, 0.45]], 0.6, 0.018),
        OBSIDIAN, { at: [0, 0.04, -2.48], rot: [0, 0, s > 0 ? 0 : Math.PI] });
      b.solid(prism([[-0.145, -0.032], [0.145, -0.032], [0.12, 0.032], [-0.12, 0.032]], 0.66, 0.012),
        PLATE, { at: [0, 0.04 + s * 0.424, -2.48], rot: [0, 0, s > 0 ? 0 : Math.PI] });
      b.solid(prism([[-0.04, -0.17], [0.04, -0.22], [0.04, 0.17], [-0.04, 0.22]], 0.05, 0.01),
        PLATE, { at: [s * 0.45, 0.04, -2.47], rot: ACROSS });
      for (const x of [-0.265, 0.265]) {
        b.cyl(0.034, 0.034, 0.045, 6, STEEL, { at: [x, 0.04 + s * 0.245, -2.84], rot: ALONG_Z });
      }
    }
  },
  muzzle: [0, 0.04, -2.88],
  follow: 15,
  return: 7.5,
};
