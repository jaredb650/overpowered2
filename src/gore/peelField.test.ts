import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bone, BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Scene, Skeleton,
  SkinnedMesh, Vector3 as V } from 'three';
import type { CharacterInstance, Ctx, RayHit, SeveredLimb, WoundHit } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Gore5 } from '../core/gore5';
import { EXTRA_BURN, EXTRA_FIRE, EXTRA_PARAMS, EXTRA_TEXELS } from '../characters/anatomy/glsl';
import { DevFlags } from '../core/devflags';
import { WoundKind } from '../characters/anatomy/wounds';
import { Family } from './damageFamily';
import type { IslandMotion } from './islandMotion';
import { PeelField } from './peelField';
import { PeelContact } from './peelContact';
import { PeelMotion } from './peelMotion';
import { PeelMesh } from './peelMesh';
import { extractSurface, ROWS, type SurfaceFrame } from './peelSurface';
import { wetFields } from './wetBindings';
import type { WetContacts } from './wetContact';

// The lining and loose chips from before gore 13, which `?gore13=0` still draws.
vi.mock('../core/gore13', () => ({ Gore13: { solid: false, flaps: false, chest: false, head: false } }));

function panel() {
  const g = new PlaneGeometry(0.5, 0.5, 6, 6);
  for (const [key, value] of [
    ['aColor', [144, 147, 165, 220]], ['aMat', [80, 180, 0, 6]],
    ['skinIndex', [2, 0, 0, 0]], ['skinWeight', [255, 0, 0, 0]],
  ] as const) {
    const a = new Uint8Array(4 * g.attributes.position!.count);
    for (let k = 0; k < a.length; k += 4) a.set(value, k);
    g.setAttribute(key, new BufferAttribute(a, 4, key !== 'skinIndex'));
  }
  return g;
}
const frame = (): SurfaceFrame => ({ hinge: new V(0, 0.03, 0), side: new V(1, 0, 0),
  down: new V(0, -1, 0), normal: new V(0, 0, 1), width: 0.05, length: 0.06, bone: 2, precise: true });
const cleanup: (() => void)[] = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); vi.restoreAllMocks(); });
function flag<T extends object, K extends keyof T>(o: T, k: K, value: T[K]) {
  const old = o[k];
  cleanup.push(() => { o[k] = old; });
  o[k] = value;
}

