/**
 * Ground-family rules (kicks-and-parkour plan 8.4) and full nine-law verification at plan 3.15 times.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../../../audio/catalog';
import type { KickMove } from '../../../core/gameplay';
import type { KickTimes } from '../../melee/kickData';
import { LEG_POSES } from '../legs';

/** Plan 3.15 phase times used when P0's `kickData.ts` still holds pre-K1 values. Once K1 merges, `orig.timesOf` wins. */
const PLAN_315 = vi.hoisted((): Partial<Record<KickMove, KickTimes>> => ({
  kick: { duration: 0.32, chamberEnd: 0.05, impactAt: 0.09, liveEnd: 0.17 },
  backKick: { duration: 0.32, chamberEnd: 0.05, impactAt: 0.09, liveEnd: 0.17 },
  groundKnee: { duration: 0.36, chamberEnd: 0.04, impactAt: 0.09, liveEnd: 0.18 },
  roundhouseL: { duration: 0.34, chamberEnd: 0.07, impactAt: 0.11, liveEnd: 0.19 },
  roundhouseR: { duration: 0.34, chamberEnd: 0.07, impactAt: 0.11, liveEnd: 0.19 },
  slideTackle: { duration: 0.36, chamberEnd: 0.04, impactAt: 0.08, liveEnd: 0.26 },
  legSweepL: { duration: 0.44, chamberEnd: 0.07, impactAt: 0.11, liveEnd: 0.28 },
  legSweepR: { duration: 0.44, chamberEnd: 0.07, impactAt: 0.11, liveEnd: 0.28 },
  hopOver: { duration: 0.45, chamberEnd: 0, impactAt: 0.06, liveEnd: 0.06 },
}));

vi.mock('../../melee/kickData', async importOriginal => {
  const mod = await importOriginal<typeof import('../../melee/kickData')>();
  return {
    ...mod,
    timesOf(move: KickMove): KickTimes {
      const t = mod.timesOf(move);
      const plan = PLAN_315[move];
      if (plan && t.chamberEnd > 0 && t.impactAt - t.chamberEnd < 0.03 - 1e-9) return plan;
      return t;
    },
  };
});

import { timesOf } from '../../melee/kickData';
import { DEFS, DONE, type GroundMove } from './ground';
import { formatMetrics, lawFailures, measure } from './metrics';
import { kneeOf } from './solve';
import type { KickFrame, KickOut, LegPose } from './types';

const REWORKED: readonly GroundMove[] = [
  'groundKnee', 'kick', 'backKick', 'roundhouseL', 'roundhouseR', 'slideTackle', 'legSweepL', 'legSweepR', 'hopOver',
  'lightKick', 'lightSideL', 'lightSideR',
];

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});

function sample(move: GroundMove, t: number, hitT = -1, aim = 0): KickOut {
  const T = timesOf(move);
  const out: KickOut = { L: newPose(), R: newPose(), dip: 0 };
  const f: KickFrame = { t, u: t / T.duration, duration: T.duration, hitT, time: t, variant: 0, aim };
  DEFS[move].anim(f, out);
  return out;
}

