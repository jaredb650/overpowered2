/**
 * Pure maths for TIAMAT's animation layers (`model.ts` poses the bones with it, `controller.ts` times the shots by it).
 *
 * Nothing here touches a scene, a clock or `Math.random`: every function takes what it needs and writes into what it is
 * given, so it runs the same in a unit test as in the game. The layers, bottom to top:
 *   1. locomotion: `HumanoidAnimator` (legs, hips, stride, idle arms)
 *   2. action: one pose per `TiamatClawAction`, cross-faded over `blendTimeFor` seconds
 *   3. aim: the trunk turns part of the way to the aim point and an arm is solved onto it
 *        - `AimTracker` follows the aim point as a heavy turret does (rate limit, lag, a little overshoot)
 *        - `solveGunArm` puts the cannon's bore through the aim point
 *        - `solveReachArm` puts the claw at a point, `aimForearm` then lays the forearm's line through the aim point
 *   4. additive: recoil shake and damage flinch, applied before the forearm's last solve so they never move the bore
 */
import * as THREE from 'three';

export const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** What the aim layer may do, in radians and seconds. Yaw is measured from his heading, positive to his left. */
export const AIM = {
  /** Turret response of the cannon: natural frequency (rad/s) and damping ratio (under 1 overshoots a little). */
  gunOmega: 11,
  gunZeta: 0.6,
  /** Fastest the cannon's aim slews, and how hard it can speed up or brake. */
  gunRate: 2.6,
  gunAccel: 26,
  /** The claw arm is lighter. */
  clawOmega: 16,
  clawZeta: 0.72,
  clawRate: 5.2,
  clawAccel: 70,
  /** Reach of trunk plus gun arm either side of his heading: little across his chest, wide to the gun's own side. */
  gunYawLeft: 0.8,
  gunYawRight: -1.45,
  gunPitchDown: -0.7,
  gunPitchUp: 1.15,
  /** Reach of trunk plus claw arm. */
  clawYawLeft: 1.35,
  clawYawRight: -1.0,
  clawPitchDown: -0.75,
  clawPitchUp: 1.2,
  /** Share of the aim's yaw and pitch the trunk takes, and the most it will take. The arm does the rest. */
  trunkYawShare: 0.58,
  trunkYawMax: 0.62,
  trunkPitchShare: 0.3,
  trunkPitchMax: 0.26,
  /** The cannon holds fire while its bore is further than this from the line to the target. */
  fireGate: 3 * DEG,
  /** Standing to fire, he turns his feet only when the target leaves this arc, and stops once it is back inside `settle`. */
  gunComfortLeft: 0.42,
  gunComfortRight: -0.95,
  gunSettleLeft: 0.05,
  gunSettleRight: -0.45,
  /** How fast he turns his feet in place (rad/s), and how quickly that turn speeds up and slows down (1/s). */
  pivotRate: 2.1,
  pivotEase: 7,
} as const;

/** Timings shared by the poses and the controller, so a shot leaves on the frame the arm arrives. */
export const TIMING = {
  /** Mobile palm burst: the arm comes up for this long before the first orb. */
  palmRaise: 0.2,
  /** Charged blast: fraction of `palm_blast_release` at which the arm reaches full extension and the orb leaves. */
  palmShovePhase: 0.3,
  /** Throw: fraction of `grab_hold` at which the wind-up ends and the arm whips forward. The body leaves at 1. */
  throwWhipFrom: 0.7,
  /** Throw: fraction of `grab_hold` by which the victim is hoisted and the draw back begins. */
  throwDrawFrom: 0.26,
} as const;

export const smooth01 = (t: number): number => {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
};

const clampN = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** An angle folded into -pi..pi. */
export function wrapPi(a: number): number {
  let r = a % TAU;
  if (r > Math.PI) r -= TAU;
  else if (r < -Math.PI) r += TAU;
  return r;
}

/** Angle in radians between two directions (they need not be unit length). */
export function angleBetween(a: THREE.Vector3, b: THREE.Vector3): number {
  const la = a.length(), lb = b.length();
  if (la < 1e-9 || lb < 1e-9) return 0;
  return Math.acos(clampN(a.dot(b) / (la * lb), -1, 1));
}

