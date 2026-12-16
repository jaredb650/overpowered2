import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore6 } from '../../core/gore6';
import type { FxCore } from '../../fx/core';
import { BLOOD_HOSE, HoseLayer } from '../../fx/layers/hose';
import { makeUniforms } from '../../fx/layers/shared';
import { LiquidSheets } from '../../fx/liquid';
import { inkOf } from '../../fx/liquidFlight';
import { StainQueue } from '../../fx/stains';
import { Physics } from '../../physics/Physics';
import type { Arm } from './arms';
import { GearResidue } from './gearResidue';
import { GearResponse } from './gearResponse';
import { bakeSkids } from './gearSkid';
import { GearExposure, GearPath, MAX_STEPS } from './gearSurface';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const incoming = v(0, 0.35, -1).normalize();

/** Split normals at every edge, including an actual 30 degree change of slope. */
function ramp(gap = 0, blocked = false) {
  const g = new THREE.BufferGeometry();
  const points: number[] = [];
  for (let i = 0; i < 4; ++i) {
    const z = (i - 2) * 0.028;
    const p = (x: number, next = false) => {
      const t = z + (next ? 0.028 : 0);
      points.push(x, -Math.max(0, t) / Math.sqrt(3), t + (i >= 2 ? gap : 0));
    };
    p(-0.035); p(-0.035, true); p(0.035);
    p(0.035); p(-0.035, true); p(0.035, true);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const count = points.length / 3;
  const attr = (name: string, ...data: number[]) =>
    g.setAttribute(name, new THREE.Float32BufferAttribute(Array.from({ length: count }, () => data).flat(), data.length));
  attr('normal', 0, 1, 0);
  attr('aBlood', 0.8, 1);
  attr('aSurf', 0, 0, 0, 0);
  attr('aAlb', 1, 1, 1, 1);
  attr('aKind', 0);
  g.setIndex(Array.from({ length: count }, (_, i) => i));
  if (blocked) g.getAttribute('aBlood').setY(13, 0);
  bakeSkids(g, false);
  return g;
}

function trace(g: THREE.BufferGeometry, distance = 0.088) {
  const path = new GearPath();
  path.trace(g, v(-0.006, 0, -0.051), 0, v(0, 0, 1), distance, v(0, -1));
  return path;
}

function rig() {
  const root = new THREE.Group(), mesh = new THREE.Mesh(ramp());
  root.add(mesh);
  const camera = new THREE.PerspectiveCamera(), gearDrop = vi.fn(() => true);
  const ctx = { render: { camera, viewCamera: camera }, fx: { gearDrop } } as unknown as Ctx;
  const gear = new GearResidue({ patch: m => m }, ctx);
  const arm = { mesh: { visible: false } } as Arm;
  const pose = (y: number) => {
    root.position.set(0.05, y, -0.5);
    root.updateMatrixWorld();
  };
  pose(-0.14);
  const cast = (at = 0) => {
    gear.prepare(root, arm, arm);
    gear.deposit(root, incoming, 0.69, at + 0.055, undefined, at);
  };
  const update = (t: number, y = -0.14, visible = true, dt = 1 / 60) => {
    pose(y);
    gear.update(t, dt, root, visible);
  };
  return { gear, ctx, root, cast, update, gearDrop };
}

describe('continuous gear stains', () => {
  it('crosses split edges and stays on the exact posed faces through a fold', () => {
    const g = ramp(), path = trace(g);
    expect(path.count).toBeGreaterThanOrEqual(6);
    expect(path.length).toBeCloseTo(0.088, 6);
    const end = path.knots[path.count]!;
    expect(end.p.y).toBeLessThan(-0.017);
    expect(end.n.z).toBeCloseTo(0.5);
    const pose = new THREE.Matrix4().makeRotationX(0.49).setPosition(0.07, -0.08, -0.52);
    for (let i = 0; i < path.count; ++i) {
      const k = path.knots[i]!, stop = path.knots[i + 1]!;
      const corner = (n: number) => v().fromBufferAttribute(g.getAttribute('position'), k.face + n).applyMatrix4(pose);
      const triangle = new THREE.Triangle(corner(0), corner(1), corner(2));
      expect(k.axis.dot(k.n)).toBeCloseTo(0, 7);
      for (const progress of [0, 0.3, 0.64, 1]) {
        const p = v();
        path.sample(k.distance + progress * (stop.distance - k.distance), p, v(), v());
        p.applyMatrix4(pose);
        expect(triangle.closestPointToPoint(p, v()).distanceTo(p)).toBeLessThan(1e-6);
      }
    }
  });

  it('never jumps a gap, bridges a sight mask or crosses a non-manifold seam', () => {
    const gap = trace(ramp(0.0008)), masked = trace(ramp(0, true));
    expect(gap.length).toBeCloseTo(0.051, 6);
    expect(gap.lip).toBe(true);
    expect(masked.length).toBeCloseTo(gap.length, 6);
    expect(masked.lip).toBe(false);
    const g = ramp();
    g.setIndex([...g.index!.array, 12, 13, 14]);
    bakeSkids(g, false);
    const ambivalent = trace(g);
    expect(ambivalent.length).toBeCloseTo(gap.length, 6);
    expect(ambivalent.lip).toBe(false);
  });

  it('tests actual geometry for cover, ignoring hidden parts and the receiving face itself', () => {
    const exposure = new GearExposure();
    const mesh = new THREE.Mesh(ramp());
    exposure.model = mesh;
    mesh.position.y = 0.03;
    mesh.updateMatrixWorld();
    const eye = v(0, 0.18, -0.02), target = v(0, 0, -0.02);
    expect(exposure.clear(eye, target)).toBe(false);
    expect(exposure.clear(eye, v(0, 0.03, -0.02))).toBe(true);
    mesh.visible = false;
    expect(exposure.clear(eye, target)).toBe(true);
  });

  it('keeps an identical contact path at 7, 30, 60 and 120 Hz with no gameplay random draw', () => {
    const run = (hz: number) => {
      const f = rig(), random = vi.spyOn(Math, 'random');
      try {
        f.cast();
        const slot = f.gear['slots'][0]!;
        expect(slot.path?.count).toBeGreaterThan(1);
        for (let i = 1; i <= hz; ++i) f.update(i / hz, -0.14, true, 1 / hz);
        const g = f.gear.film!.mesh.geometry;
        expect(g.drawRange.count).toBeGreaterThan(12);
        expect(g.drawRange.count).toBeLessThanOrEqual((MAX_STEPS + 27) * 12);
        expect(random).not.toHaveBeenCalled();
        return { travel: slot.travel, indices: g.drawRange.count, positions: g.getAttribute('position').array.slice(0, 21) };
      } finally { random.mockRestore(); }
    };
    const slow = run(7);
    for (const hz of [30, 60, 120]) expect(run(hz)).toEqual(slow);
  });

  it('passes the head once, freezes the film, tracks its owner and never releases a reused slot', () => {
    const { gear, cast, gearDrop, root, update } = rig();
    cast();
    update(0.10);
    update(0.18);
    update(0.21, -0.16);
    const slot = gear['slots'][0]!, d = slot.travel;
    expect(slot.sent).toBe(true);
    expect(gearDrop).toHaveBeenCalledTimes(1);
    expect(gear.film!.mesh.visible).toBe(true);
    expect(gear.mesh.count).toBe(1); // Only a small stationary tip remains.
    const y = gear.film!.mesh.geometry.getAttribute('position').getY(0);
    update(0.42, -0.19);
    expect(slot.travel).toBe(d);
    expect(gear.film!.mesh.geometry.getAttribute('position').getY(0)).toBeCloseTo(y - 0.03, 6);
    gear.clear(root);
    update(0.44);
    expect(gear.film!.mesh.visible).toBe(false);
    for (let i = 1; i <= 20; ++i) {
      gear.clear();
      cast(i);
    }
    expect(slot.sent).toBe(false);
    expect(slot.release).toBe(Infinity);
    expect(slot.travel).toBe(0);
    update(20.01, -0.14, false);
    update(20.3, -0.17);
    expect(gear.film!.mesh.visible).toBe(false);
    expect(gearDrop).toHaveBeenCalledTimes(1);
  });

  it('honours the low-cost path and delays the lead elbow until the measured arrival', () => {
    const f = rig();
    Object.assign(f.ctx.render, { qualityLevel: 0 });
    f.cast();
    f.update(0.2);
    expect(f.gear.film!.mesh.visible).toBe(false);
    expect(f.gearDrop).not.toHaveBeenCalled();
    const response = new GearResponse();
    response.spray(1, incoming, 0.55, 0.065);
    response.landed(1, 1.081);
    expect(response.bend(1.08, -1, 1)).toBeUndefined();
    expect(response.bend(1.094, 1, 1)).toBeUndefined();
    expect(response.bend(1.094, -1, 1)!.x).toBeLessThan(0);
    expect(response.bend(1.11, -1, 1)!.x).toBeLessThan(-0.1);
    expect(response.bend(1.208, -1, 1)!.x).toBeGreaterThan(0);
    expect(response.bend(1.32, -1, 1)).toBeUndefined();
  });
});

async function world(wall = false) {
  const physics = await Physics.create();
  physics.addStaticBox(v(0, -0.1), v(5, 0.1, 5), null, 'concrete');
  if (wall) physics.addStaticBox(v(0, 1, -0.21), v(2, 1, 0.01), null, 'concrete');
  physics.step(1 / 60);
  const camera = new THREE.PerspectiveCamera(92, 1.6), viewCamera = new THREE.PerspectiveCamera(58, 1.6);
  camera.position.y = 1.67;
  camera.updateMatrixWorld();
  const spots: THREE.Vector3[] = [];
  const decals = {
    shapePool: () => true, bead: (p: THREE.Vector3) => spots.push(p.clone()),
    placePool: (p: THREE.Vector3) => { spots.push(p.clone()); return 1; },
  };
  const render = { camera, viewCamera, decals, qualityLevel: 3 };
  const core = { ctx: { render, physics, player: { velocity: v() } }, stains: new StainQueue(), bloodNow: 0 } as unknown as FxCore;
  const liquid = new LiquidSheets(core);
  const hose = new HoseLayer(new THREE.Scene(), makeUniforms(), BLOOD_HOSE, undefined, liquid.maxPairs);
  Object.assign(core, { liquid, bloodHose: hose });
  const p = v(0.06, -0.1, -0.52), radius = 0.0054;
  const tick = (t: number) => liquid.sync(core.bloodNow = t);
  const cast = () => liquid.gearDrop(p, v(-0.13, -0.21, 0.01), radius, 0.031);
  return { physics, camera, viewCamera, liquid, render, p, radius, tick, cast, spots };
}

describe('first-person to world', () => {
  it('matches the departing pixel after the camera moves and lands the same dose at both rates', async () => {
    const f = await world(), random = vi.spyOn(Math, 'random');
    try {
      for (const hz of [7, 120]) {
        f.liquid.clear();
        expect(f.cast()).toBe(true);
        f.camera.rotation.y += 0.77;
        f.camera.fov -= 5;
        f.camera.updateProjectionMatrix();
        f.camera.updateMatrixWorld();
        f.tick(0);
        const flight = f.liquid.runoff.flights['slots'].find(s => s.ink)!;
        const projected = flight.origin.clone().project(f.camera);
        const expected = f.p.clone().project(f.viewCamera);
        expect(projected.x).toBeCloseTo(expected.x, 6);
        expect(projected.y).toBeCloseTo(expected.y, 6);
        expect(f.liquid.balance().issued).toBeCloseTo(inkOf(f.radius * 20), 8);
        for (let i = 1; i <= 2 * hz; ++i) {
          f.tick(i / hz);
          expect(f.liquid.balance().error).toBeCloseTo(0, 9);
        }
        expect(f.liquid.runoff.flights.stats.landed).toBe(1);
        expect(f.liquid.balance().air).toBe(0);
        const { pooled, residue, issued } = f.liquid.balance();
        // The landing can spend a small amount in its own wake.
        expect(pooled).toBeGreaterThan(issued * 0.97);
        expect(pooled + residue).toBeCloseTo(issued, 8);
      }
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); f.physics.world.free(); }
  });

  it('releases on the near side of a close wall, respects the probe cap and discards pending work at reset', async () => {
    const f = await world(true);
    const on = Gore6.firstPerson, shed = DevFlags.shedDrops;
    try {
      Gore6.firstPerson = false;
      expect(f.cast()).toBe(false);
      Gore6.firstPerson = true;
      DevFlags.shedDrops = false;
      expect(f.cast()).toBe(false);
      DevFlags.shedDrops = true;
      f.render.qualityLevel = 0;
      expect(f.cast()).toBe(false);
      f.render.qualityLevel = 3;
      expect([f.cast(), f.cast(), f.cast()]).toEqual([true, true, false]);
      f.liquid.clear();
      f.tick(0);
      expect(f.liquid.balance().issued).toBe(0);
      expect(f.cast()).toBe(true);
      f.tick(0.05);
      const flight = f.liquid.runoff.flights['slots'].find(s => s.ink)!;
      expect(flight.origin.z).toBeGreaterThan(-0.2);
      expect(flight.speed.z).toBeLessThan(-0.5);
      f.tick(0.09);
      expect(f.liquid.runoff.flights.stats.landed).toBe(1);
      expect(f.liquid.balance().error).toBeCloseTo(0, 9);
    } finally {
      Gore6.firstPerson = on;
      DevFlags.shedDrops = shed;
      f.physics.world.free();
    }
  });
});
