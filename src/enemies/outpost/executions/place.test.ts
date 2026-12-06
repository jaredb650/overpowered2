import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { StepMemo, carryPath, findSpot, kickLane, legAt, pathHeight, playerBlocked, stepPoint, stepsClear, type PlaceWorld, type Placement } from './place';
import { sampleSteps, type StepKey } from './scene';

/** A flat floor at y 0 and axis-aligned solid boxes. */
function world(boxes: THREE.Box3[] = [], floor = (_x: number, _z: number) => 0): PlaceWorld {
  const inside = (p: THREE.Vector3, r: number) => boxes.some(b => b.distanceToPoint(p) < r);
  return {
    overlapCapsule(c, r, half) {
      for (let y = -half; y <= half; y += 0.1) if (inside(new THREE.Vector3(c.x, c.y + y, c.z), r)) return true;
      return false;
    },
    raycastInto(o, d, max, _mask, out) {
      for (let t = 0; t <= max; t += 0.02) {
        const p = o.clone().addScaledVector(d, t);
        if (inside(p, 0.001)) { out.distance = t; out.point.copy(p); return true; }
        if (d.y < -0.5 && p.y <= floor(p.x, p.z)) { out.distance = t; out.point.set(p.x, floor(p.x, p.z), p.z); return true; }
      }
      return false;
    },
    sweepCapsule(from, r, _half, motion) {
      const len = motion.length();
      for (let t = 0; t <= len; t += 0.05) if (inside(from.clone().addScaledVector(motion, t / len), r)) return { fraction: t / len };
      return null;
    },
  };
}
const out = (): Placement => ({ spot: new THREE.Vector3(), victim: new THREE.Vector3(), yaw: 0 });

describe('placing the two bodies (spec section 5)', () => {
  it('on open floor: the player\'s own side, at the framing distance, facing him', () => {
    const o = out();
    expect(findSpot(world(), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 2), 0.56, o)).toBe(true);
    expect(o.spot.distanceTo(new THREE.Vector3(0, 0, 0.56))).toBeLessThan(1e-6);
    // Facing -Z, toward him.
    expect(o.yaw).toBeCloseTo(0, 6);
  });
  it('a post where the player would stand: another angle round him, with a clear way there', () => {
    const o = out();
    const post = new THREE.Box3(new THREE.Vector3(-0.15, 0, 0.45), new THREE.Vector3(0.15, 3, 0.7));
    expect(findSpot(world([post]), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 3), 0.56, o)).toBe(true);
    expect(Math.abs(o.spot.x)).toBeGreaterThan(0.3);
  });
  it('a wall between the two: no way to glide there, so no spot', () => {
    const o = out();
    const wall = new THREE.Box3(new THREE.Vector3(-2, 0, 0.9), new THREE.Vector3(2, 3, 1.2));
    expect(findSpot(world([wall]), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 3), 0.56, o)).toBe(false);
  });
  it('boxed in on every side: no spot, so no prompt', () => {
    const o = out();
    const walls = [
      new THREE.Box3(new THREE.Vector3(-3, 0, 0.5), new THREE.Vector3(3, 3, 1)),
      new THREE.Box3(new THREE.Vector3(-3, 0, -1), new THREE.Vector3(3, 3, -0.5)),
      new THREE.Box3(new THREE.Vector3(0.5, 0, -1), new THREE.Vector3(1, 3, 1)),
      new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(-0.5, 3, 1)),
    ];
    expect(findSpot(world(walls), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 3), 0.56, o)).toBe(false);
  });
  it('a floor more than one step from his: not there', () => {
    const o = out();
    const ledge = (_x: number, z: number) => (z > 0.3 ? -1 : 0);
    expect(findSpot(world([], ledge), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -1, 3), 0.56, o)).toBe(true);
    expect(o.spot.z).toBeLessThan(0.3);
  });
  it('the kick lane: away from the player, or toward his friends within 75 degrees; none through a wall', () => {
    const d = new THREE.Vector3();
    const v = new THREE.Vector3(0, 0, 0);
    expect(kickLane(world(), v, new THREE.Vector3(0, 0, 0.56), 1.2, [], d)).toBe(true);
    expect(d.z).toBeCloseTo(-1, 6);
    const friends = [new THREE.Vector3(-6, 1.2, -10), new THREE.Vector3(-5, 1.2, -11)];
    expect(kickLane(world(), v, new THREE.Vector3(0, 0, 0.56), 1.2, friends, d)).toBe(true);
    expect(d.x).toBeLessThan(-0.3);
    const wall = new THREE.Box3(new THREE.Vector3(-4, 0, -3), new THREE.Vector3(4, 3, -2.5));
    expect(kickLane(world([wall]), v, new THREE.Vector3(0, 0, 0.56), 1.2, [], d)).toBe(false);
  });
});

