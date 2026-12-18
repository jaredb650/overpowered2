// Blood from the wounds (gore overhaul 2, DevFlags.bloodFlow): the soak that grows round a wound, and the paths the streaks
// take down the body. The mesh is a flat front (a chest and belly) 1.2 m tall with a pouch standing off it; the bone sits
// at the hips with no rotation, so bind space is world space until a test turns the body.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BloodSurfacePool, BLOOD_MAP_SIZE, buildWalkMesh, findNearestTri, type WalkMesh } from '../characters/anatomy/bloodSurface';
import { HumanoidBone as H } from '../characters/rig';
import type { LoadedModel } from '../characters/model';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore12 } from '../core/gore12';
import { Gore6 } from '../core/gore6';
import { WetContacts } from './wetContact';
import { noop } from '../core/stubs';
import type { BloodField } from './blood';
import { GearBlood } from './gearBlood';
import type { SpurtField } from './spurt';
import { SurfaceBloodField, SurfaceBloodTuning } from './surfaceBlood';

const flowWas = DevFlags.bloodFlow;
afterEach(() => {
  DevFlags.bloodFlow = flowWas;
});

const X0 = -0.3, X1 = 0.3, Y0 = 0.6, Y1 = 1.8, CELL = 0.04, FRONT = 0.15;
/** The front's UV island: u 0.05..0.65 across x, v 0.02..0.98 down y (top of the body at v 0.02). */
const uOf = (x: number): number => 0.05 + ((x - X0) / (X1 - X0)) * 0.6;
const vOf = (y: number): number => 0.02 + ((Y1 - y) / (Y1 - Y0)) * 0.96;

/**
 * The front as a grid of CELL squares, and with `pouch` a box 0.2 m wide standing 6 cm off it from y 1.45 down to 1.25:
 * its face (UV u 0.7..0.95) and its bottom, which faces straight down (a lip).
 */
function makeModel(pouch: boolean): LoadedModel {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const v = (x: number, y: number, z: number, u: number, w: number): number => {
    pos.push(x, y, z);
    uv.push(u, w);
    return pos.length / 3 - 1;
  };
  const nx = Math.round((X1 - X0) / CELL), ny = Math.round((Y1 - Y0) / CELL);
  const grid: number[][] = [];
  for (let j = 0; j <= ny; j++) {
    grid.push([]);
    for (let i = 0; i <= nx; i++) {
      const x = X0 + i * CELL, y = Y1 - j * CELL;
      grid[j]!.push(v(x, y, FRONT, uOf(x), vOf(y)));
    }
  }
  // Wound so that the face points at +z (towards the shooter).
  const quad = (a: number, b: number, c: number, d: number): void => {
    idx.push(a, c, b, b, c, d);
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) quad(grid[j]![i]!, grid[j]![i + 1]!, grid[j + 1]![i]!, grid[j + 1]![i + 1]!);
  if (pouch) {
    const px0 = -0.1, px1 = 0.1, top = 1.45, bot = 1.25, z = FRONT + 0.06;
    const pu = (x: number): number => 0.7 + ((x - px0) / (px1 - px0)) * 0.25;
    const pv = (y: number): number => 0.3 + ((top - y) / (top - bot)) * 0.1;
    const face: number[][] = [];
    for (let j = 0; j <= 5; j++) {
      face.push([]);
      for (let i = 0; i <= 5; i++) {
        const x = px0 + (i * (px1 - px0)) / 5, y = top - (j * (top - bot)) / 5;
        face[j]!.push(v(x, y, z, pu(x), pv(y)));
      }
    }
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) quad(face[j]![i]!, face[j]![i + 1]!, face[j + 1]![i]!, face[j + 1]![i + 1]!);
    // The bottom: from the face's lower edge back to the front, facing down.
    const back: number[] = [];
    for (let i = 0; i <= 5; i++) {
      const x = px0 + (i * (px1 - px0)) / 5;
      back.push(v(x, bot, FRONT + 0.005, pu(x), 0.42));
    }
    for (let i = 0; i < 5; i++) quad(face[5]![i]!, face[5]![i + 1]!, back[i]!, back[i + 1]!);
  }
  const n = pos.length / 3;
  const geom = new THREE.BufferGeometry();
  geom.setIndex(idx);
  return {
    attributes: {
      position: new THREE.BufferAttribute(new Float32Array(pos), 3),
      normal: new THREE.BufferAttribute(new Float32Array(pos.length), 3),
      uv: new THREE.BufferAttribute(new Float32Array(uv), 2),
      skinIndex: new THREE.BufferAttribute(new Uint8Array(n * 4), 4),
      skinWeight: new THREE.BufferAttribute(new Uint8Array(Array.from({ length: n * 4 }, (_, k) => (k % 4 === 0 ? 255 : 0))), 4),
    },
    lods: [geom, geom],
    meta: { rigBoneCount: 1 },
  } as unknown as LoadedModel;
}

const HIP = new THREE.Vector3(0, 1.2, 0);

