import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { buildInterior } from '../characters/anatomy/build';
import { DamageMemory } from '../characters/anatomy/damageMemory';
import { cutOrgan } from '../characters/anatomy/organCut';
import { liningCells, sectionFromCut, solverCells } from '../characters/anatomy/organMaterial';
import { looseVolume, organVolumes } from '../characters/anatomy/organVolume';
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
function lung(depth = 0.084, radius = 0.034) {
  const file = readFileSync('public/assets/characters/trooper.bin');
  const model = parseModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const g = buildInterior(model, rigFor(archetypeById('trooper')), model.meta.skeleton.map(s => v(...s.pos)), 41, 1);
  const shape = organVolumes(g)[0]!;
  const w = { ...newWoundSpec(), cx: shape.centre.x, cy: shape.centre.y, cz: shape.centre.z + shape.bounds.z + 0.02,
    regions: WoundRegion.trunk, nz: -1, radius, depth, kind: WoundKind.crater };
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
  it('prepares a single hidden draw with no world, injury or gameplay random changes', async () => {
    const { render, spawn, tick, field } = await scene();
    field.ensure();
    const count = render.scene.children.length;
    const lungMesh = field['meshes'].get('lung')!;
    const matrix = lungMesh.instanceMatrix.array.slice();
    const random = vi.spyOn(Math, 'random');
    render.qualityLevel = 1;
    field.warmSection();
    expect(field['spare']).toBeUndefined();
    render.qualityLevel = 3;
    render.dynamicResolution.starved = true;
    field.warmSection();
    expect(field['spare']).toBeUndefined();
    render.dynamicResolution.starved = false;
    field.warmSection();
    const spare = field['spare']!;
    expect(spare.mesh.visible).toBe(false);
    expect(spare.flex).toBeUndefined();
    expect(spare.section).toBeUndefined();
    field.warmSection();
    expect(field['spare']).toBe(spare);
    expect(render.scene.children).toHaveLength(count);
    expect(lungMesh.instanceMatrix.array).toEqual(matrix);
    expect(field.bodies).toBe(0);
    expect(field.organPieces).toHaveLength(0);
    expect(random).not.toHaveBeenCalled();
    const other = spawn('heart');
    tick();
    expect(field['spare']).toBeUndefined();
    expect(other.detail).toBe(spare);
    expect(spare.section).toBe(other.inertia!.section);
    expect(spare.mesh.geometry.drawRange.count).toBe(24);
    expect(spare.mesh.visible).toBe(true);
    field.clear();
    field.warmSection();
    expect(field['spare']).toBeUndefined();
  });

  it('limits the lamp response to a central, close wet piece and fades it away on turning', async () => {
    const { render, spawn, tick, field } = await scene();
    const wetFocus = new THREE.Vector4(0, 0, 0, 0);
    Object.assign(render, { wetFocus });
    render.camera.position.set(0, 1.6, 5);
    const c = spawn('heart', 0, null);
    tick();
    expect(wetFocus.w).toBe(0);
    render.camera.position.z = 1.7;
    tick();
    expect(wetFocus.w).toBe(1);
    expect([wetFocus.x, wetFocus.y, wetFocus.z]).toEqual(c.p.toArray());
    render.camera.lookAt(2, 1.6, 2);
    tick();
    expect(wetFocus.w).toBeGreaterThan(0);
    expect(wetFocus.w).toBeLessThan(1);
    tick(10);
    expect(wetFocus.w).toBe(0);
    render.camera.lookAt(c.p);
    c.dry = true;
    tick();
    expect(wetFocus.w).toBe(0);
    c.dry = false;
    render.camera.lookAt(c.p);
    render.qualityLevel = 0;
    tick();
    expect(wetFocus.w).toBe(0);
    render.qualityLevel = 3;
    render.camera.lookAt(c.p);
    tick();
    expect(wetFocus.w).toBeGreaterThan(0);
    field.clear();
    expect(wetFocus.w).toBe(0);
  });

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

  it('shares a cell budget in proximity order and skips sleeping walls', async () => {
    const { field, render, spawn, tick } = await scene();
    const s = lung(0.115, 0.044);
    const pieces = [4, 3, 2, 1].map(x => spawn('lung', x, s));
    tick();
    const solvers = pieces.map(p => p.detail!.flex!);
    const steps = () => solvers.map(f => f.steps);
    expect(solvers[0]!.volume.length * 4).toBeGreaterThan(2600);
    expect(steps()[0]).toBe(1);
    expect(steps()[3]).toBe(2);
    render.camera.position.x = 4;
    tick();
    expect(steps()[0]).toBe(3);
    expect(steps()[3]).toBe(3);
    field['updateSections'](0);
    expect(steps()[0]).toBe(3);
    // The furthest active piece regains both substeps when the others rest.
    tick(210);
    const before = steps();
    tick(3);
    expect(steps()).toEqual(before);
    solvers[3]!.disturb(v(0, 1), 2);
    tick();
    expect(steps()[3]).toBe(before[3]! + 2);
    for (const p of pieces) expect(p.detail?.mesh.visible).toBe(true);
  });

  it.each([30, 60, 120])('keeps a reduced wall close to the full moving surface at %i Hz', async hz => {
    const { spawn, field } = await scene();
    const s = lung(0.111, 0.043);
    const a = spawn('lung', 0, s), b = spawn('lung', 1, s);
    field['updateSections'](0);
    const full = a.detail!.flex!, cheap = b.detail!.flex!;
    const axis = v(0, 1);
    let peak = 0, squared = 0, n = 0;
    for (let i = 0; i < hz; i++) {
      a.v.set(0, i < hz / 2 ? -2 : 0, 0.6);
      a.q.setFromAxisAngle(axis, i / hz);
      a.detail!.step(1 / hz, a, false);
      b.detail!.step(1 / hz, a, false, true);
      for (let j = 0; j < s.lining.length; ++j) {
        if (!s.lining[j]) continue;
        let diff = 0;
        for (let k = j*3; k < j*3+3; ++k) diff += (full.p[k] - cheap.p[k]) ** 2;
        peak = Math.max(peak, Math.sqrt(diff) * a.size);
        squared += diff * a.size * a.size;
        n++;
      }
    }
    expect(n).toBeGreaterThan(0);
    expect(cheap.p.every(Number.isFinite)).toBe(true);
    expect(peak).toBeLessThan(0.008);
    expect(Math.sqrt(squared / n)).toBeLessThan(0.002);
    expect(cheap.steps).toBe(Math.max(hz, 60));
    expect(cheap.peak).toBeLessThan(0.146);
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

describe('new openings on intact loose pieces', () => {
  it('lets pellets pass a newly ejected piece until the next simulation step', async () => {
    const { field, spawn, tick, ctx } = await scene();
    const piece = spawn('heart', 1, null);
    tick(1);
    const dir = v(0, 0, -1);
    const from = piece.p.clone().addScaledVector(dir, -0.5);
    expect(field.raycastOrgan(from, dir, 1, piece.born)).toBe(-1);
    expect(field.raycastOrgan(from, dir, 1)).toBeGreaterThan(0);
    tick(1);
    expect(field.raycastOrgan(from, dir, 1, ctx.time.elapsed)).toBeGreaterThan(0);
  });

  it.each(['lung','heart','liver','stomach'] as const)('uses the visible %s instance, including its pose and colour', async kind => {
    const { field, spawn, tick, render } = await scene();
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(511));
    const other = spawn(kind, -1, null), target = spawn(kind, 1, null);
    target.body?.setAngvel(v(), true);
    tick(3);
    const common = field['meshes'].get(kind)!;
    const before = common.instanceMatrix.array.slice(16, 32);
    expect(target.slot).toBe(1);
    expect(target.detail).toBeUndefined();
    expect(field['details']).toHaveLength(0);
    const dir = v(-0.12, -0.03, -1).normalize();
    const from = target.p.clone().addScaledVector(dir, -0.5);
    const range = field.raycastOrgan(from, dir, 1);
    expect(range).toBeGreaterThan(0.18);
    expect(range).toBeLessThan(0.5);
    expect(field.organHit).toBe(target);
    expect(field.raycastOrgan(from, dir, range - 0.001)).toBe(-1);
    const point = from.addScaledVector(dir, range);
    const damage = { type: 'bullet' as const, amount: 44, point, dir, force: 1, source: 'range' };
    field.burstHit(target, dir, damage, point);
    expect(other.detail).toBeUndefined();
    expect(other.alive && target.alive).toBe(true);
    const detail = target.detail!, s = detail.section!, m = s.material!;
    expect(m.cuts).toBe(1);
    expect(s.cells).toEqual(solverCells(liningCells(s), s.lining.length));
    expect(detail.flex!.cells).toBe(s.cells);
    expect(m.loss).toBeGreaterThan(0);
    expect(m.field.every(Number.isFinite)).toBe(true);
    // Every edge has one oppositely wound neighbour, including the
    // seam where a new opening meets the old welded exterior.
    const edges = new Set<number>(), n = s.lining.length;
    for (let i = 0; i < s.faces.length; ++i) {
      const a = s.faces[i]!, b = s.faces[i%3 === 2 ? i-2 : i+1]!;
      if (a === b || a >= n || b >= n) throw Error('Invalid edge');
      edges.add(a*n+b);
    }
    expect(edges.size).toBe(s.faces.length);
    expect([...edges].every(k => edges.has((k % n)*n + Math.floor(k/n)))).toBe(true);
    expect(detail.mesh.instanceMatrix.array).toEqual(before);
    expect(common.instanceMatrix.array[16]).toBe(0);
    expect(detail.flex!.volume.length).toBeGreaterThan(0);
    const original = common.geometry.getAttribute('color');
    const color = detail.mesh.geometry.getAttribute('color');
    let matches = 0;
    for (let i = 0; i < m.keys.length; ++i) {
      const key = m.keys[i]!, j = Math.floor(key/m.field.length);
      if (j >= original.count || key % m.field.length !== j) continue;
      if (original.getX(j) === color.getX(i) && original.getY(j) === color.getY(i) && original.getZ(j) === color.getZ(i)) matches++;
    }
    expect(matches).toBeGreaterThan(80);
    tick(3);
    expect(detail.flex?.steps).toBeGreaterThan(0);
    render.qualityLevel = 1;
    tick();
    expect(target.detail).toBeUndefined();
    expect(common.geometry.getAttribute('aOrganDamage').getW(target.slot)).toBeCloseTo(m.loss);
    render.qualityLevel = 3;
    tick();
    expect(target.detail!.section).toBe(s);
    field.clear();
    expect(target.inertia?.section).toBeUndefined();
  });

  it.each(['direct','miss','moved','other point'] as const)('reuses only the matching posed crossing (%s)', async mode => {
    const { field, spawn, tick } = await scene();
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(511));
    const target = spawn('heart', 0, null);
    target.body?.setAngvel(v(), true);
    tick(3);
    const dir = v(0, 0, -1);
    const from = target.p.clone().addScaledVector(dir, -0.5);
    const t = field.raycastOrgan(from, dir, 1);
    expect(t).toBeGreaterThan(0);
    const point = from.clone().addScaledVector(dir, t);
    if (mode === 'miss') expect(field.raycastOrgan(from, dir, t - 0.003)).toBe(-1);
    if (mode === 'moved') tick();
    if (mode === 'other point') point.x += 0.001;
    const geo = field['meshes'].get('heart')!.geometry;
    looseVolume(geo, Organ.heart); // The one-time volume fit also reads the shared vertices.
    const attr = geo.attributes.position!;
    const read = vi.spyOn(attr, 'getX');
    field.burstHit(target, dir, { amount: 24, type: 'bullet', point, dir, force: 1, source: 'range' }, point);
    expect(read.mock.calls.length === 0).toBe(mode === 'direct');
    expect(field['hitGeneration']).toBe(-1);
    if (mode === 'direct') expect(target.detail?.section?.material?.cuts).toBe(1);
  });

  it('keeps the burst if all detailed views are occupied', async () => {
    const { field, spawn, tick, render } = await scene();
    render.qualityLevel = 2;
    spawn('heart', -1);
    spawn('heart', -2);
    const p = spawn('liver', 1, null);
    tick(1);
    const dir = v(0,0,-1), origin = p.p.clone().add(v(0,0,0.4));
    const d = field.raycastOrgan(origin, dir, 1);
    expect(field.organHit).toBe(p);
    const point = origin.addScaledVector(dir,d);
    field.burstHit(p, dir, { amount: 24, type: 'bullet', point, dir, force: 1, source: 'range' }, point);
    expect(field.bursts).toBe(1);
    expect(field['details']).toHaveLength(2);
  });
});

describe('repeated contacts with retained sections', () => {
  it('lets a ray through a through-cut and hits the surviving rim on the same pose', async () => {
    const { field, spawn, tick } = await scene();
    const p = spawn('lung', 0, lung(0.26, 0.042));
    p.body?.setAngvel(v(), true);
    tick();
    const dir = v(0, 0, -1);
    const from = p.p.clone().add(v(0,0,0.4));
    expect(p.detail?.section?.material).toBeDefined();
    expect(field.raycastOrgan(from, dir, 1)).toBe(-1);
    expect(field.organHit).toBeNull();
    from.y += p.hy * 0.72;
    expect(field.raycastOrgan(from, dir, 0.03)).toBe(-1);
    const t = field.raycastOrgan(from, dir, 1);
    expect(t).toBeGreaterThan(0.14);
    expect(t).toBeLessThan(0.42);
    expect(field.organHit).toBe(p);
  });

  it.each([false,true])('subtracts twice from a moving or settled section and then releases its slot (resting %s)', async resting => {
    const { field, spawn, tick } = await scene();
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(132));
    const p = spawn('lung', 0, lung());
    p.body?.setAngvel(v(), true);
    tick(resting ? 236 : 5);
    expect(p.restedAt >= 0).toBe(resting);
    const mesh = p.detail!.mesh;
    const dam = { type: 'bullet' as const, source: 'range', amount: 44, point: v(), dir: v(), force: 1 };
    for (let k = 1; k <= 3; k++) {
      const was = p.detail!.section!.material!;
      const dir = v(k === 1 ? 1 : -1, 0, 0).applyQuaternion(p.q);
      const from = p.p.clone().addScaledVector(dir, -0.38);
      if (k === 3) {
        // The two previous cuts met. The centre now passes through.
        expect(field.raycastOrgan(from, dir, 1)).toBe(-1);
        from.add(v(0, p.hy * 0.64, 0).applyQuaternion(p.q));
      }
      const d = field.raycastOrgan(from, dir, 1);
      expect(d, 'pass ' + k + ', loss ' + was.loss).toBeGreaterThan(0);
      dam.point.copy(from).addScaledVector(dir, d);
      dam.dir.copy(dir);
      field.burstHit(field.organHit, dir, dam, dam.point);
      if (k === 3) break;
      expect(p.alive).toBe(true);
      const next = p.detail!.section!.material!;
      expect(p.detail!.mesh).toBe(mesh);
      expect(next.cuts).toBe(k);
      const section = p.detail!.section!;
      expect(section.cells).toEqual(solverCells(liningCells(section), section.lining.length));
      expect(next.loss).toBeGreaterThan(was.loss);
      expect(next.field.every((x,i) => x <= was.field[i]!)).toBe(true);
      expect(p.restedAt).toBe(-1);
      expect(field.bursts).toBe(0);
      tick(2);
      expect(p.detail!.flex?.steps).toBeGreaterThan(0);
    }
    expect(p.alive).toBe(false);
    expect(field.bursts).toBe(1);
    expect(mesh.visible).toBe(false);
    expect(p.detail).toBeUndefined();
  });
});
