import { DevFlags } from './devflags';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);

/**
 * Gore 14, blood with a body (docs/notes/gore14.md). Reload with ?gore14=0 for the blood before it.
 *  - globs: heavy liquid globs, real shapes with a front and a back, thrown and spilled out of big wounds.
 *  - spill: an opened trunk or a stump keeps slopping blood out for a few seconds, wherever the body goes.
 *  - streams: big holes pour in sheets and ropes that reach the floor unbroken and pool there.
 *  - carried: a big stain is laid when the blood that makes it arrives, not on the frame of the hit.
 */
const enabled = query?.get('gore14') !== '0' && DevFlags.hitBlood;
export const Gore14 = {
  globs: enabled,
  spill: enabled && query?.get('spill') !== '0',
  streams: enabled && query?.get('streams') !== '0',
  carried: enabled && query?.get('carried') !== '0',
};

/**
 * How much of it there is, from the player's settings (Settings, Gore): 0 none, 1 as tuned, 2 twice that.
 * `globs`: the lumps that fly and fall. `streams`: what pours out of a big hole in one piece.
 */
export const BloodFlow = { globs: 1, streams: 1 };
