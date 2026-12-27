import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeRecovery } from '../characters/bodyCollision';
import { constrainPose } from '../characters/animation/poseCollision';
import { HumanoidBone as B, droneRig, humanoidRig } from '../characters/rig';
import { TestDummy } from '../gore/testDummy';
import { Physics } from '../physics/Physics';
import { CEIL, LV } from '../world/map/office/plan';
import { Enemy } from './Enemy';
import { ENEMIES } from './data';
import { hover, wallCling } from './roles';
import { Spawner } from './spawner';
import type { EnemyManager } from './EnemyManager';
import { leapTo, moveToPose, reachableStep, updateMovement } from './movement';
import type { AiWorld } from './aiWorld';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let physics: Physics;
let w: AiWorld;
beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5), v(10, 0.5, 10), null, 'concrete');
  const slab = (LV.f2 - CEIL.g) / 2;
  physics.addStaticBox(v(0, CEIL.g + slab), v(10, slab, 10), null, 'concrete');
  physics.addStaticBox(v(1, 2), v(0.04, 2, 5), null, 'concrete');
  physics.flushQueries();
  // Coarse nav sees both storeys, but misses the thin partition.
  const nav = { groundHeight: (_x: number, y: number) => y + 0.5 >= LV.f2 ? LV.f2 : 0 };
  w = { now: 1, ctx: { physics, world: { nav }, fx: { spawnIn() {} }, audio: { play() {} } }, player: { position: v(5), eye: v(5, 1.6) }, enemies: {} } as unknown as AiWorld;
});
afterAll(() => physics.world.free());

function npc(): Enemy {
  const e = new Enemy();
  e.def = ENEMIES.trooper;
  e.char = new TestDummy(humanoidRig('human'));
  e.stagger = 1;
  e.dummy = true;
  return e;
}

