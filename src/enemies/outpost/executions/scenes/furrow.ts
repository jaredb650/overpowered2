/** The Furrow's F pool. Crossed-time cues own the hits, even if a whole beat falls between draws. */
import { Vector3 } from 'three';
import { HumanoidBone } from '../../../../characters/rig';
import { victimPoint } from '../scene';
import type { CamKey, Cue, ExecScene, FURROW_IDS, KillSpec, SceneApi, VictimKey } from '../scene';
import { cut, drive, FurrowMotion, KICK_CLEAR, SHOW, TURN_START, TURN_STOP, type Drive, type Stroke } from './furrowMotion';

const point = new Vector3(), velocity = new Vector3();
function impact(api: SceneApi, s: Stroke, last: boolean): void {
  const ground = api.body === 'downed' || api.body === 'floor';
  if (ground) api.topOf(s.at, point);
  else api.point(s.at, point);
  if (s.kind === 'drive') {
    velocity.subVectors(point, api.ctx.render.camera.position).normalize();
    api.burstStabPlates?.(point, velocity);
  } else if (ground) {
    api.ctx.gore.shedShotGear?.(api.char, velocity.set(-1, 0.6, 0));
    api.ctx.gore.kneeBurstHead?.(api.char, velocity.set(0, -1, 0));
  } else {
    const [x, y] = s.sweep;
    if (!last) api.cutLine(s.plane);
    api.crescent(s.plane, [-x, -y, -0.18], Math.PI * 0.83, last ? 0.82 : 0.52, 'heavy');
  }
  api.ctx.viewmodel.spatter?.(point, last ? 0.48 : 0.24, true);
}

function gutBurst(api: SceneApi): void {
  const { char, ctx } = api;
  const span = 0.15 * char.rig.height / 1.85;
  const from = victimPoint(char, 'belly', [-span, -0.012, 0], new Vector3());
  const to = victimPoint(char, 'belly', [span, 0.012, 0], new Vector3());
  const out = new Vector3(0.32, -0.34, 1).transformDirection(char.bones[HumanoidBone.spine]!.matrixWorld);
  ctx.gore.tearOpen?.(char, from, to, {
    amount: 0, type: 'bullet', point: api.point('belly', new Vector3()), dir: out, force: 24,
    bone: HumanoidBone.spine, region: 'abdomen', source: 'execute_furrowLift',
  });
}

/** The second beat is a scripted execution. It cannot spend ammo or hit a bystander. */
function release(api: SceneApi, motion: FurrowMotion, s: Drive): void {
  motion.release(api, point, velocity);
  if (s.release === 'kick') return;
  const { ctx } = api;
  ctx.fx.muzzleFlash(point, velocity, 'rifle');
  ctx.render.lights?.flash(point, 0xffba62, 13, 5, 0.08);
  ctx.fx.smoke(point, 0xb7a99a, 0.135, 0.19);
  if (s.release === 'twist') {
    ctx.gore.shedShotGear?.(api.char, velocity);
    ctx.gore.kneeBurstHead?.(api.char, velocity);
  } else if (s.release === 'shot') gutBurst(api);
  ctx.viewmodel.spatter?.(point, s.release === 'twist' ? 0.76 : 0.44, true);
}

