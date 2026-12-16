import { Gore4 } from './gore4';
import { Gore5 } from './gore5';

/** The saved December 15 development pass is the reference. Keep every
 * addition subordinate to its original controls and the global comparison. */
const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const enabled = query?.get('gore5') !== '0' && query?.get('gore6') !== '0';
const on = (key: string) => enabled && query?.get(key) !== '0';

const lifts = Gore5.tissue && Gore5.fracture && Gore5.bulk && on('tissue6') && on('cutting6') && on('islands6');
export const Gore6 = {
  tissue: Gore5.tissue && Gore5.bulk && on('tissue6'),
  landing: Gore5.tissue && Gore5.bulk && on('tissue6') && on('landing6'),
  bearing: Gore5.tissue && Gore5.bulk && on('tissue6') && on('landing6') && on('bearing6'),
  weight: Gore5.tissue && Gore5.bulk && on('tissue6') && on('landing6') && on('bearing6') && on('weight6'),
  plastic: Gore5.tissue && Gore5.bulk && Gore5.fracture && on('tissue6') && on('cutting6') && on('plastic6'),
  strain: Gore5.tissue && Gore5.bulk && Gore5.fracture && on('tissue6') && on('cutting6') && on('strain6'),
  traverse: Gore4.identity && Gore5.tissue && Gore5.bulk && Gore5.fracture && on('tissue6') && on('cutting6') && on('traverse6'),
  cutting: Gore5.tissue && Gore5.fracture && on('cutting6'),
  wicking: Gore5.tissue && Gore5.fracture && on('cutting6') && on('wicking6'),
  history: Gore5.tissue && Gore5.fracture && on('cutting6') && on('history6'),
  punctures: Gore5.tissue && Gore5.fracture && on('cutting6') && on('history6') && on('punctures6'),
  islands: lifts,
  loops: lifts && on('loops6'),
  notch: lifts && on('loops6') && on('notch6'),
  recut: lifts && on('recut6'),
  cranium: Gore5.tissue && Gore5.bulk && on('tissue6') && on('cranium6'),
  finish: Gore4.anatomy && on('finish6'),
  splinters: Gore5.tissue && Gore5.fracture && on('tissue6') && on('splinters6'),
  catch: Gore5.tissue && Gore5.fracture && on('tissue6') && on('splinters6') && on('catch6'),
  fabric: Gore5.tissue && Gore5.bulk && on('tissue6') && on('fabric6'),
  hem: Gore5.tissue && Gore5.bulk && on('tissue6') && on('fabric6') && on('hem6'),
  heat: Gore5.tissue && Gore5.bulk && on('tissue6') && on('heat6'),
  organs: Gore4.viscera && on('organs6'),
  squeeze: Gore4.viscera && Gore5.liquid && on('organs6') && on('liquid6') && on('squeeze6'),
  reservoir: Gore5.liquid && on('streams6') && on('liquid6') && on('reservoir6'),
  contact: Gore5.contact && on('contact6'),
  clarity: Gore5.contact && on('contact6') && on('clarity6'),
  readability: Gore5.contact && on('contact6') && on('readability6'),
  sync: Gore5.contact && on('contact6') && on('readability6') && on('sync6'),
  liquid: Gore5.liquid && on('liquid6'),
  transfer: Gore4.transfer && on('transfer6'),
  drag: Gore4.transfer && on('transfer6') && on('streams6') && on('drag6'),
  sling: Gore4.transfer && Gore5.liquid && on('transfer6') && on('liquid6') && on('sling6'),
  carried: Gore4.transfer && Gore5.liquid && on('transfer6') && on('liquid6') && on('carried6'),
  curtain: Gore4.transfer && Gore5.liquid && on('transfer6') && on('liquid6') && on('carried6') && on('streams6') && on('curtain6'),
  streams: on('streams6'),
  continuity: on('streams6') && on('continuity6'),
  occlusion: on('occlusion6'),
  warm: on('warm6'),
  gearWarm: on('gearWarm6'),
  skinperf: on('skinperf6'),
  support: Gore5.support && on('support6'),
  pile: Gore5.support && on('support6') && on('pile6'),
  bilateral: Gore4.propagation && on('bilateral6'),
  identity: Gore4.identity && on('identity6'),
  firstPerson: Gore5.firstPerson && on('firstPerson6'),
  deflect: Gore5.firstPerson && on('firstPerson6') && on('deflect6'),
  sound: Gore5.sound && on('sound6'),
  echo: Gore5.sound && on('sound6') && on('echo6'),
  foley: on('foley6'),
  aging: Gore4.aging && on('aging6'),
  emergent: Gore4.emergent && on('emergent6'),
};
