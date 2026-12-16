import { Gore6 } from './gore6';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const enabled = Gore6.liquid && !['gore7', 'gore8', 'gore9', 'gore10'].some(k => query?.get(k) === '0');

/** The public comparison switches also disable subsequent additions. */
export const Gore10 = {
  crown: enabled && query?.get('crown10') !== '0',
  tension: enabled && query?.get('tension10') !== '0',
  hang: enabled && query?.get('hang10') !== '0',
};
