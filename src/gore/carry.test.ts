/**
 * Dying carries the shots (the gore update's R4), on real Rapier ragdolls and the real animator: a kill that lands on a body
 * gore has on its feet goes on from the reaction it was in, and more bodies die on their feet at once. `LOG=1` prints numbers.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../characters/rig';
import { DevFlags } from '../core/devflags';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx } from '../core/contracts';
import { createGoreSystem, GoreTuning, type Gore } from './index';
import { StandTuning } from './stand';
import { TestDummy } from './testDummy';
import type { Rag } from './rag';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const at = (c: TestDummy, bone: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[bone]!.matrixWorld);
const log = (...a: unknown[]) => {
  if (process.env.LOG) console.log(...a);
};

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const hidden = (c: TestDummy, bone: number) => (c as unknown as { hidden: Uint8Array }).hidden[bone] === 1;

function stand(c: TestDummy): void {
  c.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
  c.anim.update(1 / 60, 0);
}

function spawnLiving(x = 0, z = 0): TestDummy {
  const def = archetypeById('trooper');
  const rig = rigFor(def);
  const c = new TestDummy(rig);
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  (c as { anim: unknown }).anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, b => hidden(c, b));
  for (let i = 0; i < 20; i++) stand(c);
  c.root.updateMatrixWorld(true);
  return c;
}

function frame(c: TestDummy | null): void {
  ctx.time.tick(1 / 60);
  if (c && !gore.downed(c) && !gore.owns(c)) stand(c);
  physics.step(ctx.time.dt);
  gore.update();
  c?.root.updateMatrixWorld(true);
}

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(80, 0.5, 80), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  DevFlags.carry = true;
  gore.clear();
});

/** A body staggered hard enough to go onto its muscles, as `damage.ts` does it, then killed by an SMG round `after` frames on. */
function killStanding(x: number, after: number): { c: TestDummy; hips: number[]; pop: number; standing: number } {
  const c = spawnLiving(x, 0);
  const dir = v(0, 0, -1);
  const standing = at(c, B.hips).y;
  c.anim.stumble!(dir, 0.6, B.chest);
  expect(gore.knockdown(c, {
    velocity: dir.clone().multiplyScalar(2.4), stumble: { seconds: StandTuning.maxSeconds, budget: 0.75 }, hurt: 0.6, lie: 0.6, rise: 1.6,
    wound: { bone: B.chest, point: at(c, B.chest) },
  })).toBe(true);
  for (let i = 0; i < after; i++) frame(c);
  expect(gore.downed(c)?.standing).toBe(true);
  let last = c.bones.map((_, i) => at(c, i));
  let step = last.map(() => 0);
  frame(c);
  let now = c.bones.map((_, i) => at(c, i));
  step = now.map((p, i) => p.distanceTo(last[i]!));
  last = now;
  gore.collapse(c, { duration: 1.1, velocity: v(0, 0, -0.4), hit: { bone: B.chest, point: at(c, B.chest), dir, force: 20 } });
  const hips: number[] = [];
  let pop = 0;
  for (let f = 0; f < 200; f++) {
    frame(c);
    now = c.bones.map((_, i) => at(c, i));
    const moved = now.map((p, i) => p.distanceTo(last[i]!));
    // How much any bone's movement changed from one frame to the next, over the kill and the ten frames after it.
    if (f < 10) for (let i = 0; i < moved.length; i++) pop = Math.max(pop, Math.abs(moved[i]! - step[i]!));
    step = moved;
    last = now;
    hips.push(at(c, B.hips).y);
  }
  return { c, hips, pop, standing };
}

