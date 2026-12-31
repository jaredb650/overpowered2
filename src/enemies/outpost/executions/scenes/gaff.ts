/**
 * The Gaff's four: a man reeled in on the grapple hook (enemies/hook.ts) comes in off his feet at the reel's speed and the
 * player, who has not moved, does something with that.
 *
 *   gaffHaymaker   He meets a right hand coming the other way. His head keeps going; his boots swing through under it.
 *   gaffPiledriver Caught by the throat and the belt, thrown over backwards, and driven into the floor on the top of his head.
 *   gaffRipcord    Stopped at arm's length, a hand round the hook in his chest, one pull to loosen it, one to have it out,
 *                  with his heart on it. Only with the hook in his trunk.
 *   gaffLeash      Spun round, a turn of the cable over his head from behind, hung from it by the neck, and pulled through.
 *
 * His body is `manBody.ts`'s in all four, laid before the hands are, so a grip is on the man as he is drawn this frame. The
 * keys say where his hips are in front of the player's spot; what is left of his flight is added on top until he is there.
 * Alone only. No slow motion, no hit-stop.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../../characters/rig';
import { smoothstep } from '../../../../core/math';
import { ChestHoleGore } from '../../../../gore/chestHole';
import { buildOrgans } from '../../../../gore/organs';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { hookMaterial, hookMesh } from '../../../../weapons/hookModel';
import { HOOK_IN } from '../../../hookIn';
import { CaughtPose, LivePose, ManBody, manKey, pose, type ManKey, type ManPose } from '../manBody';
import type { ExecScene, HandKey, KillSpec, SceneApi, V3 } from '../scene';
import { fist, low, on, stripHelmet, view } from './backhand';
import { palmWorld } from './headRip';
import { framePoint, type Frame } from './whipSnapBody';

// ---------------------------------------------------------------------------------------------
// Him
// ---------------------------------------------------------------------------------------------

/** He is on the scene's own pose this long after the reel lets him go. */
const TAKEN = 0.13;
/** In front of the player, his place at the stand spot (index.ts HAUL_DIST). */
const PLACE = 0.62;

interface Take {
  keys: readonly ManKey[];
  readonly caught: CaughtPose;
  readonly body: ManBody;
  readonly live: LivePose;
  readonly at: THREE.Vector3;
  readonly frame: { spot: THREE.Vector3; yaw: number };
  readonly place: THREE.Vector3;
  strand: Strand | null;
  held: THREE.Group | null;
  done: Set<string>;
}
const takes = new WeakMap<SceneApi, Take>();
const _hips = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion();

function begin(api: SceneApi, keys: readonly ManKey[]): Take {
  const stand = api.stand!;
  const frame = { spot: stand.spot.clone(), yaw: stand.yaw };
  const t: Take = {
    keys, caught: new CaughtPose(), body: new ManBody(), live: new LivePose(), at: new THREE.Vector3(), frame,
    place: framePoint(frame as Frame, 0, 0, PLACE, new THREE.Vector3()), strand: null, held: null, done: new Set(),
  };
  t.caught.take(api.char);
  takes.set(api, t);
  return t;
}

/** Lays him as the keys have him at `t`, plus what is left of the way in. */
function lay(api: SceneApi, t: number): void {
  const k = takes.get(api);
  if (!k || !api.enemy.alive) return;
  const h = api.char.rig.height / 1.85;
  k.live.read(k.keys, t, k.at);
  framePoint(k.frame as Frame, k.at.x, k.at.y * h, k.at.z, _hips);
  _hips.x += api.enemy.position.x - k.place.x;
  _hips.z += api.enemy.position.z - k.place.z;
  _hips.y += (api.enemy.position.y - k.frame.spot.y) * (1 - smoothstep(0, 0.2, t));
  k.body.solve(api.char.rig, _hips, k.frame.yaw, k.live, api.ctx.time.playerElapsed, k.frame.spot.y);
  k.body.apply(api.char, smoothstep(0, TAKEN, t), k.caught);
}

/** Once a scene: a long frame can cross two cues, and an abort may follow one. */
function once(api: SceneApi, name: string): boolean {
  const k = takes.get(api);
  if (!k || k.done.has(name)) return false;
  k.done.add(name);
  return true;
}

/** The hook out of him: off his chest, gone or into the hand. */
function unhook(api: SceneApi): void {
  const h = HOOK_IN.get(api.char);
  h?.mesh.removeFromParent();
  HOOK_IN.delete(api.char);
}

function end(api: SceneApi): void {
  const k = takes.get(api);
  if (!k) return;
  k.strand?.dispose();
  k.held?.removeFromParent();
  takes.delete(api);
}

/** What flies off or falls does so from the moves given here, never from the animator that was standing under them. */
const still = (api: SceneApi): void => {
  api.ctx.gore.handOver?.(api.char, new Float32Array(api.char.bones.length * 6));
};

/** On the reel: chest first, all of the rest of him left behind it. What `enemies/hook.ts` hands over. */
const FLYING: ManPose = pose({
  pitch: 0.6, curl: -0.4, head: -0.4, jolt: 1,
  armL: [0.72, 0.12, -0.68], foreL: [0.5, 0.3, -0.81], armR: [-0.72, 0.02, -0.7], foreR: [-0.56, 0.28, -0.78],
  legL: [0.2, -0.86, -0.46], shinL: [0.08, -0.62, -0.78], legR: [-0.16, -0.94, -0.12], shinR: [-0.06, -0.5, -0.86],
});
/** Stopped short on his own two feet, knees gone, his hands up at whatever has him. */
const STOPPED: ManPose = pose({
  pitch: 0.06, curl: 0.12, head: -0.12, jolt: 0.6,
  armL: [0.34, -0.55, 0.76], foreL: [-0.42, 0.66, 0.62], armR: [-0.34, -0.55, 0.76], foreR: [0.42, 0.62, 0.66],
  legL: [0.17, -0.92, 0.34], shinL: [0.03, -0.96, -0.28], legR: [-0.18, -0.95, 0.12], shinR: [-0.05, -0.9, -0.42],
});

const across: V3 = [-0.18, -0.97, -0.12];
const into: V3 = [-0.08, 0.08, -0.99];

// ---------------------------------------------------------------------------------------------
// 1. The haymaker
// ---------------------------------------------------------------------------------------------

export const HIT = 0.25;

