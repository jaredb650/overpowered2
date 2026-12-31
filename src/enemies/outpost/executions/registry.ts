/**
 * Every execution scene. Imports every scene file from day one, so a scene's builder replaces the body of its own file
 * and touches nothing else (build plan section 4.1; katana plan section 5 for the katana's eight). A body is offered only
 * when some scene here lists it (pick.ts).
 */
import type { ExecId, ExecScene } from './scene';
import { foursScenes } from './fours/scenes';
import { furrowScenes } from './scenes/furrow';
import { claymoreScenes } from './scenes/claymore';
import pistol from './scenes/pistol';
import knife from './scenes/knife';
import grenade from './scenes/grenade';
import headRip from './scenes/headRip';
import floorPistol from './scenes/floorPistol';
import floorKnife from './scenes/floorKnife';
import stomp from './scenes/stomp';
import katanaReversal from './scenes/katanaReversal';
import katanaStab from './scenes/katanaStab';
import katanaDraw from './scenes/katanaDraw';
import katanaBehead from './scenes/katanaBehead';
import katanaSkewer from './scenes/katanaSkewer';
import katanaCuts from './scenes/katanaCuts';
import katanaRise from './scenes/katanaRise';
import katanaDisarm from './scenes/katanaDisarm';
import katanaSpin from './scenes/katanaSpin';
import katanaFace from './scenes/katanaFace';
import katanaBash from './scenes/katanaBash';
import katanaBisect from './scenes/katanaBisect';
import katanaYSplit from './scenes/katanaYSplit';
import boneSpear from './scenes/boneSpear';
import spearHand from './scenes/spearHand';
import faceDent from './scenes/faceDent';
import headChop from './scenes/headChop';
import whipSnap from './scenes/whipSnap';
import takedownBack from './scenes/takedownBack';
import takedownStab from './scenes/takedownStab';
import takedownSlit from './scenes/takedownSlit';
import takedownBrute from './scenes/takedownBrute';

import backhand from './scenes/backhand';
import fingerGun from './scenes/fingerGun';
import handshake from './scenes/handshake';
import pullStart from './scenes/pullStart';
import { eliteGroundScenes } from './scenes/elite';
import airTakedown from './scenes/airTakedown';
import { gaffScenes } from './scenes/gaff';

export const SCENES: readonly ExecScene[] = [
  pistol, knife, grenade, headRip, floorPistol, floorKnife, stomp,
  katanaStab, katanaDraw, katanaBehead, katanaSkewer, katanaCuts, katanaRise, katanaDisarm, katanaSpin,
  katanaFace, katanaBash, katanaBisect, katanaYSplit, katanaReversal,
  boneSpear, spearHand, faceDent, headChop, whipSnap,
  takedownStab, takedownBack, takedownSlit, takedownBrute,
  ...claymoreScenes, ...foursScenes, ...furrowScenes, airTakedown, backhand, fingerGun, handshake, pullStart, ...eliteGroundScenes, ...gaffScenes,
];

/**
 * The katana's executions, on or off (owner, 2026-12-06: off on the live site until the katana scenes were finished; on since
 * they are). Off,
 * the game never offers a katana scene (`katana*`, the stab and the rising split included): with the katana in hand the
 * ordinary scenes play and the head stomp stays the downed finisher, as before the katana work. The rear takedowns stay on
 * with any weapon. `SCENES` keeps every scene file either way (the contract tests and the executions sandbox reach them by
 * id); the game picks from `scenesInPlay()`.
 */
export const KATANA_EXECUTIONS = true;

/** A katana scene: one the katana owns (`weapons: ['sword']`), or any `katana*` id (its placeholders included). */
export const isKatanaScene = (s: ExecScene): boolean => s.id.startsWith('katana') || (s.weapons?.includes('sword') ?? false);

/** The scenes the game may offer: every scene file, less the katana's while `katana` is off. */
export function scenesInPlay(katana: boolean = KATANA_EXECUTIONS): readonly ExecScene[] {
  return katana ? SCENES : SCENES.filter(s => !isKatanaScene(s));
}

export function sceneById(id: ExecId): ExecScene {
  const s = SCENES.find(x => x.id === id);
  if (!s) throw new Error(`no execution scene ${id}`);
  return s;
}