describe('dying carries the shots', () => {
  const ragOf = (c: TestDummy) => (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;

  it('carries an offset fall through a live stumble on the same joints without teleporting a bone', () => {
    const c = spawnLiving(20);
    const dir = v(0, 0, -1);
    c.anim.stumble!(dir, 0.6, B.chest);
    expect(gore.knockdown(c, {
      velocity: v(0, 0, -2), stumble: { seconds: StandTuning.maxSeconds, budget: 0.8 },
      hurt: 0.6, lie: 0.6, rise: 1.6, wound: { bone: B.chest, point: at(c, B.chest) },
    })).toBe(true);
    for (let i = 0; i < 9; i++) frame(c);
    const rag = ragOf(c);
    const before = c.bones.map((_, i) => at(c, i));
    gore.collapse(c, {
      duration: 1.1, hit: { bone: B.chest, point: at(c, B.chest), dir, force: 18, across: -0.62 },
    });
    expect(ragOf(c)).toBe(rag);
    expect(rag.muscle!.collapse!.fall!.side).toBeLessThan(0);
    for (let i = 0; i < before.length; i++) expect(at(c, i).distanceTo(before[i]!)).toBeLessThan(0.001);
    for (let i = 0; i < 150; i++) frame(c);
    expect(at(c, B.hips).y).toBeLessThan(0.45);
  });

  it('keeps a fresh falling target on this side of a thin wall while the feet still have weight', () => {
    physics.addStaticBox(v(42.6, 1.25, 0), v(0.05, 1.25, 2), null, 'concrete');
    physics.flushQueries();
    const c = spawnLiving(42);
    gore.collapse(c, {
      duration: 1.1, velocity: v(4, 0, 0),
      hit: { bone: B.chest, point: at(c, B.chest), dir: v(1, 0, 0), force: 24, across: 0.6 },
    });
    const drive = ragOf(c).muscle!.collapse!;
    expect(drive.fall!.side).toBeGreaterThan(0.5);
    for (let i = 0; i < 35; i++) {
      frame(c);
      expect(drive.ghost.x).toBeLessThan(42.55);
      expect(at(c, B.hips).x).toBeLessThan(42.55);
    }
    expect(drive.ghost.x).toBeGreaterThan(42.1);
  });

  it('only joins separate rounds close together, and a head hit cuts the reaction short', () => {
    const c = spawnLiving();
    const dir = v(0, 0, -1);
    gore.collapse(c, { duration: 1.4, hit: { bone: B.chest, point: at(c, B.chest), dir, force: 16 } });
    const body = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!;
    const muscle = body.rag.muscle!;
    const drive = muscle.collapse!;
    const shoot = (bone: number, type: 'pellet' | 'bullet') => {
      const point = at(c, bone);
      gore.damageCorpse({ handle: body, bone, point, region: bone === B.head ? 'head' : 'chest', normal: v(0, 0, 1), distance: 5 },
        { amount: 5, type, source: 'test', point, dir, force: 12 });
    };
    shoot(B.chest, 'bullet');
    for (let f = 0; f < 8; f++) frame(c);
    shoot(B.chest, 'pellet');
    for (let f = 0; f < 5; f++) frame(c);
    shoot(B.chest, 'bullet');
    for (let f = 0; f < 5; f++) frame(c);
    expect(drive.brace).toBe(0);
    shoot(B.chest, 'bullet');
    frame(c);
    expect(drive.brace).toBeGreaterThan(0);
    shoot(B.head, 'bullet');
    expect(muscle.collapse).toBeNull();
  });

  it('reads successive chest hits across the kill, then releases on the original fall clock', () => {
    const c = spawnLiving();
    const dir = v(0, 0, -1);
    const chest = (x: number) => c.bones[B.chest]!.localToWorld(v(x, 0.12, 0.12));
    gore.knockdown(c, { stumble: { seconds: 1, budget: 0.8, led: true, keep: true } });
    for (let f = 0; f < 5; f++) frame(c);
    const body = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!;
    const muscle = body.rag.muscle!;
    const drive = muscle.collapse!;
    gore.collapse(c, { duration: 1, burst: true, hit: { bone: B.chest, point: chest(0.14), dir, force: 16 } });
    expect(muscle.collapse).toBe(drive);
    expect(drive.shoulder).toBe(1);
    const shoot = (x: number) => {
      const point = chest(x);
      gore.damageCorpse({ handle: body, bone: B.chest, point, region: 'chest', normal: v(0, 0, 1), distance: 5 },
        { amount: 12, type: 'bullet', source: 'flail', point, dir, force: 16 });
    };
    for (let f = 1; f <= 55; f++) {
      frame(c);
      if (f === 5) {
        expect(drive.brace).toBeGreaterThan(0);
        shoot(-0.14);
        expect(drive.shoulder).toBe(-1);
        shoot(0.14);
        expect(drive.shoulder).toBe(-1);
      }
      if (f === 10) {
        shoot(0);
        expect(drive.shoulder).toBe(1);
      }
      if (f === 15) {
        expect(at(c, B.head).y - at(c, B.hips).y).toBeGreaterThan(0.3);
        shoot(0);
        expect(drive.shoulder).toBe(-1);
      }
      if (f > 15 && f % 5 === 0) shoot(0);
      if (f === 36) expect(drive.brace).toBe(0);
    }
    expect(muscle.collapse).toBeNull();
    for (let f = 0; f < 90; f++) frame(c);
    expect(at(c, B.hips).y).toBeLessThan(0.3);
  });

  it('a kill on a body catching its balance dies on its feet from where it was, with no jump', () => {
    const { c, hips, pop, standing } = killStanding(0, 12);
    expect(gore.owns(c)).toBe(true);
    expect(gore.downed(c)).toBeNull();
    const down = hips.findIndex(y => y < standing * 0.45);
    log({ pop, down, standing, hips: [0, 5, 10, 15, 20, 30, 40, 60, 90, 199].map(f => +hips[f]!.toFixed(2)).join(' ') });
    // No bone's speed changes by more than 3 m/s over a frame at the hand-over (0.05 m a frame).
    expect(pop).toBeLessThan(0.05);
    // Still on its feet a third of a second after the kill, and on the floor in the end.
    expect(hips[20]!).toBeGreaterThan(standing * 0.6);
    expect(hips[199]!).toBeLessThan(standing * 0.45);
    expect(down).toBeGreaterThan(24);
  });

  it('counts as a death on its feet while it lasts', () => {
    const c = spawnLiving(6, 0);
    c.anim.stumble!(v(1, 0, 0), 0.5, B.chest);
    gore.knockdown(c, { velocity: v(2, 0, 0), stumble: { seconds: StandTuning.maxSeconds, budget: 0.8 }, hurt: 0.6, lie: 0.6, rise: 1.6, wound: { bone: B.chest, point: at(c, B.chest) } });
    for (let i = 0; i < 8; i++) frame(c);
    expect(gore.stats().collapses).toBe(0);
    expect(gore.stats().standing).toBe(1);
    gore.collapse(c, { duration: 1 });
    expect(gore.stats().collapses).toBe(1);
    expect(gore.stats().standing).toBe(0);
    expect(gore.stats().knockdowns).toBe(0);
    for (let i = 0; i < 120; i++) frame(c);
    expect(gore.stats().collapses).toBe(0);
  });

  it('drops on the frame with the switch off, as before', () => {
    const on = killStanding(12, 12);
    DevFlags.carry = false;
    const off = killStanding(18, 12);
    const down = (r: { hips: number[]; standing: number }) => r.hips.findIndex(y => y < r.standing * 0.45);
    log({ on: down(on), off: down(off) });
    expect(down(off)).toBeGreaterThan(0);
    expect(down(on)).toBeGreaterThan(down(off) + 6);
  });

  it('lets eight die on their feet at once, where it was four', () => {
    for (let i = 0; i < GoreTuning.maxCollapses + 2; i++) gore.collapse(spawnLiving(-30 + i * 2, 8), { duration: 1.2 });
    expect(GoreTuning.maxCollapses).toBe(8);
    expect(gore.stats().collapses).toBe(8);
    gore.clear();
    DevFlags.carry = false;
    for (let i = 0; i < GoreTuning.maxCollapses + 2; i++) gore.collapse(spawnLiving(-30 + i * 2, 14), { duration: 1.2 });
    expect(gore.stats().collapses).toBe(GoreTuning.maxCollapsesBefore);
  });

  it('takes a body whose struck part was on physics from the pose and speed it shows, with no jump', () => {
    // R3: a part on physics in the animator (`sway.ts`), then the whole body taken onto its muscles, or killed, mid-swing.
    for (const how of ['stagger', 'death'] as const) {
      const c = spawnLiving(how === 'stagger' ? 24 : 30, 0);
      const dir = v(0, 0, -1);
      const frames: THREE.Vector3[][] = [];
      const snap = () => frames.push(c.bones.map((_, i) => at(c, i)));
      c.anim.flinch(B.upperArmL, dir, 1.05, at(c, B.foreArmL));
      c.anim.sway!('armL', dir, 1.05, B.upperArmL);
      c.anim.sway!('trunk', dir, 1.05, B.chest);
      for (let i = 0; i < 6; i++) { frame(c); snap(); }
      expect(c.anim.swaying).toBe(true);
      // Mid-swing: the hand is moving, and not where the animation alone would have it.
      const handSpeed = frames[5]![B.handL]!.distanceTo(frames[4]![B.handL]!) * 60;
      expect(handSpeed).toBeGreaterThan(0.3);
      if (how === 'stagger') {
        c.anim.stumble!(dir, 0.6, B.chest);
        expect(gore.knockdown(c, { velocity: dir.clone().multiplyScalar(2), stumble: { seconds: StandTuning.maxSeconds, budget: 0.8 }, hurt: 0.6, lie: 0.6, rise: 1.6, wound: { bone: B.chest, point: at(c, B.chest) } })).toBe(true);
      } else gore.ragdoll(c, { velocity: v(0, 0, 0) });
      for (let i = 0; i < 8; i++) { frame(c); snap(); }
      // The change in each bone's movement from one frame to the next, across the take-over and the frames after it.
      let pop = 0, before = 0;
      for (let f = 2; f < frames.length; f++) {
        for (let i = 0; i < c.bones.length; i++) {
          const d = Math.abs(frames[f]![i]!.distanceTo(frames[f - 1]![i]!) - frames[f - 1]![i]!.distanceTo(frames[f - 2]![i]!));
          if (f >= 6) pop = Math.max(pop, d);
          else before = Math.max(before, d);
        }
      }
      log(how, { handSpeed, pop, before });
      // No sharper than the swing itself was before anything took it over, and under 3.6 m/s in a frame at the worst.
      expect(pop, how).toBeLessThan(Math.max(before * 1.5, 0.03));
      expect(pop, how).toBeLessThan(0.06);
    }
  });
});