const haymakerMan: readonly ManKey[] = [
  manKey(0, [0.02, 0.84, 0.9], FLYING),
  manKey(0.14, [0.02, 0.88, 0.93], FLYING, { pitch: 0.5, head: -0.5 }),
  manKey(HIT, [0.02, 0.93, 0.9], FLYING, { pitch: 0.34, curl: -0.24, head: -0.3 }),
  manKey(0.4, [0.02, 1.0, 0.86], FLYING, { pitch: -0.5, head: -0.9 }),
];

const haymakerKill: KillSpec = {
  type: 'melee', region: 'head', at: 'throat', dir: [0, 0.1, -1], force: 20, over: 120,
  // His neck stopped dead; everything under it did not.
  fling: { speed: 1.9, dir: [0, 0, 1], up: 1.5, spin: [-8.5, 0.6, 0.5] },
};

export const gaffHaymaker: ExecScene = {
  id: 'gaffHaymaker', bodies: ['stand'], haul: true, smooth: true, follow: 0.04, fov: 78,
  length: 1.22, killAt: HIT, drawAt: 1.06, props: [],
  framing: { stand: { dist: 0.62, aim: 'head', drop: 0 } },
  allowed: f => f.headWhole,
  camera: [
    { t: 0 }, { t: 0.09, yaw: -0.05, pitch: 0.01, drop: 0.02 }, { t: 0.17, yaw: -0.13, pitch: 0.02, drop: 0.05 },
    { t: HIT, yaw: 0.07, pitch: -0.03, drop: 0.02 }, { t: 0.31, yaw: 0.19, pitch: -0.09, drop: 0.05 },
    { t: 0.52, yaw: 0.09, pitch: -0.42, drop: 0.03 }, { t: 0.78, yaw: 0.02, pitch: -0.5 }, { t: 1.0, pitch: -0.24 }, { t: 1.2 },
  ],
  left: [
    low(0, -1),
    view(0.09, [-0.13, -0.08, -0.53], [0.5, -0.1, -0.86], [0.18, 0.6, -0.78], HANDS.open),
    view(0.16, [-0.15, -0.1, -0.5], [0.6, -0.3, -0.74], [0.22, 0.4, -0.89], HANDS.foregrip),
    // Pulled back as the right goes out.
    view(HIT, [-0.27, -0.17, -0.27], [0.86, -0.5, 0], [0.2, 0.4, -0.9], fist),
    view(0.42, [-0.25, -0.15, -0.31], [0.84, -0.53, 0], [0.22, 0.5, -0.84], fist),
    view(0.8, [-0.27, -0.25, -0.32], [0.8, -0.5, 0], [0.2, 0.5, -0.84], HANDS.relaxed),
    low(1.02, -1),
  ],
  right: [
    low(0, 1),
    view(0.08, [0.3, -0.13, -0.27], [-0.82, -0.57, 0], [-0.18, 0.36, -0.91], fist),
    view(0.155, [0.37, -0.03, -0.13], [-0.62, -0.78, 0], [-0.2, 0.16, -0.97], fist),
    view(0.195, [0.35, -0.03, -0.16], [-0.6, -0.8, 0], [-0.24, 0.1, -0.97], fist),
    on(HIT, 'head', [0.012, -0.015, 0.125], across, into, fist),
    // Through where his face was, and on across.
    view(0.285, [-0.045, -0.03, -0.63], [0.02, -1, -0.05], [-0.2, 0.05, -0.98], fist),
    view(0.345, [-0.17, -0.07, -0.56], [0.2, -0.97, 0.12], [-0.45, 0, -0.89], fist),
    view(0.5, [-0.05, -0.19, -0.44], [-0.36, -0.93, 0], [-0.3, 0.18, -0.93], fist),
    view(0.68, [0.17, -0.15, -0.42], [-0.7, -0.7, 0], [-0.2, 0.35, -0.92], fist),
    // Shaken out.
    view(0.76, [0.2, -0.13, -0.44], [-0.62, -0.78, 0], [0, 0.25, -0.97], HANDS.open),
    view(0.83, [0.2, -0.19, -0.43], [-0.5, -0.86, 0], [0.02, -0.1, -0.99], HANDS.relaxed),
    low(1.02, 1),
  ],
  victim: [{ t: 0, shape: {} }],
  cues: [
    { t: 0.02, sound: 'gear_rustle', at: 'player', volume: 0.8 },
    { t: HIT - 0.075, sound: 'exec_spear_chop1_woosh', at: 'player', pitch: 1 },
    { t: HIT, call: 'hit' }, { t: HIT, sound: 'fist_heavy', at: 'head', pitch: 0.82, volume: 1.15 },
    { t: HIT, sound: 'exec_neck_snap', at: 'throat' }, { t: HIT, sound: 'exec_head_pop', at: 'throat' },
    { t: HIT, sound: 'stomp_sub' }, { t: HIT, shake: 0.5 }, { t: HIT, fov: [-6, 0.2] },
    { t: HIT, kick: [0.03, 0.05] },
  ],
  kill: haymakerKill,
  hooks: {
    begin(api) { begin(api, haymakerMan); },
    pose: lay,
    cue(api, name) {
      if (name !== 'hit' || !once(api, name)) return;
      lay(api, HIT);
      stripHelmet(api);
      const { fx } = api.ctx;
      const face = api.point('head', new THREE.Vector3());
      const back = api.bodyDir([0, 0.18, -1], new THREE.Vector3()).normalize();
      fx.bloodPunch?.(face, back.clone().negate(), true);
      fx.boneFlecks?.(face, back, 10);
      api.sever('head');
      if (api.limb) api.holdLimb(null, api.bodyDir([-1.2, 3.4, -10.5], new THREE.Vector3()));
      fx.bloodSpray?.(api.point('throat', new THREE.Vector3()), back, 1.2);
      api.ctx.viewmodel.spatter?.(face, 0.7);
    },
    killed: still,
    end,
  },
};

// ---------------------------------------------------------------------------------------------
// 2. The piledriver
// ---------------------------------------------------------------------------------------------

const BELT = 0.27, HEAVE = 0.34, OVER = 0.7, HANG = 0.8;
export const SLAM = 0.95;

const UPSIDE: ManPose = pose({
  pitch: -3.02, curl: 0.16, head: 0.1, jolt: 1,
  armL: [0.86, 0.36, 0.36], foreL: [0.5, 0.82, 0.28], armR: [-0.86, 0.3, 0.42], foreR: [-0.42, 0.86, 0.3],
  legL: [0.3, -0.92, 0.24], shinL: [0.12, -0.9, -0.42], legR: [-0.26, -0.84, 0.48], shinR: [-0.1, -0.76, -0.64],
});

