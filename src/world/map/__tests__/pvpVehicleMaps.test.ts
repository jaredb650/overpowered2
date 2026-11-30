/**
 * The combined-arms PVP maps and their layouts (docs/proposals/pvp.md, "Large-Scale Combined Arms").
 *
 * Three parts:
 *   1. Salt Fault and Iron Front build on a recording kit (the real Kit over a physics stub that only writes down the boxes it
 *      is handed): budgets, the tunnels under Salt Fault, all seven of Iron Front's facilities.
 *   2. The six layouts as data: everything in bounds, real vehicle ids, no starter gun on a pad, no slow-motion capsule, the
 *      lattice joined up, enough spawns.
 *   3. The same layouts against the real maps, built with real physics: every spawn, pad and point stands on the floor it claims,
 *      with room for a man or for the vehicle that spawns there, and a man can walk from his spawn to every point.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PhysicsSystem, SurfaceKind } from '../../../core/contracts';
import { Physics } from '../../../physics/Physics';
import { DRIVE_VEHICLES } from '../../../vehicles/drive/data';
import { Kit } from '../../kit/kit';
import { NavGraph } from '../../nav';
import { authorBadlands, BADLANDS_STAGES } from '../badlands';
import { authorDogfight, DOGFIGHT_STAGES } from '../dogfight';
import { authorEndlessWar, ENDLESS_WAR_STAGES } from '../endlessWar';
import {
  authorFaultline, FAULT_LEVEL, FAULT_SHAFTS, FAULT_TUNNEL_CEIL, FAULTLINE_ATMOSPHERE, FAULTLINE_BOUNDS, FAULTLINE_HUB, FAULTLINE_LEVELS,
  FAULTLINE_LIGHT_BOUNDS, FAULTLINE_LIGHT_CELL, FAULTLINE_NAV_BOUNDS, FAULTLINE_STAGES, shaftEnds, tunnelFloors,
} from '../faultline';
import {
  authorFrontline, FRONT_LEVEL, FRONTLINE_ATMOSPHERE, FRONTLINE_BOUNDS, FRONTLINE_FACILITIES, FRONTLINE_HUB, FRONTLINE_LATTICE,
  FRONTLINE_LEVELS, FRONTLINE_LIGHT_BOUNDS, FRONTLINE_LIGHT_CELL, FRONTLINE_NAV_BOUNDS, FRONTLINE_STAGES,
} from '../frontline';
import { authorHoldfast, HOLDFAST_STAGES } from '../holdfast';
import type { PvpMapLayout, Vec3 } from '../../../pvp/types';
import {
  PVP_CAPSULE_KINDS, PVP_TIER1_WEAPONS, PVP_TIER2_WEAPONS, PVP_TIER3_WEAPONS, PVP_VEHICLE_LAYOUTS, type PvpVehicleId, type PvpVehicleMapLayout,
} from '../pvpVehicleLayouts';
import { MapSpec } from '../spec';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const MAPS = ['faultline', 'frontline', 'badlands', 'endless_war', 'holdfast', 'dogfight'] as const;

// -------------------------------------------------------------------------------------------------
// 1. The two new maps on a recording kit
// -------------------------------------------------------------------------------------------------

interface Box { x: number; y: number; z: number; hx: number; hy: number; hz: number; tilted: boolean; surface: SurfaceKind }

/** The real Kit, drawing real geometry, over a physics that only keeps a list of the static boxes it was asked for. */
function recordingKit(): { kit: Kit; boxes: Box[] } {
  const boxes: Box[] = [];
  const collider = { setCollisionGroups: () => {} };
  const physics = {
    addStaticBox(c: THREE.Vector3, h: THREE.Vector3, rot: THREE.Quaternion | null, surface: SurfaceKind) {
      boxes.push({ x: c.x, y: c.y, z: c.z, hx: h.x, hy: h.y, hz: h.z, tilted: rot !== null && Math.abs(rot.w) < 0.9999 && (Math.abs(rot.x) > 1e-4 || Math.abs(rot.z) > 1e-4), surface });
      return collider;
    },
    addStaticMesh: () => collider,
    markNoClimb: () => {},
  } as unknown as PhysicsSystem;
  return { kit: new Kit(physics), boxes };
}

const top = (b: Box) => b.y + b.hy;
const inRect = (b: Box, r: { x0: number; z0: number; x1: number; z1: number }) => b.x >= r.x0 && b.x <= r.x1 && b.z >= r.z0 && b.z <= r.z1;

