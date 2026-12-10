/**
 * A man's arm taken over by a script while the rest of him is still animated (or already a ragdoll): held by the wrist,
 * broken in the upper arm, broken at the elbow, let go to hang and swing, or pointed like a spear. Built for the bone
 * spear execution (enemies/outpost/executions/scenes/boneSpear.ts); any scene can use it through `gore.breaks.arm()`.
 *
 * The arm is three points: the shoulder (where his body has it this frame), the elbow and the wrist. Each frame the
 * points are found, then the upper arm and forearm are laid along them.
 *
 * - Whole, wrist held: the elbow is worked out (two bones, bent toward `pole`).
 * - Upper arm broken (`breakShaft`), wrist held: the elbow is a weight on the forearm. It sags, jolts and settles, and the
 *   broken upper arm stretches or bunches up between shoulder and elbow, thinner as it stretches.
 * - Elbow broken (`breakElbow`), wrist held: the elbow is kept bent the wrong way by at least `hyper`.
 * - Nothing held: elbow and wrist both hang from the shoulder and swing.
 * - Wrist and elbow both given: the forearm is exactly on that line (the spear), the upper arm follows.
 * - `via`: the upper arm reaches for this point and not the elbow, and the skin at the elbow stretches between the two
 *   (an arm jammed through something narrow).
 *
 * How it is drawn: the upper arm and the forearm get their matrices written directly (a stretch along a bone is not a
 * position, turn and scale), so `matrixAutoUpdate` is off on those two bones while the arm is taken and back on at
 * `release()`. The hand is left to whoever poses it. Call `update` after the animator or the ragdoll has written the pose.
 * Nothing is made per frame.
 */
import * as THREE from 'three';
import { HumanoidBone as B, type RigDef } from '../characters/rig';

export type ArmSide = 'L' | 'R';

/** What an arm needs of a body: a character, a stand-in or a test skeleton. */
export interface ArmBody {
  readonly rig: RigDef;
  readonly bones: readonly THREE.Object3D[];
}

export const LimpArmTuning = {
  /** Twice the real thing, as everywhere in this game. */
  gravity: 19,
  /** Per second: a broken arm hangs, it does not swing for a minute. */
  damping: 7,
  /** A broken upper arm's length, as shares of its own, when nothing forces it: bunched up to stretched. */
  slackMin: 0.8,
  slackMax: 1.1,
  /** The most a held, broken upper arm is drawn stretched or bunched, and how thin or thick it goes with that. */
  stretchMin: 0.55,
  stretchMax: 1.9,
  thinMin: 0.74,
  thinMax: 1.16,
  /** His trunk, as a radius at 1.85 m, that a hanging arm does not swing through. */
  trunk: 0.15,
  /** The longest step, so a frame spike cannot store up a swing. */
  longestStep: 1 / 30,
} as const;

const _pw = new THREE.Matrix4();
const _mu = new THREE.Matrix4();
const _mf = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _k = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _bk = new THREE.Vector3();
const _x = new THREE.Vector3();
const _hips = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _end = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _pScl = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _pQuat = new THREE.Quaternion();

/** A rotation matrix taking the frame (d0, b0, d0 x b0) to (d1, b1, d1 x b1): all unit, each `b` square to its `d`. */
function frameTurn(d0: THREE.Vector3, b0: THREE.Vector3, d1: THREE.Vector3, b1: THREE.Vector3, out: THREE.Matrix4): THREE.Matrix4 {
  const c0 = _a.crossVectors(d0, b0);
  const c1 = _b.crossVectors(d1, b1);
  // out = [d1 b1 c1] * [d0 b0 c0]^T
  const e = out.elements;
  e[0] = d1.x * d0.x + b1.x * b0.x + c1.x * c0.x; e[4] = d1.x * d0.y + b1.x * b0.y + c1.x * c0.y; e[8] = d1.x * d0.z + b1.x * b0.z + c1.x * c0.z;
  e[1] = d1.y * d0.x + b1.y * b0.x + c1.y * c0.x; e[5] = d1.y * d0.y + b1.y * b0.y + c1.y * c0.y; e[9] = d1.y * d0.z + b1.y * b0.z + c1.y * c0.z;
  e[2] = d1.z * d0.x + b1.z * b0.x + c1.z * c0.x; e[6] = d1.z * d0.y + b1.z * b0.y + c1.z * c0.y; e[10] = d1.z * d0.z + b1.z * b0.z + c1.z * c0.z;
  e[3] = e[7] = e[11] = e[12] = e[13] = e[14] = 0;
  e[15] = 1;
  return out;
}

