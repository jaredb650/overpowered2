/**
 * Aerial assassination `airBladeBehead` (Katana & Claymore): ultra-quick descending diagonal decapitation (0.64 s).
 *
 *   0.00 - 0.07  Player drops in with the blade cocked high-right in a two-handed grip.
 *   0.07 - 0.22  Blazing descending diagonal slash cuts clean across his neck from upper-right to lower-left.
 *   0.19         Kill (`api.sever('head')` + `throatSpray` + crescent flash): head pops cleanly off.
 *   0.22 - 0.32  Crisp low-left follow-through.
 *   0.32 - 0.48  Hands and blade drop out of frame.
 *   0.50 / 0.64  Weapon draws back up; player is free (dash-cancellable right after 0.19).
 */
import * as THREE from 'three';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { CamKey, Cue, ExecScene, HandKey, KatanaTurn, KillSpec, PropKey, SceneApi, SlicePlane, V3, VictimKey } from '../scene';

export const SLASH = 0.08;
export const KILL = 0.20;
export const STOP = 0.24;
export const HOLD_END = 0.32;
export const HIDE = 0.48;
export const DRAW = 0.50;
export const LENGTH = 0.64;

const NECK_PLANE: SlicePlane = { at: 'throat', normal: [-0.32, 0.94, 0.10] };

const TURN_SLASH: KatanaTurn = { R: false, L: false };

