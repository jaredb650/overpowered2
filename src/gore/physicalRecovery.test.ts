import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scene, Vector3 } from 'three';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem } from './index';
import type { Rag } from './rag';
import { ReflexTuning } from './reflex';
import { MuscleState, type LimbStrength } from './muscles';
import { TestDummy } from './testDummy';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const def = archetypeById('trooper'),
  rig = rigFor(def);
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  MuscleState.onLift = null;
  vi.restoreAllMocks();
});

async function stage(hz = 60) {
  let seed = 1351;
  vi.spyOn(Math, 'random').mockImplementation(() => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
  const physics = await Physics.create();
  const scene = new Scene();
  const ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  const gore = createGoreSystem(ctx);
  gore.init();
  const floor = physics.addStaticBox(v(0, -0.5, 0), v(12, 0.5, 12), null, 'concrete');
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  (c as { anim: unknown }).anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, b => c['hidden'][b] === 1);
  dispose = () => {
    gore.clear();
    physics.world.free();
  };
  function walk() {
    c.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    c.anim.update(1 / 60, 0);
  }
  for (let i = 0; i < 30; i++) walk();
  c.root.updateMatrixWorld(true);
  function drop(heading = 1, strength?: LimbStrength, hurt = 0.6) {
    physics.flushQueries();
    expect(gore.knockdown(c, { topple: v(0, 0, 2 * heading), lie: 0.35, rise: 1.6, hurt, strength })).toBe(true);
    const rag = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;
    return { rag, reflex: rag.muscle!.reflex! };
  }
  function frame(living = true) {
    ctx.time.tick(1 / hz);
    if (living && !gore.downed(c)) walk();
    physics.step(ctx.time.dt);
    gore.update();
    c.root.updateMatrixWorld(true);
  }
  return { physics, gore, c, floor, drop, frame };
}

function reaction(rag: Rag, bone: number) {
  const world = rag.physics.world;
  const col = rag.contactShape(bone)!;
  let impulse = 0;
  world.contactPairsWith(col, c => {
    if (((c.collisionGroups() >>> 16) & CG.World) === 0 || c.isSensor()) return;
    world.contactPair(col, c, (m, flipped) => {
      const up = m.normal().y * (flipped ? 1 : -1);
      if (up < 0.5) return;
      for (let i = 0; i < m.numContacts(); i++) impulse += up * m.contactImpulse(i);
    });
  });
  return impulse;
}

describe('asymmetric landing', () => {
  it.each([30, 60, 120])('yields separately on a block and the lower floor at %i Hz', async hz => {
    const { physics, drop, frame } = await stage(hz);
    physics.addStaticBox(v(0.43, 0.2, 1), v(0.24, 0.2, 0.29), null, 'concrete');
    const { rag, reflex } = drop();
    const arms = (reflex as unknown as { arms: { side: number; yieldAt: number; ledgeAt: number }[] }).arms;
    const left = arms.find(a => a.side === 1)!,
      right = arms.find(a => a.side === -1)!;
    for (let i = 0; i < hz && reflex.phase === 'fall'; i++) {
      const a = left.yieldAt,
        b = right.yieldAt;
      frame();
      if (a < 0 && left.yieldAt >= 0) expect(reaction(rag, H.handL) + reaction(rag, H.foreArmL)).toBeGreaterThan(0);
      if (b < 0 && right.yieldAt >= 0) expect(reaction(rag, H.handR) + reaction(rag, H.foreArmR)).toBeGreaterThan(0);
    }
    expect(left.ledgeAt).toBeGreaterThanOrEqual(0);
    expect(right.ledgeAt).toBeLessThan(0);
    expect(left.yieldAt).toBeGreaterThanOrEqual(left.ledgeAt);
    expect(right.yieldAt - left.yieldAt).toBeGreaterThan(0.03);
  });
});