describe('Salt Fault (faultline) on a recording kit', () => {
  const { kit, boxes } = recordingKit();
  const spec = new MapSpec();
  for (const stage of FAULTLINE_STAGES) stage.run(kit, spec);
  authorFaultline(kit, spec);

  it('is a 340 m by 220 m dawn gorge with 140 m of sky, inside the light volume and the budgets', () => {
    expect(FAULTLINE_ATMOSPHERE).toBe('dawn');
    expect(FAULTLINE_BOUNDS.x1 - FAULTLINE_BOUNDS.x0).toBe(340);
    expect(FAULTLINE_BOUNDS.z1 - FAULTLINE_BOUNDS.z0).toBe(220);
    expect(FAULTLINE_BOUNDS.y1).toBe(140);
    expect(FAULTLINE_BOUNDS.y0).toBeLessThan(FAULT_LEVEL.tunnel - 1);
    const L = FAULTLINE_LIGHT_BOUNDS;
    expect(Math.ceil((L.x1 - L.x0) / FAULTLINE_LIGHT_CELL)).toBeLessThanOrEqual(200);
    expect(Math.ceil((L.y1 - L.y0) / FAULTLINE_LIGHT_CELL)).toBeLessThanOrEqual(48);
    expect(Math.ceil((L.z1 - L.z0) / FAULTLINE_LIGHT_CELL)).toBeLessThanOrEqual(200);
    expect(L.y0).toBeLessThan(FAULT_LEVEL.tunnel);

    const triangles = kit.geo.triangles();
    console.info('faultline', JSON.stringify({ triangles, colliders: kit.colliders, lights: kit.lights.length, drawBuckets: kit.geo.buckets.size }));
    expect(triangles).toBeGreaterThan(40_000);
    expect(triangles).toBeLessThanOrEqual(170_000);
    expect(kit.colliders).toBe(boxes.length);
    expect(kit.colliders).toBeGreaterThan(300);
    expect(kit.colliders).toBeLessThanOrEqual(1100);
    expect(kit.lights.length).toBeGreaterThanOrEqual(40);
    expect(kit.lights.length).toBeLessThanOrEqual(110);
    expect(kit.geo.buckets.size).toBeLessThanOrEqual(140);

    expect(spec.reactor).toBeNull();
    expect(spec.killY).toBe(FAULTLINE_BOUNDS.y0);
    expect(spec.roads.length).toBe(3);
    expect(spec.roads.filter(r => r.width >= 14).length).toBe(2);
    expect(spec.zones.length).toBeGreaterThanOrEqual(8);
    expect(spec.playerSpawns.length).toBeGreaterThanOrEqual(4);
    expect(spec.spawns!.some(s => s.kind === 'ground')).toBe(true);
    expect(spec.spawns!.some(s => s.kind === 'air')).toBe(true);
    for (const v of ['overview', 'relay', 'westBase', 'eastBase', 'tunnel', 'northRim']) expect(spec.views[v], v).toBeDefined();
  });

  it('has a bunker tunnel network under the salt, with a stair up at both compounds, the relay and the north wall', () => {
    // Solid geometry well below the salt: tunnel floors at y -8 and the walls round them.
    const under = boxes.filter(b => top(b) < -2);
    expect(under.length).toBeGreaterThanOrEqual(30);
    const floors = boxes.filter(b => Math.abs(top(b) - FAULT_LEVEL.tunnel) < 1e-6 && !b.tilted);
    const area = floors.reduce((a, b) => a + b.hx * b.hz * 4, 0);
    const plan = tunnelFloors().reduce((a, r) => a + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
    expect(plan).toBeGreaterThan(2000);
    expect(area).toBeCloseTo(plan, 3);
    // The tunnel runs from one compound to the other.
    expect(Math.min(...floors.map(b => b.x - b.hx))).toBeLessThanOrEqual(-110);
    expect(Math.max(...floors.map(b => b.x + b.hx))).toBeGreaterThanOrEqual(110);

    // The ground over it is one slab whose underside is the tunnels' ceiling: 3.6 m of cover.
    const ground = boxes.filter(b => Math.abs(top(b)) < 1e-6 && b.hx > 20 && b.hz > 5);
    expect(ground.length).toBeGreaterThan(0);
    for (const g of ground) expect(g.y - g.hy).toBeCloseTo(FAULT_TUNNEL_CEIL, 6);
    expect(-FAULT_TUNNEL_CEIL).toBeGreaterThanOrEqual(3);

    // Each stair: a sloped collider inside its shaft, between the salt and the tunnel floor, and a hole in the ground over it.
    expect(FAULT_SHAFTS.map(s => s.id).sort()).toEqual(['east_base', 'north_east', 'north_west', 'relay', 'west_base']);
    for (const s of FAULT_SHAFTS) {
      const stair = boxes.find(b => b.tilted && inRect(b, s) && b.y < 0 && b.y > FAULT_LEVEL.tunnel);
      expect(stair, `stair in ${s.id}`).toBeDefined();
      const mx = (s.x0 + s.x1) / 2, mz = (s.z0 + s.z1) / 2;
      const roofed = ground.some(g => Math.abs(mx - g.x) < g.hx && Math.abs(mz - g.z) < g.hz);
      expect(roofed, `ground over ${s.id}`).toBe(false);
      const { top: head, bottom } = shaftEnds(s);
      expect(head[1]).toBe(0);
      expect(bottom[1]).toBe(FAULT_LEVEL.tunnel);
    }
  });

  it('mirrors west to east, and builds the same standing alone', () => {
    const west = boxes.filter(b => b.x < -0.5).length, east = boxes.filter(b => b.x > 0.5).length;
    expect(west).toBe(east);
    const alone = recordingKit();
    const s2 = new MapSpec();
    expect(() => authorFaultline(alone.kit, s2)).not.toThrow();
    expect(alone.boxes.length).toBe(boxes.length);
    expect(s2.zones.length).toBe(spec.zones.length);
  });
});

describe('Iron Front (frontline) on a recording kit', () => {
  const { kit, boxes } = recordingKit();
  const spec = new MapSpec();
  for (const stage of FRONTLINE_STAGES) stage.run(kit, spec);
  authorFrontline(kit, spec);

  it('is a 480 m by 340 m overcast front with 180 m of sky, inside the light volume and the budgets', () => {
    expect(FRONTLINE_ATMOSPHERE).toBe('overcast');
    expect(FRONTLINE_BOUNDS.x1 - FRONTLINE_BOUNDS.x0).toBe(480);
    expect(FRONTLINE_BOUNDS.z1 - FRONTLINE_BOUNDS.z0).toBe(340);
    expect(FRONTLINE_BOUNDS.y1).toBe(180);
    const L = FRONTLINE_LIGHT_BOUNDS;
    expect(Math.ceil((L.x1 - L.x0) / FRONTLINE_LIGHT_CELL)).toBeLessThanOrEqual(200);
    expect(Math.ceil((L.y1 - L.y0) / FRONTLINE_LIGHT_CELL)).toBeLessThanOrEqual(48);
    expect(Math.ceil((L.z1 - L.z0) / FRONTLINE_LIGHT_CELL)).toBeLessThanOrEqual(200);

    const triangles = kit.geo.triangles();
    console.info('frontline', JSON.stringify({ triangles, colliders: kit.colliders, lights: kit.lights.length, drawBuckets: kit.geo.buckets.size }));
    expect(triangles).toBeGreaterThan(40_000);
    expect(triangles).toBeLessThanOrEqual(170_000);
    expect(kit.colliders).toBeGreaterThan(300);
    expect(kit.colliders).toBeLessThanOrEqual(1100);
    expect(kit.lights.length).toBeLessThanOrEqual(110);
    expect(kit.geo.buckets.size).toBeLessThanOrEqual(140);

    expect(spec.reactor).toBeNull();
    expect(spec.killY).toBe(FRONTLINE_BOUNDS.y0);
    expect(spec.roads.length).toBeGreaterThanOrEqual(9);
    expect(spec.playerSpawns.length).toBeGreaterThanOrEqual(4);
    for (const v of ['overview', 'bridgehead', 'northGate', 'southGate', 'fuel', 'radar', 'hangar', 'foundry']) expect(spec.views[v], v).toBeDefined();
  });

  it('builds all seven named facilities, each with its own zone and something standing in its yard', () => {
    expect(FRONTLINE_FACILITIES.map(f => f.id)).toEqual(['north_warpgate', 'fuel_depot', 'radar_array', 'bridgehead', 'hangar_bay', 'foundry', 'south_warpgate']);
    for (const f of FRONTLINE_FACILITIES) {
      const zone = spec.zones.find(z => z.id === `frontline-${f.id}`);
      expect(zone, f.id).toBeDefined();
      expect(zone!.name).toBe(f.name);
      // Structures: colliders whose tops stand clear of the ground, inside the yard.
      const built = boxes.filter(b => inRect(b, f.yard) && top(b) > 2.5);
      expect(built.length, `${f.id} structures`).toBeGreaterThanOrEqual(8);
      // The capture point is inside its own yard.
      expect(f.point[0]).toBeGreaterThan(f.yard.x0);
      expect(f.point[0]).toBeLessThan(f.yard.x1);
      expect(f.point[2]).toBeGreaterThan(f.yard.z0);
      expect(f.point[2]).toBeLessThan(f.yard.z1);
    }
    // Skylines: tanks and a flare stack at the depot (mesh colliders, counted by the kit), a dish over 30 m up at the radar,
    // hangar vaults 11 m high, the foundry's block over 20 m.
    const tallest = (id: string) => Math.max(...boxes.filter(b => inRect(b, FRONTLINE_FACILITIES.find(f => f.id === id)!.yard)).map(top));
    expect(tallest('radar_array')).toBeGreaterThan(18);
    expect(tallest('hangar_bay')).toBeGreaterThan(10);
    expect(tallest('foundry')).toBeGreaterThan(20);
    expect(kit.colliders - boxes.length).toBeGreaterThanOrEqual(5);

    // The canal: a bed at y -5 the whole width of the map, and the two warpgates mirrored across it.
    const bed = boxes.filter(b => Math.abs(top(b) - FRONT_LEVEL.canal) < 1e-6 && b.hz > 10);
    expect(bed.reduce((a, b) => a + b.hx * 2, 0)).toBeGreaterThan(400);
    const north = boxes.filter(b => b.z < -110 && Math.abs(b.x) < 48).length, south = boxes.filter(b => b.z > 110 && Math.abs(b.x) < 48).length;
    expect(north).toBe(south);
  });

  it('builds the same standing alone', () => {
    const alone = recordingKit();
    expect(() => authorFrontline(alone.kit, new MapSpec())).not.toThrow();
    expect(alone.boxes.length).toBe(boxes.length);
  });
});

// -------------------------------------------------------------------------------------------------
// 2. The layouts as data
// -------------------------------------------------------------------------------------------------

const VEHICLES = new Set<string>([...Object.keys(DRIVE_VEHICLES), 'frame']);
const PICKUPS = new Set<string>([...PVP_TIER1_WEAPONS, ...PVP_TIER2_WEAPONS, ...PVP_TIER3_WEAPONS]);
/** What a contractor spawns with: never on a pad. */
const STARTERS = ['smg', 'gimlet', 'harrow', 'bodkin', 'flail', 'shotgun', 'thresher', 'deuce', 'billhook', 'rivet', 'judge', 'ultramag', 'autoraffica', 'sword'];

type Layout = PvpVehicleMapLayout;
/** A team's own spawns: the ones that do not wait on a point. */
const home = (l: Layout, team: 'a' | 'b') => (team === 'a' ? l.spawnsA : l.spawnsB).filter(s => !s.controlPoint);
/** The spawns that open with a point. They are on both teams' lists. */
const forward = (l: Layout) => l.spawnsA.filter(s => s.controlPoint);

function everySpot(l: Layout): { what: string; pos: Vec3 }[] {
  return [
    ...home(l, 'a').map((s, i) => ({ what: `spawn a${i}`, pos: s.pos })),
    ...home(l, 'b').map((s, i) => ({ what: `spawn b${i}`, pos: s.pos })),
    ...forward(l).map((s, i) => ({ what: `forward spawn ${i}`, pos: s.pos })),
    ...l.spawnsFfa.map((s, i) => ({ what: `ffa spawn ${i}`, pos: s.pos })),
    ...l.controlPoints.map(p => ({ what: `point ${p.id}`, pos: p.pos })),
    ...(l.flagSpawns ? [{ what: 'flag a', pos: l.flagSpawns.a }, { what: 'flag b', pos: l.flagSpawns.b }] : []),
    ...l.weaponPickups.map(p => ({ what: `weapon ${p.id}`, pos: p.pos })),
    ...l.capsules.map(p => ({ what: `capsule ${p.id}`, pos: p.pos })),
    ...l.vehiclePads.map(p => ({ what: `vehicle ${p.id}`, pos: p.pos })),
    ...l.aaTurrets.map(p => ({ what: `turret ${p.id}`, pos: p.pos })),
    ...l.orbitalDropZones.map((pos, i) => ({ what: `drop zone ${i}`, pos })),
  ];
}

function connected(ids: readonly string[], edges: readonly (readonly [string, string])[]): boolean {
  const seen = new Set<string>([ids[0]!]);
  const open = [ids[0]!];
  while (open.length) {
    const at = open.pop()!;
    for (const [a, b] of edges) {
      const next = a === at ? b : b === at ? a : null;
      if (next && !seen.has(next)) { seen.add(next); open.push(next); }
    }
  }
  return ids.every(id => seen.has(id));
}

describe('combined-arms PVP layouts', () => {
  it('covers the two new maps and the four existing vehicle maps, in the shared layout shape', () => {
    expect(Object.keys(PVP_VEHICLE_LAYOUTS).sort()).toEqual([...MAPS].sort());
    // The server reads these through the same type as the infantry maps.
    const shared: Record<string, PvpMapLayout> = PVP_VEHICLE_LAYOUTS;
    for (const id of MAPS) {
      expect(shared[id]!.mapId).toBe(id);
      expect(shared[id]!.archetype).toBe('combined_arms');
      expect(shared[id]!.vehiclesEnabled).toBe(true);
    }
  });

  for (const id of MAPS) {
    const l = PVP_VEHICLE_LAYOUTS[id]!;
    describe(id, () => {
      it('keeps every coordinate strictly inside the map', () => {
        const b = l.bounds;
        for (const { what, pos } of everySpot(l)) {
          expect(pos.every(Number.isFinite), what).toBe(true);
          expect(pos[0] > b.x0 && pos[0] < b.x1, `${what} x ${pos[0]}`).toBe(true);
          expect(pos[1] > b.y0 && pos[1] < b.y1, `${what} y ${pos[1]}`).toBe(true);
          expect(pos[2] > b.z0 && pos[2] < b.z1, `${what} z ${pos[2]}`).toBe(true);
        }
        for (const p of l.controlPoints) {
          expect(p.radius).toBeGreaterThan(4);
          expect(p.height!).toBeGreaterThan(2);
          expect(p.captureSeconds).toBeGreaterThan(0);
          expect([0, 1, 2]).toContain(p.initialOwner);
        }
      });

      it('uses real vehicles, power weapons only, and no slow motion', () => {
        for (const p of l.vehiclePads) {
          expect(VEHICLES.has(p.vehicle), `${p.id}: ${p.vehicle}`).toBe(true);
          expect(p.respawnSec).toBeGreaterThanOrEqual(25);
          expect([0, 1, 2]).toContain(p.team);
          if (p.airborne) expect(p.pos[1], p.id).toBeGreaterThanOrEqual(50);
        }
        for (const p of l.weaponPickups) {
          for (const w of [p.weapon, ...(p.rotation ?? [])]) {
            expect(PICKUPS.has(w), `${p.id}: ${w}`).toBe(true);
            expect(STARTERS, `${p.id}: ${w}`).not.toContain(w);
            expect(w).not.toBe('flail');
          }
          const tier = PVP_TIER1_WEAPONS.includes(p.weapon as never) ? 1 : PVP_TIER2_WEAPONS.includes(p.weapon as never) ? 2 : 3;
          expect(p.tier, p.id).toBe(tier);
          if (p.rotation) expect(p.rotation[0]).toBe(p.weapon);
        }
        // Every Tier 3 pad is a drop zone, and nothing else is.
        expect(l.orbitalDropZones).toEqual(l.weaponPickups.filter(p => p.tier === 3).map(p => p.pos));
        for (const c of l.capsules) {
          expect(PVP_CAPSULE_KINDS, c.id).toContain(c.kind);
          expect(c.kind as string).not.toBe('timeWarp');
          expect(c.kind as string).not.toBe('slowmo');
        }
        expect(JSON.stringify(l)).not.toContain('timeWarp');
        expect(JSON.stringify(l)).not.toContain('flail');
      });

      it('gives each team at least ten spawns and names every thing once', () => {
        expect(home(l, 'a').length, 'team a').toBeGreaterThanOrEqual(10);
        expect(home(l, 'b').length, 'team b').toBeGreaterThanOrEqual(10);
        expect(l.spawnsFfa.length).toBeGreaterThanOrEqual(16);
        expect(forward(l)).toEqual(l.spawnsB.filter(s => s.controlPoint));
        expect(l.maxPlayers).toBeGreaterThanOrEqual(l.minPlayers);
        expect(l.maxPlayers).toBeLessThanOrEqual(32);
        const ids = [...l.controlPoints, ...l.weaponPickups, ...l.capsules, ...l.vehiclePads, ...l.aaTurrets].map(p => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        // No two spawns on top of each other.
        const all = [...home(l, 'a'), ...home(l, 'b'), ...forward(l)];
        for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
          const d = Math.hypot(all[i]!.pos[0] - all[j]!.pos[0], all[i]!.pos[1] - all[j]!.pos[1], all[i]!.pos[2] - all[j]!.pos[2]);
          expect(d, `spawns ${i} and ${j}`).toBeGreaterThan(1.5);
        }
      });

      it('joins its points into a lattice every mode can use', () => {
        const points = new Set(l.controlPoints.map(p => p.id));
        for (const [a, b] of l.latticeEdges) {
          expect(points.has(a), a).toBe(true);
          expect(points.has(b), b).toBe(true);
          expect(a).not.toBe(b);
        }
        for (const p of [...l.vehiclePads, ...l.aaTurrets]) {
          if (p.requiredPointId) expect(points.has(p.requiredPointId), `${p.id} needs ${p.requiredPointId}`).toBe(true);
          if (p.controlPoint) expect(p.controlPoint, p.id).toBe(p.requiredPointId);
          // A pad nobody owns from the start serves whoever holds its point; a team's own pad keeps its team.
          if (p.requiredPointId) expect(p.controlPoint, p.id).toBe(p.team === 0 ? p.requiredPointId : undefined);
        }
        for (const s of forward(l)) expect(points.has(s.controlPoint!), `forward spawn at ${s.controlPoint}`).toBe(true);
        for (const k of l.koth) expect(points.has(k), k).toBe(true);
        const modes = l.recommendedModes;
        if (modes.includes('conquest')) {
          expect(l.controlPoints.length).toBeGreaterThanOrEqual(5);
          expect(connected(l.controlPoints.map(p => p.id), l.latticeEdges)).toBe(true);
          expect(l.controlPoints.some(p => p.initialOwner === 1)).toBe(true);
          expect(l.controlPoints.some(p => p.initialOwner === 2)).toBe(true);
        }
        if (modes.includes('cp5')) {
          expect(l.cp5.length).toBe(5);
          const byId = new Map(l.controlPoints.map(p => [p.id, p]));
          expect(byId.get(l.cp5[0]!)!.initialOwner).toBe(1);
          expect(byId.get(l.cp5[4]!)!.initialOwner).toBe(2);
          expect(l.cp5.map(id => byId.get(id)!.order)).toEqual([0, 1, 2, 3, 4]);
          for (let i = 0; i < 4; i++) {
            const a = l.cp5[i]!, b = l.cp5[i + 1]!;
            expect(l.latticeEdges.some(e => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a)), `${a} to ${b}`).toBe(true);
          }
        }
        if (modes.includes('koth')) expect(l.koth.length).toBeGreaterThan(0);
        if (modes.includes('ctf')) expect(l.flagSpawns).toBeDefined();
        if (modes.includes('attack_defend')) {
          expect(l.attackDefend).toBeDefined();
          expect(l.attackDefend!.stages.length).toBeGreaterThanOrEqual(3);
          l.attackDefend!.stages.forEach((st, i) => {
            for (const p of st.points) expect(l.controlPoints.find(c => c.id === p)!.stage, p).toBe(i + 1);
          });
        }
      });
    });
  }

  it('lays Salt Fault out for six modes and 32 players, with every vehicle class, AA, and pickups under the salt', () => {
    const l = PVP_VEHICLE_LAYOUTS.faultline!;
    expect([...l.recommendedModes].sort()).toEqual(['attack_defend', 'conquest', 'cp5', 'ctf', 'koth', 'tdm']);
    expect(l.maxPlayers).toBe(32);
    expect(home(l, 'a').length).toBeGreaterThanOrEqual(12);
    expect(home(l, 'b').length).toBeGreaterThanOrEqual(12);
    for (const team of [1, 2] as const) {
      const mine = new Set(l.vehiclePads.filter(p => p.team === team).map(p => p.vehicle));
      for (const v of ['jackal', 'warthog', 'quad', 'moto', 'aegis', 'bastion', 'kestrel', 'valkyrie', 'hornet', 'frame'] as PvpVehicleId[]) {
        expect(mine.has(v), `team ${team} ${v}`).toBe(true);
      }
      expect(l.aaTurrets.filter(t => t.team === team).length).toBeGreaterThanOrEqual(2);
    }
    // The east is the west's mirror.
    expect(home(l, 'b').map(s => [-s.pos[0], s.pos[1], s.pos[2]])).toEqual(home(l, 'a').map(s => [...s.pos]));
    const under = [...l.weaponPickups, ...l.capsules].filter(p => p.underground);
    expect(under.length).toBeGreaterThanOrEqual(8);
    for (const p of under) expect(p.pos[1]).toBe(FAULT_LEVEL.tunnel);
    for (const tier of [1, 2, 3]) expect(l.weaponPickups.some(p => p.tier === tier), `tier ${tier}`).toBe(true);
    for (const kind of PVP_CAPSULE_KINDS) expect(l.capsules.some(c => c.kind === kind), kind).toBe(true);
    expect(l.flagSpawns).toBeDefined();
    expect(l.cp5).toEqual(['west_base', 'west_pump', 'relay', 'east_pump', 'east_base']);
    expect(l.koth).toEqual(['relay']);
  });

  it('lays Iron Front out as the seven-facility lattice, with air, armour and Frames unlocked by the points that give them', () => {
    const l = PVP_VEHICLE_LAYOUTS.frontline!;
    expect([...l.recommendedModes].sort()).toEqual(['attack_defend', 'conquest', 'cp5', 'ctf', 'tdm']);
    expect(l.maxPlayers).toBe(32);
    expect(Object.fromEntries(l.controlPoints.map(p => [p.id, p.facilityBonus]))).toEqual({
      north_warpgate: 'hq', fuel_depot: 'armor', radar_array: 'recon', bridgehead: 'none', hangar_bay: 'air', foundry: 'mech', south_warpgate: 'hq',
    });
    expect(l.latticeEdges).toEqual([
      ['north_warpgate', 'fuel_depot'], ['north_warpgate', 'radar_array'], ['fuel_depot', 'hangar_bay'], ['fuel_depot', 'bridgehead'],
      ['radar_array', 'bridgehead'], ['radar_array', 'foundry'], ['hangar_bay', 'bridgehead'], ['bridgehead', 'foundry'],
      ['hangar_bay', 'south_warpgate'], ['foundry', 'south_warpgate'],
    ]);
    expect(l.latticeEdges).toEqual(FRONTLINE_LATTICE);
    expect(l.controlPoints.find(p => p.id === 'north_warpgate')!.initialOwner).toBe(1);
    expect(l.controlPoints.find(p => p.id === 'south_warpgate')!.initialOwner).toBe(2);
    expect(Object.fromEntries(l.controlPoints.map(p => [p.id, p.facility]))).toEqual({
      north_warpgate: 'none', fuel_depot: 'motor_pool', radar_array: 'uplink', bridgehead: 'none', hangar_bay: 'airfield', foundry: 'mech_bay', south_warpgate: 'none',
    });

    const unlockedBy = (point: string) => l.vehiclePads.filter(p => p.requiredPointId === point).map(p => p.vehicle);
    expect(unlockedBy('hangar_bay').sort()).toEqual(['harrier', 'lancer', 'raptor', 'valkyrie']);
    expect(unlockedBy('foundry')).toEqual(['frame', 'frame']);
    const heavy = unlockedBy('fuel_depot');
    expect(heavy.length).toBeGreaterThanOrEqual(4);
    for (const v of heavy) expect(['aegis', 'bastion']).toContain(v);
    // Heavy air and Frames come from nowhere else.
    for (const p of l.vehiclePads) {
      if (['valkyrie', 'harrier', 'raptor', 'lancer'].includes(p.vehicle)) expect(p.requiredPointId, p.id).toBe('hangar_bay');
      if (p.vehicle === 'frame') expect(p.requiredPointId, p.id).toBe('foundry');
    }
    // Each warpgate has both its own heavy pads waiting on the depot.
    for (const team of [1, 2] as const) expect(l.vehiclePads.filter(p => p.team === team && p.requiredPointId === 'fuel_depot').length).toBe(2);
    // The pads at the works themselves serve whoever holds them.
    for (const p of l.vehiclePads.filter(v => v.id.startsWith('hangar_') || v.id.startsWith('foundry_') || v.id.startsWith('fuel_'))) {
      expect(p.team, p.id).toBe(0);
      expect(p.controlPoint, p.id).toBe(p.requiredPointId);
    }
    expect(l.aaTurrets.some(t => t.requiredPointId === 'radar_array')).toBe(true);
  });

  it('lays the four existing maps out for the modes asked of each', () => {
    const modes = (id: string) => PVP_VEHICLE_LAYOUTS[id]!.recommendedModes;
    for (const m of ['conquest', 'ctf', 'tdm'] as const) expect(modes('badlands')).toContain(m);
    for (const m of ['cp5', 'conquest', 'attack_defend'] as const) expect(modes('endless_war')).toContain(m);
    for (const m of ['attack_defend', 'koth', 'tdm'] as const) expect(modes('holdfast')).toContain(m);
    for (const m of ['tdm', 'conquest'] as const) expect(modes('dogfight')).toContain(m);
    // Badlands: ground and rotorcraft.
    const bad = new Set(PVP_VEHICLE_LAYOUTS.badlands!.vehiclePads.map(p => p.vehicle));
    for (const v of ['jackal', 'aegis', 'kestrel', 'valkyrie'] as const) expect(bad.has(v)).toBe(true);
    // Dogfight: air superiority, the same jets a side, from the carrier and from the escort.
    const dog = PVP_VEHICLE_LAYOUTS.dogfight!;
    expect(dog.airSuperiority).toBe(true);
    for (const team of [1, 2] as const) {
      const wing = new Set(dog.vehiclePads.filter(p => p.team === team).map(p => p.vehicle));
      for (const v of ['lancer', 'raptor', 'harrier', 'valkyrie', 'hornet'] as const) expect(wing.has(v), `team ${team} ${v}`).toBe(true);
      expect(dog.vehiclePads.filter(p => p.team === team && p.airborne).length).toBeGreaterThanOrEqual(4);
    }
    expect(dog.vehiclePads.every(p => DRIVE_VEHICLES[p.vehicle as keyof typeof DRIVE_VEHICLES].category === 'jet' || DRIVE_VEHICLES[p.vehicle as keyof typeof DRIVE_VEHICLES].category === 'helicopter')).toBe(true);
  });
});

