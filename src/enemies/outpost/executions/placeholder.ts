/**
 * The stand-in scene stage A ships for every execution, so the whole loop runs before the real scenes exist: the left
 * hand takes his collar as the player glides in, he is killed at 0.25 s, and the player is free at 0.45 s. Each scene file
 * starts as `export default placeholder('<id>')` and its builder replaces the body. Placeholders weigh 0 as soon as any
 * real scene is allowed for a man (pick.ts), so the owner only ever sees finished scenes; the lab can still force one.
 * The floor ids list no body, so men on the floor are not targets until stage E. The right hand punches his sternum at the
 * kill, so both arms are drawn and solved with the gun down in every placeholder scene.
 *
 * The katana's eight (katana plan section 3) are placeholders too, with the fields their scene builders keep: offered only
 * with the katana in hand (`weapons`), the blade's ranges (`blade`), their bodies and conditions, the stab's `ground`, the
 * draw's dash (`steps`, the look let go) so the room check and the carry run before the real scene exists.
 */
import { HANDS } from '../../../weapons/viewmodels/poses';
import type { Body, CamKey, ExecId, ExecScene, HandKey, PickFacts, StepKey } from './scene';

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

/** The katana's: bodies, weights and conditions of katana plan section 3. */
const KATANA: Partial<Record<ExecId, { bodies: readonly Body[]; weight?(f: PickFacts): number; allowed?(f: PickFacts): boolean }>> = {
  katanaReversal: { bodies: ['downed', 'floor'] },
  katanaStab: { bodies: ['downed', 'floor'] },
  katanaDraw: { bodies: ['stand'] },
  katanaBehead: { bodies: ['kneel', 'stand'], weight: f => (f.state === 'surrendered' ? 3 : 2) },
  katanaSkewer: { bodies: ['stand'] },
  katanaCuts: { bodies: ['stand', 'kneel'] },
  katanaFours: { bodies: ['fours'] },
  katanaRise: { bodies: ['stand', 'kneel'] },
  katanaDisarm: { bodies: ['stand'], weight: f => (f.state === 'panic' ? 3 : 1), allowed: f => f.armed === true },
  katanaSpin: { bodies: ['stand', 'kneel'] },
  katanaFace: { bodies: ['stand', 'kneel'], allowed: f => f.headWhole },
  katanaBash: { bodies: ['stand', 'kneel'], allowed: f => f.headWhole },
  katanaBisect: { bodies: ['stand', 'kneel'], allowed: f => f.headWhole },
  katanaYSplit: { bodies: ['stand', 'kneel'], allowed: f => f.headWhole },
};

/** The draw's dash: 2.9 m past him on his right in 0.12 s, the look let go from the dash and turned back to him by 0.80. */
const DRAW_STEPS: readonly StepKey[] = [{ t: 0.3, fwd: 0, right: 0 }, { t: 0.42, fwd: 2.9, right: -0.45, ease: 'out' }];
const DRAW_CAMERA: readonly CamKey[] = [{ t: 0.3, free: 0 }, { t: 0.32, free: 1, ease: 'linear' }, { t: 0.5, free: 1 }, { t: 0.8, free: 0 }];

export function placeholder(id: ExecId): ExecScene {
  if (id === 'takedownStab' || id === 'takedownBack' || id === 'takedownSlit' || id === 'takedownBrute') return takedown(id);
  const k = KATANA[id];
  if (k) return katana(id, k);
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
    // The stomp stands beside his head and leaves his body where it lies (index.ts `placeFor`, `start`).
    ...(id === 'stomp' ? { ground: { anchor: 'head' as const } } : {}),
  };
}

/** Temporary stand-in for rear knife takedowns in core unit tests. */
function takedown(id: 'takedownStab' | 'takedownBack' | 'takedownSlit' | 'takedownBrute'): ExecScene {
  return {
    id,
    placeholder: true,
    takedown: true,
    bodies: ['back'],
    ...(id === 'takedownBrute' ? { allowed: f => f.type === 'brute' } : {}),
    length: 0.9,
    killAt: 0.55,
    ragdollAt: 0.72,
    drawAt: 0.75,
    framing: {
      back: { dist: id === 'takedownBrute' ? 0.85 : 0.55, aim: 'nape', drop: 0, side: 0.08 },
    },
    camera: [],
    left: [
      { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
      { t: 0.2, at: { on: 'chin', off: [0, 0, 0.06] }, palm: [0, 0, -1], fingers: [-1, 0, 0], pose: HANDS.foregrip, ease: 'out' },
      { t: 0.65, at: { on: 'chin', off: [0, 0, 0.06] }, palm: [0, 0, -1], fingers: [-1, 0, 0], pose: HANDS.foregrip },
      { t: 0.75, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open, ease: 'in' },
    ],
    right: [
      { t: 0, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.relaxed },
      { t: 0.22, at: { view: [0.22, -0.2, -0.32] }, palm: [-0.6, -0.5, -0.6], fingers: [-0.2, 0.4, -0.9], pose: HANDS.hilt, ease: 'out' },
      { t: 0.55, at: { on: 'nape', off: [-0.06, -0.05, -0.06] }, palm: [0, -0.3, 1], fingers: [0.2, -0.9, 0.2], pose: HANDS.hilt, ease: 'in' },
      { t: 0.75, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.open, ease: 'in' },
    ],
    props: [
      { t: 0, prop: 'knife', hand: 'R', show: true, socket: id === 'takedownSlit' ? 'gripR' : 'gripRrev' },
      { t: 0.75, prop: 'knife', hand: 'R', show: false },
    ],
    victim: [
      { t: 0.18, shape: { bend: -0.08, head: -0.3, hands: 0.85, x: 0.04, y: 0.08, z: 0.22, flare: 0.35, tremble: 1 }, rate: 22 },
      { t: 0.55, shape: { bend: 0.18, head: -0.45, hands: 0.5, x: 0.08, y: -0.1, z: 0.18, flare: 0.4, tremble: 1 }, rate: 22 },
    ],
    cues: [
      { t: 0.2, sound: 'gear_rustle', at: 'nape' },
      { t: 0.55, sound: 'hit_punch', at: 'nape' },
      { t: 0.55, blood: 'nape', amount: 12 },
    ],
    kill: { type: 'melee', region: 'chest', at: 'nape', dir: [0, -0.5, 0.86], force: 12, over: 40 },
  };
}

/** A katana placeholder: the stand-in punch, with the katana scene's own fields. */
function katana(id: ExecId, k: NonNullable<(typeof KATANA)[ExecId]>): ExecScene {
  const base = placeholder('pistol');
  const ground = id === 'katanaStab' || id === 'katanaReversal';
  const draw = id === 'katanaDraw';
  return {
    ...base,
    id,
    bodies: k.bodies,
    weapons: ['sword'],
    blade: true,
    ...(k.weight ? { weight: k.weight } : {}),
    ...(k.allowed ? { allowed: k.allowed } : {}),
    ...(ground ? { ground: { anchor: 'core' as const } } : {}),
    // The draw: the dash after the kill, so the room check and the carry are proved; the player is free at 0.90.
    ...(draw ? { steps: DRAW_STEPS, camera: DRAW_CAMERA, length: 0.9, drawAt: 0.75 } : {}),
    framing: {
      ...base.framing,
      fours: { dist: 1, aim: 'core', drop: 0 },
      floor: { dist: 0.5, aim: 'core', drop: 0.25 },
      downed: { dist: 0.5, aim: 'core', drop: 0.25 },
      ...(draw ? { stand: { dist: 1.4, aim: 'sternum', drop: 0 } } : {}),
    },
  };
}