/** A unit direction from a yaw (about +Y, 0 = +Z, positive toward +X) and a pitch (positive up). */
export function dirFromYawPitch(out: THREE.Vector3, yaw: number, pitch: number): THREE.Vector3 {
  const c = Math.cos(pitch);
  return out.set(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c);
}

/**
 * A weight that moves between 0 and 1 in a set time, the same at any frame rate. `value` is the straight ramp; `eased` is
 * the smooth-stepped weight to blend with. Different times in and out.
 */
export class Fader {
  value = 0;

  step(dt: number, on: boolean, inTime: number, outTime: number): number {
    const t = on ? inTime : outTime;
    const d = t > 1e-4 ? dt / t : 1;
    this.value = on ? Math.min(1, this.value + d) : Math.max(0, this.value - d);
    return this.eased;
  }

  get eased(): number {
    return smooth01(this.value);
  }

  reset(v = 0): void {
    this.value = v;
  }
}

/** Seconds to cross-fade into an action's pose. Big whole-body moves take longer; a hit lands fast. */
export function blendTimeFor(to: string, from: string): number {
  if (
    to === 'sweep' ||
    to === 'leap_air' ||
    to === 'leap_slam' ||
    to === 'shield_bash' ||
    to === 'car_throw_release' ||
    to === 'rocket_catch' ||
    to === 'rocket_return' ||
    to === 'jet_swat'
  ) return 0.1;
  if (to === 'windup' || to === 'grab_hold' || to === 'shield_charge' || to === 'car_hold' || to === 'idle_kick') return 0.14;
  if (to === 'idle') {
    if (from === 'vulcan_fire' || from === 'vulcan_windup') return 0.34;
    if (
      from === 'throw_release' ||
      from === 'sweep' ||
      from === 'shield_bash' ||
      from === 'car_throw_release' ||
      from === 'rocket_return' ||
      from === 'jet_swat'
    ) return 0.24;
    if (from.startsWith('idle_')) return 0.14;
    return 0.26;
  }
  if (
    to === 'vulcan_windup' ||
    to === 'palm_charge' ||
    to === 'howitzer_aim' ||
    to === 'howitzer_barrage_windup' ||
    to === 'shield_charge_windup' ||
    to === 'car_pickup'
  ) {
    return 0.28;
  }
  if (to.startsWith('taunt') || to.startsWith('idle_')) return 0.26;
  return 0.18;
}

/**
 * Follows a pair of world angles (yaw, pitch) the way a heavy powered mount does: a spring with a little less than
 * critical damping, a top slew rate and a top acceleration. A new aim point is swung onto at the rate limit and
 * overshoots slightly; a target that moves steadily is tracked without falling behind, because the damping acts on the
 * difference between the mount's speed and the target's.
 */
export class AimTracker {
  yaw = 0;
  pitch = 0;
  yawVel = 0;
  pitchVel = 0;
  private wantYaw = 0;
  private wantPitch = 0;
  private leadYaw = 0;
  private leadPitch = 0;
  private primed = false;

  constructor(
    private readonly omega: number,
    private readonly zeta: number,
    private readonly maxRate: number,
    private readonly maxAccel: number,
  ) {}

  /** Puts the aim somewhere at rest. */
  reset(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.leadYaw = 0;
    this.leadPitch = 0;
    this.primed = false;
  }

