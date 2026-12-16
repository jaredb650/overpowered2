import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { buildInterior } from '../characters/anatomy/build';
import { DamageMemory } from '../characters/anatomy/damageMemory';
import { cutOrgan } from '../characters/anatomy/organCut';
import { sectionFromCut } from '../characters/anatomy/organMaterial';
import { organVolumes } from '../characters/anatomy/organVolume';
import { newWoundSpec, WoundKind, WoundRegion } from '../characters/anatomy/wounds';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Organ, type OrganSection } from '../characters/anatomy/organId';
import type { Ctx } from '../core/contracts';
import { mulberry32 } from '../core/math';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { BloodField } from './blood';
import { ChunkField } from './chunks';
import { ImpactEvents } from './impacts';
import type { OrganKind } from './organs';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function octahedron(): OrganSection {
  return {
    points: new Float32Array([1,0,0, -1,0,0, 0,1,0, 0,-1,0, 0,0,1, 0,0,-1]),
    faces: new Uint16Array([0,2,4, 0,4,3, 0,3,5, 0,5,2, 1,4,2, 1,3,4, 1,5,3, 1,2,5]),
    lining: new Uint8Array([0, 0, 0, 0, 56, 0]),
  };
}
function lung() {
  const file = readFileSync('public/assets/characters/trooper.bin');
  const model = parseModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const g = buildInterior(model, rigFor(archetypeById('trooper')), model.meta.skeleton.map(s => v(...s.pos)), 41, 1);
  const shape = organVolumes(g)[0]!;
  const w = { ...newWoundSpec(), cx: shape.centre.x, cy: shape.centre.y, cz: shape.centre.z + shape.bounds.z + 0.02,
    regions: WoundRegion.trunk, nz: -1, radius: 0.034, depth: 0.084, kind: WoundKind.crater };
  const cell = new DamageMemory().strike(undefined, w, true, 2, 0, w.kind, w.radius, w.depth);
  cell.muscle = 0;
  cell.hits = 4;
  cell.tear = 3;
  const cut = cutOrgan(shape, [cell], new Float32Array(12), 0, undefined, true)!;
  return sectionFromCut(cut)!;
}

async function scene() {
  const physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5), v(50, 0.5, 50), null, 'concrete');
  physics.flushQueries();
  const render = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), qualityLevel: 3,
    dynamicResolution: { starved: false } };
  const ctx = makeCtx({ physics, render: render as unknown as Ctx['render'],
    player: { position: v(40), velocity: v() } as Ctx['player'] });
  const field = new ChunkField(ctx, { drip() {}, splatRay() {}, stainBelow() {} } as unknown as BloodField, new ImpactEvents(ctx));
  onTestFinished(() => { vi.restoreAllMocks(); field.clear(); physics.world.free(); });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      field.update(ctx.time.dt);
    }
  };
  function spawn(kind: OrganKind, x = 0, surface: OrganSection | null = octahedron()) {
    const p = field.spawn(kind, x, 1.6, 0, 0, 1, 0, 0.12)!;
    if (surface) p.inertia!.inherit([{ id: kind === 'lung' ? Organ.lungL : Organ[kind],
      x: 0, y: 0, z: 1, loss: 0.1, surface }], true);
    return field['aliveOrgans'].at(-1)!;
  }
  return { field, render, spawn, tick, ctx };
}

