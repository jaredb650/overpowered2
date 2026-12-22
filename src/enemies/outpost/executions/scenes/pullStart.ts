/** Self Starter. A hand into his belly, a length of gut wound round the fist, and he is pull-started like a mower: two
 * pulls that only sputter, a third that catches. He revs, shakes, smokes at the mouth and leaves through the roof. */
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, Quaternion, Vector3, type Material } from 'three';
import { bowelProfile } from '../../../../gore/bowel';
import type { RopeField } from '../../../../gore/rope';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { ROOT_STILL, type Cue, type ExecScene, type SceneApi, type V3 } from '../scene';
import { collar, fist, guard, low, on, slack, view } from './backhand';
import { palmWorld } from './headRip';

export const PUNCH = 0.4, GRAB = 0.5, PULLS = [0.86, 1.13, 1.45] as const, CATCH = 1.47, LAUNCH = 1.92;

// ---------------------------------------------------------------------------------------------
// The cord: a strand of gut from the hole in him, through the fist, with a short loose end below it
// ---------------------------------------------------------------------------------------------

const POINTS = 14, HELD_AT = 11, STEPS = 3, RINGS = (POINTS - 1) * STEPS + 1, SIDES = 9;
/** Metres of it out of him at least, so that it hangs in a loop whenever the fist is nearer than this. */
const OUT = 0.36, THICK = 0.0165;
const p0 = new Vector3(), p1 = new Vector3(), n0 = new Vector3(), n1 = new Vector3(), tan = new Vector3(), d = new Vector3(), mid = new Vector3();

export class Cord {
  readonly at = Array.from({ length: POINTS }, () => new Vector3());
  private readonly was = Array.from({ length: POINTS }, () => new Vector3());
  readonly mesh: Mesh;
  private readonly profile = new Float32Array(RINGS * SIDES);
  /** Still fast in him. */
  tied = true;

