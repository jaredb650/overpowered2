import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CharacterInstance, RayHit } from '../core/contracts';
import { BLOOD_STRIDE } from '../fx/layers/hose';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { makeCtx } from '../sandbox/harness';
import { poolDiameterForVolume, PourField, PourTuning } from './pour';

interface PoolRecord {
  handle: number;
  x: number;
  y: number;
  z: number;
  diameter: number;
  updates: number;
  lastTouchedAt: number;
}

function makeFakeChar(scene: THREE.Scene, x: number, y: number, z: number): { char: CharacterInstance; bone: THREE.Object3D } {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  scene.add(root);
  const bone = new THREE.Object3D();
  bone.position.set(0, y, 0);
  root.add(bone);
  root.updateMatrixWorld(true);
  const char = {
    root,
    bones: [bone],
  } as unknown as CharacterInstance;
  return { char, bone };
}

function makeHarness(opts?: { playerPos?: THREE.Vector3 }) {
  let elapsed = 0;
  const scene = new THREE.Scene();
  const pools = new Map<number, PoolRecord>();
  let nextHandle = 1;
  let placePoolCalls = 0;
  let updatePoolCalls = 0;
  const splashes: { x: number; y: number; z: number; isStream: boolean }[] = [];

  const playerPos = opts?.playerPos?.clone() ?? new THREE.Vector3(0, 1.6, 0);

  const ctx = makeCtx({
    time: {
      get elapsed() { return elapsed; },
      dt: 1 / 60,
      scale: 1,
      paused: false,
      setScale() {},
      pause() {},
      resume() {},
    } as unknown as ReturnType<typeof makeCtx>['time'],
    player: {
      position: playerPos,
    } as unknown as ReturnType<typeof makeCtx>['player'],
    physics: {
      raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: RayHit) => {
        if (d.y < -1e-4 && o.y >= 0) {
          const dist = o.y / -d.y;
          if (dist <= max) {
            out.point.set(o.x + d.x * dist, 0, o.z + d.z * dist);
            out.normal.set(0, 1, 0);
            out.distance = dist;
            out.surface = 'concrete';
            out.collider = null;
            return true;
          }
        }
        return false;
      },
    } as unknown as ReturnType<typeof makeCtx>['physics'],
    fx: {
      bloodPourSplash: (at: THREE.Vector3, isStream = false) => {
        splashes.push({ x: at.x, y: at.y, z: at.z, isStream });
      },
    } as unknown as ReturnType<typeof makeCtx>['fx'],
    render: {
      camera: { position: playerPos },
      decals: {
        add() {},
        splat() {},
        clear() { pools.clear(); },
        placePool(p: THREE.Vector3, _n: THREE.Vector3, diameter: number) {
          placePoolCalls++;
          const handle = nextHandle++;
          pools.set(handle, { handle, x: p.x, y: p.y, z: p.z, diameter, updates: 0, lastTouchedAt: elapsed });
          return handle;
        },
        updatePool(handle: number, diameter: number, now: number) {
          const rec = pools.get(handle);
          if (!rec) return false;
          updatePoolCalls++;
          rec.diameter = diameter;
          rec.updates++;
          rec.lastTouchedAt = now;
          return true;
        },
      },
    } as unknown as ReturnType<typeof makeCtx>['render'],
  });

  const pour = new PourField(ctx);

  const step = (dt: number) => {
    elapsed += dt;
    pour.update(dt);
  };

  const advance = (seconds: number, dt = 1 / 60) => {
    const steps = Math.max(1, Math.round(seconds / dt));
    for (let i = 0; i < steps; i++) step(dt);
  };

  return {
    ctx,
    scene,
    pour,
    pools,
    splashes,
    playerPos,
    get placePoolCalls() { return placePoolCalls; },
    get updatePoolCalls() { return updatePoolCalls; },
    get elapsed() { return elapsed; },
    step,
    advance,
  };
}

function makeFakeBaked(): BakedSet {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  return {
    albedo: tex,
    surface: tex,
  } as unknown as BakedSet;
}

