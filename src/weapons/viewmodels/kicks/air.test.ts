/**
 * Air kick family tests (`src/weapons/viewmodels/kicks/air.ts`):
 *  - every cue sound ID exists in the audio catalog
 *  - every numeric cue time falls within the move's duration
 *  - tornadoL and tornadoR are exact X-mirrors to < 1 mm across hit & miss runs, plus mirrored cues
 *  - no cue rolls or turns the gun (dip stays in [0, 1])
 *  - move-specific guarantees: flyingSideKick full reach (~1.55 m at impactAt), boostKick rock-solid flight, springOff dip
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lookup } from '../../../audio/catalog';
import { KICK_CONTACT, reachOf, timesOf } from '../../melee/kickData';
import { DEFS, DONE, airFootReach, type AirMove } from './air';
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

const DONE_AIR_MOVES: readonly AirMove[] = [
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
  it('marks the six law-checked air moves DONE (diveKick stays at its P0 animation)', () => {
    expect(new Set(DONE)).toEqual(new Set(DONE_AIR_MOVES));
    expect(DONE).not.toContain('diveKick');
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
        // Only camera/fov/shake/sound cues exist; no cue ever rolls or turns the gun.
        for (const key of Object.keys(cue)) {
          expect(['at', 'afterHit', 'sound', 'cam', 'camY', 'camJitter', 'fov', 'shake']).toContain(key);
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

describe('flyingKnee switch-knee pose sheet checks (docs/proposals/flying-knee-sheet.md §5)', () => {
  const T = timesOf('flyingKnee');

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

  function sampleRun(hitAt: number | null): KneeSample[] {
    const n = Math.round(T.duration * RATE) + 1;
    const out = newOut();
    const f: KickFrame = { t: 0, u: 0, duration: T.duration, hitT: -1, time: 0, variant: 0, aim: 0 };
    const samples: KneeSample[] = [];
    for (let i = 0; i < n; i++) {
      const t = Math.min(T.duration, i / RATE);
      f.t = t;
      f.u = t / T.duration;
      f.time = t;
      f.hitT = hitAt !== null && t >= hitAt ? t - hitAt : -1;
      DEFS.flyingKnee.anim(f, out);
      samples.push({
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
      });
    }
    return samples;
  }

  const hitSamples = sampleRun(T.impactAt);
  const missSamples = sampleRun(null);

  it('check 1: right knee peaks >= 12% of screen height above left knee peak', () => {
    let minDownL = Infinity;
    let minDownR = Infinity;
    for (const s of hitSamples) {
      if (s.visL && s.kneeL.z < 0) minDownL = Math.min(minDownL, screenSpot(s.kneeL).down);
      if (s.visR && s.kneeR.z < 0) minDownR = Math.min(minDownR, screenSpot(s.kneeR).down);
    }
    expect(minDownL - minDownR).toBeGreaterThanOrEqual(12);
  });

  it('check 2: left knee peaks first between 30 and 46 ms at (35%, 81%) within 3%', () => {
    let minDownL = Infinity;
    for (const s of hitSamples) {
      if (s.visL && s.kneeL.z < 0) minDownL = Math.min(minDownL, screenSpot(s.kneeL).down);
    }
    const peakSteps = hitSamples.filter((s) => s.visL && s.kneeL.z < 0 && screenSpot(s.kneeL).down <= minDownL + 0.05);
    expect(peakSteps.length).toBeGreaterThan(0);
    expect(peakSteps[0]!.t).toBeGreaterThanOrEqual(0.030);
    expect(peakSteps[peakSteps.length - 1]!.t).toBeLessThanOrEqual(0.046);
    const spot = screenSpot(peakSteps[0]!.kneeL);
    expect(Math.abs(spot.across - 35)).toBeLessThanOrEqual(3);
    expect(Math.abs(spot.down - 81)).toBeLessThanOrEqual(3);
  });

  it('check 3: switch from left knee leaving peak to right knee full reach is <= 36 ms', () => {
    let minDownL = Infinity;
    for (const s of hitSamples) {
      if (s.visL && s.kneeL.z < 0) minDownL = Math.min(minDownL, screenSpot(s.kneeL).down);
    }
    let tLeaveL = 0;
    for (const s of hitSamples) {
      if (s.visL && s.kneeL.z < 0 && screenSpot(s.kneeL).down <= minDownL + 0.05) tLeaveL = s.t;
    }
    const strikeSample = missSamples.find((s) => s.t >= T.impactAt)!;
    const fullReachSample = missSamples.find((s) => s.t >= 0.048 && s.kneeR.distanceTo(strikeSample.kneeR) < 0.002)!;
    expect(fullReachSample.t - tLeaveL).toBeLessThanOrEqual(0.036);
  });

  it('check 4: right knee is not in the picture before 70 ms', () => {
    for (const s of hitSamples) {
      if (s.t < 0.070) {
        expect(inPicture(s.kneeR), `right knee in picture at t=${(s.t * 1000).toFixed(1)} ms`).toBe(false);
      }
    }
  });

  it('check 5: right shin outward tilt is 40 to 52 degrees to the right from strike to end of hold', () => {
    for (const s of hitSamples) {
      if (s.t >= 0.078 && s.t <= T.impactAt + 0.085) {
        const tilt = shinOutwardTiltDeg(s.hipR, s.kneeR, s.ankleR);
        expect(tilt, `tilt at t=${(s.t * 1000).toFixed(1)} ms`).toBeGreaterThanOrEqual(40);
        expect(tilt, `tilt at t=${(s.t * 1000).toFixed(1)} ms`).toBeLessThanOrEqual(52);
      }
    }
  });

  it('check 6: calf faces the camera (>= 0.6), >= 60% of shin in picture, >= 30 deg on-screen angle', () => {
    const s = missSamples.find((x) => x.t >= T.impactAt)!;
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
    const s = missSamples.find((x) => x.t >= T.impactAt)!;
    const flatReach = Math.hypot(s.kneeR.x, s.kneeR.z);
    expect(Math.abs(flatReach - reachOf('flyingKnee'))).toBeLessThanOrEqual(0.03);
    expect(airFootReach('flyingKnee')).toBeCloseTo(flatReach, 3);
  });

  it('check 9: not a kick — ankle >= 0.04 m behind knee while visible, fold <= 60 deg, zero ankles ever in picture', () => {
    for (const run of [hitSamples, missSamples]) {
      for (const s of run) {
        if (s.visR && inPicture(s.kneeR)) {
          expect(s.ankleR.z - s.kneeR.z, `ankle behind knee at t=${s.t}`).toBeGreaterThanOrEqual(0.04);
        }
        if (s.visR) expect(inPicture(s.ankleR), `R ankle in picture at t=${s.t}`).toBe(false);
        if (s.visL) expect(inPicture(s.ankleL), `L ankle in picture at t=${s.t}`).toBe(false);
      }
    }
    const strike = missSamples.find((x) => x.t >= T.impactAt)!;
    const kneeToHip = strike.hipR.clone().sub(strike.kneeR).normalize();
    const kneeToAnkle = strike.ankleR.clone().sub(strike.kneeR).normalize();
    const foldDeg = Math.acos(Math.max(-1, Math.min(1, kneeToHip.dot(kneeToAnkle)))) * RAD2DEG;
    expect(foldDeg).toBeLessThanOrEqual(60);
  });

  it('check 10: dead stop — right knee moves < 1 mm during flight (80..260 ms) and post-load hold (hit+28..hit+85 ms)', () => {
    const flight = missSamples.filter((s) => s.t >= T.impactAt && s.t <= T.liveEnd);
    expect(flight.length).toBeGreaterThan(2);
    const flightRef = flight[0]!.kneeR;
    for (const s of flight) {
      expect(s.kneeR.distanceTo(flightRef)).toBeLessThan(0.001);
    }

    const hold = hitSamples.filter((s) => s.t >= T.impactAt + 0.028 && s.t <= T.impactAt + 0.085);
    expect(hold.length).toBeGreaterThan(2);
    const holdRef = hold[0]!.kneeR;
    for (const s of hold) {
      expect(s.kneeR.distanceTo(holdRef)).toBeLessThan(0.001);
    }
  });

  it('check 11: camera sums within cap, hit pitch negative, no afterHit, yaw 0, roll <= 0.02, FOV <= 9', () => {
    const cues = DEFS.flyingKnee.cues;
    let pitchSum = 0;
    let yawSum = 0;
    let rollSum = 0;
    let fovSum = 0;
    let hitCuePitch: number | null = null;
    for (const c of cues) {
      expect(c.afterHit).toBeUndefined();
      if (c.cam) {
        pitchSum += Math.abs(c.cam[0]);
        yawSum += Math.abs(c.cam[1]);
        rollSum += Math.abs(c.cam[2]);
        if (c.at === 'hit') hitCuePitch = c.cam[0];
      }
      if (c.fov) fovSum += Math.abs(c.fov[0]);
    }
    expect(pitchSum).toBeLessThanOrEqual(0.45 + 1e-9);
    expect(hitCuePitch).not.toBeNull();
    expect(hitCuePitch!).toBeLessThan(0);
    expect(yawSum).toBe(0);
    expect(rollSum).toBeLessThanOrEqual(0.02 + 1e-9);
    expect(fovSum).toBeLessThanOrEqual(9 + 1e-9);
  });

  it('check 12: late hit at 260 ms finishes off-screen with dip <= 0.05 and max step < 0.30 m', () => {
    const late = sampleRun(0.260);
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
});
