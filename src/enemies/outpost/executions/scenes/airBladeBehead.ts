/** Sweep diagonally across the neck and let the body fall away to the left. */
import * as THREE from 'three';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { landingCamera, landingCut, landingVictim } from '../air';
import type { Cue, ExecScene, HandKey, KatanaTurn, KillSpec, PropKey, SlicePlane, V3 } from '../scene';

export const SLASH = 0.08;
export const KILL = 0.20;
export const STOP = 0.24;
export const HOLD_END = 0.32;
export const HIDE = 0.48;
export const DRAW = 0.50;
export const LENGTH = 0.64;

const NECK_PLANE: SlicePlane = { at: 'throat', normal: [-0.32, 0.94, 0.10] };

const TURN_SLASH: KatanaTurn = { R: false };

const OUT_L: V3 = [-0.26, -0.62, -0.34];
const OUT_R: V3 = [0.26, -0.62, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.28, -0.04, -0.42] }, palm: [0.80, 0.12, -0.58], fingers: [0.15, 0.2, -0.97], pose: HANDS.open },
  { t: SLASH, at: { view: [-0.20, -0.04, -0.55] }, palm: [0.80, 0.16, -0.58], fingers: [0.20, 0.18, -0.96], pose: HANDS.foregrip },
  { t: KILL, at: { view: [-0.28, -0.22, -0.48] }, palm: [0.76, -0.20, -0.62], fingers: [0.23, 0.05, -0.97], pose: HANDS.open },
  { t: HOLD_END, at: { view: [-0.35, -0.43, -0.37] }, palm: [0.66, -0.11, -0.74], fingers: [0.16, 0.25, -0.95], pose: HANDS.open },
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

const victim = landingVictim(KILL);
const camera = landingCamera(KILL, LENGTH, 0);

const cues: readonly Cue[] = [
  { t: SLASH, call: 'whoosh' },
  { t: KILL, call: 'behead' },
  { t: KILL, shake: 0.22 },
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
  fling: { dir: [-0.8, 0, -0.6], speed: 3.4, up: -3 },
  over: 650,
};

const _dir = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

const airBladeBehead: ExecScene = {
  id: 'airBladeBehead',
  bodies: ['air'],
  air: true,
  blade: true,
  smooth: true,
  weapons: ['sword', 'greatsword'],
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    air: { dist: 0.2, aim: 'head', drop: 0 },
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
      api.katana.blood(0);
    },
    frame(api, t) {
      landingCut(api, t, SLASH, STOP, HOLD_END, HIDE, TURN_SLASH, 'diagonal');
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