  /**
   * Advances by `dt` toward (`wantYaw`, `wantPitch`). Yaw is held inside `yawLo..yawHi` measured from `bodyYaw`, and pitch
   * inside `pitchLo..pitchHi`: the wanted aim is brought into that reach first, and the mount stops dead at its ends.
   */
  step(
    dt: number, wantYaw: number, wantPitch: number,
    bodyYaw: number, yawLo: number, yawHi: number, pitchLo: number, pitchHi: number,
  ): void {
    if (dt <= 0) return;
    const wy = bodyYaw + clampN(wrapPi(wantYaw - bodyYaw), yawLo, yawHi);
    const wp = clampN(wantPitch, pitchLo, pitchHi);

    // How fast the wanted aim is itself moving. A jump (a new target) is not a speed.
    if (this.primed) {
      const ry = wrapPi(wy - this.wantYaw) / dt, rp = (wp - this.wantPitch) / dt;
      const k = 1 - Math.exp(-14 * dt);
      const lim = this.maxRate * 0.9;
      if (Math.abs(ry) > this.maxRate * 1.5) this.leadYaw = 0;
      else this.leadYaw += (clampN(ry, -lim, lim) - this.leadYaw) * k;
      if (Math.abs(rp) > this.maxRate * 1.5) this.leadPitch = 0;
      else this.leadPitch += (clampN(rp, -lim, lim) - this.leadPitch) * k;
    }
    this.primed = true;
    this.wantYaw = wy;
    this.wantPitch = wp;

    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    const w2 = this.omega * this.omega, c = 2 * this.zeta * this.omega;
    for (let i = 0; i < steps; i++) {
      const ay = clampN(w2 * wrapPi(wy - this.yaw) - c * (this.yawVel - this.leadYaw), -this.maxAccel, this.maxAccel);
      this.yawVel = clampN(this.yawVel + ay * h, -this.maxRate, this.maxRate);
      this.yaw += this.yawVel * h;
      const ap = clampN(w2 * (wp - this.pitch) - c * (this.pitchVel - this.leadPitch), -this.maxAccel, this.maxAccel);
      this.pitchVel = clampN(this.pitchVel + ap * h, -this.maxRate, this.maxRate);
      this.pitch += this.pitchVel * h;
    }

    // Hard stops at the ends of the reach.
    const rel = wrapPi(this.yaw - bodyYaw);
    if (rel < yawLo) {
      this.yaw = bodyYaw + yawLo;
      if (this.yawVel < 0) this.yawVel = 0;
    } else if (rel > yawHi) {
      this.yaw = bodyYaw + yawHi;
      if (this.yawVel > 0) this.yawVel = 0;
    }
    if (this.pitch < pitchLo) {
      this.pitch = pitchLo;
      if (this.pitchVel < 0) this.pitchVel = 0;
    } else if (this.pitch > pitchHi) {
      this.pitch = pitchHi;
      if (this.pitchVel > 0) this.pitchVel = 0;
    }
  }
}

/**
 * Whether a planted TIAMAT should be turning his feet to bring `relYaw` (the target's bearing off his heading) back into
 * the cannon's arc. Starts when the bearing leaves the comfortable arc and keeps going until it is well inside.
 */
export function pivotWanted(relYaw: number, turning: boolean): boolean {
  if (turning) return relYaw > AIM.gunSettleLeft || relYaw < AIM.gunSettleRight;
  return relYaw > AIM.gunComfortLeft || relYaw < AIM.gunComfortRight;
}

/** The heading that puts a target at `relYaw` in the middle of the settle arc: where a pivot is trying to get to. */
export function pivotGoal(relYaw: number): number {
  return relYaw - (AIM.gunSettleLeft + AIM.gunSettleRight) * 0.5;
}

// ---- Leaning into a turn -----------------------------------------------------------------------------------------

/**
 * The walk animator banks a body into a turn (`HumanoidAnimator`, `leanSide`: up to 0.32 rad at a run). It lays half of
 * it on the hips and `spine` and `chest` of it on those two joints, which stack to 20 degrees at the head: right for a
 * man, but a machine three and a half metres tall looks as if it is tipping over. `keep` is how much of the spine's and
 * the chest's part TIAMAT keeps. With none he banks at the hips (9 degrees at most) and the trunk rides square on them.
 */
export const TURN_LEAN = { spine: 0.3, chest: 0.3, keep: 0 } as const;

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _qTrim = new THREE.Quaternion();

/**
 * Takes the trunk's part of the walk animator's turn lean back out of the spine and the chest, as it posed them this
 * frame. (The animator turns each joint heading, pitch, roll, so the roll is the last turn in the joint's own frame and
 * comes off exactly.) The hips are left alone: the feet were planted for them.
 */
