import { Bone, Mesh, Quaternion, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanoidBone as B, humanoidRig } from '../../characters/rig';
import { CG, type Ctx, type RayHit } from '../../core/contracts';
import { Gore4 } from '../../core/gore4';
import { PartingFilm } from '../partingFilm';
import { buildLimbStump, limbFitFor, placeLimbStump, type LimbTear } from './limbs';
import { stumpMaterialInfo } from './material';

const origin = new Vector3(), up = new Vector3(0, 1, 0);
const rig = humanoidRig('trooper');
const enabled = Gore4.parting;

afterEach(() => {
  Gore4.parting = enabled;
  vi.restoreAllMocks();
});

// Inspect the geometry sent to Three, including the two independent rings on
// either side of a break. No access to solver internals.
function point(mesh: Mesh, lane: number, row: number, side: number) {
  return new Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), (lane * 10 + row) * 8 + side);
}

function centre(mesh: Mesh, lane: number, row: number) {
  return point(mesh, lane, row, 0).lerp(point(mesh, lane, row, 4), 0.5);
}

const width = (mesh: Mesh, lane: number, row: number) => point(mesh, lane, row, 0).distanceTo(point(mesh, lane, row, 4));
const broken = (mesh: Mesh) => [0, 1, 2].map(lane => centre(mesh, lane, 4).distanceTo(centre(mesh, lane, 5)) > 0.002);
const vertices = (mesh: Mesh) => mesh.geometry.getAttribute('position').array.slice();

function fixture(tear: LimbTear = 'snap', physics?: Pick<Ctx['physics'], 'raycastInto'>) {
  const time = { elapsed: 1 };
  const scene = new Scene();
  const render = { scene, camera: { position: new Vector3(0, 0, 1) }, dynamicResolution: { starved: false }, qualityLevel: 2 };
  const film = new PartingFilm({ time, render, physics } as unknown as Ctx);
  const pair = (bone = B.foreArmL) => {
    const a = new Bone(), b = new Bone();
    scene.add(a, b);
    const fit = limbFitFor('trooper', rig, bone);
    const body = buildLimbStump('elbow', tear, 'body', fit);
    const limb = buildLimbStump('elbow', tear, 'limb', fit);
    placeLimbStump(body, rig, bone, 'body');
    placeLimbStump(limb, rig, bone, 'limb');
    body.position.setScalar(0);
    a.add(body);
    b.add(limb);
    return { a, b, body, limb, join: () => film.join(a, b, origin, up, 0.05) };
  };
  const buf = new Float32Array(0);
  const draw = (dt = 1 / 60) => {
    time.elapsed += dt;
    // Tissue has no dependency on liquid vertices left in the pour budget.
    film.append(buf, 0, 0, time.elapsed);
    return scene.getObjectByName('stump:separation') as Mesh | undefined;
  };
  return { film, scene, render, pair, draw, ...pair() };
}

