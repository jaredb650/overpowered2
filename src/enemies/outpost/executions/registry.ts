/**
 * Every execution scene. Imports every scene file from day one, so a scene's builder replaces the body of its own file
 * and touches nothing else (build plan section 4.1; katana plan section 5 for the katana's eight). A body is offered only
 * when some scene here lists it (pick.ts).
 */
import type { ExecId, ExecScene } from './scene';
import pistol from './scenes/pistol';
import knife from './scenes/knife';
import grenade from './scenes/grenade';
import headRip from './scenes/headRip';
import floorPistol from './scenes/floorPistol';
import floorKnife from './scenes/floorKnife';
import stomp from './scenes/stomp';
import katanaStab from './scenes/katanaStab';
import katanaDraw from './scenes/katanaDraw';
import katanaBehead from './scenes/katanaBehead';
import katanaSkewer from './scenes/katanaSkewer';
import katanaCuts from './scenes/katanaCuts';
import katanaRise from './scenes/katanaRise';
import katanaDisarm from './scenes/katanaDisarm';
import katanaSpin from './scenes/katanaSpin';
import takedownStab from './scenes/takedownStab';
import takedownSlit from './scenes/takedownSlit';

export const SCENES: readonly ExecScene[] = [
  pistol, knife, grenade, headRip, floorPistol, floorKnife, stomp,
  katanaStab, katanaDraw, katanaBehead, katanaSkewer, katanaCuts, katanaRise, katanaDisarm, katanaSpin,
  takedownStab, takedownSlit,
];

export function sceneById(id: ExecId): ExecScene {
  const s = SCENES.find(x => x.id === id);
  if (!s) throw new Error(`no execution scene ${id}`);
  return s;
}
