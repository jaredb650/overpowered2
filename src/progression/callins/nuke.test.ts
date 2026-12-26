import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { noop } from '../../core/stubs';
import { Physics } from '../../physics/Physics';
import { DebrisTuning } from '../../world/debris';
import { MAX_DYNAMIC_BODIES, type StructuralNodeSpec } from '../../world/destruction';
import { Kit } from '../../world/kit/kit';
import { MapSpec } from '../../world/map/spec';
import { Objects } from '../../world/objects';
import { NUKE } from '../data';
import { Nuke, NukeAftermath } from './nuke';
import type { StrikeKit } from './shared';

vi.mock('../../campaign/select', () => ({ MISSION_ID: 'foreclosure' }));

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const step = 1 / 60;
const front = { speed: NUKE.holdfastFrontSpeed, liftWreckage: true };
const block = (x: number, z = 0): StructuralNodeSpec => ({
  id: 'block' + z, kind: 'wall', pos: [x, 0.5, z], half: [0.6, 0.5, 0.4], mat: 'concrete',
  anchored: true, hp: 50, tier: 1,
});

describe('Holdfast pressure front', () => {
  let physics: Physics, objects: Objects, ctx: Ctx;
  const mat = new THREE.MeshBasicMaterial();
  const time = { dt: step, hitStop: vi.fn() };
  const flash = vi.fn();
  const tick = (frames: number, strike?: Nuke) => {
    for (let i = 0; i < frames; ++i) {
      physics.step(step);
      objects.walls.update(step);
      objects.destruction.update(step);
      strike?.update(step);
    }
  };

  beforeEach(async () => {
    physics = await Physics.create();
    physics.addStaticBox(V(0, -0.5), V(250, 0.5, 250), null, 'concrete');
    time.dt = step;
    flash.mockClear();
    ctx = {
      physics, time, camera: noop(), audio: noop(), hud: noop(), fx: noop(), events: noop(),
      player: { position: V(500) }, enemies: { query: () => 0 },
      render: { scene: new THREE.Scene(), lights: noop(), post: { flash, chromatic: vi.fn(), radialBlur: vi.fn() } },
    } as unknown as Ctx;
    const spec = new MapSpec();
    spec.reactor = null;
    spec.wall(-71, -3, -71, 3);
    objects = new Objects(ctx, spec, new Kit(physics), () => mat);
    ctx.world = { objects } as unknown as Ctx['world'];
    objects.walls.attach(null);
    physics.flushQueries();
  });
  afterEach(() => {
    objects.destruction.dispose();
    objects.walls.debris.dispose();
    objects.props.dispose();
    physics.world.free();
  });

  it('keeps the visible front, sleeping loose shards, walls and clusters together through hit stop', () => {
    const standing = objects.destruction.addCluster({ kind: 'dock', nodes: [block(71)] });
    const debris = objects.walls.debris;
    debris.throw('plywood', V(47, 0.16), new THREE.Quaternion(), V(0.35, 0.15, 0.23), V(), 0);
    tick(125);
    expect(debris.pieces).toBe(1);
    expect(debris.bodies).toBe(0);
    const bands: number[][] = [];
    physics.bandListeners.add((_p, _r, _s, band) => bands.push([band!.inner, band!.outer, band!.id]));
    const kit = { ctx, probe: { heightAt: () => NaN }, ordnance: noop() } as unknown as StrikeKit;
    const strike = new Nuke(kit, { point: V(0, 11), heading: V(1) }, noop<NukeAftermath>());
    strike.update(NUKE.sirenTime + 0.5);
    const dome = ctx.render.scene.children.find(c => c.visible)!;
    expect(flash).toHaveBeenCalledWith('#ffffff', NUKE.whiteout, NUKE.holdfastWhiteoutSeconds);
    expect(dome.position.y).toBe(0);
    time.dt = 0;
    strike.update(0.5);
    expect(bands).toHaveLength(0);
    time.dt = step;
    tick(55, strike);
    expect(dome.scale.x).toBeCloseTo(44);
    expect(debris.bodies).toBe(0);
    tick(6, strike);
    expect(debris.bodies).toBe(1);
    expect(standing.intactCount).toBe(1);
    expect(objects.walls.all[0]!.index).toBe(0);
    tick(32, strike);
    expect(standing.intactCount).toBe(0);
    expect(objects.walls.all[0]!.index).toBeGreaterThan(0);
    expect(bands).toHaveLength(93);
    expect(new Set(bands.map(b => b[2])).size).toBe(1);
    for (let i = 1; i < bands.length; i++) expect(bands[i]![0]).toBe(bands[i - 1]![1]);
    strike.dispose();
  });

  it('throws the original fallen mesh from its resting pose even when its building is beyond the wave', () => {
    const d = objects.destruction;
    const onCollapse = vi.fn();
    const building = d.addCluster({ kind: 'dock', nodes: [block(141)], onCollapse });
    const fallen = building.nodes[0]!;
    d.damageCollider(fallen.staticCollider, 1000, 'frame_40mm');
    const body = fallen.dynamicBody!;
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1), 0.93);
    body.setTranslation(V(-28, 0.4), true);
    body.setRotation(q, true);
    body.sleep();
    tick(90);
    expect(fallen.state).toBe('settled');
    const mesh = fallen.mesh!;
    const at = mesh.position.clone();
    d.nukeSweep(V(), 60, front);
    tick(32);
    expect(fallen.state).toBe('settled');
    tick(4);
    expect(fallen.state).toBe('falling');
    expect(fallen.mesh).toBe(mesh);
    expect(fallen.mesh!.position.distanceTo(at)).toBeLessThan(0.01);
    expect(fallen.mesh!.quaternion.angleTo(q)).toBeLessThan(0.01);
    expect(fallen.dynamicBody!.linvel().x).toBeLessThan(-12);
    expect(fallen.dynamicBody!.linvel().y).toBeGreaterThan(8);
    tick(12);
    expect(mesh.position.y).toBeGreaterThan(at.y + 1);
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('breaks the old walkable pile into real bodies once, leaving a newly fallen pile behind the wave', () => {
    const d = objects.destruction;
    const nodes = (at: number) => [-5, -3, -1, 1, 3, 5].map(z => block(at, z));
    const old = d.addCluster({ kind: 'dock', nodes: nodes(48), fracture: 'irregular', collapseThreshold: 0.15 });
    const fresh = d.addCluster({ kind: 'dock', nodes: nodes(-24), fracture: 'irregular' });
    d.damageCollider(old.nodes[0]!.staticCollider, 1000, 'frame_40mm');
    tick(160);
    const pile = d.root.getObjectByName('rubble:' + old.id) as THREE.Mesh;
    const dispose = vi.spyOn(pile.geometry, 'dispose');
    d.nukeSweep(V(), 90, front);
    tick(55);
    expect(d.activeRubbleMounds).toBe(2);
    expect(objects.walls.debris.bodies).toBe(0);
    tick(8);
    expect(d.root.getObjectByName('rubble:' + old.id)).toBeUndefined();
    expect(d.root.getObjectByName('rubble:' + fresh.id)).toBeDefined();
    expect(objects.walls.debris.bodies).toBeGreaterThanOrEqual(6);
    expect(objects.walls.debris.bodies).toBeLessThanOrEqual(DebrisTuning.maxBodies);
    expect(d.activeDynamicBodies).toBeLessThanOrEqual(MAX_DYNAMIC_BODIES);
    tick(65);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(d.activeRubbleMounds).toBe(1);
  });

  it('never bakes a flying wall into the sky when the sweep runs out of rigid bodies', () => {
    const d = objects.destruction;
    const nodes = Array.from({ length: MAX_DYNAMIC_BODIES + 12 }, (_, i) => ({
      ...block(0), id: 'panel.' + i, pos: [i % 12 * 2, 1.45, Math.floor(i / 12) * 2] as const,
    }));
    const row = d.addCluster({ kind: 'dock', nodes });
    d.nukeSweep(V(), 90, front);
    d.update(0.75);
    expect(d.activeDynamicBodies).toBe(MAX_DYNAMIC_BODIES);
    expect(row.nodes.filter(n => n.state === 'gone')).toHaveLength(12);
    expect(row.nodes.some(n => n.state === 'settled')).toBe(false);
  });
});

it("gives a map's own sun back when a run starts, though the map loaded after the nuke was built", () => {
  const moon = new THREE.DirectionalLight(0xffffff, 2.2);
  const render: Record<string, unknown> = { scene: new THREE.Scene(), moon };
  const aftermath = new NukeAftermath({ render } as unknown as Ctx);
  aftermath.clear();
  expect(moon.intensity).toBe(2.2);
  render.look = { sun: { dir: [0, 1, 0], color: [1, 0.5, 0.25], intensity: 17 } };
  aftermath.clear();
  expect(moon.intensity).toBe(17);
  expect(moon.color.toArray()).toEqual([1, 0.5, 0.25]);
});
