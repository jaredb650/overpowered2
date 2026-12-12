/** Highland Claymore ground set. Every impact is a crossed-time cue, including the nonlethal blows. */
import * as THREE from 'three';
import { CLAYMORE_SWING_PEAK } from '../../../../weapons/melee/data';
import type { CamKey, CLAYMORE_IDS, Cue, ExecScene, KillSpec, SceneApi, VictimKey } from '../scene';
import { stroke, Swing, type Stroke } from './claymoreArc';
import stake from './claymoreStake';

const SHOW = 0.18;
const origin = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3(), velocity = new THREE.Vector3();

function impact(api: SceneApi, s: Stroke, last: boolean): void {
  const { effect, plane, sweep } = s;
  const [x, y] = sweep;
  api.point(plane.at, origin);
  api.bodyDir(sweep, velocity);
  // The slice itself stages crossed and surviving plates. Shorter blows only knock off what they pass through.
  if (effect !== 'split') {
    const width = effect === 'line' ? 0.43 : 0.16;
    from.copy(origin).addScaledVector(velocity, -width);
    to.copy(origin).addScaledVector(velocity, width);
    api.burstPlatesAlong?.(from, to, velocity);
  }
  if (effect === 'flat') return;
  api.katana.blood(last ? 1 : 0.58);
  if (effect !== 'crush') api.crescent(plane, [-x, -y, -0.2], Math.PI * 0.84, last ? 0.93 : 0.56, 'heavy');
  if (effect === 'line') api.cutLine(plane);
  if (effect === 'armL' || effect === 'armR' || effect === 'head') {
    api.sever(effect);
    velocity.multiplyScalar(effect === 'head' ? 4.3 : 3.3);
    velocity.y += 1.8;
    api.holdLimb(null, velocity);
  }
}

function soundsAndHits(strokes: readonly Stroke[], kill: KillSpec): Cue[] {
  const cues: Cue[] = [{ t: 0.095, sound: 'claymore_draw', at: 'player' }, { t: 0.21, say: 'victim' }];
  for (const [i, s] of strokes.entries()) {
    const t = s.hit;
    const last = i === strokes.length - 1;
    const [x, y] = s.sweep;
    const sound = last ? 'claymore_swing_heavy' : 'claymore_swing_light';
    const pitch = last ? 0.93 : 1.04 + 0.065 * i;
    // Leave two frames between the strongest rush of air and the impact at 60 fps.
    cues.push(
      { t: t - CLAYMORE_SWING_PEAK[sound] / pitch - 0.033, sound, at: 'player', volume: last ? 1.22 : 1.12, pitch },
      { t, sound: 'stomp_sub', at: 'player', volume: last ? 0.95 : 0.48, pitch: last ? 0.94 : 1.12 },
      { t, call: String(i) },
      { t, shake: last ? 0.44 : 0.22 },
      { t, kick: [y * (last ? 0.057 : 0.026), -x * (last ? 0.051 : 0.028)] },
      { t, fov: last ? [5, 0.14] : [2, 0.09] },
    );
    if (s.effect === 'flat') {
      cues.push({ t, sound: 'claymore_hit_armor', at: s.plane.at, pitch: 0.82, volume: 1.42 },
        { t, sound: 'kick_impact', at: s.plane.at, pitch: 0.86, volume: 0.52 },
        { t, mark: s.plane.at, type: 'melee', severity: 0.55 });
    } else {
      cues.push({ t, blood: s.plane.at, dir: [x, y + 0.32, 0.33], amount: last ? 1.65 : 0.75 },
        { t, sound: last ? 'claymore_chop_bisect' : 'claymore_flesh_hit', at: s.plane.at, pitch: last ? 0.91 : 1.02, volume: last ? 1.55 : 1.35 });
      if (last) cues.push({ t, sound: s.effect === 'crush' ? 'stomp_crunch' : 'exec_chop_break', at: s.plane.at, volume: 0.62 });
      if (s.effect === 'line') cues.push({ t, mark: 'sternum', type: 'slash', severity: 0.94, dir: s.sweep });
    }
    if (last && y < -0.65) cues.push({ t: t + 0.025, sound: 'claymore_cleave_land', volume: 1.04, pitch: 0.87 });
  }
  if (kill.hinge || kill.more) cues.push({ t: strokes[strokes.length - 1]!.hit - 0.095, call: 'prepare' });
  cues.push({ t: strokes[strokes.length - 1]!.to + 0.055, sound: 'claymore_blood_slide', at: 'player', volume: 0.92 });
  return cues.sort((a, b) => a.t - b.t);
}

