/** A man's arm taken over by a script (limpArm.ts): held, broken, let go, and pointed like a spear, on a bare skeleton. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import { LimpArm, LimpArmTuning } from './limpArm';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function body(scale = 1) {
  const rig = humanoidRig('dummy', { scale });
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(def.offset[0], def.offset[1], def.offset[2]);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.position.set(0, 1, 0);
  root.updateMatrixWorld(true);
  const arm = new LimpArm().take({ rig, bones }, 'L');
  const at = (i: number) => new THREE.Vector3().setFromMatrixPosition(bones[i]!.matrixWorld);
  /** The forearm's own direction as drawn: its bind direction through the bone's world matrix. */
  const foreDir = () => {
    const o = rig.bones[B.handL]!.offset;
    return v(o[0], o[1], o[2]).normalize().transformDirection(bones[B.foreArmL]!.matrixWorld);
  };
  /** Where the far end of the drawn upper arm is: its bind offset to the elbow through the bone's world matrix. */
  const upperEnd = () => {
    const o = rig.bones[B.foreArmL]!.offset;
    return v(o[0], o[1], o[2]).applyMatrix4(bones[B.upperArmL]!.matrixWorld);
  };
  return { rig, root, bones, arm, at, foreDir, upperEnd };
}

/** What an animator does each frame: writes the joints it owns. */
function animate(bones: THREE.Bone[]): void {
  bones[B.upperArmL]!.quaternion.setFromAxisAngle(v(1, 0, 0), -0.4);
  bones[B.foreArmL]!.quaternion.setFromAxisAngle(v(1, 0, 0), -0.9);
}

describe('a whole arm held by the wrist', () => {
  it('puts the wrist on the hold and the elbow by the two lengths, bent toward the pole', () => {
    const { arm, at } = body();
    arm.update(0);
    const hold = arm.shoulder.clone().add(v(0.05, -0.1, 0.38));
    arm.pole.set(0, -1, 0);
    arm.grip(hold);
    arm.update(1 / 60);
    expect(at(B.handL).distanceTo(hold)).toBeLessThan(1e-4);
    expect(at(B.foreArmL).distanceTo(arm.shoulder)).toBeCloseTo(arm.upperLength, 4);
    expect(at(B.foreArmL).distanceTo(hold)).toBeCloseTo(arm.foreLength, 4);
    // Below the line from shoulder to wrist: the pole is down.
    const mid = arm.shoulder.clone().lerp(hold, 0.5);
    expect(at(B.foreArmL).y).toBeLessThan(mid.y);
    expect(arm.stretch).toBeCloseTo(1, 2);
  });

  it('holds whatever the animator writes over it, every frame', () => {
    const { arm, at, bones } = body();
    arm.update(0);
    const hold = arm.shoulder.clone().add(v(0.1, 0.05, 0.4));
    for (let i = 0; i < 30; i++) {
      animate(bones);
      arm.grip(hold);
      arm.update(1 / 60);
    }
    expect(at(B.handL).distanceTo(hold)).toBeLessThan(1e-4);
  });

  it('is drawn straight, and no longer than a whole bone gives, when the hold is past its reach', () => {
    const { arm } = body();
    arm.update(0);
    arm.grip(arm.shoulder.clone().add(v(0, 0, 0.9)));
    arm.update(1 / 60);
    expect(arm.stretch).toBeLessThanOrEqual(1.06 + 1e-9);
  });
});

