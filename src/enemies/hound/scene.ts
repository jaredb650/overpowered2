import * as THREE from 'three';
import { HoundBone as B } from '../../characters/rig';
import type { DamageInfo } from '../../core/contracts';
import { clamp, smoothstep as ease, wrapAngle } from '../../core/math';
import { HANDS } from '../../weapons/viewmodels/poses';
import type { AiWorld } from '../aiWorld';
import type { Enemy } from '../Enemy';
import { Ligaments } from '../juggernaut/ligaments';
import { smoothAt } from '../outpost/executions/scene';
import { type DogKey, DOGS, END_AT, type EyeKey, EYES, JAW, KILL_AT, SLAM, STOMP, WRENCH } from './direction';
import type { HoundExecution } from './rules';
import { TornHound, type TornHalf } from './split';

const { Vector3, Quaternion, Euler } = THREE;
type V3 = THREE.Vector3;
const rad = Math.PI / 180;
const UP = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);
const v = new Vector3(), w = new Vector3(), aim = new Vector3(), palm = new Vector3(), face = new Vector3(), fingers = new Vector3();
const hip = new Vector3(), sole = new Vector3(), knee = new Vector3(), toe = new Vector3(), soleUp = new Vector3();
const q = new Quaternion(), r = new Quaternion(), part = new Quaternion(), euler = new Euler();
const windowed = (t: number, a: number, b: number, c: number, d: number) => ease(a, b, t) * (1 - ease(c, d, t));
/** Speeds up all the way into the blow. */
const drive = (a: number, b: number, t: number) => { const u = clamp((t - a) / (b - a)); return u * u * (1.7 - 0.7 * u); };

interface Pose { pos: V3; rot: THREE.Quaternion }
/** A half in the hand after the split: where its head was, how it lay, and how far it had bent open. */
interface Held { head: V3; rot: THREE.Quaternion; thrown: boolean; at: number }

