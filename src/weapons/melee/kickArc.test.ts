/**
 * The sweeping kicks' boot table (`kickArc.ts`) against the pose function the viewmodel draws, and the straight kicks'
 * full reach against `impactAt` (owner playtest 2026-12-05: a man was swept while the boot was still in the corner).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { KickMove } from '../../core/gameplay';
import { KICK_DEFS } from '../viewmodels/kicks';
import { measure } from '../viewmodels/kicks/metrics';
import { kneeOf } from '../viewmodels/kicks/solve';
import type { KickFrame, KickOut, LegPose } from '../viewmodels/kicks/types';
import { ARC_MOVES, ARC_RATE, arcCross, arcTimeOf, bootArcOf } from './kickArc';
import { timesOf } from './kickData';

const FRAME = 1 / 60;
const DEG = Math.PI / 180;

const leg = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});

/** The boot's bearing straight from the pose function at time `t` (miss path). */
function poseBearing(move: KickMove, t: number): number {
  const T = timesOf(move);
  const out: KickOut = { L: leg(), R: leg(), dip: 0 };
  const f: KickFrame = { t, u: t / T.duration, duration: T.duration, hitT: -1, time: t, variant: 0, aim: 0 };
  KICK_DEFS[move].anim(f, out);
  const a = out[KICK_DEFS[move].law.leg].ankle;
  return Math.atan2(a.x, -a.z);
}

/** The first time from `from` the pose's own bearing crosses `bearing`, at 4 kHz. */
function poseCross(move: KickMove, from: number, bearing: number): number {
  const T = timesOf(move);
  let prev = poseBearing(move, from);
  for (let t = from + 0.00025; t <= T.liveEnd + 1e-9; t += 0.00025) {
    const b = poseBearing(move, t);
    if ((prev - bearing) * (b - bearing) <= 0) return t;
    prev = b;
  }
  return -1;
}

describe('the sweeping kicks\' boot table (kickArc.ts)', () => {
  it('is made from the pose function: every step\'s bearing is the drawn boot\'s', () => {
    for (const move of ARC_MOVES) {
      const arc = bootArcOf(move)!;
      for (let i = 0; i < arc.bearing.length; i += 7) {
        expect(arc.bearing[i]!, `${move} step ${i}`).toBeCloseTo(poseBearing(move, i / ARC_RATE), 4);
      }
    }
  });

  it('a right leg sweep reaches the man ahead before the man on its right, each when the drawn boot passes him (within a frame)', () => {
    const ahead = arcTimeOf('legSweepR', 0);
    const right = arcTimeOf('legSweepR', 30 * DEG);
    const arc = bootArcOf('legSweepR')!;
    expect(ahead).toBeGreaterThan(timesOf('legSweepR').impactAt + 0.05);
    expect(right).toBeGreaterThan(ahead + 0.02);
    expect(Math.abs(ahead - poseCross('legSweepR', arc.from, 0))).toBeLessThan(FRAME);
    expect(Math.abs(right - poseCross('legSweepR', arc.from, 30 * DEG))).toBeLessThan(FRAME);
    // The left sweep is its mirror.
    expect(arcTimeOf('legSweepL', -30 * DEG)).toBeCloseTo(right, 3);
  });

  it('never reaches a man past the arc\'s end or behind its start', () => {
    for (const move of ARC_MOVES) {
      const side = move.endsWith('R') ? 1 : -1;
      expect(arcTimeOf(move, side * 75 * DEG), move).toBe(-1);
      expect(arcTimeOf(move, -side * 75 * DEG), move).toBe(-1);
      expect(arcTimeOf(move, side * 150 * DEG), move).toBe(-1);
    }
  });

  it('a man the kicker flies past meets the boot even when they pass each other between two frames (tornado)', () => {
    const arc = bootArcOf('tornadoR')!;
    // Boot and man cross inside one 60 fps frame: the boot sweeps right while the man drifts left across the view.
    const tm = timesOf('tornadoR').impactAt;
    const boot = arc.bearing[Math.round(tm * ARC_RATE)]!;
    const t0 = tm - FRAME / 2;
    const t1 = tm + FRAME / 2;
    // Judged at one bearing (his at t1, already left of where the boot is at t0) the frame misses him...
    const b1 = boot - 18 * DEG;
    const b0 = boot + 18 * DEG;
    expect(arcCross(arc, t0, t1, b1, 0)).toBe(-1);
    // ...swept from where he was at t0 to where he is at t1, the boot meets him inside the frame.
    const hit = arcCross(arc, t0, t1, b1, 0, b0);
    expect(hit).toBeGreaterThan(t0);
    expect(hit).toBeLessThanOrEqual(t1 + 1e-9);
    // A man behind, crossing straight back across +-180 degrees, is never met at the front.
    expect(arcCross(arc, arc.from, arc.to, -179 * DEG, 0, 179 * DEG)).toBe(-1);
  });

  it('the boot only counts once it is out past the chamber', () => {
    for (const move of ARC_MOVES) {
      const arc = bootArcOf(move)!;
      expect(arc.from, move).toBeGreaterThanOrEqual(timesOf(move).chamberEnd);
      expect(arc.reach[Math.round(arc.from * ARC_RATE)]!, move).toBeGreaterThanOrEqual(0.6 - 1e-6);
    }
  });
});

describe('the straight kicks strike at full reach', () => {
  it.each(['backKick', 'slideTackle'] as const)('%s: the foot (or knee) is fully out at impactAt, within one frame', move => {
    expect(Math.abs(measure(move).impactError)).toBeLessThanOrEqual(FRAME);
  });

  it.each(['kick', 'groundKnee', 'diveKick', 'groundSideKick', 'flyingSideKick', 'spinningBackKick'] as const)(
    '%s: all but out at impactAt, and never pulling back as it lands (it goes on pushing through him)', move => {
      const { chamberEnd, impactAt } = timesOf(move);
      const out: KickOut = { L: leg(), R: leg(), dip: 0 };
      const at = (t: number): THREE.Vector3 => {
        KICK_DEFS[move].anim({ t, u: 0, duration: timesOf(move).duration, hitT: -1, time: t, variant: 0, aim: 0 }, out);
        return move === 'groundKnee' ? kneeOf(out.R.hip, out.R.ankle, out.R.pole, new THREE.Vector3()) : out.R.ankle.clone();
      };
      // A knee's way is up, a foot's away from the eye.
      const reach = (t: number): number => (move === 'groundKnee' ? at(t).y : -at(t).z);
      const from = reach(move === 'groundKnee' ? chamberEnd : impactAt - 0.08);
      let far = -Infinity;
      for (let t = impactAt; t <= impactAt + 0.05; t += 0.002) far = Math.max(far, reach(t));
      expect((reach(impactAt) - from) / (far - from)).toBeGreaterThan(move === 'groundKnee' ? 0.6 : 0.75);
      expect(reach(impactAt)).toBeGreaterThan(reach(impactAt - 0.01));
    });
});
