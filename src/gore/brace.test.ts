import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { PhysicsSystem, RayHit } from '../core/contracts';
import { newTemper, temper, type Condition } from './between';
import { bendArm, Brace, BraceTuning, layPalm } from './brace';
import { Footwork } from './footwork';

/** One wall along x at z = -`off`, `top` high, its face toward +z; `moving`: it is a thing that can be pushed. */
function wall(off: number, top = 3, moving = false): PhysicsSystem {
  const collider = { isSensor: () => false, parent: () => ({ isFixed: () => !moving }) };
  return {
    raycastInto(o: THREE.Vector3, d: THREE.Vector3, far: number, _g: number, out: RayHit) {
      if (d.y < -0.9) {
        if (o.z > -off || o.y < top || o.y - top > far) return false;
        out.point.set(o.x, top, o.z);
        out.normal.set(0, 1, 0);
        out.distance = o.y - top;
      } else {
        if (d.z >= -1e-6 || o.y > top || o.z < -off) return false;
        const t = (o.z + off) / -d.z;
        if (t > far) return false;
        out.point.copy(o).addScaledVector(d, t);
        out.normal.set(0, 0, 1);
        out.distance = t;
      }
      out.collider = collider as never;
      return true;
    },
  } as unknown as PhysicsSystem;
}

/** A man facing `yaw` pushed at the wall at `speed`, for `seconds`. */
function thrown(c: Condition, physics: PhysicsSystem, yaw: number, speed: number, seconds: number, arm = 1, braced = true) {
  const { gait } = temper(c, newTemper());
  const w = new Footwork(5);
  const b = new Brace(physics, 5, 1);
  w.yaw = yaw;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  for (const [i, f] of w.feet.entries()) {
    f.homeX = i ? -0.13 : 0.13;
    f.homeZ = i ? -0.1 : 0.1;
    f.x = f.homeX * cos + f.homeZ * sin;
    f.z = -f.homeX * sin + f.homeZ * cos;
    f.yaw = yaw;
  }
  w.take(0, 0, 0, 0, -1, gait);
  w.shove(0, -speed);
  const kinds = new Set<string>();
  const out = { kinds, least: 0, load: 0, rested: false, slid: 0, w, b };
  const palm = new THREE.Vector3();
  let was = 0;
  for (let f = 0; f < seconds * 60 && !w.lost; f++) {
    const shoulder = new THREE.Vector3(w.x + cos * 0.2, 1.4, w.z - sin * 0.2);
    if (braced) {
      b.update(1 / 60, w.x, 0, w.z, w.vx, w.vz, yaw, Math.hypot(w.offX, w.offZ), false, c, arm, shoulder, 0.56);
      w.prop = b.kind ? b.prop : null;
      w.resting = b.resting && b.on > 0.5;
      w.seekX = b.goX;
      w.seekZ = b.goZ;
      if (b.kind && b.on > 0.5) kinds.add(b.kind);
      if (b.grab >= 1 && was >= 1 && b.holds === (out as { n?: number }).n && (b as unknown as { swing: number }).swing >= 1) out.slid = Math.max(out.slid, palm.distanceTo(b.palm));
      palm.copy(b.palm);
      was = b.grab;
      (out as { n?: number }).n = (b as unknown as { swing: number }).swing >= 1 ? b.holds : -1;
      out.load = Math.max(out.load, b.prop.load);
      out.rested ||= w.resting;
    }
    w.update(1 / 60, gait, 0.7, { floor: () => 0, way: () => 1 }, 0, 0.855, 0.79);
    out.least = Math.min(out.least, w.z);
  }
  return out;
}

const FRESH: Condition = { hurt: 0, woozy: 0 };
const HURT: Condition = { hurt: 1, woozy: 0 };

