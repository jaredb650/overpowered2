/**
 * A head cut half off (hang.ts): severed, and still on by one side of the neck. It goes over to that side, rides the body
 * down when he dies, sleeps with it, and is let go of when gore is cleared.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HumanoidBone as HB, humanoidRig } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo } from '../core/contracts';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';

const rig = humanoidRig('test');
let physics: Physics;
let gore: Gore;
let ctx: ReturnType<typeof makeCtx>;
const scene = new THREE.Scene();

beforeAll(async () => {
  physics = await Physics.create();
  const fx = new Proxy({}, {
    get: (_, name) => (name === 'attachEmitter' ? () => ({ stop() {}, alive: true }) : () => {}),
  }) as Ctx['fx'];
  ctx = makeCtx({
    physics, fx,
    render: {
      scene, camera: new THREE.PerspectiveCamera(), lights: { flash: () => {} },
      decals: { add: () => {}, splat() {}, clear() {} },
    } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

beforeEach(() => gore.clear());

function spawn(): TestDummy {
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}
const cut = (): DamageInfo => ({
  amount: 0, type: 'melee', point: new THREE.Vector3(0, 1.55, 0), dir: new THREE.Vector3(1, 0, 0), force: 6,
  source: 'execute_katanaFace', region: 'head',
});
const run = (frames: number): void => {
  for (let i = 0; i < frames; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
  }
};
const at = (o: THREE.Object3D): THREE.Vector3 => {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
};
type Limb = { piece: { bones: THREE.Object3D[] }; rag: { active: boolean } };

/** Cut half off with the side toward +x (the dummy's left) left whole. */
function halve(c: TestDummy): Limb {
  const res = gore.severHanging(c, cut(), new THREE.Vector3(1, 0, 0));
  expect(res).not.toBeNull();
  return res!.limb!.handle as unknown as Limb;
}

describe('a head cut half off', () => {
  it('stays on his neck on a standing man, over toward the side left whole, and out of his chest', () => {
    const c = spawn();
    const limb = halve(c);
    expect(c.severed.has('head')).toBe(true);
    run(45);
    expect(gore.hangGap(c)).toBeLessThan(0.08);
    const neck = at(limb.piece.bones[HB.neck]!);
    const head = at(limb.piece.bones[HB.head]!);
    // The head bone has tipped toward +x from where it sat over the neck, and has not dropped below it into the chest.
    expect(head.x - neck.x).toBeGreaterThan(0.03);
    expect(head.y - neck.y).toBeGreaterThan(-0.02);
  });

  it('goes down with him when he dies, still joined, and sleeps when he sleeps', () => {
    const c = spawn();
    const limb = halve(c);
    run(8);
    gore.ragdoll(c);
    run(120);
    expect(gore.hangGap(c)).toBeLessThan(0.1);
    expect(at(limb.piece.bones[HB.head]!).y).toBeLessThan(1);
    expect(at(limb.piece.bones[HB.head]!).distanceTo(at(c.bones[HB.chest]!))).toBeLessThan(0.6);
    // Long enough for any chain to have frozen: the pair is still one.
    run(900);
    expect(limb.rag.active).toBe(false);
    expect(gore.hangGap(c)).toBeLessThan(0.12);
  });

  it('is a plain severed head to everything else, and clear() leaves nothing hanging', () => {
    const c = spawn();
    halve(c);
    run(2);
    // Cut once: there is no head left to cut.
    expect(gore.severHanging(c, cut(), new THREE.Vector3(1, 0, 0))).toBeNull();
    gore.clear();
    expect(gore.hangGap(c)).toBeNaN();
    run(2);
  });
});
