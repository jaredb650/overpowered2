/** The Deep Lines' moving parts: the boil, the pilots and pours, the haze under the lamps, and the paint. */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import { bindTallowKit } from '../../kit/tallowKit/core';
import { createBoilingSumpSurface } from '../../kit/tallowKit/sump';
import type { Scenery } from '../spec';
import { SUMP_DEEP_BOIL } from './bridge';
import type { Dresser } from './dress';
import { buildStage } from './stage';

export function deepScenery(ctx: Ctx, art: Dresser): Scenery {
  bindTallowKit(ctx);
  const stage = buildStage(ctx, 'deep-lines', art);
  const boil = createBoilingSumpSurface(SUMP_DEEP_BOIL.width, SUMP_DEEP_BOIL.depth, { seed: 3, bubbles: 36 });
  boil.surface.receiveShadow = true;
  const skin = boil.surface.material as THREE.MeshStandardMaterial;
  boil.group.position.set(...SUMP_DEEP_BOIL.center);
  stage.root.add(boil.group);
  // The eight lamps are the mission's. Their haze is ours, so it follows the lens: lamp 1 is the first one east of the Cage.
  let lenses: (THREE.MeshBasicMaterial | null)[] = [];
  const findLamps = () => {
    lenses = new Array<null>(8).fill(null);
    for (const o of ctx.render.scene.children) {
      const lens = o.name === 'tallow:lamp' ? (o.getObjectByName('lens') as THREE.Mesh | undefined) : undefined;
      if (lens) lenses[Math.round((o.position.x + 42) / 8)] = lens.material as THREE.MeshBasicMaterial;
    }
  };
  let look = 0;
  return {
    root: stage.root,
    update(time, dt) {
      stage.tick(time);
      boil.update(dt);
      // The kit's glow is set for a lit works. This hall is graded far darker, and the boil is what lights it.
      skin.emissiveIntensity *= 26;
      if (!lenses[0] && (look -= dt) <= 0) { findLamps(); look = 1; }
      for (let i = 0; i < 8; i++) stage.lit[i] = lenses[i] ? lenses[i]!.color.r : 0;
    },
    reset() { lenses = []; look = 0; },
    dispose() { boil.dispose(); stage.dispose(); },
  };
}
