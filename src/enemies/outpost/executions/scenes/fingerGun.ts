/** You're Fired. A finger gun: fold it, cock the thumb, press it to his forehead. He sees that it is a hand and relaxes.
 * It goes off like a hand cannon. The body is still held up by the collar while the player blows the smoke off the
 * fingertip, then it is let go. */
import { Quaternion, Vector3 } from 'three';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { ROOT_STILL, type ExecScene, type SceneApi } from '../scene';
import { collar, guard, low, on, slack, stripHelmet, view } from './backhand';
import { palmWorld } from './headRip';

export const COCK = 0.56, PRESS = 0.76, BANG = 1.2, BLOW = 1.74, DROP = 1.98;

const folded = { middle: [1.42, 1.62, 1.15, 0], ring: [1.46, 1.64, 1.16, -0.02], pinky: [1.48, 1.64, 1.16, -0.04] } as const;
/** Thumb half up, thumb back (cocked), thumb down (fired). */
const gun = packPose({ thumb: [0.3, 0.1, 0.15, 0.1], index: [0.05, 0.08, 0.05, 0], ...folded });
const cocked = packPose({ thumb: [0, -0.35, -0.1, -0.15], index: [0.02, 0.03, 0.02, 0], ...folded });
const fired = packPose({ thumb: [0.62, 0.42, 0.35, 0.2], index: [0.02, 0.03, 0.02, 0], ...folded });

const tip = new Vector3(), aim = new Vector3(), side = new Vector3(), turn = new Quaternion();
/** The fingertip, and the way the finger points, in the world. */
function fingertip(api: SceneApi): void {
  palmWorld(api, 'R', tip, turn);
  aim.set(0, 0, -1).applyQuaternion(turn);
  tip.addScaledVector(aim, 0.13).addScaledVector(side.set(-1, 0, 0).applyQuaternion(turn), 0.03);
}

const smoked = new WeakMap<SceneApi, number>();

