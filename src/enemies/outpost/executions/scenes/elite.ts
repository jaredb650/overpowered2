/**
 * The four slow executions of a grounded Elite Troop (owner, 2026-12-27; docs/notes/executions.md, "Grounded Elites"). F is
 * held for them. He is armoured head to foot and will not die quickly, so none of these is one blow:
 *
 *   eliteSmash    his head taken by the crown and driven into the floor four times; each blow leaves less of his face
 *   elitePress    two stomps that do nothing, then his arm hauled up against a boot that slowly crushes his head
 *   eliteHeadRip  a boot on his shoulders, both hands under his jaw, and his head pulled off with part of his spine
 *   eliteSlam     a bear hug round the waist, up off the floor, and down on his face with everything under him
 *
 * He stays a real ragdoll all through (`GoreSystem.grapple`): the scene drives the parts it has hold of and physics does the
 * rest, so his weight, the drag of his legs and the bounce off the floor are his own. The hands are put on his bones as they
 * really are, every frame, so they cannot come off him.
 *
 * Space: `Hold` below. D metres ahead of the player's spot, S to the right, Y up from the floor. A body part's pitch is 0 lying
 * face down along the heading, 90 degrees upright with the face the way it is headed.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { GrappleGoal } from '../../../../core/contracts';
import { FaceBlood } from '../../../../gore/stumps/faceBlood';
import { buildPunchFaces } from '../../../../gore/stumps/faceDent';
import { fitFor } from '../../../../gore/stumps';
import { stumpMaterial } from '../../../../gore/stumps/material';
import { NeckChain } from '../../../../gore/stumps/neckChain';
import { HangingJaw } from '../../../../gore/hangingJaw';
import { STOMP_FINISHER_TIMING } from '../../../../weapons/viewmodels/kicks/ground';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { ELITE_GROUND_IDS, type Cue, type ExecScene, type HandKey, type SceneApi } from '../scene';
import { patchOf, stripHelmet } from './backhand';
import { looseLive, looseOf } from './headRip';

const V = THREE.Vector3;
const RAD = Math.PI / 180;
const UP = new V(0, 1, 0);

// ---------------------------------------------------------------------------------------------
// Tracks
// ---------------------------------------------------------------------------------------------

type E = 'io' | 'in' | 'out' | 'hit' | 'lin';
/** `[time, value, how it gets there]`. `hit`: slow to start and fastest at the end, a blow. */
type Track = readonly (readonly [number, number, E?])[];
function at(keys: Track, t: number): number {
  if (t <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i]!;
    if (t >= b[0]) continue;
    const a = keys[i - 1]!;
    const u = (t - a[0]) / (b[0] - a[0]);
    const e = b[2] ?? 'io';
    const k = e === 'io' ? u * u * (3 - 2 * u) : e === 'in' ? u * u : e === 'hit' ? u * u * u : e === 'out' ? 1 - (1 - u) * (1 - u) : u;
    return a[1] + (b[1] - a[1]) * k;
  }
  return keys[keys.length - 1]![1];
}
const within = (t: number, a: number, b: number): boolean => t >= a && t < b;

// ---------------------------------------------------------------------------------------------
// Holding him
// ---------------------------------------------------------------------------------------------

class Goal implements GrappleGoal {
  at = new V();
  turn: THREE.Quaternion | undefined;
  readonly q = new THREE.Quaternion();
  rate = 14;
  max = 6;
  hold = 0;
  add: THREE.Vector3 | null = null;
  readonly knock = new V();
  constructor(readonly bone: number) {}
}

const _x = new V(), _y = new V(), _z = new V(), _a = new V(), _b = new V(), _c = new V(), _p = new V(), _f = new V();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** One man in the player's hands. */
class Hold {
  readonly F = new V();
  readonly R = new V();
  readonly spot = new V();
  /** The way his crown points along the floor. */
  readonly heading = new V();
  readonly goals: Goal[] = [];
  private readonly by = new Map<number, Goal>();
  readonly s: number;
  constructor(readonly api: SceneApi) {
    const { spot, yaw } = api.stand!;
    this.spot.copy(spot);
    this.F.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.R.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.s = api.char.rig.height / 1.85;
  }
  goal(bone: number): Goal {
    let g = this.by.get(bone);
    if (!g) this.by.set(bone, (g = new Goal(bone))), this.goals.push(g);
    return g;
  }
  world(d: number, side: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.spot).addScaledVector(this.F, d).addScaledVector(this.R, side).addScaledVector(UP, y);
  }
  /** Heads his crown `deg` round from straight ahead, to the right. */
  head(deg: number): void {
    this.heading.copy(this.F).multiplyScalar(Math.cos(deg * RAD)).addScaledVector(this.R, Math.sin(deg * RAD));
  }
  /** The way a part's own up points at this pitch. */
  axis(pitch: number, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.heading).multiplyScalar(Math.cos(pitch * RAD)).addScaledVector(UP, Math.sin(pitch * RAD));
  }
  /** A part's turn: pitched up off the floor, then rolled about its own length, then turned (`yaw`) about the upright. */
  turn(pitch: number, roll: number, out: THREE.Quaternion): THREE.Quaternion {
    this.axis(pitch, _y);
    _z.copy(this.heading).multiplyScalar(Math.sin(pitch * RAD)).addScaledVector(UP, -Math.cos(pitch * RAD));
    _x.crossVectors(_y, _z);
    out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    return roll ? out.multiply(_q.setFromAxisAngle(UP, roll * RAD)) : out;
  }
  put(bone: number, p: THREE.Vector3, hold: number, rate = 14, max = 6): Goal {
    const g = this.goal(bone);
    g.at.copy(p);
    g.hold = hold;
    g.rate = rate;
    g.max = max;
    g.turn = undefined;
    return g;
  }
  set(bone: number, p: THREE.Vector3, pitch: number, roll: number, hold: number, rate = 14, max = 6): Goal {
    const g = this.put(bone, p, hold, rate, max);
    g.turn = this.turn(pitch, roll, g.q);
    return g;
  }
  /** A jolt through a part of him. */
  jolt(bone: number, up: number, along = 0, side = 0): void {
    const g = this.goal(bone);
    g.knock.set(0, 0, 0).addScaledVector(UP, up).addScaledVector(this.heading, along).addScaledVector(this.R, side);
    g.add = g.knock;
  }
  free(...bones: number[]): void {
    for (const b of bones) this.goal(b).hold = 0;
  }
  freeAll(): void {
    for (const g of this.goals) g.hold = 0;
  }
  drive(dt: number): void {
    this.api.ctx.gore.grapple?.(this.api.char, this.goals, dt);
    for (const g of this.goals) g.add = null;
  }
  /** The legs and seat jump as the blow goes down him; less each time there is less of him left. */
  kickBack(k: number): void {
    this.jolt(HB.hips, 1.1 * k);
    this.jolt(HB.shinL, 2.6 * k, 0.6 * k);
    this.jolt(HB.shinR, 2.1 * k, 0.9 * k);
    this.jolt(HB.foreArmL, 1.6 * k, 0, 0.9 * k);
    this.jolt(HB.foreArmR, 1.8 * k, 0, -0.9 * k);
  }

  /** While he is dragged round: his arms trail along the floor instead of flying up. */
  trail(t: number, until: number): void {
    const w = t < until ? 0.3 : 0;
    for (const [bone, side] of [[HB.handL, 1], [HB.handR, -1]] as const) {
      _x.crossVectors(this.heading, UP).multiplyScalar(-0.32 * side);
      const g = this.goal(bone);
      g.at.setFromMatrixPosition(this.api.char.bones[HB.chest]!.matrixWorld).add(_x);
      g.at.y = this.spot.y + 0.08;
      g.hold = w;
      g.rate = 8;
      g.max = 4;
    }
  }

  // The hands and the boot, on the screen.
  view(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return this.api.toView(world, out);
  }
  viewDir(from: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    this.api.toView(from, _f);
    this.api.toView(_c.copy(from).addScaledVector(dir, 0.05), out);
    return out.sub(_f).normalize();
  }
  /** A palm on a spot of a bone, in that bone's own axes, taking over from the hand's keys as `w` goes to 1. */
  palm(side: 'L' | 'R', bone: THREE.Object3D, spot: V3, face: V3, fingers: V3, w: number): void {
    if (w <= 0) return;
    bone.updateWorldMatrix(true, false);
    bone.getWorldQuaternion(_q);
    _p.set(spot[0], spot[1], spot[2]).multiplyScalar(this.s).applyMatrix4(bone.matrixWorld);
    const palm = this.viewDir(_p, _a.set(face[0], face[1], face[2]).applyQuaternion(_q), new V());
    const fing = this.viewDir(_p, _b.set(fingers[0], fingers[1], fingers[2]).applyQuaternion(_q), new V());
    this.view(_p, _a);
    wristFrame(_a, palm, fing, _b, _q);
    const h = this.api.hand(side);
    // A long reach down to the floor: the sleeve stays on the shoulder, off the bottom of the screen.
    h.anchorSleeve = true;
    h.relief = 0.45;
    h.position.lerp(_b, w);
    h.quaternion.slerp(_q, w);
  }
}
type V3 = readonly [number, number, number];

