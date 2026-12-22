/** The Deep Lines' moving parts: the boil, the pilots and pours, the haze under the lamps, and the paint. */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import { bindTallowKit, canvasTexture } from '../../kit/tallowKit/core';
import { createBoilingSumpSurface } from '../../kit/tallowKit/sump';
import type { Scenery } from '../spec';
import { SUMP_DEEP_BOIL } from './bridge';
import type { Dresser } from './dress';
import { buildStage } from './stage';

/** How hard the boil glows: an absolute level, set every frame, so nothing the kit does or skips can add up. */
const BOIL_GLOW = 13;

/**
 * The boil's light, repainted from the kit's two pictures: molten in the seams, and the plates between them hot as well, some
 * more than others. The kit's own lights only the seams, which suits a vat in a lit room and not the thing that kills you here.
 */
function moltenGlow(plates: THREE.Texture, seams: THREE.Texture): THREE.Texture {
  const t = canvasTexture(256, 256, (c, w, h) => {
    const read = (from: THREE.Texture) => (from.image as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, w, h).data;
    const plate = read(plates), seam = read(seams), img = c.createImageData(w, h), TAU = Math.PI * 2;
    const put = (i: number, linear: number) => { img.data[i] = 255 * Math.min(1, linear) ** (1 / 2.2); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, u = x / w, v = y / h;
      const patch = 0.5 + 0.5 * Math.sin(TAU * (u + v)) * Math.sin(TAU * (2 * v - u) + 1);
      const cell = (0.015 + 0.2 * patch * patch) * Math.min(1, plate[o]! / 80), hot = (seam[o]! / 255) ** 0.5;
      put(o, cell + hot);
      put(o + 1, cell * 0.16 + hot * 0.46);
      put(o + 2, cell * 0.012 + hot * 0.08);
      img.data[o + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // The kit slides its own light map by this handle, so the new one slides with it.
  t.offset = seams.offset;
  return t;
}

export function deepScenery(ctx: Ctx, art: Dresser): Scenery {
  bindTallowKit(ctx);
  const stage = buildStage(ctx, 'deep-lines', art);
  const boil = createBoilingSumpSurface(SUMP_DEEP_BOIL.width, SUMP_DEEP_BOIL.depth, { seed: 3, bubbles: 36 });
  boil.surface.receiveShadow = true;
  const skin = boil.surface.material as THREE.MeshStandardMaterial;
  const molten = moltenGlow(skin.map!, skin.emissiveMap!);
  skin.emissiveMap = molten;
  skin.emissive.set(0xffffff);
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
      skin.emissiveIntensity = BOIL_GLOW * (1 + 0.1 * Math.sin(time * 1.7) + 0.06 * Math.sin(time * 4.3));
      if (!lenses[0] && (look -= dt) <= 0) { findLamps(); look = 1; }
      for (let i = 0; i < 8; i++) stage.lit[i] = lenses[i] ? lenses[i]!.color.r : 0;
    },
    reset() { lenses = []; look = 0; },
    dispose() { molten.dispose(); boil.dispose(); stage.dispose(); },
  };
}
