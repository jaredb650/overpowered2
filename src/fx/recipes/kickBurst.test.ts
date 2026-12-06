import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { FxCore } from '../core';
import {
  KICK_BURST, KICK_BURST_CAP, KICK_BURST_LIFE, KICK_BURST_PER_FRAME, KICK_BURST_RECORDS, kickBurst, kickBurstScale, makeKickBurstBudget,
} from './kickBurst';

let clock = 10;

function makeCore(): { core: FxCore; time: { elapsed: number } } {
  clock += 100;
  const time = { elapsed: clock, playerElapsed: clock, paused: false, realDt: 1 / 60, slowmo: 1, dt: 1 / 60 };
  const ctx = {
    time,
    physics: { raycastInto: () => false },
    render: { scene: new THREE.Scene(), viewScene: new THREE.Scene(), materials: { patch: () => {} }, decals: { add: () => {} } },
  } as unknown as Ctx;
  return { core: new FxCore(ctx), time };
}

type Ring = { cap: number; deaths: Float64Array; data: Float32Array };
const live = (ring: Ring, now: number): number => {
  let n = 0;
  for (let i = 0; i < ring.cap; i++) if (ring.deaths[i]! > now) n++;
  return n;
};
const chipRings = (core: FxCore): Ring[] => Object.values((core.chips as unknown as { rings: Record<string, Ring> }).rings);
const counts = (core: FxCore) => {
  const now = core.now;
  return {
    smoke: live(core.smoke.ring as unknown as Ring, now),
    waves: live(core.waves.ring as unknown as Ring, now),
    chips: chipRings(core).reduce((n, r) => n + live(r, now), 0),
  };
};
/** The newest air ring's final radius (`aS.x`, record float 12). */
const ringRadius = (core: FxCore): number => {
  const r = core.waves.ring as unknown as Ring & { stride?: number };
  let best = -1, at = -1;
  for (let i = 0; i < r.cap; i++) if (r.deaths[i]! > best) { best = r.deaths[i]!; at = i; }
  return r.data[at * 16 + 12]!;
};

const AT = new THREE.Vector3(0, 1.2, -2);
const FWD = new THREE.Vector3(0, 0, -1);

describe('the hard kick\'s impact burst', () => {
  it('draws a pop, a puff of dust, one air ring and some grit, inside its record cap', () => {
    const { core } = makeCore();
    expect(kickBurst(core, AT, FWD, 18, makeKickBurstBudget())).toBe(true);
    const c = counts(core);
    expect(c.waves).toBe(1);
    expect(c.smoke).toBe(1 + KICK_BURST.dust);
    expect(c.chips).toBe(KICK_BURST.grit);
    expect(c.smoke + c.waves + c.chips).toBeLessThanOrEqual(KICK_BURST_RECORDS);
  });

  it('is sized by the throw speed: 1.5 m across at 18 m/s, bigger for a harder throw, clamped', () => {
    expect(kickBurstScale(18)).toBe(1);
    expect(kickBurstScale(5)).toBe(KICK_BURST.minScale);
    expect(kickBurstScale(60)).toBe(KICK_BURST.maxScale);
    const a = makeCore();
    kickBurst(a.core, AT, FWD, 18, makeKickBurstBudget());
    expect(ringRadius(a.core) * 2).toBeCloseTo(1.5, 5);
    const b = makeCore();
    kickBurst(b.core, AT, FWD, 28, makeKickBurstBudget());
    expect(ringRadius(b.core)).toBeGreaterThan(ringRadius(a.core) * 1.4);
    expect(counts(b.core).chips).toBeGreaterThan(KICK_BURST.grit);
    expect(KICK_BURST.ringLife).toBeCloseTo(0.12, 9);
  });

  it('is capped: at most a few a frame, and at most KICK_BURST_CAP alive; a burst done frees its place', () => {
    const { core, time } = makeCore();
    const budget = makeKickBurstBudget();
    let drawn = 0;
    for (let i = 0; i < 10; i++) if (kickBurst(core, AT, FWD, 20, budget)) drawn++;
    expect(drawn).toBe(KICK_BURST_PER_FRAME);
    // Over the next frames the live cap holds.
    for (let f = 0; f < 6; f++) {
      time.elapsed += 1 / 60;
      for (let i = 0; i < 10; i++) if (kickBurst(core, AT, FWD, 20, budget)) drawn++;
    }
    expect(drawn).toBe(KICK_BURST_CAP);
    time.elapsed += KICK_BURST_LIFE + 0.01;
    expect(kickBurst(core, AT, FWD, 20, budget)).toBe(true);
  });

  it('never allocates: the same ring arrays before and after a storm of bursts', () => {
    const { core, time } = makeCore();
    const before = [core.smoke.ring.data, core.waves.ring.data, ...chipRings(core).map(r => r.data)];
    const budget = makeKickBurstBudget();
    for (let i = 0; i < 300; i++) {
      time.elapsed += 1 / 30;
      kickBurst(core, AT, FWD, 12 + (i % 20), budget);
    }
    const after = [core.smoke.ring.data, core.waves.ring.data, ...chipRings(core).map(r => r.data)];
    after.forEach((d, i) => expect(d).toBe(before[i]));
  });
});
