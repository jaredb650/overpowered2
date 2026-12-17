/** Compare with the integrated Gore 12 build without changing AI or the physics clock. */
const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const on = (key: string) => query?.get('recovery') !== '0' && query?.get(key) !== '0';

export const Recovery = {
  contact: on('selfContact'),
  sockets: on('jointContact'),
  reach: on('wristContact'),
  feet: on('footLoad'),
  brace: on('armLoad'),
  rise: on('riseLoad'),
  single: on('singleArm'),
  coils: on('coils'),
};