describe('cutting the source outfit', () => {
  it('preserves the original UVs and material over the whole chipped outline', () => {
    const g = panel(), f = frame(), cut = extractSurface(g, f)!;
    expect(cut.rigid).toBe(true);
    expect(cut.vertices.length).toBeLessThan(504);
    expect(cut.coverage).toBeCloseTo(1, 4);
    expect(cut.boundary.length).toBeGreaterThan(14);
    for (const a of cut.vertices) {
      const sign = a.first >= 2 * ROWS ? 1 : -1;
      const h = ((a.first / 2) % ROWS + a.v) / (ROWS - 1);
      expect(a.s).toBeCloseTo(0.5 + 2 * sign * a.u * f.width, 5);
      expect(a.t).toBeCloseTo(0.5 + 2 * (0.03 - f.length * h), 5);
      expect(a.code).toBeCloseTo(6 / 255);
      expect([a.r, a.g, a.b].map(v => Math.round(v * 255))).toEqual([144, 147, 165]);
    }
    expect(cut.indices.every(i => i >= 0 && i < cut.vertices.length)).toBe(true);
    expect(new Set(cut.vertices.filter(v => v.rim > 0.995).map(v => Math.round(v.u * 50))).size).toBeGreaterThan(4);
  });

  it('rejects rear faces, missing material, wrong owners and distant panels', () => {
    const g = panel(), f = frame();
    expect(extractSurface(g, { ...f, bone: 5 })).toBeUndefined();
    expect(extractSurface(g, { ...f, normal: new V(0, 0, -1), down: new V(0, 1, 0) })).toBeUndefined();
    expect(extractSurface(g, { ...f, hinge: new V(0.255, 0, 0) })).toBeUndefined();
    expect(extractSurface(g, { ...f, hinge: new V(0, 0, -0.052) })).toBeUndefined();
    expect(extractSurface(g, { ...f, hinge: new V(0, 0, -0.052), precise: false })!.offset).toBeCloseTo(0.052);
    g.deleteAttribute('aColor');
    expect(extractSurface(g, f)).toBeUndefined();
  });

  it('rebuilds a bounded mesh, turns the atlas once and leaves the world-space lining alone', () => {
    const f = frame(), cut = extractSurface(panel(), f)!;
    const pose = new Matrix4().makeRotationY(0.51);
    const m = new PeelMotion(f, pose, 0, true, 0.9, 0.2);
    const material = new MeshBasicMaterial(), release = vi.spyOn(material, 'dispose');
    const random = vi.spyOn(Math, 'random');
    const s = new PeelMesh(cut, material, m, 0);
    const g = s.mesh.geometry, disposed = vi.spyOn(g, 'dispose');
    const q = g.attributes.aSkinQuat!, pos = g.attributes.position!;
    for (let j = 0; j < 20; j++) {
      m.update(1 / 60, pose);
      s.sync(m);
      expect(g.boundingSphere!.radius).toBeLessThan(0.18);
      expect(Array.from(pos.array).every(Number.isFinite)).toBe(true);
      for (let i = cut.vertices.length; i < pos.count; i++) if (q.getW(i) !== 1) throw Error('double rotation');
    }
    expect(Math.abs(q.getY(0))).toBeGreaterThan(0.05);
    s.dispose();
    expect(random).not.toHaveBeenCalled();
    expect(disposed).toHaveBeenCalledOnce();
    expect(release).not.toHaveBeenCalled();
  });
});

function body(scene: Scene) {
  const bones = [new Bone(), new Bone(), new Bone()];
  const skinMaterial = new MeshBasicMaterial();
  const mesh = new SkinnedMesh(panel(), skinMaterial);
  const root = new Object3D();
  scene.add(root);
  root.add(mesh, bones[0]!);
  bones[0]!.add(bones[1]!);
  bones[1]!.add(bones[2]!);
  mesh.bind(new Skeleton(bones));
  root.position.y = 1.3;
  root.updateMatrixWorld(true);
  const woundCells = [{ cx: 0, cy: 0, cz: 0, nx: 0, ny: 0, nz: -1, surface: true, bone: 2, visible: true,
    radius: 0.029, tear: 1, regions: 1, kind: WoundKind.crater, depth: 0.05, hits: 2, breaks: 0, skin: 0, muscle: 0.7,
    cloth: 0, boneIntegrity: 1, fracture: 0, loss: 2.2, slot: 0 }];
  return { root, bones, mesh, skinMaterial, epoch: 0, wound: () => {}, woundCells };
}
const hit = (x = 0): WoundHit => ({ bone: 2, point: new V(x, 1.3, 0), dir: new V(0, 0, -1),
  radius: 0.03, depth: 0.05, ragged: 0.41, family: Family.heavy, kind: WoundKind.crater,
  surface: { point: new V(x, 0, 0), normal: new V(0, 0, 1), part: -1, mask: 1 } });