function releaseCues(s: Drive, cues: Cue[]): void {
  const t = s.pull, kick = s.release === 'kick';
  if (kick) {
    cues.push({ t: t - 0.23, sound: 'gear_rustle', at: 'player' },
      { t: t - 0.135, sound: 'kick_swing', at: 'player', volume: 1.35, pitch: 0.89 },
      { t, sound: 'kick_impact', at: 'belly', pitch: 0.84, volume: 1.28 },
      { t: t + KICK_CLEAR, sound: 'blood_spray_jet', at: 'sternum', pitch: 0.91, volume: 1.2 },
      { t: t + 0.32, sound: 'player_footstep', at: 'player', pitch: 0.87 });
  } else {
    if (s.release === 'twist') {
      // The recording peaks 80 ms in, through the fastest part of the roll. The report cuts the whole stack.
      const roll = { at: 'head', cutAt: t } as const;
      cues.push({ ...roll, t: t + TURN_START, sound: 'exec_corkscrew_crack' },
        { ...roll, t: t + TURN_START, sound: 'katana_exec_stab_twist', pitch: 0.93 },
        { ...roll, t: t + TURN_START + 0.049, sound: 'bone_crack', pitch: 1.12, volume: 0.85 },
        { ...roll, t: t + TURN_STOP - 0.026, sound: 'exec_neck_snap', pitch: 0.87, volume: 1.35 },
        { t: t + TURN_STOP, kick: [0.012, 0.018] }, { t: t + TURN_STOP, shake: 0.16 },
        { t: t + TURN_STOP, blood: 'head', dir: [-0.5, 0.47, 0.16], amount: 0.6 },
        { t: t + 0.014, sound: 'head_burst', at: 'head', volume: 1.15 });
    } else {
      cues.push({ t: t + 0.025, sound: 'flesh_tear', at: 'belly', volume: 1.23, pitch: 0.8 });
    }
    cues.push({ t, sound: 'furrow_shot', at: 'player', pitch: 0.95, volume: 1.25 });
  }
  cues.push({ t, call: 'release' },
    { t, sound: 'stomp_sub', at: 'player', volume: 1, pitch: 0.84 },
    { t, kick: [kick ? -0.075 : -0.111, kick ? -0.039 : 0.018] },
    { t, shake: kick ? 0.41 : 0.48 }, { t, fov: [kick ? 5 : 6, 0.165] },
    { t, blood: s.at, dir: [0, 0.56, -0.7], amount: kick ? 0.85 : 1.65 });
  if (s.release !== 'twist') cues.push({ t: t + 0.024, sound: 'exec_chop_break', at: s.at, volume: kick ? 0.98 : 0.65 });
}

function openThroat(api: SceneApi): void {
  const { ctx } = api;
  const spray = [-0.72, -0.18, 0.67] as const;
  api.point('throat', point);
  api.bodyDir(spray, velocity).normalize();
  // Use the katana's surface gash and neck-local pulse. The pulse follows the ragdoll after handoff.
  ctx.gore.wound(api.char, {
    amount: 60, type: 'slash', source: 'sword', region: 'chest', bone: HumanoidBone.neck,
    point: point.clone(), dir: velocity.clone(), force: 0, from: ctx.player.eye.clone(),
    slicePlaneNormal: api.bodyDir([0.1, 1, 0], new Vector3()).normalize(),
  }, 1);
  api.throatSpray(spray, { pulse: true });
  ctx.fx.bloodJet(point, velocity, 0.6);
}

function stockCues(t: number, cues: Cue[]): void {
  cues.push(
    { t: t - 0.46, sound: 'gear_rustle', at: 'player', pitch: 0.85 },
    { t: t - 0.155, sound: 'kick_swing', at: 'player', pitch: 0.93, volume: 1.3 },
    { t, call: 'stock' }, { t, sound: 'kick_impact', at: 'head', volume: 1.32, pitch: 0.77 },
    { t, sound: 'stomp_sub', at: 'player', volume: 1.25, pitch: 0.85 },
    { t, sound: 'bone_crack', at: 'head', volume: 1.15, pitch: 0.82 },
    { t: t + 0.015, sound: 'stomp_crunch', at: 'head', volume: 1.34, pitch: 1.08 },
    { t, blood: 'head', dir: [-0.85, 0.65, -0.25], amount: 1.35 },
    { t, kick: [-0.082, 0.094] }, { t, shake: 0.46 }, { t, fov: [5, 0.15] },
  );
}