describe('fitted tissue in the parting pass', () => {
  it('follows real fibre vertices on both moving ends, narrows under tension and fails in stages', () => {
    const { join, draw, a, b, body, limb } = fixture();
    join();
    expect(draw(0)).toBeUndefined();
    b.position.z = 0.072;
    const mesh = draw()!;
    expect(stumpMaterialInfo(Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material)?.rest).toBe(true);
    const slack = width(mesh, 1, 4);
    expect(broken(mesh)).toEqual([false, false, false]);
    b.position.z = 0.157;
    draw();
    expect(width(mesh, 1, 4)).toBeLessThan(slack * 0.8);
    const before = vertices(mesh);
    draw(0);
    expect(vertices(mesh)).toEqual(before);
    b.position.z = 0.235;
    draw();
    expect(broken(mesh)).toEqual([true, false, false]);
    b.position.z = 0.325;
    draw();
    expect(broken(mesh)).toEqual([true, true, false]);
    b.position.z = 0.53;
    draw();
    expect(broken(mesh)).toEqual([true, true, true]);
    const localA = body.worldToLocal(centre(mesh, 1, 0)), localB = limb.worldToLocal(centre(mesh, 1, 9));
    for (const [m, p] of [[body, localA], [limb, localB]] as const) {
      const pos = m.geometry.getAttribute('position'), tissue = m.geometry.getAttribute('aTis');
      let best = Infinity;
      for (let i = 0; i < pos.count; i++) {
        if (tissue.getX(i) > 0.5) best = Math.min(best, new Vector3().fromBufferAttribute(pos, i).distanceTo(p));
      }
      expect(best).toBeLessThan(1e-6);
    }
    a.rotation.z = 1.15;
    b.rotation.x = -1.8;
    a.position.x = -0.27;
    b.position.z = 0.09;
    draw();
    expect(centre(mesh, 1, 0).distanceTo(body.localToWorld(localA))).toBeLessThan(1e-6);
    expect(centre(mesh, 1, 9).distanceTo(limb.localToWorld(localB))).toBeLessThan(1e-6);
    expect(broken(mesh)).toEqual([true, true, true]);
    expect(vertices(mesh).every(Number.isFinite)).toBe(true);
  });

  it('loads one turning edge while the joint stays centred and ignores common rigid motion', () => {
    const { a, b, join, draw } = fixture();
    join();
    a.rotation.y = b.rotation.y = 0.9;
    a.position.x = b.position.x = 0.05;
    expect(draw()).toBeUndefined();
    b.rotation.y -= 2.4;
    const mesh = draw()!;
    expect(mesh.visible).toBe(true);
    const root = centre(mesh, 2, 9);
    b.position.z += 0.05;
    draw(0);
    expect(centre(mesh, 2, 9).z - root.z).toBeCloseTo(0.05);
    expect(broken(mesh)).toEqual([false, false, false]);
  });

  it('keeps material under a steady load, weakens under repeated pulls, then hangs and swings again', () => {
    const { join, draw, b, a } = fixture();
    join();
    b.position.z = 0.157;
    const mesh = draw()!;
    for (let i = 0; i < 60; i++) draw();
    expect(broken(mesh)).toEqual([false, false, false]);
    for (let i = 0; i < 6; i++) {
      b.position.z = 0.083; draw();
      b.position.z = 0.157; draw();
    }
    expect(broken(mesh)).toEqual([true, false, false]);
    b.position.z = 0.55;
    draw();
    const stretched = centre(mesh, 2, 0).distanceTo(centre(mesh, 2, 4));
    for (let i = 0; i < 120; i++) draw();
    const root = centre(mesh, 2, 0), tip = centre(mesh, 2, 4);
    expect(tip.distanceTo(root)).toBeLessThan(stretched * 0.75);
    expect(tip.y).toBeLessThan(root.y - 0.04);
    a.position.x += 0.04;
    draw();
    expect(centre(mesh, 2, 4).x - tip.x).toBeLessThan(0.02);
    expect(centre(mesh, 2, 0).x - root.x).toBeCloseTo(0.04);
  });

  it('rests on a small ledge, sleeps without more uploads and drops when carried beyond its support', () => {
    const floorY = -0.043;
    const raycastInto = vi.fn((p: Vector3, dir: Vector3, distance: number, mask: number, result: RayHit) => {
      expect(dir.y).toBe(-1);
      expect(mask).toBe(CG.World);
      expect(distance).toBeLessThan(0.3);
      if (p.z > 0.2) return false;
      result.normal.set(0, 1, 0);
      result.point.set(p.x, floorY, p.z);
      return true;
    });
    const { a, b, join, draw } = fixture('pull', { raycastInto });
    join();
    b.position.z = 0.6;
    const mesh = draw()!;
    draw(0);
    expect(raycastInto).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 115; i++) draw();
    expect(centre(mesh, 2, 4).y).toBeGreaterThanOrEqual(floorY - 0.001);
    expect(centre(mesh, 2, 5).y).toBeLessThan(floorY);
    const pos = mesh.geometry.getAttribute('position') as import('three').BufferAttribute;
    const before = pos.version;
    for (let i = 0; i < 25; i++) draw();
    expect(pos.version).toBe(before);
    expect(raycastInto).toHaveBeenCalledTimes(2);
    a.position.z += 0.35;
    for (let i = 0; i < 120; i++) draw();
    expect(pos.version).toBeGreaterThan(before);
    expect(raycastInto).toHaveBeenCalledTimes(3);
    expect(centre(mesh, 2, 4).y).toBeLessThan(floorY - 0.01);
  });

  it('repeats the same failures across render rates and gives a pulled tear more travel than a shredded one', () => {
    for (const hz of [30, 60, 120]) {
      for (const tear of ['pull', 'shred'] as const) {
        const { b, draw, join } = fixture(tear);
        join();
        for (let i = 1; i <= hz / 10; i++) { b.position.z = 1.8 * i / hz; draw(1 / hz); }
        expect(broken(draw(0)!)).toEqual([tear === 'shred', false, false]);
      }
    }
  });

  it('reanchors a fragment in the first tick before either end has moved', () => {
    const { b, join, film, draw } = fixture();
    const piece = { generation: 3, p: new Vector3(-0.03, 0.1, 0.06), q: new Quaternion().setFromAxisAngle(up, 0.83), alive: true, dry: false };
    join();
    film.fragment(b, piece);
    film.forget(b);
    b.removeFromParent();
    expect(draw(0)).toBeUndefined();
    piece.p.x += 0.15;
    const mesh = draw()!;
    expect(mesh.visible).toBe(true);
    expect(centre(mesh, 0, 9).x).toBeGreaterThan(0.09);
  });

  it('keeps the socket through a rotated fragment handoff and releases only its end on recycling', () => {
    const { join, draw, film, a, b } = fixture();
    const piece = { generation: 3, p: new Vector3(-0.03, 0.1, 0.06), q: new Quaternion().setFromAxisAngle(up, 0.83), alive: true, dry: false };
    join();
    b.position.z = 0.11;
    const mesh = draw()!;
    const start = centre(mesh, 0, 9);
    film.fragment(b, piece);
    film.forget(b);
    b.removeFromParent();
    draw();
    expect(centre(mesh, 0, 9).distanceTo(start)).toBeLessThan(1e-6);
    piece.p.x += 0.35;
    draw();
    expect(centre(mesh, 0, 9).x - start.x).toBeCloseTo(0.35);
    piece.generation++;
    piece.p.x += 4;
    draw();
    expect(width(mesh, 0, 9)).toBe(0);
    expect(width(mesh, 0, 0)).toBeGreaterThan(0.01);
    film.forget(a);
    draw();
    expect(mesh.visible).toBe(false);
    film.clear();
    expect(mesh.parent).toBeNull();
  });

  it('never samples gameplay randomness for initialisation, a break, redraw or reuse', () => {
    const { join, draw, film, b } = fixture();
    const random = vi.spyOn(Math, 'random');
    for (let i = 0; i < 2; i++) {
      b.position.setScalar(0);
      join();
      b.position.z = 0.15; draw();
      b.position.z = 0.59; draw(); draw(0);
      film.clear();
    }
    const calls = random.mock.calls.length;
    random.mockRestore();
    expect(calls).toBe(0);
  });

  it('reserves at most one batch of four, gives a new contact a spent slot and retires on loss of detail', () => {
    const { pair, draw, scene, render } = fixture();
    const pairs = Array.from({ length: 6 }, () => pair());
    for (const p of pairs.slice(0, 5)) { p.join(); p.b.position.z = 0.57; }
    const mesh = draw()!;
    expect(mesh.geometry.drawRange.count).toBe(4 * 3 * 2 * 4 * 8 * 6);
    const p = pairs[5]!;
    p.join();
    p.b.position.x = 0.111;
    draw();
    expect(scene.children.filter(c => c.name === mesh.name)).toEqual([mesh]);
    expect([0, 3, 6, 9].some(slot => centre(mesh, slot, 9).x > 0.06)).toBe(true);
    render.dynamicResolution.starved = true;
    draw();
    expect(mesh.visible).toBe(false);
    render.dynamicResolution.starved = false;
    draw();
    expect(mesh.visible).toBe(false);
  });

  it('rejects unmoved, mismatched, distant, hidden, teleported, reduced and disabled contacts', () => {
    for (const mode of ['closed', 'mismatch', 'far', 'hidden', 'jump', 'reduced', 'off']) {
      const { join, draw, b, render, limb } = fixture();
      if (mode === 'mismatch') limb.userData.limbStumpOf = B.foreArmR;
      if (mode === 'far') render.camera.position.z = 7;
      if (mode === 'hidden') b.visible = false;
      if (mode === 'reduced') render.qualityLevel = 0;
      if (mode === 'off') Gore4.parting = false;
      join();
      if (mode !== 'closed') b.position.z = mode === 'jump' ? 2 : 0.12;
      expect(draw(), mode).toBeUndefined();
      expect(draw(0.6), mode).toBeUndefined();
    }
  });
});