describe('ground family kicks', () => {
  it('marks all nine reworked moves in DONE (at plan 3.15 times) and keeps stomp out', () => {
    for (const move of REWORKED) expect(DONE).toContain(move);
    expect(DONE).not.toContain('stomp');
  });

  for (const move of REWORKED) {
    it(`${move} obeys all nine laws (hit and miss)`, () => {
      const m = measure(move);
      if (process.env.KICK_GROUND_PRINT) console.log(formatMetrics(m));
      expect(lawFailures(m), formatMetrics(m)).toEqual([]);
    });
  }

  it('uses only valid catalog sound ids and cue times inside each move', () => {
    const validKeys = new Set(['at', 'cam', 'camJitter', 'camY', 'camTurn', 'fov', 'shake', 'sound']);
    for (const move of Object.keys(DEFS) as GroundMove[]) {
      const T = timesOf(move);
      for (const cue of DEFS[move].cues) {
        for (const key of Object.keys(cue)) expect(validKeys.has(key), `${move} cue key ${key}`).toBe(true);
        if (typeof cue.at === 'number') {
          expect(cue.at, `${move} cue time`).toBeGreaterThanOrEqual(0);
          expect(cue.at, `${move} cue time`).toBeLessThanOrEqual(T.duration);
        }
        if (cue.sound) {
          expect(lookup(cue.sound[0]), `${move} sound ${cue.sound[0]}`).toBeDefined();
        }
      }
    }
  });

  it.each([
    ['roundhouseL', 'roundhouseR'],
    ['legSweepL', 'legSweepR'],
    ['lightSideL', 'lightSideR'],
  ] as const)('%s and %s are mirror images to 1 mm (legs, knees, toes, dip and cues)', (left, right) => {
    const TL = timesOf(left);
    const TR = timesOf(right);
    expect(TL).toEqual(TR);
    const kL = new THREE.Vector3();
    const kR = new THREE.Vector3();
    for (const hit of [false, true]) {
      for (let i = 0; i <= 48; i++) {
        const t = (i / 48) * TL.duration;
        const hT = hit && t >= TL.impactAt ? t - TL.impactAt : -1;
        const a = sample(left, t, hT);
        const b = sample(right, t, hT);
        expect(a.dip).toBeCloseTo(b.dip, 5);
        expect(a.R.visible).toBe(b.L.visible);
        expect(a.L.visible).toBe(b.R.visible);
        expect(a.L.visible).toBe(false);
        expect(a.R.visible).toBe(true);
        // Right leg of L move mirrors left leg of R move on X.
        expect(Math.abs(a.R.hip.x + b.L.hip.x)).toBeLessThan(0.001);
        expect(Math.abs(a.R.hip.y - b.L.hip.y)).toBeLessThan(0.001);
        expect(Math.abs(a.R.hip.z - b.L.hip.z)).toBeLessThan(0.001);
        expect(Math.abs(a.R.ankle.x + b.L.ankle.x)).toBeLessThan(0.001);
        expect(Math.abs(a.R.ankle.y - b.L.ankle.y)).toBeLessThan(0.001);
        expect(Math.abs(a.R.ankle.z - b.L.ankle.z)).toBeLessThan(0.001);
        expect(Math.abs(a.R.toe.x + b.L.toe.x)).toBeLessThan(0.001);
        expect(Math.abs(a.R.toe.y - b.L.toe.y)).toBeLessThan(0.001);
        expect(Math.abs(a.R.toe.z - b.L.toe.z)).toBeLessThan(0.001);
        kneeOf(a.R.hip, a.R.ankle, a.R.pole, kL);
        kneeOf(b.L.hip, b.L.ankle, b.L.pole, kR);
        expect(Math.abs(kL.x + kR.x)).toBeLessThan(0.001);
        expect(Math.abs(kL.y - kR.y)).toBeLessThan(0.001);
        expect(Math.abs(kL.z - kR.z)).toBeLessThan(0.001);
      }
    }
    expect(DEFS[left].cues.length).toBe(DEFS[right].cues.length);
    for (let i = 0; i < DEFS[left].cues.length; i++) {
      const cL = DEFS[left].cues[i]!;
      const cR = DEFS[right].cues[i]!;
      expect(cL.at).toBe(cR.at);
      if (cL.cam && cR.cam) {
        expect(cL.cam[0]).toBeCloseTo(cR.cam[0], 6);
        expect(cL.cam[1]).toBeCloseTo(-cR.cam[1], 6);
        expect(cL.cam[2]).toBeCloseTo(-cR.cam[2], 6);
      }
    }
  });

  it('slideTackle runs in body space and starts and ends in the exact slide pose', () => {
    expect(DEFS.slideTackle.space).toBe('body');
    const S = LEG_POSES.slide;
    const T = timesOf('slideTackle');
    for (const [t, hitT] of [[0, -1], [T.duration, -1], [T.duration, T.duration - T.impactAt]] as const) {
      const out = sample('slideTackle', t, hitT);
      expect(out.L.visible).toBe(true);
      expect(out.R.visible).toBe(true);
      expect(out.L.hip.distanceTo(new THREE.Vector3(...S.hipL))).toBeLessThan(1e-4);
      expect(out.L.ankle.distanceTo(new THREE.Vector3(...S.footL))).toBeLessThan(1e-4);
      expect(out.R.hip.distanceTo(new THREE.Vector3(...S.hipR))).toBeLessThan(1e-4);
      expect(out.R.ankle.distanceTo(new THREE.Vector3(...S.footR))).toBeLessThan(1e-4);
    }
  });

  it('Sparta kick, groundKnee and roundhouse shift their strike height with f.aim', () => {
    const sp0 = sample('kick', timesOf('kick').impactAt, -1, 0);
    const spHi = sample('kick', timesOf('kick').impactAt, -1, 0.32);
    expect(spHi.R.ankle.y - sp0.R.ankle.y).toBeCloseTo(0.32, 3);

    const k0 = sample('groundKnee', timesOf('groundKnee').impactAt, -1, 0);
    const kHi = sample('groundKnee', timesOf('groundKnee').impactAt, -1, 0.25);
    const kn0 = kneeOf(k0.R.hip, k0.R.ankle, k0.R.pole, new THREE.Vector3());
    const knHi = kneeOf(kHi.R.hip, kHi.R.ankle, kHi.R.pole, new THREE.Vector3());
    expect(knHi.y - kn0.y).toBeCloseTo(0.25, 3);

    const r0 = sample('roundhouseL', timesOf('roundhouseL').impactAt, -1, 0);
    const rHi = sample('roundhouseL', timesOf('roundhouseL').impactAt, -1, 0.28);
    expect(rHi.R.ankle.y - r0.R.ankle.y).toBeCloseTo(0.28, 3);

    const lk0 = sample('lightKick', timesOf('lightKick').impactAt, -1, 0);
    const lkHi = sample('lightKick', timesOf('lightKick').impactAt, -1, 0.2);
    expect(lkHi.R.ankle.y - lk0.R.ankle.y).toBeCloseTo(0.2, 3);

    const ls0 = sample('lightSideL', timesOf('lightSideL').impactAt, -1, 0);
    const lsHi = sample('lightSideL', timesOf('lightSideL').impactAt, -1, 0.2);
    expect(lsHi.R.ankle.y - ls0.R.ankle.y).toBeCloseTo(0.2, 3);
  });

  it('backKick is lower than Sparta kick and shoves further out after hit load', () => {
    const imp = timesOf('backKick').impactAt;
    const sparta = sample('kick', imp, 0);
    const backAtHit = sample('backKick', imp, 0);
    const backShove = sample('backKick', imp + 0.085, 0.085);
    expect(backAtHit.R.ankle.y).toBeLessThan(sparta.R.ankle.y - 0.08);
    expect(backShove.R.ankle.z).toBeLessThan(backAtHit.R.ankle.z - 0.06);
  });

  it('legSweepR/L shoots out >= 1.2 m from hips and sweeps flat across the whole bottom of the screen', () => {
    const pulled = new THREE.Vector3();
    const kn = new THREE.Vector3();
    let maxHipDist = 0;
    let minHipDistInSweep = Infinity;
    let minNdcX = Infinity;
    let maxNdcX = -Infinity;
    for (let i = 0; i <= 48; i++) {
      const t = 0.14 + (i / 48) * (0.26 - 0.14);
      const out = sample('legSweepR', t, -1);
      const d = out.L.hip.distanceTo(out.L.ankle);
      maxHipDist = Math.max(maxHipDist, d);
      minHipDistInSweep = Math.min(minHipDistInSweep, d);
      const depth = -out.L.ankle.z;
      const ndcX = out.L.ankle.x / (0.887 * depth);
      const ndcY = out.L.ankle.y / (0.554 * depth);
      minNdcX = Math.min(minNdcX, ndcX);
      maxNdcX = Math.max(maxNdcX, ndcX);
      // Foot lies low in the lower half of the screen, never above horizon or below bottom edge.
      expect(ndcY).toBeLessThan(-0.35);
      expect(ndcY).toBeGreaterThan(-0.85);
      // Pulled thigh root stays cleanly below the bottom edge of the screen; knee + shin visible in lower half.
      kneeOf(out.L.hip, out.L.ankle, out.L.pole, kn);
      pulled.copy(out.L.hip);
      const v = new THREE.Vector3().subVectors(out.L.ankle, pulled);
      const reach = (0.44 + 0.43) * 0.985;
      if (v.length() > reach) pulled.addScaledVector(v, 1 - reach / v.length());
      expect(pulled.y).toBeLessThan(-0.554 * (-pulled.z) - 0.10);
      expect(kn.y / (0.554 * (-kn.z))).toBeGreaterThan(-0.98);
    }
    const screenFrac = (maxNdcX - minNdcX) / 2;
    const carryOut = sample('legSweepR', 0.32, -1);
    const carryNdcX = carryOut.L.ankle.x / (0.887 * (-carryOut.L.ankle.z));
    if (process.env.KICK_GROUND_PRINT) {
      console.log(`legSweepR metrics: minHipDist=${minHipDistInSweep.toFixed(3)}m maxHipDist=${maxHipDist.toFixed(3)}m sweepNdcX=[${minNdcX.toFixed(3)}, ${maxNdcX.toFixed(3)}] screenFrac=${screenFrac.toFixed(3)} carryNdcX=${carryNdcX.toFixed(3)}`);
    }
    expect(minHipDistInSweep).toBeGreaterThanOrEqual(1.2);
    expect(minNdcX).toBeLessThan(-0.75);
    expect(maxNdcX).toBeGreaterThan(0.85);
    expect(screenFrac).toBeGreaterThanOrEqual(0.80);
    // Slides off the lower-right corner by 0.32 s.
    expect(carryNdcX).toBeGreaterThan(1.2);
  });

  it('the light kicks are lighter than the heavy ones', () => {
    const lkT = timesOf('lightKick');
    const kT = timesOf('kick');
    const lsT = timesOf('lightSideL');
    const rhT = timesOf('roundhouseL');

    expect(lkT.duration).toBeLessThanOrEqual(kT.duration - 0.09);
    expect(lsT.duration).toBeLessThanOrEqual(rhT.duration - 0.07);
    expect(lkT.impactAt).toBeLessThan(kT.impactAt);
    expect(lsT.impactAt).toBeLessThan(rhT.impactAt);

    const lkImp = sample('lightKick', lkT.impactAt, -1);
    const kImp = sample('kick', kT.impactAt, -1);
    expect(lkImp.R.ankle.y).toBeLessThanOrEqual(kImp.R.ankle.y - 0.18);
    expect(lkImp.R.ankle.z).toBeGreaterThanOrEqual(kImp.R.ankle.z + 0.06);

    const lsImp = sample('lightSideL', lsT.impactAt, -1);
    const rhImp = sample('roundhouseL', rhT.impactAt, -1);
    expect(lsImp.R.ankle.y).toBeLessThanOrEqual(rhImp.R.ankle.y - 0.12);

    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * lkT.duration;
      const out = sample('lightKick', t, -1);
      expect(out.R.ankle.z).toBeGreaterThanOrEqual(-0.955);
    }

    // v2: the light side kick is low and level. Never near the shoulder, never an axe chop.
    const knee = new THREE.Vector3();
    for (const hitT of [-1, 0] as const) {
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * lsT.duration;
        const out = sample('lightSideL', t, hitT < 0 ? -1 : Math.max(-1, t - lsT.impactAt));
        expect(out.R.ankle.y).toBeLessThanOrEqual(-0.20);
        kneeOf(out.R.hip, out.R.ankle, out.R.pole, knee);
        expect(knee.y).toBeLessThanOrEqual(-0.15);
        if (t >= lsT.chamberEnd && t <= lsT.impactAt + 0.08) {
          expect(out.R.ankle.y).toBeGreaterThanOrEqual(-0.33);
          expect(out.R.ankle.y).toBeLessThanOrEqual(-0.21);
        }
      }
    }
    const down = (p: THREE.Vector3): number => 50 - (50 * p.y) / (0.554 * -p.z);
    const across = (p: THREE.Vector3): number => 50 + (50 * p.x) / (0.887 * -p.z);
    for (const after of [0, 0.02, 0.04, 0.06, 0.08, 0.10]) {
      const a = sample('lightSideL', lsT.impactAt + after, -1).R.ankle;
      expect(down(a)).toBeGreaterThanOrEqual(68);
      expect(down(a)).toBeLessThanOrEqual(82);
      expect(across(a)).toBeGreaterThanOrEqual(10);
      expect(across(a)).toBeLessThanOrEqual(56);
    }
    expect(across(sample('lightSideL', lsT.impactAt + 0.06, -1).R.ankle)).toBeLessThan(30);
    const lsLast = sample('lightSideL', lsT.duration, -1).R.ankle;
    expect(lsLast.y).toBeLessThan(-0.554 * (-lsLast.z));
    const rhAfter = sample('roundhouseL', rhT.impactAt + 0.035, -1);
    expect(rhAfter.R.ankle.y).toBeGreaterThan(-0.554 * (-rhAfter.R.ankle.z));
    expect(rhAfter.R.ankle.y).toBeLessThan(0.554 * (-rhAfter.R.ankle.z));
    expect(Math.abs(rhAfter.R.ankle.x)).toBeLessThan(0.887 * (-rhAfter.R.ankle.z));

    const lkM = measure('lightKick');
    const kM = measure('kick');
    expect(lkM.camPitch).toBeLessThanOrEqual(0.45 * kM.camPitch);
    expect(lkM.camRoll).toBeLessThanOrEqual(0.45 * kM.camRoll);
    expect(lkM.fovSum).toBeLessThanOrEqual(0.45 * kM.fovSum);
    expect(lkM.extendPath).toBeLessThan(kM.extendPath - 0.15);

    const lsM = measure('lightSideL');
    const rhM = measure('roundhouseL');
    expect(lsM.camYaw).toBeLessThanOrEqual(0.45 * rhM.camYaw);
    expect(lsM.camRoll).toBeLessThanOrEqual(0.45 * rhM.camRoll);
    expect(lsM.fovSum).toBeLessThanOrEqual(0.45 * rhM.fovSum);
  });
});
