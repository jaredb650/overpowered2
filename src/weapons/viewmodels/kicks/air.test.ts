/**
 * Air kick family tests (`src/weapons/viewmodels/kicks/air.ts`):
 *  - every cue sound ID exists in the audio catalog
 *  - every numeric cue time falls within the move's duration
 *  - tornadoL and tornadoR are exact X-mirrors to < 1 mm across hit & miss runs, plus mirrored cues
 *  - no cue rolls or turns the gun (dip stays in [0, 1])
 *  - move-specific guarantees: flyingSideKick full reach (~1.55 m at impactAt), boostKick rock-solid flight, springOff dip
 */
import { HELD_OUT } from './drive';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lookup } from '../../../audio/catalog';
import { FLYING_KNEE, KICK_CONTACT, reachOf, timesOf } from '../../melee/kickData';
import { DEFS, DONE, KNEE_TIMES, SIDE_TIMES, airFootReach, type AirMove } from './air';
import { DEFS as GROUND_DEFS, GROUND_SIDE_TIMES } from './ground';
import { PIC_X, PIC_Y, RATE, inPicture, lawFailures, measure } from './metrics';
import { hipOf, kneeOf } from './solve';
import type { KickFrame, KickOut, LegPose } from './types';

const AIR_MOVES: readonly AirMove[] = [
  'diveKick',
  'flyingSideKick',
  'flyingKnee',
  'tornadoL',
  'tornadoR',
  'boostKick',
  'springOff',
];

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(),
  ankle: new THREE.Vector3(),
  pole: new THREE.Vector3(0, 1, 0),
  toe: new THREE.Vector3(0, 0, -1),
  visible: false,
});

const newOut = (): KickOut => ({ L: newPose(), R: newPose(), dip: 0 });

const RAD2DEG = 180 / Math.PI;

/** Screen coordinates (across %, down %) in the 1440x900 16:10 weapon camera picture. */
function screenSpot(p: THREE.Vector3): { across: number; down: number } {
  const d = -p.z;
  return {
    across: 50 + (50 * p.x) / (PIC_X * d),
    down: 50 - (50 * p.y) / (PIC_Y * d),
  };
}

/** Outward tilt (degrees, positive to the right) of the shin from the thigh's upright plane. */
function shinOutwardTiltDeg(hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): number {
  const thigh = knee.clone().sub(hip).normalize();
  const shin = ankle.clone().sub(knee).normalize();
  const rightNormal = new THREE.Vector3().crossVectors(thigh, new THREE.Vector3(0, 1, 0)).normalize();
  return Math.asin(Math.max(-1, Math.min(1, shin.dot(rightNormal)))) * RAD2DEG;
}

