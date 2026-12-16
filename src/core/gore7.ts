import { Gore6 } from './gore6';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const on = (key: string) => query?.get('gore7') !== '0' && query?.get(key) !== '0';

/** Compare the new response against the public December 16 build with ?gore7=0. */
export const Gore7 = {
  ties: Gore6.traverse && on('seams7') && on('ties7'),
  aperture: Gore6.tissue && on('aperture7'),
  vessels: Gore6.tissue && on('vessels7'),
  mounted: Gore6.tissue && on('mounted7'),
  grain: Gore6.tissue && on('grain7'),
  seams: Gore6.tissue && on('seams7'),
};