interface Move {
  id: typeof CLAYMORE_IDS[number];
  strokes: Stroke[];
  length: number;
  fov: number;
  victim: VictimKey[];
  camera: CamKey[];
  finish?: Partial<KillSpec>;
  allowed?: ExecScene['allowed'];
}

function move({ id, strokes, length, camera, fov, victim, finish, allowed }: Move): ExecScene {
  const last = strokes[strokes.length - 1]!;
  const ground = last.effect === 'crush';
  const hide = length - 0.17;
  const [x, y] = last.sweep;
  const kill: KillSpec = {
    type: 'slash', region: 'chest', at: last.plane.at, dir: [x, y, -0.29], force: 205, over: 180,
    slice: last.effect === 'split' ? last.plane : undefined, ...finish,
  };
  const framing = { dist: 0.86, aim: 'head', drop: 0.22 } as const;
  const runs = new WeakMap<SceneApi, Swing>();
  return {
    id, weapons: ['greatsword'], blade: true, smooth: true, allowed,
    bodies: ground ? ['downed', 'floor'] : ['stand', 'kneel'],
    ground: ground ? { anchor: 'head' } : undefined,
    framing: ground ? { floor: framing, downed: framing } : {
      stand: { dist: 1.39, aim: 'core', drop: 0.07 }, kneel: { dist: 1.29, aim: 'core', drop: 0.32 },
    },
    length, fov, follow: 0.068, killAt: last.hit, drawAt: length - 0.15, kill,
    left: [], right: [], victim, camera,
    props: [{ t: SHOW, prop: 'claymore', hand: 'R', show: true }, { t: hide, prop: 'claymore', hand: 'R', show: false }],
    cues: soundsAndHits(strokes, kill),
    cuts: strokes.map(s => ({ from: s.from, to: s.to, flat: s.effect === 'flat', backEdge: s.backEdge })),
    turns: [...strokes.map((s, i) => ({ from: strokes[i - 1]?.to ?? SHOW, to: s.from })), { from: last.to, to: hide }],
    hooks: {
      begin(api) {
        runs.set(api, new Swing(strokes, SHOW, hide));
        api.ctx.audio.duck(0.65, last.hit + 0.14);
      },
      frame(api, t) { runs.get(api)?.frame(api, t); },
      cue(api, name) {
        if (name === 'prepare') {
          api.precut([last.plane, ...(kill.more ?? [])], { hinge: kill.hinge, reveal: kill.reveal });
          return;
        }
        const i = Number(name);
        runs.get(api)?.commit(api, i);
        impact(api, strokes[i]!, i === strokes.length - 1);
      },
      end(api) {
        runs.delete(api);
        api.katana.trail(false);
        api.katana.flight(null);
      },
    },
  };
}

// Keep the hands in the shot and let the victim's eyes follow the load. Retain the body's standing/kneeling base.
const brace = { hands: 1, x: 0.16, y: 0.32, z: 0.46, tremble: 1.4, flare: 0, head: -0.12, breath: 0.82 };
const recoil = { hands: 1, x: 0.56, y: -0.25, z: 0.17, flare: 0, bend: -0.16, head: -0.32 };
const fold = { hands: 1, x: -0.12, y: -0.36, z: 0.32, flare: 0, bend: 0.36, head: 0.21 };

// Look into the load, let the steel overtake the look and sink into the stop. A small amount of height
// tracking keeps the same composition on a brute and a kneeling trooper.
const look = (t: number, yaw: number, pitch: number, drop: number, level = 0.55): CamKey => ({ t, yaw, pitch, drop, level });
const release = (t: number): CamKey => ({ t, rise: 1, pitch: 0, yaw: 0, drop: 0, level: 0 });
const start = look(0.18, 0, 0.04, 0, 0);

