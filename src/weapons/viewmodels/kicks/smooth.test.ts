/**
 * The flying knee moves smoothly on screen (owner, 2026-12-06: "it's not using keyframes... like a stop-motion picture").
 * `smooth.ts` plays the move frame by frame at 60 and 144 fps and measures each frame's biggest knee or ankle move on the
 * 1440x900 picture, in % of its height.
 *
 * `KICK_SMOOTH_PRINT=1 npx vitest run src/weapons/viewmodels/kicks/smooth.test.ts` prints every kick's numbers.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { KickMove } from '../../../core/gameplay';
import { FLYING_KNEE, timesOf } from '../../melee/kickData';
import { KNEE_TIMES } from './air';
import { KICK_DEFS } from './index';
import { STILL, frameSteps, smoothness } from './smooth';
import { kneeOf } from './solve';
import type { KickFrame, KickOut, LegPose } from './types';

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});

const T = timesOf('flyingKnee');
/**
 * The knee's biggest frame step outside the strike (% of the picture's height). 6 for the slowed knee; made 25 % faster
 * (owner, 2026-12-06), its drop out of the picture after a miss moves 6.82 % a frame at 60 fps. The rise was re-eased to stay
 * under 6 (5.5); the drop could only get there by starting at full speed out of the dead hold, so it keeps its ease-in.
 */
const MAX_STEP = 6.85;