// -------------------------------------------------------------------------------------------------
// 3. The layouts on the real maps
// -------------------------------------------------------------------------------------------------

interface Built { physics: Physics; spec: MapSpec; kit: Kit }
type Stage = { run(k: Kit, spec: MapSpec): void };

async function build(stages: readonly Stage[], author: (k: Kit, spec: MapSpec) => void): Promise<Built> {
  const physics = await Physics.create();
  const kit = new Kit(physics);
  const spec = new MapSpec();
  for (const s of stages) s.run(kit, spec);
  author(kit, spec);
  physics.flushQueries();
  return { physics, spec, kit };
}

const DOWN = V(0, -1, 0);
/** The floor under a spot, looked for from head height: its height, or NaN when there is none within reach. */
function floorAt(physics: Physics, p: Vec3, from = 1.4, reach = 3): number {
  const hit = physics.raycast(V(p[0], p[1] + from, p[2]), DOWN, from + reach);
  return hit ? hit.point.y : NaN;
}

/** A cluster node's centre or half size, which the map may give as a tuple or as an object. */
const xyz = (v: readonly [number, number, number] | { x: number; y: number; z: number }): readonly [number, number, number] =>
  Array.isArray(v) ? (v as readonly [number, number, number]) : [(v as { x: number }).x, (v as { y: number }).y, (v as { z: number }).z];

