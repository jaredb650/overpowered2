/**
 * The leg sweep and the ledge kick's hook kick a man's feet out from under him (owner, 2026-12-06), on real Rapier ragdolls
 * and the real animator: knocked down as the damage model asks (enemies/damage.ts `feetOut`: a drift, the upper body tipped
 * back against the kick, no pop), then gore drives both feet along the kick (`sweepFeet`). He must pivot, not float: both
 * feet pushed flat, his head under his hips inside 0.6 s, and down within 1.5 m of where he stood. The hooked man trips off the
 * lip, feet first, and ends on the floor below it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx } from '../core/contracts';
import { FEET_OUT } from '../weapons/melee/kickData';
import { createGoreSystem, type Gore } from './index';
import type { KnockdownOptions } from './muscles';
import { TestDummy } from './testDummy';

const trooper = archetypeById('trooper');
const rig = rigFor(trooper);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const at = (c: TestDummy, bone: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[bone]!.matrixWorld);

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
/** A 2 m block, its lip at z = -20 (its top runs from z -20 to -25), for the ledge kick. */
const LIP_Z = -20;
const TOP = 2;

function spawnLiving(x: number, z: number, y = 0): TestDummy {
  const c = new TestDummy(rig);
  c.root.position.set(x, y, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  const anim = new HumanoidAnimator(c.bones, rig, trooper, c.root, c.severed, () => false);
  (c as { anim: unknown }).anim = anim;
  for (let i = 0; i < 20; i++) stand(c);
  c.root.updateMatrixWorld(true);
  return c;
}

function stand(c: TestDummy): void {
  c.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
  c.anim.update(1 / 60, 0);
}

function run(c: TestDummy, seconds: number, each?: (t: number) => void): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    ctx.time.tick(1 / 60);
    if (!gore.downed(c)) stand(c);
    physics.step(ctx.time.dt);
    gore.update();
    c.root.updateMatrixWorld(true);
    each?.((i + 1) / 60);
  }
}

/** The knockdown the damage model asks for (`feetOut`), then the feet. Returns the impulses gore gave each part. */
function sweep(c: TestDummy, dir: THREE.Vector3, F: (typeof FEET_OUT)[keyof typeof FEET_OUT]): Map<number, THREE.Vector3> {
  const d = dir.clone().setY(0).normalize();
  const options: KnockdownOptions = {
    velocity: d.clone().multiplyScalar(F.drift).setY(F.lift),
    impact: { dir: d.clone(), strength: 0.6 },
    topple: d.clone().multiplyScalar(-F.topple),
    wound: { bone: B.shinL, point: at(c, B.shinL) },
    lie: 3, rise: 1.5, hurt: 0.8,
  };
  expect(gore.knockdown(c, options)).toBe(true);
  const out = new Map<number, THREE.Vector3>();
  expect(gore.sweepFeet(c, d, F.feet, F.counter, F.thigh, out)).toBe(true);
  return out;
}

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({
    physics,
    render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(80, 0.5, 80), null, 'concrete');
  physics.addStaticBox(v(30, TOP / 2, (LIP_Z - 2.5)), v(3, TOP / 2, 2.5), null, 'concrete');
  physics.flushQueries();
});

describe('feet kicked out from under him (leg sweep, ledge hook)', () => {
  it('the sweep: both feet pushed flat, his head under his hips inside 0.6 s, down within 1.5 m of where he stood', () => {
    const c = spawnLiving(0, 0);
    const start = at(c, B.hips);
    const impulses = sweep(c, v(1, 0, 0), FEET_OUT.sweep);
    for (const bone of [B.footL, B.footR, B.shinL, B.shinR]) {
      const j = impulses.get(bone) ?? impulses.get(bone === B.footL ? B.shinL : bone === B.footR ? B.shinR : bone);
      expect(j, `bone ${bone}`).toBeDefined();
      // Along the sweep, mostly flat: under 25 % of it up.
      expect(j!.x, `bone ${bone}`).toBeGreaterThan(0);
      expect(Math.abs(j!.y), `bone ${bone}`).toBeLessThan(0.25 * j!.length());
    }
    // The upper body goes the other way.
    expect(impulses.get(B.chest)!.x).toBeLessThan(0);
    // A couple about the pelvis can turn the body without a net lift or slam.
    const total = v(0, 0, 0);
    for (const impulse of impulses.values()) total.add(impulse);
    expect(impulses.get(B.hips)!.y).toBeGreaterThan(0);
    expect(total.y).toBeCloseTo(0, 6);
    let headUnder = Infinity;
    let peak = -Infinity;
    run(c, 2.5, t => {
      const head = at(c, B.head).y, hips = at(c, B.hips).y;
      if (head < hips && headUnder === Infinity) headUnder = t;
      peak = Math.max(peak, hips);
    });
    expect(headUnder).toBeLessThanOrEqual(0.6);
    // No pop: the hips never rise over where they stood.
    expect(peak).toBeLessThan(start.y + 0.25);
    const end = at(c, B.hips);
    expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeLessThan(1.5);
    expect(end.y).toBeLessThan(0.45);
    // His feet went out the way the boot went, his head the other.
    expect(at(c, B.footL).x + at(c, B.footR).x).toBeGreaterThan(at(c, B.head).x * 2);
  });

  it('the ledge hook: he trips off the lip and ends on the floor below it', () => {
    // On the block's top, 0.6 m in from the lip, hooked back over it (+z, out over the drop) and a little to the side.
    const c = spawnLiving(30, LIP_Z - 0.6, TOP);
    const impulses = sweep(c, v(0.35, 0, 1), FEET_OUT.hook);
    expect(Math.abs(impulses.get(B.shinL)!.y)).toBeLessThan(0.25 * impulses.get(B.shinL)!.length());
    let peak = -Infinity;
    run(c, 3, () => { peak = Math.max(peak, at(c, B.hips).y); });
    const end = at(c, B.hips);
    // Over the lip and down on the floor below it, never lifted over where he stood.
    expect(end.z).toBeGreaterThan(LIP_Z);
    expect(end.y).toBeLessThan(0.6);
    expect(peak).toBeLessThan(TOP + 1.05);
  });
});
