/** The paired camera holds the victim in world space. The late hand solve converts the whole rigid
 * pose to view space once, including the model's offset between its origin and the blade. */
import * as THREE from 'three';
import { HumanoidBone } from '../../../../characters/rig';
import { bump, inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, carryBlade, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { BAYONET_BLADE_END, BORE, MUZZLE_Z } from '../../../../weapons/viewmodels/models/furrow';
import { furrowTravel } from '../../../../weapons/viewmodels/models/furrowBlade';
import { BLADE_Y, BUTT, furrowWrists, type FurrowProp } from '../../../../weapons/viewmodels/models/furrowFinish';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { HeadWrench } from './headWrench';
import type { SceneApi, SlicePlane, V3, VictimPoint } from '../scene';

export const SHOW = 0.18;
export const KICK_CLEAR = 0.055;
const MUZZLE_GAP = MUZZLE_Z - 0.002 - BAYONET_BLADE_END;
// The receiver rolls about the locked line. The head catches up just after the hands.
const TWIST = -Math.PI / 2, HEAD_SHARE = 0.54;
export const TURN_START = -0.365, TURN_STOP = -0.185;
function twistRoll(age: number): number {
  const wind = inOut(seg(age, TURN_START, TURN_STOP));
  return TWIST * wind + 0.12 * bump(age, -0.465, TURN_START) ** 2
    - 0.086 * bump(age, TURN_STOP, -0.078) ** 2 + 1.28 * inOut(seg(age, 0.012, 0.221));
}
type Beat = { at: VictimPoint; from: number; hit: number; to: number };
export type Drive = Beat & {
  release?: 'kick' | 'shot' | 'twist';
  kind: 'drive'; offset: number; low: number; wind: number; depth: number; pull: number; clear: number;
};
export type Cut = Beat & {
  kind: 'cut'; wind: number; finish: number; sweep: V3; plane: SlicePlane;
};
export type Stroke = Drive | Cut;

export function drive(at: VictimPoint, hit: number, offset: number, low: number, hold: number, depth = 0.22, release?: Drive['release']): Drive {
  const wind = hold > 0.12 ? 0.24 : 0.175;
  const from = hit - (hold > 0.12 ? 0.09 : 0.065);
  // The braking parabola meets the incoming parabola at the same velocity.
  const to = hit + depth / wind * (hit - from);
  const pull = to + hold;
  const clear = pull + (release === 'kick' ? 0.176 : release ? 0.225 : 0.135);
  return { kind: 'drive', at, offset, low, hit, wind, depth, from, to, pull, clear, release };
}

export function cut(at: VictimPoint, hit: number, angle: number, wind: number, finish: number): Cut {
  const rad = Math.PI / 180;
  const x = Math.cos(angle * rad), y = Math.sin(angle * rad);
  // Tip the plane away from the eye on high cuts. The slice and the visible edge share the same plane.
  const tilt = at === 'throat' ? 0.412 : Math.sign(-x) * 0.13;
  const n = Math.hypot(1, tilt);
  return { kind: 'cut', at, from: hit - 0.105, hit, to: hit + 0.165,
    sweep: [x, y, 0], plane: { at, normal: [y / n, -x / n, tilt / n] }, wind: wind * rad, finish: finish * rad };
}

const v = new THREE.Vector3(), q = new THREE.Quaternion();
const a = bladePose(), b = bladePose(), pose = bladePose();

function lowered(side: number): BladePose {
  const p = bladePose();
  p.guard.set(side * 0.28, -0.51, -0.14);
  p.dir.set(-0.08 * side, -0.67, -0.74).normalize();
  p.edge.set(0, -1, 0).projectOnPlane(p.dir).normalize();
  return p;
}

const right = lowered(1), left = lowered(-1);
const ready = bladePose();
ready.guard.set(0.3, -0.22, -0.27);
ready.dir.set(0.085, 0.29, -1).normalize();
ready.edge.set(0, -1, 0).projectOnPlane(ready.dir).normalize();
const radius = 0.265;
// Keep one whole 24 Hz interval on the contact plane at either end of the release.
const settle = 1 / 24;

class Path {
  readonly target = new THREE.Vector3();
  readonly forward = new THREE.Vector3();
  readonly across = new THREE.Vector3();
  private readonly contact = new THREE.Vector3();
  readonly normal = new THREE.Vector3();
  depth = 0;
  locked = false;
  constructor(readonly s: Stroke) {}

  aim(api: SceneApi, t: number): void {
    const { camera } = api.ctx.render;
    const s = this.s;
    const ground = api.body === 'floor' || api.body === 'downed';
    if (this.locked) {
      // The first contact is world-locked. Once the spring has seated, follow the paired animation
      // until withdrawal. This lets Lift carry the man without bending the approach into his recoil.
      if (s.kind === 'drive' && t > s.to && t < s.pull && !ground) {
        this.target.lerpVectors(this.contact, api.point(s.at, v), inOut(seg(t, s.to + settle, s.to + settle + 0.075)));
      }
      return;
    }
    if (ground) api.topOf(s.at, this.target);
    else api.point(s.at, this.target);
    this.contact.copy(this.target);
    // Sightline offset keeps the silhouette open on both sides of the centre.
    const drive = s.kind === 'drive';
    v.set(drive ? s.offset : 0.14, drive ? s.low : -0.17, -0.16).applyMatrix4(camera.matrixWorld);
    this.forward.subVectors(this.target, v).normalize();
    if (drive || ground) {
      this.across.set(0, -1, 0).transformDirection(camera.matrixWorld).projectOnPlane(this.forward).normalize();
      this.normal.crossVectors(this.forward, this.across);
    } else {
      api.bodyDir(s.plane.normal, this.normal);
      this.forward.projectOnPlane(this.normal).normalize();
      this.across.crossVectors(this.normal, this.forward).normalize();
    }
  }

  /** Read the final pose on the same simulation tick as the kill, before the body goes to physics. */
  release(api: SceneApi, muzzle: THREE.Vector3, dir: THREE.Vector3): void {
    const s = this.s;
    if (s.kind !== 'drive') return;
    if (!this.locked) this.aim(api, s.from);
    api.point(s.at, this.target);
    this.locked = true;
    dir.copy(this.forward);
    const edge = v.copy(this.across);
    if (s.release === 'twist') edge.applyAxisAngle(dir, twistRoll(0));
    // Model-space separation is unchanged by the long barrel. Convert from the embedded point.
    muzzle.copy(this.target).addScaledVector(dir, s.depth - MUZZLE_GAP).addScaledVector(edge, BLADE_Y - BORE);
  }

  sample(api: SceneApi, t: number, reach: number, out: BladePose): void {
    const s = this.s;
    const { camera, viewCamera } = api.ctx.render;
    if (s.kind === 'drive') {
      const advance = seg(t, s.from, s.hit), seat = seg(t, s.hit, s.to);
      const pull = inOut(seg(t, s.pull, s.clear));
      const age = Math.max(0, t - s.to);
      const ring = 0.018 * Math.sin(age * 41) * Math.exp(-age * 21) * inOut(seg(age, 0, 0.044));
      // Keep pressure on the planted point, unloading before the pull. Both ends are tangent.
      const load = seg(t, s.to, s.pull);
      const press = 0.024 * (4 * load * (1 - load)) ** 2;
      const depth = s.wind * (advance ** 2 - 1) + s.depth * seat * (2 - seat) - ring + press;
      const elapsed = t - s.pull;
      const shot = s.release === 'shot' || s.release === 'twist';
      const recoil = shot ? outQuad(seg(elapsed, 0, 0.054)) * (1 - inOut(seg(elapsed, 0.054, 0.22))) : 0;
      // The body leaves the blade under its own momentum. Don't drag the hands along with it.
      const back = s.release ? 0.16 * pull + 0.19 * recoil : (s.depth + 0.19) * pull;
      const free = s.release === 'twist' ? 0.018 : KICK_CLEAR;
      this.depth = Math.max(0, depth - back) * (s.release ? 1 - outQuad(seg(elapsed, 0, free)) : 1);
      out.dir.copy(this.forward);
      out.edge.copy(this.across);
      if (s.release === 'twist') out.edge.applyAxisAngle(out.dir, twistRoll(elapsed));
      out.guard.copy(this.target).addScaledVector(out.dir, depth - back - reach);
      if (s.at === 'throat') {
        // Pull across as the point comes free, then coast out on that side.
        out.guard.addScaledVector(this.normal, 0.18 * pull);
        out.dir.applyAxisAngle(this.across, -0.115 * pull);
      }
      if (shot) {
        // Leave the belly in view during the flash and first frames of the launch.
        if (s.release === 'shot') out.guard.addScaledVector(this.normal, -0.19 * recoil - 0.07 * pull);
        const climb = -0.28 * recoil - 0.095 * pull;
        out.dir.applyAxisAngle(this.normal, climb);
        out.edge.applyAxisAngle(this.normal, climb);
      } else if (s.release === 'kick') {
        out.guard.addScaledVector(this.normal, -0.16 * pull);
      }
    } else {
      // Exact easing from the live Furrow hook. Finish the grip arc first.
      const hand = furrowTravel(t, s.from, s.hit, s.to - 0.061, -s.wind * 0.77, s.finish * 0.66, 1.18);
      const blade = furrowTravel(t, s.from, s.hit, s.to, -s.wind, s.finish, 1.88);
      out.dir.copy(this.forward).applyAxisAngle(this.normal, blade);
      out.edge.crossVectors(this.normal, out.dir);
      out.guard.copy(this.target).addScaledVector(this.forward, 0.085 - reach + radius * (Math.cos(hand) - 1))
        .addScaledVector(this.across, radius * Math.sin(hand));
    }
    out.guard.addScaledVector(out.edge, BLADE_Y);
    api.toView(out.guard, out.guard);
    out.dir.transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
    out.edge.transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
  }
}

// Left leg in view space. The sole follows the live body until impact, then follows through
// past a fixed point while the enemy flies away. The stock stays on the opposite side.
const rest = new THREE.Vector3(-0.23, -1.31, -0.29);
const chamber = new THREE.Vector3(-0.3, -0.39, -0.59);
const hip = new THREE.Vector3(), pole = new THREE.Vector3(), toe = new THREE.Vector3(), sole = new THREE.Vector3();
const up = new THREE.Vector3();
const jetOrigin = new THREE.Vector3(), jetDirection = new THREE.Vector3();
// Sample the moving ragdoll after the point has cleared. The long spurt stays on the chest bone.
function chestJet(api: SceneApi, first: boolean): void {
  const { char, ctx } = api;
  api.point('sternum', jetOrigin);
  jetDirection.set(-0.28, 0.28, 1).transformDirection(char.bones[HumanoidBone.chest]!.matrixWorld);
  if (first) ctx.gore.bleedWound?.(char, HumanoidBone.chest, jetOrigin, 3, {
    normal: jetDirection, duration: 1.75, spurtPower: 2.1, zone: 'bayonet',
  });
  ctx.fx.bloodJet(jetOrigin, jetDirection, first ? 1.65 : 1.1);
}

class RamKick {
  private jets = 0;
  private readonly target = new THREE.Vector3();
  private readonly through = new THREE.Vector3();
  constructor(readonly at: number) {}

  lock(api: SceneApi): void {
    api.point('belly', this.target);
    api.bodyDir([0.035, 0.04, -0.13], this.through);
  }

  frame(api: SceneApi, t: number): void {
    const age = t - this.at;
    if (age < -0.34) return;
    // Run after the kill even if a slow frame crossed the kick and the first jet together.
    if (age >= KICK_CLEAR && this.jets === 0) {
      chestJet(api, true);
      this.jets++;
    }
    if (age >= 0.165 && this.jets === 1) {
      chestJet(api, false);
      this.jets++;
    }
    if (age >= 0.43) {
      api.ctx.viewmodel.clearExecLeg?.();
      return;
    }
    if (age < 0) this.lock(api);
    const lift = inOut(seg(age, -0.34, -0.116)) * (1 - inOut(seg(age, 0.256, 0.43)));
    const extend = seg(age, -0.116, 0);
    const load = extend ** 2 * (1 - inOut(seg(age, 0.132, 0.295)));
    v.copy(this.target).addScaledVector(this.through, outQuad(seg(age, 0, 0.051)));
    api.toView(v, sole);
    sole.lerp(v.lerpVectors(rest, chamber, lift), 1 - load);
    hip.set(-0.205, -0.77 + 0.115 * lift, -0.08 - 0.18 * load);
    pole.set(-0.46 + 0.23 * load, 1, -0.37 + 0.5 * load);
    toe.set(-0.13, 0.17 + 0.68 * lift, -1 + 0.48 * lift + 0.78 * load);
    up.set(0, -toe.z, toe.y);
    api.ctx.viewmodel.poseExecLeg?.('L', hip, sole, pole, toe, undefined, up);
  }
}

// The two descending diagonals cross in the middle. Carry the first follow-through out to the
// right, around and up. The wrists lead the turn, with the point trailing around the outside.
const xAxis = new THREE.Vector3(1, 0, 0), yAxis = new THREE.Vector3(0, 1, 0);
function loop(out: BladePose, start: BladePose, end: BladePose, u: number): void {
  const arc = Math.sin(Math.PI * u);
  const round = Math.sin(2 * Math.PI * u) * arc;
  carryBlade(out, start, end, inOut(u), -0.014, 0.01, 0.067);
  out.guard.x += 0.145 * arc;
  out.guard.y -= 0.081 * round;
  for (const axis of [out.dir, out.edge]) {
    axis.applyAxisAngle(yAxis, -0.32 * arc).applyAxisAngle(xAxis, -0.16 * round);
  }
}

const loaded = bladePose(), spent = bladePose();
loaded.guard.set(0.38, -0.37, -0.29);
loaded.dir.set(0.73, -0.41, 0.55).normalize();
loaded.edge.set(0, -1, 0).projectOnPlane(loaded.dir).normalize();
spent.guard.set(0.25, -0.69, -0.22);
spent.dir.set(0.84, -0.43, -0.36).normalize();
spent.edge.set(0, -1, 0).projectOnPlane(spent.dir).normalize();

/** Turn the rifle across the view as he folds. Animate the far end of the stock for the return.
 * The face is a moving target up to the cue, then the follow-through passes the frozen contact. */
class StockBlow {
  private readonly target = new THREE.Vector3();
  constructor(readonly at: number) {}

  lock(api: SceneApi): void {
    api.point('head', this.target);
  }

  frame(api: SceneApi, t: number, clear: number, hide: number, start: BladePose, out: BladePose): void {
    const age = t - this.at;
    if (age < -0.134) {
      const wind = inOut(seg(t, clear, this.at - 0.134));
      carryBlade(out, start, loaded, wind, -0.065, -0.039, 0.074);
      out.guard.x += 0.035 * Math.sin(Math.PI * wind);
      return;
    }
    if (age < 0) this.lock(api);
    const push = seg(age, -0.134, 0) ** 2;
    const follow = outQuad(seg(age, 0, 0.069));
    const unwind = inOut(seg(age, 0.087, hide - this.at));
    api.toView(this.target, b.guard);
    // A taller target can still be farther away. Turn the stock into depth to keep both hands in reach.
    const far = inOut(seg(-b.guard.z, 0.705, 0.9));
    b.dir.set(0.68 - 0.29 * far, -0.43, 0.595 + 0.37 * far).normalize();
    b.edge.set(0, -1, 0).projectOnPlane(b.dir).normalize();
    b.guard.addScaledVector(b.dir, BUTT[2] - 0.17 * follow).addScaledVector(b.edge, BUTT[1]);
    if (age < 0) {
      carryBlade(out, loaded, b, push, -0.032, -0.01, 0.09);
    } else {
      carryBlade(out, b, spent, unwind, 0.043, 0.063, 0.16);
    }
  }
}

/** No victim or hand state survives an interruption. Only the motion definitions are shared between runs. */
export class FurrowMotion {
  private readonly rear = new THREE.Vector3();
  private readonly front = new THREE.Vector3();
  private readonly paths: Path[];
  private readonly blade: FurrowProp;
  private readonly boot?: RamKick;
  private readonly head?: HeadWrench;
  readonly stock?: StockBlow;
  constructor(api: SceneApi, beats: readonly Stroke[], private readonly hide: number, stockAt?: number) {
    if (stockAt) this.stock = new StockBlow(stockAt);
    this.blade = api.ctx.viewmodel.execHands!.fitFurrow(api.ctx.weapons.fitted);
    this.paths = beats.map(s => new Path(s));
    const last = beats[beats.length - 1]!;
    if (last.kind === 'drive' && last.release === 'kick') this.boot = new RamKick(last.pull);
    if (last.kind === 'drive' && last.release === 'twist') this.head = new HeadWrench('head');
  }

  release(api: SceneApi, muzzle: THREE.Vector3, dir: THREE.Vector3): void {
    this.boot?.lock(api);
    const last = this.paths[this.paths.length - 1]!;
    if (this.head) {
      // The release cue runs before the late pose. Reapply the turn to this tick's base skeleton
      // before sampling the flash, or the receiver will jump back to the unturned face.
      if (!last.locked) last.aim(api, last.s.from);
      this.head.pose(api, last.forward, TWIST * HEAD_SHARE);
      this.head.commit();
    }
    last.release(api, muzzle, dir);
  }

  end(api: SceneApi): void {
    this.head?.restore(api);
    this.head?.end(api);
    if (this.boot) api.ctx.viewmodel.clearExecLeg?.();
    if (this.stock) api.ctx.viewmodel.execHands?.setProp('furrow', 'R', false, 'gripR');
  }

  frame(api: SceneApi, t: number): void {
    this.boot?.frame(api, t);
    if (t < SHOW || t >= this.hide) return;
    const h = api.ctx.viewmodel.execHands;
    if (!h) return;
    let i = 0;
    while (i < this.paths.length && t > done(this.paths[i]!.s)) i++;
    const next = this.paths[i], prev = this.paths[i - 1];
    if (next) {
      const s = next.s;
      if (this.head && s.kind === 'drive' && t >= s.to && t < s.pull) {
        const roll = twistRoll(t - s.pull - 0.017);
        this.head.pose(api, next.forward, roll * HEAD_SHARE);
      }
      next.aim(api, t);
      next.locked = t >= s.from - settle;
    }
    if (next && t >= next.s.from) next.sample(api, t, this.blade.reach, pose);
    else {
      if (prev) prev.sample(api, t, this.blade.reach, a);
      if (next) next.sample(api, t, this.blade.reach, b);
      const lo = prev ? done(prev.s) + (prev.s.kind === 'cut' ? settle : 0) : SHOW;
      const hi = next ? next.s.from - settle : this.hide;
      const finish = prev?.s.at === 'throat' || prev?.s.kind === 'cut' && prev.s.sweep[0] < -0.3 ? left : right;
      if (prev && this.stock) {
        this.stock.frame(api, t, done(prev.s), this.hide, a, pose);
      } else if (prev?.s.kind === 'cut' && next?.s.kind === 'cut') {
        loop(pose, a, b, seg(t, lo, hi));
      } else if (!prev && next?.s.kind === 'drive' && next.s.from - SHOW > 0.22) {
        // Flash the point off axis, then let its weight settle behind the initial draw.
        const peak = lo + (hi - lo) * 0.55;
        if (t < peak) carryBlade(pose, right, ready, inOut(seg(t, lo, peak)), 0.022, -0.02, 0.16);
        else carryBlade(pose, ready, b, inOut(seg(t, peak, hi)), 0.052, -0.024, 0.15);
      } else {
        carryBlade(pose, prev ? a : right, next ? b : finish, inOut(seg(t, lo, hi)),
          next ? (prev ? 0.034 : 0.064) : 0.066, -0.037, next ? 0.105 : 0.19);
      }
    }
    guardFrame(pose.dir, pose.edge, q);
    h.L.shown = h.R.shown = h.L.anchorSleeve = h.R.anchorSleeve = true;
    h.R.pose.set(HANDS.grip);
    h.L.pose.set(HANDS.support);
    const firstHit = this.paths[0]!.s.hit;
    const drive = next?.s;
    h.R.trigger = 0;
    if (drive?.kind === 'drive' && (drive.release === 'shot' || drive.release === 'twist')) {
      h.R.trigger = inOut(seg(t, drive.pull - 0.09, drive.pull)) * (1 - inOut(seg(t, drive.pull, drive.clear)));
    }
    this.blade.depth = next?.depth ?? 0;
    this.blade.blood = inOut(seg(t, firstHit, firstHit + 0.05));
    const reverse = this.stock ? inOut(seg(t, this.stock.at - 0.54, this.stock.at - 0.405)) : 0;
    // Let the glove rotate with the wood during Corkscrew, so the forearm sells the turn too.
    let roll = 0;
    if (this.stock) roll = 2.45 * inOut(seg(t, this.stock.at - 0.408, this.stock.at - 0.163));
    if (drive?.kind === 'drive' && drive.release === 'twist') {
      roll = -0.6 * twistRoll(t - drive.pull) * (1 - inOut(seg(t, drive.pull, drive.clear)));
    }
    furrowWrists(this.blade.model, pose.guard, q, h.R, h.L, reverse, roll);
    if (this.stock && t > this.stock.at - 0.47) {
      // Roll the palm under the wood while the rifle turns. Keep the sleeve below the striking end.
      const shift = inOut(seg(t, this.stock.at - 0.47, this.stock.at - 0.185));
      h.slideGrip('furrow', 'gripR', 'gripRStock', shift);
      h.placeProp('furrow', 'butt', v.fromArray(BUTT).applyQuaternion(q).add(pose.guard), q);
    }
    // The front hand opens and sweeps away from the raised knee while the right keeps the stock braced.
    if (this.boot) {
      const age = t - this.boot.at;
      const off = inOut(seg(age, -0.31, -0.105)) * (1 - inOut(seg(age, 0.29, 0.447)));
      const open = inOut(seg(age, -0.346, -0.258)) * (1 - inOut(seg(age, 0.407, 0.465)));
      const l = h.L;
      for (let j = 0; j < l.pose.length; j++) l.pose[j] += (HANDS.open[j]! - l.pose[j]!) * open;
      l.position.lerp(v.set(-0.52, -0.43, -0.22), off);
      l.position.y += 0.115 * 4 * off * (1 - off);
    }
    // Lead from the elbow as the rear wrist passes below the camera.
    h.R.forearm = this.rear.set(0, 0, -0.76).applyQuaternion(h.R.quaternion);
    h.L.forearm = this.front.set(0, 0, -0.48).applyQuaternion(h.L.quaternion);
  }
}

export function done(s: Stroke): number { return s.kind === 'drive' ? s.clear : s.to; }
