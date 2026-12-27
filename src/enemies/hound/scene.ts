import * as THREE from 'three';
import { HoundBone as B } from '../../characters/rig';
import type { DamageInfo } from '../../core/contracts';
import { clamp, smoothstep as ease, wrapAngle } from '../../core/math';
import { HANDS } from '../../weapons/viewmodels/poses';
import type { AiWorld } from '../aiWorld';
import type { Enemy } from '../Enemy';
import { Ligaments } from '../juggernaut/ligaments';
import { armsRestFov } from '../../weapons/adsZoom';
import { floorUnder } from '../outpost/executions/place';
import { BONES, HoundBody, STEP } from './body';
import { END_AT, JAW, KILL_AT, knocked, sample, type Script, script, SLAM, STOMP, WRENCH } from './direction';
import type { HoundExecution } from './rules';
import { TornHound, type TornHalf } from './split';

const { Vector3, Quaternion } = THREE;
type V3 = THREE.Vector3;
type Quat = THREE.Quaternion;
const rad = Math.PI / 180;
const UP = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1), ONE = new Vector3(1, 1, 1);
const v = new Vector3(), w = new Vector3(), aim = new Vector3(), palm = new Vector3(), face = new Vector3(), fingers = new Vector3();
const hip = new Vector3(), sole = new Vector3(), knee = new Vector3(), toe = new Vector3(), soleUp = new Vector3();
const q = new Quaternion(), r = new Quaternion(), part = new Quaternion();
const IDENTITY = new Quaternion();
const MOTION = new Float32Array(BONES * 6);
const windowed = (t: number, a: number, b: number, c: number, d: number) => ease(a, b, t) * (1 - ease(c, d, t));
/** Speeds up all the way into the blow. */
const drive = (a: number, b: number, t: number) => clamp((t - a) / (b - a)) ** 2;
/** Runs of chance, smooth from one to the next: what a hand under load does. -1..1. */
const chance = (n: number) => { const s = Math.sin(n * 127.1 + 3.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
const tremble = (x: number, of: number) => { const i = Math.floor(x), u = x - i; return chance(i + of * 57) + (chance(i + 1 + of * 57) - chance(i + of * 57)) * u * u * (3 - 2 * u); };

/** The tear runs back faster and faster: when each joint of the back starts to give and has given, and how far (rad). */
const TEAR: readonly (readonly [joint: number, from: number, to: number, much: number])[] = [
  [B.head, JAW.crack, JAW.crack + 0.10, 0.34], [B.neck, JAW.tear, JAW.tear + 0.10, 0.40],
  [B.chest, JAW.tear + 0.09, JAW.tear + 0.16, 0.34], [B.spine, JAW.tear + 0.15, JAW.split - 0.03, 0.42],
];
/** How each half's back lies once nothing holds it, by joint: head, neck, chest, spine. */
const SLACK = { upper: [-0.1, 0.12, 0.16, 0.2], lower: [0, 0.05, -0.05, -0.05] } as const;

const NOTHING = { thrown: false, at: JAW.throwLower };
interface Held { body: HoundBody; thrown: boolean; at: number; off: V3; offV: V3 }

export class HoundScene {
  t = 0;
  killed = false;
  readonly killAt: number;
  readonly end: number;
  /** Seconds the dog takes to come from where it is into the hands. */
  private readonly arrive: number;
  private readonly counter: boolean;
  private readonly from: V3;
  private readonly feet: V3;
  private readonly base: V3;
  /** The player's side of the scene: x right, y up, z back at the player. */
  private readonly frame = new Quaternion();
  private readonly yaw0: number;
  private readonly pitch0: number;
  private readonly heading: number;
  private readonly eye0: number;
  private readonly fov0: number;
  private readonly armsFov: number;
  private readonly initial: { pos: V3; rot: Quat }[];
  private readonly torn?: TornHound;
  private readonly strands?: Ligaments;
  readonly held?: Record<'upper' | 'lower', Held>;
  readonly body: HoundBody;
  readonly script: Script;
  /** Where the held bone was at the start, scene space, and how the rest hung. */
  private readonly hand0 = new Vector3();
  private readonly turn0 = new Quaternion();
  private readonly found: { neck: Quat; head: Quat; neckAt: V3; headAt: V3 };
  /** How far each joint of the back is torn open, and how fast it is opening. */
  private readonly open = new Float32Array(BONES);
  private readonly rate = new Float32Array(BONES);
  /** The floor where a slam lands, over the player's own. */
  private readonly landing: number;
  private readonly d = new Float64Array(8);
  private readonly f = new Float64Array(8);
  private readonly fixtures: number[] = [];
  /** Last place each palm had something to hold, for the hand to come away from. */
  private readonly last = { L: new Vector3(), R: new Vector3() };
  /** Lying victim: head and ribs as they were found. */
  private readonly lay = { head: new Vector3(), ribs: new Vector3() };

  constructor(private readonly w: AiWorld, readonly e: Enemy, readonly kind: HoundExecution, stand: V3 | null, seed: number, side?: 1 | -1) {
    const { player, render, gore, physics } = w.ctx;
    this.counter = !stand;
    this.killAt = KILL_AT[kind];
    this.from = player.position.clone();
    this.base = (stand ?? player.position).clone();
    this.feet = this.from.clone();
    this.yaw0 = player.yaw;
    this.pitch0 = player.pitch;
    this.eye0 = player.eye.y - player.position.y;
    this.fov0 = render.camera.fov;
    this.armsFov = armsRestFov(render.viewCamera);
    const { char } = e;
    char.root.updateMatrixWorld(true);
    this.initial = char.bones.map(b => ({ pos: b.position.clone(), rot: b.quaternion.clone() }));
    char.bones[B.head]!.getWorldPosition(this.lay.head);
    char.bones[B.chest]!.localToWorld(this.lay.ribs.set(0, 0, 0.12));
    const to = this.counter ? v.copy(e.position) : v.copy(this.lay.head).lerp(this.lay.ribs, 0.08);
    to.sub(this.base);
    const yaw = Math.atan2(-to.x, -to.z);
    this.heading = wrapAngle(yaw - this.yaw0);
    this.frame.setFromAxisAngle(UP, yaw);
    this.arrive = this.counter ? clamp((e.position.distanceTo(this.base) - 1.1) / 11, 0.10, 0.45) : 0;
    this.end = END_AT[kind];
    this.t = -this.arrive;

    const toScene = new THREE.Matrix4().compose(this.base, this.frame, ONE).invert();
    this.body = new HoundBody(!this.counter ? B.chest : kind === 'houndSlam' ? B.neck : B.head, this.t, seed);
    if (kind === 'houndWrench') side = v.copy(this.lay.head).sub(this.lay.ribs).transformDirection(toScene).x > 0 ? 1 : -1;
    this.script = script(kind, seed, side);
    this.hand0.setFromMatrixPosition(char.bones[this.body.held]!.matrixWorld).applyMatrix4(toScene);
    const first = this.script.dog[0]!.v;
    v.set(0, 0, 0);
    if (this.counter) v.set(first[0]!, first[1]!, first[2]!).sub(this.hand0).divideScalar(this.arrive);
    this.body.seed(char.bones, toScene, v);
    this.turn0.copy(this.body.turn);
    const { rot, at } = this.body;
    this.found = { neck: rot[B.neck]!.clone(), head: rot[B.head]!.clone(), neckAt: at[B.neck]!.clone(), headAt: at[B.head]!.clone() };
    this.body.weight = this.counter ? 1 : 0.3;
    if (!this.counter) this.body.give = 0;
    this.world(v, 0, 0, -1);
    const under = kind === 'houndSlam' ? floorUnder(physics, v.x, this.base.y, v.z) - this.base.y : 0;
    this.landing = this.body.floor = Math.abs(under) < 0.4 ? under : 0;

    if (kind === 'houndJawRip' && gore.tornFlesh) {
      this.torn = new TornHound(char, gore.tornFlesh);
      this.strands = new Ligaments('back');
      this.torn.root.add(this.strands.mesh);
      render.scene.add(this.torn.root);
      const half = (at: number, n: number): Held => ({ body: new HoundBody(B.head, this.t, seed + n), thrown: false, at, off: new Vector3(), offV: new Vector3() });
      this.held = { upper: half(JAW.throwUpper, 1), lower: half(JAW.throwLower, 2) };
    }
    const light = (x: number, y: number, z: number, color: number, intensity: number) => {
      const id = render.lights?.addFixture?.({ position: this.world(new Vector3(), x, y, z), color, intensity, radius: 4.5 });
      if (id !== undefined) this.fixtures.push(id);
    };
    light(-1.0, 2.3, 0.2, 0xffd9b8, 17);
    light(1.7, 2.1, -0.5, 0x9ccaff, 15);
  }

  moved(): boolean {
    return this.w.ctx.player.position.distanceToSquared(this.feet) > 0.25;
  }

  private world(out: V3, x: number, y: number, z: number): V3 {
    return out.set(x, y, z).applyQuaternion(this.frame).add(this.base);
  }
  private turn(x: number, y: number, z: number): V3 {
    return w.set(x, y, z).applyQuaternion(this.frame);
  }

  step(dt: number): void {
    const prev = this.t;
    this.t += dt;
    const due = (at: number) => prev < at && this.t >= at;
    if (!this.killed || this.torn) this.move();
    else if (this.kind === 'houndStomp') this.flatten();
    this.look();
    if (this.kind === 'houndJawRip') this.jawCues(due);
    else if (this.kind === 'houndSlam') this.slamCues(due);
    else if (this.kind === 'houndStomp') this.stompCues(due);
    else this.wrenchCues(due);
  }

  private look(): void {
    const { player } = this.w.ctx;
    const { t, script: s } = this;
    const [x, h, z, yaw, down, fov] = sample(s.eye, t, this.f) as unknown as [number, number, number, number, number, number];
    const into = this.counter ? ease(-this.arrive, 0, t) : ease(0, 0.27, t);
    const out = 1 - ease(this.end - 0.24, this.end, t);
    let face = yaw, dip = down;
    if (this.kind === 'houndWrench') {
      // It has its eyes on the neck it is breaking, wherever that is thrown.
      const { gaze } = this;
      if (this.killed) {
        const { bones } = this.e.char;
        bones[B.neck]!.getWorldPosition(v).lerp(bones[B.head]!.getWorldPosition(w), 0.8).sub(this.base).applyQuaternion(q.copy(this.frame).invert());
        gaze.lerp(v, 1 - Math.exp(-14 * (t - this.seen)));
      }
      this.seen = t;
      const on = 0.9 * windowed(t, 0.30, WRENCH.grip, WRENCH.end - 0.28, WRENCH.end - 0.05), dx = gaze.x - x, dz = gaze.z - z;
      face += (Math.atan2(-dx, -dz) / rad + 0.4 * yaw - yaw) * on;
      dip += (Math.atan2(h - gaze.y, Math.hypot(dx, dz)) / rad - down) * on;
    }
    this.world(this.feet, x + knocked(s.knocks, t, 0), 0, z + knocked(s.knocks, t, 2));
    // The arms do not take all of it: what the dog drags them by, it drags the player by too.
    const { sag } = this.body, haul = 0.4 * (1 - ease(this.killAt - 0.14, this.killAt, t));
    this.feet.addScaledVector(this.turn(sag.x, 0, sag.z), haul).lerp(this.from, 1 - into);
    player.carry(this.feet);
    player.eye.y = this.base.y + this.eye0 + (h + 0.6 * haul * sag.y + knocked(s.knocks, t, 1) - this.eye0) * into + (this.from.y - this.base.y) * (1 - into);
    player.yaw = this.yaw0 + (this.heading + (face + knocked(s.knocks, t, 3) - 45 * haul * sag.x) * rad) * into;
    player.pitch = this.pitch0 + (-(dip + knocked(s.knocks, t, 4)) * rad - this.pitch0) * into;
    const c = Math.cos(player.pitch);
    player.forward.set(-Math.sin(player.yaw) * c, Math.sin(player.pitch), -Math.cos(player.yaw) * c);
    this.lens = this.fov0 + (fov - this.fov0) * into * out;
  }
  private lens = 74;
  /** Between the skull and the shoulders, scene space, as the eye follows it: a little behind. */
  private readonly gaze = new Vector3();
  private seen = 0;

  // --- the dog -----------------------------------------------------------------------------------------------------

  private move(): void {
    const { t, e, body, torn, held } = this;
    const { root, bones } = e.char;
    if (!held || t < JAW.crack) {
      body.run(t, this);
      body.write(root, bones, this.frame, this.base);
      if (this.counter) this.world(e.position, 0, 0, -1.15);
      bones[B.chest]!.getWorldPosition(e.center);
      return;
    }
    body.run(Math.min(t, JAW.split), this);
    if (!torn!.root.visible) {
      torn!.copy(e.char);
      torn!.root.visible = true;
      root.visible = false;
    }
    for (const name of ['upper', 'lower'] as const) {
      const h = held[name];
      if (h.thrown) continue;
      if (t >= JAW.split) h.body.run(t, name === 'upper' ? this.inLeft : this.inRight);
      else h.body.pace(body);
      h.body.write(torn![name].root, torn![name].bones, this.frame, this.base);
    }
    this.fibres();
  }

  /** `HoundBody` asks at every step of its own: where the held bone is, and how the rest wants to be. */
  drive(t: number, b: HoundBody): void {
    const s = this.script, d = sample(s.dog, t, this.d);
    const [tone, fight, give] = sample(s.will, t, this.f) as unknown as [number, number, number];
    b.tone = tone;
    b.fight = t < 0 ? 0 : fight;
    b.target[B.jaw]!.setFromAxisAngle(X, sample(s.jaw, t, this.f)[0]!);
    if (!this.counter) return this.pinned(t, b);
    b.give = t < 0 ? 0 : give;
    b.hand.set(d[0]!, d[1]! + this.landing * (1 - ease(0.3, 1.4, d[1]!)), d[2]!);
    this.compose(b.turn);
    const slam = this.kind === 'houndSlam';
    b.grip = slam ? 44 : 34;
    const u = t < 0 ? 1 + t / this.arrive : 1;
    if (u < 1) {
      b.hand.lerpVectors(this.hand0, v.copy(b.hand), u);
      q.copy(b.turn);
      b.turn.slerpQuaternions(this.turn0, q, u);
    }
    // Choked, its head is forced back; in the jaws' case it is what is held.
    this.pose(b, B.spine, 0.12, u);
    this.pose(b, B.chest, 0.08, u);
    this.pose(b, B.neck, 0.18, u);
    this.pose(b, B.head, slam ? 0.42 - 0.5 * ease(SLAM.load, SLAM.top, t) : 0.06, u);
    this.pose(b, B.tail, 0.1, u);
    const loose = 1 - tone;
    for (let k = 0; k < 2; k++) {
      const fore = k ? B.upperFR : B.upperFL, hind = k ? B.thighBR : B.thighBL, odd = k ? 0.12 : -0.12;
      this.pose(b, fore, -0.75 + odd + 0.5 * loose, u);
      this.pose(b, fore + 1, 0.55, u);
      this.pose(b, hind, 0.30 - odd - 0.2 * loose, u);
      this.pose(b, hind + 1, -0.45, u);
      this.pose(b, hind + 2, 0.4, u);
    }
    if (this.held && t >= JAW.crack) this.tear(t);
  }

  /** The held bone's turn from the track's four angles, just sampled into `d`. */
  private compose(out: Quat): Quat {
    const { d } = this;
    out.setFromAxisAngle(X, d[6]!).multiply(q.setFromAxisAngle(Z, d[5]!));
    return out.multiply(q.setFromAxisAngle(UP, d[4]!)).multiply(q.setFromAxisAngle(X, d[3]!));
  }

  private pose(b: HoundBody, joint: number, bend: number, u: number): void {
    b.target[joint]!.setFromAxisAngle(X, bend);
    if (u < 1) b.target[joint]!.slerp(this.initial[joint]!.rot, 1 - u);
  }

  /** Every joint gives in its turn and springs open past where it was pulled to; at the last, the halves are on their own. */
  private tear(t: number): void {
    const { open, rate, held, body } = this;
    for (const [j, from, to, much] of TEAR) {
      rate[j]! += (46 * 46 * (much * drive(from, to, t) - open[j]!) - 2 * 0.42 * 46 * rate[j]!) * STEP;
      open[j]! += rate[j]! * STEP;
    }
    const last = t + STEP >= JAW.split;
    for (const name of ['upper', 'lower'] as const) {
      const h = held![name];
      h.body.part(body, open, rate, name === 'upper' ? -1 : 1);
      if (!last) continue;
      h.body.settle();
      // It goes on from where the tear had it, at the speed it had, and is hauled in to the hand's own path.
      sample(this.script[name]!, t, this.d);
      h.off.copy(h.body.at[B.head]!).sub(v.set(this.d[0]!, this.d[1]!, this.d[2]!));
      h.offV.copy(h.body.vel[B.head]!).clampLength(0, 7);
      sample(this.script.dog, t, this.d);
    }
  }

  private readonly inLeft = { drive: (t: number, b: HoundBody) => this.hang(t, b, 'upper') };
  private readonly inRight = { drive: (t: number, b: HoundBody) => this.hang(t, b, 'lower') };
  /** One half by its jaw in one hand: dead weight. */
  private hang(t: number, b: HoundBody, name: 'upper' | 'lower'): void {
    const h = this.held![name], d = sample(this.script[name]!, t, this.d), a = t - JAW.split, k = 17, u = Math.exp(-k * a);
    for (const c of ['x', 'y', 'z'] as const) b.hand[c] = d[c === 'x' ? 0 : c === 'y' ? 1 : 2]! + (h.off[c] + (h.offV[c] + k * h.off[c]) * a) * u;
    this.compose(b.turn);
    b.grip = 20;
    b.tone = 0.3;
    b.drag = 5;
    b.fight = 0;
    b.give = 0.6;
    const slack = SLACK[name];
    b.target[B.head]!.setFromAxisAngle(X, slack[0]);
    b.target[B.neck]!.setFromAxisAngle(X, slack[1]);
    b.target[B.chest]!.setFromAxisAngle(X, slack[2]);
    b.target[B.spine]!.setFromAxisAngle(X, slack[3]);
  }

  /** Flesh still joining the halves, at the front of the tear as it runs back. */
  private fibres(): void {
    const { t, torn } = this;
    const p = clamp((t - JAW.tear) / (JAW.split + 0.05 - JAW.tear));
    if (p >= 1) { this.strands!.mesh.visible = false; return; }
    const i = p < 0.4 ? B.neck : p < 0.7 ? B.chest : B.spine;
    torn!.lower.bones[i]!.localToWorld(v.set(0, -0.03, 0.1));
    torn!.upper.bones[i]!.localToWorld(w.set(0, 0.03, 0.1));
    this.strands!.pose(v, w, 0.085, p * 0.92);
  }

  /** On the floor, under a boot or about to be: held by the ribs, its neck and head pulled or lifted as the track says. */
  private pinned(t: number, b: HoundBody): void {
    const { d, found } = this, wrench = this.kind === 'houndWrench';
    // Ribs that heave: quick, and never the same breath twice.
    b.hand.copy(this.hand0).add(v.set(d[0]!, d[1]! + 0.012 * (1 + tremble(t * 7, 1)) * b.tone, d[2]!));
    b.turn.copy(this.turn0).multiply(q.setFromAxisAngle(Z, d[3]!));
    if (wrench) {
      // Its front end tips up about its hips.
      v.copy(found.headAt).sub(this.hand0).setY(0).normalize().cross(UP);
      b.turn.premultiply(q.setFromAxisAngle(v, d[4]!));
      v.copy(b.at[B.neck]!).lerp(b.at[B.head]!, 0.8);
      if (this.gaze.y) this.gaze.lerp(v, 1 - Math.exp(-22 * STEP)); else this.gaze.copy(v);
    }
    b.grip = wrench ? 22 : 30;
    const [pull, spin] = sample(this.script.head!, t, this.f) as unknown as [number, number];
    if (wrench && t >= WRENCH.grip - 0.05) {
      // In both hands until it breaks; then only its own weight says how it hangs.
      const held = 1 - 0.8 * ease(WRENCH.snap + 0.06, WRENCH.snap + 0.12, t);
      b.drag = 6 * ease(WRENCH.snap, WRENCH.snap + 0.1, t);
      b.firm[B.neck] = 2.1 * held;
      b.firm[B.head] = 2.3 * held;
      if (t >= WRENCH.load) { b.loosen(B.neck); b.loosen(B.head); }
    }
    // The neck off the floor towards the player, the head round to look up at them, then turned about its own length.
    v.copy(found.headAt).sub(found.neckAt).normalize();
    w.set(wrench ? this.script.side * 0.2 : 0, 1, wrench ? -0.35 : 0).sub(found.neckAt).normalize();
    part.identity().slerp(r.setFromUnitVectors(v, w), 0.62 * pull).multiply(found.neck);
    q.copy(found.neck).invert().multiply(found.head);
    r.copy(part).multiply(q);
    v.copy(Z).applyQuaternion(r);
    w.set(0, 0.9, 0).sub(found.headAt).normalize();
    q.setFromUnitVectors(v, w);
    q.slerp(IDENTITY, 1 - 0.5 * pull).multiply(r);
    q.multiply(r.setFromAxisAngle(Z, spin * 0.72));
    part.multiply(r.setFromAxisAngle(Z, spin * 0.28));
    b.target[B.head]!.copy(part).invert().multiply(q);
    b.target[B.neck]!.copy(b.rot[B.chest]!).invert().multiply(part);
  }

  /** The few frames between the boot landing and the head going to pieces: it is flat under the sole. */
  private flatten(): void {
    const { char } = this.e;
    if (this.t > STOMP.hit + 0.12 || char.severed.has('head')) return;
    const head = char.bones[B.head]!;
    v.copy(UP).applyQuaternion(head.getWorldQuaternion(q).invert());
    head.scale.set(1.3 - 0.95 * Math.abs(v.x), 1.3 - 0.95 * Math.abs(v.y), 1.3 - 0.95 * Math.abs(v.z));
  }

  /** What each part of it was doing as it was let go of, world: the ragdoll goes on from there. */
  motion(): Float32Array {
    if (this.kind === 'houndStomp') this.body.jolt(v.set(0, 2.9, 0.4), 22);
    return this.body.motion(MOTION, this.frame);
  }

  // --- blows ---------------------------------------------------------------------------------------------------------

  private bleed(at: V3, x: number, y: number, z: number, much: number): void {
    const { fx, viewmodel } = this.w.ctx;
    const dir = this.turn(x, y, z).normalize().clone();
    fx.bloodJetMist?.(at, dir, much);
    fx.bloodPuff?.(at, dir, 0.6 * much, 0.5);
    for (let i = 0; i < 10; i++) {
      const speed = (1.8 + i * 0.36) * much;
      face.set(x * speed + Math.sin(i * 2.4) * 1.1, y * speed + 0.9 + Math.sin(i * 3.7), z * speed + Math.cos(i * 1.7)).applyQuaternion(this.frame);
      fx.bloodJetDrop?.(at, face, 0.5 + 0.25 * Math.sin(i), this.base.y);
    }
    viewmodel.spatter?.(at, much * 0.05);
  }

  private hit(sound: string, trauma: number, pitch = 1, volume = 1): void {
    this.w.ctx.audio.play(sound, { pitch, volume });
    if (trauma) this.w.ctx.camera.addTrauma(trauma);
  }

  private mouth(out: V3): V3 {
    const bones = this.torn?.root.visible ? this.torn.lower.bones : this.e.char.bones;
    return bones[B.head]!.localToWorld(out.set(0, -0.07, 0.12));
  }

  /** Something heavy meets the floor at `x`, `z`. */
  private floorBlow(x: number, z: number, much: number): void {
    const { fx, render } = this.w.ctx;
    const at = this.world(new Vector3(), x, this.landing + 0.02, z);
    render.decals.add('crack', at, UP, 0.9 + 0.9 * much);
    fx.dust?.(at, UP, 0.45 * much);
  }

  /** Dust off the floor, thrown out low all round from under a weight at `at` that reaches `wide` from its middle. */
  private grit(at: V3, wide: number, much: number): void {
    const { fx } = this.w.ctx, p = new Vector3();
    for (let i = 0; i < 12; i++) {
      const a = i * 0.524 + 0.3 * chance(i + at.x), far = wide * (0.8 + 0.35 * chance(i * 3 + at.z));
      p.set(at.x + Math.cos(a) * far, this.base.y + 0.06, at.z + Math.sin(a) * far);
      fx.smoke(p, 0x5a4a3d, 0.8 * much, 0.5 + 0.3 * much);
    }
  }

  /** Blood driven out along the floor from under what has just hit it, both ways and up, and the mark it leaves there. */
  private burst(x: number, z: number, much: number): void {
    const { fx, render, viewmodel } = this.w.ctx;
    const at = this.world(new Vector3(), x, this.landing + 0.10, z), dir = new Vector3();
    render.decals.add('blood', this.world(v, x, this.landing + 0.02, z), UP, 1.1 + 0.6 * much, chance(x + z) * Math.PI);
    fx.bloodSpray?.(at, UP, 0.5 + 0.4 * much, true);
    fx.bloodPuff?.(at, dir.copy(this.turn(0, 0.8, -0.5)).normalize(), 0.9, 0.55 + 0.3 * much, 'blowout');
    for (const [dx, dy, dz] of [[-1, 0.28, 0.1], [1, 0.28, 0.1], [-0.6, 0.5, -0.8], [0.6, 0.5, -0.8]] as const) {
      dir.copy(this.turn(dx, dy, dz)).normalize();
      fx.bloodSpray?.(at, dir, 0.45 + 0.4 * much);
      fx.bloodHit(at, dir, 0.7 + 0.5 * much);
    }
    viewmodel.spatter?.(at, 0.1 * much);
  }

  private caught(): void {
    this.hit('corpse_body', 0.42, 0.85);
    this.hit('hit_punch', 0, 0.7, 0.9);
    this.hit('ragdoll_slam_heavy', 0, 1.15, 0.5);
    this.hit('sump_hound_maul', 0);
  }

  private jawCues(due: (at: number) => boolean): void {
    const { ctx } = this.w, [a, b, c] = this.script.lunges as readonly [number, number, number];
    if (due(-this.arrive + 0.01)) this.hit('katana_whoosh_low', 0, 1.2, 0.5);
    if (due(0)) this.caught();
    if (due(a)) { this.hit('sump_hound_bite', 0.16, 1.05, 0.7); this.hit('gear_rustle', 0, 0.9); }
    if (due(b)) { this.hit('sump_hound_bite', 0.34, 0.88, 1); this.hit('hit_punch', 0, 0.85, 0.55); }
    if (due(c)) this.hit('sump_hound_bite', 0.18, 1.12, 0.7);
    if (due(JAW.strain)) this.hit('exec_head_strain', 0.05, 0.95);
    if (due(0.955)) this.hit('exec_corkscrew_crack', 0.12, 1.1, 0.7);
    if (due(1.055)) { this.hit('exec_corkscrew_crack', 0.18, 0.9, 0.9); this.bleed(this.mouth(v), 0.1, 0.3, 0.4, 0.4); }
    if (due(JAW.crack)) {
      this.hit('exec_chop_break', 0.42, 0.78);
      this.hit('exec_neck_snap', 0, 1.0);
      this.hit('ragdoll_bone_break', 0, 0.8, 0.8);
      this.hit('sump_hound_hurt', 0, 1.1);
      this.bleed(this.mouth(v), 0.1, 0.5, 0.5, 0.85);
      ctx.fx.boneFlecks?.(this.mouth(v), UP, 10);
    }
    if (due(JAW.tear)) {
      this.hit('exec_head_rip', 0.2, 0.85);
      this.hit('flesh_tear', 0, 0.8);
      this.tearAt(B.neck, 0.9);
    }
    if (due(JAW.tear + 0.10)) { this.tearAt(B.chest, 1.2); this.hit('exec_chop_break', 0.26, 0.7, 0.8); }
    if (due(JAW.tear + 0.17)) this.tearAt(B.spine, 1.05);
    if (due(JAW.split)) { this.hit('gib_squelch', 0.36, 0.7); this.hit('stomp_sub', 0, 1.1, 0.5); }
    if (due(JAW.split + 0.07)) {
      this.hit('blood_spill', 0, 0.95);
      for (const h of [this.torn?.upper, this.torn?.lower]) if (h) this.drip(h, 0.7);
    }
    if (due(1.84)) this.hit('gear_rustle', 0, 0.8);
    if (!this.held) return;
    for (const name of ['upper', 'lower'] as const) {
      const h = this.held[name];
      if (h.thrown) continue;
      if (due(h.at - 0.13)) this.hit('katana_whoosh_low', 0, name === 'upper' ? 1 : 0.75, 1);
      if (this.t > h.at) this.fling(name);
    }
  }

  private tearAt(bone: number, much: number): void {
    const { torn } = this;
    if (!torn) return;
    torn.upper.bones[bone]!.getWorldPosition(v).lerp(torn.lower.bones[bone]!.getWorldPosition(w), 0.5);
    aim.copy(v);
    this.bleed(aim, -0.75, 0.55, 0.2, much);
    this.bleed(aim, 0.75, 0.25, 0.15, much);
  }

  private drip(h: TornHalf, much: number): void {
    const at = h.bones[B.spine]!.getWorldPosition(new Vector3());
    this.w.ctx.fx.gibTrail?.(at, face.set(0, -1.2, 0), much);
  }

  private fling(name: 'upper' | 'lower'): void {
    const h = this.held![name];
    h.thrown = true;
    this.w.ctx.gore.dropTorn?.(this.torn![name], h.body.motion(MOTION, this.frame));
    this.hit('exec_takedown_pull', name === 'upper' ? 0.16 : 0.3, name === 'upper' ? 1.1 : 0.85, 0.6);
  }

  private slamCues(due: (at: number) => boolean): void {
    const { ctx } = this.w;
    if (due(-this.arrive + 0.01)) this.hit('katana_whoosh_low', 0, 1.2, 0.5);
    if (due(0)) this.caught();
    if (due(0.13)) this.hit('exec_takedown_gurgle', 0, 0.8, 0.8);
    if (due(0.24)) this.hit('sump_hound_bite', 0.1, 1.1, 0.6);
    if (due(SLAM.heave - 0.04)) this.hit('exec_takedown_grunt', 0, 0.85, 0.7);
    if (due(SLAM.heave + 0.06)) this.hit('katana_whoosh_low', 0, 0.85, 0.8);
    if (due(SLAM.whip + 0.06)) this.hit('katana_whoosh_low', 0, 0.62, 1.3);
    if (due(SLAM.hit)) {
      this.hit('ragdoll_slam_heavy', 0.95, 0.85);
      this.hit('body_fall_concrete', 0, 0.7);
      this.hit('stomp_sub', 0, 0.85);
      this.hit('ragdoll_bone_break', 0, 0.95, 0.9);
      ctx.render.post.radialBlur(0.14, 0.08);
      this.floorBlow(0, -1.35, 1);
      this.e.char.bones[B.head]!.getWorldPosition(aim);
      this.burst(0, -1.15, 0.7);
      this.grit(this.world(new Vector3(), 0, 0, -1.4), 0.5, 1);
      this.bleed(this.mouth(aim), 0.3, 0.7, 0.2, 0.8);
    }
    // The hips and the hind legs, late.
    if (due(SLAM.hit + 0.075)) { this.hit('body_thud', 0.3, 0.75); this.floorBlow(0, -2.1, 0.35); }
    if (due(SLAM.haul + 0.03)) { this.hit('body_drag', 0, 1, 0.7); this.hit('exec_takedown_grunt', 0, 1, 0.5); }
    if (due(SLAM.hit2)) {
      this.hit('ragdoll_slam_heavy', 1, 0.95);
      this.hit('stomp_crunch', 0, 0.8);
      this.hit('exec_neck_snap', 0, 0.8);
      this.hit('stomp_sub', 0, 1);
      ctx.render.post.radialBlur(0.11, 0.08);
      this.floorBlow(0, -0.85, 0.7);
      this.burst(0, -0.95, 1.2);
      this.grit(this.world(new Vector3(), 0, 0, -1), 0.45, 1.1);
      this.gash(B.head, 0.03, 0.06, 0.06);
      this.gash(B.neck, -0.03, -0.1, 0.17);
      this.e.char.bones[B.head]!.getWorldPosition(aim);
      this.bleed(aim, -0.7, 0.5, -0.1, 1.05);
      this.bleed(aim, 0.6, 0.6, 0.2, 0.9);
      ctx.fx.boneFlecks?.(aim, UP, 10);
    }
    if (due(SLAM.hit2 + 0.08)) this.hit('blood_splat', 0, 0.95, 0.9);
  }

  private stompCues(due: (at: number) => boolean): void {
    if (due(0.06)) this.hit('gear_rustle', 0);
    for (const at of this.script.lunges) if (due(at)) this.hit('sump_hound_bite', 0.04, 1.08, 0.7);
    if (due(STOMP.drop)) this.hit('katana_whoosh_low', 0, 0.75, 1);
    if (due(STOMP.hit)) {
      this.hit('stomp_hit', 0.9, 0.84);
      this.hit('stomp_crunch', 0, 0.88);
      this.hit('ragdoll_slam_heavy', 0, 0.9, 0.7);
      this.hit('ragdoll_bone_break', 0, 1.05, 0.8);
      this.w.ctx.render.post.radialBlur(0.1, 0.07);
      v.copy(this.lay.head).sub(this.base).applyQuaternion(q.copy(this.frame).invert());
      this.floorBlow(v.x, v.z, 0.6);
    }
    if (due(STOMP.hit + 0.06)) this.hit('stomp_splat', 0);
    if (due(STOMP.grind + 0.03)) { this.hit('gib_squelch', 0.12, 0.8, 0.8); this.hit('exec_corkscrew_crack', 0, 0.75, 0.6); }
  }

  /** Opens it up at a place on one of its bones, a ragged hole with a tear running off it: gore keeps both, and bleeds them, on the body it leaves. */
  private gash(bone: number, x: number, y: number, z: number): void {
    const { char } = this.e, point = char.bones[bone]!.localToWorld(new Vector3(x, y, z));
    const dir = char.bones[bone]!.localToWorld(new Vector3(0, 0, z)).sub(point).normalize(), across = new Vector3().crossVectors(dir, Z.clone().transformDirection(char.bones[bone]!.matrixWorld));
    const at = { amount: 90, source: 'execute_' + this.kind, region: bone === B.head ? 'head' : 'chest', bone, force: 30 } as const;
    this.w.ctx.gore.wound(char, { ...at, type: 'pellet', point, dir }, 1);
    this.w.ctx.gore.wound(char, { ...at, type: 'slash', point: point.clone(), dir: across }, 1);
  }

  private wrenchCues(due: (at: number) => boolean): void {
    const { ctx } = this.w, { fx } = ctx, m = this.script.side;
    if (due(0.05)) this.hit('gear_rustle', 0, 0.9);
    const down = (much: number) => {
      this.hit('ragdoll_slam_heavy', 0.4 * much, 1.05, 0.7 * much);
      this.grit(this.e.char.bones[B.chest]!.getWorldPosition(new Vector3()), 0.42, 0.8 * much);
    };
    if (due(WRENCH.plant)) {
      this.hit('stomp_hit', 0.5, 0.95, 0.85);
      this.hit('ragdoll_bone_break', 0, 1.1, 0.6);
      this.hit('sump_hound_hurt', 0);
    }
    for (const at of this.script.lunges) if (due(at)) this.hit('sump_hound_bite', 0.08, 1.05, 0.7);
    if (due(WRENCH.buck + 0.01)) { this.hit('sump_hound_maul', 0.3, 1.05, 0.8); this.hit('hit_punch', 0, 0.75, 0.6); }
    if (due(WRENCH.down)) down(1);
    if (due(WRENCH.first - 0.07)) this.hit('exec_head_strain', 0, 0.95);
    if (due(WRENCH.first)) {
      this.hit('exec_corkscrew_crack', 0.25, 1);
      this.bleed(this.mouth(aim), 0.2, 0.3, 0.3, 0.45);
    }
    if (due(WRENCH.fight + 0.01)) { this.hit('sump_hound_hurt', 0.3, 0.85); this.hit('gear_rustle', 0, 0.8); }
    if (due(WRENCH.again)) down(0.8);
    if (due(WRENCH.load - 0.06)) this.hit('exec_takedown_grunt', 0, 0.8, 0.8);
    if (due(WRENCH.snap - 0.09)) this.hit('katana_whoosh_low', 0, 1.05, 0.7);
    if (due(WRENCH.snap)) {
      this.hit('exec_neck_snap', 0.8, 0.78);
      this.hit('exec_chop_break', 0, 0.85);
      this.hit('ragdoll_bone_break', 0, 0.85);
      this.hit('flesh_tear', 0, 0.85);
      this.hit('stomp_sub', 0, 1.2, 0.6);
      // Wrung past what skin takes, it opens all round.
      for (let i = 0; i < 4; i++) this.gash(B.neck, 0.1 * Math.cos(i * 1.57 + 0.5), 0.1 * Math.sin(i * 1.57 + 0.5), 0.15 + 0.03 * (i % 2));
      const at = this.e.char.bones[B.head]!.getWorldPosition(new Vector3()), dir = new Vector3();
      // Out to the sides and ahead, never at the lens.
      for (const [x, y, z] of [[m * 0.9, 0.6, -0.3], [m * -0.5, 0.9, -0.6], [m * 0.3, 0.5, -1]] as const) {
        dir.copy(this.turn(x, y, z)).normalize();
        fx.bloodJet(at, dir, 1);
        fx.bloodSpray?.(at, dir, 0.8);
      }
      fx.bloodPuff?.(at, dir.copy(this.turn(m * 0.4, 0.8, -0.5)).normalize(), 0.9, 0.7, 'blowout');
      this.bleed(at, m * 0.6, 0.6, -0.1, 1);
      fx.boneFlecks?.(at, UP, 10);
      ctx.render.post.radialBlur(0.08, 0.07);
    }
    // What the heart still had in it.
    for (let i = 1; i < 5; i++) if (due(WRENCH.snap + 0.085 * i)) {
      this.e.char.bones[B.neck]!.localToWorld(aim.set(0, 0, 0.2));
      this.bleed(aim, m * (0.5 - 0.3 * i), 0.5, -0.4, 0.9 - 0.15 * i);
      fx.bloodJet(aim, this.turn(m * (0.7 - 0.3 * i), 0.6, -0.6).clone().normalize(), 0.8 - 0.15 * i);
    }
    if (due(WRENCH.letGo + 0.20)) { this.hit('body_thud', 0.2, 0.85, 1); this.hit('blood_splat', 0, 0.9, 0.7); }
  }

  fatal(): DamageInfo {
    const { e, kind } = this;
    const stomp = kind === 'houndStomp';
    const point = (this.torn?.root.visible ? this.torn.lower.bones : e.char.bones)[stomp ? B.head : B.chest]!.getWorldPosition(new Vector3());
    const hit: DamageInfo = {
      amount: e.maxHealth, source: stomp ? 'execute_stomp' : 'execute_' + kind, type: 'melee', region: stomp ? 'head' : 'chest',
      point, dir: new Vector3(0, -1, 0), force: stomp ? 60 : 20,
    };
    if (this.torn) {
      hit.slicePlaneNormal = UP.clone();
      hit.sliceOpts = { torn: true };
    }
    return hit;
  }

  // --- the player's hands and boot -----------------------------------------------------------------------------------

  /** Late, once the eye is placed: every palm is put on the bone it holds, as that bone is drawn this frame. */
  draw(): void {
    const { render, viewmodel, time, hud } = this.w.ctx;
    const { t } = this;
    const active = t < this.end - 0.03;
    hud.dazzle?.(active ? 1 : 0);
    if (Math.abs(render.camera.fov - this.lens) > 0.01) {
      render.camera.fov = this.lens;
      render.camera.updateProjectionMatrix();
    }
    const fov = active ? this.lens : this.armsFov;
    if (render.viewCamera.fov !== fov) { render.viewCamera.fov = fov; render.viewCamera.updateProjectionMatrix(); }
    const torn = this.torn?.root.visible ? this.torn : null;
    render.setViewOccluder?.(!active ? null : torn ? (this.held?.lower.thrown ? null : torn.root) : this.killed ? null : this.e.char.root);
    if (this.kind === 'houndStomp' || this.kind === 'houndWrench') this.boot(active);
    const hands = viewmodel.execHands!;
    for (const s of [-1, 1] as const) {
      const side = s < 0 ? 'L' : 'R', h = hands[side];
      const grip = this.grip(s);
      h.shown = active && grip.reach > 0.001;
      if (!h.shown) continue;
      // Up and ready while it is still in the air, never stretched out after it.
      if (grip.on) viewmodel.toView!(this.strained(s, aim), this.last[side]).clampLength(0, t < 0 ? 0.62 : 0.95);
      palm.set(s * 0.30, -0.56, -0.30).lerp(this.last[side], grip.reach);
      palm.x += s * 0.07 * Math.sin(Math.PI * grip.reach);
      this.toEye(face).normalize();
      this.toEye(fingers).normalize();
      w.set(-s * 0.7, -0.6, -0.4);
      face.lerp(w, 1 - grip.reach).normalize();
      w.set(-s * 0.2, 0.35, -0.9);
      fingers.lerp(w, 1 - grip.reach).normalize();
      h.anchorSleeve = true;
      h.relief = 0.6;
      const elbow = h.forearm ??= new Vector3();
      if (this.kind === 'houndJawRip') elbow.set(-s * 0.80, s < 0 ? 0.34 : 0.22, -0.52).setLength(0.8 * grip.reach);
      else elbow.set(-s * 0.42, 0.42, -0.80).setLength(0.42 * grip.reach);
      hands.setHand(side, palm, face, fingers);
      for (let i = 0; i < h.pose.length; i++) {
        const finger = Math.floor(i / 4), joint = i % 4;
        const open = HANDS.open[i]!, shut = open + (HANDS.hilt[i]! - open) * clamp(grip.curl - 0.3 * this.slip(s) + (finger ? 0.03 * (finger - 2.5) : 0));
        // Hooked: straight at the knuckle, bent hard at the two joints past it, as over a ledge.
        const hook = !finger ? HANDS.ball[i]! - shut : joint === 0 ? -0.25 : joint === 1 ? 0.22 : joint === 2 ? 0.24 : 0;
        h.pose[i] = shut + hook * grip.hook;
      }
    }
    hands.solve(time.playerElapsed);
  }

  /** 0..1: this hand has lost its hold and is snatching it back. */
  private slip(s: 1 | -1): number {
    let u = 0;
    for (const at of this.script.slips[s < 0 ? 0 : 1]) u = Math.max(u, ease(at, at + 0.05, this.t) * (1 - drive(at + 0.05, at + 0.15, this.t)));
    return u;
  }

  /** The palm on what it holds, but a hand and not a clamp: it shakes under load, and slides and grabs again. */
  private strained(s: 1 | -1, at: V3): V3 {
    const { t, kind } = this, slip = this.slip(s);
    const load = kind === 'houndJawRip' ? windowed(t, JAW.strain, 1.0, JAW.crack, JAW.crack + 0.05) : kind === 'houndSlam' ? windowed(t, 0.05, 0.12, SLAM.heave, SLAM.top) * 0.7
      : windowed(t, 0.80, 0.86, WRENCH.fight, 0.97) + windowed(t, WRENCH.load - 0.05, WRENCH.load, WRENCH.snap - 0.04, WRENCH.snap);
    const x = t * 33, n = s * 3 + 5;
    at.addScaledVector(fingers, -0.055 * slip + 0.004 * load * tremble(x, n)).addScaledVector(face, -0.03 * slip);
    at.y += 0.005 * load * tremble(x, n + 1);
    return at;
  }

  private toEye(d: V3): V3 {
    const { camera, viewCamera } = this.w.ctx.render;
    return d.transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
  }

  private readonly out = { reach: 0, on: true, curl: 0, hook: 0 };
  /** Where this hand's palm is (world, in `aim`), which way it faces and its fingers point (`face`, `fingers`). */
  private grip(s: 1 | -1): { reach: number; on: boolean; curl: number; hook: number } {
    const { t, kind, out } = this;
    out.on = true;
    out.reach = out.curl = out.hook = 0;
    face.set(-s, 0, 0).applyQuaternion(this.frame);
    fingers.set(0, 0, -1).applyQuaternion(this.frame);
    const bones = this.e.char.bones;
    const on = (bone: THREE.Object3D, px: number, py: number, pz: number, fx: number, fy: number, fz: number, gx: number, gy: number, gz: number) => {
      bone.getWorldQuaternion(q);
      bone.localToWorld(aim.set(px, py, pz));
      face.set(fx, fy, fz).applyQuaternion(q);
      fingers.set(gx, gy, gz).applyQuaternion(q);
    };
    if (kind === 'houndJawRip') {
      const top = s < 0, held = this.held?.[top ? 'upper' : 'lower'] ?? NOTHING;
      const torn = this.torn?.root.visible ? this.torn[top ? 'upper' : 'lower'].bones : bones;
      out.on = !held.thrown;
      out.reach = ease(-this.arrive, s < 0 ? 0.02 : -0.01, t) * (1 - ease(held.at + 0.02, held.at + 0.22, t));
      // In at the corners of the mouth, so it stays open to the eye: left palm up under its roof, right down on the tongue.
      if (out.on) {
        if (top) on(torn[B.head]!, -0.035, -0.066, 0.285, 0.1, 1, 0.1, 0.9, 0.05, -0.45);
        else on(torn[B.jaw]!, 0.035, -0.012, 0.205, -0.1, -1, 0.1, -0.9, 0.05, -0.45);
      }
      out.curl = 0.30 + 0.12 * ease(JAW.strain, JAW.crack, t) - 0.25 * ease(held.at - 0.02, held.at + 0.05, t);
      out.hook = ease(-0.05, 0.07, t) * (1 - ease(held.at - 0.02, held.at + 0.04, t));
      return out;
    }
    if (kind === 'houndSlam') {
      out.on = !this.killed || t < SLAM.letGo;
      // One hand is there before the other.
      out.reach = ease(-this.arrive, s < 0 ? 0.03 : -0.01, t) * (1 - ease(SLAM.letGo - (s < 0 ? 0.04 : 0), SLAM.letGo + 0.2, t));
      // Its nose is up, so the throat faces the player: the right hand round the windpipe, the left in the side of the neck.
      if (s > 0) on(bones[B.neck]!, 0.035, -0.15, 0.17, -0.15, 1, 0.1, -0.8, 0, 0.6);
      else on(bones[B.neck]!, -0.115, -0.03, 0.12, 1, 0.25, 0, 0.1, 0.5, 0.85);
      out.curl = 0.34 + 0.16 * ease(-0.02, 0.08, t) - 0.35 * ease(SLAM.letGo - 0.05, SLAM.letGo + 0.08, t);
      return out;
    }
    if (kind === 'houndWrench') {
      // The hand on the body's side comes away as it breaks; the other goes through with it and throws the head down.
      const m = this.script.side, letGo = s === m ? WRENCH.letGo : WRENCH.snap + 0.06;
      out.on = t < letGo;
      out.reach = ease(0.16, WRENCH.grip - (s < 0 ? 0.06 : 0), t) * (1 - ease(letGo, letGo + 0.2, t));
      // One hand each side of the skull, over the jaw muscle.
      const flip = this.sides() * s;
      // Wrists only turn so far: past that the skull goes round in the hands.
      const spin = sample(this.script.head!, t, this.f)[1]!, past = spin - clamp(spin, -1.15, 1.15), c = Math.cos(past), n = -Math.sin(past);
      on(bones[B.head]!, flip * 0.095 * c, flip * 0.095 * n, 0.10, -flip * c, -flip * n, 0.05, -flip * s * 0.25 * n, flip * s * 0.25 * c, -1);
      out.curl = 0.26 + 0.16 * ease(WRENCH.grip - 0.08, WRENCH.grip + 0.04, t) - 0.3 * ease(letGo - 0.03, letGo + 0.06, t);
      return out;
    }
    // The stomp keeps the hands out for balance.
    out.reach = 0.55 * windowed(t, 0.08, 0.3, 0.66, 0.98);
    // Thrown up and out by the lift, and down with the blow.
    const up = 0.16 * ease(0.12, STOMP.up, t) - 0.26 * drive(STOMP.drop, STOMP.hit, t);
    this.world(aim, s * (0.42 + 0.6 * Math.max(0, up)), 1.12 + up, -0.42);
    face.set(-s * 0.3, -1, -0.2).applyQuaternion(this.frame);
    fingers.set(-s * 0.1, 0.1, -1).applyQuaternion(this.frame);
    out.curl = 0.25;
    return out;
  }

  /** Which side of the skull is on the player's right, fixed as the hands arrive so they never trade places. */
  private sides(): number {
    if (!this.side) {
      const head = this.e.char.bones[B.head]!;
      face.set(1, 0, 0).applyQuaternion(head.getWorldQuaternion(q));
      this.side = face.dot(this.turn(1, 0, 0)) >= 0 ? 1 : -1;
    }
    return this.side;
  }
  private side = 0;

  private boot(active: boolean): void {
    const { viewmodel, render } = this.w.ctx;
    const { t } = this;
    const stomp = this.kind === 'houndStomp';
    const show = active ? stomp ? windowed(t, 0.04, 0.24, 0.84, STOMP.end - 0.05) : windowed(t, 0.06, WRENCH.plant - 0.06, WRENCH.snap + 0.02, WRENCH.snap + 0.24) : 0;
    if (!show) { viewmodel.clearExecLeg?.(); return; }
    const lift = stomp ? ease(0.10, STOMP.up, t) * (1 - drive(STOMP.drop, STOMP.hit, t)) : ease(0.08, 0.20, t) * (1 - drive(0.22, WRENCH.plant, t));
    let grind = 0;
    if (stomp) {
      // On its head wherever it has got it, until the blow; then into the floor, and twisted there.
      if (!this.killed) this.e.char.bones[B.head]!.localToWorld(this.lay.head.set(0, 0, 0.08));
      grind = windowed(t, STOMP.grind, STOMP.grind + 0.09, STOMP.grind + 0.12, STOMP.grind + 0.2);
      aim.copy(this.lay.head).setY(this.base.y + 0.03 + Math.max(0, this.lay.head.y + 0.05 - this.base.y) * (1 - ease(STOMP.hit - 0.035, STOMP.hit, t)));
      aim.add(this.turn(0.035 * grind, 0, -0.03 * grind));
    } else {
      // On the ribs, up and down with them.
      if (!this.killed) this.e.char.bones[B.chest]!.localToWorld(this.lay.ribs.set(0, 0, 0.12));
      aim.copy(this.lay.ribs).setY(this.lay.ribs.y + 0.17 - 0.03 * ease(WRENCH.plant, WRENCH.plant + 0.05, t));
    }
    viewmodel.toView!(aim, sole);
    // The wrench is done with the leg on the body's side.
    const leg = stomp ? 1 : -this.script.side;
    sole.lerp(stomp ? v.set(0.10, -0.06, -0.52) : v.set(leg * 0.12, -0.16, -0.50), lift);
    sole.lerp(v.set(leg * 0.34, -0.85, -0.42), 1 - show);
    hip.set(leg * 0.20, -0.66 + (stomp ? 0.16 : 0.10) * lift, -0.10);
    knee.set(leg * 0.45, 0.35, -0.8);
    soleUp.copy(UP).transformDirection(render.camera.matrixWorldInverse).transformDirection(render.viewCamera.matrixWorld);
    toe.set(-0.22 * leg - 0.4 * grind, 0.45 * lift, -1).applyQuaternion(this.frame).transformDirection(render.camera.matrixWorldInverse).transformDirection(render.viewCamera.matrixWorld);
    viewmodel.poseExecLeg?.(leg > 0 ? 'R' : 'L', hip, sole, knee, toe, undefined, soleUp);
  }

  dispose(): void {
    const { render, hud } = this.w.ctx;
    hud.dazzle?.(0);
    render.camera.fov = this.fov0;
    render.camera.updateProjectionMatrix();
    render.viewCamera.fov = this.armsFov;
    render.viewCamera.updateProjectionMatrix();
    for (const id of this.fixtures) render.lights.removeFixture?.(id);
    // Cut short once it was in two: nothing is left hanging in the air.
    if (this.killed && this.held) for (const name of ['upper', 'lower'] as const) if (!this.held[name].thrown) this.fling(name);
    this.strands?.dispose();
    this.torn?.dispose();
    const { e } = this;
    if (!e.alive || this.killed) return;
    // Let go of alive: back on its feet on the floor in front, as it was built.
    e.char.root.visible = true;
    e.char.bones.forEach((b, i) => { b.position.copy(this.initial[i]!.pos); b.quaternion.copy(this.initial[i]!.rot); });
    if (this.counter) this.world(e.position, 0, 0, -1.15);
    else e.position.set(this.lay.ribs.x, this.base.y, this.lay.ribs.z);
    e.char.root.position.copy(e.position);
    e.char.root.quaternion.setFromAxisAngle(UP, e.yaw);
    e.center.copy(e.position).y += e.def.chest;
    e.char.root.updateMatrixWorld(true);
  }
}