describe('a scene whose player moves: every step key free (katana plan E1.5, C4)', () => {
  // The draw: 2.9 m on past him, 0.45 m to his right, from a spot 1.4 m in front of him.
  const DASH: readonly StepKey[] = [{ t: 0.38, fwd: 0, right: 0 }, { t: 0.5, fwd: 2.9, right: -0.45, ease: 'out' }];
  const him = new THREE.Vector3(0, 0, 0);
  const player = new THREE.Vector3(0, 0, 2.5);

  it('a step key is forward and right of the spot, the way the player faces there', () => {
    const p = stepPoint(new THREE.Vector3(0, 0, 1.4), 0, 2.9, -0.45, new THREE.Vector3());
    expect(p.x).toBeCloseTo(-0.45, 6);
    expect(p.z).toBeCloseTo(1.4 - 2.9, 6);
    // Facing +X (yaw -pi/2): forward is +X, right is +Z.
    const q = stepPoint(new THREE.Vector3(), -Math.PI / 2, 1, 1, new THREE.Vector3());
    expect(q.x).toBeCloseTo(1, 6);
    expect(q.z).toBeCloseTo(1, 6);
  });

  it('on open floor: placed, on the player\'s own side', () => {
    const o = out();
    expect(findSpot(world(), him, player, 1.4, o, true, DASH)).toBe(true);
    expect(o.spot.distanceTo(new THREE.Vector3(0, 0, 1.4))).toBeLessThan(1e-6);
    expect(stepsClear(world(), o.spot, o.yaw, DASH)).toBe(true);
  });

  it('a wall 1.0 m behind him: the end spot does not fit, so that side is refused', () => {
    const wall = new THREE.Box3(new THREE.Vector3(-3, 0, -1.2), new THREE.Vector3(3, 3, -1.0));
    expect(stepsClear(world([wall]), new THREE.Vector3(0, 0, 1.4), 0, DASH)).toBe(false);
  });

  it('a post across the path (but clear at every key): the waist-high sweep refuses it', () => {
    const post = new THREE.Box3(new THREE.Vector3(-0.5, 0, 0.3), new THREE.Vector3(-0.3, 3, 0.5));
    const w = world([post]);
    // Neither key's capsule touches it.
    expect(w.overlapCapsule(new THREE.Vector3(0, 0.96, 1.4), 0.45, 0.45)).toBe(false);
    expect(stepsClear(w, new THREE.Vector3(0, 0, 1.4), 0, DASH)).toBe(false);
  });

  it('the man himself never blocks it: only the world counts (no body in a PlaceWorld)', () => {
    expect(stepsClear(world(), new THREE.Vector3(0, 0, 1.4), 0, DASH)).toBe(true);
  });

  it('a floor more than one step away at a key: refused', () => {
    const pit = (x: number, z: number) => (z < -1 ? -0.6 : 0) + x * 0;
    expect(stepsClear(world([], pit), new THREE.Vector3(0, 0, 1.4), 0, DASH)).toBe(false);
    const step = (x: number, z: number) => (z < -1 ? 0.3 : 0) + x * 0;
    expect(stepsClear(world([], step), new THREE.Vector3(0, 0, 1.4), 0, DASH)).toBe(true);
  });

  it('every side blocked: no spot at all, so the scene is not offered', () => {
    // Boxes all round 1.5 m out: every dash ends in one.
    const ring = [
      new THREE.Box3(new THREE.Vector3(-3, 0, -3), new THREE.Vector3(3, 3, -1.45)),
      new THREE.Box3(new THREE.Vector3(-3, 0, 1.45 + 1.4), new THREE.Vector3(3, 3, 5)),
      new THREE.Box3(new THREE.Vector3(-3, 0, -3), new THREE.Vector3(-1.45, 3, 5)),
      new THREE.Box3(new THREE.Vector3(1.45, 0, -3), new THREE.Vector3(3, 3, 5)),
    ];
    expect(findSpot(world(ring), him, new THREE.Vector3(0, 0, 1.6), 1.4, out(), false, DASH)).toBe(false);
    // The same room with no steps: a spot is found (it is the dash that does not fit).
    expect(findSpot(world(ring), him, new THREE.Vector3(0, 0, 1.6), 1.4, out(), false)).toBe(true);
  });
});

