/**
 * The smooth mode of scene tracks (scene.ts `smoothAt`, `smoothSegment`, `stepLegSmooth`; `ExecScene.smooth`): through
 * every key, never past one, passing a key without stopping, stopping where a key holds, and nothing changed for a scene
 * that does not ask for it.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  cameraAt, freeAt, sampleCamera, sampleFree, sampleSteps, smoothAt, stepLegSmooth, stepsAt, type CamKey, type StepKey, type TimedKey,
} from './scene';
import { SCENES } from './registry';

type K = TimedKey & { v: number };
const v = (k: K): number => k.v;
const speed = (keys: readonly K[], t: number, h = 1e-4): number => (smoothAt(keys, t + h, v) - smoothAt(keys, t - h, v)) / (2 * h);

describe('smooth tracks', () => {
  const keys: K[] = [
    { t: 0, v: 0 }, { t: 0.2, v: 1 }, { t: 0.3, v: 1.4 }, { t: 0.6, v: 3 }, { t: 0.8, v: 3 }, { t: 1, v: 2 },
  ];

  it('goes through every key at its time, holds the end values outside', () => {
    for (const k of keys) expect(smoothAt(keys, k.t, v)).toBeCloseTo(k.v, 9);
    expect(smoothAt(keys, -1, v)).toBe(0);
    expect(smoothAt(keys, 2, v)).toBe(2);
  });

  it('never goes past a key\'s value between two keys', () => {
    for (let i = 0; i + 1 < keys.length; i++) {
      const a = keys[i]!, b = keys[i + 1]!;
      const lo = Math.min(a.v, b.v) - 1e-9, hi = Math.max(a.v, b.v) + 1e-9;
      for (let t = a.t; t <= b.t; t += 0.002) {
        const x = smoothAt(keys, t, v);
        expect(x).toBeGreaterThanOrEqual(lo);
        expect(x).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('passes a key it goes on through at speed, the same speed either side (no stop, no kink)', () => {
    for (const t of [0.2, 0.3]) {
      const left = speed(keys, t - 1e-3), right = speed(keys, t + 1e-3);
      expect(Math.abs(left - right)).toBeLessThan(0.05 * Math.abs(left) + 0.05);
      expect(speed(keys, t)).toBeGreaterThan(1);
    }
    // It turns back at 0.8 and stands still from 0.6 to 0.8: it stops at those keys, as it must.
    expect(Math.abs(speed(keys, 0.6, 1e-6))).toBeLessThan(1e-3);
  });

  it('a hold stops there; a dead hold arrives at speed and stops dead', () => {
    const held: K[] = [{ t: 0, v: 0 }, { t: 0.2, v: 1, hold: true }, { t: 0.4, v: 2 }];
    expect(Math.abs(speed(held, 0.2, 1e-6))).toBeLessThan(1e-3);
    const dead: K[] = [{ t: 0, v: 0 }, { t: 0.1, v: 1 }, { t: 0.2, v: 3, hold: 'dead' }, { t: 0.4, v: 3 }];
    expect(speed(dead, 0.2 - 2e-4, 1e-4)).toBeGreaterThan(15);
    expect(Math.abs(speed(dead, 0.2 + 2e-4, 1e-4))).toBeLessThan(1e-6);
  });

  it('a snap key jumps at its time', () => {
    const snap: K[] = [{ t: 0, v: 0 }, { t: 0.2, v: 1, ease: 'snap' }];
    expect(smoothAt(snap, 0.19, v)).toBe(0);
    expect(smoothAt(snap, 0.2, v)).toBe(1);
  });

  it('steps stay on their straight legs, pass a key moving, and stop dead where held', () => {
    const steps: StepKey[] = [
      { t: 0.3, fwd: 0, right: 0 }, { t: 0.4, fwd: 1, right: 0 }, { t: 0.5, fwd: 1, right: 2, hold: 'dead' },
    ];
    const scene = { steps, smooth: true };
    const p = new THREE.Vector3();
    const leg = { leg: 0, frac: 0 };
    for (let t = 0.3; t <= 0.5; t += 0.005) {
      stepsAt(scene, t, p);
      // On one of the two legs.
      expect(Math.min(Math.abs(p.z), Math.abs(p.x - 1))).toBeLessThan(1e-9);
      stepLegSmooth(steps, t, leg);
      expect(leg.frac).toBeGreaterThanOrEqual(0);
      expect(leg.frac).toBeLessThanOrEqual(1);
    }
    // Through the corner at speed.
    const a = stepsAt(scene, 0.399, new THREE.Vector3()), b = stepsAt(scene, 0.401, new THREE.Vector3());
    expect(a.distanceTo(b) / 0.002).toBeGreaterThan(5);
    // Arrives moving, stays.
    const c = stepsAt(scene, 0.499, new THREE.Vector3()), d = stepsAt(scene, 0.5, new THREE.Vector3());
    expect(c.distanceTo(d) / 0.001).toBeGreaterThan(10);
    expect(stepsAt(scene, 0.6, new THREE.Vector3()).distanceTo(d)).toBe(0);
  });

  it('a scene without `smooth` samples exactly as before', () => {
    const camera: CamKey[] = [{ t: 0.2, drop: 0 }, { t: 0.4, drop: 0.1, yaw: 0.2, ease: 'in' }, { t: 0.5, free: 1, ease: 'linear' }];
    const steps: StepKey[] = [{ t: 0.3, fwd: 0, right: 0 }, { t: 0.5, fwd: 2, right: -1, ease: 'out' }];
    const scene = { camera, steps };
    for (let t = 0; t < 0.7; t += 0.01) {
      expect(cameraAt(scene, t, new THREE.Vector3())).toEqual(sampleCamera(camera, t, new THREE.Vector3()));
      expect(freeAt(scene, t)).toBe(sampleFree(camera, t));
      expect(stepsAt(scene, t, new THREE.Vector3())).toEqual(sampleSteps(steps, t, new THREE.Vector3()));
    }
  });
});

describe('smooth katana scenes', () => {
  it('every katana scene is smooth, the disarm aside (being rebuilt on its own branch)', () => {
    const katana = SCENES.filter(s => s.id.startsWith('katana') && s.id !== 'katanaDisarm');
    expect(katana.map(s => s.id).sort()).toEqual(
      ['katanaBash', 'katanaBehead', 'katanaBisect', 'katanaCuts', 'katanaDraw', 'katanaFace', 'katanaFours', 'katanaReversal', 'katanaRise', 'katanaSkewer', 'katanaSpin', 'katanaStab', 'katanaYSplit'],
    );
    for (const s of katana) expect(s.smooth, s.id).toBe(true);
  });
});
