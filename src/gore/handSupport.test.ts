import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { postureShape } from '../characters/animation/postures';
import { HumanoidBone as H } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import type { Rag } from './rag';
import { TestDummy } from './testDummy';

const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(vec(0, -0.5, 0), vec(400, 0.5, 400), null, 'concrete');
});

interface Take {
  height?: number;
  off?: boolean;
  scripted?: boolean;
  remove?: boolean;
  interrupt?: boolean;
  takeover?: boolean;
  ledgeEnd?: number;
  speed?: number;
  led?: boolean;
  side?: 1 | -1;
  weak?: boolean;
  hz?: number;
}

// Separate stations so each collider can be left in place while the scene is reused.
let offset = 0;
function take({ height = 1.08, off, scripted, remove, interrupt, takeover, ledgeEnd = 1.15, speed = 1.65, led = true, side = 1, weak, hz = 60 }: Take = {}) {
  const dt = 1 / hz;
  const box = physics.addStaticBox(vec(offset + side * 0.68, height / 2, ledgeEnd - 0.7), vec(0.25, height / 2, 0.7), null, 'concrete');
  physics.flushQueries();
  const def = archetypeById('trooper');
  const c = new TestDummy(rigFor(def));
  scene.add(c.root);
  c.root.position.set(offset, 0, 0);
  const anim = new HumanoidAnimator(c.bones, c.rig, def, c.root, c.severed, () => false);
  (c as { anim: unknown }).anim = anim;
  const pos = vec(offset, 0, 0);
  const forward = vec(0, 0, 1);
  const input = { speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true };
  for (let i = 0; i < 30; i++) {
    anim.setLocomotion(input);
    anim.update(dt, 0);
  }
  c.root.updateMatrixWorld(true);
  if (scripted) anim.scriptPosture(postureShape('bound'));
  anim.stumble(forward, 0.5, H.chest);
  const prior = Gore4.balance;
  Gore4.balance = !off;
  try {
    expect(gore.knockdown(c, {
      velocity: vec(0, 0, speed), stumble: { seconds: 2.5, budget: 0.85, led },
      strength: weak ? { legL: 1, legR: 1, armL: 0, armR: 1, trunk: 1, neck: 1 } : undefined,
    })).toBe(true);
    const owned = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned;
    const rag = owned.get(c)!.rag;
    const drive = rag.muscle!.collapse!;
    const arm = rag.partFor(side > 0 ? H.foreArmL : H.foreArmR);
    const before = vec().copy(arm.body.invPrincipalInertia());
    const knuckle = vec(), first = vec();
    const hand = c.bones[side > 0 ? H.handL : H.handR]!;
    const hips = c.bones[H.hips]!;
    let acted = false, reached = false, lost = false, maxLoad = 0, impulse = 0, minGap = Infinity, low = Infinity;
    let hold = 0, jointGap = 0, maxGap = 0, slip = 0;
    for (let i = 0; i < hz * 2 && gore.downed(c); i++) {
      if (!acted && drive.handSupport?.phase === 'hold' && drive.handSupport.load > 0.25) {
        acted = true;
        if (takeover) anim.scriptPosture(postureShape('bound'));
        if (remove) physics.world.removeCollider(box, true);
        if (interrupt) {
          const point = c.bones[H.chest]!.getWorldPosition(vec());
          gore.knockdown(c, { impulses: [{ bone: H.chest, point, impulse: vec(-110, 0, 0) }], cost: 0.95 });
        }
      }
      ctx.time.tick(dt);
      if (led) {
        speed *= Math.exp(-2.6 * dt);
        pos.z += speed * dt;
        input.speed = speed;
        anim.setLocomotion(input);
        gore.steer(c, pos, 0, i * dt < 0.7);
        gore.prePhysics(dt);
      }
      physics.step(dt);
      gore.update();
      c.root.updateMatrixWorld(true);
      const plant = drive.handSupport;
      expect(anim.balancePlant).toBeNull();
      if (gore.downed(c)) {
        expect(owned.get(c)?.rag).toBe(rag);
        jointGap = Math.max(jointGap, rag.jointGap());
        if (!gore.downed(c)?.standing) lost = true;
      }
      const hit = c.rig.bones[side > 0 ? H.handL : H.handR]!.hit!;
      // Distal hit radius under the rendered hand, independent of the Rapier contact report.
      knuckle.set(...hit.to).applyMatrix4(hand.matrixWorld);
      knuckle.y -= hit.radius;
      const hip = hips.getWorldPosition(vec()).y;
      if (i * dt < 0.5) low = Math.min(low, hip);
      if (plant?.blend) reached = true;
      if (plant?.phase !== 'hold') continue;
      expect(vec().copy(arm.body.invPrincipalInertia()).distanceTo(before)).toBeLessThan(1e-4);
      if (!hold) first.copy(knuckle);
      slip = Math.max(slip, Math.hypot(knuckle.x - first.x, knuckle.z - first.z));
      hold += dt;
      impulse += plant.impulse;
      maxLoad = Math.max(maxLoad, plant.load);
      maxGap = Math.max(maxGap, Math.abs(knuckle.y - height));
      minGap = Math.min(minGap, Math.abs(knuckle.y - height));
    }
    const out = { reached, hold, maxGap, slip, maxLoad, minGap, low, impulse, jointGap, lost, loss: drive.handSupport?.loss, back: gore.handedBack(c) };
    if (process.env.LOG) console.log(JSON.stringify(out));
    return out;
  } finally {
    offset += 5;
    Gore4.balance = prior;
    gore.clear();
    scene.remove(c.root);
  }
}

