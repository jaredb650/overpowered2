/** Build Badlands in World.build order. The temporary walking surfaces must be
 * gone before the live destruction graph takes over their collision. */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CG, type WorldSystem } from '../../core/contracts';
import { Physics } from '../../physics/Physics';
import { canDamageTier, DestructionManager, registerDestructionNavProxies } from '../destruction';
import { DRIVE_VEHICLES } from '../../vehicles/drive/data';
import { createPhysicsState, stepVehiclePhysics } from '../../vehicles/drive/physics';
import { solveStructuralIntegrity } from '../structuralSolver';
import { MAP_LOADERS } from './maps';
import { local } from './badlands/construction';
import { Kit } from '../kit/kit';
import { NavGraph } from '../nav';
import {
  authorBadlands,
  BADLANDS_AIRCRAFT_PAD,
  BADLANDS_BOSS_ZONES,
  BADLANDS_BOUNDS,
  BADLANDS_CONVOY_LANES,
  BADLANDS_FRAME_PAD,
  BADLANDS_JUMPS,
  BADLANDS_HALLS,
  BADLANDS_HOVER_ZONES,
  BADLANDS_HUB,
  BADLANDS_LANDMARKS,
  BADLANDS_LEVELS,
  BADLANDS_LIGHT_BOUNDS,
  BADLANDS_LIGHT_CELL,
  BADLANDS_LOOKOUT_POSTS,
  BADLANDS_PARATROOPER_ZONES,
  BADLANDS_PICKUP_SPOTS,
  BADLANDS_PLAYER_SPAWN,
  BADLANDS_RING_WAYPOINTS,
  BADLANDS_STAGES,
  BADLANDS_TERMINAL,
  BADLANDS_VEHICLE_PAD,
} from './badlands';
import { MapSpec } from './spec';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

let physics: Physics;
let kit: Kit;
let spec: MapSpec;
let nav: NavGraph;
let dm: DestructionManager;
let world: WorldSystem;
const drive = { throttle: 1, steer: 0, climb: 0, boost: false, handbrake: false, firePrimary: false,
  fireSecondary: false, specialPressed: false, reloadPressed: false, cameraTogglePressed: false, lookX: 0, lookY: 0 };

beforeAll(async () => {
  physics = await Physics.create();
  kit = new Kit(physics);
  spec = new MapSpec();

  for (const stage of BADLANDS_STAGES) {
    stage.run(kit, spec);
  }
  authorBadlands(kit, spec);
  physics.flushQueries();

  const bounds = new THREE.Box3(
    V(BADLANDS_BOUNDS.x0, BADLANDS_BOUNDS.y0, BADLANDS_BOUNDS.z0),
    V(BADLANDS_BOUNDS.x1, BADLANDS_BOUNDS.y1, BADLANDS_BOUNDS.z1),
  );
  const release = registerDestructionNavProxies(physics, spec.destructionClusters);
  nav = new NavGraph(physics);
  await nav.build(bounds, spec.jumpLinks, BADLANDS_HUB, async () => {}, {
    mutual: true,
    levels: [...BADLANDS_LEVELS],
  });
  release();
  dm = new DestructionManager({ physics } as never, () => new THREE.MeshBasicMaterial());
  dm.attachNav(nav);
  for (const c of spec.destructionClusters) dm.addCluster(c);
  dm.flushBatches();
  physics.flushQueries();
  const def = await MAP_LOADERS.badlands();
  world = { nav, bounds: def.bounds, flightBounds: def.flightBounds, objects: dm } as unknown as WorldSystem;
}, 120000);

afterAll(() => dm?.dispose());

const onNav = (p: THREE.Vector3, r = 1.6): boolean => {
  const out = V(0, 0, 0);
  return nav.nearest(V(p.x, p.y + 0.1, p.z), 3, out) && Math.hypot(out.x - p.x, out.z - p.z) < r && Math.abs(out.y - p.y) < 0.5;
};

const route = (from: THREE.Vector3, to: THREE.Vector3): number => {
  nav.setTarget(to);
  nav.settle();
  return nav.pathDistance(from);
};

