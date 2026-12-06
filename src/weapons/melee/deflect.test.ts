import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CUT, cutFrom, cutPoint, guardCovers, toView } from './deflect';

const eye = new THREE.Vector3(0, 1.6, 0);
const forward = new THREE.Vector3(0, 0, -1);
const spot = new THREE.Vector3(0, 1.6 - CUT.below, -CUT.ahead);

describe('the guard cut point', () => {
  it('is on the shot when the shot passes near the spot', () => {
    // A shot from 14 m ahead, a little right and high, at the face.
    const from = new THREE.Vector3(0.1, 1.8, -14);
    const to = new THREE.Vector3(0, 1.5, 0);
    const dir = to.clone().sub(from).normalize();
    const p = cutPoint(from, dir, eye, forward, new THREE.Vector3());
    expect(p.distanceTo(spot)).toBeLessThanOrEqual(CUT.most + 1e-9);
    // On the line: no distance off it.
    const rel = p.clone().sub(from);
    expect(rel.clone().sub(dir.clone().multiplyScalar(rel.dot(dir))).length()).toBeLessThan(1e-6);
    // And it is the nearest point of the line to the spot: square to the line.
    expect(Math.abs(p.clone().sub(spot).dot(dir))).toBeLessThan(1e-6);
  });

  it('is kept inside the middle of the screen: a shot at the chest is cut higher than it passes', () => {
    const from = new THREE.Vector3(0.5, 1.8, -14);
    const to = new THREE.Vector3(0, 1.25, 0);
    const p = cutPoint(from, to.clone().sub(from).normalize(), eye, forward, new THREE.Vector3());
    const v = toView(p, eye, forward, new THREE.Vector3());
    expect(v.y / -v.z).toBeCloseTo(-CUT.down, 6);
    expect(Math.abs(v.x / -v.z)).toBeLessThanOrEqual(CUT.across + 1e-9);
    expect(p.distanceTo(spot)).toBeLessThanOrEqual(CUT.most + 1e-9);
  });

  it('is kept within reach of the spot for a shot far off the line', () => {
    const from = new THREE.Vector3(3, 1.6, -14);
    const dir = new THREE.Vector3(0, 0, 1);
    const p = cutPoint(from, dir, eye, forward, new THREE.Vector3());
    expect(p.distanceTo(spot)).toBeLessThanOrEqual(CUT.most + 1e-9);
    // Toward the shot's side, as far as the middle of the screen lets it.
    expect(p.x).toBeGreaterThan(0);
    expect(p.x / -p.z).toBeCloseTo(CUT.across, 6);
  });

  it('does not care which point of the line it is given', () => {
    const dir = new THREE.Vector3(-0.05, -0.02, 1).normalize();
    const a = new THREE.Vector3(0.4, 1.7, -10);
    const b = a.clone().addScaledVector(dir, 9.3);
    const pa = cutPoint(a, dir, eye, forward, new THREE.Vector3());
    const pb = cutPoint(b, dir.clone().multiplyScalar(3), eye, forward, new THREE.Vector3());
    expect(pa.distanceTo(pb)).toBeLessThan(1e-6);
  });

  it('turns with the view', () => {
    const f = new THREE.Vector3(1, -0.3, 0).normalize();
    const from = eye.clone().addScaledVector(f, 12);
    const p = cutPoint(from, f.clone().negate(), eye, f, new THREE.Vector3());
    const v = toView(p, eye, f, new THREE.Vector3());
    expect(v.z).toBeCloseTo(-CUT.ahead, 1);
    // The shot comes down the line of sight, so the cut is on it, the spot's 0.1 m under.
    expect(v.y).toBeCloseTo(0, 6);
    expect(Math.hypot(v.x, v.y + CUT.below, v.z + CUT.ahead)).toBeLessThanOrEqual(CUT.most + 1e-6);
  });

  it('puts a point in view space: right, up, ahead', () => {
    const v = toView(new THREE.Vector3(0.2, 1.7, -0.6), eye, forward, new THREE.Vector3());
    expect(v.x).toBeCloseTo(0.2, 6);
    expect(v.y).toBeCloseTo(0.1, 6);
    expect(v.z).toBeCloseTo(-0.6, 6);
  });
});

describe('the guard\'s cone and the cut a co-op screen works out', () => {
  it('covers a shot from ahead, not one from the side or behind; the energy blade\'s cone is wider', () => {
    const forward = new THREE.Vector3(0, 0, -1);
    const fromAhead = new THREE.Vector3(0, 0, 1);
    const fromSide = new THREE.Vector3(-1, 0, 0.5).normalize();
    const fromBehind = new THREE.Vector3(0, 0, -1);
    expect(guardCovers(fromAhead, forward, false)).toBe(true);
    expect(guardCovers(fromSide, forward, false)).toBe(true);
    expect(guardCovers(new THREE.Vector3(-1, 0, 0.2).normalize(), forward, false)).toBe(false);
    expect(guardCovers(new THREE.Vector3(-1, 0, 0.2).normalize(), forward, true)).toBe(true);
    expect(guardCovers(fromBehind, forward, false)).toBe(false);
    expect(guardCovers(fromBehind, forward, true)).toBe(false);
  });

  it('cutFrom is the cut on the line from the shooter to the eye, as a guest\'s own screen cuts it', () => {
    const eye = new THREE.Vector3(2, 1.6, 3);
    const forward = new THREE.Vector3(0.3, -0.05, -1).normalize();
    const from = new THREE.Vector3(5, 2.4, -12);
    const incoming = eye.clone().sub(from).normalize();
    const want = cutPoint(eye.clone().addScaledVector(incoming, -0.6), incoming, eye, forward, new THREE.Vector3());
    const got = cutFrom(from, eye, forward, new THREE.Vector3());
    expect(got.distanceTo(want)).toBeLessThan(1e-9);
  });
});
