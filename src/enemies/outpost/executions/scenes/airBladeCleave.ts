/**
 * Aerial assassination `airBladeCleave` (Katana & Claymore): ultra-quick meteor vertical guillotine cleave (0.66 s).
 *
 *   0.00 - 0.08  Both hands drive the sword overhead as the player drops in.
 *   0.08 - 0.21  Blistering vertical downward cleave splits him straight down the midline.
 *   0.20         Kill (`slash` with vertical midline `slice`): instant bisect for Claymore, clean split / energy sear for Katana.
 *   0.21 - 0.34  Heavy low follow-through stop.
 *   0.34 - 0.50  Blade and hands drop cleanly out of frame.
 *   0.52 / 0.66  Weapon draws back up; player is free (dash-cancellable right after 0.20).
 */
import * as THREE from 'three';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { CamKey, Cue, ExecScene, HandKey, KatanaTurn, KillSpec, PropKey, SceneApi, SlicePlane, V3, VictimKey } from '../scene';

export const PRECUT = 0.04;
export const CHOP = 0.08;
export const KILL = 0.20;
export const STOP = 0.24;
export const HOLD_END = 0.33;
export const HIDE = 0.50;
export const DRAW = 0.52;
export const LENGTH = 0.66;

export const SLICE: SlicePlane = { at: 'core', normal: [1, 0, 0] };

const TURN_TWO: KatanaTurn = { R: true, L: false };

const OUT_L: V3 = [-0.26, -0.62, -0.34];
const OUT_R: V3 = [0.26, -0.62, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.08, 0.14, -0.36] }, palm: [0.6, 0.2, -0.77], fingers: [0.2, 0.4, -0.89], pose: HANDS.hilt },
  { t: HOLD_END, at: { view: [-0.12, -0.26, -0.38] }, palm: [0.6, 0.1, -0.79], fingers: [0.2, 0.1, -0.97], pose: HANDS.hilt },
  { t: HIDE, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.08, 0.16, -0.38] }, palm: [-0.7, 0.1, -0.7], fingers: [-0.2, 0.4, -0.89], pose: HANDS.hilt },
  { t: HOLD_END, at: { view: [0.14, -0.26, -0.38] }, palm: [-0.7, -0.1, -0.7], fingers: [-0.2, 0.1, -0.97], pose: HANDS.hilt },
  { t: HIDE, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.93], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const props: readonly PropKey[] = [
  { t: 0, prop: 'katana', hand: 'R', show: true, socket: 'gripRturn' },
  { t: HIDE, prop: 'katana', hand: 'R', show: false, socket: 'gripR' },
];

const victim: readonly VictimKey[] = [
  { t: 0, shape: { head: -0.22, bend: 0.04, hands: 1, x: 0.24, y: 0.24, z: 0.24, flare: 0.5, tremble: 1.6 }, rate: 26, pull: 0, lift: 0 },
  { t: CHOP, shape: { head: -0.18, bend: 0.06, hands: 1, x: 0.20, y: 0.34, z: 0.26, flare: 0.6, quake: 1.8 }, rate: 30, pull: 0.02, lift: 0 },
  { t: KILL, shape: { drop: 0.16, bend: 0.18, head: 0.10, hands: 1, x: 0.34, y: -0.16, z: 0.16, flare: 0.8 }, rate: 45, pull: 0.02, lift: -0.04, hold: true },
];

const camera: readonly CamKey[] = [
  { t: 0, yaw: 0, pitch: 0.04, drop: -0.03 },
  { t: CHOP, yaw: 0, pitch: 0.06, drop: -0.04 },
  { t: KILL, yaw: 0, pitch: -0.14, drop: 0.08, hold: 'dead' },
  { t: HOLD_END, yaw: 0, pitch: -0.11, drop: 0.06 },
  { t: LENGTH, yaw: 0, pitch: 0, drop: 0 },
];

const cues: readonly Cue[] = [
  { t: PRECUT, call: 'precut' },
  { t: CHOP, call: 'whoosh' },
  { t: KILL, call: 'cleave' },
  { t: KILL, shake: 0.52 },
  { t: KILL, kick: [-0.09, 0.02] },
  { t: KILL, fov: [6, 0.13] },
  { t: KILL, blood: 'sternum', amount: 2.2, dir: [0, 0.5, 0.85] },
];

const kill: KillSpec = {
  type: 'slash',
  region: 'chest',
  at: 'core',
  dir: [0, -0.7, -0.71],
  force: 170,
  over: 700,
  slice: SLICE,
  part: 1.8,
  hold: 0.04,
};

const _guard = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _cutOrigin = new THREE.Vector3();
const _cutFwd = new THREE.Vector3();
let _cutLocked = false;

