import { describe, expect, it } from 'vitest';
import { BURN_PLAIN, BURN_POINTS, BurnPointCode, EXTRA_BURN, EXTRA_FIRE, EXTRA_OPEN, EXTRA_TEXELS, FIRE_REACH, fireOpenAt, OPEN_COMMON, SPECK_DEEPEST } from '../characters/anatomy/glsl';
import { BurntFace, burntFaceFor } from '../characters/anatomy/open';
import { aliveOpen, BurnAway, BurnAwayTuning, corpseOpen, corpseOpenTarget, meltOf, speckHole } from './burnBody';

/** A body's extra texels alone, as the bone texture holds them. */
function body(): Float32Array {
  return new Float32Array(EXTRA_TEXELS * 4);
}
const open = (d: Float32Array, f: number): void => {
  d[EXTRA_OPEN * 4 + 1] = f;
};
const caught = (d: Float32Array, x: number, y: number, z: number): void => {
  const o = EXTRA_FIRE * 4;
  d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = 1;
};
const point = (d: Float32Array, slot: number, x: number, y: number, z: number, w: number): void => {
  const o = (EXTRA_BURN + 1 + slot) * 4;
  d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = w;
  d[EXTRA_BURN * 4] = Math.max(d[EXTRA_BURN * 4]!, slot + 1);
};

describe('burn-open progress (stage 3a)', () => {
  it('opens a living man only as he cooks, and never far', () => {
    expect(aliveOpen(0)).toBe(0);
    expect(aliveOpen(0.1)).toBe(0);
    expect(aliveOpen(0.5)).toBeGreaterThan(0.05);
    expect(aliveOpen(1)).toBeCloseTo(BurnAwayTuning.aliveMost, 5);
    expect(aliveOpen(1, 30)).toBe(BurnAwayTuning.aliveCap);
    for (let d = 0; d < 1; d += 0.05) expect(aliveOpen(d + 0.05)).toBeGreaterThanOrEqual(aliveOpen(d));
  });

  it('takes a corpse on to where a body that cooked ends, most of the way by the time its flames die down', () => {
    expect(corpseOpenTarget(1)).toBe(BurnAwayTuning.corpseMost);
    expect(corpseOpenTarget(0)).toBe(BurnAwayTuning.corpseLeast);
    expect(corpseOpenTarget(1)).toBeGreaterThan(0.9);
    const from = 0.4, to = corpseOpenTarget(1);
    expect(corpseOpen(from, to, 0)).toBe(from);
    expect(corpseOpen(from, to, 0.6)).toBeGreaterThan(from + (to - from) * 0.7);
    expect(corpseOpen(from, to, BurnAwayTuning.corpseBy)).toBeCloseTo(to, 6);
    expect(corpseOpen(from, to, 1)).toBeCloseTo(to, 6);
  });

  it('never closes again: a corpse starts from where the living body got', () => {
    const a = new BurnAway();
    a.reset(0, 0.3);
    a.open = 0.45;
    a.toCorpse(0);
    expect(a.from).toBe(0.45);
    expect(a.to).toBeGreaterThanOrEqual(0.45);
    expect(corpseOpen(a.from, a.to, 0)).toBe(0.45);
  });

  it('asks for new places to catch now and then, up to the plain slots, and stops trying', () => {
    const a = new BurnAway();
    a.reset(0, 0);
    const skin = { burnPoints: 0 };
    let asks = 0;
    for (let t = 0; t < 20; t += 0.05) if (a.wantsPoint(t, skin)) asks++;
    expect(asks).toBe(BurnAwayTuning.pointTries);
    a.reset(0, 0);
    expect(a.wantsPoint(5, { burnPoints: BURN_PLAIN })).toBe(false);
    // A stand-in with no burn points (a machine, an old body) is never asked.
    expect(a.wantsPoint(5, {})).toBe(false);
  });
});