describe('retained pieces use the original body and a bounded draw pool', () => {
  it('preserves indices, lining, contact planes, phase and burn, clearing the substitute on reset', async () => {
    const { field, tick, spawn } = await scene();
    field.char = 0.48;
    const p = spawn('lung'), surface = p.inertia!.section!;
    const shared = field['meshes'].get('lung')!;
    tick();
    const d = p.detail!, mesh = d.mesh;
    expect(mesh.visible).toBe(true);
    expect(mesh.material).toBe(shared.material);
    expect(mesh.geometry.index!.array.slice(0, surface.faces.length)).toEqual(surface.faces);
    expect(mesh.geometry.drawRange.count).toBe(surface.faces.length);
    expect(mesh.geometry.getAttribute('aOrganDamage').getW(4)).toBeCloseTo(-1 - 56 / 127, 6);
    expect(shared.instanceMatrix.array[0]).toBe(0);
    expect(mesh.instanceColor!.array).toEqual(shared.instanceColor!.array.slice(0, 3));
    tick(122);
    expect(p.restedAt).toBeGreaterThan(0);
    for (const k of ['aOrganLow','aOrganHigh','aOrganSeat','aOrganSide']) {
      expect(mesh.geometry.getAttribute(k).array).toEqual(shared.geometry.getAttribute(k).array.slice(0,4));
    }
    field.clear();
    expect(mesh.visible).toBe(false);
    expect(d.section).toBeUndefined();
    expect(p.inertia!.section).toBeUndefined();
    const fresh = spawn('lung', 0, null);
    tick();
    expect(fresh.detail).toBeUndefined();
    expect(shared.instanceMatrix.array[0]).not.toBe(0);
    expect(shared.geometry.getAttribute('aOrganDamage').getW(0)).toBe(0);
  });

  it('selects the closest, restores the original draw at low detail and reacquires without losing cuts', async () => {
    const { field, render, tick, spawn } = await scene();
    const pieces = [5, 3, 1, 4, 2, 0].map(x => spawn('heart', x));
    const details = () => pieces.filter(p => p.detail?.mesh.visible).map(p => Math.round(p.p.x));
    const shared = field['meshes'].get('heart')!;
    tick();
    expect(details()).toEqual([3,1,2,0]);
    render.qualityLevel = 2;
    tick();
    expect(details()).toEqual([1,0]);
    render.camera.position.x = 5;
    tick();
    expect(details()).toEqual([5,4]);
    render.dynamicResolution.starved = true;
    tick();
    expect(details()).toHaveLength(0);
    pieces.forEach((p,i) => {
      expect(shared.instanceMatrix.array[i * 16 + 12]).toBeCloseTo(p.p.x);
      expect(p.inertia!.section).toBeDefined();
    });
    render.dynamicResolution.starved = false;
    render.qualityLevel = 3;
    tick();
    expect(details()).toEqual([5,3,4,2]);
    expect(field['details']).toHaveLength(4);
  });

  it('follows identical rigid transforms without consuming gameplay random values', async () => {
    const run = async (detailed: boolean) => {
      const { render, spawn, tick } = await scene();
      const rng = vi.spyOn(Math, 'random').mockImplementation(mulberry32(512));
      try {
        render.qualityLevel = detailed ? 3 : 1;
        const c = spawn('liver');
        const points = [];
        for (let i = 0; i < 88; i++) {
          tick();
          points.push(...c.p.toArray(), ...c.q.toArray());
        }
        expect(!!c.detail).toBe(detailed);
        return { points, calls: rng.mock.calls.length };
      } finally { rng.mockRestore(); }
    };
    expect(await run(true)).toEqual(await run(false));
  });
});

describe('a clipped piece has its own soft interior after separation', () => {
  it('moves cut walls, holds the outer anchors, sleeps and reacts again after a quiver', async () => {
    const { field, spawn, tick } = await scene();
    const section = lung(), start = section.points.slice();
    const piece = spawn('lung', 0, section);
    tick(4);
    const solver = piece.detail!.flex!;
    expect(solver.cells.length).toBeGreaterThan(0);
    expect(solver.peak).toBeGreaterThan(0.001);
    const unchanged = () => {
      for (let i = 0; i < section.lining.length; i++) {
        if (section.lining[i]) continue;
        for (let k = i * 3; k < i * 3 + 3; ++k) if (solver.p[k] !== solver.rest[k]) return false;
      }
      return true;
    };
    expect(unchanged()).toBe(true);
    tick(190);
    const before = solver.steps;
    tick(24);
    expect(solver.steps).toBe(before);
    expect(piece.restedAt).toBeGreaterThan(0);
    const rest = solver.p.slice();
    field.quiver(v(-0.4, 0.01), 1);
    tick(3);
    expect(solver.steps).toBeGreaterThan(before);
    expect(solver.p.some((x, i) => Math.abs(x - rest[i]) > 0.0001)).toBe(true);
    expect(solver.peak).toBeLessThan(0.146);
    expect(solver.p.every(Number.isFinite)).toBe(true);
    expect(unchanged()).toBe(true);
    expect(section.points).toEqual(start);
  });

  it('bounds a violent reversal across a long frame and skips a zero step', async () => {
    const { spawn, tick } = await scene();
    const c = spawn('lung', 0, lung());
    tick();
    const view = c.detail!, flex = view.flex!, steps = flex.steps;
    view.step(0, c, c.dry);
    expect(flex.steps).toBe(steps);
    for (let k = 0; k < 30; ++k) {
      c.v.set(k % 2 ? 90 : -90, 38, -21);
      c.q.setFromAxisAngle(v(0,1), k * 0.54);
      view.step(0.35, c, c.dry);
    }
    expect(flex.steps - steps).toBe(120);
    expect(flex.peak).toBeLessThan(0.146);
    expect(flex.p.every(Number.isFinite)).toBe(true);
    expect(view.mesh.geometry.attributes.normal!.array.every(Number.isFinite)).toBe(true);
  });
});
