/** Two-handed Claymore choreography. Distances are metres, times are seconds from the start of the scene. */
import * as THREE from 'three';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, carryBlade, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import type { SceneApi, SlicePlane, V3, VictimPoint } from '../scene';

const rad = Math.PI / 180;
const forward = new THREE.Vector3(0, 0, -1);
const turn = new THREE.Quaternion();
const down = new THREE.Vector3();
const grip = { R: true, L: false };

/**
 * Wrap both hands on the long grip. Transport their frame from straight ahead without a half-turn when the
 * edge changes sides. The round grip can turn inside the fists, so the actual steel takes the full edge roll.
 */
export function wield(api: SceneApi, p: BladePose, twist = 0): void {
  turn.setFromUnitVectors(forward, p.dir);
  down.set(0, -1, 0).applyQuaternion(turn);
  // Let the pommel drift across at the top of a high load, keeping the right elbow below the eye.
  const roll = -1.05 * inOut(seg(p.dir.y, 0.51, 0.99));
  down.applyAxisAngle(p.dir, roll + twist);
  api.katana.pose(p.guard, p.dir, down, 'two', grip);
  if (roll) {
    const left = api.hand('L');
    turn.setFromAxisAngle(p.dir, -1.6 * roll);
    left.position.sub(p.guard).applyQuaternion(turn).add(p.guard);
    left.quaternion.premultiply(turn);
  }
  api.katana.flight(p.guard, guardFrame(p.dir, p.edge, turn));
}

export function rest(side: number): BladePose {
  const p = bladePose();
  p.guard.set(side * 0.31, -0.56, -0.36);
  p.dir.set(side * 0.26, -0.7, -0.61).normalize();
  p.edge.set(0, -1, 0).projectOnPlane(p.dir).normalize();
  return p;
}

export interface Stroke {
  from: number;
  hit: number;
  to: number;
  wind: number;
  through: number;
  backEdge?: boolean;
  plane: SlicePlane;
  sweep: V3;
  effect: 'armL' | 'armR' | 'head' | 'flat' | 'line' | 'split' | 'crush';
}

/** Angle of travel across the picture, positive up from screen right. The plane also drives the cut and FX. */
export function stroke(
  effect: Stroke['effect'], at: VictimPoint, degrees: number, from: number, hit: number, to: number,
  wind: number, through: number, tilt = 0,
): Stroke {
  const x = Math.cos(degrees * rad), y = Math.sin(degrees * rad);
  // A little depth to the plane keeps the hilt out of the way of the contact in first person.
  const n = Math.hypot(1, tilt);
  return { effect, from, hit, to, wind: wind * rad, through: through * rad,
    plane: { at, normal: [y / n, -x / n, tilt / n] }, sweep: [x, y, 0] };
}

const point = new THREE.Vector3(), offset = new THREE.Vector3();
const a = bladePose(), b = bladePose(), pose = bladePose();
// Lock the target a frame ahead at 30 fps. Let the elbows carry into the next wind as soon as the edge clears.
const braceTime = 0.035;
const exitSpeed = 3.6;

/** A fixed arc in the world. Track the live pose while loading, then commit so recoil and falling pieces
 * cannot steer the follow-through. The impact cue also locks the arc if a frame skips the wind-up. */
class Arc {
  readonly pivot = new THREE.Vector3();
  readonly normal = new THREE.Vector3();
  readonly aim = new THREE.Vector3();
  readonly across = new THREE.Vector3();
  locked = false;
  readonly speed: number;
  readonly coast: number;
  readonly brake: number;
  constructor(readonly s: Stroke) {
    // The release sets the speed. A short stop (especially Anvil) must never slow the approach.
    this.speed = 2 * s.wind / (s.hit - s.from);
    // Run through contact at full speed, leaving room to brake even on a shallow follow-through.
    this.coast = Math.min(0.014, 0.32 * s.through / this.speed);
    const duration = s.to - s.hit - this.coast;
    const travel = s.through - this.speed * this.coast;
    // Decay to the carry speed. Choose the exponent so the integrated travel lands exactly on 'through'.
    this.brake = (this.speed - exitSpeed) * duration / (travel - exitSpeed * duration);
  }

