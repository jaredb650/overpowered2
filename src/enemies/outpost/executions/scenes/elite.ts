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
import type { HeadPress } from '../../../../characters/headPress';
import type { GrappleGoal } from '../../../../core/contracts';
import { NeckChain } from '../../../../gore/stumps/neckChain';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { ELITE_GROUND_IDS, type Cue, type ExecScene, type HandKey, type SceneApi } from '../scene';
import { GRABBED_CUT } from '../voice';
import { stripHelmet } from './backhand';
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
  put = 0;
  readonly knock = new V();
  constructor(readonly bone: number) {}
}

const _x = new V(), _y = new V(), _z = new V(), _a = new V(), _b = new V(), _c = new V(), _p = new V(), _f = new V();
const legHip = new V(), legSole = new V(), legPole = new V(), legToe = new V(), legUp = new V(), soleW = new V(), hipW = new V(), kneeW = new V(), toeW = new V(), topW = new V();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** One man in the player's hands. Exported for its test. */
export class Hold {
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
    const { bones } = api.char;
    _a.setFromMatrixPosition(bones[HB.head]!.matrixWorld).sub(_b.setFromMatrixPosition(bones[HB.hips]!.matrixWorld));
    this.was = _a.x * _a.x + _a.z * _a.z > 0.01 ? Math.atan2(_a.dot(this.R), _a.dot(this.F)) / RAD : NaN;
    this.head(Number.isNaN(this.was) ? 0 : this.was);
  }
  /** The way his crown pointed when he was taken hold of, degrees right of ahead (NaN: he was not lying flat). */
  private readonly was: number;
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
  /**
   * Turned over on to his face from however he fell, his crown brought round to `deg`: only his trunk and his head are turned,
   * the short way about his own length, and his arms and legs come after them as they will. One that ends across his neck,
   * under his face or folded beneath him is taken out of the way (`clearLimbs`); the rest lie where they drop, so no two lie
   * alike. The scene's clock waits for it (`waitAt`), so a man already on his face costs next to nothing. True while it lasts.
   */
  turnOver(dt: number, deg: number, headAt: THREE.Vector3, headRoll = 0): boolean {
    if (this.settled) return false;
    if (this.clock === 0) this.takeStock(deg);
    this.clock += dt;
    const u = THREE.MathUtils.clamp((this.clock - this.lead) / this.lasts, 0, 1);
    const p = u * u * (3 - 2 * u);
    this.over = p;
    this.head(this.from + this.swing * p);
    // On his side he is as high as he is wide; nothing of it at either end.
    const lift = Math.min(1, p * 6) * Math.abs(Math.sin(this.rolled * (1 - p) * RAD)) * 0.24 * this.s;
    for (const [bone, back, roll] of [[HB.head, 0, this.rolled], [HB.chest, 0.36, this.rolled], [HB.hips, 0.66, this.rolledHips]] as const) {
      const start = this.starts[bone]!;
      _p.copy(headAt).addScaledVector(this.heading, -back * this.s);
      _p.y = this.spot.y + 0.14 * this.s;
      _p.lerpVectors(start.p, _p, p);
      _p.y += lift;
      const g = this.put(bone, _p, 1, 60, 3);
      this.turn(0, roll * (1 - p) + (bone === HB.head ? headRoll * p : 0), g.q);
      // Whatever bend he lay in goes in the first of it; the turn itself is about his length.
      g.turn = g.q.slerp(start.q, 1 - Math.min(1, p * 3));
      // Carried through it: driven, he stuck on his own arm half way and fell back.
      g.put = p > 0 ? 0.85 : 0;
    }
    if (p > 0.4) this.clearLimbs(u, dt);
    // Taken hold of, plates and all, and down on his front.
    const { audio } = this.api.ctx;
    if (this.shoved && u > 0 && !this.heard) this.heard = 1, audio.play('exec_elite_haul', { position: this.starts[HB.chest]!.p, volume: 0.5 });
    if (this.shoved && p > 0.86 && this.heard === 1) {
      this.heard = 2;
      audio.play('ragdoll_armor_thud', { position: _p, volume: 0.7 });
      audio.play('exec_elite_shift', { position: _p, volume: 0.35 });
    }
    if (u >= 1) {
      this.settled = true;
      this.sinceOver = 0;
      // All of him, his head too: left `put`, it stayed nailed to the floor and the slam folded him double lifting the rest.
      this.freeAll();
    }
    return !this.settled;
  }
  /** How he lies now: how far over he has to go, about his own length and round. */
  private takeStock(deg: number): void {
    const { bones } = this.api.char;
    this.from = Number.isNaN(this.was) ? deg : this.was;
    this.swing = ((deg - this.from + 540) % 360 + 360) % 360 - 180;
    this.head(this.from);
    for (const b of [HB.head, HB.chest, HB.hips]) this.starts[b] = { p: new V().setFromMatrixPosition(bones[b]!.matrixWorld), q: bones[b]!.getWorldQuaternion(new THREE.Quaternion()) };
    const flat = this.turn(0, 0, new THREE.Quaternion()).invert();
    const about = (b: number): number => {
      _z.set(0, 0, 1).applyQuaternion(this.starts[b]!.q).applyQuaternion(flat);
      return Math.atan2(_z.x, _z.z) / RAD;
    };
    this.rolled = about(HB.chest);
    this.rolledHips = this.rolled + ((about(HB.hips) - this.rolled + 540) % 360 + 360) % 360 - 180;
    const far = Math.max(Math.abs(this.rolled) / 180, Math.abs(this.swing) / 300);
    this.shoved = far > 0.14;
    this.lead = this.shoved ? 0.13 : 0.02;
    this.lasts = 0.14 + 0.38 * far;
    // The shoulder that comes up and over is the one to take him by.
    const up = (roll: number): number => _x.set(1, 0, 0).applyQuaternion(this.turn(0, roll, this.scratch)).y;
    this.rises = up(this.rolled * 0.8) > up(this.rolled) ? 1 : -1;
  }
  /** Arms and legs that lie where they would spoil it: put out to their own side, each time a little differently. */
  private clearLimbs(u: number, dt: number): void {
    const { bones, rig } = this.api.char;
    const share = Math.min(1, dt / Math.max(dt, (1 - u) * this.lasts));
    for (const [root, mid, end, near, sx, k] of [
      [HB.upperArmL, HB.foreArmL, HB.handL, HB.chest, 1, 0], [HB.upperArmR, HB.foreArmR, HB.handR, HB.chest, -1, 1],
      [HB.thighL, HB.shinL, HB.footL, HB.hips, 1, 2], [HB.thighR, HB.shinR, HB.footR, HB.hips, -1, 3],
    ] as const) {
      const arm = near === HB.chest, body = bones[near]!, inv = this.inv.copy(body.matrixWorld).invert();
      const elbow = _a.setFromMatrixPosition(bones[mid]!.matrixWorld).applyMatrix4(inv).divideScalar(this.s);
      const tip = _b.setFromMatrixPosition(bones[end]!.matrixWorld).applyMatrix4(inv).divideScalar(this.s);
      const bad = arm
        ? sx * elbow.x < 0.17 || sx * tip.x < 0.03 || (tip.y > 0.3 && sx * tip.x < 0.2)
        : elbow.y > -0.24 || sx * elbow.x < -0.06 || tip.y > -0.2;
      if (bad) this.fixed[k] = true;
      if (!this.fixed[k]) continue;
      const a = arm ? (-38 + 112 * this.luck[k]!) * RAD : (66 + 20 * this.luck[k]!) * RAD, b = a + (arm ? 50 * (this.luck[k + 4]! - 0.3) : 26 * (this.luck[k + 4]! - 0.4)) * RAD;
      body.getWorldQuaternion(this.scratch);
      const joint = _p.fromArray(rig.bones[root]!.offset).applyMatrix4(body.matrixWorld);
      for (const [bone, next, ang] of [[root, mid, a], [mid, end, b]] as const) {
        const rest = _x.fromArray(rig.bones[next]!.offset), long = rest.length();
        _y.set(sx * Math.cos(ang), -Math.sin(ang), 0);
        const g = this.put(bone, joint, 1, 0, 0);
        g.turn = g.q.setFromUnitVectors(rest.divideScalar(long), _y).premultiply(this.scratch);
        g.put = share;
        joint.addScaledVector(_y.applyQuaternion(this.scratch), long);
      }
    }
  }
  private settled = false;
  private heard = 0;
  private clock = 0;
  private from = 0;
  private swing = 0;
  private rolled = 0;
  private rolledHips = 0;
  private lead = 0;
  private lasts = 0;
  private over = 0;
  private sinceOver = 0;
  private shoved = false;
  /** 1: his left shoulder comes up; -1: his right. */
  private rises: 1 | -1 = 1;
  private readonly starts: { p: THREE.Vector3; q: THREE.Quaternion }[] = [];
  private readonly fixed = [false, false, false, false];
  private readonly luck = Array.from({ length: 12 }, () => Math.random());
  private readonly scratch = new THREE.Quaternion();
  private readonly inv = new THREE.Matrix4();
  /** Still being turned over: the scene's clock waits. */
  get turning(): boolean {
    return !this.settled;
  }
  /** 0..1: the hand or the boot that turns him is on him. */
  private get onHim(): number {
    if (!this.shoved) return 0;
    return this.settled ? 1 - THREE.MathUtils.smoothstep(this.sinceOver, 0, 0.16) : THREE.MathUtils.smoothstep(this.clock, 0.02, this.lead);
  }
  /** The player's hand on the shoulder that comes over, hauling it. */
  haulOver(dt: number): void {
    const w = this.onHim;
    if (this.settled) this.sinceOver += dt;
    if (w <= 0) return;
    const { bones } = this.api.char;
    const chest = _x.setFromMatrixPosition(bones[HB.chest]!.matrixWorld), at = new V().setFromMatrixPosition(bones[this.rises > 0 ? HB.upperArmL : HB.upperArmR]!.matrixWorld);
    const side = _y.subVectors(at, this.spot).dot(this.R) > 0 ? 'R' : 'L';
    const face = chest.sub(at).addScaledVector(UP, -0.1).normalize().clone();
    at.addScaledVector(face, -0.09 * this.s);
    this.palmAt(side, at, face, _z.copy(this.heading).multiplyScalar(this.heading.dot(this.F) >= 0 ? 1 : -1).clone(), w);
  }
  /** The boot under his ribs that heaves him over, taking over the leg's own `sole`, `toe` and `top` while it lasts. */
  bootOver(dt: number, sole: THREE.Vector3, toe: THREE.Vector3, top: THREE.Vector3): void {
    const w = this.onHim;
    if (this.settled) this.sinceOver += dt;
    if (w <= 0) return;
    const { bones } = this.api.char;
    const chest = _x.setFromMatrixPosition(bones[HB.chest]!.matrixWorld);
    // Out from under him on the side that comes up.
    const out = _y.setFromMatrixPosition(bones[this.rises > 0 ? HB.upperArmL : HB.upperArmR]!.matrixWorld).sub(chest).setY(0);
    if (out.lengthSq() < 0.01) out.crossVectors(this.heading, UP).multiplyScalar(this.rises);
    out.normalize();
    _z.copy(chest).addScaledVector(out, (0.26 - 0.12 * this.over) * this.s).addScaledVector(this.heading, -0.12 * this.s);
    _z.y = this.spot.y + (0.06 + 0.24 * Math.sin(Math.PI * Math.min(1, this.over * 1.1))) * this.s;
    sole.lerp(_z, w);
    toe.lerp(_z.copy(out).multiplyScalar(-0.85).addScaledVector(UP, 0.5), w).normalize();
    top.lerp(_z.copy(UP).multiplyScalar(0.85).addScaledVector(out, 0.5), w).normalize();
  }
  /** His legs out behind his hips along the floor, neither of them quite straight nor alike. */
  legs(hips: THREE.Vector3, hold: number, wide = 0.12): void {
    _y.crossVectors(this.heading, UP);
    for (const [shin, foot, side, k] of [[HB.shinL, HB.footL, -1, 8], [HB.shinR, HB.footR, 1, 9]] as const) {
      const splay = wide * (0.7 + 1.5 * this.luck[k]!), bend = 0.16 * this.luck[k + 2]!;
      for (const [bone, back, off] of [[shin, 0.45, splay], [foot, 0.86 - 0.7 * bend, splay * 1.25 - bend * 0.4]] as const) {
        _x.copy(hips).addScaledVector(this.heading, -back * this.s).addScaledVector(_y, side * off);
        _x.y = this.spot.y + 0.09 * this.s;
        this.put(bone, _x, hold, 11, 7);
      }
    }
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
    g.put = 0;
    g.turn = undefined;
    return g;
  }
  set(bone: number, p: THREE.Vector3, pitch: number, roll: number, hold: number, rate = 14, max = 6): Goal {
    const g = this.put(bone, p, hold, rate, max);
    g.turn = this.turn(pitch, roll, g.q);
    return g;
  }
  /**
   * His right arm out straight along `dir` from the shoulder, elbow locked: `reach` from shoulder to
   * wrist. Both halves are turned as well as pulled.
   */
  armOut(dir: THREE.Vector3, reach: number, hold: number): THREE.Vector3 {
    const { bones, rig } = this.api.char;
    const q = this.armQ;
    // The shortest way there from how it hangs off his chest: rolled any other way the shoulder fights it and the elbow bends.
    bones[HB.chest]!.getWorldQuaternion(_q);
    _x.fromArray(rig.bones[HB.foreArmR]!.offset).normalize();
    _y.copy(dir).applyQuaternion(q.copy(_q).invert());
    q.setFromUnitVectors(_x, _y).premultiply(_q);
    const root = this.root.fromArray(rig.bones[HB.upperArmR]!.offset).applyMatrix4(bones[HB.chest]!.matrixWorld);
    for (const [bone, along] of [[HB.upperArmR, 0], [HB.foreArmR, _x.fromArray(rig.bones[HB.foreArmR]!.offset).length()]] as const) {
      const g = this.put(bone, _a.copy(root).addScaledVector(dir, along), hold, 24, 8);
      g.turn = g.q.copy(q);
    }
    // A ragdoll's elbow bends about the axis it happened to have when he fell, and by the look of it hardly ever comes
    // straight. What is drawn does: his real pose, straightened over it.
    const upper = bones[HB.upperArmR]!, k = THREE.MathUtils.clamp((hold - 0.35) / 0.65, 0, 1);
    upper.quaternion.slerp(q.premultiply(bones[HB.chest]!.getWorldQuaternion(_q).invert()), k);
    bones[HB.foreArmR]!.quaternion.slerp(_q.identity(), k);
    upper.updateMatrixWorld(true);
    return this.wristAt.copy(root).addScaledVector(dir, reach);
  }
  private readonly armQ = new THREE.Quaternion();
  private readonly root = new V();
  private readonly wristAt = new V();
  /** A jolt through a part of him. */
  jolt(bone: number, up: number, along = 0, side = 0): void {
    const g = this.goal(bone);
    g.knock.set(0, 0, 0).addScaledVector(UP, up).addScaledVector(this.heading, along).addScaledVector(this.R, side);
    g.add = g.knock;
  }
  free(...bones: number[]): void {
    for (const b of bones) this.goal(b).hold = this.goal(b).put = 0;
  }
  freeAll(): void {
    for (const g of this.goals) g.hold = g.put = 0;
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

  // The hands and the boot, on the screen.
  view(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return this.api.toView(world, out);
  }
  viewDir(from: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    this.api.toView(from, _f);
    this.api.toView(_c.copy(from).addScaledVector(dir, 0.05), out);
    return out.sub(_f).normalize();
  }
  /**
   * A leg of the player's as it would really stand there: hip, sole and the way the toes point, all in the world, the knee
   * `out` to the right of straight ahead.
   * Drawn the size a leg is at that distance, not the size of the hands' closer view.
   */
  leg(side: 'L' | 'R', hip: THREE.Vector3, sole: THREE.Vector3, out: number, toe: THREE.Vector3, top: THREE.Vector3): void {
    // A knee bends one way: square to the line from hip to foot, ahead of a leg that hangs and above one held out in front.
    const knee = kneeW.subVectors(sole, hip);
    const ahead = knee.dot(this.F), up = knee.y;
    knee.copy(this.F).multiplyScalar(-up).addScaledVector(UP, ahead).normalize().addScaledVector(this.R, out).normalize();
    const { camera, viewCamera } = this.api.ctx.render as { camera?: THREE.PerspectiveCamera; viewCamera?: THREE.PerspectiveCamera };
    const k = camera && viewCamera ? Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360) : 1;
    const seen = (w: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => {
      this.api.toView(w, out);
      out.x *= k;
      out.y *= k;
      return out;
    };
    seen(sole, legSole);
    seen(hip, legHip);
    for (const [dir, out] of [[knee, legPole], [toe, legToe], [top, legUp]] as const) seen(_c.copy(sole).addScaledVector(dir, 0.1), out).sub(legSole).normalize();
    this.api.ctx.viewmodel.poseExecLeg?.(side, legHip, legSole, legPole, legToe, undefined, legUp, 1 / k);
  }
  /** Where the player's own hip is: under the eye, to that side. */
  hip(side: 1 | -1, out: THREE.Vector3, ahead = 0): THREE.Vector3 {
    const { position, eye } = this.api.ctx.player;
    return out.set(position.x, Math.max(this.spot.y + 0.62, eye.y - 0.7), position.z).addScaledVector(this.R, 0.11 * side).addScaledVector(this.F, ahead);
  }
  /** Elbows out and bent, `k` of the way there: an arm that is working, not a stick. */
  elbows(k: number): void {
    for (const [side, x] of [['L', 1], ['R', -1]] as const) {
      const h = this.api.hand(side);
      h.forearm = k > 0.01 ? this.fore[side].set(0.52 * x, 0.42, -0.74).normalize().multiplyScalar(k) : undefined;
    }
  }
  private readonly fore = { L: new V(), R: new V() };
  /** A palm at a place in the world, facing `face`, the fingers along `fingers`. */
  palmAt(side: 'L' | 'R', where: THREE.Vector3, face: THREE.Vector3, fingers: THREE.Vector3, w: number): void {
    if (w <= 0) return;
    _p.copy(where);
    const palm = this.viewDir(_p, face, new V());
    const fing = this.viewDir(_p, fingers, new V());
    this.view(_p, _a);
    wristFrame(_a, palm, fing, _b, _q);
    const h = this.api.hand(side);
    h.anchorSleeve = true;
    h.relief = 0.45;
    h.position.lerp(_b, w);
    h.quaternion.slerp(_q, w);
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
/** Where the clocks of the four scenes wait for him to be on his face. */
const ON_HIS_FACE = 0.42;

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

/** Everything on his head off it: helmet, goggles, mask, whichever way up he is. */
function bareHead(api: SceneApi): void {
  stripHelmet(api);
  const plates = (api.enemy as unknown as { plates?: readonly { hp: number; mesh: THREE.Object3D; spec: { regions: readonly string[] } }[] }).plates;
  if (!plates) return;
  api.point('head', _at);
  let loud = true;
  for (const p of plates) {
    if (!p.spec.regions.includes('head') || p.hp <= 0 || !p.mesh.visible) continue;
    if (loud) {
      p.mesh.getWorldPosition(_b);
      _dir.subVectors(_b, _at);
      if (_dir.lengthSq() < 1e-6) _dir.copy(UP);
      _dir.normalize();
      api.burstPlatesAlong?.(_a.copy(_b).addScaledVector(_dir, 0.2).clone(), _c.copy(_b).addScaledVector(_dir, -0.2).clone(), _dir);
      loud = false;
    }
    if (p.hp > 0) p.mesh.visible = false;
  }
}

/** The pack that would lie between the player and all of it, wrenched off his back and slung aside as he is rolled over. */
function tearPack(api: SceneApi, h: Hold): void {
  const { fx, gore, audio } = api.ctx;
  api.point('back', _at);
  if (!gore.knockPack?.(api.char, _dir.copy(h.R).multiplyScalar(-1).addScaledVector(h.F, 0.7).normalize())) return;
  fx.sparks?.(_at, UP, 10, 0xffe4a8);
  audio.play('exec_elite_shift', { position: _at, volume: 0.38 });
}
/** His tanks do not go up in the hands of the man finishing him, and what is done to his head leaves him nothing to groan with. */
function inHand(api: SceneApi): void {
  const e = api.enemy as unknown as { tankSafe?: boolean; noLastBreath?: boolean };
  if (e.tankSafe === undefined) return;
  e.tankSafe = e.noLastBreath = true;
}

/** What each time his face meets the floor leaves of it, on his own head: flatter, and more of it broken. */
const FACE_LEFT = [0.012, 0.028, 0.043, 0.058] as const;
function faceDown(api: SceneApi, n: number): void {
  const { char, ctx } = api;
  if (n === 1) bareHead(api);
  const scale = char.rig.height / 1.85, front = char.faceFit?.front ?? 0.1 * scale;
  api.point('head', _at);
  const from = api.point('chin', new V()).sub(_at).setY(0).addScaledVector(UP, -1).normalize();
  ctx.gore.maulHead?.(char, {
    from, source: 'execute_eliteSmash', teeth: n === 1, jaw: n === 2, eyes: n === 3 ? 'both' : n === 4 ? 'out' : undefined, crack: n === 4,
    press: [{ normal: new V([0.05, 0.12, -0.1, 0][n - 1]!, 0.08, 1), limit: front - FACE_LEFT[n - 1]! * scale, soft: (0.01 + 0.003 * n) * scale, spread: 2 + 0.25 * n }],
  });
}

/** What was in his skull, out over the floor. */
function brains(api: SceneApi, from: THREE.Vector3, h: Hold): void {
  const { fx, gore } = api.ctx;
  fx.boneFlecks?.(from, UP, 14);
  gore.spillBrain?.(from, _dir.copy(h.F).multiplyScalar(-0.5).addScaledVector(UP, 0.7).normalize(), h.s);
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
const framed = (dist: number, aim: 'head' | 'midChest' | 'hips', drop: number): ExecScene['framing'] => {
  const f = { dist, aim, drop };
  return { downed: f, floor: f, fours: f };
};
const strain = (t: number, k: number): number => k * (Math.sin(t * 61) * 0.6 + Math.sin(t * 97 + 1) * 0.4);

// ---------------------------------------------------------------------------------------------
// 1. The head smash
// ---------------------------------------------------------------------------------------------

const SMASH = { grab: 0.46, hits: [1.12, 1.98, 2.86, 4.0], loose: 5.1, draw: 5.34, length: 5.6 } as const;
const [H1, H2, H3, H4] = SMASH.hits;
/** The head's height, its distance, and its pitch: prone 0, hauled back until he looks at the player 90 and more. */
/** Physics is a few frames behind what it is told: told this much early, his face is on the floor on the beat. */
const LEAD = 0.05;
const smashY: Track = [
  [0, 0.16], [SMASH.grab, 0.15], [0.9, 0.56, 'io'], [0.97, 0.58], [H1 - LEAD, 0.02, 'hit'], [H1 + 0.07, 0.03], [H1 + 0.24, 0.1],
  [1.72, 0.57, 'io'], [1.83, 0.6], [H2 - LEAD, 0.02, 'hit'], [H2 + 0.07, 0.03], [H2 + 0.3, 0.1],
  [2.6, 0.58, 'io'], [2.71, 0.61], [H3 - LEAD, 0.02, 'hit'], [H3 + 0.07, 0.03], [H3 + 0.36, 0.09],
  [3.6, 0.63, 'io'], [3.84, 0.7], [H4 - LEAD, 0.02, 'hit'], [H4 + 0.07, 0.03], [4.3, 0.04], [4.64, 0.5], [4.96, 0.52],
];
const smashPitch: Track = [
  [0, 0], [SMASH.grab, 5], [0.9, 118], [0.97, 122], [H1 - LEAD, -8, 'hit'], [H1 + 0.24, 0],
  [1.72, 122], [1.83, 126], [H2 - LEAD, -8, 'hit'], [H2 + 0.3, 0], [2.6, 124], [2.71, 128], [H3 - LEAD, -8, 'hit'], [H3 + 0.36, 0],
  [3.6, 122], [3.84, 132], [H4 - LEAD, -10, 'hit'], [4.3, 0], [4.64, 116], [4.96, 118],
];
const smashD: Track = [[0, 0.66], [0.9, 0.6], [H1 - LEAD, 0.7, 'hit'], [1.72, 0.58], [H2 - LEAD, 0.7, 'hit'], [2.6, 0.58], [H3 - LEAD, 0.7, 'hit'], [3.7, 0.52], [H4 - LEAD, 0.72, 'hit'], [4.3, 0.7], [4.64, 0.56]];
const smashChest: Track = [
  [0, 0], [0.9, 58], [H1 - LEAD, 0, 'hit'], [1.72, 60], [H2 - LEAD, 0, 'hit'], [2.6, 62], [H3 - LEAD, 0, 'hit'], [3.7, 68], [H4 - LEAD, 0, 'hit'], [4.3, 0], [4.64, 56],
];
interface SmashState { hold: Hold }
const smashes = new WeakMap<SceneApi, SmashState>();

const smash: ExecScene = {
  ...base, id: 'eliteSmash', waitAt: ON_HIS_FACE, crown: 180, fov: 74, follow: 0.07,
  length: SMASH.length, killAt: H4, drawAt: SMASH.draw, levelOutAt: SMASH.loose + 0.06,
  aimAfter: true,
  framing: framed(0.66, 'head', 0.84),
  camera: [
    { t: 0 }, { t: SMASH.grab, drop: 0.06, pitch: 0.03 }, { t: 0.95, drop: -0.1, pitch: 0.02 }, { t: H1, drop: 0.14, pitch: -0.05 }, { t: H1 + 0.16, drop: 0.08 },
    { t: 1.8, drop: -0.12, yaw: 0.03 }, { t: H2, drop: 0.15, pitch: -0.05, yaw: -0.03 }, { t: H2 + 0.18, drop: 0.09 },
    { t: 2.68, drop: -0.13, yaw: -0.04 }, { t: H3, drop: 0.16, pitch: -0.06, yaw: 0.03 }, { t: H3 + 0.22, drop: 0.1 },
    { t: 3.8, drop: -0.24, pitch: 0.03 }, { t: H4, drop: 0.19, pitch: -0.07 }, { t: H4 + 0.24, drop: 0.12 }, { t: 4.68, drop: -0.04, pitch: 0.02 }, { t: 4.98, drop: -0.04, pitch: 0.01 }, { t: 5.2, drop: 0 }, { t: SMASH.length, drop: -0.72 },
  ],
  left: hands(-1, SMASH.grab, SMASH.loose, SMASH.draw, CLAW),
  right: hands(1, SMASH.grab, SMASH.loose, SMASH.draw, CLAW),
  cues: [
    { t: 0.04, say: 'victim' }, { t: 0.1, sound: 'gear_rustle', at: 'midChest', volume: 0.8, pitch: 0.98 },
    { t: SMASH.grab, sound: 'gear_rustle', at: 'head' },
    { t: SMASH.grab, sound: 'exec_elite_clasp', at: 'head', volume: 0.38, on: { plate: 'head' } },
    { t: H1 - 0.009, sound: 'exec_elite_buckle', at: 'head', volume: 0.6, on: { plate: 'head' } },
    { t: H1 - 0.018, sound: 'exec_elite_split', at: 'head', volume: 0.47, on: { plate: 'head' } },
    { t: H2 - 0.39, sound: 'exec_elite_shift', at: 'midChest', volume: 0.4, on: { plate: 'chest' } },
    { t: H3 - 0.48, sound: 'exec_elite_haul', at: 'midChest', volume: 0.5, on: { plate: 'chest' } },
    { t: H4 - 0.81, sound: 'exec_elite_strain', at: 'midChest', volume: 0.54, on: { plate: 'chest' } },
    { t: SMASH.loose + 0.21, sound: 'exec_elite_clasp', at: 'midChest', volume: 0.32, on: { plate: 'chest' } },
    ...SMASH.hits.flatMap((t, i): Cue[] => [
      { t: t - 0.3, sound: 'gear_rustle', at: 'head', volume: 0.7 + 0.1 * i, pitch: 0.98 },
      { t, call: `hit${i + 1}` }, { t, shake: 0.42 + 0.12 * i }, { t, kick: [-0.05 - 0.012 * i, 0.012 * (i % 2 ? 1 : -1)] }, { t, fov: [4 + i, 0.16] },
      { t: t - 0.02, sound: ['exec_elite_smash_1', 'exec_elite_smash_2', 'exec_elite_skull', 'exec_elite_smash_4'][i]!, at: 'head', volume: [0.46, 0.88, 0.8, 1.12][i]! },
    ]),
    { t: H1, sound: 'vox_pain', at: 'head', volume: 0.7 }, { t: H1 + 0.03, sound: 'stomp_snap', at: 'head', volume: 0.28 }, { t: H2 + 0.02, sound: 'exec_elite_wreck', at: 'midChest', volume: 0.2, on: { plate: 'chest' } }, { t: H2, sound: 'stomp_sub', at: 'head', volume: 0.45 },
    { t: H2 + 0.24, sound: 'vox_hit_human', at: 'head', volume: 0.4 }, { t: H3 + 0.05, sound: 'exec_chop_break', at: 'head', volume: 0.4 }, { t: H3, sound: 'stomp_sub', at: 'head', volume: 0.42 },
    { t: H3 + 0.16, sound: 'exec_elite_winded', at: 'head', volume: 0.7, pitch: 0.97 },
    { t: H4 + 0.052, sound: 'head_pop', at: 'head', volume: 0.29 },
    { t: H4 + 0.03, sound: 'stomp_crunch', at: 'head', volume: 0.62 },
    { t: H4 + 0.53, sound: 'exec_elite_haul', at: 'midChest', volume: 0.36, on: { plate: 'chest' } },
    { t: H4 + 0.2, sound: 'ragdoll_armor_thud', at: 'midChest', volume: 0.58, on: { plate: 'chest' } }, { t: SMASH.loose + 0.22, sound: 'exec_elite_drop', at: 'head', volume: 0.36, pitch: 0.98 },
  ],
  kill: { type: 'melee', region: 'head', at: 'head', dir: [0, -1, 0], force: 20, over: 100 },
  hooks: {
    wait: api => holdOf(api).turning,
    begin(api) {
      const hold = holdOf(api);
      inHand(api);
      smashes.set(api, { hold });
    },
    cue(api, name) {
      const s = smashes.get(api);
      const n = Number(name.slice(3));
      if (!s || !n) return;
      if (n < 4) faceDown(api, n);
      s.hold.kickBack([1, 0.85, 0.5, 0.9][n - 1]!);
      api.point('head', _at);
      _at.y = Math.max(_at.y, api.stand!.spot.y + 0.06);
      burstOut(api, _at, 0.5 + 0.35 * n, 3 + 2 * n);
      if (n > 2) api.silence?.();
    },
    killed(api) {
      const s = smashes.get(api);
      if (!s) return;
      faceDown(api, 4);
      api.point('head', _at).y = s.hold.spot.y + 0.06;
      brains(api, _at, s.hold);
    },
    frame(api, t, dt) {
      const s = smashes.get(api);
      if (!s) return;
      const { hold: h } = s;
      const grip = gripOf(t, SMASH.grab, SMASH.loose);
      const lifting = within(t, H1 + 0.24, 1.83) || within(t, H2 + 0.3, 2.71) || within(t, H3 + 0.36, 3.84);
      const pitch = at(smashPitch, t), chest = at(smashChest, t);
      // Struck, he is the floor's for a moment: the hands ride the bounce.
      const struck = SMASH.hits.some(x => within(t, x + 0.02, x + 0.12));
      h.world(at(smashD, t), strain(t, lifting ? 0.006 : 0), at(smashY, t) * h.s, _a);
      const falling = SMASH.hits.some(x => within(t, x - 0.22, x + 0.02));
      const turning = h.turnOver(dt, 180, _a.clone());
      if (!turning && t < SMASH.loose) {
        h.head(180);
        h.set(HB.head, _a, pitch, struck ? strain(t, 14) : 0, struck ? 0.9 : 0.95, falling ? 60 : 16, falling ? 20 : 4.5);
        h.axis(chest, _b).multiplyScalar(-0.36 * h.s).add(_a);
        _b.y = Math.max(_b.y, h.spot.y + 0.14 * h.s);
        h.set(HB.chest, _b, chest, 0, struck ? 0.15 : 0.5, falling ? 40 : 13, falling ? 13 : 4.5);
        // Flat on his belly from the waist down, his legs out behind him on the far side.
        h.world(0.7 + (0.7 - 0.2 * Math.sin(Math.max(0, chest) * RAD)) * h.s, 0, 0.13 * h.s, _b);
        h.set(HB.hips, _b, 0, 0, struck ? 0.12 : 0.45, 12, 5);
        h.legs(_b, struck ? 0 : 0.14, 0.15);
        // He is not done: his hands come up for the wrists that have him. Not after the third.
        const fight = lifting && t < H3 ? 0.4 : 0;
        for (const [bone, side] of [[HB.handL, 1], [HB.handR, -1]] as const) {
          _b.copy(_a).addScaledVector(h.F, 0.02).addScaledVector(h.R, side * (0.27 + strain(t + side, 0.02))).addScaledVector(UP, -0.06);
          h.put(bone, _b, fight, 9, 4);
        }
      } else if (!turning) h.freeAll();
      h.drive(dt);
      h.haulOver(dt);
      h.elbows(grip * (struck ? 0.6 : falling ? 0.15 : lifting ? 0.42 : 0.3));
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

const PRESS = {
  s1: 0.74, wind: 1.44, s2: 1.76, grab: 2.26, on: 2.6, pop: 4.4, back: 4.62, drop: 4.98, again: 5.6, twist: 5.66, off: 6.3, draw: 6.48, length: 6.72,
} as const;
/** How far his head is gone under the boot: it gives in jerks, each one a crack, and a heave on the arm with each. */
const CRACKS = [2.98, 3.3, 3.57, 3.78, 3.95, 4.08, 4.18, 4.27] as const;
const heave = (t: number): number => {
  let n = 0;
  for (const c of CRACKS) if (t >= c - 0.06 && t < c + 0.24) n = Math.max(n, t < c + 0.03 ? (t - c + 0.06) / 0.09 : 1 - (t - c - 0.03) / 0.21);
  return n;
};
const squash = (t: number): number => {
  let n = 0;
  for (const c of CRACKS) n += THREE.MathUtils.smoothstep(t, c, c + 0.06);
  return n / CRACKS.length;
};
/** Both sides of his head closing on each other: the floor on one, the boot on the other. */
const flat = (give: number): HeadPress[] => [1, -1].map(x => ({ normal: new V(x, 0, 0), limit: 0.094 - 0.062 * give, soft: 0.018, spread: 3.4 }));
interface PressState { hold: Hold; popped: boolean; at: THREE.Vector3; cracks: number; arm: THREE.Vector3; armOff: boolean; armGone: boolean; elbow: THREE.Vector3; wrist: THREE.Vector3; reach: number; pull: THREE.Vector3 }
const presses = new WeakMap<SceneApi, PressState>();
/**
 * The boot: metres over his head, and how far back toward the player. Each stomp is a knee pulled up in front of him, held,
 * and the leg driven out straight: the first quick, the second wound up as far as a knee goes.
 */
const bootY: Track = [
  [0.16, 0.06], [0.46, 0.6, 'out'], [0.65, 0.66], [PRESS.s1, 0, 'hit'], [PRESS.s1 + 0.08, 0.045, 'out'], [PRESS.s1 + 0.2, 0], [1.02, 0.02],
  [PRESS.wind, 0.72, 'io'], [PRESS.s2 - 0.09, 0.8, 'out'], [PRESS.s2, -0.02, 'hit'], [PRESS.s2 + 0.07, 0.03, 'out'], [PRESS.s2 + 0.18, 0],
  [PRESS.pop, 0], [PRESS.pop + 0.13, 0.3, 'out'], [PRESS.back, -0.04, 'in'], [4.92, -0.04], [5.3, 0.74, 'io'], [PRESS.again - 0.085, 0.78], [PRESS.again, 0, 'hit'], [PRESS.off - 0.06, 0], [PRESS.off + 0.2, 0.3],
];
const bootD: Track = [
  [0.16, -0.4], [0.46, -0.28], [0.65, -0.32], [PRESS.s1, 0, 'in'], [1.02, 0], [PRESS.wind, -0.3], [PRESS.s2 - 0.09, -0.36], [PRESS.s2, 0, 'in'],
  [PRESS.pop, 0], [PRESS.pop + 0.13, -0.34], [PRESS.back, -0.6], [4.92, -0.6], [5.3, -0.31], [PRESS.again - 0.085, -0.35], [PRESS.again, 0, 'in'], [PRESS.off - 0.06, 0], [PRESS.off + 0.2, -0.45],
];

const press: ExecScene = {
  ...base, id: 'elitePress', waitAt: ON_HIS_FACE, crown: 120, fov: 76, follow: 0.08,
  length: PRESS.length, killAt: PRESS.pop, drawAt: PRESS.draw, levelOutAt: PRESS.off,
  aimAfter: true,
  allowed: f => f.headWhole && f.armL,
  framing: framed(0.75, 'head', 0.16),
  camera: [
    { t: 0 }, { t: 0.5, drop: -0.06, pitch: 0.05 }, { t: PRESS.s1, drop: 0.1, pitch: -0.05 }, { t: PRESS.s1 + 0.2, drop: 0.02 },
    // Wound right up on the standing leg, held, and the whole body put behind it.
    { t: 1.06, drop: 0.04 }, { t: PRESS.wind, drop: -0.1, pitch: 0.12, yaw: 0.03 }, { t: PRESS.s2 - 0.13, drop: -0.16, pitch: 0.16, yaw: 0.05 },
    { t: PRESS.s2, drop: 0.24, pitch: -0.1, yaw: -0.02 }, { t: PRESS.s2 + 0.14, drop: 0.28, pitch: -0.12 }, { t: PRESS.s2 + 0.36, drop: 0.06, pitch: 0.02 },
    { t: PRESS.grab, drop: 0.34, pitch: 0.08, yaw: 0.08 }, { t: PRESS.on, drop: 0.28, pitch: -0.13, yaw: 0.18 },
    // Each heave: up against the arm, then down on the boot as it gives.
    ...CRACKS.flatMap((c, i) => i % 2 ? [] : [{ t: c - 0.05, drop: 0.33 + 0.008 * i, pitch: -0.17, yaw: 0.2 - 0.008 * i }, { t: c + 0.1, drop: 0.24 - 0.012 * i, pitch: -0.1 + 0.008 * i, yaw: 0.16 }]),
    { t: PRESS.pop - 0.03, drop: 0.2, pitch: 0.02, yaw: 0.1 },
    // The arm gives and there is nothing to lean on.
    { t: PRESS.pop + 0.12, drop: -0.04, pitch: 0.24, yaw: -0.05 }, { t: PRESS.back, drop: 0.12, pitch: 0.3, yaw: 0.04 }, { t: 4.9, drop: 0.1, pitch: 0.16 },
    // What is left of it, for a moment, from close to.
    { t: 5.12, drop: 0.34, pitch: 0 }, { t: PRESS.again - 0.09, drop: -0.1, pitch: 0.1 }, { t: PRESS.again + 0.06, drop: 0.3, pitch: -0.04 }, { t: 5.88, drop: 0.24, yaw: 0.06 }, { t: 6.12, drop: 0.32, yaw: -0.06 },
    { t: PRESS.off, drop: 0.14 }, { t: PRESS.length, drop: -0.12 },
  ],
  // Right over him for it: the leg bent under the weight it is carrying.
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: 0.46, fwd: 0, right: -0.04 }, { t: PRESS.s1, fwd: 0.18, right: -0.04 }, { t: PRESS.wind, fwd: 0, right: -0.05 }, { t: PRESS.s2, fwd: 0.27, right: -0.05 }, { t: PRESS.on, fwd: 0.23, right: -0.14, hold: true },
    { t: PRESS.pop - 0.02, fwd: 0.18, right: -0.16 }, { t: PRESS.back, fwd: -0.42, right: 0, hold: true }, { t: 4.9, fwd: -0.38, right: 0 }, { t: 5.36, fwd: -0.04, right: -0.03 },
    { t: PRESS.again, fwd: 0.24, right: -0.03, hold: true }, { t: PRESS.length, fwd: 0, right: 0 },
  ],
  left: hands(-1, PRESS.grab, PRESS.drop, PRESS.draw, HANDS.grip),
  right: hands(1, PRESS.grab, PRESS.drop - 0.12, PRESS.draw, HANDS.grip),
  cues: [
    { t: 0.04, say: 'victim' }, { t: 0.08, sound: 'exec_elite_drag', at: 'midChest', volume: 0.3, pitch: 0.98, on: { plate: 'chest' } },
    { t: PRESS.s1 - 0.018, sound: 'exec_elite_dent', at: 'head', volume: 0.71, on: { plate: 'head' } },
    { t: PRESS.s1 - 0.009, sound: 'armour_crunch', at: 'head', volume: 0.42, pitch: 0.96, cutAt: PRESS.s1 + 0.31, on: { plate: 'head' } },
    { t: PRESS.s2 - 0.006, sound: 'exec_elite_split', at: 'head', volume: 0.69, on: { plate: 'head' } },
    { t: PRESS.grab, sound: 'exec_elite_clasp', at: 'midChest', volume: 0.37, on: { plate: 'chest' } },
    { t: PRESS.on + 0.15, sound: 'exec_elite_haul', at: 'midChest', volume: 0.36, on: { plate: 'chest' } },
    { t: PRESS.pop - 1, sound: 'exec_elite_strain', at: 'midChest', volume: 0.46, on: { plate: 'chest' } },
    { t: 0.44, call: 'pack' }, { t: PRESS.s1, call: 'first' }, { t: PRESS.s1, shake: 0.34 }, { t: PRESS.s1, kick: [-0.05, 0] }, { t: PRESS.s1 - 0.02, sound: 'exec_elite_stomp_1', at: 'head', volume: 0.58 },
    { t: PRESS.s1 + 0.05, sound: 'vox_pain', at: 'head', volume: 0.5, pitch: 0.98 },
    { t: 1.1, sound: 'gear_rustle', at: 'player', volume: 0.8, pitch: 0.98 }, { t: PRESS.s2 - 0.16, sound: 'katana_dash', at: 'player', volume: 0.45, pitch: 0.94 },
    { t: PRESS.s2, call: 'second' }, { t: PRESS.s2, shake: 0.85 }, { t: PRESS.s2, kick: [-0.11, 0.02] }, { t: PRESS.s2, fov: [7, 0.2] },
    { t: PRESS.s2 - 0.024, sound: 'exec_elite_stomp_2', at: 'head', volume: 0.68 },
    { t: PRESS.s2 + 0.08, sound: 'exec_elite_winded', at: 'head', volume: 0.8, pitch: 0.98 },
    { t: PRESS.grab, sound: 'gear_rustle', at: 'forearmR' }, { t: PRESS.on, shake: 0.2 }, { t: PRESS.on + 0.1, sound: 'exec_elite_effort', at: 'player', volume: 0.7 },
    // Everything he has, on an arm that has no more to give: it shakes the player harder and harder.
    ...Array.from({ length: 14 }, (_, i): Cue => ({ t: PRESS.on + 0.12 * (i + 1), shake: 0.05 + 0.011 * i })),
    { t: PRESS.pop - 1.6, sound: 'exec_elite_crush', at: 'head', volume: 0.72, cutAt: PRESS.pop - 0.105 }, { t: PRESS.pop - 1.62, sound: 'exec_elite_stretch', at: 'shoulderR', volume: 0.48, cutAt: PRESS.pop - 0.105 }, { t: PRESS.pop - 0.96, sound: 'exec_takedown_gasp', at: 'head', volume: 0.52, cutAt: PRESS.pop - 0.13 },
    ...CRACKS.flatMap((t, i): Cue[] => [
      // Only some of them are heard on their own: eight snaps closing up sounded like a machine gun.
      ...(i === 1 || i === 4 ? [{ t, sound: i === 4 ? 'exec_neck_snap' : 'bone_snap', at: 'head', volume: 0.3 + 0.05 * i, pitch: 1.1 - 0.06 * i } satisfies Cue] : []), { t, shake: 0.1 + 0.035 * i }, { t, call: 'give' },
    ]),
    { t: PRESS.pop - 0.01, call: 'arm' },
    { t: PRESS.pop - 0.02, sound: 'exec_elite_smash_4', at: 'head', volume: 0.86 }, { t: PRESS.pop, sound: 'head_pop', at: 'head', volume: 0.6 },
    { t: PRESS.pop, sound: 'limb_rip', at: 'shoulderR', volume: 0.69 }, { t: PRESS.pop + 0.02, sound: 'exec_head_rip', at: 'shoulderR', volume: 0.48, pitch: 0.98 },
    { t: PRESS.pop, shake: 0.75 }, { t: PRESS.pop, kick: [0.1, 0.03] }, { t: PRESS.pop, fov: [7, 0.2] },
    { t: PRESS.pop + 0.1, sound: 'player_footstep', at: 'player', volume: 1 }, { t: PRESS.back, sound: 'player_footstep', at: 'player', volume: 0.9 },
    { t: PRESS.drop, call: 'letgo' }, { t: PRESS.drop + 0.4, sound: 'exec_elite_drop', at: 'player', volume: 0.4, pitch: 1.2 },
    { t: PRESS.again, call: 'squelch' }, { t: 5.78, call: 'smear' }, { t: 6.0, call: 'smear' }, { t: PRESS.again - 0.015, sound: 'exec_elite_splat', at: 'head', volume: 0.78 }, { t: PRESS.again, shake: 0.7 }, { t: PRESS.again, kick: [-0.09, 0.01] }, { t: PRESS.again, fov: [6, 0.18] },
    { t: PRESS.twist + 0.09, sound: 'exec_elite_grind', at: 'player', volume: 0.75 },
  ],
  kill: { type: 'melee', region: 'head', at: 'head', dir: [0, -1, 0], force: 10, over: 100 },
  hooks: {
    wait: api => holdOf(api).turning,
    begin(api) {
      const hold = holdOf(api);
      const { bones } = api.char;
      const elbow = bones[HB.foreArmR]!.position.clone(), wrist = bones[HB.handR]!.position.clone();
      inHand(api);
      presses.set(api, { hold, popped: false, at: new V(), cracks: 0, arm: new V(), armOff: false, armGone: false, elbow, wrist, reach: elbow.length() + wrist.length(), pull: new V() });
    },
    cue(api, name) {
      const s = presses.get(api);
      if (!s) return;
      const { hold: h } = s, { fx, gore } = api.ctx;
      api.point('head', _at);
      if (name === 'pack') tearPack(api, h);
      else if (name === 'first') {
        // Any other man's head is gone by now.
        h.kickBack(0.8);
        fx.impact(_at, UP, 'metal', 1);
        fx.sparks?.(_at, UP, 8, 0xffe4a8);
      } else if (name === 'second') {
        h.kickBack(1.7);
        h.jolt(HB.chest, 1.2);
        bareHead(api);
        fx.impact(_at, UP, 'metal', 1.7);
        gore.maulHead?.(api.char, { from: UP, source: 'execute_elitePress' });
        burstOut(api, _at, 0.5, 5);
      } else if (name === 'give') {
        s.cracks++;
        gore.maulHead?.(api.char, {
          from: UP, source: 'execute_elitePress', press: flat(squash(CRACKS[s.cracks - 1]! + 0.06)),
          teeth: s.cracks === 2, jaw: s.cracks === 4, eyes: s.cracks === 6 ? 'one' : undefined,
        });
        const a = Math.random() * Math.PI * 2;
        fx.bloodSpray?.(_at, _dir.set(Math.cos(a), 0.15, Math.sin(a)).normalize(), 0.5 + 0.12 * s.cracks);
        h.jolt(HB.shinL, 1.1);
        h.jolt(HB.shinR, 0.9, 0.5);
      } else if (name === 'arm') {
        // Everything on the arm, and it is the arm that comes: off at the shoulder as the head goes.
        api.silence?.();
        api.point('shoulderR', _at);
        slack(api, s, 0);
        api.sever('armR');
        s.armOff = api.limb !== null;
        fx.bloodJet?.(_at, _dir.copy(h.F).negate().addScaledVector(UP, 0.7).normalize(), 1.6);
        fx.bloodSpray?.(_at, _dir, 1.5, true);
        burstOut(api, _at, 0.8, 5);
      } else if (name === 'letgo') dropArm(api, s);
      else if (name === 'squelch') {
        // What is left of his head goes under the boot a second time: flatter, wider, and the rest of what was in it out.
        gore.maulHead?.(api.char, { from: UP, source: 'execute_elitePress', eyes: 'out', crack: true, press: [...flat(1.34), { normal: new V(0, 0, 1), limit: 0.05 * h.s, soft: 0.02, spread: 3 }] });
        _at.copy(s.at).y = h.spot.y + 0.05;
        burstOut(api, _at, 1.9, 14);
        brains(api, _at, h);
        fx.bloodMist(_at, 0.7, 'headburst');
        // Up round the boot and the shin as well as out over the floor: for the length of the splash there is only blood there.
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.4;
          fx.bloodJet?.(_at, _dir.set(Math.cos(a) * 0.55, 0.85, Math.sin(a) * 0.55).normalize(), 1.1 + 0.5 * Math.random());
        }
        gore.poolBlood?.(_at.x, h.spot.y, _at.z, 0.6);
        h.kickBack(0.9);
        h.jolt(HB.chest, 1.3);
      } else if (name === 'smear') {
        _at.copy(s.at).y = h.spot.y + 0.04;
        for (const side of [1, -1]) fx.bloodSpray?.(_at, _dir.copy(h.R).multiplyScalar(side).addScaledVector(h.F, 0.4 * side).addScaledVector(UP, 0.12).normalize(), 0.9, true);
        fx.bloodHit(_at, UP, 0.7);
      }
    },
    killed(api) {
      const s = presses.get(api);
      if (!s) return;
      s.popped = true;
      const { hold: h } = s;
      // Popped, not gone: flat, open across the top, one eye out of it and the other on its string.
      api.ctx.gore.maulHead?.(api.char, { from: UP, source: 'execute_elitePress', jaw: true, eyes: 'out', crack: true, press: flat(1.08) });
      _at.copy(s.at).y = h.spot.y + 0.05;
      burstOut(api, _at, 1.7, 12);
      brains(api, _at, h);
      api.ctx.gore.poolBlood?.(_at.x, h.spot.y, _at.z, 0.5);
      h.kickBack(0.8);
    },
    frame(api, t, dt) {
      const s = presses.get(api);
      if (!s) return;
      const { hold: h } = s;
      const give = squash(t), yank = heave(t);
      const haulUp = THREE.MathUtils.smoothstep(t, PRESS.grab, PRESS.on + 0.2);
      // Lying on his front with his face turned to the player, the near arm to hand; held there to the end by the boot.
      h.world(0.78, 0.05, (0.13 - 0.045 * give) * h.s, _a);
      const firm = t > PRESS.on ? 0.95 : 0.35;
      const stamped = within(t, PRESS.s1, PRESS.s1 + 0.08) || within(t, PRESS.s2, PRESS.s2 + 0.1);
      const turning = h.turnOver(dt, 120, _a.clone(), -78);
      if (!turning && t < PRESS.off) {
        h.head(120);
        h.set(HB.head, _a, 0, -78, stamped ? 1 : firm, stamped ? 30 : 14, 6);
        _b.copy(_a).addScaledVector(h.heading, -0.36 * h.s);
        if (!s.popped) {
          // The pull has his near shoulder off the floor, and no more of him: his head is pinned to it.
          _b.addScaledVector(h.F, -0.03 * haulUp).y = h.spot.y + (0.15 + 0.07 * haulUp + 0.05 * yank) * h.s;
          h.set(HB.chest, _b, -4 * haulUp, (16 + 8 * yank) * haulUp, stamped ? 0.1 : 0.75, 13, 5);
          _b.addScaledVector(h.heading, -0.36 * h.s).y = h.spot.y + 0.13 * h.s;
          h.set(HB.hips, _b, 0, 0, stamped ? 0 : 0.3, 10, 5);
          h.legs(_b, stamped ? 0 : 0.08, 0.16);
        } else {
          // Flat again without the arm to hang by, and out of the way of what is left of his head.
          _b.addScaledVector(h.F, 0.1).y = h.spot.y + 0.13 * h.s;
          h.set(HB.chest, _b, 0, 0, 0.45, 9, 4);
          h.free(HB.hips, HB.shinL, HB.shinR, HB.footL, HB.footR);
        }
      } else if (!turning) h.freeAll();
      const grip = gripOf(t, PRESS.grab, PRESS.drop), gripR = gripOf(t, PRESS.grab, PRESS.drop - 0.12);
      // By the wrist, straight up past the player's hip from his shoulder, a little further than the arm is long: taut the whole
      // time, and longer with every heave as what holds it together goes.
      const pull = THREE.MathUtils.smoothstep(t, PRESS.grab, PRESS.on);
      // Taut, and then in the last of it the arm itself gives.
      const late = THREE.MathUtils.smoothstep(t, PRESS.pop - 0.4, PRESS.pop);
      const more = pull * (0.03 + 0.13 * give + 0.09 * yank + 0.16 * late);
      const straight = THREE.MathUtils.smoothstep(t, PRESS.grab + 0.1, PRESS.on + 0.3);
      if (!s.armOff) slack(api, s, more);
      if (grip > 0.5 && !s.armOff) {
        const root = new V().setFromMatrixPosition(api.char.bones[HB.upperArmR]!.matrixWorld);
        h.free(HB.handR);
        h.world(0.32 - 0.05 * give, -0.4 - 0.08 * give + strain(t, 0.006 + 0.012 * give), 0.8 + 0.06 * yank, s.arm).sub(root).normalize();
        s.pull.copy(s.arm);
        s.arm.copy(h.armOut(s.pull, s.reach * (0.82 + 0.18 * straight + more), 0.35 + 0.65 * straight));
      } else {
        h.free(HB.handR, HB.upperArmR, HB.foreArmR);
        // Flung out on the floor toward the player by the first stomp, there to be taken.
        if (within(t, PRESS.s1 + 0.1, PRESS.grab)) h.put(HB.handR, h.world(0.42, -0.28, 0.1 + 0.3 * THREE.MathUtils.smoothstep(t, PRESS.s2 + 0.14, PRESS.grab), _b), 0.6, 11, 5);
      }
      h.drive(dt);
      if (!s.popped) api.point('head', s.at);

      let wrist: THREE.Object3D = api.char.bones[HB.handR]!;
      if (s.armOff) {
        const held = looseOf(api)?.piece?.bones?.[HB.handR];
        if (held) wrist = held;
        if (!s.armGone && api.limb) {
          // It comes away all at once, up past his chest with the player going back, and hangs there while he looks at it.
          const u = THREE.MathUtils.smoothstep(t, PRESS.pop, PRESS.pop + 0.16);
          const p = api.ctx.player.position;
          _b.copy(p).addScaledVector(h.F, 0.6).addScaledVector(h.R, -0.16 + strain(t, 0.004)).addScaledVector(UP, 0.72 + 0.14 * u - 0.1 * THREE.MathUtils.smoothstep(t, 4.5, 4.9));
// First on out the way it was being pulled, with nothing at the other end of it any more; then up.
          const fling = THREE.MathUtils.smoothstep(t, PRESS.pop + 0.05, PRESS.pop + 0.2);
          if (dt > 0) s.arm.addScaledVector(s.pull, 1.6 * dt * (1 - fling)).lerp(_b, (1 - Math.exp(-dt * 20)) * fling);
          api.limb.bone = HB.foreArmR;
          held?.updateWorldMatrix(true, false);
          const fore = looseOf(api)?.piece?.bones?.[HB.foreArmR];
          if (held && fore) {
            // Held by the wrist: the forearm goes where it must for that.
            _a.setFromMatrixPosition(held.matrixWorld);
            _b.setFromMatrixPosition(fore.matrixWorld).sub(_a).add(s.arm);
            api.ctx.gore.holdPart?.(api.limb, _b);
          }
          if (Math.random() < 0.6) {
            const stub = looseOf(api)?.piece?.bones?.[HB.upperArmR];
            if (stub) api.ctx.fx.bloodDrip?.(_a.setFromMatrixPosition(stub.matrixWorld), _c.set(0, -0.6, 0), 1.3, true);
          }
        }
      }
      h.elbows(gripR * (0.25 + 0.4 * yank));
      // Both fists round the forearm as on a rope, one above the other, from either side of it.
      wrist.updateWorldMatrix(true, false);
      const held = new V().setFromMatrixPosition(wrist.matrixWorld);
      // The hands do not go back with the arm on the frame it comes off: they are where they had pulled it to.
      if (within(t, PRESS.pop - 0.015, PRESS.pop + 0.1)) held.lerp(s.arm, 1 - THREE.MathUtils.smoothstep(t, PRESS.pop + 0.04, PRESS.pop + 0.1));
      const across = new V().crossVectors(s.pull, UP).normalize();
      if (across.dot(h.R) < 0) across.negate();
      const over = new V().crossVectors(across, s.pull);
      if (over.dot(h.F) < 0) over.negate();
      for (const [side, x, up, w] of [['L', -1, -0.02, grip], ['R', 1, -0.14, gripR]] as const) {
        h.palmAt(side, new V().copy(held).addScaledVector(s.pull, up).addScaledVector(across, x * 0.045), new V().copy(across).multiplyScalar(-x), over, w);
      }

      // The boot: knee and toes the one way, up in front of him and driven down on it; thrown off when the arm goes, and again.
      if (t < 0.06 || t > PRESS.off + 0.2) return void (t > PRESS.off && api.ctx.viewmodel.cancelKick?.());
      const helmet = t < PRESS.s2 ? 0.03 : 0;
      // It sticks, and goes, and sticks: each crack drops the boot, the last of them furthest.
      const sunk = give * 0.6 + 0.4 * THREE.MathUtils.smoothstep(t, PRESS.pop - 0.5, PRESS.pop) * give;
      const y = at(bootY, t);
      const standing = within(t, PRESS.pop + 0.13, 5.36) ? THREE.MathUtils.smoothstep(t, PRESS.pop + 0.13, PRESS.back) * (1 - THREE.MathUtils.smoothstep(t, 4.92, 5.12)) : 0;
      const top = (s.popped ? 0.075 : 0.24 + helmet - 0.165 * sunk - 0.012 * yank) * h.s;
      soleW.copy(s.at);
      soleW.y = h.spot.y + top * (1 - standing) + y * (1 - standing) + 0.01;
      soleW.addScaledVector(h.F, at(bootD, t) + 0.05 * (1 - standing)).addScaledVector(h.R, s.popped ? 0.1 * standing : 0.04 + 0.05 * give);
      // Out goes the last of him: the heel grinds one way and back, as on an insect.
      const bug = at([[PRESS.twist, 0], [5.88, 46], [6.12, -30], [PRESS.off, 6]], t) * RAD;
      const cocked = Math.min(1, Math.max(0, y) * 1.5) * (1 - standing);
      const out = 0.2 + bug;
      toeW.copy(h.F).multiplyScalar(Math.cos(out)).addScaledVector(h.R, Math.sin(out));
      // Round the ball of the foot: it is the heel that sweeps.
      if (bug) soleW.addScaledVector(_b.copy(h.F).multiplyScalar(Math.cos(0.2)).addScaledVector(h.R, Math.sin(0.2)).sub(toeW), 0.12);
      topW.copy(UP).addScaledVector(toeW, -0.35 * cocked).normalize();
      toeW.addScaledVector(UP, 0.35 * cocked).normalize();
      h.bootOver(dt, soleW, toeW, topW);
      // The knee goes where the toes go.
      // Leaning out to the side of it to haul: the eye goes, the hip over the boot does not.
      const lean = THREE.MathUtils.smoothstep(t, PRESS.grab, PRESS.on) * (1 - THREE.MathUtils.smoothstep(t, PRESS.pop, PRESS.back));
      h.leg('R', h.hip(1, hipW, -0.13).addScaledVector(h.R, 0.08 + 0.08 * lean), soleW, -0.15 + 0.5 * bug, toeW, topW);
    },
    end(api) {
      const s = presses.get(api);
      if (s) dropArm(api, s);
      if (s && !s.armOff) slack(api, s, 0);
      api.ctx.viewmodel.cancelKick?.();
    },
  },
};
/** His arm drawn out past its own length at the elbow and the wrist, the sleeve and the flesh with it. */
function slack(api: SceneApi, s: PressState, more: number): void {
  const { bones } = api.char;
  bones[HB.foreArmR]!.position.copy(s.elbow).multiplyScalar(1 + more);
  bones[HB.handR]!.position.copy(s.wrist).multiplyScalar(1 + more * 0.7);
}
function dropArm(api: SceneApi, s: PressState): void {
  if (!s.armOff || s.armGone) return;
  s.armGone = true;
  api.holdLimb(null, _dir.copy(s.hold.R).multiplyScalar(-2.6).addScaledVector(s.hold.F, -0.4).addScaledVector(UP, 0.5));
}

// ---------------------------------------------------------------------------------------------
// 3. The head rip
// ---------------------------------------------------------------------------------------------

/** One thing at a time: the stomp, the hands, forward, back, the pull, off, up, caught, gone. */
const RIP = {
  wind: 0.5, stomp: 0.7, open: 1.02, smack: 1.22, fwd: 1.46, back: 1.66, tear: 2.8, out: 4.0, bring: 4.62, dip: 4.78, up: 4.92, caught: 5.5, look: 5.82, wind2: 5.98, toss: 6.12, draw: 6.38, length: 6.64,
} as const;
/** The heaves of the pull: he sets himself and goes again, and each time a little more of it comes. */
const HEAVES = [1.86, 2.3, 2.8, 3.16, 3.5, 3.78] as const;
const ripHeave = (t: number): number => {
  let n = 0;
  for (const c of HEAVES) if (t >= c && t < c + 0.34) n = Math.max(n, t < c + 0.1 ? (t - c) / 0.1 : 1 - (t - c - 0.1) / 0.24);
  return n;
};
/** 0..1: how much of him has come out, a jerk to a heave. */
const drawn = (t: number): number => {
  if (t < RIP.tear) return 0;
  let n = 0;
  for (let i = 2; i < HEAVES.length; i++) n += THREE.MathUtils.smoothstep(t, HEAVES[i]!, HEAVES[i]! + 0.18) * [0, 0, 0.2, 0.24, 0.27, 0.29][i]!;
  return Math.min(1, n);
};
const ripY: Track = [
  [0, 0.14], [RIP.stomp + 0.2, 0.15], [RIP.smack, 0.2], [RIP.fwd, 0.08, 'in'], [RIP.back, 0.42, 'hit'], [RIP.back + 0.1, 0.38], [RIP.tear, 0.44],
  // It lets go all at once, and what was pulling goes on up over his own head before he has it in hand again.
  [RIP.out, 0.62], [RIP.out + 0.15, 1.56, 'out'], [RIP.out + 0.23, 1.62], [RIP.out + 0.45, 1.06], [RIP.bring, 0.94], [RIP.dip, 0.87], [RIP.up, 1.12, 'in'],
];
const ripD: Track = [[0, 0.62], [RIP.smack, 0.62], [RIP.fwd, 0.74, 'in'], [RIP.back, 0.54, 'hit'], [RIP.out, 0.56], [RIP.out + 0.17, 0.66, 'out'], [RIP.out + 0.2, 0.64], [RIP.bring, 0.54], [RIP.up, 0.56]];
/** Nothing left to pull against: he goes back a step and a half with it. */
const ripBack: Track = [[RIP.out, 0], [RIP.out + 0.3, -0.44, 'out'], [RIP.bring, -0.38]];
const ripPitch: Track = [[0, 0], [RIP.smack, 0], [RIP.fwd, -16, 'in'], [RIP.back, 74, 'hit'], [RIP.tear, 80], [RIP.out, 84], [RIP.out + 0.17, 124, 'out'], [RIP.out + 0.24, 122], [RIP.bring, 88]];
/** In the air: a second of a spiral, one and a half times round, and he comes down looking at the player. */
const AIR = RIP.caught - RIP.up, RISE = (9.81 * AIR) / 2;
function headAt(h: Hold, t: number, out: THREE.Vector3): void {
  // On the neck it is as high as he is big; off it, it is in the player's hands, whoever he was.
  const size = THREE.MathUtils.lerp(h.s, 1, THREE.MathUtils.smoothstep(t, RIP.out, RIP.out + 0.12));
  if (t < RIP.up) {
    const k = ripHeave(t);
    const wob = within(t, RIP.back, RIP.out) ? 0.006 + 0.006 * k : 0.0015;
    h.world(at(ripD, t) + at(ripBack, t) - 0.03 * k, strain(t, wob) + (within(t, RIP.back, RIP.out) ? 0.05 * Math.sin((t - RIP.back) * 4.6) : 0), (at(ripY, t) + 0.05 * k + 0.12 * drawn(t) * (t < RIP.out ? 1 : 0) + strain(t + 3, wob)) * size, out);
    return;
  }
  if (t < RIP.caught) {
    const u = t - RIP.up;
    h.world(0.56 + at(ripBack, t), 0.1 * (u / AIR), 1.12 * size + RISE * u - 4.905 * u * u, out);
    return;
  }
  // Caught low, taking the weight, up to look at it, and away.
  const y: Track = [[RIP.caught, 1.12], [RIP.caught + 0.12, 0.93, 'out'], [RIP.look, 1.1], [RIP.wind2, 1.06], [RIP.toss, 1.2, 'in']];
  const x: Track = [[RIP.caught, 0.1], [RIP.look, 0.08], [RIP.wind2, -0.1], [RIP.toss, 0.36, 'in']];
  h.world(at([[RIP.caught, 0.56], [RIP.look, 0.54], [RIP.toss, 0.6]], t) + at(ripBack, t), at(x, t), at(y, t) * size, out);
}
function headTurn(h: Hold, t: number, out: THREE.Quaternion): void {
  if (t < RIP.up) {
    h.turn(at(ripPitch, t), within(t, RIP.back, RIP.out) ? 9 * Math.sin((t - RIP.back) * 4.6) : 0, out);
    return;
  }
  const u = Math.min(1, (t - RIP.up) / AIR);
  h.turn(88, u * 540, out);
  // The wobble a thrown ball has, gone by the hand.
  out.premultiply(_spin.setFromAxisAngle(h.F, 0.5 * Math.sin(u * Math.PI) * Math.sin(u * 14)));
  if (t > RIP.look) out.premultiply(_spin.setFromAxisAngle(h.F, -0.9 * THREE.MathUtils.smoothstep(t, RIP.wind2, RIP.toss)));
}
const _spin = new THREE.Quaternion();

/** The last wet strings between a neck and a head coming off it: each holds, thins and lets go in its own time. */
class Strings {
  readonly mesh: THREE.Mesh;
  private static readonly N = 30;
  private static readonly RINGS = 11;
  private static readonly SIDES = 5;
  private readonly pos: THREE.BufferAttribute;
  constructor(scene: THREE.Object3D) {
    const { N, RINGS, SIDES } = Strings;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(N * RINGS * SIDES * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    const colour = new Float32Array(N * RINGS * SIDES * 3), c = new THREE.Color();
    const index: number[] = [];
    for (let n = 0; n < N; n++) for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) {
      const a = (n * RINGS + i) * SIDES + j, b = (n * RINGS + i) * SIDES + (j + 1) % SIDES;
      // Muscle, sinew, and some of it only blood.
      c.set(n % 5 === 0 ? 0xc99a80 : n % 3 === 0 ? 0x9c1210 : 0x6e0a0a).toArray(colour, a * 3);
      if (i < RINGS - 1) index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.15, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.name = 'elite:strings';
    scene.add(this.mesh);
  }
  /** `pull` 0..1 through the tear (past 1 the last of them go); from the neck's cut at `a` to the head's at `b`. */
  draw(a: THREE.Vector3, b: THREE.Vector3, F: THREE.Vector3, R: THREE.Vector3, pull: number, t: number): void {
    const { N, RINGS, SIDES } = Strings;
    let k = 0;
    for (let n = 0; n < N; n++) {
      const ang = (n / N) * Math.PI * 2 + 0.7 * Math.sin(n * 3.1), wide = 0.035 + 0.045 * (((n * 13) % 7) / 6);
      const cr = Math.cos(ang) * wide, cf = Math.sin(ang) * wide;
      const gone = 0.4 + 0.66 * ((n * 11) % N) / (N - 1);
      const torn = Math.max(0, pull - gone) * 6;
      const back = Math.max(0.2, 1 - torn);
      for (let i = 0; i < RINGS; i++) {
        const u = i / (RINGS - 1);
        // Torn, the two ends draw back from the middle and hang.
        const v = torn > 0 ? (u < 0.5 ? u * back : 1 - (1 - u) * back) : u;
        const splay = 1 + 0.5 * Math.sin(v * Math.PI) * (n % 2 ? 1 : -0.6);
        _a.lerpVectors(a, b, v).addScaledVector(R, cr * splay).addScaledVector(F, cf * splay);
        _a.y -= Math.sin(v * Math.PI) * (torn > 0 ? 0.06 : 0.014 * (n % 4));
        _a.addScaledVector(R, 0.004 * Math.sin(t * 40 + n * 2 + u * 5));
        const mid = 1 - 0.68 * Math.min(1, pull / gone) * Math.sin(u * Math.PI);
        const r = (0.005 + 0.007 * ((n * 5) % 4) / 3) * mid * (torn > 0 && Math.abs(u - 0.5) < 0.08 ? 0 : 1);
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
interface RipState { hold: Hold; off: boolean; gone: boolean; strings: Strings | null; spine: NeckChain | null; spurt: number; readonly last: THREE.Vector3; readonly q: THREE.Quaternion }
const rips = new WeakMap<SceneApi, RipState>();
const neckW = new V(), stubW = new V(), vel = new V();
const ripBoot: Track = [[0.16, 0.1], [RIP.wind, 0.66, 'out'], [RIP.wind + 0.07, 0.68], [RIP.stomp, 0, 'hit']];

const rip: ExecScene = {
  ...base, id: 'eliteHeadRip', waitAt: ON_HIS_FACE, crown: 0, fov: 76, follow: 0.1,
  length: RIP.length, killAt: RIP.tear, drawAt: RIP.draw, levelOutAt: RIP.toss + 0.06,
  framing: framed(0.6, 'head', 0.34),
  camera: [
    { t: 0, drop: -0.1 }, { t: 0.2, drop: -0.38 }, { t: ON_HIS_FACE, drop: -0.34 }, { t: RIP.wind + 0.05, drop: -0.22, pitch: 0.08 }, { t: RIP.stomp, drop: 0.14, pitch: -0.08 }, { t: RIP.stomp + 0.12, drop: 0.2, pitch: -0.05 },
    { t: RIP.open, drop: 0.2, pitch: 0.02 }, { t: RIP.smack, drop: 0.3 }, { t: RIP.fwd, drop: 0.36, pitch: -0.05 }, { t: RIP.back, drop: 0.12, pitch: 0.12 }, { t: RIP.back + 0.14, drop: 0.16, pitch: 0.06 },
    ...HEAVES.flatMap((c, i) => [{ t: c + 0.1, drop: 0.12 - 0.03 * i, pitch: 0.08 + 0.02 * i, yaw: i % 2 ? 0.05 : -0.05 }, { t: c + 0.32, drop: 0.2 - 0.03 * i, pitch: 0.04 + 0.02 * i, yaw: i % 2 ? 0.02 : -0.02 }]).filter(k => k.t < RIP.out),
    { t: RIP.out - 0.06, drop: 0.06, pitch: 0.22 }, { t: RIP.out + 0.14, drop: -0.2, pitch: 1.07, yaw: -0.04 }, { t: RIP.out + 0.24, drop: -0.12, pitch: 1.0, yaw: 0.04 }, { t: RIP.out + 0.42, drop: 0.12, pitch: 0.6 }, { t: RIP.bring, drop: -0.04, pitch: 0.54 }, { t: RIP.dip, drop: 0, pitch: 0.5 },
    { t: RIP.up + 0.28, drop: -0.08, pitch: 0.86 }, { t: RIP.caught, drop: 0, pitch: 0.58 }, { t: RIP.look, drop: -0.04, pitch: 0.6 },
    { t: RIP.wind2, drop: -0.04, pitch: 0.56, yaw: 0.06 }, { t: RIP.toss, drop: -0.08, pitch: 0.52, yaw: -0.16 }, { t: RIP.length, drop: -0.34, pitch: 0.1 },
  ],
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: RIP.stomp, fwd: 0.04, right: 0, hold: true }, { t: RIP.smack - 0.06, fwd: 0.24, right: 0 }, { t: RIP.fwd, fwd: 0.28, right: 0 },
    { t: RIP.back + 0.06, fwd: 0.08, right: 0 }, { t: RIP.out, fwd: 0, right: 0, hold: true }, { t: RIP.out + 0.3, fwd: -0.44, right: 0.02 }, { t: RIP.bring, fwd: -0.38, right: 0, hold: true }, { t: RIP.length, fwd: -0.38, right: 0 },
  ],
  left: hands(-1, RIP.open, RIP.up, RIP.draw, CLAW),
  right: hands(1, RIP.open, RIP.toss, RIP.draw, CLAW),
  cues: [
    { t: 0.04, say: 'victim' }, { t: 0.08, sound: 'gear_rustle', at: 'midChest', volume: 0.8, pitch: 0.97 },
    { t: RIP.stomp - 0.01, sound: 'metal_plate_destroyed1', at: 'midChest', volume: 0.39, pitch: 0.98, cutAt: RIP.open + 0.05, on: { plate: 'chest' } },
    { t: RIP.stomp - 0.018, sound: 'exec_elite_buckle', at: 'midChest', volume: 0.57, on: { plate: 'chest' } },
    { t: RIP.smack - 0.01, sound: 'exec_elite_clasp', at: 'head', volume: 0.48, on: { plate: 'head' } },
    { t: RIP.back, sound: 'exec_elite_haul', at: 'midChest', volume: 0.42, on: { plate: 'chest' } },
    { t: RIP.tear - 0.32, sound: 'exec_elite_strain', at: 'midChest', volume: 0.64, on: { plate: 'chest' } },
    { t: RIP.out - 0.64, sound: 'exec_elite_shift', at: 'midChest', volume: 0.65, on: { plate: 'chest' } },
    { t: RIP.out - 0.015, sound: 'exec_elite_split', at: 'midChest', volume: 0.56, on: { plate: 'chest' } },
    { t: RIP.wind, sound: 'katana_dash', at: 'player', volume: 0.35, pitch: 0.95 },
    { t: 0.44, call: 'pack' }, { t: RIP.stomp, call: 'mount' }, { t: RIP.stomp - 0.02, sound: 'exec_elite_chest', at: 'midChest', volume: 0.51 }, { t: RIP.stomp + 0.04, sound: 'exec_elite_winded', at: 'head', volume: 1 },
    { t: RIP.stomp, shake: 0.7 }, { t: RIP.stomp, kick: [-0.08, 0] }, { t: RIP.stomp, fov: [6, 0.18] },
    { t: RIP.smack, call: 'smack' }, { t: RIP.smack - 0.02, sound: 'exec_elite_stomp_1', at: 'head', volume: 0.5, pitch: 1.25 }, { t: RIP.smack + 0.12, sound: 'exec_stab_grunt', at: 'head', volume: 0.59 }, { t: RIP.smack, sound: 'gear_rustle', at: 'head' }, { t: RIP.smack, shake: 0.24 },
    { t: RIP.fwd, sound: 'bone_snap', at: 'head', volume: 0.45 }, { t: RIP.fwd, shake: 0.2 }, { t: RIP.fwd, kick: [-0.04, 0] },
    { t: RIP.back, sound: 'exec_neck_snap', at: 'head', volume: 0.9 }, { t: RIP.back, shake: 0.4 }, { t: RIP.back, kick: [0.06, 0.01] }, { t: RIP.back, call: 'taut' },
    { t: 1.9, sound: 'exec_elite_stretch', at: 'collar', volume: 0.38 }, { t: RIP.tear - 0.55, sound: 'exec_head_strain', at: 'collar', volume: 0.3, cutAt: RIP.out - 0.14 },
    { t: RIP.tear, call: 'tear' }, { t: RIP.tear, sound: 'exec_head_pop', at: 'collar', volume: 0.35 }, { t: RIP.out - 1.775, sound: 'exec_elite_tear', at: 'collar', volume: 0.31, cutAt: RIP.out - 0.095 },
    { t: RIP.out + 0.09, sound: 'exec_chop_break', at: 'collar', volume: 0.36 }, { t: RIP.out + 0.01, sound: 'exec_elite_whoosh', at: 'player', volume: 0.35 },
    ...HEAVES.flatMap((t, i): Cue[] => [{ t, shake: 0.14 + 0.04 * i }, ...(i === 1 || i === 3 ? [{ t: t + 0.02, sound: i === 1 ? 'bone_snap' : 'stomp_crunch', at: 'collar', volume: 0.3 + 0.05 * i, pitch: 1 - 0.07 * i } satisfies Cue] : []), { t: t + 0.04, call: 'spurt' }]),
    { t: RIP.out, call: 'loose' }, { t: RIP.out - 0.02, sound: 'exec_elite_spine', at: 'collar', volume: 0.69 }, { t: RIP.out, sound: 'exec_head_rip', at: 'collar', volume: 0.31 }, { t: RIP.out + 0.17, sound: 'player_footstep', at: 'player', volume: 1 }, { t: RIP.out + 0.34, sound: 'player_footstep', at: 'player', volume: 0.9 }, { t: RIP.out, fov: [7, 0.24] }, { t: RIP.out, shake: 0.6 }, { t: RIP.out, kick: [0.09, 0.02] },
    { t: RIP.up, sound: 'gear_rustle', at: 'player', volume: 0.7, pitch: 1.2 }, { t: RIP.up + 0.05, sound: 'katana_dash', at: 'player', volume: 0.2, pitch: 0.98 },
    { t: RIP.caught, sound: 'exec_elite_smash_3', at: 'player', volume: 0.3, pitch: 1.2 }, { t: RIP.caught, sound: 'gear_rustle', at: 'player', volume: 0.6 }, { t: RIP.caught, shake: 0.14 }, { t: RIP.caught, kick: [-0.03, 0] },
    { t: RIP.toss, call: 'toss' }, { t: RIP.toss, sound: 'katana_dash', at: 'player', volume: 0.25, pitch: 0.97 }, { t: RIP.toss + 0.42, sound: 'exec_elite_drop', at: 'player', volume: 0.45 },
  ],
  kill: { type: 'melee', region: 'head', at: 'collar', dir: [0, 1, 0], force: 4, over: 80 },
  hooks: {
    wait: api => holdOf(api).turning,
    begin(api) {
      const hold = holdOf(api);
      inHand(api);
      rips.set(api, { hold, off: false, gone: false, strings: null, spine: null, spurt: 0, last: new V(), q: new THREE.Quaternion() });
    },
    cue(api, name) {
      const s = rips.get(api);
      if (!s) return;
      const { hold: h } = s, { fx, gore } = api.ctx;
      if (name === 'pack') tearPack(api, h);
      else if (name === 'mount') {
        // His chest into the floor, and everything that is not under the boot comes up off it.
        h.jolt(HB.chest, -5);
        h.jolt(HB.head, 2.6);
        h.kickBack(1.8);
        api.point('midChest', _at).y = h.spot.y + 0.05;
        fx.dust?.(_at, UP, 1.4);
        fx.impact(_at, UP, 'concrete', 1.4);
      } else if (name === 'smack') {
        h.jolt(HB.shinL, 0.8);
        h.jolt(HB.shinR, 0.8);
      } else if (name === 'taut') {
        h.jolt(HB.shinL, 2.2, 0.8);
        h.jolt(HB.shinR, 2.4, 0.8);
        h.jolt(HB.foreArmL, 2);
        h.jolt(HB.foreArmR, 2);
      } else if (name === 'tear' && !s.off) {
        api.silence?.();
        api.sever('head');
        s.off = true;
        const bone = looseOf(api)?.piece?.bones?.[HB.head];
        if (bone) {
          s.spine = new NeckChain(1);
          s.spine.scale.setScalar(0.62 * h.s);
          s.spine.position.set(0, -0.06 * h.s, -0.018 * h.s);
          bone.add(s.spine);
          s.strings = new Strings(api.ctx.render.scene);
        }
      }
      if (name === 'spurt' && s.off) {
        // To either side of him and on ahead, over the floor the player can see.
        s.spurt++;
        neckW.setFromMatrixPosition(api.char.bones[HB.neck]!.matrixWorld);
        for (const side of [1, -1]) {
          _dir.copy(h.R).multiplyScalar(side * (0.8 + 0.3 * Math.random())).addScaledVector(h.F, 0.5 + 0.5 * Math.random()).addScaledVector(UP, 0.35).normalize();
          fx.bloodSpray?.(neckW, _dir, 1 + 0.3 * s.spurt, true);
          fx.bloodJet?.(neckW, _dir, 1 + 0.25 * s.spurt);
        }
        _at.copy(neckW).addScaledVector(h.F, 0.16).y = h.spot.y;
        gore.poolBlood?.(_at.x, _at.y, _at.z, 0.22 + 0.1 * s.spurt);
      } else if (name === 'loose') {
        neckW.setFromMatrixPosition(api.char.bones[HB.neck]!.matrixWorld);
        burstOut(api, neckW, 1.5, 11);
        fx.bloodJet?.(neckW, _dir.copy(h.F).multiplyScalar(0.7).addScaledVector(UP, 0.8).normalize(), 2);
        h.kickBack(0.7);
      } else if (name === 'toss') letGo(api, s);
    },
    frame(api, t, dt) {
      const s = rips.get(api);
      if (!s) return;
      const { hold: h } = s;
      const k = ripHeave(t), pull = drawn(t);
      headAt(h, t, _p);
      const target = _p.clone();
      headTurn(h, t, s.q);
      const jerk = within(t, RIP.smack, RIP.back + 0.05);
      if (!s.off) {
        const loose = within(t, RIP.stomp, RIP.stomp + 0.16);
        const g = h.put(HB.head, target, loose ? 0 : t < RIP.smack ? 0.45 : 1, jerk ? 34 : 14, jerk ? 11 : 5);
        g.q.copy(s.q);
        g.turn = g.q;
      } else h.free(HB.head);
      if (h.turnOver(dt, 0, h.world(0.62, 0, 0.14 * h.s, new V()))) s.last.copy(target);
      else if (t < RIP.out + 0.1) {
        h.head(0);
        // Flat out until the boot has him and his neck is hauled back.
        if (t < RIP.back) h.legs(h.world(-0.12, 0, 0.13 * h.s, new V()), within(t, RIP.stomp, RIP.stomp + 0.12) ? 0 : 0.2);
        else h.free(HB.footL, HB.footR);
        // The boot holds his chest down; against it the pull has the rest of him drawn up like a bow.
        const bow = THREE.MathUtils.smoothstep(t, RIP.fwd + 0.08, RIP.back) * (t < RIP.out ? 1 : 0);
        h.world(0.24, 0, (0.14 + 0.03 * k * bow) * h.s, _b);
        h.set(HB.chest, _b, 10 * bow + 6 * k, 0, t < RIP.stomp ? 0.6 : 1, t < RIP.stomp ? 14 : 30, 7);
        h.set(HB.hips, h.world(-0.12, 0, (0.13 + 0.05 * bow + 0.05 * k * bow) * h.s, _b), -8 * bow, 0, t < RIP.stomp ? 0.55 : 0.35, 12, 5);
        if (t >= RIP.back) for (const [b, side] of [[HB.shinL, -1], [HB.shinR, 1]] as const) h.put(b, h.world(-0.95, side * (0.13 + 0.04 * bow), 0.1 + (0.16 + 0.1 * k) * bow, _b), 0.3 * bow, 10, 5);
        // His hands scrabble at the floor until his neck goes, then only pull with the rest of him.
        const claw = t < RIP.stomp || within(t, RIP.stomp + 0.1, RIP.out) ? 0.75 : 0;
        for (const [b, side] of [[HB.foreArmL, -1], [HB.foreArmR, 1]] as const) h.put(b, h.world(0.32, side * 0.46, 0.1, _b), t < RIP.tear ? 0.5 : 0, 12, 5);
        for (const [b, side] of [[HB.handL, -1], [HB.handR, 1]] as const) h.put(b, h.world(0.4 + strain(t * 0.35 + side, t < RIP.tear ? 0.14 : 0.03), side * 0.6, 0.06 + 0.06 * k, _b), claw, 11, 5);
      } else h.freeAll();
      h.drive(dt);

      // Open hands out to either side of his head, wide, and in together.
      const clap = at([[RIP.open, 1], [RIP.smack - 0.08, 1.1], [RIP.smack, 0, 'hit']], t);
      const gripL = gripOf(t, RIP.open, RIP.up - 0.02), grip = gripOf(t, RIP.open, RIP.up - 0.02) + (t > RIP.up ? gripOf(t, RIP.caught, RIP.toss) : 0);
      let bone: THREE.Object3D = api.char.bones[HB.head]!;
      if (s.off) {
        const loose = looseOf(api);
        const held = loose?.piece?.bones?.[HB.head];
        if (held) bone = held;
        if (!s.gone) {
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
        if (s.spine && t < RIP.out) s.spine.extract(neckW, 0.05 + pull);
        else if (s.spine && t < RIP.toss) s.spine.swing(s.q, api.char.bones[HB.chest]!.getWorldQuaternion(_q), (t - RIP.out) % 1.2, 0);
        if (s.strings && t < RIP.out + 0.06) s.strings.draw(neckW, stubW, h.F, h.R, 0.95 * pull + (t >= RIP.out ? 0.05 + (t - RIP.out) * 2 : 0), t);
        else if (s.strings) s.strings.dispose(), (s.strings = null);
        if (Math.random() < 0.6 && t < RIP.toss) api.ctx.fx.bloodDrip?.(stubW, _c.set(0, -0.5, 0), 1.3, true);
      }
      h.elbows(within(t, RIP.smack, RIP.up) ? 0.3 + 0.3 * k : 0);
      // His left is on the left of the screen, lying face down ahead of the player; once caught he faces the other way.
      const wide = 0.118;
      const onHim = THREE.MathUtils.smoothstep(t, RIP.smack, RIP.smack + 0.1);
      if (onHim < 1) {
        // Held out either side of him where they can be seen, and clapped in.
        api.point('head', stubW);
        for (const [side, x] of [['L', -1], ['R', 1]] as const) {
          const spot = new V().copy(stubW).addScaledVector(h.R, x * (0.12 + 0.17 * clap)).addScaledVector(UP, 0.05 + 0.1 * clap).addScaledVector(h.F, -0.06 * clap);
          const face = new V().copy(h.R).multiplyScalar(-x).addScaledVector(UP, -0.25).normalize();
          const fingers = new V().copy(h.F).multiplyScalar(0.85).addScaledVector(UP, -0.35 + 0.5 * clap).normalize();
          h.palmAt(side, spot, face, fingers, side === 'L' ? gripL : grip);
        }
      }
      h.palm('L', bone, [wide, 0.085, -0.03], [-0.96, -0.16, 0.2], [0.05, 0.35, 0.94], gripL * onHim);
      if (t < RIP.up + AIR / 2) h.palm('R', bone, [-wide, 0.085, -0.03], [0.96, -0.16, 0.2], [-0.05, 0.35, 0.94], grip * onHim);
      // Under his jaw and up the side of his face, the way a caught ball sits.
      else h.palm('R', bone, [0.095, 0.0, 0.0], [-0.8, 0.6, 0], [0.1, 0.45, -0.88], grip);

      // The boot that puts his chest on the floor stays there until he is in two.
      if (within(t, 0.06, RIP.bring)) {
        const away = THREE.MathUtils.smoothstep(t, RIP.out, RIP.out + 0.26), up = at(ripBoot, t);
        api.point('back', soleW);
        if (t < RIP.stomp) soleW.y = Math.min(soleW.y, h.spot.y + 0.3 * h.s);
        soleW.addScaledVector(UP, 0.05 + up + 0.25 * Math.sin(away * Math.PI) - 0.25 * away).addScaledVector(h.R, -0.07 - 0.1 * away - 0.09 * Math.min(1, 2 * up)).addScaledVector(h.F, -0.02 - 0.2 * up - 0.75 * away);
        toeW.copy(h.F).addScaledVector(h.R, -0.16).addScaledVector(UP, 0.35 * up).normalize();
        topW.copy(UP).addScaledVector(h.F, -0.35 * up).normalize();
        h.bootOver(dt, soleW, toeW, topW);
        // Well back, the leg out straight along him: it holds him down from behind and is out of the way of the hands.
        h.leg('L', h.hip(-1, hipW, -0.42 + 0.3 * up).addScaledVector(h.R, -0.1), soleW, -0.3, toeW, topW);
      } else if (t >= RIP.bring) api.ctx.viewmodel.cancelKick?.();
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
  vel.multiplyScalar(0.35).addScaledVector(s.hold.R, 3).addScaledVector(s.hold.F, 1.6).addScaledVector(UP, 1.1);
  api.holdLimb(null, vel);
  const loose = looseOf(api);
  if (looseLive(loose) && loose.rag?.parts) for (const p of loose.rag.parts) p.body.setAngvel(_c.set(5, 3, -7), true);
}

// ---------------------------------------------------------------------------------------------
// 4. The body slam
// ---------------------------------------------------------------------------------------------

const SLAM = { grab: 0.62, up: 2.34, sink: 2.52, over: 3.0, top: 3.08, hit: 3.48, loose: 3.9, draw: 4.58, length: 4.84 } as const;
// Twice he does not come: off the floor and back, further and half back. Then to the chest, a dip under him, and up overhead at
// the end of both arms with the player bent back beneath him; and from there one long arc down in front.
const slamPitch: Track = [[0, 0], [SLAM.grab, 4], [0.98, 28], [1.12, 8, 'in'], [1.5, 56], [1.64, 28, 'in'], [1.76, 28], [2.12, 78], [SLAM.up, 88], [SLAM.sink, 84], [SLAM.over, 142], [SLAM.top, 152]];
const slamHipsY: Track = [[0, 0.14], [SLAM.grab, 0.2], [0.98, 0.42, 'out'], [1.12, 0.2, 'in'], [1.22, 0.2], [1.5, 0.7, 'out'], [1.64, 0.36, 'in'], [1.76, 0.36], [2.12, 0.96, 'io'], [SLAM.up, 1.08], [SLAM.sink, 0.98], [SLAM.over, 2.12, 'io'], [SLAM.top, 2.2, 'out']];
const slamHipsD: Track = [[0, 0.42], [SLAM.grab, 0.42], [SLAM.up, 0.5], [SLAM.sink, 0.48], [SLAM.over, 0.16], [SLAM.top, 0.06]];
/** The throw: his hips on a circle round the player's shoulders, `u` 0..1 of the way over and down, and his body whipping after them. */
const THROW = { d: -0.02, y: 1.3 } as const;
/** Rocked from side to side on the way up: he is worked loose, not lifted. */
const slamSide: Track = [[SLAM.grab, 0], [0.98, -0.04], [1.18, 0], [1.5, 0.11], [1.72, 0.04], [2.12, -0.05], [SLAM.sink, 0]];
const throwAt = (u: number): { d: number; y: number; pitch: number } => {
  const a = THREE.MathUtils.lerp(85, -58, u) * RAD, r = 0.76 + 0.64 * u * u;
  return { d: THROW.d + Math.cos(a) * r + 0.2 * u, y: Math.max(0.1, THROW.y + Math.sin(a) * r), pitch: THREE.MathUtils.lerp(152, -8, Math.min(1, u * u * 0.55 + u * 0.45)) };
};
/** `after`: what is left to break in him, one part a frame. All of it on the frame of the hit stopped the game for 80 ms. */
interface SlamState { hold: Hold; room: number; after: (() => void)[] }
const slams = new WeakMap<SceneApi, SlamState>();

const slam: ExecScene = {
  ...base, id: 'eliteSlam', waitAt: ON_HIS_FACE, crown: 0, fov: 78, follow: 0.035,
  length: SLAM.length, killAt: SLAM.hit, drawAt: SLAM.draw, levelOutAt: 4.36,
  aimAfter: true,
  framing: framed(0.7, 'hips', 0.5),
  camera: [
    // Still upright while he is turned: a big man on his side comes up as high as a kneeling one's face.
    { t: 0, drop: -0.1 }, { t: 0.2, drop: -0.44 }, { t: ON_HIS_FACE, drop: -0.42 }, { t: SLAM.grab, drop: 0.2 }, { t: 0.98, drop: 0.08, pitch: -0.03, yaw: 0.03 }, { t: 1.13, drop: 0.09, pitch: 0.17 }, { t: 1.24, drop: 0.12, pitch: 0.12 }, { t: 1.5, drop: 0.02, pitch: -0.02, yaw: -0.09 }, { t: 1.65, drop: 0.05, pitch: 0.24, yaw: -0.03 }, { t: 1.77, drop: 0.09, pitch: 0.18 },
    { t: 2.12, drop: -0.06, pitch: 0.12, yaw: 0.04 }, { t: SLAM.up, drop: -0.12, pitch: 0.14 }, { t: SLAM.sink, drop: 0.12, pitch: 0.06 },
    { t: SLAM.over, drop: -0.34, pitch: 0.06 }, { t: SLAM.top, drop: -0.28, pitch: 0.14, yaw: 0.02 },
    // The look is late on the throw: he goes down through the picture, and it has to catch him up.
    { t: SLAM.top + 0.1, drop: -0.24, pitch: 0.14 }, { t: SLAM.top + 0.2, drop: -0.12, pitch: 0.32 }, { t: SLAM.hit - 0.06, drop: 0.3, pitch: 0.1 }, { t: SLAM.hit, drop: 0.5, pitch: -0.05 }, { t: SLAM.hit + 0.1, drop: 0.6, pitch: -0.08 }, { t: SLAM.loose, drop: 0.36, pitch: 0.06 }, { t: 4.3, drop: 0 }, { t: SLAM.length, drop: -0.5 },
  ],
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: SLAM.grab, fwd: 0.04, right: 0 }, { t: SLAM.sink, fwd: 0, right: 0 }, { t: SLAM.over, fwd: -0.24, right: 0 }, { t: SLAM.top, fwd: -0.32, right: 0, hold: true },
    { t: SLAM.hit, fwd: 0.22, right: 0, hold: 'dead' }, { t: SLAM.length, fwd: 0.1, right: 0 },
  ],
  left: hands(-1, SLAM.grab, SLAM.loose - 0.2, SLAM.draw, CLAW),
  right: hands(1, SLAM.grab, SLAM.loose - 0.2, SLAM.draw, CLAW),
  cues: [
    { t: 0.06, sound: 'gear_rustle', at: 'midChest', volume: 0.7, pitch: 1.05 }, { t: SLAM.hit - GRABBED_CUT, say: 'grabbed' },
    { t: SLAM.grab, sound: 'exec_elite_clasp', at: 'midChest', volume: 0.57, on: { plate: 'chest' } },
    { t: SLAM.grab + 0.5, sound: 'exec_elite_haul', at: 'midChest', volume: 0.46, on: { plate: 'chest' } },
    { t: SLAM.up - 0.7, sound: 'exec_elite_shift', at: 'midChest', volume: 0.4, on: { plate: 'chest' } },
    { t: SLAM.sink, sound: 'exec_elite_strain', at: 'midChest', volume: 0.45, on: { plate: 'chest' } },
    { t: SLAM.hit - 0.018, sound: 'exec_elite_wreck', at: 'midChest', volume: 0.61, on: { plate: 'chest' } },
    { t: SLAM.hit - 0.012, sound: 'exec_elite_dent', at: 'head', volume: 0.22, on: { plate: 'head' } },
    { t: SLAM.grab, sound: 'gear_rustle', at: 'midChest' }, { t: SLAM.grab + 0.1, sound: 'exec_takedown_grunt', at: 'player', volume: 0.53, cutAt: SLAM.grab + 0.6 },
    { t: 1.12, shake: 0.24 }, { t: 1.64, shake: 0.2 },
    { t: SLAM.up - 0.26, sound: 'gear_rustle', at: 'midChest', volume: 0.56 },
    ...[2.7, 2.8, 2.9, 3.0, 3.08].map((t, i): Cue => ({ t, shake: 0.08 + 0.03 * i })), { t: SLAM.sink, sound: 'exec_elite_stretch', at: 'midChest', volume: 0.23, cutAt: SLAM.top },
    { t: SLAM.top, sound: 'katana_dash', at: 'player', volume: 0.19, pitch: 0.93, cutAt: SLAM.hit - 0.08 }, { t: SLAM.hit - 0.29, sound: 'exec_elite_whoosh', at: 'player', volume: 0.4 }, { t: SLAM.top, fov: [-4, 0.2] },
    { t: SLAM.hit - 0.02, sound: 'exec_elite_ground', at: 'midChest', volume: 0.49 }, { t: SLAM.hit + 0.03, sound: 'exec_chop_break', at: 'midChest', volume: 0.26 },
    { t: SLAM.hit + 0.072, sound: 'exec_elite_smash_4', at: 'head', volume: 0.25 }, { t: SLAM.hit - 0.008, sound: 'metal_plate_destroyed2', at: 'midChest', volume: 0.32, cutAt: SLAM.draw - 0.1, on: { plate: 'chest' } },
    { t: SLAM.hit, shake: 1 }, { t: SLAM.hit, kick: [-0.17, 0.03] }, { t: SLAM.hit, fov: [12, 0.28] },
  ],
  kill: { type: 'melee', region: 'chest', at: 'midChest', dir: [0, -1, 0], force: 30, over: 200 },
  hooks: {
    wait: api => holdOf(api).turning,
    begin(api) {
      const hold = holdOf(api);
      // Under a low roof he goes as high as it lets him.
      const roof = api.ctx.physics.raycast?.(_a.copy(hold.spot).addScaledVector(UP, 1.2), UP, 2.4);
      inHand(api);
      slams.set(api, { hold, room: roof ? roof.distance + 1.2 - 0.55 : Infinity, after: [] });
    },
    killed(api) {
      const s = slams.get(api);
      if (!s) return;
      const { hold: h } = s;
      const { gore, fx } = api.ctx;
      const chest = api.point('midChest', new V()), belly = api.point('belly', new V()), head = api.point('head', new V());
      // His plates go first, all along him; then what they were holding in.
      const plates = (): void => { for (const p of [head, chest]) api.burstPlatesAlong?.(_a.copy(p).addScaledVector(UP, 0.3).clone(), _b.copy(p).addScaledVector(UP, -0.25).clone(), _dir.copy(h.F).addScaledVector(UP, 0.35).normalize().clone()); };
      gore.kneeBurstHead?.(api.char, _dir.copy(h.F).addScaledVector(UP, 0.5).normalize());
      const blow = (point: THREE.Vector3, bone: number, region: 'chest' | 'abdomen'): void => gore.blowOut?.(api.char, {
        amount: 400, type: 'melee', point: point.clone(), dir: UP.clone().negate(), force: 60, source: 'execute_eliteSlam', region, bone,
      });
      s.after.push(plates, () => blow(_c.copy(chest).addScaledVector(UP, 0.13), HB.chest, 'chest'), () => void gore.tearOpen?.(api.char, _a.copy(belly).addScaledVector(h.R, -0.16), _b.copy(belly).addScaledVector(h.R, 0.16), {
        amount: 0, type: 'slash', point: belly.clone(), dir: h.R.clone(), force: 30, source: 'execute_eliteSlam', region: 'abdomen', bone: HB.spine,
      }));
      const y = h.spot.y + 0.06;
      for (const [p, k, n] of [[head, 1.8, 12], [chest, 1.6, 12], [belly, 1.2, 8]] as const) {
        _at.set(p.x, y, p.z);
        burstOut(api, _at, k, n);
        gore.poolBlood?.(p.x, h.spot.y, p.z, 0.45);
      }
      fx.bloodMist(chest, 0.6);
      fx.boneFlecks?.(chest, UP, 14);
      h.kickBack(2);
    },
    frame(api, t, dt) {
      const s = slams.get(api);
      if (!s) return;
      s.after.shift()?.();
      const { hold: h } = s;
      const falling = within(t, SLAM.top, SLAM.hit), up = within(t, SLAM.grab, SLAM.top);
      const turning = h.turnOver(dt, 0, h.world(at(slamHipsD, t) + 0.66 * h.s, 0, 0.14, new V()));
      if (!turning && t < SLAM.hit) {
        h.head(0);
        const u = falling ? Math.min(1, (t - SLAM.top) / (SLAM.hit - 0.03 - SLAM.top)) : 0;
        const th = throwAt(u * u * (0.45 + 0.55 * u));
        const pitch = falling ? th.pitch : at(slamPitch, t);
        const wob = up ? strain(t, t < SLAM.up ? 0.016 : 0.01) : 0;
        h.world(falling ? th.d : at(slamHipsD, t), at(slamSide, t) + wob, Math.min(s.room, falling ? th.y : at(slamHipsY, t) * h.s), _p);
        const hips = _p.clone();
        h.set(HB.hips, hips, pitch, 0, 0.95, falling ? 90 : 14, falling ? 26 : 6);
        h.axis(pitch, _b).multiplyScalar(0.34 * h.s).add(hips);
        _b.y = Math.max(_b.y, h.spot.y + 0.1);
        h.set(HB.chest, _b, pitch, 0, falling ? 1 : 0.76, falling ? 90 : 14, falling ? 34 : 6);
        // Overhead his legs swing up in front of him and hang there; in the throw they are the last of him to come over.
        const over = THREE.MathUtils.smoothstep(t, SLAM.sink, SLAM.over);
        for (const [shin, foot, side] of [[HB.shinL, HB.footL, -1], [HB.shinR, HB.footR, 1]] as const) {
          if (over <= 0 || u > 0.55) { h.free(shin, foot); continue; }
          h.axis(pitch - 22, _x).multiplyScalar(-0.46 * h.s).add(hips).addScaledVector(h.R, side * 0.16);
          h.put(shin, _x, 0.5 * over, 12, falling ? 18 : 6);
          h.axis(pitch - 48, _y).multiplyScalar(-0.42 * h.s).add(_x);
          h.put(foot, _y, 0.35 * over, 12, falling ? 18 : 6);
        }
        // His head lolls on the way up, trails the throw, and is whipped into the floor last.
        h.free(HB.head, HB.handL, HB.handR, HB.foreArmL, HB.foreArmR);
        if (falling && t > SLAM.hit - 0.12) h.jolt(HB.head, -3.6, 0.8), h.jolt(HB.shinL, 1.2), h.jolt(HB.shinR, 1.2);
      } else if (!turning) h.freeAll();
      h.drive(dt);
      h.haulOver(dt);
      // Arms right round his waist, the hands locked in front of him.
      const grip = gripOf(t, SLAM.grab, SLAM.loose - 0.2);
      const waist = api.char.bones[HB.spine]!;
      h.palm('L', waist, [0.12, 0.02, 0.1], [0.45, 0, -0.9], [-0.85, 0, 0.5], grip);
      h.palm('R', waist, [-0.12, 0.06, 0.1], [-0.45, 0, -0.9], [0.85, 0, 0.5], grip);
    },
    end(api) {
      for (const next of slams.get(api)?.after.splice(0) ?? []) next();
    },
  },
};

/** The cues are written beat by beat above; the core wants them in the order they fall. */
export const eliteGroundScenes: readonly ExecScene[] = [smash, press, rip, slam].map(sc => ({ ...sc, cues: [...sc.cues].sort((a, b) => a.t - b.t) }));
export const isEliteGround = (id: string): boolean => (ELITE_GROUND_IDS as readonly string[]).includes(id);