describe('pressing off real supports', () => {
  it.each([30, 60, 120])('loses the floor during a push at %i Hz, lands again and gets up on the same rag', async hz => {
    const { physics, gore, c, floor, drop, frame } = await stage(hz);
    physics.addStaticBox(v(0, -1.65, 0), v(12, 0.5, 12), null, 'concrete');
    const { rag, reflex } = drop(1, undefined, 0.1);
    for (let i = 0; i < hz * 4 && !(reflex.phase === 'struggle' && reflex.progress >= 0.3 && reflex.lift.force > 50); i++) frame();
    expect(reflex.phase).toBe('struggle');
    expect(reflex.lift.force).toBeGreaterThan(50);
    expect(reflex.lift.base).toBe(floor);
    const tries = reflex.tries;
    physics.world.removeCollider(floor, true);
    let lifted = 0;
    MuscleState.onLift = () => {
      lifted++;
    };
    for (let i = 0; i < Math.ceil(hz * 0.19); i++) {
      frame();
      expect(rag.active).toBe(true);
      expect(gore.downed(c)).toBeTruthy();
      expect(reflex.ready).toBe(false);
      expect(reflex.lift.force).toBe(0);
    }
    expect(lifted).toBe(0);
    expect(reflex.phase).toBe('fall');
    expect(reflex.startU).toBe(0);
    for (let i = 0; i < hz * 7 && gore.downed(c); i++) frame();
    expect(gore.downed(c)).toBeNull();
    expect(reflex.tries).toBeGreaterThan(tries);
    expect(lifted).toBeGreaterThan(0);
    expect(c.root.position.y).toBeCloseTo(-1.15, 2);
  });

  it('keeps the free hand down longer when the other is occupied', async () => {
    const { c, drop, frame } = await stage();
    const use = vi.spyOn(c.anim, 'poseGetUpAt');
    const busy = vi.spyOn(c.anim, 'rightHandBusy', 'get').mockReturnValue(true);
    const { reflex } = drop(-1, undefined, 0.1);
    for (let f = 0; f < 240 && !reflex.tries; f++) frame();
    expect(busy).toHaveBeenCalled();
    expect(reflex.tries).toBe(1);
    expect(use.mock.calls[0]![3]).toBe(-1);
  });

  it.each([1, -1])('uses the healthy arm as the long post when the arm on side %i is weak', async side => {
    const { gore, c, drop, frame } = await stage();
    const use = vi.spyOn(c.anim, 'poseGetUpAt');
    const { reflex } = drop(-1, { armL: side > 0 ? 0.1 : 1, armR: side < 0 ? 0.1 : 1, trunk: 1, neck: 1, legL: 1, legR: 1 }, 0.1);
    let moment = 0;
    for (let f = 0; f < 360 && gore.downed(c); f++) {
      frame();
      if (reflex.lift.force > 50 && reflex.lift.base) moment = Math.max(moment, -side * reflex.lift.across);
    }
    expect(use.mock.calls[0]![3]).toBe(side);
    expect(moment).toBeGreaterThan(0.005);
    expect(gore.downed(c)).toBeNull();
  });
});

describe('room to rise', () => {
  it.each(['lying', 'gather'] as const)(
    'waits under a low ceiling which arrives during %s and retries after it clears',
    async phase => {
      const { c, gore, drop, frame, physics } = await stage();
      const { rag, reflex } = drop(1, undefined, 0.1);
      for (let i = 0; i < 360 && reflex.phase !== phase; i++) frame();
      expect(reflex.phase).toBe(phase);
      const before = reflex.tries;
      const ceiling = physics.addStaticBox(v(0, 1.24, 0), v(7, 0.12, 7), null, 'concrete');
      physics.flushQueries();
      for (let i = 0; i < 98; i++) {
        frame();
        if (i > 24) {
          expect(reflex.phase).toBe('lying');
          expect(reflex.lift.force).toBe(0);
          expect(reflex.ready).toBe(false);
          expect(reflex.tries).toBe(before);
        }
      }
      expect(rag.active).toBe(true);
      physics.world.removeCollider(ceiling, true);
      frame();
      expect(reflex.phase).toBe('struggle');
      for (let i = 0; i < 420 && gore.downed(c); i++) frame();
      expect(gore.downed(c)).toBeNull();
      expect(reflex.tries).toBeGreaterThan(before);
      expect(c.root.position.y).toBeCloseTo(0, 2);
    },
  );
});

function loseArm({ c, gore }: Awaited<ReturnType<typeof stage>>, side: number) {
  const point = v().setFromMatrixPosition(c.bones[side > 0 ? H.upperArmL : H.upperArmR]!.matrixWorld);
  gore.sever(c, side > 0 ? 'armL' : 'armR', { amount: 25, type: 'slash', point, dir: v(side, 0, 0), force: 0, source: 'test' });
}

