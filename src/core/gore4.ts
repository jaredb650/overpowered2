/** Presentation switches for the continuity pass. Read once, outside hot paths. */
const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const enabled = ['gore3', 'gore3Next', 'gore4'].every(key => query?.get(key) !== '0');
const on = (key: string) => enabled && query?.get(key) !== '0';

export const Gore4 = {
  anatomy: on('anatomy4'),
  tissue: on('anatomy4') && on('tissue4'),
  garment: on('anatomy4') && on('tissue4') && on('garment4'),
  viscera: on('anatomy4') && on('viscera4'),
  contact: on('contact4'),
  liquid: on('liquid4'),
  parting: on('liquid4') && on('parting4'),
  balance: on('balance4'),
  propagation: on('propagation4'),
  identity: on('identity4'),
  transfer: on('transfer4'),
  firstPerson: on('firstPerson4'),
  sound: on('sound4'),
  aging: on('aging4'),
  emergent: on('emergent4'),
};
