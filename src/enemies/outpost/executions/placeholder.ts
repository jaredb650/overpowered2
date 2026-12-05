/**
 * The stand-in scene stage A ships for every execution, so the whole loop runs before the real scenes exist: the left
 * hand takes his collar as the player glides in, he is killed at 0.25 s, and the player is free at 0.45 s. Each scene file
 * starts as `export default placeholder('<id>')` and its builder replaces the body. Placeholders weigh 0 as soon as any
 * real scene is allowed for a man (pick.ts), so the owner only ever sees finished scenes; the lab can still force one.
 * The floor ids list no body, so men on the floor are not targets until stage E. The right hand punches his sternum at the
 * kill, so both arms are drawn and solved with the gun down in every placeholder scene.
 */
import { HANDS } from '../../../weapons/viewmodels/poses';
import type { ExecId, ExecScene, HandKey } from './scene';

/** Low left and low right, out of shot: where the hands come from and go back to. */
const OUT_L = [-0.24, -0.78, -0.34] as const;
const OUT_R = [0.24, -0.78, -0.34] as const;

/** On his collar: a little in front of the collar point, so the glove and the forearm stay outside his chest plate. */
const COLLAR = { on: 'collar', off: [0, 0.09, 0.05] } as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  // Shut on his collar: palm into his chest, knuckles up, the fingers over the top of the collar.
  { t: 0.2, at: COLLAR, palm: [0, 0, -1], fingers: [0, 0.75, -0.66], pose: HANDS.foregrip, ease: 'out' },
  { t: 0.26, at: COLLAR, palm: [0, 0, -1], fingers: [0, 0.75, -0.66], pose: HANDS.foregrip },
  { t: 0.3, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open, ease: 'in' },
];

/** The right hand: a fist drawn back low right, driven into his sternum at the kill, and gone. Both arms are used. */
const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.18, at: { view: [0.17, -0.36, -0.34] }, palm: [-0.2, -0.9, -0.3], fingers: [-0.15, 0.25, -0.95], pose: HANDS.foregrip },
  { t: 0.25, at: { on: 'sternum', off: [0, 0, 0.07] }, palm: [0, -1, 0], fingers: [0, 0.15, -1], pose: HANDS.foregrip, ease: 'in' },
  { t: 0.3, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.open, ease: 'in' },
];

export function placeholder(id: ExecId): ExecScene {
  const floor = id === 'floorPistol' || id === 'floorKnife' || id === 'stomp';
  return {
    id,
    placeholder: true,
    bodies: floor ? [] : ['stand', 'kneel'],
    length: 0.45,
    killAt: 0.25,
    drawAt: 0.3,
    framing: {
      stand: { dist: 0.6, aim: 'chin', drop: 0 },
      kneel: { dist: 0.5, aim: 'collar', drop: 0.2 },
      floor: { dist: 0.5, aim: 'sternum', drop: 0.7 },
      downed: { dist: 0.55, aim: 'head', drop: 0.1 },
    },
    camera: [],
    left,
    right,
    props: [],
    victim: [
      // Pulled in by the collar: arched back, head back, hands up at the player's arm.
      // His hands come up to the player's arm at his own chest, not out at the camera.
      { t: 0.1, shape: { bend: -0.1, head: -0.3, hands: 1, x: 0.02, y: -0.25, z: 0.3, flare: 0.3, tremble: 1 }, rate: 22, pull: 0.05 },
    ],
    cues: [
      { t: 0.02, say: 'victim' },
      { t: 0.2, sound: 'gear_rustle', at: 'collar' },
      { t: 0.25, sound: 'hit_punch', at: 'sternum' },
    ],
    kill: { type: 'melee', region: 'chest', at: 'sternum', dir: [0, 0, -1], force: 25, over: 20, fling: { speed: 1.5, dir: [0, 0, -1], up: 0.2 } },
  };
}
