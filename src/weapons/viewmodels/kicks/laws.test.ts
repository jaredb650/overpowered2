/**
 * The nine laws of a kick (kicks-and-parkour plan 5), measured from each move's animation (`metrics.ts`). A move in its
 * family's `DONE` list must obey them all; every other move is a `todo` until its animation job adds it.
 *
 * `KICK_LAWS_PRINT=kick,diveKick npx vitest run src/weapons/viewmodels/kicks/laws.test.ts` prints those moves' numbers.
 */
import { describe, expect, it } from 'vitest';
import type { KickMove } from '../../../core/gameplay';
import { TAU } from '../../../core/math';
import { SPINNING_BACK_KICK } from '../../melee/kickData';
import { KICK_DEFS, KICK_DONE } from './index';
import { LAW_LIMITS, formatMetrics, lawFailures, measure } from './metrics';

const ALL = Object.keys(KICK_DEFS) as KickMove[];
const DONE = new Set<KickMove>([...KICK_DONE.ground, ...KICK_DONE.air, ...KICK_DONE.parkour]);

describe('the nine laws of a kick', () => {
  it('measures every move from its animation alone, with finite numbers for every shown leg', () => {
    for (const move of ALL) {
      const m = measure(move);
      expect(m.move).toBe(move);
      // The hop and the spring-off draw no leg yet: nothing to measure but the cues.
      if (move === 'hopOver' || move === 'springOff') continue;
      for (const key of ['kneeRise', 'hold', 'extendTime', 'extendPath', 'peakSpeed', 'impactError', 'loadHit', 'loadMiss',
        'maxJump', 'gunClear', 'thighClear', 'shinClear', 'ankleClear'] as const) {
        expect(Number.isFinite(m[key]), `${move} ${key}`).toBe(true);
      }
    }
  });

  it('law 8 applies camera caps per move, allowing a full yaw only on the spinning back kick', () => {
    const peakYaw = TAU + 30 * Math.PI / 180;
    for (const move of ALL) {
      const m = measure(move);
      const sweep = move === 'legSweepL' || move === 'legSweepR';
      const wall = move === 'wallKickL' || move === 'wallKickR';
      expect(m.camPitchLimit, move).toBe(move === 'flyingKnee' ? 0.45 : sweep ? 0.18 : wall ? 0.14 : LAW_LIMITS.camPitch);
      expect(m.camYawLimit, move).toBe(move === 'spinningBackKick' ? peakYaw : sweep ? 0.44 : wall ? 0.34 : LAW_LIMITS.camYaw);
    }
    expect(LAW_LIMITS.camPitch).toBe(0.08);
    expect(LAW_LIMITS.camYaw).toBe(0.18);
    const spin = KICK_DEFS.spinningBackKick.cues.find(q => q.camTurn);
    expect(spin?.at).toBe(0);
    expect(spin?.camTurn?.slice(1)).toEqual([peakYaw, SPINNING_BACK_KICK.impactAt, 'spin', SPINNING_BACK_KICK.chamberEnd]);
    // The owner's knee: a 6 degree dip, 8 up on the drive, 10 more following the man: 0.42 rad, inside its own cap...
    const owner = (6 + 8 + 10) * Math.PI / 180;
    const pitchLine = (m: ReturnType<typeof measure>) => lawFailures(m).filter(l => l.startsWith('8 cam pitch'));
    expect(pitchLine({ ...measure('flyingKnee'), camPitch: owner })).toEqual([]);
    // ...and over everyone else's.
    expect(pitchLine({ ...measure('diveKick'), camPitch: owner })).toHaveLength(1);
    expect(pitchLine({ ...measure('flyingKnee'), camPitch: 0.5 })).toHaveLength(1);
    // The owner's sweep: about 10 degrees down and 25 of yaw with the boot, inside its own caps and over everyone else's.
    const yawLine = (m: ReturnType<typeof measure>) => lawFailures(m).filter(l => l.startsWith('8 cam yaw'));
    const sweep = measure('legSweepR');
    expect(sweep.camPitch).toBeCloseTo(10 * Math.PI / 180, 2);
    expect(sweep.camYaw).toBeCloseTo(25 * Math.PI / 180, 2);
    expect(pitchLine(sweep)).toEqual([]);
    expect(yawLine(sweep)).toEqual([]);
    expect(yawLine({ ...measure('roundhouseR'), camYaw: sweep.camYaw })).toHaveLength(1);
    expect(pitchLine({ ...measure('roundhouseR'), camPitch: sweep.camPitch })).toHaveLength(1);
    // The owner's wall kick: the chop turns the view 15 to 20 degrees with the sweep and about 6 down, inside its own caps.
    for (const move of ['wallKickL', 'wallKickR'] as const) {
      const m = measure(move);
      expect(m.camYaw * 180 / Math.PI, move).toBeGreaterThanOrEqual(15);
      expect(m.camYaw * 180 / Math.PI, move).toBeLessThanOrEqual(20);
      expect(yawLine(m), move).toEqual([]);
      expect(pitchLine(m), move).toEqual([]);
      const chop = KICK_DEFS[move].cues.find(q => q.camTurn)!;
      const down = -(chop.camTurn![0] + (chop.cam?.[0] ?? 0)) * 180 / Math.PI;
      expect(down, move).toBeGreaterThan(5);
      expect(down, move).toBeLessThan(7);
      expect(yawLine({ ...measure('roundhouseR'), camYaw: m.camYaw })).toHaveLength(1);
    }
    // The chop turns the way the leg sweeps: mirrored for the two sides.
    const tl = KICK_DEFS.wallKickL.cues.find(q => q.camTurn)!.camTurn!;
    const tr = KICK_DEFS.wallKickR.cues.find(q => q.camTurn)!.camTurn!;
    expect(tl[1]).toBeCloseTo(-tr[1], 9);
  });

  it('requires the axe to start extended and actually descend through the target', () => {
    const axe = measure('axeKick');
    expect(axe.kind).toBe('axe');
    expect(lawFailures({ ...axe, fold: 0.5 })).toEqual([expect.stringContaining('straight leg')]);
    expect(lawFailures({ ...axe, drop: 0 })).toEqual([expect.stringContaining('heel drop')]);
  });

  it('the stomp is kept as it is: in no family\'s DONE list', () => {
    expect(DONE.has('stomp')).toBe(false);
  });

  const print = (process.env.KICK_LAWS_PRINT ?? '').split(',').filter(Boolean) as KickMove[];
  if (print.length > 0) {
    it('prints the numbers asked for', () => {
      for (const move of print) console.log(formatMetrics(measure(move)));
    });
  }

  for (const move of ALL) {
    if (!DONE.has(move)) {
      it.todo(`${move} obeys the nine laws`);
      continue;
    }
    it(`${move} obeys the nine laws`, () => {
      expect(lawFailures(measure(move))).toEqual([]);
    });
  }
});
