/**
 * The Graft-Hound's weight while someone has hold of it. One bone is held (`Hold`: the head in two hands, the neck by the
 * throat, the ribs under a boot) and goes where the scene says; every other bone hangs off the one before it on a sprung
 * joint and is thrown about by how that joint really accelerates. So the hips come late when the hands turn, whip through
 * when the hands stop, and pull on the arms while they do it. The scene gives the pose the animal is trying to hold and how
 * hard (`tone`), its fight comes in bursts off a seeded clock, and the floor stops what falls on it.
 *
 * Steps are a fixed 1/480 s and the frame is drawn between two of them, so 30, 60 and 144 frames a second play the same.
 * Works in the scene's own space (x right, y up from the floor, z back at the player). Nothing is made while it runs.
 */
import * as THREE from 'three';
import { HoundBone as B, houndRig } from '../../characters/rig';
import { clamp, mulberry32 } from '../../core/math';

const { Vector3, Quaternion } = THREE;
type V3 = THREE.Vector3;
type Quat = THREE.Quaternion;

export const STEP = 1 / 480;
const G = 9.81;
const DEFS = houndRig('hound').bones;
export const BONES = DEFS.length;
const OFF = DEFS.map(b => new Vector3().fromArray(b.offset));

/** A joint, by the bone it hangs in the rig: `freq` how stiffly it is held at full tone (rad/s), `cone` how far it bends. */
interface Joint { freq: number; zeta: number; cone: number; hinge?: readonly [number, number]; kick: number }
const joint = (freq: number, zeta: number, cone: number, kick: number, hinge?: readonly [number, number]): Joint => ({ freq, zeta, cone, kick, hinge });
const JOINTS: readonly Joint[] = DEFS.map((_, i) => {
  if (i === B.spine || i === B.chest) return joint(21, 0.5, 0.46, 0.16);
  if (i === B.neck) return joint(23, 0.55, 0.6, 0.14);
  if (i === B.head) return joint(20, 0.45, 0.95, 0.25);
  if (i === B.jaw) return joint(46, 0.6, 1.3, 0, [0, 1.3]);
  if (i === B.upperFL || i === B.upperFR) return joint(16, 0.3, 1.45, 1.0);
  if (i === B.lowerFL || i === B.lowerFR) return joint(17, 0.3, 2.2, 0.9, [0, 2.2]);
  if (i === B.thighBL || i === B.thighBR) return joint(15, 0.28, 1.35, 1.1);
  if (i === B.shinBL || i === B.shinBR) return joint(17, 0.3, 2.2, 1.0, [-2.2, 0]);
  if (i === B.hockBL || i === B.hockBR) return joint(22, 0.34, 1.8, 0.7, [0, 1.8]);
  if (i === B.tail) return joint(9, 0.2, 1.2, 0.5);
  return joint(26, 0.4, 0.8, 0.3);
});
/** Radius each bone rests on the floor at. */
const RADIUS = DEFS.map((d, i) => i === B.chest ? 0.17 : i === B.spine ? 0.14 : i === B.pelvis ? 0.13 : (d.hit?.radius ?? 0.04) * 0.9);

/** Bone `i` swings about where it meets `from`. `inward`: `from` is further out along the rig, so it hangs by its far end. */
interface Link { i: number; from: number; inward: boolean; joint: number; lever: V3; length: number; tip: V3; reach: number }