const piledriverMan: readonly ManKey[] = [
  manKey(0, [0, 0.84, 0.95], FLYING),
  manKey(0.18, [0, 0.9, 0.84], FLYING, { pitch: 0.24, curl: 0, head: -0.1 }),
  manKey(BELT, [0, 0.86, 0.72], STOPPED, { pitch: 0.02, curl: 0.4, head: 0.34 }),
  // His heels leave the floor first, knees up out of the player's way, and the rest of him goes over after them.
  manKey(HEAVE + 0.07, [0, 0.97, 0.76], STOPPED, { pitch: -0.5, curl: 0.34, legL: [0.2, -0.42, 0.88], legR: [-0.2, -0.3, 0.93], shinL: [0.05, -0.92, 0.2], shinR: [-0.05, -0.95, 0.1] }),
  manKey(0.53, [0, 1.2, 0.82], UPSIDE, { pitch: -1.62, curl: 0.3, legL: [0.24, -0.2, 0.95], legR: [-0.24, -0.06, 0.97], shinL: [0.08, -0.6, 0.75], shinR: [-0.08, -0.74, 0.66] }),
  manKey(OVER, [0, 1.43, 0.8], UPSIDE, { pitch: -2.86 }),
  manKey(HANG, [0, 1.49, 0.79], UPSIDE, { pitch: -3.06 }),
  manKey(SLAM, [0, 0.8, 0.86], UPSIDE, { pitch: -3.12, curl: 0.1, head: -0.34, armL: [0.9, -0.3, 0.3], armR: [-0.9, -0.3, 0.3] }, 'dead'),
  manKey(1.2, [0, 0.72, 0.9], UPSIDE, { pitch: -3.2 }),
];

/** Both hands on him upside down: round his thighs from outside, palms in. */
const hug = (t: number, side: 1 | -1, y: number, z: number, x = 0.2, hold?: HandKey['hold']): HandKey =>
  view(t, [side * x, y, z], [-side * 0.92, 0.1, -0.36], [side * 0.1, 0.35, -0.93], HANDS.foregrip, hold);

export const gaffPiledriver: ExecScene = {
  id: 'gaffPiledriver', bodies: ['stand'], haul: true, long: true, smooth: true, follow: 0.05, fov: 80,
  length: 1.85, killAt: SLAM, drawAt: 1.68, props: [],
  framing: { stand: { dist: 0.62, aim: 'midChest', drop: 0 } },
  allowed: f => f.headWhole && f.legs !== false && f.type !== 'brute',
  camera: [
    { t: 0 }, { t: 0.2, pitch: 0.08, drop: 0.03 }, { t: BELT, pitch: 0.02, drop: 0.12 }, { t: HEAVE, pitch: 0.06, drop: 0.17 },
    { t: 0.53, pitch: 0.12, drop: 0.02, free: 0.35 }, { t: OVER, pitch: 0.16, drop: -0.05, free: 0.75 },
    { t: HANG, pitch: 0.12, drop: -0.07, free: 0.75 }, { t: 0.885, pitch: -0.2, drop: 0.14, free: 0.8 },
    { t: SLAM, pitch: -0.5, drop: 0.42, free: 0.85, hold: 'dead' }, { t: 1.02, pitch: -0.55, drop: 0.5, free: 0.85 },
    { t: 1.2, pitch: -0.45, drop: 0.4, free: 0.9 }, { t: 1.5, pitch: -0.3, drop: 0.12, free: 1 }, { t: 1.82, free: 1 },
  ],
  left: [
    low(0, -1),
    view(0.1, [-0.16, -0.06, -0.52], [0.36, -0.2, -0.9], [0.2, 0.7, -0.68], HANDS.open),
    on(0.19, 'throat', [-0.02, -0.02, 0.06], [0.16, -0.1, -0.98], [0.5, 0.78, -0.36], HANDS.foregrip),
    on(HEAVE, 'throat', [-0.02, -0.02, 0.06], [0.16, -0.1, -0.98], [0.5, 0.78, -0.36], HANDS.foregrip),
    // Shoved down and away, then under and up to his thigh as it comes round.
    view(0.47, [-0.11, -0.25, -0.58], [0.2, -0.75, -0.62], [0.3, 0.32, -0.9], HANDS.open),
    hug(0.6, -1, -0.24, -0.48), hug(OVER, -1, -0.1, -0.5), hug(HANG, -1, -0.03, -0.5), hug(SLAM, -1, -0.27, -0.5, 0.2, 'dead'),
    view(1.06, [-0.26, -0.26, -0.43], [0.6, -0.5, -0.6], [0.1, 0.4, -0.9], HANDS.open),
    view(1.3, [-0.27, -0.27, -0.38], [0.7, -0.5, -0.5], [0.1, 0.45, -0.88], HANDS.relaxed),
    low(1.6, -1),
  ],
  right: [
    low(0, 1),
    view(0.13, [0.19, -0.25, -0.44], [-0.5, 0.3, -0.8], [0, 0.4, -0.92], HANDS.open),
    on(BELT, 'hips', [0.05, 0.03, 0.15], [-0.1, 0.5, -0.86], [-0.3, 0.6, -0.72], HANDS.foregrip),
    on(HEAVE + 0.05, 'hips', [0.05, 0.03, 0.15], [-0.1, 0.5, -0.86], [-0.3, 0.6, -0.72], HANDS.foregrip),
    view(0.5, [0.17, 0.0, -0.5], [-0.6, 0.62, -0.5], [-0.1, 0.5, -0.86], HANDS.cup),
    hug(0.62, 1, 0.02, -0.5), hug(OVER, 1, -0.05, -0.5), hug(HANG, 1, -0.01, -0.5), hug(SLAM, 1, -0.25, -0.5, 0.2, 'dead'),
    view(1.06, [0.26, -0.24, -0.43], [-0.6, -0.5, -0.6], [-0.1, 0.4, -0.9], HANDS.open),
    view(1.3, [0.27, -0.27, -0.38], [-0.7, -0.5, -0.5], [-0.1, 0.45, -0.88], HANDS.relaxed),
    low(1.6, 1),
  ],
  victim: [{ t: 0, shape: {} }],
  cues: [
    { t: 0.18, sound: 'exec_spear_grab', at: 'throat', volume: 1.1 }, { t: 0.18, sound: 'body_thud', at: 'sternum', volume: 0.7 },
    { t: 0.18, shake: 0.22 }, { t: 0.2, say: 'victim' },
    { t: BELT, sound: 'gear_rustle', at: 'hips' }, { t: HEAVE + 0.02, sound: 'exec_elite_effort', at: 'player', volume: 1 },
    { t: 0.42, sound: 'exec_elite_whoosh', at: 'hips', volume: 1 }, { t: 0.56, sound: 'gear_rustle', at: 'sternum', volume: 0.9 },
    { t: HANG + 0.02, sound: 'exec_spear_chop2_woosh', at: 'hips', pitch: 0.96 },
    { t: SLAM, call: 'slam' }, { t: SLAM, sound: 'stomp_hit', at: 'head', volume: 1.1 }, { t: SLAM, sound: 'stomp_snap', at: 'head' },
    { t: SLAM, sound: 'ragdoll_slam_heavy', at: 'head', volume: 1.1 }, { t: SLAM, sound: 'stomp_sub' },
    { t: SLAM, shake: 0.6 }, { t: SLAM, fov: [5, 0.2] }, { t: SLAM, kick: [-0.05, 0] },
    { t: 1.22, sound: 'gear_rustle', at: 'player', volume: 0.6 },
  ],
  kill: {
    type: 'melee', region: 'head', at: 'head', dir: [0, -1, 0], force: 60, over: 120, headBurst: true,
    // Stood on what was his head for a moment, then over he goes, away.
    fling: { speed: 0.5, dir: [0.1, 0, -1], up: 0.1, spin: [-1.1, 0.4, 0.3] },
  },
  hooks: {
    begin(api) { begin(api, piledriverMan); },
    pose: lay,
    cue(api, name) {
      if (name !== 'slam' || !once(api, name)) return;
      lay(api, SLAM);
      const at = api.point('head', new THREE.Vector3());
      at.y = api.stand!.spot.y + 0.04;
      const { fx, render } = api.ctx;
      const up = new THREE.Vector3(0, 1, 0);
      stripHelmet(api);
      fx.impact(at, up, 'concrete', 1.6);
      fx.bloodHit(at, up, 2.4);
      fx.bloodJet?.(at, up, 1.4);
      render.decals?.add('crack', at, up, 0.7);
      api.ctx.viewmodel.spatter?.(at, 0.5);
    },
    killed: still,
    end,
  },
};

