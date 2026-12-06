/**
 * A katana execution's limb cut plays its scene's own sounds only (the katana disarm's hands): gore's sever adds no hit
 * (`enemy_hit`, `bullet_hit*`) and no crack (`bone_snap`) over them, so the swing and the cut are heard. A head keeps them
 * (the beheading scenes are mixed with them); any other source keeps them. And a severed hand or foot lands as a limb
 * (`impactKind`), never with a whole body's fall.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B } from '../characters/rig';
import type { AudioSystem, Ctx, DamageInfo } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { impactKind } from './impacts';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';

const rig = rigFor(archetypeById('trooper'));
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const played: string[] = [];
const scene = new THREE.Scene();

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  (ctx as { audio: unknown }).audio = new Proxy({}, {
    get: (_t, k) => (k === 'play' ? (id: string) => played.push(id) : k === 'playOneOf' ? (ids: string[]) => played.push(ids[0]!) : () => undefined),
  }) as AudioSystem;
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(120, 0.5, 120), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  gore.clear();
  played.length = 0;
  for (let i = scene.children.length - 1; i >= 0; i--) scene.remove(scene.children[i]!);
});

function cut(region: 'handR' | 'head', source: string, type: DamageInfo['type'] = 'melee'): void {
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  const at = new THREE.Vector3().setFromMatrixPosition(c.bones[region === 'head' ? B.head : B.handR]!.matrixWorld);
  gore.sever(c, region, { amount: 0, type, point: at, dir: v(0, 0, -1), force: 30, source, region });
}

describe('gore sever sounds under a katana execution', () => {
  it('a katana execution\'s hand cut: no hit and no crack from gore', () => {
    cut('handR', 'execute_katanaDisarm');
    expect(played.filter(id => id === 'enemy_hit' || id.startsWith('bullet_hit') || id === 'bone_snap')).toEqual([]);
  });

  it('any other cut keeps them (a katana swing in a fight, a gun)', () => {
    cut('handR', 'sword', 'slash');
    expect(played).toContain('enemy_hit');
    expect(played).toContain('bone_snap');
  });

  it('a katana execution\'s beheading keeps its hit (its scenes are mixed with it)', () => {
    cut('head', 'execute_katanaBehead');
    expect(played).toContain('enemy_hit');
  });

  it('a hand or a foot cut off alone lands as a limb, the trunk as a body', () => {
    const kinds = rig.bones.map(b => [b.region, impactKind(b)] as const);
    for (const [region, kind] of kinds) {
      if (region === 'handL' || region === 'handR' || region === 'footL' || region === 'footR') expect(kind, region).toBe('limb');
    }
    expect(impactKind(rig.bones[B.chest]!)).toBe('body');
    expect(impactKind(rig.bones[B.hips]!)).toBe('body');
  });
});