function environment() {
  const scene = new Scene(), time = { frame: 1 }, actor = body(scene);
  const rub = vi.fn(), impression = vi.fn(() => true);
  const render = { scene, camera: { position: new V(0, 1, 3) }, qualityLevel: 3, decals: { rub }, dynamicResolution: { starved: false } };
  const raycastInto = vi.fn((p: V, _: V, dist: number, _mask: number, out: RayHit) => {
    out.distance = p.y;
    out.normal.set(0, 1, 0);
    out.point.set(p.x, 0, p.z);
    return p.y > 0 && p.y < dist;
  });
  const ctx = { render, time, physics: { raycastInto } } as unknown as Ctx;
  wetFields.set(ctx.physics, { impression, deposits: 0, id: () => 1 } as unknown as WetContacts);
  const field = new PeelField(ctx);
  const step = (n = 1) => {
    for (let j = 0; j < n; j++) {
      time.frame++;
      const before = raycastInto.mock.calls.length;
      field.update(1 / 60);
      if (raycastInto.mock.calls.length - before > 4) throw Error('support budget');
    }
  };
  const mesh = () => scene.getObjectByName('torn-outfit') as Mesh;
  const pieces = () => (field as unknown as { pieces: { who: object; motion: PeelMotion; ink: number }[] }).pieces;
  return { ctx, render, actor, field, step, mesh, scene, rub, impression, pieces };
}

describe('nearby outfit field', () => {
  it('checks clothing contacts only when enabled, off the hit frame and on the current branch', () => {
    const scan = vi.spyOn(PeelContact.prototype, 'scan');
    const follow = vi.spyOn(PeelContact.prototype, 'follow');
    for (const enabled of [false, true]) {
      flag(Gore6, 'hem', enabled);
      const { actor, field, step, scene, render } = environment();
      const part = body(scene);
      field.hit(actor, hit());
      expect(scan).not.toHaveBeenCalled();
      step();
      expect(field.count).toBe(1);
      expect(scan).toHaveBeenCalledTimes(+enabled);
      field.follow(actor as unknown as CharacterInstance, part as unknown as SeveredLimb, 1);
      expect(follow).toHaveBeenCalledTimes(+enabled);
      if (enabled) expect(follow.mock.calls[0]![0]).toBe(part);
      render.dynamicResolution.starved = true;
      step();
      expect(field.count).toBe(0);
      expect(scan).toHaveBeenCalledTimes(+enabled);
    }
  });

  it('waits a frame, spends a site only on success, cleans up and respects ownership', () => {
    const { actor, field, step, mesh, pieces } = environment();
    const h = hit();
    field.hit(actor, h);
    field.update(1 / 60);
    expect(field.count).toBe(0);
    actor.mesh.visible = false;
    step();
    actor.mesh.visible = true;
    field.hit(actor, h);
    h.surface!.point.setScalar(100);
    step();
    expect(field.count).toBe(1);
    expect(mesh().material).toBe(actor.skinMaterial);
    expect(pieces()[0]!.motion.centre.y).toBeCloseTo(1.3, 1);
    actor.epoch++;
    step();
    expect(mesh()).toBeUndefined();
    field.hit(actor, hit());
    step();
    expect(field.count).toBe(0);
    field.clear();
    field.hit(actor, hit());
    step();
    expect(field.count).toBe(1);
  });

  it('moves pending and attached roots with the affected bone, never a hidden parent', () => {
    for (const pending of [false, true]) {
      const { actor, field, step, scene, pieces } = environment();
      const part = body(scene);
      field.hit(actor, hit());
      if (!pending) step(2);
      field.follow(actor as unknown as CharacterInstance, part as unknown as SeveredLimb, 1);
      actor.mesh.visible = false;
      actor.epoch++;
      step(3);
      expect(pieces()[0]!.who).toBe(part);
      expect(pieces()[0]!.motion.held).toBe(3);
    }
  });

  it('prints from both pieces only once, with finite amounts, after interruption', () => {
    const { field, actor, step, pieces, impression, rub } = environment();
    field.hit(actor, hit());
    step(10);
    field.hit(actor, hit(-0.02));
    step(16);
    expect(pieces()[0]!.motion.held).toBe(2);
    field.hit(actor, hit(0.02));
    step(148);
    expect(field.count).toBe(1);
    expect(pieces()[0]!.motion.held).toBe(0);
    expect(pieces()[0]!.ink).toBeCloseTo(0);
    expect(rub).toHaveBeenCalledTimes(2);
    expect(impression).toHaveBeenCalledTimes(2);
    step(280);
    expect(field.count).toBe(0);
  });

  it('does not duplicate a travelling wave or transfer from a dry opening', () => {
    const { field, actor, step, pieces, rub } = environment();
    field.hit({ ...actor, dryAt: () => 1 }, hit());
    step(10);
    const m = pieces()[0]!.motion, origin = new V(0, 1.25, -0.2);
    const band = { id: 8, inner: 0, outer: 1 };
    field.blast(origin, 1.2, 110, band);
    expect(m.held).toBe(0);
    const v = m.velocity[3]!.clone();
    field.blast(origin, 1.2, 110, band);
    expect(m.velocity[3]!.distanceTo(v)).toBe(0);
    step(120);
    expect(rub).not.toHaveBeenCalled();
  });

  it('caps admitted chips by quality, drops distant or starved work and honours opt-outs', () => {
    const { field, actor, render, step, scene } = environment();
    for (let i = 0; i < 9; i++) {
      field.hit(body(scene), hit());
      step(2);
    }
    expect(field.count).toBe(4);
    render.qualityLevel = 1;
    step(2);
    expect(field.count).toBe(1);
    render.dynamicResolution.starved = true;
    step();
    expect(field.count).toBe(0);
    render.dynamicResolution.starved = false;
    render.camera.position.z = 6;
    field.hit(actor, hit());
    step();
    expect(field.count).toBe(0);
    render.camera.position.z = 2;
    flag(Gore6, 'fabric', false);
    field.hit(actor, hit());
    step();
    expect(field.count).toBe(0);
    flag(Gore6, 'fabric', true);
    flag(DevFlags, 'tornSurfaces', false);
    field.hit(actor, hit());
    step();
    expect(field.count).toBe(0);
  });
});