describe('animation and movement inside a building', () => {
  it('slides a hard shove along a thin wall even when it would cross the entire wall in one frame', () => {
    const e = npc();
    e.push.set(80, 0, 10);
    updateMovement(e, w, 0.05, [e]);
    expect(e.position.x).toBeGreaterThan(0.55);
    expect(e.position.x).toBeLessThan(0.66);
    expect(e.position.z).toBeGreaterThan(0.25);
    expect(reachableStep(e, w, v(1.6))).toBe(false);
  });

  it('stops under the Office ceiling and cancels the leap target beyond the partition', () => {
    const e = npc();
    leapTo(e, v(4, LV.f2), 0.85);
    for (let i = 0; i < 100; i++) {
      updateMovement(e, w, 1 / 60, [e]);
      expect(e.position.y + e.char.rig.height).toBeLessThanOrEqual(CEIL.g + 0.001);
      expect(e.position.x).toBeLessThan(0.66);
    }
    expect(e.airborne).toBe(false);
    expect(e.position.y).toBeCloseTo(0, 3);
  });

  it('starts indoor drop entrances under the local ceiling and lands on the chosen floor', () => {
    const e = npc();
    const spawner = new Spawner(w, w.enemies as EnemyManager);
    spawner.enter(e, { position: v(), kind: 'ground', zone: 'lobby' });
    expect(e.position.y).toBeGreaterThan(0);
    expect(e.position.y + e.char.rig.height).toBeLessThan(CEIL.g);
    for (let i = 0; e.airborne && i < 100; i++) updateMovement(e, w, 1 / 60, [e]);
    expect(e.airborne).toBe(false);
    expect(e.position.y).toBeCloseTo(0, 3);
  });

  it('does not snap a leaper or a scripted pose through a blocked path', () => {
    const e = npc();
    e.stage = 1;
    e.airborne = true;
    e.scratchPoint.set(0, LV.f2, 0);
    wallCling().frame!(e, w, 1 / 60);
    expect(e.pinned).toBe(false);
    expect(e.stage).toBe(0);
    expect(e.position.y).toBe(0);
    moveToPose(e, w, v(3));
    expect(e.position.x).toBeGreaterThan(0.55);
    expect(e.position.x).toBeLessThan(0.66);
  });

  it('keeps a climbing flyer under the ceiling even with a large upward impulse', () => {
    const e = npc();
    e.def = ENEMIES.drone;
    e.char = new TestDummy(droneRig('drone'));
    e.position.set(-3, 2, 0);
    e.push.set(0, 90, 0);
    const flight = hover(17);
    flight.enter!(e, w);
    flight.frame!(e, w, 0.05);
    expect(e.position.y).toBeGreaterThan(3);
    expect(e.position.y + e.def.radius).toBeLessThan(CEIL.g);
  });

  it('waits to stand until there is room under a low obstruction', () => {
    const obstruction = physics.addStaticBox(v(-4, 1.25), v(2, 0.1, 2), null, 'concrete');
    physics.flushQueries();
    const root = v(-4);
    expect(placeRecovery(physics, v(-4, 0.3), 1.85, root)).toBe(false);
    physics.world.removeCollider(obstruction, false);
    physics.flushQueries();
    expect(placeRecovery(physics, v(-4, 0.3), 1.85, root)).toBe(true);
  });

  it('rejects a clear stand position beyond the wall and a stale floor from upstairs', () => {
    const root = v(1.5, LV.f2);
    expect(placeRecovery(physics, v(0.8, 0.3), 1.85, root)).toBe(true);
    expect(root.y).toBeCloseTo(0);
    expect(root.x).toBeLessThan(0.66);
    expect(physics.overlapCapsule(root.clone().add(v(0, 0.92)), 0.3, 0.58)).toBe(false);
  });

  it('bends an extended arm on the near side of the wall while preserving bone lengths', () => {
    const { char } = npc();
    char.root.position.x = 0.54;
    char.bones[B.upperArmL]!.rotation.z = 1.2;
    const hand = char.bones[B.handL]!;
    expect(hand.getWorldPosition(v()).x).toBeGreaterThan(1);
    constrainPose(physics, char, false);
    const wrist = hand.getWorldPosition(v());
    expect(wrist.x).toBeLessThan(0.92);
    expect(wrist.distanceTo(char.bones[B.foreArmL]!.getWorldPosition(v()))).toBeCloseTo(hand.position.length(), 5);
  });

  it('keeps the legs of a man lying with his feet at a wall on the floor, whichever way they swing', () => {
    const { char } = npc();
    Object.assign(char.anim, { prone: true });
    const joints = [B.shinL, B.footL, B.shinR, B.footR];
    const hips = char.bones[B.hips]!;
    // On his belly, head away from the wall, legs straight at it.
    char.root.position.x = 0.2;
    char.root.rotation.y = -Math.PI / 2;
    hips.position.set(0, 0.16, -0.35);
    hips.rotation.x = 1.42;
    let was: THREE.Vector3[] | null = null;
    for (let i = 0; i < 120; i++) {
      for (const thigh of [B.thighL, B.thighR]) {
        char.bones[thigh]!.rotation.set(0.12, 0, 0.5 * Math.sin(i / 19));
        char.bones[thigh + 1]!.quaternion.identity();
      }
      hips.position.z = -0.35;
      char.root.updateMatrixWorld(true);
      constrainPose(physics, char, true, 1 / 60);
      const now = joints.map(j => char.bones[j]!.getWorldPosition(v()));
      for (const p of now) expect(p.y).toBeGreaterThan(-0.01);
      if (was && i > 60) now.forEach((p, k) => expect(p.distanceTo(was![k]!)).toBeLessThan(0.2));
      was = now;
    }
  });

  it('has a man on the floor haul himself round, slower the worse he is hurt, and still come round to a player behind him', () => {
    const seconds = (health: number, floored: boolean) => {
      const e = npc();
      e.face = 'player';
      e.maim.legs = 0;
      e.maxHealth = 100;
      e.health = health;
      e.yaw = Math.PI;
      e.position.set(-5, 0, -5);
      const world = { ...w, player: { position: v(-5, 0, 0), eye: v(-5, 1.6) }, enemies: { outpost: { blocksRoomEntry: () => false, wounds: { bodyOf: () => ({ floored }) } } } } as unknown as AiWorld;
      let t = 0;
      // Round far enough for his arms to do the rest.
      while (Math.abs(Math.atan2(Math.sin(e.yaw), Math.cos(e.yaw))) > 1.2 && t < 10) {
        const was = e.yaw;
        updateMovement(e, world, 1 / 60, [e]);
        if (floored) expect(Math.abs(Math.atan2(Math.sin(e.yaw - was), Math.cos(e.yaw - was))) * 60).toBeLessThan(2.3);
        t += 1 / 60;
      }
      return t;
    };
    const fit = seconds(100, true), bad = seconds(25, true), before = seconds(25, false);
    expect(before).toBeLessThan(fit);
    expect(fit).toBeLessThan(bad - 0.2);
    expect(bad).toBeLessThan(2.5);
  });

  it('has the slowest crawler still turn to where he is dragging himself', () => {
    // On one arm with a broken back, and with no arm left to haul with.
    for (const [haul, arms, most] of [[0.45, 1, 14], [0.19, 0, 14]] as const) {
      const e = npc();
      e.stagger = 0;
      e.dummy = false;
      e.face = 'move';
      e.mode = 'point';
      e.maim.legs = 0;
      e.maim.arms = arms;
      e.maxHealth = 100;
      e.health = 5;
      e.yaw = Math.PI - 0.05;
      e.position.set(-5, 0, -8);
      e.moveTarget.set(-5, 0, 9);
      e.pace = (1.15 * haul) / (e.def.speed * e.speedMul);
      const world = { ...w, director: { spendRay: () => false }, enemies: { outpost: { blocksRoomEntry: () => false, wounds: { bodyOf: () => ({ floored: true }) } } } } as unknown as AiWorld;
      let t = 0;
      for (; Math.abs(e.yaw) > 0.4 && t < 40; t += 1 / 60) updateMovement(e, world, 1 / 60, [e]);
      expect(t, `${arms} arms`).toBeLessThan(most);
      expect(t).toBeGreaterThan(3);
    }
  });
});