const treeFrom = (root: number): Link[] => {
  const links: Link[] = [], seen = new Set([root]), queue = [root];
  while (queue.length) {
    const from = queue.shift()!;
    for (let i = 0; i < BONES; i++) {
      const inward = DEFS[from]!.parent === i;
      if (seen.has(i) || (!inward && DEFS[i]!.parent !== from)) continue;
      seen.add(i);
      queue.push(i);
      // Its far end: where the next bone hangs from, or its own tip.
      const next = DEFS.findIndex((d, n) => d.parent === i && !(i === B.pelvis && n !== B.spine) && !(i === B.chest && n !== B.neck) && !(i === B.head));
      const tip = inward ? OFF[from]!.clone().negate() : next >= 0 && next !== from ? OFF[next]!.clone() : new Vector3().fromArray(DEFS[i]!.hit?.to ?? [0, -0.05, 0.08]);
      const reach = tip.length();
      // The trunk's links carry all that hangs behind them, so they swing like longer pendulums than they are.
      const behind = i === B.chest && inward ? 0.62 : i === B.spine && inward ? 0.5 : i === B.neck && inward ? 0.72 : i === B.pelvis && inward ? 0.42 : Math.max(0.16, reach * 1.15);
      links.push({ i, from, inward, joint: inward ? from : i, lever: tip.clone().normalize(), length: behind, tip, reach });
    }
  }
  return links;
};
const TREES = new Map<number, Link[]>();
const tree = (root: number): Link[] => {
  let t = TREES.get(root);
  if (!t) TREES.set(root, t = treeFrom(root));
  return t;
};

/** What the scene does to the body, asked at every step at the step's own time, so nothing depends on the frame. */
export interface Hold {
  /** Where the held bone is and how it is turned; `target` is the pose the joints pull to, rig-local, by bone. */
  drive(t: number, body: HoundBody): void;
}

const r1 = new Vector3(), a1 = new Vector3(), e1 = new Vector3(), x1 = new Vector3(), s1 = new Vector3();
const q1 = new Quaternion(), q2 = new Quaternion(), q3 = new Quaternion();
const UP = new Vector3(0, 1, 0);

const vectors = () => Array.from({ length: BONES }, () => new Vector3());
const quats = () => Array.from({ length: BONES }, () => new Quaternion());

/** `out` = the turn `q` as an axis times its angle, the short way. */
export function toAxis(q: Quat, out: V3): V3 {
  const s = q.w < 0 ? -1 : 1, n = Math.hypot(q.x, q.y, q.z);
  return n < 1e-8 ? out.set(0, 0, 0) : out.set(q.x, q.y, q.z).multiplyScalar(s * 2 * Math.atan2(n, Math.abs(q.w)) / n);
}
export function fromAxis(v: V3, out: Quat): Quat {
  const a = v.length();
  return a < 1e-9 ? out.identity() : out.setFromAxisAngle(x1.copy(v).divideScalar(a), a);
}

export class HoundBody {
  /** Every bone at the last step and the one before: turn, place, spin and speed. */
  readonly rot = quats();
  readonly at = vectors();
  readonly spin = vectors();
  readonly vel = vectors();
  private readonly rot0 = quats();
  private readonly at0 = vectors();
  private readonly pivot = vectors();
  private readonly limit = new Float32Array(BONES);
  /** Pose to pull to, by the joint's bone, in its rig parent's space. */
  readonly target = quats();
  /** The held bone: set by `Hold.drive`. */
  readonly hand = new Vector3();
  readonly turn = new Quaternion();
  /** How hard it holds itself together, 0 a sack, 1 a fighting dog; how hard it is fighting, 0..1; how stiffly it is turned by. */
  tone = 1;
  fight = 0;
  grip = 34;
  /** How far the arms give to the weight, 0 none; what falls is pulled by `weight` of gravity. */
  give = 1;
  weight = 1;
  /** How soon its swinging runs down by itself, a second. */
  drag = 0;
  floor = 0;
  /** Where the arms have been dragged to, off where they want to be. */
  readonly sag = new Vector3();
  private readonly sagV = new Vector3();
  private readonly kick = vectors();
  private readonly nextKick = new Float32Array(BONES);
  private readonly random: () => number;
  private readonly lastHand = new Vector3();
  private readonly load = new Vector3();
  /** Highest a bone may sit on the floor: one found lying lower stays where it lay. */
  private readonly rest = new Float32Array(BONES);
  private links: Link[];
  clock: number;
  private blend = 0;
  /** Joints in somebody's hands are held harder than the animal holds them itself: times its own stiffness. */
  readonly firm = new Float32Array(BONES).fill(1);