describe('recovering with one usable arm', () => {
  const situations = [30, 60, 120].flatMap(hz => [1, -1].flatMap(side => [1, -1].map(heading => ({ hz, side, heading }))));
  it.each(situations)('uses the remaining post on side $side in fall $heading at $hz Hz', async ({ hz, side, heading }) => {
    const scene = await stage(hz);
    const { gore, c, drop, frame } = scene;
    loseArm(scene, -side);
    const use = vi.spyOn(c.anim, 'poseGetUpAt');
    const begin = vi.spyOn(c.anim, 'getUp');
    const { rag, reflex } = drop(heading, undefined, 0.08);
    const palm = side > 0 ? H.handL : H.handR;
    const fore = side > 0 ? H.foreArmL : H.foreArmR;
    let lift = 0,
      force = 0,
      moment = 0,
      peak = 0,
      before = 0;
    MuscleState.onLift = f => {
      peak = Math.max(peak, f);
    };
    for (let i = 0; i < hz * 5 && gore.downed(c); i++) {
      frame();
      if (!rag.active) break;
      if (reflex.phase === 'struggle' || reflex.startU > 0) {
        const pressure = reaction(rag, palm) + reaction(rag, fore) + reaction(rag, side > 0 ? H.upperArmL : H.upperArmR);
        if (pressure > 0.01) force += pressure;
        if (reflex.lift.force > 50) {
          lift++;
          if (!force) before++;
          moment = Math.max(moment, reflex.lift.across * side);
        }
      }
    }
    expect(before).toBe(0);
    expect(reflex.tries).toBeGreaterThan(0);
    expect(use.mock.calls[0]?.[3]).toBe(-side);
    expect(lift).toBeGreaterThan(0);
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(0.528 + 1e-6);
    expect(moment).toBeGreaterThan(0.006);
    expect(force).toBeGreaterThan(0.01);
    expect(begin.mock.calls[0]?.[3]).toBeGreaterThan(0);
    expect(gore.downed(c)).toBeNull();
  });

  it.each(['fracture', 'sever'] as const)(
    'abandons a loaded arm on %s and retries on the same body with the free side',
    async injury => {
      const scene = await stage();
      const { c, gore, drop, frame } = scene;
      const { rag, reflex } = drop(-1, undefined, 0.08);
      const begin = vi.spyOn(c.anim, 'getUp');
      for (let i = 0; i < 240 && reflex.lift.force < 80; i++) frame();
      expect(reflex.lift.force).toBeGreaterThan(50);
      const tries = reflex.tries;
      const side = reflex.lift.across > 0 ? 1 : -1;
      if (injury === 'fracture') rag.breakJoint(side > 0 ? H.foreArmL : H.foreArmR);
      else loseArm(scene, side);
      expect(reflex.lift.force).toBe(0);
      const lift = vi.fn();
      MuscleState.onLift = lift;
      frame();
      expect(lift).not.toHaveBeenCalled();
      MuscleState.onLift = null;
      expect(reflex.lift.force).toBe(0);
      expect(reflex.phase).toBe('lying');
      expect(reflex.startU).toBe(0);
      expect(reflex.effort).toBe(0);
      expect(rag.active).toBe(true);
      expect(begin).not.toHaveBeenCalled();
      let shifted = false;
      for (let i = 0; i < 420 && gore.downed(c); i++) {
        frame();
        if (reflex.lift.force > 50 && -side * reflex.lift.across > 0.002) shifted = true;
      }
      expect(reflex.tries).toBeGreaterThan(tries);
      expect(shifted).toBe(true);
      expect(begin).toHaveBeenCalledTimes(1);
      expect(gore.downed(c)).toBeNull();
    },
  );

  it('releases the trapped side and makes one fresh attempt when a load pins the torso', async () => {
    const scene = await stage();
    const { c, gore, drop, frame } = scene;
    loseArm(scene, -1);
    const begin = vi.spyOn(c.anim, 'getUp');
    const { reflex, rag } = drop(1, undefined, 0.08);
    for (let i = 0; i < 240 && !(reflex.phase === 'struggle' && reflex.lift.force > 50); i++) frame();
    expect(reflex.kind).toBe('prone');
    expect(reflex.lift.force).toBeGreaterThan(50);
    // A fallen panel blocks the first press. Let the solver carry the load
    // and remove it only after the elbow has given way.
    const physics = scene.physics;
    const panel = physics.addStaticBox(v(0, 0.52, 0), v(4, 0.16, 4), null, 'concrete');
    physics.flushQueries();
    const roll = vi.spyOn(rag.muscle!, 'roll');
    for (let i = 0; i < 120 && reflex.fails === 0; i++) frame();
    expect(reflex.fails).toBe(1);
    expect(begin).not.toHaveBeenCalled();
    physics.world.removeCollider(panel, true);
    roll.mockClear();
    for (let i = 0; i < 360 && gore.downed(c); i++) frame();
    expect(roll).toHaveBeenCalled();
    expect(reflex.tries).toBe(2);
    expect(begin).toHaveBeenCalledTimes(1);
    expect(begin.mock.calls[0]?.[3]).toBeGreaterThan(0);
    expect(gore.downed(c)).toBeNull();
  });

  it.each(['busy', 'weak', 'gone'] as const)('leaves the lift off when the last arm is %s', async reason => {
    const scene = await stage();
    const { c, gore, drop, frame } = scene;
    loseArm(scene, 1);
    if (reason === 'gone') loseArm(scene, -1);
    if (reason === 'busy') vi.spyOn(c.anim, 'rightHandBusy', 'get').mockReturnValue(true);
    const begin = vi.spyOn(c.anim, 'getUp');
    const { reflex } = drop(-1, reason === 'weak' ? { armL: 1, armR: 0.1, trunk: 1, neck: 1, legL: 1, legR: 1 } : undefined, 0.08);
    let effort = 0;
    MuscleState.onLift = f => {
      effort += f;
    };
    for (let i = 0; i < 360 && gore.downed(c); i++) frame();
    expect(gore.downed(c)).toBeNull();
    expect(reflex.tries).toBe(0);
    expect(effort).toBe(0);
    expect(begin.mock.calls[0]?.[3]).toBe(0);
  });

  it('releases the last arm before the first substep of a fatal interruption', async () => {
    const scene = await stage();
    const { c, gore, drop, frame } = scene;
    loseArm(scene, -1);
    const begin = vi.spyOn(c.anim, 'getUp');
    const { reflex, rag } = drop(1, undefined, 0.08);
    for (let i = 0; i < 240 && !(reflex.phase === 'struggle' && reflex.progress > 0.32); i++) frame();
    const arm = rag.partFor(H.foreArmL).muscle!;
    expect(arm.gain).toBeGreaterThan(1);
    expect(reflex.lift.force).toBeGreaterThan(0);
    const lift = vi.fn();
    MuscleState.onLift = lift;
    gore.ragdoll(c);
    expect(reflex.lift.force).toBe(0);
    expect(arm.gain).toBe(1);
    expect(arm.drive).toBeLessThanOrEqual(ReflexTuning.slumpArm);
    // The living owner no longer advances the animation after death.
    for (let f = 0; f < 36; f++) frame(false);
    expect(lift).not.toHaveBeenCalled();
    expect(begin).not.toHaveBeenCalled();
  });

  it('drops the remaining post immediately if the last elbow breaks during handoff', async () => {
    const scene = await stage();
    const { c, gore, drop, frame } = scene;
    loseArm(scene, -1);
    const begin = vi.spyOn(c.anim, 'getUp');
    const { reflex, rag } = drop(-1, undefined, 0.08);
    for (let i = 0; i < 315 && reflex.phase !== 'gather'; i++) frame();
    expect(reflex.startU).toBeGreaterThan(0);
    expect(reflex.lift.force).toBeGreaterThan(0);
    rag.breakJoint(H.foreArmL);
    expect(reflex.lift.force).toBe(0);
    frame();
    expect(reflex.phase).toBe('lying');
    expect(reflex.startU).toBe(0);
    expect(reflex.lift.force).toBe(0);
    for (let i = 0; i < 300 && gore.downed(c); i++) frame();
    expect(begin.mock.calls[0]?.[3]).toBe(0);
    expect(gore.downed(c)).toBeNull();
  });
});
