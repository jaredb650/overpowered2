import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { FxCore } from '../core';
import {
  KICK_BURST, KICK_BURST_CAP, KICK_BURST_LIFE, KICK_BURST_PER_FRAME, KICK_BURST_RECORDS, kickBurst, kickBurstScale, makeKickBurstBudget,
} from './kickBurst';
import { KNEE_BOOM, kneeBoom } from './explosions';

let clock = 10;

function makeCore(floorY?: number): { core: FxCore; time: { elapsed: number } } {
  clock += 100;
  const time = { elapsed: clock, playerElapsed: clock, paused: false, realDt: 1 / 60, slowmo: 1, dt: 1 / 60 };
  const ctx = {
    time,
    physics: {
      raycastInto: (_origin: THREE.Vector3, _dir: THREE.Vector3, maxDist: number, _mask: number, out: { point: THREE.Vector3; normal: THREE.Vector3; distance: number }) => {
        if (floorY === undefined) return false;
        const d = _origin.y - floorY;
        if (d < 0 || d > maxDist) return false;
        out.point.set(_origin.x, floorY, _origin.z);
        out.normal.set(0, 1, 0);
        out.distance = d;
        return true;
      },
    },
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
    walls: live(core.walls.ring as unknown as Ring, now),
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

describe('the flying knee\'s shockwave (kneeBoom)', () => {
  it('emits one ease-out shockwall on realWalls (4.5 m across in 0.12 s real time, fades out by 0.25 s, refraction 1.2, warmth 0.2)', () => {
    const { core } = makeCore(0);
    const pt = new THREE.Vector3(1.5, 1.0, -3.0);
    kneeBoom(core, pt);
    expect(live(core.realWalls.ring as unknown as Ring, core.realNow)).toBe(1);
    expect(counts(core).walls).toBe(0);
    const d = core.realWalls.ring.data;
    expect(d[0]).toBeCloseTo(1.5, 5);
    expect(d[1]).toBeCloseTo(1.0, 5);
    expect(d[2]).toBeCloseTo(-3.0, 5);
    // Negative speed encodes ease-out expand time (-0.12 s); reach is 2.25 m radius (4.5 m diameter).
    expect(d[4]).toBeCloseTo(-KNEE_BOOM.expand, 5);
    expect(d[5]).toBeCloseTo(KNEE_BOOM.reach, 5);
    expect(d[5]! * 2).toBe(4.5);
    expect(d[7]).toBeCloseTo(KNEE_BOOM.refraction, 5);
    expect(d[10]).toBeCloseTo(KNEE_BOOM.life, 5);
    expect(d[11]).toBeCloseTo(KNEE_BOOM.warmth, 5);
    // Within 1.2 m of floor (1.0 m above floor 0): 2 floor dust rings (14 + 20 = 34 puffs).
    expect(counts(core).smoke).toBe(34);
  });

  it('skips floor dust rings when the contact point is more than 1.2 m above the floor', () => {
    const { core } = makeCore(0);
    kneeBoom(core, new THREE.Vector3(0, 1.8, -2));
    expect(live(core.realWalls.ring as unknown as Ring, core.realNow)).toBe(1);
    expect(counts(core).smoke).toBe(0);
  });

  it('runs on real time (realNow) even when world slow-mo is 0.01x', () => {
    const { core } = makeCore(0);
    const t = core.ctx.time as unknown as { slowmo: number; scale: number; realDt: number; elapsed: number };
    t.slowmo = 0.01;
    t.scale = 0.01;
    t.realDt = 1 / 60;
    kneeBoom(core, new THREE.Vector3(0, 1, -2));
    kickBurst(core, new THREE.Vector3(0, 1, -2), FWD, 60, makeKickBurstBudget());
    expect(live(core.realWalls.ring as unknown as Ring, core.realNow)).toBe(1);
    expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(1);
    expect(counts(core).waves).toBe(0);
    // Advance 0.30 s real time (18 frames) while world time barely moves (0.003 s):
    // shockwall finishes at 0.25 s, while the flying-knee air ring holds through the slow-mo beat.
    for (let i = 0; i < 18; i++) {
      t.elapsed += t.realDt * t.slowmo;
      core.realNow += t.realDt;
      core.realWalls.sync(core.realNow);
      core.realWaves.sync(core.realNow);
    }
    expect(core.realNow).toBeCloseTo(0.3, 4);
    expect(live(core.realWalls.ring as unknown as Ring, core.realNow)).toBe(0);
    expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(1);

    // Still alive 0.80 s real time after contact (F prompt window).
    for (let i = 0; i < 30; i++) {
      t.elapsed += t.realDt * t.slowmo;
      core.realNow += t.realDt;
      core.realWaves.sync(core.realNow);
    }
    expect(core.realNow).toBeCloseTo(0.8, 4);
    expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(1);

    // Without F, fades out on its own by 1.5 s real time.
    for (let i = 0; i < 45; i++) {
      t.elapsed += t.realDt * t.slowmo;
      core.realNow += t.realDt;
      core.realWaves.sync(core.realNow);
    }
    expect(core.realNow).toBeCloseTo(1.55, 4);
    expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(0);
    expect(core.realWaves.ring.active).toBe(false);
  });

  it('holds the flying-knee shock ring through 0.8 s, fades it within 0.35 s after F, and keeps normal kicks at 0.12 s', () => {
    // 1. Flying-knee slow-mo path: 0.35 s ease-out expand, 1.5 s total hold, survives despawnImpactCapture, fades out in 0.3 s on F.
    {
      const { core } = makeCore(0);
      const t = core.ctx.time as unknown as { slowmo: number; scale: number; realDt: number; elapsed: number };
      t.slowmo = 0.01;
      t.scale = 0.01;
      t.realDt = 1 / 60;

      const tag = core.beginImpactCapture();
      kickBurst(core, AT, FWD, 150, makeKickBurstBudget());
      core.endImpactCapture(tag);
      core.realWaves.sync(core.realNow);

      const d = core.realWaves.ring.data;
      expect(d[7]).toBeCloseTo(KICK_BURST.slowRingLife, 5); // 1.5 s total life
      expect(d[11]).toBeGreaterThanOrEqual(KICK_BURST.ringAlpha);
      expect(d[11]).toBeLessThanOrEqual(0.7);
      expect(d[12]).toBeCloseTo(KICK_BURST.ringRadius * KICK_BURST.maxScale, 5); // same final radius
      expect(d[13]).toBeCloseTo(KICK_BURST.ringBand, 5); // same band 0.14
      expect(d[14]).toBeCloseTo(-KICK_BURST.slowRingExpand, 5); // -0.35 s held ease-out expand

      // Advance 0.45 s real time (past expand, while F prompt is up): ring is alive at full size.
      for (let i = 0; i < 27; i++) {
        t.elapsed += t.realDt * t.slowmo;
        core.realNow += t.realDt;
        core.realWaves.sync(core.realNow);
      }
      expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(1);

      // Press F: Round-8 despawn kills smoke/chips immediately, but leaves the shock ring alive for fadeImpactRings (0.3 s).
      core.despawnImpactCapture(tag);
      expect(counts(core).smoke).toBe(0);
      expect(counts(core).chips).toBe(0);
      expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(1);

      const faded = core.fadeImpactRings(tag, KICK_BURST.slowRingBlinkFade);
      expect(faded).toBe(1);
      core.realWaves.sync(core.realNow);

      // Still visible briefly on arrival (0.10 s after F).
      for (let i = 0; i < 6; i++) {
        core.realNow += t.realDt;
        core.realWaves.sync(core.realNow);
      }
      expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(1);

      // Gone within 0.35 s of F (at +0.317 s total after F).
      for (let i = 0; i < 13; i++) {
        core.realNow += t.realDt;
        core.realWaves.sync(core.realNow);
      }
      expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(0);
      expect(core.realWaves.ring.active).toBe(false);
    }

    // 2. Normal kicks (scale === 1): unchanged 0.12 s air ring on core.waves.
    {
      const { core, time } = makeCore(0);
      (core.ctx.time as unknown as { scale: number }).scale = 1;
      kickBurst(core, AT, FWD, 24, makeKickBurstBudget());
      expect(live(core.waves.ring as unknown as Ring, core.now)).toBe(1);
      expect(live(core.realWaves.ring as unknown as Ring, core.realNow)).toBe(0);
      const d = core.waves.ring.data;
      expect(d[7]).toBeCloseTo(0.12, 5);
      expect(d[11]).toBeCloseTo(KICK_BURST.ringAlpha, 5);
      expect(d[14]).toBeCloseTo(1, 5);

      time.elapsed += 0.13;
      core.waves.sync(core.now);
      expect(live(core.waves.ring as unknown as Ring, core.now)).toBe(0);
    }
  });
});