function makeChar(mesh: WalkMesh, pool: BloodSurfacePool, at = new THREE.Vector3()) {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.position.copy(at);
  scene.add(root);
  const hip = new THREE.Bone();
  hip.position.copy(HIP);
  root.add(hip);
  root.updateMatrixWorld(true);
  const c = {
    archetype: 'trooper',
    root,
    bones: [hip],
    rig: { height: 1.85, bones: [{ parent: -1 }] },
    severed: new Set(),
    layer: 0,
    bloodiness: 0,
    a: { walkMesh: mesh, interior: new THREE.BufferGeometry(), bindPositions: [HIP.clone()], bloodPool: pool },
    setBloodMapLayer(layer: number) {
      this.layer = layer;
    },
    setBloodiness(b: number) {
      this.bloodiness = b;
    },
    isHidden: () => false,
  };
  return c as unknown as CharacterInstance & { layer: number; bloodiness: number };
}

function harness(pool: BloodSurfacePool, player?: THREE.Vector3) {
  let elapsed = 0;
  const ctx = {
    time: { get elapsed() { return elapsed; }, dt: 1 / 60 },
    characters: { bloodPool: pool },
    player: player ? { position: player } : undefined,
  } as unknown as Ctx;
  const blood = { drip: vi.fn(), droplet: vi.fn(), wetAt: vi.fn(() => false) } as unknown as BloodField & { drip: ReturnType<typeof vi.fn> };
  let id = 1;
  const spurts = { start: vi.fn(() => id++), setPower: vi.fn(), stop: vi.fn(), clampRemaining: vi.fn() } as unknown as SpurtField;
  const field = new SurfaceBloodField(ctx, blood, spurts, pool);
  return {
    ctx,
    field,
    blood,
    rewind() { elapsed = 0; field.clear(); },
    run(seconds: number) {
      const steps = Math.round(seconds * 60);
      for (let i = 0; i < steps; i++) {
        elapsed += 1 / 60;
        field.update(1 / 60);
      }
    },
  };
}

/** World point on the front at (x, y), on a body standing at the origin. */
const onFront = (x: number, y: number): THREE.Vector3 => new THREE.Vector3(x, y, FRONT);