const crownfall = move({
  id: 'claymoreCrownfall', length: 1.31, fov: 71,
  strokes: [stroke('split', 'core', -90, 0.555, 0.66, 0.73, 78, 43, 0.135)],
  finish: { hinge: { at: 'belly', angle: 1.16, spin: 4.6 }, reveal: true, hold: 0 },
  victim: [
    { t: 0.02, shape: { ...brace, turn: 0.32 }, rate: 12 },
    { t: 0.25, shape: { ...brace, x: -0.09, y: 0.57, z: 0.38, ay: 0.18, head: -0.39, tremble: 2 }, rate: 11 },
    { t: 0.415, shape: { ...brace, x: -0.15, y: 0.46, z: 0.34, ay: 0.12, az: -0.1, head: 0.23, bend: 0.12, tremble: 0, breath: 0 }, rate: 24 },
  ],
  camera: [start, look(0.42, -0.061, 0.15, -0.05), look(0.555, 0, 0.18, -0.07),
    look(0.66, 0, 0.07, -0.015), look(0.755, 0.015, -0.16, 0.16), look(0.94, 0, -0.09, 0.09), release(1.3)],
});

const undertow = move({
  id: 'claymoreUndertow', length: 1.15, fov: 76,
  strokes: [stroke('split', 'core', 42, 0.41, 0.495, 0.58, 59, 58)],
  finish: { force: 235 },
  victim: [
    { t: 0.02, shape: { ...brace, head: 0.31, turn: -0.48, bend: 0.22 }, rate: 12 },
    { t: 0.22, shape: { ...recoil, x: 0.42, head: 0.14, bend: -0.04, roll: -0.09 }, rate: 16 },
  ],
  camera: [start, look(0.405, 0.16, -0.12, 0.16), look(0.495, 0.072, -0.055, 0.1),
    look(0.605, -0.16, 0.16, -0.046), look(0.78, -0.1, 0.1, -0.02), release(1.14)],
});

const reaper = move({
  id: 'claymoreReaper', length: 1.44, fov: 73, allowed: f => f.armR && f.headWhole,
  strokes: [
    stroke('armL', 'shoulderL', -141, 0.38, 0.445, 0.52, 43, 53, 0.09),
    { ...stroke('head', 'throat', 3, 0.795, 0.885, 0.96, 66, 47, -0.14), backEdge: true },
  ],
  finish: { region: 'head', type: 'melee', force: 39, fling: { speed: 1.25, dir: [0.55, 0, -1], up: 0.2 } },
  victim: [
    { t: 0.04, shape: { ...brace, ax: 0.31, az: 0.26, turn: 0.32 }, rate: 18 },
    { t: 0.445, shape: { ...recoil, roll: 0.28, turn: -0.6 }, rate: 31 },
    { t: 0.525, shape: { ...fold, roll: 0.24, turn: 0.44 }, yaw: -0.3, rate: 16 },
    { t: 0.63, shape: { ...recoil, bend: 0.04, head: -0.2, roll: 0.07 }, rate: 21 },
  ],
  camera: [start, look(0.38, -0.11, 0.1, -0.02), look(0.54, 0.105, -0.04, 0.055),
    look(0.795, 0.15, 0.1, -0.115, 0.2), look(0.885, 0.063, 0.15, -0.12, 0.2),
    look(0.995, -0.18, 0.16, -0.09, 0.2), release(1.43)],
});

const score = stroke('line', 'core', -136, 0.415, 0.495, 0.565, 56, 45);
const saltire = move({
  id: 'claymoreSaltire', length: 1.51, fov: 75,
  strokes: [score, stroke('split', 'core', -43, 0.835, 0.92, 0.995, 61, 49)],
  finish: { more: [score.plane], hold: 0, part: 2.85, slide: 1.25 },
  victim: [
    { t: 0.03, shape: { ...brace, y: 0.1, turn: 0.5 }, rate: 13 },
    { t: 0.495, shape: { ...recoil, roll: 0.29, turn: -0.52 }, rate: 35 },
    { t: 0.59, shape: { ...fold, roll: 0.13 }, rate: 13 },
    { t: 0.675, shape: { ...fold, bend: 0.07, head: -0.06, x: 0.2 }, rate: 19 },
  ],
  camera: [start, look(0.415, -0.14, 0.13, -0.02), look(0.585, 0.12, -0.06, 0.048),
    look(0.835, 0.155, 0.13, -0.046), look(0.92, 0.07, 0.085, -0.01),
    look(1.025, -0.14, -0.11, 0.13), release(1.5)],
});

