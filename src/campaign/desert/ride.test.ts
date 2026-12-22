import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { groundY } from '../../world/map/desert/land';
import { APPROACH_POSTS, DESERT_Z, NEEDLE_ARCH } from '../../world/map/desert/plan';
import { GroundRide, RIDE_BIKE, RIDE_TRUCK, rayGround, sandNormal } from './ride';
import { columnSpread, needleRoom, steerClear } from './route';

const DT = 1 / 60;

describe('GroundRide', () => {
  it('stands where the ground is, tilted as the ground is', () => {
    const r = new GroundRide(RIDE_TRUCK);
    // Halfway up a swell, driving north.
    let z = 230, steep = 0;
    for (let i = 100; i < 420; i++) if (Math.abs(groundY(6, i + 2) - groundY(6, i - 2)) > steep) { steep = Math.abs(groundY(6, i + 2) - groundY(6, i - 2)); z = i; }
    r.snap(6, z, 0);
    expect(r.y).toBeCloseTo((groundY(6 - 1.1, z - 1.55) + groundY(6 + 1.1, z - 1.55) + groundY(6 - 1.1, z + 1.55) + groundY(6 + 1.1, z + 1.55)) / 4, 5);
    expect(Math.sign(r.pitch)).toBe(Math.sign(groundY(6, z - 2) - groundY(6, z + 2)));
    expect(Math.abs(r.pitch)).toBeGreaterThan(0.08);
    // Facing the other way it noses the other way.
    const pitch = r.pitch;
    r.snap(6, z, Math.PI);
    expect(r.pitch).toBeCloseTo(-pitch, 2);
  });

  it('is flat and still in the town', () => {
    const r = new GroundRide(RIDE_TRUCK);
    r.snap(0, 20, 0.4);
    for (let i = 0; i < 60; i++) r.step(0, 20 - i * 0.2, 0.4, DT);
    expect([r.y, r.pitch, r.roll, r.airborne]).toEqual([0, 0, 0, false]);
    expect(Math.abs(r.bounce)).toBeLessThan(1e-6);
  });

  it('lifts on the crests, squashes after them, and says when it thumps', () => {
    const r = new GroundRide(RIDE_TRUCK);
    r.snap(0, 400, 0);
    let up = 0, down = 0, thumps = 0;
    for (let z = 400; z > 100; z -= 13 * DT) {
      r.step(0, z, 0, DT);
      up = Math.max(up, r.bounce);
      down = Math.min(down, r.bounce);
      if (r.thump > 0) thumps++;
      expect(r.y).toBeGreaterThanOrEqual(-0.001);
    }
    expect(up).toBeGreaterThan(0.06);
    expect(down).toBeLessThan(-0.06);
    expect(down).toBeGreaterThanOrEqual(-RIDE_TRUCK.travel - 1e-6);
    expect(thumps).toBeGreaterThan(0);
    expect(thumps).toBeLessThan(40);
  });

  it('a bike launched off a lip flies, comes down, and lands with a thump', () => {
    const r = new GroundRide(RIDE_BIKE);
    let x = -12;
    r.snap(x, 230, -Math.PI / 2);
    r.launch(7.4);
    let top = 0, air = 0, thump = 0;
    for (let i = 0; i < 200; i++) {
      x += 20 * DT;
      r.step(x, 230, -Math.PI / 2, DT);
      top = Math.max(top, r.y - groundY(x, 230));
      if (r.airborne) air += DT;
      thump = Math.max(thump, r.thump);
    }
    expect(top).toBeGreaterThan(1.8);
    expect(air).toBeGreaterThan(0.9);
    expect(air).toBeLessThan(2.4);
    expect(r.airborne).toBe(false);
    expect(thump).toBeGreaterThan(3);
  });
});

describe('rayGround', () => {
  it('finds the sand a shot goes into, over crests and into the flat of the town, and nothing in the sky', () => {
    const from = new THREE.Vector3(), dir = new THREE.Vector3(), n = new THREE.Vector3();
    let hits = 0;
    for (let z = 110; z < 420; z += 17) for (const yaw of [0, 0.7, 2.1, 3.3, 5]) {
      from.set(3, groundY(3, z) + 2.7, z);
      dir.set(Math.sin(yaw), -0.06, Math.cos(yaw)).normalize();
      const d = rayGround(from, dir, 200);
      if (d < 0) continue;
      hits++;
      const x = from.x + dir.x * d, zz = from.z + dir.z * d;
      expect(from.y + dir.y * d).toBeCloseTo(groundY(x, zz), 1);
      expect(sandNormal(x, zz, n).y).toBeGreaterThan(0.85);
    }
    expect(hits).toBeGreaterThan(60);
    expect(rayGround(from.set(0, 3, 300), dir.set(0, 0.3, -1).normalize(), 300)).toBe(-1);
    expect(rayGround(from.set(0, 3, 40), dir.set(0, -1, 0), 10)).toBeCloseTo(3, 1);
    expect(rayGround(from.set(0, 3, 40), dir.set(0, -1, 0), 2)).toBe(-1);
  });
});

describe('the room there is', () => {
  it('draws the column and everyone else in to pass under the arch, and through the gate', () => {
    expect(needleRoom(DESERT_Z.needle, 30)).toBeCloseTo(6, 5);
    expect(needleRoom(DESERT_Z.needle - 60, 30)).toBeCloseTo(30, 5);
    expect(columnSpread(6, DESERT_Z.needle) * 11 + 1.35).toBeLessThan(NEEDLE_ARCH.span / 2 - 3);
    expect(columnSpread(0, 62) * 11 + 1.35).toBeLessThan(7);
    expect(columnSpread(51, -80) * 11 + 1.35).toBeLessThan(8);
  });

  it('pushes a vehicle off a lookout post, out by the shortest way', () => {
    const p = APPROACH_POSTS[0]!;
    const out = steerClear(p.x + 3, p.z, { x: 0, z: 0 });
    expect(out.x).toBeCloseTo(p.x + 8.5, 5);
    expect(out.z).toBeCloseTo(p.z, 5);
    expect(steerClear(p.x, p.z, { x: 0, z: 0 }).x).not.toBe(p.x);
    expect(steerClear(0, 200, { x: 0, z: 0 })).toEqual({ x: 0, z: 200 });
  });
});