/** Texels on the front's island with coverage over `min`, and the highest and lowest v (in body metres) they reach. */
function frontCover(pool: BloodSurfacePool, layer: number, min = 0.05): { n: number; lowY: number; highY: number; minX: number; maxX: number } {
  let n = 0, lowY = Infinity, highY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (let py = 0; py < BLOOD_MAP_SIZE; py++) {
    for (let px = 0; px < BLOOD_MAP_SIZE; px++) {
      const u = px / (BLOOD_MAP_SIZE - 1), v = py / (BLOOD_MAP_SIZE - 1);
      if (u < 0.05 || u > 0.65 || v < 0.02 || v > 0.98) continue;
      if (pool.sampleUv(layer, u, v)[0] <= min) continue;
      n++;
      const y = Y1 - ((v - 0.02) / 0.96) * (Y1 - Y0);
      const x = X0 + ((u - 0.05) / 0.6) * (X1 - X0);
      lowY = Math.min(lowY, y);
      highY = Math.max(highY, y);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
  }
  return { n, lowY, highY, minX, maxX };
}

/** Coverage on the front at body point (x, y). */
const coverAt = (pool: BloodSurfacePool, layer: number, x: number, y: number): number => pool.sampleUv(layer, uOf(x), vOf(y))[0];

describe('a measured flight caught by a garment', () => {
  const source = new THREE.Vector3(0, 1.4, 1.6), axis = new THREE.Vector3(0, 0, -1);
  function crossing() {
    const pool = new BloodSurfacePool();
    const host = makeChar(buildWalkMesh(makeModel(false))!, pool);
    const h = harness(pool);
    Object.assign(host, { epoch: 1, mesh: { isSkinnedMesh: true } });
    Object.assign(host.rig.bones[0]!, { hit: { from: [0, -0.48, 0], to: [0, 0.48, 0], radius: 0.16 } });
    const e = { center: HIP, char: host, alive: true, scriptedNpc: false };
    const render = { qualityLevel: 3, dynamicResolution: { starved: false } };
    const normal = axis.clone().negate(), point = onFront(0, 1.4);
    const raycastCharacter = vi.fn(() => ({ bone: 0, distance: 0.032, normal, point, surface: { part: -1 } }));
    Object.assign(h.ctx, { physics: {}, enemies: { alive: [e] }, gore: { raycastCharacter }, render });
    Object.assign(h.ctx.time, { frame: 0 });
    const contacts = new WetContacts(h.ctx);
    Object.assign(h.blood, { contacts });
    const catchDrop = (limit = 0.08, origin = source) => h.field.intercept(origin,
      point.clone().addScaledVector(normal, 0.032), axis, limit, 0.36);
    return { ...h, e, render, host, contacts, point, normal, raycastCharacter, catchDrop, pool };
  }

  it('carries one dose across real UV triangles, inheriting the moving bone velocity at the hem', () => {
    const s = crossing();
    const drop = s.catchDrop()!;
    const y = drop.position.y;
    expect(drop.picked).toBeCloseTo(0.36 * 0.28, 9);
    expect(coverAt(s.pool, s.host.layer - 1, 0, 1.4)).toBeGreaterThan(0.3);
    const held = drop.remaining;
    const initial = drop.position.clone();
    for (let i = 0; i < 90 && !drop.ready; ++i) {
      s.host.root.position.x += 0.01;
      s.host.root.updateMatrixWorld(true);
      drop.advance(1 / 60);
    }
    expect(drop.ready).toBe(true);
    expect(drop.remaining).toBeLessThan(held);
    expect(drop.remaining).toBeGreaterThan(0.05);
    expect(drop.position.x).toBeGreaterThan(initial.x + 0.25);
    expect(drop.position.y).toBeLessThan(y - 0.6);
    expect(drop.velocity.x).toBeCloseTo(0.6, 2);
    expect(frontCover(s.pool, s.host.layer - 1).lowY).toBeLessThan(0.69);
    expect(s.blood.drip).not.toHaveBeenCalled();
    expect(s.blood.droplet).not.toHaveBeenCalled();
    expect(s.field.dropletsSpawned).toBe(0);
    drop.release();
  });

  it('stops at intervening geometry, ignores the emitter and honours the visibility and detail budgets', () => {
    const s = crossing();
    expect(s.catchDrop(0.02)).toBeNull();
    expect(s.host.layer).toBe(0);
    expect(s.catchDrop(0.08, s.point)).toBeNull();
    s.e.scriptedNpc = true;
    expect(s.catchDrop()).toBeNull();
    s.e.scriptedNpc = false;
    s.render.dynamicResolution.starved = true;
    expect(s.catchDrop()).toBeNull();
    s.render.dynamicResolution.starved = false;
    s.render.qualityLevel = 1;
    expect(s.catchDrop()).toBeNull();
    s.render.qualityLevel = 2;
    const prior = Gore6.carried;
    try {
      Gore6.carried = false;
      expect(s.catchDrop()).toBeNull();
      Gore6.carried = prior;
      expect(s.raycastCharacter).toHaveBeenCalledTimes(1);
      // The one precise query at this setting has already been spent.
      expect(s.catchDrop()).toBeNull();
      Object.assign(s.ctx.time, { frame: 1 });
      expect(s.catchDrop()).toBeTruthy();
      Object.assign(s.ctx.time, { frame: 2 });
      expect(s.catchDrop()).toBeNull();
      expect(s.raycastCharacter).toHaveBeenCalledTimes(2);
    } finally { Gore6.carried = prior; }
  });

  it('does not refill an earlier contact and stops tracking a pooled or hidden body', () => {
    const s = crossing();
    const a = s.catchDrop()!, b = s.catchDrop()!, c = s.catchDrop()!;
    expect(a.picked).toBeGreaterThan(0);
    expect(b.picked).toBe(0);
    expect(c.picked).toBe(0);
    expect(s.catchDrop()).toBeNull();
    Object.assign(s.host, { epoch: 2 });
    a.advance(0.02);
    expect(a.remaining).toBe(0);
    expect(a.ready).toBe(false);
    s.host.root.visible = false;
    b.advance(0.02);
    expect(b.remaining).toBe(0);
    s.field.clear();
    c.advance(0.02);
    expect(c.remaining).toBe(0);
    expect(s.blood.drip).not.toHaveBeenCalled();
  });
});

describe('surface flow and late sounds', () => {
  it('opens with varied sources and saves the single spray for a break in the action', () => {
    DevFlags.bloodFlow = true;
    const pool = new BloodSurfacePool(), mesh = buildWalkMesh(makeModel(false))!;
    const h = harness(pool);
    const play = vi.fn();
    Object.assign(h.ctx, { audio: { play } });
    const next = vi.spyOn(h.field['cues'], 'next').mockReturnValue(0.05);
    const trigger = () => {
      play.mockClear();
      h.field.bleedWound(makeChar(mesh, pool), { bone: 0, point: onFront(0, 1.18), tier: 2, withSpurt: false });
      return play.mock.calls.map(([name]) => name);
    };
    try {
      expect(trigger()).toEqual(['blood_spray_jet']);
      h.run(2);
      expect(trigger()).toEqual(['blood_spray_jet']);
      h.run(5);
      expect(trigger()).toEqual(['blood_spray_short']);
      h.rewind();
      expect(trigger()).toEqual(['blood_spray_jet']);
    } finally {
      next.mockRestore();
      h.field.clear();
    }
  });

  it('keeps coating and detached drops independent of sound and shared randomness, including on replay', () => {
    DevFlags.bloodFlow = true;
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(buildWalkMesh(makeModel(false))!, pool);
    const play = vi.fn(), prior = { ...Gore12 };
    Object.assign(h.ctx, { audio: { play } });
    const random = vi.spyOn(Math, 'random');
    const take = (foley: boolean, runoff = true) => {
      h.rewind();
      Gore12.foley = foley;
      Gore12.runoff = runoff;
      const positions: number[][] = [];
      h.blood.drip.mockImplementation((p: THREE.Vector3, v: THREE.Vector3, size: number, next?: () => number) => {
        positions.push([...p.toArray(), ...v.toArray(), size, next?.() ?? 0]);
        return true;
      });
      play.mockClear();
      random.mockClear();
      h.field.bleedWound(c, { bone: 0, point: onFront(0, 1.18), tier: 2, withSpurt: false });
      h.run(3.5);
      return { positions, count: random.mock.calls.length, cues: play.mock.calls.map(([name, o]) => [name, o.localVariation]) };
    };
    try {
      const a = take(true);
      expect(a.positions.length).toBeGreaterThan(0);
      expect(a.cues.length).toBeGreaterThan(1);
      expect(a.cues.every(([, local]) => local)).toBe(true);
      expect(a.count).toBe(0);
      const b = take(false);
      expect(b.positions).toEqual(a.positions);
      expect(b.count).toBeGreaterThan(0);
      expect(take(true)).toEqual(a);
      const classic = take(false, false);
      expect(classic.count).toBeGreaterThan(b.count);
      const execHands = { execActive: true };
      Object.assign(h.ctx, { viewmodel: { execHands } });
      random.mockReturnValue(0.48);
      expect(take(true)).toEqual(take(false, false));
      execHands.execActive = false;
      expect(take(true)).toEqual(a);
    } finally {
      Object.assign(Gore12, prior);
      random.mockRestore();
    }
  });
});

describe('lying in a blood pool', () => {
  it('keeps the first soak and its cue independent of the frame contact starts', () => {
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(buildWalkMesh(makeModel(false))!, pool);
    const play = vi.fn();
    Object.assign(h.ctx, { audio: { play } });
    const prior = Gore6.continuity;
    const random = vi.spyOn(Math, 'random');
    try {
      for (const enabled of [true, false]) {
        Gore6.continuity = enabled;
        random.mockClear();
        play.mockClear();
        const soaked = h.field.soakPool(c, Y0, 0.85, 0.28);
        expect(random).toHaveBeenCalledTimes(enabled ? 0 : 2);
        expect(soaked).toBe(true);
        expect(play).toHaveBeenCalledWith('blood_squish', expect.objectContaining({ localVariation: enabled }));
        expect(h.field.soakPool(c, Y0, 0.85, 0.28)).toBe(false);
        expect(play).toHaveBeenCalledTimes(1);
        h.field.clear();
      }
    } finally {
      Gore6.continuity = prior;
      random.mockRestore();
    }
  });

  it('wicks up from contact over seconds, even after the body moves, without covering up fresh hits', () => {
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(buildWalkMesh(makeModel(false))!, pool);
    expect(h.field.soakPool(c, Y0, 0.85, 0.28)).toBe(true);
    const layer = c.layer - 1;
    const low = () => coverAt(pool, layer, 0, Y0 + 0.02);
    const high = () => coverAt(pool, layer, 0, Y0 + 0.22);
    expect(frontCover(pool, layer, 0).n).toBe(0);
    h.run(0.6);
    const first = low();
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.2);
    expect(high()).toBe(0);
    h.field.soakPool(c, Y0, 0.85, 0.28);
    c.root.position.y += 1;
    c.root.updateMatrixWorld(true);
    const u = uOf(0.1), v = vOf(Y0 + 0.2);
    pool.paintStreak(layer, u, v, u, v, 3, 1, 1);
    const hit = pool.sampleUv(layer, u, v)[0];
    expect(hit).toBeGreaterThan(0.5);
    h.run(0.9);
    expect(low()).toBeGreaterThan(first);
    expect(high()).toBeGreaterThan(0);
    const middle = high();
    h.run(2.5);
    expect(low()).toBeGreaterThan(0.55);
    expect(high()).toBeGreaterThan(middle);
    expect(coverAt(pool, layer, 0, Y0 + 0.35)).toBe(0);
    expect(pool.sampleUv(layer, u, v)[0]).toBeGreaterThanOrEqual(hit);
    const final = low();
    h.run(1);
    expect(low()).toBe(final);
  });

  it('discards an unfinished soak when the layer goes to another body', () => {
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(buildWalkMesh(makeModel(false))!, pool);
    h.field.soakPool(c, Y0);
    h.run(0.5);
    const layer = pool.layerOf(c);
    h.field.forget(c);
    expect(pool.acquire({}, 1, 0.5)).toBe(layer);
    h.run(4);
    expect(frontCover(pool, layer, 0).n).toBe(0);
  });
});

