/**
 * Head / Sensor Crown visual builder registry (`src/frame/models/heads/`).
 * Routes all 6 `HeadKind` variants (`standard`, `duelist`, `cyclops`, `stealth`, `bunker`, `halo`) to their
 * palette-aware bevelled procedural builders with subtle aim/idle pose animations.
 */
import { shell } from '../armor';
import * as THREE from 'three';
import { clamp } from '../../../core/math';
import type { ModelMaterials } from '../../../progression/modelkit';
import type { HeadKind } from '../../loadout';
import {
  ALONG_Z, DARK, GUNMETAL, OBSIDIAN, PLATE, RED, STEEL,
  frameBuilder,
  type FramePalette, type HeadVisual,
} from '../shared';
import { buildBunkerHead } from './bunker';
import { buildCyclopsHead } from './cyclops';
import { buildDuelistHead } from './duelist';
import { buildHaloHead } from './halo';
import { buildStealthHead } from './stealth';

/** Stock recessed rangefinder or wide split-array thermal scanner. */
function buildVisor(materials: ModelMaterials, palette: FramePalette | undefined, array: boolean): HeadVisual {
  const b = frameBuilder(palette);
  b.cyl(0.31, 0.39, 0.42, 10, DARK, { at: [0, 0.08, 0] });
  shell(b, GUNMETAL, [[-0.69, 0.55, 0.31, 0.34], [-0.16, 0.82, 0.63, 0.44], [0.6, 0.68, 0.42, 0.49]]);
  shell(b, PLATE, [[-0.76, 0.7, 0.08, 0.51], [-0.24, 0.96, 0.32, 0.68], [0.66, 0.58, 0.14, 0.76]]);
  b.box(0.58, 0.2, 0.12, DARK, { at: [0, 0.37, -0.68] });
  b.glow(new THREE.BoxGeometry(0.46, 0.064, 0.04), RED, 5, { at: [0, 0.39, -0.748] });
  for (const s of [-1, 1]) {
    const x = array ? 0.63 : 0.42;
    shell(b, OBSIDIAN, [[-0.53, 0.19, 0.35, 0.29], [0.02, 0.32, 0.55, 0.44], [0.49, 0.22, 0.32, 0.46]],
      { at: [s * 0.4, 0, 0] });
    if (array) {
      shell(b, PLATE, [[-0.5, 0.36, 0.46], [0.19, 0.51, 0.55], [0.77, 0.17, 0.27, 0.18]],
        { at: [s * x, 0.57, 0] });
      for (const dy of [-0.1, 0.1]) {
        b.cyl(0.104, 0.104, 0.11, 10, DARK, { at: [s * x, 0.58 + dy, -0.52], rot: ALONG_Z });
        b.glow(new THREE.CylinderGeometry(0.061, 0.061, 0.04, 8), RED, 4, { at: [s * x, 0.58 + dy, -0.58], rot: ALONG_Z });
      }
    }
    if (array || s < 0) b.cyl(0.014, 0.043, array ? 0.98 : 0.6, 6, STEEL,
      { at: [s * x, 0.84, 0.29], rot: [0.47, 0, -s * 0.19] });
  }

  const pivot = materials.group(b);
  pivot.position.y = -0.09;
  pivot.name = 'head.standard.pivot';
  const group = new THREE.Group();
  group.name = array ? 'head.parallax' : 'head.standard';
  group.add(pivot);

  let smoothPitch = 0;
  return {
    group,
    pose(_aimYawDelta: number, aimPitch: number, dt: number, standby: boolean) {
      const target = standby ? 0 : clamp(aimPitch * 0.2, -0.15, 0.15);
      smoothPitch += (target - smoothPitch) * Math.min(1, dt * 6);
      pivot.rotation.x = smoothPitch;
    },
  };
}

export function buildHeadVisual(
  head: HeadKind,
  materials: ModelMaterials,
  palette?: FramePalette,
): HeadVisual | null {
  switch (head) {
    case 'standard': return buildVisor(materials, palette, false);
    case 'parallax': return buildVisor(materials, palette, true);
    case 'duelist': return buildDuelistHead(materials, palette);
    case 'cyclops': return buildCyclopsHead(materials, palette);
    case 'stealth': return buildStealthHead(materials, palette);
    case 'bunker': return buildBunkerHead(materials, palette);
    case 'halo': return buildHaloHead(materials, palette);
    default:
      return null;
  }
}