/** `v` made square to the unit `axis` and of length 1; `fallback` (then any direction) when it lies along it. */
function squareTo(v: THREE.Vector3, axis: THREE.Vector3, fallback: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(v).addScaledVector(axis, -v.dot(axis));
  if (out.lengthSq() < 1e-8) out.copy(fallback).addScaledVector(axis, -fallback.dot(axis));
  if (out.lengthSq() < 1e-8) {
    if (Math.abs(axis.x) < 0.9) out.set(1, 0, 0).addScaledVector(axis, -axis.x);
    else out.set(0, 1, 0).addScaledVector(axis, -axis.y);
  }
  return out.normalize();
}

export class LimpArm {
  /** The body it is on, or null when free to be taken. */
  body: ArmBody | null = null;
  side: ArmSide = 'L';
  /** The upper arm bone is broken: it stretches, bunches and holds nothing up. */
  shaft = false;
  /** The elbow is broken. */
  joint = false;
  /** Radians the elbow is kept past straight, the wrong way, while the wrist is held. */
  hyper = 0;
  /** World points, as last solved. */
  readonly shoulder = new THREE.Vector3();
  readonly elbow = new THREE.Vector3();
  readonly wrist = new THREE.Vector3();
  /** Which way the back of the elbow (the point of it) faces, world. The scene turns the arm over with this. */
  readonly back = new THREE.Vector3(0, -1, 0);
  /** Which way a whole arm's elbow bends out, world. */
  readonly pole = new THREE.Vector3(0, -1, 0);
  /** How long the upper arm is drawn, as a share of its own (1 whole). Read by tests and the scene. */
  stretch = 1;
  /**
   * The most a broken upper arm is drawn stretched (a share of its own length; `LimpArmTuning.stretchMax` when taken). A
   * scene that wants an arm that never looks rubbery sets it lower; past it the skin at the elbow takes up the rest.
   */
  maxStretch: number = LimpArmTuning.stretchMax;
  /** How long the upper arm was asked to be last frame, before any cap: over `maxStretch` means the cap was reached. */
  asked = 1;
  /**
   * How quickly a hanging part comes to rest (per second) and how far a broken upper arm lets its elbow out when nothing
   * forces it (a share of its length): the tuning's when taken. A scene that wants the break seen, an arm gone to jelly
   * that swings and wobbles, turns the first down and the second up.
   */
  damping: number = LimpArmTuning.damping;
  slackMax: number = LimpArmTuning.slackMax;

  private iu = 0;
  private ifo = 0;
  private ih = 0;
  private l1 = 0.3;
  private l2 = 0.25;
  private scale = 1;
  private placed = false;
  private prevStep = 1 / 60;
  private readonly prevE = new THREE.Vector3();
  private readonly prevW = new THREE.Vector3();
  private readonly kickE = new THREE.Vector3();
  private readonly gW = new THREE.Vector3();
  private readonly gE = new THREE.Vector3();
  private readonly gV = new THREE.Vector3();
  private hasW = false;
  private hasE = false;
  private hasV = false;
  /** The bind directions of the two bones and the bind "back" of each, in the body's own axes. */
  private readonly r1 = new THREE.Vector3();
  private readonly r2 = new THREE.Vector3();
  private readonly b1 = new THREE.Vector3();
  private readonly b2 = new THREE.Vector3();

