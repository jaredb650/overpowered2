/**
 * The keyed kicks (`keyed.ts`, `keys.ts`): what Astra 6.3's reviews of their films settled on (owner, 2026-12-31), as numbers.
 * The joints are read as the rig solves them and put on the 1440x900 picture, percent across and down.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { makeTrack, sampleTrack } from '../../../core/track';
import type { KickMove } from '../../../core/gameplay';
import { timesOf } from '../../melee/kickData';
import { KICK_CAMS, KICK_DEFS } from './index';
import { blendHinge } from './keyed';
import { PIC_X, PIC_Y } from './picture';
import { frameSteps, smoothness } from './smooth';
import { SHIN, THIGH, hipOf, kneeOf } from './solve';
import type { KickOut, LegPose } from './types';

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});

const KEYED = ['kick', 'diveKick', 'groundSideKick', 'flyingSideKick', 'roundhouseL', 'roundhouseR', 'tornadoL', 'tornadoR', 'axeKick',
  'spinningBackKick'] as const satisfies readonly KickMove[];
/** Out until he is reached: a hit at any moment of the live window finds the leg on its impact pose. */
const HELD = ['kick', 'diveKick', 'groundSideKick', 'flyingSideKick'] as const;

function pose(move: KickMove, t: number, hitAt = -1, aim = 0): KickOut {
  const out: KickOut = { L: newPose(), R: newPose(), dip: 0 };
  const { duration } = timesOf(move);
  KICK_DEFS[move].anim({ t, u: t / duration, duration, hitT: hitAt >= 0 && t >= hitAt ? t - hitAt : -1, time: t, variant: 0, aim }, out);
  return out;
}

const spot = (p: THREE.Vector3): { x: number; y: number } => ({ x: 50 + (50 * p.x) / (PIC_X * -p.z), y: 50 - (50 * p.y) / (PIC_Y * -p.z) });

function joints(move: KickMove, t: number, hitAt = -1, aim = 0) {
  const leg = pose(move, t, hitAt, aim)[KICK_DEFS[move].law.leg];
  const hip = hipOf(leg.hip, leg.ankle, new THREE.Vector3());
  const knee = kneeOf(leg.hip, leg.ankle, leg.pole, new THREE.Vector3());
  return { leg, hip, knee, ankle: leg.ankle, kneeAt: spot(knee), ankleAt: spot(leg.ankle) };
}

/** Degrees between the thigh and the shin at the knee: 180 is a straight leg. */
function kneeAngle(j: ReturnType<typeof joints>): number {
  return j.hip.clone().sub(j.knee).angleTo(j.ankle.clone().sub(j.knee)) * 180 / Math.PI;
}

const HINGED = [...KEYED, 'groundKnee'] as const;

// Measure the solved rig, including the non-striking leg. Looking down the shin, the projected thigh points
// toward the kneecap. A reversed knee points away from the toes, and a sideways fold is near 90 degrees.
function checkHinge(leg: LegPose, move: KickMove, t: number): void {
  if (!leg.visible) return;
  const knee = kneeOf(leg.hip, leg.ankle, leg.pole, new THREE.Vector3());
  const thigh = knee.clone().sub(hipOf(leg.hip, leg.ankle, new THREE.Vector3())).normalize();
  const shin = leg.ankle.clone().sub(knee).normalize();
  const flex = THREE.MathUtils.radToDeg(thigh.angleTo(shin));
  const point = 90 - THREE.MathUtils.radToDeg(leg.toe.angleTo(shin));
  const front = thigh.projectOnPlane(shin);
  const twist = THREE.MathUtils.radToDeg(front.angleTo(leg.toe.clone().projectOnPlane(shin)));
  if (!(flex >= 19 && flex <= 145.01 && twist <= 20.01 && point >= -25.01 && point <= 55.01)) {
    throw new Error(`${move} at ${t}s: bend ${flex}°, toe twist ${twist}°, toe point ${point}°`);
  }
}