function cuesFor(beats: readonly Stroke[], ground: boolean, stockAt?: number): Cue[] {
  const cues: Cue[] = [{ t: 0.11, sound: 'furrow_bayonet_ready', at: 'player', pitch: 0.91 }];
  if (!ground) cues.push({ t: 0.18, say: 'victim' });
  for (const [i, s] of beats.entries()) {
    const t = s.hit, last = !stockAt && i === beats.length - 1 && !(s.kind === 'drive' && s.release);
    const [x, y] = s.kind === 'cut' ? s.sweep : [0.24, -0.55];
    const pitch = last ? 0.88 : 1.1 + i * 0.065;
    cues.push(
      { t: s.from - 0.025, sound: s.kind === 'drive' ? 'furrow_bayonet_stab' : 'katana_swing_light', at: 'player', pitch, volume: 1.2 },
      { t, call: String(i) },
      { t, sound: s.kind === 'drive' ? 'exec_knife_stab' : 'claymore_flesh_hit', at: s.at, volume: 1.4, pitch },
      { t, sound: 'stomp_sub', at: 'player', volume: last ? 0.94 : 0.43, pitch },
      { t, blood: s.at, dir: [x, y + 0.8, 0.34], amount: last ? 1.42 : 0.67 },
      { t, shake: last ? 0.38 : 0.19 }, { t, fov: last ? [4, 0.14] : [2, 0.085] },
      { t, kick: [y * (last ? 0.064 : 0.045), -x * (last ? 0.056 : 0.032)] },
    );
    if (s.kind === 'drive') {
      const rip = s.pull + (s.clear - s.pull) * (0.5 - Math.sin(Math.asin(1 - 2 * s.depth / (s.depth + 0.19)) / 3));
      cues.push(
        { t, mark: s.at, type: 'slash', severity: 1, dir: ground ? [0, -1, 0] : [0, 0, -1], stab: { blade: 'knife', through: true, withdrawAt: s.release ? undefined : rip } },
        { t: s.to, sound: 'ragdoll_armor_thud', at: s.at, pitch, volume: 0.82 },
      );
      if (s.release) {
        releaseCues(s, cues);
        continue;
      }
      if (s.at === 'throat') {
        cues.push({ t: s.pull, call: 'throat' }, { t: s.pull, sound: 'katana_throat', at: 'throat', volume: 1.24 },
          { t: rip, sound: 'blood_spritz', at: 'throat' }, { t: rip, kick: [-0.024, 0.066] },
          { t: rip + 0.08, sound: 'exec_takedown_gurgle', at: 'throat', volume: 1.15 });
      }
      if (stockAt) cues.push({ t: rip, kick: [0.062, -0.043] },
        { t: rip, sound: 'flesh_tear', at: 'head', pitch: 0.85 });
      cues.push(
        { t: s.pull - 0.018, sound: 'katana_stab_rip', at: s.at, pitch, volume: last ? 1.02 : 0.74 },
        { t: rip, blood: s.at, dir: [s.offset, 0.8, 0.45], amount: last ? 1.28 : 0.66 },
        { t: rip, shake: last ? 0.18 : 0.09 },
      );
    } else if (!last) cues.push({ t, mark: s.at, type: 'slash', severity: 0.78, dir: s.sweep });
    if (last) cues.push({ t: t + 0.012, sound: ground ? 'stomp_crunch' : 'exec_chop_break', at: s.at, volume: 0.68 });
  }
  if (stockAt) stockCues(stockAt, cues);
  return cues.sort((a, b) => a.t - b.t);
}

interface Move {
  id: typeof FURROW_IDS[number];
  length: number;
  beats: Stroke[];
  camera: CamKey[];
  victim?: VictimKey[];
  finish?: Partial<KillSpec>;
  stockAt?: number;
  kneelDist?: number;
  ground?: boolean;
}

function move({ id, length, beats, camera, victim = [], finish, stockAt, kneelDist = 1.085, ground = false }: Move): ExecScene {
  const last = beats[beats.length - 1]!;
  const staged = last.kind === 'drive' && last.release;
  const killAt = stockAt ?? (staged ? last.pull : last.hit);
  const low = { dist: 0.88, drop: 0.21, aim: last.at };
  const hide = length - 0.17;
  const runs = new WeakMap<SceneApi, FurrowMotion>();
  const head = last.at === 'head' || last.at === 'throat';
  return {
    id, weapons: ['furrow'], allowed: f => !!f.bayonet && (!head || f.headWhole),
    bodies: ground ? ['floor', 'downed'] : ['stand', 'kneel'], blade: true, smooth: true,
    ground: ground ? { anchor: last.at } : undefined,
    framing: ground ? { floor: low, downed: low } : {
      stand: { dist: 1.24, drop: 0.055, aim: 'core' }, kneel: { dist: kneelDist, drop: 0.34, aim: 'core' },
    },
    length, fov: 73, follow: 0.068, drawAt: length - 0.15, killAt,
    ragdollAt: last.kind === 'drive' && !ground && !staged && !stockAt ? last.pull + 0.075 : undefined,
    kill: {
      at: last.at, type: 'slash', region: head ? 'head' : 'chest', force: ground ? 6 : 145, over: 110,
      dir: ground ? [0, -1, 0] : last.kind === 'drive' ? [0, 0.22, -1] : last.sweep,
      slice: last.kind === 'cut' && !ground ? last.plane : undefined, ...finish,
    },
    left: [], right: [], victim,
    camera: [{ t: SHOW }, ...camera, { t: length - 0.015, rise: 1 }],
    props: [{ t: SHOW, prop: 'furrow', hand: 'R', show: true }, { t: hide, prop: 'furrow', hand: 'R', show: false }],
    cuts: beats.map(s => ({ from: s.from, to: s.to, thrust: s.kind === 'drive', tip: s.kind === 'drive' ? 0.29 : 1 })),
    turns: [...beats.map((s, i) => ({ from: beats[i - 1]?.to ?? SHOW, to: s.from })), { from: last.to, to: hide }],
    cues: cuesFor(beats, ground, stockAt),
    hooks: {
      begin(api) {
        runs.set(api, new FurrowMotion(api, beats, hide, stockAt));
        api.ctx.audio.duck(0.61, killAt + 0.13);
      },
      frame(api, t) { runs.get(api)?.frame(api, t); },
      cue(api, name) {
        if (name === 'release' && last.kind === 'drive') release(api, runs.get(api)!, last);
        else if (name === 'throat') openThroat(api);
        else if (name === 'stock') {
          runs.get(api)!.stock?.lock(api);
          api.bodyDir([-0.68, 0.43, -0.595], velocity).normalize();
          api.ctx.gore.shedShotGear?.(api.char, velocity);
          api.ctx.gore.dentFace?.(api.char, velocity);
          api.point('head', point);
          api.ctx.fx.bloodPuff?.(point, velocity, 1, 0.75, 'headshot');
          api.ctx.viewmodel.spatter?.(point, 0.58, true);
        } else impact(api, beats[Number(name)]!, !stockAt && !staged && Number(name) === beats.length - 1);
      },
      end(api) {
        runs.get(api)?.end(api);
        runs.delete(api);
      },
    },
  };
}