  constructor(material: Material) {
    const g = new BufferGeometry(), n = RINGS * SIDES;
    const colour = new Float32Array(n * 3), fold = new Float32Array(n * 4), index: number[] = [], c = new Color();
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) {
      const k = i * SIDES + j, angle = (j / SIDES) * Math.PI * 2;
      this.profile[k] = bowelProfile(i, angle, 2.3, c);
      c.toArray(colour, k * 3);
      fold.set([Math.cos(angle), i * 0.64, Math.sin(angle), 0], k * 4);
      if (i === RINGS - 1) continue;
      const r = i * SIDES + ((j + 1) % SIDES);
      index.push(k, r, k + SIDES, r, r + SIDES, k + SIDES);
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
    g.setAttribute('color', new BufferAttribute(colour, 3));
    g.setAttribute('aFold', new BufferAttribute(fold, 4));
    g.setIndex(index);
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  /** Laid straight from the hole to the fist. */
  lay(hole: Vector3, hand: Vector3): void {
    for (let i = 0; i < POINTS; i++) this.was[i]!.copy(this.at[i]!.lerpVectors(hole, hand, Math.min(1, i / HELD_AT)));
  }

  update(hole: Vector3, hand: Vector3, dt: number): void {
    const { at, was } = this;
    const h = Math.min(dt, 1 / 30), keep = Math.exp(-5 * h);
    for (let i = 0; i < POINTS; i++) {
      d.subVectors(at[i]!, was[i]!).multiplyScalar(keep);
      was[i]!.copy(at[i]!);
      at[i]!.add(d).y -= 19 * h * h;
    }
    // Pulled past its length more of it comes out of him; snapped, it has the length it had.
    const link = Math.max(OUT, this.tied ? hole.distanceTo(hand) : 0) / HELD_AT;
    for (let pass = 0; pass < 14; pass++) {
      if (this.tied) at[0]!.copy(hole);
      at[HELD_AT]!.copy(hand);
      for (let i = 1; i < POINTS; i++) {
        const a = at[i - 1]!, b = at[i]!;
        d.subVectors(b, a);
        const off = d.length() - link;
        if (off <= 0) continue;
        d.setLength(off / 2);
        a.add(d);
        b.sub(d);
      }
    }
    if (this.tied) at[0]!.copy(hole);
    at[HELD_AT]!.copy(hand);
    this.draw(Math.sqrt(OUT / (link * HELD_AT)));
  }

  /** One smooth tube through the points, `thin` of its thickness where it is drawn out. */
  private draw(thin: number): void {
    const pos = this.mesh.geometry.getAttribute('position') as BufferAttribute;
    const nor = this.mesh.geometry.getAttribute('normal') as BufferAttribute;
    const { at } = this;
    n0.set(0.3, 0.2, 0.93);
    for (let i = 0; i < RINGS; i++) {
      const s = Math.min(POINTS - 2, Math.floor(i / STEPS)), u = i / STEPS - s;
      const a = at[Math.max(0, s - 1)]!, b = at[s]!, c = at[s + 1]!, e = at[Math.min(POINTS - 1, s + 2)]!;
      // Catmull-Rom, and its slope.
      for (const x of ['x', 'y', 'z'] as const) {
        const k1 = (c[x] - a[x]) / 2, k2 = a[x] - 2.5 * b[x] + 2 * c[x] - e[x] / 2, k3 = (e[x] - a[x]) / 2 + 1.5 * (b[x] - c[x]);
        p0[x] = b[x] + u * (k1 + u * (k2 + u * k3));
        tan[x] = k1 + u * (2 * k2 + 3 * u * k3);
      }
      if (tan.lengthSq() < 1e-10) tan.set(0, -1, 0);
      tan.normalize();
      n0.addScaledVector(tan, -n0.dot(tan)).normalize();
      n1.crossVectors(tan, n0);
      const end = i === RINGS - 1 ? 0.25 : i === RINGS - 2 ? 0.7 : 1;
      for (let j = 0; j < SIDES; j++) {
        const k = i * SIDES + j, angle = (j / SIDES) * Math.PI * 2, r = THICK * thin * end * this.profile[k]!;
        p1.copy(n0).multiplyScalar(Math.cos(angle)).addScaledVector(n1, Math.sin(angle));
        nor.setXYZ(k, p1.x, p1.y, p1.z);
        pos.setXYZ(k, p0.x + p1.x * r, p0.y + p1.y * r, p0.z + p1.z * r);
      }
    }
    pos.needsUpdate = nor.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

interface Motor { cord: Cord | null; puff: number; jet: number; dropped: boolean }
const motors = new WeakMap<SceneApi, Motor>();
const hole = new Vector3(), hand = new Vector3(), turn = new Quaternion(), at = new Vector3(), dir = new Vector3();
const ropesOf = (api: SceneApi): RopeField | undefined => (api.ctx.gore as unknown as { ropes?: RopeField }).ropes;

function ends(api: SceneApi): void {
  api.point('belly', hole).addScaledVector(api.bodyDir([0, 0, -1], dir), 0.035);
  palmWorld(api, 'R', hand, turn);
}

/** Exhaust, from the mouth. */
function cough(api: SceneApi, size: number): void {
  api.point('chin', at).addScaledVector(api.bodyDir([0, 0.2, 1], dir), 0.07);
  api.ctx.fx.phosSmoke?.(at, size);
}

function dropCord(api: SceneApi, m: Motor): void {
  if (!m.cord) return;
  api.ctx.render.scene.remove(m.cord.mesh);
  m.cord.mesh.geometry.dispose();
  // The rest of it is gore's: a loose strand that falls, slides and lies there.
  if (!m.dropped) ropesOf(api)?.spill(m.cord.at[HELD_AT]!, at.set(1.6, -0.6, -2.6).applyQuaternion(api.ctx.render.camera.quaternion), 1, 3);
  m.dropped = true;
  m.cord = null;
}

/** The starter grip: the fist over the cord, knuckles up. */
const over: V3 = [-0.5, -0.86, 0.1], fore: V3 = [-0.15, 0.1, -0.98];
const wrap = packPose({
  thumb: [1.05, 0.7, 0.6, 0.45], index: [1.2, 1.45, 1, 0.02], middle: [1.26, 1.5, 1.02, 0],
  ring: [1.3, 1.52, 1.04, -0.02], pinky: [1.34, 1.52, 1.04, -0.04],
});
const back = (t: number, hold?: boolean) => on(t, 'belly', [0.05, 0.12, 0.17], over, fore, wrap, hold);

const running = { hands: 1, x: 0.5, y: 0.2, z: 0.25, flare: 1 };

const pullStart: ExecScene = {
  id: 'pullStart', bodies: ['stand', 'kneel'], smooth: true, follow: 0.07, props: [], fov: 76,
  long: true, length: 2.4, killAt: LAUNCH, drawAt: 2.29,
  framing: {
    stand: { dist: 0.62, aim: 'chin', drop: 0 },
    kneel: { dist: 0.55, aim: 'chin', drop: 0.3 },
  },
  // On a Brute the belly is under the edge of the screen, and the belly is the whole of it.
  allowed: f => f.type !== 'brute',
  // Rare (owner, 2026-12-22: almost too comical).
  weight: () => 0.15,
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: 0.28, fwd: -0.05, right: 0.02 }, { t: PUNCH, fwd: 0.03, right: 0, hold: true },
    { t: 0.72, fwd: -0.07, right: 0.03, hold: true }, { t: PULLS[0], fwd: -0.14, right: 0.07, hold: true },
    { t: 1.02, fwd: -0.07, right: 0.03, hold: true }, { t: PULLS[1], fwd: -0.15, right: 0.08, hold: true },
    { t: 1.32, fwd: -0.05, right: 0.02, hold: true }, { t: PULLS[2], fwd: -0.2, right: 0.1 },
    { t: 1.7, fwd: -0.26, right: 0.06 }, { t: 2.36, fwd: -0.3, right: 0 },
  ],
  camera: [
    { t: 0 }, { t: 0.24, level: 0.8, pitch: -0.24, yaw: -0.03 }, { t: PUNCH, level: 0.78, pitch: -0.4, yaw: 0, drop: 0.04 },
    { t: 0.6, level: 0.8, pitch: -0.44, yaw: -0.02, drop: 0.05 }, { t: 0.73, level: 0.82, pitch: -0.36, yaw: -0.03, drop: 0.05 },
    { t: PULLS[0], level: 0.85, pitch: -0.27, yaw: -0.13, drop: 0 }, { t: 1.02, level: 0.82, pitch: -0.36, yaw: -0.03, drop: 0.05 },
    { t: PULLS[1], level: 0.85, pitch: -0.25, yaw: -0.15, drop: -0.01 }, { t: 1.32, level: 0.82, pitch: -0.38, yaw: -0.02, drop: 0.07, hold: true },
    { t: PULLS[2], level: 0.86, pitch: -0.18, yaw: -0.17, drop: -0.02 }, { t: 1.64, level: 0.86, pitch: -0.17, yaw: -0.03 },
    { t: LAUNCH, level: 0.86, pitch: -0.12, yaw: 0, free: 0.6 }, { t: 2.04, level: 0.7, pitch: 0.62, yaw: 0, free: 1 },
    { t: 2.17, level: 0.6, pitch: 0.95, free: 1 }, { t: 2.26, level: 0.5, pitch: 0.88, free: 1 }, { t: 2.4, free: 1 },
  ],
  left: [
    low(0, -1), view(0.124, [-0.205, -0.112, -0.395], [0.48, -0.14, -0.86], [0.29, 0.75, -0.59], HANDS.open),
    collar(0.2), collar(1.5),
    // Let go of, and kept clear of.
    view(1.6, [-0.24, -0.1, -0.36], [0.3, 0.1, -0.95], [0.1, 0.95, -0.2], HANDS.open), view(1.86, [-0.25, -0.12, -0.35], [0.3, 0.1, -0.95], [0.1, 0.95, -0.2], HANDS.open),
    // A hand over the eyes to watch him go.
    view(2.07, [-0.1, 0.2, -0.3], [0.1, -0.95, -0.25], [0.93, 0.05, -0.36], HANDS.knifeHand, true),
    view(2.17, [-0.1, 0.2, -0.3], [0.1, -0.95, -0.25], [0.93, 0.05, -0.36], HANDS.knifeHand, true),
    low(2.28, -1),
  ],
  right: [
    low(0, 1),
    view(0.2, [0.2, -0.16, -0.35], [-0.95, -0.2, 0], [-0.1, 0.1, -1], HANDS.knifeHand), view(0.3, [0.25, -0.19, -0.25], [-0.95, -0.2, 0], [-0.12, -0.2, -0.97], HANDS.knifeHand),
    on(PUNCH, 'belly', [0.03, 0.01, 0.06], [-0.95, -0.3, 0], [-0.1, -0.05, -1], HANDS.knifeHand, 'dead'),
    on(GRAB, 'belly', [0.02, 0.0, 0.035], [-0.6, -0.8, 0], [-0.1, -0.05, -1], wrap),
    on(0.57, 'belly', [0.05, 0.02, 0.045], [-0.4, -0.9, 0], [-0.1, 0, -1], wrap),
    back(0.73, true),
    view(PULLS[0], [0.235, -0.07, -0.27], over, [-0.3, 0.05, -0.95], wrap, true), back(1.02, true),
    view(PULLS[1], [0.25, -0.04, -0.26], over, [-0.3, 0.05, -0.95], wrap, true), back(1.31, true), back(1.34, true),
    view(PULLS[2], [0.27, 0.02, -0.25], over, [-0.3, 0.1, -0.95], wrap, true),
    view(1.62, [0.21, -0.12, -0.36], over, [-0.2, 0.2, -0.96], wrap), view(LAUNCH, [0.2, -0.11, -0.37], over, [-0.2, 0.2, -0.96], wrap),
    view(1.99, [0.19, 0.03, -0.37], [-0.6, -0.75, 0], [-0.2, 0.4, -0.9], wrap), view(2.09, [0.12, -0.1, -0.33], over, [-0.2, 0.2, -0.96], wrap),
    // Flicked off the hand.
    view(2.15, [0.27, -0.11, -0.42], [-0.3, -0.95, 0], [0.25, 0.1, -0.96], HANDS.open),
    low(2.28, 1),
  ],
  victim: [
    { t: 0, shape: guard }, { t: 0.2, shape: { ...guard, y: 0.08, head: 0.1 }, rate: 22 },
    { t: PUNCH, shape: { ...guard, bend: 0.32, head: -0.3, x: 0.36, y: -0.35, z: 0.42 }, rate: 40, pull: -0.03 },
    { t: 0.6, shape: { ...guard, bend: 0.2, head: 0.3, x: 0.42, y: -0.2, tremble: 2 }, rate: 14, pull: 0 },
    { t: PULLS[0], shape: { ...guard, bend: -0.1, head: -0.35, x: 0.5, y: 0, tremble: 1, quake: 2 }, rate: 36, pull: 0.07 },
    { t: 1.02, shape: { ...guard, bend: 0.12, head: 0.32, x: 0.36, y: -0.4, tremble: 1.5 }, rate: 13, pull: 0 },
    { t: PULLS[1], shape: { ...guard, bend: -0.14, head: -0.4, x: 0.5, y: 0.1, tremble: 1, quake: 3 }, rate: 36, pull: 0.08 },
    { t: 1.32, shape: { ...guard, bend: 0.1, head: 0.26, x: 0.34, y: -0.4, tremble: 1.5 }, rate: 13, pull: 0 },
    { t: PULLS[2], shape: { ...running, bend: -0.16, head: -0.42, quake: 4, tremble: 4 }, rate: 40, pull: 0.09 },
    { t: 1.6, shape: { ...running, bend: 0, head: -0.2, quake: 6, tremble: 6 }, rate: 24, pull: 0, lift: 0.02 },
    // Off his heels, arms down his sides: ready to go.
    { t: 1.8, shape: { ...slack, x: 0.2, y: -0.9, z: 0, bend: -0.04, head: -0.5, quake: 9, tremble: 7 }, rate: 18, pull: 0, lift: 0.05 },
    { t: LAUNCH - ROOT_STILL, shape: { ...slack, x: 0.2, y: -0.9, z: 0, bend: 0.02, head: -0.6, quake: 11, tremble: 8 }, rate: 24, pull: 0, lift: 0.06 },
  ],
  cues: ([
    { t: 0.19, sound: 'exec_spear_grab', at: 'collar', volume: 0.8 }, { t: 0.08, say: 'victim' },
    { t: PUNCH - 0.07, sound: 'exec_spear_chop1_woosh' }, { t: PUNCH, call: 'open' }, { t: PUNCH, sound: 'exec_knife_rip', at: 'belly' },
    { t: PUNCH, sound: 'fist_heavy', at: 'belly', pitch: 0.8 }, { t: PUNCH, shake: 0.3 }, { t: PUNCH, blood: 'belly', amount: 1, dir: [0, 0.2, 1] },
    { t: GRAB - 0.02, sound: 'wet_squelch', at: 'belly' }, { t: GRAB + 0.03, call: 'cord' }, { t: 0.62, sound: 'flesh_slosh', at: 'belly' },
    ...PULLS.flatMap((t, i) => [
      { t: t - 0.09, sound: 'flesh_tear', at: 'belly' as const, volume: 0.6, pitch: 1.2 + i * 0.1 },
      { t: t - 0.09, sound: 'exec_spear_pull', at: 'player' as const },
      { t: t - 0.03, call: 'cough' }, { t: t - 0.03, blood: 'belly' as const, amount: 0.5, dir: [0.4, 0.2, 1] as V3 }, { t: t - 0.02, shake: 0.2 + i * 0.08 },
    ]),
    // Turns over, dies. Turns over a little longer, dies.
    { t: PULLS[0] - 0.05, sound: 'moto_engine_loop', at: 'chin', pitch: 0.55, volume: 0.8, cutAt: PULLS[0] + 0.1 },
    { t: PULLS[1] - 0.05, sound: 'moto_engine_loop', at: 'chin', pitch: 0.65, volume: 0.9, cutAt: PULLS[1] + 0.14 },
    { t: CATCH - 0.05, sound: 'moto_engine_loop', at: 'chin', pitch: 0.8, cutAt: 1.6 }, { t: 1.6, sound: 'moto_engine_loop', at: 'chin', pitch: 1.1, cutAt: 1.72 },
    { t: 1.72, sound: 'moto_engine_loop', at: 'chin', pitch: 1.45, cutAt: 1.82 }, { t: 1.82, sound: 'moto_engine_loop', at: 'chin', pitch: 1.9, cutAt: LAUNCH + 0.04 },
    { t: CATCH, sound: 'vox_scream', at: 'head', volume: 0.7, cutAt: 2.2 },
    { t: 1.6, shake: 0.14 }, { t: 1.72, shake: 0.2 }, { t: 1.82, shake: 0.28 },
    { t: LAUNCH, sound: 'veh_afterburner_ignite', at: 'player' }, { t: LAUNCH, sound: 'exec_head_pop', at: 'belly', pitch: 0.8 },
    { t: LAUNCH, shake: 0.6 }, { t: LAUNCH, fov: [6, 0.35] },
  ] satisfies Cue[]).sort((a, b) => a.t - b.t),
  hooks: {
    begin(api) { motors.set(api, { cord: null, puff: 0, jet: 0, dropped: false }); },
    cue(api, name) {
      const m = motors.get(api);
      if (!m) return;
      if (name === 'open') api.tear('belly', 'hips');
      if (name === 'cord' && !m.cord) {
        // Gore's own gut material, already compiled.
        const guts = ropesOf(api)?.material;
        if (!guts) return;
        m.cord = new Cord(guts);
        ends(api);
        m.cord.lay(hole, hand);
        api.ctx.render.scene.add(m.cord.mesh);
      }
      if (name === 'cough') for (let i = 0; i < 3; i++) cough(api, 0.05 + i * 0.02);
    },
    killed(api) {
      const m = motors.get(api);
      if (m?.cord) m.cord.tied = false;
      const { fx } = api.ctx;
      api.point('hips', at);
      fx.bloodJet(at, dir.set(0, -1, 0), 2);
      fx.dust?.(at.setY(at.y - 0.8), up);
    },
    frame(api, t, dt) {
      const m = motors.get(api);
      if (!m) return;
      if (m.cord) {
        ends(api);
        m.cord.update(hole, hand, dt);
        if (t > 2.14) dropCord(api, m);
      }
      if (t > CATCH && t < LAUNCH && t - m.puff > 0.045) {
        m.puff = t;
        cough(api, 0.045 + (t - CATCH) * 0.1);
      }
      if (t >= LAUNCH && t - m.jet > 0.03) {
        m.jet = t;
        api.ctx.fx.bloodJet(api.point('hips', at), dir.set(0, -1, 0), 1.4);
        api.ctx.fx.smoke(at, 0x6a6e78, 0.4, 0.8);
      }
    },
    end(api) {
      const m = motors.get(api);
      if (m) dropCord(api, m);
      motors.delete(api);
    },
  },
  kill: { type: 'melee', region: 'abdomen', at: 'belly', dir: [0, 1, 0], force: 10, over: 100,
    fling: { speed: 0.5, dir: [0, 0, -1], up: 17, spin: [-1.5, 11, 0] } },
};
const up = new Vector3(0, 1, 0);
export default pullStart;