describe('a wall behind, beside or ahead of him', () => {
  it('takes him on his back, his shoulder or his hand, by where it is, nearly always holds him, and never lets him through', () => {
    let up = 0, all = 0;
    for (const [yaw, kind] of [[0, 'back'], [Math.PI, 'hand'], [Math.PI / 2, 'hand'], [-Math.PI / 2, 'shoulder']] as const) for (const speed of [1, 1.4, 1.8, 2.2]) {
      const m = thrown(FRESH, wall(0.6), yaw, speed, 3);
      expect([...m.kinds]).toContain(kind);
      expect(m.load).toBeGreaterThan(0.1);
      expect(m.least).toBeGreaterThan(-0.6 + 0.08);
      all++;
      if (!m.w.lost) up++;
    }
    expect(up).toBeGreaterThanOrEqual(all - 2);
  });

  it('holds up a man his own legs would not', () => {
    const count = (braced: boolean) => [1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4].filter(v => thrown(HURT, wall(0.55), 0, v, 3, 1, braced).w.lost === null).length;
    expect(count(true)).toBeGreaterThan(count(false));
  });

  it('knocks the knees from under a badly hurt man often, and never from under a fresh one: he slides down it', () => {
    const slid = (c: Condition) => [1, 1.3, 1.6, 2, 2.4].flatMap(v => [0.5, 0.65].map(off => thrown(c, wall(off), 0, v, 3))).filter(m => m.w.lost === 'sunk').length;
    expect(slid(FRESH)).toBe(0);
    expect(slid(HURT)).toBeGreaterThan(1);
    expect(slid(HURT)).toBeLessThan(10);
  });

  it('is a hand on top of it when it is cover, and nothing at all when it can be pushed or he has no arm for it', () => {
    expect([...thrown(FRESH, wall(0.6, 1), Math.PI, 1.4, 2).kinds]).toEqual(['top']);
    expect([...thrown(FRESH, wall(0.6, 1), Math.PI, 1.4, 2, 0).kinds]).toEqual([]);
    expect([...thrown(FRESH, wall(0.6, 3, true), Math.PI, 1.4, 2).kinds]).toEqual([]);
  });

  it('keeps his hand where he put it', () => {
    for (const yaw of [0, Math.PI, Math.PI * 0.8]) expect(thrown(FRESH, wall(0.6), yaw, 1.4, 3).slid).toBeLessThan(1e-6);
  });

  it('is somewhere for a badly hurt man to rest for a while; a fresh one walks off', () => {
    const m = thrown(HURT, wall(1.1), Math.PI / 2, 0, 14);
    expect(m.rested).toBe(true);
    expect(thrown(FRESH, wall(1.1), Math.PI / 2, 0, 14).rested).toBe(false);
    // Not for ever.
    const b = new Brace(wall(0.45), 5, 1);
    let on = 0, off = 0;
    for (let i = 0; i < 60 * 40; i++) {
      b.update(1 / 60, 0, 0, 0, 0, 0, Math.PI / 2, 0, false, HURT, 1, new THREE.Vector3(0, 1.4, 0), 0.56);
      if (b.resting) on++; else off++;
    }
    expect(on / 60).toBeGreaterThan(10);
    expect(off / 60).toBeGreaterThan(BraceTuning.again[0]);
    b.hit();
    expect(b.resting).toBe(false);
  });
});

const UPPER = new THREE.Vector3(0.1, -0.28, 0);
const FORE = new THREE.Vector3(0.08, -0.25, 0.02);

describe('an arm on a wall', () => {
  it('reaches where it is asked, ahead, beside and behind him, with the elbow the way it is told', () => {
    const upperQ = new THREE.Quaternion(), foreQ = new THREE.Quaternion();
    for (let i = 0; i < 40; i++) {
      const a = i * 2.4, up = Math.sin(i * 1.7) * 0.9, d = 0.25 + 0.3 * ((i % 7) / 7);
      const to = new THREE.Vector3(Math.sin(a) * Math.cos(up), Math.sin(up), Math.cos(a) * Math.cos(up)).multiplyScalar(d);
      const pole = new THREE.Vector3(0.7, -0.75, -0.35);
      bendArm(UPPER, FORE, to, pole, upperQ, foreQ);
      const elbow = UPPER.clone().applyQuaternion(upperQ);
      const wrist = FORE.clone().applyQuaternion(foreQ).applyQuaternion(upperQ).add(elbow);
      expect(wrist.distanceTo(to), `${i}`).toBeLessThan(0.004);
      const line = to.clone().normalize(), side = elbow.clone().addScaledVector(line, -elbow.dot(line)), want = pole.clone().addScaledVector(line, -pole.dot(line));
      if (side.length() > 0.02 && want.length() > 0.05) expect(side.angleTo(want), `${i}`).toBeLessThan(0.05);
    }
  });

  it('lays the palm on the face, fingers the way they are told', () => {
    const q = layPalm(new THREE.Quaternion(), FORE, 1, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1));
    expect(FORE.clone().normalize().applyQuaternion(q).y).toBeGreaterThan(0.99);
    expect(new THREE.Vector3(-1, 0, 0).applyQuaternion(q).z).toBeLessThan(-0.9);
  });
});
