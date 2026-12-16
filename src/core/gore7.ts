import { Gore6 } from './gore6';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const on = (key: string) => query?.get('gore7') !== '0' && query?.get(key) !== '0';

/** Compare the new response against the public December 16 build with ?gore7=0. */
export const Gore7 = {
  seams: Gore6.tissue && on('seams7'),
};
