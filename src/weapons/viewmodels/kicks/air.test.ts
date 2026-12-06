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
import { KICK_CONTACT, timesOf } from '../../melee/kickData';
import { DEFS, DONE, airFootReach, type AirMove } from './air';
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

describe('air kick family', () => {
  it('marks all seven air moves DONE', () => {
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
        // Only camera/fov/shake/sound cues exist; no cue ever rolls or turns the gun.
        for (const key of Object.keys(cue)) {
          expect(['at', 'sound', 'cam', 'camJitter', 'fov', 'shake']).toContain(key);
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
