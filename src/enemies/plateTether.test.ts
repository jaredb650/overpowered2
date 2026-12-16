import { Bone, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo, RayHit } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { mulberry32 } from '../core/math';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { bucklePlate, deformPlateLocal, PlateDebris, plateGeometry, resetPlateDeform, type Plate } from './armor';
import type { Enemy } from './Enemy';
import { CARRIER } from './wounds/armour';

const initial = { ...Gore4 };
afterEach(() => { Object.assign(Gore4, initial); vi.restoreAllMocks(); });

function world(hits = 3) {
  const scene = new Scene(), bone = new Bone(), camera = new PerspectiveCamera();
  bone.position.y = 1.6;
  scene.add(bone);
  const mesh = new Mesh(plateGeometry(CARRIER), new MeshBasicMaterial());
  const plate: Plate = { spec: CARRIER, hp: 40, mesh };
  const wearer = { uid: 7, char: { bones: { [CARRIER.bone]: bone }, root: bone, epoch: 0 } } as unknown as Enemy;
  bone.add(mesh);
  mesh.position.fromArray(CARRIER.offset);
  const impact: DamageInfo = { point: new Vector3(0, 1.74, 0.21), dir: new Vector3(0.05, 0, -1).normalize(),
    source: 'smg', amount: 25, force: 25, type: 'bullet' };
  const at = new Vector3(0.12, 0.06, 0.08);
  for (let i = 0; i < hits; i++) {
    deformPlateLocal(mesh, at, new Vector3(0, 0, 1), impact);
    plate.hp -= 12.5;
    bucklePlate(plate, 40, at);
  }
  plate.hp = 0;
  const [w, h, d] = CARRIER.size;
  const stud = new Vector3(-0.36 * w, 0.29 * h, 0.31 * d);
  const pin = bone.worldToLocal(mesh.localToWorld(stud.clone()));
  const error = () => mesh.localToWorld(stud.clone()).distanceTo(bone.localToWorld(pin.clone()));
  const raycastInto = vi.fn((o: Vector3, dir: Vector3, limit: number, _mask: number, out: RayHit) => {
    if (o.y < 0 || o.y > limit || dir.y >= 0) return false;
    out.point.copy(o).setY(0);
    out.normal.set(0, 1, 0);
    return true;
  });
  const wetAt = vi.fn(() => false);
  const plateScrape = vi.fn(), disturbPool = vi.fn(), contact = vi.fn();
  const ctx = { render: { scene, camera, decals: { plateScrape, disturbPool, contact } },
    physics: { raycastInto }, gore: { wetAt } } as unknown as Ctx;
  const debris = new PlateDebris(ctx);
  const launch = () => debris.launch(plate, new Vector3(0, 0, 1), 0, wearer);
  const step = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) debris.update(dt); };
  return { camera, ctx, scene, bone, mesh, plate, wearer, launch, debris, impact, error, raycastInto, wetAt, plateScrape, disturbPool, contact, step };
}