describe('blood from the wounds: the soak', () => {
  it('grows outward over seconds, faster and further for a bigger wound', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const sizes: Record<number, number[]> = {};
    for (const tier of [1, 2, 3] as const) {
      const pool = new BloodSurfacePool();
      const h = harness(pool);
      const c = makeChar(mesh, pool);
      SurfaceBloodTuning.bodyDrops = 0; // the soak alone
      try {
        expect(h.field.bleedWound(c, { bone: 0, point: onFront(0, 1.5), tier, withSpurt: false })).toBe(true);
        const layer = c.layer - 1;
        sizes[tier] = [];
        for (const t of [0.5, 2, 5, 10]) {
          h.run(t - (sizes[tier]!.length ? [0.5, 2, 5, 10][sizes[tier]!.length - 1]! : 0));
          sizes[tier]!.push(frontCover(pool, layer).n);
        }
      } finally {
        SurfaceBloodTuning.bodyDrops = 28;
      }
    }
    for (const tier of [1, 2, 3]) {
      const s = sizes[tier]!;
      // Seconds, not a stamp: each look is bigger than the last.
      expect(s[1]).toBeGreaterThan(s[0]!);
      expect(s[2]).toBeGreaterThan(s[1]!);
      expect(s[3]).toBeGreaterThan(s[2]!);
    }
    // Bigger wounds: more at every time, and more added from 2 s to 10 s.
    for (let k = 0; k < 4; k++) {
      expect(sizes[2]![k]).toBeGreaterThan(sizes[1]![k]!);
      expect(sizes[3]![k]).toBeGreaterThan(sizes[2]![k]!);
    }
    expect(sizes[3]![3]! - sizes[3]![1]!).toBeGreaterThan(sizes[1]![3]! - sizes[1]![1]!);
  });

  it('is thick at the wound and thin at its edge however often it is repainted (no flat block), and reaches further down than up', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(mesh, pool);
    SurfaceBloodTuning.bodyDrops = 0;
    try {
      h.field.bleedWound(c, { bone: 0, point: onFront(0, 1.5), tier: 3, withSpurt: false });
      h.run(14);
    } finally {
      SurfaceBloodTuning.bodyDrops = 28;
    }
    const layer = c.layer - 1;
    const r = (h.field as unknown as { bodies: { emitters: { soakRadius: number }[] }[] }).bodies[0]!.emitters[0]!.soakRadius;
    expect(coverAt(pool, layer, 0, 1.5)).toBeGreaterThan(0.8);
    // Across at 80% of its radius: thin, wicked blood, not the middle's thickness.
    const across = (coverAt(pool, layer, 0.8 * r, 1.5) + coverAt(pool, layer, -0.8 * r, 1.5)) / 2;
    expect(across).toBeLessThan(0.45);
    const cover = frontCover(pool, layer);
    const up = cover.highY - 1.5, down = 1.5 - cover.lowY;
    expect(down).toBeGreaterThan(up * 1.4);
  });

  it('spreads down whichever way is down now: sideways on a body lying on its side', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(mesh, pool);
    // On his side: bind +x is world down.
    c.root.rotation.z = -Math.PI / 2;
    c.root.updateMatrixWorld(true);
    const at = new THREE.Vector3(0, 1.5 - HIP.y, FRONT).applyMatrix4(c.bones[0]!.matrixWorld);
    SurfaceBloodTuning.bodyDrops = 0;
    try {
      h.field.bleedWound(c, { bone: 0, point: at, tier: 3, withSpurt: false });
      h.run(6);
    } finally {
      SurfaceBloodTuning.bodyDrops = 28;
    }
    const cover = frontCover(pool, c.layer - 1);
    expect(cover.maxX).toBeGreaterThan(-cover.minX * 1.4);
  });

  it('a dead body bleeds on for a while; under ?bloodflow=0 it stopped within 4.5 s', () => {
    for (const flow of [true, false]) {
      DevFlags.bloodFlow = flow;
      const mesh = buildWalkMesh(makeModel(false))!;
      const pool = new BloodSurfacePool();
      const h = harness(pool);
      const c = makeChar(mesh, pool);
      h.field.bleedWound(c, { bone: 0, point: onFront(0, 1.5), tier: 2, withSpurt: false });
      h.run(1);
      h.field.onDeath(c);
      const track = (h.field as unknown as { bodies: { emitters: { active: boolean; soakRadius: number }[] }[] }).bodies[0]!;
      const r0 = track.emitters[0]!.soakRadius;
      h.run(10);
      const bleeding = track.emitters.some(e => e.active);
      if (flow) {
        expect(bleeding).toBe(true);
        expect(track.emitters[0]!.soakRadius).toBeGreaterThan(r0 + 0.03);
        h.run(15);
        expect(track.emitters.some(e => e.active)).toBe(false);
      } else {
        expect(bleeding).toBe(false);
      }
    }
  });

  it('a man shot many times ends up drenched: his soaks spread further and meet', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const cover = (wounds: number): number => {
      const pool = new BloodSurfacePool();
      const h = harness(pool);
      const c = makeChar(mesh, pool);
      const spots = [[0, 1.55], [0.15, 1.45], [-0.15, 1.45], [0, 1.3], [0.18, 1.2], [-0.18, 1.2], [0.08, 1.05], [-0.08, 1.05]];
      for (let i = 0; i < wounds; i++) {
        h.field.bleedWound(c, { bone: 0, point: onFront(spots[i % spots.length]![0]!, spots[i % spots.length]![1]!), tier: 2, withSpurt: false });
        h.run(0.5);
      }
      h.run(20);
      return frontCover(pool, c.layer - 1, 0.3).n;
    };
    const one = cover(1), many = cover(16);
    // The whole front (0.6 m by 1.2 m, about 37,000 texels): over half of it thick with blood, from 16 wounds 0.5 m apart.
    const front = Math.round((0.6 * 1.2) / ((1.2 / 0.96 / (BLOOD_MAP_SIZE - 1)) * (1 / (BLOOD_MAP_SIZE - 1))));
    expect(many).toBeGreaterThan(one * 2.5);
    expect(many).toBeGreaterThan(front * 0.5);
  });

  it('a katana wound (soakMost) stays a tight stain at the cut however much he has bled; a round landing on it soaks as a round', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const spots = [[0, 1.55], [0.15, 1.45], [-0.15, 1.45], [0, 1.3], [0.18, 1.2], [-0.18, 1.2], [0.08, 1.05], [-0.08, 1.05]];
    const run = (tight: boolean) => {
      const pool = new BloodSurfacePool();
      const h = harness(pool);
      const c = makeChar(mesh, pool);
      for (let i = 0; i < 16; i++) {
        const [x, y] = spots[i % spots.length]!;
        h.field.bleedWound(c, { bone: 0, point: onFront(x!, y!), tier: 2, withSpurt: false, ...(tight ? { soak: 0.45, soakMost: 0.016 } : {}) });
        h.run(0.5);
      }
      h.run(20);
      return { pool, h, c, cover: frontCover(pool, c.layer - 1, 0.3).n };
    };
    const plain = run(false), katana = run(true);
    // The same 16 wounds: the plain ones drench his front, the katana's leave about a third of it, most of that the streaks
    // (measured 7,158 texels against 23,083).
    expect(katana.cover).toBeLessThan(plain.cover * 0.4);
    // Across from a cut (streaks run down, not sideways), 4 cm off it is clean, though the body has bled as much as it can.
    const layer = katana.c.layer - 1;
    expect(coverAt(katana.pool, layer, 0, 1.55)).toBeGreaterThan(0.3);
    expect(coverAt(katana.pool, layer, 0.045, 1.55)).toBeLessThan(0.05);
    expect(coverAt(katana.pool, layer, -0.045, 1.55)).toBeLessThan(0.05);
    expect(coverAt(plain.pool, plain.c.layer - 1, 0.045, 1.55)).toBeGreaterThan(0.1);
    // A round into the cut's stain: the limit is lifted and it spreads as any round's.
    katana.h.field.bleedWound(katana.c, { bone: 0, point: onFront(0, 1.55), tier: 2, withSpurt: false });
    katana.h.run(20);
    expect(coverAt(katana.pool, layer, 0.045, 1.55)).toBeGreaterThan(0.1);
  });
});