describe('Badlands open-desert survival map', () => {
  it('stays strictly inside triangle, static collider, baked-light, NavGraph, and LightVolume budgets', () => {
    const triangles = kit.geo.triangles();
    const colliders = kit.colliders;
    const bakedLights = kit.lights.length;

    console.info('badlands', JSON.stringify({
      triangles,
      colliders,
      bakedLights,
      clusters: spec.destructionClusters.length,
      navNodes: nav.nodeCount,
    }));

    expect(triangles).toBeGreaterThan(2_000);
    expect(triangles).toBeLessThanOrEqual(145_000);
    expect(colliders).toBeLessThanOrEqual(380);
    expect(bakedLights).toBeGreaterThanOrEqual(16);
    expect(bakedLights).toBeLessThanOrEqual(64);

    // Coordinate & voxel-AO bounds contracts (352 m × 352 m ground arena with independent airspace)
    expect(spec.reactor).toBeNull();
    expect(spec.killY).toBe(BADLANDS_BOUNDS.y0);
    expect(BADLANDS_BOUNDS.x1 - BADLANDS_BOUNDS.x0).toBe(352);
    expect(BADLANDS_BOUNDS.z1 - BADLANDS_BOUNDS.z0).toBe(352);
    expect(world.flightBounds!.max.y).toBeGreaterThanOrEqual(320);
    expect(world.flightBounds!.getSize(V(0, 0, 0)).x).toBeGreaterThanOrEqual(1800);

    // LightVolume hard limits: MAX_DIMS = [200, 48, 200]
    const lx = BADLANDS_LIGHT_BOUNDS.x1 - BADLANDS_LIGHT_BOUNDS.x0;
    const ly = BADLANDS_LIGHT_BOUNDS.y1 - BADLANDS_LIGHT_BOUNDS.y0;
    const lz = BADLANDS_LIGHT_BOUNDS.z1 - BADLANDS_LIGHT_BOUNDS.z0;
    expect(Math.ceil(lx / BADLANDS_LIGHT_CELL)).toBeLessThanOrEqual(200);
    expect(Math.ceil(ly / BADLANDS_LIGHT_CELL)).toBeLessThanOrEqual(48);
    expect(Math.ceil(lz / BADLANDS_LIGHT_CELL)).toBeLessThanOrEqual(200);

    // Minimap plan, roads, zones, spawns, pickups & views
    expect(spec.plan).not.toBeNull();
    expect(spec.plan!.fills.length).toBeGreaterThanOrEqual(6);
    expect(spec.roads.length).toBe(9);
    expect(spec.zones.length).toBeGreaterThanOrEqual(6);
    expect(spec.spawns!.some(s => s.kind === 'ground')).toBe(true);
    expect(spec.spawns!.some(s => s.kind === 'air')).toBe(true);
    expect(spec.pickupSpots.length).toBe(BADLANDS_PICKUP_SPOTS.length);

    for (const v of ['overview', 'pad', 'basin', 'fuelDepot', 'arch', 'oasis', 'derrick', 'sky']) {
      expect(spec.views[v], `Missing spec.views.${v}`).toBeDefined();
    }
  });

  it('builds identically when authorBadlands is called standalone without manually running BADLANDS_STAGES', async () => {
    const p2 = await Physics.create();
    const k2 = new Kit(p2);
    const s2 = new MapSpec();
    expect(() => authorBadlands(k2, s2)).not.toThrow();
    expect(s2.destructionClusters.length).toBe(spec.destructionClusters.length);
    expect(s2.zones.length).toBe(spec.zones.length);
    expect(s2.roads.length).toBe(spec.roads.length);
  });

  it('keeps all 8 radial convoy lanes, inner ring road, Frame staging pad, and Sandstone Arch clear for vehicles & mech flight', () => {
    // Central basin, Frame staging pad, vehicle bay, and north airstrip have 100% open sky to the flight ceiling
    for (const pt of [
      BADLANDS_PLAYER_SPAWN,
      BADLANDS_FRAME_PAD,
      BADLANDS_VEHICLE_PAD,
      BADLANDS_AIRCRAFT_PAD,
      [0, 0, 0] as const,
      [-10, 0, -10] as const,
      [10, 0, 10] as const,
    ]) {
      const floorHit = physics.raycast(V(pt[0], 3, pt[2]), V(0, -1, 0), 5, CG.World);
      expect(floorHit, `Missing ground at [${pt.join(',')}]`).not.toBeNull();
      expect(floorHit!.point.y).toBeCloseTo(0, 1);

      const skyHit = physics.raycast(V(pt[0], 1, pt[2]), V(0, 1, 0), BADLANDS_BOUNDS.y1, CG.World);
      expect(skyHit, `Unexpected ceiling over open staging pad at [${pt.join(',')}]`).toBeNull();
    }

    // Requisition Terminal kiosk stands solid at BADLANDS_TERMINAL
    const termHit = physics.raycast(V(BADLANDS_TERMINAL[0], 5, BADLANDS_TERMINAL[2]), V(0, -1, 0), 5, CG.World);
    expect(termHit, 'Missing solid collider at BADLANDS_TERMINAL').not.toBeNull();
    expect(termHit!.point.y).toBeGreaterThan(1.5);

    // Every radial convoy lane from outer spawn down to inner ring road is flat and completely unobstructed
    for (const lane of BADLANDS_CONVOY_LANES) {
      const pts = [lane.spawn, ...lane.route];
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i]!;
        const floor = physics.raycast(V(x, 6, z), V(0, -1, 0), 8, CG.World);
        expect(floor, `No flat floor on ${lane.id} waypoint ${i}`).not.toBeNull();
        expect(floor!.point.y).toBeCloseTo(0, 1);
      }
      // Horizontal corridor raycast at vehicle bumper/roof height (y = 2.0) along lane entry segment
      const a = V(lane.spawn[0], 2.0, lane.spawn[1]);
      const b = V(lane.route[1]![0], 2.0, lane.route[1]![1]);
      const dir = b.clone().sub(a);
      const len = dir.length();
      const obstacle = physics.raycast(a, dir.normalize(), len, CG.World);
      expect(obstacle, `Obstacle blocking radial convoy corridor ${lane.id}`).toBeNull();
    }

    // Inner ring road segments are unobstructed
    for (let i = 0; i < BADLANDS_RING_WAYPOINTS.length; i++) {
      const p0 = BADLANDS_RING_WAYPOINTS[i]!;
      const p1 = BADLANDS_RING_WAYPOINTS[(i + 1) % BADLANDS_RING_WAYPOINTS.length]!;
      const a = V(p0[0], 2.0, p0[1]);
      const b = V(p1[0], 2.0, p1[1]);
      const dir = b.clone().sub(a);
      const len = dir.length();
      expect(physics.raycast(a, dir.normalize(), len, CG.World), `Ring road segment ${i} blocked`).toBeNull();
    }

    // The stair reaches a physically open deck, and the arch can be driven through from the ring.
    expect(physics.overlapCapsule(V(-93.5, 4.6, -40), 0.4, 0.5)).toBe(false);
    const arch = BADLANDS_LANDMARKS.sandstoneArch;
    for (const dz of [-3, 0, 3]) {
      expect(physics.raycast(V(60, 2, arch.z + dz), V(1, 0, 0), 62, CG.World)).toBeNull();
    }
    const archCeil = physics.raycast(V(arch.x, 1.0, arch.z), V(0, 1, 0), 20, CG.World);
    expect(archCeil).not.toBeNull();
    expect(archCeil!.point.y).toBeGreaterThanOrEqual(9.5);
  });

  it('mutually connects every spawn, Frame pad, LZ, paratrooper drop, boss pad, pickup, and elevated deck on NavGraph', () => {
    expect(nav.nodeCount).toBeGreaterThan(60_000);
    expect(onNav(BADLANDS_HUB)).toBe(true);

    const checkpoints: { label: string; p: THREE.Vector3 }[] = [
      { label: 'player_spawn', p: V(BADLANDS_PLAYER_SPAWN[0], 0, BADLANDS_PLAYER_SPAWN[2]) },
      { label: 'frame_pad', p: V(BADLANDS_FRAME_PAD[0], 0, BADLANDS_FRAME_PAD[2]) },
      { label: 'vehicle_pad', p: V(BADLANDS_VEHICLE_PAD[0], 0, BADLANDS_VEHICLE_PAD[2]) },
      { label: 'aircraft_pad', p: V(BADLANDS_AIRCRAFT_PAD[0], 0, BADLANDS_AIRCRAFT_PAD[2]) },
      { label: 'terminal_front', p: V(BADLANDS_TERMINAL[0] + 2.2, 0, BADLANDS_TERMINAL[2] + 1.2) },
      { label: 'arch_center', p: V(BADLANDS_LANDMARKS.sandstoneArch.x, 0, BADLANDS_LANDMARKS.sandstoneArch.z) },
      { label: 'oasis_center', p: V(BADLANDS_LANDMARKS.wreckedOasis.x, 0, BADLANDS_LANDMARKS.wreckedOasis.z) },
      { label: 'derrick_deck', p: V(BADLANDS_LANDMARKS.saltDerrick.x + 2.5, 3.6, BADLANDS_LANDMARKS.saltDerrick.z) },
      ...BADLANDS_HOVER_ZONES.map(z => ({ label: z.id, p: V(z.x, z.y, z.z) })),
      ...BADLANDS_PARATROOPER_ZONES.map(z => ({ label: z.id, p: V(z.x, z.y, z.z) })),
      ...BADLANDS_BOSS_ZONES.map(z => ({ label: z.id, p: V(z.x, z.y, z.z) })),
      ...BADLANDS_PICKUP_SPOTS.map((p, i) => ({ label: `pickup_${i}`, p: V(p[0], p[1], p[2]) })),
    ];

    for (const hall of BADLANDS_HALLS) {
      for (const s of [-1, 1]) checkpoints.push({ label: hall.id + ' gallery ' + s, p: V(...local(hall, s * 8.5, 3.6, 0)) });
    }
    for (const c of spec.destructionClusters.filter(c => c.kind === 'bunkhouse')) {
      const roof = dm.getCluster(c.tag!)!.getNode('roof.1')!;
      checkpoints.push({ label: c.id + ' roof', p: roof.basePos.clone().setY(7.2) });
    }
    const broken: string[] = [];
    for (const c of checkpoints) {
      if (!onNav(c.p)) {
        broken.push(`${c.label} off nav`);
        continue;
      }
      const dTo = route(c.p, BADLANDS_HUB);
      const dFrom = route(BADLANDS_HUB, c.p);
      if (!(dTo < 500)) broken.push(`${c.label} cannot reach hub (${dTo})`);
      if (!(dFrom < 500)) broken.push(`hub cannot reach ${c.label} (${dFrom})`);
    }

    expect(broken).toEqual([]);
  });

  it('connects every structural part to a sound foundation and allows it to fail', () => {
    const clusters = dm.allClusters();
    expect(clusters.length).toBeGreaterThanOrEqual(40);
    expect(clusters.filter(c => c.spec.kind === 'bunkhouse')).toHaveLength(8);
    expect(clusters.filter(c => c.spec.kind === 'freightHall')).toHaveLength(4);
    const issues: string[] = [];
    for (const c of clusters) {
      expect(c.byId.size).toBe(c.spec.nodes.length);
      for (const n of c.nodes) {
        if (!n.staticCollider || n.spec.sweepOnly || !Number.isFinite(n.hp)) issues.push(c.id + '/' + n.id);
        for (const id of n.spec.supports ?? []) if (!c.getNode(id)) issues.push(c.id + ' missing ' + id);
      }
      const { detached, overloaded } = solveStructuralIntegrity(c);
      if (detached.length || overloaded.length) issues.push(c.id + ' ' + JSON.stringify({ detached, overloaded }));
    }
    expect(issues).toEqual([]);
  });

  it('fits a vehicle through every freight hall and keeps the runway open at full span', () => {
    for (const site of BADLANDS_HALLS) for (const x of [-4, 0, 4]) {
      const a = V(...local(site, x, 2, 20)), b = V(...local(site, x, 2, -20));
      expect(physics.raycast(a, b.sub(a).normalize(), 40, CG.World)?.point.toArray(), site.label).toBeUndefined();
    }
    const gates = dm.allClusters().filter(c => c.spec.kind === 'freightGate');
    expect(gates).toHaveLength(6);
    for (const c of gates) {
      const bridge = c.getNode('bridge')!;
      const dir = V(0, 0, 1).applyQuaternion(bridge.baseQuat);
      for (const x of [-2.5, 0, 2.5]) {
        const from = V(x, -2, -6).applyQuaternion(bridge.baseQuat).add(bridge.basePos);
        expect(physics.raycast(from, dir, 12, CG.World)?.point.toArray(), c.id).toBeUndefined();
      }
    }
    for (let x = -14; x <= 14; x += 2) {
      expect(physics.raycast(V(x, 2.3, -28), V(0, 0, -1), 145, CG.World), 'runway x=' + x).toBeNull();
    }
  });

  it('launches and lands a Jackal on every ramp using the real colliders', () => {
    const failures: string[] = [];
    for (const [i, jump] of BADLANDS_JUMPS.entries()) {
      const { ax, az, bx, bz, rise } = jump;
      const dir = V(bx - ax, 0, bz - az).normalize();
      const st = createPhysicsState(V(ax, 0, az).addScaledVector(dir, -8), Math.atan2(dir.x, dir.z), dir.clone().multiplyScalar(25));
      let peak = 0, up = 0, landed = false;
      for (let j = 0; j < 150; j++) {
        stepVehiclePhysics(DRIVE_VEHICLES.jackal, st, drive, 1 / 60, world, physics, true);
        peak = Math.max(peak, st.position.y);
        if (!st.grounded) up = Math.max(up, st.velocity.y);
        else if (up > 0) { landed = true; break; }
      }
      if (peak < rise + 0.5 || up < 4 || !landed) failures.push(JSON.stringify({ i, peak, up, landed }));
    }
    expect(failures).toEqual([]);
  });

  it('flies beyond both the old lateral limit and the old jet ceiling', () => {
    const jet = createPhysicsState(V(0, 306, -160), Math.PI, V(0, 0, -100));
    jet.grounded = jet.vtolMode = false;
    for (let i = 0; i < 90; i++) stepVehiclePhysics(DRIVE_VEHICLES.raptor, jet, drive, 1 / 60, world, physics, true);
    expect(jet.position.z).toBeLessThan(-260);
    expect(jet.position.y).toBeGreaterThan(290);
  });

  it('removes the upper end of a fallen stair from navigation and restores it on reset', () => {
    const stair = dm.getCluster('badlands.derrick')!.getNode('access')!;
    const y = () => nav.groundHeight(-96, 4, -45.5);
    expect(y()).toBeGreaterThan(3);
    dm.damageCollider(stair.staticCollider, 1000, 'tank_cannon', stair.basePos);
    physics.flushQueries();
    expect(stair.state).not.toBe('intact');
    expect(y()).toBeLessThan(1);
    dm.reset();
    physics.flushQueries();
    expect(y()).toBeGreaterThan(3);
  });

  it('drops the transverse container after its supports are gone and chains the two fuel tanks', () => {
    const gate = dm.getCluster('badlands.gate.0')!;
    for (const id of ['side.1', 'side.-1']) {
      const side = gate.getNode(id)!;
      dm.damageCollider(side.staticCollider, 1000, 'tank_cannon', side.basePos);
    }
    expect(gate.getNode('bridge')!.state).not.toBe('intact');
    const depot = dm.getCluster('badlands.fuelDepot')!;
    const near = depot.getNode('tank.1')!, far = depot.getNode('tank.-1')!;
    dm.damageCollider(near.staticCollider, 220, 'rifle', near.basePos);
    const advance = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        physics.world.step();
        dm.update(1 / 60);
      }
    };
    advance(42);
    expect(near.state).toBe('intact');
    advance(40);
    expect(near.state).not.toBe('intact');
    expect(far.state).toBe('intact');
    advance(65);
    expect(far.state).not.toBe('intact');
    dm.reset();
    physics.flushQueries();
  });

  it('keeps the timber watch posts vulnerable to heavy hits', () => {
    expect(canDamageTier(0, 'smg')).toBe(false);
    expect(canDamageTier(0, 'piledriver')).toBe(true);

    for (const post of BADLANDS_LOOKOUT_POSTS) {
      const c = spec.destructionClusters.find(cl => cl.tag === post.id);
      expect(c, `Missing lookout post ${post.id}`).toBeDefined();
      expect(c!.nodes.every(n => n.tier === 0)).toBe(true);
      expect(c!.nodes.some(n => n.kind === 'hazard')).toBe(true);
    }

    const post = dm.getCluster('badlands.post.ene');
    expect(post).toBeDefined();
    const stilt = post!.getNode('stilt_fl');
    expect(stilt).toBeDefined();
    // Small arms cannot break timber stilts; .50 cal / HMG shreds them cleanly
    expect(dm.damageCollider(stilt!.staticCollider, 150, 'smg', stilt!.basePos)).toBe(true);
    expect(stilt!.state).toBe('intact');
    expect(dm.damageCollider(stilt!.staticCollider, 150, 'piledriver', stilt!.basePos)).toBe(true);
    expect(stilt!.state).not.toBe('intact');
  });

  it('punches a local hole, drops the suspended load, and releases an unsupported ramp', () => {
    const hall = dm.getCluster(BADLANDS_HALLS[0].id)!;
    const panel = hall.getNode('panel.1.0')!;
    const hit = dm.tryVehicleRam(panel.staticCollider, 'heavy', 21, panel.basePos, V(1, 0, 0));
    expect(hit.breached).toBe(true);
    const shards = hall.getNodes(panel.id);
    expect(shards.some(n => n.piece && n.state === 'intact')).toBe(true);
    expect(shards.some(n => n.piece && n.state !== 'intact')).toBe(true);
    const hoist = hall.getNode('hoist')!;
    dm.damageCollider(hoist.staticCollider, 80, 'rifle', hoist.basePos);
    expect(hall.getNode('billet')!.state).not.toBe('intact');
    expect(hall.getNode('roof.1.2')!.state).toBe('intact');
    const ramp = dm.getCluster('badlands.jump.0')!;
    dm.blast(ramp.center, 12, 1200, 'tank_cannon');
    expect(ramp.getNode('deck')!.state).not.toBe('intact');
    physics.flushQueries();
    expect(nav.groundHeight(-38, 5, -21)).toBeCloseTo(0);
    dm.reset();
    expect(dm.getCluster('badlands.jump.0')!.getNode('deck')!.state).toBe('intact');
  });

  it('leaves the motor pool intact through rams, demolition and rebuilding the map', () => {
    dm.reset();
    physics.flushQueries();
    const [x, , z] = BADLANDS_TERMINAL;
    const consoleAt = V(x, 1, z);
    const kiosk = () => [
      physics.raycast(V(x + 3, 1, z), V(-1, 0, 0), 4, CG.World)?.collider,
      physics.raycast(V(x, 5, z), V(0, -1, 0), 3, CG.World)?.collider,
    ];
    expect(dm.getCluster('badlands.terminal')).toBeUndefined();
    const original = kiosk();
    expect(new Set(original.map(c => c!.handle)).size).toBe(2);
    for (const collider of original) {
      expect(dm.damageCollider(collider!, 10000, 'tank_cannon', consoleAt)).toBe(false);
      expect(dm.tryVehicleRam(collider!, 'heavy', 50, consoleAt, V(-1, 0, 0)).breached).toBe(false);
    }
    const inventory = () => dm.allClusters().map(c => [c.id, c.nodes.length]);
    const before = inventory();
    dm.nukeSweep(BADLANDS_HUB, 230);
    for (let i = 0; i < 150; i++) {
      physics.world.step();
      dm.update(1 / 60);
    }
    const intact = dm.allClusters().flatMap(c => c.nodes.filter(n => n.state === 'intact').map(n => c.id + '/' + n.id));
    expect(intact).toEqual([]);
    for (const c of original) expect(c!.isValid()).toBe(true);
    dm.reset();
    physics.flushQueries();
    expect(kiosk().map(c => c!.handle)).toEqual(original.map(c => c!.handle));
    expect(inventory()).toEqual(before);
    expect(dm.allClusters().every(c => c.nodes.every(n => n.state === 'intact' && n.staticCollider))).toBe(true);
    expect(onNav(V(-93.5, 3.6, -40))).toBe(true);
  });
});