describe('the knee hinge', () => {
  for (const move of HINGED) {
    it(`${move} keeps the heel behind the knee through misses, hits and late hits at every aim height`, () => {
      const { duration, impactAt, liveEnd } = timesOf(move);
      for (const aim of [-0.35, 0, 0.45]) {
        for (const hit of [-1, impactAt, impactAt + 0.017, (impactAt + liveEnd) / 2, liveEnd]) {
          for (let ms = 0; ms <= duration * 1000; ms++) {
            const t = ms / 1000;
            const out = pose(move, t, hit, aim);
            checkHinge(out.L, move, t);
            checkHinge(out.R, move, t);
          }
        }
      }
    });
  }

  it('keeps the hinge through a cut from one kick into the next', () => {
    for (const from of HINGED) {
      const hit = timesOf(from).impactAt;
      const was = pose(from, hit + 0.10, hit, -0.35);
      for (const into of HINGED) {
        for (let ms = 0; ms <= 90; ms++) {
          const t = ms / 1000;
          const next = pose(into, t, -1, 0.45);
          for (const side of ['L', 'R'] as const) {
            const leg = next[side];
            if (!was[side].visible || !leg.visible) continue;
            const end = leg.ankle.clone();
            blendHinge(was[side], leg, ms / 90);
            checkHinge(leg, into, t);
            if (ms === 0 || ms === 90) expect(leg.ankle.distanceTo(ms === 0 ? was[side].ankle : end)).toBeLessThan(1e-6);
          }
        }
      }
    }
  });
});