const holds = new WeakMap<SceneApi, Hold>();
const holdOf = (api: SceneApi): Hold => {
  let h = holds.get(api);
  if (!h) holds.set(api, (h = new Hold(api)));
  return h;
};

// ---------------------------------------------------------------------------------------------
// Blood and bone
// ---------------------------------------------------------------------------------------------

const _dir = new V(), _at = new V();
/** Blood driven out flat over the floor all round a blow, and a little of it up. */
function burstOut(api: SceneApi, from: THREE.Vector3, amount: number, ways: number): void {
  const { fx } = api.ctx;
  for (let i = 0; i < ways; i++) {
    const a = (i / ways) * Math.PI * 2 + Math.random() * 0.5;
    _dir.set(Math.cos(a), 0.12 + 0.2 * Math.random(), Math.sin(a)).normalize();
    fx.bloodSpray?.(from, _dir, amount * (0.7 + 0.5 * Math.random()), i % 2 === 0);
  }
  fx.bloodHit(from, UP, amount);
}

/** What is left of his face, blow by blow. */
class Face {
  private readonly made;
  private readonly blood = new FaceBlood();
  private jaw: HangingJaw | null = null;
  private readonly socket = new THREE.Group();
  private stage = 0;
  private since = 0;
  constructor(private readonly api: SceneApi) {
    this.made = buildPunchFaces(fitFor(api.char.archetype, api.char.rig.height / 1.85), patchOf(api), api.char);
    this.made.left.visible = this.made.right.visible = false;
  }
  hit(stage: number): void {
    const { api, made } = this;
    const { char, ctx } = api;
    this.stage = stage;
    if (stage === 1) {
      stripHelmet(api);
      char.fold?.(HB.neck);
      char.standIn?.(HB.head, made.bruised, true);
      this.blood.mount(made.bruised);
    } else if (stage === 2) {
      char.standIn?.(HB.head, made.shattered, true);
      this.blood.mount(made.shattered);
      if (char.faceFit) {
        made.shattered.add(this.socket);
        this.socket.scale.setScalar(1 / (made.shattered.scale.x || 1));
        this.socket.updateWorldMatrix(true, false);
        this.jaw = new HangingJaw(1, char.faceFit, 5, 0.9, stumpMaterial({ neck: 0x7f1410, head: 0x5b1a12 }, patchOf(api)), this.socket);
      }
    } else if (stage === 3) made.right.visible = made.left.visible = true;
    api.point('head', _at);
    const face = api.point('chin', new V()).sub(_at).normalize();
    ctx.fx.bloodPunch?.(_at, face, stage > 1);
    ctx.fx.boneFlecks?.(_at, face, 5 * stage);
    ctx.gore.bleedWound?.(char, HB.head, _at, stage > 1 ? 2 : 1, { normal: face, zone: 'faceDent', duration: 14 });
  }
  update(dt: number): void {
    if (this.stage === 0) return;
    this.since += dt;
    this.blood.advance(this.api.ctx.fx, this.since, this.stage > 1 ? this.since - 0.8 : -1);
    if (this.jaw && this.stage < 4) {
      this.socket.updateWorldMatrix(true, false);
      this.jaw.update(this.socket.matrixWorld, dt, this.api.stand!.spot.y);
    }
  }
}

/** His skull broken open where it lies, and the brain out of it. */
function crack(api: SceneApi, dir: THREE.Vector3): void {
  api.point('crown', _at);
  api.ctx.gore.headshot(api.char, {
    amount: 60, type: 'melee', point: _at.clone(), dir: dir.clone(), force: 10, source: 'execute_eliteSmash', region: 'head', bone: HB.head,
  }, undefined, 'partial');
}

// ---------------------------------------------------------------------------------------------
// Hands
// ---------------------------------------------------------------------------------------------

const CLAW = packPose({
  thumb: [0.8, 0.5, 0.42, 0.3], index: [0.4, 0.55, 0.42, 0.14], middle: [0.44, 0.58, 0.44, 0.02], ring: [0.48, 0.6, 0.46, -0.08], pinky: [0.54, 0.62, 0.48, -0.17],
});
const HOOK = packPose({
  thumb: [0.7, 0.3, 0.36, 0.3], index: [0.5, 0.7, 0.5, 0.1], middle: [0.55, 0.74, 0.52, 0.02], ring: [0.58, 0.76, 0.52, -0.06], pinky: [0.62, 0.78, 0.54, -0.12],
});
/** Up from the bottom of the screen, closed on him from `grab` to `loose`, and away before the gun. The frame hook puts them on him. */
function hands(side: 1 | -1, grab: number, loose: number, draw: number, fist: Float32Array): HandKey[] {
  const out: V3 = [0.25 * side, -0.72, -0.36], near: V3 = [0.16 * side, -0.26, -0.42];
  const palm: V3 = [-0.4 * side, -0.3, -0.86], fingers: V3 = [-0.1 * side, 0.7, -0.7];
  return [
    { t: 0, at: { view: out }, palm, fingers, pose: HANDS.relaxed },
    { t: grab, at: { view: near }, palm, fingers, pose: HANDS.open, ease: 'out' },
    { t: grab + 0.1, at: { view: near }, palm, fingers, pose: fist },
    { t: loose, at: { view: near }, palm, fingers, pose: fist },
    { t: loose + 0.1, at: { view: near }, palm, fingers, pose: HANDS.open },
    { t: draw - 0.02, at: { view: out }, palm, fingers, pose: HANDS.relaxed, ease: 'in' },
  ];
}
/** 0..1: the hands are on him. */
const gripOf = (t: number, grab: number, loose: number): number =>
  THREE.MathUtils.smoothstep(t, grab - 0.16, grab) * (1 - THREE.MathUtils.smoothstep(t, loose, loose + 0.14));