  constructor(private root: number, start: number, seed: number) {
    this.links = tree(root);
    this.clock = start;
    this.random = mulberry32(seed);
    for (let i = 0; i < BONES; i++) {
      this.limit[i] = JOINTS[i]!.cone;
      this.rest[i] = RADIUS[i]!;
      this.nextKick[i] = start + this.random() * 0.08;
    }
  }

  get held(): number { return this.root; }

  /** Takes the pose of `bones` (world, `toScene` into the scene's space), all of it moving at `velocity`. */
  seed(bones: readonly THREE.Object3D[], toScene: THREE.Matrix4, velocity: V3): void {
    const m = new THREE.Matrix4(), scale = new Vector3();
    for (let i = 0; i < BONES; i++) {
      m.multiplyMatrices(toScene, bones[i]!.matrixWorld).decompose(this.at[i]!, this.rot[i]!, scale);
      this.target[i]!.copy(bones[i]!.quaternion);
      this.vel[i]!.copy(velocity);
      this.spin[i]!.set(0, 0, 0);
    }
    this.settle();
  }

  /** Goes on from the bones as they are now set, wherever they were. */
  settle(): void {
    for (const l of this.links) {
      this.pivot[l.i]!.copy(this.vel[l.from]!);
      if (!l.inward) this.pivot[l.i]!.add(x1.crossVectors(this.spin[l.from]!, r1.copy(OFF[l.i]!).applyQuaternion(this.rot[l.from]!)));
      const j = JOINTS[l.joint]!;
      this.local(l.joint, q1);
      this.limit[l.joint] = Math.max(j.cone, toAxis(q1, e1).length());
      this.rest[l.i] = Math.min(RADIUS[l.i]!, Math.max(0.01, this.tipY(l) - this.floor));
    }
    this.hand.copy(this.at[this.root]!);
    this.lastHand.copy(this.hand);
    this.turn.copy(this.rot[this.root]!);
    this.keep();
  }

  private keep(): void {
    for (let i = 0; i < BONES; i++) { this.rot0[i]!.copy(this.rot[i]!); this.at0[i]!.copy(this.at[i]!); }
  }

  /** The turn of rig joint `j` as it is now, in its parent's space. */
  local(j: number, out: Quat): Quat {
    const p = DEFS[j]!.parent;
    return p < 0 ? out.copy(this.rot[j]!) : out.copy(this.rot[p]!).invert().multiply(this.rot[j]!);
  }

  private tipY(l: Link): number {
    r1.copy(l.tip).applyQuaternion(this.rot[l.i]!);
    return (l.inward ? this.at[l.from]!.y : this.at[l.i]!.y) + r1.y;
  }

  /** The frame it is held at, as another body's. */
  pace(o: HoundBody): void { this.blend = o.blend; }

  /** Runs to `t`, then holds the frame between the two steps either side of it. */
  run(t: number, hold: Hold): void {
    // A frame that hung is not run in full: half a second is the most anyone waits.
    if (t - this.clock > 0.5) this.clock = t - 0.5;
    while (this.clock < t) {
      this.keep();
      this.clock += STEP;
      this.step(hold);
    }
    this.blend = clamp(1 - (this.clock - t) / STEP);
  }

