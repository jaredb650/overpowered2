import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../characters/archetypes';
import { HumanoidBone as B } from '../../characters/rig';
import type { Ctx } from '../../core/contracts';
import type { EnemyId } from '../../core/gameplay';
import { TestDummy } from '../../gore/testDummy';
import { makeCtx } from '../../sandbox/harness';
import { EnemyManager } from '../EnemyManager';
import { plateGeometry } from '../armor';
import { CARRIER, HELMET } from '../wounds/armour';
import { composeOutpostWave } from './doctrine';

vi.mock('../../contracts/select', async importOriginal => {
  const actual = await importOriginal<typeof import('../../contracts/select')>();
  return { ...actual, ACTIVE: actual.pickContract('outpost', null) };
});

function waveKit(wave: number, ids: EnemyId[], guest = false) {
  // Reuse each body between spawns, including its baked helmet and any fitted carrier.
  const bodies = new Map<EnemyId, TestDummy>();
  function spawn(id: EnemyId) {
    let body = bodies.get(id);
    if (!body) {
      const def = archetypeById(id);
      body = new TestDummy(rigFor(def));
      const helmet = def.props.find(p => p.socket === 'head');
      if (helmet) body.attachProp(B.head, Object.assign(new THREE.Mesh(), { name: helmet.model }));
      bodies.set(id, body);
    }
    return body;
  }
  const ctx = makeCtx({
    characters: { spawn } as unknown as Ctx['characters'],
    render: { scene: new THREE.Scene(), materials: { patch: (m: THREE.Material) => m } } as unknown as Ctx['render'],
    coop: guest ? { world: {}, hosting: false } as Ctx['coop'] : undefined,
  });
  const manager = new EnemyManager(ctx);
  manager.outpost!.waves.wave = wave;
  manager.setWave(wave);
  const at = new THREE.Vector3(0, 0, -8);
  manager.outpost!.formSquad(ids.length, at);
  return ids.map(id => {
    const e = manager.spawn(id, at)!;
    const kit = e.plates.map(p => p.spec);
    const helmet = e.char.bones[B.head]!.getObjectByName(id + 'Helmet');
    expect(helmet?.visible ?? false).toBe(kit.includes(HELMET));
    const carrier = e.char.bones[B.chest]!.children.some(p => p.visible && p instanceof THREE.Mesh && p.geometry === plateGeometry(CARRIER));
    expect(carrier).toBe(kit.includes(CARRIER));
    expect(e.armor).toBeCloseTo(e.plates.reduce((hp, plate) => hp + plate.hp, 0));
    manager.despawn(e);
    return kit;
  });
}

it('opens Endless Humans with a majority in masks, then keeps some even on the last wave', () => {
  const opening = waveKit(1, composeOutpostWave(1).flat());
  expect(opening.filter(kit => !kit.length).length).toBeGreaterThan(4);
  const late = waveKit(10, Array<EnemyId>(20).fill('trooper'));
  expect(late.filter(kit => kit.includes(HELMET)).length).toBeGreaterThan(12);
  expect(late).toContainEqual([]);
  expect(late).toContainEqual([CARRIER]);
});

it('keeps shield helmets, non-wave spawns and all guest slots for the host snapshot', () => {
  expect(waveKit(1, ['riot'])).toEqual([[HELMET]]);
  expect(waveKit(0, ['trooper'])).toEqual([[CARRIER, HELMET]]);
  expect(waveKit(1, ['trooper', 'gunner', 'rocketeer'], true)).toEqual(Array(3).fill([CARRIER, HELMET]));
});
