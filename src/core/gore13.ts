import { DevFlags } from './devflags';
import { Gore8 } from './gore8';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const enabled = Gore8.solid && !['gore9', 'gore10', 'gore11', 'gore12', 'gore13'].some(k => query?.get(k) === '0')
  && DevFlags.underSkin && DevFlags.layeredWounds && DevFlags.tornSurfaces && DevFlags.openWounds;
const on = (k: string) => enabled && query?.get(k) !== '0';

/**
 * Gore 13, volumetric flesh (docs/notes/gore13/SPEC.md). Reload with ?gore13=0 for the gore before it.
 *  - solid: every layer of an opened body has a real cross-section, its own edge and no black round it.
 *  - flaps: heavy flaps of the real skin, muscle and cloth hang from what is left of the edge.
 *  - chest: a blown-open chest keeps its depth and is destroyed in stages.
 *  - head: scalp and face peel in thick pieces.
 */
export const Gore13 = {
  solid: on('solid13'),
  flaps: on('solid13') && on('flaps13'),
  chest: on('solid13') && on('chest13'),
  head: on('solid13') && on('head13'),
};