  private step(hold: Hold): void {
    const h = STEP, root = this.root, t = this.clock;
    hold.drive(t, this);
    // The arms: what the trunk pulls on them this step moves them off their mark, and they haul it back.
    if (this.give > 0) {
      const w = 23, z = 0.42;
      a1.copy(this.load).clampLength(0, 260).multiplyScalar(0.30 * this.give);
      this.sagV.addScaledVector(a1, h).addScaledVector(this.sag, -w * w * h).divideScalar(1 + 2 * z * w * h);
      this.sag.addScaledVector(this.sagV, h).clampLength(0, 0.16);
    } else { this.sag.multiplyScalar(1 - 30 * h); this.sagV.set(0, 0, 0); }

    // The held bone: placed, and turned as fast as wrists can turn it.
    const at = this.at[root]!, vel = this.vel[root]!, spin = this.spin[root]!, rot = this.rot[root]!;
    vel.copy(this.hand).add(this.sag).sub(at).divideScalar(h);
    at.addScaledVector(vel, h);
    toAxis(q1.copy(rot).invert().premultiply(this.turn), e1);
    const g = this.grip;
    spin.addScaledVector(e1, g * g * h).divideScalar(1 + 2 * 0.72 * g * h);
    rot.premultiply(fromAxis(s1.copy(spin).multiplyScalar(h), q1)).normalize();

    this.struggle(t);
    const hip = this.vel[B.pelvis]!, ribs = this.vel[B.chest]!;
    this.load.set(0, 0, 0).sub(hip).sub(ribs);
    for (let n = 0; n < this.links.length; n++) this.swing(this.links[n]!, h);
    // The pull of the trunk: it against the way it was made to go. Gravity is what the arms already hold up.
    this.load.add(hip).add(ribs).multiplyScalar(-0.5 / h);
  }

  /** Kicks, at their own odd times, limb by limb: a jerk of the joint that then runs down. */
  private struggle(t: number): void {
    for (let i = 0; i < BONES; i++) {
      const k = this.kick[i]!;
      k.multiplyScalar(1 - 9 * STEP);
      if (t < this.nextKick[i]!) continue;
      const r = this.random, much = JOINTS[i]!.kick * this.fight;
      this.nextKick[i] = t + 0.05 + 0.16 * r();
      if (much > 0.01) k.set((r() - 0.5) * 2.4, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7).multiplyScalar(much * (0.5 + r()));
    }
  }

  private swing(l: Link, h: number): void {
    const { i, from } = l, j = JOINTS[l.joint]!;
    const rot = this.rot[i]!, spin = this.spin[i]!, base = this.rot[from]!, turnOf = this.spin[from]!, pivot = this.pivot[i]!;
    // How the joint it hangs from is moving, and has just been made to.
    r1.copy(this.vel[from]!);
    if (!l.inward) r1.add(x1.crossVectors(turnOf, a1.copy(OFF[i]!).applyQuaternion(base)));
    a1.copy(r1).sub(pivot).clampLength(0, 16).divideScalar(h);
    pivot.copy(r1);
    a1.y += G * this.weight;
    // α = lever × (gravity − that) / length
    r1.copy(l.lever).applyQuaternion(rot);
    x1.crossVectors(a1, r1).divideScalar(l.length);
    spin.addScaledVector(x1, h);
    // The joint pulls to the pose, with the fight on top.
    q1.copy(this.target[l.joint]!).multiply(fromAxis(this.kick[l.joint]!, q2));
    if (l.inward) q1.invert();
    q1.premultiply(base);
    toAxis(q2.copy(rot).invert().premultiply(q1), e1);
    const w = j.freq * (0.12 + 0.88 * this.tone) * this.firm[l.joint]!, c = 2 * j.zeta * w;
    spin.addScaledVector(e1, w * w * h).addScaledVector(turnOf, c * h).divideScalar(1 + (c + this.drag) * h);
    spin.clampLength(0, i <= B.neck ? 16 : 28);
    rot.premultiply(fromAxis(s1.copy(spin).multiplyScalar(h), q1)).normalize();
    this.bound(l, j);
    this.stand(l, h);
    // Where that leaves the bone's own origin.
    const at = this.at[i]!, vel = this.vel[i]!;
    if (l.inward) {
      r1.copy(OFF[from]!).applyQuaternion(rot);
      at.copy(this.at[from]!).sub(r1);
      vel.copy(this.vel[from]!).sub(x1.crossVectors(spin, r1));
    } else {
      r1.copy(OFF[i]!).applyQuaternion(base);
      at.copy(this.at[from]!).add(r1);
      vel.copy(pivot);
    }
  }

