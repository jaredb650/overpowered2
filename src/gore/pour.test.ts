import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { BloodSurfacePool, buildWalkMesh } from '../characters/anatomy/bloodSurface';
import type { LoadedModel } from '../characters/model';
import { HumanoidBone, humanoidRig } from '../characters/rig';
import type { CharacterInstance, RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { BLOOD_STRIDE } from '../fx/layers/hose';
import { DECAL_RINGS, Decals, RING_CAPACITY } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { makeCtx } from '../sandbox/harness';
import { BloodField, BloodTuning } from './blood';
import { poolDiameterForVolume, PourField, PourTuning } from './pour';
import type { SpurtField } from './spurt';
import { SurfaceBloodField } from './surfaceBlood';

const flowWas = DevFlags.bloodFlow;
afterEach(() => {
  DevFlags.bloodFlow = flowWas;
});

interface PoolRecord {
  handle: number;
  x: number;
  y: number;
  z: number;
  diameter: number;
  aspect: number;
  style: 'pour' | 'death';
  updates: number;
  ripples: number;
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
  const splats: { x: number; y: number; z: number; size: number; how?: string }[] = [];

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
        splat(p: THREE.Vector3, _n: THREE.Vector3, size: number, _vel: THREE.Vector3, how?: string) {
          splats.push({ x: p.x, y: p.y, z: p.z, size, how });
        },
        clear() { pools.clear(); },
        placePool(p: THREE.Vector3, _n: THREE.Vector3, diameter: number, _rot = 0, aspect = 1, style: 'pour' | 'death' = 'pour') {
          placePoolCalls++;
          const handle = nextHandle++;
          pools.set(handle, { handle, x: p.x, y: p.y, z: p.z, diameter, aspect, style, updates: 0, ripples: 0, lastTouchedAt: elapsed });
          return handle;
        },
        updatePool(handle: number, diameter: number, now: number, ripple = false) {
          const rec = pools.get(handle);
          if (!rec) return false;
          updatePoolCalls++;
          rec.diameter = diameter;
          rec.updates++;
          if (ripple) rec.ripples++;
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
    splats,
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

    // Let the released lone drop fall to the floor (0.9 m takes ~0.41 s): leaves an irregular droplet (never a round disc) + crown splash.
    h.advance(0.6);
    expect(h.pour.dropsLanded).toBeGreaterThanOrEqual(1);
    expect(h.splashes.length).toBeGreaterThanOrEqual(1);
    expect(h.splashes[0]!.isStream).toBe(false);
    expect(h.splats.length).toBeGreaterThanOrEqual(1);
    expect(h.splats[0]!.how).toBe('drop');
    expect(h.placePoolCalls).toBe(0);

    // A second drop landing in the same spot merges with the first to start one cohesive pool.
    h.pour.feed(char, bone, 0, 0, 0, 0, 0.3, 1);
    h.advance(1.5);
    expect(h.placePoolCalls).toBe(1);
  });

  it('transitions to a continuous 3-6 mm stream: unbroken at high flow, breaks into beads at low flow, then falls back to drips', () => {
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

    // High flow: continuous unbroken stream all the way down a 1.0 m drop (0 breakup drops).
    for (let i = 0; i < 4; i++) {
      h.pour.feed(char, bone, 0, 0, 0, 0, 0.4, 2);
      h.advance(0.2);
    }
    const chain = new Float32Array(256 * BLOOD_STRIDE);
    const highPts = h.pour.append(chain, 0);
    let highStreamPts = 0;
    let highBreakupPts = 0;
    let minStreamY = Infinity;
    for (let i = 0; i < highPts; i++) {
      const y = chain[i * BLOOD_STRIDE + 1]!;
      const age = chain[i * BLOOD_STRIDE + 3]!;
      const push = chain[i * BLOOD_STRIDE + 6]!;
      expect(push).toBeLessThan(0); // negative push encodes physical diameter in metres
      if (age === -1) {
        highStreamPts++;
        minStreamY = Math.min(minStreamY, y);
      }
      if (age === -2) highBreakupPts++;
    }
    expect(highStreamPts).toBeGreaterThanOrEqual(8);
    expect(highBreakupPts).toBe(0);
    expect(minStreamY).toBeLessThan(0.08);

    // Let flow decay toward low-flow stream (still streaming, not yet drips): lower part breaks into falling beads.
    let sawLowFlowBreakup = false;
    let sawDripFallback = false;
    for (let i = 0; i < 260; i++) {
      h.step(1 / 60);
      const lip = h.pour.inspectLips()[0];
      if (!lip) break;
      if (lip.mode === 'stream' && !sawLowFlowBreakup) {
        const pts = h.pour.append(chain, 0);
        let streamPts = 0;
        let breakupDropPts = 0;
        for (let k = 0; k < pts; k++) {
          const age = chain[k * BLOOD_STRIDE + 3]!;
          if (age === -1) streamPts++;
          if (age === -2) breakupDropPts++;
        }
        if (streamPts >= 5 && breakupDropPts >= 4) sawLowFlowBreakup = true;
      }
      if (lip.mode === 'drip') {
        sawDripFallback = true;
        break;
      }
    }
    expect(sawLowFlowBreakup).toBe(true);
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
    decals.add('blood', pos, nrm, 0.3);
    expect(decals.updatePool(0, 0.25, 20.0)).toBe(false);
  });

  it('standing man pours from hip/belt hem (>= 0.6 m), hanging hand pours off fingertips, lying body pours off side edge, and far body is not running', () => {
    DevFlags.bloodFlow = true;
    const rig = humanoidRig('test_trooper');
    // Build bind positions from rig bone offsets.
    const bindPositions: THREE.Vector3[] = [];
    for (let i = 0; i < rig.bones.length; i++) {
      const def = rig.bones[i]!;
      const p = new THREE.Vector3(def.offset[0], def.offset[1], def.offset[2]);
      if (def.parent >= 0) p.add(bindPositions[def.parent]!);
      bindPositions.push(p);
    }
    const hipY = bindPositions[HumanoidBone.hips]!.y;
    const handPos = bindPositions[HumanoidBone.handL]!;

    // Build a simple closed cylindrical torso (chest/spine/hips) + hanging hand cylinder.
    const pos: number[] = [];
    const uv: number[] = [];
    const skinIdx: number[] = [];
    const skinW: number[] = [];
    const idx: number[] = [];
    const addCyl = (cx: number, cz: number, yTop: number, yBot: number, rad: number, segs: number, rows: number, boneForY: (y: number) => number, u0: number, u1: number) => {
      const base = pos.length / 3;
      for (let r = 0; r <= rows; r++) {
        const t = r / rows;
        const y = yTop + (yBot - yTop) * t;
        const b = boneForY(y);
        for (let s = 0; s <= segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          pos.push(cx + Math.cos(a) * rad, y, cz + Math.sin(a) * rad);
          uv.push(u0 + (s / segs) * (u1 - u0), 0.05 + t * 0.9);
          skinIdx.push(b, 0, 0, 0);
          skinW.push(255, 0, 0, 0);
        }
      }
      const stride = segs + 1;
      for (let r = 0; r < rows; r++) {
        for (let s = 0; s < segs; s++) {
          const a = base + r * stride + s;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          idx.push(a, b, c, b, d, c);
        }
      }
    };
    addCyl(0, 0, hipY + 0.45, hipY - 0.12, 0.16, 16, 12, y => (y > hipY + 0.22 ? HumanoidBone.chest : y > hipY + 0.08 ? HumanoidBone.spine : HumanoidBone.hips), 0.05, 0.55);
    addCyl(handPos.x, handPos.z, handPos.y + 0.01, handPos.y - 0.11, 0.035, 10, 4, () => HumanoidBone.handL, 0.6, 0.95);

    const geom = new THREE.BufferGeometry();
    geom.setIndex(idx);
    const model = {
      attributes: {
        position: new THREE.BufferAttribute(new Float32Array(pos), 3),
        normal: new THREE.BufferAttribute(new Float32Array(pos.length), 3),
        uv: new THREE.BufferAttribute(new Float32Array(uv), 2),
        skinIndex: new THREE.BufferAttribute(new Uint8Array(skinIdx), 4),
        skinWeight: new THREE.BufferAttribute(new Uint8Array(skinW), 4),
      },
      lods: [geom, geom],
      meta: { rigBoneCount: rig.bones.length },
    } as unknown as LoadedModel;
    const walkMesh = buildWalkMesh(model);
    const bloodPool = new BloodSurfacePool();

    const makeHumanoid = (scene: THREE.Scene, x: number, y: number, z: number, lying = false) => {
      const root = new THREE.Group();
      root.position.set(x, y, z);
      if (lying) root.rotation.x = -Math.PI / 2;
      scene.add(root);
      const bones: THREE.Bone[] = [];
      for (let i = 0; i < rig.bones.length; i++) {
        const def = rig.bones[i]!;
        const b = new THREE.Bone();
        b.position.set(def.offset[0], def.offset[1], def.offset[2]);
        if (def.parent >= 0) bones[def.parent]!.add(b);
        else root.add(b);
        bones.push(b);
      }
      root.updateMatrixWorld(true);
      return {
        root,
        bones,
        rig,
        bloodMapLayer: 1,
        setBloodMapLayer() {},
        setBloodiness() {},
        a: { interior: true, walkMesh, bindPositions, bloodPool },
      } as unknown as CharacterInstance;
    };

    const h = makeHarness({ playerPos: new THREE.Vector3(0, 1.6, 0) });
    const bloodStub = { drip() {}, droplet() {} } as unknown as BloodField;
    const spurtStub = { start: () => 0, stop() {}, pulse() {} } as unknown as SpurtField;
    const surface = new SurfaceBloodField(h.ctx, bloodStub, spurtStub, bloodPool, h.pour);

    // 1. Standing man wounded on the chest at z = 3 m: pours at >= 0.6 m (hip/belt hem), dropHeight >= 0.5 m.
    const standing = makeHumanoid(h.scene, 0, 0, 3);
    const chestHit = new THREE.Vector3(0, hipY + 0.30, 3 + 0.16);
    surface.bleedWound(standing, { bone: HumanoidBone.chest, point: chestHit, tier: 2, duration: 20 });
    expect(surface.isRunningFor(standing.root)).toBe(true);
    for (let i = 0; i < 180; i++) {
      h.step(1 / 60);
      surface.update(1 / 60);
    }
    const standingLips = h.pour.inspectLips();
    expect(standingLips.length).toBeGreaterThanOrEqual(1);
    expect(standingLips.some(l => l.y >= 0.6 && l.dropHeight >= 0.5)).toBe(true);
    expect(h.pour.isPouringFor(standing.root)).toBe(true);

    // 2. Hanging hand wounded: pours directly off the hand/fingertips (>= 0.6 m).
    h.pour.clear();
    surface.clear();
    const handMan = makeHumanoid(h.scene, 0, 0, 3);
    const handHit = new THREE.Vector3(handPos.x, handPos.y - 0.01, 3 + handPos.z + 0.035);
    surface.bleedWound(handMan, { bone: HumanoidBone.handL, point: handHit, tier: 2, duration: 20 });
    for (let i = 0; i < 120; i++) {
      h.step(1 / 60);
      surface.update(1 / 60);
    }
    const handLips = h.pour.inspectLips();
    expect(handLips.length).toBeGreaterThanOrEqual(1);
    expect(handLips.some(l => l.y >= 0.6)).toBe(true);

    // 3. Lying body wounded on the side of the torso: pours off lowest side edge into a floor pool.
    h.pour.clear();
    surface.clear();
    const lying = makeHumanoid(h.scene, 0, 0.18, 3, true);
    const sideWorld = new THREE.Vector3(0.15, hipY + 0.25, 0.05).sub(bindPositions[HumanoidBone.chest]!).applyMatrix4(lying.bones[HumanoidBone.chest]!.matrixWorld);
    surface.bleedWound(lying, { bone: HumanoidBone.chest, point: sideWorld, tier: 2, duration: 20 });
    for (let i = 0; i < 180; i++) {
      h.step(1 / 60);
      surface.update(1 / 60);
    }
    expect(h.pour.inspectLips().length).toBeGreaterThanOrEqual(1);
    expect(h.pour.poolCount).toBeGreaterThanOrEqual(1);

    // 4. Far body (> 32 m away) is outside near set -> isRunningFor returns false.
    const farMan = makeHumanoid(h.scene, 0, 0, 45);
    surface.bleedWound(farMan, { bone: HumanoidBone.chest, point: new THREE.Vector3(0, hipY + 0.30, 45 + 0.16), tier: 2, duration: 20 });
    expect(surface.isRunningFor(farMan.root)).toBe(false);
  });

  it('routes resting-body floor stains via feedFloor / feedFloorAt into smooth merged pools and reports wet spots', () => {
    const h = makeHarness();
    const wetSpots: { x: number; y: number; z: number; r: number }[] = [];
    h.pour.onWetSpot = (x, y, z, r) => wetSpots.push({ x, y, z, r });

    // Direct floor feed places one smooth pour pool and notifies onWetSpot for footprints.
    expect(h.pour.feedFloor(new THREE.Vector3(1.0, 0.25, 2.0), 2.5)).toBe(true);
    expect(h.placePoolCalls).toBe(1);
    expect(h.pour.poolCount).toBe(1);
    expect(wetSpots.length).toBe(1);
    const firstDia = h.pour.inspectPools()[0]!.diameter;

    // A nearby low-body spurt/soak landing within the wider resting-body joinRadius (0.34 m) merges into the same pool.
    expect(h.pour.feedFloorAt(new THREE.Vector3(1.26, 0, 2.04), new THREE.Vector3(0, 1, 0), 1.4, 0.34)).toBe(true);
    expect(h.placePoolCalls).toBe(1);
    expect(h.updatePoolCalls).toBeGreaterThanOrEqual(1);
    expect(h.pour.poolCount).toBe(1);
    expect(h.pour.inspectPools()[0]!.diameter).toBeGreaterThan(firstDia);

    // Wall / steep normals are rejected so vertical bullet splatter stays on decals.
    expect(h.pour.feedFloorAt(new THREE.Vector3(1.0, 0.5, 2.0), new THREE.Vector3(1, 0, 0), 1.0, 0.34)).toBe(false);
    expect(h.placePoolCalls).toBe(1);
  });

  it('grows ONE irregular non-rippling death pool under a lying body scaled by wound severity (limb < torso < sever) and merges slow drips', () => {
    const runKind = (kind: 'limb' | 'torso' | 'sever') => {
      const h = makeHarness();
      const { char } = makeFakeChar(h.scene, 0, 0.15, 3);
      expect(h.pour.startDeathPool(char.root, new THREE.Vector3(0, 0.15, 3), 0.7, 0.7, kind)).toBe(true);
      expect(h.pour.hasDeathPool(char.root)).toBe(true);
      expect(h.placePoolCalls).toBe(1);
      const rec = h.pools.get(1)!;
      expect(rec.style).toBe('death');
      expect(rec.aspect).toBeGreaterThan(1.2);

      h.advance(5);
      const d5 = h.pour.inspectPools()[0]!.diameter;
      h.advance(10);
      const d15 = h.pour.inspectPools()[0]!.diameter;
      // Slow drips landing nearby merge into the ONE death pool without creating extra pools or ripples.
      h.pour.feedFloorAt(new THREE.Vector3(0.25, 0, 3.15), new THREE.Vector3(0, 1, 0), 0.2);
      h.advance(15);
      const d30 = h.pour.inspectPools()[0]!.diameter;

      expect(h.pour.poolCount).toBe(1);
      expect(h.placePoolCalls).toBe(1);
      expect(rec.ripples).toBe(0);
      return { d5, d15, d30 };
    };

    const limb = runKind('limb');
    const torso = runKind('torso');
    const sever = runKind('sever');

    // Torso target: ~30 cm @ 5 s, ~60 cm @ 15 s, 80-100 cm @ 30 s.
    expect(torso.d5).toBeGreaterThan(0.24);
    expect(torso.d5).toBeLessThan(0.36);
    expect(torso.d15).toBeGreaterThan(0.50);
    expect(torso.d15).toBeLessThan(0.68);
    expect(torso.d30).toBeGreaterThanOrEqual(0.80);
    expect(torso.d30).toBeLessThanOrEqual(1.00);

    // Limb wound stays smaller; severed neck/limb grows bigger and faster.
    expect(limb.d15).toBeLessThan(torso.d15 * 0.75);
    expect(limb.d30).toBeLessThan(torso.d30 * 0.75);
    expect(sever.d5).toBeGreaterThan(torso.d5 * 1.3);
    expect(sever.d15).toBeGreaterThan(torso.d15 * 1.3);
    expect(sever.d30).toBeGreaterThan(torso.d30);
  });

  it('triggers ripples only inside existing pour pools >= 10 cm and never spawns polka-dot pools along a moving stream', () => {
    const h = makeHarness();
    // 1. Small pour pool (< 10 cm) does NOT ripple when fed; once >= 10 cm, subsequent feeds ripple.
    h.pour.feedFloorAt(new THREE.Vector3(0, 0, 2), new THREE.Vector3(0, 1, 0), 0.6);
    const rec = h.pools.get(1)!;
    expect(rec.diameter).toBeLessThan(PourTuning.rippleMinDiameter);
    expect(rec.ripples).toBe(0);

    h.pour.feedFloorAt(new THREE.Vector3(0.02, 0, 2), new THREE.Vector3(0, 1, 0), 0.3);
    expect(rec.diameter).toBeLessThan(PourTuning.rippleMinDiameter);
    expect(rec.ripples).toBe(0);

    // Grow past 10 cm -> ripples now fire on drops inside the existing large pool.
    h.pour.feedFloorAt(new THREE.Vector3(0.01, 0, 2), new THREE.Vector3(0, 1, 0), 5.0);
    expect(rec.diameter).toBeGreaterThanOrEqual(PourTuning.rippleMinDiameter);
    expect(rec.ripples).toBeGreaterThanOrEqual(1);

    // 2. Fast-moving/flying body in stream mode paints directional droplets rather than round polka-dot pools.
    const hMove = makeHarness();
    const { char, bone } = makeFakeChar(hMove.scene, 0, 0.4, 2);
    hMove.pour.feed(char, bone, 0, 0, 0, 0, 0.8, 2);
    hMove.pour.feed(char, bone, 0, 0, 0, 0, 0.8, 2);
    for (let i = 0; i < 45; i++) {
      char.root.position.x += 0.08; // ~4.8 m/s horizontal fling
      char.root.updateMatrixWorld(true);
      hMove.step(1 / 60);
    }
    expect(hMove.placePoolCalls).toBe(0);
    expect(hMove.splats.length).toBeGreaterThanOrEqual(1);
  });

  it('encodes death pool style & aspect ratio in real Decals without ever setting the ripple flag', () => {
    const patcher = { apply() {} } as unknown as MaterialPatcher;
    const decals = new Decals(patcher, makeFakeBaked());
    const handle = decals.placePool(new THREE.Vector3(0, 0, 2), new THREE.Vector3(0, 1, 0), 0.20, 0.4, 1.38, 'death');
    expect(handle).toBeGreaterThanOrEqual(0);
    let bloodBase = 0;
    for (const r of DECAL_RINGS) {
      if (r === 'blood') break;
      bloodBase += RING_CAPACITY[r];
    }
    const attr = decals.mesh.geometry.getAttribute('aDecal') as THREE.InstancedBufferAttribute;
    const mArr = decals.mesh.instanceMatrix.array as Float32Array;
    // Death pools encode fract(aDecal.x) > 0.68 (~0.85) and preserve aspect > 1.3 on growth even if ripple=true is passed.
    const frac0 = attr.getX(bloodBase) - Math.floor(attr.getX(bloodBase));
    expect(frac0).toBeGreaterThan(0.68);
    expect(decals.updatePool(handle, 0.85, 15.0, true)).toBe(true);
    const frac1 = attr.getX(bloodBase) - Math.floor(attr.getX(bloodBase));
    expect(frac1).toBeGreaterThan(0.68);
    const base = bloodBase * 16;
    const lenA = Math.hypot(mArr[base]!, mArr[base + 1]!, mArr[base + 2]!);
    const lenB = Math.hypot(mArr[base + 4]!, mArr[base + 5]!, mArr[base + 6]!);
    expect(lenA / lenB).toBeCloseTo(1.38, 1);
  });
});



