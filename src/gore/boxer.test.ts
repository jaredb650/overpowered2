/**
 * The boxer's curl (gore overhaul 2, stage 3b; gore/fire.ts `curlPlan`, `doseOf`, `drawUpBoxer`) and the burning man's
 * posture (characters/animation/postures.ts `burning`): the targets, the heat-to-speed rule, the cap of 8.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { humanoidRig, HumanoidBone as H } from '../characters/rig';
import { Postures } from '../characters/animation/postures';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { POSTURES } from '../net/world/snapshot';
import { createGoreSystem, type Gore } from './index';
import { curlPlan, doseOf, FireTuning } from './fire';
import { TestDummy } from './testDummy';

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();

function spawn(x = 0, z = 0, rig = humanoidRig('test')): TestDummy {
  const c = new TestDummy(rig);
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

/** `feed`: bodies kept alight by their owner, with what they burn with and the fire rules' share cooked, as EnemyManager does. */
const run = (seconds: number, feed: [TestDummy, number, 'fire' | 'napalm'][] = []) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    ctx.time.tick(1 / 60);
    for (const [c, cooked, kind] of feed) gore.alight(c, false, kind, cooked);
    physics.step(ctx.time.dt);
    gore.update();
  }
};

/** The fire entry's own numbers, for the checks. */
const entry = (c: TestDummy) => (gore.fire as unknown as { by: Map<unknown, { curl: number; curlAmount: number; curlSeconds: number; curlAt: number }> }).by.get(c)!;
const at = (c: TestDummy, bone: number) => c.bones[bone]!.getWorldPosition(new THREE.Vector3());
/** The bend at a joint, from where its three bones are: 0 straight. */
const bend = (c: TestDummy, a: number, b: number, d: number) => Math.PI - at(c, a).sub(at(c, b)).angleTo(at(c, d).sub(at(c, b)));

