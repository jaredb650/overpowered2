/**
 * `DestructionManager.removeCluster` (src/world/destruction.ts): one cluster out of the world with everything it left (colliders,
 * falling bodies, settled wreckage, rubble, nav blocks, geometry), every other cluster untouched, and a later reset not bringing it
 * back. Real Rapier, as destruction.test.ts.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../core/contracts';
import { EventBus } from '../core/events';
import { noop } from '../core/stubs';
import { Physics } from '../physics/Physics';
import { buildBarracksCluster, buildShantyHouseCluster, DestructionManager } from './destruction';
import { buildWarHouseCluster } from './map/endlessWar/buildings';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let physics: Physics;

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(V(0, -0.5, 0), V(250, 0.5, 250), null, 'concrete');
  physics.flushQueries();
}, 60000);

function makeManager(): DestructionManager {
  const ctx = {
    physics,
    events: new EventBus<GameEvents>(),
    fx: noop('fx'),
    audio: noop('audio'),
    render: { lights: { flash: vi.fn() }, sweep: vi.fn() },
    hud: { feed: vi.fn(), hitMarker: vi.fn() },
    combat: { explode: vi.fn() },
    progression: { award: vi.fn() },
    player: { position: V(0, 0, 200), alive: true },
    camera: { addTrauma: vi.fn() },
    enemies: { query: (_c: THREE.Vector3, _r: number, out: unknown[]) => ((out.length = 0), 0), applyDamage: vi.fn() },
  } as unknown as Ctx;
  return new DestructionManager(ctx, () => new THREE.MeshBasicMaterial());
}

function step(manager: DestructionManager, frames: number): void {
  for (let i = 0; i < frames; i++) {
    physics.world.timestep = 1 / 60;
    physics.world.step();
    manager.update(1 / 60);
  }
}

const counts = (m: DestructionManager) => ({
  colliders: physics.world.colliders.len(),
  bodies: physics.world.bodies.len(),
  meshes: m.root.children.length,
  clusters: m.allClusters().length,
});

describe('removeCluster', () => {
  it('takes a whole cluster away and leaves the others as they were', () => {
    const m = makeManager();
    const before = counts(m);
    const keep = m.addCluster(buildShantyHouseCluster([40, 0, 40], { w: 8, d: 6, tag: 'keep' }));
    m.flushBatches();
    const withKeep = counts(m);
    const gone = m.addCluster(buildWarHouseCluster('rm', -40, -40, 0));
    m.flushBatches();
    expect(counts(m).colliders).toBeGreaterThan(withKeep.colliders);
    expect(m.removeCluster(gone)).toBe(true);
    expect(counts(m)).toEqual(withKeep);
    expect(m.getCluster('keep')).toBe(keep);
    expect(keep.nodes.every(n => n.state === 'intact' && n.staticCollider !== null)).toBe(true);
    // Twice is a no-op.
    expect(m.removeCluster(gone)).toBe(false);
    m.removeCluster(keep);
    expect(counts(m)).toEqual(before);
    m.dispose();
  });

  it('takes the falling pieces, settled wreckage and rubble of a collapsed cluster with it', () => {
    const m = makeManager();
    const keep = m.addCluster(buildShantyHouseCluster([60, 0, 60], { w: 8, d: 6, tag: 'keep' }));
    m.flushBatches();
    const base = counts(m);
    const before = { geometries: (m as unknown as { geometries: unknown[] }).geometries.length, mounds: m.activeRubbleMounds };
    const target = m.addCluster(buildBarracksCluster(V(-50, 0, -50), { tag: 'target' }));
    m.flushBatches();
    m.blast(V(-50, 2, -50), 15, 1000, 'satchel');
    expect(target.collapsed).toBe(true);
    step(m, 20);
    expect(m.activeDynamicBodies).toBeGreaterThan(0);
    expect(m.activeRubbleMounds).toBeGreaterThan(before.mounds);
    expect(m.removeCluster(target)).toBe(true);
    expect(m.activeDynamicBodies).toBe(0);
    expect(m.activeRubbleMounds).toBe(before.mounds);
    expect(counts(m)).toEqual(base);
    expect((m as unknown as { geometries: unknown[] }).geometries.length).toBe(before.geometries);
    // Steps on with nothing left over, and a reset brings back only what is still registered.
    step(m, 30);
    m.reset();
    expect(m.allClusters().map(c => c.tag)).toEqual(['keep']);
    expect(keep).toBeDefined();
    m.dispose();
  });

  it('rebuilding the same cluster again and again costs the same each time', () => {
    const m = makeManager();
    const spec = buildWarHouseCluster('again', 0, 80, 0);
    const first = m.addCluster({ ...spec, tag: 'again' });
    m.flushBatches();
    const once = counts(m);
    m.blast(V(0, 3, 80), 10, 2000, 'satchel');
    step(m, 30);
    m.removeCluster(first);
    for (let i = 0; i < 3; i++) {
      const c = m.addCluster({ ...spec, tag: 'again' });
      m.flushBatches();
      expect(counts(m)).toEqual(once);
      m.blast(V(0, 3, 80), 10, 2000, 'satchel');
      step(m, 30);
      m.removeCluster(c);
    }
    m.dispose();
  });
});