describe('the carried path, as the carry really moves (review fix 1 and 4)', () => {
  const DASH: readonly StepKey[] = [{ t: 0.38, fwd: 0, right: 0 }, { t: 0.5, fwd: 2.9, right: -0.45, ease: 'out' }];
  const spot = new THREE.Vector3(0, 0, 1.4);
  /** Where the carry puts the feet at `t` from a profile (index.ts `carryPoint` after the glide). */
  function carried(w: PlaceWorld, heights: number[], legs: number[], t: number): THREE.Vector3 {
    const st = sampleSteps(DASH, t, new THREE.Vector3());
    const at = stepPoint(spot, 0, st.x, st.z, new THREE.Vector3());
    const leg = { leg: 0, frac: 0 };
    legAt(DASH, t, leg);
    at.y = pathHeight(heights, legs, leg.leg, leg.frac);
    void w;
    return at;
  }

  it('a narrow post beside the path (clear of every key) is refused: the capsule is tested all along it', () => {
    // The review's post: full height, x 0.10 to 0.20, z -0.05 to 0.05.
    const post = new THREE.Box3(new THREE.Vector3(0.1, 0, -0.05), new THREE.Vector3(0.2, 3, 0.05));
    const w = world([post]);
    expect(carryPath(w, spot, 0, DASH, null, null)).toBe(false);
    expect(stepsClear(w, spot, 0, DASH)).toBe(false);
  });

  it('a 30 cm step across the path: placed, and the carried capsule rides over its edge, never into it', () => {
    // The review's step: 0.30 m up from z = 0 on (toward -z).
    const step = new THREE.Box3(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 0.3, 0));
    const w = world([step], (_x, z) => (z <= 0 ? 0.3 : 0));
    const heights: number[] = [], legs: number[] = [];
    expect(carryPath(w, spot, 0, DASH, heights, legs)).toBe(true);
    // Every 1/240 s of the dash: the capsule at the carried feet touches nothing.
    for (let t = 0.3; t <= 0.6; t += 1 / 240) {
      const at = carried(w, heights, legs, t);
      expect(playerBlocked(w, at), `t ${t.toFixed(3)} feet ${at.toArray().map(v => v.toFixed(2))}`).toBe(false);
    }
    // It ends standing on the step.
    expect(carried(w, heights, legs, 0.6).y).toBeCloseTo(0.3, 1);
    // The first version's carry (the key floors 0 and 0.3 blended along the dash) goes into the step's edge: this is the bug.
    let hit = false;
    for (let t = 0.38; t <= 0.5; t += 1 / 240) {
      const at = carried(w, heights, legs, t);
      const st = sampleSteps(DASH, t, new THREE.Vector3(), [0, 0.3], 0);
      at.y = st.y;
      if (playerBlocked(w, at)) hit = true;
    }
    expect(hit).toBe(true);
  });

  it('never a sweep (they make a result each hit): only overlaps and rays', () => {
    const w = world();
    w.sweepCapsule = () => { throw new Error('a sweep'); };
    expect(carryPath(w, spot, 0, DASH, null, null)).toBe(true);
  });

  it('the memo: a blocked draw is tested once while its spot holds, and again when the epoch moves on', () => {
    const wall = new THREE.Box3(new THREE.Vector3(-3, 0, -1.2), new THREE.Vector3(3, 3, -1.0));
    const w = world([wall]);
    const memo = new StepMemo();
    for (let i = 0; i < 30; i++) expect(memo.test(w, spot, 0, DASH)).toBe(false);
    expect(memo.misses).toBe(1);
    // Another spot is its own entry; the first is still remembered.
    expect(memo.test(w, new THREE.Vector3(0.5, 0, 1.4), 0, DASH)).toBe(false);
    expect(memo.test(w, spot, 0, DASH)).toBe(false);
    expect(memo.misses).toBe(2);
    memo.epoch++;
    expect(memo.test(w, spot, 0, DASH)).toBe(false);
    expect(memo.misses).toBe(3);
    // The wall gone, a new epoch: it fits.
    memo.epoch++;
    expect(memo.test(world(), spot, 0, DASH)).toBe(true);
  });
});
