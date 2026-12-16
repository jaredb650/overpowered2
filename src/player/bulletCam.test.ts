import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BulletCam } from './bulletCam';

const start = new Vector3(0, 1.6, 0);
const end = new Vector3(0, 1.3, -16);
const open = () => true;

describe('bullet camera blocking', () => {
  it('keeps the original hit after combat reuses its vectors', () => {
    const from = start.clone(), point = end.clone();
    const cam = BulletCam.plan(from, point, open)!;
    from.setScalar(9);
    point.setScalar(9);
    expect(cam.sample(cam.contact).bullet.distanceTo(end)).toBeCloseTo(0);
    expect(cam.sample(cam.contact + 0.04).bullet.clone().sub(end).dot(cam.direction)).toBeGreaterThan(0);
    expect(cam.sample(cam.duration + 1).point.distanceTo(end)).toBeCloseTo(0);
  });

  it('switches shoulders when the wide shot is obstructed and declines if neither fits', () => {
    const left = BulletCam.plan(start, end, (a, b) => Math.max(a.x, b.x) < 1)!;
    expect(left.sample(left.contact).eye.x).toBeLessThan(-0.8);
    expect(BulletCam.plan(start, end, (a, b) => Math.abs(a.x) + Math.abs(b.x) < 1)).toBeNull();
  });

  it('declines a blocked chase, a point-blank hit, a vertical shot and an invalid hit', () => {
    expect(BulletCam.plan(start, end, (a, b) => a.z < -1 || b.z > -8)).toBeNull();
    for (const p of [start, new Vector3(0, 1, -3), new Vector3(0, 10, 0), new Vector3(NaN, 1, -16)])
      expect(BulletCam.plan(start, p, open)).toBeNull();
  });

  it('cuts cameras without jumping the round or crossing the point of contact', () => {
    const cam = BulletCam.plan(start, end, open)!;
    const before = cam.sample(cam.cut - 1e-6).bullet.clone();
    expect(cam.sample(cam.cut).bullet.distanceTo(before)).toBeLessThan(0.0001);
    let remaining = Infinity;
    for (let i = 0; i <= 100; i++) {
      const p = cam.sample(i * cam.contact / 100).bullet;
      expect(p.distanceTo(end)).toBeLessThan(remaining);
      expect(p.clone().sub(start).cross(cam.direction).length()).toBeLessThan(1e-6);
      remaining = p.distanceTo(end);
    }
  });

  it.each([0.22, 1.9])('keeps the tip continuous through the live angle change at radius %f', radius => {
    const cam = BulletCam.replay(start, end, end.clone().sub(start).normalize(), radius, open)!;
    const before = cam.sample(cam.cut - 1e-6).bullet.clone();
    expect(cam.sample(cam.cut).bullet.distanceTo(before)).toBeLessThan(0.0001);
    expect(cam.contact - cam.cut).toBeCloseTo(0.5);
    expect(cam.duration - cam.contact).toBeGreaterThan(1.8);
    expect(cam.sample(cam.contact).bullet.distanceTo(end)).toBeCloseTo(0);
    const close = cam.sample(cam.contact - 0.03).eye.clone();
    expect(cam.sample(cam.contact).eye.distanceTo(close)).toBeLessThan(0.03);
  });

  it.each([5, 16, 60])('frames the round and the contact at %i m on a 4:3 display', distance => {
    const cam = BulletCam.plan(start, new Vector3(0, start.y, -distance), open)!;
    const lens = new PerspectiveCamera(45, 4 / 3, 0.1, 500);
    for (let i = 0; i <= 100; i++) {
      cam.sample(i * cam.duration / 100);
      lens.position.copy(cam.eye);
      lens.lookAt(cam.look);
      lens.fov = cam.fov;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      for (const p of [cam.point, cam.bullet]) {
        const ndc = p.clone().project(lens);
        expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z))).toBeLessThan(1);
      }
    }
  });
});