describe('a living character braces on a ledge', () => {
  it.each([30, 60, 120])('loads the near arm and recovers at %i Hz', hz => {
    const r = take({ hz });
    expect(r.impulse).toBeGreaterThan(2);
    expect(r.maxGap).toBeLessThan(0.03);
    expect(r.jointGap).toBeLessThan(0.025);
    expect(r.hold).toBeGreaterThan(0.16);
    expect(r.hold).toBeLessThan(0.26);
    expect(r.maxLoad).toBeGreaterThan(0.9);
    expect(r.loss).toBeNull();
    expect(r.lost).toBe(false);
    expect(r.back).toBe('stand');
  });

  it('follows either side and the ordinary unled stumble', () => {
    for (const options of [{ side: -1 as const }, { led: false }, { height: 0.94 }, { height: 1.19 }]) {
      const r = take(options);
      expect(r.impulse).toBeGreaterThan(2);
      expect(r.maxGap).toBeLessThan(0.035);
      expect(r.maxLoad).toBeGreaterThan(0.9);
      expect(r.back).toBe('stand');
    }
  });

  it('the hips yield further than a stagger against the same collider with the feature off', () => {
    const baseline = take({ off: true });
    const plant = take();
    expect(baseline.reached).toBe(false);
    expect(plant.low).toBeLessThan(baseline.low - 0.02);
    expect(plant.slip).toBeGreaterThan(0.005);
    expect(plant.slip).toBeLessThan(0.12);
  });

  it('the supporting hand slides off the end of a short ledge', () => {
    const r = take({ ledgeEnd: 0.35 });
    expect(r.maxLoad).toBeGreaterThan(0.5);
    expect(r.loss).toBe('edge');
    expect(r.hold).toBeLessThan(0.20);
  });

  it('a vanishing support ends the hold on the next sample', () => {
    const r = take({ remove: true });
    expect(r.loss).toBe('edge');
    expect(r.impulse).toBeGreaterThan(0);
    expect(r.hold).toBeLessThan(0.08);
    expect(r.back).toBe('stand');
  });

  it('a second impact interrupts the recovery and the same rag falls', () => {
    const r = take({ interrupt: true });
    expect(r.loss).toBe('impact');
    expect(r.impulse).toBeGreaterThan(0);
    expect(r.hold).toBeLessThan(0.08);
    expect(r.lost).toBe(true);
    expect(r.back).toBeNull();
  });

  it('does not preempt scripted poses, and yields immediately on a takeover', () => {
    expect(take({ scripted: true }).reached).toBe(false);
    expect(take({ takeover: true }).loss).toBe('pose');
  });

  it('rejects an unusable arm, a floor step, a tall wall and a stationary body', () => {
    for (const options of [{ weak: true }, { height: 0.3 }, { height: 2.2 }, { speed: 0 }]) {
      expect(take(options).reached).toBe(false);
    }
  });
});