  /** Takes over `side`'s arm of `body` from the pose it is in now. */
  take(body: ArmBody, side: ArmSide): this {
    if (this.body) this.release();
    this.body = body;
    this.side = side;
    this.iu = side === 'L' ? B.upperArmL : B.upperArmR;
    this.ifo = this.iu + 1;
    this.ih = this.iu + 2;
    const defs = body.rig.bones;
    const o1 = defs[this.ifo]!.offset, o2 = defs[this.ih]!.offset;
    this.r1.set(o1[0], o1[1], o1[2]);
    this.r2.set(o2[0], o2[1], o2[2]);
    this.l1 = this.r1.length();
    this.l2 = this.r2.length();
    this.r1.normalize();
    this.r2.normalize();
    // The back of the elbow in the bind pose is toward his back (-Z).
    squareTo(_x.set(0, 0, -1), this.r1, _c.set(0, 1, 0), this.b1);
    squareTo(_x.set(0, 0, -1), this.r2, _c.set(0, 1, 0), this.b2);
    this.scale = body.rig.height / 1.85;
    this.shaft = false;
    this.joint = false;
    this.hyper = 0;
    this.stretch = 1;
    this.asked = 1;
    this.maxStretch = LimpArmTuning.stretchMax;
    this.damping = LimpArmTuning.damping;
    this.slackMax = LimpArmTuning.slackMax;
    this.placed = false;
    this.prevStep = 1 / 60;
    this.hasW = this.hasE = this.hasV = false;
    this.kickE.set(0, 0, 0);
    this.back.set(0, -1, 0);
    this.pole.set(0, -1, 0);
    return this;
  }

  /** Lengths of the two bones, metres. */
  get upperLength(): number { return this.l1; }
  get foreLength(): number { return this.l2; }

  /**
   * What holds the arm this frame on, world points (copied): the wrist; the elbow too for an exact forearm (a spear); and
   * `via`, a point the upper arm reaches for in place of the elbow. Null wrist: nothing holds it and it hangs.
   */
  grip(wrist: THREE.Vector3 | null, elbow: THREE.Vector3 | null = null, via: THREE.Vector3 | null = null): void {
    this.hasW = !!wrist;
    this.hasE = !!wrist && !!elbow;
    this.hasV = !!via;
    if (wrist) this.gW.copy(wrist);
    if (elbow) this.gE.copy(elbow);
    if (via) this.gV.copy(via);
  }

  /** The upper arm breaks. `jolt` (m/s, world) is what the blow gives the elbow. */
  breakShaft(jolt?: THREE.Vector3): void {
    this.shaft = true;
    if (jolt) this.kickE.add(jolt);
  }

  /** The elbow breaks, bent the wrong way by `hyper` radians while it is held. */
  breakElbow(hyper: number, jolt?: THREE.Vector3): void {
    this.joint = true;
    this.hyper = hyper;
    if (jolt) this.kickE.add(jolt);
  }

  /** A shove to the elbow (m/s, world), felt on the next step while it hangs or sags: a flop, a wobble. */
  jolt(v: THREE.Vector3): void {
    this.kickE.add(v);
  }

  /** The point `metres` past the elbow along the forearm's line away from the hand (a bone end sticking out), world. */
  beyondElbow(metres: number, out: THREE.Vector3): THREE.Vector3 {
    return out.subVectors(this.elbow, this.wrist).normalize().multiplyScalar(metres).add(this.elbow);
  }

  /** Solves the arm and writes its bones. `dt` 0 writes without moving the hanging parts on. */
  update(dt: number): void {
    const body = this.body;
    if (!body) return;
    const up = body.bones[this.iu], fo = body.bones[this.ifo], ha = body.bones[this.ih];
    const parent = up?.parent;
    if (!up || !fo || !ha || !parent) return;
    parent.updateWorldMatrix(true, false);
    _pw.copy(parent.matrixWorld);
    const S = this.shoulder.copy(up.position).applyMatrix4(_pw);
    const E = this.elbow, W = this.wrist;
    if (!this.placed) {
      // From the pose he is in: the animator's, this frame.
      up.updateWorldMatrix(false, true);
      E.setFromMatrixPosition(fo.matrixWorld);
      W.setFromMatrixPosition(ha.matrixWorld);
      this.prevE.copy(E);
      this.prevW.copy(W);
      this.placed = true;
    }
    const step = Math.min(Math.max(dt, 0), LimpArmTuning.longestStep);
    if (this.hasW) {
      W.copy(this.gW);
      this.prevW.copy(W);
      if (this.hasE) {
        E.copy(this.gE);
        this.prevE.copy(E);
      } else if (!this.shaft) this.bend(S, E, W);
      else this.sag(step, S, E, W);
    } else this.hang(step, body, S, E, W);
    if (step > 0) this.prevStep = step;
    this.write(up, fo, S, E, W);
  }

