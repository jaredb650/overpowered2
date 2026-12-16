import { Gore8 } from './gore8';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const enabled = Gore8.organs && !['gore9', 'gore10', 'gore11', 'shape11'].some(k => query?.get(k) === '0');

/** Compare against the original directional recess with ?gore11=0. */
export const Gore11 = {
  shape: enabled,
  flex: enabled && query?.get('flex11') !== '0',
  reopen: enabled && query?.get('reopen11') !== '0',
};
