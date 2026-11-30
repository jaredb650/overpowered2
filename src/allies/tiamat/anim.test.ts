/**
 * The pure maths behind TIAMAT's animation layers (`anim.ts`): the aim tracker, the arm solves, the blend weights and the
 * throw's path. The controller's side of the same rules ("a round leaves along the bore") is in `tiamat.test.ts`.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HumanoidAnimator } from '../../characters/animation/HumanoidAnimator';
import { archetypeById, rigFor } from '../../characters/archetypes';
import { HumanoidBone as H, type GoreRegion } from '../../characters/rig';
import { mulberry32 } from '../../core/math';
import {
  AIM, AimTracker, aimForearm, angleBetween, blendTimeFor, dirFromYawPitch, Fader, GUN_BORE_LOCAL, makeArmSolve, PALM_BEND_BACK,
  PALM_BEND_OUT, palmPunch, palmShove, pivotGoal, pivotWanted, quatFromAxes, reachForBend, solveGunArm, solveReachArm, THROW,
  throwCoil, throwGripAfterRelease, throwGripDuringHold, TIMING, trimTurnLean, TURN_LEAN, wrapPi,
} from './anim';

const DEG = Math.PI / 180;
const gunTracker = (): AimTracker => new AimTracker(AIM.gunOmega, AIM.gunZeta, AIM.gunRate, AIM.gunAccel);
const WIDE = [-10, 10, -1.5, 1.5] as const;

describe('TIAMAT aim tracker', () => {
  it('swings onto a new aim point at its rate limit, overshoots a little, and settles exactly', () => {
    const t = gunTracker();
    t.reset(0, 0);
    const want = 60 * DEG;
    let peak = 0, fastest = 0, arrivedAt = -1, settledAt = -1;
    for (let i = 0; i < 240; i++) {
      t.step(1 / 120, want, 0, 0, ...WIDE);
      peak = Math.max(peak, t.yaw);
      fastest = Math.max(fastest, Math.abs(t.yawVel));
      if (arrivedAt < 0 && t.yaw >= want) arrivedAt = i / 120;
      if (settledAt < 0 && i > 30 && Math.abs(t.yaw - want) < 0.2 * DEG && Math.abs(t.yawVel) < 0.05) settledAt = i / 120;
    }
    // A heavy mount: it cannot get there faster than its slew rate allows.
    expect(fastest).toBeLessThanOrEqual(AIM.gunRate + 1e-9);
    expect(arrivedAt).toBeGreaterThan(want / AIM.gunRate);
    expect(arrivedAt).toBeLessThan(0.75);
    // A little overshoot: seen, but well inside the few degrees at which the cannon holds fire.
    const overshoot = (peak - want) / DEG;
    expect(overshoot).toBeGreaterThan(0.3);
    expect(overshoot).toBeLessThan(AIM.fireGate / DEG);
    expect(settledAt).toBeGreaterThan(0);
    expect(settledAt).toBeLessThan(1.1);
    expect(Math.abs(t.yaw - want)).toBeLessThan(0.02 * DEG);
  });

  it('follows a steadily moving target without falling behind', () => {
    const t = gunTracker();
    t.reset(0, 0);
    const rate = 0.5;                            // rad/s: a man running across at 20 m
    let worst = 0;
    for (let i = 0; i < 360; i++) {
      const time = (i + 1) / 60;
      t.step(1 / 60, rate * time, 0.2 * Math.sin(time), 0, ...WIDE);
      if (time > 1) worst = Math.max(worst, Math.abs(rate * time - t.yaw), Math.abs(0.2 * Math.sin(time) - t.pitch));
    }
    expect(worst).toBeLessThan(0.6 * DEG);
  });

  it('gives the same motion at 30 and at 144 frames a second', () => {
    const run = (fps: number): number => {
      const t = gunTracker();
      t.reset(0.2, -0.3);
      // Half a second: mid-swing, still on the rate limit. (15 frames at 30, 72 at 144: the same instant.)
      for (let i = 0; i < fps / 2; i++) t.step(1 / fps, 1.6, 0.25, 0, ...WIDE);
      return t.yaw;
    };
    expect(Math.abs(run(30) - run(144))).toBeLessThan(1.2 * DEG);
  });

  it('stops dead at the ends of the reach and brings an aim point behind him to the nearer end', () => {
    const t = gunTracker();
    const body = 1.0;
    t.reset(body, 0);
    for (let i = 0; i < 300; i++) t.step(1 / 60, body + 2.9, 2.0, body, AIM.gunYawRight, AIM.gunYawLeft, AIM.gunPitchDown, AIM.gunPitchUp);
    expect(wrapPi(t.yaw - body)).toBeCloseTo(AIM.gunYawLeft, 5);
    expect(t.pitch).toBeCloseTo(AIM.gunPitchUp, 5);
    for (let i = 0; i < 300; i++) t.step(1 / 60, body - 2.9, -2.0, body, AIM.gunYawRight, AIM.gunYawLeft, AIM.gunPitchDown, AIM.gunPitchUp);
    expect(wrapPi(t.yaw - body)).toBeCloseTo(AIM.gunYawRight, 5);
    expect(t.pitch).toBeCloseTo(AIM.gunPitchDown, 5);
    // The body turning under it carries the limits with it.
    for (let i = 0; i < 60; i++) t.step(1 / 60, body - 2.9, 0, body + 0.5, AIM.gunYawRight, AIM.gunYawLeft, AIM.gunPitchDown, AIM.gunPitchUp);
    expect(wrapPi(t.yaw - (body + 0.5))).toBeGreaterThanOrEqual(AIM.gunYawRight - 1e-6);
  });

  it('decides when planted feet must turn, with a gap between starting and stopping', () => {
    expect(pivotWanted(0, false)).toBe(false);
    expect(pivotWanted(AIM.gunComfortLeft - 0.05, false)).toBe(false);
    expect(pivotWanted(AIM.gunComfortLeft + 0.05, false)).toBe(true);
    expect(pivotWanted(AIM.gunComfortRight - 0.05, false)).toBe(true);
    // Once turning he keeps on until the target is well inside the arc, so he does not stop and start at its edge.
    expect(pivotWanted(AIM.gunComfortLeft - 0.05, true)).toBe(true);
    expect(pivotWanted((AIM.gunSettleLeft + AIM.gunSettleRight) / 2, true)).toBe(false);
    expect(Math.sign(pivotGoal(1.2))).toBe(1);
    expect(Math.sign(pivotGoal(-1.4))).toBe(-1);
    // The arc he is content with lies inside what trunk and arm can reach.
    expect(AIM.gunComfortLeft).toBeLessThan(AIM.gunYawLeft);
    expect(AIM.gunComfortRight).toBeGreaterThan(AIM.gunYawRight);
  });
});

describe('TIAMAT arm solves', () => {
  const rnd = mulberry32(7);
  const r = (lo: number, hi: number): number => lo + rnd() * (hi - lo);
  const armVecR = new THREE.Vector3(-0.1 * 1.12, -0.28 * 1.12, 0).multiplyScalar(1.94);
  const upperL = new THREE.Vector3(0.1 * 1.12, -0.28 * 1.12, 0).multiplyScalar(1.94);
  const foreL = new THREE.Vector3(0.374, -1.167, 0.082);

  it('carries one pair of axes onto another', () => {
    const q = new THREE.Quaternion();
    for (let i = 0; i < 50; i++) {
      const a = new THREE.Vector3(r(-1, 1), r(-1, 1), r(-1, 1)), b = new THREE.Vector3(r(-1, 1), r(-1, 1), r(-1, 1));
      const A = new THREE.Vector3(r(-1, 1), r(-1, 1), r(-1, 1)), B = new THREE.Vector3(r(-1, 1), r(-1, 1), r(-1, 1));
      quatFromAxes(q, a, b, A, B);
      expect(angleBetween(a.clone().applyQuaternion(q), A)).toBeLessThan(1e-6);
      // The hint ends up in the half-plane of the wanted hint.
      const hint = b.clone().applyQuaternion(q);
      const An = A.clone().normalize();
      const want = B.clone().addScaledVector(An, -B.dot(An));
      const got = hint.clone().addScaledVector(An, -hint.dot(An));
      if (want.length() > 0.05 && got.length() > 0.05) expect(angleBetween(want, got)).toBeLessThan(1e-5);
    }
  });

  it('lays the cannon bore exactly through the aim point, whatever the chest is doing', () => {
    const out = makeArmSolve();
    for (let i = 0; i < 300; i++) {
      const chest = new THREE.Quaternion().setFromEuler(new THREE.Euler(r(-0.5, 0.5), r(-3.1, 3.1), r(-0.3, 0.3), 'YXZ'));
      const shoulder = new THREE.Vector3(r(-5, 5), r(2, 3.2), r(-5, 5));
      const dir = dirFromYawPitch(new THREE.Vector3(), r(-3.1, 3.1), r(-0.7, 1.1));
      const aim = shoulder.clone().addScaledVector(dir, r(6, 140));
      const bend = r(0.3, 1.1), roll = r(-0.3, 0.3);
      solveGunArm(out, chest, shoulder, armVecR, aim, bend, roll);

      // Rebuild the arm the way the skeleton will: chest, then upper arm, then forearm.
      const upperWorld = chest.clone().multiply(out.upper);
      const foreWorld = upperWorld.clone().multiply(out.fore);
      const elbow = armVecR.clone().applyQuaternion(upperWorld).add(shoulder);
      const bore = GUN_BORE_LOCAL.clone().applyQuaternion(foreWorld);
      expect(elbow.distanceTo(out.elbow)).toBeLessThan(1e-6);
      expect(angleBetween(bore, aim.clone().sub(elbow))).toBeLessThan(1e-5);
      expect(angleBetween(bore, out.line)).toBeLessThan(1e-6);
      // The elbow is all but the hinge asked for: the forearm sits `bend` off the upper arm, about its own X.
      const hinge = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -bend);
      expect(out.fore.angleTo(hinge)).toBeLessThan(0.02);
    }
  });

  it('puts the claw on a point within reach, and says by how much it falls short beyond it', () => {
    const out = makeArmSolve();
    const reach = upperL.length() + foreL.length();
    for (let i = 0; i < 200; i++) {
      const chest = new THREE.Quaternion().setFromEuler(new THREE.Euler(r(-0.4, 0.4), r(-3.1, 3.1), r(-0.3, 0.3), 'YXZ'));
      const shoulder = new THREE.Vector3(r(-3, 3), 2.8, r(-3, 3));
      const dir = dirFromYawPitch(new THREE.Vector3(), r(-3.1, 3.1), r(-1.2, 1.2));
      const dist = r(0.75, 0.97) * reach;
      const target = shoulder.clone().addScaledVector(dir, dist);
      const pole = new THREE.Vector3(r(-1, 1), r(-1, 0), r(-1, 1));
      const over = solveReachArm(out, chest, shoulder, upperL, foreL, target, pole);
      const upperWorld = chest.clone().multiply(out.upper);
      const foreWorld = upperWorld.clone().multiply(out.fore);
      const elbow = upperL.clone().applyQuaternion(upperWorld).add(shoulder);
      const tip = foreL.clone().applyQuaternion(foreWorld).add(elbow);
      expect(over).toBe(0);
      expect(tip.distanceTo(target)).toBeLessThan(1e-5);
      expect(elbow.distanceTo(out.elbow)).toBeLessThan(1e-6);
    }
    const far = new THREE.Vector3(0, 2.8, 0).add(new THREE.Vector3(0, 0, reach + 3));
    const over = solveReachArm(out, new THREE.Quaternion(), new THREE.Vector3(0, 2.8, 0), upperL, foreL, far, new THREE.Vector3(0, -1, 0));
    expect(over).toBeGreaterThan(2.9);
  });

  it('lays the forearm line through the aim point from a placed elbow', () => {
    const line = foreL.clone().normalize();
    const q = new THREE.Quaternion();
    for (let i = 0; i < 100; i++) {
      const upperWorld = new THREE.Quaternion().setFromEuler(new THREE.Euler(r(-2, 2), r(-3, 3), r(-1, 1)));
      const elbow = new THREE.Vector3(r(-2, 2), r(1, 3), r(-2, 2));
      const aim = new THREE.Vector3(r(-60, 60), r(0, 12), r(-60, 60));
      aimForearm(q, upperWorld, elbow, aim, line, new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0));
      const got = line.clone().applyQuaternion(upperWorld.clone().multiply(q));
      expect(angleBetween(got, aim.clone().sub(elbow))).toBeLessThan(1e-5);
    }
  });

  it('measures reach from elbow bend: straight is the sum, and a thrust-out arm is all but straight', () => {
    expect(reachForBend(0.65, 1.23, 0)).toBeCloseTo(1.88, 6);
    expect(reachForBend(0.65, 1.23, PALM_BEND_OUT)).toBeGreaterThan(1.88 * 0.995);
    expect(reachForBend(0.65, 1.23, PALM_BEND_BACK)).toBeLessThan(1.88 * 0.94);
  });
});

describe('TIAMAT action timing and curves', () => {
  it('fades a layer in and out in the time asked, at any frame rate', () => {
    for (const fps of [30, 60, 144]) {
      const f = new Fader();
      let t = 0;
      while (f.value < 1 && t < 2) { f.step(1 / fps, true, 0.3, 0.5); t += 1 / fps; }
      expect(t).toBeGreaterThan(0.28);
      expect(t).toBeLessThan(0.3 + 1.5 / fps);
      expect(f.eased).toBe(1);
      t = 0;
      while (f.value > 0 && t < 2) { f.step(1 / fps, false, 0.3, 0.5); t += 1 / fps; }
      expect(t).toBeGreaterThan(0.48);
      expect(t).toBeLessThan(0.5 + 1.5 / fps);
    }
    // Eased: no jump at either end.
    const f = new Fader();
    f.step(1 / 60, true, 0.3, 0.3);
    expect(f.eased).toBeLessThan(0.02);
  });

  it('gives every change of action a blend time, quick into a blow and slower out of the cannon', () => {
    const actions = ['idle', 'windup', 'sweep', 'grab_hold', 'throw_release', 'roar', 'vulcan_windup', 'vulcan_fire', 'howitzer_aim',
      'palm_charge', 'leap_windup', 'leap_air', 'leap_slam', 'taunt_flex'];
    for (const to of actions) {
      for (const from of actions) {
        const time = blendTimeFor(to, from);
        expect(time).toBeGreaterThanOrEqual(0.08);
        expect(time).toBeLessThanOrEqual(0.4);
      }
    }
    expect(blendTimeFor('sweep', 'windup')).toBeLessThan(blendTimeFor('idle', 'vulcan_fire'));
  });

  it('has the claw arm fully out on the frame of each orb, and back between them', () => {
    expect(palmPunch(0)).toBe(1);
    expect(palmPunch(1)).toBe(1);
    // The next orb leaves 0.19 s after the last, 0.79 of the way through the punch: the arm is back out by then.
    expect(palmPunch(0.79)).toBe(1);
    let low = 1;
    for (let p = 0; p <= 1; p += 0.01) low = Math.min(low, palmPunch(p));
    expect(low).toBeLessThan(0.05);
  });

  it('drives the charged blast out to full extension exactly at its release, never backwards', () => {
    expect(palmShove(0)).toBe(0);
    expect(palmShove(TIMING.palmShovePhase)).toBeCloseTo(1, 9);
    expect(palmShove(1)).toBe(1);
    let last = 0;
    for (let p = 0; p <= TIMING.palmShovePhase; p += TIMING.palmShovePhase / 50) {
      expect(palmShove(p)).toBeGreaterThanOrEqual(last - 1e-12);
      last = palmShove(p);
    }
    // Still moving as it arrives: a shove, not a reach.
    expect(1 - palmShove(TIMING.palmShovePhase * 0.9)).toBeGreaterThan(0.08);
  });

  it('whips the claw through the release point along the launch direction, and on along it after', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const elev of [0.05, 0.13, 0.3]) {
      const launch = new THREE.Vector3(Math.cos(elev), Math.sin(elev), 0);
      // At the end of the hold the claw is at the release point, moving the way the body will go.
      throwGripDuringHold(a, 1, elev);
      expect(a.distanceTo(THROW.release)).toBeLessThan(1e-9);
      throwGripDuringHold(b, 1 - 1e-4, elev);
      expect(angleBetween(c.subVectors(a, b), launch)).toBeLessThan(0.2 * DEG);
      // One 60 Hz frame before the release it is already within a few degrees of that line.
      throwGripDuringHold(b, 1 - (1 / 60) / 0.58, elev);
      expect(angleBetween(c.subVectors(a, b), launch)).toBeLessThan(4 * DEG);
      // The follow-through starts where the hold ended and carries on the same way.
      throwGripAfterRelease(b, 0, elev);
      expect(b.distanceTo(THROW.release)).toBeLessThan(1e-9);
      throwGripAfterRelease(c, 1e-4, elev);
      expect(angleBetween(c.sub(b), launch)).toBeLessThan(0.5 * DEG);
    }
    // No jump where the hoist becomes the draw back, or the draw back becomes the whip.
    for (const p of [TIMING.throwDrawFrom, TIMING.throwWhipFrom]) {
      throwGripDuringHold(a, p - 1e-6, 0.13);
      throwGripDuringHold(b, p + 1e-6, 0.13);
      expect(a.distanceTo(b)).toBeLessThan(1e-4);
    }
    // The arm can reach every point of it: its reach to the grip is 2.0 m.
    for (let p = 0; p <= 1; p += 0.02) {
      expect(throwGripDuringHold(a, p, 0.13).length()).toBeLessThan(1.95);
      expect(throwGripAfterRelease(a, p, 0.13).length()).toBeLessThan(1.95);
    }
    // The whip is the fast part: it covers more ground than the whole draw back, in under half the time.
    throwGripDuringHold(a, TIMING.throwWhipFrom, 0.13);
    expect(a.distanceTo(THROW.release)).toBeGreaterThan(1.5);
  });

  it('winds the trunk back before the throw and drives it through', () => {
    expect(throwCoil('grab_hold', 0)).toBe(0);
    expect(throwCoil('grab_hold', TIMING.throwWhipFrom)).toBeCloseTo(-1, 6);
    expect(throwCoil('grab_hold', 1)).toBeGreaterThan(0.3);
    // No jump across the release.
    expect(throwCoil('throw_release', 0)).toBeCloseTo(throwCoil('grab_hold', 1), 6);
    expect(throwCoil('throw_release', 0.4)).toBeGreaterThan(0.9);
    expect(throwCoil('throw_release', 1)).toBeLessThan(0.4);
  });
});

describe('TIAMAT leaning into a turn', () => {
  /**
   * His skeleton on the real walk animator, set up as `model.ts` sets it up (a treadmill, and a root that carries his
   * heading), run at his charge speed while turning `turnRate` rad/s. Returns how far the chest is tipped sideways off
   * the hips, averaged over whole strides so the rock of each step cancels: as the animator posed it, and after the trim.
   */
  function runTurning(turnRate: number, speed = 10.2) {
    const def = archetypeById('tiamat');
    const rig = rigFor(def);
    const root = new THREE.Group();
    const bones = rig.bones.map(b => {
      const bone = new THREE.Bone();
      bone.position.set(b.offset[0], b.offset[1], b.offset[2]);
      return bone;
    });
    rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
    const anim = new HumanoidAnimator(bones, rig, def, root, new Set<GoreRegion>(), () => false);
    anim.treadmill = true;
    const spine = bones[H.spine]!.quaternion, chest = bones[H.chest]!.quaternion;
    const q = new THREE.Quaternion(), up = new THREE.Vector3();
    /** Sideways tip of the chest off the hips, radians: positive toward his left (+X). */
    const tip = (): number => {
      up.set(0, 1, 0).applyQuaternion(q.copy(spine).multiply(chest));
      return Math.atan2(up.x, up.y);
    };
    const dt = 1 / 60;
    let raw = 0, trimmed = 0, n = 0, side = 0, peak = 0;
    for (let i = 0; i < 360; i++) {
      root.rotation.y += turnRate * dt;
      anim.setLocomotion({ speed, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
      anim.update(dt, 0);
      side = (anim as unknown as { leanSide: number }).leanSide;
      const before = tip();
      trimTurnLean(side, spine, chest);
      if (i >= 120) { raw += before; trimmed += tip(); n++; peak = Math.max(peak, Math.abs(tip())); }
    }
    return { raw: raw / n, trimmed: trimmed / n, side, peak };
  }

  it('reads the lean the walk animator really applies, in the shares TURN_LEAN gives the spine and the chest', () => {
    const turn = runTurning(2);
    // The animator still keeps its lean where the model reads it, and a hard turn at a run still fills it.
    expect(typeof turn.side).toBe('number');
    expect(Math.abs(turn.side)).toBeGreaterThan(0.3);
    // As posed, the spine and the chest carry what `TURN_LEAN` says they do (11 degrees between them)...
    expect(Math.abs(turn.raw)).toBeGreaterThan(Math.abs(turn.side) * (TURN_LEAN.spine + TURN_LEAN.chest) - 2 * DEG);
    expect(Math.abs(turn.raw)).toBeLessThan(Math.abs(turn.side) * (TURN_LEAN.spine + TURN_LEAN.chest) + 2 * DEG);
    // ...and it leans the trunk the same way round as the hips, so taking it out cannot tip him outward.
    expect(Math.sign(turn.raw)).toBe(-Math.sign(turn.side));
  });

  it('keeps the trunk square on the hips through a hard turn at a run, either way round', () => {
    const straight = runTurning(0);
    for (const rate of [2, -2, 6]) {
      const turn = runTurning(rate);
      // Averaged over his strides the trunk sits where it does running straight, to within a degree...
      expect(Math.abs(turn.trimmed - straight.trimmed)).toBeLessThan(1 * DEG);
      // ...and at no moment is it tipped further off the hips than a straight run's own rock, plus a degree.
      expect(turn.peak).toBeLessThan(straight.peak + 1 * DEG);
    }
    // Running straight there is nothing to take out.
    expect(Math.abs(straight.side)).toBeLessThan(0.01);
    expect(straight.raw).toBeCloseTo(straight.trimmed, 6);
  });
});
