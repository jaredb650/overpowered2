import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findSpot, kickLane, type PlaceWorld, type Placement } from './place';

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
