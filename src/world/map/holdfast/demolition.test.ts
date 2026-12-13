import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACES } from '../../../campaign/missions/foreclosure.places';
import type { Ctx } from '../../../core/contracts';
import { mulberry32 } from '../../../core/math';
import { VehicleSystem } from '../../../enemies/vehicles';
import { TANK } from '../../../enemies/vehicles/data';
import { GroundVehicle } from '../../../enemies/vehicles/ground';
import { Physics } from '../../../physics/Physics';
import { NUKE } from '../../../progression/data';
import { WEAPONS } from '../../../weapons/data';
import { Debris, DebrisTuning } from '../../debris';
import { DestructionManager, MAX_DYNAMIC_BODIES } from '../../destruction';
import { Kit } from '../../kit/kit';
import { MapSpec } from '../spec';
import { harbourLife } from './tide';
import { authorHoldfast, HOLDFAST_STAGES } from './index';
import { LZ, QUAY_CRANE } from './plan';

const material = new THREE.MeshBasicMaterial();
const explode = vi.fn(), spill = vi.fn(), frameBlow = vi.fn();
const impacts: THREE.Vector3[] = [];
let physics: Physics;
let d: DestructionManager;
let debris: Debris;
const cluster = (tag: string) => d.getCluster(tag)!;
const node = (tag: string, id: string) => cluster(tag).getNode(id)!;
const strike = (tag: string, id: string, source = 'frame_40mm') =>
  d.damageCollider(node(tag, id).staticCollider, 400, source);
const tick = (n: number, dt = 1 / 60) => {
  for (let i = 0; i < n; i++) {
    physics.step(dt);
    debris.update(dt);
    d.update(dt);
  }
};

beforeAll(async () => {
  physics = await Physics.create();
  const k = new Kit(physics), spec = new MapSpec();
  for (const stage of HOLDFAST_STAGES) stage.run(k, spec);
  authorHoldfast(k, spec);
  const ctx = {
    physics, combat: { explode }, enemies: { vehicles: { frameBlow } },
    world: { objects: { fire: { spillFuel: spill } } },
  } as unknown as Ctx;
  debris = new Debris(ctx, () => material);
  d = new DestructionManager(ctx, () => material, (p, _r, _d, source) => {
    if (source === 'hazard_chain') impacts.push(p.clone());
  }, debris);
  for (const c of spec.destructionClusters) d.addCluster(c);
});
beforeEach(() => {
  d.reset();
  debris.clear();
  physics.flushQueries();
  explode.mockClear();
  spill.mockClear();
  frameBlow.mockReset();
  impacts.length = 0;
});
afterAll(() => {
  d.dispose();
  debris.dispose();
  material.dispose();
  physics.world.free();
});

