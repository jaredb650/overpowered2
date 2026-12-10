/**
 * "The Sandbox" (`map: 'proving_ground'`) map & wiring verification:
 * - Map, contract, shop, solo-only co-op exclusion, and unranked flags register cleanly
 * - ProvingGroundWaves stays idle on automatic run start until driven by Wave Control
 * - LightVolume MAX_DIMS [200, 48, 200] compliance & disjoint 8-area layout
 * - Spawn, parked quad, all 10 kiosks, all 7 teleport pads, all 8 survival gates, and
 *   exported driving enemy-vehicle spawns stand on solid ground
 * - Runway takeoff corridor is clear; shooting range backstop stops rounds; recessed ditch
 *   and 42 m driving bowl have solid curved heightfield floors
 * - NavGraph (2 m cell) connects EVERY one of the 8 survival gates to EVERY one of the 8 areas
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { CG, type Ctx, type GameEvents } from '../../core/contracts';
import { EventBus } from '../../core/events';
import { CONTRACTS } from '../../contracts/data';
import { SHOP_ANYTIME, SHOP_CONTRACTS } from '../../contracts/shop/data';
import { COOP_MODES } from '../../net/lobby';
import { Physics } from '../../physics/Physics';
import { Kit } from '../kit/kit';
import { activeNeonCount, resetNeonAtlas } from '../kit/neonSign';
import { NavGraph } from '../nav';
import { loadMap } from './maps';
import { MapSpec } from './spec';
import {
  AIRFIELD_SPEC,
  authorProvingGround,
  DRIVING_BOWL_CENTER,
  DRIVING_COURSE_SPEC,
  DRIVING_DITCH_RECT,
  HELIPAD_SPEC,
  PROVING_ENEMY_VEHICLE_SPAWNS,
  PROVING_HUB,
  PROVING_LIGHT_BOUNDS,
  PROVING_LIGHT_CELL,
  PROVING_NAV_BOUNDS,
  PROVING_NAV_CELL,
  PROVING_PLAYER_SPAWN,
  PROVING_QUAD_SPAWN,
  PROVING_STAGES,
  PROVING_SURVIVAL_GATES,
  PROVING_TELEPORT_PAD_LIST,
  PROVING_TERMINAL_LIST,
  PROVING_ZONES,
  SHOOTING_RANGE_SPEC,
} from './proving';
import { ProvingGroundWaves } from '../../enemies/provingWaves';
import { crucibleRules } from '../../contracts/crucible';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

let physics: Physics;
let kit: Kit;
let spec: MapSpec;
let nav: NavGraph;
let navBuildMs = 0;

beforeAll(async () => {
  resetNeonAtlas();
  physics = await Physics.create();
  kit = new Kit(physics);
  spec = new MapSpec();

  for (const stage of PROVING_STAGES) {
    stage.run(kit, spec);
  }
  authorProvingGround(kit, spec);
  physics.flushQueries();

  nav = new NavGraph(physics);
  const t0 = performance.now();
  await nav.build(PROVING_NAV_BOUNDS, spec.jumpLinks, PROVING_HUB, async () => {}, {
    mutual: true,
    cell: PROVING_NAV_CELL,
  });
  navBuildMs = performance.now() - t0;
}, 120000);

describe('The Sandbox (proving_ground) registration & contract', () => {
  it('registers the map, contract, open access, unranked flag, shop anytime, and solo-only co-op exclusion', async () => {
    const mapDef = await loadMap('proving_ground');
    expect(mapDef).toBeDefined();
    expect(mapDef.id).toBe('proving_ground');
    expect(mapDef.atmosphere).toBe('night');
    expect(mapDef.nav?.cell).toBe(PROVING_NAV_CELL);

    const contract = CONTRACTS.find(c => c.id === 'proving_ground');
    expect(contract).toBeDefined();
    expect(contract!.name).toBe('The Sandbox');
    expect(contract!.map).toBe('proving_ground');
    expect(contract!.unranked).toBe(true);
    expect(contract!.soloOnly).toBe(true);
    expect(contract!.noCommander).toBe(true);

    expect(SHOP_CONTRACTS.includes('proving_ground')).toBe(true);
    expect(typeof SHOP_ANYTIME).toBe('boolean');
    expect((COOP_MODES as readonly string[]).includes('proving_ground')).toBe(false);
  });

  it('keeps ProvingGroundWaves idle on automatic start and obeys startWaves / stopWaves / setRules', () => {
    const events = new EventBus<GameEvents>();
    let killedAll = 0;
    const stubEnemies = {
      queued: 0,
      alive: [],
      tuning: { health: 1, damage: 1, helmetsFrom: 5 },
      killAll: () => { killedAll++; },
    };
    const stubCtx = { events, enemies: stubEnemies, audio: { music: () => {} } } as unknown as Ctx;
    const waves = new ProvingGroundWaves();
    waves.init(stubCtx);

    waves.start();
    expect(waves.active).toBe(false);
    expect(waves.wave).toBe(0);

    const custom = { ...crucibleRules(), health: 1.5, damage: 1.2 };
    waves.setRules(custom);
    expect(waves.active).toBe(false);

    waves.startWaves(custom);
    expect(waves.active).toBe(true);

    events.emit('proving:waves_control', { action: 'stop', clearAlive: true });
    expect(waves.active).toBe(false);
    expect(killedAll).toBe(1);
  });
});

describe('The Sandbox (proving_ground) layout, geometry, and solid ground', () => {
  it('keeps all 8 zones strictly disjoint and fits LightVolume MAX_DIMS [200, 48, 200]', () => {
    expect(PROVING_ZONES.length).toBe(8);
    for (let i = 0; i < PROVING_ZONES.length; i++) {
      for (let j = i + 1; j < PROVING_ZONES.length; j++) {
        const a = PROVING_ZONES[i]!.rect;
        const b = PROVING_ZONES[j]!.rect;
        const overlaps = a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
        expect(overlaps, `${PROVING_ZONES[i]!.id} overlaps ${PROVING_ZONES[j]!.id}`).toBe(false);
      }
    }

    const lx = Math.ceil((PROVING_LIGHT_BOUNDS.max.x - PROVING_LIGHT_BOUNDS.min.x) / PROVING_LIGHT_CELL);
    const ly = Math.ceil((PROVING_LIGHT_BOUNDS.max.y - PROVING_LIGHT_BOUNDS.min.y) / PROVING_LIGHT_CELL);
    const lz = Math.ceil((PROVING_LIGHT_BOUNDS.max.z - PROVING_LIGHT_BOUNDS.min.z) / PROVING_LIGHT_CELL);
    expect(lx).toBeLessThanOrEqual(200);
    expect(ly).toBeLessThanOrEqual(48);
    expect(lz).toBeLessThanOrEqual(200);
  });

  it('places spawn, parked quad, all 10 kiosks, all 7 teleport pads, all 8 gates, and driving enemy spawns on solid ground', () => {
    const assertSolidGround = (label: string, x: number, z: number, minY = -0.6, maxY = 1.0) => {
      const hit = physics.raycast(V(x, 2.6, z), V(0, -1, 0), 8, CG.World);
      expect(hit, `${label} ground raycast at (${x}, ${z})`).not.toBeNull();
      expect(hit!.point.y, `${label} ground y=${hit!.point.y}`).toBeGreaterThanOrEqual(minY);
      expect(hit!.point.y, `${label} ground y=${hit!.point.y}`).toBeLessThanOrEqual(maxY);
    };

    assertSolidGround('player spawn', PROVING_PLAYER_SPAWN[0], PROVING_PLAYER_SPAWN[2]);
    assertSolidGround('parked hub quad', PROVING_QUAD_SPAWN[0], PROVING_QUAD_SPAWN[2]);

    expect(PROVING_TERMINAL_LIST.length).toBe(10);
    for (const k of PROVING_TERMINAL_LIST) {
      const fx = k.at[0] + Math.sin(k.yaw) * 2.2;
      const fz = k.at[2] + Math.cos(k.yaw) * 2.2;
      assertSolidGround(`kiosk ${k.id} front`, fx, fz);
    }

    expect(PROVING_TELEPORT_PAD_LIST.length).toBe(7);
    for (const p of PROVING_TELEPORT_PAD_LIST) {
      assertSolidGround(`teleport ${p.id}`, p.at[0], p.at[2], -0.4, 0.5);
    }

    expect(PROVING_SURVIVAL_GATES.length).toBe(8);
    for (const g of PROVING_SURVIVAL_GATES) {
      assertSolidGround(`gate ${g.id} spawn`, g.spawn[0], g.spawn[2]);
    }

    expect(PROVING_ENEMY_VEHICLE_SPAWNS.length).toBeGreaterThanOrEqual(6);
    for (const s of PROVING_ENEMY_VEHICLE_SPAWNS) {
      assertSolidGround(`driving enemy spawn ${s.id}`, s.at[0], s.at[2]);
    }

    for (const pad of HELIPAD_SPEC.pads) {
      assertSolidGround(`helipad ${pad.id}`, pad.at[0], pad.at[2]);
    }
  });

  it('builds a clear 500 m runway, solid shooting range backstop, and recessed driveable bowl & ditch', () => {
    // Runway takeoff raycast straight east (+X) from takeoffSpawn is completely unobstructed for 440 m
    const r = AIRFIELD_SPEC.runway.takeoffSpawn;
    const runwayHit = physics.raycast(V(r[0], 2.5, r[2]), V(1, 0, 0), 440, CG.World);
    expect(runwayHit).toBeNull();

    // Shooting range backstop stops rounds fired east from the firing line at eye height
    const firingX = SHOOTING_RANGE_SPEC.firingLineX;
    const midLaneZ = SHOOTING_RANGE_SPEC.lanes[2]!.centerZ;
    const backstopHit = physics.raycast(V(firingX, 2.0, midLaneZ), V(1, 0, 0), 480, CG.World);
    expect(backstopHit).not.toBeNull();
    expect(backstopHit!.point.x).toBeGreaterThanOrEqual(SHOOTING_RANGE_SPEC.backstopBerm.rect.x0 - 1);
    expect(backstopHit!.point.x).toBeLessThanOrEqual(SHOOTING_RANGE_SPEC.backstopBerm.rect.x1 + 1);

    // Recessed bowl center has solid curved ground below y = -3 m
    const bowlHit = physics.raycast(V(DRIVING_BOWL_CENTER[0], 6, DRIVING_BOWL_CENTER[1]), V(0, -1, 0), 20, CG.World);
    expect(bowlHit).not.toBeNull();
    expect(bowlHit!.point.y).toBeLessThan(-3);
    expect(bowlHit!.point.y).toBeGreaterThan(-10);

    // Recessed gap-jump ditch center has solid floor below y = -2 m
    const ditchCx = (DRIVING_DITCH_RECT.x0 + DRIVING_DITCH_RECT.x1) / 2;
    const ditchCz = (DRIVING_DITCH_RECT.z0 + DRIVING_DITCH_RECT.z1) / 2;
    const ditchHit = physics.raycast(V(ditchCx, 6, ditchCz), V(0, -1, 0), 20, CG.World);
    expect(ditchHit).not.toBeNull();
    expect(ditchHit!.point.y).toBeLessThan(-2);
    expect(ditchHit!.point.y).toBeGreaterThan(-8);

    // Every curved launch ramp (S/M/L + gap jump takeoff & landing) must have a clean monotonic deck matching t^1.38
    for (const ramp of DRIVING_COURSE_SPEC.ramps) {
      const z1 = ramp.cz + ramp.length / 2;
      for (const t of [0.2, 0.5, 0.7, 0.9, 0.96]) {
        const z = z1 - t * ramp.length;
        const expectedY = ramp.height * Math.pow(t, 1.38);
        const hit = physics.raycast(V(ramp.cx, ramp.height + 4, z), V(0, -1, 0), ramp.height + 6, CG.World);
        expect(hit, `ramp ${ramp.label} at t=${t}`).not.toBeNull();
        expect(Math.abs(hit!.point.y - expectedY), `ramp ${ramp.label} t=${t} y=${hit!.point.y} vs ${expectedY}`).toBeLessThan(0.18);
      }
    }
    const gTake = DRIVING_COURSE_SPEC.gapJump.takeoff;
    const gTakeZ = (gTake.z0 + gTake.z1) / 2;
    const gTakeW = gTake.x1 - gTake.x0;
    for (const t of [0.2, 0.5, 0.7, 0.9, 0.96]) {
      const x = gTake.x0 + t * gTakeW;
      const expectedY = DRIVING_COURSE_SPEC.gapJump.takeoffHeight * Math.pow(t, 1.38);
      const hit = physics.raycast(V(x, 12, gTakeZ), V(0, -1, 0), 15, CG.World);
      expect(hit, `gap takeoff at t=${t}`).not.toBeNull();
      expect(Math.abs(hit!.point.y - expectedY), `gap takeoff t=${t} y=${hit!.point.y} vs ${expectedY}`).toBeLessThan(0.18);
    }
  });

  it('connects EVERY survival gate to EVERY area via NavGraph and logs budgets', async () => {
    const tris = kit.geo.triangles();
    const colliders = kit.colliders;
    const navBytes = nav.memoryBytes();
    console.info('proving_ground', JSON.stringify({
      triangles: tris,
      colliders,
      lights: kit.lights.length,
      neonSigns: activeNeonCount(),
      navCell: nav.cell,
      navNodes: nav.nodeCount,
      navBuildMs: Math.round(navBuildMs),
      navMemoryMB: +(navBytes / (1024 * 1024)).toFixed(2),
    }));

    expect(tris).toBeGreaterThan(15000);
    expect(tris).toBeLessThan(250000);
    expect(nav.nodeCount).toBeGreaterThan(200000);
    expect(activeNeonCount()).toBeGreaterThanOrEqual(20);

    // Verify all 8 survival gates x all 8 area probes = 64 connected routes
    for (const gate of PROVING_SURVIVAL_GATES) {
      const gPos = V(gate.spawn[0], gate.spawn[1], gate.spawn[2]);
      expect(nav.locate(gPos, 6), `gate ${gate.id} on nav`).toBeGreaterThanOrEqual(0);
      nav.setTarget(gPos);
      nav.settle();
      for (const zone of PROVING_ZONES) {
        const zPos = V(zone.probe[0], zone.probe[1], zone.probe[2]);
        expect(nav.locate(zPos, 6), `zone ${zone.id} probe on nav`).toBeGreaterThanOrEqual(0);
        const dist = nav.pathDistance(zPos);
        expect(dist, `nav path from ${gate.id} to ${zone.id} (${dist})`).toBeLessThan(Infinity);
      }
    }

    if (process.env.PROVING_BENCH_1M === '1') {
      const nav1 = new NavGraph(physics);
      const t1 = performance.now();
      await nav1.build(PROVING_NAV_BOUNDS, spec.jumpLinks, PROVING_HUB, async () => {}, {
        mutual: true,
        cell: 1,
      });
      const ms1 = Math.round(performance.now() - t1);
      console.info('proving_ground_nav_1m', JSON.stringify({
        navCell: nav1.cell,
        navNodes: nav1.nodeCount,
        navBuildMs: ms1,
        navMemoryMB: +(nav1.memoryBytes() / (1024 * 1024)).toFixed(2),
      }));
    }
  });
});
