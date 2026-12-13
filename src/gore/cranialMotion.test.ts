import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { CharacterInstance } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { CranialMaterial } from './cranialMaterial';
import { ROWS, SIDES } from './cranialMotion';
import { exitLining, faceWall } from './faceParts';

const V = THREE.Vector3;
const stripSize = ROWS * SIDES + 1;
const tip = ROWS - 1;
const inward = new V(0, 0, -1);

function fixture(enabled = true) {
  const original = Gore4.tissue;
  Gore4.tissue = enabled;
  try {
    const char = { faceFit: { scale: 1, eyeY: 0.092 }, mesh: {} } as CharacterInstance;
    const material = new CranialMaterial(), group = new THREE.Group(), pose = new THREE.Matrix4();
    const wall = (depth: number) => new THREE.Mesh(faceWall(true, false, depth, 1, 0.022));
    let mesh = wall(0.035), now = 0;
    group.add(mesh);
    material.bind(group);
    const tick = (dt = 1 / 60, near = true) => {
      now += dt;
      material.update(char, pose, now, dt, near);
    };
    const position = () => mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normal = () => mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    // Four socket strips, their two cords and two hard fragments.
    const first = position().count - stripSize * 8;
    const ring = (strip: number, row = tip) => {
      const p = new V();
      for (let i = 0; i < SIDES; i++) {
        p.add(new V().fromBufferAttribute(position(), first + stripSize * strip + row * SIDES + i));
      }
      return p.multiplyScalar(1 / SIDES);
    };
    const hit = (p: THREE.Vector3, dir = inward, radius = 0.012) =>
      material.hit(p, undefined, now, dir, radius, 0);
    const replace = (depth = 0.035) => {
      const old = mesh;
      group.remove(old);
      old.geometry.dispose();
      mesh = wall(depth);
      group.add(mesh);
      material.bind(group);
      return old;
    };
    tick();
    const cut = (removed: (p: THREE.Vector3) => boolean) => material.bind(group, removed);
    return { tick, first, pose, ring, hit, replace, position, normal, mesh, cut };
  } finally {
    Gore4.tissue = original;
  }
}