function cutOut(actor: ReturnType<typeof body>, at = 0) {
  const cell = actor.woundCells[0]!;
  return { ...actor, woundCells: [cell, { ...cell, slot: 1 }, { ...cell, slot: 2 }],
    liftPatch: vi.fn(() => true),
    loosePatch: vi.fn(() => ({
      corners: [new V(at - 0.055, -0.032), new V(at + 0.055, -0.032), new V(at, 0.064)] as [V, V, V],
      centre: new V(at, 0, 0), outward: new V(0, 0, 1), bone: 2, region: 1, radius: 0.032,
      thickness: 0.021, perimeter: 'cut' as const, load: 0.24,
    })),
  };
}

describe('closed damage perimeter in the outfit field', () => {
  it('splits the existing opening once and shares the wave, support and landing allowances', () => {
    flag(Gore6, 'fabric', false);
    const { field, actor, step, scene, rub, impression } = environment();
    const a = cutOut(actor);
    field.hit(a, hit());
    step(2);
    const lifts = (field as unknown as { lifted: { motion: IslandMotion; ink: number; share: number }[] }).lifted;
    const source = lifts[0]!.motion;
    const old = scene.getObjectByName('lifted-surface') as Mesh;
    const removed = vi.spyOn(old.geometry, 'dispose');
    const wave = { id: 23, inner: 0, outer: 0.3 }, origin = new V(0, 1.3, -0.14);
    field.blast(origin, 0.3, 0.02, wave);
    const random = vi.spyOn(Math, 'random');
    const strike = { ...hit(), point: source.p[6]!.clone(), radius: 0.018, depth: 0.09 };
    field.hit(a, strike);
    expect(field.liftedCount).toBe(2);
    expect(removed).toHaveBeenCalledOnce();
    expect(old.parent).toBeNull();
    expect(a.liftPatch).toHaveBeenCalledOnce();
    expect(a.loosePatch).toHaveBeenCalledOnce();
    expect(lifts[0]!.share + lifts[1]!.share).toBeCloseTo(1, 8);
    const wet = lifts[0]!.ink + lifts[1]!.ink;
    expect(wet).toBeCloseTo(0.065, 8);
    const speeds = lifts.map(p => p.motion.velocity[6]!.clone());
    field.blast(origin, 0.3, 45, wave);
    expect(lifts.map(p => p.motion.velocity[6])).toEqual(speeds);
    step(132);
    expect(lifts.every(p => p.motion.leaf.contact && !p.ink)).toBe(true);
    expect(impression).toHaveBeenCalledTimes(2);
    expect(rub).toHaveBeenCalledTimes(2);
    expect(rub.mock.calls.reduce((sum, args) => sum + args[5] / 4, 0)).toBeCloseTo(wet, 8);
    expect(rub.mock.calls.reduce((sum, args) => sum + args[3] * args[4], 0)).toBeCloseTo(0.062 * 0.038, 8);
    field.clear();
    expect(scene.getObjectByName('lifted-surface')).toBeUndefined();
    expect(random).not.toHaveBeenCalled();
  });

  it('leaves the folded sheet alone on misses and keeps the old impulse with the comparison switch', () => {
    flag(Gore6, 'fabric', false);
    const { field, actor, step } = environment();
    const a = cutOut(actor);
    field.hit(a, hit());
    step(2);
    const m = (field as unknown as { lifted: { motion: IslandMotion }[] }).lifted[0]!.motion;
    const before = m.velocity.map(v => v.clone());
    // Inside the old bounding circle, outside every posed sector.
    field.hit(a, hit(0.085));
    field.hit({ ...a }, hit());
    field.hit(a, { ...hit(), bone: 1 });
    a.epoch++;
    field.hit(a, hit());
    a.epoch--;
    expect(m.velocity).toEqual(before);
    expect(field.liftedCount).toBe(1);
    flag(Gore6, 'recut', false);
    field.hit(a, hit(0.085));
    expect(m.velocity).not.toEqual(before);
    expect(field.liftedCount).toBe(1);
  });

  it('does not evict a sibling or use an extra slot at medium quality to divide a patch', () => {
    flag(Gore6, 'fabric', false);
    for (const quality of [2, 3]) {
      const { field, actor, step, scene, render } = environment();
      render.qualityLevel = quality;
      const a = cutOut(actor);
      if (quality === 3) { field.hit(cutOut(body(scene)), hit()); step(2); }
      field.hit(a, hit());
      step(2);
      const meshes = scene.children.filter(o => o.name === 'lifted-surface');
      field.hit(a, hit());
      expect(field.liftedCount).toBe(quality - 1);
      expect(meshes.every(m => m.parent === scene)).toBe(true);
    }
  });

  it('commits only on a fitted source, on the next frame, with its own skin', () => {
    const { field, actor, step, scene } = environment();
    const a = cutOut(actor, 0.32);
    field.hit(a, hit());
    step();
    expect(a.liftPatch).not.toHaveBeenCalled();
    expect(field.liftedCount).toBe(0);
    const b = cutOut(actor);
    field.hit(b, hit());
    expect(b.liftPatch).not.toHaveBeenCalled();
    const random = vi.spyOn(Math, 'random');
    step();
    expect(random).not.toHaveBeenCalled();
    expect(b.liftPatch).toHaveBeenCalledOnce();
    expect(field.liftedCount).toBe(1);
    expect(field.count).toBe(0);
    const mesh = scene.getObjectByName('lifted-surface') as Mesh;
    expect(mesh.material).toBe(b.skinMaterial);
    expect(mesh.geometry.boundingSphere!.radius).toBeLessThan(0.12);
    const disposed = vi.spyOn(mesh.geometry, 'dispose');
    const shared = vi.spyOn(mesh.material as MeshBasicMaterial, 'dispose');
    field.clear();
    expect(disposed).toHaveBeenCalledOnce();
    expect(shared).not.toHaveBeenCalled();
    expect(mesh.parent).toBeNull();
  });

  it('redirects pending fitted openings to a severed limb and rejects stale instances', () => {
    const { field, actor, step, scene } = environment();
    const a = cutOut(actor), b = cutOut(body(scene));
    field.hit(a, hit());
    a.epoch++;
    step();
    expect(a.liftPatch).not.toHaveBeenCalled();
    field.hit(a, hit());
    field.follow(a as unknown as CharacterInstance, b as unknown as SeveredLimb, 1);
    a.mesh.visible = false;
    step(2);
    expect(a.liftPatch).not.toHaveBeenCalled();
    expect(b.liftPatch).toHaveBeenCalledOnce();
    expect(field.liftedCount).toBe(1);
    b.epoch++;
    step();
    expect(field.liftedCount).toBe(0);
  });

  it('shares support probes and applies one impulse and one transfer per lift', () => {
    const { field, actor, step, scene, impression, rub } = environment();
    for (let j = 0; j < 4; j++) {
      field.hit(body(scene), hit());
      step(2);
    }
    const a = cutOut(actor);
    field.hit(a, hit());
    step();
    const m = (field as unknown as { lifted: { motion: import('./islandMotion').IslandMotion }[] }).lifted[0]!.motion;
    const origin = new V(0.1, 1.3, -0.18), band = { id: 1, inner: 0, outer: 0.5 };
    field.blast(origin, 1.2, 89, band);
    const v = m.velocity[2]!.clone();
    field.blast(origin, 1.2, 89, band);
    expect(m.velocity[2]!.distanceTo(v)).toBe(0);
    expect(m.held).toBe(0);
    step(180);
    expect(field.liftedCount).toBe(1);
    expect(rub).toHaveBeenCalledTimes(9);
    expect(impression).toHaveBeenCalledTimes(9);
    step(330);
    expect(field.liftedCount).toBe(0);
  });

  it('caps, skips and clears lifted pieces independently of the loose strip setting', () => {
    const { field, actor, step, scene, render } = environment();
    flag(Gore6, 'fabric', false);
    const a = cutOut(actor);
    render.qualityLevel = 1;
    field.hit(a, hit());
    step();
    expect(a.loosePatch).not.toHaveBeenCalled();
    render.qualityLevel = 3;
    for (let j = 0; j < 5; j++) {
      field.hit(cutOut(body(scene)), hit());
      step(2);
    }
    expect(field.liftedCount).toBe(2);
    render.qualityLevel = 2;
    step();
    expect(field.liftedCount).toBe(1);
    render.dynamicResolution.starved = true;
    step();
    expect(field.liftedCount).toBe(0);
    render.dynamicResolution.starved = false;
    flag(Gore6, 'islands', false);
    field.hit(a, hit());
    step();
    expect(a.loosePatch).not.toHaveBeenCalled();
  });
});