export function trimTurnLean(side: number, spine: THREE.Quaternion, chest: THREE.Quaternion): void {
  const cut = -side * (1 - TURN_LEAN.keep);
  spine.multiply(_qTrim.setFromAxisAngle(Z_AXIS, cut * TURN_LEAN.spine));
  chest.multiply(_qTrim.setFromAxisAngle(Z_AXIS, cut * TURN_LEAN.chest));
}

// ---- Rotations from pairs of axes ------------------------------------------------------------------------------

const _ma = new THREE.Matrix4();
const _mb = new THREE.Matrix4();
const _a1 = new THREE.Vector3();
const _a2 = new THREE.Vector3();
const _a3 = new THREE.Vector3();
const _b1 = new THREE.Vector3();
const _b2 = new THREE.Vector3();
const _b3 = new THREE.Vector3();

function frame(m: THREE.Matrix4, main: THREE.Vector3, hint: THREE.Vector3, e1: THREE.Vector3, e2: THREE.Vector3, e3: THREE.Vector3): void {
  e1.copy(main).normalize();
  e2.copy(hint).addScaledVector(e1, -hint.dot(e1));
  if (e2.lengthSq() < 1e-10) {
    // The hint lies along the main axis: any perpendicular will do, as long as it is the same one every time.
    e2.set(1, 0, 0).addScaledVector(e1, -e1.x);
    if (e2.lengthSq() < 1e-6) e2.set(0, 0, 1).addScaledVector(e1, -e1.z);
  }
  e2.normalize();
  e3.crossVectors(e1, e2);
  m.makeBasis(e1, e2, e3);
}

/**
 * The rotation that carries `localMain` exactly onto `worldMain`, and `localHint` as near to `worldHint` as that allows.
 * The four directions need not be unit length nor the hints perpendicular to the mains.
 */
export function quatFromAxes(
  out: THREE.Quaternion, localMain: THREE.Vector3, localHint: THREE.Vector3, worldMain: THREE.Vector3, worldHint: THREE.Vector3,
): THREE.Quaternion {
  frame(_ma, localMain, localHint, _a1, _a2, _a3);
  frame(_mb, worldMain, worldHint, _b1, _b2, _b3);
  _mb.multiply(_ma.transpose());
  return out.setFromRotationMatrix(_mb);
}

// ---- The gun arm -------------------------------------------------------------------------------------------------

/** The cannon's bore in the forearm bone's space, and the side of the gun that is up when he levels it. */
export const GUN_BORE_LOCAL = new THREE.Vector3(0, -1, 0);
export const GUN_TOP_LOCAL = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

const _d = new THREE.Vector3();
const _top = new THREE.Vector3();
const _e = new THREE.Vector3();
const _qf = new THREE.Quaternion();
const _qu = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qi = new THREE.Quaternion();

export interface ArmSolve {
  /** Upper arm rotation in the chest bone's space. */
  readonly upper: THREE.Quaternion;
  /** Forearm rotation in the upper arm's space. */
  readonly fore: THREE.Quaternion;
  /** Where the elbow ends up, in world space. */
  readonly elbow: THREE.Vector3;
  /** The direction the forearm's line (the bore, or the claw's axis) ends up pointing, in world space. */
  readonly line: THREE.Vector3;
}

export function makeArmSolve(): ArmSolve {
  return { upper: new THREE.Quaternion(), fore: new THREE.Quaternion(), elbow: new THREE.Vector3(), line: new THREE.Vector3() };
}

function gunFrame(out: THREE.Quaternion, bore: THREE.Vector3, roll: number): THREE.Quaternion {
  // The gun's top goes to world up, rolled about the bore.
  _top.copy(UP).addScaledVector(bore, -UP.dot(bore));
  if (_top.lengthSq() < 1e-6) _top.set(0, 0, bore.y > 0 ? -1 : 1);
  _top.normalize();
  if (roll !== 0) _top.applyAxisAngle(bore, roll);
  return quatFromAxes(out, GUN_BORE_LOCAL, GUN_TOP_LOCAL, bore, _top);
}

