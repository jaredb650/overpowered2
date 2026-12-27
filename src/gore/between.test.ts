import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { DevFlags, type Recovery } from '../core/devflags';
import type { Enemy } from '../enemies/Enemy';
import { conditionOf, legsDecide, onLegs } from '../enemies/reactions';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { Between, BetweenTuning, temper, type Condition } from './between';
import { createGoreSystem } from './index';
import type { CollapseDrive } from './muscles';
import { shapeGiveOut, type Reflex } from './reflex';
import { TestDummy } from './testDummy';

// Bodies draw their own dice from a counter: the same ones for every body here, so two runs can be compared.
vi.mock('../core/math', async (original) => {
  const math = await original<typeof import('../core/math')>();
  return { ...math, mulberry32: () => math.mulberry32(1) };
});

const DT = 1 / 60;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const FRESH: Condition = { hurt: 0, woozy: 0 };
const HURT: Condition = { hurt: 1, woozy: 0 };
const WOOZY: Condition = { hurt: 0, woozy: 1 };

afterEach(() => { vi.restoreAllMocks(); DevFlags.recovery = 'between'; DevFlags.shared = false; });

/** A world of its own for every run, so two runs differ only by what is asked of them. */
async function world() {
  const scene = new THREE.Scene();
  const physics = await Physics.create();
  const ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  const gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(400, 0.5, 400), null, 'concrete');
  physics.flushQueries();
  return { scene, physics, ctx, gore };
}

/** A trooper aiming on his own body, held up by his owner, and shot at. `hits`: frame, bone, N·s, share of his health. */
async function stand(way: Recovery, condition: Condition | null, hits: readonly (readonly [number, number, number, number])[], frames: number) {
  DevFlags.recovery = way;
  const { scene, physics, ctx, gore } = await world();
  // And the same dice.
  let seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const def = archetypeById('trooper');
  const rig = rigFor(def);
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  const anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, () => false);
  (c as { anim: unknown }).anim = anim;
  const place = v(0, 0, 0);
  const travel = v(0, 0, 0);
  const tick = () => {
    ctx.time.tick(DT);
    anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true, aiming: true });
    gore.loosen(c, 1, 0, condition);
    gore.stanceTravel(c, DT, 0, 0, travel.set(0, 0, 0));
    gore.steer(c, place.add(travel), 0, false);
    gore.prePhysics(ctx.time.dt);
    physics.step(ctx.time.dt);
    gore.update();
    c.root.updateMatrixWorld(true);
  };
  anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true, aiming: true });
  for (let i = 0; i < 60; i++) anim.update(DT, 0);
  c.root.updateMatrixWorld(true);
  gore.knockdown(c, { velocity: v(0, 0, 0), stumble: { seconds: 1, budget: 1, led: true, keep: true }, hurt: 0.4, lie: 0.8, rise: 1.6 });
  const muscle = (gore as unknown as { owned: Map<unknown, { rag: { muscle: { collapse: CollapseDrive } } }> }).owned.get(c)!.rag.muscle;
  for (let i = 0; i < 90; i++) tick();
  const drive = muscle.collapse;
  const at = (b: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[b]!.matrixWorld);
  const trace: number[] = [];
  const looseness: number[] = [];
  /** How far a foot has moved since it came down, while his weight is on it and its leg reaches the ground. */
  let slide = 0;
  let steps = 0;
  const planted = [B.footL, B.footR].map(b => ({ b, from: v(0, 0, 0), held: 0 }));
  let fell = Infinity;
  for (let f = 0; f < frames; f++) {
    for (const [n, bone, force, cost] of hits) {
      if (n !== f) continue;
      const point = at(bone).add(v(0.05, 0.02, 0.08));
      gore.knockdown(c, { impulses: [{ bone, point, impulse: v(0, 0, -force) }], cost });
    }
    tick();
    if (!gore.downed(c)?.led) { fell = f; break; }
    looseness.push(drive.stand!.between?.level ?? -1);
    const legs = drive.legs?.walk;
    if (legs) {
      steps = Math.max(steps, legs.steps);
      planted.forEach((p, i) => {
        const foot = legs.feet[i]!;
        p.held = legs.on > 0.9 && !foot.air ? p.held + 1 : 0;
        if (p.held === 4) p.from.copy(at(p.b));
        const reach = Math.hypot(legs.x - foot.x, legs.z - foot.z);
        if (p.held > 4 && foot.load > 0.3 && reach < 0.35) slide = Math.max(slide, p.from.distanceTo(at(p.b)));
      });
    }
    for (const b of [B.head, B.handR, B.hips, B.footL]) trace.push(...at(b).toArray());
  }
  return { trace, looseness, fell, slide, steps };
}