// ---------------------------------------------------------------------------------------------
// 3. The ripcord
// ---------------------------------------------------------------------------------------------

const GRIP = 0.4, TUG = 0.62, SET = 0.8;
export const RIP = 0.96;
const LOOK = 1.24;
export const SHOVE = 1.52;

const ripcordMan: readonly ManKey[] = [
  manKey(0, [0, 0.84, 0.95], FLYING),
  manKey(0.18, [0.01, 0.92, 0.84], FLYING, { pitch: 0.2, curl: 0, head: 0.1 }),
  manKey(0.26, [0.01, 0.9, 0.78], STOPPED, { pitch: -0.08, curl: 0.2, head: 0.34 }),
  manKey(GRIP, [0.01, 0.9, 0.78], STOPPED, { head: 0.3, jolt: 0.8 }),
  manKey(0.53, [0.01, 0.9, 0.79], STOPPED, { pitch: 0, head: 0.36, jolt: 0.8 }),
  // It does not come: he does.
  manKey(TUG, [0.01, 0.89, 0.7], STOPPED, { pitch: 0.16, curl: -0.3, head: -0.44, jolt: 1, armL: [0.7, -0.5, 0.3], armR: [-0.7, -0.5, 0.3] }),
  manKey(SET, [0.01, 0.88, 0.78], STOPPED, { pitch: 0.05, curl: 0.2, head: 0.2, jolt: 1 }),
  manKey(0.9, [0.01, 0.89, 0.74], STOPPED, { pitch: 0.16, curl: -0.36, head: -0.4, jolt: 1, armL: [0.8, -0.3, 0.2], armR: [-0.8, -0.3, 0.2] }),
  manKey(RIP, [0.01, 0.92, 0.77], STOPPED, { pitch: -0.12, curl: -0.42, head: -0.66, jolt: 1, armL: [0.95, 0.05, -0.2], foreL: [0.6, 0.5, 0.4], armR: [-0.95, 0.05, -0.2], foreR: [-0.6, 0.5, 0.4] }),
  manKey(1.08, [0.02, 0.88, 0.86], STOPPED, { pitch: -0.12, curl: 0.2, head: 0.1, jolt: 0.6, armL: [0.6, -0.7, 0.3], armR: [-0.6, -0.7, 0.3], foreL: [0.2, -0.5, 0.8], foreR: [-0.2, -0.5, 0.8] }),
  // He looks down at where it was.
  manKey(LOOK, [0.03, 0.85, 0.86], STOPPED, { pitch: 0.04, curl: 0.3, head: 0.62, roll: 0.05, jolt: 0.4, armL: [0.36, -0.7, 0.62], armR: [-0.36, -0.74, 0.58], foreL: [-0.56, 0.6, 0.57], foreR: [0.5, 0.66, 0.56] }),
  manKey(1.42, [0.01, 0.83, 0.85], STOPPED, { pitch: 0.06, curl: 0.24, head: 0.2, roll: -0.06, jolt: 0.35, armL: [0.3, -0.92, 0.2], armR: [-0.3, -0.92, 0.2], foreL: [-0.1, -0.5, 0.85], foreR: [0.1, -0.6, 0.8] }),
  manKey(SHOVE, [0.01, 0.84, 0.88], STOPPED, { pitch: -0.2, curl: -0.1, head: -0.6, jolt: 0.4, armL: [0.5, -0.8, 0.3], armR: [-0.5, -0.8, 0.3], foreL: [0.1, -0.6, 0.8], foreR: [-0.1, -0.6, 0.8] }),
];

/** The hand round the hook's shank, knuckles up, its eye out past the little finger. */
const shankPalm: V3 = [-0.55, -0.83, 0.05], shankWay: V3 = [-0.3, 0.05, -0.95];
const shank = (t: number, hold?: HandKey['hold']): HandKey => on(t, 'sternum', [0.02, -0.005, 0.15], shankPalm, shankWay, fist, hold);
/** Flat of the left hand on his collarbones: it holds him off, and is what the pull is against. */
const stop = (t: number): HandKey => on(t, 'collar', [-0.1, 0.03, 0.035], [0.12, -0.1, -0.98], [0.42, 0.86, -0.2], HANDS.open);

