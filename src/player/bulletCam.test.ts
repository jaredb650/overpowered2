import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BulletCam, type CameraClear } from './bulletCam';

const start = new Vector3(0, 1.6, 0);
const end = new Vector3(0, 1.3, -16);
const open = () => true;
const plan = (a: Vector3, b: Vector3, clear: CameraClear) =>
  BulletCam.replay(a, b, b.clone().sub(a).normalize(), 0.22, clear);

describe('bullet camera blocking', () => {
  it('keeps the original hit after combat reuses its vectors', () => {
    const from = start.clone(), point = end.clone();
    const cam = plan(from, point, open)!;
    from.setScalar(9);
    point.setScalar(9);
    expect(cam.sample(cam.contact).bullet.distanceTo(end)).toBeCloseTo(0);
    expect(cam.sample(cam.contact + 0.04).bullet.clone().sub(end).dot(cam.direction)).toBeGreaterThan(0);
    expect(cam.sample(cam.duration + 1).point.distanceTo(end)).toBeCloseTo(0);
  });

  it('switches shoulders when the wide shot is obstructed and declines if neither fits', () => {
    const left = plan(start, end, (a, b) => Math.max(a.x, b.x) < 1)!;
    expect(left.sample(left.contact).eye.x).toBeLessThan(-0.8);
    expect(plan(start, end, (a, b) => Math.abs(a.x) + Math.abs(b.x) < 1)).toBeNull();
  });

  it('declines a blocked chase, a point-blank hit, a vertical shot and an invalid hit', () => {
    expect(plan(start, end, (a, b) => a.z < -7 || b.z > -7)).toBeNull();
    for (const p of [start, new Vector3(0, 1, -3), new Vector3(0, 10, 0), new Vector3(NaN, 1, -16)])
      expect(plan(start, p, open)).toBeNull();
  });

  it.each([0.36, 0.74, 1.1])('keeps a %f m crossing and the emerging nose in the frame at 16:10', depth => {
    const from = new Vector3(0, 1.63, 0), entry = new Vector3(10.49, 1.28, 0);
    const dir = entry.clone().sub(from).normalize();
    const cam = BulletCam.replay(from, entry, dir, 0.22, open, 1, undefined, [], true, depth)!;
    const original = BulletCam.replay(from, entry, dir, 0.22, open, 1, undefined, [], true)!;
    const lens = new PerspectiveCamera(42, 1.6, 0.01, 100);
    for (let i = -30; i <= 30; i++) {
      cam.sample(cam.contact + i / 60);
      expect(cam.bullet).toEqual(original.sample(original.contact + i / 60).bullet);
      lens.position.copy(cam.eye);
      lens.lookAt(cam.look);
      lens.fov = cam.fov;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      const points = i < 0 ? [cam.bullet] : [entry, entry.clone().addScaledVector(dir, depth + 0.12)];
      for (const p of points) {
        const ndc = p.clone().project(lens);
        expect(Math.abs(ndc.z)).toBeLessThan(1);
        expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y))).toBeLessThan(0.9);
      }
    }
  });

  it('checks clearance from the lowered eye and holds the drop through the reaction', () => {
    const from = new Vector3(0, end.y, 0), dir = new Vector3(0, 0, -1);
    const exit = end.clone().addScaledVector(dir, 0.74);
    const cam = BulletCam.replay(from, end, dir, 0.22, open, 1, undefined, [], true, 0.74)!;
    const original = BulletCam.replay(from, end, dir, 0.22, open, 1, undefined, [], true)!;
    for (const t of [cam.cut, cam.contact, cam.contact + 0.52, cam.duration]) {
      expect(cam.sample(t).eye.y).toBeCloseTo(original.sample(t).eye.y - 0.45, 8);
    }
    const blocked = BulletCam.replay(from, end, dir, 0.22,
      (eye, target) => !target.equals(exit) || eye.y >= end.y, 1, undefined, [], true, 0.74);
    expect(blocked).toBeNull();
  });

  it('checks the view of the far skin on both shoulders and leaves short crossings unchanged', () => {
    const dir = end.clone().sub(start).normalize(), exit = end.clone().addScaledVector(dir, 0.74);
    const cam = BulletCam.replay(start, end, dir, 0.22, (a, b) => !b.equals(exit) || a.x < 0, 1, undefined, [], true, 0.74)!;
    expect(cam.sample(cam.contact).eye.x).toBeLessThan(0);
    expect(BulletCam.replay(start, end, dir, 0.22, (_, b) => !b.equals(exit), 1, undefined, [], true, 0.74)).toBeNull();
    const fixed = BulletCam.replay(start, end, dir, 0.22,
      (a, b) => !b.equals(exit) || a.clone().sub(end).dot(dir) < 0, 1, undefined, [], true, 0.74)!;
    expect(fixed.sample(fixed.contact + 0.52).eye.clone().sub(end).dot(dir)).toBeLessThan(0);
    const short = BulletCam.replay(start, end, dir, 0.22, open, 1, undefined, [], true, 0.35)!;
    const original = BulletCam.replay(start, end, dir, 0.22, open, 1, undefined, [], true)!;
    for (const t of [short.cut, short.contact, short.contact + 0.3, short.duration]) {
      expect(short.sample(t).eye).toEqual(original.sample(t).eye);
      expect(short.look).toEqual(original.look);
      expect(short.fov).toBe(original.fov);
    }
  });

  it('cuts cameras without jumping the round or crossing the point of contact', () => {
    const cam = plan(start, end, open)!;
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
    expect(cam.contact - cam.cut).toBeCloseTo(0.38);
    expect(cam.duration - cam.contact).toBeCloseTo(1.45);
    expect(cam.sample(cam.contact).bullet.distanceTo(end)).toBeCloseTo(0);
    const close = cam.sample(cam.contact - 0.03).eye.clone();
    expect(cam.sample(cam.contact).eye.distanceTo(close)).toBeLessThan(0.03);
  });

  it('opens in profile, reveals the destination, then accelerates into contact', () => {
    const cam = plan(start, end, open)!;
    const angle = (t: number) => {
      cam.sample(t);
      return cam.bullet.clone().sub(cam.eye).angleTo(cam.direction);
    };
    expect(angle(0)).toBeGreaterThan(1.2);
    expect(angle(cam.cut - 0.001)).toBeLessThan(0.45);
    const step = 0.05;
    const early = cam.sample(cam.cut).bullet.clone().distanceTo(cam.sample(cam.cut + step).bullet);
    const late = cam.sample(cam.contact - step).bullet.distanceTo(end);
    expect(late).toBeGreaterThan(early * 1.7);
    expect(cam.reactionScale(cam.duration)).toBeGreaterThan(2 * cam.reactionScale(cam.contact));
  });

  it.each([-1, 1] as const)('leaves space above low hits on shoulder %i', hand => {
    const knee = new Vector3(0, 0.55, -16);
    const cam = BulletCam.replay(start, knee, knee.clone().sub(start), 0.29, open, hand, 1.25)!;
    const lens = new PerspectiveCamera(45, 4 / 3, 0.1, 500);
    for (const t of [cam.cut, cam.contact, cam.contact + 0.1]) {
      cam.sample(t);
      lens.position.copy(cam.eye);
      lens.lookAt(cam.look);
      lens.fov = cam.fov;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      for (const p of [cam.bullet, knee, new Vector3(0, 1.65, -16)]) {
        const screen = p.clone().project(lens);
        expect(Math.max(Math.abs(screen.x), Math.abs(screen.y))).toBeLessThan(1);
      }
    }
  });

  it.each([5, 16, 60])('frames the round and the contact at %i m on a 4:3 display', distance => {
    const cam = plan(start, new Vector3(0, start.y, -distance), open)!;
    const lens = new PerspectiveCamera(45, 4 / 3, 0.1, 500);
    for (let i = 0; i <= 100; i++) {
      const t = i * cam.duration / 100;
      cam.sample(t);
      lens.position.copy(cam.eye);
      lens.lookAt(cam.look);
      lens.fov = cam.fov;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      // A piercing round flies on out of frame. Hold the view 0.27 m past the skin through the reaction.
      const nose = t < cam.contact ? cam.bullet
        : cam.point.clone().addScaledVector(cam.direction, Math.min(0.274, cam.travel - cam.distance));
      for (const p of t < cam.cut * 0.94 ? [nose] : [cam.point, nose]) {
        const ndc = p.clone().project(lens);
        expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z))).toBeLessThan(1);
      }
    }
  });
});