/**
 * Lays the cannon's bore through `aimPoint`. The cannon is the forearm, so its bore passes through the elbow: the upper
 * arm is set from the bore's direction and a chosen elbow bend, which fixes the elbow, and the forearm is then turned so
 * the line from that elbow to the aim point is the bore. The result is exact for any `bend` and `roll`.
 *
 * @param chestQ   world rotation of the chest bone (the upper arm's parent)
 * @param shoulder world position of the shoulder joint
 * @param armVec   the elbow's rest offset from the shoulder, in the upper arm's space
 * @param bend     elbow bend in radians (0 = the forearm in line with the bind pose)
 * @param roll     roll of the gun about its bore in radians (0 = cowl up)
 */
export function solveGunArm(
  out: ArmSolve, chestQ: THREE.Quaternion, shoulder: THREE.Vector3, armVec: THREE.Vector3, aimPoint: THREE.Vector3,
  bend: number, roll: number,
): ArmSolve {
  _d.subVectors(aimPoint, shoulder);
  if (_d.lengthSq() < 1e-8) _d.set(0, 0, 1);
  _d.normalize();
  _qb.setFromAxisAngle(X_AXIS, bend);
  // The elbow moves as the bore turns, and the bore's direction depends on the elbow: three rounds settle it to well
  // under a hundredth of a degree for any target a metre or more beyond his reach.
  for (let i = 0; i < 3; i++) {
    gunFrame(_qf, _d, roll);
    _qu.copy(_qf).multiply(_qb);
    _e.copy(armVec).applyQuaternion(_qu).add(shoulder);
    _d.subVectors(aimPoint, _e);
    if (_d.lengthSq() < 1e-8) _d.set(0, 0, 1);
    _d.normalize();
  }
  gunFrame(_qf, _d, roll);
  out.elbow.copy(_e);
  out.line.copy(_d);
  out.upper.copy(_qi.copy(chestQ).invert()).multiply(_qu);
  out.fore.copy(_qi.copy(_qu).invert()).multiply(_qf);
  return out;
}

/**
 * The forearm's own rotation (in the upper arm's space) that lays `lineLocal` through `aimPoint` from an elbow that is
 * already placed, keeping `hintLocal` as near `hintWorld` as it can. Used as the last word on an arm that has been
 * shaken or flinched since it was solved: the trunk and upper arm take the jolt, the line stays on the aim point.
 */
export function aimForearm(
  out: THREE.Quaternion, upperWorldQ: THREE.Quaternion, elbow: THREE.Vector3, aimPoint: THREE.Vector3,
  lineLocal: THREE.Vector3, hintLocal: THREE.Vector3, hintWorld: THREE.Vector3, lineOut?: THREE.Vector3,
): THREE.Quaternion {
  _d.subVectors(aimPoint, elbow);
  if (_d.lengthSq() < 1e-8) _d.set(0, 0, 1);
  _d.normalize();
  lineOut?.copy(_d);
  quatFromAxes(_qf, lineLocal, hintLocal, _d, hintWorld);
  return out.copy(_qi.copy(upperWorldQ).invert()).multiply(_qf);
}

/** World "top" for the gun at a bore direction and roll: what `aimForearm` needs as its hint to keep the cowl up. */
export function gunTopFor(out: THREE.Vector3, bore: THREE.Vector3, roll: number): THREE.Vector3 {
  out.copy(UP).addScaledVector(bore, -UP.dot(bore));
  if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
  out.normalize();
  if (roll !== 0) out.applyAxisAngle(bore, roll);
  return out;
}

// ---- The claw arm ------------------------------------------------------------------------------------------------

const _dir = new THREE.Vector3();
const _w = new THREE.Vector3();
const _n = new THREE.Vector3();
const _seg = new THREE.Vector3();
const _ul = new THREE.Vector3();
const _fl = new THREE.Vector3();

