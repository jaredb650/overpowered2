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

describe('a limb wound round something, put where it is wanted (`GrappleGoal.put`)', () => {
  it('goes there by its share a frame and stays loose afterwards, the rest of him untouched', () => {
    const char = new TestDummy(humanoidRig('human'));
    scene.add(char.root);
    char.root.rotation.set(-1.5, 0.4, 0);
    char.root.position.set(0, 0.4, 0);
    char.root.updateMatrixWorld(true);
    gore.ragdoll(char, { limp: true });
    for (let i = 0; i < 60; i++) step();
    const at = (b: number) => v(0, 0, 0).setFromMatrixPosition(char.bones[b]!.matrixWorld);
    const root = at(B.upperArmL), head = at(B.head), long = v(0, 0, 0).fromArray(char.rig.bones[B.foreArmL]!.offset), n = long.length();
    // The arm straight up from where the shoulder is.
    const turn = new THREE.Quaternion().setFromUnitVectors(long.normalize(), v(0, 1, 0));
    for (let i = 0; i < 12; i++) {
      gore.grapple(char, [
        { bone: B.upperArmL, at: root, turn, rate: 0, max: 0, hold: 0, put: 1 / (12 - i) },
        { bone: B.foreArmL, at: root.clone().setY(root.y + n), turn, rate: 0, max: 0, hold: 0, put: 1 / (12 - i) },
      ], 1 / 60);
      step();
    }
    expect(at(B.foreArmL).y).toBeGreaterThan(root.y + 0.7 * n);
    expect(at(B.head).distanceTo(head)).toBeLessThan(0.2);
    for (let i = 0; i < 90; i++) step();
    expect(at(B.foreArmL).y).toBeLessThan(root.y + 0.5 * n);
  });
});