const look = (t: number, yaw: number, pitch: number, drop: number): CamKey => ({ t, yaw, pitch, drop });
const brace = { hands: 1, x: -0.09, y: -0.04, z: 0.54, ay: 0.19, az: -0.09, flare: 0.62, head: -0.12, breath: 0.76, tremble: 1.3 };
const fold = { hands: 1, flare: 0, x: -0.13, y: -0.31, z: 0.37, bend: 0.36, head: 0.29 };
const recoil = { hands: 1, flare: 0, x: 0.54, y: -0.18, z: 0.22, bend: -0.19, head: -0.37 };

export const furrowScenes = [
  move({
    id: 'furrowRam', length: 1.595, beats: [drive('sternum', 0.53, 0.28, -0.24, 0.3325, 0.26, 'kick')],
    finish: { at: 'belly', type: 'melee', dir: [0.055, 0.16, -1], force: 168,
      fling: { dir: [0.075, 0, -1], speed: 8.2, up: 2.75, spin: [-4.8, 0.5, -1.05] } },
    victim: [
      { t: 0.025, shape: { ...brace, turn: 0.31 }, rate: 14 },
      { t: 0.32, shape: { ...brace, head: 0.16, x: -0.05, tremble: 0 }, rate: 16 },
      { t: 0.53, shape: { ...recoil, roll: -0.15 }, rate: 29 },
      { t: 0.645, shape: { ...fold, bend: 0.24, turn: 0.19 }, rate: 17, pull: 0.045 },
      { t: 0.82, shape: { ...fold, bend: 0.125, head: 0.17, ay: 0.21 }, rate: 13, pull: 0.085 },
    ],
    camera: [look(0.36, -0.105, -0.09, 0.08), look(0.51, -0.025, 0.035, 0.01),
      look(0.635, 0.02, -0.032, 0.09), look(0.826, 0.104, -0.179, 0.105),
      look(0.95, 0.045, -0.124, 0.06), look(1.065, -0.046, 0.058, 0.015), look(1.255, -0.03, 0.018, 0.076)],
  }),
  move({
    id: 'furrowSwitchback', length: 2.1, kneelDist: 1.18,
    beats: [cut('core', 0.435, -154, 31, 31), drive('throat', 0.955, -0.29, -0.145, 0.1375, 0.18)],
    finish: { type: 'slash', region: 'chest', dir: [-0.45, -0.25, -1], force: 21,
      seize: { kind: 'headshot', side: 1, skipTonic: true, intensity: 0.96 } },
    victim: [
      { t: 0.04, shape: { ...brace, turn: -0.21 }, rate: 17 },
      { t: 0.435, shape: { ...fold, turn: 0.74, roll: 0.37, ax: 0.22 }, rate: 23 },
      { t: 0.62, shape: { ...brace, head: -0.24, y: 0.04, turn: 0.14, tremble: 0 }, rate: 26 },
      { t: 0.955, shape: { ...recoil, head: -0.47, turn: -0.21, ay: 0.38 }, rate: 29 },
      { t: 1.075, shape: { ...brace, x: -0.19, head: -0.38, y: 0.24, roll: 0.22, bend: -0.22 }, rate: 22 },
    ],
    camera: [look(0.315, -0.105, 0.1, 0.032), look(0.535, 0.14, -0.095, 0.08),
      look(0.79, 0.108, 0.075, 0.12), look(0.965, -0.035, 0.2, 0.035),
      look(1.15, -0.055, 0.225, 0.03), look(1.31, 0.113, 0.125, 0.045),
      look(1.674, 0.025, -0.32, 0.15), look(1.827, 0.012, -0.412, 0.14)],
  }),
  move({
    id: 'furrowReap', length: 2.01, kneelDist: 1.235,
    beats: [drive('head', 0.48, 0.31, -0.245, 0.1525, 0.18)], stockAt: 1.34,
    finish: { type: 'melee', dir: [-0.64, 0.51, -0.58], force: 158,
      fling: { dir: [-0.52, 0, -1], speed: 2.45, up: 0.54, spin: [-3.65, -1.1, 2.35] } },
    victim: [
      { t: 0.035, shape: { ...brace, turn: 0.14, tremble: 0 }, rate: 21 },
      { t: 0.48, shape: { ...recoil, head: -0.48, roll: -0.17, ay: -0.2 }, rate: 28 },
      { t: 0.615, shape: { ...brace, head: -0.31, x: 0.27, y: 0.15 }, rate: 15 },
      { t: 0.715, shape: { ...fold, head: 0.18, bend: 0.47, x: 0.41, roll: 0.15 }, pull: 0.17, rate: 15 },
      { t: 0.935, shape: { ...fold, bend: 0.72, turn: 0.11, x: 0.38, y: -0.58 }, pull: 0.245, lift: -0.09, rate: 9 },
      { t: 1.145, shape: { ...fold, bend: 0.77, head: -0.09, x: 0.28, y: -0.55 }, pull: 0.27, lift: -0.14, rate: 9 },
    ],
    camera: [look(0.335, -0.14, 0.075, 0.136), look(0.48, -0.023, 0.265, 0.036),
      look(0.605, 0.012, 0.3, 0.024), look(0.802, -0.126, 0.18, 0.099),
      look(1.075, -0.161, 0.042, 0.055), look(1.22, -0.139, 0.01, 0.127),
      look(1.34, 0.036, 0.169, 0.051), look(1.46, 0.18, 0.28, 0.015), look(1.705, 0.112, 0.07, 0.069)],
  }),
  move({
    id: 'furrowLift', length: 1.8, beats: [drive('belly', 0.535, 0.195, -0.43, 0.48, 0.24, 'shot')],
    finish: { type: 'bullet', region: 'abdomen', dir: [-0.18, 0.39, -1], force: 195,
      fling: { dir: [-0.25, 0, -1], speed: 7.1, up: 4.2, spin: [-6.8, 0.92, 1.65] } },
    victim: [
      { t: 0.05, shape: { ...brace, head: 0.25 }, rate: 13 },
      { t: 0.535, shape: fold, rate: 25, hold: true },
      { t: 0.675, shape: { ...fold, roll: 0.16, turn: 0.27 }, rate: 15, lift: 0.025 },
      { t: 0.93, shape: { ...recoil, y: 0.15, x: 0.41, ay: 0.25 }, lift: 0.39, rate: 16 },
      { t: 1.0, shape: { ...recoil, roll: 0.21, turn: 0.24 }, lift: 0.375, rate: 21 },
    ],
    camera: [look(0.42, -0.064, -0.17, 0.145), look(0.65, -0.034, -0.18, 0.21),
      look(0.965, 0.042, 0.04, -0.035), look(1.102, 0.028, 0.036, -0.027),
      look(1.178, 0.068, 0.168, 0.056), look(1.44, 0.044, 0.082, 0.04)],
  }),
  move({
    id: 'furrowCrosscut', length: 1.735,
    beats: [{ ...cut('core', 0.485, -35, 38, 35), to: 0.605 }, cut('core', 1.125, -145, 46, 44)],
    finish: { hold: 0.06, slide: 2.75, part: 2.3 },
    victim: [
      { t: 0.035, shape: { ...brace, roll: 0.14 }, rate: 14 },
      { t: 0.485, shape: { ...recoil, turn: -0.59, roll: -0.38 }, rate: 26 },
      { t: 0.7, shape: { ...brace, y: -0.15, turn: -0.19, bend: 0.16 }, rate: 12 },
    ],
    camera: [look(0.345, 0.12, 0.125, 0.01), look(0.63, -0.15, -0.165, 0.095),
      look(0.779, -0.209, -0.115, 0.097), look(0.995, -0.162, 0.157, -0.025),
      look(1.224, 0.14, -0.125, 0.12), look(1.425, 0.105, -0.09, 0.105)],
  }),
  move({
    id: 'furrowTriple', length: 2.1,
    beats: [drive('sternum', 0.405, 0.22, -0.12, 0.03, 0.15), cut('core', 0.88, -148, 34, 36),
      drive('core', 1.36, 0.23, -0.29, 0.14, 0.192)],
    victim: [
      { t: 0.015, shape: brace, rate: 16 },
      { t: 0.405, shape: { ...recoil, ay: -0.31 }, rate: 27 },
      { t: 0.63, shape: { ...brace, y: 0.03, turn: -0.35 }, rate: 15 },
      { t: 0.88, shape: { ...fold, roll: 0.33, turn: 0.62 }, rate: 24 },
      { t: 1.08, shape: { ...fold, turn: 0.16, head: 0.07 }, rate: 14 },
      { t: 1.36, shape: { ...recoil, x: 0.75, roll: -0.27 }, rate: 26 },
    ],
    camera: [look(0.29, -0.067, -0.015, 0.03), look(0.51, 0.044, 0.074, 0.068),
      look(0.725, -0.121, 0.125, -0.025), look(0.98, 0.125, -0.103, 0.08), look(1.19, -0.076, -0.115, 0.139),
      look(1.44, 0.025, 0.049, 0.04), look(1.755, -0.103, 0.1, 0.016)],
  }),
  move({
    id: 'furrowTwist', length: 1.785, beats: [drive('head', 0.515, 0.314, -0.235, 0.535, 0.2, 'twist')],
    finish: { type: 'bullet', headBurst: true, force: 78, dir: [-0.09, 0.24, -1],
      fling: { dir: [0.15, 0, -1], speed: 3.85, up: 1.12, spin: [-3.35, -1.42, -0.65] } },
    victim: [
      { t: 0.027, shape: { ...brace, head: 0.14, x: -0.13, ay: -0.16, tremble: 0 }, rate: 24 },
      { t: 0.515, shape: { ...recoil, head: -0.42, turn: -0.08, ay: 0.29 }, rate: 32 },
      { t: 0.642, shape: { ...brace, head: -0.19, y: 0.19, x: -0.29 }, rate: 20, pull: 0.01 },
      { t: 0.765, shape: { ...brace, roll: -0.055, turn: 0.035, head: -0.21, x: 0.115, ay: 0.18, y: -0.096 }, rate: 14, pull: 0.025 },
      { t: 0.97, shape: { ...brace, roll: -0.09, turn: 0.05, head: -0.23, x: 0.2, y: -0.175, ay: 0.23 }, rate: 21, pull: 0.028 },
    ],
    camera: [look(0.345, -0.124, 0.055, 0.119), look(0.501, -0.035, 0.256, 0.034),
      look(0.62, 0.005, 0.302, 0.045), look(0.744, -0.012, 0.28, 0.05),
      look(0.948, 0.012, 0.265, 0.058), look(1.114, 0.007, 0.26, 0.053),
      look(1.198, 0.043, 0.365, 0.105), look(1.43, -0.029, 0.024, 0.061)],
  }),
  move({
    id: 'furrowPin', ground: true, length: 1.48, beats: [drive('core', 0.595, 0.245, -0.09, 0.245, 0.235)],
    camera: [look(0.425, -0.081, 0.153, -0.12), look(0.55, -0.035, 0.08, -0.045),
      look(0.695, 0.046, -0.08, 0.142), look(0.91, 0.073, -0.09, 0.17), look(1.17, -0.052, 0.135, -0.09)],
  }),
  move({
    id: 'furrowChop', ground: true, length: 1.205, beats: [cut('head', 0.59, -90, 46, 32)],
    finish: { headBurst: true },
    camera: [look(0.415, -0.07, 0.195, -0.11), look(0.525, -0.042, 0.168, -0.09),
      look(0.695, 0.025, -0.125, 0.17), look(0.885, 0.065, -0.08, 0.12)],
  }),
];
