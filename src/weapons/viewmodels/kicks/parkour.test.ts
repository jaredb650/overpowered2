import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lookup } from '../../../audio/catalog';
import { reachOf, timesOf } from '../../melee/kickData';
import { DEFS, DONE, type ParkourMove } from './parkour';
import { lawFailures, measure } from './metrics';
import type { KickFrame, KickOut, LegPose } from './types';

const MOVES: readonly ParkourMove[] = ['wallKickL', 'wallKickR', 'dashKick', 'vaultKick', 'ledgeKick'];

const emptyLeg = (): LegPose => ({
  hip: new THREE.Vector3(),
  ankle: new THREE.Vector3(),
  pole: new THREE.Vector3(0, 1, 0),
  toe: new THREE.Vector3(0, 0, -1),
  visible: false,
});

function sampleFrame(move: ParkourMove, f: KickFrame): KickOut {
  const out: KickOut = { L: emptyLeg(), R: emptyLeg(), dip: 0 };
  DEFS[move].anim(f, out);
  return out;
}

describe('parkour kick animations', () => {
  it('registers all five parkour moves in DONE and obeys the nine laws', () => {
    for (const move of MOVES) {
      expect(DONE).toContain(move);
      expect(lawFailures(measure(move))).toEqual([]);
    }
  });

  it('uses only valid catalog sound ids and cue times inside 0..duration', () => {
    for (const move of MOVES) {
      const dur = timesOf(move).duration;
      for (const cue of DEFS[move].cues) {
        if (cue.sound) {
          expect(lookup(cue.sound[0]), `${move} cue sound ${cue.sound[0]}`).toBeDefined();
        }
        if (typeof cue.at === 'number') {
          expect(cue.at).toBeGreaterThanOrEqual(0);
          expect(cue.at).toBeLessThanOrEqual(dur);
        }
      }
    }
  });

  it('keeps gun dip inside 0..1 across all moves and variants', () => {
    const variants: Record<ParkourMove, readonly number[]> = {
      wallKickL: [0, 1, 2, 3],
      wallKickR: [0, 1, 2, 3],
      dashKick: [0],
      vaultKick: [0],
      ledgeKick: [0, 1],
    };
    for (const move of MOVES) {
      const T = timesOf(move);
      for (const variant of variants[move]) {
        for (const hit of [false, true]) {
          for (let i = 0; i <= 40; i++) {
            const t = (i / 40) * T.duration;
            const hitT = hit && t >= T.impactAt ? t - T.impactAt : -1;
            const out = sampleFrame(move, { t, u: t / T.duration, duration: T.duration, time: t, aim: 0.05, hitT, variant });
            expect(out.dip).toBeGreaterThanOrEqual(0);
            expect(out.dip).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('mirrors wallKickL and wallKickR to under 1 mm across all variants, hit and miss', () => {
    const T = timesOf('wallKickL');
    const mirrored = (a: THREE.Vector3, b: THREE.Vector3) =>
      Math.hypot(a.x + b.x, a.y - b.y, a.z - b.z);

    for (const variant of [0, 1, 2, 3]) {
      for (const hit of [false, true]) {
        for (let i = 0; i <= 48; i++) {
          const t = (i / 48) * T.duration;
          const hitT = hit && t >= T.impactAt ? t - T.impactAt : -1;
          const f: KickFrame = { t, u: t / T.duration, duration: T.duration, time: t, aim: 0.08, hitT, variant };
          const L = sampleFrame('wallKickL', f);
          const R = sampleFrame('wallKickR', f);
          expect(L.dip).toBeCloseTo(R.dip, 6);
          expect(L.L.visible).toBe(R.R.visible);
          expect(L.R.visible).toBe(R.L.visible);
          if (L.L.visible) {
            expect(mirrored(L.L.hip, R.R.hip)).toBeLessThan(0.001);
            expect(mirrored(L.L.ankle, R.R.ankle)).toBeLessThan(0.001);
            expect(mirrored(L.L.pole, R.R.pole)).toBeLessThan(0.001);
            expect(mirrored(L.L.toe, R.R.toe)).toBeLessThan(0.001);
          }
          if (L.R.visible) {
            expect(mirrored(L.R.hip, R.L.hip)).toBeLessThan(0.001);
            expect(mirrored(L.R.ankle, R.L.ankle)).toBeLessThan(0.001);
            expect(mirrored(L.R.pole, R.L.pole)).toBeLessThan(0.001);
            expect(mirrored(L.R.toe, R.L.toe)).toBeLessThan(0.001);
          }
        }
      }
    }

    // Camera cues mirror: pitch equal, yaw & roll negated.
    const cuesL = DEFS.wallKickL.cues;
    const cuesR = DEFS.wallKickR.cues;
    expect(cuesL.length).toBe(cuesR.length);
    for (let i = 0; i < cuesL.length; i++) {
      expect(cuesL[i]!.at).toBe(cuesR[i]!.at);
      if (cuesL[i]!.cam && cuesR[i]!.cam) {
        expect(cuesL[i]!.cam![0]).toBeCloseTo(cuesR[i]!.cam![0], 6);
        expect(cuesL[i]!.cam![1]).toBeCloseTo(-cuesR[i]!.cam![1], 6);
        expect(cuesL[i]!.cam![2]).toBeCloseTo(-cuesR[i]!.cam![2], 6);
      }
    }
  });

  it('wallKickL/R variant 0 reaches reachOf at impactAt, hides wall leg, and chops across and off-screen', () => {
    const T = timesOf('wallKickL');
    const reach = reachOf('wallKickL');

    // At impactAt, left leg reaches full reachOf distance into the scene; wall leg (R) stays hidden.
    const imp = sampleFrame('wallKickL', { t: T.impactAt, u: T.impactAt / T.duration, duration: T.duration, time: T.impactAt, aim: 0, hitT: 0, variant: 0 });
    expect(imp.L.visible).toBe(true);
    expect(imp.R.visible).toBe(false);
    expect(imp.L.ankle.length()).toBeGreaterThanOrEqual(reach);
    expect(imp.L.ankle.x).toBeLessThan(0); // enters from left into left-centre

    // End of chop (~impactAt + 0.048 hold + 0.14 chop): foot sweeps across to right (+x) and downward, off-screen.
    const tChopEnd = T.impactAt + 0.048 + 0.14;
    const chop = sampleFrame('wallKickL', {
      t: tChopEnd,
      u: tChopEnd / T.duration,
      duration: T.duration,
      time: tChopEnd,
      aim: 0,
      hitT: tChopEnd - T.impactAt,
      variant: 0,
    });
    const halfW = Math.tan((58 * Math.PI) / 360) * (16 / 9) * -chop.L.ankle.z;
    const halfH = Math.tan((58 * Math.PI) / 360) * -chop.L.ankle.z;
    expect(chop.L.ankle.x).toBeGreaterThan(halfW);
    expect(chop.L.ankle.y).toBeLessThan(-halfH);
  });

  it('climb/cling variant 2 never extends a kicking leg before 0.13 s while facing the wall', () => {
    const T = timesOf('wallKickL');
    for (let t = 0; t < 0.13; t += 0.005) {
      const out = sampleFrame('wallKickL', { t, u: t / T.duration, duration: T.duration, time: t, aim: 0, hitT: -1, variant: 2 });
      if (out.L.visible) expect(out.L.ankle.z).toBeGreaterThan(-0.55);
      if (out.R.visible) expect(out.R.ankle.z).toBeGreaterThan(-0.55);
    }
    const ext = sampleFrame('wallKickL', { t: 0.17, u: 0.17 / T.duration, duration: T.duration, time: 0.17, aim: 0, hitT: -1, variant: 2 });
    expect(ext.L.visible).toBe(true);
    expect(ext.L.ankle.length()).toBeGreaterThanOrEqual(reachOf('wallKickL'));
  });

  it('vaultKick keeps both feet above y = -0.30 while nearer than 0.7 m during chamber, extension and flight', () => {
    const T = timesOf('vaultKick');
    for (let t = 0.032; t <= 0.25; t += 0.004) {
      const out = sampleFrame('vaultKick', { t, u: t / T.duration, duration: T.duration, time: t, aim: 0, hitT: -1, variant: 0 });
      expect(out.L.visible).toBe(true);
      expect(out.R.visible).toBe(true);
      if (out.L.ankle.z > -0.7) expect(out.L.ankle.y).toBeGreaterThanOrEqual(-0.30);
      if (out.R.ankle.z > -0.7) expect(out.R.ankle.y).toBeGreaterThanOrEqual(-0.30);
    }
  });

  it('ledgeKick keeps variant 0 hook level at y = -0.36 and variant 1 push aimed high', () => {
    const T = timesOf('ledgeKick');
    for (let t = T.chamberEnd - 0.014; t <= T.liveEnd - 0.01; t += 0.005) {
      const out = sampleFrame('ledgeKick', { t, u: t / T.duration, duration: T.duration, time: t, aim: 0, hitT: -1, variant: 0 });
      expect(out.R.ankle.y).toBeCloseTo(-0.36, 4);
    }
    const push = sampleFrame('ledgeKick', { t: T.impactAt, u: T.impactAt / T.duration, duration: T.duration, time: T.impactAt, aim: 0, hitT: 0, variant: 1 });
    expect(push.R.ankle.y).toBeGreaterThan(-0.08);
    expect(push.R.ankle.length()).toBeGreaterThanOrEqual(reachOf('ledgeKick'));
  });
});
