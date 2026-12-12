/** A two-handed overhead cut. The follow-through continues between the falling halves. */
import * as THREE from 'three';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { landingCamera, landingCut, landingVictim } from '../air';
import type { Cue, ExecScene, HandKey, KatanaTurn, KillSpec, PropKey, SlicePlane, V3 } from '../scene';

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

const victim = landingVictim(KILL);
const camera = landingCamera(KILL, LENGTH, 0);

const cues: readonly Cue[] = [
  { t: PRECUT, call: 'precut' },
  { t: CHOP, call: 'whoosh' },
  { t: KILL, call: 'cleave' },
  { t: KILL, shake: 0.22 },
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

const _dir = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

const airBladeCleave: ExecScene = {
  id: 'airBladeCleave',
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
      api.katana.blood(0);
    },
    frame(api, t) {
      landingCut(api, t, CHOP, STOP, HOLD_END, HIDE, TURN_TWO, 'vertical');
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
