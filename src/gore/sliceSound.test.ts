/**
 * The blade sound of a slicing kill (gore/index.ts, `slice`): the katana's own slice-in-two, the old blade sound for anything
 * else, and nothing for a katana execution, whose scene plays its own cut on that frame (audio/severSound.ts
 * `isKatanaExecution`; the two used to double).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { humanoidRig } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo } from '../core/contracts';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';

const rig = humanoidRig('test');
const scene = new THREE.Scene();
let ctx: Ctx;
let gore: Gore;
let plays: string[] = [];

function sliceBy(source: string): string[] {
  gore.clear();
  plays = [];
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  const d: DamageInfo = { amount: 75, type: 'slash', point: new THREE.Vector3(0, 1.1, 0), dir: new THREE.Vector3(1, 0, 0), force: 60, source };
  gore.slice(c, d.point, new THREE.Vector3(0.2, 1, 0).normalize(), d);
  return plays;
}

beforeAll(async () => {
  const physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, lights: { flash() {} }, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  // The harness's audio answers every call with nothing; only `play` is recorded.
  const record = (id: string) => { plays.push(id); };
  (ctx as { audio: unknown }).audio = new Proxy(ctx.audio as object, { get: (t, k) => (k === 'play' ? record : Reflect.get(t, k)) });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

describe('a slicing kill\'s blade sound', () => {
  it('the katana: its own slice-in-two, once', () => {
    const p = sliceBy('sword');
    expect(p.filter(id => id === 'katana_slice_half').length).toBe(1);
    expect(p).not.toContain('sword_flesh');
  });

  it('a katana execution: no blade sound from gore (the scene plays its own), the blood still spills', () => {
    const p = sliceBy('execute_katanaRise');
    expect(p).not.toContain('sword_flesh');
    expect(p).not.toContain('katana_slice_half');
    expect(p).toContain('blood_spill');
  });

  it('any other blade: the old blade sound', () => {
    const p = sliceBy('machete');
    expect(p).toContain('sword_flesh');
    expect(p).not.toContain('katana_slice_half');
  });
});