describe('air kick family', () => {
  it('holds all air moves, including the double-leg dive, to the motion checks', () => {
    expect(new Set(DONE)).toEqual(new Set(AIR_MOVES));
  });

  it('uses only valid catalog sound IDs and in-range cue times', () => {
    for (const move of AIR_MOVES) {
      const def = DEFS[move];
      const dur = timesOf(move).duration;
      for (const cue of def.cues) {
        if (cue.sound) {
          expect(lookup(cue.sound[0]), `${move} cue sound '${cue.sound[0]}'`).toBeDefined();
        }
        if (typeof cue.at === 'number') {
          expect(cue.at, `${move} cue time >= 0`).toBeGreaterThanOrEqual(0);
          expect(cue.at, `${move} cue time <= duration`).toBeLessThanOrEqual(dur);
        }
        // Only camera/fov/shake/sound cues exist (a `camTurn` turns the view, eased); no cue ever rolls or turns the gun.
        for (const key of Object.keys(cue)) {
          expect(['at', 'afterHit', 'sound', 'cam', 'camY', 'camTurn', 'camJitter', 'fov', 'shake']).toContain(key);
        }
      }
    }
  });

  it('keeps gun dip inside [0, 1] across both hit and miss runs', () => {
    const out = newOut();
    const f: KickFrame = { t: 0, u: 0, duration: 1, hitT: -1, time: 0, variant: 0, aim: 0 };
    for (const move of AIR_MOVES) {
      const T = timesOf(move);
      f.duration = T.duration;
      for (const hit of [false, true]) {
        for (let i = 0; i <= 120; i++) {
          const t = (T.duration * i) / 120;
          f.t = t;
          f.u = t / T.duration;
          f.time = t;
          f.hitT = hit && t >= T.impactAt ? t - T.impactAt : -1;
          DEFS[move].anim(f, out);
          expect(out.dip, `${move} dip at t=${t}`).toBeGreaterThanOrEqual(0);
          expect(out.dip, `${move} dip at t=${t}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('mirrors tornadoL and tornadoR to within 1 mm across hit and miss runs', () => {
    const T = timesOf('tornadoL');
    expect(timesOf('tornadoR')).toEqual(T);
    const outL = newOut();
    const outR = newOut();
    const hL = new THREE.Vector3();
    const hR = new THREE.Vector3();
    const kL = new THREE.Vector3();
    const kR = new THREE.Vector3();
    const f: KickFrame = { t: 0, u: 0, duration: T.duration, hitT: -1, time: 0, variant: 0, aim: 0 };

    const checkVecMirror = (a: THREE.Vector3, b: THREE.Vector3, label: string): void => {
      expect(Math.abs(a.x + b.x), `${label} X mirror`).toBeLessThan(0.001);
      expect(Math.abs(a.y - b.y), `${label} Y match`).toBeLessThan(0.001);
      expect(Math.abs(a.z - b.z), `${label} Z match`).toBeLessThan(0.001);
    };

    for (const hit of [false, true]) {
      for (let i = 0; i <= 120; i++) {
        const t = (T.duration * i) / 120;
        f.t = t;
        f.u = t / T.duration;
        f.time = t;
        f.hitT = hit && t >= T.impactAt ? t - T.impactAt : -1;
        DEFS.tornadoL.anim(f, outL);
        DEFS.tornadoR.anim(f, outR);

        expect(Math.abs(outL.dip - outR.dip)).toBeLessThan(1e-6);
        // tornadoL.R mirrors tornadoR.L, and tornadoL.L mirrors tornadoR.R.
        for (const [pA, pB, tag] of [
          [outL.R, outR.L, 'strike'],
          [outL.L, outR.R, 'other'],
        ] as const) {
          expect(pA.visible, `${tag} vis at t=${t}`).toBe(pB.visible);
          if (!pA.visible) continue;
          hipOf(pA.hip, pA.ankle, hL);
          hipOf(pB.hip, pB.ankle, hR);
          kneeOf(pA.hip, pA.ankle, pA.pole, kL);
          kneeOf(pB.hip, pB.ankle, pB.pole, kR);
          checkVecMirror(hL, hR, `${tag} hip t=${t}`);
          checkVecMirror(kL, kR, `${tag} knee t=${t}`);
          checkVecMirror(pA.ankle, pB.ankle, `${tag} ankle t=${t}`);
          checkVecMirror(pA.toe, pB.toe, `${tag} toe t=${t}`);
        }
      }
    }

    // Cues mirror yaw and roll, keep pitch and timing identical.
    const cL = DEFS.tornadoL.cues;
    const cR = DEFS.tornadoR.cues;
    expect(cL.length).toBe(cR.length);
    for (let i = 0; i < cL.length; i++) {
      expect(cL[i]!.at).toBe(cR[i]!.at);
      if (cL[i]!.cam && cR[i]!.cam) {
        expect(cL[i]!.cam![0]).toBeCloseTo(cR[i]!.cam![0], 6);
        expect(cL[i]!.cam![1]).toBeCloseTo(-cR[i]!.cam![1], 6);
        expect(cL[i]!.cam![2]).toBeCloseTo(-cR[i]!.cam![2], 6);
      }
    }
  });

  it('extends flyingSideKick to ~1.55 m from the hip point by impactAt', () => {
    const T = timesOf('flyingSideKick');
    const out = newOut();
    DEFS.flyingSideKick.anim(
      { t: T.impactAt, u: T.impactAt / T.duration, duration: T.duration, hitT: -1, time: T.impactAt, variant: 0, aim: 0 },
      out,
    );
    const hipY = -KICK_CONTACT.hipDrop;
    const footReach = Math.hypot(out.R.ankle.x, out.R.ankle.y - hipY, out.R.ankle.z) + 0.115;
    expect(footReach).toBeGreaterThanOrEqual(1.50);
    expect(footReach).toBeLessThanOrEqual(1.60);
    expect(airFootReach('flyingSideKick')).toBeCloseTo(footReach, 2);
  });

  it('holds boostKick rock-solid in flight with zero leg shudder', () => {
    const T = timesOf('boostKick');
    const out = newOut();
    const ref = new THREE.Vector3();
    for (let i = 0; i <= 20; i++) {
      const t = T.impactAt + 0.05 + ((T.liveEnd - T.impactAt - 0.07) * i) / 20;
      DEFS.boostKick.anim(
        { t, u: t / T.duration, duration: T.duration, hitT: -1, time: t, variant: 0, aim: 0 },
        out,
      );
      if (i === 0) ref.copy(out.R.ankle);
      else expect(out.R.ankle.distanceTo(ref)).toBeLessThan(0.001);
    }
  });

  it('keeps springOff dip <= 0.35, returns dip to 0 by 0.12 s, and hides legs by 0.10 s', () => {
    const T = timesOf('springOff');
    const out = newOut();
    let maxDip = 0;
    for (let i = 0; i <= 100; i++) {
      const t = (T.duration * i) / 100;
      DEFS.springOff.anim({ t, u: t / T.duration, duration: T.duration, hitT: -1, time: t, variant: 0, aim: 0 }, out);
      maxDip = Math.max(maxDip, out.dip);
      if (t >= 0.10) {
        expect(out.L.visible).toBe(false);
        expect(out.R.visible).toBe(false);
      }
      if (t >= 0.12) {
        expect(out.dip).toBe(0);
      }
    }
    expect(maxDip).toBeLessThanOrEqual(0.35 + 1e-6);
  });
});

describe('flyingKnee switch-knee pose sheet checks (docs/proposals/flying-knee-sheet.md §5, slowed 2026-12-06)', () => {
  const T = timesOf('flyingKnee');
  const K = KNEE_TIMES;

  interface KneeSample {
    t: number;
    dip: number;
    visL: boolean;
    visR: boolean;
    hipL: THREE.Vector3;
    kneeL: THREE.Vector3;
    ankleL: THREE.Vector3;
    hipR: THREE.Vector3;
    kneeR: THREE.Vector3;
    ankleR: THREE.Vector3;
  }

  const out = newOut();
  const f: KickFrame = { t: 0, u: 0, duration: T.duration, hitT: -1, time: 0, variant: 0, aim: 0 };
  function sampleAt(t: number, hitAt: number | null): KneeSample {
    f.t = t;
    f.u = t / T.duration;
    f.time = t;
    f.hitT = hitAt !== null && t >= hitAt ? t - hitAt : -1;
    DEFS.flyingKnee.anim(f, out);
    return {
      t,
      dip: out.dip,
      visL: out.L.visible,
      visR: out.R.visible,
      hipL: hipOf(out.L.hip, out.L.ankle, new THREE.Vector3()),
      kneeL: kneeOf(out.L.hip, out.L.ankle, out.L.pole, new THREE.Vector3()),
      ankleL: out.L.ankle.clone(),
      hipR: hipOf(out.R.hip, out.R.ankle, new THREE.Vector3()),
      kneeR: kneeOf(out.R.hip, out.R.ankle, out.R.pole, new THREE.Vector3()),
      ankleR: out.R.ankle.clone(),
    };
  }

  function sampleRun(hitAt: number | null): KneeSample[] {
    const n = Math.round(T.duration * RATE) + 1;
    const samples: KneeSample[] = [];
    for (let i = 0; i < n; i++) samples.push(sampleAt(Math.min(T.duration, i / RATE), hitAt));
    return samples;
  }

  const hitSamples = sampleRun(T.impactAt);
  const missSamples = sampleRun(null);
  const downL = (s: KneeSample): number => (s.visL && s.kneeL.z < 0 ? screenSpot(s.kneeL).down : Infinity);
  const downR = (s: KneeSample): number => (s.visR && s.kneeR.z < 0 ? screenSpot(s.kneeR).down : Infinity);

  it('keeps the gameplay times in step (the slowed knee made 25 % faster): hit at 304 ms, live to 448, hold to 416, 560 ms long', () => {
    expect(T.duration).toBeCloseTo(0.56, 6);
    expect(T.chamberEnd).toBeCloseTo(0.192, 6);
    expect(T.impactAt).toBeCloseTo(0.304, 6);
    expect(T.liveEnd).toBeCloseTo(0.448, 6);
    expect(FLYING_KNEE.holdEnd).toBeCloseTo(0.416, 6);
    // Every one of the slowed knee's times divided by 1.25.
    for (const [now, slowed] of [[T.duration, 0.70], [T.chamberEnd, 0.24], [T.impactAt, 0.38], [T.liveEnd, 0.56],
      [FLYING_KNEE.holdEnd, 0.52], [K.leftPeak, 0.18], [K.floatLead, 0.03], [K.floatEnd, 0.27], [K.leftGone, 0.42],
      [K.carryEnd, 0.50], [K.loadTime, 0.034], [K.lateHold, 0.06], [K.dropEnd, 0.695], [K.dipBackAfter, 0.07]] as const) {
      expect(now).toBeCloseTo(slowed / 1.25, 6);
    }
  });

  it('check 1: right knee peaks >= 12% of screen height above left knee peak', () => {
    let minDownL = Infinity;
    let minDownR = Infinity;
    for (const s of hitSamples) {
      minDownL = Math.min(minDownL, downL(s));
      minDownR = Math.min(minDownR, downR(s));
    }
    expect(minDownL - minDownR).toBeGreaterThanOrEqual(12);
  });

  it('check 2: left knee rises from below the picture to about (35%, 80%) by 144 ms, then floats up 1 to 3% to 192 ms', () => {
    expect(downL(sampleAt(0, null))).toBeGreaterThan(100);
    const peak = sampleAt(K.leftPeak, null);
    const spot = screenSpot(peak.kneeL);
    expect(Math.abs(spot.across - 35)).toBeLessThanOrEqual(3);
    expect(Math.abs(spot.down - 80)).toBeLessThanOrEqual(3);
    const float = downL(peak) - downL(sampleAt(T.chamberEnd, null));
    expect(float).toBeGreaterThanOrEqual(1);
    expect(float).toBeLessThanOrEqual(3);
    // Its highest point is the float's end, at the switch.
    let best = { t: 0, down: Infinity };
    for (const s of hitSamples) if (downL(s) < best.down) best = { t: s.t, down: downL(s) };
    expect(best.t).toBeGreaterThanOrEqual(K.leftPeak);
    expect(best.t).toBeLessThanOrEqual(T.chamberEnd + 0.02);
  });

  it('check 3: the switch (192..304 ms) is one motion: left leg out of the bottom, right knee seen rising for 48 ms or more, fastest at the end', () => {
    // The left knee goes down from the switch and is out of the picture by 336 ms.
    for (const s of missSamples) {
      if (s.t >= K.leftGone) expect(downL(s), `left knee at t=${s.t}`).toBeGreaterThan(100);
    }
    const leftOut = missSamples.find((s) => s.t > T.chamberEnd && downL(s) > 100)!;
    expect(leftOut.t).toBeLessThanOrEqual(K.leftGone);
    // The right knee comes into the picture at least 48 ms before the hit and rises every step to it.
    const rightIn = missSamples.find((s) => s.t > T.chamberEnd && downR(s) < 100)!;
    expect(T.impactAt - rightIn.t).toBeGreaterThanOrEqual(0.048);
    const drive = missSamples.filter((s) => s.t >= rightIn.t && s.t <= T.impactAt);
    for (let i = 1; i < drive.length; i++) expect(downR(drive[i]!)).toBeLessThan(downR(drive[i - 1]!));
    // Its last 48 ms are the fastest: screen speed over them beats the 48 ms before, and rises step on step.
    const at = (t: number): number => downR(sampleAt(t, null));
    const late = at(T.impactAt - 0.048) - at(T.impactAt);
    const early = at(T.impactAt - 0.096) - at(T.impactAt - 0.048);
    expect(late).toBeGreaterThan(early * 1.5);
    for (let i = 2; i < drive.length; i++) {
      const a = downR(drive[i - 2]!) - downR(drive[i - 1]!);
      const b = downR(drive[i - 1]!) - downR(drive[i]!);
      expect(b, `right knee speeds up at t=${drive[i]!.t}`).toBeGreaterThanOrEqual(a - 1e-9);
    }
  });

  it('check 4: right knee is not in the picture before the switch (192 ms) while the left knee shows', () => {
    for (const s of hitSamples) {
      if (s.t < T.chamberEnd) {
        expect(inPicture(s.kneeR), `right knee in picture at t=${(s.t * 1000).toFixed(1)} ms`).toBe(false);
      }
    }
  });

  it('check 5: right shin outward tilt is 40 to 52 degrees to the right from strike to end of hold', () => {
    for (const s of hitSamples) {
      if (s.t >= T.impactAt && s.t <= FLYING_KNEE.holdEnd) {
        const tilt = shinOutwardTiltDeg(s.hipR, s.kneeR, s.ankleR);
        expect(tilt, `tilt at t=${(s.t * 1000).toFixed(1)} ms`).toBeGreaterThanOrEqual(40);
        expect(tilt, `tilt at t=${(s.t * 1000).toFixed(1)} ms`).toBeLessThanOrEqual(52);
      }
    }
  });

  it('check 6: calf faces the camera (>= 0.6), >= 60% of shin in picture, >= 30 deg on-screen angle', () => {
    const s = sampleAt(T.impactAt, null);
    const thighDir = s.kneeR.clone().sub(s.hipR).normalize();
    const shinDir = s.ankleR.clone().sub(s.kneeR).normalize();
    // Calf (back of shin): component of -thighDir perpendicular to shinDir.
    const negThigh = thighDir.clone().negate();
    const calf = negThigh.clone().addScaledVector(shinDir, -negThigh.dot(shinDir)).normalize();
    const midShin = s.kneeR.clone().add(s.ankleR).multiplyScalar(0.5);
    const toEye = midShin.clone().negate().normalize();
    expect(calf.dot(toEye)).toBeGreaterThanOrEqual(0.6);

    // Fraction of shin inside the picture.
    let inside = 0;
    const p = new THREE.Vector3();
    for (let i = 0; i <= 100; i++) {
      p.copy(s.kneeR).lerp(s.ankleR, i / 100);
      if (inPicture(p)) inside++;
    }
    expect(inside / 101).toBeGreaterThanOrEqual(0.6);

    // On-screen angle between thigh line (knee -> hip) and shin line (knee -> ankle) in 1440x900 px.
    const hPx = screenSpot(s.hipR);
    const kPx = screenSpot(s.kneeR);
    const aPx = screenSpot(s.ankleR);
    const tVec = new THREE.Vector2((hPx.across - kPx.across) * 14.4, (hPx.down - kPx.down) * 9.0).normalize();
    const sVec = new THREE.Vector2((aPx.across - kPx.across) * 14.4, (aPx.down - kPx.down) * 9.0).normalize();
    const screenAngleDeg = Math.acos(Math.max(-1, Math.min(1, tVec.dot(sVec)))) * RAD2DEG;
    expect(screenAngleDeg).toBeGreaterThanOrEqual(30);
  });

  it('check 7: left shin stays within 10 degrees of straight for the whole move', () => {
    for (const s of hitSamples) {
      if (!s.visL) continue;
      const tilt = Math.abs(shinOutwardTiltDeg(s.hipL, s.kneeL, s.ankleL));
      expect(tilt, `left shin tilt at t=${(s.t * 1000).toFixed(1)} ms`).toBeLessThanOrEqual(10);
    }
  });

  it('check 8: right knee flat reach hypot(x, z) at impactAt is reachOf(flyingKnee) (0.55) within 0.03', () => {
    const s = sampleAt(T.impactAt, null);
    const flatReach = Math.hypot(s.kneeR.x, s.kneeR.z);
    expect(Math.abs(flatReach - reachOf('flyingKnee'))).toBeLessThanOrEqual(0.03);
    expect(airFootReach('flyingKnee')).toBeCloseTo(flatReach, 3);
  });

  it('check 9: not a kick — ankle >= 0.04 m behind knee while visible, fold <= 60 deg, zero ankles ever in picture', () => {
    for (const run of [hitSamples, missSamples, sampleRun(T.liveEnd)]) {
      for (const s of run) {
        if (s.visR && inPicture(s.kneeR)) {
          expect(s.ankleR.z - s.kneeR.z, `ankle behind knee at t=${s.t}`).toBeGreaterThanOrEqual(0.04);
        }
        if (s.visR) expect(inPicture(s.ankleR), `R ankle in picture at t=${s.t}`).toBe(false);
        if (s.visL) expect(inPicture(s.ankleL), `L ankle in picture at t=${s.t}`).toBe(false);
      }
    }
    const strike = sampleAt(T.impactAt, null);
    const kneeToHip = strike.hipR.clone().sub(strike.kneeR).normalize();
    const kneeToAnkle = strike.ankleR.clone().sub(strike.kneeR).normalize();
    const foldDeg = Math.acos(Math.max(-1, Math.min(1, kneeToHip.dot(kneeToAnkle)))) * RAD2DEG;
    expect(foldDeg).toBeLessThanOrEqual(60);
  });

  it('check 10: a hit stops the knee dead to 416 ms; a miss carries it on 2 to 4% up the picture, easing out, then still', () => {
    const hold = hitSamples.filter((s) => s.t >= T.impactAt + K.loadTime && s.t <= FLYING_KNEE.holdEnd);
    expect(hold.length).toBeGreaterThanOrEqual(Math.floor((FLYING_KNEE.holdEnd - T.impactAt - K.loadTime) * RATE));
    for (const s of hold) expect(s.kneeR.distanceTo(hold[0]!.kneeR)).toBeLessThan(0.001);

    const at = sampleAt(T.impactAt, null);
    const carried = sampleAt(K.carryEnd, null);
    const up = downR(at) - downR(carried);
    expect(up).toBeGreaterThanOrEqual(2);
    expect(up).toBeLessThanOrEqual(4);
    // Easing out: the first half of the carry goes further than the second.
    const half = downR(sampleAt((T.impactAt + K.carryEnd) / 2, null));
    expect(downR(at) - half).toBeGreaterThan(half - downR(carried));
    expect(sampleAt(FLYING_KNEE.holdEnd, null).kneeR.distanceTo(carried.kneeR)).toBeLessThan(0.001);
  });

  it('check 11b: a low whoosh as the left knee rises (time 0), the normal one at the switch (chamberEnd)', () => {
    const sounds = DEFS.flyingKnee.cues.filter((c) => c.sound);
    expect(sounds).toHaveLength(2);
    const [low, normal] = sounds;
    expect(low.at).toBe(0);
    expect(low.sound![0]).toBe('kick_swing');
    expect(low.sound![2]).toBeLessThan(0.85);
    expect(normal.at).toBe(FLYING_KNEE.chamberEnd);
    expect(normal.at).toBeCloseTo(0.192, 6);
    expect(normal.sound![0]).toBe('kick_swing');
    expect(normal.sound![2]).toBeCloseTo(1.08, 6);
    expect(low.sound![1]).toBeCloseTo(normal.sound![1] * 0.85, 6);
    expect(low.sound![3]).toBe(normal.sound![3]);
  });

  it('check 11: camera sums within cap, eased turns before the hit (no snap), hit pitch negative, no afterHit, yaw 0, roll <= 0.02, FOV <= 9', () => {
    const cues = DEFS.flyingKnee.cues;
    let pitchSum = 0;
    let yawSum = 0;
    let rollSum = 0;
    let fovSum = 0;
    let hitCuePitch: number | null = null;
    for (const c of cues) {
      expect(c.afterHit).toBeUndefined();
      // Before the hit the view only turns (eased); a `cam` kick or a FOV punch lands in one frame.
      if (typeof c.at === 'number') {
        expect(c.cam, `cue at ${c.at}`).toBeUndefined();
        expect(c.fov, `cue at ${c.at}`).toBeUndefined();
      }
      if (c.cam) {
        pitchSum += Math.abs(c.cam[0]);
        yawSum += Math.abs(c.cam[1]);
        rollSum += Math.abs(c.cam[2]);
        if (c.at === 'hit') hitCuePitch = c.cam[0];
      }
      if (c.camTurn) {
        pitchSum += Math.abs(c.camTurn[0]);
        yawSum += Math.abs(c.camTurn[1]);
      }
      if (c.fov) fovSum += Math.abs(c.fov[0]);
    }
    // The dip about 5 degrees down, the drive about 8 up.
    const dip = cues.find((c) => c.at === 0)!.camTurn!;
    const drive = cues.find((c) => c.at === T.chamberEnd)!.camTurn!;
    expect(dip[0] * RAD2DEG).toBeCloseTo(-5, 0);
    expect(drive[0] * RAD2DEG).toBeCloseTo(8, 0);
    // Each turn is there (a quarter of its time) by the end of its stretch: the dip by 180 ms, the drive by the hit.
    expect(dip[2] / 4).toBeCloseTo(KNEE_TIMES.leftPeak, 6);
    expect(T.chamberEnd + drive[2] / 4).toBeCloseTo(T.impactAt, 6);
    expect(pitchSum).toBeLessThanOrEqual(0.45 + 1e-9);
    expect(hitCuePitch).not.toBeNull();
    expect(hitCuePitch!).toBeLessThan(0);
    expect(yawSum).toBe(0);
    expect(rollSum).toBeLessThanOrEqual(0.02 + 1e-9);
    expect(fovSum).toBeLessThanOrEqual(9 + 1e-9);
  });

  it('check 12: the latest hit (at liveEnd) finishes off-screen with dip <= 0.05 and max step < 0.30 m', () => {
    const late = sampleRun(T.liveEnd);
    const last = late[late.length - 1]!;
    expect(last.dip).toBeLessThanOrEqual(0.05);
    if (last.visL) {
      expect(inPicture(last.kneeL)).toBe(false);
      expect(inPicture(last.ankleL)).toBe(false);
    }
    if (last.visR) {
      expect(inPicture(last.kneeR)).toBe(false);
      expect(inPicture(last.ankleR)).toBe(false);
    }
    let maxStep = 0;
    for (let i = 1; i < late.length; i++) {
      const a = late[i - 1]!;
      const b = late[i]!;
      if (a.visR && b.visR) {
        maxStep = Math.max(
          maxStep,
          a.hipR.distanceTo(b.hipR),
          a.kneeR.distanceTo(b.kneeR),
          a.ankleR.distanceTo(b.ankleR),
        );
      }
      if (a.visL && b.visL) {
        maxStep = Math.max(
          maxStep,
          a.hipL.distanceTo(b.hipL),
          a.kneeL.distanceTo(b.kneeL),
          a.ankleL.distanceTo(b.ankleL),
        );
      }
    }
    expect(maxStep).toBeLessThan(0.30);
  });

  it('check 13: passes all nine laws in metrics.ts with flyingKnee in DONE', () => {
    expect(DONE).toContain('flyingKnee');
    const m = measure('flyingKnee');
    expect(lawFailures(m)).toEqual([]);
  });

  it('check 14: only the flying knee and flying side kick have slow marks; the dive and boost only hold the leg out longer', () => {
    for (const move of AIR_MOVES) {
      const { slow } = DEFS[move].law;
      if (move === 'flyingKnee' || move === 'flyingSideKick') expect(slow?.extendMax, move).toBeGreaterThan(0.05);
      else if (move === 'diveKick' || move === 'boostKick') expect(slow, move).toBe(HELD_OUT);
      else expect(slow, move).toBeUndefined();
    }
  });
});

describe('chambered side kicks (flyingSideKick and groundSideKick)', () => {
  const aspect = 1440 / 900;
  const proj1440 = (v: THREE.Vector3): { x: number; y: number } => {
    const z = -v.z;
    return {
      x: 0.5 + (v.x / (z * aspect)) * 0.5,
      y: 0.5 - (v.y / z) * 0.5,
    };
  };

  for (const [move, def, st] of [
    ['flyingSideKick', DEFS.flyingSideKick, SIDE_TIMES],
    ['groundSideKick', GROUND_DEFS.groundSideKick, GROUND_SIDE_TIMES],
  ] as const) {
    const T = timesOf(move);
    const evalAt = (t: number, hitAt = -1) => {
      const out = newOut();
      def.anim({ t, u: t / T.duration, duration: T.duration, hitT: hitAt >= 0 && t >= hitAt ? t - hitAt : -1, time: t, variant: 0, aim: 0 }, out);
      const knee = kneeOf(out.R.hip, out.R.ankle, out.R.pole, new THREE.Vector3());
      return { out, knee };
    };

    it(`${move}: COIL (0.140–0.200 s) keeps leg tightly folded (<=0.40 m, <=60 deg), knee above ankle in picture, rising 1–2 cm & foot drawing back 2–3 cm`, () => {
      const s0 = evalAt(st.loadEnd);
      const s1 = evalAt(st.chamberEnd);
      for (let t = st.loadEnd; t <= st.chamberEnd + 1e-6; t += 0.005) {
        const { out, knee } = evalAt(Math.min(t, st.chamberEnd));
        const fold = out.R.hip.distanceTo(out.R.ankle);
        expect(fold, `fold at ${t}`).toBeLessThanOrEqual(0.40);
        const tDir = out.R.hip.clone().sub(knee).normalize();
        const sDir = out.R.ankle.clone().sub(knee).normalize();
        const angleDeg = Math.acos(Math.max(-1, Math.min(1, tDir.dot(sDir)))) * (180 / Math.PI);
        expect(angleDeg, `angle at ${t}`).toBeLessThanOrEqual(60);
        const kp = proj1440(knee);
        const ap = proj1440(out.R.ankle);
        expect(kp.x).toBeGreaterThan(0.05);
        expect(kp.x, `knee inside the right boot at ${t}`).toBeLessThan(ap.x - 0.05);
        expect(kp.x).toBeLessThan(0.5);
        expect(kp.y).toBeGreaterThan(0.05);
        expect(kp.y).toBeLessThan(0.95);
        expect(kp.y, `knee above ankle at ${t}`).toBeLessThan(ap.y);
      }
      const kneeRiseCm = (s1.knee.y - s0.knee.y) * 100;
      const ankPullCm = s0.out.R.ankle.distanceTo(s1.out.R.ankle) * 100;
      expect(kneeRiseCm).toBeGreaterThanOrEqual(1.0);
      expect(kneeRiseCm).toBeLessThanOrEqual(2.2);
      expect(ankPullCm).toBeGreaterThanOrEqual(2.0);
      expect(ankPullCm).toBeLessThanOrEqual(3.0);
    });

    it(`${move}: folds the knee back inside the boot on hits and misses`, () => {
      const chamberZ = evalAt(T.chamberEnd).out.R.ankle.z;
      const impactZ = evalAt(T.impactAt).out.R.ankle.z;
      for (const hitAt of [-1, T.impactAt, T.liveEnd - 0.01]) {
        let checked = 0;
        for (let t = T.impactAt; t < T.duration; t += 1 / 144) {
          const { out, knee } = evalAt(t, hitAt);
          if (out.R.ankle.z < (chamberZ + impactZ) / 2) continue;
          expect(proj1440(knee).x, `pullback at ${t}, hit at ${hitAt}`)
            .toBeLessThan(proj1440(out.R.ankle).x - 0.05);
          checked++;
        }
        expect(checked).toBeGreaterThan(0);
      }
    });

    it(`${move}: THRUST (0.200–0.245 s) is straight (<=3 cm off line), speeds up to peak in last 20%, hits full extension at impactAt with zero foot roll`, () => {
      const start = evalAt(T.chamberEnd).out.R.ankle.clone();
      const end = evalAt(T.impactAt).out.R.ankle.clone();
      const line = end.clone().sub(start).normalize();
      const toe0 = evalAt(T.chamberEnd).out.R.toe.clone().normalize();

      let maxOff = 0;
      let peakSpeed = 0;
      let peakU = 0;
      const dt = 0.001;
      for (let t = T.chamberEnd + dt; t <= T.impactAt + 1e-6; t += dt) {
        const tc = Math.min(t, T.impactAt);
        const aPrev = evalAt(tc - dt).out.R.ankle;
        const aCur = evalAt(tc).out.R.ankle;
        const diff = aCur.clone().sub(start);
        const perp = diff.clone().addScaledVector(line, -diff.dot(line)).length();
        if (perp > maxOff) maxOff = perp;
        const spd = aCur.distanceTo(aPrev) / dt;
        const u = (tc - T.chamberEnd) / (T.impactAt - T.chamberEnd);
        if (spd >= peakSpeed) {
          peakSpeed = spd;
          peakU = u;
        }
        const toeCur = evalAt(tc).out.R.toe.clone().normalize();
        expect(toeCur.angleTo(toe0)).toBeLessThan(1e-4);
      }
      expect(maxOff).toBeLessThanOrEqual(0.03);
      expect(peakU).toBeGreaterThanOrEqual(0.8);
      // Full extension is reached right at impactAt (reach peaks at impactAt).
      const beforeReach = evalAt(T.impactAt - 0.005).out.R.ankle.distanceTo(start);
      const atReach = end.distanceTo(start);
      expect(atReach).toBeGreaterThan(beforeReach);
      expect(lawFailures(measure(move))).toEqual([]);
    });

    it(`${move}: zero camera roll and kick_swing whoosh fires at THRUST (0.200 s), not press`, () => {
      const whoosh = def.cues.find(c => c.sound?.[0] === 'kick_swing');
      expect(whoosh).toBeDefined();
      expect(whoosh!.at).toBeCloseTo(T.chamberEnd, 5);
      for (const c of def.cues) {
        if (c.cam) expect(c.cam[2]).toBe(0);
      }
    });
  }

  it('groundSideKick hides support leg and lands its extended boot on vertical centre, 55–62% down', () => {
    const T = timesOf('groundSideKick');
    const out = newOut();
    GROUND_DEFS.groundSideKick.anim(
      { t: T.impactAt, u: T.impactAt / T.duration, duration: T.duration, hitT: -1, time: T.impactAt, variant: 0, aim: 0 },
      out,
    );
    expect(out.L.visible).toBe(false);
    const p = proj1440(out.R.ankle);
    expect(p.x).toBeCloseTo(0.5, 2);
    expect(p.y).toBeGreaterThanOrEqual(0.55);
    expect(p.y).toBeLessThanOrEqual(0.62);
  });
});