/** Walls, gates, shacks, stalls, destructible buildings and drums go up after the map is authored: nothing may sit on them. */
function offStructures(spec: MapSpec, p: Vec3, clear: number): string | null {
  for (const s of spec.structures) {
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
    const dx = p[0] - s.x, dz = p[2] - s.z;
    // Along the structure and across it.
    const u = dx * c - dz * sn, v = dx * sn + dz * c;
    if (Math.abs(u) < s.length / 2 + clear && Math.abs(v) < 2.2 + clear && Math.abs(p[1] - s.y) < 4) return `${s.kind} at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`;
  }
  for (const cl of spec.destructionClusters) {
    for (const n of cl.nodes) {
      const c = xyz(n.pos), h = xyz(n.half);
      if (Math.abs(p[0] - c[0]) < h[0] + clear && Math.abs(p[2] - c[2]) < h[2] + clear && p[1] < c[1] + h[1] && p[1] + 2 > c[1] - h[1]) return `${cl.id}/${n.id}`;
    }
  }
  for (const e of spec.explosives) if (Math.hypot(p[0] - e.pos.x, p[2] - e.pos.z) < 1 + clear && Math.abs(p[1] - e.pos.y) < 3) return 'explosive';
  return null;
}

function footprint(v: PvpVehicleId): { hw: number; hl: number; h: number } {
  if (v === 'frame') return { hw: 1.8, hl: 1.8, h: 6.4 };
  const d = DRIVE_VEHICLES[v];
  return { hw: d.halfWidth, hl: d.halfLength, h: d.halfHeight * 2 };
}