describe('bleeding along a live sword cut', () => {
  it('grows several downhill trails from the line and leaves their roots on the cloth', () => {
    DevFlags.bloodFlow = true;
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(buildWalkMesh(makeModel(false))!, pool);
    const segments = [-0.18, -0.09, 0, 0.09, 0.18].flatMap(x => [x - 0.02, 1.5, FRONT, x + 0.02, 1.5, FRONT, 0, 0, 1]);
    h.field.bleedCutLine(c, segments, new Int32Array(5), new THREE.Vector3(0, 1.5, 3));
    expect(h.field.activeEmittersOn(c)).toBe(0);
    expect(h.field.activeDroplets).toBe(5);
    h.run(0.15);
    const early = frontCover(pool, c.layer - 1);
    expect(early.maxX - early.minX).toBeGreaterThan(0.32);
    expect(early.highY).toBeCloseTo(1.5, 1);
    h.run(0.4);
    const late = frontCover(pool, c.layer - 1);
    expect(late.lowY).toBeLessThan(early.lowY - 0.08);
    expect(late.n).toBeGreaterThan(early.n * 2);
    expect(late.highY).toBeCloseTo(early.highY, 2);
    h.field.forget(c);
    expect(h.field.activeDroplets).toBe(0);
  });

  it('bends new paint on a turning plate toward world down and leaves the original stain in place', () => {
    const gear = new GearBlood(null);
    const plate = new THREE.Mesh();
    const slot = gear.acquire(plate, { w: 0.34, h: 0.3, depth: 0.05 })!;
    gear.cut(slot, [-0.14, 0.09, 0.05, 0.14, 0.09, 0.05, 0, 0, 1], new THREE.Vector3(0, 1, 0));
    for (let i = 0; i < 12; i++) gear.flush(1 / 60);
    const run = slot.runs.find(r => r.reach > 0.05)!;
    const { x, y } = run;
    expect(y).toBeLessThan(0.09);
    plate.rotation.z = Math.PI / 2;
    plate.updateMatrixWorld();
    for (let i = 0; i < 6; i++) gear.flush(1 / 60);
    expect(run.x).toBeLessThan(x - 0.01);
    expect(Math.abs(run.y - y)).toBeLessThan(0.005);
    expect(gear.coverageAt(slot, x, y)).toBeGreaterThan(0);
    expect(gear.coverageAt(slot, run.x, run.y)).toBeGreaterThan(0);
  });
});