describe('the keyed kicks', () => {
  for (const move of KEYED) {
    const { duration, impactAt, liveEnd } = timesOf(move);

    it(`${move}: a real leg all the way, the thigh and shin their own lengths`, () => {
      for (let i = 0; i <= 120; i++) {
        const j = joints(move, i * duration / 120, impactAt);
        expect(j.hip.distanceTo(j.knee)).toBeCloseTo(THIGH, 2);
        expect(j.knee.distanceTo(j.ankle)).toBeCloseTo(SHIN, 2);
      }
    });

    it(`${move}: the thigh always runs out of the picture, never ends in it`, () => {
      for (let i = 0; i <= 120; i++) {
        const { hip, knee } = joints(move, i * duration / 120, impactAt);
        // The drawn thigh goes on past the joint (`legs.ts`).
        hip.addScaledVector(hip.clone().sub(knee).normalize(), 0.2);
        if (hip.z > -0.05) continue;
        const s = spot(hip);
        expect(s.y > 85 || s.x > 88 || s.x < 12, `hip at ${s.x.toFixed(0)}, ${s.y.toFixed(0)}`).toBe(true);
      }
    });

    it(`${move}: folded first, then far straighter at the hit`, () => {
      let fold = 180;
      for (let t = 0; t < impactAt; t += 0.005) fold = Math.min(fold, kneeAngle(joints(move, t)));
      expect(kneeAngle(joints(move, impactAt)) - fold).toBeGreaterThan(25);
    });

    it(`${move}: a hit up to a frame after its moment shows the pose it was built to land in`, () => {
      const at = joints(move, impactAt);
      for (const late of [0.004, 0.010, 0.017]) {
        const j = joints(move, impactAt + late, impactAt + late);
        expect(j.ankle.distanceTo(at.ankle)).toBeLessThan(0.002);
        expect(j.knee.distanceTo(at.knee)).toBeLessThan(0.002);
      }
    });

    it(`${move}: moves on every frame, and never stands still next to a jump`, () => {
      for (const fps of [60, 144]) {
        for (const hit of [null, impactAt]) {
          expect(smoothness(frameSteps(move, fps, hit), 12).stillNextToJump, `${fps} fps`).toBe(0);
        }
      }
    });

    it(`${move}: is out of the picture, and the gun back, at the end, however late the hit`, () => {
      for (const hitAt of [-1, impactAt, (impactAt + liveEnd) / 2, liveEnd]) {
        const out = pose(move, duration, hitAt);
        expect(out.dip).toBeCloseTo(0, 5);
        for (const leg of [out.L, out.R]) if (leg.visible) expect(spot(kneeOf(leg.hip, leg.ankle, leg.pole, new THREE.Vector3())).y).toBeGreaterThan(100);
      }
    });

    it(`${move}: the view's path starts and ends at rest, looking where it looked`, () => {
      const cam = KICK_CAMS[move]!;
      const row = new Float64Array(4);
      sampleTrack(cam, 0, row);
      expect([...row]).toEqual([0, 0, 0, 0]);
      sampleTrack(cam, duration, row);
      expect(row[0]).toBeCloseTo(0, 6);
      expect(Math.cos(row[1]!)).toBeCloseTo(1, 6);
      expect(row[2]).toBeCloseTo(0, 6);
      expect(row[3]).toBeCloseTo(0, 6);
    });
  }

  for (const move of HELD) {
    it(`${move} stays out until he is reached, then plays the same from there`, () => {
      const { impactAt, liveEnd } = timesOf(move);
      const at = joints(move, impactAt);
      for (const hitAt of [impactAt + 0.03, (impactAt + liveEnd) / 2, liveEnd]) {
        expect(joints(move, hitAt).ankle.distanceTo(at.ankle)).toBeLessThan(0.002);
        expect(joints(move, hitAt, hitAt).ankle.distanceTo(at.ankle)).toBeLessThan(0.002);
      }
    });
  }

  it('the roundhouse lands the end of the shin on him, the knee well past to the right, and sweeps on out to the left', () => {
    const { impactAt } = timesOf('roundhouseL');
    const hit = joints('roundhouseL', impactAt);
    expect(hit.ankleAt.x).toBeGreaterThan(50);
    expect(hit.ankleAt.x).toBeLessThan(58);
    expect(hit.kneeAt.x - hit.ankleAt.x).toBeGreaterThan(12);
    expect(Math.abs(hit.kneeAt.y - hit.ankleAt.y)).toBeLessThan(6);
    expect(joints('roundhouseL', impactAt + 0.04).ankleAt.x).toBeLessThan(25);
  });

  it('the roundhouse and the tornado never turn the sole to the eye while they sweep', () => {
    for (const move of ['roundhouseL', 'tornadoL'] as const) {
      const { impactAt } = timesOf(move);
      for (let t = impactAt - 0.012; t <= impactAt + 0.05; t += 0.002) {
        const { leg, knee, ankle } = joints(move, t);
        const toe = leg.toe.clone().normalize();
        // The boot's top: up the shin, square to the toes, as `legs.ts` puts it on.
        const top = knee.clone().sub(ankle);
        top.addScaledVector(toe, -top.dot(toe)).normalize();
        expect(top.dot(ankle.clone().negate().normalize()), `${move} at ${(t * 1000).toFixed(0)} ms`).toBeGreaterThan(0);
      }
    }
  });

  it('the tornado has both knees on the picture while they change over', () => {
    let both = 0;
    for (let t = 0; t < 0.17; t += 0.001) {
      const out = pose('tornadoL', t);
      const seen = [out.L, out.R].every(leg => leg.visible && spot(kneeOf(leg.hip, leg.ankle, leg.pole, new THREE.Vector3())).y < 97);
      if (seen) both += 0.001;
    }
    expect(both).toBeGreaterThan(0.045);
  });

  it('the axe rises outside him, comes over, and falls fastest into the hit with the shin in sight', () => {
    const { impactAt } = timesOf('axeKick');
    const y = (t: number): number => joints('axeKick', t).ankleAt.y;
    expect(joints('axeKick', 0.150).ankleAt.x).toBeGreaterThan(56);
    expect(Math.abs(joints('axeKick', impactAt).ankleAt.x - 50)).toBeLessThan(2);
    expect(y(0.177)).toBeLessThan(21);
    expect(y(impactAt) - y(impactAt - 0.015)).toBeGreaterThan((y(impactAt - 0.030) - y(impactAt - 0.045)) * 1.3);
    for (const t of [0.16, 0.18, 0.2, 0.22, impactAt]) {
      const j = joints('axeKick', t);
      expect(j.kneeAt.x - j.ankleAt.x, `at ${t}`).toBeGreaterThan(11);
    }
  });

  it('the spinning back kick shows a folded leg through the turn, then one straight line through the heel, driving into the hit', () => {
    const { impactAt } = timesOf('spinningBackKick');
    for (let t = 0.13; t <= 0.195; t += 0.005) {
      const j = joints('spinningBackKick', t);
      expect(j.ankleAt.x - j.kneeAt.x, `boot clear of the thigh at ${t}`).toBeGreaterThan(14);
    }
    const hit = joints('spinningBackKick', impactAt);
    // (The rig keeps a slight bend at full reach.)
    expect(kneeAngle(hit)).toBeGreaterThan(155);
    expect(Math.abs(hit.ankleAt.x - 50)).toBeLessThan(1.5);
    const reach = (t: number): number => -joints('spinningBackKick', t).ankle.z;
    expect(reach(impactAt) - reach(impactAt - 0.03)).toBeGreaterThan(0.12);
  });

  it('the side kicks show a wedge between thigh and shin, and the boot goes out over the knee', () => {
    for (const move of ['groundSideKick', 'flyingSideKick'] as const) {
      const j = joints(move, 0.15);
      const thigh = new THREE.Vector2((spot(j.hip).x - j.kneeAt.x) * 1.6, spot(j.hip).y - j.kneeAt.y);
      const shin = new THREE.Vector2((j.ankleAt.x - j.kneeAt.x) * 1.6, j.ankleAt.y - j.kneeAt.y);
      expect(Math.abs(Math.atan2(thigh.y, thigh.x) - Math.atan2(shin.y, shin.x)) * 180 / Math.PI, move).toBeGreaterThan(35);
      // Where the boot crosses the knee, it is above it.
      let crossed = false;
      for (let t = 0.17; t < 0.245; t += 0.001) {
        const k = joints(move, t);
        if (Math.abs(k.ankleAt.x - k.kneeAt.x) > 1) continue;
        crossed = true;
        expect(k.kneeAt.y - k.ankleAt.y, move).toBeGreaterThan(6);
      }
      expect(crossed, move).toBe(true);
    }
  });

  it('the flying side kick keeps the other knee in sight until he is hit', () => {
    const { impactAt, liveEnd } = timesOf('flyingSideKick');
    const left = (t: number, hitAt = -1): number => {
      const { L } = pose('flyingSideKick', t, hitAt);
      return L.visible ? spot(kneeOf(L.hip, L.ankle, L.pole, new THREE.Vector3())).y : Infinity;
    };
    for (const t of [0.12, 0.2, impactAt, (impactAt + liveEnd) / 2, liveEnd - 0.005]) expect(left(t), `at ${t}`).toBeLessThan(85);
    expect(left(impactAt + 0.1, impactAt)).toBeGreaterThan(100);
  });

  it('the dive\'s feet land together, and the right leg folds away first', () => {
    const { impactAt } = timesOf('diveKick');
    const at = (t: number, hitAt = -1) => { const o = pose('diveKick', t, hitAt); return { l: spot(o.L.ankle), r: spot(o.R.ankle) }; };
    const hit = at(impactAt);
    expect(Math.abs(hit.l.y - hit.r.y)).toBeLessThan(0.5);
    expect(hit.r.x - hit.l.x).toBeLessThan(8);
    const after = at(impactAt + 0.12, impactAt);
    expect(after.r.y - after.l.y).toBeGreaterThan(5);
  });
});

describe('the keyed curve (core/track.ts)', () => {
  it('goes through its keys, never past them between, and rests at a stop', () => {
    const T = makeTrack([0, 1, 2, 3], [[0], [2], [2.5], [0]], [false, false, true, false]);
    const out = new Float64Array(1);
    for (const [t, v] of [[0, 0], [1, 2], [2, 2.5], [3, 0]] as const) {
      sampleTrack(T, t, out);
      expect(out[0]).toBeCloseTo(v, 9);
    }
    for (let t = 0; t <= 3; t += 0.01) {
      sampleTrack(T, t, out);
      expect(out[0]).toBeGreaterThanOrEqual(-1e-9);
      expect(out[0]).toBeLessThanOrEqual(2.5 + 1e-9);
    }
    sampleTrack(T, 2.001, out);
    expect(Math.abs(out[0]! - 2.5)).toBeLessThan(1e-4);
  });
});