let heart: THREE.Mesh | null = null;
function heartMesh(): THREE.Mesh {
  if (!heart) {
    heart = new THREE.Mesh(buildOrgans().get('heart')!, new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xe0b8b4, roughness: 0.3 }));
    heart.name = 'gaff_heart';
    heart.castShadow = true;
    heart.scale.setScalar(0.05);
    heart.position.set(0, 0.062, 0);
    heart.rotation.set(0.3, 0.4, 2.6);
  }
  return heart;
}

export const gaffRipcord: ExecScene = {
  id: 'gaffRipcord', bodies: ['stand'], haul: true, long: true, smooth: true, follow: 0.05, fov: 76,
  length: 2.08, killAt: SHOVE, drawAt: 1.92, props: [],
  framing: { stand: { dist: 0.62, aim: 'collar', drop: 0 } },
  allowed: f => f.hookInTrunk === true && f.armR !== undefined,
  weight: () => 1.3,
  camera: [
    { t: 0 }, { t: 0.2, pitch: 0.05, drop: 0.02 }, { t: GRIP, pitch: -0.05, drop: 0.05 }, { t: 0.55, pitch: -0.04, drop: 0.06 },
    { t: TUG, pitch: 0.03, yaw: -0.05, drop: 0.02 }, { t: SET, pitch: -0.06, yaw: 0.01, drop: 0.08 }, { t: 0.88, pitch: -0.06, yaw: 0.01, drop: 0.08 },
    { t: RIP, pitch: 0.05, yaw: -0.11, drop: -0.02 }, { t: 1.06, pitch: 0.04, yaw: -0.13 }, { t: LOOK, pitch: 0.02, yaw: -0.06 },
    { t: 1.42, pitch: 0, yaw: -0.05 }, { t: SHOVE, pitch: 0, yaw: 0.03 }, { t: 1.64, pitch: -0.18, yaw: 0.04 }, { t: 1.86, pitch: -0.14 }, { t: 2.06 },
  ],
  left: [
    low(0, -1),
    view(0.1, [-0.15, -0.08, -0.53], [0.3, -0.1, -0.95], [0.3, 0.82, -0.48], HANDS.open),
    stop(0.19), stop(GRIP), stop(TUG), stop(SET), stop(RIP - 0.01),
    view(1.08, [-0.2, -0.14, -0.46], [0.3, -0.1, -0.95], [0.24, 0.9, -0.36], HANDS.open),
    view(LOOK, [-0.25, -0.24, -0.38], [0.5, -0.1, -0.86], [0.2, 0.8, -0.55], HANDS.relaxed),
    // The heel of the hand into his forehead.
    view(1.44, [-0.17, -0.02, -0.33], [0.1, 0, -1], [0.16, 0.95, -0.2], HANDS.open),
    on(SHOVE, 'head', [-0.02, 0.02, 0.12], [0.06, 0, -1], [0.14, 0.97, -0.2], HANDS.open),
    view(1.6, [-0.05, 0, -0.62], [0.06, -0.1, -0.99], [0.12, 0.93, -0.34], HANDS.open),
    low(1.86, -1),
  ],
  right: [
    low(0, 1),
    view(0.2, [0.2, -0.2, -0.36], [-0.8, -0.4, -0.4], [-0.1, 0.3, -0.95], HANDS.open),
    view(0.32, [0.12, -0.19, -0.42], [-0.6, -0.78, -0.1], [-0.22, 0.12, -0.97], HANDS.cup),
    shank(GRIP), shank(0.55), shank(TUG), shank(SET), shank(0.885),
    // Out, and up beside the ear with what came with it.
    view(RIP, [0.235, -0.1, -0.34], shankPalm, [-0.2, 0.22, -0.95], fist),
    view(1.05, [0.29, 0.02, -0.26], [-0.6, -0.74, 0.3], [-0.12, 0.5, -0.86], fist),
    view(LOOK, [0.15, -0.055, -0.47], [-0.72, -0.62, 0.3], [-0.16, 0.66, -0.73], fist),
    view(1.42, [0.17, -0.06, -0.46], [-0.72, -0.62, 0.3], [-0.12, 0.66, -0.74], fist),
    view(SHOVE, [0.24, -0.13, -0.38], [-0.74, -0.6, 0.3], [-0.12, 0.6, -0.79], fist),
    view(1.68, [0.24, -0.2, -0.37], [-0.7, -0.7, 0.1], [-0.12, 0.35, -0.93], fist),
    low(1.86, 1),
  ],
  victim: [{ t: 0, shape: {} }],
  cues: [
    { t: 0.18, sound: 'body_thud', at: 'sternum', volume: 0.8 }, { t: 0.18, sound: 'exec_spear_grab', at: 'collar' }, { t: 0.18, shake: 0.2 },
    { t: 0.22, say: 'victim' }, { t: GRIP - 0.02, sound: 'exec_elite_clasp', at: 'sternum', volume: 0.8 },
    { t: TUG - 0.05, sound: 'exec_elite_strain', at: 'player', volume: 0.7 }, { t: TUG - 0.03, sound: 'bone_snap', at: 'sternum' },
    { t: TUG - 0.02, sound: 'flesh_tear', at: 'sternum', volume: 0.8 }, { t: TUG, blood: 'sternum', amount: 1, dir: [0, 0.1, 1] }, { t: TUG, shake: 0.2 },
    { t: TUG + 0.04, sound: 'exec_takedown_gasp', at: 'head' },
    { t: RIP - 0.06, sound: 'exec_elite_effort', at: 'player', volume: 0.9 }, { t: RIP - 0.03, sound: 'exec_elite_tear', at: 'sternum' },
    { t: RIP - 0.02, call: 'rip' }, { t: RIP - 0.02, sound: 'exec_knife_rip', at: 'sternum', volume: 1.1 }, { t: RIP - 0.02, sound: 'exec_elite_spine', at: 'sternum' },
    { t: RIP, shake: 0.42 }, { t: RIP, fov: [4, 0.2] },
    { t: RIP + 0.08, sound: 'exec_bleed_gush', at: 'sternum' }, { t: 1.14, sound: 'exec_takedown_gurgle', at: 'head', volume: 0.8 },
    { t: 1.28, sound: 'flesh_slosh', at: 'player', volume: 0.6 },
    { t: SHOVE - 0.05, sound: 'kick_swing', at: 'player', volume: 0.6, pitch: 1.2 }, { t: SHOVE, sound: 'fist_hit', at: 'head', volume: 0.8 }, { t: SHOVE, shake: 0.14 },
    { t: 1.8, sound: 'gear_rustle', at: 'player', volume: 0.5 },
  ],
  kill: {
    type: 'melee', region: 'chest', at: 'sternum', dir: [0, 0.1, -1], force: 20, over: 120,
    fling: { speed: 2.3, dir: [0.05, 0, -1], up: 0.5, spin: [-2.6, 0.3, 0.2] },
  },
  hooks: {
    begin(api) { begin(api, ripcordMan); },
    pose: lay,
    frame(api) {
      const k = takes.get(api);
      if (!k?.held) return;
      palmWorld(api, 'R', k.held.position, _q);
      // Its points up out of the top of the fist, tipped back to be seen: the camera's own axes.
      const m = api.ctx.render.camera.matrixWorld.elements;
      _a.set(m[0]! * -0.34 + m[4]! * 0.9 - m[8]! * 0.28, m[1]! * -0.34 + m[5]! * 0.9 - m[9]! * 0.28, m[2]! * -0.34 + m[6]! * 0.9 - m[10]! * 0.28).normalize();
      k.held.quaternion.setFromUnitVectors(_b.set(0, 1, 0), _a);
      k.held.position.addScaledVector(_a, 0.1);
    },
    cue(api, name) {
      const k = takes.get(api);
      if (name !== 'rip' || !k || !once(api, name)) return;
      lay(api, RIP);
      const { ctx, char } = api;
      const chest = api.point('sternum', new THREE.Vector3());
      const out = new THREE.Vector3(0, 0.05, 1).transformDirection(char.bones[B.chest]!.matrixWorld).normalize();
      api.burstPlatesAlong?.(chest.clone().addScaledVector(out, 0.2), chest.clone().addScaledVector(out, -0.12), out);
      unhook(api);
      // Opened from behind, so everything the hole throws comes out of his front, after the hook.
      const hole = (ctx.gore as unknown as { chestHole?: ChestHoleGore }).chestHole;
      if (hole?.punch?.(char, api.point('back', _c), out)) {
        hole.bleed(char, 'front');
        hole.bleed(char, 'back');
      }
      ctx.fx.bloodHit(chest, out, 2);
      ctx.viewmodel.spatter?.(chest, 1);
      ctx.fx.lensBlood?.(0.3);
      const group = new THREE.Group();
      group.add(hookMesh(), heartMesh());
      ctx.render.scene.add(group);
      k.held = group;
    },
    killed: still,
    end,
  },
};