/** Give the test skin the packed fire state of the production rigs. */
function fireOn(a: ReturnType<typeof body>) {
  const base = a.bones.length * 16;
  const data = new Float32Array(base + EXTRA_TEXELS * 4);
  a.mesh.skeleton.boneMatrices = data;
  Object.defineProperty(a, 'burn', { get: () => data[base + EXTRA_PARAMS * 4 + 2] });
  return {
    data,
    set(burn: number, point: V, ember: number) {
      data[base + EXTRA_PARAMS * 4 + 2] = burn;
      data.set([...point.toArray(), 1, ember], base + EXTRA_FIRE * 4);
    },
    speck(point: V, radius: number) {
      data.set([1, radius, 0, 0, ...point.toArray(), 2 + radius], base + EXTRA_BURN * 4);
    },
  };
}

describe('later heat on material already lifted from the skin', () => {
  it('uses the condition at the cut when fitting a piece on an already burning owner', () => {
    const { actor, field, step, pieces } = environment();
    const fire = fireOn(actor);
    fire.set(0.38, new V(0, -1.8, 0), 1);
    field.hit(actor, hit());
    step(5);
    const strip = pieces()[0]!;
    expect(strip.motion.heat).toBeUndefined();
    expect(strip.ink).toBeCloseTo(strip.motion.rigid ? 0.13 : 0.22);
    field.clear();
    fire.set(0.85, strip.motion.origin, 0);
    field.hit(actor, hit());
    step();
    const m = pieces()[0]!.motion;
    expect(m.heat!.dry).toEqual([1, 1]);
    expect(m.held).toBe(0);
    expect(m.heat!.hot.every(h => h === 0)).toBe(true);
  });

  it('walks the local front, spends the wet impression and ignores new heat on the old owner', () => {
    const { field, actor, step, mesh, pieces, impression, rub } = environment();
    const fire = fireOn(actor);
    field.hit(actor, hit());
    step(45);
    const m = pieces()[0]!.motion, geo = mesh().geometry;
    const tint = geo.attributes.aColor!, mat = geo.attributes.aMat!;
    const original = Array.from(tint.array), classes = Array.from(mat.array).filter((_, i) => i % 4 === 3);
    const uv = Array.from(geo.attributes.uv!.array);
    fire.set(0.28, new V(0, -1.8, 0), 1);
    step(12);
    expect(m.heat).toBeUndefined();
    expect(Array.from(tint.array)).toEqual(original);
    fire.set(0.28, m.origin, 1);
    step(18);
    expect(m.heat!.hot[0]).toBeGreaterThan(0);
    expect(m.held).toBe(3);
    expect(Array.from(tint.array)).not.toEqual(original);
    fire.set(0.85, m.origin, 1);
    const startingState = fire.data.slice(), random = vi.spyOn(Math, 'random');
    step(60);
    expect(m.held).toBe(0);
    expect(m.heat!.dry).toEqual([1, 1]);
    step(200);
    expect(m.heat!.hot.every(x => x === 0)).toBe(true);
    expect(rub).not.toHaveBeenCalled();
    expect(impression).not.toHaveBeenCalled();
    expect(fire.data).toEqual(startingState);
    expect(Array.from(mat.array).filter((_, i) => i % 4 === 3)).toEqual(classes.map(code => code >= 252 ? code - 4 : code));
    expect(Array.from(geo.attributes.uv!.array)).toEqual(uv);
    expect(mesh().material).toBe(actor.skinMaterial);
    expect(random).not.toHaveBeenCalled();
  });

  it('uses a single burn-through spot on the adopted branch and leaves the other half wet', () => {
    const { field, actor, step, scene, pieces, rub } = environment();
    const part = body(scene), before = fireOn(actor), after = fireOn(part);
    field.hit(actor, hit());
    step(10);
    const m = pieces()[0]!.motion;
    field.follow(actor as unknown as CharacterInstance, part as unknown as SeveredLimb, 2);
    before.set(1, m.origin, 1);
    step(15);
    expect(m.heat).toBeUndefined();
    after.speck(m.origin.clone().addScaledVector(m.frame.side, -0.6 * m.frame.width), 0.009);
    step(96);
    expect(m.held).toBe(2);
    expect(m.heat!.dose[0]).toBeGreaterThan(0.95);
    expect(m.heat!.dose[ROWS]).toBe(0);
    expect(rub).not.toHaveBeenCalled();
    field.hit(part, hit(0.02));
    step(125);
    expect(rub).toHaveBeenCalledOnce();
  });

  it('keeps the old impulse under the previous and current fire opt-outs', () => {
    for (const disable of [
      () => flag(Gore6, 'heat', false), () => flag(Gore6, 'identity', false), () => flag(Gore5, 'heat', false),
      () => flag(DevFlags, 'fire', false), () => flag(DevFlags, 'burnLook', false), () => flag(DevFlags, 'burnAway', false),
    ]) {
      disable();
      const { field, actor, step, pieces } = environment();
      field.hit(actor, hit());
      step(10);
      const m = pieces()[0]!.motion;
      field.hit(actor, { ...hit(-0.02), kind: WoundKind.burn, family: Family.heat });
      step();
      expect(m.held).toBe(2);
      expect(m.heat).toBeUndefined();
      cleanup.pop()!();
    }
  });

  it('requires matching ownership and a matching contact, without a kinetic kick from an arc', () => {
    const { field, actor, step, pieces, scene } = environment();
    field.hit(actor, hit());
    step(20);
    const m = pieces()[0]!.motion;
    const arc = { ...hit(-0.012), family: Family.energy, kind: WoundKind.burn };
    field.hit(actor, { ...arc, bone: 1 });
    field.hit(body(scene), arc);
    field.hit(actor, { ...arc, point: new V(1, 1.3, 0) });
    expect(m.heat).toBeUndefined();
    const prior = m.velocity.map(v => v.clone());
    field.hit(actor, arc);
    expect(m.velocity).toEqual(prior);
    step(2);
    expect(m.held).toBe(3);
    expect(m.heat!.arc.some(x => x > 0)).toBe(true);
  });

  it('only reheats grounded material, with one grid query per frame and none once extinguished', () => {
    const { field, actor, step, pieces, ctx } = environment();
    const fire = { activeCount: 1, heatAt: vi.fn(() => 1) };
    Object.assign(ctx, { world: { objects: { fire } } });
    field.hit(actor, hit());
    step(36);
    expect(fire.heatAt).not.toHaveBeenCalled();
    const m = pieces()[0]!.motion;
    field.blast(m.centre, 1.5, 90);
    step(12);
    expect(fire.heatAt).not.toHaveBeenCalled();
    for (let i = 0; i < 113; i++) {
      const before = fire.heatAt.mock.calls.length;
      step();
      expect(fire.heatAt.mock.calls.length - before).toBeLessThanOrEqual(1);
    }
    expect(fire.heatAt.mock.calls.length).toBeLessThan(30);
    expect(m.heat!.hot.every(x => x === 1)).toBe(true);
    expect(m.heat!.dose.every(x => x > 0.38)).toBe(true);
    fire.activeCount = 0;
    fire.heatAt.mockClear();
    step(180);
    expect(field.count).toBe(1);
    expect(fire.heatAt).not.toHaveBeenCalled();
    expect(m.heat!.hot.every(x => x === 0)).toBe(true);
    expect(m.heat!.dose.every(x => x > 0.38)).toBe(true);
  });

  it('a free portion of a closed perimeter can take a later shock and cool on the floor', () => {
    const { field, scene, actor, step } = environment();
    const a = cutOut(actor);
    field.hit(a, hit());
    step(22);
    const piece = (field as unknown as { lifted: { motion: import('./islandMotion').IslandMotion }[] }).lifted[0]!;
    const m = piece.motion, g = (scene.getObjectByName('lifted-surface') as Mesh).geometry;
    expect(m.held).toBe(0);
    const colour = g.attributes.aColor!, before = Array.from(colour.array);
    field.hit(a, { ...hit(), point: m.p[1]!.clone(), kind: WoundKind.burn, family: Family.energy, radius: 0.041 });
    step(2);
    expect(m.heat!.arc[1]).toBeGreaterThan(0.5);
    expect(Array.from(colour.array)).not.toEqual(before);
    step(120);
    expect(m.heat!.arc.every(x => x === 0)).toBe(true);
    expect(m.heat!.dose[1]).toBeGreaterThan(0.5);
    expect(Array.from(colour.array)).not.toEqual(before);
    expect(m.leastVolumeRatio).toBeGreaterThan(0.32);
    expect(a.liftPatch).toHaveBeenCalledOnce();
  });
});
