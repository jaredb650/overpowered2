import { describe, expect, it, vi } from 'vitest';
import { InstancedMesh, Object3D, Vector3 } from 'three';
import type { PhysicsSystem } from '../core/contracts';
import { BulletCam } from './bulletCam';
import { BulletImpact } from './bulletImpact';
import { ShotVisual } from './shotVisual';

const dir = new Vector3(0, 0, -1);
const point = new Vector3(0, 1.3, -12);
const origin = new Vector3(0, 1.3, 0);
const normal = new Vector3(0.6, 0, 0.8);
const world = { raycast: () => null } as unknown as PhysicsSystem;

describe('bullet camera terminal motion', () => {
  it.each([0.265, 0.74, 1.35])('carries a measured %f m crossing to the next wall, preserving a recorded stop', depth => {
    const raycast = vi.fn(() => ({ distance: 1.4 }));
    const physics = { raycast } as unknown as PhysicsSystem;
    const hit = new BulletImpact(point, normal);
    hit.exitDepth = depth;
    expect(hit.resolve('rifle', dir, 12, 12, physics)).toBeCloseTo(13.4);
    expect(hit.outcome).toBe('through');
    const cam = BulletCam.replay(origin, point, dir, 0.22, () => true, 1, undefined, [], true)!;
    expect(cam.sample(cam.contact + hit.exitAge).travel).toBeCloseTo(12 + depth, 6);
    expect(hit.resolve('rifle', dir, 12, 23, physics)).toBe(23);
    expect(raycast).toHaveBeenCalledOnce();
  });

  it('seats a spent round on the moving exit bone, without inventing a flight behind it', () => {
    const arm = new Object3D(), shoulder = new Object3D(), pose = new Object3D();
    const hit = new BulletImpact(point, normal, shoulder);
    const exit = point.clone().addScaledVector(dir, 0.12);
    arm.position.copy(point);
    hit.recordExit(point, exit, arm);
    const raycast = vi.fn(() => null);
    const physics = { raycast } as unknown as PhysicsSystem;
    expect(hit.resolve('rifle', dir, 12, 12, physics)).toBe(12);
    expect(hit.outcome).toBe('embed');
    expect(hit.depth).toBeCloseTo(0.12);
    const cam = BulletCam.replay(origin, point, dir, 0.22, () => true, 1, undefined, [], true)!;
    const nose = (age: number) => {
      hit.sample(pose, dir, age, 0.037);
      return pose.localToWorld(new Vector3(0, 0, 0.037));
    };
    expect(nose(hit.exitAge / 2).distanceTo(cam.sample(cam.contact + hit.exitAge / 2).bullet)).toBeLessThan(1e-6);
    expect(nose(hit.exitAge).distanceTo(exit)).toBeLessThan(1e-6);
    expect(pose.scale.z).toBeLessThan(1);
    shoulder.position.y += 1;
    arm.position.y -= 0.4;
    arm.rotation.x = Math.PI / 2;
    expect(nose(0.6).distanceTo(arm.localToWorld(new Vector3(0, 0, -0.12)))).toBeLessThan(1e-6);
    expect(hit.resolve('rifle', dir, 12, 20, physics)).toBe(20);
    expect(hit.outcome).toBe('through');
    expect(raycast).not.toHaveBeenCalled();
  });

  it('embeds a square stopped round in flesh and still rebounds from a plate', () => {
    const square = dir.clone().negate(), pose = new Object3D();
    const flesh = new BulletImpact(point, square);
    flesh.resolve('rifle', dir, 12, 12, world);
    expect(flesh.outcome).toBe('embed');
    flesh.sample(pose, dir, 0.6, 0.037);
    expect(pose.position.z).toBeLessThan(point.z);
    const plate = new BulletImpact(point, square);
    plate.recordExit(point, point.clone().addScaledVector(dir, 0.12), new Object3D());
    plate.material = 'plate';
    plate.resolve('rifle', dir, 12, 12, world);
    expect(plate.outcome).toBe('rebound');
    expect(plate.velocity.dot(dir)).toBeLessThan(0);
  });

  it('penetrates oblique soft tissue, flattens, comes back through the entry, tumbles and drops', () => {
    const p = point.clone(), n = normal.clone(), hit = new BulletImpact(p, n);
    p.setScalar(99); n.setScalar(0);
    hit.resolve('rifle', dir, 12, 12, world);
    const pose = new Object3D();
    hit.sample(pose, dir, hit.exitAge * 0.6, 0.037);
    expect(pose.position.z).toBeLessThan(point.z);
    expect(pose.scale.z).toBeLessThan(0.6);
    hit.sample(pose, dir, hit.exitAge, 0.037);
    expect(pose.position.clone().addScaledVector(dir, pose.scale.z * 0.037).distanceTo(point)).toBeLessThan(1e-6);
    const before = pose.quaternion.clone();
    hit.sample(pose, dir, hit.exitAge + 0.32, 0.037);
    expect(pose.position.x).toBeGreaterThan(0);
    expect(pose.position.y).toBeLessThan(point.y);
    expect(pose.quaternion.angleTo(before)).toBeGreaterThan(0.25);
  });

  it('reflects from a blocked plate sooner and faster than a tissue stop, then rests at scenery', () => {
    const hit = new BulletImpact(point, normal), flesh = new BulletImpact(point, normal);
    const physics = { raycast: () => ({ distance: 0.10 }) } as unknown as PhysicsSystem;
    hit.material = 'plate';
    hit.resolve('slug', dir, 12, 12, physics);
    flesh.resolve('slug', dir, 12, 12, world);
    expect(hit.exitAge).toBeLessThan(flesh.exitAge);
    expect(hit.depth).toBeLessThan(flesh.depth);
    expect(hit.velocity.dot(normal)).toBeGreaterThan(0);
    expect(hit.velocity.length()).toBeGreaterThan(flesh.velocity.length());
    const pose = new Object3D();
    hit.sample(pose, dir, 0.8, 0.024);
    const stopped = pose.position.clone();
    hit.sample(pose, dir, 1.4, 0.024);
    expect(pose.position).toEqual(stopped);
  });

  it('holds a stopped dart on the moving bone', () => {
    const bone = new Object3D(), pose = new Object3D();
    const hit = new BulletImpact(point, normal, bone);
    hit.resolve('flechette', dir, 12, 12, world);
    expect(hit.outcome).toBe('embed');
    hit.sample(pose, dir, 0.3, 0.068);
    const start = pose.position.clone();
    bone.position.y -= 0.25;
    hit.sample(pose, dir, 0.4, 0.068);
    expect(start.y - pose.position.y).toBeCloseTo(0.25);
  });

  it('batches spent pellets separately and keeps a follow-up crossing a moving body', () => {
    const visual = new ShotVisual(), hit = new BulletImpact(point, normal);
    hit.resolve('pellet', dir, 12, 12, world);
    const cam = BulletCam.replay(origin, point, dir, 0.29, () => true)!;
    cam.sample(cam.contact + 0.12);
    const ray = { origin, dir, impact: hit, contact: 12, stop: 12 };
    visual.beginFrame();
    const fan = visual.place('pellet', cam, Array(139).fill(ray), cam.contact + 0.12, undefined, false);
    expect((fan.children[0] as InstancedMesh).count).toBe(0);
    visual.follow([{ ...ray, kind: 'pellet', plane: 12, launch: 0 }], 0.8);
    const batch = visual.spentRounds()!.children[0] as InstancedMesh;
    expect(batch.count).toBe(140);
    expect(batch.geometry.getAttribute('color').count).toBeGreaterThan(100);
    visual.beginFrame();
    expect(visual.spentRounds()).toBeNull();
  });
});
