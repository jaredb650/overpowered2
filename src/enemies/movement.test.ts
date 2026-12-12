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
});