const base = {
  bodies: ['downed', 'floor', 'fours'],
  grip: true, long: true, smooth: true,
  ground: { anchor: 'head' },
  allowed: f => f.headWhole,
  props: [], victim: [],
} satisfies Partial<ExecScene>;
const framed = (dist: number, aim: 'head' | 'midChest', drop: number): ExecScene['framing'] => {
  const f = { dist, aim, drop };
  return { downed: f, floor: f, fours: f };
};
const strain = (t: number, k: number): number => k * (Math.sin(t * 61) * 0.6 + Math.sin(t * 97 + 1) * 0.4);

// ---------------------------------------------------------------------------------------------
// 1. The head smash
// ---------------------------------------------------------------------------------------------

const SMASH = { grab: 0.46, hits: [1.12, 1.98, 2.86, 4.0], loose: 4.42, draw: 4.62, length: 4.86 } as const;
const [H1, H2, H3, H4] = SMASH.hits;
/** The head's height, its distance, and its pitch: prone 0, hauled back until he looks at the player 90 and more. */
const smashY: Track = [
  [0, 0.16], [SMASH.grab, 0.15], [0.9, 0.56, 'io'], [0.97, 0.58], [H1, 0.05, 'hit'], [H1 + 0.1, 0.13, 'out'], [H1 + 0.24, 0.1],
  [1.72, 0.57, 'io'], [1.83, 0.6], [H2, 0.05, 'hit'], [H2 + 0.1, 0.12, 'out'], [H2 + 0.3, 0.1],
  [2.6, 0.58, 'io'], [2.71, 0.61], [H3, 0.05, 'hit'], [H3 + 0.09, 0.11, 'out'], [H3 + 0.36, 0.09],
  [3.6, 0.63, 'io'], [3.84, 0.7], [H4, 0.03, 'hit'], [H4 + 0.12, 0.06, 'out'],
];
const smashPitch: Track = [
  [0, 0], [SMASH.grab, 5], [0.9, 118], [0.97, 122], [H1, -8, 'hit'], [H1 + 0.24, 0],
  [1.72, 122], [1.83, 126], [H2, -8, 'hit'], [H2 + 0.3, 0], [2.6, 124], [2.71, 128], [H3, -8, 'hit'], [H3 + 0.36, 0],
  [3.6, 122], [3.84, 132], [H4, -10, 'hit'],
];
const smashD: Track = [[0, 0.66], [0.9, 0.6], [H1, 0.7, 'hit'], [1.72, 0.58], [H2, 0.7, 'hit'], [2.6, 0.58], [H3, 0.7, 'hit'], [3.7, 0.52], [H4, 0.72, 'hit']];
const smashChest: Track = [
  [0, 0], [0.9, 58], [H1, 0, 'hit'], [1.72, 60], [H2, 0, 'hit'], [2.6, 62], [H3, 0, 'hit'], [3.7, 68], [H4, 0, 'hit'],
];
interface SmashState { hold: Hold; face: Face }
const smashes = new WeakMap<SceneApi, SmashState>();

const smash: ExecScene = {
  ...base, id: 'eliteSmash', fov: 74, follow: 0.07,
  length: SMASH.length, killAt: H4, drawAt: SMASH.draw, levelOutAt: SMASH.loose + 0.06,
  aimAfter: true,
  framing: framed(0.66, 'head', 0.84),
  camera: [
    { t: 0 }, { t: SMASH.grab, drop: 0.06, pitch: 0.03 }, { t: 0.95, drop: -0.1, pitch: 0.02 }, { t: H1, drop: 0.14, pitch: -0.05 }, { t: H1 + 0.16, drop: 0.08 },
    { t: 1.8, drop: -0.12, yaw: 0.03 }, { t: H2, drop: 0.15, pitch: -0.05, yaw: -0.03 }, { t: H2 + 0.18, drop: 0.09 },
    { t: 2.68, drop: -0.13, yaw: -0.04 }, { t: H3, drop: 0.16, pitch: -0.06, yaw: 0.03 }, { t: H3 + 0.22, drop: 0.1 },
    { t: 3.8, drop: -0.24, pitch: 0.03 }, { t: H4, drop: 0.19, pitch: -0.07 }, { t: H4 + 0.2, drop: 0.12 }, { t: SMASH.length, drop: -0.72 },
  ],
  left: hands(-1, SMASH.grab, SMASH.loose, SMASH.draw, CLAW),
  right: hands(1, SMASH.grab, SMASH.loose, SMASH.draw, CLAW),
  cues: [
    { t: 0.04, say: 'victim' }, { t: 0.1, sound: 'exec_elite_drag', at: 'midChest', volume: 0.8 },
    { t: SMASH.grab, sound: 'gear_rustle', at: 'head' },
    ...SMASH.hits.flatMap((t, i): Cue[] => [
      { t: t - 0.3, sound: 'gear_rustle', at: 'head', volume: 0.7 + 0.1 * i, pitch: 0.9 },
      { t, call: `hit${i + 1}` }, { t, shake: 0.42 + 0.12 * i }, { t, kick: [-0.05 - 0.012 * i, 0.012 * (i % 2 ? 1 : -1)] }, { t, fov: [4 + i, 0.16] },
      { t, sound: i === 0 ? 'exec_elite_slam_a' : 'exec_elite_slam_b', at: 'head', volume: 1 },
    ]),
    { t: H1, sound: 'vox_pain', at: 'head', volume: 0.7 }, { t: H2, sound: 'stomp_snap', at: 'head', volume: 0.9 },
    { t: H2 + 0.05, sound: 'vox_choke', at: 'head', volume: 0.7 }, { t: H3, sound: 'exec_chop_break', at: 'head', volume: 0.95 },
    { t: H3 + 0.2, sound: 'exec_spear_gurgle', at: 'head', volume: 0.7 },
    { t: H4, sound: 'exec_elite_burst', at: 'head', volume: 1 }, { t: H4 + 0.01, sound: 'stomp_sub', at: 'head', volume: 1 },
    { t: H4 + 0.08, sound: 'exec_bleed_gush', at: 'head', volume: 0.7 },
  ],
  kill: { type: 'melee', region: 'head', at: 'head', dir: [0, -1, 0], force: 20, over: 100 },
  hooks: {
    begin(api) {
      const hold = holdOf(api);
      hold.head(180);
      smashes.set(api, { hold, face: new Face(api) });
    },
    cue(api, name) {
      const s = smashes.get(api);
      const n = Number(name.slice(3));
      if (!s || !n) return;
      if (n < 4) s.face.hit(n);
      s.hold.kickBack([1, 0.85, 0.5, 0.9][n - 1]!);
      api.point('head', _at);
      _at.y = Math.max(_at.y, api.stand!.spot.y + 0.06);
      burstOut(api, _at, 0.5 + 0.35 * n, 3 + 2 * n);
      if (n > 2) api.silence?.();
    },
    killed(api) {
      const s = smashes.get(api);
      if (s) crack(api, _dir.copy(s.hold.F).multiplyScalar(0.55).addScaledVector(UP, -0.83).normalize());
    },
    frame(api, t, dt) {
      const s = smashes.get(api);
      if (!s) return;
      const { hold: h } = s;
      s.face.update(dt);
      const grip = gripOf(t, SMASH.grab, SMASH.loose);
      const lifting = within(t, H1 + 0.24, 1.83) || within(t, H2 + 0.3, 2.71) || within(t, H3 + 0.36, 3.84);
      const pitch = at(smashPitch, t), chest = at(smashChest, t);
      // Struck, he is the floor's for a moment: the hands ride the bounce.
      const struck = SMASH.hits.some(x => within(t, x, x + 0.07));
      const haul = t < SMASH.grab;
      h.world(at(smashD, t), strain(t, lifting ? 0.006 : 0), Math.max(0.05, at(smashY, t)) * h.s, _a);
      const falling = SMASH.hits.some(x => within(t, x - 0.17, x));
      if (t < SMASH.loose) {
        h.set(HB.head, _a, pitch, 0, struck ? 0.25 : haul ? 0.6 : 0.95, falling ? 40 : 16, falling ? 15 : 4.5);
        h.axis(chest, _b).multiplyScalar(-0.36 * h.s).add(_a);
        _b.y = Math.max(_b.y, h.spot.y + 0.14 * h.s);
        h.set(HB.chest, _b, chest, 0, struck ? 0.15 : haul ? 0.6 : 0.5, falling ? 26 : 13, falling ? 9 : 4.5);
        h.world(at(smashD, t) + 0.72 * h.s, 0, 0.13 * h.s, _b);
        h.set(HB.hips, _b, 0, 0, struck ? 0.05 : haul ? 0.55 : 0.28, 10, 4.5);
        // He is not done: his hands come up for the wrists that have him. Not after the third.
        const fight = lifting && t < H3 ? 0.4 : 0;
        for (const [bone, side] of [[HB.handL, 1], [HB.handR, -1]] as const) {
          _b.copy(_a).addScaledVector(h.F, -0.1).addScaledVector(h.R, side * (0.17 + strain(t + side, 0.02))).addScaledVector(UP, 0.12);
          h.put(bone, _b, fight, 9, 4);
        }
        if (haul) h.trail(t, SMASH.grab);
      } else h.freeAll();
      h.drive(dt);
      const head = api.char.bones[HB.head]!;
      // Palms over the crown and down its back, on either side: they push it down and pull it up by the same grip.
      h.palm('L', head, [-0.062, 0.165, -0.045], [0.5, -0.72, 0.48], [0.25, 0.5, -0.83], grip);
      h.palm('R', head, [0.062, 0.165, -0.045], [-0.5, -0.72, 0.48], [-0.25, 0.5, -0.83], grip);
    },
  },
};