const breaker = move({
  id: 'claymoreBreaker', length: 1.49, fov: 72, allowed: f => f.headWhole,
  strokes: [
    stroke('flat', 'head', 5, 0.38, 0.445, 0.48, 43, 19, -0.18),
    stroke('split', 'belly', 180, 0.795, 0.9, 0.99, 76, 60),
  ],
  victim: [
    { t: 0.03, shape: { ...brace, head: 0.06, turn: -0.3 }, rate: 17 },
    { t: 0.445, shape: { ...recoil, turn: 0.83, head: -0.5, roll: -0.26 }, rate: 38 },
    { t: 0.525, shape: { ...recoil, turn: 0.68, roll: -0.27 }, yaw: 0.38, rate: 15 },
    { t: 0.64, shape: { ...brace, x: 0.32, y: -0.14, ay: -0.35, az: 0.28, turn: 0.24, roll: -0.12, bend: 0.13 }, rate: 17 },
  ],
  camera: [start, look(0.37, 0.09, 0.17, -0.09, 0.17), look(0.51, -0.105, 0.18, -0.11, 0.17),
    look(0.795, -0.17, -0.08, 0.01), look(0.9, -0.075, -0.105, 0.06),
    look(1.015, 0.18, -0.095, 0.085), release(1.48)],
});

const millwheel = move({
  id: 'claymoreMillwheel', length: 1.71, fov: 77, allowed: f => f.armR && f.armL,
  strokes: [
    stroke('armR', 'shoulderR', -32, 0.36, 0.43, 0.505, 48, 52, -0.18),
    { ...stroke('armL', 'shoulderL', 153, 0.665, 0.74, 0.815, 52, 49, 0.31), backEdge: true },
    stroke('split', 'core', -75, 1.055, 1.15, 1.22, 69, 42, 0.105),
  ],
  victim: [
    { t: 0, shape: { ...brace, x: 0.25, y: 0.19, ay: -0.35, ax: 0.1, az: -0.14, turn: -0.35 }, rate: 16 },
    { t: 0.43, shape: { ...recoil, roll: -0.25, turn: 0.58 }, rate: 32 },
    { t: 0.505, shape: { ...brace, x: 0.48, y: -0.24, turn: 0.42 }, rate: 17 },
    { t: 0.74, shape: { ...recoil, roll: 0.25, turn: -0.58 }, rate: 29 },
    { t: 0.825, shape: { ...fold, roll: 0.21 }, rate: 17 },
    { t: 0.91, shape: { ...fold, roll: 0.05, bend: 0.16, head: -0.32 }, rate: 17 },
  ],
  camera: [start, look(0.36, 0.095, 0.08, 0), look(0.525, -0.13, -0.05, 0.08),
    look(0.665, -0.15, -0.01, 0.07), look(0.84, 0.13, 0.105, -0.01), look(1.055, 0.04, 0.18, -0.07),
    look(1.15, 0, 0.075, -0.022), look(1.245, -0.03, -0.14, 0.145), release(1.7)],
});

const anvil = move({
  id: 'claymoreAnvil', length: 1.14, fov: 73, allowed: f => f.headWhole,
  strokes: [stroke('crush', 'head', -90, 0.465, 0.57, 0.595, 77, 10)],
  finish: { region: 'head', dir: [0, -1, 0], force: 80 },
  victim: [],
  camera: [start, look(0.46, -0.02, 0.15, -0.045, 0), look(0.57, 0, 0.065, 0.018, 0),
    look(0.65, 0, -0.095, 0.17, 0), look(0.77, 0.015, -0.025, 0.13, 0), release(1.13)],
});

export const claymoreScenes = [crownfall, undertow, reaper, saltire, breaker, millwheel, anvil, stake] as const;