describe('burn points (stage 3a)', () => {
  it('open the skin where each caught, on a clock of its own', () => {
    const d = body();
    caught(d, 0, 1.3, 0.1);
    // A second place, 1.4 m away (a foot), caught when the body was 0.3 open.
    point(d, 0, 0.1, 0.05, 0.05, BurnPointCode.plain + 0.3);
    open(d, 0.3);
    const atFoot0 = fireOpenAt(d, 0, 0.1, 0.05, 0.05);
    const nearFirst = fireOpenAt(d, 0, 0, 1.3, 0.1);
    expect(nearFirst).toBeGreaterThan(0.25);
    // Just caught: the foot is only what the first place's spread gives it.
    open(d, 0.55);
    const atFoot = fireOpenAt(d, 0, 0.1, 0.05, 0.05);
    // Without the point the foot would be far less open by now.
    const without = body();
    caught(without, 0, 1.3, 0.1);
    open(without, 0.55);
    expect(atFoot).toBeGreaterThan(fireOpenAt(without, 0, 0.1, 0.05, 0.05) + 0.25);
    expect(atFoot).toBeGreaterThan(atFoot0);
    expect(FIRE_REACH).toBeGreaterThan(1);
  });

  it('give each white phosphorus speck a hole of its own, to the bone and not through, with the rest of the body whole', () => {
    const d = body();
    point(d, BURN_PLAIN, 0.1, 1.2, 0.12, BurnPointCode.speck + 0.06);
    d[EXTRA_BURN * 4 + 1] = 0.06;
    expect(fireOpenAt(d, 0, 0.1, 1.2, 0.12)).toBe(SPECK_DEEPEST);
    expect(fireOpenAt(d, 0, 0.1, 1.2 + 0.03, 0.12)).toBeGreaterThan(0.3);
    expect(fireOpenAt(d, 0, 0.1, 1.2 + 0.2, 0.12)).toBe(0);
    expect(fireOpenAt(d, 0, -0.3, 0.4, 0)).toBe(0);
  });

  it('keep the mask face shut above the neck, unless asked for the skull (its helmet melts all the same)', () => {
    const d = body();
    caught(d, 0, 1.6, 0.1);
    open(d, 0.9);
    d[EXTRA_OPEN * 4 + 2] = BurntFace.mask;
    d[EXTRA_OPEN * 4 + 3] = 1.5;
    expect(fireOpenAt(d, 0, 0, 1.65, 0.1)).toBe(0);
    expect(fireOpenAt(d, 0, 0, 1.65, 0.1, 0.5, false)).toBeGreaterThan(0.9);
    expect(fireOpenAt(d, 0, 0, 1.2, 0.1)).toBeGreaterThan(0.9);
  });

  it('are read by the shaders as the CPU reads them', () => {
    expect(OPEN_COMMON).toContain(`for (int i = 0; i < ${BURN_POINTS}; i++)`);
    expect(OPEN_COMMON).toContain(`op2Extra(${EXTRA_BURN})`);
    expect(OPEN_COMMON).toContain(`min(${SPECK_DEEPEST.toFixed(2)}`);
  });

  it('grow a speck\'s hole from the speck outward over a few seconds, to a cap', () => {
    expect(speckHole(0.02, -0.1)).toBe(0);
    expect(speckHole(0.02, 0)).toBeCloseTo(0.02 * BurnAwayTuning.speckHole[0], 6);
    expect(speckHole(0.02, BurnAwayTuning.speckEat)).toBeCloseTo(0.02 * BurnAwayTuning.speckHole[1], 6);
    expect(speckHole(0.05, 100)).toBe(BurnAwayTuning.speckMost);
  });
});

describe('the burnt face (stage 3a)', () => {
  it('is the same for the same enemy on every screen, and both faces turn up', () => {
    const seen = new Set<number>();
    for (let uid = 1; uid < 200; uid++) {
      expect(burntFaceFor(uid)).toBe(burntFaceFor(uid));
      seen.add(burntFaceFor(uid));
    }
    expect(seen.size).toBe(2);
  });

  it('melts the helmet as the fire opens the top of the head, all of it before the face is open', () => {
    expect(meltOf(0)).toBe(0);
    expect(meltOf(BurnAwayTuning.meltFull)).toBe(1);
    expect(BurnAwayTuning.meltFull).toBeLessThan(0.35);
    expect(meltOf(0.15)).toBeGreaterThan(0);
    expect(meltOf(0.15)).toBeLessThan(1);
  });
});