/** Everything wrong with a layout on its built map, as a list of plain sentences. Empty when it fits. */
function misfits(l: Layout, { physics, spec }: Built): string[] {
  const bad: string[] = [];
  /** What is wrong with a man standing at `p`, or null. */
  const stand = (p: Vec3): string | null => {
    const y = floorAt(physics, p);
    if (!(Math.abs(y - p[1]) < 0.3)) return `floor at ${y.toFixed(2)}, layout says ${p[1]}`;
    if (physics.overlapCapsule(V(p[0], y + 1.05, p[2]), 0.4, 0.5)) return `no room to stand at ${p.join(', ')}`;
    const hit = offStructures(spec, p, 0.6);
    return hit ? `on ${hit}` : null;
  };
  const man = (what: string, p: Vec3) => {
    const wrong = stand(p);
    if (wrong) bad.push(`${what}: ${wrong}`);
  };
  for (const team of ['a', 'b'] as const) home(l, team).forEach((s, i) => man(`spawn ${team}${i}`, s.pos));
  forward(l).forEach((s, i) => man(`forward spawn ${i} (${s.controlPoint})`, s.pos));
  if (l.flagSpawns) { man('flag a', l.flagSpawns.a); man('flag b', l.flagSpawns.b); }
  for (const p of l.weaponPickups) man(`weapon ${p.id}`, p.pos);
  for (const p of l.capsules) man(`capsule ${p.id}`, p.pos);
  // A turret may stand on a mount: the floor is within a metre under it.
  for (const p of l.aaTurrets) {
    const y = floorAt(physics, p.pos, 1.4, 3);
    if (!(p.pos[1] - y > -0.3 && p.pos[1] - y < 1.2)) bad.push(`turret ${p.id}: floor at ${y.toFixed(2)}, layout says ${p.pos[1]}`);
    const hit = offStructures(spec, p.pos, 0.6);
    if (hit) bad.push(`turret ${p.id}: on ${hit}`);
  }
  // A point held on foot has floor to stand on across its zone: its middle may be a mast or a blockhouse, most of it may not.
  // One held from the air has no floor to check.
  for (const p of l.controlPoints) {
    if (p.height! > 30) continue;
    const r = p.radius * 0.55;
    const spots: Vec3[] = [p.pos, [p.pos[0] + r, p.pos[1], p.pos[2]], [p.pos[0] - r, p.pos[1], p.pos[2]], [p.pos[0], p.pos[1], p.pos[2] + r], [p.pos[0], p.pos[1], p.pos[2] - r]];
    const open = spots.filter(q => stand(q) === null).length;
    if (open < 3) bad.push(`point ${p.id}: only ${open} of 5 places in its zone can be stood on`);
  }

  for (const p of l.vehiclePads) {
    if (p.airborne) {
      // Open sky: nothing within 30 m in any direction, and well off the floor.
      const sky = physics.raycast(V(p.pos[0], p.pos[1], p.pos[2]), DOWN, 40);
      if (sky) bad.push(`vehicle ${p.id}: airborne pad only ${sky.distance.toFixed(0)} m over something`);
      continue;
    }
    const { hw, hl, h } = footprint(p.vehicle);
    const y = floorAt(physics, p.pos, 1.5, 3);
    if (!(Math.abs(y - p.pos[1]) < 0.35)) { bad.push(`vehicle ${p.id}: floor at ${y.toFixed(2)}, layout says ${p.pos[1]}`); continue; }
    // Across the whole hull, a sample at least every 1.2 m: flat floor under each, and clear air from knee height to its roof.
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const r = Math.min(0.7, hw * 0.6), half = Math.max(0.05, (h - 0.5) / 2 - r);
    const na = Math.max(1, Math.ceil((hl - r) / 1.2)), nb = Math.max(1, Math.ceil((hw - r) / 1.2));
    hull: for (let ia = -na; ia <= na; ia++) for (let ib = -nb; ib <= nb; ib++) {
      const a = (ia / na) * (hl - r), b = (ib / nb) * (hw - r);
      const x = p.pos[0] + fx * a - fz * b, z = p.pos[2] + fz * a + fx * b;
      const fy = floorAt(physics, [x, p.pos[1], z], 1.5, 3);
      if (!(Math.abs(fy - p.pos[1]) < 0.45)) { bad.push(`vehicle ${p.id} (${p.vehicle}): no flat floor under its hull at ${x.toFixed(1)}, ${z.toFixed(1)} (${fy.toFixed(2)})`); break hull; }
      if (physics.overlapCapsule(V(x, p.pos[1] + 0.5 + r + half, z), r, half)) { bad.push(`vehicle ${p.id} (${p.vehicle}): hull fouls something at ${x.toFixed(1)}, ${z.toFixed(1)}`); break hull; }
    }
    const hit = offStructures(spec, p.pos, Math.max(hw, hl));
    if (hit) bad.push(`vehicle ${p.id}: on ${hit}`);
  }
  return bad;
}