  /** A whole arm, wrist held: the elbow by the two lengths, out toward `pole`. Past its reach it is drawn straight. */
  private bend(S: THREE.Vector3, E: THREE.Vector3, W: THREE.Vector3): void {
    const a = this.l1, b = this.l2;
    const d = _u.subVectors(W, S);
    const len = d.length();
    if (len < 1e-5) {
      _w.copy(this.pole);
      if (_w.lengthSq() < 1e-8) _w.set(0, -1, 0);
      else _w.normalize();
      E.copy(S).addScaledVector(_w, a);
      this.prevE.copy(E);
      return;
    }
    d.divideScalar(len);
    if (len >= a + b - 1e-4) {
      E.copy(W).addScaledVector(d, -b);
    } else {
      const x = (a * a - b * b + len * len) / (2 * len);
      const h = Math.sqrt(Math.max(0, a * a - x * x));
      squareTo(this.pole, d, _c.set(0, -1, 0), _w);
      E.copy(S).addScaledVector(d, x).addScaledVector(_w, h);
      // The point of a bent elbow is on the outside of the bend.
      if (h > 0.02) this.back.copy(_w);
    }
    this.prevE.copy(E);
  }

  /** A broken upper arm, wrist held: the elbow is a weight on the end of the forearm. */
  private sag(step: number, S: THREE.Vector3, E: THREE.Vector3, W: THREE.Vector3): void {
    const T = LimpArmTuning;
    if (step > 0) {
      const ratio = this.prevStep > 1e-4 ? Math.min(2.5, Math.max(0.25, step / this.prevStep)) : 1;
      const keep = ratio * Math.exp(-this.damping * step);
      _a.subVectors(E, this.prevE).multiplyScalar(keep).addScaledVector(this.kickE, step);
      this.prevE.copy(E);
      E.add(_a);
      E.y -= T.gravity * step * step;
      this.kickE.set(0, 0, 0);
    }
    for (let i = 0; i < 3; i++) {
      this.span(E, S, this.l1 * T.slackMin, this.l1 * this.slackMax);
      this.span(E, W, this.l2, this.l2);
    }
    if (this.joint && this.hyper > 0) {
      // Kept bent the wrong way: the elbow at least this far off the shoulder-to-wrist line, on the side away from its back.
      const u = _u.subVectors(W, S);
      if (u.lengthSq() > 1e-8) {
        u.normalize();
        squareTo(this.back, u, _c.set(0, 1, 0), _bk);
        const off = _a.subVectors(E, S);
        off.addScaledVector(u, -off.dot(u));
        const depth = -off.dot(_bk);
        const need = this.l2 * Math.sin(this.hyper);
        // Put there exactly, the forearm its own length from the wrist: back along the line by the cosine, off it by the sine.
        if (depth < need) {
          E.copy(W).addScaledVector(u, -this.l2 * Math.cos(this.hyper)).addScaledVector(_bk, -need);
          // Re-project S-E within broken-shaft stretch bounds and restore forearm length, updating prevE cleanly.
          const maxSe = this.l1 * Math.min(T.stretchMax, this.maxStretch);
          this.span(E, S, this.l1 * T.stretchMin, maxSe);
          this.span(E, W, this.l2, this.l2);
          this.prevE.copy(E);
        }
      }
    }
  }