describe('a broken upper arm', () => {
  it('sags: the elbow drops under where the whole arm held it, the forearm keeps its length, the wrist stays held', () => {
    const { arm, at } = body();
    arm.update(0);
    const hold = arm.shoulder.clone().add(v(0.04, 0, 0.5));
    arm.pole.set(0, 0, 1);
    arm.grip(hold);
    arm.update(1 / 60);
    const whole = at(B.foreArmL).y;
    arm.breakShaft(v(0, -5, 0));
    let lowest = whole;
    for (let i = 0; i < 45; i++) {
      arm.grip(hold);
      arm.update(1 / 60);
      lowest = Math.min(lowest, at(B.foreArmL).y);
    }
    expect(lowest).toBeLessThan(whole - 0.04);
    expect(at(B.foreArmL).y).toBeLessThan(whole - 0.02);
    expect(at(B.handL).distanceTo(hold)).toBeLessThan(1e-4);
    expect(at(B.foreArmL).distanceTo(hold)).toBeCloseTo(arm.foreLength, 4);
  });

  it('stretches when it is hauled out, thinner as it goes, and the drawn bone reaches the elbow', () => {
    const { arm, at, upperEnd } = body();
    arm.update(0);
    arm.breakShaft();
    const hold = arm.shoulder.clone().add(v(0, -0.02, arm.foreLength + arm.upperLength * 1.3));
    for (let i = 0; i < 20; i++) {
      arm.grip(hold);
      arm.update(1 / 60);
    }
    expect(arm.stretch).toBeGreaterThan(1.2);
    expect(arm.stretch).toBeLessThanOrEqual(LimpArmTuning.stretchMax);
    expect(upperEnd().distanceTo(at(B.foreArmL))).toBeLessThan(1e-3);
    expect(at(B.handL).distanceTo(hold)).toBeLessThan(1e-4);
  });

  it('hangs and swings when nothing holds it: under the shoulder at rest, trailing a body that moves, clear of his trunk', () => {
    const { arm, at, root, bones } = body();
    arm.update(0);
    arm.breakShaft();
    arm.grip(null);
    for (let i = 0; i < 120; i++) arm.update(1 / 60);
    // At rest: the wrist well under the shoulder, both bones within their lengths.
    expect(at(B.handL).y).toBeLessThan(arm.shoulder.y - 0.8 * (arm.upperLength * LimpArmTuning.slackMin + arm.foreLength));
    expect(at(B.foreArmL).distanceTo(at(B.handL))).toBeCloseTo(arm.foreLength, 3);
    const d = at(B.foreArmL).distanceTo(arm.shoulder) / arm.upperLength;
    expect(d).toBeGreaterThanOrEqual(LimpArmTuning.slackMin - 1e-3);
    expect(d).toBeLessThanOrEqual(LimpArmTuning.slackMax + 1e-3);
    // His body is carried forward: the hand trails behind the shoulder.
    for (let i = 0; i < 6; i++) {
      root.position.z += 0.05;
      root.updateMatrixWorld(true);
      arm.update(1 / 60);
    }
    expect(at(B.handL).z).toBeLessThan(arm.shoulder.z - 0.05);
    // And never inside his trunk.
    const hips = at(B.hips), chest = at(B.chest);
    for (const p of [at(B.foreArmL), at(B.handL)]) {
      const ab = chest.clone().sub(hips);
      const t = Math.min(1, Math.max(0, p.clone().sub(hips).dot(ab) / ab.lengthSq()));
      expect(p.distanceTo(hips.clone().addScaledVector(ab, t))).toBeGreaterThanOrEqual(LimpArmTuning.trunk - 1e-3);
    }
    expect(bones[B.upperArmL]!.matrixAutoUpdate).toBe(false);
  });
});

describe('a cap on the stretch', () => {
  it('draws the upper arm no longer than the cap, says how long it was asked to be, and leaves the forearm where it was put', () => {
    const { arm, at, upperEnd } = body();
    arm.update(0);
    arm.breakShaft();
    arm.maxStretch = 1.15;
    const wrist = arm.shoulder.clone().add(v(0, 0.05, 0.75));
    const elbow = wrist.clone().add(v(0, 0, -arm.foreLength));
    arm.grip(wrist, elbow);
    arm.update(0);
    expect(arm.asked).toBeGreaterThan(1.4);
    expect(arm.stretch).toBeCloseTo(1.15, 6);
    expect(upperEnd().distanceTo(arm.shoulder)).toBeCloseTo(arm.upperLength * 1.15, 3);
    expect(at(B.foreArmL).distanceTo(elbow)).toBeLessThan(1e-4);
    expect(at(B.handL).distanceTo(wrist)).toBeLessThan(1e-4);
    // Taken again, the cap is the tuning's own.
    arm.take(arm.body!, 'L');
    expect(arm.maxStretch).toBe(LimpArmTuning.stretchMax);
  });
});

describe('a broken elbow', () => {
  it('is kept bent the wrong way: away from the back of the elbow by at least the angle asked', () => {
    const { arm, at } = body();
    arm.update(0);
    arm.breakShaft();
    arm.back.set(0, 1, 0);
    const hold = arm.shoulder.clone().add(v(0, 0, 0.5));
    arm.breakElbow(0.8, v(0, -6, 0));
    for (let i = 0; i < 30; i++) {
      arm.grip(hold);
      arm.update(1 / 60);
    }
    const e = at(B.foreArmL);
    // The elbow is under the line (the back of it faces up), by the forearm's length times the sine of the angle.
    expect(arm.shoulder.y - e.y).toBeGreaterThanOrEqual(arm.foreLength * Math.sin(0.8) - 1e-3);
    expect(e.distanceTo(hold)).toBeCloseTo(arm.foreLength, 4);
  });
});