async function navOf(b: Built, bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }, hub: THREE.Vector3, levels: readonly number[]): Promise<NavGraph> {
  const nav = new NavGraph(b.physics);
  await nav.build(new THREE.Box3(V(bounds.x0, bounds.y0, bounds.z0), V(bounds.x1, bounds.y1, bounds.z1)), b.spec.jumpLinks, hub, async () => {}, { mutual: true, levels: [...levels] });
  return nav;
}

/** Every spot a man is put on or sent to, with how far he would walk to it from the hub. -1 means he cannot. */
function walks(nav: NavGraph, l: Layout, hub: THREE.Vector3): { what: string; metres: number }[] {
  nav.setTarget(hub);
  nav.settle();
  const spots = everySpot(l).filter(s => !s.what.startsWith('vehicle') || !l.vehiclePads.find(p => `vehicle ${p.id}` === s.what)!.airborne);
  return spots.map(({ what, pos }) => {
    const at = V(pos[0], pos[1] + 0.2, pos[2]);
    return { what, metres: nav.locate(at, 2.5) < 0 ? -1 : nav.pathDistance(at) };
  });
}

describe('combined-arms PVP layouts on the built maps', () => {
  describe('Salt Fault', () => {
    let built: Built;
    let nav: NavGraph;
    beforeAll(async () => {
      built = await build(FAULTLINE_STAGES, authorFaultline);
      nav = await navOf(built, FAULTLINE_NAV_BOUNDS, FAULTLINE_HUB, FAULTLINE_LEVELS);
    }, 120000);

    it('puts every spawn, pad and point on its floor with room to stand or park', () => {
      expect(misfits(PVP_VEHICLE_LAYOUTS.faultline!, built)).toEqual([]);
    });

    it('lets a man walk to every spawn, pickup, point and pad, the tunnels and the heights included', () => {
      const w = walks(nav, PVP_VEHICLE_LAYOUTS.faultline!, FAULTLINE_HUB);
      expect(w.filter(s => s.metres < 0).map(s => s.what)).toEqual([]);
      expect(nav.nodeCount).toBeGreaterThan(60_000);
    });

    it('joins the tunnels to the salt by all five stairs, and crosses the map under cover', () => {
      const at = (p: Vec3) => V(p[0], p[1] + 0.2, p[2]);
      for (const s of FAULT_SHAFTS) {
        const { top: head, bottom } = shaftEnds(s);
        // Walk from the tunnel at the stair's foot up to the salt at its head: about the stair's own length.
        const foot: Vec3 = [bottom[0] + Math.sign(bottom[0] - head[0]) * 1.5, bottom[1], bottom[2] + Math.sign(bottom[2] - head[2]) * 1.5];
        nav.setTarget(at(foot));
        nav.settle();
        const out: Vec3 = [head[0] + Math.sign(head[0] - bottom[0]) * 1.5, head[1], head[2] + Math.sign(head[2] - bottom[2]) * 1.5];
        const d = nav.pathDistance(at(out));
        expect(d, `${s.id} stair`).toBeGreaterThan(15);
        expect(d, `${s.id} stair`).toBeLessThan(30);
      }
      // West compound's stair to the east compound's, underground all the way: barely longer than the straight line.
      nav.setTarget(V(-110, FAULT_LEVEL.tunnel + 0.2, -12));
      nav.settle();
      const through = nav.trace(V(110, FAULT_LEVEL.tunnel + 0.2, -12));
      expect(through.ok).toBe(true);
      // 220 m in a straight line: every step a walk, about one a metre, and none of them above the tunnel floor.
      expect(through.kinds.drop + through.kinds.jump + through.kinds.pad).toBe(0);
      expect(through.hops).toBeGreaterThanOrEqual(215);
      expect(through.hops).toBeLessThan(250);
      for (let i = 1; i < through.points.length; i += 3) expect(through.points[i]!).toBeLessThan(FAULT_LEVEL.tunnel + 0.6);
      // Nothing on the surface reaches down there: straight down from the sky over the trunk stops at the salt.
      for (const x of [-90, -60, -20, 20, 60, 90]) {
        const hit = built.physics.raycast(V(x, 60, -12), DOWN, 80);
        expect(hit!.point.y, `over the trunk at x ${x}`).toBeGreaterThanOrEqual(-0.01);
      }
    });

    it('keeps the roads, the gates and the underpasses open to armour and the Frame', () => {
      const { physics } = built;
      // A tank's width down the middle of each perimeter road, at hull height, the whole length: nothing in the way.
      for (const z of [-58, 58]) for (const dz of [-6, 0, 6]) {
        expect(physics.raycast(V(-122, 1.6, z + dz), V(1, 0, 0), 244), `road z ${z + dz}`).toBeNull();
      }
      // Under the viaduct on each road there is 8 m of headroom: the Frame stands 6.2 m.
      for (const z of [-58, 58]) {
        const up = physics.raycast(V(0, 0.5, z), V(0, 1, 0), 30);
        expect(up!.point.y).toBeGreaterThan(8);
      }
      // Each gate is at least 14 m wide at hull height: main gates along z, side gates along x.
      for (const sx of [-1, 1]) {
        expect(physics.raycast(V(sx * 106, 1.6, -7.4), V(0, 0, 1), 14.8), 'main gate').toBeNull();
        for (const sz of [-1, 1]) expect(physics.raycast(V(sx * 116.6, 1.6, sz * 32), V(sx, 0, 0), 14.8), 'side gate').toBeNull();
        // And each garage door.
        for (const sz of [-1, 1]) expect(physics.raycast(V(sx * 140.5, 1.6, sz * 15.4), V(0, 0, sz), 14.2), 'garage door').toBeNull();
      }
    });
  });

  describe('Iron Front', () => {
    let built: Built;
    let nav: NavGraph;
    beforeAll(async () => {
      built = await build(FRONTLINE_STAGES, authorFrontline);
      nav = await navOf(built, FRONTLINE_NAV_BOUNDS, FRONTLINE_HUB, FRONTLINE_LEVELS);
    }, 120000);

    it('puts every spawn, pad and point on its floor with room to stand or park', () => {
      expect(misfits(PVP_VEHICLE_LAYOUTS.frontline!, built)).toEqual([]);
    });

    it('lets a man walk to every facility, pickup and pad, the canal and the roofs included', () => {
      const w = walks(nav, PVP_VEHICLE_LAYOUTS.frontline!, FRONTLINE_HUB);
      expect(w.filter(s => s.metres < 0).map(s => s.what)).toEqual([]);
      expect(nav.nodeCount).toBeGreaterThan(140_000);
    });

    it('has a roof or walls over every capture point, and a way across the canal that is not the bridge', () => {
      const { physics } = built;
      for (const f of FRONTLINE_FACILITIES) {
        if (f.id === 'bridgehead' || f.id === 'north_warpgate' || f.id === 'south_warpgate') continue;
        const up = physics.raycast(V(f.point[0], f.point[1] + 1, f.point[2]), V(0, 1, 0), 40);
        expect(up, `${f.id} roof`).not.toBeNull();
      }
      // The Bridgehead is held from under its own deck.
      const deck = physics.raycast(V(4, FRONT_LEVEL.canal + 1, 3), V(0, 1, 0), 10);
      expect(deck!.point.y).toBeLessThan(0);
      // Each warpgate's spawn hall is roofed.
      for (const z of [-158, 158]) expect(physics.raycast(V(6, 1, z), V(0, 1, 0), 20)).not.toBeNull();
      // On foot from the north bank to the south through the canal's bed, never setting foot on the bridge.
      nav.setTarget(V(31, 0.2, -30));
      nav.settle();
      const d = nav.pathDistance(V(31, 0.2, 30));
      expect(d).toBeGreaterThan(55);
      expect(d).toBeLessThan(110);
    });

    it('keeps the highways clear and the hangars and foundry bays open to what spawns in them', () => {
      const { physics } = built;
      expect(physics.raycast(V(0, 1.6, -108), V(0, 0, 1), 216), 'highway').toBeNull();
      for (const dx of [-7, 7]) expect(physics.raycast(V(dx, 1.6, -108), V(0, 0, 1), 216), 'highway edge').toBeNull();
      for (const z of [-66, 66]) expect(physics.raycast(V(-150, 1.6, z), V(1, 0, 0), 300), 'lateral').toBeNull();
      for (const x of [-140, 140]) expect(physics.raycast(V(x, 1.6, -70), V(0, 0, 1), 140), 'outer road').toBeNull();
      // Hangar mouths: at least 18 m clear at wing height, and 4.8 m of height on the centre line for the bomber's tail.
      for (const x of [-211, -173]) {
        expect(physics.raycast(V(x - 9.4, 3, 79), V(1, 0, 0), 18.8), 'hangar mouth').toBeNull();
        expect(physics.raycast(V(x, 0.5, 74), V(0, 1, 0), 30)!.point.y).toBeGreaterThan(9);
        // And out of the mouth across the apron onto the runway.
        expect(physics.raycast(V(x, 2.6, 60), V(0, 0, 1), 46), 'taxi out').toBeNull();
      }
      // The runway: 170 m with nothing on it.
      expect(physics.raycast(V(-232, 2, 98), V(1, 0, 0), 172), 'runway').toBeNull();
      // Foundry bays: 14 m of mouth and 10 m of height for the Frame.
      for (const z of [46, 64, 82]) {
        expect(physics.raycast(V(161.5, 3, z - 7), V(0, 0, 1), 14), 'bay mouth').toBeNull();
        expect(physics.raycast(V(178, 0.5, z), V(0, 1, 0), 30)!.point.y).toBeGreaterThan(10);
      }
    });
  });

  it('fits Badlands', async () => {
    const built = await build(BADLANDS_STAGES, authorBadlands);
    expect(misfits(PVP_VEHICLE_LAYOUTS.badlands!, built)).toEqual([]);
  }, 120000);

  it('fits Endless War', async () => {
    const built = await build(ENDLESS_WAR_STAGES, authorEndlessWar);
    expect(misfits(PVP_VEHICLE_LAYOUTS.endless_war!, built)).toEqual([]);
  }, 120000);

  it('fits Holdfast', async () => {
    const built = await build(HOLDFAST_STAGES, authorHoldfast);
    expect(misfits(PVP_VEHICLE_LAYOUTS.holdfast!, built)).toEqual([]);
  }, 120000);

  it('fits Dogfight', async () => {
    const built = await build(DOGFIGHT_STAGES, authorDogfight);
    expect(misfits(PVP_VEHICLE_LAYOUTS.dogfight!, built)).toEqual([]);
  }, 120000);
});
