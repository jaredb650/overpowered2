/**
 * An execution's torn-off arm (enemies/outpost/executions, stage C3): `sever` hands back the loose piece (`SeverResult.limb`),
 * and `holdPart` holds it by its bone at a point every frame, then lets it go at a speed. On real Rapier.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { humanoidRig, HumanoidBone as B } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();

function step(): void {
  ctx.time.tick(1 / 60);
  physics.step(ctx.time.dt);
  gore.update();
}

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5, 0), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
});
beforeEach(() => gore.clear());
afterAll(() => gore.clear());

describe('a torn-off arm in the hand', () => {
  it('sever names the piece it made; held, it stays at the hand; let go, it flies at the hand\'s speed', () => {
    const char = new TestDummy(humanoidRig('human'));
    scene.add(char.root);
    char.root.updateMatrixWorld(true);
    const at = v(0, 0, 0).setFromMatrixPosition(char.bones[B.upperArmR]!.matrixWorld);
    const res = gore.sever(char, 'armR', { amount: 0, type: 'melee', point: at, dir: v(-1, 0, 0), force: 30, source: 'execute_arm' });
    expect(res?.limb).toBeDefined();
    const limb = res!.limb!;
    expect(limb.region).toBe('armR');
    // Held by the shoulder end, it follows a hand moving up and across at 2 m/s, at most a frame behind.
    const hand = v(0.5, 1.4, 0.3);
    const where = v(0, 0, 0);
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      hand.x -= 2 / 60;
      expect(gore.holdPart(limb, hand)).toBe(true);
      step();
      gore.centerOf(limb, where);
      if (i > 5) worst = Math.max(worst, where.distanceTo(hand));
    }
    // `centerOf` is the piece's root part (the upper arm, the bone it is held by): within a frame's travel of the hand.
    expect(worst).toBeLessThan(0.08);
    // Let go with the hand's speed: it carries on that way and falls.
    expect(gore.holdPart(limb, null, v(-2, 0, 0))).toBe(true);
    const from = where.clone();
    for (let i = 0; i < 10; i++) step();
    gore.centerOf(limb, where);
    expect(where.x).toBeLessThan(from.x - 0.15);
    expect(where.y).toBeLessThan(from.y);
  });
});

describe('a head held still and then thrown', () => {
  it('is never put to sleep in the hand: it flies when it is let go, however long it was held', () => {
    const char = new TestDummy(humanoidRig('human'));
    scene.add(char.root);
    char.root.updateMatrixWorld(true);
    const at = char.bones[B.neck]!.getWorldPosition(new THREE.Vector3());
    const limb = gore.sever(char, 'head', { amount: 0, type: 'melee', point: at, dir: v(0, 1, 0), force: 10, source: 'execute_headRip' })!.limb!;
    const hand = v(0.3, 1.5, 0.4);
    for (let i = 0; i < 150; i++) {
      expect(gore.holdPart(limb, hand)).toBe(true);
      step();
    }
    expect(gore.holdPart(limb, null, v(3, 1, 0))).toBe(true);
    const where = v(0, 0, 0);
    for (let i = 0; i < 45; i++) step();
    expect(gore.centerOf(limb, where)).toBe(true);
    expect(where.x).toBeGreaterThan(0.9);
    expect(where.y).toBeLessThan(1.2);
  });
});

describe('backhand neck chop', () => {
  it('rolls the crown against the throw and carries a second jet on the cut', () => {
    const char = new TestDummy(humanoidRig('human'));
    scene.add(char.root);
    char.root.rotation.y = 1.8;
    char.root.updateMatrixWorld(true);
    const across = v(1, 0, 0).applyQuaternion(char.root.quaternion);
    const at = char.bones[B.neck]!.getWorldPosition(new THREE.Vector3());
    const cut = gore.sever(char, 'head', { amount: 0, type: 'melee', point: at, dir: across, force: 30, source: 'execute_backhand' });
    const limb = cut!.limb!;
    const { piece } = limb.handle as { piece: { bones: THREE.Object3D[] } };
    const up = () => piece.bones[B.head]!.getWorldPosition(new THREE.Vector3())
      .sub(piece.bones[B.neck]!.getWorldPosition(new THREE.Vector3())).normalize();
    const velocity = v(7.2, 1.7, -3.9).applyQuaternion(char.root.quaternion);
    expect(gore.holdPart(limb, null, velocity)).toBe(true);
    expect(gore.spurts.pumping).toBe(2);
    for (let i = 0; i < 4; i++) step();
    expect(up().dot(across)).toBeLessThan(-0.7);
    for (let i = 0; i < 4; i++) step();
    expect(up().y).toBeLessThan(-0.7);
    for (let i = 0; i < 4; i++) step();
    expect(up().dot(across)).toBeGreaterThan(0.7);
    gore.spurts.stopOn(piece.bones[B.neck]!);
    expect(gore.spurts.pumping).toBe(1);
  });
});

describe('a man in a heap laid out straight (`stretchOut`)', () => {
  it('ends flat along the way asked for, arms at his sides and legs behind him, from any start', () => {
    for (const start of [0, 1.5, 3.1]) {
      gore.clear();
      const char = new TestDummy(humanoidRig('human'));
      scene.add(char.root);
      char.root.rotation.set(0.4, start, 0.7);
      char.root.updateMatrixWorld(true);
      gore.ragdoll(char, { limp: true });
      for (let i = 0; i < 50; i++) step();
      // Face down, his crown the way of -Z: up is -Z, front is down.
      const flat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(v(-1, 0, 0), v(0, 0, -1), v(0, -1, 0)));
      const hips = v(3, 0.16, 2);
      for (let i = 0; i < 20; i++) {
        expect(gore.stretchOut(char, hips, flat, flat, 1 / (20 - i))).toBe(true);
        step();
      }
      const at = (b: number) => v(0, 0, 0).setFromMatrixPosition(char.bones[b]!.matrixWorld);
      expect(at(B.head).z).toBeLessThan(at(B.hips).z - 0.45);
      expect(at(B.shinL).z).toBeGreaterThan(at(B.hips).z + 0.3);
      expect(at(B.shinR).z).toBeGreaterThan(at(B.hips).z + 0.3);
      // His left is at -X with his face to the floor; neither arm lies over the other side.
      expect(at(B.foreArmL).x).toBeLessThan(at(B.chest).x - 0.1);
      expect(at(B.foreArmR).x).toBeGreaterThan(at(B.chest).x + 0.1);
      for (const b of [B.head, B.chest, B.shinL, B.foreArmR]) expect(at(b).y).toBeLessThan(0.4);
    }
  });
});