describe('physical fitted margins', () => {
  it('presses the nearest edge, then releases it ahead of its cord with stable roots and rigid fragments', () => {
    const f = fixture();
    const before = f.position().array.slice(), normals = f.normal().array.slice();
    const texture = f.mesh.geometry.getAttribute('aRest').array.slice();
    const centre = [f.ring(0), f.ring(1), f.ring(4)];
    const trace: number[][] = [];
    f.hit(centre[0]!);
    for (let i = 0; i <= 6; i++) {
      if (i) f.tick();
      trace.push([0, 1, 4].map((strip, k) => f.ring(strip).z - centre[k]!.z));
    }
    expect(trace[0]).toEqual([0, 0, 0]);
    expect(trace[1]![0]).toBeLessThan(-0.003);
    expect(trace[2]![0]).toBeLessThan(trace[1]![0]!);
    expect(Math.abs(trace[2]![2]!)).toBeLessThan(Math.abs(trace[2]![0]!) * 0.65);
    expect(trace[4]![0]).toBeGreaterThan(trace[2]![0]!);
    expect(trace[6]![0]).toBeGreaterThan(0.001);
    expect(trace[6]![1]).toBeLessThan(0);
    expect(f.mesh.geometry.getAttribute('aRest').array).toEqual(texture);
    expect(f.normal().array).not.toEqual(normals);
    expect(f.position().array.slice(0, 3 * f.first)).toEqual(before.slice(0, 3 * f.first));
    for (let i = 0; i < 8; i++) {
      const start = 3 * (f.first + i * stripSize);
      const end = start + 3 * (i === 2 || i === 6 ? stripSize : SIDES);
      expect(f.position().array.slice(start, end)).toEqual(before.slice(start, end));
    }
  });

  it('accumulates local samples before the next update and ignores an unrelated contact', () => {
    const f = fixture();
    const a = f.ring(0), b = f.ring(4);
    f.hit(a);
    f.hit(b, inward.clone().negate());
    f.hit(new V(0, 0, -0.22));
    f.tick();
    expect(f.ring(0).z - a.z).toBeLessThan(-0.001);
    expect(f.ring(4).z - b.z).toBeGreaterThan(0.001);
    const before = f.position().array.slice();
    f.hit(a);
    f.tick(0);
    expect(f.position().array).toEqual(before);
    f.tick();
    expect(f.ring(0).z - a.z).toBeLessThan(-0.004);
  });

  it('keeps all four links within their fitted lengths through repeated shocks, movement and stopping', () => {
    const f = fixture(), a = new V(), b = new V();
    const rest = f.mesh.geometry.getAttribute('aRest');
    let min = Infinity, max = 0;
    for (let k = 0; k < 120; k++) {
      if (k % 8 === 0) for (let j = 0; j < 32; j++) f.hit(f.ring(0), inward, 0.046);
      if (k < 80) f.pose.makeRotationY(k * 0.14).setPosition(0.037 * k, 1.2 - 0.015 * k, 0);
      f.tick(k % 3 === 0 ? 1 / 30 : 1 / 120);
      for (let i = 0; i < 8; i++) {
        const start = f.first + stripSize * i;
        let last = f.ring(i, 0);
        for (let j = 1; j < ROWS; j++) {
          a.setScalar(0);
          for (let t = start + SIDES * j; t < start + SIDES * (j + 1); t++) {
            a.add(b.fromBufferAttribute(rest, t)).sub(b.fromBufferAttribute(rest, t - SIDES));
          }
          const current = f.ring(i, j);
          const ratio = current.distanceTo(last) * SIDES / a.length();
          min = Math.min(min, ratio);
          max = Math.max(max, ratio);
          last = current;
        }
      }
    }
    expect(min).toBeGreaterThan(0.909);
    expect(max).toBeLessThan(1.071);
    expect(f.normal().array.every(Number.isFinite)).toBe(true);
  });

  it('makes a roll pull opposite edges in opposite directions, sleeps, then wakes on a falling pivot', () => {
    const f = fixture();
    for (let i = 0; i < 85; i++) f.tick();
    const version = f.position().version;
    f.tick();
    expect(f.position().version).toBe(version);
    const a = f.ring(0), b = f.ring(4);
    f.pose.makeRotationY(0.55);
    f.tick();
    expect(f.ring(0).z - a.z).toBeGreaterThan(0.002);
    expect(f.ring(4).z - b.z).toBeLessThan(-0.002);
    for (let i = 0; i < 85; i++) f.tick();
    expect(f.ring(0).distanceTo(a)).toBeLessThan(0.00002);
    f.pose.setPosition(0, -0.075, 0);
    f.tick();
    expect(f.ring(0).y - a.y).toBeGreaterThan(0.002);
  });

  it('does not carry a pulse across distance, a long gap or a teleport', () => {
    const f = fixture(), a = f.ring(0);
    f.hit(a);
    f.tick();
    f.tick(1 / 60, false);
    const version = f.position().version;
    f.tick(1 / 60, false);
    expect(f.position().version).toBe(version);
    f.tick();
    expect(f.ring(0).distanceTo(a)).toBeLessThan(1e-6);
    f.hit(a);
    f.tick(300);
    expect(f.ring(0).distanceTo(a)).toBeLessThan(1e-6);
    f.hit(a);
    f.tick();
    f.pose.makeTranslation(13, -0.7, 2);
    f.tick();
    expect(f.ring(0).distanceTo(a)).toBeLessThan(1e-6);
  });

  it('matches a continuous wall after refitting, leaving disposed buffers alone', () => {
    const f = fixture(), reference = fixture();
    for (const x of [f, reference]) { x.hit(x.ring(0)); x.tick(); }
    const old = f.replace().geometry.getAttribute('position') as THREE.BufferAttribute;
    const version = old.version;
    for (let i = 0; i < 6; i++) {
      f.tick();
      reference.tick();
      expect(f.ring(0).distanceTo(reference.ring(0))).toBeLessThan(1e-6);
    }
    expect(old.version).toBe(version);
    f.replace(0.027);
    reference.tick(300);
    reference.replace(0.027);
    f.tick();
    reference.tick();
    expect(f.ring(0).distanceTo(reference.ring(0))).toBeLessThan(1e-6);
  });

  it('loses only the clipped attachment and remembers it through a later refit', () => {
    const f = fixture(), root = f.ring(0, 0), cord = f.ring(1);
    f.cut(p => p.distanceTo(root) < 0.0001);
    f.hit(root);
    f.tick();
    expect(f.ring(1).distanceTo(cord)).toBeGreaterThan(0.002);
    for (let i = 0; i < 2; i++) {
      for (let j = f.first; j < f.first + stripSize; j++) {
        expect(new V().fromBufferAttribute(f.position(), j).distanceTo(root)).toBeLessThan(1e-6);
      }
      if (!i) { f.replace(); f.hit(root); f.tick(); }
    }
  });

  it('projects the exit sample into the fitted frame of a rotated lining', () => {
    const char = { faceFit: { scale: 1, eyeY: 0.092 }, mesh: {} } as CharacterInstance;
    const material = new CranialMaterial(), pose = new THREE.Matrix4();
    const mesh = new THREE.Mesh(exitLining(0.038, 0.03, 0.16));
    mesh.position.set(0.08, 0.1, -0.04);
    mesh.rotateY(Math.PI / 2);
    material.bind(new THREE.Group().add(mesh));
    material.update(char, pose, 0, 1 / 60, true);
    const pos = mesh.geometry.getAttribute('position');
    const end = pos.count - 11 * stripSize - 1;
    const before = new V().fromBufferAttribute(pos, end);
    const point = before.clone().applyQuaternion(mesh.quaternion).add(mesh.position);
    material.hit(new V(-0.1, 0.1, -0.04), point, 0, new V(1, 0, 0), 0.012, 0.038);
    material.update(char, pose, 1 / 60, 1 / 60, true);
    expect(pos.getZ(end) - before.z).toBeGreaterThan(0.003);
  });

  it('matches samples at 30 and 120 Hz, with the same geometry and random draw count as the opt-out', () => {
    const random = vi.spyOn(Math, 'random');
    try {
      const run = (hz: number, enabled: boolean) => {
        random.mockClear();
        const f = fixture(enabled);
        f.hit(f.ring(0));
        for (let i = 0; i < hz / 10; i++) f.tick(1 / hz);
        return { p: f.ring(0), count: random.mock.calls.length, vertices: f.position().count };
      };
      const a = run(30, true), b = run(120, true), original = run(30, false);
      expect(a.p.distanceTo(b.p)).toBeLessThan(1e-6);
      expect(a.p.distanceTo(original.p)).toBeGreaterThan(0.001);
      expect(a.count).toBe(original.count);
      expect(a.vertices).toBe(original.vertices);
    } finally { random.mockRestore(); }
  });
});
