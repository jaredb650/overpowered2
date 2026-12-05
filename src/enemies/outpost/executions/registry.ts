/**
 * Every execution scene. Imports all six scene files from day one, so a scene's builder replaces the body of its own file
 * and touches nothing else (build plan section 4.1). A body is offered only when some scene here lists it (pick.ts).
 */
import type { ExecId, ExecScene } from './scene';
import pistol from './scenes/pistol';
import knife from './scenes/knife';
import grenade from './scenes/grenade';
import headRip from './scenes/headRip';
import floorPistol from './scenes/floorPistol';
import floorKnife from './scenes/floorKnife';
import stomp from './scenes/stomp';

export const SCENES: readonly ExecScene[] = [pistol, knife, grenade, headRip, floorPistol, floorKnife, stomp];

export function sceneById(id: ExecId): ExecScene {
  const s = SCENES.find(x => x.id === id);
  if (!s) throw new Error(`no execution scene ${id}`);
  return s;
}