  /** No further than the joint goes: a knee on its hinge, the rest within a cone. It gives a little back off the stop. */
  private bound(l: Link, j: Joint): void {
    const rot = this.rot[l.i]!, spin = this.spin[l.i]!, base = this.rot[l.from]!, most = this.limit[l.joint]!;
    q1.copy(base).invert().multiply(rot);
    if (l.inward) q1.invert();
    if (j.hinge) {
      const a = 2 * Math.atan2(q1.x, q1.w), bent = clamp(Math.atan2(Math.sin(a), Math.cos(a)), j.hinge[0], j.hinge[1]);
      q2.set(Math.sin(bent / 2), 0, 0, Math.cos(bent / 2));
      s1.set(1, 0, 0).applyQuaternion(base);
      const turnOf = this.spin[l.from]!;
      const on = (spin.x - turnOf.x) * s1.x + (spin.y - turnOf.y) * s1.y + (spin.z - turnOf.z) * s1.z;
      const stopped = Math.abs(bent - a) > 1e-4 && Math.sign(on) === Math.sign(a - bent);
      spin.copy(turnOf).addScaledVector(s1, stopped ? -0.25 * on : on);
    } else {
      toAxis(q1, e1);
      const a = e1.length();
      if (a <= most) return;
      fromAxis(e1.multiplyScalar(most / a), q2);
      // Only the turn that goes further out is stopped.
      s1.copy(e1).normalize().applyQuaternion(l.inward ? rot : base);
      if (l.inward) s1.negate();
      const turnOf = this.spin[l.from]!;
      const out = (spin.x - turnOf.x) * s1.x + (spin.y - turnOf.y) * s1.y + (spin.z - turnOf.z) * s1.z;
      if (out > 0) spin.addScaledVector(s1, -1.2 * out);
    }
    if (l.inward) q2.invert();
    rot.copy(base).multiply(q2);
  }

  /** What has come down on the floor stays on it: turned up about its joint, its fall taken out of it but for a bounce. */
  private stand(l: Link, h: number): void {
    const rot = this.rot[l.i]!, spin = this.spin[l.i]!;
    r1.copy(l.tip).applyQuaternion(rot);
    const pivotY = (l.inward ? this.at[l.from]!.y : this.at[l.from]!.y + x1.copy(OFF[l.i]!).applyQuaternion(this.rot[l.from]!).y);
    const deep = this.floor + this.rest[l.i]! - pivotY - r1.y;
    if (deep <= 0) return;
    const flat = Math.max(Math.hypot(r1.x, r1.z), 0.3 * l.reach);
    e1.crossVectors(r1, UP);
    if (e1.lengthSq() < 1e-6) return;
    e1.normalize();
    rot.premultiply(q1.setFromAxisAngle(e1, Math.min(deep / flat, 0.05)));
    const down = this.pivot[l.i]!.y + x1.crossVectors(spin, r1).y;
    spin.multiplyScalar(1 - 7 * h);
    if (l.joint >= B.upperFL && l.joint !== B.tail && !l.inward && DEFS[l.i]!.parent >= B.upperFL) {
      // A foot on the floor pushes the whole leg up, not just the shin it is on.
      const up = this.rot[l.from]!;
      a1.copy(OFF[l.i]!).applyQuaternion(up);
      x1.crossVectors(a1, UP);
      if (x1.lengthSq() > 1e-6) up.premultiply(q1.setFromAxisAngle(x1.normalize(), Math.min(0.5 * deep / Math.max(0.08, Math.hypot(a1.x, a1.z)), 0.05)));
    }
    if (down < 0) spin.addScaledVector(e1, Math.min(-down * (down < -1.2 ? 1.28 : 1) / flat, 30));
  }

  /** What held joint `j` back is broken: it goes round as far as it is taken. */
  loosen(j: number): void { this.limit[j] = Math.PI; }