describe('the flying knee moves smoothly, frame by frame', () => {
  for (const fps of [60, 144]) {
    for (const hit of [true, false]) {
      const steps = frameSteps('flyingKnee', fps, hit ? T.impactAt : null);
      const tag = `${fps} fps, ${hit ? 'hit' : 'miss'}`;
      // The strike's own frames: the last 50 ms before the hit, and the frame the hit lands in.
      const strike: [number, number] = [T.impactAt - 0.05, T.impactAt + 1 / fps];

      it(`${tag}: no still frame next to one that jumps more than 5% of the picture`, () => {
        expect(smoothness(steps, 5).stillNextToJump).toBe(0);
      });

      it(`${tag}: no frame moves more than ${MAX_STEP}% of the picture, but the strike's`, () => {
        const s = smoothness(steps, 5, strike);
        expect(s.maxStep, `at ${(s.maxAt * 1000).toFixed(0)} ms`).toBeLessThan(MAX_STEP);
      });

      it(`${tag}: during every transition the knee and foot move every frame`, () => {
        // The rise, float and switch: from the left knee's first frame in the picture to the hit.
        const firstSeen = steps.find(s => s.seen)!.t;
        expect(firstSeen).toBeLessThan(KNEE_TIMES.leftPeak);
        // The drop: from the hold's end to the knee's last frame in the picture.
        const lastSeen = [...steps].reverse().find(s => s.seen)!.t;
        expect(lastSeen).toBeGreaterThan(FLYING_KNEE.holdEnd + 0.1);
        for (const s of steps) {
          const moving = (s.t >= firstSeen && s.t <= T.impactAt) || (s.t > FLYING_KNEE.holdEnd + 1 / fps && s.t <= lastSeen);
          if (moving) expect(s.step, `still at ${(s.t * 1000).toFixed(1)} ms`).toBeGreaterThanOrEqual(STILL);
        }
      });
    }
  }

  it('the hit comes at full drive: the right knee speeds up all through the switch and is fastest as it lands', () => {
    const def = KICK_DEFS.flyingKnee;
    const out: KickOut = { L: newPose(), R: newPose(), dip: 0 };
    const f: KickFrame = { t: 0, u: 0, duration: T.duration, hitT: -1, time: 0, variant: 0, aim: 0 };
    const knee = (t: number): THREE.Vector3 => {
      f.t = t;
      f.u = t / T.duration;
      def.anim(f, out);
      return kneeOf(out.R.hip, out.R.ankle, out.R.pole, new THREE.Vector3());
    };
    const ms = 0.001;
    let prev = 0;
    for (let t = T.chamberEnd + 0.01; t <= T.impactAt + 1e-9; t += ms) {
      const speed = knee(t).distanceTo(knee(t - ms)) / ms;
      expect(speed, `right knee at ${(t * 1000).toFixed(0)} ms`).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = speed;
    }
  });

  if (process.env.KICK_SMOOTH_PRINT) {
    it('prints every kick\'s numbers', () => {
      for (const move of Object.keys(KICK_DEFS) as KickMove[]) {
        const M = timesOf(move);
        const row: string[] = [];
        for (const fps of [60, 144]) {
          for (const hit of [null, M.impactAt]) {
            const s = smoothness(frameSteps(move, fps, hit), 5, [M.impactAt - 0.05, M.impactAt + 1 / fps]);
            row.push(`${fps}${hit === null ? ' miss' : ' hit'}: max ${s.maxStep.toFixed(1)} @${(s.maxAt * 1000).toFixed(0)} still-by-jump ${s.stillNextToJump.toFixed(1)}`);
          }
        }
        console.log(`${move.padEnd(15)} ${row.join(' | ')}`);
      }
    });
  }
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

describe('contact and recovery across the kick set', () => {
  const pose = (move: KickMove, t: number, hitT: number, variant: number, aim: number): KickOut => {
    const out: KickOut = { L: newPose(), R: newPose(), dip: 0 };
    const { duration } = timesOf(move);
    KICK_DEFS[move].anim({ t, time: t, u: t / duration, hitT, duration, variant, aim }, out);
    return out;
  };
  const knee = (leg: LegPose) => kneeOf(leg.hip, leg.ankle, leg.pole, new THREE.Vector3());

  for (const move of Object.keys(KICK_DEFS) as KickMove[]) {
    const { duration, impactAt, liveEnd } = timesOf(move);
    const variants = move.startsWith('wallKick') ? [0, 1, 2, 3] : move === 'ledgeKick' ? [0, 1] : [0];
    it(`${move} takes the hit where it connects and clears the view on time`, () => {
      for (const variant of variants) {
        for (const aim of [-0.35, 0, 0.45]) {
          // Contact can be anywhere in the live window, including partway through a sweep.
          for (let i = 0; i <= 12; i++) {
            const t = impactAt + (liveEnd - impactAt) * i / 12;
            const before = pose(move, t, -1, variant, aim);
            const hit = pose(move, t, 0, variant, aim);
            expect(hit.dip).toBeCloseTo(before.dip, 5);
            for (const side of ['L', 'R'] as const) {
              const a = before[side];
              const b = hit[side];
              expect(a.visible).toBe(b.visible);
              if (!a.visible) continue;
              expect(knee(a).distanceTo(knee(b))).toBeLessThan(0.001);
              expect(a.ankle.distanceTo(b.ankle)).toBeLessThan(0.001);
              expect(a.toe.distanceTo(b.toe)).toBeLessThan(0.001);
            }
            const end = pose(move, duration, duration - t, variant, aim);
            expect(end.dip).toBeCloseTo(0, 5);
          }
        }
      }
    });

    it(`${move} has no large frame jumps outside the strike`, () => {
      for (const fps of [60, 144]) {
        for (const contact of [null, impactAt]) {
          const frames = frameSteps(move, fps, contact);
          const steps = smoothness(frames, 5, [impactAt - 0.05, impactAt + 1 / fps]);
          // Percentage of the screen height traveled by either knee or boot in one frame.
          const limit = move === 'flyingSideKick' ? (fps === 60 ? 12 : 6) : (fps === 60 ? 30 : 22);
          expect(steps.maxStep, `${fps} fps at ${steps.maxAt}s`).toBeLessThan(limit);
        }
      }
    });
  }

  it('enters from the right, chambers left of centre, then drives the spinning heel straight at the aim', () => {
    const move = 'spinningBackKick';
    const { chamberEnd, impactAt } = timesOf(move);
    const leg = (t: number) => pose(move, t, -1, 0, 0).R;
    const chamber = leg(chamberEnd).ankle;
    const end = leg(impactAt).ankle;
    expect(leg(0.08).ankle.x).toBeGreaterThan(0.5);
    expect(knee(leg(0.08)).x).toBeGreaterThan(0);
    expect(chamber.x).toBeLessThan(-0.08);
    const windup = leg(chamberEnd - 0.08).ankle;
    expect(windup.x).toBeLessThan(-0.08);
    expect(chamber.y - windup.y).toBeGreaterThan(0.05);
    expect(chamber.z - windup.z).toBeGreaterThan(0.12);
    for (let i = 0; i <= 36; i++) {
      const p = leg(i * chamberEnd / 36);
      expect(knee(p).x).toBeLessThan(p.ankle.x);
    }
    expect(-end.z).toBeGreaterThan(1.5);
    expect(Math.abs(end.x)).toBeLessThan(0.03);
    const drive = new THREE.Line3(chamber, end);
    for (let i = 1; i < 12; i++) {
      const ankle = leg(chamberEnd + (impactAt - chamberEnd) * i / 12).ankle;
      expect(drive.closestPointToPoint(ankle, true, new THREE.Vector3()).distanceTo(ankle)).toBeLessThan(0.005);
    }
  });

  it('keeps the spinning back kick knee facing with the toes through the fold, thrust and return', () => {
    const move = 'spinningBackKick';
    const { duration, impactAt } = timesOf(move);
    for (const aim of [-0.35, 0, 0.45]) {
      for (const hit of [false, true]) {
        for (let i = 0; i <= 128; i++) {
          const t = i * duration / 128;
          const leg = pose(move, t, hit && t >= impactAt ? t - impactAt : -1, 0, aim).R;
          const joint = knee(leg);
          const shin = joint.clone().sub(leg.ankle);
          // Viewed down the shin, the kneecap and toes should face the same way.
          const front = joint.sub(leg.hip).projectOnPlane(shin);
          const toes = leg.toe.clone().projectOnPlane(shin);
          expect(front.angleTo(toes), `aim ${aim} at ${t}s`).toBeLessThan(Math.PI / 4);
        }
      }
    }
  });

  it('the flying side kick drives further through a hit than the standing version', () => {
    function followThrough(move: 'groundSideKick' | 'flyingSideKick'): number {
      const { impactAt } = timesOf(move);
      const ankle = (dt: number) => pose(move, impactAt + dt, dt, 0, 0).R.ankle;
      return ankle(0.04).distanceTo(ankle(0.09));
    }
    expect(followThrough('flyingSideKick')).toBeGreaterThan(followThrough('groundSideKick') * 1.5);
  });
});
