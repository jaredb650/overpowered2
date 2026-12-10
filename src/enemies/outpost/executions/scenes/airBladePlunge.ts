/**
 * Aerial assassination `airBladePlunge` (Katana & Claymore): ultra-quick drop-in collarbone plunge (0.66 s).
 *
 *   0.00 - 0.08  Blade enters vertically in two-handed reverse-pommel grip (`reversePommel`) poised over his collar.
 *   0.08 - 0.20  Straight downward plunge buries the blade through collarbone/sternum (blade clipped at entry depth).
 *   0.20         Kill (`slash` to chest): plates burst, arterial blood spray, blade coated in blood.
 *   0.20 - 0.28  Brief heavy sink hold.
 *   0.28 - 0.42  Fast axial rip-out (unclipped as tip clears chest).
 *   0.42 - 0.50  Hands and blade whip down below screen.
 *   0.52 / 0.66  Weapon draws back up; player is free (dash-cancellable right after 0.20).
 */
import * as THREE from 'three';
import { inOut, inQuad, seg } from '../../../../weapons/viewmodels/curves';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { CamKey, Cue, ExecScene, HandKey, KillSpec, PropKey, SceneApi, V3, VictimKey } from '../scene';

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
  { t: 0, at: { view: [-0.08, 0.12, -0.36] }, palm: [0.5, -0.8, -0.3], fingers: [0.2, 0.2, -0.96], pose: HANDS.open },
  { t: PULL_END, at: { view: [-0.14, -0.18, -0.38] }, palm: [0.6, -0.5, -0.6], fingers: [0.2, 0.2, -0.96], pose: HANDS.open },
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

const victim: readonly VictimKey[] = [
  { t: 0, shape: { head: -0.16, bend: 0.05, hands: 1, x: 0.20, y: 0.16, z: 0.22, flare: 0.4, tremble: 1.4 }, rate: 26, pull: 0, lift: 0 },
  { t: POISE, shape: { head: -0.12, bend: 0.08, hands: 1, x: 0.22, y: 0.24, z: 0.20, flare: 0.5, quake: 1.5 }, rate: 30, pull: 0.02, lift: 0 },
  { t: KILL, shape: { kneel: 0.85, drop: 0.26, bend: 0.34, head: 0.26, hands: 1, x: 0.32, y: -0.28, z: 0.14, flare: 0.7, quake: 2.2 }, rate: 46, pull: 0.02, lift: -0.10, hold: true },
];

const camera: readonly CamKey[] = [
  { t: 0, yaw: 0, pitch: -0.04, drop: -0.02 },
  { t: POISE, yaw: 0, pitch: -0.06, drop: -0.02 },
  { t: KILL, yaw: 0, pitch: -0.14, drop: 0.08, hold: 'dead' },
  { t: HOLD_END, yaw: 0, pitch: -0.12, drop: 0.07 },
  { t: PULL_END, yaw: 0.02, pitch: -0.06, drop: 0.03 },
  { t: LENGTH, yaw: 0, pitch: 0, drop: 0 },
];

const cues: readonly Cue[] = [
  { t: 0.04, call: 'whoosh' },
  { t: KILL, call: 'impact' },
  { t: KILL, shake: 0.48 },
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
  over: 600,
};

const _guard = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _wDir = new THREE.Vector3(0, -1, 0);
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();

function posePlunge(api: SceneApi, t: number): void {
  if (t >= HIDE) {
    api.katana.clip(null);
    api.katana.trail(false);
    return;
  }
  const claymore = api.bladeProp === 'claymore';
  const cam = api.ctx.render.camera;
  _camFwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
  _camFwd.y = 0;
  if (_camFwd.lengthSq() < 1e-6) _camFwd.set(0, 0, -1);
  else _camFwd.normalize();
  _camRight.set(-_camFwd.z, 0, _camFwd.x);

  // World-vertical plunge anchored in front of the eye: straight down along world -Y gives ~0 deg point lead and keeps both sleeves off-screen.
  const topOff = claymore ? -0.12 : -0.01;
  const buriedOff = claymore ? -0.35 : -0.29;
  const pullOff = claymore ? -0.13 : -0.05;
  const fwdDist = claymore ? 0.38 : 0.42;
  let yOff = topOff;
  let rightOff = 0.04;
  let clip: number | null = null;
  if (t < POISE) {
    const u = inOut(seg(t, 0, POISE));
    yOff = THREE.MathUtils.lerp(topOff - 0.04, topOff, u);
  } else if (t < KILL) {
    const u = inQuad(seg(t, POISE, KILL));
    yOff = THREE.MathUtils.lerp(topOff, buriedOff, u);
    if (u > 0.4) clip = THREE.MathUtils.lerp(0.62, 0.16, (u - 0.4) / 0.6);
  } else if (t < HOLD_END) {
    yOff = buriedOff - 0.015 * Math.sin(seg(t, KILL, HOLD_END) * Math.PI);
    clip = 0.16;
  } else if (t < PULL_END) {
    const u = inOut(seg(t, HOLD_END, PULL_END));
    yOff = THREE.MathUtils.lerp(buriedOff, pullOff, u);
    rightOff = THREE.MathUtils.lerp(0.04, 0.07, u);
    clip = t < CLEAR ? THREE.MathUtils.lerp(0.16, 0.65, seg(t, HOLD_END, CLEAR)) : null;
  } else {
    const u = inOut(seg(t, PULL_END, HIDE));
    yOff = THREE.MathUtils.lerp(pullOff, -0.46, u);
    rightOff = THREE.MathUtils.lerp(0.07, 0.16, u);
    clip = null;
  }
  _guard.copy(cam.position).addScaledVector(_camFwd, fwdDist).addScaledVector(_camRight, rightOff);
  _guard.y = cam.position.y + yOff;
  _dir.set(0, -1, 0);
  // Edge faces right-and-away (~80 deg clockwise from forward): keeps both reverse-pommel wrists well under 25 deg.
  _edge.copy(_camRight).multiplyScalar(0.95).addScaledVector(_camFwd, 0.30).normalize();
  const grip = t < PULL_END ? 'reversePommel' : 'reverse';
  api.katana.poseOn(_guard, _dir, _edge, grip);
  api.katana.clip(clip);
  api.katana.trail(t >= POISE && t <= KILL + 0.04);
}

const airBladePlunge: ExecScene = {
  id: 'airBladePlunge',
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
    air: { dist: 0.64, aim: 'collar', drop: 0.04 },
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