beforeAll(async () => {
  physics = await Physics.create();
  const fx = new Proxy({}, { get: (_, name) => (name === 'attachEmitter' ? () => ({ stop() {}, alive: true }) : () => {}) }) as Ctx['fx'];
  ctx = makeCtx({
    physics, fx,
    render: {
      scene, camera: new THREE.PerspectiveCamera(), lights: { flash() {} },
      decals: { add() {}, splat() {}, clear() {} },
    } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

beforeEach(() => {
  gore.clear();
  DevFlags.fire = true;
  DevFlags.boxer = true;
});

afterEach(() => {
  DevFlags.boxer = true;
});

describe('the heat sets the curl', () => {
  it('a fierce burn curls all the way and fast, a short one a little and slowly', () => {
    const b = FireTuning.boxer;
    expect(curlPlan(1).amount).toBeCloseTo(FireTuning.curl);
    expect(curlPlan(1).seconds).toBeCloseTo(b.fastest);
    expect(curlPlan(0).amount).toBeCloseTo(FireTuning.curl * b.least);
    expect(curlPlan(0).seconds).toBeCloseTo(b.slowest);
    let last = curlPlan(0);
    for (let d = 0.1; d <= 1.001; d += 0.1) {
      const p = curlPlan(d);
      expect(p.amount).toBeGreaterThan(last.amount);
      expect(p.seconds).toBeLessThan(last.seconds);
      last = p;
    }
    // Out of range is held to it.
    expect(curlPlan(3)).toEqual(curlPlan(1));
    expect(curlPlan(-1)).toEqual(curlPlan(0));
  });

  it('how cooked he died: the fire rules say, or his seconds alight against their times', () => {
    const b = FireTuning.boxer;
    expect(doseOf(0.8, 0.2, false)).toBe(0.8);
    // Napalm or a flamethrower (sticky) burns through in 1 s, ordinary fire in 2.5.
    expect(doseOf(0, 0.5, true)).toBeCloseTo(0.5 / b.through[0]);
    expect(doseOf(0, 0.5, false)).toBeCloseTo(0.5 / b.through[1]);
    expect(doseOf(0, 9, false)).toBe(1);
    // Killed outright by fire, never alight.
    expect(doseOf(0, 0, false)).toBe(b.unfed);
  });

  it('in the game: a man cooked through by napalm draws up faster and further than one shot after a short ordinary burn', () => {
    const hot = spawn(-2, 0);
    const cool = spawn(2, 0);
    run(0.4, [[hot, 1, 'napalm'], [cool, 0.15, 'fire']]);
    for (const c of [hot, cool]) {
      gore.burnOn(c);
      gore.ragdoll(c);
    }
    expect(entry(hot).curlAmount).toBeCloseTo(curlPlan(1).amount);
    expect(entry(cool).curlAmount).toBeCloseTo(curlPlan(0.16).amount, 1);
    run(1);
    expect(entry(hot).curl).toBeGreaterThan(entry(cool).curl * 2);
    expect(entry(hot).curlSeconds).toBeLessThan(entry(cool).curlSeconds - 2);
  });
});

describe('the boxer\'s pose', () => {
  it('draws the elbows, knees and hips up and the fists to the chin, and holds it frozen', () => {
    const c = spawn();
    c.setBurn(0.9);
    gore.burnOn(c);
    gore.ragdoll(c);
    run(FireTuning.corpseBurn[1] + 1.5);
    // Three of the four big joints near the pose (a limb under the body cannot get there), whatever way it fell.
    const { elbow, knee } = FireTuning.curlPose;
    const drawn = [bend(c, H.upperArmL, H.foreArmL, H.handL) / Math.min(elbow, 2.4), bend(c, H.upperArmR, H.foreArmR, H.handR) / Math.min(elbow, 2.4),
      bend(c, H.thighL, H.shinL, H.footL) / knee, bend(c, H.thighR, H.shinR, H.footR) / knee];
    expect(drawn.filter(share => share > 0.7).length, drawn.map(v => v.toFixed(2)).join(' ')).toBeGreaterThanOrEqual(3);
    // Done: frozen, nothing simulated, and the pose is the one it froze in.
    expect(gore.fire.curling(c)).toBe(false);
    expect(gore.stats().ragdolls).toBe(0);
    const held = at(c, H.handL);
    run(3);
    expect(at(c, H.handL).distanceTo(held)).toBeLessThan(1e-5);
  });

  it('asks each joint for the boxer\'s pose: shoulders forward and in, hips, back, head drawn back, wrists bent', () => {
    const c = spawn();
    gore.burnOn(c);
    gore.ragdoll(c);
    const f = entry(c);
    run(0.3);
    run(f.curlSeconds);
    expect(gore.fire.curling(c)).toBe(true);
    const rag = (gore as unknown as { owned: Map<unknown, { rag: { parts: { bone: number; parent: unknown; muscle: { pose: THREE.Quaternion; drive: number; hingeAxis: THREE.Vector3 } }[] } }> }).owned.get(c)!.rag;
    const b = FireTuning.boxer;
    const pose = FireTuning.curlPose;
    const a = f.curlAmount;
    const rot = (x: number, y: number, z: number) => {
      const v = new THREE.Vector3(x, y, z).multiplyScalar(a);
      const angle = v.length();
      return new THREE.Quaternion().setFromAxisAngle(v.normalize(), angle);
    };
    const want: Record<number, THREE.Quaternion> = {
      [H.upperArmL]: rot(b.shoulder[0], b.shoulder[1], b.shoulder[2]),
      [H.upperArmR]: rot(b.shoulder[0], -b.shoulder[1], -b.shoulder[2]),
      [H.chest]: rot(pose.spine, 0, 0),
      [H.head]: rot(-b.neck, 0, 0),
      [H.thighL]: rot(-pose.hip, 0, b.thighOut),
      [H.thighR]: rot(-pose.hip, 0, -b.thighOut),
      [H.foreArmL]: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.min(pose.elbow * a, 2.4)),
      [H.shinL]: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.min(pose.knee * a, 2.4)),
    };
    let seen = 0;
    for (const part of rag.parts) {
      const q = want[part.bone];
      if (!q || !part.parent) continue;
      seen++;
      expect(part.muscle.pose.angleTo(q), String(part.bone)).toBeLessThan(0.02);
      expect(part.muscle.drive).toBeCloseTo(b.drive);
    }
    expect(seen).toBe(8);
    // The fists bent in at the wrist and the toes pointed: their bones are turned, as they have no bodies.
    const wrist = rot(b.wrist[0], b.wrist[1], b.wrist[2]);
    expect(c.bones[H.handL]!.quaternion.angleTo(wrist)).toBeLessThan(0.35);
  });

  it('is only for flesh: a machine does not draw up', () => {
    const c = spawn(0, 0, humanoidRig('titan'));
    gore.burnOn(c);
    gore.ragdoll(c);
    run(1);
    expect(gore.fire.curling(c)).toBe(false);
    expect(entry(c)?.curl ?? 0).toBe(0);
  });

  it('the nearest 8 curl at once, and no more', () => {
    expect(FireTuning.curls).toBe(8);
    const crowd = Array.from({ length: 12 }, (_, i) => spawn(i * 1.6 - 9, -3 - i));
    for (const c of crowd) {
      c.setBurn(0.85);
      gore.burnOn(c);
      gore.ragdoll(c);
    }
    run(0.5);
    const curling = crowd.filter(c => gore.fire.curling(c));
    expect(curling.length).toBe(8);
    // The nearest (the camera is at the origin): the four furthest are left to lie.
    expect(crowd.slice(8).some(c => gore.fire.curling(c))).toBe(false);
  });

  it('?boxer=0 runs the curl of before (its angles and its 4 are read at load), not the boxer\'s clock', () => {
    DevFlags.boxer = false;
    const c = spawn();
    gore.burnOn(c);
    gore.ragdoll(c);
    run(1);
    expect(entry(c).curlAt).toBe(0);
    expect(gore.fire.curling(c)).toBe(true);
  });
});

describe('the burning man', () => {
  it('hunches, draws his hands in, lets his gun hang, and his posture crosses in co-op', () => {
    const p = new Postures();
    p.set('burning');
    for (let i = 0; i < 120; i++) p.step(1 / 60);
    expect(p.bend).toBeGreaterThan(0.4);
    expect(p.droop).toBeGreaterThan(0.9);
    expect(POSTURES).toContain('burning');
    p.set('stand');
    for (let i = 0; i < 240; i++) p.step(1 / 60);
    expect(p.droop).toBe(0);
  });
});