// ---------------------------------------------------------------------------------------------
// 4. The leash
// ---------------------------------------------------------------------------------------------

const SEIZE = 0.2, ROUND = 0.46, LOOP = 0.58, TIGHT = 0.68, UPON = 0.86;
export const THROUGH = 1.3;

const HANGED: ManPose = pose({
  pitch: -0.2, curl: -0.12, head: 0.2, jolt: 1,
  // Both hands at his own throat.
  armL: [0.5, -0.5, 0.7], foreL: [-0.62, 0.74, 0.26], armR: [-0.5, -0.5, 0.7], foreR: [0.62, 0.74, 0.26],
  legL: [0.22, -0.9, 0.4], shinL: [0.06, -0.86, -0.5], legR: [-0.2, -0.96, -0.1], shinR: [-0.05, -0.7, -0.7],
});

const leashMan: readonly ManKey[] = [
  manKey(0, [0, 0.84, 0.95], FLYING),
  manKey(0.17, [0.03, 0.9, 0.82], FLYING, { pitch: 0.24, curl: 0, yaw: 0.14 }),
  // His own speed takes him round the hand on his shoulder.
  manKey(0.3, [0.03, 0.9, 0.74], STOPPED, { yaw: 1.35, pitch: 0.05, head: 0.1, armL: [0.85, -0.3, 0.3], armR: [-0.85, -0.3, 0.3], foreL: [0.6, 0, 0.7], foreR: [-0.6, 0, 0.7] }),
  manKey(ROUND, [0, 0.9, 0.72], STOPPED, { yaw: Math.PI + 0.12, pitch: -0.05, head: 0, armL: [0.8, -0.5, 0.3], armR: [-0.8, -0.5, 0.3] }),
  manKey(LOOP, [0, 0.9, 0.72], STOPPED, { yaw: Math.PI, pitch: 0, head: 0.1, armL: [0.5, -0.76, 0.4], armR: [-0.5, -0.76, 0.4] }),
  // His knees go and he hangs from it, heels scraping.
  manKey(TIGHT, [0, 0.86, 0.8], HANGED, { yaw: Math.PI, pitch: -0.2, head: -0.3 }),
  manKey(UPON, [0, 0.74, 0.92], HANGED, { yaw: Math.PI, pitch: -0.3, head: 0.1 }),
  manKey(1.0, [0.05, 0.77, 0.93], HANGED, { yaw: Math.PI + 0.16, pitch: -0.3, roll: 0.1, legL: [0.16, -0.98, 0.1], shinL: [0.05, -0.6, -0.8], legR: [-0.2, -0.6, 0.78], shinR: [-0.05, -0.98, 0.1] }),
  manKey(1.14, [-0.05, 0.75, 0.92], HANGED, { yaw: Math.PI - 0.14, pitch: -0.28, roll: -0.1, head: 0.2, legL: [0.2, -0.6, 0.78], shinL: [0.05, -0.98, 0.1] }),
  manKey(1.22, [0, 0.74, 0.96], HANGED, { yaw: Math.PI, pitch: -0.2, head: 0.16 }),
  manKey(THROUGH, [0, 0.8, 0.88], HANGED, { yaw: Math.PI, pitch: -0.38, head: -0.5 }),
  manKey(1.45, [0, 0.8, 0.88], HANGED, { yaw: Math.PI, pitch: -0.38, head: -0.5 }),
];

/** The cable in the player's fists: from the left, round the far side of him, to the right, with an end hanging from each. */
class Strand {
  private static readonly N = 46;
  private static readonly SIDES = 6;
  readonly mesh: THREE.Mesh;
  private readonly pts = Array.from({ length: Strand.N }, () => new THREE.Vector3());