// ---------------------------------------------------------------------------------------------
// 2. The press
// ---------------------------------------------------------------------------------------------

const PRESS = { s1: 0.68, s2: 1.36, grab: 1.86, on: 2.14, pop: 3.72, twist: 3.92, off: 4.6, loose: 4.0, draw: 4.86, length: 5.1 } as const;
/** How far his head is gone under the boot: it gives in jerks, each one a crack. */
const CRACKS = [2.42, 2.72, 2.96, 3.15, 3.3, 3.42, 3.52, 3.6] as const;
const squash = (t: number): number => {
  let n = 0;
  for (const c of CRACKS) n += THREE.MathUtils.smoothstep(t, c, c + 0.07);
  return (n / CRACKS.length) * 0.7 + 0.3 * THREE.MathUtils.clamp((t - PRESS.on) / (PRESS.pop - PRESS.on), 0, 1);
};
interface PressState { hold: Hold; popped: boolean; at: THREE.Vector3 }
const presses = new WeakMap<SceneApi, PressState>();
const legHip = new V(), legSole = new V(), legPole = new V(), legToe = new V(), legUp = new V(), soleW = new V();

const press: ExecScene = {
  ...base, id: 'elitePress', fov: 76, follow: 0.08,
  length: PRESS.length, killAt: PRESS.pop, drawAt: PRESS.draw, levelOutAt: PRESS.off,
  aimAfter: true,
  framing: framed(0.6, 'head', 0.12),
  camera: [
    { t: 0 }, { t: PRESS.s1 - 0.12, drop: -0.05, pitch: 0.05 }, { t: PRESS.s1, drop: 0.1, pitch: -0.05 }, { t: PRESS.s1 + 0.2, drop: 0.02 },
    { t: PRESS.s2 - 0.13, drop: -0.08, pitch: 0.07 }, { t: PRESS.s2, drop: 0.13, pitch: -0.07 },
    // A beat: he is still moving. Then down for the arm, and back against it.
    { t: PRESS.s2 + 0.26, drop: 0.02, pitch: 0.02 }, { t: PRESS.grab, drop: 0.3, pitch: 0.16, yaw: 0.1 }, { t: PRESS.on, drop: 0.12, pitch: 0.1, yaw: 0.05 },
    { t: 3.1, drop: 0.2, pitch: 0.06, yaw: 0.02 }, { t: PRESS.pop - 0.04, drop: 0.26, pitch: 0.05 }, { t: PRESS.pop + 0.1, drop: 0.36, pitch: -0.02 },
    { t: PRESS.twist, drop: 0.24 }, { t: 4.12, drop: 0.28, yaw: 0.06 }, { t: 4.36, drop: 0.28, yaw: -0.06 }, { t: PRESS.off, drop: 0.12 }, { t: PRESS.length, drop: -0.12 },
  ],
  left: hands(-1, PRESS.grab, PRESS.loose, PRESS.draw, HANDS.grip),
  right: hands(1, PRESS.grab, PRESS.loose, PRESS.draw, HANDS.grip),
  cues: [
    { t: 0.04, say: 'victim' }, { t: 0.08, sound: 'exec_elite_drag', at: 'midChest', volume: 0.7 },
    ...([PRESS.s1, PRESS.s2] as const).flatMap((t, i): Cue[] => [
      { t: t - STOMP_FINISHER_TIMING.impactAt, call: 'stomp' },
      { t, call: 'dent' }, { t, shake: 0.4 + 0.15 * i }, { t, kick: [-0.06, 0] }, { t, sound: 'exec_elite_slam_a', at: 'head', volume: 0.95, pitch: 1.06 - 0.1 * i },
      { t: t + 0.04, sound: 'vox_pain', at: 'head', volume: 0.6, pitch: 0.9 },
    ]),
    { t: PRESS.grab, sound: 'gear_rustle', at: 'forearmR' }, { t: PRESS.on - 0.02, sound: 'exec_elite_creak', at: 'head', volume: 0.8 },
    { t: PRESS.pop - 1.9, sound: 'exec_elite_press', at: 'head', volume: 1 },
    { t: 2.5, sound: 'vox_choke', at: 'head', volume: 0.7 },
    ...CRACKS.flatMap((t, i): Cue[] => [
      { t, sound: i % 3 === 1 ? 'exec_neck_snap' : 'bone_snap', at: 'head', volume: 0.35 + 0.07 * i, pitch: 1.15 - 0.05 * i }, { t, shake: 0.08 + 0.03 * i }, { t, call: 'ooze' },
    ]),
    { t: PRESS.pop, sound: 'exec_elite_burst', at: 'head', volume: 1 }, { t: PRESS.pop, sound: 'stomp_sub', at: 'head', volume: 1 },
    { t: PRESS.pop, shake: 0.6 }, { t: PRESS.pop, kick: [-0.08, 0.02] }, { t: PRESS.pop, fov: [6, 0.18] },
    { t: PRESS.twist + 0.02, sound: 'exec_elite_grind', at: 'player', volume: 1 },
  ],
  kill: { type: 'melee', region: 'head', at: 'head', dir: [0, -1, 0], force: 40, over: 100, headBurst: true },
  hooks: {
    begin(api) {
      const hold = holdOf(api);
      hold.head(120);
      presses.set(api, { hold, popped: false, at: new V() });
    },
    cue(api, name) {
      const s = presses.get(api);
      if (!s) return;
      if (name === 'stomp') api.ctx.viewmodel.kick?.('stomp', STOMP_FINISHER_TIMING.duration, 0);
      if (name === 'dent') {
        s.hold.kickBack(1);
        s.hold.jolt(HB.head, -3);
        api.point('head', _at);
        api.ctx.fx.impact(_at, UP, 'metal', 1.1);
        api.ctx.fx.sparks?.(_at, UP, 10, 0xffe4a8);
        api.ctx.fx.bloodHit(_at, UP, 0.5);
      }
      if (name === 'ooze') {
        api.point('head', _at);
        const a = Math.random() * Math.PI * 2;
        api.ctx.fx.bloodSpray?.(_at, _dir.set(Math.cos(a), 0.15, Math.sin(a)).normalize(), 0.6);
        s.hold.jolt(HB.shinL, 0.9);
        s.hold.jolt(HB.shinR, 0.7, 0.5);
      }
    },
    killed(api) {
      const s = presses.get(api);
      if (!s) return;
      s.popped = true;
      api.char.bones[HB.head]?.scale.set(1, 1, 1);
      _at.copy(s.at);
      _at.y = s.hold.spot.y + 0.05;
      burstOut(api, _at, 1.7, 12);
      api.ctx.gore.poolBlood?.(_at.x, _at.y - 0.05, _at.z, 0.5);
      s.hold.kickBack(0.8);
    },
    frame(api, t, dt) {
      const s = presses.get(api);
      if (!s) return;
      const { hold: h } = s;
      const give = squash(t);
      const head = api.char.bones[HB.head]!;
      if (!s.popped) {
        // Lying on his front with his face turned to the player, the near arm to hand.
        const haulUp = THREE.MathUtils.smoothstep(t, PRESS.grab, PRESS.on);
        h.world(0.62, 0.12, (0.13 - 0.05 * give) * h.s, _a);
        const firm = t < 0.45 ? 0.6 : t > PRESS.on ? 0.95 : 0.35;
        h.set(HB.head, _a, 0, -78, firm, 14, 5);
        _b.copy(_a).addScaledVector(h.heading, -0.36 * h.s);
        // The pull has his shoulder off the floor while his head is pinned to it.
        _b.addScaledVector(h.F, -0.06 * haulUp).y = h.spot.y + (0.15 + 0.2 * haulUp) * h.s;
        h.set(HB.chest, _b, -12 * haulUp, 40 * haulUp, t < 0.45 ? 0.6 : 0.6, 12, 5);
        _b.addScaledVector(h.heading, -0.36 * h.s).y = h.spot.y + 0.13 * h.s;
        h.set(HB.hips, _b, 0, 0, t < 0.45 ? 0.55 : 0.1, 10, 5);
        // The skull goes sideways under the boot: across his head, which is up and down as he lies.
        if (t > PRESS.on) head.scale.set(1 - 0.46 * give, 1 + 0.14 * give, 1 + 0.2 * give);
        api.point('head', s.at);
      }
      const grip = gripOf(t, PRESS.grab, PRESS.loose);
      // His arm hauled up toward the player's chest, harder as the boot goes down; it drops when they let go.
      const pull = THREE.MathUtils.smoothstep(t, PRESS.grab, PRESS.on);
      if (grip > 0.5) {
        h.world(0.4 - 0.2 * pull - 0.05 * give, -0.26 + strain(t, 0.008), 0.42 + 0.42 * pull + 0.06 * give, _b);
        h.put(HB.handR, _b, 1, 14, 6);
      } else {
        h.free(HB.handR);
        if (within(t, PRESS.grab - 0.3, PRESS.grab)) h.put(HB.handR, h.world(0.46, -0.16, 0.42, _b), 0.5, 9, 4);
      }
      if (t < 0.45) h.trail(t, 0.45);
      if (s.popped) h.free(HB.head, HB.chest, HB.hips);
      h.drive(dt);
      const wrist = api.char.bones[HB.handR]!;
      h.palm('L', wrist, [0.0, 0.09, 0.03], [0.2, 0, -1], [1, 0.1, 0.2], grip);
      h.palm('R', wrist, [0.0, 0.01, -0.03], [-0.2, 0, 1], [-1, 0.1, -0.2], grip);

      // The boot, sideways across his head.
      if (t < PRESS.on - 0.3 || t > PRESS.off + 0.2) return;
      api.ctx.viewmodel.cancelKick?.();
      const down = THREE.MathUtils.smoothstep(t, PRESS.on - 0.3, PRESS.on);
      const lift = THREE.MathUtils.smoothstep(t, PRESS.off - 0.1, PRESS.off + 0.2);
      const top = s.popped ? 0.035 : 0.23 - 0.13 * give;
      soleW.copy(s.at);
      soleW.y = h.spot.y + top * h.s + 0.35 * (1 - down) + 0.3 * lift;
      soleW.addScaledVector(h.F, -0.12 * (1 - down) - 0.4 * lift);
      // Out goes the last of him: the heel grinds one way and back, as on an insect.
      const bug = at([[PRESS.twist, 0], [4.14, 34], [4.4, -26], [PRESS.off, 6]], t) * RAD;
      legToe.copy(h.F).multiplyScalar(Math.cos(1.0 + bug)).addScaledVector(h.R, Math.sin(1.0 + bug));
      h.viewDir(soleW, _b.copy(h.F).multiplyScalar(Math.cos(1.0 + bug)).addScaledVector(h.R, Math.sin(1.0 + bug)), legToe);
      h.viewDir(soleW, UP, legUp);
      h.view(soleW, legSole);
      h.view(h.world(-0.12, 0.24, 0.8 - 0.08 * give, _b), legHip);
      h.viewDir(soleW, _b.copy(h.F).multiplyScalar(0.35).addScaledVector(h.R, 0.8).addScaledVector(UP, 0.35), legPole);
      api.ctx.viewmodel.poseExecLeg?.('R', legHip, legSole, legPole, legToe, undefined, legUp);
    },
    end(api) {
      api.char.bones[HB.head]?.scale.set(1, 1, 1);
      api.ctx.viewmodel.cancelKick?.();
    },
  },
};