describe('blood from the wounds: the streaks', () => {
  it('run straight down a standing body, below the wound, as thin lines', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(mesh, pool);
    h.field.bleedWound(c, { bone: 0, point: onFront(0, 1.6), tier: 2, withSpurt: false });
    h.run(8);
    const layer = c.layer - 1;
    // Well below the soak (which has reached about 0.13 m down by now): streaks, and only near the wound's column.
    let hits = 0, wide = 0;
    for (let x = -0.29; x <= 0.29; x += 0.005) {
      const cov = coverAt(pool, layer, x, 1.2);
      if (cov > 0.15) {
        hits++;
        if (Math.abs(x) > 0.15) wide++;
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(wide).toBe(0);
    // Thin: they cover a small part of the row, not a sheet.
    expect(hits).toBeLessThan(40);
    // And nothing climbs: above the soak it is clean.
    for (let x = -0.29; x <= 0.29; x += 0.01) expect(coverAt(pool, layer, x, 1.75)).toBeLessThan(0.05);
  });

  it('runs sideways to the floor on a body lying on its side', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(mesh, pool);
    c.root.rotation.z = -Math.PI / 2;
    c.root.updateMatrixWorld(true);
    const at = new THREE.Vector3(-0.15, 1.4 - HIP.y, FRONT).applyMatrix4(c.bones[0]!.matrixWorld);
    h.field.bleedWound(c, { bone: 0, point: at, tier: 2, withSpurt: false });
    h.run(6);
    const layer = c.layer - 1;
    let toward = 0;
    for (let y = 1.3; y <= 1.5; y += 0.005) toward = Math.max(toward, coverAt(pool, layer, 0.2, y));
    expect(toward).toBeGreaterThan(0.15);
    let down = 0;
    for (let x = -0.25; x <= -0.05; x += 0.005) down = Math.max(down, coverAt(pool, layer, x, 0.9));
    expect(down).toBeLessThan(0.05);
  });

  it('let a drop fall off a lip and carry on down the cloth below it; ?bloodflow=0 ended at the lip', () => {
    const below: Record<string, number> = {};
    for (const flow of [true, false]) {
      DevFlags.bloodFlow = flow;
      const mesh = buildWalkMesh(makeModel(true))!;
      const pool = new BloodSurfacePool();
      const h = harness(pool);
      const c = makeChar(mesh, pool);
      // On the pouch's face, near its top.
      const bary = new Float32Array(3);
      const onPouch = new THREE.Vector3(0, 1.42, FRONT + 0.06);
      expect(mesh.triNormal[findNearestTri(mesh, 0, onPouch.x, onPouch.y, onPouch.z, bary) * 3 + 2]).toBeGreaterThan(0.9);
      h.field.bleedWound(c, { bone: 0, point: onPouch, tier: 2, withSpurt: false });
      h.run(10);
      const layer = c.layer - 1;
      let most = 0;
      for (let x = -0.1; x <= 0.1; x += 0.004) for (let y = 0.95; y <= 1.15; y += 0.01) most = Math.max(most, coverAt(pool, layer, x, y));
      below[String(flow)] = most;
      expect(h.blood.drip).toHaveBeenCalled();
      if (flow) expect(h.field.ends.lipDrips).toBeGreaterThan(0);
    }
    expect(below.true).toBeGreaterThan(0.15);
    expect(below.false).toBeLessThan(0.05);
  });

  it('only the nearest bodies walk streaks; the rest still soak', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const pool = new BloodSurfacePool();
    const h = harness(pool, new THREE.Vector3(0, 0, 0));
    const men = Array.from({ length: SurfaceBloodTuning.nearBodies + 3 }, (_, i) => makeChar(mesh, pool, new THREE.Vector3(0, 0, 2 + i * 2)));
    for (const m of men) {
      const at = new THREE.Vector3(0, 1.5 - HIP.y, FRONT).applyMatrix4(m.bones[0]!.matrixWorld);
      h.field.bleedWound(m, { bone: 0, point: at, tier: 2, withSpurt: false });
    }
    h.run(0.6);
    const spawned = h.field.dropletsSpawned;
    h.run(6);
    const tracks = (h.field as unknown as { bodies: { char: unknown; near: boolean }[] }).bodies;
    const near = men.map(m => tracks.find(t => t.char === m)!.near);
    expect(near.filter(Boolean).length).toBe(SurfaceBloodTuning.nearBodies);
    expect(near.slice(0, SurfaceBloodTuning.nearBodies).every(Boolean)).toBe(true);
    expect(h.field.dropletsSpawned).toBeGreaterThan(spawned);
    // A far body: its soak grew, and no streak ever reached 0.25 m below its wound.
    const far = men[men.length - 1]!;
    expect(frontCover(pool, far.layer - 1).n).toBeGreaterThan(200);
    let streak = 0;
    for (let x = -0.29; x <= 0.29; x += 0.005) streak = Math.max(streak, coverAt(pool, far.layer - 1, x, 1.15));
    expect(streak).toBeLessThan(0.05);
  });

  it('a chest wound streak grows down the body over time, covering at least 10 cm within 1.5 s (and still walks with a noop player stub)', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const woundY = 1.6;
    const measure = (stubPlayer: boolean) => {
      const pool = new BloodSurfacePool();
      const h = harness(pool);
      if (stubPlayer) {
        // Sandboxes stub `ctx.player` with a Proxy whose `.position.x` is not a number; near-ranking must not yield NaN.
        (h.field as unknown as { ctx: { player: unknown } }).ctx.player = noop('player');
      }
      const c = makeChar(mesh, pool);
      // Tight soak so the measured downward reach below the wound comes from walking streaks, not the collar alone.
      h.field.bleedWound(c, { bone: 0, point: onFront(0, woundY), tier: 2, withSpurt: false, soak: 0.4, soakMost: 0.02 });
      const layer = c.layer - 1;
      const reachAt = (): number => {
        const cov = frontCover(pool, layer, 0.15);
        return Number.isFinite(cov.lowY) ? Math.max(0, woundY - cov.lowY) : 0;
      };
      h.run(0.2);
      const r02 = reachAt();
      h.run(0.6);
      const r08 = reachAt();
      h.run(0.7);
      const r15 = reachAt();
      return { r02, r08, r15, spawned: h.field.dropletsSpawned };
    };
    for (const stubPlayer of [false, true]) {
      const res = measure(stubPlayer);
      expect(res.spawned).toBeGreaterThan(0);
      expect(res.r08).toBeGreaterThan(res.r02);
      expect(res.r15).toBeGreaterThan(res.r08);
      expect(res.r15).toBeGreaterThanOrEqual(0.1);
    }
  });
});