const fingerGun: ExecScene = {
  id: 'fingerGun', bodies: ['stand', 'kneel'], smooth: true, follow: 0.055, props: [], fov: 69,
  long: true, length: 2.4, killAt: BANG, ragdollAt: DROP, drawAt: 2.26,
  framing: {
    stand: { dist: 0.6, aim: 'head', drop: 0 },
    kneel: { dist: 0.55, aim: 'head', drop: 0.34 },
  },
  allowed: f => f.headWhole,
  steps: [
    { t: 0, fwd: -0.04, right: 0 }, { t: 0.4, fwd: -0.12, right: 0 }, { t: PRESS, fwd: -0.09, right: 0, hold: true },
    { t: BANG, fwd: -0.09, right: 0, hold: true }, { t: BANG + 0.09, fwd: -0.13, right: 0.01 },
    { t: 1.6, fwd: -0.11, right: 0, hold: true }, { t: DROP, fwd: -0.08, right: 0 }, { t: 2.36, fwd: -0.18, right: 0 },
  ],
  camera: [
    { t: 0 }, { t: 0.22, level: 0.85, pitch: -0.05, yaw: 0.03 },
    // Up to the hand as it folds into a gun, then down the finger at him.
    { t: 0.44, level: 0.85, pitch: 0, yaw: -0.09 }, { t: COCK + 0.04, level: 0.85, pitch: 0.005, yaw: -0.08 },
    { t: PRESS, level: 0.86, pitch: -0.02, yaw: 0, hold: true },
    { t: BANG - 0.1, level: 0.88, pitch: -0.025, yaw: 0.015, hold: true },
    { t: BANG, level: 0.88, pitch: -0.015, yaw: 0.01 }, { t: BANG + 0.06, level: 0.86, pitch: 0.1, yaw: -0.03 },
    { t: BANG + 0.28, level: 0.86, pitch: -0.05, yaw: 0 }, { t: BLOW, level: 0.86, pitch: -0.08, yaw: -0.02, hold: true },
    { t: BLOW + 0.1, level: 0.86, pitch: -0.08, yaw: -0.02 },
    { t: DROP + 0.1, level: 0.7, pitch: -0.22, yaw: 0.02, free: 1 }, { t: 2.4, free: 1 },
  ],
  left: [
    low(0, -1),
    view(0.124, [-0.205, -0.112, -0.395], [0.48, -0.14, -0.86], [0.29, 0.75, -0.59], HANDS.open),
    collar(0.2), collar(DROP - 0.09),
    // A flat palm to the chest sends him over.
    view(DROP, [-0.1, -0.13, -0.47], [0.1, 0.1, -0.99], [0.2, 0.95, 0.1], HANDS.open),
    low(DROP + 0.2, -1),
  ],
  right: [
    low(0, 1),
    // Held up beside the face where both of them can see it: an open hand, the fingers fold, the thumb goes back.
    view(0.3, [0.17, -0.1, -0.41], [-0.93, 0, -0.36], [-0.2, 0.95, -0.24], HANDS.relaxed),
    view(0.44, [0.15, -0.075, -0.4], [-0.86, -0.44, -0.26], [-0.44, 0.88, -0.18], gun, true),
    view(COCK, [0.155, -0.08, -0.39], [-0.86, -0.44, -0.26], [-0.44, 0.88, -0.18], cocked, true),
    view(0.66, [0.13, -0.09, -0.37], [-0.92, -0.3, 0.1], [-0.3, 0.5, -0.81], cocked),
    on(PRESS, 'head', [0.05, -0.098, 0.206], [-0.77, -0.16, 0.6], [-0.6, 0.2, -0.77], cocked, 'dead'),
    on(BANG - 0.12, 'head', [0.046, -0.095, 0.199], [-0.77, -0.16, 0.6], [-0.6, 0.2, -0.77], cocked, true),
    on(BANG, 'head', [0.046, -0.095, 0.199], [-0.77, -0.16, 0.6], [-0.6, 0.2, -0.77], fired),
    // The recoil of something far bigger than a finger.
    view(BANG + 0.055, [0.1, 0.09, -0.29], [-0.97, 0.05, 0.1], [-0.12, 0.86, -0.5], fired, true),
    view(BANG + 0.2, [0.11, 0.0, -0.33], [-0.98, 0, -0.1], [-0.1, 0.55, -0.82], fired),
    // Under the lips, finger up, for the smoke.
    view(1.6, [0.055, -0.125, -0.32], [-0.94, -0.25, -0.2], [-0.32, 0.92, -0.2], gun, true),
    view(BLOW + 0.05, [0.05, -0.118, -0.315], [-0.94, -0.25, -0.2], [-0.32, 0.92, -0.2], gun, true),
    view(DROP + 0.03, [0.15, -0.16, -0.36], [-0.95, 0.02, -0.2], [-0.1, 0.7, -0.7], gun),
    low(2.22, 1),
  ],
  victim: [
    { t: 0, shape: guard }, { t: 0.2, shape: { ...guard, y: 0.1, head: -0.1, tremble: 1.8 }, rate: 22 },
    { t: 0.34, shape: { ...guard, y: 0.12, head: -0.12, tremble: 2 }, pull: 0.03, lift: 0.02 },
    // The muzzle, as he takes it, goes to his forehead.
    { t: PRESS, shape: { ...guard, y: 0.3, x: 0.36, head: -0.34, bend: -0.1, tremble: 2.6 }, rate: 24, pull: 0, lift: 0.02 },
    // It is a finger. The hands come down, the head tips over.
    { t: PRESS + 0.17, shape: { ...guard, y: -0.2, x: 0.3, head: -0.12, bend: -0.04, roll: 0.13, turn: 0.2, tremble: 0 }, rate: 13, pull: 0.01, lift: 0.02 },
    { t: BANG, shape: { ...slack, head: -0.5, bend: -0.34, x: 0.5, y: -0.1, z: 0.35 }, rate: 60, pull: -0.02, lift: 0.02 },
    { t: BANG + 0.1, shape: { ...slack, bend: -0.2, x: 0.45, y: -0.35, z: 0.2 }, rate: 22, pull: -0.055, lift: 0.03 },
    { t: BANG + 0.26, shape: { ...slack, bend: 0.12, roll: 0.08 }, rate: 14, pull: -0.02, lift: -0.02 },
    { t: 1.62, shape: { ...slack, bend: 0.06, roll: -0.09 }, rate: 9, pull: -0.02, lift: -0.03 },
    { t: DROP - ROOT_STILL, shape: { ...slack, bend: 0.02, roll: -0.05 }, rate: 10, pull: -0.03, lift: -0.03 },
  ],
  cues: [
    { t: 0.06, say: 'victim' }, { t: 0.19, sound: 'exec_spear_grab', at: 'collar', volume: 0.8 },
    { t: COCK - 0.02, sound: 'revolver_cock', at: 'player' },
    { t: PRESS, sound: 'gear_rustle', at: 'head' }, { t: PRESS, sound: 'hit_punch', at: 'head', volume: 0.25, pitch: 1.4 },
    { t: BANG, sound: 'ultramag_shot', at: 'player' }, { t: BANG, call: 'bang' },
    { t: BANG, sound: 'stomp_sub' }, { t: BANG, shake: 0.55 }, { t: BANG, fov: [-5, 0.24] },
    { t: BANG + 0.02, sound: 'exec_spear_face_burst', at: 'head', volume: 0.8 },
    { t: BANG + 0.08, sound: 'exec_bleed_gush', at: 'collar', volume: 0.8 },
    { t: BLOW, call: 'blow' }, { t: BLOW, sound: 'kiln_vent', at: 'player', volume: 0.35, pitch: 1.5 },
    { t: DROP - 0.02, sound: 'gear_rustle', at: 'sternum' },
  ],
  hooks: {
    cue(api, name) {
      const { fx, gore } = api.ctx;
      fingertip(api);
      if (name === 'bang') {
        smoked.set(api, BANG);
        fx.muzzleFlash(tip, aim, 'revolver');
        api.silence?.();
        stripHelmet(api);
        gore.kneeBurstHead?.(api.char, api.bodyDir([0, 0.35, -0.94], new Vector3()));
      }
    },
    frame(api, t) {
      const last = smoked.get(api);
      if (last === undefined || t < BANG + 0.12 || t > BLOW + 0.16) return;
      const blowing = t >= BLOW;
      if (t - last < 0.012) return;
      smoked.set(api, t);
      fingertip(api);
      // It curls up off the fingertip until it is blown away.
      if (blowing) aim.set(0, 0.12, -1.6).applyQuaternion(api.ctx.render.camera.quaternion);
      else aim.set(0.04 * Math.sin(t * 14), 0.36, 0);
      api.ctx.fx.smokeWisp?.(tip, blowing ? 0.09 : 0.036, blowing ? 1 : 0.8, aim);
    },
    end(api) { smoked.delete(api); },
  },
  kill: { type: 'melee', region: 'head', at: 'collar', dir: [0, 0, -1], force: 10, over: 100, headBurst: true,
    fling: { speed: 1.7, dir: [0.12, 0, -1], up: 0, spin: [-1.4, 0.3, 0] } },
};
export default fingerGun;