const LEGS = Array.from({ length: 12 }, (_, i) => B.upperFL + i);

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
  private readonly start: Pose;
  private readonly initial: Pose[];
  private readonly torn?: TornHound;
  private readonly strands?: Ligaments;
  private readonly held: Record<'upper' | 'lower', Held> = {
    upper: { head: new Vector3(), rot: new Quaternion(), thrown: false, at: JAW.throwUpper },
    lower: { head: new Vector3(), rot: new Quaternion(), thrown: false, at: JAW.throwLower },
  };
  private readonly key: DogKey = { t: 0, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, neck: 0, head: 0, jaw: 0 };
  private readonly fixtures: number[] = [];
  /** Last place each palm had something to hold, for the hand to come away from. */
  private readonly last = { L: new Vector3(), R: new Vector3() };
  /** Lying victim: head and ribs as they were found, and which way its throat faces. */
  private readonly lay = { head: new Vector3(), ribs: new Vector3(), neck: new Vector3(), headRot: new Quaternion() };

  constructor(private readonly w: AiWorld, readonly e: Enemy, readonly kind: HoundExecution, stand: V3 | null) {
    const { player, render, gore } = w.ctx;
    this.counter = !stand;
    this.killAt = KILL_AT[kind];
    this.from = player.position.clone();
    this.base = (stand ?? player.position).clone();
    this.feet = this.from.clone();
    this.yaw0 = player.yaw;
    this.pitch0 = player.pitch;
    this.eye0 = player.eye.y - player.position.y;
    this.fov0 = render.camera.fov;
    this.armsFov = render.viewCamera.fov;
    const { char } = e;
    char.root.updateMatrixWorld(true);
    this.start = { pos: char.root.position.clone(), rot: char.root.quaternion.clone() };
    this.initial = char.bones.map(b => ({ pos: b.position.clone(), rot: b.quaternion.clone() }));
    char.bones[B.head]!.getWorldPosition(this.lay.head);
    char.bones[B.head]!.getWorldQuaternion(this.lay.headRot);
    char.bones[B.neck]!.getWorldPosition(this.lay.neck);
    char.bones[B.chest]!.localToWorld(this.lay.ribs.set(0, 0, 0.12));
    const to = this.counter ? v.copy(e.position) : v.copy(this.lay.head).lerp(this.lay.ribs, 0.08);
    to.sub(this.base);
    const yaw = Math.atan2(-to.x, -to.z);
    this.heading = wrapAngle(yaw - this.yaw0);
    this.frame.setFromAxisAngle(UP, yaw);
    this.arrive = this.counter ? clamp((e.position.distanceTo(this.base) - 1.1) / 9.5, 0.10, 0.34) : 0;
    this.end = END_AT[kind];
    this.t = -this.arrive;
    if (kind === 'houndJawRip' && gore.tornFlesh) {
      this.torn = new TornHound(char, gore.tornFlesh);
      this.strands = new Ligaments('back');
      this.torn.root.add(this.strands.mesh);
      render.scene.add(this.torn.root);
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
    this.look();
    if (this.counter) this.fly();
    else this.lie();
    if (this.kind === 'houndJawRip') this.jawCues(due);
    else if (this.kind === 'houndSlam') this.slamCues(due);
    else if (this.kind === 'houndStomp') this.stompCues(due);
    else this.wrenchCues(due);
  }

  private look(): void {
    const { player } = this.w.ctx;
    const keys = EYES[this.kind], t = this.t;
    const get = (c: Exclude<keyof EyeKey, 't'>) => smoothAt(keys, t, k => k[c]);
    const into = this.counter ? ease(-this.arrive, 0.05, t) : ease(0, 0.27, t);
    const out = 1 - ease(this.end - 0.24, this.end, t);
    this.world(this.feet, get('x'), 0, get('z'));
    this.feet.lerp(this.from, 1 - into);
    player.carry(this.feet);
    const height = this.eye0 + (get('h') - this.eye0) * into;
    player.eye.y = this.base.y + height + (this.from.y - this.base.y) * (1 - into);
    player.yaw = this.yaw0 + (this.heading + get('yaw') * rad) * into;
    player.pitch = this.pitch0 + (-get('down') * rad - this.pitch0) * into;
    const c = Math.cos(player.pitch);
    player.forward.set(-Math.sin(player.yaw) * c, Math.sin(player.pitch), -Math.cos(player.yaw) * c);
    this.lens = this.fov0 + (get('fov') - this.fov0) * into * out;
  }
  private lens = 74;

  // --- the dog -----------------------------------------------------------------------------------------------------

  private sample(t: number): DogKey {
    const keys = DOGS[this.kind]!, k = this.key;
    for (const c of ['x', 'y', 'z', 'pitch', 'yaw', 'roll', 'neck', 'head', 'jaw'] as const) k[c] = smoothAt(keys, t, d => d[c]);
    return k;
  }

  /** Joint by joint from the key, then moved as one so the head is where the hands want it. */
  private place(root: THREE.Object3D, bones: readonly THREE.Bone[], k: DogKey, u: number): void {
    const t = this.t;
    const set = (i: number, x: number, y = 0, z = 0) => {
      const bone = bones[i]!;
      bone.quaternion.setFromEuler(euler.set(x, y, z));
      if (u < 1) bone.quaternion.slerp(this.initial[i]!.rot, 1 - u);
    };
    const limp = this.kind === 'houndSlam' ? ease(SLAM.hit, SLAM.hit + 0.1, t) : ease(JAW.crack, JAW.split, t);
    const kick = (1 - limp) * u;
    const beat = Math.sin(t * 27), other = Math.sin(t * 23 + 2);
    set(B.pelvis, 0.10 * beat * kick, 0, 0.07 * other * kick);
    set(B.spine, 0.12 + 0.10 * beat * kick, 0.06 * other * kick);
    set(B.chest, 0.08 - 0.08 * beat * kick, -0.07 * other * kick);
    set(B.neck, k.neck, 0.09 * other * kick);
    set(B.head, k.head + 0.05 * Math.sin(t * 61) * kick, 0.05 * Math.sin(t * 49) * kick);
    set(B.jaw, k.jaw);
    // Forepaws rake at the chest, hind feet run on nothing.
    for (const s of [0, 1]) {
      const p = Math.sin(t * 25 + s * Math.PI), fore = s ? B.upperFR : B.upperFL, hind = s ? B.thighBR : B.thighBL;
      const side = s ? -1 : 1;
      set(fore, -0.75 + 0.42 * p * kick + 0.7 * limp, 0, side * 0.16);
      set(fore + 1, 0.55 + 0.4 * p * kick);
      set(hind, 0.30 + 0.5 * -p * kick, 0, side * 0.08);
      set(hind + 1, -0.35 + 0.35 * p * kick);
      set(hind + 2, 0.35 + 0.25 * p * kick);
    }
    set(B.tail, 0.3 * beat * kick, 0.3 * other * kick);
    bones[B.pelvis]!.position.lerpVectors(this.initial[B.pelvis]!.pos, v.set(0, 0.64, -0.52), u);
    root.quaternion.copy(this.frame).multiply(q.setFromEuler(euler.set(k.pitch, k.yaw, k.roll, 'YXZ')));
    euler.order = 'XYZ';
    if (u < 1) root.quaternion.slerp(this.start.rot, 1 - u);
    root.updateMatrixWorld(true);
    this.world(aim, k.x, k.y, k.z);
    bones[B.head]!.getWorldPosition(v);
    aim.sub(v);
    // From its own arc into the hands, rather than along a string.
    if (u < 1) aim.lerp(v.copy(this.start.pos).sub(root.position), 1 - u).y += 0.10 * Math.sin(Math.PI * u);
    root.position.add(aim);
    root.updateMatrixWorld(true);
  }

  /** Lifts a body whose parts would be in the floor: a ragdoll let go of from inside it is thrown out of it. */
  private ground(root: THREE.Object3D, bones: readonly THREE.Bone[]): void {
    const defs = this.e.char.rig.bones;
    let low = Infinity;
    for (let i = 0; i < bones.length; i++) {
      const hit = defs[i]!.hit;
      if (!hit) continue;
      const m = bones[i]!.matrixWorld.elements;
      const y = (p: readonly number[]) => m[1]! * p[0]! + m[5]! * p[1]! + m[9]! * p[2]! + m[13]!;
      low = Math.min(low, Math.min(y(hit.from), y(hit.to)) - hit.radius);
    }
    if (low >= this.base.y) return;
    root.position.y += this.base.y - low;
    root.updateMatrixWorld(true);
  }

  private fly(): void {
    const { e, t } = this;
    if (this.killed && !this.torn) return;
    const u = this.arrive > 0 ? clamp((t + this.arrive) / this.arrive) : 1;
    const k = this.sample(t);
    if (!this.torn || t < JAW.crack) {
      this.place(e.char.root, e.char.bones, k, u * u * (1.6 - 0.6 * u));
      if (this.kind === 'houndSlam' && t > 0.5) this.ground(e.char.root, e.char.bones);
      this.world(e.position, 0, 0, -1.15);
      e.char.bones[B.chest]!.getWorldPosition(e.center);
      return;
    }
    const { torn } = this;
    if (!torn.root.visible) {
      torn.copy(e.char);
      torn.root.visible = true;
      e.char.root.visible = false;
    }
    this.half(torn.upper, k, -1);
    this.half(torn.lower, k, 1);
    this.fibres();
  }

  /** One half of the dog: opening away from the other, then hanging from the hand that has it, then gone. */
  private half(h: TornHalf, k: DogKey, s: 1 | -1): void {
    const { t } = this;
    const top = s < 0, held = this.held[top ? 'upper' : 'lower'];
    if (held.thrown) return;
    const { root, bones } = h;
    this.place(root, bones, k, 1);
    const hang = ease(JAW.split, JAW.split + 0.24, t), slack = ease(JAW.split - 0.04, JAW.split + 0.12, t);
    // The tear runs from the mouth to the tail: each joint gives a moment after the one ahead of it.
    const wag = 0.16 * hang * Math.sin((t - JAW.split) * 13);
    const bend = (i: number, a: number, b: number, much: number, droop: number) => {
      const open = drive(a, b, t) * much * s;
      bones[i]!.quaternion.multiply(q.setFromAxisAngle(X, open * (1 - slack) + (droop + wag * 0.6) * slack));
    };
    bend(B.head, JAW.crack, JAW.crack + 0.12, 0.30, top ? -0.1 : 0);
    bend(B.neck, JAW.tear, JAW.tear + 0.15, 0.36, top ? 0.12 : 0.05);
    bend(B.chest, JAW.tear + 0.08, JAW.tear + 0.24, 0.30, top ? 0.16 : -0.05);
    bend(B.spine, JAW.tear + 0.16, JAW.split, 0.36, top ? 0.2 : -0.05);
    root.updateMatrixWorld(true);
    if (t < JAW.split) {
      bones[B.head]!.getWorldPosition(held.head);
      held.rot.copy(root.quaternion);
      return;
    }
    // In the hand: nose up, the rest of it swinging below, the open side turned to the player.
    const wind = ease(held.at - 0.20, held.at - 0.10, t) * (1 - drive(held.at - 0.10, held.at, t)), fling = drive(held.at - 0.10, held.at, t);
    if (top) this.world(aim, -0.40 + 0.17 * wind - 0.22 * fling, 1.70 + 0.04 * wind + 0.10 * fling, -0.66 + 0.14 * wind - 0.30 * fling);
    else this.world(aim, 0.44 - 0.15 * wind + 0.22 * fling, 1.44 + 0.05 * wind + 0.20 * fling, -0.72 + 0.14 * wind - 0.32 * fling);
    q.setFromEuler(top ? euler.set(-1.22 - 0.75 * fling + 0.25 * wind, 0.35, 0.30) : euler.set(-1.48 - 0.5 * fling + 0.2 * wind, -2.55, -0.10, 'YXZ'));
    euler.order = 'XYZ';
    root.quaternion.copy(held.rot).slerp(r.copy(this.frame).multiply(q), hang);
    root.updateMatrixWorld(true);
    bones[B.head]!.getWorldPosition(v);
    root.position.add(aim.lerp(held.head, 1 - hang).sub(v));
    root.updateMatrixWorld(true);
  }

  /** Flesh still joining the halves, at the front of the tear as it runs back. */
  private fibres(): void {
    const { t, torn } = this;
    const p = clamp((t - JAW.tear) / (JAW.split + 0.06 - JAW.tear));
    if (p >= 1) { this.strands!.mesh.visible = false; return; }
    const i = p < 0.3 ? B.neck : p < 0.68 ? B.chest : B.spine;
    torn!.lower.bones[i]!.localToWorld(v.set(0, -0.03, 0.1));
    torn!.upper.bones[i]!.localToWorld(w.set(0, 0.03, 0.1));
    this.strands!.pose(v, w, 0.085, p * 0.92);
  }

  /** Flat on the floor and fighting it: found where the ragdoll left it, the head brought to the hands. */
  private lie(): void {
    if (this.killed) return;
    const { t, e } = this;
    const { bones, root } = e.char;
    const wrench = this.kind === 'houndWrench';
    const pinned = ease(0.1, 0.3, t);
    for (let i = 0; i < bones.length; i++) {
      bones[i]!.position.copy(this.initial[i]!.pos);
      bones[i]!.quaternion.copy(this.initial[i]!.rot);
    }
    const fight = pinned * (0.55 + 0.45 * Math.sin(t * 9));
    for (const i of LEGS) bones[i]!.quaternion.multiply(q.setFromAxisAngle(X, 0.24 * fight * Math.sin(t * 24 + i * 2.2)));
    bones[B.jaw]!.quaternion.setFromAxisAngle(X, (0.35 + 0.3 * Math.sin(t * 17)) * pinned);
    bones[B.chest]!.quaternion.multiply(q.setFromAxisAngle(UP, 0.05 * fight * Math.sin(t * 19)));
    root.updateMatrixWorld(true);
    if (wrench) {
      // The head comes up off the floor to the player, then round.
      const pull = ease(0.42, 0.62, t) * 0.55 + 0.45 * drive(0.62, WRENCH.first, t) - 0.18 * windowed(t, WRENCH.first + 0.02, 0.96, 1.0, WRENCH.snap);
      const spin = 0.45 * drive(0.66, WRENCH.first, t) - 0.25 * windowed(t, WRENCH.first + 0.02, 0.97, 1.04, 1.12) + 1.75 * drive(1.08, WRENCH.snap, t);
      const neck = bones[B.neck]!, head = bones[B.head]!;
      neck.getWorldPosition(v);
      head.getWorldPosition(aim).sub(v).normalize();
      w.copy(this.base).setY(this.base.y + 1.0).sub(v).normalize();
      this.twist(neck, r.setFromUnitVectors(aim, w), 0.62 * pull);
      // Brought round to look up at the player, its nose along the pull.
      head.getWorldQuaternion(q);
      face.set(0, 0, 1).applyQuaternion(q);
      w.copy(this.base).setY(this.base.y + 0.9).sub(head.getWorldPosition(v)).normalize();
      this.twist(head, r.setFromUnitVectors(face, w), 0.5 * pull);
      head.quaternion.multiply(q.setFromAxisAngle(Z, spin * 0.72));
      neck.quaternion.multiply(q.setFromAxisAngle(Z, spin * 0.28));
      root.updateMatrixWorld(true);
    }
    bones[B.chest]!.getWorldPosition(e.center);
  }

  /** Turns `bone` by the world turn `by`, `u` of the way. */
  private twist(bone: THREE.Bone, by: THREE.Quaternion, u: number): void {
    bone.parent!.getWorldQuaternion(q);
    part.identity().slerp(by, u);
    // parent⁻¹ · turn · parent · local
    bone.quaternion.premultiply(q).premultiply(part).premultiply(q.invert());
    bone.updateMatrixWorld(true);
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

  private jawCues(due: (at: number) => boolean): void {
    const { ctx } = this.w;
    if (due(-this.arrive + 0.01)) this.hit('katana_whoosh_low', 0, 1.2, 0.5);
    if (due(0)) {
      this.hit('corpse_body', 0.24, 0.9);
      this.hit('sump_hound_maul', 0);
      this.hit('hit_punch', 0, 0.75, 0.7);
    }
    if (due(0.31) || due(0.55)) this.hit('gear_rustle', 0.07, 0.9);
    if (due(0.36)) this.hit('sump_hound_bite', 0, 0.92, 0.75);
    if (due(0.60)) this.hit('exec_head_strain', 0.05, 0.95);
    if (due(JAW.crack)) {
      this.hit('exec_chop_break', 0.2, 0.82);
      this.hit('exec_neck_snap', 0, 1.15);
      this.hit('sump_hound_hurt', 0, 1.1);
      this.bleed(this.mouth(v), 0.1, 0.5, 0.5, 0.75);
      ctx.fx.boneFlecks?.(this.mouth(v), UP, 9);
    }
    if (due(JAW.tear)) {
      this.hit('exec_head_rip', 0.1, 0.85);
      this.hit('flesh_tear', 0, 0.8);
      this.tearAt(B.neck, 0.9);
    }
    if (due(JAW.tear + 0.12)) { this.tearAt(B.chest, 1.15); this.hit('exec_chop_break', 0.08, 0.7, 0.7); }
    if (due(JAW.tear + 0.22)) this.tearAt(B.spine, 1.0);
    if (due(JAW.split + 0.07)) {
      this.hit('blood_spill', 0, 0.95);
      for (const h of [this.torn?.upper, this.torn?.lower]) if (h) this.drip(h, 0.7);
    }
    for (const [name, held] of Object.entries(this.held)) {
      const h = this.torn?.[name as 'upper' | 'lower'];
      if (!h || held.thrown) continue;
      if (due(held.at - 0.12)) this.hit('katana_whoosh_low', 0, name === 'upper' ? 0.95 : 0.85, 0.8);
      if (this.t > held.at) this.fling(name as 'upper' | 'lower');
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
    const h = this.torn![name], top = name === 'upper';
    this.held[name].thrown = true;
    this.w.ctx.gore.dropTorn?.(h, this.turn(top ? -3.6 : 3.4, top ? 2.1 : 1.7, -3.9).clone(), this.turn(-3.4, top ? 1.8 : -2.2, top ? 1.6 : -1.4).clone());
    this.hit('body_drag', 0.05, 1.1, 0.5);
  }

  private slamCues(due: (at: number) => boolean): void {
    const { ctx } = this.w;
    if (due(-this.arrive + 0.01)) this.hit('katana_whoosh_low', 0, 1.2, 0.5);
    if (due(0)) {
      this.hit('corpse_body', 0.24, 0.95);
      this.hit('hit_punch', 0, 0.8, 0.8);
      this.hit('sump_hound_maul', 0, 1.06);
    }
    if (due(0.2)) this.hit('exec_head_strain', 0.05, 1.1, 0.7);
    if (due(0.50)) this.hit('katana_whoosh_low', 0, 0.72, 1);
    if (due(SLAM.hit)) {
      this.e.char.bones[B.neck]!.getWorldPosition(aim);
      this.hit('stomp_impact', 0.5, 0.86);
      this.hit('body_fall_concrete', 0, 0.8);
      this.hit('exec_neck_snap', 0, 0.85);
      ctx.render.post.radialBlur(0.12, 0.08);
      ctx.fx.dust?.(this.world(v, 0, 0.03, -0.9), UP, 0.35);
      this.bleed(this.mouth(aim), 0.3, 0.7, -0.3, 0.9);
      this.bleed(aim, -0.6, 0.4, -0.2, 0.7);
      ctx.fx.boneFlecks?.(aim, UP, 8);
    }
    if (due(SLAM.hit + 0.09)) this.hit('blood_splat', 0, 0.95, 0.8);
  }

  private stompCues(due: (at: number) => boolean): void {
    if (due(0.06)) this.hit('gear_rustle', 0);
    if (due(0.14)) this.hit('sump_hound_hurt', 0, 1.05, 0.8);
    if (due(STOMP.hit - 0.13)) this.hit('katana_whoosh_low', 0, 0.85, 0.7);
    if (due(STOMP.hit)) {
      this.hit('stomp_hit', 0.42, 0.88);
      this.hit('stomp_crunch', 0, 0.95);
      this.w.ctx.render.post.radialBlur(0.08, 0.07);
    }
    if (due(STOMP.hit + 0.06)) this.hit('stomp_splat', 0);
  }

  private wrenchCues(due: (at: number) => boolean): void {
    const { ctx } = this.w;
    if (due(0.05)) this.hit('gear_rustle', 0, 0.9);
    if (due(WRENCH.plant)) {
      this.hit('stomp_hit', 0.24, 1.05, 0.8);
      this.hit('exec_chop_break', 0, 0.75, 0.55);
      this.hit('sump_hound_hurt', 0);
      ctx.fx.dust?.(this.lay.ribs, UP, 0.25);
    }
    if (due(WRENCH.grip)) this.hit('sump_hound_bite', 0.05, 1.05, 0.6);
    if (due(0.66)) this.hit('exec_head_strain', 0, 0.95);
    if (due(WRENCH.first)) {
      this.hit('exec_corkscrew_crack', 0.14, 1);
      this.bleed(this.mouth(aim), 0.2, 0.3, 0.3, 0.45);
    }
    if (due(WRENCH.snap - 0.1)) this.hit('exec_takedown_pull', 0, 1.1, 0.7);
    if (due(WRENCH.snap)) {
      this.hit('exec_neck_snap', 0.3, 0.82);
      this.hit('exec_chop_break', 0, 0.9);
      this.bleed(this.mouth(aim), 0.5, 0.5, 0.1, 0.85);
      ctx.fx.boneFlecks?.(this.e.char.bones[B.neck]!.getWorldPosition(v), UP, 7);
      ctx.render.post.radialBlur(0.07, 0.07);
    }
    if (due(WRENCH.letGo + 0.12)) this.hit('body_thud', 0, 1.1, 0.7);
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
    render.setViewOccluder?.(!active ? null : torn ? (this.held.lower.thrown ? null : torn.root) : this.killed ? null : this.e.char.root);
    if (this.kind === 'houndStomp' || this.kind === 'houndWrench') this.boot(active);
    const hands = viewmodel.execHands!;
    for (const s of [-1, 1] as const) {
      const side = s < 0 ? 'L' : 'R', h = hands[side];
      const grip = this.grip(s);
      h.shown = active && grip.reach > 0.001;
      if (!h.shown) continue;
      // Up and ready while it is still in the air, never stretched out after it.
      if (grip.on) viewmodel.toView!(aim, this.last[side]).clampLength(0, t < 0 ? 0.62 : 0.95);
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
        const open = HANDS.open[i]!, shut = open + (HANDS.hilt[i]! - open) * clamp(grip.curl + (finger ? 0.03 * (finger - 2.5) : 0));
        // Hooked: straight at the knuckle, bent hard at the two joints past it, as over a ledge.
        const hook = !finger ? HANDS.ball[i]! - shut : joint === 0 ? -0.25 : joint === 1 ? 0.22 : joint === 2 ? 0.24 : 0;
        h.pose[i] = shut + hook * grip.hook;
      }
    }
    hands.solve(time.playerElapsed);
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
      const top = s < 0, held = this.held[top ? 'upper' : 'lower'];
      const torn = this.torn!.root.visible ? this.torn![top ? 'upper' : 'lower'].bones : bones;
      out.on = !held.thrown;
      out.reach = ease(-this.arrive, -0.01, t) * (1 - ease(held.at + 0.02, held.at + 0.22, t));
      // In at the corners of the mouth, so it stays open to the eye: left palm up under its roof, right down on the tongue.
      if (out.on) {
        if (top) on(torn[B.head]!, -0.035, -0.066, 0.285, 0.1, 1, 0.1, 0.9, 0.05, -0.45);
        else on(torn[B.jaw]!, 0.035, -0.012, 0.205, -0.1, -1, 0.1, -0.9, 0.05, -0.45);
      }
      out.curl = 0.30 + 0.12 * ease(0.6, JAW.crack, t) - 0.25 * ease(held.at - 0.02, held.at + 0.05, t);
      out.hook = ease(-0.05, 0.07, t) * (1 - ease(held.at - 0.02, held.at + 0.04, t));
      return out;
    }
    if (kind === 'houndSlam') {
      out.on = !this.killed;
      out.reach = ease(-this.arrive, -0.01, t) * (1 - ease(SLAM.letGo - (s < 0 ? 0.08 : 0), SLAM.letGo + 0.2, t));
      // Its nose is up, so the throat faces the player: the right hand round the windpipe, the left in the side of the neck.
      if (s > 0) on(bones[B.neck]!, 0.035, -0.15, 0.17, -0.15, 1, 0.1, -0.8, 0, 0.6);
      else on(bones[B.neck]!, -0.115, -0.03, 0.12, 1, 0.25, 0, 0.1, 0.5, 0.85);
      out.curl = 0.34 + 0.16 * ease(-0.02, 0.08, t) - 0.35 * ease(SLAM.letGo - 0.05, SLAM.letGo + 0.08, t);
      return out;
    }
    if (kind === 'houndWrench') {
      const letGo = WRENCH.letGo + (s < 0 ? 0.03 : 0);
      out.on = !this.killed;
      out.reach = ease(0.16, WRENCH.grip, t) * (1 - ease(letGo, letGo + 0.2, t));
      // One hand each side of the skull, over the jaw muscle.
      const flip = this.sides() * s;
      on(bones[B.head]!, flip * 0.095, 0.0, 0.10, -flip, 0, 0.05, 0, flip * s * 0.25, -1);
      out.curl = 0.26 + 0.16 * ease(WRENCH.grip - 0.08, WRENCH.grip + 0.04, t) - 0.3 * ease(letGo - 0.03, letGo + 0.06, t);
      return out;
    }
    // The stomp keeps the hands out for balance.
    out.reach = 0.55 * windowed(t, 0.08, 0.3, 0.62, 0.92);
    this.world(aim, s * 0.42, EYES.houndStomp[0]!.h - 0.50, -0.42);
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
    const show = active ? stomp ? windowed(t, 0.04, 0.24, 0.72, STOMP.end - 0.06) : windowed(t, 0.06, WRENCH.plant - 0.04, WRENCH.letGo, WRENCH.end - 0.08) : 0;
    if (!show) { viewmodel.clearExecLeg?.(); return; }
    const lift = stomp ? ease(0.10, STOMP.up, t) * (1 - drive(STOMP.up + 0.04, STOMP.hit, t)) : ease(0.08, 0.22, t) * (1 - drive(0.24, WRENCH.plant, t));
    if (stomp) aim.copy(this.lay.head).setY(Math.max(this.base.y + 0.02, this.lay.head.y + 0.07 - 0.13 * ease(STOMP.hit - 0.02, STOMP.hit + 0.05, t)));
    else aim.copy(this.lay.ribs).setY(this.lay.ribs.y + 0.17 - 0.03 * ease(WRENCH.plant, WRENCH.plant + 0.05, t));
    viewmodel.toView!(aim, sole);
    sole.lerp(v.set(0.12, -0.16, -0.50), lift);
    sole.lerp(v.set(0.34, -0.85, -0.42), 1 - show);
    hip.set(0.20, -0.66 + 0.10 * lift, -0.10);
    knee.set(0.45, 0.35, -0.8);
    soleUp.copy(UP).transformDirection(render.camera.matrixWorldInverse).transformDirection(render.viewCamera.matrixWorld);
    toe.set(-0.22, 0.45 * lift, -1).applyQuaternion(this.frame).transformDirection(render.camera.matrixWorldInverse).transformDirection(render.viewCamera.matrixWorld);
    viewmodel.poseExecLeg?.('R', hip, sole, knee, toe, undefined, soleUp);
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
    if (this.killed && this.torn) for (const name of ['upper', 'lower'] as const) if (!this.held[name].thrown) this.fling(name);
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