  constructor(scene: THREE.Scene) {
    const { N, SIDES } = Strand;
    const g = new THREE.BufferGeometry();
    const index: number[] = [];
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < SIDES; j++) {
      const a = i * SIDES + j, b = i * SIDES + ((j + 1) % SIDES);
      index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, hookMaterial());
    this.mesh.name = 'gaff_cable';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    scene.add(this.mesh);
  }

  /** `far` is the way from the player to him, `right` the player's right, `r` how wide the turn round him is. */
  lay(l: THREE.Vector3, rgt: THREE.Vector3, mid: THREE.Vector3, far: THREE.Vector3, right: THREE.Vector3, r: number, sway: number): void {
    const { N } = Strand, p = this.pts, tail = 6;
    for (let i = 0; i < N; i++) {
      const v = p[i]!;
      if (i < tail) {
        const u = (tail - i) / tail;
        v.copy(l).addScaledVector(right, -0.03 * u + Math.sin(sway * 7) * 0.03 * u * u).y -= 0.24 * u;
      } else if (i >= N - tail) {
        const u = (i - (N - 1 - tail)) / tail;
        v.copy(rgt).addScaledVector(right, 0.03 * u + Math.sin(sway * 6 + 1) * 0.03 * u * u).y -= 0.27 * u;
      } else {
        // Fist to the side of his neck, round the front of it, and back to the other fist.
        const u = (i - tail) / (N - 1 - 2 * tail);
        const a = Math.PI * (1.18 - 1.36 * Math.min(1, Math.max(0, (u - 0.2) / 0.6)));
        _a.copy(mid).addScaledVector(right, Math.cos(a) * r).addScaledVector(far, Math.sin(a) * r);
        const w = u < 0.2 ? 1 - u / 0.2 : u > 0.8 ? (u - 0.8) / 0.2 : 0;
        v.copy(_a).lerp(u < 0.5 ? l : rgt, w);
      }
    }
    this.draw(0.0052);
  }

  /** Cut loose at both ends of him: straight between the fists. */
  straight(l: THREE.Vector3, rgt: THREE.Vector3, sag: number): void {
    const { N } = Strand;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      this.pts[i]!.lerpVectors(l, rgt, u).y -= sag * 4 * u * (1 - u);
    }
    this.draw(0.0052);
  }

  private draw(r: number): void {
    const { N, SIDES } = Strand, p = this.pts;
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const nor = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    _c.set(0.2, 1, 0.13).normalize();
    for (let i = 0; i < N; i++) {
      _b.subVectors(p[Math.min(N - 1, i + 1)]!, p[Math.max(0, i - 1)]!);
      if (_b.lengthSq() < 1e-10) _b.set(0, -1, 0);
      _b.normalize();
      _c.addScaledVector(_b, -_c.dot(_b));
      if (_c.lengthSq() < 1e-6) _c.set(1, 0, 0).addScaledVector(_b, -_b.x);
      _c.normalize();
      _a.crossVectors(_b, _c);
      for (let j = 0; j < SIDES; j++) {
        const k = i * SIDES + j, w = (j / SIDES) * Math.PI * 2, c = Math.cos(w), s = Math.sin(w);
        const nx = _c.x * c + _a.x * s, ny = _c.y * c + _a.y * s, nz = _c.z * c + _a.z * s;
        nor.setXYZ(k, nx, ny, nz);
        pos.setXYZ(k, p[i]!.x + nx * r, p[i]!.y + ny * r, p[i]!.z + nz * r);
      }
    }
    pos.needsUpdate = nor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

/** A fist on the cable: knuckles out to its own side, thumb up. */
const reins = (t: number, side: 1 | -1, x: number, y: number, z: number, hold?: HandKey['hold']): HandKey =>
  view(t, [side * x, y, z], [-side * 0.86, -0.4, 0.3], [-side * 0.24, 0.3, -0.92], fist, hold);

const _l = new THREE.Vector3(), _r = new THREE.Vector3(), _far = new THREE.Vector3(), _right = new THREE.Vector3(), _neck = new THREE.Vector3();

export const gaffLeash: ExecScene = {
  id: 'gaffLeash', bodies: ['stand'], haul: true, long: true, smooth: true, follow: 0.05, fov: 78,
  length: 1.95, killAt: THROUGH, drawAt: 1.78, props: [],
  framing: { stand: { dist: 0.62, aim: 'head', drop: 0 } },
  allowed: f => f.headWhole && f.type !== 'brute',
  camera: [
    { t: 0 }, { t: SEIZE, yaw: -0.03, drop: 0.02 }, { t: 0.33, yaw: 0.07, pitch: -0.02, drop: 0.03 }, { t: ROUND, yaw: 0.02, pitch: 0.01 },
    { t: LOOP, pitch: 0.02 }, { t: TIGHT, pitch: 0.0, drop: 0.04 }, { t: UPON, pitch: -0.02, drop: -0.02 }, { t: 1.02, yaw: 0.03, pitch: -0.01 },
    { t: 1.2, yaw: -0.02, pitch: -0.03, drop: 0.05 }, { t: THROUGH, pitch: 0.05, drop: -0.02 }, { t: 1.4, pitch: 0.02 },
    { t: 1.56, pitch: -0.34 }, { t: 1.75, pitch: -0.32 }, { t: 1.93 },
  ],
  left: [
    low(0, -1),
    // The slack gathered up while the right turns him.
    view(0.14, [-0.24, -0.18, -0.36], [0.7, -0.5, -0.4], [0.2, 0.4, -0.88], HANDS.cup),
    reins(0.34, -1, 0.21, -0.12, -0.34), reins(ROUND, -1, 0.17, 0.09, -0.36), reins(0.53, -1, 0.15, 0.12, -0.52),
    reins(LOOP + 0.03, -1, 0.15, -0.06, -0.5), reins(TIGHT, -1, 0.14, -0.15, -0.36), reins(UPON, -1, 0.13, -0.17, -0.33),
    reins(1.02, -1, 0.145, -0.15, -0.35), reins(1.14, -1, 0.125, -0.17, -0.34), reins(1.22, -1, 0.12, -0.2, -0.44),
    reins(THROUGH, -1, 0.2, -0.1, -0.25), reins(1.37, -1, 0.33, -0.09, -0.27, 'dead'),
    reins(1.58, -1, 0.27, -0.2, -0.34), low(1.74, -1),
  ],
  right: [
    low(0, 1),
    view(0.1, [0.22, -0.05, -0.5], [-0.5, -0.1, -0.85], [-0.2, 0.7, -0.68], HANDS.open),
    // His left shoulder, and round with it.
    on(SEIZE, 'shoulderL', [0.03, 0.03, 0.06], [-0.6, -0.2, -0.75], [-0.3, 0.75, -0.55], HANDS.foregrip),
    view(0.3, [0.03, -0.11, -0.45], [-0.1, -0.35, -0.93], [-0.7, 0.4, -0.55], HANDS.foregrip),
    reins(0.4, 1, 0.16, -0.08, -0.36), reins(ROUND + 0.01, 1, 0.17, 0.09, -0.36), reins(0.53, 1, 0.15, 0.12, -0.52),
    reins(LOOP + 0.03, 1, 0.15, -0.06, -0.5), reins(TIGHT, 1, 0.14, -0.15, -0.36), reins(UPON, 1, 0.13, -0.16, -0.33),
    reins(1.02, 1, 0.125, -0.17, -0.34), reins(1.14, 1, 0.145, -0.15, -0.35), reins(1.22, 1, 0.12, -0.2, -0.44),
    reins(THROUGH, 1, 0.2, -0.1, -0.25), reins(1.37, 1, 0.33, -0.08, -0.27, 'dead'),
    reins(1.58, 1, 0.27, -0.2, -0.34), low(1.74, 1),
  ],
  victim: [{ t: 0, shape: {} }],
  cues: [
    { t: 0.18, sound: 'exec_spear_grab', at: 'shoulderL', volume: 1.1 }, { t: 0.18, shake: 0.16 }, { t: 0.2, say: 'victim' },
    { t: 0.24, sound: 'exec_elite_whoosh', at: 'sternum', volume: 0.8, pitch: 1.1 }, { t: 0.4, sound: 'gear_rustle', at: 'sternum' },
    { t: LOOP - 0.02, sound: 'stakegun_string', at: 'player', volume: 0.7, pitch: 1.2 },
    { t: TIGHT - 0.02, call: 'choke' }, { t: TIGHT - 0.02, sound: 'stake_twang', at: 'player', volume: 0.7, pitch: 1.35 }, { t: TIGHT - 0.01, sound: 'exec_takedown_gasp', at: 'throat' },
    { t: TIGHT, shake: 0.18 }, { t: UPON - 0.04, sound: 'exec_elite_strain', at: 'player', volume: 0.8 }, { t: 0.92, sound: 'gear_rustle', at: 'hips', volume: 0.9 },
    { t: 1.0, sound: 'exec_head_strain', at: 'throat', volume: 0.9 }, { t: 1.06, blood: 'throat', amount: 0.5, dir: [0, 0.1, 1] },
    { t: THROUGH - 0.06, sound: 'exec_spear_pull', at: 'player' }, { t: THROUGH - 0.04, sound: 'exec_elite_tear', at: 'throat', volume: 0.7, pitch: 1.1 },
    { t: THROUGH, call: 'through' }, { t: THROUGH, sound: 'exec_neck_snap', at: 'throat', volume: 1.1 }, { t: THROUGH, sound: 'exec_head_pop', at: 'throat', volume: 1.1 },
    { t: THROUGH, sound: 'stake_twang', at: 'player', volume: 0.9, pitch: 0.95 }, { t: THROUGH, shake: 0.42 }, { t: THROUGH, fov: [4, 0.2] },
    { t: 1.62, sound: 'gear_rustle', at: 'player', volume: 0.5 },
  ],
  kill: {
    type: 'melee', region: 'head', at: 'throat', dir: [0, 0.2, 1], force: 12, over: 120,
    fling: { speed: 1.1, dir: [0.06, 0, -1], up: -0.2, spin: [-1.5, 0.3, 0.2] },
  },
  hooks: {
    begin(api) { begin(api, leashMan); },
    pose: lay,
    frame(api, t) {
      const k = takes.get(api);
      if (!k) return;
      if (t < 0.32 || t > 1.74) {
        k.strand?.dispose();
        k.strand = null;
        return;
      }
      k.strand ??= new Strand(api.ctx.render.scene);
      palmWorld(api, 'L', _l, _q);
      palmWorld(api, 'R', _r, _q);
      if (t < ROUND || t >= THROUGH) {
        // Snapped tight between the fists as it comes through, then slack.
        k.strand.straight(_l, _r, t < ROUND ? 0.12 : 0.2 * smoothstep(1.4, 1.58, t));
        return;
      }
      const s = Math.sin(k.frame.yaw), c = Math.cos(k.frame.yaw);
      _far.set(-s, 0, -c);
      _right.set(c, 0, -s);
      api.char.bones[B.neck]!.getWorldPosition(_neck);
      _neck.y += 0.045;
      // Over the top of his head and down to his throat.
      const down = smoothstep(0.51, LOOP + 0.04, t);
      _neck.lerp(_a.addVectors(_l, _r).multiplyScalar(0.5).addScaledVector(_far, 0.12), 1 - down);
      _neck.addScaledVector(_far, 0.012);
      const wide = 0.17 + (0.074 - 0.17) * smoothstep(LOOP, TIGHT, t);
      k.strand.lay(_l, _r, _neck.clone(), _far, _right, wide - 0.014 * smoothstep(TIGHT, THROUGH, t), t);
    },
    cue(api, name) {
      if (!once(api, name)) return;
      if (name === 'choke') {
        api.silence?.();
        return;
      }
      if (name !== 'through') return;
      lay(api, THROUGH);
      stripHelmet(api);
      const at = api.point('throat', new THREE.Vector3());
      api.sever('head');
      // Up over the player's right shoulder, turning.
      if (api.limb) api.holdLimb(null, api.bodyDir([1.0, 4.6, 0.9], new THREE.Vector3()));
      const up = new THREE.Vector3(0, 1, 0);
      api.ctx.fx.bloodHit(at, up, 1.8);
      api.ctx.fx.bloodJet?.(at, up, 1.5);
      api.ctx.viewmodel.spatter?.(at, 0.8);
    },
    killed: still,
    end,
  },
};

export const gaffScenes: readonly ExecScene[] = [gaffHaymaker, gaffPiledriver, gaffRipcord, gaffLeash];