describe('the last fastening on a broken slab', () => {
  it('keeps the actual dented piece pivoting in the moving bone frame, outside the hit rig', () => {
    const t = world();
    const geo = t.mesh.geometry, rest = t.mesh.quaternion.clone();
    t.launch();
    expect(t.mesh.parent).toBe(t.scene);
    expect(t.plate.hp).toBe(0);
    expect(t.mesh.geometry).toBe(geo);
    t.step(2, 0);
    expect(t.mesh.quaternion.angleTo(rest)).toBeCloseTo(0);
    for (let i = 0; i < 16; i++) {
      t.bone.position.x += 0.014;
      t.bone.rotation.y += 0.012;
      t.step();
      expect(t.error()).toBeLessThan(1e-6);
    }
    expect(t.mesh.quaternion.angleTo(rest)).toBeGreaterThan(0.8);
    expect(t.bone.position.x).toBeCloseTo(0.224);
    t.debris.disturb({ ...t.wearer } as Enemy, t.impact);
    t.debris.disturb(t.wearer, { ...t.impact, point: new Vector3(0, 0.1, 0) });
    t.debris.disturb(t.wearer, { ...t.impact, type: 'fire' });
    t.step();
    expect(t.error()).toBeLessThan(1e-6);
    t.debris.disturb(t.wearer, { ...t.impact, point: t.bone.localToWorld(new Vector3(0, 0.15, 0.22)) });
    t.step(4);
    expect(t.error()).toBeGreaterThan(0.04);
    expect(t.plate.hp).toBe(0);
  });

  it.each(['single hit', 'scripted', 'worn', 'far', 'off', 'pooled'])('leaves the standard throw alone for %s', mode => {
    const t = world(mode === 'single hit' ? 1 : 3);
    if (mode === 'scripted') t.wearer.scriptedNpc = true;
    if (mode === 'worn') t.plate.worn = true;
    if (mode === 'far') t.camera.position.z = 21;
    if (mode === 'off') Gore4.emergent = false;
    if (mode === 'pooled') resetPlateDeform(t.mesh);
    t.launch();
    t.step(8);
    expect(t.error()).toBeGreaterThan(0.4);
    expect(t.raycastInto).not.toHaveBeenCalled();
  });

  it('tears free on an abrupt stop, but does not teleport to a recycled mount', () => {
    const t = world();
    t.launch();
    t.step(8);
    t.bone.position.y -= 0.2;
    t.step();
    t.bone.position.x += 5;
    t.step();
    expect(Math.abs(t.mesh.position.x)).toBeLessThan(1);
    t.step(40);
    expect(t.plateScrape).toHaveBeenCalledTimes(1);
    t.debris.release(t.mesh);
    t.bone.add(t.mesh);
    t.mesh.position.fromArray(CARRIER.offset);
    t.step(40);
    expect(t.debris.activeCount).toBe(0);
    expect(t.mesh.parent).toBe(t.bone);
    expect(t.mesh.position.toArray()).toEqual(CARRIER.offset);
    expect(t.mesh.scale.toArray()).toEqual([1, 1, 1]);
  });

  it.each([30, 60, 120])('falls without a follow-up, skips once and settles at %i Hz', hz => {
    const t = world();
    t.launch();
    t.step(hz / 4, 1 / hz);
    expect(t.error()).toBeLessThan(1e-6);
    t.step(hz * 2, 1 / hz);
    expect(t.plateScrape).toHaveBeenCalledTimes(1);
    expect(t.contact).not.toHaveBeenCalled();
    expect(t.mesh.position.y).toBeGreaterThan(0.02);
    expect(t.mesh.position.y).toBeLessThan(0.1);
    const rays = t.raycastInto.mock.calls.length;
    t.step(hz, 1 / hz);
    expect(t.raycastInto).toHaveBeenCalledTimes(rays);
    expect(t.debris.activeCount).toBe(0);
    expect(t.mesh.parent).toBeNull();
  });

  it('does not extend a mark past a ledge when only the centre has support', () => {
    const t = world();
    const cast = t.raycastInto.getMockImplementation()!;
    t.raycastInto.mockImplementation((...args) => args[2] > 0.12 && cast(...args));
    t.launch();
    t.step(130);
    expect(t.plateScrape).not.toHaveBeenCalled();
    expect(t.wetAt).not.toHaveBeenCalled();
  });

  it('deflects an interrupted panel from a side wall, then clears the mount on a reset', () => {
    const t = world();
    const cast = t.raycastInto.getMockImplementation()!;
    const wall = new Vector3(-1, 0, 0);
    let clashes = 0;
    t.raycastInto.mockImplementation((o, d, length, mask, out) => {
      if (d.x > 0.25 && o.x + length * d.x >= 0.4) {
        out.point.copy(o).setX(0.4);
        out.normal.copy(wall);
        clashes++;
        return true;
      }
      return cast(o, d, length, mask, out);
    });
    t.launch();
    t.step(8);
    t.debris.disturb(t.wearer, { ...t.impact, dir: new Vector3(1, 0, 0), force: 100 });
    t.step(50);
    expect(clashes).toBeGreaterThan(0);
    expect(t.mesh.position.x).toBeLessThan(0.4);
    t.debris.clear();
    expect(t.debris.activeCount).toBe(0);
    expect(t.mesh.parent).toBeNull();
  });

  it('relinquishes the mount when an execution takes over', () => {
    const t = world();
    t.launch();
    t.step(8);
    t.wearer.scriptedNpc = true;
    t.step(8);
    expect(t.error()).toBeGreaterThan(0.05);
    expect(t.bone.position.y).toBe(1.6);
    expect(t.bone.children).toEqual([]);
  });

  it('wakes an existing wet patch once and spends its finite load without re-sampling', () => {
    const t = world();
    t.wetAt.mockReturnValue(true);
    t.launch();
    t.step(13);
    t.debris.disturb(t.wearer, { ...t.impact, dir: new Vector3(0.9, 0, 0.43), force: 100 });
    t.step(148);
    expect(t.plateScrape).toHaveBeenCalledTimes(1);
    expect(t.wetAt).toHaveBeenCalledTimes(1);
    expect(t.disturbPool).toHaveBeenCalledTimes(1);
    expect(t.contact.mock.calls.map(call => call[4])).toEqual([0.82, 0.41]);
  });

  it('keeps a dry scrape when transfer is disabled', () => {
    const t = world();
    Gore4.transfer = false;
    t.wetAt.mockReturnValue(true);
    t.launch();
    t.step(150);
    expect(t.plateScrape).toHaveBeenCalledTimes(1);
    expect(t.disturbPool).not.toHaveBeenCalled();
    expect(t.contact).not.toHaveBeenCalled();
  });

  it('leaves excess throws on the cheap path and returns capacity after clearing', () => {
    const list = Array.from({ length: 6 }, () => world());
    const { debris } = list[0]!;
    const throwOne = (t: ReturnType<typeof world>) => debris.launch(t.plate, new Vector3(0, 0, 1), 0, t.wearer);
    for (const t of list.slice(0, 5)) throwOne(t);
    list[0]!.step(10);
    for (const t of list.slice(0, 4)) expect(t.error()).toBeLessThan(1e-6);
    expect(list[4]!.error()).toBeGreaterThan(0.4);
    debris.clear();
    throwOne(list[5]!);
    list[0]!.step(10);
    expect(list[5]!.error()).toBeLessThan(1e-6);
  });

  it('uses the same random stream with and without the catch and the real mark buffer', () => {
    const t = world();
    t.wetAt.mockReturnValue(true);
    const decals = new Decals({ apply: (m: unknown) => m } as unknown as MaterialPatcher,
      { albedo: null, surface: null } as unknown as BakedSet);
    t.ctx.render.decals = decals;
    const r = vi.spyOn(Math, 'random').mockImplementation(mulberry32(93));
    t.launch();
    t.step(146);
    const after = Math.random();
    expect(decals.mesh.count).toBeGreaterThan(decals.base('mark'));
    r.mockRestore();
    const control = world();
    Gore4.emergent = false;
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(93));
    control.launch();
    control.step(146);
    expect(Math.random()).toEqual(after);
  });
});
