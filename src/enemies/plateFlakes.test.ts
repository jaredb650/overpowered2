import { Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Raycaster, Scene, Triangle, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CorpsePlate, Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { mulberry32 } from '../core/math';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import { deformPlateLocal, PlateDebris, plateGeometry, resetPlateDeform, type Plate } from './armor';
import { ENEMIES } from './data';
import { cloneGear } from '../characters/plateStress';

const enabled = Gore6.finish, wear = DevFlags.plateWear, marks = DevFlags.armourMarks;
afterEach(() => {
  Gore6.finish = enabled;
  DevFlags.plateWear = wear;
  DevFlags.armourMarks = marks;
  vi.restoreAllMocks();
});
const front = new Vector3(0, 0, 1);
const at = new Vector3(0.056, 0.097, 0.096);
const damage: DamageInfo = { amount: 25, force: 12, type: 'bullet', source: 'smg', point: at, dir: front.clone().negate() };

function world(qualityLevel = 2, starved = false) {
  const scene = new Scene(), camera = new PerspectiveCamera();
  const render = { scene, camera, qualityLevel, dynamicResolution: { starved }, materials: { patch: (m: unknown) => m } };
  let adapters: CorpsePlate[] = [];
  const ctx = { render, time: { frame: 17 }, gore: { attachPlates(_: object, plates: CorpsePlate[]) { adapters = plates; } } } as unknown as Ctx;
  const debris = new PlateDebris(ctx);
  const make = (part = 0) => {
    const spec = ENEMIES.brute.plates![part], mesh = new Mesh(plateGeometry(spec), new MeshStandardMaterial());
    const plate: Plate = { spec, hp: 39, mesh };
    const bone = new Group();
    scene.add(bone);
    bone.add(mesh);
    const hit = (spot = at, axis = front) => deformPlateLocal(mesh, spot, axis, damage, debris);
    const corpse = () => {
      const actor = { char: { bones: [bone] }, plates: [plate] } as unknown as Enemy;
      EnemyManager.prototype.attachCorpsePlates.call({ ctx, debris } as unknown as EnemyManager, actor);
      return adapters[0];
    };
    return { mesh, plate, bone, hit, corpse };
  };
  return { scene, camera, debris, ...make(), make };
}

function pieces(m: Mesh) {
  return { flake: m.getObjectByName('plate-flake') as Mesh, seat: m.getObjectByName('plate-primer') as Mesh };
}

describe('pressed finish', () => {
  it('pins a thin piece of the original paint to a loaded pair of deformed triangles, then lets its lip rise', () => {
    const { mesh, hit, debris, make } = world();
    const pristine = mesh.geometry, neighbor = make().mesh;
    expect(mesh.children).toHaveLength(0);
    hit();
    const { seat, flake } = pieces(mesh);
    expect(neighbor.geometry).toBe(pristine);
    expect(neighbor.children).toHaveLength(0);
    expect(mesh.geometry.index!.array).toEqual(pristine.index!.array);
    const src = mesh.geometry.attributes, faces = mesh.geometry.index!;
    const foot = seat.geometry.attributes.position;
    const tint = flake.geometry.attributes.color;
    const point = new Vector3(), witness = new Vector3(), tri = new Triangle();
    let maxError = 0;
    for (let j = 3; j < foot.count; j += 9) {
      point.fromBufferAttribute(foot, j);
      let error = Infinity;
      for (let k = 0; k < faces.count; k += 3) {
        const ia = faces.getX(k);
        if (src.uv.getY(ia) > -2 || pristine.attributes.color.getX(ia) !== tint.getX(0)) continue;
        tri.a.fromBufferAttribute(src.position, ia);
        tri.b.fromBufferAttribute(src.position, faces.getX(k + 1));
        tri.c.fromBufferAttribute(src.position, faces.getX(k + 2));
        error = Math.min(error, tri.closestPointToPoint(point, witness).distanceTo(point));
      }
      maxError = Math.max(maxError, error);
    }
    expect(maxError).toBeCloseTo(0.0009, 4);
    const tip = new Vector3().fromBufferAttribute(flake.geometry.attributes.position, 1);
    const first = flake.localToWorld(tip.clone());
    debris.update(0.05);
    expect(flake.localToWorld(tip.clone()).distanceTo(first)).toBeGreaterThan(0.005);
    const origin = at.clone().add(front);
    const ray = new Raycaster(origin, damage.dir);
    expect(ray.intersectObject(mesh).map(h => h.distance)).toEqual(ray.intersectObject(mesh, false).map(h => h.distance));
    expect(debris.activeCount).toBe(0);
  });

  it('uses local overlap, carries the original chip through the corpse adapter and never mints a second chip on panel loss', () => {
    const { mesh, hit, plate, corpse, debris, scene, bone } = world();
    hit();
    const { seat, flake } = pieces(mesh);
    debris.update(0.3);
    const geometry = flake.geometry, old = geometry.attributes.position.array.slice();
    hit(new Vector3(-0.2, -0.09, 0.11));
    expect(flake.parent).toBe(mesh);
    bone.position.set(0.3, 1.35, -2.1);
    bone.rotation.set(0.4, -0.27, 0.34);
    bone.scale.setScalar(1.18);
    const prior = flake.getWorldPosition(new Vector3());
    const adapter = corpse();
    expect(adapter.hit(damage, at, front)).toEqual({ through: 0, broken: false });
    expect(adapter.hp).toBe(26.5);
    expect(flake.parent).toBe(scene);
    expect(flake.userData.detachedFrame).toBe(17);
    expect(seat.parent).toBe(mesh);
    expect(flake.getWorldPosition(new Vector3()).distanceTo(prior)).toBeLessThan(1e-6);
    expect(flake.geometry.attributes.position.array).toEqual(old);
    debris.update(1 / 60);
    expect(flake.scale.x).toBeCloseTo(1.18);
    expect(flake.position.distanceTo(prior)).toBeGreaterThan(0.01);
    expect(flake.position.distanceTo(prior)).toBeLessThan(0.08);
    debris.launch(plate, front, 0);
    expect(scene.children.filter(m => m.name === 'plate-flake')).toEqual([flake]);
    expect(debris.activeCount).toBe(1);
    debris.update(0.4);
    expect(flake.parent).toBeNull();
    expect(seat.parent).toBe(mesh);
    debris.release(mesh);
    resetPlateDeform(mesh);
    expect(mesh.children).toHaveLength(0);
    expect(mesh.geometry).toBe(plateGeometry(plate.spec));
    bone.add(mesh);
    hit();
    expect(pieces(mesh).flake).toBe(flake);
    expect(flake.userData.detachedFrame).toBeUndefined();
    resetPlateDeform(mesh);
    expect(mesh.children).toHaveLength(0);
  });

  it('lets one held chip go on panel loss even without another local dent, and clears both pools', () => {
    const { mesh, plate, debris, scene, hit } = world();
    hit();
    const { seat, flake } = pieces(mesh);
    debris.launch(plate, front, 1);
    expect(mesh.visible).toBe(false);
    expect(flake.parent).toBe(scene);
    expect(seat.parent).toBeNull();
    expect(debris.activeCount).toBeLessThanOrEqual(4);
    expect(debris.activeCount).toBeGreaterThanOrEqual(2);
    debris.clear();
    expect(debris.activeCount).toBe(0);
    expect(flake.parent).toBeNull();
  });

  it('keeps the exposed face on a thrown intact panel when the chip departs on panel loss', () => {
    const { mesh, plate, hit, debris, scene } = world();
    hit();
    debris.update(0.2);
    const { seat, flake } = pieces(mesh);
    const prior = flake.getWorldPosition(new Vector3());
    debris.launch(plate, front, 0);
    expect(mesh.parent).toBe(scene);
    expect(flake.parent).toBe(scene);
    expect(flake.getWorldPosition(new Vector3()).distanceTo(prior)).toBeLessThan(1e-6);
    expect(seat.parent).toBe(mesh);
    debris.update(0.4);
    expect(flake.parent).toBeNull();
    expect(seat.parent).toBe(mesh);
    debris.release(mesh);
    expect(seat.parent).toBeNull();
  });

  it('lets a corpse blast stress a fresh plate through the existing return path', () => {
    const { mesh, corpse } = world();
    const plate = corpse();
    expect(plate.blast?.(0.1, front)).toBe(false);
    expect(mesh.children).toHaveLength(0);
    expect(plate.blast?.(0.68, front)).toBe(false);
    expect(plate.hp).toBeCloseTo(39 * (1 - 0.68 * 0.85));
    expect(pieces(mesh).flake?.parent).toBe(mesh);
  });

  it('preserves every game random draw, shape, colour, UV and throw across the comparison', () => {
    function run(on: boolean) {
      Gore6.finish = on;
      const { mesh, hit, plate, debris } = world();
      const random = vi.spyOn(Math, 'random').mockImplementation(mulberry32(568));
      try {
        hit();
        debris.update(0.08);
        hit();
        debris.launch(plate, front, 0);
        debris.update(0.12);
        mesh.updateMatrix();
        const src = mesh.geometry.attributes;
        return { calls: random.mock.calls.length, pose: mesh.matrix.toArray(),
          pos: src.position.array, uv: src.uv.array, col: src.color.array, normal: src.normal.array };
      } finally { random.mockRestore(); }
    }
    expect(run(false)).toEqual(run(true));
  });

  it('preserves nested ordinary children and UUID order in a slice snapshot, excluding the two pooled children', () => {
    const { mesh, hit } = world();
    const first = new Group(), middle = new Group(), last = new Group();
    first.name = 'first';
    middle.name = 'nested';
    last.name = 'plate-flake'; // An ordinary child with the same name still belongs there.
    first.add(middle);
    mesh.add(first, last);
    const capture = (copy: () => Mesh) => {
      const random = vi.spyOn(Math, 'random').mockImplementation(mulberry32(773));
      try {
        const nodes: string[] = [];
        copy().traverse(o => nodes.push(o.name + o.uuid));
        return { nodes, calls: random.mock.calls.length };
      } finally { random.mockRestore(); }
    };
    const original = capture(() => mesh.clone());
    last.removeFromParent();
    hit();
    mesh.add(last);
    expect(mesh.children).toHaveLength(4);
    expect(capture(() => cloneGear(mesh))).toEqual(original);
    expect(mesh.children).toHaveLength(4);
  });

  it('keeps identical flight and lift at 30, 60 and 120 Hz', () => {
    const pose = (hz: number) => {
      const { mesh, hit, debris } = world();
      hit();
      const { flake } = pieces(mesh);
      for (let i = 0; i < hz / 10; i++) debris.update(1 / hz);
      const start = flake.quaternion.toArray();
      hit();
      for (let i = 0; i < hz / 5; i++) debris.update(1 / hz);
      return [...start, ...flake.position.toArray(), ...flake.quaternion.toArray()].map(x => +x.toFixed(8));
    };
    expect(pose(30)).toEqual(pose(60));
    expect(pose(120)).toEqual(pose(60));
  });

  it.each(['off', 'wear', 'marks', 'starved', 'low', 'far', 'helmet'])('skips allocation for %s', reason => {
    if (reason === 'off') Gore6.finish = false;
    if (reason === 'wear') DevFlags.plateWear = false;
    if (reason === 'marks') DevFlags.armourMarks = false;
    const { camera, make } = world(reason === 'low' ? 0 : 2, reason === 'starved');
    if (reason === 'far') camera.position.z = 15;
    const { mesh, hit } = make(reason === 'helmet' ? 5 : 0);
    hit();
    expect(mesh.children).toHaveLength(0);
  });

  it('caps the whole scene and reuses settled slots without evicting a moving chip', () => {
    const { make, debris } = world();
    const owners = Array.from({ length: 10 }, () => make());
    for (const t of owners) t.hit();
    const occupied = () => owners.filter(t => pieces(t.mesh).seat).length;
    expect(occupied()).toBe(8);
    expect(owners[9].mesh.children).toHaveLength(0);
    const first = pieces(owners[0].mesh).flake;
    debris.update(0.2);
    owners[9].hit();
    expect(occupied()).toBe(8);
    expect(pieces(owners[9].mesh).flake).toBe(first);
    debris.clear();
    expect(occupied()).toBe(0);
  });
});