describe('a spear', () => {
  it('lays the forearm exactly on the line given and reports the point past the elbow', () => {
    const { arm, at, foreDir } = body();
    arm.update(0);
    arm.breakShaft();
    const wrist = arm.shoulder.clone().add(v(-0.1, 0.1, 0.7));
    const dir = v(0.2, 0.15, -1).normalize();
    const elbow = wrist.clone().addScaledVector(dir, arm.foreLength);
    arm.grip(wrist, elbow);
    arm.update(1 / 60);
    expect(at(B.handL).distanceTo(wrist)).toBeLessThan(1e-4);
    expect(at(B.foreArmL).distanceTo(elbow)).toBeLessThan(1e-4);
    // The bone runs from the elbow to the wrist: against the line the spear points along.
    expect(foreDir().dot(dir)).toBeLessThan(-0.9999);
    const tip = arm.beyondElbow(0.13, new THREE.Vector3());
    expect(tip.distanceTo(elbow.clone().addScaledVector(dir, 0.13))).toBeLessThan(1e-6);
  });

  it('with a point to reach for, the upper arm goes there and the forearm stays where it was put', () => {
    const { arm, at, upperEnd } = body();
    arm.update(0);
    arm.breakShaft();
    const wrist = arm.shoulder.clone().add(v(-0.2, 0.3, 0.2));
    const elbow = wrist.clone().add(v(0, 0, -arm.foreLength));
    const via = arm.shoulder.clone().add(v(-0.18, 0.26, 0.12));
    arm.grip(wrist, elbow, via);
    arm.update(0);
    expect(at(B.foreArmL).distanceTo(elbow)).toBeLessThan(1e-4);
    expect(upperEnd().distanceTo(via)).toBeLessThan(1e-3);
  });
});

describe('giving it back', () => {
  it('settle leaves a pose of whole lengths in the bones own turns; release hands the bones back', () => {
    const { arm, at, bones } = body();
    arm.update(0);
    arm.breakShaft();
    const wrist = arm.shoulder.clone().add(v(0, 0.1, 0.8));
    arm.grip(wrist, wrist.clone().add(v(0, 0, -arm.foreLength)));
    arm.update(0);
    expect(arm.stretch).toBeGreaterThan(1.3);
    arm.settle();
    expect(bones[B.upperArmL]!.matrixAutoUpdate).toBe(true);
    expect(bones[B.foreArmL]!.matrixAutoUpdate).toBe(true);
    expect(at(B.foreArmL).distanceTo(arm.shoulder)).toBeCloseTo(arm.upperLength, 4);
    expect(at(B.handL).distanceTo(at(B.foreArmL))).toBeCloseTo(arm.foreLength, 4);
    arm.update(0);
    expect(bones[B.upperArmL]!.matrixAutoUpdate).toBe(false);
    arm.release();
    expect(arm.body).toBeNull();
    expect(bones[B.upperArmL]!.matrixAutoUpdate).toBe(true);
    expect(bones[B.foreArmL]!.matrixAutoUpdate).toBe(true);
  });

  it('settle with `hang` leaves the arm straight down at his side, whatever it was drawn as', () => {
    const { arm, at, bones } = body();
    arm.update(0);
    arm.breakShaft();
    const wrist = arm.shoulder.clone().add(v(-0.2, 0.3, 0.1));
    arm.grip(wrist, wrist.clone().add(v(0, 0, -arm.foreLength)));
    arm.update(0);
    arm.settle(true);
    expect(bones[B.upperArmL]!.matrixAutoUpdate).toBe(true);
    const s = arm.shoulder;
    expect(at(B.foreArmL).distanceTo(v(s.x, s.y - arm.upperLength, s.z))).toBeLessThan(1e-4);
    expect(at(B.handL).distanceTo(v(s.x, s.y - arm.upperLength - arm.foreLength, s.z))).toBeLessThan(1e-4);
  });

  it('takes the other side, and a body of another size, by its own bones', () => {
    const big = body(1.18);
    expect(big.arm.upperLength).toBeGreaterThan(body().arm.upperLength * 1.1);
    const { rig, bones } = body();
    const r = new LimpArm().take({ rig, bones }, 'R');
    r.update(0);
    const hold = r.shoulder.clone().add(v(-0.05, -0.1, 0.38));
    r.grip(hold);
    r.update(1 / 60);
    expect(new THREE.Vector3().setFromMatrixPosition(bones[B.handR]!.matrixWorld).distanceTo(hold)).toBeLessThan(1e-4);
  });
});