const burst = Array.from({ length: 40 }, (_, i) => [5 + 7 * i, i % 3 ? B.chest : B.spine, 30, 0.1] as const);

describe('today', () => {
  it('is what everybody has with other players about, whatever was asked for; alone it is the in-between', () => {
    expect(DevFlags.recovery).toBe('between');
    DevFlags.shared = true;
    expect(DevFlags.recovery).toBe('today');
    DevFlags.recovery = 'between';
    expect(DevFlags.recovery).toBe('today');
    DevFlags.shared = false;
    expect(DevFlags.recovery).toBe('between');
  });

  it('is a body a condition changes nothing about', async () => {
    expect(DevFlags.balancer).toBe(false);
    const plain = await stand('today', null, burst.slice(0, 5), 120);
    const told = await stand('today', WOOZY, burst.slice(0, 5), 120);
    expect(told.trace).toEqual(plain.trace);
    expect(new Set(told.looseness)).toEqual(new Set([-1]));
  });

  it('is one of three ways, and the old balancer flag is the third', () => {
    DevFlags.balancer = true;
    expect(DevFlags.recovery).toBe('old');
    DevFlags.recovery = 'between';
    expect(DevFlags.balancer).toBe(false);
  });
});

describe('in between', () => {
  it('puts a badly wounded man down well before a fresh one under the same rounds, and a concussed one no later', async () => {
    const [fresh, hurt, woozy] = await Promise.all([FRESH, HURT, WOOZY].map(async c => (await stand('between', c, burst, 290)).fell));
    expect(hurt).toBeLessThan(fresh! * 0.85);
    // His legs are as good as ever: it is his balance that goes, a push at a time and by itself (footwork.test.ts).
    expect(woozy).toBeLessThanOrEqual(fresh!);
  });

  it('steps, and no foot slides under his weight', async () => {
    const [fresh, hurt] = await Promise.all([FRESH, HURT].map(c => stand('between', c, [[5, B.chest, 78, 0.2]], 200)));
    expect(fresh!.fell).toBe(Infinity);
    expect(fresh!.steps).toBeGreaterThan(0);
    for (const man of [fresh!, hurt!]) expect(man.slide).toBeLessThan(0.05);
  });

  it('takes a fresh man about a second to get his posture back, and a wounded one longer', async () => {
    const back = async (c: Condition, to: number) => (await stand('between', c, [[5, B.chest, 30, 0.1]], 260)).looseness.findLastIndex(l => l > to) - 5;
    const fresh = await back(FRESH, 0.1);
    expect(fresh).toBeGreaterThan(40);
    expect(fresh).toBeLessThan(90);
    // At his own rest a wounded man still sags: over it is what counts.
    expect(await back(HURT, 0.55)).toBeGreaterThan(fresh);
  });

  it('never jumps: letting go, coming back, hit again on the way, let go of by the game', () => {
    for (const condition of [FRESH, HURT, WOOZY]) {
      const b = new Between(1);
      temper(condition, b.temper);
      let last = b.level;
      let step = 0;
      for (let f = 0; f < 900; f++) {
        if ([10, 13, 60, 130, 131, 400].includes(f)) b.hit(0.6, 0.2);
        b.advance(DT, 1, f < 700);
        const now = b.level - last;
        // Letting go takes `letGo` seconds, coming back most of a second: no frame does more than its share.
        expect(now).toBeLessThan((1.6 * DT) / BetweenTuning.letGo);
        expect(now).toBeGreaterThan((-2 * DT) / b.temper.seconds);
        // Nor does it start or stop coming back with a jerk.
        if (now <= 0 && step <= 0) expect(Math.abs(now - step)).toBeLessThan(0.01);
        step = now;
        last = b.level;
      }
      expect(b.level).toBeLessThan(0.01);
    }
  });
});