const OUT_L: V3 = [-0.26, -0.62, -0.34];
const OUT_R: V3 = [0.26, -0.62, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [0.06, 0.06, -0.36] }, palm: [0.6, 0.2, -0.77], fingers: [0.2, 0.3, -0.93], pose: HANDS.hilt },
  { t: HOLD_END, at: { view: [-0.18, -0.24, -0.38] }, palm: [0.6, 0.1, -0.79], fingers: [0.2, 0.1, -0.97], pose: HANDS.hilt },
  { t: HIDE, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.20, 0.12, -0.36] }, palm: [-0.7, 0.1, -0.7], fingers: [-0.2, 0.3, -0.93], pose: HANDS.hilt },
  { t: HOLD_END, at: { view: [-0.04, -0.24, -0.40] }, palm: [-0.7, -0.1, -0.7], fingers: [-0.2, 0.1, -0.97], pose: HANDS.hilt },
  { t: HIDE, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.93], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const props: readonly PropKey[] = [
  { t: 0, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
  { t: HIDE, prop: 'katana', hand: 'R', show: false, socket: 'gripR' },
];

const victim: readonly VictimKey[] = [
  { t: 0, shape: { head: -0.16, bend: 0.04, hands: 1, x: 0.20, y: 0.16, z: 0.24, flare: 0.5, tremble: 1.5 }, rate: 26, pull: 0, lift: 0 },
  { t: SLASH, shape: { head: -0.10, bend: 0.08, hands: 1, x: 0.22, y: 0.28, z: 0.22, flare: 0.5, quake: 1.7 }, rate: 30, pull: 0.02, lift: 0 },
  { t: KILL, shape: { drop: 0.14, bend: 0.16, head: 0.06, hands: 1, x: 0.30, y: -0.22, z: 0.14, flare: 0.7 }, rate: 44, pull: 0.02, lift: -0.04, hold: true },
];

const camera: readonly CamKey[] = [
  { t: 0, yaw: -0.015, pitch: 0.01, drop: -0.02 },
  { t: SLASH, yaw: -0.02, pitch: 0.02, drop: -0.02 },
  { t: KILL, yaw: 0.02, pitch: -0.08, drop: 0.04, hold: 'dead' },
  { t: HOLD_END, yaw: 0.015, pitch: -0.06, drop: 0.03 },
  { t: LENGTH, yaw: 0, pitch: 0, drop: 0 },
];

const cues: readonly Cue[] = [
  { t: SLASH, call: 'whoosh' },
  { t: KILL, call: 'behead' },
  { t: KILL, shake: 0.45 },
  { t: KILL, kick: [-0.04, 0.08] },
  { t: KILL, fov: [5, 0.12] },
  { t: KILL, blood: 'throat', amount: 2.2, dir: [0.3, 0.6, 0.74] },
];

const kill: KillSpec = {
  type: 'slash',
  region: 'head',
  at: 'throat',
  dir: [-0.72, -0.35, -0.60],
  force: 120,
  over: 650,
};

const _guard = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _planeU = new THREE.Vector3();
const _cutOrigin = new THREE.Vector3();
const _cutFwd = new THREE.Vector3();
let _cutLocked = false;

function poseBehead(api: SceneApi, t: number): void {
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

  if (t < SLASH) {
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

  // Single stationary diagonal cut plane tilted 28 deg from upper-right to lower-left during SLASH..HOLD_END: < 5 deg roll & lead.
  const tilt = THREE.MathUtils.degToRad(28);
  _planeU.copy(_camRight).multiplyScalar(Math.cos(tilt));
  _planeU.y = Math.sin(tilt);

  const startDeg = -34;
  const endDeg = 42;
  const r = claymore ? 0.34 : 0.36;
  let deg = startDeg;
  let dropExtra = 0;
  if (t < SLASH) {
    const u = inOut(seg(t, 0, SLASH));
    deg = THREE.MathUtils.lerp(startDeg + 6, startDeg, u);
  } else if (t < STOP) {
    const u = inQuad(seg(t, SLASH, STOP));
    deg = THREE.MathUtils.lerp(startDeg, endDeg, u);
  } else if (t < HOLD_END) {
    const u = outQuad(seg(t, STOP, HOLD_END));
    deg = THREE.MathUtils.lerp(endDeg, endDeg + 5, u);
  } else {
    const u = inOut(seg(t, HOLD_END, HIDE));
    deg = THREE.MathUtils.lerp(endDeg + 5, 18, u);
    dropExtra = -0.26 * u;
  }
  const phi = THREE.MathUtils.degToRad(deg);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);
  // Radial blade direction in (useFwd, -_planeU) plane: sweeps from right-forward (-phi) across center to left-forward (+phi).
  _dir.copy(useFwd).multiplyScalar(cp).addScaledVector(_planeU, -sp).normalize();
  // Leading edge tangent in the exact same plane (d/dphi of _dir).
  _edge.copy(useFwd).multiplyScalar(-sp).addScaledVector(_planeU, -cp).normalize();
  const ox = useOrigin.x, oy = useOrigin.y, oz = useOrigin.z;
  _guard.set(ox, oy, oz)
    .addScaledVector(useFwd, 0.14 + r * cp)
    .addScaledVector(_planeU, -r * sp);
  _guard.y = oy - 0.14 - r * sp * Math.sin(tilt) + dropExtra;
  api.katana.poseOn(_guard, _dir, _edge, 'two', TURN_SLASH);
  api.katana.trail(t >= SLASH && t <= STOP + 0.04);
}

const airBladeBehead: ExecScene = {
  id: 'airBladeBehead',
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
    air: { dist: 0.94, aim: 'throat', drop: 0.04 },
  },
  cuts: [{ from: SLASH, to: STOP, tip: 0.65, noWind: true, noStop: true }],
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
      poseBehead(api, t);
    },
    cue(api, name) {
      const claymore = api.bladeProp === 'claymore';
      api.point('throat', _pt);
      if (name === 'whoosh') {
        api.ctx.audio.play(claymore ? 'claymore_swing_heavy' : (api.energy ? 'katana_energy_swing' : 'katana_cleave_air'), {
          position: _pt,
          volume: 1.1,
          pitch: claymore ? 0.96 : 1.08,
        });
      } else if (name === 'behead') {
        api.silence?.();
        api.point('shoulderR', _a);
        api.point('shoulderL', _b);
        api.burstPlatesAlong?.(_a, _b, _dir.set(-1, -0.3, 0).normalize());
        api.sever('head');
        api.throatSpray([0.3, 0.5, 0.8]);
        api.katana.blood(1);
        api.crescent(NECK_PLANE, [0.85, 0.35, 0.3], Math.PI * 0.9, claymore ? 1.05 : 0.85, api.energy ? 'finisher' : 'heavy');
        if (claymore) {
          api.ctx.audio.play('claymore_chop_bisect', { position: _pt, volume: 1.15 });
          api.ctx.audio.play('katana_behead_full', { position: _pt, volume: 1.05, pitch: 0.92 });
        } else if (api.energy) {
          api.ctx.audio.play('katana_energy_sear', { position: _pt, volume: 1.15 });
          api.ctx.audio.play('katana_behead_full', { position: _pt, volume: 1.05 });
        } else {
          api.ctx.audio.play('katana_behead_full', { position: _pt, volume: 1.2 });
        }
      }
    },
    end(api) {
      api.katana.trail(false);
    },
  },
};

export default airBladeBehead;
