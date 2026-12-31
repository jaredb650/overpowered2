/** The two side kicks (`side.ts`): the poses from before 2026-12-31, held to the checks they had then. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { KICK_CONTACT, timesOf } from '../../melee/kickData';
import { KICK_DEFS } from './index';
import { lawFailures, measure } from './metrics';
import { GROUND_SIDE_TIMES, SIDE_TIMES } from './side';
import { STILL, frameSteps, smoothness } from './smooth';
import { kneeOf } from './solve';
import type { KickOut, LegPose } from './types';

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});
const newOut = (): KickOut => ({ L: newPose(), R: newPose(), dip: 0 });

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
    ['flyingSideKick', KICK_DEFS.flyingSideKick, SIDE_TIMES],
    ['groundSideKick', KICK_DEFS.groundSideKick, GROUND_SIDE_TIMES],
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
    KICK_DEFS.groundSideKick.anim(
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

describe('chambered side kicks move smoothly, frame by frame', () => {
  for (const move of ['flyingSideKick', 'groundSideKick'] as const) {
    const M = timesOf(move);
    for (const fps of [60, 144]) {
      for (const hit of [true, false]) {
        const steps = frameSteps(move, fps, hit ? M.impactAt : null);
        const tag = `${move} ${fps} fps, ${hit ? 'hit' : 'miss'}`;
        // The thrust itself (chamberEnd..impactAt) and the first frame of hit load.
        const strike: [number, number] = [M.chamberEnd, M.impactAt + 1 / fps];

        it(`${tag}: no still frame next to one that jumps more than 5% of the picture`, () => {
          expect(smoothness(steps, 5).stillNextToJump).toBe(0);
        });

        it(`${tag}: eases smoothly across load, coil, and retract (no stop-motion pops)`, () => {
          const s = smoothness(steps, 5, strike);
          // Re-chamber retract is fast (~80 ms); verify it stays well below a pop and has eased in-betweens every frame.
          expect(s.maxStep, `at ${(s.maxAt * 1000).toFixed(0)} ms`).toBeLessThan(24);
          const minMove = STILL * (60 / fps);
          for (let i = 1; i < steps.length; i++) {
            const prev = steps[i - 1]!;
            const x = steps[i]!;
            if (prev.seen && x.seen && x.t <= M.impactAt) {
              expect(x.step, `still at ${(x.t * 1000).toFixed(1)} ms`).toBeGreaterThanOrEqual(minMove);
            }
          }
        });
      }
    }
  }
});

describe('the side kicks reach', () => {
  it('extends flyingSideKick to ~1.55 m from the hip point by impactAt', () => {
    const T = timesOf('flyingSideKick');
    const out = newOut();
    KICK_DEFS.flyingSideKick.anim(
      { t: T.impactAt, u: T.impactAt / T.duration, duration: T.duration, hitT: -1, time: T.impactAt, variant: 0, aim: 0 },
      out,
    );
    const hipY = -KICK_CONTACT.hipDrop;
    const footReach = Math.hypot(out.R.ankle.x, out.R.ankle.y - hipY, out.R.ankle.z) + 0.115;
    expect(footReach).toBeGreaterThanOrEqual(1.50);
    expect(footReach).toBeLessThanOrEqual(1.60);
  });

  it('the flying side kick drives further through a hit than the standing version', () => {
    function followThrough(move: 'groundSideKick' | 'flyingSideKick'): number {
      const { impactAt } = timesOf(move);
      const ankle = (dt: number) => {
        const { duration } = timesOf(move);
        const out = newOut();
        KICK_DEFS[move].anim({ t: impactAt + dt, u: 0, duration, hitT: dt, time: impactAt + dt, variant: 0, aim: 0 }, out);
        return out.R.ankle;
      };
      return ankle(0.04).distanceTo(ankle(0.09));
    }
    expect(followThrough('flyingSideKick')).toBeGreaterThan(followThrough('groundSideKick') * 1.5);
  });
});