describe('spill lifetimes', () => {
  it('caches misses, budgets the first probes and never splashes on an imaginary floor', () => {
    const h = makeHarness();
    let rays = 0;
    h.ctx.physics.raycastInto = () => { rays++; return false; };
    for (let i = 0; i < PourTuning.maxPoints; i++) {
      const { char, bone } = makeFakeChar(h.scene, i, 1, 0);
      h.pour.feed(char, bone, 0, 0, 0, 0, i ? 0.8 : 0.01, 3);
    }
    h.step(1 / 60);
    expect(rays).toBe(PourTuning.raysPerFrame);
    h.advance(0.1);
    expect(rays).toBe(PourTuning.maxPoints);
    h.advance(10);
    expect(h.splashes).toHaveLength(0);
    expect(h.pools.size).toBe(0);
    expect(h.pour.activeCount).toBe(0);
  });

  it('grows a loose-piece spill without stacking or rotating decals', () => {
    const h = makeHarness();
    const blood = new BloodField(h.ctx);
    blood.pool(new THREE.Vector3(0, 0.1, 0), 0.8, 1);
    let last = 0;
    for (let i = 0; i < 90; i++) {
      h.step(1 / 60);
      blood.update(1 / 60);
      const rec = h.pools.get(1)!;
      expect(rec.diameter).toBeGreaterThanOrEqual(last);
      last = rec.diameter;
    }
    expect(last).toBeCloseTo(0.8 * 0.72);
    expect(h.placePoolCalls).toBe(1);
    expect(h.updatePoolCalls).toBeGreaterThan(8);
    expect(h.updatePoolCalls).toBeLessThanOrEqual(21);
  });

  it('defers a one-time landing when the frame is full and discards pending spills on sweep', () => {
    const h = makeHarness();
    const blood = new BloodField(h.ctx);
    const p = new THREE.Vector3(0, 0.1, 0);
    for (let i = 0; i < BloodTuning.maxQueued; i++) blood.splatRay(p, new THREE.Vector3(1, 0, 0), 2, 0.1);
    blood.update(1 / 60);
    expect(blood.raysUsed).toBe(BloodTuning.raysPerFrame);
    blood.pool(p, 0.8, 2);
    p.x = 5;
    blood.update(1 / 60);
    expect(h.pools.get(1)?.x).toBe(0);
    expect(blood.raysUsed).toBeLessThanOrEqual(BloodTuning.raysPerFrame);
    blood.pool(p, 0.6, 2);
    blood.sweep();
    blood.update(1 / 60);
    expect(h.placePoolCalls).toBe(1);
  });

  it('resumes a finished pool from its old edge and replaces only a retired handle', () => {
    const h = makeHarness();
    const owner = new THREE.Group();
    const p = new THREE.Vector3(0, 0.9, 0);
    expect(h.pour.startDeathPool(owner, p, 1, 0, 'limb', 0.58)).toBe(false);
    p.y = 0.12;
    expect(h.pour.startDeathPool(owner, p, 1, 0, 'limb', 0.58)).toBe(true);
    h.advance(30);
    const old = h.pools.get(1)!.diameter;
    h.pour.upgradeDeathPool(owner, 'sever');
    h.step(1 / 60);
    expect(h.pools.get(1)!.diameter - old).toBeLessThan(0.04);
    h.pools.clear();
    h.advance(25);
    expect(h.placePoolCalls).toBe(2);
    expect(h.pools.get(2)!.diameter).toBeGreaterThanOrEqual(PourTuning.death.sever.targetMin);
  });
});