describe('PourField (blood pour-off & cohesive floor pool)', () => {
  it('merges drip points within 3 cm on the same body and separates points further apart', () => {
    const h = makeHarness();
    const { char, bone } = makeFakeChar(h.scene, 0, 1.0, 2);

    // Two streaks arriving 2.2 cm apart (< 3 cm merge radius) merge into one pour point.
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.3, 1);
    h.pour.feed(char, bone, 0, 0.022, 0.005, 0, 0.3, 1);
    expect(h.pour.activeCount).toBe(1);
    expect(h.pour.merges).toBe(1);

    // A third streak 5 cm away (> 3 cm) creates a second distinct pour point.
    h.pour.feed(char, bone, 0, 0.08, 0, 0, 0.3, 1);
    expect(h.pour.activeCount).toBe(2);
  });

  it('grows a hanging bead from ~2 mm to 5-8 mm over 0.3-0.8 s and releases a falling drop', () => {
    const h = makeHarness();
    const { char, bone } = makeFakeChar(h.scene, 0, 0.9, 2);

    // Low-tier trickle stays in drip mode and forms a hanging bead.
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.3, 1);
    h.step(1 / 60);

    const early = h.pour.inspectLips()[0]!;
    expect(early.mode).toBe('drip');
    expect(early.beadDia).toBeGreaterThanOrEqual(0.0018);
    expect(early.beadDia).toBeLessThan(0.004);

    let maxBeadBeforeRelease = early.beadDia;
    let releaseTime = -1;
    for (let i = 0; i < 60; i++) {
      h.step(1 / 60);
      const lip = h.pour.inspectLips()[0];
      if (!lip) break;
      if (lip.beadReleases === 0) {
        maxBeadBeforeRelease = Math.max(maxBeadBeforeRelease, lip.beadDia);
      } else if (releaseTime < 0) {
        releaseTime = h.elapsed;
        break;
      }
    }

    expect(releaseTime).toBeGreaterThanOrEqual(0.28);
    expect(releaseTime).toBeLessThanOrEqual(0.85);
    expect(maxBeadBeforeRelease).toBeGreaterThanOrEqual(0.005);
    expect(maxBeadBeforeRelease).toBeLessThanOrEqual(0.0082);
    expect(h.pour.beadsReleased).toBeGreaterThanOrEqual(1);

    // Let the released drop fall to the floor (0.9 m takes ~0.41 s) and emit a crown splash.
    h.advance(0.6);
    expect(h.pour.dropsLanded).toBeGreaterThanOrEqual(1);
    expect(h.splashes.length).toBeGreaterThanOrEqual(1);
    expect(h.splashes[0]!.isStream).toBe(false);
    expect(h.placePoolCalls).toBe(1);
  });

  it('transitions to a continuous 3-6 mm stream above flow threshold, breaks up below 0.6 m, and falls back to drips', () => {
    const h = makeHarness();
    const { char, bone } = makeFakeChar(h.scene, 0, 1.0, 2);

    // Feed a tier 2 wound with multiple streaks within 1 s -> enters stream mode.
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.45, 2);
    h.advance(0.15);
    h.pour.feed(char, bone, 0, 0.005, 0, 0, 0.45, 2);
    h.advance(0.25);

    const streaming = h.pour.inspectLips()[0]!;
    expect(streaming.mode).toBe('stream');
    expect(streaming.streamWidth).toBeGreaterThanOrEqual(0.003);
    expect(streaming.streamWidth).toBeLessThanOrEqual(0.006);

    // Let stream reach the floor (1.0 m > 0.6 m breakup threshold) and check BLOOD_HOSE append output.
    for (let i = 0; i < 4; i++) {
      h.pour.feed(char, bone, 0, 0, 0, 0, 0.4, 2);
      h.advance(0.2);
    }
    const chain = new Float32Array(256 * BLOOD_STRIDE);
    const pts = h.pour.append(chain, 0);
    // Continuous stream (STREAM_SEGMENTS + 1 = 9) + lower breakup drops (pairs of 2 points each).
    expect(pts).toBeGreaterThan(10);
    let streamPts = 0;
    let breakupDropPts = 0;
    for (let i = 0; i < pts; i++) {
      const age = chain[i * BLOOD_STRIDE + 3]!;
      const push = chain[i * BLOOD_STRIDE + 6]!;
      expect(push).toBeLessThan(0); // negative push encodes physical diameter in metres
      if (age === -1) streamPts++;
      if (age === -2) breakupDropPts++;
    }
    expect(streamPts).toBeGreaterThanOrEqual(5);
    expect(breakupDropPts).toBeGreaterThanOrEqual(4);

    // Stop feeding: flow decays and stream drops back to drips before retiring.
    let sawDripFallback = false;
    for (let i = 0; i < 240; i++) {
      h.step(1 / 60);
      const lip = h.pour.inspectLips()[0];
      if (lip && lip.mode === 'drip') {
        sawDripFallback = true;
        break;
      }
    }
    expect(sawDripFallback).toBe(true);
  });

  it('feeds ONE cohesive pool per pour point, growing from ~3 cm to 15-25 cm over 20 s and capping at 40 cm', () => {
    const h = makeHarness();
    const { char, bone } = makeFakeChar(h.scene, 0, 0.9, 2);

    // Initial tiny drop creates a ~3 cm pool.
    expect(poolDiameterForVolume(0.05)).toBeGreaterThanOrEqual(0.03);
    expect(poolDiameterForVolume(0.05)).toBeLessThan(0.045);

    // Steady tier 2 wound feeding a lip for 20 seconds (~0.85 vol/s, realistic bleeding hem).
    for (let s = 0; s < 20; s++) {
      h.pour.feed(char, bone, 0, 0, 0, 0, 0.42, 2);
      h.advance(0.5);
      h.pour.feed(char, bone, 0, 0.004, 0, -0.003, 0.42, 2);
      h.advance(0.5);
    }

    // All falls went into ONE pool (one placePool call, many in-place updatePool calls).
    expect(h.placePoolCalls).toBe(1);
    expect(h.updatePoolCalls).toBeGreaterThan(15);
    expect(h.pour.poolCount).toBe(1);

    const pool = h.pour.inspectPools()[0]!;
    expect(pool.diameter).toBeGreaterThanOrEqual(0.15);
    expect(pool.diameter).toBeLessThanOrEqual(0.25);

    // Extreme volume still caps cleanly at <= 40 cm.
    expect(poolDiameterForVolume(500)).toBeLessThanOrEqual(PourTuning.poolMaxDiameter + 1e-6);
    expect(PourTuning.poolMaxDiameter).toBeLessThanOrEqual(0.40);
  });

  it('joins landings within 10 cm into the existing pool and leaves the pool behind when the body moves away', () => {
    const h = makeHarness();
    const { char, bone } = makeFakeChar(h.scene, 0, 0.85, 2);

    // First pour creates pool #1 at (0, 0, 2).
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.5, 2);
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.5, 2);
    h.advance(1.0);
    expect(h.placePoolCalls).toBe(1);
    expect(h.pour.poolCount).toBe(1);
    const diaBefore = h.pour.inspectPools()[0]!.diameter;

    // Shift body 7 cm (< 10 cm join radius): new landings join pool #1 instead of spawning a second decal.
    char.root.position.set(0.07, 0, 2);
    char.root.updateMatrixWorld(true);
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.5, 2);
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.5, 2);
    h.advance(1.2);
    expect(h.placePoolCalls).toBe(1);
    expect(h.pour.poolCount).toBe(1);
    expect(h.pour.inspectPools()[0]!.diameter).toBeGreaterThan(diaBefore);

    // Move body 0.6 m away (> 10 cm): pool #1 stays at (0, 0, 2) and pool #2 forms under the new position.
    char.root.position.set(0.6, 0, 2);
    char.root.updateMatrixWorld(true);
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.5, 2);
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.5, 2);
    h.advance(1.2);
    expect(h.placePoolCalls).toBe(2);
    expect(h.pour.poolCount).toBe(2);
    const allPools = h.pour.inspectPools();
    expect(allPools[0]!.x).toBeCloseTo(0, 1);
    expect(allPools[1]!.x).toBeCloseTo(0.6, 1);
  });

  it('enforces the global cap of 8 pour points, keeping the nearest bodies', () => {
    const h = makeHarness({ playerPos: new THREE.Vector3(0, 1.6, 0) });

    // Create 10 bodies at distances 3 m .. 12 m (fed farthest-first so eviction is exercised).
    const bodies: { dist: number; char: CharacterInstance; bone: THREE.Object3D }[] = [];
    for (let i = 0; i < 10; i++) {
      const dist = 12 - i; // 12, 11, 10, ..., 3
      const { char, bone } = makeFakeChar(h.scene, 0, 1.0, dist);
      bodies.push({ dist, char, bone });
    }

    for (const b of bodies) {
      h.pour.feed(b.char, b.bone, 0, 0, 0, 0, 0.6, 2);
    }

    // Never exceeds 8 active pour points.
    expect(h.pour.activeCount).toBe(PourTuning.maxPoints);
    expect(PourTuning.maxPoints).toBe(8);
    expect(h.pour.evictions).toBe(2);

    // Remaining lips are the 8 nearest bodies (z = 3..10), not z = 11 or 12.
    const zList = h.pour.inspectLips().map(l => Math.round(l.z)).sort((a, b) => a - b);
    expect(zList).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);

    // A body even farther away (20 m) is rejected while 8 nearer bodies are active.
    const far = makeFakeChar(h.scene, 0, 1.0, 20);
    const accepted = h.pour.feed(far.char, far.bone, 0, 0, 0, 0, 0.6, 2);
    expect(accepted).toBe(false);
    expect(h.pour.activeCount).toBe(8);
  });

  it('updates a real Decals pool slot in-place without consuming extra slots and invalidates on clear()', () => {
    const patcher = { apply() {} } as unknown as MaterialPatcher;
    const decals = new Decals(patcher, makeFakeBaked());

    const pos = new THREE.Vector3(1, 0, 2);
    const nrm = new THREE.Vector3(0, 1, 0);
    const handle = decals.placePool(pos, nrm, 0.04, 0.5);
    expect(handle).toBeGreaterThanOrEqual(0);
    expect(decals.live('blood')).toBe(1);

    // Growing in-place keeps blood decal count at 1.
    expect(decals.updatePool(handle, 0.14, 5.0)).toBe(true);
    expect(decals.updatePool(handle, 0.22, 18.0)).toBe(true);
    expect(decals.live('blood')).toBe(1);

    // clear() invalidates old handle so stale updates safely return false.
    decals.clear();
    expect(decals.live('blood')).toBe(0);
    expect(decals.updatePool(handle, 0.25, 20.0)).toBe(false);
  });
});