describe('getting up in between', () => {
  /** Knocked flat on his back: the ways he tried, whether he turned over, and the frame he was handed back on. */
  async function up(condition: Condition | null) {
    DevFlags.recovery = condition ? 'between' : 'today';
    const { scene, physics, ctx, gore } = await world();
    let seed = 7;
    vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    const def = archetypeById('trooper');
    const rig = rigFor(def);
    const c = new TestDummy(rig);
    scene.add(c.root);
    const anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, () => false);
    (c as { anim: unknown }).anim = anim;
    for (let i = 0; i < 30; i++) anim.update(DT, 0);
    c.root.updateMatrixWorld(true);
    gore.knockdown(c, { velocity: v(0, 0, -2), topple: v(0, 0, -3), hurt: 0.5, lie: 0.3, rise: 1 });
    if (condition) gore.feel(c, condition, 0.5, 1);
    const reflex = (gore as unknown as { owned: Map<unknown, { rag: { muscle: { reflex: Reflex } } }> }).owned.get(c)!.rag.muscle.reflex;
    // Flat on his back, whichever way he would have chosen to go over.
    reflex.nextFall = 'timber';
    const kinds = new Set<string>();
    for (let f = 0; f < 900; f++) {
      ctx.time.tick(DT);
      gore.prePhysics(ctx.time.dt);
      physics.step(ctx.time.dt);
      gore.update();
      if (reflex.phase === 'struggle') kinds.add(reflex.kind);
      if (!gore.downed(c)) return { kinds, f, tries: reflex.tries };
    }
    return { kinds, f: Infinity, tries: reflex.tries };
  }

  it('has a man in a bad way turn onto his front first, and a fresh one sit straight up, sooner', async () => {
    const fresh = await up(FRESH);
    const hurt = await up(HURT);
    expect([...fresh.kinds]).toEqual(['supine']);
    expect([...hurt.kinds]).toEqual(['prone']);
    expect(hurt.f).toBeLessThan(Infinity);
    expect(fresh.f).toBeLessThan(hurt.f);
    expect(fresh.tries).toBe(1);
    expect([...(await up(null)).kinds]).toEqual(['supine']);
  });

  it('fails more often the worse he is, and never when he is fresh', () => {
    expect(shapeGiveOut(FRESH)).toBe(0);
    expect(shapeGiveOut(WOOZY)).toBeGreaterThan(0.2);
    expect(shapeGiveOut(HURT)).toBeGreaterThan(shapeGiveOut(WOOZY));
    expect(shapeGiveOut(HURT, 0)).toBeLessThan(0.8);
  });
});

describe('what shape a man is in', () => {
  const man = (health: number, bleed: number, dazed: number, id = 'trooper') => ({ id, def: {}, health, maxHealth: 100, bleed, char: { anim: { dazed } } }) as unknown as Enemy;
  it('is read off his health, his blood and his head; the dead feel nothing', () => {
    expect({ ...conditionOf(man(100, 0, 0)) }).toEqual(FRESH);
    expect(conditionOf(man(30, 0, 0))!.hurt).toBeGreaterThan(0.9);
    expect(conditionOf(man(100, 3.5, 0))!.hurt).toBeGreaterThan(0.9);
    expect({ ...conditionOf(man(100, 0, 1)) }).toEqual(WOOZY);
    expect(conditionOf(man(30, 0, 1, 'husk'))).toBeNull();
  });

  it('keeps him on his body with a bad leg, and leaves his falls to his legs, in between alone', () => {
    const shot = (legs: number, severed: string[] = [], low = false) => ({ ...man(60, 0, 0), physical: true, maim: { legs }, char: { anim: { dazed: 0, low }, severed: new Set(severed) } }) as unknown as Enemy;
    for (const way of ['today', 'old'] as const) {
      DevFlags.recovery = way;
      expect([onLegs(shot(2)), onLegs(shot(1)), legsDecide(shot(2))]).toEqual([true, false, false]);
    }
    DevFlags.recovery = 'between';
    expect([onLegs(shot(2)), onLegs(shot(1)), onLegs(shot(0)), onLegs(shot(1, ['shinL']))]).toEqual([true, true, false, false]);
    expect([legsDecide(shot(2)), legsDecide(shot(2, [], true))]).toEqual([true, false]);
  });
});