function poseCleave(api: SceneApi, t: number): void {
  if (t >= HIDE) {
    api.katana.trail(false);
    return;
  }
  const claymore = api.bladeProp === 'claymore';
  const cam = api.ctx.render.camera;
  _camFwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
  _camFwd.y = 0;
  if (_camFwd.lengthSq() < 1e-6) _camFwd.set(0, 0, -1);
  else _camFwd.normalize();

  if (t < CHOP) {
    _cutLocked = false;
    _cutOrigin.copy(cam.position);
    _cutFwd.copy(_camFwd);
  } else if (!_cutLocked) {
    _cutLocked = true;
    _cutOrigin.copy(cam.position);
    _cutFwd.copy(_camFwd);
  }
  const blend = t <= HOLD_END ? 0 : inOut(seg(t, HOLD_END, HIDE));
  const useOrigin = _guard.copy(_cutOrigin).lerp(cam.position, blend);
  const useFwd = _a.copy(_cutFwd).lerp(_camFwd, blend).normalize();
  _camRight.set(-useFwd.z, 0, useFwd.x);

  // Pure planar vertical cleave around a stationary world pivot during CHOP..HOLD_END: edge tracks arc tangent directly (< 5 deg lead, ~0 roll).
  const topDeg = claymore ? 34 : 38;
  const lowDeg = -28;
  const r = claymore ? 0.36 : 0.38;
  let deg = topDeg;
  let dropExtra = 0;
  if (t < CHOP) {
    const u = inOut(seg(t, 0, CHOP));
    deg = THREE.MathUtils.lerp(topDeg - 6, topDeg, u);
  } else if (t < STOP) {
    const u = inQuad(seg(t, CHOP, STOP));
    deg = THREE.MathUtils.lerp(topDeg, lowDeg, u);
  } else if (t < HOLD_END) {
    const u = outQuad(seg(t, STOP, HOLD_END));
    deg = THREE.MathUtils.lerp(lowDeg, lowDeg - 4, u);
  } else {
    const u = inOut(seg(t, HOLD_END, HIDE));
    deg = THREE.MathUtils.lerp(lowDeg - 4, -44, u);
    dropExtra = -0.22 * u;
  }
  const a = THREE.MathUtils.degToRad(deg);
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  // Radial blade direction and downward tangent edge inside the single vertical world plane spanned by (useFwd, Y).
  _dir.copy(useFwd).multiplyScalar(ca);
  _dir.y = sa;
  _edge.copy(useFwd).multiplyScalar(sa);
  _edge.y = -ca;
  const ox = useOrigin.x, oy = useOrigin.y, oz = useOrigin.z;
  _guard.set(ox, oy, oz)
    .addScaledVector(_camRight, 0.11)
    .addScaledVector(useFwd, 0.13 + r * ca);
  _guard.y = oy - 0.12 + r * sa + dropExtra;
  api.katana.poseOn(_guard, _dir, _edge, 'two', TURN_TWO);
  api.katana.trail(t >= CHOP && t <= STOP + 0.04);
}

const airBladeCleave: ExecScene = {
  id: 'airBladeCleave',
  bodies: ['air'],
  air: true,
  blade: true,
  smooth: true,
  weapons: ['sword', 'greatsword'],
  length: LENGTH,
  fov: 74,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    air: { dist: 0.98, aim: 'sternum', drop: 0.04 },
  },
  cuts: [{ from: CHOP, to: STOP, tip: 0.65, noWind: true, noStop: true }],
  camera,
  left,
  right,
  props,
  victim,
  cues,
  kill,
  hooks: {
    begin(api) {
      _cutLocked = false;
      api.katana.blood(0);
    },
    frame(api, t) {
      poseCleave(api, t);
    },
    cue(api, name) {
      const claymore = api.bladeProp === 'claymore';
      api.point('core', _pt);
      if (name === 'precut') {
        api.precut([SLICE]);
      } else if (name === 'whoosh') {
        api.ctx.audio.play(claymore ? 'claymore_swing_heavy' : (api.energy ? 'katana_energy_swing' : 'katana_cleave_air'), {
          position: _pt,
          volume: 1.1,
          pitch: claymore ? 0.95 : 1.0,
        });
      } else if (name === 'cleave') {
        api.point('crown', _a);
        api.point('hips', _b);
        api.burstPlatesAlong?.(_a, _b, _dir.set(0, -1, 0));
        api.katana.blood(1);
        api.crescent(SLICE, [0, 1, 0.2], Math.PI * 0.85, claymore ? 1.15 : 0.92, api.energy ? 'finisher' : 'heavy');
        if (claymore) {
          api.ctx.audio.play('claymore_chop_bisect', { position: _pt, volume: 1.25 });
          api.ctx.audio.play('claymore_cleave_land', { position: _pt, volume: 0.95 });
        } else if (api.energy) {
          api.ctx.audio.play('katana_energy_sear', { position: _pt, volume: 1.2 });
          api.ctx.audio.play('katana_split_full', { position: _pt, volume: 1.0 });
        } else {
          api.ctx.audio.play('katana_meteor_chop', { position: _pt, volume: 1.2 });
          api.ctx.audio.play('katana_split_full', { position: _pt, volume: 1.0 });
        }
      }
    },
    end(api) {
      api.katana.trail(false);
    },
  },
};

export default airBladeCleave;