describe('through a wall', () => {
  const dir = end.clone().sub(start).normalize();
  const span = (near: number, thick: number, normal = new Vector3(0, 0, 1)) => ({
    entry: start.clone().addScaledVector(dir, near), normal, exit: start.clone().addScaledVector(dir, near + thick), exitNormal: normal.clone().negate(),
  });
  const film = (near: number, thick: number, normal?: Vector3, clear: CameraClear = open) => {
    const wall = span(near, thick, normal);
    return { wall, cam: BulletCam.replay(start, end, dir, 0.24, clear, 1, undefined, [], true, 0.25, wall) };
  };
  const off = (p: Vector3, face: Vector3, normal: Vector3) => p.clone().sub(face).dot(normal);

  // A wall far off, at arm's length, a thick one, a man hugging it, and one met at a slant.
  it.each([[8, 0.3, 0], [0.8, 0.6, 0], [10, 1.6, 0], [15.2, 0.6, 0], [15.75, 0.2, 0], [9, 0.7, 0.9]])(
    'keeps the lens out of a wall at %f m, %f m thick, turned %f, and the round moving on', (near, thick, turn) => {
      const { wall, cam } = film(near, thick, new Vector3(Math.sin(turn), 0, Math.cos(turn)));
      expect(cam).not.toBeNull();
      const c = cam!;
      expect(c.enter).toBeGreaterThan(0.3);
      expect(c.contact).toBeLessThan(2);
      let travel = 0;
      const eye = new Vector3(NaN);
      for (let i = 0; i <= c.duration * 240; i++) {
        const t = i / 240;
        c.sample(t);
        expect(c.travel).toBeGreaterThanOrEqual(travel);
        travel = c.travel;
        if (t < c.through) expect(off(c.eye, wall.entry, wall.normal)).toBeGreaterThan(0.2);
        else expect(off(c.eye, wall.exit, wall.exitNormal)).toBeGreaterThan(0.2);
        // Two cuts and no other jump.
        const cut = [c.through, c.cut].some(at => t >= at && t - 1 / 240 < at);
        if (i && !cut) expect(c.eye.distanceTo(eye)).toBeLessThan(0.3);
        eye.copy(c.eye);
      }
      expect(c.sample(c.enter).bullet.distanceTo(wall.entry)).toBeLessThan(1e-6);
      expect(c.sample(c.burst).bullet.distanceTo(wall.exit)).toBeLessThan(1e-6);
      expect(c.sample(c.contact).bullet.distanceTo(end)).toBeLessThan(1e-6);
    });

  it('checks both rooms and never the wall between them', () => {
    // Solid between the faces: any sweep that touches it is refused.
    const solid: CameraClear = (a, b) => Math.max(a.z, b.z) < -10.7 || Math.min(a.z, b.z) > -9.9;
    expect(film(10, 0.6, undefined, solid).cam).not.toBeNull();
    // The far room is shut on both sides.
    expect(film(10, 0.6, undefined, (a, b) => solid(a, b) && (a.z > -10 || Math.abs(a.x) < 0.3)).cam).toBeNull();
  });

  it('comes in closer in a narrow room', () => {
    const narrow: CameraClear = (a, b) => a.z > -10 || Math.max(Math.abs(a.x), Math.abs(b.x)) < 1.05;
    expect(plan(start, end, (a, b) => Math.max(Math.abs(a.x), Math.abs(b.x)) < 1.05)).toBeNull();
    expect(film(10, 0.6, undefined, narrow).cam).not.toBeNull();
  });

  it('refuses a wall that is not between the muzzle and the man', () => {
    expect(film(16.2, 0.4).cam).toBeNull();
  });
});
