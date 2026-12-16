import { Gore4 } from './gore4';

/** The public continuity build is the reference. Switch off just this pass with ?gore5=0.
 * Never re-enable a layer disabled by its existing presentation or detail switch. */
const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const enabled = query?.get('gore5') !== '0';
const on = (key: string) => enabled && query?.get(key) !== '0';

export const Gore5 = {
  tissue: Gore4.tissue && on('tissue5'),
  fracture: Gore4.tissue && on('fracture5'),
  contact: Gore4.contact && on('contact5'),
  liquid: Gore4.liquid && on('liquid5'),
  support: Gore4.balance && on('support5'),
};