  /** A blow to its head: the rest jumps by `lift` m/s, the far end the most, and each limb kicks as far as `kick` rad/s its own way. */
  jolt(lift: V3, kick: number): void {
    for (let i = 0; i < BONES; i++) {
      this.vel[i]!.addScaledVector(lift, Math.min(1.2, this.at[i]!.distanceTo(this.at[B.head]!) / 0.9));
      const r = this.random, limb = i >= B.upperFL ? 1 : 0.3;
      this.spin[i]!.add(s1.set((r() - 0.5) * 2, (r() - 0.5) * 0.8, (r() - 0.5)).multiplyScalar(kick * limb).applyQuaternion(this.rot[i]!));
    }
  }

  // --- in two --------------------------------------------------------------------------------------------------------

  /**
   * Becomes one half of `whole`, torn open from the front: past each joint of the back it is bent `open[j]` away from the
   * other half (rad, about the joint's own x), and that is still going at `rate[j]`.
   */
  part(whole: HoundBody, open: Float32Array, rate: Float32Array, side: 1 | -1): void {
    this.keep();
    this.clock = whole.clock;
    this.blend = whole.blend;
    this.floor = whole.floor;
    for (const l of tree(B.pelvis)) {
      const { i, from } = l;
      if (from === B.pelvis) this.copyBone(whole, B.pelvis);
      const rot = this.rot[i]!, base = this.rot[from]!;
      q3.copy(base).multiply(q1.copy(whole.rot[from]!).invert());
      rot.copy(q3).multiply(whole.rot[i]!);
      this.spin[i]!.copy(whole.spin[i]!).sub(whole.spin[from]!).applyQuaternion(q3).add(this.spin[from]!);
      if (open[i]) {
        rot.multiply(q1.setFromAxisAngle(s1.set(1, 0, 0), side * open[i]!));
        this.spin[i]!.addScaledVector(s1.set(1, 0, 0).applyQuaternion(rot), side * rate[i]!);
      }
      r1.copy(OFF[i]!).applyQuaternion(base);
      this.at[i]!.copy(this.at[from]!).add(r1);
      this.vel[i]!.copy(this.vel[from]!).add(x1.crossVectors(this.spin[from]!, r1));
    }
  }

  private copyBone(o: HoundBody, i: number): void {
    this.at[i]!.copy(o.at[i]!);
    this.rot[i]!.copy(o.rot[i]!);
    this.vel[i]!.copy(o.vel[i]!);
    this.spin[i]!.copy(o.spin[i]!);
  }

  // --- out -------------------------------------------------------------------------------------------------------------

  /** Puts the pose on a skeleton. `frame` and `base` are the scene's own turn and place in the world. */
  write(root: THREE.Object3D, bones: readonly THREE.Bone[], frame: Quat, base: V3): void {
    const u = this.blend;
    for (let i = BONES - 1; i >= 0; i--) {
      const p = DEFS[i]!.parent, q = q1.copy(this.rot0[i]!).slerp(this.rot[i]!, u);
      if (p >= 0) {
        bones[i]!.quaternion.copy(q2.copy(this.rot0[p]!).slerp(this.rot[p]!, u).invert().multiply(q));
        bones[i]!.position.copy(OFF[i]!);
        continue;
      }
      bones[i]!.quaternion.identity();
      bones[i]!.position.copy(OFF[i]!);
      root.quaternion.copy(frame).multiply(q);
      root.position.lerpVectors(this.at0[i]!, this.at[i]!, u).sub(r1.copy(OFF[i]!).applyQuaternion(q)).applyQuaternion(frame).add(base);
    }
    root.updateMatrixWorld(true);
  }

  /** Six numbers a bone, world: its speed and its spin, as `Gore.handOver` and `Gore.dropTorn` take them. */
  motion(out: Float32Array, frame: Quat): Float32Array {
    for (let i = 0; i < BONES; i++) {
      r1.copy(this.vel[i]!).clampLength(0, 15).applyQuaternion(frame).toArray(out, i * 6);
      r1.copy(this.spin[i]!).clampLength(0, 24).applyQuaternion(frame).toArray(out, i * 6 + 3);
    }
    return out;
  }
}