  /** Nothing holds it: the elbow hangs from the shoulder and the wrist from the elbow, clear of his trunk. */
  private hang(step: number, body: ArmBody, S: THREE.Vector3, E: THREE.Vector3, W: THREE.Vector3): void {
    const T = LimpArmTuning;
    if (step > 0) {
      const ratio = this.prevStep > 1e-4 ? Math.min(2.5, Math.max(0.25, step / this.prevStep)) : 1;
      const keep = ratio * Math.exp(-this.damping * step);
      _a.subVectors(E, this.prevE).multiplyScalar(keep).addScaledVector(this.kickE, step);
      _b.subVectors(W, this.prevW).multiplyScalar(keep);
      this.prevE.copy(E);
      this.prevW.copy(W);
      E.add(_a);
      W.add(_b);
      E.y -= T.gravity * step * step;
      W.y -= T.gravity * step * step;
      this.kickE.set(0, 0, 0);
    }
    const lo = this.shaft ? this.l1 * T.slackMin : this.l1, hi = this.shaft ? this.l1 * this.slackMax : this.l1;
    const hips = body.bones[B.hips], chest = body.bones[B.chest];
    for (let i = 0; i < 4; i++) {
      this.span(E, S, lo, hi);
      this.span(W, E, this.l2, this.l2);
      if (hips && chest) {
        _hips.setFromMatrixPosition(hips.matrixWorld);
        _chest.setFromMatrixPosition(chest.matrixWorld);
        this.clear(E, _hips, _chest);
        this.clear(W, _hips, _chest);
      }
    }
    this.span(E, S, lo, hi);
    this.span(W, E, this.l2, this.l2);
  }

  /** Moves `p` so it is between `lo` and `hi` from `from`. */
  private span(p: THREE.Vector3, from: THREE.Vector3, lo: number, hi: number): void {
    const d = _c.subVectors(p, from);
    const l = d.length();
    if (l < 1e-6) { p.copy(from).y -= lo; return; }
    const want = Math.min(Math.max(l, lo), hi);
    if (want !== l) p.copy(from).addScaledVector(d, want / l);
  }

  /** Pushes `p` out of his trunk: a capsule from the hips to the chest. */
  private clear(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): void {
    const ab = _c.subVectors(b, a);
    const t = Math.min(1, Math.max(0, _x.subVectors(p, a).dot(ab) / (ab.lengthSq() || 1)));
    _x.copy(a).addScaledVector(ab, t);
    const d = _c.subVectors(p, _x);
    const r = LimpArmTuning.trunk * this.scale;
    const l = d.length();
    if (l < r && l > 1e-6) p.copy(_x).addScaledVector(d, r / l);
  }

  /** Lays the upper arm from the shoulder to the elbow (or `via`) and the forearm from the elbow to the wrist. */
  private write(up: THREE.Object3D, fo: THREE.Object3D, S: THREE.Vector3, E: THREE.Vector3, W: THREE.Vector3): void {
    const T = LimpArmTuning;
    const X = this.hasV ? this.gV : E;
    const u = _u.subVectors(X, S);
    let len = u.length();
    if (len < 1e-5) { u.set(0, -1, 0); len = this.l1; } else u.divideScalar(len);
    this.asked = len / this.l1;
    const s = Math.min(Math.max(this.asked, T.stretchMin), Math.min(T.stretchMax, this.maxStretch));
    // A whole bone is never drawn shorter or longer than it is by more than a hair's give.
    this.stretch = this.shaft ? s : Math.min(Math.max(s, 0.97), 1.06);
    const thin = Math.min(Math.max(1 / Math.sqrt(this.stretch), T.thinMin), T.thinMax);
    squareTo(this.back, u, _c.set(0, 0, -1), _bk);
    frameTurn(this.r1, this.b1, u, _bk, _mu);
    // Stretched along the bone, thinned across it: K = thin * I + (stretch - thin) * r r^T, in the bone's bind axes.
    const r = this.r1, g = this.stretch - thin;
    _k.set(
      thin + g * r.x * r.x, g * r.x * r.y, g * r.x * r.z, 0,
      g * r.y * r.x, thin + g * r.y * r.y, g * r.y * r.z, 0,
      g * r.z * r.x, g * r.z * r.y, thin + g * r.z * r.z, 0,
      0, 0, 0, 1,
    );
    _mu.multiply(_k).setPosition(S);
    up.matrixAutoUpdate = false;
    up.matrix.copy(_inv.copy(_pw).invert()).multiply(_mu);
    up.matrixWorld.copy(_mu);

    const w = _w.subVectors(W, E);
    if (w.lengthSq() < 1e-10) w.set(0, -1, 0); else w.normalize();
    squareTo(this.back, w, _bk, _x);
    frameTurn(this.r2, this.b2, w, _x, _mf).setPosition(E);
    fo.matrixAutoUpdate = false;
    fo.matrix.copy(_inv.copy(_mu).invert()).multiply(_mf);
    fo.matrixWorld.copy(_mf);
    // The hand and whatever hangs on the arm (a bone end, a glove) follow.
    for (const c of up.children) if (c !== fo) c.updateMatrixWorld(true);
    for (const c of fo.children) c.updateMatrixWorld(true);
  }

