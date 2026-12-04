/**
 * The stand-in scene stage A ships for every execution, so the whole loop runs before the real scenes exist: the left
 * hand takes his collar as the player glides in, he is killed at 0.25 s, and the player is free at 0.45 s. Each scene file
 * starts as `export default placeholder('<id>')` and its builder replaces the body. Placeholders weigh 0 as soon as any
 * real scene is allowed for a man (pick.ts), so the owner only ever sees finished scenes; the lab can still force one.
 * The floor ids list no body, so men on the floor are not targets until stage E.
 */
import { HANDS } from '../../../weapons/viewmodels/poses';
import type { ExecId, ExecScene, HandKey } from './scene';

/** Low left, out of shot: where the left hand comes from and goes back to. */
const OUT_L = [-0.24, -0.78, -0.34] as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  // Shut on his collar: palm into his chest, knuckles up, the fingers over the top of the collar.
  { t: 0.2, at: { on: 'collar', off: [0, 0, 0.03] }, palm: [0, 0, -1], fingers: [0, 0.75, -0.66], pose: HANDS.foregrip, ease: 'out' },
  { t: 0.26, at: { on: 'collar', off: [0, 0, 0.03] }, palm: [0, 0, -1], fingers: [0, 0.75, -0.66], pose: HANDS.foregrip },
  { t: 0.3, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open, ease: 'in' },
];

export function placeholder(id: ExecId): ExecScene {
  const floor = id === 'floorPistol' || id === 'floorKnife';
  return {
    id,
    placeholder: true,
    bodies: floor ? [] : ['stand', 'kneel'],
    length: 0.45,
    killAt: 0.25,
    drawAt: 0.3,
    framing: {
      stand: { dist: 0.56, aim: 'collar', drop: 0.04 },
      kneel: { dist: 0.5, aim: 'collar', drop: 0.2 },
      floor: { dist: 0.5, aim: 'sternum', drop: 0.7 },
    },
    camera: [],
    left,
    right: [],
    props: [],
    victim: [
      // Pulled in by the collar: arched back, head back, hands up at the player's arm.
      { t: 0.1, shape: { bend: -0.1, head: -0.3, hands: 1, x: 0.1, y: 0.1, z: 0.5, flare: 0.4, tremble: 1 }, rate: 22, pull: 0.05 },
    ],
    cues: [
      { t: 0.02, say: 'victim' },
      { t: 0.2, sound: 'gear_rustle', at: 'collar' },
      { t: 0.25, sound: 'hit_punch', at: 'sternum' },
    ],
    kill: { type: 'melee', region: 'chest', at: 'sternum', dir: [0, 0, -1], force: 25, over: 20, fling: { speed: 1.5, dir: [0, 0, -1], up: 0.2 } },
  };
}
