import { Gore6 } from './gore6';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const enabled = !['gore7', 'gore8', 'gore9'].some(k => query?.get(k) === '0');

/** Reload with gore9=0 for the previous checkpoint. The old animation and
 * physics admission rules still decide whose balance can change. */
export const Gore9 = {
  step: Gore6.support && enabled && query?.get('step9') !== '0',
  brace: Gore6.support && enabled && query?.get('brace9') !== '0',
};
