/** Registry of every first-person weapon and device. */
import * as THREE from 'three';
import type { Kit } from '../kit/kit';
import type { Model } from '../kit/model';
import type { ViewDef } from '../def';
import { autocannonDef } from './autocannon';
import { sabotDef } from './sabot';
import { awlDef } from './awl';
import { augerDef } from './auger';
import { fistsDef } from './fists';
import { batonDef } from './baton';
import { crowbarDef } from './crowbar';
import { deuceDef } from './deuce';
import { gimletDef } from './gimlet';
import { flailDef } from './flail';
import { buzzsawDef } from './buzzsaw';
import { buildDesignator, buildGrenade, buildStim, buildWalkie } from './devices';
import { harrowDef } from './harrow';
import { howitzerDef } from './howitzer';
import { judgeDef } from './judge';
import { knifeDef } from './knife';
import { kilnDef } from './kiln';
import { lanceDef } from './lance';
import { metalstormDef } from './metalstorm';
import { mglDef } from './mgl';
import { piledriverDef } from './piledriver';
import { quiverDef } from './quiver';
import { rivetDef } from './rivet';
import { rocketDef } from './rocket';
import { satchelDef } from './satchel';
import { shotgunDef } from './shotgun';
import { shovelDef } from './shovel';
import { smgDefs } from './smg';
import { stakegunDef } from './stakegun';
import { swordDef } from './sword';
import { greatswordDef } from './greatsword';
import { thresherDef } from './thresher';
import { trommelDef } from './trommel';
import { ultramagDef } from './ultramag';
import { autorafficaDef } from './autoraffica';
import { tackerDef } from './tacker';
import { sprigDef } from './sprig';
import { autoclaveDef } from './autoclave';
import { billhookDef } from './billhook';
import { mattockDef } from './mattock';
import { bodkinDef } from './bodkin';
import { shearDef } from './shear';
import { gaffDef } from './gaff';
import { furrowDef } from './furrow';
import { SLOT8_OLD } from '../../data';
import { HANDS } from '../poses';

export interface OffhandSet {
  grenade: Model;
  walkie: Model;
  designator: Model;
  stim: Model;
}

const DEF_FACTORIES: Record<string, (kit: Kit) => ViewDef> = {
  shotgun: shotgunDef,
  rocket: rocketDef,
  autocannon: autocannonDef,
  fists: fistsDef,
  sword: swordDef,
  greatsword: greatswordDef,
  judge: judgeDef,
  lance: lanceDef,
  autoclave: autoclaveDef,
  kiln: kilnDef,
  stakegun: stakegunDef,
  gaff: gaffDef,
  // Key 8: the Trommel wears the `buzzsaw` id. `?slot8=old` brings the Buzzsaw's own model back with its numbers.
  buzzsaw: kit => (SLOT8_OLD ? buzzsawDef(kit) : trommelDef(kit)),
  piledriver: piledriverDef,
  metalstorm: metalstormDef,
  // Family members: the second weapon on a number key. One line here and one row in WEAPONS is the whole of adding one.
  harrow: harrowDef,
  shear: shearDef,
  bodkin: bodkinDef,
  rivet: rivetDef,
  sabot: sabotDef,
  awl: awlDef,
  furrow: furrowDef,
  auger: augerDef,
  thresher: thresherDef,
  billhook: billhookDef,
  mattock: mattockDef,
  quiver: quiverDef,
  mgl: mglDef,
  satchel: satchelDef,
  howitzer: howitzerDef,
  deuce: deuceDef,
  ultramag: ultramagDef,
  gimlet: gimletDef,
  autoraffica: autorafficaDef,
  tacker: tackerDef,
  sprig: sprigDef,
  flail: flailDef,
  // Key 5 beside the sword. Their swings are one clip, models/melee.ts, with each one's own poses.
  knife: knifeDef,
  crowbar: crowbarDef,
  shovel: shovelDef,
  baton: batonDef,
  // The akimbo mod's left-hand pistols (weapons/mods.ts AKIMBO_GUNS); the SMG's own `smgLeft` is handled by smgDefs.
  rivetLeft: kit => leftOf(rivetDef(kit)),
  ultramagLeft: kit => leftOf(ultramagDef(kit)),
  judgeLeft: kit => leftOf(judgeDef(kit)),
  autorafficaLeft: kit => leftOf(autorafficaDef(kit)),
  tackerLeft: kit => leftOf(tackerDef(kit)),
  sprigLeft: kit => leftOf(sprigDef(kit)),
};

export const VIEW_DEF_IDS: readonly string[] = ['smg', 'smgLeft', ...Object.keys(DEF_FACTORIES)];

export function buildDef(kit: Kit, id: string, cache?: Record<string, ViewDef>): ViewDef | undefined {
  if (cache && cache[id]) return cache[id];
  if (id === 'smg' || id === 'smgLeft') {
    const smg = smgDefs(kit);
    if (cache) {
      cache.smg = smg.right;
      cache.smgLeft = smg.left;
    }
    return id === 'smg' ? smg.right : smg.left;
  }
  const factory = DEF_FACTORIES[id];
  if (!factory) return undefined;
  const def = factory(kit);
  if (cache) cache[id] = def;
  return def;
}

export function buildDefs(kit: Kit): Record<string, ViewDef> {
  const out: Record<string, ViewDef> = {};
  for (const id of VIEW_DEF_IDS) buildDef(kit, id, out);
  return out;
}

/**
 * A pistol's akimbo twin: `def`, a build of its own, out on the left as far as the right one is on the right (and `gap` more, as
 * akimbo pushes the right one out). The left hand holds it as the right holds its own: `gripR` mirrored across the gun (`gripAk`).
 * No sights, as akimbo has no ADS.
 */
export function leftOf(def: ViewDef, gap = 0.03): ViewDef {
  const r = def.model.sockets.gripR!;
  const s = new THREE.Object3D();
  s.name = 'gripAk';
  s.position.set(-r.position.x, r.position.y, r.position.z);
  s.quaternion.set(r.quaternion.x, -r.quaternion.y, -r.quaternion.z, r.quaternion.w);
  r.parent!.add(s);
  def.model.sockets.gripAk = s;
  return {
    ...def, id: `${def.id}Left`, pos: [-def.pos[0] - gap, def.pos[1], def.pos[2]], rot: [def.rot[0], -def.rot[1], -def.rot[2]],
    sight: undefined, rear: undefined, right: null, left: { socket: 'gripAk', pose: HANDS.grip },
  };
}

export function buildOffhand(kit: Kit): OffhandSet {
  return { grenade: buildGrenade(kit), walkie: buildWalkie(kit), designator: buildDesignator(kit), stim: buildStim(kit) };
}