// ---------------------------------------------------------------------------------------------
// 3. The head rip
// ---------------------------------------------------------------------------------------------

const RIP = { grab: 0.72, tear: 2.05, out: 3.3, look: 3.62, wind: 4.02, toss: 4.2, draw: 4.62, length: 4.86 } as const;
const ripY: Track = [[0, 0.15], [RIP.grab, 0.15], [1.2, 0.36], [1.35, 0.33], [RIP.tear, 0.44], [2.5, 0.52], [2.6, 0.5], [3.05, 0.66], [3.18, 0.64], [RIP.out, 1.02, 'out'], [RIP.look, 1.08], [RIP.wind, 1.02], [RIP.toss, 1.16, 'in']];
const ripD: Track = [[0, 0.6], [RIP.grab, 0.6], [RIP.tear, 0.52], [3.18, 0.44], [RIP.out, 0.5], [RIP.look, 0.56], [RIP.wind, 0.5], [RIP.toss, 0.56]];
const ripS: Track = [[0, 0], [RIP.look, 0.02], [RIP.wind, -0.16], [RIP.toss, 0.3, 'in']];
const ripPitch: Track = [[0, 0], [RIP.grab, 6], [1.2, 78], [RIP.tear, 104], [3.18, 118], [RIP.out, 92], [RIP.look, 84]];
/** Turned to look back at the player once it is his. */
const ripRoll: Track = [[0, 0], [1.2, 4], [1.6, -14], [RIP.tear, 10], [2.6, -20], [3.18, 14], [RIP.out, 40], [RIP.look, 168], [RIP.toss, 200]];

