/**
 * The SPRIG's viewmodel (docs/proposals/sprig.md, section 6). A placeholder until the model builder's: the Rivet's model
 * under the SPRIG's id, its mod looks renamed to the SPRIG's mods, and the riot shield driven by `sprigShield`.
 */
import type { ModId } from '../../../core/gameplay';
import type { Kit } from '../kit/kit';
import type { Anim, ModLook, ViewDef } from '../def';
import { animateRiotShield } from './shield';
import { rivetDef } from './rivet';

export const sprigDef = (kit: Kit): ViewDef => {
  const rivet = rivetDef(kit);
  const mods: Partial<Record<ModId, ModLook>> = {};
  for (const id in rivet.mods) mods[id.replace(/^rivet/, 'sprig') as ModId] = rivet.mods[id as ModId];
  const clip = rivet.animate;
  return {
    ...rivet, id: 'sprig', mods,
    animate: (a: Anim) => { clip.call(rivet, a); animateRiotShield(a, 'sprigShield'); },
  };
};
