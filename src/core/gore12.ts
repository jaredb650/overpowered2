import { Gore6 } from './gore6';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const enabled = !['gore7', 'gore8', 'gore9', 'gore10', 'gore11', 'gore12'].some(k => query?.get(k) === '0');
const on = (k: string) => enabled && query?.get(k) !== '0';

/** Reload with gore12=0 to keep the previous checkpoint's behaviour. */
export const Gore12 = {
  budget: on('budget12'),
  warm: Gore6.warm && on('warm12'),
  fresh: on('fresh12'),
  readable: Gore6.readability && on('light12'),
  wake: Gore6.liquid && Gore6.landing && on('wake12'),
  splash: Gore6.liquid && Gore6.sound && on('splash12'),
  runoff: Gore6.continuity && on('runoff12'),
  foley: Gore6.foley && on('foley12'),
};
