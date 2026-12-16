import { Gore6 } from './gore6';
import { Gore7 } from './gore7';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const on = (feature: string) => query?.get('gore7') !== '0' && query?.get('gore8') !== '0' && query?.get(feature) !== '0';

/** Reload with ?gore8=0 to replay a contact with the Gore 7 response. */
export const Gore8 = {
  pressure: Gore7.mounted && on('pressure8'),
  solid: Gore6.tissue && Gore6.cutting && on('solid8'),
  organs: Gore7.mounted && Gore6.organs && on('organs8'),
};