describe('blood on a plate worn over the body (gearBlood)', () => {
  it('a pressure contact paints just the touched face and its plate without starting another wound', () => {
    const model = makeModel(false);
    model.attributes.skinIndex!.array.fill(H.chest);
    const mesh = buildWalkMesh({ ...model, meta: { ...model.meta, rigBoneCount: 3 } })!;
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(mesh, pool);
    const chest = c.bones[0]!;
    Object.assign(c, {
      bones: [new THREE.Bone(), new THREE.Bone(), chest],
      a: { walkMesh: mesh, interior: new THREE.BufferGeometry(), bindPositions: [HIP, HIP, HIP], bloodPool: pool },
    });
    const plate = new THREE.Mesh();
    plate.position.set(0, 0.2, 0.2);
    plate.userData.bloodGear = { w: 0.34, h: 0.3, depth: 0.05 };
    chest.add(plate);
    h.field.paintContact(c, H.chest, new THREE.Vector3(-0.065, 1.4, -FRONT), 0.95);
    expect(h.field.gear.slots).toHaveLength(0);
    h.field.paintContact(c, H.chest, onFront(-0.065, 1.4), 0.95);
    const slot = h.field.gear.slots.find(s => s.owner === plate)!;
    expect(h.field.gear.coverageAt(slot, -0.065, 0)).toBeGreaterThan(0.5);
    expect(h.field.gear.coverageAt(slot, 0.11, 0)).toBe(0);
    expect(coverAt(pool, c.layer - 1, -0.065, 1.4)).toBeGreaterThan(0.3);
    expect(h.field.activeEmitters).toBe(0);
    expect(h.field.activeDroplets).toBe(0);
  });

  it('prepares both plate shaders with normals and leaves the slot free for the first hit', () => {
    const scene = new THREE.Scene();
    const gear = new GearBlood({ render: { scene } } as unknown as Ctx);
    gear.warm();
    gear.warm();
    const stand = scene.children[0] as THREE.Mesh;
    expect(stand.visible).toBe(false);
    expect(stand.geometry.hasAttribute('normal')).toBe(true);
    expect(stand.children[0]).toBeInstanceOf(THREE.InstancedMesh);
    const plate = new THREE.Mesh();
    const slot = gear.acquire(plate, { w: 0.34, h: 0.3, depth: 0.05 });
    expect(gear.slots).toHaveLength(1);
    expect(slot?.material).toBe(stand.material);
    expect(plate.material).toBe(stand.material);
  });

  it('a streak started on the chest above the plate runs over the plate’s face, drips off its bottom edge and goes on below', () => {
    DevFlags.bloodFlow = true;
    const mesh = buildWalkMesh(makeModel(false))!;
    const pool = new BloodSurfacePool();
    const h = harness(pool);
    const c = makeChar(mesh, pool);
    // A front plate as EnemyManager.fitPlates hangs one: on the bone, standing off the front, y 1.25..1.55 on the body.
    const plain = new THREE.MeshStandardMaterial();
    const plate = new THREE.Mesh(new THREE.BufferGeometry(), plain);
    plate.position.set(0, 0.2, 0.2);
    plate.userData.bloodGear = { w: 0.34, h: 0.3, depth: 0.05 };
    c.bones[0]!.add(plate);
    h.field.bleedWound(c, { bone: 0, point: onFront(0, 1.62), tier: 2, withSpurt: false });
    h.run(10);
    const slot = h.field.gear.slots.find(s => s.owner === plate);
    expect(slot).toBeDefined();
    // The plate wears the blood material now, and blood runs down its face from top to bottom, in the wound's column.
    expect(plate.material).toBe(slot!.material);
    const column = (y: number): number => {
      let best = 0;
      for (let x = -0.08; x <= 0.08; x += 0.004) best = Math.max(best, h.field.gear.coverageAt(slot!, x, y));
      return best;
    };
    expect(column(0.12)).toBeGreaterThan(0.15);
    expect(column(0)).toBeGreaterThan(0.15);
    expect(column(-0.13)).toBeGreaterThan(0.15);
    // Nothing far off to the side of the plate.
    expect(h.field.gear.coverageAt(slot!, 0.16, 0)).toBeLessThan(0.05);
    // Drops fall off its bottom edge, and the streaks carry on down the body below the plate.
    expect(h.field.ends.gearDrips).toBeGreaterThan(0);
    let below = 0;
    for (let x = -0.1; x <= 0.1; x += 0.005) below = Math.max(below, coverAt(pool, c.layer - 1, x, 1.15));
    expect(below).toBeGreaterThan(0.15);
    // The body's blood dropped (he is gone): the plate gets its own material back.
    h.field.clear();
    expect(plate.material).toBe(plain);
  });
});
