import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import type { CorpsePlate, Ctx, DamageInfo, WoundHit } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { registerImpactPlate } from './surface';
import { TestDummy } from './testDummy';

let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

beforeAll(async () => {
  ctx = makeCtx({
    physics: await Physics.create(),
    render: { scene, decals: { add() {}, splat() {}, clear() {}, addArmourMark() {} } } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
});
afterEach(() => { gore.clear(); scene.clear(); });

function target(through = 16) {
  const c = new TestDummy(humanoidRig('human'));
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  c.mesh.skeleton.calculateInverses();
  const wounds: WoundHit[] = [];
  c.wound = h => wounds.push({ ...h, point: h.point.clone() });
  function fit(part: number, z: number) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.26, 0.04), new THREE.MeshBasicMaterial());
    c.bones[B.chest]!.add(mesh);
    mesh.position.set(0, 0.10, z);
    registerImpactPlate(mesh, part);
    return { part, bone: B.chest, helmet: false, mesh, hp: 25, pierce: vi.fn(),
      hit: vi.fn(() => ({ through, broken: false })) } satisfies CorpsePlate;
  }
  const front = fit(0, 0.25), back = fit(1, -0.25);
  gore.attachPlates(c, [front, back]);
  c.root.updateMatrixWorld(true);
  const dir = v(0.085, 0, -1).normalize();
  const eye = v(0, 1.35, 0).addScaledVector(dir, -2);
  const hit = gore.raycastCharacter(c, eye, dir, 4, true)!;
  expect(hit.surface?.part).toBe(0);
  const damage: DamageInfo = { source: 'smg', amount: 20, type: 'bullet', load: 'ap', force: 6,
    dir, point: hit.point.clone(), region: hit.region, bone: hit.bone, surface: hit.surface, throughBody: true };
  return { c, wounds, front, back, damage, eye, dir };
}

describe('one line through fitted armour', () => {
  it('anchors both wounds to skin and cuts the far plate once without charging a second hit', () => {
    const { c, wounds, front, back, damage, dir } = target();
    const impact = damage.point.clone();
    gore.wound(c, damage, 0.24);
    expect(wounds).toHaveLength(2);
    expect(wounds[0]!.point.z).toBeLessThan(impact.z - 0.04);
    expect(wounds[1]!.point.z).toBeLessThan(0);
    expect(wounds[0]!.boreDepth).toBeCloseTo(wounds[1]!.point.distanceTo(wounds[0]!.point));
    expect(wounds.map(h => h.surface?.part)).toEqual([-1, -1]);
    expect(damage.surface?.part).toBe(0);
    expect(damage.point).toEqual(impact);
    expect(front.pierce).not.toHaveBeenCalled();
    expect(back.pierce).toHaveBeenCalledOnce();
    expect(back.hit).not.toHaveBeenCalled();
    for (const point of [wounds[0]!.point, wounds[1]!.point, back.pierce.mock.calls[0]![0] as THREE.Vector3]) {
      expect(point.clone().sub(impact).cross(dir).length()).toBeLessThan(0.00001);
    }
  });

  it('subtracts the stand-off from the range before looking for an exit', () => {
    const { c, wounds, damage, back } = target();
    damage.trackLimit = 0.01;
    gore.wound(c, damage, 0.24);
    expect(wounds).toHaveLength(0);
    damage.trackLimit = 0.28;
    gore.wound(c, damage, 0.24);
    expect(wounds).toHaveLength(1);
    expect(wounds[0]!.boreDepth).toBeLessThan(0.24);
    expect(back.pierce).not.toHaveBeenCalled();
  });

  it('keeps a guest exit with the moving wearer until a single confirmation', () => {
    const { c, front, back, damage } = target();
    damage.claim = 123;
    gore.wound(c, damage, 0.24, { holdOpen: true });
    expect(back.pierce).not.toHaveBeenCalled();
    c.root.position.x = 5;
    c.root.updateMatrixWorld(true);
    gore.openTold(123);
    gore.openTold(123);
    expect(front.pierce).not.toHaveBeenCalled();
    expect(back.pierce).toHaveBeenCalledOnce();
  });

  it.each([0, 16])('traces a corpse shot only for transferred damage (%i)', amount => {
    const { c, front, back, damage, eye, dir, wounds } = target(amount);
    gore.ragdoll(c);
    const hit = gore.raycastCorpses(eye, dir, 4, true)!;
    gore.damageCorpse(hit, damage);
    expect(front.hit).toHaveBeenCalledOnce();
    expect(wounds.map(h => h.surface?.part)).toEqual(amount ? [-1, -1] : []);
    expect(back.pierce).toHaveBeenCalledTimes(amount ? 1 : 0);
    expect(hit.surface?.part).toBe(0);
  });
});