/** The last wet strings between a neck and a head coming off it: each holds, thins and lets go in its own time. */
class Strings {
  readonly mesh: THREE.Mesh;
  private static readonly N = 11;
  private static readonly RINGS = 9;
  private static readonly SIDES = 5;
  private readonly pos: THREE.BufferAttribute;
  constructor(scene: THREE.Object3D) {
    const { N, RINGS, SIDES } = Strings;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(N * RINGS * SIDES * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    const index: number[] = [];
    for (let n = 0; n < N; n++) for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < SIDES; j++) {
      const a = (n * RINGS + i) * SIDES + j, b = (n * RINGS + i) * SIDES + (j + 1) % SIDES;
      index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: 0x7a0d0c, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.2, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.name = 'elite:strings';
    scene.add(this.mesh);
  }
  /** `pull` 0..1 through the tear; from the neck's cut at `a` to the head's at `b`. */
  draw(a: THREE.Vector3, b: THREE.Vector3, F: THREE.Vector3, R: THREE.Vector3, pull: number, t: number): void {
    const { N, RINGS, SIDES } = Strings;
    let k = 0;
    for (let n = 0; n < N; n++) {
      const ang = (n / N) * Math.PI * 2 + 0.7 * Math.sin(n * 3.1);
      const cr = Math.cos(ang) * 0.045, cf = Math.sin(ang) * 0.045;
      const gone = 0.35 + 0.65 * ((n * 7) % N) / (N - 1);
      const torn = Math.max(0, pull - gone) * 7;
      for (let i = 0; i < RINGS; i++) {
        const u = i / (RINGS - 1);
        // Torn, the two ends draw back from the middle and hang.
        const v = torn > 0 ? (u < 0.5 ? u * Math.max(0.25, 1 - torn) : 1 - (1 - u) * Math.max(0.25, 1 - torn)) : u;
        _a.lerpVectors(a, b, v).addScaledVector(R, cr).addScaledVector(F, cf);
        _a.y -= Math.sin(v * Math.PI) * (torn > 0 ? 0.05 : 0.018 * (n % 3));
        _a.addScaledVector(R, 0.004 * Math.sin(t * 40 + n * 2 + u * 5));
        const mid = 1 - 0.72 * Math.min(1, pull / gone) * Math.sin(u * Math.PI);
        const r = (0.0035 + 0.0035 * ((n * 5) % 4) / 3) * mid * (torn > 0 && Math.abs(u - 0.5) < 0.13 ? 0 : 1);
        for (let j = 0; j < SIDES; j++) {
          const s = (j / SIDES) * Math.PI * 2;
          this.pos.setXYZ(k++, _a.x + R.x * Math.cos(s) * r + F.x * Math.sin(s) * r, _a.y, _a.z + R.z * Math.cos(s) * r + F.z * Math.sin(s) * r);
        }
      }
    }
    this.pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
interface RipState { hold: Hold; off: boolean; gone: boolean; strings: Strings | null; spine: NeckChain | null; readonly last: THREE.Vector3; readonly q: THREE.Quaternion }
const rips = new WeakMap<SceneApi, RipState>();
const neckW = new V(), stubW = new V(), vel = new V();

const rip: ExecScene = {
  ...base, id: 'eliteHeadRip', fov: 74, follow: 0.1,
  length: RIP.length, killAt: RIP.tear, drawAt: RIP.draw, levelOutAt: RIP.toss + 0.1,
  framing: framed(0.6, 'head', 0.34),
  camera: [
    { t: 0 }, { t: 0.34, drop: -0.1, pitch: 0.04 }, { t: 0.46, drop: 0.08, pitch: -0.02 }, { t: RIP.grab, drop: 0.3, pitch: 0.06 },
    { t: 1.2, drop: 0.2, pitch: 0.05, yaw: 0.02 }, { t: 1.6, drop: 0.24, yaw: -0.03 }, { t: RIP.tear, drop: 0.16, pitch: 0.06, yaw: 0.02 },
    { t: 2.6, drop: 0.14, pitch: 0.1, yaw: -0.03 }, { t: 3.18, drop: 0.1, pitch: 0.16 }, { t: RIP.out, drop: -0.1, pitch: 0.52 },
    { t: RIP.look, drop: -0.08, pitch: 0.56 }, { t: RIP.wind, drop: -0.06, pitch: 0.52, yaw: 0.05 }, { t: RIP.toss, drop: -0.08, pitch: 0.5, yaw: -0.14 },
    { t: RIP.length, drop: -0.34, pitch: 0.1 },
  ],
  left: hands(-1, RIP.grab, RIP.look + 0.05, RIP.draw, HOOK),
  right: hands(1, RIP.grab, RIP.toss, RIP.draw, HOOK),
  cues: [
    { t: 0.04, say: 'victim' }, { t: 0.08, sound: 'exec_elite_drag', at: 'midChest', volume: 0.75 },
    { t: 0.46, sound: 'player_footstep', at: 'player', volume: 1 }, { t: 0.46, sound: 'exec_elite_slam_a', at: 'midChest', volume: 0.45, pitch: 0.85 }, { t: 0.46, shake: 0.2 }, { t: 0.46, call: 'mount' },
    { t: RIP.grab, sound: 'gear_rustle', at: 'head' }, { t: 0.95, sound: 'exec_head_strain', at: 'head', volume: 0.8 }, { t: 1.3, sound: 'vox_choke', at: 'head', volume: 0.8 },
    { t: 1.5, sound: 'exec_elite_creak', at: 'head', volume: 0.7 }, { t: 1.62, sound: 'bone_snap', at: 'head', volume: 0.6 }, { t: 1.62, shake: 0.14 },
    { t: 1.86, sound: 'exec_neck_snap', at: 'head', volume: 0.8 }, { t: 1.86, shake: 0.2 },
    { t: RIP.tear, call: 'tear' }, { t: RIP.tear, sound: 'exec_head_pop', at: 'collar', volume: 0.8 }, { t: RIP.tear, shake: 0.25 },
    { t: RIP.out - 1.775, sound: 'exec_elite_tear', at: 'collar', volume: 1 }, { t: 2.3, sound: 'exec_bleed_gush', at: 'collar', volume: 0.6 },
    { t: 2.52, sound: 'bone_snap', at: 'collar', volume: 0.5, pitch: 0.85 }, { t: 2.86, sound: 'bone_snap', at: 'collar', volume: 0.6, pitch: 0.75 },
    { t: 2.52, shake: 0.12 }, { t: 2.86, shake: 0.15 },
    { t: RIP.out - 0.1, sound: 'exec_head_rip', at: 'collar', volume: 1 }, { t: RIP.out - 0.1, call: 'loose' }, { t: RIP.out - 0.1, shake: 0.5 }, { t: RIP.out - 0.1, kick: [0.07, 0.02] },
    { t: RIP.toss, call: 'toss' }, { t: RIP.toss + 0.44, sound: 'exec_elite_drop', at: 'player', volume: 0.55 },
  ],
  kill: { type: 'melee', region: 'head', at: 'collar', dir: [0, 1, 0], force: 4, over: 80 },
  hooks: {
    begin(api) {
      const hold = holdOf(api);
      hold.head(0);
      rips.set(api, { hold, off: false, gone: false, strings: null, spine: null, last: new V(), q: new THREE.Quaternion() });
    },
    cue(api, name) {
      const s = rips.get(api);
      if (!s) return;
      if (name === 'mount') {
        s.hold.jolt(HB.chest, -1.5);
        s.hold.jolt(HB.shinL, 1.8);
        s.hold.jolt(HB.shinR, 1.5);
      } else if (name === 'tear' && !s.off) {
        api.silence?.();
        api.sever('head');
        s.off = true;
        const loose = looseOf(api);
        const bone = loose?.piece?.bones?.[HB.head];
        if (bone) {
          s.spine = new NeckChain(1);
          s.spine.scale.setScalar(0.6 * s.hold.s);
          s.spine.position.set(0, -0.06 * s.hold.s, -0.018 * s.hold.s);
          bone.add(s.spine);
          s.strings = new Strings(api.ctx.render.scene);
        }
        api.point('collar', _at);
        api.ctx.fx.bloodSpray?.(_at, _dir.copy(s.hold.F).addScaledVector(UP, 0.4).normalize(), 1.1, true);
      } else if (name === 'loose') {
        neckW.setFromMatrixPosition(api.char.bones[HB.neck]!.matrixWorld);
        burstOut(api, neckW, 1.1, 6);
        api.ctx.fx.bloodJet?.(neckW, _dir.copy(s.hold.F).multiplyScalar(0.6).addScaledVector(UP, 0.8).normalize(), 1.4);
        s.hold.kickBack(0.6);
      } else if (name === 'toss') letGo(api, s);
    },
    frame(api, t, dt) {
      const s = rips.get(api);
      if (!s) return;
      const { hold: h } = s;
      const shake = within(t, 1.0, 3.18) ? 0.007 : 0.002;
      h.world(at(ripD, t), at(ripS, t) + strain(t, shake), (at(ripY, t) + strain(t + 3, shake)) * h.s, _p);
      const target = _p.clone();
      const pitch = at(ripPitch, t), roll = at(ripRoll, t);
      const set = t < RIP.grab ? 0.6 : 0.9;
      if (!s.off) h.set(HB.head, target, pitch, roll, set, 14, 5);
      else h.free(HB.head);
      if (t < RIP.toss) {
        // The boot holds his shoulders down; the pull still arches him under it.
        h.world(0.24, 0, (0.14 + 0.05 * THREE.MathUtils.smoothstep(t, 1, RIP.tear) * (t < RIP.out - 0.1 ? 1 : 0)) * h.s, _b);
        h.set(HB.chest, _b, t < RIP.out - 0.1 ? 8 : 0, 0, set, 14, 5);
        h.set(HB.hips, h.world(-0.12, 0, 0.13 * h.s, _b), 0, 0, t < RIP.grab ? 0.55 : 0.2, 10, 5);
        // His hands scrabble at the floor until his neck goes.
        const claw = t > RIP.grab && t < 1.86 ? 0.35 : 0;
        for (const [b, side] of [[HB.handL, -1], [HB.handR, 1]] as const) h.put(b, h.world(0.62 + strain(t * 0.35 + side, 0.12), side * 0.34, 0.05, _b), claw, 9, 4);
        if (t < RIP.grab) h.trail(t, RIP.grab);
      } else h.freeAll();
      h.drive(dt);

      const grip = gripOf(t, RIP.grab, RIP.toss), gripL = gripOf(t, RIP.grab, RIP.look + 0.05);
      let bone: THREE.Object3D = api.char.bones[HB.head]!;
      if (s.off) {
        const loose = looseOf(api);
        const held = loose?.piece?.bones?.[HB.head];
        if (held) bone = held;
        if (!s.gone) {
          h.turn(pitch, roll, s.q);
          if (looseLive(loose) && loose.rag?.parts && api.limb) {
            api.ctx.gore.holdPart?.(api.limb, target);
            for (const part of loose.rag.parts) {
              if (part.bone !== HB.head) continue;
              part.body.setTranslation(target, true);
              part.body.setRotation(s.q, true);
              part.body.setLinvel(_c.set(0, 0, 0), true);
              part.body.setAngvel(_c, true);
            }
            loose.rag.poseFresh = false;
            loose.rag.drive?.();
          }
          if (dt > 0) vel.subVectors(target, s.last).divideScalar(dt).clampLength(0, 8);
          s.last.copy(target);
        }
        neckW.setFromMatrixPosition(api.char.bones[HB.neck]!.matrixWorld);
        bone.updateWorldMatrix(true, false);
        stubW.set(0, -0.05 * h.s, -0.012 * h.s).applyMatrix4(bone.matrixWorld);
        const pull = THREE.MathUtils.clamp((t - RIP.tear) / (RIP.out - 0.1 - RIP.tear), 0, 1);
        if (s.spine && t < RIP.out - 0.1) s.spine.extract(neckW, 0.05 + pull);
        else if (s.spine && t < RIP.toss) s.spine.swing(s.q, api.char.bones[HB.chest]!.getWorldQuaternion(_q), t - RIP.out + 0.1, 0);
        if (s.strings && t < RIP.out + 0.12) s.strings.draw(neckW, stubW, h.F, h.R, pull + (t >= RIP.out - 0.1 ? 0.3 : 0), t);
        else if (s.strings) s.strings.dispose(), (s.strings = null);
        if (Math.random() < 0.35 && t < RIP.toss) api.ctx.fx.bloodDrip?.(stubW, _c.set(0, -0.5, 0), 1, true);
      }
      h.palm('L', bone, [-0.088, -0.005, 0.03], [0.62, 0.78, -0.05], [0.25, 0.1, 0.96], gripL);
      h.palm('R', bone, [0.088, -0.005, 0.03], [-0.62, 0.78, -0.05], [-0.25, 0.1, 0.96], grip);

      // One boot on his shoulders the whole way.
      if (within(t, 0.24, RIP.toss)) {
        const down = THREE.MathUtils.smoothstep(t, 0.24, 0.46);
        api.point('back', soleW);
        soleW.addScaledVector(UP, 0.03 + 0.3 * (1 - down)).addScaledVector(h.R, -0.17);
        h.viewDir(soleW, h.F, legToe);
        h.viewDir(soleW, UP, legUp);
        h.view(soleW, legSole);
        h.view(h.world(-0.38, -0.26, 0.42, _b), legHip);
        h.viewDir(soleW, _b.copy(h.F).multiplyScalar(0.15).addScaledVector(h.R, -0.3).addScaledVector(UP, 0.9), legPole);
        api.ctx.viewmodel.poseExecLeg?.('L', legHip, legSole, legPole, legToe, undefined, legUp);
      } else if (t >= RIP.toss) api.ctx.viewmodel.cancelKick?.();
    },
    end(api) {
      const s = rips.get(api);
      if (!s) return;
      letGo(api, s);
      s.strings?.dispose();
      s.strings = null;
      api.ctx.viewmodel.cancelKick?.();
    },
  },
};
/** Tossed aside, off to the right, turning over. */
function letGo(api: SceneApi, s: RipState): void {
  if (!s.off || s.gone) return;
  s.gone = true;
  vel.multiplyScalar(0.3).addScaledVector(s.hold.R, 2.9).addScaledVector(s.hold.F, 1.5).addScaledVector(UP, 1.3);
  api.holdLimb(null, vel);
  const loose = looseOf(api);
  if (looseLive(loose) && loose.rag?.parts) for (const p of loose.rag.parts) p.body.setAngvel(_c.set(5, 3, -7), true);
}

// ---------------------------------------------------------------------------------------------
// 4. The body slam
// ---------------------------------------------------------------------------------------------

const SLAM = { grab: 0.62, up: 1.85, top: 2.16, hit: 2.52, loose: 2.92, draw: 3.62, length: 3.9 } as const;
const slamPitch: Track = [[0, 0], [SLAM.grab, 4], [1.25, 52], [SLAM.up, 88], [SLAM.top, 100], [SLAM.hit - 0.07, -4, 'in']];
const slamHipsY: Track = [[0, 0.14], [SLAM.grab, 0.2], [1.1, 0.52], [1.25, 0.5], [SLAM.up, 1.0], [SLAM.top, 1.12], [SLAM.hit - 0.05, 0.12, 'in']];
const slamHipsD: Track = [[0, 0.42], [SLAM.grab, 0.42], [SLAM.up, 0.46], [SLAM.top, 0.4], [SLAM.hit - 0.05, 0.86, 'in']];
interface SlamState { hold: Hold }
const slams = new WeakMap<SceneApi, SlamState>();

const slam: ExecScene = {
  ...base, id: 'eliteSlam', fov: 78, follow: 0.08,
  length: SLAM.length, killAt: SLAM.hit, drawAt: SLAM.draw, levelOutAt: 3.4,
  aimAfter: true,
  framing: framed(0.7, 'midChest', 0.5),
  camera: [
    { t: 0 }, { t: SLAM.grab, drop: 0.2 }, { t: 1.2, drop: 0.12, yaw: 0.04 }, { t: SLAM.up, drop: -0.18, pitch: 0.06, yaw: -0.03 }, { t: SLAM.top, drop: -0.26, pitch: 0.16 },
    { t: SLAM.hit, drop: 0.38, pitch: -0.08 }, { t: SLAM.hit + 0.1, drop: 0.44, pitch: -0.12 }, { t: SLAM.loose, drop: 0.3 }, { t: 3.35, drop: 0 }, { t: SLAM.length, drop: -0.5 },
  ],
  left: hands(-1, SLAM.grab, SLAM.loose - 0.2, SLAM.draw, CLAW),
  right: hands(1, SLAM.grab, SLAM.loose - 0.2, SLAM.draw, CLAW),
  cues: [
    { t: 0.04, say: 'victim' }, { t: 0.06, sound: 'exec_elite_drag', at: 'midChest', volume: 0.8 },
    { t: SLAM.grab, sound: 'gear_rustle', at: 'midChest' }, { t: SLAM.grab + 0.08, sound: 'exec_elite_lift', at: 'midChest', volume: 1 },
    { t: 1.3, sound: 'vox_choke', at: 'head', volume: 0.7 }, { t: 1.55, sound: 'exec_elite_creak', at: 'midChest', volume: 0.5 },
    { t: SLAM.top + 0.06, sound: 'katana_dash', at: 'player', volume: 0.5, pitch: 0.6 },
    { t: SLAM.hit, sound: 'exec_elite_body', at: 'midChest', volume: 1 }, { t: SLAM.hit, sound: 'stomp_sub', at: 'midChest', volume: 1 },
    { t: SLAM.hit + 0.01, sound: 'exec_elite_burst', at: 'head', volume: 0.95 }, { t: SLAM.hit + 0.06, sound: 'exec_bleed_gush', at: 'midChest', volume: 0.7 },
    { t: SLAM.hit, shake: 1 }, { t: SLAM.hit, kick: [-0.12, 0.02] }, { t: SLAM.hit, fov: [9, 0.24] },
  ],
  kill: { type: 'melee', region: 'chest', at: 'midChest', dir: [0, -1, 0], force: 30, over: 200 },
  hooks: {
    begin(api) {
      const hold = holdOf(api);
      hold.head(0);
      slams.set(api, { hold });
    },
    killed(api) {
      const s = slams.get(api);
      if (!s) return;
      const { hold: h } = s;
      const { gore, fx } = api.ctx;
      const chest = api.point('midChest', new V()), belly = api.point('belly', new V()), head = api.point('head', new V());
      // His plates go first, all along him; then what they were holding in.
      for (const p of [head, chest]) api.burstPlatesAlong?.(_a.copy(p).addScaledVector(UP, 0.3).clone(), _b.copy(p).addScaledVector(UP, -0.25).clone(), UP);
      gore.kneeBurstHead?.(api.char, _dir.copy(h.F).addScaledVector(UP, 0.5).normalize());
      const blow = (point: THREE.Vector3, bone: number, region: 'chest' | 'abdomen'): void => gore.blowOut?.(api.char, {
        amount: 400, type: 'melee', point: point.clone(), dir: UP.clone().negate(), force: 60, source: 'execute_eliteSlam', region, bone,
      });
      blow(_c.copy(chest).addScaledVector(UP, 0.13), HB.chest, 'chest');
      gore.tearOpen?.(api.char, _a.copy(belly).addScaledVector(h.R, -0.16), _b.copy(belly).addScaledVector(h.R, 0.16), {
        amount: 0, type: 'slash', point: belly.clone(), dir: h.R.clone(), force: 30, source: 'execute_eliteSlam', region: 'abdomen', bone: HB.spine,
      });
      const y = h.spot.y + 0.06;
      for (const [p, k, n] of [[head, 1.8, 12], [chest, 1.6, 12], [belly, 1.2, 8]] as const) {
        _at.set(p.x, y, p.z);
        burstOut(api, _at, k, n);
        gore.poolBlood?.(p.x, h.spot.y, p.z, 0.45);
      }
      fx.bloodMist(chest, 0.6);
      fx.boneFlecks?.(chest, UP, 14);
      h.kickBack(1.3);
    },
    frame(api, t, dt) {
      const s = slams.get(api);
      if (!s) return;
      const { hold: h } = s;
      const pitch = at(slamPitch, t);
      const falling = within(t, SLAM.top, SLAM.hit), up = within(t, SLAM.grab, SLAM.top);
      if (t < SLAM.hit) {
        const wob = up ? strain(t, 0.009) : 0;
        h.world(at(slamHipsD, t), wob, at(slamHipsY, t) * h.s, _p);
        const hips = _p.clone();
        const firm = t < SLAM.grab ? 0.6 : 0.95;
        h.set(HB.hips, hips, pitch, 0, firm, falling ? 60 : 14, falling ? 18 : 5);
        h.axis(pitch, _b).multiplyScalar(0.34 * h.s).add(hips);
        _b.y = Math.max(_b.y, h.spot.y + 0.1);
        h.set(HB.chest, _b, pitch, 0, falling ? 1 : firm * 0.8, falling ? 60 : 14, falling ? 22 : 5);
        // His head lolls on the way up, trails the throw, and is whipped into the floor last.
        if (t < SLAM.grab) {
          h.axis(0, _b).multiplyScalar(0.7 * h.s).add(hips);
          h.put(HB.head, _b, 0.5, 12, 5);
        } else h.free(HB.head);
        h.trail(t, SLAM.grab);
        if (falling && t > SLAM.hit - 0.1) h.jolt(HB.head, -2.2);
      } else h.freeAll();
      h.drive(dt);
      // Arms right round his waist, the hands locked in front of him.
      const grip = gripOf(t, SLAM.grab, SLAM.loose - 0.2);
      const waist = api.char.bones[HB.spine]!;
      h.palm('L', waist, [0.12, 0.02, 0.1], [0.45, 0, -0.9], [-0.85, 0, 0.5], grip);
      h.palm('R', waist, [-0.12, 0.06, 0.1], [-0.45, 0, -0.9], [0.85, 0, 0.5], grip);
    },
  },
};

/** The cues are written beat by beat above; the core wants them in the order they fall. */
export const eliteGroundScenes: readonly ExecScene[] = [smash, press, rip, slam].map(sc => ({ ...sc, cues: [...sc.cues].sort((a, b) => a.t - b.t) }));
export const isEliteGround = (id: string): boolean => (ELITE_GROUND_IDS as readonly string[]).includes(id);