/**
 * Two-bone reach: puts the tip of the forearm's line at `target`, the elbow swung toward `pole`. Unlike the shared
 * `Limb` solver this takes bones whose lines are not along an axis (his arms hang 20 degrees out in the bind pose) and
 * a tip that is not a bone (the palm, the grip inside the claw).
 *
 * @param upperVec the elbow's rest offset from the shoulder, in the upper arm's space
 * @param foreVec  the tip's rest offset from the elbow, in the forearm's space
 * @param stretch  the most of the arm's full length it may reach to (under 1 keeps the elbow from locking)
 * @returns how far the target was beyond reach, in metres (0 when it was reached)
 */
export function solveReachArm(
  out: ArmSolve, chestQ: THREE.Quaternion, shoulder: THREE.Vector3, upperVec: THREE.Vector3, foreVec: THREE.Vector3,
  target: THREE.Vector3, pole: THREE.Vector3, stretch = 0.995,
): number {
  const l1 = upperVec.length(), l2 = foreVec.length();
  _dir.subVectors(target, shoulder);
  let d = _dir.length();
  if (d < 1e-6) {
    _dir.set(0, -1, 0);
    d = 1e-6;
  } else {
    _dir.divideScalar(d);
  }
  const max = (l1 + l2) * stretch, min = Math.abs(l1 - l2) * 1.02 + 1e-4;
  const over = Math.max(0, d - max);
  d = clampN(d, min, max);
  const cosA = clampN((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _w.copy(pole).addScaledVector(_dir, -pole.dot(_dir));
  if (_w.lengthSq() < 1e-8) _w.set(0, 0, -1).addScaledVector(_dir, _dir.z);
  _w.normalize();
  out.elbow.copy(shoulder).addScaledVector(_dir, l1 * cosA).addScaledVector(_w, l1 * sinA);
  // The plane the arm bends in. Both bones turn their own "hinge" axis (X, squared up to the bone's line) onto its normal.
  _n.crossVectors(_dir, _w);

  _seg.subVectors(out.elbow, shoulder);
  _ul.copy(upperVec);
  quatFromAxes(_qu, _ul, X_AXIS, _seg, _n);
  _seg.copy(shoulder).addScaledVector(_dir, d).sub(out.elbow);
  _fl.copy(foreVec);
  quatFromAxes(_qf, _fl, X_AXIS, _seg, _n);
  out.line.copy(_seg).normalize();
  out.upper.copy(_qi.copy(chestQ).invert()).multiply(_qu);
  out.fore.copy(_qi.copy(_qu).invert()).multiply(_qf);
  return over;
}

// ---- Curves ------------------------------------------------------------------------------------------------------

/**
 * How far the claw arm is thrust out during the mobile palm burst (1 = fully out, 0 = drawn back), from the time since
 * the last orb left (`phase` 0..1 over `palmShotAnimDuration`). 1 on the frame of the shot; it snaps back at once, then
 * drives out again in time for the next orb 0.19 s later.
 */
export function palmPunch(phase: number): number {
  if (phase <= 0 || phase >= 1) return 1;
  const back = phase < 0.27 ? smooth01(phase / 0.27) : 1 - smooth01((phase - 0.27) / 0.47);
  return 1 - clampN(back, 0, 1);
}

/** Elbow bend of the claw arm thrust fully out at a target (never locked dead straight), and drawn back between orbs. */
export const PALM_BEND_OUT = 0.14;
export const PALM_BEND_BACK = 0.82;

/** How far the tip of a two-bone arm is from its shoulder when the elbow is bent by `bend` radians (0 = straight). */
export function reachForBend(l1: number, l2: number, bend: number): number {
  return Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(bend));
}

/** Charged blast: 0 cradled .. 1 fully thrust out, from the phase of the release. Still moving as it reaches the stop. */
export function palmShove(phase: number): number {
  const k = clampN(phase / TIMING.palmShovePhase, 0, 1);
  return k * k * (1.5 - 0.5 * k);
}

const _t0 = new THREE.Vector3();
const _t1 = new THREE.Vector3();

function hermite(out: THREE.Vector3, p0: THREE.Vector3, m0: THREE.Vector3, p1: THREE.Vector3, m1: THREE.Vector3, s: number): THREE.Vector3 {
  const s2 = s * s, s3 = s2 * s;
  return out.set(0, 0, 0)
    .addScaledVector(p0, 2 * s3 - 3 * s2 + 1)
    .addScaledVector(m0, s3 - 2 * s2 + s)
    .addScaledVector(p1, -2 * s3 + 3 * s2)
    .addScaledVector(m1, s3 - s2);
}

/**
 * The throw, as where the claw's grip is relative to the shoulder, in the throw's own frame: x = along the throw
 * (level), y = up, z = to his left. Metres; his arm reaches 2.0 m.
 *   held:    hoisted in front of him
 *   cocked:  drawn back and up behind the left shoulder
 *   release: high and ahead, where the body leaves
 *   done:    down across his body at the end of the follow-through
 */
export const THROW = {
  held: new THREE.Vector3(1.05, 0.25, 0.1),
  cocked: new THREE.Vector3(-0.9, 0.8, 0.62),
  release: new THREE.Vector3(1.0, 1.28, 0.2),
  done: new THREE.Vector3(1.25, -0.4, -0.45),
  /** Speed scale of the path at the release point, in path units: how hard the arm is still going as it lets go. */
  releaseSpeed: 4.4,
} as const;

/**
 * Where the claw's grip is at `phase` 0..1 of `grab_hold`, in the throw frame. `elev` is the launch elevation in
 * radians: on the last frame the grip is at `THROW.release` and moving along (cos elev, sin elev, 0), the way the body
 * will go.
 */
export function throwGripDuringHold(out: THREE.Vector3, phase: number, elev: number): THREE.Vector3 {
  const p = clampN(phase, 0, 1);
  if (p < TIMING.throwDrawFrom) {
    return out.copy(THROW.held);
  }
  if (p < TIMING.throwWhipFrom) {
    // Draw back: out to the side and up on the way, never through his own head.
    const s = smooth01((p - TIMING.throwDrawFrom) / (TIMING.throwWhipFrom - TIMING.throwDrawFrom));
    _t0.set(-0.4, 1.9, 1.5);
    _t1.set(-1.3, -0.6, -0.3);
    return hermite(out, THROW.held, _t0, THROW.cocked, _t1, s);
  }
  // The whip: slow off the back, fastest at the release.
  const q = (p - TIMING.throwWhipFrom) / (1 - TIMING.throwWhipFrom);
  const s = q * q * (1.6 - 0.6 * q);
  _t0.set(0.5, 1.5, -0.1);
  _t1.set(Math.cos(elev), Math.sin(elev), 0).multiplyScalar(THROW.releaseSpeed);
  return hermite(out, THROW.cocked, _t0, THROW.release, _t1, s);
}

/** Where the grip is at `phase` 0..1 of `throw_release`: on from the release point along the launch line, then down across him. */
export function throwGripAfterRelease(out: THREE.Vector3, phase: number, elev: number): THREE.Vector3 {
  const p = clampN(phase, 0, 1);
  const s = 1 - (1 - p) * (1 - p);
  _t0.set(Math.cos(elev), Math.sin(elev), 0).multiplyScalar(THROW.releaseSpeed * 0.62);
  _t1.set(-0.3, -0.9, -0.4);
  return hermite(out, THROW.release, _t0, THROW.done, _t1, Math.min(1, s * 1.08));
}

/** How far the trunk is wound back (-1, left shoulder behind) or driven through (+1) at a point in the throw. */
export function throwCoil(action: 'grab_hold' | 'throw_release', phase: number): number {
  const p = clampN(phase, 0, 1);
  if (action === 'grab_hold') {
    if (p < TIMING.throwDrawFrom) return 0;
    if (p < TIMING.throwWhipFrom) return -smooth01((p - TIMING.throwDrawFrom) / (TIMING.throwWhipFrom - TIMING.throwDrawFrom));
    const q = (p - TIMING.throwWhipFrom) / (1 - TIMING.throwWhipFrom);
    return -1 + 1.45 * q * q;
  }
  // Through the release at +0.45 and on to +1, then back toward square.
  const drive = 0.45 + 0.55 * (1 - (1 - Math.min(1, p / 0.4)) ** 2);
  return drive * (1 - 0.7 * smooth01((p - 0.4) / 0.6));
}
