import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import type { Arm } from '../weapons/viewmodels/arms';
import { GearDeflect } from '../weapons/viewmodels/gearDeflect';
import { bakeCover } from '../weapons/viewmodels/gearSurface';
import { MAX_DEFLECTIONS } from './chipDeflection';
import { ChipLayer, type ChipShape } from './layers/chips';
import { makeUniforms } from './layers/shared';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function setup(hand = false) {
  const gear = new GearDeflect();
  const render = {
    camera: new THREE.PerspectiveCamera(58, 1), viewCamera: new THREE.PerspectiveCamera(58, 1),
    qualityLevel: 3, dynamicResolution: { starved: false }, viewScene: new THREE.Scene(),
  };
  const raycastInto = vi.fn(() => false), notMine = vi.fn(() => false);
  const time = { frame: 1, paused: false };
  const ctx = {
    viewmodel: { gearDeflect: gear }, render, player: { eye: v() }, physics: { raycastInto }, time,
    coop: { world: { notMine } },
  } as unknown as Ctx;
  const chips = new ChipLayer(new THREE.Scene(), makeUniforms(), ctx);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36).rotateY(Math.PI));
  const root = new THREE.Group(), arm = { mesh: { visible: false } } as Arm;
  const bone = new THREE.Bone();
  if (hand) {
    for (const [name, value] of [['skinIndex', 3], ['skinWeight', 1]] as const) {
      mesh.geometry.setAttribute(name, new THREE.Float32BufferAttribute([value, value, value, value], 1));
    }
  } else root.add(mesh);
  const left = hand ? { mesh, bones: [null, null, null, bone] } as unknown as Arm : arm;
  bakeCover(mesh.geometry, hand);
  const receiver = hand ? bone : mesh;
  receiver.position.set(0, -0.12, -0.62);
  const tick = (seconds: number, shown = true, owner = root) => {
    owner.updateMatrixWorld(true);
    gear.pose(time.frame, shown ? owner : undefined, arm, left);
    chips.sync(seconds);
    time.frame++;
  };
  const emit = (z = -1.14, shape: ChipShape = 'plate', x = 0, birth = 0, life = 1) =>
    chips.begin(shape, { r: 0.4, g: 0.32, b: 0.28 }, birth, life, -9, -1.6, 0.3, 0.55, 0.7)
      .add(x, -0.04, z, 0, 0, 3.6, 0.026, 7, -8, 3);
  const ring = chips.rings.plate;
  const material = ring.object.material as THREE.ShaderMaterial;
  const replies = material.uniforms.uDeflect.value as THREE.Vector4[];
  const run = (hz = 60) => { for (let i = 0; i < hz * 0.17; i++) tick(i / hz); };
  return { ctx, gear, chips, time, emit, tick, run, ring, replies, receiver, mesh, root, render, notMine, raycastInto };
}