  /**
   * Hands the two bones back to whoever poses them, in a pose a ragdoll can start from: the arm as it is drawn now but
   * with the upper arm its own length and the forearm on the end of it. Call before a kill that makes a ragdoll. `hang`:
   * the arm at his side instead, straight down from the shoulder (for an arm drawn somewhere a ragdoll's own arm could not
   * start from: through his own head).
   */
  settle(hang = false): void {
    const body = this.body;
    if (!body || !this.placed) return;
    if (hang) {
      const up0 = body.bones[this.iu]!;
      up0.parent?.updateWorldMatrix(true, false);
      if (up0.parent) this.shoulder.copy(up0.position).applyMatrix4(up0.parent.matrixWorld);
      this.elbow.copy(this.shoulder).y -= this.l1;
      this.wrist.copy(this.elbow).y -= this.l2;
      this.back.set(0, 0, -1);
    }
    const up = body.bones[this.iu]!, fo = body.bones[this.ifo]!;
    const parent = up.parent;
    if (!parent) return;
    parent.updateWorldMatrix(true, false);
    const S = this.shoulder.copy(up.position).applyMatrix4(parent.matrixWorld);
    const u = _u.subVectors(this.elbow, S);
    if (u.lengthSq() < 1e-8) u.set(0, -1, 0); else u.normalize();
    squareTo(this.back, u, _c.set(0, 0, -1), _bk);
    frameTurn(this.r1, this.b1, u, _bk, _mu).setPosition(S);
    _end.copy(S).addScaledVector(u, this.l1);
    const w = _w.subVectors(this.wrist, this.elbow);
    if (w.lengthSq() < 1e-10) w.set(0, -1, 0); else w.normalize();
    squareTo(this.back, w, _bk, _x);
    frameTurn(this.r2, this.b2, w, _x, _mf).setPosition(_end);
    up.matrixAutoUpdate = true;
    fo.matrixAutoUpdate = true;
    parent.matrixWorld.decompose(_pos, _pQuat, _pScl);
    _quat.setFromRotationMatrix(_mu);
    up.quaternion.copy(_pQuat).invert().multiply(_quat);
    _pQuat.copy(_quat);
    _quat.setFromRotationMatrix(_mf);
    fo.quaternion.copy(_pQuat).invert().multiply(_quat);
    up.scale.setScalar(1);
    fo.scale.setScalar(1);
    up.updateMatrixWorld(true);
  }

  /** Gives the arm back: the two bones are posed by their position, turn and scale again. */
  release(): void {
    const body = this.body;
    if (!body) return;
    const up = body.bones[this.iu], fo = body.bones[this.ifo];
    if (up && !up.matrixAutoUpdate) {
      const parent = up.parent;
      if (parent) {
        parent.updateWorldMatrix(true, false);
        parent.matrixWorld.decompose(_pos, _pQuat, _pScl);
        up.matrixWorld.decompose(_pos, _quat, _scl);
        up.quaternion.copy(_pQuat).invert().multiply(_quat);
      } else {
        up.matrixWorld.decompose(_pos, up.quaternion, _scl);
      }
      up.scale.setScalar(1);
    }
    if (fo && !fo.matrixAutoUpdate) {
      if (up) {
        up.matrixWorld.decompose(_pos, _pQuat, _pScl);
        fo.matrixWorld.decompose(_pos, _quat, _scl);
        fo.quaternion.copy(_pQuat).invert().multiply(_quat);
      } else {
        fo.matrixWorld.decompose(_pos, fo.quaternion, _scl);
      }
      fo.scale.setScalar(1);
    }
    if (up) up.matrixAutoUpdate = true;
    if (fo) fo.matrixAutoUpdate = true;
    up?.updateMatrixWorld(true);
    this.body = null;
    this.placed = false;
    this.prevStep = 1 / 60;
    this.hasW = this.hasE = this.hasV = false;
  }
}