describe('Foreclosure demolition', () => {
  it('frames both gate towers between the cottages as the player lands', () => {
    const eye = new THREE.Vector3(LZ.x, 1.62, LZ.z);
    for (const tag of ['gateTower.west', 'gateTower.east']) {
      const windows = node(tag, 'windows.1');
      const toTower = windows.basePos.clone().sub(eye);
      const hit = physics.raycast(eye, toTower.clone().normalize(), toTower.length() + 0.1);
      expect(hit?.collider?.handle, tag).toBe(windows.staticCollider!.handle);
    }
  });

  it('opens the boat works from street to bench and drops the awning and light with the deck', () => {
    const tag = 'roofGunHouse.east';
    const centre = node(tag, 'roof').basePos;
    const street = new THREE.Vector3(centre.x, 1.45, centre.z + 3.5);
    const hit = physics.raycast(street, new THREE.Vector3(0, 0, -1), 7);
    expect(hit?.collider?.handle).toBe(node(tag, 'back').staticCollider!.handle);
    strike(tag, 'roof');
    // A single hole leaves the eaves connected. Remove the remaining spans.
    for (const span of cluster(tag).getNodes('roof')) d.damageCollider(span.staticCollider, 400, 'frame_40mm');
    for (const id of ['shade', 'strip']) expect(node(tag, id).state).not.toBe('intact');
    expect(node(tag, 'bench.east').state).toBe('intact');
  });

  it('fits the volatile points to round vessels and retains the barracks chain reaction', () => {
    for (const [tag, id] of [
      ['barracks.flats', 'ammo_hazard'], ['munitions.west', 'munitions_core'], ['marketHall.west', 'gen_hazard'],
      ['cannery', 'boiler_east'], ['emplacement.flats', 'ammo_crate'], ['watchtower.west', 'ammo_box'], ['pillbox.south', 'ammo'],
    ] as const) {
      const vessel = node(tag, id);
      expect(vessel.spec.geometry, tag).toBeDefined();
      const p = vessel.mesh!.geometry.getAttribute('position');
      const depths = new Set(Array.from({ length: p.count }, (_, i) => Math.round(100 * p.getZ(i))));
      expect(depths.size, tag).toBeGreaterThan(8);
    }
    const tag = 'barracks.flats';
    expect(strike(tag, 'ammo_hazard', 'rifle')).toBe(true);
    tick(18);
    expect(explode).toHaveBeenCalledTimes(1);
    expect(node(tag, 'lockers').state).not.toBe('intact');
    d.reset();
    expect(node(tag, 'lockers').state).toBe('intact');
    strike(tag, 'lintel_front');
    expect(node(tag, 'bunk.light').state).not.toBe('intact');
  });

  it('keeps stairs walkable when the gun platform loses its piers and deck', () => {
    const tag = 'wallGunPad.west';
    for (const id of ['deck', 'pier_w', 'pier_e', 'stair']) {
      const part = node(tag, id);
      expect(part.spec.geometry, id).toBeDefined();
      expect(part.materialClass, id).toBe('metal');
    }
    strike(tag, 'pier_w');
    strike(tag, 'pier_e');
    for (const id of ['deck', 'cheek_w', 'cheek_e']) expect(node(tag, id).state).not.toBe('intact');
    expect(node(tag, 'stair').state).toBe('intact');
    expect(node(tag, 'stair').staticCollider).not.toBeNull();
  });

  it('drops only the rig on the broken fish market mast', () => {
    strike('sail.southWest', 'mast');
    expect(node('sail.southWest', 'sail').state).not.toBe('intact');
    expect(node('sail.southWest', 'tradeSign').state).not.toBe('intact');
    tick(165);
    expect(node('sail.southWest', 'sail').staticCollider).toBeNull();
    expect(node('sail.southEast', 'sail').state).toBe('intact');
  });

  it('beds the permanent spoil below the office even when there is a surface above its foundations', () => {
    const c = cluster('tower.portOffice');
    const overhead = physics.addStaticBox(new THREE.Vector3(c.center.x, 5.2, c.center.z),
      new THREE.Vector3(2, 0.1, 2), null, 'metal');
    try {
      physics.flushQueries();
      d.blast(node('tower.portOffice', 'clock.drum').basePos.clone().setY(2.15), 5.1, 685, 'frame_40mm');
      tick(115);
      const pile = d.root.getObjectByName('rubble:' + c.id) as THREE.Mesh;
      expect(pile).toBeDefined();
      expect(pile.position.y).toBeCloseTo(0, 1);
      expect(pile.geometry.getAttribute('position').count).toBeGreaterThan(500);
      d.reset();
      expect(d.root.getObjectByName(pile.name)).toBeUndefined();
    } finally {
      physics.world.removeCollider(overhead, false);
    }
  });

  it('releases the lantern and all four dials with the port clock drum', () => {
    strike('tower.portOffice', 'clock.drum');
    for (const id of ['clock.lantern', 'clock.0', 'clock.1', 'clock.2', 'clock.3']) {
      expect(node('tower.portOffice', id).state).not.toBe('intact');
    }
    expect(node('tower.portOffice', '0.deck').state).toBe('intact');
  });

  it('drops the signal room, radio and both gate signs with their supports', () => {
    const tag = 'gateTower.west';
    for (const id of ['base_w', 'base_e']) {
      strike(tag, id);
      for (const cell of cluster(tag).getNodes(id)) d.damageCollider(cell.staticCollider, 400, 'frame_40mm');
    }
    for (const id of ['cap', 'windows.1', 'windows.-1', 'radio', 'beacon', 'lintel', 'placard', 'marketFace']) {
      expect(node(tag, id).state, id).not.toBe('intact');
    }
    expect(node('gateTower.east', 'cap').state).toBe('intact');
  });

  it('breaks the home above one shop without floating windows or bringing down the next shop', () => {
    const tag = 'terrace.w6';
    strike(tag, '2.deck.home.1.front');
    expect(node(tag, '2.deck.home.1.lamps').state).not.toBe('intact');
    expect(node(tag, '2.deck.home.0.lamps').state).toBe('intact');
    expect(node(tag, '0.deck.home.0.front').state).toBe('intact');
    expect(node(tag, '2.deck.home.1.roofL').spec.geometry).toBeDefined();
  });

  it('removes one shop window without taking out the roof and lets a blast cut the rear wall', () => {
    const t = 'terrace.w3';
    const pane = node(t, '1.pane');
    expect(d.isGlass(pane.staticCollider)).toBe(true);
    expect(strike(t, '1.pane', 'smg')).toBe(true);
    expect(pane.state).toBe('gone');
    expect(node(t, '1.deck').state).toBe('intact');
    expect(node(t, '0.pane').state).toBe('intact');
    strike(t, '1.back');
    const cells = cluster(t).getNodes('1.back');
    expect(cells.length).toBeGreaterThan(1);
    expect(cells.some(c => !c.staticCollider)).toBe(true);
    expect(cells.some(c => c.state === 'intact')).toBe(true);
  });

  it.each([
    ['marketHall.west', 22, 36, 'pier_fm'],
    ['marketHall.east', 132, 36, 'pier_fm'],
    ['cannery', 124, -18, 'col_fm'],
    ['gantryCrane', 68, -20, 'east_leg_low'],
  ] as const)('marks the near support at %s and moves off the broken piece', (tag, x, z, id) => {
    const site = cluster(tag), eye = new THREE.Vector3(x, 5, z);
    const first = site.demolitionPoint(eye)!;
    expect(first.origId).toBe(id);
    expect(first.anchored).toBe(true);
    expect(first.supportRole).toBe('load_bearing');
    expect(first.state).toBe('intact');
    expect(first.staticCollider).not.toBeNull();
    d.damageCollider(first.staticCollider, 400, 'frame_40mm');
    expect(first.state).not.toBe('intact');
    const next = site.demolitionPoint(eye)!;
    expect(next.id).not.toBe(first.id);
    expect(next.basePos.equals(first.basePos)).toBe(false);
    expect(next.state).toBe('intact');
    expect(next.staticCollider).not.toBeNull();
    expect(next.supportRole).toBe('load_bearing');
    expect(next.anchored || next.keyNode).toBe(true);
  });

  // These trajectories previously propagated from C1 into C2 and back through
  // an untouched lane. Exercise actual contact resolution, including secondary hits.
  it.each([16, 26, 50])('peels off a four-high column without erasing its neighbours (seed %i)', seed => {
    const random = vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
    try {
      const t = 'cargo.C1';
      strike(t, '2.0.0');
      for (let i = 1; i < 4; i++) expect(node(t, '2.0.' + i).state).toBe('tilting');
      for (let i = 0; i < 4; i++) expect(node(t, '2.1.' + i).state).toBe('intact');
      tick(65);
      expect(impacts.length).toBeGreaterThan(0);
      for (let i = 0; i < 4; i++) {
        expect(node(t, '2.0.' + i).staticCollider).toBeNull();
        expect(node(t, '2.1.' + i).staticCollider).not.toBeNull();
        expect(node(t, '2.1.' + i).state).toBe('intact');
      }
    } finally {
      random.mockRestore();
    }
  });

  it('drops suspended cargo on a shot to the hoist and shreds it into loose painted sheets on impact', () => {
    const t = 'gantryCrane';
    const load = node(t, 'sling');
    strike(t, 'hoist', 'rifle');
    expect(load.state).toBe('tilting');
    expect(node(t, 'girder_east').state).toBe('intact');
    expect(cluster(t).collapsed).toBe(false);
    tick(180);
    expect(load.state).toBe('gone');
    expect(load.dynamicBody).toBeNull();
    expect(debris.pieces).toBeGreaterThanOrEqual(4);
    expect(impacts.some(p => p.y < 3 && p.z < -10)).toBe(true);
  });

  it.each([
    ['hoist', 2, 60], ['sling', 3, 30],
  ] as const)('releases cargo with SMG hits to the %s and crushes a full-health tank on contact', (target, shots, hz) => {
    // Use actual armour part shapes, hull distance and health resolution without a driver or renderer.
    const position = new THREE.Vector3(...PLACES.hoist!.at);
    const parts = TANK.parts.map(def => ({
      def, pool: def.pool, broken: false,
      collider: physics.addStaticBox(new THREE.Vector3(...def.at).add(position), new THREE.Vector3(...def.half), null, TANK.surface),
    }));
    const destroy = vi.fn();
    const tank = Object.assign(Object.create(GroundVehicle.prototype), {
      def: TANK, alive: true, health: TANK.health, position, quaternion: new THREE.Quaternion(), parts, broke: vi.fn(), destroy,
    });
    const vehicles = Object.assign(Object.create(VehicleSystem.prototype), { live: [tank], wrecks: [], extras: [] });
    frameBlow.mockImplementation(vehicles.frameBlow.bind(vehicles));
    try {
      physics.flushQueries();
      const n = node('gantryCrane', target);
      const eye = new THREE.Vector3(position.x, 1.65, 6);
      const dir = n.basePos.clone().sub(eye).normalize();
      for (let i = 0; i < shots; i++) {
        expect(n.state).toBe('intact');
        const hit = physics.raycast(eye, dir, 48)!;
        expect(hit.collider?.handle).toBe(n.staticCollider!.handle);
        d.damageCollider(hit.collider, WEAPONS.smg.damage, 'smg', hit.point);
      }
      expect(node('gantryCrane', 'sling').state).not.toBe('intact');
      tick(hz / 2, 1 / hz);
      expect(destroy).not.toHaveBeenCalled();
      tick(hz * 2, 1 / hz);
      expect(destroy).toHaveBeenCalledExactlyOnceWith('structural_collapse', expect.any(THREE.Vector3));
      expect(destroy.mock.calls[0]![1].y).toBeCloseTo(TANK.roof, 0);
      expect(tank.health).toBeLessThanOrEqual(0);
    } finally {
      for (const part of parts) physics.world.removeCollider(part.collider, false);
    }
  });

  it('keeps the stair climb and Thresher pickup on solid ground after the quay crane falls', () => {
    const mast = node('quayCrane', 'tower_mast');
    d.damageCollider(mast.staticCollider, 1400, 'frame_40mm');
    tick(180);
    expect(cluster('quayCrane').collapsed).toBe(true);
    expect(node('quayCrane', 'boom_front').state).not.toBe('intact');
    const stair = QUAY_CRANE.stair;
    const down = new THREE.Vector3(0, -1, 0);
    const floor = (x: number, y: number, z: number) => {
      const at = new THREE.Vector3(x, y + 1.6, z);
      expect(physics.raycast(at, down, 2)?.point.y).toBeCloseTo(y, 1);
    };
    for (let i = 1; i < 12; i++) {
      floor(stair.foot + (stair.top - stair.foot) * i / 12, QUAY_CRANE.deck * i / 12, stair.z);
    }
    floor(...PLACES.thresherRack!.at);
  });

  it('vents each evaporator once, leaving the other bank live and restoring the stack on replay', () => {
    const puffs: THREE.Vector3[] = [];
    const ctx = { physics, fx: { smokeWisp: (p: THREE.Vector3) => puffs.push(p.clone()) } } as unknown as Ctx;
    const initial = physics.radialListeners.size;
    const scenery = harbourLife(ctx, () => material, d);
    const flow = () => {
      puffs.length = 0;
      for (let i = 0; i < 5; ++i) scenery.update(i * 0.14, 0.14);
      return puffs.filter(p => p.z === -98 || p.z === -97).map(p => p.x);
    };
    try {
      expect(flow()).toEqual([96, 102, 108, 149, 155]);
      strike('dock.evaporator.3', 'release');
      tick(24);
      expect(explode).not.toHaveBeenCalled();
      tick(200);
      // An impact can also trigger the pump shed, further west.
      const valves = explode.mock.calls.map(([p]) => p.x).filter(x => x > 92);
      expect(valves.map(Math.round)).toEqual([108, 102, 96]);
      expect(flow()).toEqual([149, 155]);
      expect(node('dock.evaporator.4', 'release').state).toBe('intact');
      d.reset();
      scenery.reset();
      expect(flow()).toEqual([96, 102, 108, 149, 155]);
    } finally {
      scenery.dispose();
      expect(physics.radialListeners.size).toBe(initial);
    }
  });

  it('wakes nearby birds, keeps the pilot boat offshore and rewinds its wake with the harbour clock', () => {
    const scenery = harbourLife({ physics } as unknown as Ctx, () => material, d);
    const boat = scenery.root.getObjectByName('pilot-launch')!;
    const flock = scenery.root.getObjectByName('harbour-terns') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const tide = scenery.root.getObjectByName('brine-channel') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const origin = boat.position.clone(), stress = flock.material.uniforms.startle!.value as THREE.Vector3;
    try {
      for (const wake of physics.radialListeners) wake(new THREE.Vector3(61, 0, 26), 8, 100);
      scenery.update(1, 1);
      expect(stress.x).toBeGreaterThan(0);
      expect(stress.y + stress.z).toBe(0);
      for (let i = 2; i < 105; ++i) {
        scenery.update(i, 1);
        expect(boat.position.z).toBeLessThan(-120);
        expect(tide.material.uniforms.keel!.value.x).toBeCloseTo(boat.position.x);
      }
      expect(stress.length()).toBe(0);
      scenery.reset();
      expect(boat.position.distanceTo(origin)).toBeLessThan(0.001);
    } finally {
      scenery.dispose();
    }
  });

  it('chains the three fuel reserves one after another, never rearms a live fuse and cancels it on reset', () => {
    strike('farm.0', 'band.1', 'rifle');
    strike('farm.0', 'band.1', 'rifle');
    tick(18);
    expect(explode).not.toHaveBeenCalled();
    tick(8);
    expect(explode).toHaveBeenCalledTimes(1);
    tick(55);
    expect(explode).toHaveBeenCalledTimes(2);
    tick(40);
    expect(explode).toHaveBeenCalledTimes(3);
    expect(spill).toHaveBeenCalledTimes(3);
    d.reset();
    strike('farm.2', 'band.1', 'rifle');
    d.reset();
    tick(90);
    expect(explode).toHaveBeenCalledTimes(3);
    expect(node('farm.2', 'band.1').staticCollider).not.toBeNull();
  });

  it('keeps the final liquidation within the rigid body budget, including secondary impacts', () => {
    const guide = node('gantry.chimney', 'guide.0');
    strike('gantry.chimney', 'guide.0', 'frame_howitzer');
    expect(guide.state).toBe('intact');
    expect(guide.staticCollider).not.toBeNull();
    d.nukeSweep(new THREE.Vector3(65, 0, -10), 360, { speed: NUKE.holdfastFrontSpeed, liftWreckage: true });
    for (let i = 0; i < 16; i++) {
      tick(15);
      expect(d.activeDynamicBodies).toBeLessThanOrEqual(MAX_DYNAMIC_BODIES);
      expect(debris.bodies).toBeLessThanOrEqual(DebrisTuning.maxBodies);
    }
    for (const tag of ['gantry.chimney', 'gantryCrane', 'cargo.C2', 'tower.portOffice', 'farm.2', 'cannery']) expect(d.isClusterAlive(tag)).toBe(false);
    expect(guide.staticCollider).toBeNull();
    expect(d.brokenPanes().length).toBeGreaterThanOrEqual(20);
  });
});