describe('returning fragments', () => {
  it.each([30, 60, 120])('keeps one original draw and catches the same face at %i Hz', hz => {
    const f = setup();
    f.emit();
    const before = f.ring.data.slice(0, f.ring.stride);
    const random = vi.spyOn(Math, 'random');
    try {
      f.run(hz);
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); }
    const { data: d } = f.ring;
    expect(f.chips.countLive(0.25)).toBe(1);
    expect(f.ring.geometry.instanceCount).toBe(1);
    expect(d[14]).toBeCloseTo(-1.3);
    expect(d.slice(0, 14)).toEqual(before.slice(0, 14));
    expect(d.slice(15, 20)).toEqual(before.slice(15));
    const { x, y, z, w } = f.replies[0];
    expect(d[2] + d[6] * w).toBeCloseTo(-0.62 - d[11] * 0.72, 5);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(-9 * w * 0.82);
    expect(z).toBeCloseTo(-3.6 * 0.58);
    expect(f.raycastInto).toHaveBeenCalledTimes(1);
    f.tick(1);
    expect(f.ring.geometry.instanceCount).toBe(0);
  });

  it('uses different camera projections and the actual translating support glove', () => {
    const f = setup(true);
    f.render.camera.fov = 95;
    f.render.camera.updateProjectionMatrix();
    f.emit(-1.14, 'plate', 0.27);
    f.run();
    expect(f.ring.data[14]).toBeLessThan(0);
    expect(f.replies[0].z).toBeCloseTo(-3.6 * 0.34);
    const moving = setup(true);
    moving.emit();
    for (let i = 0; i < 10; ++i) {
      moving.receiver.position.z -= 0.01;
      moving.tick(i / 60);
    }
    expect(moving.replies[0].z).toBeLessThan(f.replies[0].z - 0.2);
    expect(moving.replies[0].w).toBeLessThan(f.replies[0].w);
    const same = setup();
    same.emit(-1.14, 'plate', 0.27);
    same.run();
    expect(same.ring.data[14]).toBeCloseTo(0.3);
  });

  it('turns a grazing edge outward but clears a gap wider than the fragment', () => {
    const skim = setup();
    skim.emit(-1.14, 'plate', 0.192);
    skim.run();
    expect(skim.gear.normal.x).toBeCloseTo(0.012 / (0.026 * 0.72), 3);
    expect(skim.replies[0].x).toBeGreaterThan(2);
    const miss = setup();
    miss.emit(-1.14, 'plate', 0.201);
    miss.run();
    expect(miss.ring.data[14]).toBeCloseTo(0.3);
  });

  it('includes a vertex beyond both edges and rejects an already intersecting sphere', () => {
    const f = setup();
    f.emit(-1.14, 'plate', 0, 0.1);
    f.tick(0);
    f.tick(1 / 60);
    const hit = f.gear.cast(f.ctx, v(0.19, 0.07, -0.71), v(0.19, 0.07, -0.54), 0.02);
    expect(hit).toBeCloseTo((0.09 - Math.sqrt(0.02 ** 2 - 2 * 0.01 ** 2)) / 0.17, 3);
    expect(f.gear.normal.x).toBeCloseTo(0.5, 3);
    expect(f.gear.normal.y).toBeCloseTo(0.5, 3);
    expect(f.gear.cast(f.ctx, v(0, 0, -0.63), v(0, 0, -0.59), 0.02)).toBe(-1);
  });

  it('responds to rotation about a stationary mount and finds the first visible surface', () => {
    const f = setup();
    const other = f.mesh.clone();
    other.position.z = -0.74;
    f.root.add(other);
    f.emit(-1.14, 'plate', 0.13);
    for (let i = 0; i < 10; ++i) {
      other.rotation.y = i * 0.08;
      f.tick(i / 60);
    }
    expect(f.gear.motion.z).toBeLessThan(-0.005);
    expect(f.replies[0].w).toBeLessThan(0.11);
    expect(f.replies[0].x).toBeLessThan(-0.4);
    expect(f.replies[0].z).toBeLessThan(-2.1);
  });

  it.each(['wall', 'hidden', 'scene', 'flexible', 'remote', 'outgoing', 'cheap', 'starved', 'offscreen', 'transparent', 'subset'])(
    'leaves %s flight untouched', reason => {
      const f = setup(reason === 'flexible');
      if (reason === 'wall') f.raycastInto.mockReturnValue(true);
      if (reason === 'hidden') f.mesh.visible = false;
      if (reason === 'transparent') {
        f.mesh.material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 });
      }
      if (reason === 'subset') f.mesh.geometry.setDrawRange(0, 0);
      if (reason === 'scene') f.render.viewScene.visible = false;
      if (reason === 'flexible') for (let i = 0; i < 4; i++) f.mesh.geometry.attributes.skinWeight.setX(i, 0.5);
      if (reason === 'remote') f.notMine.mockReturnValue(true);
      if (reason === 'cheap') f.render.qualityLevel = 0;
      if (reason === 'starved') f.render.dynamicResolution.starved = true;
      if (reason === 'offscreen') f.receiver.position.x = 0.57;
      f.emit(reason === 'outgoing' ? -0.32 : -1.14, 'plate', f.receiver.position.x);
      f.run();
      expect(f.ring.data[14]).toBeCloseTo(0.3);
    },
  );

  it('ignores an unseen pre-roll, swaps, scripted and stale poses, frozen time and a long hitch', () => {
    const f = setup();
    f.emit(-0.83, 'plate', 0, -0.03);
    f.tick(0);
    f.tick(0.02);
    expect(f.ring.data[14]).toBeCloseTo(0.3);
    for (const what of ['stale', 'swap', 'script', 'hitch', 'freeze']) {
      const g = setup();
      g.emit();
      g.tick(0);
      g.tick(0.04);
      if (what === 'stale') g.time.frame++;
      if (what === 'swap') {
        const model = new THREE.Group();
        model.add(g.mesh);
        g.tick(0.08, true, model);
      } else if (what === 'freeze') {
        g.receiver.position.z = -0.84;
        g.tick(0.04);
      } else g.tick(what === 'hitch' ? 0.14 : 0.08, what !== 'script');
      expect(g.ring.data[14]).toBeCloseTo(0.3);
    }
  });

  it('respects the individual switches and excludes casings', () => {
    for (const key of ['vmBlood', 'closeSpatter', 'returnSpray'] as const) {
      const f = setup();
      const before = DevFlags[key];
      try {
        DevFlags[key] = false;
        f.emit();
        f.run();
        expect(f.ring.data[14]).toBeCloseTo(0.3);
      } finally { DevFlags[key] = before; }
    }
    const f = setup();
    f.emit(-1.14, 'casing');
    f.run();
    expect(f.chips.rings.casing.data[14]).toBeCloseTo(0.3);
    const before = Gore6.deflect;
    try {
      Gore6.deflect = false;
      f.emit();
      f.run();
      expect(f.ring.data[14]).toBeCloseTo(0.3);
    } finally { Gore6.deflect = before; }
  });

  it('bounds sweeps, impacts and simultaneous replies; resets the whole queue', () => {
    const f = setup();
    const cast = vi.spyOn(f.gear, 'cast');
    for (let batch = 0; batch < 6; ++batch) {
      const t = batch * 0.12;
      for (let i = 0; i < 80; ++i) f.emit(-1.14, 'plate', i * 0.001, t);
      for (let j = 0; j < 6; ++j) {
        cast.mockClear();
        f.tick(t + j * 0.02);
        expect(cast.mock.calls.length).toBeLessThanOrEqual(8);
      }
      expect(f.raycastInto.mock.calls.length).toBeLessThanOrEqual((batch + 1) * 2);
    }
    expect(f.raycastInto.mock.calls.length).toBe(MAX_DEFLECTIONS);
    f.chips.clear();
    f.emit();
    f.run();
    expect(f.ring.data[14]).toBeCloseTo(-1.3);
  });

  it('keeps the original trajectory when the closest face search exceeds its budget', () => {
    const f = setup();
    const geometry = f.mesh.geometry;
    // Repeating the plane fills the same query with more than 4096 eligible faces.
    const index = Array.from(geometry.index!.array);
    geometry.setIndex(Array.from({ length: 2050 }, () => index).flat());
    bakeCover(geometry, false);
    f.emit();
    f.run();
    expect(f.ring.data[14]).toBeCloseTo(0.3);
    expect(f.raycastInto).not.toHaveBeenCalled();
  });

  it('does not adopt a replacement in a watched slot, even on the same expiry and velocity', () => {
    const f = setup();
    f.emit();
    f.tick(0);
    f.ring.data[0] = 0.025;
    for (let n = 1; n < 12; ++n) f.tick(n / 60);
    expect(f.ring.data[14]).toBeCloseTo(0.3);
    expect(f.raycastInto).not.toHaveBeenCalled();
  });

  it('uploads only the changed record and preserves the untouched future flight', () => {
    const f = setup();
    f.emit(-4);
    f.emit();
    f.emit(-1.14, 'plate', 0, 0.26);
    const buffer = (f.ring.geometry.getAttribute('aP') as THREE.InterleavedBufferAttribute).data;
    for (let i = 0; i <= 6; i++) f.tick(i / 60);
    expect(buffer.updateRanges).toEqual([{ start: f.ring.stride, count: f.ring.stride }]);
    expect(f.ring.data[54]).toBeCloseTo(0.3);
    for (let i = 7; i < 24; i++) f.tick(i / 60);
    expect(f.ring.data[54]).toBeCloseTo(-2.3);
  });

  it('keeps a resolved reply after GPU compaction and releases it on expiry', () => {
    const f = setup();
    f.emit(-4, 'plate', 0, 0, 0.12);
    f.emit();
    for (let i = 0; i < 7; ++i) f.tick(i / 60);
    expect(f.ring.data[34]).toBeCloseTo(-1.3);
    f.tick(0.14);
    expect(f.ring.highCount).toBe(1);
    expect(f.ring.data[14]).toBeCloseTo(-1.3);
    f.tick(1.03);
    f.emit(-1.14, 'plate', 0, 1.05);
    for (let i = 0; i < 10; ++i) f.tick(1.05 + i / 60);
    expect(f.ring.data[14]).toBeCloseTo(-1.3);
  });
});
