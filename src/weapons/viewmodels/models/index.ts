/** Registry of every first-person weapon and device. */
import * as THREE from 'three';
import type { Kit } from '../kit/kit';
import type { Model } from '../kit/model';
import type { ViewDef } from '../def';
import { autocannonDef, sabotDef } from './autocannon';
import { awlDef } from './awl';
import { augerDef } from './auger';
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

export function buildDefs(kit: Kit): Record<string, ViewDef> {
  const smg = smgDefs(kit);
  return {
    smg: smg.right, smgLeft: smg.left, shotgun: shotgunDef(kit), rocket: rocketDef(kit), autocannon: autocannonDef(kit), sword: swordDef(kit), greatsword: greatswordDef(kit),
    judge: judgeDef(kit), lance: lanceDef(kit), autoclave: autoclaveDef(kit), kiln: kilnDef(kit), stakegun: stakegunDef(kit), gaff: gaffDef(kit),
    // Key 8: the Trommel wears the `buzzsaw` id. `?slot8=old` brings the Buzzsaw's own model back with its numbers.
    buzzsaw: SLOT8_OLD ? buzzsawDef(kit) : trommelDef(kit), piledriver: piledriverDef(kit), metalstorm: metalstormDef(kit),
    // Family members: the second weapon on a number key. One line here and one row in WEAPONS is the whole of adding one.
    harrow: harrowDef(kit), shear: shearDef(kit), bodkin: bodkinDef(kit), rivet: rivetDef(kit), sabot: sabotDef(kit), awl: awlDef(kit), furrow: furrowDef(kit), auger: augerDef(kit), thresher: thresherDef(kit), billhook: billhookDef(kit), mattock: mattockDef(kit), quiver: quiverDef(kit), mgl: mglDef(kit), satchel: satchelDef(kit), howitzer: howitzerDef(kit),
    deuce: deuceDef(kit), ultramag: ultramagDef(kit), gimlet: gimletDef(kit), autoraffica: autorafficaDef(kit), tacker: tackerDef(kit),
    sprig: sprigDef(kit),
    flail: flailDef(kit),
    // Key 5 beside the sword. Their swings are one clip, models/melee.ts, with each one's own poses.
    knife: knifeDef(kit), crowbar: crowbarDef(kit), shovel: shovelDef(kit), baton: batonDef(kit),
    // The akimbo mod's left-hand pistols (weapons/mods.ts AKIMBO_GUNS); the SMG's own `smgLeft` is above.
    rivetLeft: leftOf(rivetDef(kit)), ultramagLeft: leftOf(ultramagDef(kit)), judgeLeft: leftOf(judgeDef(kit)),
    autorafficaLeft: leftOf(autorafficaDef(kit)), tackerLeft: leftOf(tackerDef(kit)),
    sprigLeft: leftOf(sprigDef(kit)),
  };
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
