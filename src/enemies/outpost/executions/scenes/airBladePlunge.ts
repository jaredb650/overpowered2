/** Brace with the free hand and drive the reverse grip down with the fall. */
import * as THREE from 'three';
import { inOut, inQuad, seg } from '../../../../weapons/viewmodels/curves';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { landingCamera, landingVictim } from '../air';
import type { Cue, ExecScene, HandKey, KillSpec, PropKey, SceneApi, V3 } from '../scene';

export const POISE = 0.08;
export const KILL = 0.20;
export const HOLD_END = 0.27;
export const CLEAR = 0.36;
export const PULL_END = 0.42;
export const HIDE = 0.50;
export const DRAW = 0.52;
export const LENGTH = 0.66;

const OUT_L: V3 = [-0.26, -0.62, -0.34];
const OUT_R: V3 = [0.26, -0.62, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.27, -0.06, -0.42] }, palm: [0.5, -0.8, -0.3], fingers: [0.2, 0.2, -0.96], pose: HANDS.open },
  { t: KILL, at: { view: [-0.22, -0.08, -0.58] }, palm: [0.4, -0.2, -0.89], fingers: [0.25, 0.4, -0.88], pose: HANDS.foregrip },
  { t: PULL_END, at: { view: [-0.24, -0.18, -0.38] }, palm: [0.6, -0.5, -0.6], fingers: [0.2, 0.2, -0.96], pose: HANDS.open },
  { t: HIDE, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.08, 0.02, -0.38] }, palm: [-0.8, -0.2, -0.5], fingers: [-0.2, 0.1, -0.97], pose: HANDS.hilt },
  { t: PULL_END, at: { view: [0.16, -0.24, -0.38] }, palm: [-0.8, -0.2, -0.5], fingers: [-0.2, 0.1, -0.97], pose: HANDS.hilt },
  { t: HIDE, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.93], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const props: readonly PropKey[] = [
  { t: 0, prop: 'katana', hand: 'R', show: true, socket: 'gripRrev' },
  { t: HIDE, prop: 'katana', hand: 'R', show: false, socket: 'gripR' },
];

const victim = landingVictim(KILL);
const camera = landingCamera(KILL, LENGTH, 0);

const cues: readonly Cue[] = [
  { t: 0.04, call: 'whoosh' },
  { t: KILL, call: 'impact' },
  { t: KILL, shake: 0.22 },
  { t: KILL, kick: [-0.08, 0.015] },
  { t: KILL, fov: [5, 0.12] },
  { t: KILL, blood: 'collar', amount: 2.0, dir: [0, 0.8, 0.6] },
  { t: KILL, mark: 'sternum', severity: 1, type: 'slash', dir: [0, -0.96, -0.28], stab: { blade: 'katana', through: true } },
  { t: HOLD_END + 0.02, call: 'rip' },
  { t: CLEAR, blood: 'collar', amount: 1.3, dir: [0, 0.9, 0.4] },
];

const kill: KillSpec = {
  type: 'slash',
  region: 'chest',
  at: 'collar',
  dir: [0, -0.96, -0.28],
  force: 155,
  fling: { dir: [0.35, 0, -0.9], speed: 2.4, up: -3 },
  over: 600,
};

const _guard = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _wDir = new THREE.Vector3(0, -1, 0);
// The reverse grip starts beside the right cheek. Drive the point down the centre of
// the view, bury it with the falling body, then peel the wrist out to the right.
function posePlunge(api: SceneApi, t: number): void {
  if (t >= HIDE) {
    api.katana.clip(null);
    api.katana.trail(false);
    return;
  }
  const push = inQuad(seg(t, POISE, KILL));
  const pull = inOut(seg(t, HOLD_END, PULL_END));
  const exit = inOut(seg(t, PULL_END, HIDE));
  const reach = 0.22 * push - 0.18 * pull;
  _dir.set(-0.74, -0.19, -0.65).normalize();
  _guard.set(0.37 + 0.04 * pull, 0.095 - 0.71 * exit, -0.40).addScaledVector(_dir, reach);
  _edge.set(0.91, -0.15, -0.36).normalize();
  api.katana.pose(_guard, _dir, _edge, 'reverse');
  api.katana.trail(t >= POISE && t <= KILL);
  api.katana.clip(t >= KILL - 0.035 && t < CLEAR ? 0.23 + 0.52 * inOut(seg(t, HOLD_END, CLEAR)) : null);
}

const airBladePlunge: ExecScene = {
  id: 'airBladePlunge',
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
  cuts: [{ from: POISE, to: KILL, thrust: true, tip: 0.25, noWind: true, noStop: true }],
  camera,
  left,
  right,
  props,
  victim,
  cues,
  kill,
  hooks: {
    begin(api) {
      api.katana.clip(null);
      api.katana.blood(0);
    },
    frame(api, t) {
      posePlunge(api, t);
    },
    cue(api, name) {
      const claymore = api.bladeProp === 'claymore';
      api.point('collar', _pt);
      if (name === 'whoosh') {
        api.ctx.audio.play(claymore ? 'claymore_swing_heavy' : 'katana_cleave_air', { position: _pt, volume: 0.95, pitch: 1.05 });
      } else if (name === 'impact') {
        api.burstStabPlates?.(_pt, _wDir);
        api.katana.blood(1);
        if (claymore) {
          api.ctx.audio.play('claymore_thrust', { position: _pt, volume: 1.15 });
          api.ctx.audio.play('claymore_flesh_hit', { position: _pt, volume: 1.05 });
        } else if (api.energy) {
          api.ctx.audio.play('katana_energy_sear', { position: _pt, volume: 1.15 });
          api.ctx.audio.play('katana_stab_hit', { position: _pt, volume: 0.9 });
        } else {
          api.ctx.audio.play('katana_stab_hit', { position: _pt, volume: 1.2 });
        }
      } else if (name === 'rip') {
        api.ctx.audio.play(claymore ? 'claymore_flesh_hit' : 'katana_stab_rip', { position: _pt, volume: 0.95, pitch: claymore ? 1.15 : 1.05 });
      }
    },
    end(api) {
      api.katana.clip(null);
      api.katana.trail(false);
    },
  },
};

export default airBladePlunge;