  target(api: SceneApi): void {
    const { plane, effect } = this.s;
    const eye = api.ctx.render.camera.position;
    api.point(plane.at, point);
    const fwd = offset.subVectors(point, eye).normalize();
    this.pivot.copy(eye).addScaledVector(fwd, 0.13);
    this.pivot.y -= 0.23;
    if (effect === 'crush') {
      // A physics body may lie at any bearing. Cut down in the vertical plane through the head.
      this.normal.set(fwd.z, 0, -fwd.x).normalize().addScaledVector(fwd, -0.15).normalize();
    } else {
      api.bodyDir(plane.normal, this.normal);
    }
    this.pivot.addScaledVector(this.normal, offset.subVectors(point, this.pivot).dot(this.normal));
    if (effect !== 'crush') this.pivot.addScaledVector(api.bodyDir(this.s.sweep, offset), this.s.sweep[1] < -0.45 ? 0.055 : 0.115);
    this.aim.subVectors(point, this.pivot).normalize();
    this.across.crossVectors(this.normal, this.aim).normalize();
  }

  sample(api: SceneApi, angle: number, out: BladePose): void {
    const { effect } = this.s;
    // Arms travel first. The point lags at the shoulder and catches up through contact.
    const hand = angle * 0.79;
    const blade = angle * 1.08;
    out.dir.copy(this.aim).multiplyScalar(Math.cos(blade)).addScaledVector(this.across, Math.sin(blade));
    out.guard.copy(this.pivot).addScaledVector(this.aim, 0.41 * Math.cos(hand))
      .addScaledVector(this.across, 0.41 * Math.sin(hand));
    if (effect === 'flat') out.edge.copy(this.normal).negate();
    else if (this.s.backEdge) out.edge.crossVectors(out.dir, this.normal);
    else out.edge.crossVectors(this.normal, out.dir);
    // The execution cameras share a field of view while the hands own the sword.
    const { camera, viewCamera } = api.ctx.render;
    api.toView(out.guard, out.guard);
    out.dir.transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
    out.edge.transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
  }

  angle(t: number): number {
    const { from, hit, to, wind, through } = this.s;
    if (t < hit) return wind * (seg(t, from, hit) ** 2 - 1);
    if (t <= hit + this.coast) return this.speed * (t - hit);
    const duration = to - hit - this.coast;
    const remaining = to - t;
    return through - exitSpeed * remaining
      - (this.speed - exitSpeed) * duration / this.brake * (remaining / duration) ** this.brake;
  }
}

/** Scratch frames belong to one playback. The scene catalog itself holds no live victim or camera state. */
export class Swing {
  private readonly arcs: Arc[];
  private readonly start: BladePose;
  private readonly finish: BladePose;
  constructor(strokes: readonly Stroke[], private readonly show: number, private readonly hide: number) {
    this.arcs = strokes.map(s => new Arc(s));
    this.start = rest(strokes[0]!.sweep[0] > 0.3 ? -1 : 1);
    this.finish = rest(strokes[strokes.length - 1]!.sweep[0] < -0.3 ? -1 : 1);
  }

  commit(api: SceneApi, i: number): void {
    const arc = this.arcs[i]!;
    if (!arc.locked) arc.target(api);
    arc.locked = true;
  }

  frame(api: SceneApi, t: number): void {
    if (t < this.show || t >= this.hide) return;
    let i = 0;
    while (i < this.arcs.length && t > this.arcs[i]!.s.to) i++;
    const next = this.arcs[i];
    const prev = this.arcs[i - 1];
    if (next && !next.locked) {
      next.target(api);
      next.locked = t >= next.s.from - braceTime;
    }
    if (next && t >= next.s.from) {
      next.sample(api, next.angle(t), pose);
    } else {
      const begin = prev?.s.to ?? this.show;
      const end = next ? next.s.from - braceTime : this.hide;
      const u = seg(t, prev ? begin + (next ? 0.032 : 0.04) : begin, end);
      // Let chained cuts flow straight into the next load. On a finishing blow the arms catch
      // the weight, give a few degrees, then spring back before lowering the guard.
      if (prev) {
        const age = t - begin;
        const carry = next && prev.s.effect !== 'flat';
        const overshoot = exitSpeed * (carry ? age * Math.exp(-age * 21) : Math.sin(36 * age) / 36 * Math.exp(-age * 14));
        prev.sample(api, prev.s.through + overshoot, a);
      }
      if (next) next.sample(api, -next.s.wind, b);
      const chain = prev && next;
      carryBlade(pose, prev ? a : this.start, next ? b : this.finish, inOut(u),
        chain ? 0.118 * (next.s.sweep[1] > 0 ? -1 : 1) : 0.078, next ? -0.087 : -0.055, 0.14);
    }
    wield(api, pose);
    api.katana.trail(!!next && t >= next.s.from + 0.015, 0.075);
  }
}
